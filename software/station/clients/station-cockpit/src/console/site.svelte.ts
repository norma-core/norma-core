import { bytesToId, drivers, type CameraInfo, type CameraStatus, type IndexEntry, type ThermalStatus } from '@normacore/station-client';
import { formatClock, formatTick, rangeWithUnit, withUnit } from '../lib/format.ts';
import { stampToMs } from '../session/catalogue.ts';
import type { SignalTarget } from '../session/catalogue.ts';
import { StationSession } from '../session/station.svelte.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import { loadWindow, type SeriesSlice } from '../timeline/history.ts';
import { readDogzillaInference, streamOf, type DogzillaFacts } from '../bench/facts.ts';
import { fieldOf, fieldSaid, type FieldOfView } from '../bench/field.ts';
import { isRobotKey } from '../bench/place.ts';
import { DEFAULT_CAMERA, defaultViewCamera, type ViewCamera } from '../layout/views.ts';
import { deviceFor, type RobotDevice } from '../robot/identify.ts';
import { dogzillaBody, dogzillaPose, type RobotBody } from '../robot/dogzilla.ts';
import { loadRobot, type RobotSink } from '../robot/loader.ts';
import { meshFiles, type Joint } from '../robot/urdf.ts';
import type { CameraInput, LaneInput, RobotInput, SiteSight, StatusInput, ThermalInput, TimelineInput } from '../hud/scene.ts';
import type { HudTheme } from '../hud/theme.ts';
import type { ThermalHeld, ThermalPicture } from '../hud/protocol.ts';
import { BufferSource, SliceSource, sampleTrace, TRACE_SAMPLES } from './trace.ts';
import { steady } from '../hud/steady.ts';
import { qualified } from './sites.ts';
import type { ChangeLog } from './changes.ts';
import { benchChanged, benchGlideMs, lanesSaid, orbitSaid } from './changed.ts';
import { nameFor } from '../agent/names.ts';

const WINDOW_SAMPLES = 240;
/** Lanes the HUD has room for at most in one site; a row of the trace grid each. */
const MAX_LANES = 8;
const LOAD_DEBOUNCE_MS = 220;
/** While following, an older window is refilled from history this often. */
const FOLLOW_REFRESH_MS = 5_000;
/** How long after a robot's description failed to read it is asked for again. */
const ROBOT_RETRY_MS = 5_000;

export type RobotStatus = 'loading' | 'ready' | 'failed' | 'unknown';

/**
 * A robot the console draws, and how far it has got reading it. State,
 * because the panel shows it.
 */
export class RobotEntry {
  status = $state<RobotStatus>('loading');
  /** Whether a console has asked for it: the first one's reading is the one shown. */
  asked = false;
  /** Whether its description is being waited for, before any of it is asked for. */
  pending = false;
  /** Whether the station's description of it arrived: a mesh that fails after that cannot be fixed by reading it again. */
  described = false;
  /** Meshes received, of those the description refers to. */
  loaded = $state(0);
  total = $state(0);
  error = $state<string | null>(null);
  /** When a failed description may be asked for again; 0 until it fails. */
  retryAt = 0;
  /**
   * The joints of its description, once it has been read: where each begins
   * and ends. The description itself goes to whoever draws the robot; these
   * stay here, since an angle is said from them (`bench/degrees.ts`) and
   * whoever says one is on this side.
   */
  joints: readonly Joint[] | null = null;

  constructor(
    /** The robot as the console names it across sites: its site's id, and its key in that site. */
    readonly id: string,
    /** The robot's key within its site: the queue that carries its joints, or its bus. */
    readonly key: string,
    /** The robot it is taken to be; null when no described robot has that many servos. */
    public device: RobotDevice | null,
    readonly label: string,
  ) {}
}

/**
 * One site: a station with its own bench and its own recording, and
 * everything the console learned from it. A console shows several (`ConsoleModel`),
 * one per station it is attached to; each keeps its own timeline, its own
 * signal pins, its own robots and its own held thermal frames, and knows
 * nothing of the others. What belongs to the site goes, across sites, by a
 * key qualified with the site's id, since a robot's or a camera's key is
 * unique within its station only.
 */
export class SiteModel {
  /** What a tree can place in the site: the cameras the bench shows, and the robots the console draws. As the default tree is made from. */
  devices(): { cameras: string[]; thermals: string[]; robots: string[] } {
    const shown = this.session.bench.resolved.cameras.filter((camera) => !camera.hidden);
    return {
      cameras: shown.filter((camera) => streamOf(camera.camera) === 'video').map((camera) => camera.key),
      thermals: shown.filter((camera) => streamOf(camera.camera) === 'thermal').map((camera) => camera.key),
      robots: [...this.session.robots.keys()],
    };
  }

  /** Gives the site its part of the grid the GPU reads, shared with the console's other sites; its lanes' values go in it, a row each. */
  setGrid(grid: Float32Array): void {
    this.grid = grid;
    this.rows.length = 0;
  }

  /** History of the visible window, by signal id. The HUD loop reads it, so it is not reactive. */
  private windowSeries = new Map<string, SeriesSlice>();
  private loadedKey = '';
  private wantedKey = '';
  private loadAt = 0;
  private loadGeneration = 0;
  private connected = false;
  private offStatus: (() => void) | null = null;
  /** True once history for a window has been read; only then are the traces whole. State, because boards wait on it. */
  windowLoaded = $state(false);
  /**
   * Whether a person has allowed agents to move this site's servos. Off until
   * they say so, and off again whenever the station is not connected.
   */
  motionAllowed = $state(false);
  /** What an agent's last move or release did, for the person watching. */
  motionNote = $state<string | null>(null);
  /**
   * The named view cameras of this site: what its bench views look through.
   * A camera is the console's, not the station's; a camera used by two views
   * moves both. The default `main` is the still view.
   */
  viewCameras = $state<Map<string, ViewCamera>>(new Map([[DEFAULT_CAMERA, defaultViewCamera()]]));
  // What a scene is made of, kept from one scene to the next: a scene builds
  // no lane, text or grid that the one before could hand it.
  private readonly lanes: LaneInput[] = [];
  /** The lanes' values across the window, one row of `TRACE_SAMPLES` per lane, in lane order: the site's part of the console's grid, until the console hands it one. */
  private grid: Float32Array = new Float32Array(MAX_LANES * TRACE_SAMPLES);
  private readonly rows: Float32Array[] = [];
  private readonly historySource = new SliceSource();
  private readonly liveSource = new BufferSource();
  private readonly sources = [this.historySource, this.liveSource];
  private readonly shown: Array<{ value: number | null; min: number; max: number; valueText: string; rangeText: string }> = [];
  /** The robots being drawn, by the key that carries their joints. */
  private readonly robots = new Map<string, RobotEntry>();

  constructor(
    readonly id: string,
    readonly label: string,
    /** The station's address, as it was given: what the console opens on again. */
    readonly address: string,
    readonly session = new StationSession(),
    readonly timeline = new Timeline(),
    /** One index entry of the station's recording, by frame id: the station's own, unless a test answers. */
    private readonly readIndex: (frameId: bigint) => Promise<IndexEntry> = (frameId) => session.client.history.readIndex(frameId),
    /** One decoded queue payload at a recorded pointer: the station's own, unless a test answers. */
    private readonly readPayload: (queueId: string, queueType: drivers.QueueDataType, ptr: Uint8Array) => Promise<unknown> = (queueId, queueType, ptr) =>
      session.client.history.readPayloads(queueId, queueType, [ptr]).then((list) => list[0] ?? null),
  ) {}

  /** The console's log of changes, once the site is in a console: what is done to the site is noted there. */
  private changes: ChangeLog | null = null;
  /** The views of the site's bench that look through a camera, by name, as the console's tree has them. */
  private viewsThrough: (camera: string) => string[] = () => [];

  /**
   * Has every change to the site noted in a console's log, from where it is
   * made: its bench, its lanes and its timeline tell of theirs, and Motion
   * and the view cameras are the site's own. `viewsThrough` says which of
   * its bench's views look through a camera: the tree is the console's.
   */
  logTo(changes: ChangeLog, viewsThrough: (camera: string) => string[]): void {
    this.changes = changes;
    this.viewsThrough = viewsThrough;
    const bench = this.session.bench;
    bench.onChange = (before) => {
      // A robot and a station camera are named as a call takes them: by the label the bench has for each now, where no other has the same.
      const named = (key: string): string => nameFor(key, isRobotKey(key) ? bench.resolved.robots : bench.resolved.cameras);
      changes.record(
        benchChanged(before.config, bench.config, named).map((changed) => ({ site: this.id, ...changed })),
        { glideMs: benchGlideMs(before.resolved, bench.resolved) },
      );
    };
    this.session.onLanes = (ids, how) => {
      // The lanes are named by their signals' ids, and the sentence beside them by what the lanes show; where there are none, it says what
      // became of them. Lanes that appear by themselves follow from the station's frames: nobody asked for them. Leaving them to the console
      // again is asked for, whether it chooses at once or has yet to see enough of the station.
      const said = lanesSaid(ids.map((id) => this.session.nameOf(id)), how);
      changes.record({ site: this.id, ...(ids.length > 0 ? { lanes: ids } : {}), said }, how === 'chosen' ? { by: 'station' } : {});
    };
    // A drag on the timeline is a change at every move of the pointer: a run, of which the log keeps what it came to.
    this.timeline.onChange = () => changes.record({ site: this.id, said: this.timelineSaid() }, { run: `timeline:${this.id}` });
  }

  /** What the site's timeline shows, as a change says it: live, or the cursor and the window, on the station's clock. */
  private timelineSaid(): string {
    const timeline = this.timeline;
    if (timeline.follow) {
      return `its timeline follows the station live, over ${Math.round(timeline.spanMs / 1000)} s`;
    }
    const window = `shows ${formatClock(timeline.window.startMs)} to ${formatClock(timeline.window.endMs)}`;
    return timeline.cursorMs === null
      ? `its timeline ${window} on the station's clock`
      : `its timeline is held at ${formatClock(timeline.cursorMs)} (${Math.round(timeline.cursorMs)} on the station's clock) and ${window}`;
  }

  /** Makes the timeline read this station's history and follow its connection. */
  start(): void {
    this.timeline.attach(this.session.client.history);
    this.offStatus = this.session.client.on('status', (status) => {
      // History can only be read once the connection is up.
      if (status === 'connected' && !this.connected) {
        void this.timeline.refreshOverview();
      }
      // A new connection means a new station or a new run: nothing learned before still applies.
      if (status !== 'connected') {
        this.loadedKey = '';
        this.wantedKey = '';
        // A station that is not connected cannot be moved, and a new one must be allowed again.
        if (this.motionAllowed) {
          this.changes?.record({ site: this.id, said: `Motion is withdrawn: the station is ${status}` }, { by: 'station' });
        }
        this.motionAllowed = false;
      }
      this.connected = status === 'connected';
    });
    // The station may have been connected before this console existed. The
    // client's own status is read, not the session's: `start` is called from an
    // effect, which must not come to depend on the connection and run again
    // each time it changes.
    this.connected = this.session.client.status === 'connected';
    if (this.connected) {
      void this.timeline.refreshOverview();
    }
  }

  stop(): void {
    this.offStatus?.();
    this.offStatus = null;
    this.timeline.detach();
  }

  /**
   * Allows or refuses agent motion for this site. Turning it off refuses new
   * moves and stops one already running; it does not release torque.
   */
  allowMotion(allowed: boolean): void {
    if (allowed !== this.motionAllowed) {
      this.changes?.record({ site: this.id, said: allowed ? 'Motion is allowed: an agent may move its servos' : 'Motion is withdrawn: an agent may not move its servos' });
    }
    this.motionAllowed = allowed;
    if (!allowed) {
      this.motionNote = null;
    }
  }

  /** Notes what an agent just did, for the person at the screen. */
  noteMotion(text: string): void {
    this.motionNote = text;
  }

  /**
   * What a station camera of the site takes in (`bench/field.ts`): its
   * frames' shape where it has shown one, a thermal camera's picture's
   * where one is drawn.
   */
  fieldOf(key: string): FieldOfView {
    const session = this.session;
    const status = session.cameraStatus(key);
    const current = session.cameraInfo(key)?.current ?? null;
    const picture = session.thermalPicture(key);
    return fieldOf(picture ?? (status?.width ? status : null) ?? current);
  }

  /** One of the site's view cameras, by name; `main` where none is named. */
  viewCamera(name = DEFAULT_CAMERA): ViewCamera | null {
    return this.viewCameras.get(name) ?? null;
  }

  /**
   * Puts a camera in the site's registry, or replaces the one of that name.
   * A view that looks through it goes from where its camera is to the new
   * orbit's first point in the time the orbit gives a move: that is when
   * the change is at rest, whatever the walk does after.
   */
  setViewCamera(camera: ViewCamera): void {
    const was = this.viewCameras.get(camera.name);
    this.viewCameras = new Map(this.viewCameras).set(camera.name, camera);
    if (was && JSON.stringify(was) === JSON.stringify(camera)) {
      return;
    }
    const views = this.viewsThrough(camera.name);
    // A camera that stands at a station camera walks nothing, and is there at once.
    const station = camera.through === undefined ? null : this.session.bench.resolved.cameras.find((one) => one.key === camera.through);
    const walk =
      camera.through === undefined ? orbitSaid(camera.orbit) : `stands at station camera ${station?.label ?? camera.through} and looks the way it looks, seeing ${fieldSaid(this.fieldOf(camera.through))}`;
    this.changes?.record(
      views.length > 0
        ? views.map((view) => ({ site: this.id, view, camera: camera.name, said: `looks through ${camera.name}, which ${walk}` }))
        : [{ site: this.id, camera: camera.name, said: `${was ? 'now' : 'made: it'} ${walk}` }],
      { glideMs: views.length > 0 && was && camera.through === undefined ? camera.orbit.travel * 1000 : 0 },
    );
  }

  /** Takes a camera out of the registry; the default `main` stays. */
  removeViewCamera(name: string): boolean {
    if (name === DEFAULT_CAMERA || !this.viewCameras.has(name)) {
      return false;
    }
    const next = new Map(this.viewCameras);
    next.delete(name);
    this.viewCameras = next;
    this.changes?.record({ site: this.id, camera: name, said: "taken out of the site's cameras" });
    return true;
  }

  /** Lets the station go, as when the site is taken out of the console. */
  close(): void {
    this.stop();
    this.session.disconnect();
  }

  /** One frame of the site: tell the timeline about the newest frame, and read history where the window needs it. */
  step(): void {
    if (this.session.frame) {
      this.timeline.noteFrame(this.session.frame);
    }
    this.scheduleWindowLoad();
    this.holdPictures();
  }

  /** The station's state as one word and the numbers an operator glances at. */
  statusInput(): StatusInput {
    const session = this.session;
    const stats = session.stats;
    const base = {
      fps: stats?.fps ?? null,
      rttMs: stats?.rttMs ?? null,
      frames: stats?.framesReceived ?? 0,
      label: session.endpoint?.label ?? '',
    };
    // A round trip that reads as a hair below zero is noise from the clock, not a negative time.
    const measured = { ...base, rttMs: base.rttMs === null ? null : Math.max(0, base.rttMs) };
    if (session.problem?.fatal) {
      return { ...measured, word: 'error', tone: 'danger' };
    }
    switch (session.status) {
      case 'connected':
        if (session.waiting || !session.frame) {
          return { ...measured, word: 'waiting', tone: 'connecting' };
        }
        return this.timeline.follow ? { ...measured, word: 'live', tone: 'live' } : { ...measured, word: 'paused', tone: 'paused' };
      case 'connecting':
        return { ...measured, word: 'connecting', tone: 'connecting' };
      case 'reconnecting':
        return { ...measured, word: 'reconnecting', tone: 'warn' };
      default:
        return { ...measured, word: 'offline', tone: 'idle' };
    }
  }

  /** Where the cursor is, for assistive technology: the time and the frame under it. */
  cursorText(): string {
    const { timeline } = this;
    if (timeline.cursorMs !== null) {
      const frame = timeline.extent ? timeline.extent.timeToId(timeline.cursorMs) : null;
      return `${formatClock(timeline.cursorMs)} · frame ${frame ?? '—'}`;
    }
    return timeline.follow ? 'following live' : formatClock(timeline.window.endMs);
  }

  /** The station's wall clock minus the console's, in milliseconds; null until the console has read it. It is what puts this site's recording beside another's on one band. */
  clockOffsetMs(): number | null {
    return this.session.stats?.clockOffsetMs ?? null;
  }

  /**
   * What the site shows, as a scene needs it: its status, its lanes and their
   * traces, its robots, its cameras and its timeline. Every key is the one
   * the site's own station knows the thing by, which is what a tree names;
   * the scene qualifies each with the site's id. What the tree says of the
   * site (where each thing goes, and what a thermal camera is drawn in) is
   * the console's to add (`ConsoleModel.compose`).
   */
  sight(theme: HudTheme): SiteSight {
    const { session, timeline } = this;
    const window = timeline.window;
    const paused = !timeline.follow;
    // Every pinned lane is composed; the scene shows as many as keep a readable height in the traces' rectangle.
    const lanes = this.lanes;
    lanes.length = 0;

    for (const [row, id] of session.pinned.slice(0, MAX_LANES).entries()) {
      const info = session.catalogue.get(id);
      // History and live samples are read where they are, history first: the
      // later of two samples at one time is the live one, as it should be.
      this.historySource.set(this.windowSeries.get(id) ?? null);
      this.liveSource.set(session.buffer(id), window.startMs);
      const grid = (this.rows[row] ??= this.grid.subarray(row * TRACE_SAMPLES, (row + 1) * TRACE_SAMPLES));
      grid.fill(Number.NaN);
      const range = sampleTrace(grid, window, this.sources, { min: info?.min ?? Number.POSITIVE_INFINITY, max: info?.max ?? Number.NEGATIVE_INFINITY });
      const min = Number.isFinite(range.min) ? range.min : 0;
      const max = Number.isFinite(range.max) ? range.max : 1;
      let hasTrace = false;
      for (let point = 0; point < TRACE_SAMPLES; point += 1) {
        if (grid[point] === grid[point]) {
          hasTrace = true;
          break;
        }
      }

      // The value and its range are written alike, as the lane has written them over the last minute (`steady.ts`):
      // the shape may change as the minute moves on, with no new value, so it is written again with every scene.
      // Each says its unit, the number's prefix and the unit's taken together: a clock read in kHz is 1.50 GHz, not 1.50M.
      const shown = (this.shown[row] ??= { value: null, min: Number.NaN, max: Number.NaN, valueText: '', rangeText: '' });
      const value = paused && timeline.cursorMs !== null ? this.valueAt(id, timeline.cursorMs) : (info?.last ?? null);
      const [valueText, leastText, mostText] = steady.numbers(`lane.${this.id}.${id}`, value, min, max);
      shown.value = value;
      shown.min = min;
      shown.max = max;
      shown.valueText = withUnit(valueText!, info?.unit);
      shown.rangeText = rangeWithUnit(leastText!, mostText!, info?.unit);

      const lane = (lanes[row] ??= { key: id, label: '', color: 0, valueText: '', rangeText: '', hasTrace: false });
      lane.key = id;
      lane.label = info ? session.labelOf(info) : id;
      lane.color = session.colorOf(id, theme.laneColors);
      lane.valueText = shown.valueText;
      lane.rangeText = shown.rangeText;
      lane.hasTrace = hasTrace;
    }

    const robots: RobotInput[] = [];
    for (const [key, sample] of session.robots) {
      const entry = this.robots.get(key);
      // A robot of the bench goes by what the bench says of it: its name, and where it stands.
      const onBench = isRobotKey(key) ? session.bench.robot(key) : null;
      let pose: readonly number[] | null = sample.joints.map((joint) => joint.positionNorm);
      let body: RobotBody | undefined;
      if (onBench?.dogzilla) {
        const joints = this.describedJoints(key);
        const reading = this.dogzillaReading(onBench.dogzilla);
        if (joints && reading.angles.length > 0) {
          const computed = dogzillaPose(reading.angles, joints);
          pose = computed.pose;
          body = dogzillaBody(reading, joints, computed.pose);
        } else {
          // Until the URDF description is loaded, there is no pose.
          pose = null;
        }
      }
      robots.push({
        id: key,
        label: onBench?.label ?? entry?.label ?? key,
        note: drawingNote(entry),
        failed: entry?.status === 'failed',
        pose,
        ...(body ? { body } : {}),
        // Followed as it comes while the timeline is live; while it is paused, the robot is drawn at the moment it is held at.
        ...(paused ? {} : { live: true }),
        place: onBench?.place,
        materials: onBench?.materials,
      });
    }

    // Every camera on the bench is shown, by the key its stream is known by; what its stream is doing is said in its tile.
    // A camera whose stream no component shows is placed as nothing: it is on the bench, and that is all.
    const shown = session.bench.resolved.cameras.filter((camera) => !camera.hidden);
    const cameras: CameraInput[] = [];
    for (const camera of shown) {
      // A thermal camera is placed as a thermal, below; never as a camera, whose tile would show no picture.
      if (streamOf(camera.camera) !== 'video') {
        continue;
      }
      // Where it is on the bench goes with it: on the bench, on a robot, or on one of a robot's links.
      cameras.push({
        key: camera.key,
        label: camera.label,
        note: cameraNote(session.cameraStatus(camera.key)),
        place: camera.place,
        materials: camera.materials,
        field: this.fieldOf(camera.key),
      });
    }

    // Every thermal camera on the bench is shown too, as a camera is: what its stream is doing is said in its tile,
    // and, where the camera is calibrated, what its picture measures. While the timeline is paused its picture is held
    // at a frame as it was recorded. A camera of another kind is not placed as one.
    const thermals: ThermalInput[] = [];
    for (const camera of shown) {
      if (streamOf(camera.camera) !== 'thermal') {
        continue;
      }
      thermals.push({
        key: camera.key,
        label: camera.label,
        note: thermalNote(session.thermalStatus(camera.key), session.thermalHeld(camera.key)),
        place: camera.place,
        materials: camera.materials,
        palette: 'iron',
        held: session.thermalHeld(camera.key) !== null,
        picture: session.thermalPicture(camera.key),
        field: this.fieldOf(camera.key),
      });
    }

    return {
      status: this.statusInput(),
      clockOffsetMs: this.clockOffsetMs(),
      lanes,
      traces: this.grid,
      robots,
      cameras,
      thermals,
      timeline: timelineInput(timeline),
    };
  }

  /**
   * The robot a queue or a bus carries: a bus's robot is what the bench says
   * it is, and a queue of joints is told by how many servos report in it. The
   * entry is shared by every console that shows the site; how far it has
   * got is the first console's to say.
   */
  robotEntry(key: string, servos: number): RobotEntry {
    const onBench = this.session.bench.robot(key);
    const device = onBench ? onBench.device : deviceFor(servos);
    let entry = this.robots.get(key);
    if (!entry) {
      entry = new RobotEntry(qualified(this.id, key), key, device, onBench?.label ?? device?.label ?? `${servos} servos`);
      this.robots.set(key, entry);
      entry.status = device ? 'loading' : 'unknown';
    } else if (entry.device === null && device !== null) {
      // The bench knew the robot before it knew what the robot was; now it does, and the description can be read.
      entry.device = device;
      entry.status = 'loading';
      entry.error = null;
      entry.asked = false;
      entry.pending = false;
      entry.described = false;
      entry.loaded = 0;
      entry.total = -1;
      entry.retryAt = 0;
      entry.joints = null;
    }
    return entry;
  }

  /**
   * The joints of the description of one of the bench's robots, by its key:
   * where each begins and ends, as the station's file says. Null until a
   * console has read the description, which it does to draw the robot; and
   * where what was read is of another model than the bench now takes the
   * robot to be.
   */
  describedJoints(key: string): readonly Joint[] | null {
    const entry = this.robots.get(key);
    const device = this.session.bench.robot(key)?.device ?? null;
    return entry && device !== null && entry.device === device ? entry.joints : null;
  }

  /**
   * Why the console does not draw one of the bench's robots whole, in words:
   * how far it has got reading it, as the robot's tile says it, and what
   * went wrong where it could not. Null once the robot is drawn, and for one
   * the console has no description to draw from, which the bench says of it.
   */
  robotWaiting(key: string): string | null {
    const device = this.session.bench.robot(key)?.device ?? null;
    if (device === null) {
      return null;
    }
    const entry = this.robots.get(key);
    if (!entry || entry.device !== device || (!entry.asked && !entry.pending)) {
      return 'the console has not asked for its description yet';
    }
    if (!entry.asked) {
      return 'reading its description';
    }
    if (entry.status === 'failed') {
      return `${entry.described ? 'a part of it could not be read' : 'its description could not be read'}${entry.error ? `: ${entry.error}` : ''}`;
    }
    return drawingNote(entry) ?? null;
  }

  /**
   * Reads a robot's description and meshes for one console and hands each to
   * its `sink` as it arrives. Every console asks: each has a renderer of its
   * own. What each file holds is read from the station only once.
   */
  loadRobot(entry: RobotEntry, base: URL, sink: RobotSink): void {
    if (!entry.device) {
      return;
    }
    entry.pending = false;
    const says = !entry.asked;
    entry.asked = true;
    if (says) {
      entry.total = -1;
    }
    void loadRobot(entry.id, entry.device, base, {
      description: (spec) => {
        entry.described = true;
        entry.joints = spec.description.joints;
        sink.description(spec);
        if (says) {
          entry.total = meshFiles(spec.description).length;
        }
      },
      mesh: (file, buffer) => {
        sink.mesh(file, buffer);
        if (says) {
          entry.loaded += 1;
          if (entry.loaded >= entry.total) {
            entry.status = 'ready';
          }
        }
      },
    }).catch((error: unknown) => {
      if (says) {
        entry.status = 'failed';
        entry.error = error instanceof Error ? error.message : String(error);
        entry.pending = false;
        // A description that never arrived is asked for again; a mesh that failed after it is not: showing the robot with what came is better than taking it apart again.
        entry.retryAt = entry.described ? 0 : performance.now() + ROBOT_RETRY_MS;
        console.warn(`[robot] ${entry.label} (${entry.id}): ${entry.error}${entry.retryAt === 0 ? '' : `; trying again in ${ROBOT_RETRY_MS / 1000} s`}`);
      }
    });
  }

  /** Notes what a camera's stream said of itself, as the HUD reports it. */
  noteCamera(key: string, status: CameraStatus, info: CameraInfo): void {
    this.session.noteCamera(key, status, info);
  }

  noteThermal(key: string, status: ThermalStatus, held: ThermalHeld | null): void {
    this.session.noteThermal(key, status, held);
  }

  noteThermalReads(key: string, picture: ThermalPicture | null): void {
    this.session.noteThermalReads(key, picture);
  }

  /**
   * The moment the site is held at while its timeline is paused: where the
   * cursor is, or the end of the window where it is nowhere; null while the
   * timeline follows the station.
   */
  heldAtMs(): number | null {
    const { timeline } = this;
    return timeline.follow ? null : timeline.cursorMs ?? timeline.window.endMs;
  }

  /**
   * For a thermal camera's queue, the entry recorded at the moment shown,
   * where the station's index has been read for it: the picture is held at
   * that frame while the timeline is paused. Null while live, and until the
   * entry is known.
   */
  recordedFrame(queueId: string): { timeMs: number; entry: bigint } | null {
    const found = this.recorded.get(queueId);
    return found && found.entry !== null ? { timeMs: found.timeMs, entry: found.entry } : null;
  }

  /** The recorded frame each thermal camera is held at while the timeline is paused, by queue: the moment it is for, and the entry of the queue there, where that has been read. */
  private readonly recorded = new Map<string, { timeMs: number; entry: bigint | null }>();
  /** The DOGZILLA reading held at the paused moment, keyed by port, with the moment it was read for. */
  private readonly heldDogzillas = new Map<string, { timeMs: number; facts: DogzillaFacts | null }>();
  private recordedReading = false;
  private recordedGeneration = 0;

  /** The DOGZILLA reading to draw: the recorded one while the timeline is paused and it has arrived, otherwise live. */
  private dogzillaReading(live: DogzillaFacts): DogzillaFacts {
    const atMs = this.heldAtMs();
    if (atMs === null) {
      return live;
    }
    return this.heldDogzillas.get(live.port)?.facts ?? live;
  }

  /**
   * Finds, for the moment the timeline is paused on, the frame each thermal
   * camera and each DOGZILLA had recorded by then: the station's index says,
   * for every frame, each queue's newest entry, so one read of it names them
   * all. One read at a time, and only the moment shown last is read: scrubbing
   * costs the station what it can answer. Live, or with nothing to read from,
   * nothing is held, and a read on its way lands nowhere.
   */
  private holdPictures(): void {
    const { session, timeline } = this;
    const atMs = this.heldAtMs();
    const queues = session.bench.resolved.cameras.filter((camera) => !camera.hidden && streamOf(camera.camera) === 'thermal').map((camera) => camera.camera.id);
    const dogzillaQueues = [...new Set(session.bench.resolved.robots.flatMap((robot) => (robot.dogzilla && !robot.hidden ? [robot.dogzilla.id] : [])))];
    const dogzillaPorts = session.bench.resolved.robots.flatMap((robot) => (robot.dogzilla && !robot.hidden ? [robot.dogzilla.port] : []));
    if (atMs === null || (queues.length === 0 && dogzillaQueues.length === 0) || timeline.extent === null || session.status !== 'connected') {
      this.recordedGeneration += 1;
      this.recordedReading = false;
      this.recorded.clear();
      this.heldDogzillas.clear();
      return;
    }
    if (
      this.recordedReading ||
      (queues.every((queueId) => this.recorded.get(queueId)?.timeMs === atMs) &&
        dogzillaPorts.every((port) => this.heldDogzillas.get(port)?.timeMs === atMs))
    ) {
      return;
    }
    const frameId = timeline.extent.timeToId(atMs);
    const generation = ++this.recordedGeneration;
    this.recordedReading = true;
    // What each queue's entry at that moment is, once it is known; a read that was left behind lands nowhere.
    const note = (entryOf: (queueId: string) => bigint | null): void => {
      if (generation !== this.recordedGeneration) {
        return;
      }
      for (const queueId of queues) {
        this.recorded.set(queueId, { timeMs: atMs, entry: entryOf(queueId) });
      }
    };
    const noteDogzillas = (found: ReadonlyMap<string, DogzillaFacts>): void => {
      if (generation !== this.recordedGeneration) {
        return;
      }
      for (const port of dogzillaPorts) {
        this.heldDogzillas.set(port, { timeMs: atMs, facts: found.get(port) ?? null });
      }
    };
    void this.readIndex(frameId)
      .then(
        async (index) => {
          note((queueId) => {
            const pointer = index.queues.find((queue) => queue.queueId === queueId)?.ptr;
            return pointer && pointer.length > 0 ? bytesToId(pointer) : null;
          });
          if (dogzillaQueues.length > 0) {
            const found = new Map<string, DogzillaFacts>();
            await Promise.all(
              dogzillaQueues.map(async (queueId) => {
                const pointer = index.queues.find((queue) => queue.queueId === queueId)?.ptr;
                if (!pointer || pointer.length === 0) {
                  return;
                }
                try {
                  const data = await this.readPayload(queueId, drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE, pointer);
                  if (data && typeof data === 'object') {
                    for (const dogzilla of readDogzillaInference(queueId, data as Record<string, unknown>, null, index.localStampNs)) {
                      found.set(dogzilla.port, dogzilla);
                    }
                  }
                } catch {
                  // Unreadable recorded entry: keep live pose as fallback.
                }
              }),
            );
            noteDogzillas(found);
          }
        },
        // Not readable: nothing is held, and the tile says what it would have. Read again where the moment moves on.
        () => {
          note(() => null);
          noteDogzillas(new Map());
        },
      )
      .finally(() => {
        if (generation !== this.recordedGeneration) {
          return;
        }
        this.recordedReading = false;
        // The moment moved on while this was read: the one shown now is read next.
        const now = this.heldAtMs();
        if (now !== null && now !== atMs) {
          this.holdPictures();
        }
      });
  }

  /** Forgets how far one robot got being drawn: it is read afresh when it comes back. */
  forgetRobot(key: string): void {
    this.robots.delete(key);
  }

  /** The value of a signal at a time: from history if it is loaded, else from the live samples. */
  private valueAt(id: string, timeMs: number): number | null {
    const { timeline } = this;
    const series = this.windowSeries.get(id);
    if (series) {
      let nearest = -1;
      for (let index = 0; index < series.times.length; index += 1) {
        const time = series.times[index]!;
        if (time <= timeMs && Number.isFinite(series.values[index]!)) {
          nearest = index;
        }
      }
      if (nearest >= 0) {
        return series.values[nearest]!;
      }
    }
    return this.session.buffer(id).valueAt(timeMs, (timeline.window.endMs - timeline.window.startMs) / 100);
  }

  /**
   * Reads history when the live samples cannot fill the window: while
   * scrubbing, or when the window reaches further back than the console has
   * been watching. Debounced, and stale results are dropped.
   */
  private scheduleWindowLoad(): void {
    const { session, timeline } = this;
    const overview = timeline.overview;
    const latest = session.frame;
    if (!overview || !latest || session.status !== 'connected') {
      return;
    }
    const targets = new Map<string, SignalTarget>();
    for (const id of session.pinned) {
      const target = session.catalogue.target(id);
      if (target) {
        targets.set(id, target);
      }
    }
    if (targets.size === 0) {
      return;
    }
    const earliestLive = Math.min(...session.pinned.map((id) => session.buffer(id).earliestMs ?? Infinity));
    const liveCovers = timeline.follow && earliestLive <= timeline.window.startMs;
    if (liveCovers) {
      return;
    }

    const axis = timeline.extent;
    if (!axis) {
      return;
    }
    // While following, the window slides with every frame. Quantise it to
    // whole refresh intervals, or the request would be postponed by each frame
    // and never be sent.
    const quantum = timeline.follow ? FOLLOW_REFRESH_MS : 1;
    const firstBucket = Math.floor(timeline.window.startMs / quantum);
    const lastBucket = Math.floor(timeline.window.endMs / quantum);
    const requestKey = `${firstBucket}:${lastBucket}:${[...targets.keys()].join(',')}`;
    const now = performance.now();
    if (requestKey !== this.wantedKey) {
      this.wantedKey = requestKey;
      this.loadAt = now + LOAD_DEBOUNCE_MS;
    }
    if (requestKey === this.loadedKey || now < this.loadAt) {
      return;
    }
    const from = axis.timeToId(timeline.window.startMs);
    const to = axis.timeToId(Math.min((lastBucket + 1) * quantum, timeline.window.endMs, latest.timeMs));
    const generation = ++this.loadGeneration;
    this.loadedKey = requestKey;
    timeline.loading = true;
    void loadWindow(session.client.history, targets, from, to, WINDOW_SAMPLES)
      .then((data) => {
        if (generation !== this.loadGeneration) {
          return;
        }
        this.windowSeries = data.series;
        this.windowLoaded = true;
        timeline.error = null;
      })
      .catch((error: unknown) => {
        if (generation === this.loadGeneration) {
          this.loadedKey = '';
          timeline.error = error instanceof Error ? `history unavailable: ${error.message}` : String(error);
        }
      })
      .finally(() => {
        if (generation === this.loadGeneration) {
          timeline.loading = false;
        }
      });
  }
}

/** What a camera's stream is doing, in words; nothing once it is live, beyond its frame rate. */
function cameraNote(said: CameraStatus | null): string | undefined {
  if (!said) {
    return 'connecting';
  }
  if (said.state === 'live') {
    return said.framesPerSecond === null ? 'live' : `${said.framesPerSecond.toFixed(0)} frames/s`;
  }
  return said.reason ? `${said.state}: ${said.reason}` : said.state;
}

/**
 * What a thermal camera's picture is, for its tile: while it is held at a
 * frame as it was recorded, that, and when the frame was; else what its
 * stream is doing, which is nothing while it is live and its picture is in
 * degrees Celsius (the readings say it all), and the reason where it is not.
 */
function thermalNote(said: ThermalStatus | null, held: ThermalHeld | null): string | null {
  if (held?.state === 'reading') {
    return 'reading the frame recorded there';
  }
  if (held?.state === 'shown') {
    return held.atMs === null ? 'a frame as it was recorded' : `recorded ${formatTick(held.atMs, false)}`;
  }
  if (held?.state === 'failed') {
    return `the frame recorded there could not be read: ${held.error}`;
  }
  if (!said) {
    return 'connecting';
  }
  if (said.reason) {
    return said.state === 'live' ? said.reason : `${said.state}: ${said.reason}`;
  }
  return said.state === 'live' ? null : said.state;
}

/** How far the console has got drawing a robot, in words; nothing once it is drawn. */
function drawingNote(entry: RobotEntry | undefined): string | undefined {
  if (!entry || entry.status === 'unknown' || entry.status === 'ready') {
    return undefined;
  }
  if (entry.status === 'failed') {
    return 'its description could not be read';
  }
  return entry.total < 0 ? 'reading its description' : `${entry.loaded} of ${entry.total} parts`;
}

/**
 * The timeline as the HUD draws it. Until the station's overview has arrived
 * it is the panel with an empty strip and the window in it, saying that
 * history is being sampled: the bottom of the screen is not left blank while
 * the station is read, which on a long recording or a slow station is a while.
 */
function timelineInput(timeline: Timeline): TimelineInput {
  const overview = timeline.overview;
  const axis = timeline.extent;
  if (!overview || !axis) {
    const startMs = timeline.window.startMs;
    return {
      axis: { startMs, endMs: Math.max(timeline.window.endMs, startMs + 1) },
      activity: new Uint8Array(0),
      families: new Uint8Array(0),
      startups: [],
      window: timeline.window,
      follow: timeline.follow,
      cursorMs: timeline.cursorMs,
      loading: true,
    };
  }
  const startups: number[] = [];
  for (const startup of overview.startups) {
    const timeMs = stampToMs(startup.localStampNs);
    if (timeMs !== null) {
      startups.push(timeMs);
    }
  }
  return {
    axis: { startMs: axis.startMs, endMs: axis.endMs },
    activity: overview.activity,
    families: overview.families,
    startups,
    window: timeline.window,
    follow: timeline.follow,
    cursorMs: timeline.cursorMs,
    loading: timeline.loading,
  };
}

/**
 * Withdraws agent motion from one site, or from every site where none is named: a person's change, from the Motion
 * panel or the tray, logged as each site's.
 */
export function withdrawMotion(sites: readonly SiteModel[], site?: string): void {
  for (const each of sites) {
    if (site === undefined || each.id === site) {
      each.allowMotion(false);
    }
  }
}
