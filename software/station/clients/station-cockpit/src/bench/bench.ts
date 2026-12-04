import { readFacts, NO_FACTS, structureOf, type FrameLike, type StationFacts } from './facts.ts';
import { applyOperations, describeBench, EMPTY_BENCH, parseBench, resolveBench, type BenchConfig, type ResolvedBench, type ResolvedRobot } from './document.ts';
import { servoNorm } from './servo.ts';
import { History } from '../layout/history.ts';

/**
 * The bench of one station as its frames come in: what the station has, what
 * each thing is taken to be, and what has been said about it instead. The
 * session gives it every frame; a person, a script or an agent reads it with
 * `describe` and changes it with `apply`. There is no Svelte and no window
 * here: the storage it keeps the configuration in is given to it.
 */

/** Somewhere to keep the configuration of a bench between runs. */
export interface BenchStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** How a camera's queue has moved since the camera was first listed. */
export interface CameraFlow {
  /** New frames seen. */
  frames: number;
  /** Over this many seconds. */
  seconds: number;
  /** A lower bound on the camera's frame rate: the station lists its queues far less often than a camera records. Null until two frames were seen. */
  perSecond: number | null;
}

const STORAGE_PREFIX = 'normacore-cockpit.bench.';
/** The configuration is kept for a bench, not an address: by what is on it. */
function identityOf(facts: StationFacts): string | null {
  const what = [
    ...facts.servoDevices.flatMap((device) => device.buses).map((bus) => bus.adapter ?? `${bus.device}${bus.port}`),
    ...facts.cameras.map((camera) => camera.id),
  ].sort();
  if (what.length === 0) {
    return null;
  }
  // FNV-1a: short, and the same however the order of the buses moves about.
  let hash = 0x811c9dc5;
  for (const character of what.join('|')) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export class Bench {
  private factsValue: StationFacts = NO_FACTS;
  private resolvedValue: ResolvedBench = resolveBench(NO_FACTS, EMPTY_BENCH);
  private configValue: BenchConfig = EMPTY_BENCH;
  /** What the facts took work to change, as last resolved. */
  private structure = '';
  /** The motor ids each bus has shown, by bus: a bus that loses a servo is still read as the robot it showed most of. */
  private readonly seen = new Map<string, Set<number>>();
  private readonly lastPose = new Map<string, number[]>();
  private readonly flows = new Map<string, { pointer: string | null; frames: number; sinceMs: number | null; untilMs: number | null }>();
  private storedAs: string | null = null;
  /** Why the kept configuration could not be used, if it could not. */
  private loadedProblems: string[] = [];
  /** Every configuration the bench had in turn, so that what was said can be taken back. */
  private history = new History<BenchConfig>(EMPTY_BENCH);

  constructor(private readonly storage: BenchStorage | null = null) {}

  /** Everything the latest frame said about the station. */
  get facts(): StationFacts {
    return this.factsValue;
  }

  /** The bench as it stands: the station, the defaults and the configuration put together. */
  get resolved(): ResolvedBench {
    return this.resolvedValue;
  }

  /** What has been said about the bench, as data. */
  get config(): BenchConfig {
    return this.configValue;
  }

  /** The bench in words. */
  describe(): string {
    return describeBench(this.resolvedValue, this.factsValue);
  }

  /**
   * Gives the bench a frame. Returns true when what the bench is changed: a
   * bus, a motor, a camera, the mirroring or the configuration. A servo that
   * moved is no change to what the bench is, but it is read: each robot's bus
   * in `resolved` is the one this frame reports.
   */
  noteFrame(frame: FrameLike): boolean {
    const facts = readFacts(frame);
    this.factsValue = facts;
    for (const bus of facts.servoDevices.flatMap((device) => device.buses)) {
      const shown = this.seen.get(bus.key) ?? new Set<number>();
      for (const motor of bus.motors) {
        shown.add(motor.id);
      }
      this.seen.set(bus.key, shown);
    }
    for (const camera of facts.cameras) {
      const flow = this.flows.get(camera.id);
      if (!flow) {
        this.flows.set(camera.id, { pointer: camera.pointer, frames: 0, sinceMs: facts.timeMs, untilMs: facts.timeMs });
      } else {
        if (camera.pointer !== null && camera.pointer !== flow.pointer) {
          flow.frames += camera.pointer === null ? 0 : 1;
        }
        flow.pointer = camera.pointer ?? flow.pointer;
        flow.untilMs = facts.timeMs ?? flow.untilMs;
      }
    }
    const structure = structureOf(facts);
    if (structure === this.structure) {
      // Nothing is resolved again for a reading that moved; the buses and cameras are swapped for this frame's.
      this.refresh();
      return false;
    }
    const first = this.structure === '';
    this.structure = structure;
    if (first) {
      this.load();
    }
    this.resolve();
    return true;
  }

  /**
   * Makes the operations. Returns what could not be made, in words; those are
   * skipped and the rest stand. What the bench was is kept, to be taken back.
   * A mount may name a link of its robot's description: it is checked against
   * the links the console knows of the robot as it stands.
   */
  apply(operations: Parameters<typeof applyOperations>[1]): string[] {
    const made = applyOperations(this.configValue, operations, (key) => this.resolvedValue.robots.find((robot) => robot.key === key)?.device?.links ?? null);
    if (made.problems.length > 0 && made.config === this.configValue) {
      return made.problems;
    }
    const before = { config: this.configValue, resolved: this.resolvedValue };
    this.configValue = made.config;
    this.history.set(made.config);
    this.resolve();
    this.save();
    if (JSON.stringify(before.config) !== JSON.stringify(made.config)) {
      this.onChange?.('said', before);
    }
    return made.problems;
  }

  /**
   * Says the whole of what is said about the bench at once, as it was said
   * before: how a bench is put back as it stood. False where that is what
   * is said of it already.
   */
  put(config: BenchConfig): boolean {
    if (JSON.stringify(config) === JSON.stringify(this.configValue)) {
      return false;
    }
    const before = { config: this.configValue, resolved: this.resolvedValue };
    this.configValue = config;
    this.history.set(config);
    this.resolve();
    this.save();
    this.onChange?.('said', before);
    return true;
  }

  /**
   * Told of each change to what was said about the bench, once it is made,
   * with the bench as it was before: by operations, by taking one back, or by
   * putting one again. Set by whoever keeps an account of changes; what the
   * station says of itself is not one.
   */
  onChange: ((how: 'said' | 'taken back' | 'put again', before: { config: BenchConfig; resolved: ResolvedBench }) => void) | null = null;

  /** Whether what was said about the bench can be taken back, or put again. */
  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  /** Takes the last change to the bench back; false where there is none. */
  undo(): boolean {
    const before = { config: this.configValue, resolved: this.resolvedValue };
    if (!this.history.undo()) {
      return false;
    }
    this.configValue = this.history.current;
    this.resolve();
    this.save();
    this.onChange?.('taken back', before);
    return true;
  }

  /** Puts back the last change taken back; false where there is none. */
  redo(): boolean {
    const before = { config: this.configValue, resolved: this.resolvedValue };
    if (!this.history.redo()) {
      return false;
    }
    this.configValue = this.history.current;
    this.resolve();
    this.save();
    this.onChange?.('put again', before);
    return true;
  }

  /** The configuration as it came out, and what was wrong in the one that was kept. */
  configProblems(): readonly string[] {
    return this.loadedProblems;
  }

  /** Forgets the station, as when the console connects to another. What was said about a bench is kept where it is stored. */
  forgetStation(): void {
    this.factsValue = NO_FACTS;
    this.structure = '';
    this.configValue = EMPTY_BENCH;
    this.seen.clear();
    this.lastPose.clear();
    this.flows.clear();
    this.storedAs = null;
    this.loadedProblems = [];
    this.history = new History(this.configValue);
    this.resolve();
  }

  /** A robot by its key. */
  robot(key: string): ResolvedRobot | null {
    return this.resolvedValue.robots.find((robot) => robot.key === key) ?? null;
  }

  /**
   * Where a robot's servos are, one number per joint in the order of its
   * description: 0 at the bottom of a servo's range and 1 at the top. A servo
   * that is not answering keeps where it last was.
   */
  poseOf(robot: ResolvedRobot): number[] {
    const before = this.lastPose.get(robot.key) ?? [];
    const pose = robot.jointMotors.map((id, joint) => {
      const motor = robot.bus.motors.find((candidate) => candidate.id === id);
      return motor?.live ? servoNorm(motor.live.position, motor.range) : (before[joint] ?? 0.5);
    });
    this.lastPose.set(robot.key, pose);
    return pose;
  }

  /** How a camera's queue has moved. Null for a camera the station does not have. */
  cameraFlow(key: string): CameraFlow | null {
    const camera = this.factsValue.cameras.find((candidate) => `camera:${candidate.id}` === key);
    const flow = camera ? this.flows.get(camera.id) : undefined;
    if (!camera || !flow) {
      return null;
    }
    const seconds = flow.sinceMs !== null && flow.untilMs !== null ? (flow.untilMs - flow.sinceMs) / 1000 : 0;
    return { frames: flow.frames, seconds, perSecond: flow.frames > 0 && seconds > 0 ? flow.frames / seconds : null };
  }

  private resolve(): void {
    this.resolvedValue = resolveBench(this.factsValue, this.configValue, this.seen);
  }

  /**
   * The bench as it was resolved, with every bus and camera as the latest
   * frame reads them. It was left as the frame that last changed the bench
   * had them, and a robot posed from its bus (`poseOf`) stood still in the
   * first pose it was read in, for as long as the station ran.
   */
  private refresh(): void {
    const buses = new Map(this.factsValue.servoDevices.flatMap((device) => device.buses).map((bus) => [bus.key, bus] as const));
    const cameras = new Map(this.factsValue.cameras.map((camera) => [camera.id, camera] as const));
    this.resolvedValue = {
      ...this.resolvedValue,
      robots: this.resolvedValue.robots.map((robot) => {
        const bus = buses.get(robot.bus.key);
        return bus ? { ...robot, bus } : robot;
      }),
      cameras: this.resolvedValue.cameras.map((camera) => {
        const read = cameras.get(camera.camera.id);
        return read ? { ...camera, camera: read } : camera;
      }),
    };
  }

  private load(): void {
    const identity = identityOf(this.factsValue);
    this.loadedProblems = [];
    if (!this.storage || identity === null) {
      return;
    }
    const kept = this.storage.get(STORAGE_PREFIX + identity);
    this.storedAs = identity;
    if (kept === null) {
      return;
    }
    let read: unknown;
    try {
      read = JSON.parse(kept);
    } catch {
      this.loadedProblems = ['the kept configuration is not JSON, so the bench starts from its defaults'];
      return;
    }
    const { config, problems } = parseBench(read);
    const before = this.configValue;
    this.configValue = config;
    this.history = new History(config);
    this.loadedProblems = problems;
    this.onLoaded?.(before);
  }

  /**
   * Told once the bench has read the configuration that was kept for it,
   * with the one it had until then: the station has shown what is on it, and
   * what was said of this bench in another run takes the place of whatever
   * the bench had before it knew which it was. No change: nobody said it
   * now. Set by whoever keeps what the bench was said to be.
   */
  onLoaded: ((before: BenchConfig) => void) | null = null;

  private save(): void {
    if (!this.storage || this.storedAs === null) {
      return;
    }
    this.storage.set(STORAGE_PREFIX + this.storedAs, JSON.stringify(this.configValue));
  }
}
