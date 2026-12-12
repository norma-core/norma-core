import {
  InvalidStationAddress,
  StationClient,
  isMeshStationAddress,
  isNormvlaQueue,
  parseMeshStationAddress,
  parseStationAddress,
  type normvla,
  type CameraInfo,
  type CameraStatus,
  type Frame,
  type StationEndpoint,
  type StationProblem,
  type StationStats,
  type StationStatus,
  type ThermalStatus,
} from '@normacore/station-client';
import { Bench, type BenchStorage } from '../bench/bench.ts';
import { isRobotKey } from '../bench/place.ts';
import { SignalCatalogue, lanesByThemselves, stampToMs, type SignalInfo } from './catalogue.ts';
import { SeriesBuffer } from './live-buffer.ts';
import { probeStation, stationCandidates, type ProbeRun } from './probe.ts';
import { pickReading } from './readings.ts';
import { queueState, queuesSaid, typeName, undecodableSaid, type QueueSaid } from '../bench/facts.ts';
import { signalLabel } from '../agent/names.ts';
import type { ThermalHeld, ThermalPicture } from '../hud/protocol.ts';

export type { ThermalPicture };

export const MAX_LANES = 8;
/** What was done with a site's lanes: one pinned or unpinned, all of them said whole, left to the console again (`automatic`), or chosen by the console as the station's frames came in. */
export type LanesHow = 'pinned' | 'unpinned' | 'said' | 'automatic' | 'chosen';
/** Lanes are chosen automatically after this many frames, once activity has settled. */
const AUTO_PIN_AFTER_FRAMES = 30;
const AUTO_PIN_LANES = 4;
/** Live samples kept per lane: two and a half minutes at 50 frames a second. */
const BUFFER_CAPACITY = 7500;

/** A robot as the station reports it: the servos of one inference frame. */
export interface RobotSample {
  readonly joints: ReadonlyArray<{ positionNorm: number; position: number; rangeMin: number; rangeMax: number }>;
}

/** The window's storage, where what was said about a bench is kept between runs; null where there is none or it refuses. */
function windowStorage(): BenchStorage | null {
  try {
    const storage = globalThis.localStorage;
    if (!storage) {
      return null;
    }
    return {
      get: (key) => storage.getItem(key),
      set: (key, value) => {
        try {
          storage.setItem(key, value);
        } catch {
          // Full, or forbidden: what was said then lasts the session, which is something.
        }
      },
    };
  } catch {
    return null;
  }
}

/** A servo's place as a number from 0, at the bottom of its range, to 1 at the top. */
function normalised(joint: normvla.IJoint): number {
  if (joint.positionNorm !== undefined && joint.positionNorm !== null) {
    return joint.positionNorm;
  }
  const low = joint.rangeMin ?? 0;
  const span = (joint.rangeMax ?? 0) - low;
  return span === 0 ? 0 : ((joint.position ?? 0) - low) / span;
}


export interface FrameInfo {
  id: bigint;
  /** Station wall-clock time, in milliseconds. */
  timeMs: number;
  entries: number;
  /** What is said of the entries whose pointer changed but whose payload could not be read, each by its name; null where there is none. */
  failed: string | null;
  /** What is said of the entries of a type this console has no decoder for, each by its name: what they carry is not shown, and nothing failed. Null where there is none. */
  undecodable: string | null;
}

/**
 * The station this console is attached to, and everything learned from it.
 * Reactive fields are Svelte 5 state; the catalogue and the live buffers are
 * plain objects polled by the HUD loop, so fifty frames a second cost nothing
 * in reactivity.
 */
export class StationSession {
  readonly client = new StationClient();
  readonly catalogue = new SignalCatalogue();

  status = $state<StationStatus>('idle');
  stats = $state<StationStats | null>(null);
  problem = $state<StationProblem | null>(null);
  endpoint = $state<StationEndpoint | null>(null);
  frame = $state<FrameInfo | null>(null);
  /** When the newest frame arrived, on this machine's clock; zero before one has. */
  private frameAt = 0;
  /** The connection is up, but the station has not recorded any state yet. */
  waiting = $state(false);
  /** Increases whenever the catalogue changes; read `catalogue` when it does. */
  catalogueVersion = $state(0);
  /** Signals shown as lanes, in pin order. */
  pinned = $state<string[]>([]);
  /**
   * Whether the lanes are the console's own choice: the signals that move the
   * most, pinned once enough of the station's frames have been seen. True
   * from the start, false once a person or an agent pins or unpins a lane or
   * says them whole, and true again where they are left to the console
   * (`lanesToConsole`).
   */
  lanesAutomatic = $state(true);

  /** Robots seen in the latest frame, by the queue that carries their joints. The HUD loop reads this, so it is not reactive. */
  readonly robots = new Map<string, RobotSample>();
  /** Increases when a robot appears. */
  robotVersion = $state(0);
  /**
   * Whether the station has read its arms' servos off a bus. From then on a queue of joints is what a model infers,
   * not an arm, and is not drawn: a frame that happens to carry no reading does not bring it back.
   */
  private armsOnBuses = false;

  /**
   * The bench: what the station has on it and what each thing is taken to be,
   * with room for what a person or an agent says instead. It is given every
   * frame here and is not reactive, so it is read in the loop; `describe`,
   * `facts`, `resolved`, `config` and `apply` are what an agent would use.
   */
  readonly bench = new Bench(windowStorage());
  /** Increases when the bench changes: a bus, a camera, the mirroring, or what was said about it. */
  benchVersion = $state(0);

  /** What each camera's stream says of itself, by camera key. Written from the HUD, read by the loop; not reactive. */
  private readonly cameraSaid = new Map<string, { status: CameraStatus; info: CameraInfo }>();
  /** What each thermal camera's stream says of itself, whether its picture is held at a frame as it was recorded, and what its newest picture is, by camera key; the same way. */
  private readonly thermalSaid = new Map<string, { status: ThermalStatus | null; held: ThermalHeld | null; picture: ThermalPicture | null }>();

  /** Notes what a camera's stream said, as the HUD reports it. */
  noteCamera(key: string, status: CameraStatus, info: CameraInfo): void {
    this.cameraSaid.set(key, { status, info });
  }

  cameraStatus(key: string): CameraStatus | null {
    return this.cameraSaid.get(key)?.status ?? null;
  }

  /** What a camera said of itself, where its stream has: its name, its frame size, the formats it can be set to. */
  cameraInfo(key: string): CameraInfo | null {
    return this.cameraSaid.get(key)?.info ?? null;
  }

  /** Notes what a thermal camera's stream said of itself, and whether its picture is held at a frame as it was recorded, as the HUD reports it. */
  noteThermal(key: string, status: ThermalStatus, held: ThermalHeld | null = null): void {
    this.thermalSaid.set(key, { picture: null, ...this.thermalSaid.get(key), status, held });
  }

  /** Notes a thermal camera's picture as last drawn: what it measures in degrees where the camera is calibrated, and where its frame is from. */
  noteThermalReads(key: string, picture: ThermalPicture | null): void {
    this.thermalSaid.set(key, { status: null, held: null, ...this.thermalSaid.get(key), picture });
  }

  thermalStatus(key: string): ThermalStatus | null {
    return this.thermalSaid.get(key)?.status ?? null;
  }

  /** How a thermal camera's picture comes to be held at a frame as it was recorded: being read, shown, or not readable; null while it shows live frames. */
  thermalHeld(key: string): ThermalHeld | null {
    return this.thermalSaid.get(key)?.held ?? null;
  }

  /** A thermal camera's picture as last drawn; null until one is. */
  thermalPicture(key: string): ThermalPicture | null {
    return this.thermalSaid.get(key)?.picture ?? null;
  }

  private framesSeen = 0;
  /** The addresses being tried for the station, and the count that says whether an answer is still wanted. */
  private probeRun: ProbeRun | null = null;
  private probeGeneration = 0;
  private meshNodeId: string | null = null;
  private readonly buffers = new Map<string, SeriesBuffer>();
  private pinnedByQueue = new Map<string, Array<{ id: string; path: string }>>();

  constructor() {
    this.client.on('status', (status) => {
      this.status = status;
    });
    this.client.on('stats', (stats) => {
      this.stats = stats;
    });
    this.client.on('problem', (problem) => {
      this.problem = problem;
    });
    this.client.on('waiting', () => {
      this.waiting = true;
    });
    this.client.on('frame', (frame) => {
      this.onFrame(frame);
    });
  }

  /** Connects to a station. Returns why it could not, or null once its addresses are being tried. */
  connect(address: string): string | null {
    if (isMeshStationAddress(address)) {
      let parsedMesh;
      try {
        parsedMesh = parseMeshStationAddress(address);
      } catch (error) {
        if (error instanceof InvalidStationAddress) {
          this.problem = { kind: 'invalid-address', message: error.message, fatal: true };
          return error.message;
        }
        throw error;
      }
      const openMesh = typeof window === 'undefined' ? undefined : window.cockpit?.openMeshStation;
      if (!openMesh) {
        const message = 'mesh:// station addresses require the NormaCore Cockpit desktop app (or mesh-node proxy).';
        this.problem = { kind: 'invalid-address', message, fatal: true };
        return message;
      }

      this.probeGeneration += 1;
      const generation = this.probeGeneration;
      this.probeRun?.stop();
      this.probeRun = null;
      if (this.meshNodeId !== null && this.meshNodeId !== parsedMesh.nodeId) {
        window.cockpit?.closeMeshStation?.(this.meshNodeId);
      }
      this.meshNodeId = parsedMesh.nodeId;
      this.client.disconnect();
      this.reset();
      this.endpoint = null;
      this.stats = null;
      this.problem = null;
      this.status = 'connecting';

      void openMesh(parsedMesh.uri).then(
        (tunnel) => {
          if (generation !== this.probeGeneration) {
            return;
          }
          try {
            const endpoint: StationEndpoint = {
              ...parseStationAddress(tunnel.wsUrl),
              label: tunnel.label || parsedMesh.label,
            };
            this.endpoint = endpoint;
            this.client.connect(endpoint.url);
          } catch (error) {
            this.problem = {
              kind: 'invalid-address',
              message: error instanceof Error ? error.message : String(error),
              fatal: true,
            };
            this.status = 'disconnected';
          }
        },
        (error: unknown) => {
          if (generation !== this.probeGeneration) {
            return;
          }
          this.problem = {
            kind: 'invalid-address',
            message: error instanceof Error ? error.message : String(error),
            fatal: true,
          };
          this.status = 'disconnected';
        },
      );
      return null;
    }

    let candidates: StationEndpoint[];
    try {
      candidates = stationCandidates(address);
    } catch (error) {
      if (error instanceof InvalidStationAddress) {
        this.problem = { kind: 'invalid-address', message: error.message, fatal: true };
        return error.message;
      }
      throw error;
    }
    const primary = candidates[0]!;
    this.probeGeneration += 1;
    const generation = this.probeGeneration;
    this.probeRun?.stop();
    this.probeRun = null;
    if (this.meshNodeId !== null) {
      const oldMeshId = this.meshNodeId;
      this.meshNodeId = null;
      if (typeof window !== 'undefined') {
        window.cockpit?.closeMeshStation?.(oldMeshId);
      }
    }
    this.client.disconnect();
    this.reset();
    this.endpoint = primary;
    this.stats = null;
    this.problem = null;
    this.status = 'connecting';

    // The addresses are tried at once; the one that answers is connected to, and the rest are let go.
    const run = probeStation(candidates);
    this.probeRun = run;
    void run.result.then((found) => {
      if (generation !== this.probeGeneration) {
        return;
      }
      this.probeRun = null;
      // Nothing answered: keep trying the first candidate, as the console did before it guessed.
      const endpoint = found ?? primary;
      this.endpoint = endpoint;
      try {
        this.client.connect(endpoint.url);
      } catch (error) {
        this.problem = { kind: 'invalid-address', message: error instanceof Error ? error.message : String(error), fatal: true };
        this.status = 'disconnected';
      }
    });
    return null;
  }

  disconnect(): void {
    this.probeGeneration += 1;
    this.probeRun?.stop();
    this.probeRun = null;
    if (this.meshNodeId !== null) {
      const oldMeshId = this.meshNodeId;
      this.meshNodeId = null;
      if (typeof window !== 'undefined') {
        window.cockpit?.closeMeshStation?.(oldMeshId);
      }
    }
    this.client.disconnect();
    this.endpoint = null;
  }

  /**
   * True while the station is connected and a frame arrived recently enough
   * to act on. The window is generous: a busy station may report only a few
   * times a second, and a stale frame is told apart from a lost station by
   * `status` and `frameAgeMs`, not by this alone.
   */
  fresh(): boolean {
    return this.status === 'connected' && this.frame !== null && Date.now() - this.frameAt < 1500;
  }

  /** How long ago the newest frame arrived, in milliseconds; null before one has. */
  frameAgeMs(): number | null {
    return this.frame === null ? null : Math.max(0, Date.now() - this.frameAt);
  }

  /** Live samples of one signal, newest last. */
  buffer(id: string): SeriesBuffer {
    let buffer = this.buffers.get(id);
    if (!buffer) {
      buffer = new SeriesBuffer(BUFFER_CAPACITY);
      this.buffers.set(id, buffer);
    }
    return buffer;
  }

  /**
   * Told of each change to the lanes, once it is made: the signals, and
   * whether they were pinned, unpinned, said whole, left to the console
   * again (`automatic`, with the ones it chose at once, if it could), or
   * chosen by the session itself as the station's frames came in. Set by
   * whoever keeps an account of changes.
   */
  onLanes: ((ids: string[], how: LanesHow) => void) | null = null;

  /**
   * What a signal is shown by, in its lane and in the Signals list: a
   * servo's reading in the bench's words ("Lamp shoulder"), and any other
   * signal by the name the catalogue has for it, or its path. It follows the
   * bench: a robot given another label is another name for its readings.
   */
  labelOf(signal: SignalInfo): string {
    return signalLabel(signal, this.bench.resolved.robots);
  }

  /** A signal by its id, as a sentence names it: what it is shown by, or the id itself for one the station has not shown. */
  nameOf(id: string): string {
    const signal = this.catalogue.get(id);
    return signal ? this.labelOf(signal) : id;
  }

  pin(id: string): boolean {
    if (this.pinned.includes(id) || this.pinned.length >= MAX_LANES || !this.catalogue.target(id)) {
      return false;
    }
    this.pinned = [...this.pinned, id];
    // The lanes are as someone said from here on: the ones the console chose stay, and it chooses no more.
    this.lanesAutomatic = false;
    this.rebuildIndex();
    this.onLanes?.([id], 'pinned');
    return true;
  }

  unpin(id: string): void {
    if (!this.pinned.includes(id)) {
      return;
    }
    this.pinned = this.pinned.filter((pinned) => pinned !== id);
    this.lanesAutomatic = false;
    this.rebuildIndex();
    this.onLanes?.([id], 'unpinned');
  }

  /**
   * Leaves the lanes to the console again: the ones that were said go, and
   * it chooses anew, at once where it has seen enough of the station's
   * frames and otherwise once it has. What it chooses now may not be what it
   * chose before: the signals that move the most are others as a day goes
   * on. False where the lanes are the console's choice already.
   */
  lanesToConsole(): boolean {
    if (this.lanesAutomatic) {
      return false;
    }
    this.lanesAutomatic = true;
    this.pinned = this.framesSeen >= AUTO_PIN_AFTER_FRAMES ? this.busiestSignals() : [];
    this.rebuildIndex();
    this.onLanes?.([...this.pinned], 'automatic');
    return true;
  }

  /**
   * Says the lanes whole, in their order, as they were said before: a signal
   * the station has not shown is left out, and no more are taken than there
   * is room for. False where the lanes are said so already.
   */
  setLanes(ids: readonly string[]): boolean {
    const lanes = [...new Set(ids)].filter((id) => this.catalogue.target(id)).slice(0, MAX_LANES);
    if (!this.lanesAutomatic && lanes.length === this.pinned.length && lanes.every((id, index) => id === this.pinned[index])) {
      return false;
    }
    this.lanesAutomatic = false;
    this.pinned = lanes;
    this.rebuildIndex();
    this.onLanes?.([...lanes], 'said');
    return true;
  }

  togglePin(id: string): void {
    if (this.pinned.includes(id)) {
      this.unpin(id);
    } else {
      this.pin(id);
    }
  }

  /** The lane colour of a pinned signal; it follows the pin order. */
  colorOf(id: string, laneColors: readonly number[]): number {
    const index = this.pinned.indexOf(id);
    return laneColors[(index < 0 ? 0 : index) % laneColors.length]!;
  }

  private reset(): void {
    this.catalogue.reset();
    this.buffers.clear();
    this.pinnedByQueue.clear();
    this.pinned = [];
    // Another station's lanes are the console's to choose, whatever was said of the one before.
    this.lanesAutomatic = true;
    this.robots.clear();
    this.robotVersion += 1;
    this.armsOnBuses = false;
    this.bench.forgetStation();
    this.benchVersion += 1;
    this.cameraSaid.clear();
    this.thermalSaid.clear();
    this.frame = null;
    this.waiting = false;
    this.framesSeen = 0;
    this.catalogueVersion += 1;
  }

  /**
   * Draws the bench as it was just said to be: a robot hidden or shown, put
   * elsewhere or named otherwise. The bench is otherwise followed with each
   * frame from the station, so a change made between frames, or while none
   * come, would wait for the next one, or never be drawn.
   */
  benchEdited(): void {
    this.benchVersion += 1;
    this.followBench();
  }

  /** Puts the bench's robots among those drawn, and takes away the ones gone; each is posed by the servos of its bus. */
  private followBench(): void {
    const drawn = new Set(this.bench.resolved.robots.filter((robot) => robot.device && !robot.hidden).map((robot) => robot.key));
    for (const key of [...this.robots.keys()]) {
      if (isRobotKey(key) && !drawn.has(key)) {
        this.robots.delete(key);
        this.robotVersion += 1;
      }
    }
    for (const key of drawn) {
      if (!this.robots.has(key)) {
        // In with an empty pose, which the next lines fill: a robot is known before its servos are read.
        this.robots.set(key, { joints: [] });
        this.robotVersion += 1;
      }
    }
    this.poseBench();
  }

  private poseBench(): void {
    for (const key of this.robots.keys()) {
      const robot = isRobotKey(key) ? this.bench.robot(key) : null;
      if (!robot || robot.bus === null) {
        continue;
      }
      this.robots.set(key, {
        joints: this.bench.poseOf(robot).map((positionNorm, joint) => {
          const motor = robot.bus!.motors.find((candidate) => candidate.id === robot.jointMotors[joint]);
          return { positionNorm, position: motor?.live?.position ?? 0, rangeMin: motor?.range.min ?? 0, rangeMax: motor?.range.max ?? 0 };
        }),
      });
    }
  }

  private rebuildIndex(): void {
    const index = new Map<string, Array<{ id: string; path: string }>>();
    for (const id of this.pinned) {
      const target = this.catalogue.target(id);
      if (!target) {
        continue;
      }
      const group = index.get(target.queueId) ?? [];
      group.push({ id, path: target.path });
      index.set(target.queueId, group);
    }
    this.pinnedByQueue = index;
  }

  private onFrame(frame: Frame): void {
    this.frameAt = Date.now();
    const timeMs = stampToMs(frame.localStampNs) ?? Date.now();
    if (this.catalogue.ingest(frame) > 0) {
      this.catalogueVersion += 1;
    }
    this.waiting = false;
    if (this.bench.noteFrame(frame)) {
      this.benchVersion += 1;
    }
    // Every frame, not only one that changed the bench: what a robot is may become known after it was first seen,
    // and what was said about the bench may change on its own.
    this.followBench();
    this.armsOnBuses ||= this.bench.facts.servoDevices.some((device) => device.buses.some((bus) => bus.motors.some((motor) => motor.live !== null)));

    const failed: QueueSaid[] = [];
    const undecodable: QueueSaid[] = [];
    for (const entry of frame.entries) {
      // Judged as the agent's reads judge it (`queueState`), so the screen and what is wrong say the same.
      const state = queueState(entry);
      if (state === 'failed') {
        failed.push({ id: entry.queueId, type: typeName(entry.queueType) });
      } else if (state === 'undecodable') {
        undecodable.push({ id: entry.queueId, type: typeName(entry.queueType) });
      }
      if (!entry.data) {
        continue;
      }
      if (isNormvlaQueue(entry.queueId) && this.armsOnBuses) {
        // A station that reads its servos off a bus reports its arms through it: a queue of joints beside it is what a
        // model infers. Only the sample station reports its arm as such a queue, with a bus that gives ranges alone.
        if (this.robots.delete(entry.queueId)) {
          this.robotVersion += 1;
        }
      } else if (isNormvlaQueue(entry.queueId)) {
        const joints = (entry.data as normvla.Frame).joints;
        if (!this.robots.has(entry.queueId) && joints.length > 0) {
          this.robotVersion += 1;
        }
        this.robots.set(entry.queueId, {
          joints: joints.map((joint) => ({
            positionNorm: normalised(joint),
            position: joint.position ?? 0,
            rangeMin: joint.rangeMin ?? 0,
            rangeMax: joint.rangeMax ?? 0,
          })),
        });
      }
      const signals = this.pinnedByQueue.get(entry.queueId);
      if (!signals) {
        continue;
      }
      for (const signal of signals) {
        const value = pickReading(entry.queueId, entry.queueType, entry.data, signal.path);
        if (value !== null) {
          this.buffer(signal.id).push(timeMs, value);
        }
      }
    }

    // Each is said by its name among the station's queues, and in the words what is wrong has for it.
    const among = failed.length + undecodable.length > 0 ? frame.entries.map((entry) => entry.queueId) : [];
    this.frame = {
      id: frame.id,
      timeMs,
      entries: frame.entries.length,
      failed: failed.length > 0 ? `${queuesSaid(failed, among)} could not be read in the latest frame` : null,
      undecodable: undecodable.length > 0 ? undecodableSaid(undecodable, among) : null,
    };
    this.framesSeen += 1;
    // The console chooses once it has seen enough, where the lanes are its to choose: nobody has said them, or they were left to it again.
    if (this.framesSeen === AUTO_PIN_AFTER_FRAMES && this.lanesAutomatic) {
      this.pinTheBusiestSignals();
    }
  }

  /** The signals that moved the most, the busiest first (`lanesByThemselves`): what the console pins where the lanes are its choice. */
  private busiestSignals(): string[] {
    return lanesByThemselves(this.catalogue.list(), AUTO_PIN_LANES).map((signal) => signal.id);
  }

  /** Lanes appear by themselves: the signals that moved the most go first. */
  private pinTheBusiestSignals(): void {
    this.pinned = this.busiestSignals();
    this.rebuildIndex();
    if (this.pinned.length > 0) {
      this.onLanes?.([...this.pinned], 'chosen');
    }
    // The lanes were chosen late enough for the catalogue to know their ranges;
    // their traces fill from here on.
  }
}

export const session = new StationSession();
