/**
 * What an agent can ask of the console, and what it is answered. Every call
 * is a method and JSON parameters; every answer is JSON: a result, or what
 * was wrong in words. An agent works the way a person at the screen does:
 * it reads what each site has, asks what it may place, changes the tree of
 * station a verb a call or whole, says what a bench is a verb a call, and
 * can put the screen back as it stood after any change (`console.restore`),
 * which is the one way back. A call is one verb, one change and one receipt.
 * A change may be asked for a later moment: that is said beside the call,
 * and held where the calls arrive (`held.ts`), so no method here finds a
 * moment among its parameters. What is held is read and dropped here.
 *
 * Nothing here knows where a call came from (a link, a script, a panel in the
 * console) or how it reaches the screen: it reads the console's sites and
 * the layout through `World`, and says what became of each call.
 *
 * A site is a station with its own bench and its own recording. A call that
 * is about one of them (the bench) names it by its id beside its parameters;
 * where it names none, it is the first site's. A tree names the site of each
 * component in it.
 */

import type { CameraStream, StationFacts } from '../bench/facts.ts';
import { isRobotKey, type Place } from '../bench/place.ts';
import { componentsOf, describeComponent, duplicatesOf, parseTree, treeToJson, type LayoutNode } from '../layout/tree.ts';
import { applyEdit } from '../layout/edits.ts';
import { kindSaid } from '../layout/custom.ts';
import { isBuiltIn, kindOf, library, noSite, problemsPlacing, type Kind, type SiteDevices } from '../layout/kinds.ts';
import { changeLine, changeSaid, clockOf, type Change, type ChangeLog } from '../console/changes.ts';
import { sitesLeftSaid, type Restored } from '../console/arrangement.ts';
import type { Panel } from '../console/panels.ts';
import type { MaterialsSaid } from '../bench/materials.ts';
import type { AgentAnswer } from '../../shared/bridge.ts';
import { behindSaid, type ConsoleStamp } from '../../shared/console-stamp.ts';
import { NAMING_SAID, PARTS, PARTS_SAID } from '../layout/parts.ts';
import type { SignalInfo } from '../session/catalogue.ts';
import type { WindowData } from '../timeline/history.ts';
import { onStationClock } from '../timeline/merge.ts';
import { SERVO_FIELDS } from '../session/readings.ts';
import { DEFAULT_ORBIT_PRESET, ORBIT_DEFAULTS, ORBIT_PRESETS, VIEWPOINTS, orbitToJson } from '../layout/orbit.ts';
import { FRAMINGS, SHOT_NAMES } from '../layout/shots.ts';
import type { ViewCamera } from '../layout/views.ts';
import type { FieldOfView } from '../bench/field.ts';
import type { ViewVisibilityReport } from '../hud/visibility.ts';
import type { SettleReport } from '../hud/settle.ts';
import { sketchLayout } from '../hud/scene.ts';
import { BENCH_VERBS, operationOf, problemsSaid, type BenchDrawn, type BenchForAgent } from './bench.ts';
import { callSaid, spanSaid, type Holding, type Waiting } from './held.ts';
import { LAYOUT_VERBS, broughtBy, editOf, onScreen } from './layout.ts';
import { robotNamed, stationCameraNamed, type NamedRobot } from './names.ts';
import { sitesPlacedNowhere as placedNowhere } from './problems.ts';
import { frustumChanges, frustumsNow } from './frustums.ts';
import { benchFull, benchSummary, consoleSummary, layoutSummary, librarySummary, linkSummary, scopeAsked, type Scope } from './reads.ts';
// The methods and what each takes are said once, where the MCP server in the main process reads them too.
export { METHODS } from '../../shared/agent-methods.ts';
import { METHODS, WAIT_SECONDS, goneSaid } from '../../shared/agent-methods.ts';

/** The station as the console sees it, for an agent to decide with. */
export interface StationForAgent {
  endpoint: string;
  /** Every queue the station showed in its latest frame, by the name of its type, and what became of its payload there. */
  queues: { id: string; type: string; state: string }[];
  /** A robot of a queue of joints, which no bench knows, has no place. */
  robots: { key: string; label: string; model: string; role: string | null; place: Place | null; hidden: boolean }[];
  /**
   * Its cameras and what each records; `stream` is null for one whose stream no
   * component shows, which is placed as nothing. `showing` says whether its
   * picture is of live frames or, the timeline being paused, of a recorded one;
   * and a thermal camera's `picture` is what the picture on screen measures, in
   * degrees Celsius where the camera is calibrated, with the moment of its frame.
   */
  cameras: {
    key: string;
    label: string;
    stream: CameraStream | null;
    state: string;
    hidden: boolean;
    showing: 'live' | 'recorded' | 'nothing';
    picture: { atMs: number | null; recorded: boolean; minC: number | null; maxC: number | null; centerC: number | null; avgC: number | null } | null;
    /** For a thermal camera: whether its stream says it is calibrated, and so gives temperatures; null where it has not said. */
    calibrated?: boolean | null;
  }[];
  /**
   * Its Wi-Fi lamps: lamps with a controller of their own, which the station
   * reads and drives over the network. Each by its address, with whether the
   * station reached it at its last try and its light as last read.
   */
  lamps: { lamp: string; online: boolean; light: { mode: string; color: string; brightness: number } | null }[];
  /**
   * The signals there are, the ones that move most first; a servo's readings
   * are not among them, but in `servos`, a bus at a time: there are many of
   * them, and they would leave no room for the station's own.
   */
  signals: { id: string; path: string; label?: string; unit?: string; last: number | null; min: number | null; max: number | null }[];
  /**
   * What is read off each servo bus. A reading is a signal like any other,
   * with the id `<queueId>#buses[<bus>].motors[<id>].<field>`; a part of a
   * component made on the way names them by bus, motor and field instead
   * (`component.define`).
   */
  servos: { bus: string; robot: string; queueId: string; motors: { id: number; fields: string[] }[] }[];
  /** The signals the site's `signals` component shows as lanes, in their order: a person's pins, or an agent's (`signals.pin`), or the console's own choice. */
  lanes: { id: string; label?: string; unit?: string }[];
  /**
   * Whether the lanes are the console's own choice, the signals that move the
   * most: true until a person or an agent pins or unpins one, and again once
   * they are left to the console (`signals.unpin` naming nothing). False
   * where they are as someone said.
   */
  lanesAutomatic: boolean;
  /** What the bench says of itself, in words. */
  notes: { level: string; text: string }[];
  /**
   * The site's recording as its timeline shows it, in its station's own wall-clock time: whether it follows the
   * station live, the window it shows, where its cursor is, and the whole stretch recorded. `clockOffsetMs` is the
   * station's wall clock minus the console's, as the console has measured it: what `sites.seek` takes away.
   */
  recording: {
    follow: boolean;
    window: { startMs: number; endMs: number };
    cursorMs: number | null;
    /** The stretch of time recorded so far; null until the recording's shape has been sampled. */
    extent: { startMs: number; endMs: number } | null;
    /** Whether the extent is known; `extent` is null where it is not. */
    extentKnown: boolean;
    /**
     * Whether the console is still sampling the recording's shape. It says
     * nothing of what the station writes: a station may record while this is
     * false, and `extent` is the history it holds.
     */
    shapeSampling: boolean;
    clockOffsetMs: number | null;
  };
}

/** A site's bench, as a call works it: what was said about it, and the bench's own operations, which a verb makes one of. */
export interface BenchWorld {
  describe(): BenchForAgent;
  /** What a thing was said to be made of, by its key; empty where nothing was said, and for a thing the bench has not. */
  materials(key: string): MaterialsSaid;
  /** The bench as the console draws it now: each robot's pose and how far the console has got drawing it, and what each camera's stream says of itself. */
  drawn(): BenchDrawn;
  /** Makes the operations; returns what could not be made, and whether anything on the bench changed. */
  apply(operations: unknown[]): { problems: string[]; changed: boolean };
}

/** A site's servos as an agent may move them: what the station says, the person's permission, and the command queue. */
export interface ServoWorld {
  /** Whether a person currently allows agent motion for the site. */
  allowed(): boolean;
  /** The station's own connection, as the console sees it. It is not the freshness of its readings. */
  station(): 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  /** How long ago the station's newest frame arrived, in milliseconds; null before one has. */
  frameAgeMs(): number | null;
  /** True while the station is connected and its readings have arrived recently enough to move a joint from. */
  fresh(): boolean;
  /** The station's latest frame as the bench read it: every bus and motor. */
  facts(): StationFacts;
  /**
   * The robots the bench resolved, each as its joints and links are named
   * (`names.ts`): the motors of its joints, the console's description of it,
   * its bus as the latest frame reads it, and the joints of the description
   * the station serves once a console has read it.
   */
  robots(): NamedRobot[];
  /** Appends a command pack to the station's queue. */
  enqueue(queueId: string, packets: readonly Uint8Array[]): Promise<Uint8Array[]>;
  /**
   * Every entry a queue of the station was written after the entry `after`,
   * oldest first, as the station recorded them; with `after` null, its newest
   * entry alone. What a driver answers a command with is read here: the
   * frames are the newest at each poll of the live feed, and may hold none of
   * it.
   */
  entriesAfter(queueId: string, after: bigint | null): Promise<{ id: bigint; data: Uint8Array }[]>;
  /** The newest `most` entries of a queue of the station, oldest first. */
  tail(queueId: string, most: number): Promise<{ id: bigint; data: Uint8Array }[]>;
  /** One entry of a queue of the station, by its id. */
  entry(queueId: string, id: bigint): Promise<{ id: bigint; data: Uint8Array }>;
  /** Leaves a line for the person watching, of what an agent just did. */
  note(text: string): void;
}

/** A view of a site's bench, as an agent sees it: its name, the camera it looks through, and where its rectangle is. */
export interface ViewForAgent {
  view: string;
  camera: string;
  /** Where the view is on the screen, where a scene has given it a rectangle. */
  rect: { x: number; y: number; w: number; h: number } | null;
  /** The frustums this view is asked to draw, as the tree says them: `"all"`, a list of names, or nothing. What they come to is `frustumsOf`. */
  frustums: unknown;
}

/** A site's view cameras, and the views that look through them. */
export interface ViewWorld {
  /** The views of the site's bench in the tree, in its order. */
  views(): ViewForAgent[];
  /** The named cameras of the site. */
  cameras(): ViewCamera[];
  /** Puts a camera in the site's registry, or replaces the one of that name. */
  setCamera(camera: ViewCamera): void;
  /** Takes a camera out; false for `main`, or one a view uses. */
  removeCamera(name: string): boolean;
  /** What a station camera of the site takes in, by its key: its frustum is drawn with it, and a camera that stands at it sees with it. */
  fieldOf(key: string): FieldOfView;
  /** What the view has in frame over its orbit: each robot's box, sampled, with no occlusion. */
  visibility(view: string, samples?: number): Promise<ViewVisibilityReport>;
}

/**
 * A site's signals as an agent reads them: the ones the console has seen
 * (a servo's readings among them), the lanes the site's `signals` component
 * shows, and the site's recording read back.
 */
export interface SignalWorld {
  /** The signals the console has seen on the site that pass a test, in the order of their ids. */
  find(test: (signal: SignalInfo) => boolean): SignalInfo[];
  /** The lanes shown, by signal id, in their order. */
  lanes(): string[];
  /** The most lanes the site has room for. */
  readonly room: number;
  /** Whether the lanes are the console's own choice, and not as a person or an agent said. */
  automatic(): boolean;
  /** Makes a signal a lane after the others; false where it is one already, there is no room, or the console has not seen it. */
  pin(id: string): boolean;
  unpin(id: string): void;
  /** Leaves the lanes to the console again, which chooses anew: at once where it has seen enough of the station, and else once it has. False where they are its choice already. */
  leaveToConsole(): boolean;
  /**
   * The recording as the site's timeline knows it, on its station's clock:
   * from when to when, and the frame recorded at a moment. Null until the
   * recording's shape has been sampled.
   */
  extent(): { startMs: number; endMs: number; frameAt(timeMs: number): bigint } | null;
  /**
   * The signals' samples from one frame to another, evenly spaced and at most
   * `samples` of them: the index sampled once for them all and each queue read
   * once (`loadWindow`). Times are on the station's clock; a value that was not
   * recorded is NaN, and a signal whose queue the index never names there has
   * no series.
   */
  read(ids: readonly string[], from: bigint, to: bigint, samples: number): Promise<WindowData>;
}

/** One site as an agent works it: a station with its own bench and recording. */
export interface SiteWorld {
  /** What a tree and a call name it by. */
  id: string;
  label: string;
  station(): StationForAgent;
  bench(): BenchWorld;
  servos(): ServoWorld;
  views(): ViewWorld;
  signals(): SignalWorld;
}

/** A site the console has just attached or taken out, as a call says it. */
export interface SiteAdded {
  id: string;
  label: string;
  address: string;
}

/** What a call is answered from. */
export interface World {
  /** Every site the console shows, in its order; the first is the one a call or a component names by naming no site. */
  sites(): SiteWorld[];
  /** The site an id names; the first where none is named; null where the one named is not the console's. */
  site(id?: string): SiteWorld | null;
  /** Attaches the console to a station by its address; returns the site it made, or why it could not. */
  addSite(address: string): { site: SiteAdded } | { problem: string };
  /** Takes a site out of the console, letting its station go; null where the console shows no such site. */
  removeSite(id: string): SiteAdded | null;
  window(): { w: number; h: number };
  /**
   * Puts the cursor of each site named at one moment on the console's clock,
   * each by its own station's clock; every site where none is named. A moment
   * outside a site's window moves the window to hold it.
   */
  seek(toMs: number, sites: SiteWorld[]): void;
  /** Has each site named follow its station live again; every site where none is named. */
  live(sites: SiteWorld[]): void;
  /** Waits for the screen to show what has changed, for at most `timeoutMs`. */
  settle(timeoutMs: number): Promise<SettleReport>;
  /**
   * The console's log of changes: every change to what the console shows is
   * noted there where it is made, whoever made it. A call's own are gathered
   * into one change, made by the agent.
   */
  changes(): ChangeLog;
  /** The changes asked for a later moment and held until it comes: what waits, and the dropping of it. */
  held(): Holding;
  /** When it is, the latest change made, the latest a frame drawn shows, and how many changes are held where any is: what every answer says of itself. */
  stamp(): ConsoleStamp;
  /**
   * Puts the screen's arrangement back as it stood after a change, 0 being
   * the console as found: every part that is not as it stood then, as one
   * change. Returns why it could not, or what it put back and the sites it
   * left for not being the ones there were then.
   */
  restore(to: number): Restored;
  /** The library's kinds defined on the way, as a call makes and removes them: each is a change, noted where it is made. */
  library(): {
    /** Defines a kind, or defines again one of that name; null where anything was wrong, which is said. */
    define(value: unknown, problems: string[]): Kind | null;
    /** Takes a kind defined on the way out; false where there is none of that name, or it is built in. */
    remove(name: string): boolean;
  };
  /**
   * The panels of the screen, as a call names one (`console/panels.ts`):
   * every component the tree places in a site the console shows, in the
   * tree's order, each with what the scene last built gave it: its
   * rectangle, its title, and why it draws nothing where it draws nothing.
   */
  panels(): Panel[];
  /** The tree shown, or null where the default is made from what is connected. */
  layout(): {
    tree: LayoutNode | null;
    /** The default tree for what is connected now. */
    defaultTree(): LayoutNode;
    set(tree: LayoutNode | null): void;
  };
}

/** What a call is answered, as the bridge carries it: a result, or what was wrong in words, and when it is and what state it shows. */
export type { AgentAnswer };

/**
 * An answer with when it is and what state it shows, as every answer of the
 * link carries it, a refusal too. Where the screen is behind the latest
 * change, an answer that says itself in words says that as well.
 */
export function stamped(answer: AgentAnswer, stamp: ConsoleStamp): AgentAnswer {
  const behind = behindSaid(stamp);
  if (answer.ok && behind !== null && typeof answer.result === 'object' && answer.result !== null && !Array.isArray(answer.result)) {
    const words = (answer.result as { words?: unknown }).words;
    if (typeof words === 'string') {
      return { ok: true, result: { ...answer.result, words: `${words}\n${behind}` }, console: stamp };
    }
  }
  return { ...answer, console: stamp };
}

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string, problems?: string[]): AgentAnswer => ({ ok: false, error: problems && problems.length > 0 ? { message, problems } : { message } });

/**
 * Makes what a call alters, as the agent's and as one change: whatever the
 * console's own mutators note while `work` runs is gathered into it, what
 * was asked for and what followed from it alike. Gives what `work` returned
 * and the change as logged; null where nothing was altered. A panel the
 * change leaves showing less than it holds, or less than it did, is said in
 * it too (`Panel.short`): a pinned lane was hidden and a panel landed too
 * small to show anything, and no receipt said so. So is what a bench view
 * draws by way of frustums, where the change alters it, whatever the change
 * was of (`frustumChanges`).
 */
export function asAgent<T>(world: World, work: () => T): { made: T; receipt: Change | null } {
  const log = world.changes();
  const { made, change } = log.together(() => {
    const before = new Map(world.panels().map((panel) => [`${panel.site}\n${panel.name}`, panel.short]));
    const drew = frustumsNow(world);
    return log.followedBy(work, () => [
      ...world
        .panels()
        .filter((panel) => panel.short !== undefined && before.get(`${panel.site}\n${panel.name}`) !== panel.short)
        .map((panel) => ({ site: panel.site, panel: panel.name, said: `shows less than it holds: ${panel.short}` })),
      ...frustumChanges(drew, world),
    ]);
  }, 'agent');
  return { made, receipt: change };
}

/**
 * What a call that changes something is answered: the change as logged, its
 * receipt, said in a sentence or two, and nothing of the state after, which
 * a read gives. `kept` is what is not the state after and no read has: what
 * could not be done, in `problems` or `warnings`. A call that altered
 * nothing has no receipt, and is told that nothing changed. `untoldAs` is
 * what the words call what was not done, where a call has a better name
 * for it.
 */
export function receiptAnswer(receipt: Change | null, kept: { problems?: string[]; warnings?: string[] } = {}, untoldAs = 'Not everything asked for was done'): AgentAnswer {
  const untold = [...(kept.problems ?? []), ...(kept.warnings ?? [])];
  const short = untold.length > 0 ? ` ${untoldAs}: ${untold.join('; ')}.` : '';
  const more = { ...(kept.problems ? { problems: kept.problems } : {}), ...(kept.warnings && kept.warnings.length > 0 ? { warnings: kept.warnings } : {}) };
  if (!receipt) {
    return ok({ words: `Nothing changed: the console was already as asked.${short}`, ...more });
  }
  return ok({ receipt, words: `Change ${receipt.change}: ${changeSaid(receipt)}${short}`, ...more });
}

/** How often a change not yet drawn is looked for again, in milliseconds. */
const WAIT_POLL_MS = 50;

/**
 * The longest a wait sleeps towards a held change before it looks again, in
 * milliseconds: what is held may be dropped meanwhile, or an earlier change
 * asked for.
 */
const HELD_LOOK_MS = 250;

/** How the waiting lets time pass: the page's own timer, unless a test answers with a clock of its own. */
export type Sleep = (ms: number) => Promise<void>;

/**
 * `console.wait`: waits until a change is done, the latest where none is
 * named, or until the time asked for runs out, and says which it was. A
 * change is done once the moment the screen shows it at rest has passed
 * (its `doneAtMs`: a camera's glide to the first point of an orbit just set
 * is in it), the screen has drawn it, and nothing on the screen is still on
 * its way as the screen itself judges (`world.settle`). A drawing that is
 * failing is answered at once: waiting would show nothing more.
 *
 * Where no change is named, the changes held for a later moment are waited
 * for too, and the latest change is whichever is the latest by then: a held
 * change gets its number as it is made. So it is done once nothing is held
 * and the last of them made is drawn and at rest. A wait that names its
 * change waits for that one, whatever is held.
 */
export async function consoleWait(params: unknown, world: World, sleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): Promise<AgentAnswer> {
  const asked = (params ?? {}) as Record<string, unknown>;
  const unknown = Object.keys(asked).filter((field) => field !== 'change' && field !== 'timeout');
  if (unknown.length > 0) {
    return fail(`"console.wait" takes "change" and "timeout"; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  const seconds = asked.timeout ?? WAIT_SECONDS.default;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < WAIT_SECONDS.least || seconds > WAIT_SECONDS.most) {
    return fail(`"timeout" is how long to wait at most, in seconds: ${WAIT_SECONDS.least} to ${WAIT_SECONDS.most}`);
  }
  const log = world.changes();
  const named = asked.change ?? null;
  if (named !== null && (typeof named !== 'number' || !Number.isInteger(named) || named < 0)) {
    return fail('"change" is the number of a change, as its receipt gives it: 0 for the console as it was found when it started, or more');
  }
  if (named !== null && named > log.latest) {
    return fail(`there is no change ${named} yet: the latest is ${log.latest}`);
  }
  const timeoutMs = seconds * 1000;
  const start = log.now();
  // Whether anything was held as the waiting began: said where it ends with nothing held.
  const heldFirst = named === null && world.held().waiting().length > 0;
  let screen = await world.settle(timeoutMs);
  for (;;) {
    const now = log.now();
    const waitedMs = Math.round(now - start);
    // With no change named it is the latest there is by now, and what is held is still to come.
    const change = named ?? log.latest;
    const held = named === null ? world.held().waiting() : [];
    // Null for the console as found, and for a change no longer kept: nothing is known to glide, and the screen's own word is waited for.
    const doneAtMs = log.get(change)?.doneAtMs ?? null;
    const gliding = doneAtMs !== null && now < doneAtMs;
    const still = [
      ...held.map((one) => `${callSaid(one)} is held until ${clockOf(one.atMs)}`),
      ...(world.stamp().drawn < change ? [`change ${change} is not drawn yet`] : []),
      ...(gliding ? [`change ${change} is on its way until ${clockOf(doneAtMs)}`] : []),
      ...screen.still,
    ];
    const frame = typeof screen.frameAtMs === 'number' ? { frameAtMs: screen.frameAtMs } : {};
    const said = { change, waitedMs, still, doneAtMs, ...frame, ...(held.length > 0 ? { waiting: held } : {}) };
    if (screen.failing && screen.failing.length > 0) {
      return ok({ done: false, ...said, failing: screen.failing, words: `The screen is not drawing what it was sent, so change ${change} cannot be waited for: ${screen.failing.join('; ')}.` });
    }
    if (still.length === 0) {
      const made = heldFirst ? ' Nothing is held any more: console.changes says what became of what was.' : '';
      return ok({ done: true, ...said, words: `Change ${change} is done: the screen has drawn it and is at rest.${made}` });
    }
    // The screen's own waiting ends unsettled only where its time ran out.
    if (!screen.settled || waitedMs >= timeoutMs) {
      // Where something is still held, it is not the latest change that is not done: that one may well be.
      const what = held.length > 0 ? 'Not done' : `Change ${change} is not done`;
      return ok({ done: false, ...said, words: `${what} after ${(waitedMs / 1000).toFixed(1)} s; still on its way: ${still.join('; ')}.` });
    }
    // The screen is at rest and something is not done. A glide is slept through to its end, and a change not yet drawn is looked for again soon.
    // A held change is slept towards and looked at again before long; one whose moment has come is being made, and is looked for again soon.
    const first = held[0];
    const forHeld = first === undefined ? Infinity : first.atMs > now ? Math.min(first.atMs - now, HELD_LOOK_MS) : WAIT_POLL_MS;
    const forChange = gliding ? doneAtMs - now : first === undefined ? WAIT_POLL_MS : Infinity;
    // oxlint-disable-next-line no-await-in-loop
    await sleep(Math.max(1, Math.min(timeoutMs - waitedMs, forChange, forHeld)));
    const left = timeoutMs - (log.now() - start);
    // With no time left the screen is not asked again: it could only say it had no time to answer in, and it was at rest when last asked.
    if (left > 0) {
      // oxlint-disable-next-line no-await-in-loop
      screen = await world.settle(left);
    }
  }
}

/**
 * `console.changes`: the changes made after one, in the order they were
 * made, each as the log has it and as one line; every change kept where
 * none is named. It is how an agent that looked away reads what a person
 * did meanwhile: the number to ask from is in every answer it was given.
 * It is also where what became of a change asked for a later moment is
 * read, and what is still held for one: those are listed after the changes,
 * in the order of their moments.
 */
function consoleChanges(params: unknown, world: World): AgentAnswer {
  const asked = (params ?? {}) as Record<string, unknown>;
  const unknown = Object.keys(asked).filter((field) => field !== 'since');
  if (unknown.length > 0) {
    return fail(`"console.changes" takes "since"; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  const since = asked.since ?? 0;
  if (typeof since !== 'number' || !Number.isInteger(since) || since < 0) {
    return fail('"since" is the number of a change, and the changes made after it are answered: 0, or left out, for every change kept');
  }
  const log = world.changes();
  if (since > log.latest) {
    // A number from another run of the console, which counts from 1 again: an empty list would say nothing had happened.
    return fail(`there is no change ${since} yet: the latest is ${log.latest}`);
  }
  const { changes, dropped } = log.since(since);
  const lines = [
    ...(dropped ? [dropped.from === dropped.to ? `Change ${dropped.from} is no longer kept.` : `Changes ${dropped.from} to ${dropped.to} are no longer kept.`] : []),
    ...changes.map(changeLine),
  ];
  const none = log.latest === 0 ? 'No change has been made: the console is as it was found.' : `No change has been made since change ${since}.`;
  const waiting = world.held().waiting();
  const now = log.now();
  // One whose moment has come is being made: it is held until it is answered.
  const held = waiting.map((one) => `Held until ${clockOf(one.atMs)}, ${one.atMs > now ? `in ${spanSaid(one.atMs - now)}` : 'being made now'}: ${callSaid(one)}`);
  return ok({ changes, ...(dropped ? { dropped } : {}), waiting, words: [lines.length > 0 ? lines.join('\n') : none, ...held].join('\n') });
}

/** The changes a restore dropped unmade, as one thing its change did: each by its call and the moment it was held for. */
function droppedSaid(dropped: readonly Waiting[]): string {
  const each = dropped.map((one) => `${callSaid(one)} at ${clockOf(one.atMs)}`).join('; ');
  return `${dropped.length === 1 ? 'the change' : `the ${dropped.length} changes`} held for a later moment ${dropped.length === 1 ? 'is' : 'are'} dropped, unmade: ${each}`;
}

/**
 * `console.restore`: puts the screen's arrangement back as it stood after a
 * change, as one change by the agent, and answers its receipt: everything
 * it put back, each with the changes that altered it since and who made
 * them. It takes the number and nothing else. It is the one way back: a
 * change is taken back by restoring to the number before it, and a restore
 * by restoring to the number before the restore.
 *
 * A restore that is made drops every change held for a later moment: each
 * was asked for over the arrangement gone back from, and made after it
 * would be made over another. The dropping is a part of the restore's
 * change, so it is in the receipt and in the log, and a restore with
 * nothing else to put back is a change for it. One that is refused drops
 * nothing.
 */
function consoleRestore(params: unknown, world: World): AgentAnswer {
  const asked = (typeof params === 'object' && params !== null && !Array.isArray(params) ? params : {}) as Record<string, unknown>;
  const unknown = Object.keys(asked).filter((field) => field !== 'to');
  if (unknown.length > 0) {
    return fail(`"console.restore" takes "to" and nothing else; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  const to = asked.to;
  if (typeof to !== 'number' || !Number.isInteger(to) || to < 0) {
    return fail('"to" is the number of a change, as its receipt gives it: the arrangement is put back as it stood after that change; 0 for the console as it was found when it started');
  }
  const dropped: Waiting[] = [];
  const { made, receipt } = asAgent(world, () => {
    const back = world.restore(to);
    if (!('problem' in back)) {
      dropped.push(...world.held().drop());
      if (dropped.length > 0) {
        world.changes().record({ said: droppedSaid(dropped) });
      }
    }
    return back;
  });
  if ('problem' in made) {
    return fail(made.problem);
  }
  // A site that is not the one there was then is left, and said: in the words, and in `warnings` by its id.
  const answer = receiptAnswer(receipt, { warnings: sitesLeftSaid(made, to) }, 'Not put back');
  return answer.ok && dropped.length > 0 ? { ok: true, result: { ...(answer.result as Record<string, unknown>), dropped } } : answer;
}

/**
 * Every method's answer goes through this: a method that is not there is said
 * so, with the ones that are. `site` is the id of the site a call about one
 * is for; where none is named, the first site's.
 */
export function callAgent(method: string, params: unknown, world: World, site?: string): AgentAnswer {
  // A method the console answers no more is told what took its place.
  const gone = typeof method === 'string' ? goneSaid(method) : null;
  if (gone !== null) {
    return fail(gone);
  }
  if (typeof method !== 'string' || !(method in METHODS)) {
    return fail(`there is no method ${JSON.stringify(method)}; the methods are ${Object.keys(METHODS).join(', ')}`);
  }
  if (method.startsWith('bench.')) {
    const at = world.site(site);
    if (!at) {
      return fail(`there is no site ${site === undefined ? 'connected' : JSON.stringify(site)}; the console shows ${sitesNamed(world)}`);
    }
    return benchCall(method, params, world, at);
  }
  if (method in LAYOUT_VERBS) {
    return layoutVerb(method, params, world, site);
  }
  switch (method) {
    case 'agent.describe':
      return ok(Object.entries(METHODS).map(([name, said]) => ({ method: name, params: said.params, what: said.what })));
    case 'console.describe':
      return consoleRead(params, world, site);
    case 'console.changes':
      return consoleChanges(params, world);
    case 'console.restore':
      return consoleRestore(params, world);
    case 'console.wait':
      // It waits on the screen, and so is answered where calls may wait (`consoleWait`); never here.
      return fail('"console.wait" waits on the screen, and is answered by the agent link');
    case 'library.list':
      return libraryRead(params, world, site);
    case 'component.define': {
      const problems: string[] = [];
      const { made: kind, receipt } = asAgent(world, () => world.library().define(params, problems));
      // The kind as the library tells of it is read with `library.list`.
      return kind ? receiptAnswer(receipt, { problems }) : fail('the component was not defined', problems);
    }
    case 'component.remove': {
      const name = (params as { name?: unknown } | null)?.name;
      if (typeof name !== 'string' || name.trim() === '') {
        return fail('"name" is the name of a kind made on the way');
      }
      if (isBuiltIn(name)) {
        return fail(`${name} is a kind the console was built with`);
      }
      const state = world.layout();
      const tree = state.tree ?? state.defaultTree();
      if (componentsOf(tree).some((found) => found.kind === name)) {
        return fail(`a ${name} is on the screen: take it out of the tree first`);
      }
      const { made: removed, receipt } = asAgent(world, () => world.library().remove(name));
      return removed ? receiptAnswer(receipt) : fail(`no kind ${name} was made on the way`);
    }
    case 'layout.get':
      return layoutRead(params, world, site);
    case 'layout.set': {
      // MCP's tool takes its one argument wrapped so that it is an object; the RPC method takes the tree itself.
      if (typeof params === 'object' && params !== null && !Array.isArray(params) && 'tree' in params) {
        return fail('layout.set takes the tree itself, not { "tree": ... }: over MCP layout_set wraps its argument under "tree", on /rpc it does not');
      }
      const problems: string[] = [];
      const unnamed: string[] = [];
      const read = parseTree(componentsNamed(params, world, unnamed), problems);
      if (!read.node) {
        return fail('that is not a tree of station', problems);
      }
      const placing = problemsPlacingTree(read.node, world);
      if (placing.length > 0) {
        return fail('the tree was not shown: some of what it names cannot be placed', [...problems, ...placing, ...new Set(unnamed)]);
      }
      const tree = read.node;
      const { receipt } = asAgent(world, () => world.layout().set(tree));
      return receiptAnswer(receipt, { warnings: [...problems, ...sitesPlacedNowhere(tree, world)] });
    }
    case 'sites.add':
      return sitesAdd(params, world);
    case 'sites.remove':
      return sitesRemove(world, site);
    case 'sites.seek':
      return sitesSeek(params, world);
    case 'sites.live':
      return sitesLive(params, world);
    case 'layout.reset':
      if (world.layout().tree === null) {
        return fail('the screen already shows the tree made from what is connected');
      }
      return receiptAnswer(asAgent(world, () => world.layout().set(null)).receipt);
    default:
      return fail(`there is no method ${JSON.stringify(method)}`);
  }
}

/**
 * A verb that changes the tree: one call, one edit of the tree's engine, one
 * receipt. What the verb names is found first, in words (`editOf`): a panel
 * by what the screen calls it, and a robot or a station camera a component
 * is keyed by, by its label. The call is then made whole or not at all:
 * anything the engine could not do, and anything the tree it makes cannot
 * place, refuses it, and the tree stays as it was.
 */
function layoutVerb(method: string, params: unknown, world: World, site?: string): AgentAnswer {
  const state = world.layout();
  const tree = state.tree ?? state.defaultTree();
  const sites = world.sites().map((one) => one.id);
  const read = editOf(method, params, site, { panels: world.panels(), sites });
  if ('problem' in read) {
    return fail(read.problem);
  }
  const unnamed: string[] = [];
  const edit = componentsNamed(read.edit, world, unnamed) as Record<string, unknown>;
  // A component is on the screen once: one that is there already is moved, or changes places, and is not brought again.
  const brought = broughtBy(edit);
  const there = brought ? onScreen(tree, brought, sites[0]) : null;
  if (there) {
    const self = edit.op === 'replace' && there.kind === edit.kind && (there.key ?? null) === edit.key && (there.site ?? sites[0]) === edit.site;
    const instead = edit.op === 'place' ? 'layout.move moves it' : self ? 'it is the panel named, and layout.options gives a panel its options' : 'layout.swap has two panels change places';
    return fail(`${describeComponent(there)} is on the screen already: ${instead}`);
  }
  const problems: string[] = [];
  const after = applyEdit(tree, edit, problems, sites[0]);
  if (!after) {
    return fail('the last panel of the screen is not taken away: layout.replace puts another in its place, and layout.reset shows the tree made from what is connected');
  }
  if (problems.length > 0 || after === tree) {
    return fail('nothing in the tree was changed', problems);
  }
  const placing = problemsPlacingTree(after, world);
  if (placing.length > 0 || unnamed.length > 0) {
    // A name that found nothing is said after what the tree made of it.
    return fail('the tree was not changed: what the call names cannot be placed', [...placing, ...new Set(unnamed)]);
  }
  const { receipt } = asAgent(world, () => state.set(after));
  // The tree as it is now is read with `layout.get`.
  return receiptAnswer(receipt, { warnings: sitesPlacedNowhere(after, world) });
}

/**
 * The calls about one site's bench, for the site the call named: what it is
 * taken to be, and the verbs that say what it is. A verb is one operation of
 * the bench's engine, made whole or not at all; what it changed is taken
 * back as any change is, with `console.restore` to the number before it.
 */
function benchCall(method: string, params: unknown, world: World, at: SiteWorld): AgentAnswer {
  const bench = at.bench();
  if (method === 'bench.describe') {
    // The read is one site's, and is narrowed as every read is: to a robot of it, and to how much is asked for.
    const scope = scopeAsked(method, params, world, at.id, ['site', 'robot', 'link']);
    if ('refused' in scope) {
      return fail(scope.refused);
    }
    return ok(scope.link !== null ? linkSummary(world, at, scope) : scope.detail === 'full' ? benchFull(at, scope) : benchSummary(world, at, scope));
  }
  if (!(method in BENCH_VERBS)) {
    return fail(`there is no method ${JSON.stringify(method)}`);
  }
  // What the verb names is found on the bench as it stood before the call: the bench keeps each thing by its key.
  const read = operationOf(method, params, bench.describe(), at.id, (key) => bench.materials(key));
  if ('problem' in read) {
    return fail(read.problem);
  }
  const { made, receipt } = asAgent(world, () => bench.apply([read.operation]));
  // The bench as it stands is read with `bench.describe`.
  return made.problems.length > 0 ? fail('nothing on the bench was changed', problemsSaid(made.problems)) : receiptAnswer(receipt);
}

/** The sites a call names, and those of them the console does not show; every site where the call names none. */
function sitesIn(raw: unknown, world: World): { sites: SiteWorld[]; unknown: string[] } | { refused: AgentAnswer } {
  if (raw === undefined || raw === null) {
    return { sites: world.sites(), unknown: [] };
  }
  if (!Array.isArray(raw)) {
    return { refused: fail('"sites" is a list of the ids of sites') };
  }
  const sites: SiteWorld[] = [];
  const unknown: string[] = [];
  for (const id of raw) {
    const site = typeof id === 'string' ? world.site(id) : null;
    if (site) {
      if (!sites.includes(site)) {
        sites.push(site);
      }
    } else {
      unknown.push(JSON.stringify(id));
    }
  }
  return { sites, unknown };
}

/** The sites' timelines after a call, for its answer. */
function recordingsOf(sites: SiteWorld[]): { id: string; recording: StationForAgent['recording'] }[] {
  return sites.map((site) => ({ id: site.id, recording: site.station().recording }));
}

/** Attaches a station, by the address a person would type; the console connects by itself. */
function sitesAdd(params: unknown, world: World): AgentAnswer {
  const address = (params as { address?: unknown } | null)?.address;
  if (typeof address !== 'string' || address.trim() === '') {
    return fail('"address" is the address of a station, as a person types it: robot.local, 10.0.0.5:8889, or ws://robot.local:8889');
  }
  const { made, receipt } = asAgent(world, () => world.addSite(address.trim()));
  // The receipt names the site by the id it was given; what it shows is read with `console.describe`.
  return 'problem' in made ? fail(made.problem) : receiptAnswer(receipt);
}

/** Takes a site out. It has to be named: a call that removes cannot mean the first by leaving it out. */
function sitesRemove(world: World, site?: string): AgentAnswer {
  if (typeof site !== 'string' || site.trim() === '') {
    return fail(`name the site to remove, as "site"; the console shows ${sitesNamed(world)}`);
  }
  const { made: removed, receipt } = asAgent(world, () => world.removeSite(site.trim()));
  return removed ? receiptAnswer(receipt) : fail(`there is no site ${JSON.stringify(site)}; the console shows ${sitesNamed(world)}`);
}

/**
 * What a seek is told where the moment to show is not said as it is taken.
 * The moment was "atMs" once, and that word now says when a change is to be
 * made, beside any call's parameters: a call written by that habit is told
 * the two apart at once, in place of being held for a moment long past.
 */
const SEEK_MOMENT =
  'sites.seek shows the moment said as "toMs", a moment on the console\'s clock in milliseconds since the epoch, or as "ago", seconds before now: exactly one of the two. "atMs" is not it: beside a call\'s parameters it says when a change is to be made';

/**
 * `sites.seek`: puts the cursor of each site at one moment on the console's
 * clock. The moment is said as itself (`toMs`) or as seconds before now
 * (`ago`), now being the console's clock as the seek is made: a seek held
 * for a later moment counts back from that one.
 */
function sitesSeek(params: unknown, world: World): AgentAnswer {
  const asked = (params ?? {}) as { toMs?: unknown; ago?: unknown; atMs?: unknown; sites?: unknown };
  const said = (value: unknown): boolean => value !== undefined && value !== null;
  if (said(asked.atMs) || said(asked.toMs) === said(asked.ago)) {
    return fail(SEEK_MOMENT);
  }
  if (said(asked.toMs) && (typeof asked.toMs !== 'number' || !Number.isFinite(asked.toMs))) {
    return fail('"toMs" is a moment on the console\'s clock, in milliseconds since the epoch');
  }
  if (said(asked.ago) && (typeof asked.ago !== 'number' || !Number.isFinite(asked.ago) || asked.ago < 0)) {
    return fail('"ago" is how long before now the moment to show is, in seconds: 0 or more');
  }
  const toMs = said(asked.toMs) ? (asked.toMs as number) : world.changes().now() - (asked.ago as number) * 1000;
  const named = sitesIn(asked.sites, world);
  if ('refused' in named) {
    return named.refused;
  }
  if (named.sites.length === 0) {
    return fail(`there is no site to seek; the console shows ${sitesNamed(world)}`);
  }
  const { receipt } = asAgent(world, () => world.seek(toMs, named.sites));
  // A site the console does not show is said beside the change, as a wrong edit is beside the one it made.
  const after = recordingsOf(named.sites);
  const warnings = [
    ...named.unknown.map((id) => `there is no site ${id}; the console shows ${sitesNamed(world)}`),
    // A site whose window has not the moment asked for keeps its cursor where the window reaches, and says so.
    ...after.flatMap(({ id, recording }) => {
      const stationMs = onStationClock(toMs, recording.clockOffsetMs ?? 0);
      return recording.cursorMs !== null && Math.abs(recording.cursorMs - stationMs) > 1
        ? [`${id} could not go there: its window runs from ${Math.round(recording.window.startMs)} to ${Math.round(recording.window.endMs)} on its station's clock, and its cursor stands at ${Math.round(recording.cursorMs)}`]
        : [];
    }),
  ];
  // Each site's timeline as it stands is read with `console.describe`: the receipt says the moment shown as its station's clock reads it.
  return receiptAnswer(receipt, { warnings });
}

function sitesLive(params: unknown, world: World): AgentAnswer {
  const named = sitesIn(((params ?? {}) as { sites?: unknown }).sites, world);
  if ('refused' in named) {
    return named.refused;
  }
  if (named.sites.length === 0) {
    return fail(`there is no site to return to live; the console shows ${sitesNamed(world)}`);
  }
  const { receipt } = asAgent(world, () => world.live(named.sites));
  const warnings = named.unknown.map((id) => `there is no site ${id}; the console shows ${sitesNamed(world)}`);
  return receiptAnswer(receipt, { warnings });
}

/** The sites the console shows, in words, for saying which there are. */
function sitesNamed(world: World): string {
  const known = world.sites().map((site) => site.id);
  return known.length === 0 ? 'no site' : known.length === 1 ? `one: ${known[0]}` : `several: ${known.join(', ')}`;
}

/**
 * A tree as a call wrote it, or the edit a verb came to, with the robots and
 * the station cameras its components are keyed by found on their sites: one named by its
 * label is given its key, which is what a tree keeps a component by. A key
 * the site has is left as it is, and so is anything written as a key. A name
 * that finds nothing is left too, for the tree's own check to refuse, and why
 * it found nothing is added to `unnamed`. What a component is given by way of
 * options is not read.
 */
function componentsNamed(said: unknown, world: World, unnamed: string[]): unknown {
  if (Array.isArray(said)) {
    return said.map((one) => componentsNamed(one, world, unnamed));
  }
  if (typeof said !== 'object' || said === null) {
    return said;
  }
  const record = Object.fromEntries(Object.entries(said).map(([field, value]) => [field, field === 'options' ? value : componentsNamed(value, world, unnamed)]));
  const keyed = typeof record.kind === 'string' ? kindOf(record.kind)?.keyed : undefined;
  const at = record.site === undefined || typeof record.site === 'string' ? world.site(record.site) : null;
  if (typeof record.key !== 'string' || !at || (keyed !== 'robot' && keyed !== 'camera')) {
    return record;
  }
  const station = at.station();
  const things = keyed === 'robot' ? station.robots : station.cameras;
  if (things.some((thing) => thing.key === record.key) || (keyed === 'robot' ? isRobotKey(record.key) : record.key.startsWith('camera:'))) {
    return record;
  }
  const found = keyed === 'robot' ? robotNamed(record.key, station.robots, at.id) : stationCameraNamed(record.key, station.cameras, at.id);
  if ('problem' in found) {
    unnamed.push(found.problem);
    return record;
  }
  return { ...record, key: 'robot' in found ? found.robot.key : found.camera.key };
}

/**
 * What stands in the way of a tree on the console's sites: a site it does
 * not show, a kind not in the library, a key the component's site does not
 * have, a queue it lacks, a component named twice.
 */
function problemsPlacingTree(tree: LayoutNode, world: World): string[] {
  const known = world.sites().map((site) => site.id);
  const devicesOf = (station: StationForAgent): SiteDevices => ({
    queueTypes: [...new Set(station.queues.map((queue) => queue.type.replace(/^QDT_/, '')))],
    cameras: station.cameras.filter((camera) => camera.stream !== null).map((camera) => camera.key),
    thermals: station.cameras.filter((camera) => camera.stream === 'thermal').map((camera) => camera.key),
    // A camera whose stream nothing shows: said by its type where a tree tries to place it.
    unshown: station.cameras
      .filter((camera) => camera.stream === null)
      .map((camera) => ({ key: camera.key, type: station.queues.find((queue) => queue.id === camera.key.replace(/^camera:/, ''))?.type ?? 'a type the console knows not' })),
    robots: station.robots.map((robot) => robot.key),
  });
  const said: string[] = [];
  const walk = (node: LayoutNode): void => {
    if ('component' in node) {
      const at = world.site(node.component.site);
      if (!at) {
        said.push(noSite(node.component.site!, known));
        return;
      }
      said.push(...problemsPlacing(node.component, devicesOf(at.station()), known));
      return;
    }
    node.children.forEach(walk);
  };
  walk(tree);
  // The second naming of a component is a problem of the tree's, said once for each.
  const twice = [...new Set(duplicatesOf(tree).map((at) => `${at.site === undefined ? '' : `[${at.site}] `}${at.key === undefined ? at.kind : `${at.kind} ${at.key}`} is named twice; the first of them is the one shown`))];
  return [...twice, ...said];
}

/**
 * The console in full: its sites, each a station as the console sees it,
 * the window and the layout. Narrowed to a site, that site alone; to a
 * robot, the site with that robot and its servos alone; to a camera, the
 * site with that camera alone, and nothing else.
 */
function describeConsole(world: World, scope: Pick<Scope, 'at' | 'robot' | 'camera'> = { at: null, robot: null, camera: null }): Record<string, unknown> {
  const { w, h } = world.window();
  const only = scope.robot;
  const camera = scope.camera;
  if (scope.at && camera) {
    return { sites: [{ id: scope.at.id, label: scope.at.label, cameras: scope.at.station().cameras.filter((one) => one.key === camera.key) }] };
  }
  return {
    sites: (scope.at ? [scope.at] : world.sites()).map((site) => {
      const station = site.station();
      const narrowed = only ? { ...station, robots: station.robots.filter((robot) => robot.key === only.key), servos: station.servos.filter((bus) => bus.robot === only.key) } : station;
      return { id: site.id, label: site.label, ...narrowed };
    }),
    window: { w, h },
    layout: describeLayout(world),
  };
}

/** `console.describe`: the console narrowed as every read is, in full or short of it (`consoleSummary`). */
function consoleRead(params: unknown, world: World, site?: string): AgentAnswer {
  const scope = scopeAsked('console.describe', params, world, site, ['site', 'robot', 'camera']);
  if ('refused' in scope) {
    return fail(scope.refused);
  }
  return ok(scope.detail === 'full' ? describeConsole(world, scope) : consoleSummary(world, scope));
}

/** `layout.get`: the tree in full, with the screen's panels beside it, or short of it (`layoutSummary`). A site narrows the panels to its own; the tree is the console's, and is whole. */
function layoutRead(params: unknown, world: World, site?: string): AgentAnswer {
  const scope = scopeAsked('layout.get', params, world, site, ['site']);
  if ('refused' in scope) {
    return fail(scope.refused);
  }
  if (scope.detail !== 'full') {
    return ok(layoutSummary(world, scope));
  }
  return ok({ ...describeLayout(world), panels: world.panels().filter((panel) => !scope.at || panel.site === scope.at.id) });
}

/** `library.list`: the library in full, or short of it (`librarySummary`). It is the console's own, and takes no site, robot or joint. */
function libraryRead(params: unknown, world: World, site?: string): AgentAnswer {
  const scope = scopeAsked('library.list', params, world, site, []);
  if ('refused' in scope) {
    return fail(scope.refused);
  }
  return ok(scope.detail === 'full' ? describeLibrary() : librarySummary(world, scope.detail));
}

/** The sites a tree places nothing in, where the console shows several: said, since a tree that forgets a site leaves it off the screen. */
function sitesPlacedNowhere(tree: LayoutNode, world: World): string[] {
  return placedNowhere(tree, world.sites().map((site) => site.id)).map((site) => `site ${JSON.stringify(site)} is placed nowhere: its components are placed with ${JSON.stringify({ site })}`);
}

/** The servo buses as their readings are known: each motor, and the registers read off it; a bus at a time, in the bench's order. */
export function servosOf(readings: readonly SignalInfo[], robots: readonly { key: string; bus: string }[]): StationForAgent['servos'] {
  const buses = new Map<string, { bus: string; robot: string; queueId: string; motors: Map<number, string[]> }>();
  for (const reading of readings) {
    const servo = reading.servo;
    if (!servo) {
      continue;
    }
    const bus = buses.get(servo.bus) ?? { bus: servo.bus, robot: robots.find((robot) => robot.bus === servo.bus)?.key ?? `bus:${servo.bus}`, queueId: reading.queueId, motors: new Map() };
    const fields = bus.motors.get(servo.motor) ?? [];
    if (!fields.includes(servo.field)) {
      fields.push(servo.field);
    }
    bus.motors.set(servo.motor, fields);
    buses.set(servo.bus, bus);
  }
  return [...buses.values()].map((bus) => ({
    bus: bus.bus,
    robot: bus.robot,
    queueId: bus.queueId,
    motors: [...bus.motors.keys()].sort((a, b) => a - b).map((id) => ({ id, fields: SERVO_FIELDS.filter((field) => bus.motors.get(id)!.includes(field)) })),
  }));
}

function describeLibrary(): Record<string, unknown> {
  return {
    kinds: library().map(kindSaid),
    parts: PARTS.map((part) => ({ part, what: PARTS_SAID[part] })),
    naming: NAMING_SAID,
    orbit: {
      viewpoints: Object.keys(VIEWPOINTS),
      named: Object.fromEntries(Object.entries(VIEWPOINTS).map(([name, point]) => [name, { ...point }])),
      presets: Object.fromEntries(Object.entries(ORBIT_PRESETS).map(([name, orbit]) => [name, orbitToJson(orbit)])),
      default: DEFAULT_ORBIT_PRESET,
      defaults: ORBIT_DEFAULTS,
      what: 'a camera\'s orbit, as "views.camera" takes it: a preset by its name or as { "preset": "overview" }, or the orbit itself with viewpoints by name or by azimuth, elevation, distance, target (a robot by its label or its key, one of its links, or a place on the bench) and lens; how long to rest on each (dwell) and to travel between them (travel); whether the last leads back to the first (loop) and whether it goes on for good (repeat)',
    },
    shots: {
      names: SHOT_NAMES,
      framings: FRAMINGS,
      what: 'a cinematic shot, as "views.camera" takes it: its name ("hero"), or { "shot": "arc", "subject"?: "bench" | a robot by its label or its key, "framing"?: "wide" | "medium" | "close", "arc"?: degrees 10..360, "elevation"?: degrees 0..89.5, "lens"?: 10..120, "dwell"?: seconds, "travel"?: seconds, "direction"?: "cw" | "ccw" }. The shot is expanded into an orbit; its distance is a multiple of what the subject, the bench or the robot, actually needs in the view, so it is fitted as the bench changes',
    },
  };
}

/** The tree, its line drawing, and what is warned of it: what an edit could not do, and a site it places nowhere. */
function describeLayout(world: World, warnings: string[] = []): Record<string, unknown> {
  const state = world.layout();
  const { w, h } = world.window();
  const tree = state.tree ?? state.defaultTree();
  const said = [...warnings, ...sitesPlacedNowhere(tree, world)];
  return {
    tree: treeToJson(tree),
    default: state.tree === null,
    sketch: sketchLayout(w, h, tree),
    ...(said.length > 0 ? { warnings: said } : {}),
  };
}

