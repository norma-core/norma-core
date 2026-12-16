import { describe, expect, it } from 'vitest';
import { callAgent, consoleWait, servosOf, stamped, type AgentAnswer, type ServoWorld, type SignalWorld, type SiteWorld, type StationForAgent, type ViewWorld, type World } from './methods.ts';
import { viewsCall } from './views.ts';
import { benchForAgent, type BenchDrawn, type BenchForAgent } from './bench.ts';
import { Holding, type After, type Make } from './held.ts';
import type { SignalInfo } from '../session/catalogue.ts';
import { defaultTree } from '../layout/default.ts';
import { treeToJson, type LayoutNode } from '../layout/tree.ts';
import { defaultOrbit, orbitToJson } from '../layout/orbit.ts';
import type { ViewCamera } from '../layout/views.ts';
import { benchViewsOf, type FrustumView } from '../layout/frustums.ts';
import { applyOperations, EMPTY_BENCH, type BenchConfig } from '../bench/document.ts';
import { fieldOf } from '../bench/field.ts';
import { placeOf } from '../bench/place.ts';
import type { DrawnStyle } from '../../shared/materials.ts';
import { ChangeLog, clockOf, type Change, type Changed, type How } from '../console/changes.ts';
import { alteredSince, differing, putBackSaid, type Arrangement } from '../console/arrangement.ts';
import type { SettleReport } from '../hud/settle.ts';
import type { SiteInput } from '../hud/scene.ts';
import { panelsOf } from '../console/panels.ts';
import { defineKind } from '../layout/custom.ts';
import { removeKind } from '../layout/kinds.ts';
import { MODELS } from '../bench/models.ts';
import { MODEL_NAMES } from '../../electron/mcp.ts';
import { goneSaid } from '../../shared/agent-methods.ts';

const station: StationForAgent = {
  endpoint: 'bench-a.lan:8889',
  queues: [
    { id: 'st3215/inference', type: 'QDT_ST3215_INFERENCE', state: 'read' },
    { id: 'usbvideo/e416', type: 'QDT_USB_VIDEO_FRAMES', state: 'read' },
    { id: 'system', type: 'QDT_SYSTEM', state: 'read' },
  ],
  robots: [
    { key: 'bus:A|0', label: 'SO-101 follower', model: 'so101', role: 'follower', place: placeOf({ at: { x: 0.4, y: 0, z: -0.35 } }), hidden: false },
    { key: 'bus:A|1', label: 'SO-101 leader', model: 'so101', role: 'leader', place: placeOf({ at: { x: 0.4, y: 0, z: 0.35 } }), hidden: false },
  ],
  cameras: [{ key: 'camera:1', label: 'Camera 1', stream: 'video', state: 'live', hidden: false, showing: 'live', picture: null }],
  lamps: [],
  signals: [{ id: 'system/rx.cpu[0].usage', path: 'system/rx.cpu[0].usage', last: 0.2, min: 0, max: 1 }],
  servos: [],
  lanes: [{ id: 'system/rx.cpu[0].usage' }],
  lanesAutomatic: true,
  notes: [{ level: 'info', text: 'the bench is laid out by default' }],
  recording: {
    follow: true,
    window: { startMs: 1_760_000_000_000, endMs: 1_760_000_060_000 },
    cursorMs: null,
    extent: { startMs: 1_759_999_000_000, endMs: 1_760_000_060_000 },
    extentKnown: true,
    shapeSampling: false,
    clockOffsetMs: 12,
  },
};

/** What the test's bench knows of a robot's description: the first arm's links. The second arm it has no description of. */
const LINKS = new Map([['bus:A|0', ['base', 'wrist', 'gripperframe']]]);
const linksOf = (robot: string): readonly string[] | null => LINKS.get(robot) ?? null;

/** How a fake notes a change in its world's log, as the console's own mutators do. */
type Note = (changed: Changed, how?: How) => void;

/**
 * The bench as the console keeps it: what was said, changed by the console's
 * own operations and replaced whole by each, over what the station has. A
 * thing is where what was said puts it, or where the station's defaults do;
 * a camera nothing places is nowhere.
 */
function fakeBench(drawn: DrawnStyle | null = null, note: Note = () => undefined) {
  let said: BenchConfig = EMPTY_BENCH;
  const describeIt = (): BenchForAgent => {
    const { things, cameras } = said;
    return benchForAgent(
      {
        ...emptyBench,
        robots: station.robots.map((robot) => {
          const was = things[robot.key];
          return {
            key: robot.key,
            source: { kind: 'bus' as const, bus: { motors: [] } as never },
            bus: { motors: [] } as never,
            dogzilla: null,
            model: 'so101' as const,
            role: robot.role as 'follower' | 'leader',
            confidence: 'low' as const,
            label: was?.label ?? robot.label,
            place: was?.place ? placeOf(was.place) : robot.place!,
            jointMotors: [],
            hidden: false,
            materials: was?.materials ?? {},
            device: LINKS.has(robot.key) ? ({ links: LINKS.get(robot.key) } as never) : null,
            because: 'the defaults',
            origins: {
              model: 'default' as const,
              role: 'default' as const,
              label: was?.label ? ('config' as const) : ('default' as const),
              place: was?.place ? ('config' as const) : ('default' as const),
              materials: was?.materials ? ('config' as const) : ('default' as const),
            },
          };
        }),
        cameras: station.cameras.map((camera) => {
          const was = cameras[camera.key];
          return {
            key: camera.key,
            // What it records is its queue's: the station above records light, on a queue of video frames.
            camera: { type: camera.stream === 'video' ? 'QDT_USB_VIDEO_FRAMES' : camera.stream === 'thermal' ? 'QDT_THERMAL' : '' } as never,
            label: was?.label ?? camera.label,
            place: was?.place ? placeOf(was.place) : null,
            hidden: was?.hidden ?? false,
            materials: was?.materials ?? {},
            origins: {
              label: was?.label !== undefined ? ('config' as const) : ('default' as const),
              place: was?.place ? ('config' as const) : ('default' as const),
              materials: was?.materials ? ('config' as const) : ('default' as const),
            },
          };
        }),
        links: [],
        notes: [],
      },
      'two arms, laid out by default',
      [],
      drawn,
    );
  };
  return {
    describe: describeIt,
    // No screen draws these robots: each is as the bench has it, with nothing read of its description. Each camera's stream runs, as the station above says it.
    drawn: (): BenchDrawn => ({
      robots: describeIt().robots.map((robot) => ({
        key: robot.key,
        label: robot.label,
        place: robot.place,
        device: LINKS.has(robot.key) ? { motors: [], links: LINKS.get(robot.key)!, stand: { at: [0, 0, 0], up: [0, 0, 1], front: [1, 0, 0] } } : null,
        joints: null,
        pose: [],
        hidden: robot.hidden,
        waiting: null,
      })),
      streams: station.cameras.map((camera) => ({ key: camera.key, showing: camera.showing, state: camera.state, reason: null })),
    }),
    apply: (operations: unknown[]) => {
      const made = applyOperations(said, operations, linksOf);
      const changed = JSON.stringify(made.config) !== JSON.stringify(said);
      if (changed) {
        said = made.config;
        note({ site: 'bench-a', said: 'the bench was said anew' });
      }
      return { problems: made.problems, changed };
    },
    materials: (key: string) => said.things[key]?.materials ?? said.cameras[key]?.materials ?? {},
    /** What was said of it, as an arrangement keeps it; and the whole of it put as it was said before. */
    said: () => said,
    put: (config: BenchConfig) => {
      said = config;
    },
  };
}

const emptyBench = { robots: [], cameras: [], links: [], notes: [] } as const;

/** A site's servos as these tests do not exercise them: no bus, motion off. Its robots are the station's, the first with the links the bench knows of it. */
const fakeServos = (): ServoWorld => ({
  allowed: () => false,
  station: () => 'connected',
  frameAgeMs: () => 0,
  fresh: () => true,
  facts: () => ({ frameId: null, timeMs: null, run: null, servoDevices: [], dogzillas: [], jointQueues: [], mirroring: [], cameras: [], lamps: [], queues: [] }),
  robots: () => station.robots.map((robot) => ({ key: robot.key, label: robot.label, jointMotors: [], device: LINKS.has(robot.key) ? { links: LINKS.get(robot.key)!, motors: [] } : null })),
  enqueue: async () => [],
  entriesAfter: async () => [],
  tail: async () => [],
  entry: async () => Promise.reject(new Error('not in this test')),
  note: () => undefined,
});

/** A site's signals as these tests do not read them: none seen, no lane, no recording. */
const fakeSignals = (): SignalWorld => ({
  find: () => [],
  lanes: () => [],
  room: 8,
  automatic: () => true,
  pin: () => false,
  unpin: () => undefined,
  leaveToConsole: () => false,
  extent: () => null,
  read: async (_ids, from, to) => ({ first: from, last: to, frames: [], series: new Map() }),
});

/**
 * A site's views and cameras as these tests do not lay out a bench: the bench views the tree gives the site
 * (`inTree`), with no rectangle, and one default view through main where it gives none.
 */
const fakeViews = (note: Note = () => undefined, site = 'bench-a', inTree: () => FrustumView[] = () => []): ViewWorld => {
  const cameras = new Map<string, ViewCamera>([['main', { name: 'main', orbit: defaultOrbit() }]]);
  return {
    views: () => {
      const found = inTree();
      return found.length > 0 ? found.map((view) => ({ ...view, rect: null })) : [{ view: 'default', camera: 'main', rect: null, frustums: null }];
    },
    cameras: () => [...cameras.values()],
    // The station's one camera has shown frames 1280 × 720; any other none yet.
    fieldOf: (key) => fieldOf(key === 'camera:1' ? { width: 1280, height: 720 } : null),
    setCamera: (camera) => {
      // As the console notes it: by the view that looks through it, and nothing where the camera is as it was.
      if (JSON.stringify(cameras.get(camera.name)) !== JSON.stringify(camera)) {
        note(camera.name === 'main' ? { site, view: 'default', camera: 'main', said: 'looks through main' } : { site, camera: camera.name, said: 'made' }, { glideMs: camera.name === 'main' ? camera.orbit.travel * 1000 : 0 });
      }
      cameras.set(camera.name, camera);
    },
    removeCamera: (name) => {
      if (name === 'main' || !cameras.has(name)) {
        return false;
      }
      cameras.delete(name);
      note({ site, camera: name, said: 'taken out' });
      return true;
    },
    // As the screen samples it: once, from the lens of the station camera main stands at, named by its key in the scene.
    visibility: async (view, samples) => {
      const through = cameras.get('main')?.through;
      return through === undefined
        ? { view, samples: samples ?? 16, objects: [], overall: 0, min: 0, max: 0 }
        : { view, samples: 1, objects: [], overall: 0, min: 0, max: 0, through: `${site}:${through}` };
    },
  };
};

/**
 * The panels of a tree as the screen has them once a scene is built, for the
 * sites given: a robot's and a camera's headed by its label, as its site's
 * bench has it. No scene has given any a rectangle.
 */
const panelsFor = (tree: LayoutNode, sites: readonly SiteWorld[]) =>
  panelsOf(
    tree,
    [],
    sites.map((one) => {
      const told = one.bench().describe();
      // A site with a recording and a lane, so that its timeline and its traces draw something as a station's do.
      return { id: one.id, robots: told.robots.map((robot) => ({ id: robot.key, label: robot.label })), cameras: told.cameras, thermals: [], timeline: {}, lanes: [{}] } as never;
    }),
    sites.map((one) => one.id),
  );

/** What the calls to seek and to return to live asked of the world, in their order. */
const sought: { seek: [number, string[]] | null; live: string[] | null }[] = [];

/**
 * A world over the station above, with the layout and what was said of each
 * bench kept after each change as the console keeps them: one site, or by
 * `others` several, the rest being the same station under other ids, their
 * clocks read differently.
 */
function world(others: string[] = []): World & {
  /** The tree as it was said; null where it is the default. */
  tree(): LayoutNode | null;
  /** Another site's bench, there since the console was found: a restore puts it back by that site's id. */
  alsoBench(id: string, bench: ReturnType<typeof fakeBench>): void;
  added: string[];
  removed: string[];
  left: { attachedSince: string[]; takenOutSince: string[] };
  /** What each site showed in the scene last built, as a test says it; empty while no scene has been built, and no panel is known to draw nothing. */
  shown: SiteInput[];
} {
  let tree: LayoutNode | null = null;
  const shown: SiteInput[] = [];
  const changes = new ChangeLog();
  // What is asked for a later moment stays held: no moment comes in a test that does not move time.
  const held = new Holding(changes, () => () => {});
  const note: Note = (changed, how) => void changes.record(changed, how);
  const added: string[] = [];
  const removed: string[] = [];
  // The sites a restore finds are not the ones there were then, as a test says them.
  const left = { attachedSince: [] as string[], takenOutSince: [] as string[] };
  const bench = fakeBench(null, note);
  // The arrangement, as far as this world has one: the tree, and what was said of each bench, by its site. Kept after each
  // change as the console keeps it, and compared by the console's own comparison.
  const benches = new Map([['bench-a', bench]]);
  const arrangement = (): Arrangement => ({
    tree,
    kinds: [],
    sites: new Map([...benches].map(([id, one]) => [id, { attach: 1, bench: one.said(), cameras: new Map(), lanes: 'automatic' as const, timeline: { follow: true, spanMs: 60_000, window: null, cursorMs: 0 } }])),
  });
  const stood = new Map<number, Arrangement>([[0, arrangement()]]);
  changes.onMade = (change) => void stood.set(change.change, arrangement());
  const siteViews = fakeViews(note, 'bench-a', () => benchViewsOf(tree ?? made(), 'bench-a', 'bench-a'));
  const site: SiteWorld = { id: 'bench-a', label: 'bench-a.lan', station: () => station, bench: () => bench, servos: fakeServos, views: () => siteViews, signals: fakeSignals };
  const rest: SiteWorld[] = others.map((id, index) => {
    const views = fakeViews(note, id, () => benchViewsOf(tree ?? made(), id, 'bench-a'));
    return {
      id,
      label: `${id}.lan`,
      station: () => ({ ...station, endpoint: `${id}-arm-01:8889`, recording: { ...station.recording, follow: false, cursorMs: 1_760_000_030_000 + index * 1000, clockOffsetMs: 12 + (index + 1) * 40 } }),
      bench: () => bench,
      servos: fakeServos,
      views: () => views,
      signals: fakeSignals,
    };
  });
  const every = [site, ...rest];
  /** The tree made from what is connected. */
  const made = (): LayoutNode => defaultTree({ cameras: ['camera:1'], robots: ['bus:A|0', 'bus:A|1'] });
  return {
    tree: () => tree,
    alsoBench: (id, one) => {
      benches.set(id, one);
      stood.set(0, arrangement());
    },
    added,
    removed,
    left,
    shown,
    // What each site showed in the scene last built is what a test says it showed; where it says nothing, each site shows what its bench has.
    panels: () => (shown.length > 0 ? panelsOf(tree ?? made(), [], shown, every.map((one) => one.id)) : panelsFor(tree ?? made(), every)),
    // What the console puts back and how is tried on a console (`restore.test.ts`). This one puts back the tree and what
    // was said of each bench, as they stood after the change, and says each as the console does; a change not made yet
    // it refuses in the console's words.
    restore: (to) => {
      if (to > changes.latest) {
        return { problem: `there is no change ${to} yet: the latest is ${changes.latest}` };
      }
      const then = stood.get(to)!;
      const since = [...stood].filter(([change]) => change >= to).map(([change, kept]) => ({ change, arrangement: kept }));
      const putBack = differing(arrangement(), then).map((part) => ({ part, altered: alteredSince(part, since).map((change) => ({ change, by: changes.get(change)!.by })) }));
      for (const one of putBack) {
        if (one.part.part === 'tree') {
          tree = then.tree;
        } else if (one.part.part === 'bench') {
          benches.get(one.part.site)!.put(then.sites.get(one.part.site)!.bench);
        }
        note(putBackSaid(one, to, arrangement()), one.part.part === 'tree' ? { glideMs: 400 } : undefined);
      }
      return { putBack, ...left };
    },
    sites: () => every,
    site: (id) => (id === undefined ? site : (every.find((one) => one.id === id) ?? null)),
    addSite: (address) => {
      added.push(address);
      if (address === 'nowhere') {
        return { problem: '"nowhere" is not a station address' };
      }
      note({ site: 'new', said: `attached, at ${address}` });
      return { site: { id: 'new', label: 'new.lan', address } };
    },
    removeSite: (id) => {
      removed.push(id);
      if (id === 'nowhere') {
        return null;
      }
      note({ site: id, said: 'taken out of the console' });
      return { id, label: `${id}.lan`, address: `${id}.local:8889` };
    },
    window: () => ({ w: 1616, h: 1016 }),
    seek: (atMs, sites) => {
      sought.push({ seek: [atMs, sites.map((one) => one.id)], live: null });
      sites.forEach((one) => note({ site: one.id, said: `its timeline is held at ${atMs}` }));
    },
    live: (sites) => {
      sought.push({ seek: null, live: sites.map((one) => one.id) });
      sites.forEach((one) => note({ site: one.id, said: 'its timeline follows the station live' }));
    },
    settle: async () => ({ settled: true, waitedMs: 12, still: [] }),
    changes: () => changes,
    held: () => held,
    stamp: () => ({ nowMs: changes.now(), change: changes.latest, drawn: changes.latest }),
    library: () => ({
      define: (value, problems) => {
        const kind = defineKind(value, problems);
        if (kind) {
          changes.record({ kind: kind.name, said: 'defined' });
        }
        return kind;
      },
      remove: (name) => {
        const gone = removeKind(name);
        if (gone) {
          changes.record({ kind: name, said: 'taken out of the library' });
        }
        return gone;
      },
    }),
    layout: () => ({
      tree,
      defaultTree: made,
      set: (next) => {
        // A tree that says what the one shown says is no change.
        if (JSON.stringify(next) !== JSON.stringify(tree)) {
          tree = next;
          note({ said: next === null ? 'the tree is the default again' : 'the panels are arranged anew' }, { glideMs: 400 });
        }
      },
    }),
  };
}

const call = (method: string, params: unknown = null, at: World = world(), site?: string): AgentAnswer => callAgent(method, params, at, site);
const result = (answer: AgentAnswer): Record<string, any> => {
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  return (answer as { result: Record<string, any> }).result;
};
/**
 * What a call that changed something answered: the change as logged, said in
 * words, with what could not be done, and nothing of the state after. Gives
 * the whole answer, its receipt among it.
 */
const changed = (answer: AgentAnswer): { receipt: Change; words: string; problems?: string[]; warnings?: string[] } => {
  const said = result(answer);
  expect(Object.keys(said).filter((field) => !['receipt', 'words', 'problems', 'warnings'].includes(field)), JSON.stringify(said)).toEqual([]);
  expect(said.receipt, JSON.stringify(said)).toMatchObject({ change: expect.any(Number), by: 'agent', atMs: expect.any(Number), doneAtMs: expect.any(Number) });
  expect(said.words).toContain(`Change ${said.receipt.change}: `);
  return said as { receipt: Change; words: string; problems?: string[]; warnings?: string[] };
};
/** The layout as a read gives it: what a change no longer answers. */
const layoutOf = (at: World): Record<string, any> => result(call('layout.get', { detail: 'full' }, at));
/** A site's bench as a read gives it. */
const benchOf = (at: World, site?: string): Record<string, any> => result(call('bench.describe', { detail: 'full' }, at, site));
/** A site's cameras as a read gives them, by name. */
const camerasOf = async (at: World): Promise<Array<Record<string, any>>> => result(await viewsCall('views.list', null, at)).sites[0].cameras;

/** The console's clock where a test of waiting begins. */
const T0 = 1_760_000_000_000;

/** The screen at rest, as the real one answers: asked with no time to answer in, it can only say that nothing was sent to be drawn since. */
const atRest = (timeoutMs: number): SettleReport =>
  timeoutMs > 0 ? { settled: true, waitedMs: 0, still: [] } : { settled: false, waitedMs: 0, still: ['the latest change is not yet sent to be drawn'] };

/**
 * A world whose clock, drawn change and screen a test moves by hand: what
 * `console.wait` waits on. The screen is at rest unless `screen` answers
 * otherwise; time passes only where the waiting sleeps, or `screen` moves it.
 * A change held for a later moment is made as the sleeping passes it.
 */
function waiting(screen: (timeoutMs: number, at: { now: number; drawn: number }) => SettleReport = atRest) {
  const at = { now: T0, drawn: 0 };
  const changes = new ChangeLog(() => at.now);
  const asked: number[] = [];
  const slept: number[] = [];
  const timers: { atMs: number; fire: () => void; off: boolean }[] = [];
  const after: After = (ms, fire) => {
    const timer = { atMs: at.now + ms, fire, off: false };
    timers.push(timer);
    return () => {
      timer.off = true;
    };
  };
  const held = new Holding(changes, after);
  const made: World = {
    ...world(),
    changes: () => changes,
    held: () => held,
    stamp: () => ({ nowMs: at.now, change: changes.latest, drawn: Math.min(at.drawn, changes.latest) }),
    settle: async (timeoutMs) => {
      asked.push(timeoutMs);
      return screen(timeoutMs, at);
    },
  };
  const sleep = async (ms: number): Promise<void> => {
    slept.push(ms);
    at.now += ms;
    for (const timer of timers.filter((one) => !one.off && one.atMs <= at.now)) {
      timer.off = true;
      timer.fire();
      // What a held change sets off as it is made runs out before the waiting looks again.
      // oxlint-disable-next-line no-await-in-loop
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  /** Holds a change for a moment: made then, it alters the console as the agent's change and answers its receipt. */
  const hold = (method: string, atMs: number, said: string, glideMs = 0, site?: string): Promise<AgentAnswer> => {
    const make: Make = async () => {
      const { change } = changes.together(() => changes.record({ said }, { glideMs }), 'agent');
      return { ok: true, result: { receipt: change, words: `Change ${change!.change}: ${said}.` } };
    };
    return held.answer({ method, atMs, ...(site === undefined ? {} : { site }) }, make);
  };
  return { world: made, changes, at, asked, slept, held, hold, wait: (params: unknown = null) => consoleWait(params, made, sleep) };
}

describe('waiting for a change', () => {
  it('waits as long as asked, five seconds where nothing is said, and answers at once where the screen shows the latest change at rest', async () => {
    const found = waiting();
    expect(await found.wait()).toEqual({
      ok: true,
      result: { done: true, change: 0, waitedMs: 0, still: [], doneAtMs: null, words: 'Change 0 is done: the screen has drawn it and is at rest.' },
    });
    expect(await found.wait({ timeout: 0.5 })).toMatchObject({ ok: true, result: { done: true } });
    expect(found.asked).toEqual([5000, 500]);
    expect(found.slept).toEqual([]);
  });

  // The bug it guards: the screen calls itself at rest while a camera glides to the first point of an orbit just set,
  // so a wait that asked only the screen answered with the camera half way.
  it('waits for a camera gliding to the first point of an orbit just set, which the screen itself does not count as on its way', async () => {
    const found = waiting();
    const set = found.changes.record({ site: 'bench-a', view: 'default', said: 'looks through main, which walks 3 viewpoints' }, { by: 'agent', glideMs: 2000 })!;
    found.at.drawn = 1;
    found.at.now += 300;
    const said = result(await found.wait({ change: set.change }));
    expect(said).toEqual({ done: true, change: 1, waitedMs: 1700, still: [], doneAtMs: T0 + 2000, words: 'Change 1 is done: the screen has drawn it and is at rest.' });
    // Slept to the moment the receipt gave, then the screen asked again with what was left of the five seconds.
    expect(found.slept).toEqual([1700]);
    expect(found.asked).toEqual([5000, 3300]);
  });

  it('says until when a change is on its way where the time asked for ends first', async () => {
    const found = waiting();
    found.changes.record({ site: 'bench-a', view: 'default', said: 'looks through main, which walks 3 viewpoints' }, { by: 'agent', glideMs: 8000 });
    found.at.drawn = 1;
    const said = result(await found.wait({ timeout: 1 }));
    expect(said).toMatchObject({ done: false, change: 1, waitedMs: 1000, doneAtMs: T0 + 8000, still: [`change 1 is on its way until ${clockOf(T0 + 8000)}`] });
    expect(said.words).toBe(`Change 1 is not done after 1.0 s; still on its way: change 1 is on its way until ${clockOf(T0 + 8000)}.`);
    expect(found.slept).toEqual([1000]);
    // The bug it guards: asked again with no time left, the screen said it had been sent nothing, and that was told as still on its way.
    expect(found.asked).toEqual([1000]);
  });

  it('waits until the screen has drawn the change, however still the screen is', async () => {
    // The screen draws the change on the third time it is asked.
    let times = 0;
    const found = waiting((_, at) => {
      times += 1;
      at.drawn = times >= 3 ? 1 : 0;
      return { settled: true, waitedMs: 0, still: [], frameAtMs: at.now };
    });
    found.changes.record({ site: 'bench-a', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    const said = result(await found.wait());
    expect(said).toMatchObject({ done: true, change: 1, waitedMs: 100, still: [], doneAtMs: T0, frameAtMs: T0 + 100 });
    expect(found.slept).toEqual([50, 50]);

    // One that is never drawn is said so when the time runs out.
    const never = waiting();
    never.changes.record({ site: 'bench-a', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    expect(result(await never.wait({ timeout: 0.1 }))).toMatchObject({ done: false, waitedMs: 100, still: ['change 1 is not drawn yet'] });
  });

  it('waits for what the screen says is still on its way, and says it where the time ran out', async () => {
    const found = waiting((timeoutMs, at) => {
      at.now += timeoutMs;
      return { settled: false, waitedMs: timeoutMs, still: ['bench-a view default: robot r still arriving'] };
    });
    expect(result(await found.wait({ timeout: 2 }))).toMatchObject({ done: false, change: 0, waitedMs: 2000, still: ['bench-a view default: robot r still arriving'], doneAtMs: null });
    expect(found.slept).toEqual([]);
    // A wait longer than any other call may take ends in its own time too, with its own answer.
    const long = waiting((timeoutMs, at) => {
      at.now += timeoutMs;
      return { settled: false, waitedMs: timeoutMs, still: ['bench-a view default: robot r still arriving'] };
    });
    const said = result(await long.wait({ timeout: 20 }));
    expect(said).toMatchObject({ done: false, waitedMs: 20_000, still: ['bench-a view default: robot r still arriving'] });
    expect(said.words).toBe('Change 0 is not done after 20.0 s; still on its way: bench-a view default: robot r still arriving.');
  });

  it('answers at once where the drawing is failing, whatever is still on its way', async () => {
    const failing = ['the graphics device was lost'];
    const found = waiting(() => ({ settled: false, waitedMs: 0, still: [], failing }));
    found.changes.record({ site: 'bench-a', view: 'default', said: 'looks through main' }, { by: 'agent', glideMs: 8000 });
    const said = result(await found.wait());
    expect(said).toMatchObject({ done: false, change: 1, waitedMs: 0, failing, doneAtMs: T0 + 8000 });
    expect(said.still).toEqual(['change 1 is not drawn yet', `change 1 is on its way until ${clockOf(T0 + 8000)}`]);
    expect(said.words).toContain('the graphics device was lost');
    expect(found.slept).toEqual([]);
  });

  it('waits for the change named, not for one made after it; and not for one not made yet', async () => {
    const found = waiting();
    found.changes.record({ site: 'bench-a', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    found.at.now += 1000;
    found.changes.record({ site: 'bench-a', view: 'default', said: 'looks through main' }, { by: 'person', glideMs: 8000 });
    found.at.drawn = 2;
    expect(result(await found.wait({ change: 1 }))).toMatchObject({ done: true, change: 1, waitedMs: 0, doneAtMs: T0 });
    expect(found.slept).toEqual([]);
    expect(await found.wait({ change: 3 })).toEqual({ ok: false, error: { message: 'there is no change 3 yet: the latest is 2' } });
  });

  it('says what is wrong with what it was asked', async () => {
    const found = waiting();
    expect(await found.wait({ timeout: 0 })).toEqual({ ok: false, error: { message: '"timeout" is how long to wait at most, in seconds: 0.1 to 120' } });
    expect(await found.wait({ timeout: '5' })).toMatchObject({ ok: false });
    expect(await found.wait({ wait: 5 })).toEqual({ ok: false, error: { message: '"console.wait" takes "change" and "timeout"; not "wait"' } });
    expect(await found.wait({ change: -1 })).toMatchObject({ ok: false });
    expect(await found.wait({ change: 1.5 })).toMatchObject({ ok: false });
    expect(found.asked).toEqual([]);
    // It waits on the screen, so the link answers it, where a call may wait.
    expect(call('console.wait', null, found.world)).toMatchObject({ ok: false });
  });
});

describe('waiting for changes held for a later moment', () => {
  it('waits, where no change is named, until every held change is made, drawn and at rest', async () => {
    // The screen draws whatever is the latest change, as it does where nothing is wrong.
    const found = waiting((_, at) => {
      at.drawn = Number.MAX_SAFE_INTEGER;
      return { settled: true, waitedMs: 0, still: [] };
    });
    await found.hold('views.camera', T0 + 1000, 'the camera looks down', 0, 'bench-a');
    await found.hold('layout.resize', T0 + 2000, 'the panels are arranged anew', 400);
    const said = result(await found.wait());
    // The change it waited for is the last of them made: it got its number at its moment, and glided 400 ms on.
    expect(said).toEqual({
      done: true,
      change: 2,
      waitedMs: 2400,
      still: [],
      doneAtMs: T0 + 2400,
      words: 'Change 2 is done: the screen has drawn it and is at rest. Nothing is held any more: console.changes says what became of what was.',
    });
    expect(found.changes.since().changes.map((change) => [change.change, change.atMs, change.forMs])).toEqual([
      [1, T0 + 1000, T0 + 1000],
      [2, T0 + 2000, T0 + 2000],
    ]);
    // Slept towards each moment, looking again every quarter of a second, then through the glide.
    expect(found.slept).toEqual([250, 250, 250, 250, 250, 250, 250, 250, 400]);
    expect(found.held.waiting()).toEqual([]);
  });

  // The bug it guards: a wait stopped at 30 s, short of a beat held 40 s ahead, and agents slept or waited twice.
  it('waits up to two minutes, so a change held 40 s ahead is waited for in one call', async () => {
    const found = waiting((_, at) => {
      at.drawn = Number.MAX_SAFE_INTEGER;
      return { settled: true, waitedMs: 0, still: [] };
    });
    await found.hold('views.camera', T0 + 40_000, 'the camera looks down', 0, 'bench-a');
    expect(result(await found.wait({ timeout: 60 }))).toMatchObject({ done: true, change: 1, waitedMs: 40_000 });
    expect(await found.wait({ timeout: 120 })).toMatchObject({ ok: true, result: { done: true } });
    expect(await found.wait({ timeout: 121 })).toEqual({ ok: false, error: { message: '"timeout" is how long to wait at most, in seconds: 0.1 to 120' } });
  });

  it('says what is still held and until when where the time asked for ends first', async () => {
    const found = waiting();
    await found.hold('views.camera', T0 + 60_000, 'the camera looks down', 0, 'bench-a');
    await found.hold('layout.resize', T0 + 61_000, 'the panels are arranged anew');
    const said = result(await found.wait({ timeout: 1 }));
    const still = [`views.camera for bench-a is held until ${clockOf(T0 + 60_000)}`, `layout.resize is held until ${clockOf(T0 + 61_000)}`];
    expect(said).toEqual({
      done: false,
      change: 0,
      waitedMs: 1000,
      still,
      doneAtMs: null,
      waiting: [
        { atMs: T0 + 60_000, method: 'views.camera', site: 'bench-a' },
        { atMs: T0 + 61_000, method: 'layout.resize' },
      ],
      words: `Not done after 1.0 s; still on its way: ${still.join('; ')}.`,
    });
    // Nothing was made, and both are held as before.
    expect(found.changes.latest).toBe(0);
    expect(found.held.waiting()).toHaveLength(2);
  });

  it('waits only for the change named where one is, whatever is held', async () => {
    const found = waiting();
    found.changes.record({ site: 'bench-a', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    found.at.drawn = 1;
    await found.hold('views.camera', T0 + 60_000, 'the camera looks down');
    expect(result(await found.wait({ change: 1 }))).toEqual({ done: true, change: 1, waitedMs: 0, still: [], doneAtMs: T0, words: 'Change 1 is done: the screen has drawn it and is at rest.' });
    expect(found.slept).toEqual([]);
    expect(found.held.waiting()).toHaveLength(1);
  });

  it('does not sleep on to the moment of a change that was dropped while it waited', async () => {
    // What is held is dropped as the screen is asked the second time: after the waiting first slept.
    let asks = 0;
    const found = waiting((timeoutMs) => {
      asks += 1;
      if (asks === 2) {
        found.held.drop();
      }
      return atRest(timeoutMs);
    });
    await found.hold('views.camera', T0 + 20_000, 'the camera looks down');
    const said = result(await found.wait({ timeout: 30 }));
    expect(said).toMatchObject({ done: true, change: 0, waitedMs: 250, words: 'Change 0 is done: the screen has drawn it and is at rest. Nothing is held any more: console.changes says what became of what was.' });
    expect(found.slept).toEqual([250]);
  });
});

describe('the list of changes', () => {
  it('lists what is held for a later moment after the changes, in the order of the moments', async () => {
    const found = waiting();
    const lamp = found.changes.record({ site: 'bench-a', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' })!;
    await found.hold('layout.resize', T0 + 9000, 'the panels are arranged anew');
    await found.hold('views.camera', T0 + 4200, 'the camera looks down', 0, 'bench-a');
    const waitingNow = [
      { atMs: T0 + 4200, method: 'views.camera', site: 'bench-a' },
      { atMs: T0 + 9000, method: 'layout.resize' },
    ];
    expect(result(call('console.changes', null, found.world))).toEqual({
      changes: [lamp],
      waiting: waitingNow,
      words: [`1. ${clockOf(T0)}, the agent: bench-a, robot bus:A|0: label is now "Lamp"`, `Held until ${clockOf(T0 + 4200)}, in 4.2 s: views.camera for bench-a`, `Held until ${clockOf(T0 + 9000)}, in 9.0 s: layout.resize`].join('\n'),
    });
    // Where nothing was changed since, that is said first, and what is held after it.
    expect(result(call('console.changes', { since: 1 }, found.world))).toEqual({
      changes: [],
      waiting: waitingNow,
      words: ['No change has been made since change 1.', `Held until ${clockOf(T0 + 4200)}, in 4.2 s: views.camera for bench-a`, `Held until ${clockOf(T0 + 9000)}, in 9.0 s: layout.resize`].join('\n'),
    });
  });

  it('lists the changes made after one, in order, each as logged and as one line, whoever made it', () => {
    const found = waiting();
    const lamp = found.changes.record({ site: 'bench-a', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' })!;
    found.at.now += 2000;
    const lanes = found.changes.record({ site: 'bench-a', lanes: ['system/rx.cpu[0].usage'], said: 'cpu[0].usage is pinned as a lane' })!;
    found.at.now += 3000;
    const orbit = found.changes.record({ site: 'bench-a', view: 'default', said: 'looks through main, which holds one viewpoint (front)' }, { by: 'agent', glideMs: 1500 })!;
    const off = found.changes.record({ site: 'bench-a', said: 'Motion is withdrawn: the station is reconnecting' }, { by: 'station' })!;

    // Every change kept, where none is named.
    expect(result(call('console.changes', null, found.world))).toEqual({
      changes: [lamp, lanes, orbit, off],
      waiting: [],
      words: [
        `1. ${clockOf(T0)}, the agent: bench-a, robot bus:A|0: label is now "Lamp"`,
        `2. ${clockOf(T0 + 2000)}, a person: bench-a, lane system/rx.cpu[0].usage: cpu[0].usage is pinned as a lane`,
        `3. ${clockOf(T0 + 5000)}, the agent: bench-a, view default: looks through main, which holds one viewpoint (front) (at rest at ${clockOf(T0 + 6500)})`,
        `4. ${clockOf(T0 + 5000)}, the station: bench-a: Motion is withdrawn: the station is reconnecting`,
      ].join('\n'),
    });
    // What an agent that looked away missed: the changes after the last one it read.
    const missed = result(call('console.changes', { since: lamp.change }, found.world));
    expect(missed.changes).toEqual([lanes, orbit, off]);
    expect(missed.words.split('\n')).toHaveLength(3);
    expect(lanes).toMatchObject({ change: 2, by: 'person', atMs: T0 + 2000, doneAtMs: T0 + 2000 });
    expect(orbit).toMatchObject({ change: 3, by: 'agent', doneAtMs: T0 + 6500 });
  });

  it('says so where nothing has changed since', () => {
    const found = waiting();
    expect(result(call('console.changes', null, found.world))).toEqual({ changes: [], waiting: [], words: 'No change has been made: the console is as it was found.' });
    found.changes.record({ site: 'bench-a', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    expect(result(call('console.changes', { since: 1 }, found.world))).toEqual({ changes: [], waiting: [], words: 'No change has been made since change 1.' });
  });

  it('says which changes are no longer kept, where more were made than it keeps', () => {
    const found = waiting();
    for (let made = 0; made < 503; made += 1) {
      found.changes.record({ site: 'bench-a', robot: 'bus:A|0', said: `label is now "Lamp ${made}"` }, { by: 'agent' });
    }
    const all = result(call('console.changes', null, found.world));
    expect(all.dropped).toEqual({ from: 1, to: 3 });
    expect(all.changes).toHaveLength(500);
    expect(all.changes[0].change).toBe(4);
    expect(all.words.split('\n').slice(0, 2)).toEqual(['Changes 1 to 3 are no longer kept.', `4. ${clockOf(T0)}, the agent: bench-a, robot bus:A|0: label is now "Lamp 3"`]);
    // Asked from a change still kept, nothing asked for is gone.
    expect(result(call('console.changes', { since: 500 }, found.world))).toMatchObject({ changes: [{ change: 501 }, { change: 502 }, { change: 503 }] });
    expect(result(call('console.changes', { since: 500 }, found.world))).not.toHaveProperty('dropped');
  });

  it('says what is wrong with what it was asked', () => {
    const found = waiting();
    found.changes.record({ site: 'bench-a', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    expect(call('console.changes', { since: -1 }, found.world)).toMatchObject({ ok: false });
    expect(call('console.changes', { since: '1' }, found.world)).toMatchObject({ ok: false });
    expect(call('console.changes', { after: 1 }, found.world)).toEqual({ ok: false, error: { message: '"console.changes" takes "since"; not "after"' } });
    // A number kept from another run of the console: an empty list would say nothing had happened.
    expect(call('console.changes', { since: 41 }, found.world)).toEqual({ ok: false, error: { message: 'there is no change 41 yet: the latest is 1' } });
  });

  it('reads what a call just changed by the number its receipt gave', () => {
    const at = world();
    const { receipt } = changed(call('layout.remove', { panel: 'signals' }, at));
    expect(result(call('console.changes', { since: receipt.change - 1 }, at)).changes).toEqual([receipt]);
    // A read is no change.
    call('console.describe', { detail: 'full' }, at);
    call('console.changes', null, at);
    expect(at.changes().latest).toBe(receipt.change);
  });
});

describe('going back to how the screen stood', () => {
  const TREE = { row: [{ kind: 'bench', weight: 2 }, { kind: 'camera', key: 'camera:1' }] };

  it('takes the number of a change and nothing else', () => {
    const at = world();
    const number = '"to" is the number of a change, as its receipt gives it: the arrangement is put back as it stood after that change; 0 for the console as it was found when it started';
    for (const params of [null, {}, { to: '0' }, { to: 1.5 }, { to: -1 }, { to: null }, [0], 0]) {
      expect(call('console.restore', params, at), JSON.stringify(params)).toEqual({ ok: false, error: { message: number } });
    }
    expect(call('console.restore', { to: 0, sites: ['bench-a'] }, at)).toEqual({ ok: false, error: { message: '"console.restore" takes "to" and nothing else; not "sites"' } });
    expect(call('console.restore', { change: 0 }, at)).toEqual({ ok: false, error: { message: '"console.restore" takes "to" and nothing else; not "change"' } });
    expect(at.changes().latest).toBe(0);
  });

  it('answers the receipt of the one change it made, the agent\'s, and that nothing changed where the screen stood so already', () => {
    const at = world();
    changed(call('layout.set', TREE, at));
    const back = changed(call('console.restore', { to: 0 }, at));
    expect(back).toEqual({
      receipt: { change: 2, by: 'agent', atMs: expect.any(Number), doneAtMs: back.receipt.atMs + 400, changed: [{ said: 'the panels are back as found; altered since by change 1 (the agent)' }] },
      words: expect.stringMatching(/^Change 2: the panels are back as found; altered since by change 1 \(the agent\)\. The screen shows it at rest at \d\d:\d\d:\d\d\.$/),
    });
    expect(layoutOf(at).default).toBe(true);
    // The console is as it was found: there is nothing to put back, and no change is made.
    expect(result(call('console.restore', { to: 0 }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    expect(at.changes().latest).toBe(2);
  });

  it('refuses a change not made yet in the words console.wait refuses it in', () => {
    const at = world();
    changed(call('layout.set', TREE, at));
    expect(call('console.restore', { to: 7 }, at)).toEqual({ ok: false, error: { message: 'there is no change 7 yet: the latest is 1' } });
    expect(layoutOf(at).default).toBe(false);
  });

  it('drops every change held for a later moment, and says each in its receipt, in its words and as a list', async () => {
    const at = world();
    const never: Make = () => Promise.reject(new Error('a dropped change is not made'));
    const soon = at.changes().now() + 60_000;
    changed(call('layout.set', TREE, at));
    await at.held().answer({ method: 'views.camera', site: 'bench-a', atMs: soon }, never);
    await at.held().answer({ method: 'layout.reset', atMs: soon + 1000 }, never);
    const dropped = [
      { atMs: soon, method: 'views.camera', site: 'bench-a' },
      { atMs: soon + 1000, method: 'layout.reset' },
    ];
    const said = `the 2 changes held for a later moment are dropped, unmade: views.camera for bench-a at ${clockOf(soon)}; layout.reset at ${clockOf(soon + 1000)}`;
    const back = result(call('console.restore', { to: 0 }, at));
    expect(back.receipt).toMatchObject({ change: 2, by: 'agent', changed: [{ said: 'the panels are back as found; altered since by change 1 (the agent)' }, { said }] });
    expect(back.words).toContain(`Change 2: the panels are back as found; altered since by change 1 (the agent); ${said}.`);
    expect(back.dropped).toEqual(dropped);
    expect(at.held().waiting()).toEqual([]);
    // The log tells of it as of anything a change did.
    expect(result(call('console.changes', { since: 1 }, at)).words).toContain(said);

    // Back to the latest change there is nothing to put back: what it dropped is the change, and not that nothing changed.
    await at.held().answer({ method: 'bench.set', atMs: soon }, never);
    const only = result(call('console.restore', { to: 2 }, at));
    expect(only).toEqual({
      receipt: { change: 3, by: 'agent', atMs: expect.any(Number), doneAtMs: expect.any(Number), changed: [{ said: `the change held for a later moment is dropped, unmade: bench.set at ${clockOf(soon)}` }] },
      words: `Change 3: the change held for a later moment is dropped, unmade: bench.set at ${clockOf(soon)}.`,
      dropped: [{ atMs: soon, method: 'bench.set' }],
    });
    // The arrangement stood through it: going back to before it finds nothing to put back, and holds nothing again.
    expect(result(call('console.restore', { to: 2 }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    expect(at.held().waiting()).toEqual([]);

    // A restore that is refused drops nothing.
    await at.held().answer({ method: 'bench.set', atMs: soon }, never);
    expect(call('console.restore', { to: 9 }, at)).toMatchObject({ ok: false });
    expect(call('console.restore', { to: '0' }, at)).toMatchObject({ ok: false });
    expect(at.held().waiting()).toEqual([{ atMs: soon, method: 'bench.set' }]);
  });

  it('says the sites it left for not being the ones there were then, in its words and in warnings, by id', () => {
    const at = world();
    at.left.attachedSince.push('field', 'lab');
    at.left.takenOutSince.push('yard', 'lab');
    const warnings = [
      'site "yard" has been taken out since the console was found: it is not attached again',
      'site "lab" has been taken out and attached again since the console was found: it is left as it is',
      'site "field" was attached after the console was found: it is left as it is; going back to a change made after it was attached puts it back too',
    ];
    expect(result(call('console.restore', { to: 0 }, at))).toEqual({ words: `Nothing changed: the console was already as asked. Not put back: ${warnings.join('; ')}.`, warnings });
    changed(call('layout.set', TREE, at));
    const back = changed(call('console.restore', { to: 0 }, at));
    expect(back.warnings).toEqual(warnings);
    expect(back.words).toContain(`Change 2: the panels are back as found; altered since by change 1 (the agent).`);
    expect(back.words.endsWith(` Not put back: ${warnings.join('; ')}.`)).toBe(true);
    // After a change, the sites are told from that change.
    changed(call('layout.set', TREE, at));
    expect(result(call('console.restore', { to: 3 }, at)).warnings[0]).toBe('site "yard" has been taken out since change 3: it is not attached again');
  });
});

/** The methods there are, in the order the console tells of them. */
const METHOD_NAMES = [
  'agent.describe',
  'console.describe',
  'console.wait',
  'console.changes',
  'console.restore',
  'library.list',
  'component.define',
  'component.remove',
  'layout.get',
  'layout.set',
  'layout.place',
  'layout.move',
  'layout.swap',
  'layout.remove',
  'layout.resize',
  'layout.options',
  'layout.replace',
  'sites.add',
  'sites.remove',
  'sites.seek',
  'sites.live',
  'signals.pin',
  'signals.unpin',
  'signals.history',
  'layout.reset',
  'bench.describe',
  'bench.place',
  'bench.set',
  'bench.paint',
  'bench.remove',
  'bench.link',
  'bench.unlink',
  'bench.reset',
  'servos.list',
  'servos.move',
  'servos.pose',
  'servos.plan',
  'servos.release',
  'lamps.list',
  'lamps.light',
  'cameras.list',
  'cameras.format',
  'kinematics.models',
  'kinematics.solve',
  'kinematics.pose',
  'dogzilla.list',
  'dogzilla.action',
  'dogzilla.stop',
  'views.list',
  'views.camera',
  'views.view',
  'views.remove',
  'views.visibility',
];

describe('what an agent is told of the station and the library', () => {
  it('is told the methods there are, with what each takes', () => {
    const said = result(call('agent.describe'));
    expect(said.map((entry: { method: string }) => entry.method)).toEqual(METHOD_NAMES);
    // The moment a seek shows is "toMs" or "ago": "atMs" says when a change is to be made, and is no parameter of any method.
    expect(said.find((entry: { method: string }) => entry.method === 'sites.seek').params).toContain('"toMs"');
    expect(said.find((entry: { method: string }) => entry.method === 'sites.seek').params).toContain('"ago"');
    expect(said.filter((entry: { params: string }) => entry.params.includes('atMs'))).toEqual([]);
    // The orbit is said where the one method that takes it is.
    expect(said.find((entry: { method: string }) => entry.method === 'views.camera').params).toContain('azimuth');
    expect(call('station.fly')).toEqual({ ok: false, error: { message: `there is no method "station.fly"; the methods are ${METHOD_NAMES.join(', ')}` } });
    // There is one way back, console.restore: the calls that took a tree's or a bench's last change back are no methods, under no name.
    for (const gone of ['layout.undo', 'layout.redo', 'bench.undo', 'bench.redo']) {
      const refused = call(gone);
      expect(refused.ok === false && refused.error.message, gone).toContain(`there is no method "${gone}"; the methods are agent.describe, `);
    }
  });

  it('is told the console: its sites, each a station with its queues, robots, cameras and signals, and the layout as it stands', () => {
    const said = result(call('console.describe', { detail: 'full' }));
    expect(said.sites.map((site: { id: string }) => site.id)).toEqual(['bench-a']);
    const [benchA] = said.sites;
    expect(benchA.endpoint).toBe('bench-a.lan:8889');
    expect(benchA.label).toBe('bench-a.lan');
    expect(benchA.robots.map((robot: { key: string }) => robot.key)).toEqual(['bus:A|0', 'bus:A|1']);
    expect(benchA.cameras).toHaveLength(1);
    expect(said.window).toEqual({ w: 1616, h: 1016 });
    expect(said.layout.default).toBe(true);
    expect(said.layout.sketch.join('\n')).toContain('bench');
    expect(said.layout.sketch.join('\n')).toContain('camera camera:1');
  });

  it('is told the servo buses a bus at a time, with the registers read off each motor, and not as signals among the rest', () => {
    const reading = (bus: string, queueId: string, motor: number, field: string): SignalInfo => ({
      id: `${queueId}#buses[${bus}].motors[${motor}].${field}`,
      queueId,
      path: `buses[${bus}].motors[${motor}].${field}`,
      queueType: 7,
      last: 1,
      min: 0,
      max: 2,
      updatedAt: null,
      samples: 2,
      activity: 1,
      servo: { bus, motor, field },
    });
    const said = servosOf(
      [reading('A|/dev/ttyACM1', 'd/st3215/inference', 9, 'temperature'), reading('A|/dev/ttyACM0', 'd/st3215/inference', 2, 'current'), reading('A|/dev/ttyACM0', 'd/st3215/inference', 10, 'temperature'), reading('A|/dev/ttyACM0', 'd/st3215/inference', 2, 'voltage'), reading('B', 'd/st3215/inference', 1, 'goal')],
      [{ key: 'bus:A|/dev/ttyACM0', bus: 'A|/dev/ttyACM0' }],
    );
    expect(said).toEqual([
      { bus: 'A|/dev/ttyACM1', robot: 'bus:A|/dev/ttyACM1', queueId: 'd/st3215/inference', motors: [{ id: 9, fields: ['temperature'] }] },
      { bus: 'A|/dev/ttyACM0', robot: 'bus:A|/dev/ttyACM0', queueId: 'd/st3215/inference', motors: [{ id: 2, fields: ['current', 'voltage'] }, { id: 10, fields: ['temperature'] }] },
      { bus: 'B', robot: 'bus:B', queueId: 'd/st3215/inference', motors: [{ id: 1, fields: ['goal'] }] },
    ]);
    expect(servosOf([], [])).toEqual([]);
  });

  it('is told the kinds it may place, the parts a new one is made of, and the orbit it may write', () => {
    const said = result(call('library.list', { detail: 'full' }));
    expect(said.kinds.map((kind: { kind: string }) => kind.kind)).toEqual(['bench', 'robot', 'camera', 'thermal', 'recordings', 'signals', 'timeline']);
    expect(said.kinds.find((kind: { kind: string }) => kind.kind === 'camera')).toMatchObject({ keyed: 'camera', defined: false });
    expect(said.kinds.find((kind: { kind: string }) => kind.kind === 'bench')).toMatchObject({ keyed: 'view', defined: false });
    expect(said.parts).toEqual([
      { part: 'readout', what: expect.any(String) },
      { part: 'bars', what: expect.any(String) },
      { part: 'table', what: expect.any(String) },
    ]);
    expect(said.orbit.viewpoints).toContain('overhead');
    expect(said.orbit.named.overhead).toEqual({ azimuth: 0, elevation: 78, distance: 0.7 });
    expect(said.orbit.default).toBe('still');
    expect(said.orbit.presets.still.points).toHaveLength(1);
    expect(said.orbit.presets.overview.points.map((point: { name: string }) => point.name)).toEqual(['front right', 'front', 'front left']);
    expect(said.orbit.defaults).toEqual({ dwell: 8, travel: 2, loop: true, repeat: 'forever' });
    expect(said.shots.names).toContain('hero');
    expect(said.shots.names).toContain('top-down');
    expect(said.shots.framings).toEqual({ wide: 1.3, medium: 1, close: 0.5 });
  });
});

describe('an agent making a kind of component on the way', () => {
  const PANEL = {
    name: 'servo-panel',
    what: 'One arm\'s servos: how warm each is, and what each draws',
    of: 'robot',
    title: 'Servos of $label',
    parts: { column: [{ bars: { bus: '$key', field: 'temperature', max: 80 } }, { table: { bus: '$key', fields: ['current', 'voltage'] } }] },
  };

  it('defines it from parts, and it is placed like any other kind, by the key of a robot', () => {
    const at = world();
    // Defining it answers the change's receipt, and nothing else: the kind as the library tells of it is a read's.
    expect(result(call('component.define', PANEL, at))).toEqual({
      receipt: { change: 1, by: 'agent', atMs: expect.any(Number), doneAtMs: expect.any(Number), changed: [{ kind: 'servo-panel', said: 'defined' }] },
      words: 'Change 1: kind servo-panel: defined.',
      problems: [],
    });
    const said = result(call('library.list', { detail: 'full' })).kinds.find((kind: { kind: string }) => kind.kind === 'servo-panel');
    expect(said).toMatchObject({ kind: 'servo-panel', keyed: 'robot', defined: true, title: 'Servos of $label', least: { w: 160, h: 120 }, queues: ['ST3215_INFERENCE'], several: true });
    expect(said.parts.column).toHaveLength(2);
    const placing = changed(call('layout.place', { kind: 'servo-panel', key: 'bus:A|0', beside: 'bench', side: 'right' }, at)).receipt;
    const placed = layoutOf(at);
    expect(JSON.stringify(placed.tree)).toContain('"kind":"servo-panel","key":"bus:A|0"');
    expect(placed.sketch.join('\n')).toContain('servo-panel bus:A|0');
    // Placed by a key the station has not: refused, as a camera or a robot would be.
    const refused = call('layout.place', { kind: 'servo-panel', key: 'bus:Z|9', side: 'left' }, at);
    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.error.problems).toEqual(['the station has no robot bus:Z|9 for a servo-panel']);
    expect(call('layout.place', { kind: 'servo-panel', side: 'left' }, at).ok).toBe(false);
    // And taken away, but not while one is on the screen.
    expect(call('component.remove', { name: 'servo-panel' }, at)).toEqual({ ok: false, error: { message: 'a servo-panel is on the screen: take it out of the tree first' } });
    // The screen as it stood before the panel was placed: the kind is defined still, and nothing shows it.
    changed(call('console.restore', { to: placing.change - 1 }, at));
    expect(JSON.stringify(layoutOf(at).tree)).not.toContain('servo-panel');
    // Removing it answers its receipt too, not the library.
    expect(changed(call('component.remove', { name: 'servo-panel' }, at)).receipt.changed).toEqual([{ kind: 'servo-panel', said: 'taken out of the library' }]);
    expect(result(call('library.list', { detail: 'full' })).kinds.map((kind: { kind: string }) => kind.kind)).toEqual(['bench', 'robot', 'camera', 'thermal', 'recordings', 'signals', 'timeline']);
    expect(call('component.remove', { name: 'servo-panel' })).toEqual({ ok: false, error: { message: 'no kind servo-panel was made on the way' } });
  });

  it('is refused a definition that is wrong, and told what, without a half-made kind to place', () => {
    const bad = call('component.define', {
      name: 'Servo Panel',
      what: '',
      colour: 'red',
      of: 'arm',
      parts: { column: [{ gauge: { bus: '$key' } }, { readout: { bus: '$key', fields: ['current'] } }, { bars: { bus: '$key', field: 'warmth' } }, { table: {} }, { bars: { bus: '$key', min: 90, max: 80 } }]},
    });
    expect(bad.ok).toBe(false);
    expect(bad.ok === false && bad.error.problems).toEqual([
      'a definition has name, what, of, title, min, parts; not "colour"',
      '"name" is a word in lower case, of letters, digits and hyphens, from 2 to 40 characters',
      '"what" is a sentence of what the component shows, up to 200 characters',
      '"of" is "robot", for a kind placed once for each robot on the bench, or "nothing"',
      'a part is { "<part>": { ... } } or a split ({ "row": [...] } or { "column": [...] }); {"gauge":{"bus":"$key"}} is neither',
      // Counted among the parts that were read; the one that is no part was left out before that.
      'part 1: "readout" shows one signal: "signal", or "bus", "motor" and "field"',
      'part 2: "field" is one of position, place, goal, speed, current, voltage, temperature; not "warmth"',
      'part 3: "table" shows a signal ("signal") or the servos of a bus ("bus")',
      'part 4: "min" is less than "max"',
    ]);
    // Nothing half-made is left in the library to be placed.
    expect(result(call('library.list', { detail: 'full' })).kinds.map((kind: { kind: string }) => kind.kind)).not.toContain('servo-panel');
    expect(call('component.define', { name: 'camera', what: 'A camera again', parts: { readout: { signal: 'x' } } })).toEqual({
      ok: false,
      error: { message: 'the component was not defined', problems: ['"camera" is a kind the console was built with'] },
    });
    expect(call('component.remove', { name: 'camera' })).toEqual({ ok: false, error: { message: 'camera is a kind the console was built with' } });
    expect(call('component.remove', null)).toEqual({ ok: false, error: { message: '"name" is the name of a kind made on the way' } });
  });
});

describe('an agent changing the screen', () => {
  it('is told, in the receipt and in what is wrong, of a panel the change leaves showing less than it holds', () => {
    // Catches a panel landed 55 px wide and a pinned lane hidden, which no receipt said: three agents on the real bench met them.
    const base = world();
    const lanes = ['cpu 0', 'cpu 1', 'cpu 2', 'cpu 3', 'cpu 4', 'cpu 5', 'cpu 6'];
    // The panels as the console judges them, where its arrangement comes to rest in its own size.
    const at: World = {
      ...base,
      panels: () => {
        const state = base.layout();
        return panelsOf(state.tree ?? state.defaultTree(), [], [], ['bench-a'], { width: base.window().w, height: base.window().h, lanes: () => lanes });
      },
    };
    // A row given little height: the camera and the timeline in it are under their kinds' least.
    const squeezed = changed(call('layout.set', { column: [{ kind: 'bench', weight: 20 }, { row: [{ kind: 'camera', key: 'camera:1' }, { kind: 'timeline' }] }] }, at));
    expect(squeezed.receipt.changed.slice(-2)).toEqual([
      { site: 'bench-a', panel: 'camera camera:1', said: 'shows less than it holds: it is 774 × 43 px, under the 160 × 120 a camera panel needs' },
      { site: 'bench-a', panel: 'timeline', said: 'shows less than it holds: it is 774 × 43 px, under the 320 × 150 a timeline panel needs' },
    ]);
    expect(squeezed.words).toContain('bench-a, panel camera camera:1: shows less than it holds: it is 774 × 43 px, under the 160 × 120 a camera panel needs');
    const wrong = result(call('layout.get', { detail: 'problems' }, at));
    expect(wrong.wrong).toContainEqual({ site: 'bench-a', panel: 'camera camera:1', said: 'panel camera camera:1 shows less than it holds: it is 774 × 43 px, under the 160 × 120 a camera panel needs' });
    expect(result(call('layout.get', null, at)).words).toContain('camera camera:1 at least 160  [774 × 43]  shows less than it holds: it is 774 × 43 px, under the 160 × 120 a camera panel needs');
    // A change that leaves it as it was does not say it again; one that gives it room says nothing of it.
    expect(changed(call('bench.place', { thing: 'Camera 1', at: { x: 0, y: 0.5, z: 0 } }, at)).receipt.changed).toHaveLength(1);
    const roomy = changed(call('layout.resize', { panel: 'bench', weight: 2 }, at));
    expect(roomy.receipt.changed.map((one) => one.said)).not.toContainEqual(expect.stringContaining('shows less'));
    expect(result(call('layout.get', { detail: 'problems' }, at)).wrong).toEqual([]);
    // The traces in a narrow column: the lanes they do not draw are named, with the height that would draw them all.
    const narrow = changed(call('layout.set', { row: [{ kind: 'bench', weight: 3 }, { column: [{ kind: 'signals' }, { kind: 'timeline', weight: 4 }] }] }, at));
    expect(narrow.receipt.changed.at(-1)).toEqual({
      site: 'bench-a',
      panel: 'signals',
      said: 'shows less than it holds: it draws 2 of its 7 lanes, so "cpu 2", "cpu 3", "cpu 4", "cpu 5", "cpu 6" are not shown; all 7 need 532 px of height at its width, and it has 181',
    });
  });

  it('sets a whole tree when every component in it can be placed, and says so with a drawing of it', () => {
    const at = world();
    // The answer is the receipt of the change, and no tree: the tree after is a read's.
    const made = changed(call('layout.set', { row: [{ kind: 'bench', weight: 2 }, { kind: 'camera', key: 'camera:1' }] }, at));
    expect(made).toEqual({
      receipt: { change: 1, by: 'agent', atMs: expect.any(Number), doneAtMs: made.receipt.atMs + 400, changed: [{ said: 'the panels are arranged anew' }] },
      words: expect.stringMatching(/^Change 1: the panels are arranged anew\. The screen shows it at rest at \d\d:\d\d:\d\d\.$/),
    });
    const said = layoutOf(at);
    expect(said.default).toBe(false);
    // The tree, whether it is the default, its drawing, and each panel by its name: whether a change can be taken back is not a thing to ask, as any can.
    expect(Object.keys(said)).toEqual(['tree', 'default', 'sketch', 'panels']);
    expect(said.panels.map((panel: { name: string }) => panel.name)).toEqual(['bench', 'camera camera:1']);
    expect(said.tree).toEqual({ row: [{ kind: 'bench', weight: 2 }, { kind: 'camera', key: 'camera:1' }] });
    expect(said.sketch).toEqual(['row', '  bench (2) at least 320  [1032 × 916]', '  camera camera:1 at least 160  [516 × 916]']);
    expect(treeToJson(at.tree()!)).toEqual(said.tree);
  });

  it('refuses the wrapper MCP uses, and says which call takes it', () => {
    const at = world();
    expect(call('layout.set', { tree: { row: [{ kind: 'bench' }] } }, at)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('layout.set takes the tree itself, not { "tree": ... }') },
    });
  });

  it('places a thermal camera as a thermal, by its key, and refuses it as a camera', () => {
    // A station with a thermal camera beside its video one: an agent is told which records what, and a tree places each as its kind.
    const thermalStation: StationForAgent = {
      ...station,
      queues: [...station.queues, { id: 'hikmicro-thermal/EA64', type: 'QDT_HIKMICRO_THERMAL', state: 'read' }],
      cameras: [...station.cameras, { key: 'camera:2', label: 'Thermal 1', stream: 'thermal', state: 'live', hidden: false, showing: 'recorded', picture: { atMs: 1_700_000_000_000, recorded: true, minC: 20.5, maxC: 23.2, centerC: 21.7, avgC: 21.9 } }],
    };
    const base = world();
    const thermal: SiteWorld = { ...base.site()!, station: () => thermalStation };
    const at = { ...base, sites: () => [thermal], site: (id?: string) => (id === undefined || id === thermal.id ? thermal : null) };
    expect(callAgent('console.describe', { detail: 'full' }, at)).toMatchObject({ ok: true, result: { sites: [{ id: 'bench-a', cameras: [{ key: 'camera:1', stream: 'video' }, { key: 'camera:2', stream: 'thermal' }] }] } });
    changed(call('layout.set', { row: [{ kind: 'bench' }, { kind: 'thermal', key: 'camera:2' }] }, at));
    expect(layoutOf(at).tree).toEqual({ row: [{ kind: 'bench' }, { kind: 'thermal', key: 'camera:2' }] });
    const asCamera = call('layout.set', { row: [{ kind: 'bench' }, { kind: 'camera', key: 'camera:2' }] }, at);
    expect(asCamera.ok === false && asCamera.error.problems).toEqual(["the station's camera camera:2 records heat, not light: it is placed as a thermal"]);
    const asThermal = call('layout.set', { row: [{ kind: 'bench' }, { kind: 'thermal', key: 'camera:1' }] }, at);
    expect(asThermal.ok === false && asThermal.error.problems).toEqual(["the station's camera camera:1 records pictures of light, not heat: it is placed as a camera"]);
  });

  it('places a component by the label of its robot or its camera, in a tree and in a verb', () => {
    // Catches a component placed by its key alone: the camera a person calls "Camera 1" had to be looked up before it could be shown.
    const at = world();
    changed(call('layout.set', { row: [{ kind: 'bench', weight: 2 }, { kind: 'camera', key: 'Camera 1' }, { kind: 'robot', key: 'so-101 leader' }] }, at));
    // The tree keeps each by its key.
    expect(layoutOf(at).tree).toEqual({ row: [{ kind: 'bench', weight: 2 }, { kind: 'camera', key: 'camera:1' }, { kind: 'robot', key: 'bus:A|1' }] });
    // A panel is named by the title it shows, which is its robot's or its camera's label; a component brought, by the label too.
    changed(call('layout.remove', { panel: 'SO-101 leader' }, at));
    changed(call('layout.place', { kind: 'robot', key: 'so-101 follower', beside: 'Camera 1', side: 'left' }, at));
    expect(layoutOf(at).tree).toEqual({ row: [{ kind: 'bench', weight: 2 }, { kind: 'robot', key: 'bus:A|0' }, { kind: 'camera', key: 'camera:1' }] });
    // A name that finds nothing is refused as a key the station has not, with what there is to name.
    const refused = call('layout.set', { row: [{ kind: 'bench' }, { kind: 'camera', key: 'Camera 9' }] }, at);
    expect(refused.ok === false && refused.error.problems).toEqual(['the station has no camera Camera 9', 'there is no station camera "Camera 9" on site bench-a; its station cameras are Camera 1']);
    expect(call('layout.place', { kind: 'robot', key: 'the middle arm', side: 'left' }, at)).toEqual({
      ok: false,
      error: {
        message: 'the tree was not changed: what the call names cannot be placed',
        problems: ['the station has no robot the middle arm', 'there is no robot "the middle arm" on site bench-a; its robots are SO-101 follower, SO-101 leader'],
      },
    });
    // And a panel that is not there, with what the site's panels are called.
    expect(call('layout.remove', { panel: 'the middle arm' }, at)).toEqual({
      ok: false,
      error: { message: '"panel": there is no panel "the middle arm" on site bench-a; its panels are bench, robot bus:A|0 (SO-101 follower), camera camera:1 (Camera 1)' },
    });
  });

  it('is refused a tree that names what the station does not have, and told what, without losing the one shown', () => {
    const at = world();
    const refused = call('layout.set', { column: [{ kind: 'camera', key: 'camera:9' }, { kind: 'weather' }, { kind: 'bench' }, { kind: 'bench' }] }, at);
    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.error.problems).toEqual([
      'bench is named twice; the first of them is the one shown',
      'the station has no camera camera:9',
      '"weather" is not a kind in the library',
    ]);
    expect(at.tree()).toBeNull();
    expect(result(call('layout.get', { detail: 'full' }, at)).default).toBe(true);
  });

  it('changes the tree a verb a call, and a change is taken back by restoring to the number before it', () => {
    const at = world();
    expect(changed(call('layout.resize', { panel: 'bench', weight: 1 }, at)).receipt.change).toBe(1);
    const resized = layoutOf(at).tree;
    expect(resized.column[0].column[0].row[0]).toEqual({ kind: 'bench', weight: 1 });
    // A panel moved is one call and one change, where it was two edits in a list: taken out, and placed again beside the whole screen. It keeps its weight.
    const moved = changed(call('layout.move', { panel: 'timeline', side: 'below' }, at)).receipt;
    expect(moved.change).toBe(2);
    const rearranged = layoutOf(at).tree;
    expect(rearranged).toEqual({
      column: [{ column: [{ row: [{ kind: 'bench', weight: 1 }, { kind: 'camera', key: 'camera:1', weight: 1 }], weight: 3 }, { kind: 'signals', min: 142 }] }, { kind: 'timeline', weight: 0.15 }],
    });
    // Taking one back is a change of its own, with a receipt that says what it put back and whose change that was; the tree is read back.
    const back = changed(call('console.restore', { to: moved.change - 1 }, at)).receipt;
    expect(back).toMatchObject({ change: 3, changed: [{ said: 'the panels are back as after change 1; altered since by change 2 (the agent)' }] });
    expect(layoutOf(at).tree).toEqual(resized);
    // There is no redo: what the restore undid is put back by going to the number before the restore.
    expect(changed(call('console.restore', { to: back.change - 1 }, at)).receipt).toMatchObject({
      change: 4,
      changed: [{ said: 'the panels are back as after change 2; altered since by change 3 (the agent)' }],
    });
    expect(layoutOf(at).tree).toEqual(rearranged);
    // Leaving the tree to the default is a change like another, and is taken back the same way.
    const reset = changed(call('layout.reset', null, at)).receipt;
    expect(layoutOf(at).default).toBe(true);
    changed(call('console.restore', { to: reset.change - 1 }, at));
    expect(layoutOf(at)).toMatchObject({ default: false, tree: rearranged });
    expect(at.changes().latest).toBe(6);
    // Going to where the screen is already changes nothing, and makes no change.
    expect(result(call('console.restore', { to: 6 }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    expect(at.changes().latest).toBe(6);
  });

  it('is refused a verb that names what is not there, or what cannot be placed, and told why', () => {
    const at = world();
    expect(call('layout.resize', { panel: 'camera camera:9', weight: 2 }, at)).toEqual({
      ok: false,
      error: { message: '"panel": there is no panel "camera camera:9" on site bench-a; its panels are bench, camera camera:1 (Camera 1), signals, timeline' },
    });
    // A robot the station does not have cannot be placed.
    expect(call('layout.place', { kind: 'robot', key: 'bus:Z|9', side: 'right' }, at)).toEqual({
      ok: false,
      error: { message: 'the tree was not changed: what the call names cannot be placed', problems: ['the station has no robot bus:Z|9'] },
    });
    expect(at.tree()).toBeNull();
  });

  it('makes a verb whole or not at all: a field it does not take refuses the call', () => {
    // Catches a call half made: a list of edits made what it could and said the rest beside the change, and an agent that did not read on thought all of it done.
    const at = world();
    expect(call('layout.resize', { panel: 'bench', weight: 1, colour: 'red' }, at)).toEqual({ ok: false, error: { message: '"layout.resize" takes "panel", "weight", "min"; not "colour"' } });
    // The site travels beside the parameters; written among them, the call is told so.
    expect(call('layout.resize', { panel: 'bench', weight: 1, site: 'bench-a' }, at)).toEqual({
      ok: false,
      error: { message: '"layout.resize" takes "panel", "weight", "min"; not "site": the site travels beside the parameters, not among them' },
    });
    // So does the moment its change is to be made at: a verb has no "atMs" of its own, and a call that wrote it inside is told where it goes.
    expect(call('layout.resize', { panel: 'bench', weight: 1, atMs: T0 + 5000 }, at)).toEqual({
      ok: false,
      error: { message: '"layout.resize" takes "panel", "weight", "min"; not "atMs": the moment a change is made at ("atMs") travels beside the parameters, not among them' },
    });
    expect(call('layout.remove', { panel: 'bench', site: 'bench-a', atMs: T0 + 5000 }, at)).toEqual({
      ok: false,
      error: { message: '"layout.remove" takes "panel"; not "site", "atMs": the site and the moment a change is made at ("atMs") travel beside the parameters, not among them' },
    });
    // Operations as data are no arguments of a verb, in a list or alone.
    expect(call('layout.resize', { edits: [{ op: 'resize', kind: 'bench', weight: 1 }] }, at).ok).toBe(false);
    expect(call('layout.resize', [{ panel: 'bench', weight: 1 }], at)).toEqual({ ok: false, error: { message: '"layout.resize" takes its arguments by name: "panel", "weight", "min"' } });
    expect(at.tree()).toBeNull();
    expect(at.changes().latest).toBe(0);
  });

  it('places a component beside a panel or beside the whole screen, and refuses one that is on the screen', () => {
    const at = world();
    const tree = () => layoutOf(at).tree;
    changed(call('layout.set', { row: [{ kind: 'bench', weight: 2 }, { kind: 'camera', key: 'camera:1' }] }, at));
    // Beside a panel, into the row the panel is in; with the options and the share it is given.
    changed(call('layout.place', { kind: 'bench', key: 'close', options: { camera: 'main' }, beside: 'bench', side: 'right', weight: 0.5 }, at));
    const row = [{ kind: 'bench', weight: 2 }, { kind: 'bench', key: 'close', options: { camera: 'main' }, weight: 0.5 }, { kind: 'camera', key: 'camera:1' }];
    expect(tree()).toEqual({ row });
    // Beside the whole screen where no panel is named.
    changed(call('layout.place', { kind: 'timeline', side: 'below' }, at));
    expect(tree()).toEqual({ column: [{ row }, { kind: 'timeline' }] });
    // A component is on the screen once: one that is there is moved, however it is named.
    expect(call('layout.place', { kind: 'timeline', side: 'above' }, at)).toEqual({ ok: false, error: { message: 'timeline is on the screen already: layout.move moves it' } });
    expect(call('layout.place', { kind: 'camera', key: 'Camera 1', beside: 'bench', side: 'above' }, at)).toEqual({ ok: false, error: { message: 'camera camera:1 is on the screen already: layout.move moves it' } });
    expect(call('layout.place', { kind: 'bench', key: 'close', side: 'above' }, at)).toEqual({ ok: false, error: { message: 'bench close is on the screen already: layout.move moves it' } });
    // What the verb takes is said where it is missing or wrong.
    expect(call('layout.place', { kind: 'signals' }, at)).toEqual({ ok: false, error: { message: '"side" is left, right, above, below: the side the component goes on' } });
    expect(call('layout.place', { kind: 'signals', side: 'up' }, at)).toEqual({ ok: false, error: { message: '"side" is left, right, above, below: the side the component goes on; "up" is not one' } });
    expect(call('layout.place', { side: 'left' }, at)).toEqual({ ok: false, error: { message: '"kind" is a kind of component, as library.list names them' } });
    expect(call('layout.place', { kind: 'signals', side: 'left', weight: 0 }, at)).toEqual({ ok: false, error: { message: '"weight" is a number from 0.01 to 1000; 0 is not' } });
    expect(call('layout.place', { kind: 'signals', side: 'left', options: 'big' }, at)).toEqual({ ok: false, error: { message: '"options" is what the kind takes, by name: { name: value, ... }' } });
    expect(call('layout.place', { kind: 'bench', key: 7, side: 'left' }, at)).toEqual({ ok: false, error: { message: '"key" is text: which one of the kind, where the kind has several' } });
    expect(call('layout.place', { kind: 'signals', side: 'left', besideSite: 'bench-a' }, at)).toEqual({ ok: false, error: { message: '"besideSite" is the site of the panel "beside" names, and goes with it' } });
    expect(call('layout.place', { kind: 'signals', side: 'left', beside: 'nope' }, at)).toEqual({
      ok: false,
      error: { message: '"beside": there is no panel "nope" on site bench-a; its panels are bench, bench close, camera camera:1 (Camera 1), timeline' },
    });
    // A component as an object is no argument of the verb: its kind, its key and its options are.
    expect(call('layout.place', { component: { kind: 'signals' }, side: 'left' }, at)).toEqual({
      ok: false,
      error: { message: '"layout.place" takes "kind", "key", "options", "beside", "besideSite", "side", "weight"; not "component"' },
    });
    // What cannot be placed is the library's and the station's to say.
    expect(call('layout.place', { kind: 'weather', side: 'left' }, at)).toEqual({
      ok: false,
      error: { message: 'the tree was not changed: what the call names cannot be placed', problems: ['"weather" is not a kind in the library'] },
    });
    expect(call('layout.place', { kind: 'bench', key: 'far', options: { colour: 'red' }, side: 'left' }, at)).toEqual({
      ok: false,
      error: { message: 'the tree was not changed: what the call names cannot be placed', problems: ['a bench takes "orbit", "camera", "frustums" by way of options; not "colour"'] },
    });
    expect(tree()).toEqual({ column: [{ row }, { kind: 'timeline' }] });
  });

  it('moves a panel beside another or beside the whole screen, and has two change places', () => {
    const at = world();
    const tree = () => layoutOf(at).tree;
    const camera = { kind: 'camera', key: 'camera:1', options: { still: true }, weight: 0.5 };
    changed(call('layout.set', { row: [{ kind: 'bench', weight: 2 }, { column: [{ kind: 'camera', key: 'camera:1', options: { still: true } }, { kind: 'signals' }] }] }, at));
    // Out of its column, which gives way to what is left in it; to the left of the bench, with its options and the share it is given.
    changed(call('layout.move', { panel: 'Camera 1', beside: 'bench', side: 'left', weight: 0.5 }, at));
    expect(tree()).toEqual({ row: [camera, { kind: 'bench', weight: 2 }, { kind: 'signals' }] });
    // Two panels change places, and each has the share the other had.
    changed(call('layout.swap', { panel: 'signals', with: 'bench' }, at));
    expect(tree()).toEqual({ row: [camera, { kind: 'signals', weight: 2 }, { kind: 'bench' }] });
    // Beside the whole screen where no panel is named, with the weight it had.
    changed(call('layout.move', { panel: 'signals', side: 'below' }, at));
    expect(tree()).toEqual({ column: [{ row: [camera, { kind: 'bench' }] }, { kind: 'signals', weight: 2 }] });
    // A panel goes beside another, and changes places with another.
    expect(call('layout.move', { panel: 'bench', beside: 'bench', side: 'left' }, at)).toEqual({
      ok: false,
      error: { message: 'bench cannot go beside itself: "beside" names another panel, or is left out for the whole screen' },
    });
    expect(call('layout.swap', { panel: 'bench', with: 'bench' }, at)).toEqual({ ok: false, error: { message: 'a panel changes places with another: "panel" and "with" both name bench' } });
    expect(call('layout.move', { panel: 'bench' }, at)).toEqual({ ok: false, error: { message: '"side" is left, right, above, below: the side the component goes on' } });
    expect(call('layout.move', { panel: 'bench', side: 'left', weight: 'wide' }, at)).toEqual({ ok: false, error: { message: '"weight" is a number from 0.01 to 1000; "wide" is not' } });
    const unnamed = 'by its kind and key as layout.get draws it ("bench", "camera camera:top"), by the title it shows, or by its kind alone where its site has one of that kind';
    expect(call('layout.move', { side: 'left' }, at)).toEqual({ ok: false, error: { message: `"layout.move" names a panel as "panel": ${unnamed}` } });
    expect(call('layout.swap', { panel: 'bench' }, at)).toEqual({ ok: false, error: { message: `"layout.swap" names a panel as "with": ${unnamed}` } });
    expect(call('layout.swap', { panel: 'bench', with: 4 }, at).ok).toBe(false);
  });

  it('gives a panel more or less room and its options, and takes one away, though not the last', () => {
    const at = world();
    const tree = () => layoutOf(at).tree;
    changed(call('layout.set', { row: [{ kind: 'bench' }, { kind: 'camera', key: 'camera:1' }] }, at));
    changed(call('layout.resize', { panel: 'bench', weight: 3, min: 400 }, at));
    expect(tree().row[0]).toEqual({ kind: 'bench', weight: 3, min: 400 });
    // One of the two alone leaves the other as it was.
    changed(call('layout.resize', { panel: 'bench', min: 0 }, at));
    expect(tree().row[0]).toEqual({ kind: 'bench', weight: 3, min: 0 });
    expect(result(call('layout.resize', { panel: 'bench', weight: 3 }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    expect(call('layout.resize', { panel: 'bench' }, at)).toEqual({ ok: false, error: { message: '"layout.resize" changes the room a panel takes: name its "weight", its "min", or both' } });
    expect(call('layout.resize', { panel: 'bench', weight: 5000 }, at)).toEqual({ ok: false, error: { message: '"weight" is a number from 0.01 to 1000; 5000 is not' } });
    expect(call('layout.resize', { panel: 'bench', weight: 2, min: -1 }, at)).toEqual({ ok: false, error: { message: '"min" is a number from 0 to 100000; -1 is not' } });
    expect(tree().row[0]).toEqual({ kind: 'bench', weight: 3, min: 0 });
    // Options are all the panel has, unless they are added to those it has.
    changed(call('layout.options', { panel: 'bench', options: { camera: 'top', frustums: 'all' } }, at));
    changed(call('layout.options', { panel: 'bench', options: { frustums: ['close'] }, merge: true }, at));
    expect(tree().row[0].options).toEqual({ camera: 'top', frustums: ['close'] });
    changed(call('layout.options', { panel: 'bench', options: { orbit: { points: ['front'] } } }, at));
    expect(tree().row[0].options).toEqual({ orbit: { points: ['front'] } });
    expect(call('layout.options', { panel: 'bench' }, at)).toEqual({ ok: false, error: { message: '"options" is what the panel\'s kind takes, by name: { name: value, ... }' } });
    expect(call('layout.options', { panel: 'bench', options: {}, merge: 'yes' }, at)).toEqual({ ok: false, error: { message: '"merge" is true or false: whether the options are added to those the panel has' } });
    // What the panel's kind does not take is refused, and the panel keeps what it had.
    expect(call('layout.options', { panel: 'bench', options: { colour: 'red' }, merge: true }, at)).toEqual({
      ok: false,
      error: { message: 'the tree was not changed: what the call names cannot be placed', problems: ['a bench takes "orbit", "camera", "frustums" by way of options; not "colour"'] },
    });
    expect(tree().row[0].options).toEqual({ orbit: { points: ['front'] } });
    // A panel named by its kind alone, where its site has one of that kind, is taken away; what is left has the screen.
    changed(call('layout.remove', { panel: 'camera' }, at));
    expect(tree()).toEqual({ kind: 'bench', options: { orbit: { points: ['front'] } }, weight: 3, min: 0 });
    expect(call('layout.remove', { panel: 'bench' }, at)).toEqual({
      ok: false,
      error: { message: 'the last panel of the screen is not taken away: layout.replace puts another in its place, and layout.reset shows the tree made from what is connected' },
    });
    expect(tree().kind).toBe('bench');
  });

  it('puts another component in a panel\'s place with its share, and tells the view with no key from the keyed ones', () => {
    const at = world();
    const tree = () => layoutOf(at).tree;
    changed(call('layout.set', { row: [{ kind: 'bench', weight: 2 }, { kind: 'signals', weight: 0.5, min: 200 }] }, at));
    // The robot by its label; the tree keeps its key, and the panel's share is the new component's.
    changed(call('layout.replace', { panel: 'signals', withKind: 'robot', withKey: 'SO-101 leader' }, at));
    expect(tree().row[1]).toEqual({ kind: 'robot', key: 'bus:A|1', weight: 0.5, min: 200 });
    changed(call('layout.replace', { panel: 'SO-101 leader', withKind: 'bench', withKey: 'close', withOptions: { camera: 'main' } }, at));
    const close = { kind: 'bench', key: 'close', options: { camera: 'main' } };
    expect(tree().row).toEqual([{ kind: 'bench', weight: 2 }, { ...close, weight: 0.5, min: 200 }]);
    // Catches "bench" meaning the first bench view in the tree: with the keyed one before it, the unkeyed one is still the one named.
    changed(call('layout.swap', { panel: 'bench', with: 'bench close' }, at));
    expect(tree().row).toEqual([{ ...close, weight: 2 }, { kind: 'bench', weight: 0.5, min: 200 }]);
    changed(call('layout.resize', { panel: 'bench', weight: 1 }, at));
    changed(call('layout.options', { panel: 'bench', options: { frustums: 'all' } }, at));
    expect(tree().row).toEqual([{ ...close, weight: 2 }, { kind: 'bench', options: { frustums: 'all' }, weight: 1, min: 200 }]);
    // One that is on the screen is not brought again in another's place; nor is the panel itself.
    expect(call('layout.replace', { panel: 'bench', withKind: 'bench', withKey: 'close' }, at)).toEqual({
      ok: false,
      error: { message: 'bench close is on the screen already: layout.swap has two panels change places' },
    });
    expect(call('layout.replace', { panel: 'bench close', withKind: 'bench', withKey: 'close', withOptions: { camera: 'top' } }, at)).toEqual({
      ok: false,
      error: { message: 'bench close is on the screen already: it is the panel named, and layout.options gives a panel its options' },
    });
    expect(call('layout.replace', { panel: 'bench' }, at)).toEqual({ ok: false, error: { message: '"withKind" is a kind of component, as library.list names them' } });
    expect(call('layout.replace', { panel: 'bench', withKind: 'camera', withKey: 7 }, at)).toEqual({ ok: false, error: { message: '"withKey" is text: which one of the kind, where the kind has several' } });
    expect(call('layout.replace', { panel: 'bench', withKind: 'robot', withKey: 'bus:Z|9' }, at)).toEqual({
      ok: false,
      error: { message: 'the tree was not changed: what the call names cannot be placed', problems: ['the station has no robot bus:Z|9'] },
    });
    // A component as an object is no argument of the verb.
    expect(call('layout.replace', { panel: 'bench', with: { kind: 'signals' } }, at)).toEqual({
      ok: false,
      error: { message: '"layout.replace" takes "panel", "withKind", "withKey", "withOptions", "withSite"; not "with"' },
    });
    expect(tree().row).toHaveLength(2);
  });

  it('gives the bench camera an orbit, read from what the agent wrote, with what was wrong with it', async () => {
    const at = world();
    // A call that names no camera is of the one the site's first bench view looks through.
    const said = changed(await viewsCall('views.camera', { orbit: { points: ['overhead', { name: 'the lamp', azimuth: 40, elevation: 20, distance: 0.5, target: { robot: 'bus:A|0' } }], dwell: 6 } }, at));
    // The receipt names the view and the camera the orbit went to, and when the camera reaches its first point: the orbit itself is read with views.list.
    expect(said.receipt).toMatchObject({ doneAtMs: said.receipt.atMs + 2000, changed: [{ site: 'bench-a', view: 'default', camera: 'main' }] });
    expect(orbitToJson(at.site()!.views().cameras().find((entry) => entry.name === 'main')!.orbit)).toEqual({
      points: [
        { azimuth: 0, elevation: 78, distance: 0.7, name: 'overhead' },
        { name: 'the lamp', azimuth: 40, elevation: 20, distance: 0.5, target: { robot: 'bus:A|0' } },
      ],
      dwell: 6,
      travel: 2,
      loop: true,
      repeat: 'forever',
    });
    expect(said.problems).toEqual([]);
    const camera = at.site()!.views().cameras().find((entry) => entry.name === 'main')!;
    expect(camera.orbit.points[1]!.target).toEqual({ robot: 'bus:A|0' });
    // What is wrong is said, and the rest kept: the second point is dropped, the first stays.
    const mended = changed(await viewsCall('views.camera', { orbit: { points: ['front', 'side'], speed: 3 } }, at));
    expect(mended.problems).toEqual(['an orbit has points, dwell, travel, loop and repeat; not "speed"', 'point 2: "side" is not a viewpoint; the named ones are front-right, front, front-left, right, overhead, behind']);
    expect(at.site()!.views().cameras().find((entry) => entry.name === 'main')!.orbit.points).toHaveLength(1);
  });

  it('gives the bench camera a default orbit by its preset name', async () => {
    const at = world();
    const main = () => orbitToJson(at.site()!.views().cameras().find((entry) => entry.name === 'main')!.orbit) as Record<string, any>;
    changed(await viewsCall('views.camera', { orbit: 'overview' }, at));
    expect(main().points.map((point: { name: string }) => point.name)).toEqual(['front right', 'front', 'front left']);
    expect(main()).toMatchObject({ dwell: 9, travel: 2.4, loop: true, repeat: 'forever' });
    changed(await viewsCall('views.camera', { orbit: { preset: 'close' } }, at));
    expect(main().points[0]).toMatchObject({ distance: 0.7 });
    // The same orbit again changes nothing: there is no receipt, and the answer says so.
    expect(result(await viewsCall('views.camera', { orbit: 'close' }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.', problems: [] });
    expect(at.changes().latest).toBe(2);
  });

  it('refuses a camera or a view whose name is none, and takes no refusal for a name', async () => {
    // Catches the words of a refusal taken for the name they refuse: `views.camera` made a camera called by the sentence that says what a camera's name is.
    const at = world();
    const noCamera = { ok: false, error: { message: '"camera" is a name: letters, digits, dots, dashes and underscores, starting with a letter or digit' } };
    const noView = { ok: false, error: { message: '"view" is the name of a view: the key of a bench component, or "default" for the unkeyed one' } };
    const latest = at.changes().latest;
    /** Each call's answer, with the call it answers for whoever reads a failure. */
    const answers = async (calls: Array<[method: string, params: unknown]>): Promise<Array<{ call: string; answer: AgentAnswer }>> => {
      const made = await Promise.all(calls.map(([method, params]) => viewsCall(method, params, at)));
      return made.map((answer, index) => ({ call: `${calls[index]![0]} ${JSON.stringify(calls[index]![1])}`, answer }));
    };
    const cameras = ['two words', '', '-dash', 'close!', 7, { name: 'close' }].flatMap((camera): Array<[string, unknown]> => [
      ['views.camera', { camera, orbit: 'overview' }],
      ['views.camera', { camera, shot: { shot: 'arc', subject: 'bus:A|0' } }],
      ['views.view', { view: 'default', camera }],
      ['views.remove', { camera }],
    ]);
    for (const { call: asked, answer } of await answers(cameras)) {
      expect(answer, asked).toEqual(noCamera);
    }
    const views = ['two words', '', '-dash', 7, null, undefined, ['default']].flatMap((view): Array<[string, unknown]> => [
      ['views.view', { view, camera: 'main' }],
      ['views.visibility', { view }],
    ]);
    for (const { call: asked, answer } of await answers(views)) {
      expect(answer, asked).toEqual(noView);
    }
    // Nothing was made of any of them: the one camera there was, and no change.
    expect((await camerasOf(at)).map((camera) => camera.name)).toEqual(['main']);
    expect(at.changes().latest).toBe(latest);
    // A name with room about it is the name, and one that is a name makes its camera as before.
    expect(changed(await viewsCall('views.camera', { camera: ' close.up_2 ', orbit: 'overview' }, at)).receipt.changed).toEqual([{ site: 'bench-a', camera: 'close.up_2', said: 'made' }]);
    // The view so named is found, and pointed at the camera so named.
    changed(await viewsCall('views.view', { view: ' default ', camera: ' close.up_2 ' }, at));
    expect((await camerasOf(at)).map((camera) => camera.name)).toEqual(['main', 'close.up_2']);
  });

  it('draws a placed station camera\'s frustum, says the field of view it was drawn with and what was assumed, and refuses one the bench does not draw', async () => {
    // Catches a frustum asked of a name that draws nothing, in silence: an agent asked for a station camera's frustum and was told it was done.
    const at = world();
    const there = "a frustum is of one of the site's views (default), of a camera they may look through (main), or of a station camera on the bench";
    expect(await viewsCall('views.view', { view: 'default', frustums: ['close'] }, at)).toEqual({ ok: false, error: { message: `site bench-a has no view or view camera "close"; ${there}` } });
    // A station camera placed nowhere has nowhere for its frustum to stand, and is refused with why.
    expect(await viewsCall('views.view', { view: 'default', frustums: ['Camera 1'] }, at)).toEqual({
      ok: false,
      error: { message: 'the bench draws no frustum of station camera "Camera 1": it is placed nowhere, so the bench does not draw it (bench.place places it)' },
    });
    changed(call('bench.place', { thing: 'Camera 1', at: { x: 0, y: 0.5, z: 0.5 } }, at));
    // Hidden, it is not drawn either.
    changed(call('bench.set', { thing: 'Camera 1', hidden: true }, at));
    expect(await viewsCall('views.view', { view: 'default', frustums: ['camera:1'] }, at)).toEqual({
      ok: false,
      error: { message: 'the bench draws no frustum of station camera "camera:1": it is hidden, so the bench does not draw it (bench.set with "hidden": false shows it)' },
    });
    changed(call('bench.set', { thing: 'Camera 1', hidden: false }, at));
    // Several wrong are each said; nothing is changed for any of them.
    const latest = at.changes().latest;
    expect(await viewsCall('views.view', { view: 'default', frustums: ['main', 'close', 'top'] }, at)).toEqual({
      ok: false,
      error: { message: '"frustums" names 2 things site bench-a has no frustum to draw of', problems: [`site bench-a has no view or view camera "close"; ${there}`, `site bench-a has no view or view camera "top"; ${there}`] },
    });
    expect(at.changes().latest).toBe(latest);
    // The camera the view itself looks through is there, and has no frustum for this view to draw: kept as said, and the
    // receipt says it draws none. It was once answered as done, with nothing drawn.
    const own = "draws no frustum for \"main\": no other view looks through camera main: default does, and a view never draws its own frustum, which is the whole of what it shows";
    const alone = changed(await viewsCall('views.view', { view: 'default', frustums: ['main'] }, at));
    expect(alone.receipt.change).toBe(latest + 1);
    expect(alone.receipt.changed).toContainEqual({ site: 'bench-a', view: 'default', said: own });
    expect(alone.words).toContain('draws no frustum for "main"');
    // And a placed station camera, by its label or its key: drawn as wide as its frames are, 60° across where nothing says its own, and said so.
    const drawn = changed(await viewsCall('views.view', { view: 'default', frustums: ['main', 'Camera 1'] }, at));
    expect(drawn.receipt.changed).toContainEqual({
      site: 'bench-a',
      view: 'default',
      said: "draws station camera Camera 1's frustum 60° across and 36° down (the shape of its 1280 × 720 frames); the 60° across is assumed: nothing the console reads says this camera's own",
    });
    expect(drawn.receipt.changed).toContainEqual({ site: 'bench-a', view: 'default', said: own });
    expect(drawn.words).toContain('60° across is assumed');
    // The tree keeps what was said, as it keeps a view's name.
    expect(JSON.stringify(layoutOf(at).tree)).toContain('"options":{"frustums":["main","Camera 1"]}');
  });

  it('says what a view\'s frustums come to, whichever call asks for them, and lists what is asked for and draws nothing as wrong', async () => {
    // Catches the trial's silence: an agent asked a site's only view for every frustum, was told the option was set, and
    // took the empty view for a fault of the drawing. Only views.view checked a name at all; a tree took any.
    const at = world();
    const none = 'draws no frustum for "all": "all" is the site\'s other views, and site bench-a has no view but default: a view never draws its own frustum, which is the whole of what it shows';
    // Asked through the tree's own verb, on the only view: kept as said, and said to draw none.
    const asked = changed(call('layout.options', { panel: 'bench', options: { frustums: 'all' }, merge: true }, at));
    expect(asked.receipt.changed).toContainEqual({ site: 'bench-a', view: 'default', said: none });
    expect(asked.words).toContain('draws no frustum for "all"');
    // A read says what the option comes to, and it is on the one list of what is wrong, for as long as it is so.
    const listed = result(await viewsCall('views.list', null, at));
    expect(listed.sites[0].views[0]).toMatchObject({ frustums: 'all', draws: [], undrawn: [{ asked: 'all', why: expect.stringContaining('has no view but default') }] });
    expect(listed.words).toContain('default through main, asked for frustums and drawing none');
    const wrong = result(call('console.describe', { detail: 'problems' }, at));
    expect(wrong.wrong).toContainEqual({ site: 'bench-a', panel: 'bench', said: `view default ${none}` });
    // A second view placed beside it: the first now draws its frustum, and the change that placed it says so, though it named no frustum.
    const placed = changed(call('layout.place', { kind: 'bench', key: 'top', options: { camera: 'top' }, beside: 'bench', side: 'right' }, at));
    expect(placed.receipt.changed).toContainEqual({ site: 'bench-a', view: 'default', said: 'draws the frustum of view top (through camera top)' });
    expect(result(await viewsCall('views.list', null, at)).sites[0].views[0]).toMatchObject({ draws: [{ view: 'top', camera: 'top', eyeKept: true }] });
    expect(result(call('console.describe', { detail: 'problems' }, at)).wrong).not.toContainEqual(expect.objectContaining({ said: expect.stringContaining('frustum') }));
    // A name that is nothing of the site is kept by the tree's verb, which takes a tree as it is said, and is said to draw none.
    // The second view now draws the first's frustum as the first draws its: neither can keep the other's eye in frame, and
    // the change says so of both, the one it named and the one it did not. Before, a view that had shown where another
    // stood silently no longer did.
    const stray = changed(call('layout.options', { panel: 'bench top', options: { frustums: ['default', 'nowhere'] }, merge: true }, at));
    expect(stray.receipt.changed).toContainEqual({
      site: 'bench-a',
      view: 'top',
      said: 'draws the frustum of view default (through camera main), without keeping the eye of default in frame: it draws frustums itself',
    });
    expect(stray.receipt.changed).toContainEqual({
      site: 'bench-a',
      view: 'default',
      said: 'draws the frustum of view top (through camera top), without keeping the eye of top in frame: it draws frustums itself',
    });
    expect(stray.receipt.changed).toContainEqual({ site: 'bench-a', view: 'top', said: expect.stringContaining('draws no frustum for "nowhere": site bench-a has no view or view camera "nowhere"') });
    expect(result(call('console.describe', { detail: 'problems' }, at)).wrong).toContainEqual({ site: 'bench-a', panel: 'bench top', said: expect.stringContaining('view top draws no frustum for "nowhere"') });
    expect(result(await viewsCall('views.list', null, at)).sites[0].views[1]).toMatchObject({ view: 'top', draws: [{ view: 'default', camera: 'main', eyeKept: false }] });
    // The other view taken away: the one left is alone again, and the change that took it says what became of its frustums.
    const taken = changed(call('layout.remove', { panel: 'bench top' }, at));
    expect(taken.receipt.changed).toContainEqual({ site: 'bench-a', view: 'default', said: none });
  });

  it('stands a view camera at a placed station camera, looking through it, and says so in its receipt', async () => {
    // Catches a view that could only be aimed near a station camera by azimuth and elevation, never through it.
    const at = world();
    expect(await viewsCall('views.camera', { through: 'Camera 9' }, at)).toEqual({ ok: false, error: { message: 'there is no station camera "Camera 9" on site bench-a; its station cameras are Camera 1' } });
    expect(await viewsCall('views.camera', { through: 'Camera 1' }, at)).toEqual({
      ok: false,
      error: { message: 'camera main cannot stand at station camera Camera 1: it is placed nowhere, so the bench does not draw it (bench.place places it)' },
    });
    changed(call('bench.place', { thing: 'Camera 1', at: { x: 0, y: 0.5, z: 0.5 } }, at));
    expect(await viewsCall('views.camera', { through: 'Camera 1', orbit: 'overview' }, at)).toEqual({
      ok: false,
      error: { message: 'with "through", views.camera takes "camera" and "through"; not "orbit"' },
    });
    // The camera the first view looks through, where none is named; its orbit is kept, unwalked, and the station camera is held by its key.
    const before = (await camerasOf(at))[0]!;
    const stood = changed(await viewsCall('views.camera', { through: 'Camera 1' }, at));
    expect(stood.receipt.changed).toEqual([{ site: 'bench-a', view: 'default', camera: 'main', said: 'looks through main' }]);
    const after = (await camerasOf(at))[0]!;
    expect(after).toEqual({ ...before, through: 'camera:1' });
    expect(result(await viewsCall('views.list', null, at)).words).toContain('cameras main (at station camera Camera 1)');
    // What the view has in frame is from the camera's lens, and says which camera, by its key as views.list gives it.
    expect(result(await viewsCall('views.visibility', { view: 'default' }, at))).toMatchObject({ samples: 1, through: 'camera:1', site: 'bench-a' });
    // An orbit said again takes it back to walking.
    changed(await viewsCall('views.camera', { orbit: 'overview' }, at));
    expect((await camerasOf(at))[0]!.through).toBeUndefined();
  });

  it('lists a site\'s views and cameras, defines a named camera, and keeps main', async () => {
    const at = world();
    const listed = result(await viewsCall('views.list', null, at));
    expect(listed.sites[0].views).toEqual([{ view: 'default', camera: 'main', rect: null, frustums: null, draws: [] }]);
    expect(listed.sites[0].cameras.map((camera: { name: string }) => camera.name)).toEqual(['main']);

    const set = changed(await viewsCall('views.camera', { camera: 'close', orbit: { preset: 'close' } }, at));
    expect(set.receipt.changed).toEqual([{ site: 'bench-a', camera: 'close', said: 'made' }]);
    expect(set.problems).toEqual([]);
    expect((await camerasOf(at)).map((camera) => camera.name)).toEqual(['main', 'close']);

    // A view that is not there, a camera that is not there, and main that must stay.
    expect(await viewsCall('views.view', { view: 'nope' }, at)).toMatchObject({ ok: false, error: { message: expect.stringContaining('there is no view "nope"') } });
    expect(await viewsCall('views.view', { view: 'default', camera: 'nope' }, at)).toMatchObject({ ok: false, error: { message: expect.stringContaining('there is no camera "nope"') } });
    expect(await viewsCall('views.remove', { camera: 'main' }, at)).toMatchObject({ ok: false, error: { message: expect.stringContaining('main camera stays') } });

    // Nothing uses close: it may go. A cinematic shot becomes an orbit round its subject.
    expect(changed(await viewsCall('views.remove', { camera: 'close' }, at)).receipt.changed).toEqual([{ site: 'bench-a', camera: 'close', said: 'taken out' }]);
    expect((await camerasOf(at)).map((camera) => camera.name)).toEqual(['main']);
    const shot = changed(await viewsCall('views.camera', { camera: 'hero', shot: { shot: 'arc', subject: 'bus:A|0', arc: 180, framing: 'wide' } }, at));
    const hero = (await camerasOf(at)).find((camera) => camera.name === 'hero')!;
    expect(hero.shot).toEqual({ shot: 'arc', subject: 'bus:A|0', arc: 180, framing: 'wide' });
    expect(hero.orbit.points).toHaveLength(3);
    expect(hero.orbit.points[0]).toMatchObject({ azimuth: 30, elevation: 30, distance: 1.3, target: { robot: 'bus:A|0' } });
    expect(hero.orbit.points[2]).toMatchObject({ azimuth: 210, target: { robot: 'bus:A|0' } });
    expect(shot.problems).toEqual([]);
    expect(await viewsCall('views.camera', { camera: 'hero', shot: 'nope', orbit: 'still' }, at)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('a cinematic shot or an orbit, not both') },
    });
    expect(await viewsCall('views.camera', { camera: 'hero', shot: 'nope' }, at)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('the camera\'s shot could not be read') },
    });
  });

  // The bug it guards: a target naming no robot became the middle of the bench, and nothing said so.
  it('says where an orbit or a shot looks at a robot that is not on the bench, and sets it all the same', async () => {
    const at = world();
    const set = changed(await viewsCall('views.camera', { camera: 'close', orbit: { points: [{ azimuth: 0, elevation: 20, target: 'bus:A|0' }, { name: 'gone', azimuth: 90, elevation: 20, target: 'bus:Z|9' }] } }, at));
    expect(set.problems).toEqual(['point 2 (gone) looks at the middle of the bench: there is no robot "bus:Z|9" on site bench-a; its robots are SO-101 follower, SO-101 leader']);
    expect((await camerasOf(at)).map((camera) => camera.name)).toContain('close');
    // A target may name the robot with its site, as the scene does.
    expect(changed(await viewsCall('views.camera', { camera: 'close', orbit: { points: [{ azimuth: 0, elevation: 20, target: 'bench-a:bus:A|1' }] } }, at)).problems).toEqual([]);
    const shot = changed(await viewsCall('views.camera', { camera: 'hero', shot: { shot: 'arc', subject: 'bus:Q|1' } }, at));
    // One line for each of its points, every one of which looks at the subject.
    expect(shot.problems!.length).toBeGreaterThan(1);
    expect(shot.problems!.every((line: string) => line.includes('looks at the middle of the bench: there is no robot "bus:Q|1" on site bench-a'))).toBe(true);
    const orbit = changed(await viewsCall('views.camera', { orbit: { points: [{ azimuth: 0, elevation: 20, target: 'bus:Z|9' }] } }, at));
    expect(orbit.problems).toEqual([expect.stringContaining('point 1 looks at the middle of the bench: there is no robot "bus:Z|9"')]);
  });

  it('has a camera look at a robot by its label, and at a link of it by its name', async () => {
    // Catches a target that took a robot's key alone: "the Lamp's head" could not be said, and a label looked at the middle of the bench.
    const at = world();
    const targets = async (camera: string) => (await camerasOf(at)).find((one) => one.name === camera)!.orbit.points.map((point: { target?: unknown }) => point.target);
    const close = changed(await viewsCall('views.camera', { camera: 'close', orbit: { points: [{ azimuth: 0, elevation: 20, target: { robot: 'SO-101 follower', link: 'Wrist' } }, { azimuth: 90, elevation: 20, target: 'so-101 leader' }] } }, at));
    expect(close.problems).toEqual([]);
    // What the camera keeps is the robot's key, which the scene finds it by, and the link as the description writes it.
    expect(await targets('close')).toEqual([{ robot: 'bus:A|0', link: 'wrist' }, { robot: 'bus:A|1' }]);
    // The camera of the first view, named by naming none, takes the same, and a shot its subject.
    expect(changed(await viewsCall('views.camera', { orbit: { points: [{ azimuth: 0, elevation: 20, target: { robot: 'SO-101 follower', link: 'gripperframe' } }] } }, at)).problems).toEqual([]);
    expect(await targets('main')).toEqual([{ robot: 'bus:A|0', link: 'gripperframe' }]);
    expect(changed(await viewsCall('views.camera', { camera: 'hero', shot: { shot: 'arc', subject: 'SO-101 leader' } }, at)).problems).toEqual([]);
    expect([...new Set((await targets('hero')).map((target: unknown) => JSON.stringify(target)))]).toEqual(['{"robot":"bus:A|1"}']);
    // A link the robot has not, or of a robot the console has no description of: the camera looks at the robot, and it is said.
    const off = changed(await viewsCall('views.camera', { camera: 'close', orbit: { points: [{ azimuth: 0, elevation: 20, target: { robot: 'SO-101 follower', link: 'elbow' } }, { azimuth: 90, elevation: 20, target: { robot: 'SO-101 leader', link: 'wrist' } }] } }, at));
    expect(off.problems).toEqual([
      'point 1 looks at SO-101 follower as a whole: SO-101 follower\'s description has no link "elbow"; its links are base, wrist, gripperframe',
      'point 2 looks at SO-101 leader as a whole: the console has no description of SO-101 leader (bus:A|1), so it knows no link of it',
    ]);
    expect(await targets('close')).toEqual([{ robot: 'bus:A|0' }, { robot: 'bus:A|1' }]);
    // A link is a robot's: with no robot named it is no target.
    expect(changed(await viewsCall('views.camera', { orbit: { points: [{ azimuth: 0, elevation: 20, target: { link: 'wrist' } }] } }, at)).problems).toEqual(['point 1: target: "link" is a link of a robot, and no robot is named: "robot" is its label or its key']);
  });

  it('reports what a view has in frame, and refuses a view it does not show', async () => {
    const at = world();
    const seen = result(await viewsCall('views.visibility', { view: 'default', samples: 8 }, at));
    expect(seen).toMatchObject({ site: 'bench-a', view: 'default', samples: 8, objects: [], overall: 0 });
    expect(await viewsCall('views.visibility', { view: 'default', samples: 0 }, at)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"samples" is a whole number from 1 to 64') },
    });
    expect(await viewsCall('views.visibility', { view: 'nope' }, at)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('there is no view "nope"') },
    });
  });
});

describe('an agent saying what the bench is', () => {
  it('is told what is there, what each thing is taken to be, and where each fact came from', () => {
    const said = result(call('bench.describe', { detail: 'full' }));
    // The bench's own sentence first; after it, a line a robot of where its links are, or why the console cannot say.
    expect(said.words.split('\n')[0]).toBe('two arms, laid out by default');
    expect(said.robots.map((robot: { key: string; origins: { label: string; place: string } }) => [robot.key, robot.origins.label, robot.origins.place])).toEqual([
      ['bus:A|0', 'default', 'default'],
      ['bus:A|1', 'default', 'default'],
    ]);
    // Whether a change to it can be taken back is not said: any can, with console.restore.
    expect(said).not.toHaveProperty('canUndo');
    expect(said).not.toHaveProperty('canRedo');
  });

  it('says what a thing is and where it stands, a verb a call, and takes it back by restoring to the number before', () => {
    const at = world();
    // The answer is the change's receipt and nothing more: the bench as it stands is a read's.
    expect(result(call('bench.set', { thing: 'bus:A|0', label: 'the left arm' }, at))).toEqual({
      receipt: { change: 1, by: 'agent', atMs: expect.any(Number), doneAtMs: expect.any(Number), changed: [{ site: 'bench-a', said: 'the bench was said anew' }] },
      words: 'Change 1: bench-a: the bench was said anew.',
    });
    // The thing is named by the label it has now, as well as by its key.
    expect(changed(call('bench.place', { thing: 'the left arm', at: { x: -0.4, y: 0, z: 0 }, front: { x: 1, y: 0, z: 0 } }, at)).receipt.change).toBe(2);
    expect(benchOf(at).robots[0]).toMatchObject({
      key: 'bus:A|0',
      label: 'the left arm',
      place: { on: 'bench', link: null, at: { x: -0.4, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, front: { x: 1, y: 0, z: 0 } },
      origins: { label: 'config', place: 'config' },
    });
    const right = changed(call('bench.set', { thing: 'SO-101 leader', label: 'the right arm' }, at));
    expect(benchOf(at).robots[1].label).toBe('the right arm');
    // Taken back: the bench as it stood after the change before, in a change of its own that says whose it put back.
    const undone = changed(call('console.restore', { to: right.receipt.change - 1 }, at)).receipt;
    expect(undone).toMatchObject({ change: 4, changed: [{ site: 'bench-a', said: 'what is said of its bench is back as after change 2; altered since by change 3 (the agent)' }] });
    const back = benchOf(at);
    expect(back.robots[1].label).toBe('SO-101 leader');
    expect(back.robots[0].label).toBe('the left arm');
    // And the restore taken back, by the number before it.
    changed(call('console.restore', { to: undone.change - 1 }, at));
    expect(benchOf(at).robots[1].label).toBe('the right arm');
    // As found, nothing is said of the bench; and from there, there is nothing to put back.
    expect(changed(call('console.restore', { to: 0 }, at)).receipt.changed).toEqual([
      { site: 'bench-a', said: 'what is said of its bench is back as found; altered since by change 1 (the agent), change 2 (the agent), change 3 (the agent), change 4 (the agent) and change 5 (the agent)' },
    ]);
    expect(benchOf(at).robots.map((robot: { label: string; origins: { label: string } }) => [robot.label, robot.origins.label])).toEqual([
      ['SO-101 follower', 'default'],
      ['SO-101 leader', 'default'],
    ]);
    expect(result(call('console.restore', { to: 0 }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
  });

  it('names a robot and a station camera the one way: by the label the bench shows, or by its key', () => {
    // Catches a camera that took another operation than a robot, and a key where a person says a name: "put Camera 1 on the left arm's wrist" was two keys looked up first.
    const at = world();
    // The fake bench tells of no links, so they are read from what was said of it.
    const links = () => (at.site()!.bench() as unknown as { said(): BenchConfig }).said().links;
    changed(call('bench.set', { thing: 'SO-101 follower', label: 'the left arm' }, at));
    expect(benchOf(at).robots[0]).toMatchObject({ key: 'bus:A|0', label: 'the left arm' });
    // The camera by its label, on a robot by the label it has now, on a link written as a person would.
    changed(call('bench.place', { thing: 'camera 1', on: 'the left arm', link: 'Wrist' }, at));
    expect(benchOf(at).cameras[0]).toMatchObject({ key: 'camera:1', place: { on: 'bus:A|0', link: 'wrist' } });
    changed(call('bench.link', { from: 'SO-101 leader', to: 'the left arm' }, at));
    expect(links()).toEqual([{ from: 'bus:A|1', to: 'bus:A|0' }]);
    // Said again, it is as it was: nothing changed, and no change is made.
    expect(result(call('bench.link', { from: 'bus:A|1', to: 'bus:A|0' }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    // A name that is not there is refused with what there is.
    expect(call('bench.set', { thing: 'the middle arm', label: 'x' }, at)).toEqual({
      ok: false,
      error: { message: '"thing": there is no robot or station camera "the middle arm" on site bench-a; its robots are the left arm, SO-101 leader, and its station cameras Camera 1' },
    });
    expect(call('bench.remove', { thing: 'Camera 9' }, at)).toEqual({
      ok: false,
      error: { message: '"thing": there is no robot or station camera "Camera 9" on site bench-a; its robots are the left arm, SO-101 leader, and its station cameras Camera 1' },
    });
    expect(call('bench.unlink', { from: 'the middle arm', to: 'the left arm' }, at)).toEqual({
      ok: false,
      error: { message: '"from": there is no robot "the middle arm" on site bench-a; its robots are the left arm, SO-101 leader' },
    });
    expect(call('bench.place', { thing: 'Camera 1', on: 'the middle arm' }, at)).toEqual({
      ok: false,
      error: { message: '"on": there is no robot "the middle arm" on site bench-a; its robots are the left arm, SO-101 leader; "on" is "bench", or a robot by its label or its key' },
    });
    expect(links()).toEqual([{ from: 'bus:A|1', to: 'bus:A|0' }]);
    changed(call('bench.unlink', { from: 'SO-101 leader', to: 'the left arm' }, at));
    expect(links()).toEqual([]);
    // A key is taken as it is written, on the bench or not: a thing may be said of before its station shows it.
    changed(call('bench.set', { thing: 'bus:Z|9', label: 'not here yet' }, at));
    changed(call('bench.place', { thing: 'camera:9', on: 'bus:Z|9' }, at));
  });

  it('is told where each camera is and which links of a robot it may be on, says it, and is refused a link the robot has not', () => {
    const at = world();
    const said = result(call('bench.describe', { detail: 'full' }, at));
    expect(said.robots.map((robot: { key: string; links: string[] }) => [robot.key, robot.links])).toEqual([
      ['bus:A|0', ['base', 'wrist', 'gripperframe']],
      // The console has no description of the other arm: it cannot say what links it has.
      ['bus:A|1', []],
    ]);
    expect(said.cameras).toEqual([expect.objectContaining({ key: 'camera:1', label: 'Camera 1', place: null, origins: { label: 'default', place: 'default', materials: 'default' } })]);
    // A link the robot has not: refused, with the ones it has, and nothing changed.
    expect(call('bench.place', { thing: 'camera:1', on: 'bus:A|0', link: 'wristy' }, at)).toEqual({
      ok: false,
      error: { message: '"link": SO-101 follower\'s description has no link "wristy"; its links are base, wrist, gripperframe' },
    });
    // A link is one of the robot's the camera is on: on the bench, there is none.
    expect(call('bench.place', { thing: 'camera:1', link: 'wrist' }, at)).toEqual({ ok: false, error: { message: '"link" names a link of the robot the thing is on: say that robot as "on"' } });
    expect(call('bench.place', { thing: 'camera:1', on: 'bench', link: 'wrist' }, at).ok).toBe(false);
    const onWrist = { on: 'bus:A|0', link: 'gripperframe', up: { x: 0, y: 0, z: 1 }, front: { x: 0, y: -1, z: 0 } };
    changed(call('bench.set', { thing: 'camera:1', label: 'Wrist' }, at));
    changed(call('bench.place', { thing: 'Wrist', ...onWrist }, at));
    expect(benchOf(at).cameras[0]).toMatchObject({ label: 'Wrist', place: { ...onWrist, at: { x: 0, y: 0, z: 0 } }, origins: { label: 'config', place: 'config' } });
    // Which way it looks is said beside where it is, and why not where the arm it is on stands nowhere the console can say.
    expect(benchOf(at).cameras[0].faces).toEqual({ why: "the console has not read SO-101 follower's description yet" });
    expect(result(call('bench.describe', {}, at)).words).toContain(
      "  Wrist: video; on SO-101 follower's link gripperframe at x 0.000 m, y 0.000 m, z 0.000 m, its top along the link's +z, facing along the link's -y; which way it looks on the bench is not known: the console has not read SO-101 follower's description yet",
    );
    // A read of the arm says the camera on it; one on the bench, the bench's words alone, where its place does not say them already.
    expect(result(call('bench.describe', { robot: 'SO-101 follower' }, at)).words).toContain("  Wrist: video; on SO-101 follower's link gripperframe");
    changed(call('bench.place', { thing: 'Wrist', on: 'bench', at: { x: 0, y: 0.5, z: 0.5 }, front: { x: 0, y: -0.6, z: -0.8 } }, at));
    expect(result(call('bench.describe', {}, at)).words).toContain('facing (0.00, -0.60, -0.80); it looks away from the operator and down\n');
    expect(benchOf(at).cameras[0].faces).toEqual({ bench: { x: 0, y: -0.6, z: -0.8 }, said: 'away from the operator and down', robot: null });
    changed(call('bench.place', { thing: 'Wrist', ...onWrist }, at));
    // The ways a place was said before are no arguments of the verb: it is told the ones it takes.
    expect(call('bench.place', { thing: 'camera:1', mountedOn: 'bus:A|0', mount: { link: 'wrist' } }, at)).toEqual({
      ok: false,
      error: { message: '"bench.place" takes "thing", "on", "link", "at", "up", "front"; not "mountedOn", "mount"' },
    });
    expect(call('bench.place', { thing: 'bus:A|0', place: { at: { x: 0, y: 0, z: 0 } } }, at).ok).toBe(false);
    // A place is said whole: one said again leaves out what the last one said.
    const stood = changed(call('bench.place', { thing: 'camera:1', at: { x: 1.1, y: 0.5, z: 0.7 }, front: { x: -1, y: -0.5, z: -0.6 } }, at)).receipt;
    expect(benchOf(at).cameras[0].place).toMatchObject({ on: 'bench', link: null, at: { x: 1.1, y: 0.5, z: 0.7 } });
    // Back as before it was stood on the bench: on the arm's link again.
    changed(call('console.restore', { to: stood.change - 1 }, at));
    expect(benchOf(at).cameras[0]).toMatchObject({ place: { on: 'bus:A|0', link: 'gripperframe' } });
    // A call that names the thing alone takes its place back: a camera nothing places is nowhere, and a robot stands where the console puts it.
    changed(call('bench.place', { thing: 'camera:1' }, at));
    expect(benchOf(at).cameras[0]).toMatchObject({ place: null, origins: { place: 'default' } });
    expect(result(call('bench.place', { thing: 'camera:1' }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    // What a place cannot be is the bench's to say, and nothing of it is made.
    expect(call('bench.place', { thing: 'bus:A|0', on: 'SO-101 follower' }, at)).toEqual({ ok: false, error: { message: 'nothing on the bench was changed', problems: ['a robot cannot be on itself'] } });
    expect(call('bench.place', { thing: 'bus:A|0', at: { x: 1 } }, at)).toEqual({
      ok: false,
      error: { message: 'nothing on the bench was changed', problems: [expect.stringContaining('"at" is { "x", "y", "z" } in metres from the origin of what the thing is on')] },
    });
    expect(benchOf(at).robots[0].origins.place).toBe('default');
  });

  it('says what a robot is, hides a thing, and takes back what was said of one thing or of the whole bench', () => {
    const at = world();
    // The fake bench describes its robots as the station has them, so what was said is read as it is kept.
    const said = () => (at.site()!.bench() as unknown as { said(): BenchConfig }).said();
    changed(call('bench.set', { thing: 'SO-101 leader', model: 'lamp', role: 'standalone', hidden: true, jointMotors: [3, 1, 2] }, at));
    expect(said().things).toEqual({ 'bus:A|1': { model: 'lamp', role: 'standalone', hidden: true, jointMotors: [3, 1, 2] } });
    // What a call does not name stays as it was said.
    changed(call('bench.set', { thing: 'SO-101 leader', hidden: false }, at));
    expect(said().things['bus:A|1']).toEqual({ model: 'lamp', role: 'standalone', hidden: false, jointMotors: [3, 1, 2] });
    changed(call('bench.set', { thing: 'Camera 1', label: 'Top', hidden: true }, at));
    expect(said().cameras).toEqual({ 'camera:1': { label: 'Top', hidden: true } });
    // Everything said of one thing is taken back at once, and the rest stays.
    changed(call('bench.remove', { thing: 'Top' }, at));
    expect(said().cameras).toEqual({});
    expect(said().things['bus:A|1']).toBeDefined();
    expect(result(call('bench.remove', { thing: 'Camera 1' }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    // And of the whole bench, its links among it.
    changed(call('bench.link', { from: 'SO-101 leader', to: 'SO-101 follower' }, at));
    changed(call('bench.reset', null, at));
    expect(said()).toEqual(EMPTY_BENCH);
    expect(result(call('bench.reset', {}, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
  });

  it('paints a part a call: the robot\'s own or one link\'s, its material said whole by its fields, and takes it back', () => {
    // Catches a part said that wiped the others: materials were said whole for the robot with all its links, so one link painted meant saying every link again.
    const at = world();
    const arm = () => benchOf(at).robots[0];
    // A part's colour alone is kept as a colour on its own; with any other field it is kept as its fields.
    changed(call('bench.paint', { thing: 'SO-101 follower', part: 'body', baseColor: '#F26B1D' }, at));
    changed(call('bench.paint', { thing: 'SO-101 follower', part: 'servos', baseColor: '#1b1b1b', metallic: 0.6 }, at));
    expect(arm()).toMatchObject({ materials: { body: '#f26b1d', servos: { baseColor: '#1b1b1b', metallic: 0.6 } }, origins: { materials: 'config' } });
    // One link's part, the link named as a person writes it: the robot's own stay.
    changed(call('bench.paint', { thing: 'SO-101 follower', link: 'Wrist', part: 'body', emissive: '#00ffcc' }, at));
    expect(arm().materials).toEqual({ body: '#f26b1d', servos: { baseColor: '#1b1b1b', metallic: 0.6 }, links: { wrist: { body: { emissive: '#00ffcc' } } } });
    // A part said again is said whole: the metal its servos were is not kept, and every other part is.
    changed(call('bench.paint', { thing: 'SO-101 follower', part: 'servos', roughness: 0.3 }, at));
    expect(arm().materials).toEqual({ body: '#f26b1d', servos: { roughness: 0.3 }, links: { wrist: { body: { emissive: '#00ffcc' } } } });
    // What bench.describe gives of a part goes back field by field: the fields are named alike, and a colour on its own is its "baseColor".
    const read = arm().materials!.servos as Record<string, unknown>;
    changed(call('bench.paint', { thing: 'SO-101 follower', link: 'wrist', part: 'servos', ...read }, at));
    changed(call('bench.paint', { thing: 'SO-101 follower', part: 'plate', baseColor: arm().materials!.body }, at));
    expect(arm().materials).toEqual({ body: '#f26b1d', servos: { roughness: 0.3 }, plate: '#f26b1d', links: { wrist: { body: { emissive: '#00ffcc' }, servos: { roughness: 0.3 } } } });
    // With no field said the part is taken back, and only it: a link's to the robot's, the robot's to the theme's.
    changed(call('bench.paint', { thing: 'SO-101 follower', link: 'wrist', part: 'body' }, at));
    expect(arm().materials).toEqual({ body: '#f26b1d', servos: { roughness: 0.3 }, plate: '#f26b1d', links: { wrist: { servos: { roughness: 0.3 } } } });
    changed(call('bench.paint', { thing: 'SO-101 follower', link: 'wrist', part: 'servos' }, at));
    changed(call('bench.paint', { thing: 'SO-101 follower', part: 'servos' }, at));
    changed(call('bench.paint', { thing: 'SO-101 follower', part: 'plate' }, at));
    expect(arm().materials).toEqual({ body: '#f26b1d' });
    changed(call('bench.paint', { thing: 'SO-101 follower', part: 'body' }, at));
    expect(arm()).toMatchObject({ materials: {}, origins: { materials: 'default' } });
    // A part taken back that was not said of changes nothing, and says so.
    expect(result(call('bench.paint', { thing: 'SO-101 follower', part: 'body' }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    // A field written as null is not said.
    expect(result(call('bench.paint', { thing: 'SO-101 follower', part: 'servos', baseColor: null, metallic: null }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    // A station camera is painted the same way, and has the one part.
    changed(call('bench.paint', { thing: 'Camera 1', part: 'body', baseColor: 'warn', roughness: 0.2 }, at));
    expect(benchOf(at).cameras[0].materials).toEqual({ body: { baseColor: 'warn', roughness: 0.2 } });
    expect(call('bench.paint', { thing: 'Camera 1', part: 'servos', baseColor: '#000000' }, at)).toEqual({
      ok: false,
      error: { message: '"part" is the one part the call paints, and "servos" is none: Camera 1 is a station camera, which has "body" and no other part: it is drawn flat, in its colour' },
    });
    expect(call('bench.paint', { thing: 'Camera 1', link: 'wrist', part: 'body', baseColor: 'ink' }, at)).toEqual({ ok: false, error: { message: 'Camera 1 is a station camera, which has no links: "link" names one of a robot\'s' } });
    // A link is a name: a number names none, of a robot the console has a description of or not.
    expect(call('bench.paint', { thing: 'SO-101 follower', link: 2, part: 'body', baseColor: 'ink' }, at)).toEqual({ ok: false, error: { message: '"link" is the name of one of the robot\'s links, as bench.describe lists them' } });
    expect(call('bench.paint', { thing: 'SO-101 leader', link: ' ', part: 'body', baseColor: 'ink' }, at)).toEqual({ ok: false, error: { message: '"link" is the name of one of the robot\'s links, as bench.describe lists them' } });
    // The part is one, and one the thing has: a robot's three, a link's two.
    expect(call('bench.paint', { thing: 'SO-101 follower', baseColor: 'ink' }, at)).toEqual({ ok: false, error: { message: '"part" is the one part the call paints: a robot has "body", "servos", "plate"' } });
    expect(call('bench.paint', { thing: 'SO-101 follower', part: 'wheels', baseColor: 'ink' }, at)).toEqual({ ok: false, error: { message: '"part" is the one part the call paints, and "wheels" is none: a robot has "body", "servos", "plate"' } });
    expect(call('bench.paint', { thing: 'SO-101 follower', part: ['body', 'servos'], baseColor: 'ink' }, at)).toEqual({
      ok: false,
      error: { message: '"part" is the one part the call paints, and ["body","servos"] is none: a robot has "body", "servos", "plate"' },
    });
    expect(call('bench.paint', { thing: 'SO-101 follower', link: 'wrist', part: 'plate', baseColor: 'ink' }, at)).toEqual({
      ok: false,
      error: { message: '"part" is the one part the call paints, and "plate" is none: a link has "body", "servos": the plate is the robot\'s, under its base' },
    });
    // A robot has the links its description names; the arm the console has no description of may name any.
    expect(call('bench.paint', { thing: 'SO-101 follower', link: 'claw', part: 'body', baseColor: 'ink' }, at)).toEqual({
      ok: false,
      error: { message: '"link": SO-101 follower\'s description has no link "claw"; its links are base, wrist, gripperframe' },
    });
    changed(call('bench.paint', { thing: 'SO-101 leader', link: 'claw', part: 'body', baseColor: '#ffffff' }, at));
    // A field that is no colour or no fraction is refused by its own name, with every one that is wrong, and nothing of the call is made.
    expect(call('bench.paint', { thing: 'SO-101 follower', part: 'body', baseColor: 'orange', metallic: 2, roughness: 0.5 }, at)).toEqual({
      ok: false,
      error: { message: expect.stringMatching(/^"baseColor" is its colour, as a colour: "#rrggbb", or one of the theme's colours by name .*; "metallic" is a number from 0 to 1: how much of a metal it is: 0 plastic, 1 bare metal$/) },
    });
    expect(arm().materials).toEqual({});
    // A material is no argument: not as a map of the parts, not as a part with its material inside, and its colour has the one name.
    const takes = '"bench.paint" takes "thing", "link", "part", "baseColor", "metallic", "roughness", "emissive", "opacity"';
    expect(call('bench.paint', { thing: 'SO-101 follower', materials: { body: 'ink' } }, at)).toEqual({ ok: false, error: { message: `${takes}; not "materials"` } });
    expect(call('bench.paint', { thing: 'SO-101 follower', body: '#f26b1d', servos: { baseColor: '#1b1b1b' } }, at)).toEqual({
      ok: false,
      error: { message: `${takes}; not "body", "servos": a part is named as "part", one a call, and its material by the fields beside it` },
    });
    expect(call('bench.paint', { thing: 'SO-101 follower', part: 'body', colour: '#f26b1d' }, at)).toEqual({ ok: false, error: { message: `${takes}; not "colour": a part's colour is its "baseColor"` } });
    expect(arm().materials).toEqual({});
  });

  it('is told what each thing is made of and which parts it may say, and what of it the bench as drawn does not show', () => {
    // Catches an agent that sets metal on an arm the bench draws toon: it sees nothing change, and is not told why.
    const bench = fakeBench('toon');
    const told = bench.describe();
    expect(told.robots[0]).toMatchObject({ materials: {}, parts: ['body', 'servos', 'plate'], origins: { materials: 'default' } });
    expect(told.cameras[0]).toMatchObject({ materials: {}, parts: ['body'] });
    expect(
      bench.apply([
        { op: 'set', key: 'bus:A|0', change: { materials: { body: '#f26b1d', servos: { baseColor: '#1b1b1b', metallic: 0.6 }, links: { wrist: { body: { emissive: '#00ffcc' } } } } } },
        { op: 'setCamera', key: 'camera:1', change: { materials: { body: { baseColor: 'warn', roughness: 0.2 } } } },
      ]),
    ).toEqual({ problems: [], changed: true });
    const painted = bench.describe();
    expect(painted.robots[0]).toMatchObject({ materials: { body: '#f26b1d' }, origins: { materials: 'config' } });
    expect(painted.notes.filter((note) => note.level === 'info').map((note) => note.text)).toEqual([
      "SO-101 follower's materials say metallic, emissive, which is not shown: the bench is drawn toon",
      "Camera 1's materials say roughness, which is not shown: a camera is drawn flat, in its colour",
    ]);
    expect(painted.words).toContain("\n\nNot shown:\n- SO-101 follower's materials say metallic, emissive");
    // A link the arm has not is refused; the arm the console has no description of may name any.
    expect(bench.apply([{ op: 'set', key: 'bus:A|0', change: { materials: { links: { claw: { body: '#ffffff' } } } } }]).problems).toEqual([
      'operation 1: materials.links names "claw", which bus:A|0\'s description has not; its links are base, wrist, gripperframe',
    ]);
    expect(bench.apply([{ op: 'set', key: 'bus:A|1', change: { materials: { links: { claw: { body: '#ffffff' } } } } }]).problems).toEqual([]);
  });

  it('is refused what a verb cannot make of what it was told, and a list of operations, and told why', () => {
    const at = world();
    expect(call('bench.set', { thing: 'bus:A|0', model: 'spaceship' }, at)).toEqual({
      ok: false,
      error: { message: 'nothing on the bench was changed', problems: ['"spaceship" is not a robot the console knows'] },
    });
    expect(call('bench.set', { thing: 'bus:A|0' }, at)).toEqual({
      ok: false,
      error: { message: '"bench.set" says what a thing is: name its "label" or "hidden", or for a robot its "model", "role" or "jointMotors"' },
    });
    expect(call('bench.set', { thing: 'Camera 1', role: 'leader', model: 'lamp' }, at)).toEqual({
      ok: false,
      error: { message: '"model", "role" are said of a robot; Camera 1 is a station camera, of which "label" and "hidden" are said' },
    });
    expect(call('bench.set', null, at)).toEqual({
      ok: false,
      error: { message: '"thing": undefined is no thing on the bench: a thing on the bench is a robot or a station camera, by its label on the screen ("Lamp", "Camera 1") or its key ("bus:…", "dogzilla:…", "camera:…")' },
    });
    // One robot does not drive itself, whichever way it is named.
    expect(call('bench.link', { from: 'bus:A|0', to: 'SO-101 follower' }, at)).toEqual({ ok: false, error: { message: 'a link goes from one robot to another: "from" and "to" both name bus:A|0' } });
    // Operations as data are no arguments of a verb, in a list or alone; nor is the site, which travels beside them.
    expect(call('bench.set', { operations: [{ op: 'set', key: 'bus:A|0', change: { label: 'x' } }] }, at)).toEqual({
      ok: false,
      error: { message: '"bench.set" takes "thing", "label", "hidden", "model", "role", "jointMotors"; not "operations"' },
    });
    expect(call('bench.remove', { op: 'remove', key: 'bus:A|0' }, at).ok).toBe(false);
    expect(call('bench.remove', { thing: 'bus:A|0', site: 'bench-a' }, at)).toEqual({
      ok: false,
      error: { message: '"bench.remove" takes "thing"; not "site": the site travels beside the parameters, not among them' },
    });
    // Nor is the moment its change is to be made at.
    expect(call('bench.reset', { atMs: T0 + 5000 }, at)).toEqual({
      ok: false,
      error: { message: '"bench.reset" takes nothing; not "atMs": the moment a change is made at ("atMs") travels beside the parameters, not among them' },
    });
    expect(call('bench.reset', { thing: 'bus:A|0' }, at)).toEqual({ ok: false, error: { message: '"bench.reset" takes nothing; not "thing"' } });
    expect(call('bench.reset', 'everything', at)).toEqual({ ok: false, error: { message: '"bench.reset" takes nothing' } });
    // Nothing was changed, so no change was made: there is none to go back from.
    expect(at.changes().latest).toBe(0);
  });

  it('refuses the methods that took operations as data, and the second way to set an orbit, with the verbs in their place', () => {
    // Catches an agent written for the old tools left with "there is no method": it is told what to call.
    const at = world();
    expect(call('layout.apply', { op: 'remove', kind: 'signals' }, at)).toEqual({
      ok: false,
      error: {
        message:
          'there is no method "layout.apply" any more: the tree is changed a verb a call, with layout.place, layout.move, layout.swap, layout.remove, layout.resize, layout.options and layout.replace, and whole with layout.set',
      },
    });
    expect(call('bench.apply', { operations: [{ op: 'reset' }] }, at)).toEqual({
      ok: false,
      error: { message: 'there is no method "bench.apply" any more: a bench is changed a verb a call, with bench.place, bench.set, bench.paint, bench.remove, bench.link, bench.unlink and bench.reset' },
    });
    expect(call('bench.orbit', { preset: 'overview' }, at)).toEqual({
      ok: false,
      error: { message: 'there is no method "bench.orbit" any more: a camera is given its orbit with views.camera, which takes the camera of the site\'s first bench view where it names none' },
    });
    // An MCP client is told in its own names, where a tool is a method with its dot as an underscore.
    expect(goneSaid('layout.apply', true)).toBe(
      'there is no tool "layout_apply" any more: the tree is changed a verb a call, with layout_place, layout_move, layout_swap, layout_remove, layout_resize, layout_options and layout_replace, and whole with layout_set',
    );
    expect(goneSaid('bench.orbit', true)).toContain('with views_camera, which');
    expect(goneSaid('layout.set')).toBeNull();
    expect(goneSaid('toString')).toBeNull();
    // None of them is told of among the methods, and nothing was changed.
    expect(METHOD_NAMES.filter((name) => goneSaid(name) !== null)).toEqual([]);
    expect(at.changes().latest).toBe(0);
  });

  it('takes as a model every robot the console knows, and the two names for a bus that is none of them', () => {
    // The names are said twice in words for an agent (the method's, and the tool's schema): this is what keeps them the console's own.
    expect([...MODEL_NAMES]).toEqual([...Object.keys(MODELS), 'unknown', 'none']);
    const said = result(call('agent.describe')).find((entry: { method: string }) => entry.method === 'bench.set').params;
    for (const model of MODEL_NAMES) {
      expect(said).toContain(`"${model}"`);
    }
  });
});

describe('several sites', () => {
  // A second station with the same keys as the first: a robot's and a camera's key is unique within its site only.
  const lab: StationForAgent = {
    ...station,
    endpoint: 'bench-b.lan:8889',
    robots: [{ key: 'bus:A|0', label: 'ElRobot follower', model: 'elrobot', role: 'follower', place: placeOf({}), hidden: false }],
  };
  /** The world with two sites, each with a bench of its own; `other` is the second one's. */
  function two() {
    const base = world();
    const benchA = base.site()!;
    // The other site's fakes note their changes in the one log, as its own.
    const note: Note = (made, how) => void base.changes().record({ ...made, site: 'bench-b' }, how);
    const otherBench = fakeBench(null, note);
    base.alsoBench('bench-b', otherBench);
    const otherViews = fakeViews(note, 'bench-b');
    const other: SiteWorld = { id: 'bench-b', label: 'bench-b.lan', station: () => lab, bench: () => otherBench, servos: fakeServos, views: () => otherViews, signals: fakeSignals };
    return {
      ...base,
      sites: () => [benchA, other],
      site: (id?: string) => (id === undefined || id === benchA.id ? benchA : id === other.id ? other : null),
      panels: () => panelsFor(base.tree() ?? base.layout().defaultTree(), [benchA, other]),
      other,
    };
  }

  it('are all told of in console.describe, each by its id, and a call that names no site is the first site', () => {
    const said = result(call('console.describe', { detail: 'full' }, two()));
    expect(said.sites.map((site: { id: string; label: string; endpoint: string }) => [site.id, site.label, site.endpoint])).toEqual([
      ['bench-a', 'bench-a.lan', 'bench-a.lan:8889'],
      ['bench-b', 'bench-b.lan', 'bench-b.lan:8889'],
    ]);
    // The same key in both, each with what its own site says of it.
    expect(said.sites.map((site: { robots: { key: string; label: string }[] }) => site.robots.map((robot) => [robot.key, robot.label]))).toEqual([
      [
        ['bus:A|0', 'SO-101 follower'],
        ['bus:A|1', 'SO-101 leader'],
      ],
      [['bus:A|0', 'ElRobot follower']],
    ]);
    expect(result(call('bench.describe', { detail: 'full' }, two())).site).toBe('bench-a');
    expect(result(call('bench.describe', { detail: 'full' }, two(), 'bench-b')).site).toBe('bench-b');
  });

  it('are worked one at a time by the calls about a bench: the one named, or else the first', () => {
    const at = two();
    const named = changed(call('bench.set', { thing: 'bus:A|0', label: 'the arm by the window' }, at, 'bench-b')).receipt;
    expect(benchOf(at, 'bench-b')).toMatchObject({ site: 'bench-b', robots: [{ label: 'the arm by the window' }, {}] });
    // The first site's bench is as it was.
    expect(benchOf(at).robots[0].label).toBe('SO-101 follower');
    // Taken back, it is that site's bench that is put back, and it is said by its id: nothing of the first site's was altered.
    const undone = changed(call('console.restore', { to: named.change - 1 }, at)).receipt;
    expect(undone.changed).toEqual([{ site: 'bench-b', said: 'what is said of its bench is back as found; altered since by change 1 (the agent)' }]);
    expect(benchOf(at, 'bench-b').robots[0].label).not.toBe('the arm by the window');
    changed(call('console.restore', { to: undone.change - 1 }, at));
    expect(benchOf(at, 'bench-b').robots[0].label).toBe('the arm by the window');
    // Naming none is the first site's, and the other's is left as it is.
    const first = changed(call('bench.set', { thing: 'bus:A|1', label: 'the leader' }, at)).receipt;
    expect(first.changed.map((one) => one.site)).toEqual(['bench-a']);
    expect(benchOf(at).robots[1].label).toBe('the leader');
    expect(benchOf(at, 'bench-b').robots[0].label).toBe('the arm by the window');
  });

  it('refuse a site the console does not show, in words that say which it does', () => {
    expect(call('bench.describe', { detail: 'full' }, two(), 'field')).toEqual({ ok: false, error: { message: 'there is no site "field"; the console shows several: bench-a, bench-b' } });
    expect(call('bench.set', { thing: 'bus:A|0', label: 'the arm' }, world(), 'lab')).toEqual({ ok: false, error: { message: 'there is no site "lab"; the console shows one: bench-a' } });
    // A console with no site connected.
    const none = world();
    expect(call('bench.describe', { detail: 'full' }, { ...none, sites: () => [], site: () => null })).toEqual({ ok: false, error: { message: 'there is no site connected; the console shows no site' } });
  });

  it('place a component in a site by its id, resolve its key in that site, and refuse a site that is not shown', () => {
    const at = two();
    // Each site's own bench, timeline and robot, the same robot key in both.
    const tree = { row: [
      { column: [{ kind: 'bench', site: 'bench-a' }, { kind: 'robot', key: 'bus:A|1', site: 'bench-a' }, { kind: 'timeline', site: 'bench-a' }] },
      { column: [{ kind: 'bench', site: 'bench-b' }, { kind: 'robot', key: 'bus:A|0', site: 'bench-b' }, { kind: 'timeline', site: 'bench-b' }] },
    ] };
    changed(call('layout.set', tree, at));
    expect(layoutOf(at).tree).toEqual(tree);
    // A key the site does not have is refused, though another site has it.
    const missing = call('layout.set', { row: [{ kind: 'bench', site: 'bench-b' }, { kind: 'robot', key: 'bus:A|1', site: 'bench-b' }] }, at);
    expect(missing.ok === false && missing.error.problems).toEqual(['the station has no robot bus:A|1']);
    // A site left out is the first site's, so its key is looked up there.
    const unnamed = call('layout.set', { row: [{ kind: 'robot', key: 'bus:A|1' }] }, at);
    expect(unnamed.ok).toBe(true);
    const wrongSite = call('layout.set', { row: [{ kind: 'robot', key: 'bus:A|1', site: 'bench-b' }] }, at);
    expect(wrongSite.ok === false && wrongSite.error.problems).toEqual(['the station has no robot bus:A|1']);
    // A site the console does not show.
    const nowhere = call('layout.set', { row: [{ kind: 'bench', site: 'field' }] }, at);
    expect(nowhere.ok === false && nowhere.error.problems).toEqual(['there is no site "field"; the console shows several: bench-a, bench-b']);
    // The same component twice in one site is refused; once in each site is not.
    const twice = call('layout.set', { row: [{ kind: 'bench', site: 'bench-a' }, { kind: 'bench', site: 'bench-a' }] }, at);
    expect(twice.ok === false && twice.error.problems).toEqual(['[bench-a] bench is named twice; the first of them is the one shown']);
  });

  it('are changed where a verb names their site, and a site left out is the first site', async () => {
    const at = two();
    const set = changed(call('layout.set', { row: [{ kind: 'bench', site: 'bench-a' }, { kind: 'bench', site: 'bench-b' }] }, at));
    expect(set.warnings).toBeUndefined();
    // A verb that names no site is of the first site's panel.
    changed(call('layout.options', { panel: 'bench', options: { orbit: { points: ['front'] } } }, at));
    expect(layoutOf(at).tree).toMatchObject({ row: [{ kind: 'bench', site: 'bench-a', options: { orbit: { points: ['front'] } } }, { kind: 'bench', site: 'bench-b' }] });
    changed(call('layout.options', { panel: 'bench', options: { orbit: { points: ['overhead'] } } }, at, 'bench-b'));
    expect(layoutOf(at).tree).toMatchObject({ row: [{ kind: 'bench', site: 'bench-a', options: { orbit: { points: ['front'] } } }, { kind: 'bench', site: 'bench-b', options: { orbit: { points: ['overhead'] } } }] });
    // The second site's camera goes round its own bench when asked, and the receipt says whose it was.
    const orbit = changed(await viewsCall('views.camera', { orbit: { points: ['behind'] } }, at, 'bench-b'));
    expect(orbit.receipt.changed).toEqual([{ site: 'bench-b', view: 'default', camera: 'main', said: 'looks through main' }]);
    expect(at.site('bench-b')!.views().cameras().find((entry) => entry.name === 'main')!.orbit).toMatchObject({ points: [{ name: 'behind' }] });
    // A panel of a site there is none of is refused with the sites there are.
    expect(call('layout.resize', { panel: 'bench', weight: 2 }, at, 'field')).toEqual({ ok: false, error: { message: '"panel": there is no site "field"; the console shows several: bench-a, bench-b' } });
  });

  it('name a second panel of another site by its own site, which is the call\'s where none is said', () => {
    const at = two();
    const sites = () => (layoutOf(at).tree.row as { kind: string; site?: string }[]).map((one) => `${one.kind} of ${one.site}`);
    changed(call('layout.set', { row: [{ kind: 'bench', site: 'bench-a' }, { kind: 'bench', site: 'bench-b' }] }, at));
    // Both named "bench": the second is another panel only by its site.
    expect(call('layout.swap', { panel: 'bench', with: 'bench' }, at)).toEqual({ ok: false, error: { message: 'a panel changes places with another: "panel" and "with" both name bench' } });
    changed(call('layout.swap', { panel: 'bench', with: 'bench', withSite: 'bench-b' }, at));
    expect(sites()).toEqual(['bench of bench-b', 'bench of bench-a']);
    // A component brought is of the call's site, and goes beside a panel of the other by that panel's site.
    changed(call('layout.place', { kind: 'timeline', beside: 'bench', besideSite: 'bench-a', side: 'left' }, at, 'bench-b'));
    expect(sites()).toEqual(['bench of bench-b', 'timeline of bench-b', 'bench of bench-a']);
    // It is on the screen once to a site: the other site's may come too, and the same again may not.
    expect(call('layout.place', { kind: 'timeline', side: 'below' }, at, 'bench-b')).toEqual({ ok: false, error: { message: '[bench-b] timeline is on the screen already: layout.move moves it' } });
    changed(call('layout.move', { panel: 'timeline', beside: 'bench', besideSite: 'bench-a', side: 'right' }, at, 'bench-b'));
    expect(sites()).toEqual(['bench of bench-b', 'bench of bench-a', 'timeline of bench-b']);
    // A panel replaced by a component of another site, by that site's id; the key is found on that site.
    changed(call('layout.replace', { panel: 'timeline', withKind: 'robot', withKey: 'SO-101 leader', withSite: 'bench-a' }, at, 'bench-b'));
    expect(layoutOf(at).tree.row[2]).toEqual({ kind: 'robot', key: 'bus:A|1', site: 'bench-a' });
    // The site of a second panel goes with that panel, and is the id of a site.
    expect(call('layout.move', { panel: 'bench', besideSite: 'bench-b', side: 'left' }, at)).toEqual({ ok: false, error: { message: '"besideSite" is the site of the panel "beside" names, and goes with it' } });
    expect(call('layout.swap', { panel: 'bench', with: 'bench', withSite: 'field' }, at)).toEqual({ ok: false, error: { message: '"with": there is no site "field"; the console shows several: bench-a, bench-b' } });
    expect(call('layout.swap', { panel: 'bench', with: 'bench', withSite: 2 }, at)).toEqual({ ok: false, error: { message: '"withSite" is the id of a site, as console.describe gives it' } });
    expect(call('layout.move', { panel: 'bench', beside: 'timeline', besideSite: ['bench-b'], side: 'left' }, at)).toEqual({ ok: false, error: { message: '"besideSite" is the id of a site, as console.describe gives it' } });
    expect(call('layout.replace', { panel: 'bench', withKind: 'signals', withSite: 2 }, at)).toEqual({ ok: false, error: { message: '"withSite" is the id of a site, as console.describe gives it' } });
    expect(call('layout.replace', { panel: 'bench', withKind: 'signals', withSite: 'field' }, at)).toEqual({
      ok: false,
      error: { message: 'the tree was not changed: what the call names cannot be placed', problems: ['there is no site "field"; the console shows several: bench-a, bench-b'] },
    });
    // The site is no parameter of a verb: written among them on /rpc, it is said where it goes.
    expect(call('layout.remove', { panel: 'bench', site: 'bench-b' }, at)).toEqual({ ok: false, error: { message: '"layout.remove" takes "panel"; not "site": the site travels beside the parameters, not among them' } });
    // And what a verb is given is its fields by name, not a list and not a word.
    expect(call('layout.remove', ['bench'], at)).toEqual({ ok: false, error: { message: '"layout.remove" takes its arguments by name: "panel"' } });
    expect(call('layout.resize', 'bench', at)).toEqual({ ok: false, error: { message: '"layout.resize" takes its arguments by name: "panel", "weight", "min"' } });
    // A panel named in no site and found in another is said so.
    changed(call('layout.set', { row: [{ kind: 'bench', site: 'bench-a' }, { kind: 'timeline', site: 'bench-b' }] }, at));
    expect(call('layout.remove', { panel: 'timeline' }, at)).toEqual({
      ok: false,
      error: { message: '"panel": there is no panel "timeline" on site bench-a; its panels are bench; site bench-b has one called that: name the site, as "site"' },
    });
  });

  it('warn of a site the tree places nowhere, where the console shows several', () => {
    const at = two();
    // The first site's components need not name it.
    const firstOnly = changed(call('layout.set', { row: [{ kind: 'bench' }] }, at));
    expect(firstOnly.warnings).toEqual(['site "bench-b" is placed nowhere: its components are placed with {"site":"bench-b"}']);
    const secondOnly = changed(call('layout.set', { row: [{ kind: 'bench', site: 'bench-b' }] }, at));
    expect(secondOnly.warnings).toEqual(['site "bench-a" is placed nowhere: its components are placed with {"site":"bench-a"}']);
    const both = changed(call('layout.set', { row: [{ kind: 'bench' }, { kind: 'bench', site: 'bench-b' }] }, at));
    expect(both.warnings).toBeUndefined();
    // With one site there is nothing to warn of.
    expect(changed(call('layout.set', { row: [{ kind: 'bench' }] }, world())).warnings).toBeUndefined();
  });

  it('seek the sites to one moment of the console\'s clock, every site where none is named, and say each timeline after', () => {
    sought.length = 0;
    const both = world(['bench-b']);
    const said = changed(call('sites.seek', { toMs: 1_760_000_030_000 - 52 }, both));
    expect(sought).toEqual([{ seek: [1_760_000_030_000 - 52, ['bench-a', 'bench-b']], live: null }]);
    // One change of both sites' timelines; each timeline after is read with console.describe.
    expect(said.receipt.changed.map((one) => one.site)).toEqual(['bench-a', 'bench-b']);
    expect(result(call('console.describe', { detail: 'full' }, both)).sites[1].recording).toMatchObject({ follow: false, cursorMs: 1_760_000_030_000, clockOffsetMs: 52, extent: { startMs: 1_759_999_000_000, endMs: 1_760_000_060_000 } });
    expect(said).not.toHaveProperty('warnings');
    // Named sites: in the order named, once each; a site there is not is said beside the answer, and the rest are sought all the same.
    sought.length = 0;
    const at = world(['bench-b', 'field']);
    const named = changed(call('sites.seek', { toMs: 5, sites: ['bench-a', 'field', 'bench-a', 'nowhere', 4] }, at));
    expect(sought).toEqual([{ seek: [5, ['bench-a', 'field']], live: null }]);
    expect(named.receipt.changed.map((one) => one.site)).toEqual(['bench-a', 'field']);
    expect(named.warnings).toEqual([
      'there is no site "nowhere"; the console shows several: bench-a, bench-b, field',
      'there is no site 4; the console shows several: bench-a, bench-b, field',
      "field could not go there: its window runs from 1760000000000 to 1760000060000 on its station's clock, and its cursor stands at 1760000031000",
    ]);
    // What is wrong is said in words, and nothing is sought.
    sought.length = 0;
    expect(call('sites.seek', { toMs: 'soon' }, at)).toEqual({ ok: false, error: { message: '"toMs" is a moment on the console\'s clock, in milliseconds since the epoch' } });
    expect(call('sites.seek', { toMs: Number.POSITIVE_INFINITY }, at).ok).toBe(false);
    expect(call('sites.seek', { toMs: 5, sites: 'bench-a' }, at)).toEqual({ ok: false, error: { message: '"sites" is a list of the ids of sites' } });
    const empty = { ...at, sites: () => [], site: () => null };
    expect(call('sites.seek', { toMs: 5 }, empty)).toEqual({ ok: false, error: { message: 'there is no site to seek; the console shows no site' } });
    expect(sought).toEqual([]);
    // A site the console has not: nothing of it is sought, and only it is refused.
    expect(call('sites.seek', { toMs: 5, sites: ['nowhere'] }, at)).toEqual({ ok: false, error: { message: 'there is no site to seek; the console shows several: bench-a, bench-b, field' } });
    expect(sought).toEqual([]);
  });

  it('seek to a moment said as seconds ago, counted on the console\'s clock as the seek is made', () => {
    sought.length = 0;
    const at = { ...world(['bench-b']), changes: () => new ChangeLog(() => T0) };
    expect(call('sites.seek', { ago: 30 }, at).ok).toBe(true);
    expect(call('sites.seek', { ago: 0.25, sites: ['bench-b'] }, at).ok).toBe(true);
    expect(sought).toEqual([
      { seek: [T0 - 30_000, ['bench-a', 'bench-b']], live: null },
      { seek: [T0 - 250, ['bench-b']], live: null },
    ]);
    sought.length = 0;
    expect(call('sites.seek', { ago: -1 }, at)).toEqual({ ok: false, error: { message: '"ago" is how long before now the moment to show is, in seconds: 0 or more' } });
    expect(call('sites.seek', { ago: '30' }, at).ok).toBe(false);
    expect(sought).toEqual([]);
  });

  // The bug it guards: the moment to show was "atMs", which now says when a change is to be made. A call written by the old
  // habit must be told the two apart at once, not shown nothing or held for a moment long past.
  it('refuse a seek that says the moment to show as neither, as both, or as "atMs", telling it from when a change is made', () => {
    sought.length = 0;
    const at = world();
    const refused = {
      ok: false,
      error: {
        message:
          'sites.seek shows the moment said as "toMs", a moment on the console\'s clock in milliseconds since the epoch, or as "ago", seconds before now: exactly one of the two. "atMs" is not it: beside a call\'s parameters it says when a change is to be made',
      },
    };
    expect(call('sites.seek', null, at)).toEqual(refused);
    expect(call('sites.seek', {}, at)).toEqual(refused);
    expect(call('sites.seek', { sites: ['bench-a'] }, at)).toEqual(refused);
    expect(call('sites.seek', { toMs: 5, ago: 5 }, at)).toEqual(refused);
    expect(call('sites.seek', { atMs: 1_760_000_000_000 }, at)).toEqual(refused);
    expect(call('sites.seek', { atMs: 1_760_000_000_000, toMs: 5 }, at)).toEqual(refused);
    expect(sought).toEqual([]);
  });

  it('say where a site\'s cursor stands when its window could not reach the moment asked for', () => {
    const base = world();
    const benchA = base.site()!;
    // The lab's timeline stays where it is whatever is asked of the world, as a timeline does whose recording has not the stretch.
    const stuck: StationForAgent = { ...station, endpoint: 'bench-b.lan:8889', recording: { ...station.recording, follow: false, cursorMs: 1_760_000_050_000, window: { startMs: 1_760_000_050_000, endMs: 1_760_000_110_000 }, clockOffsetMs: 0 } };
    const heldViews = fakeViews();
    const held: SiteWorld = { id: 'bench-b', label: 'bench-b.lan', station: () => stuck, bench: () => fakeBench(), servos: fakeServos, views: () => heldViews, signals: fakeSignals };
    const at = { ...base, sites: () => [benchA, held], site: (id?: string) => (id === undefined || id === 'bench-a' ? benchA : id === 'bench-b' ? held : null), seek: () => undefined };
    // Asked for a moment 50 s before the lab's window begins.
    const said = result(call('sites.seek', { toMs: 1_760_000_000_000 }, at));
    expect(said.warnings).toEqual(['bench-b could not go there: its window runs from 1760000050000 to 1760000110000 on its station\'s clock, and its cursor stands at 1760000050000']);
    // Where the moment is reached, within a millisecond, nothing is said.
    const reached = result(call('sites.seek', { toMs: 1_760_000_050_001 }, at));
    expect(reached).not.toHaveProperty('warnings');
  });

  it('return the sites to live, every site where none is named', () => {
    sought.length = 0;
    const at = world(['bench-b', 'field']);
    const said = changed(call('sites.live', null, at));
    expect(sought).toEqual([{ seek: null, live: ['bench-a', 'bench-b', 'field'] }]);
    expect(said.receipt.changed.map((one) => one.site)).toEqual(['bench-a', 'bench-b', 'field']);
    expect(said).not.toHaveProperty('warnings');
    sought.length = 0;
    const named = changed(call('sites.live', { sites: ['field', 'nowhere'] }, at));
    expect(sought).toEqual([{ seek: null, live: ['field'] }]);
    expect(named.receipt.changed.map((one) => one.site)).toEqual(['field']);
    expect(named.warnings).toEqual(['there is no site "nowhere"; the console shows several: bench-a, bench-b, field']);
    expect(call('sites.live', { sites: 'bench-a' }, at)).toEqual({ ok: false, error: { message: '"sites" is a list of the ids of sites' } });
    expect(call('sites.live', { sites: ['nowhere'] }, at)).toEqual({ ok: false, error: { message: 'there is no site to return to live; the console shows several: bench-a, bench-b, field' } });
  });

  it('attach a station by its address, and take a site out only when it is named', () => {
    const at = world();
    // The receipt names the site by the id the console gave it: what it shows is read with console.describe.
    expect(call('sites.add', { address: ' robot.local:8889 ' }, at)).toEqual({
      ok: true,
      result: {
        receipt: { change: 1, by: 'agent', atMs: expect.any(Number), doneAtMs: expect.any(Number), changed: [{ site: 'new', said: 'attached, at robot.local:8889' }] },
        words: 'Change 1: new: attached, at robot.local:8889.',
      },
    });
    expect(at.added).toEqual(['robot.local:8889']);
    // What is not an address is said before the console tries it.
    expect(call('sites.add', null, at)).toEqual({ ok: false, error: { message: '"address" is the address of a station, as a person types it: robot.local, 10.0.0.5:8889, or ws://robot.local:8889' } });
    expect(call('sites.add', { address: 'nowhere' }, at)).toEqual({ ok: false, error: { message: '"nowhere" is not a station address' } });
    // A site is not removed by leaving it out; the first is not meant by silence.
    expect(call('sites.remove', null, at)).toEqual({ ok: false, error: { message: 'name the site to remove, as "site"; the console shows one: bench-a' } });
    expect(changed(call('sites.remove', null, at, ' bench-a ')).receipt).toMatchObject({ change: 2, changed: [{ site: 'bench-a', said: 'taken out of the console' }] });
    expect(at.removed).toEqual(['bench-a']);
    expect(call('sites.remove', null, at, 'nowhere')).toEqual({ ok: false, error: { message: 'there is no site "nowhere"; the console shows one: bench-a' } });
  });

  it('tell of each site\'s recording in console.describe: whether it follows, its window, its cursor, its extent and its clock\'s offset', () => {
    const said = result(call('console.describe', { detail: 'full' }, two()));
    expect(said.sites.map((one: { recording: unknown }) => one.recording)).toEqual([station.recording, lab.recording]);
    expect(said.sites[0].recording.clockOffsetMs).toBe(12);
  });
});

describe('when an answer is, and what state it shows', () => {
  const shown = { nowMs: 1_760_000_000_000, change: 3, drawn: 3 };
  const behind = { nowMs: 1_760_000_000_000, change: 3, drawn: 1 };

  it('is carried by every answer, a read, a change and a refusal alike', () => {
    expect(stamped({ ok: true, result: { site: 'bench-a' } }, shown)).toEqual({ ok: true, result: { site: 'bench-a' }, console: shown });
    expect(stamped({ ok: true, result: [1, 2] }, shown)).toEqual({ ok: true, result: [1, 2], console: shown });
    expect(stamped({ ok: false, error: { message: 'there is no change to take back' } }, behind)).toEqual({ ok: false, error: { message: 'there is no change to take back' }, console: behind });
  });

  it('is said in the words of an answer that has words, where the screen has not drawn the latest change', () => {
    expect(stamped({ ok: true, result: { words: 'One lane.', site: 'bench-a' } }, behind)).toEqual({
      ok: true,
      result: { words: 'One lane.\nThe screen shows change 1: change 3 is not drawn yet.', site: 'bench-a' },
      console: behind,
    });
    // Where the screen shows the latest change there is nothing to add.
    expect(stamped({ ok: true, result: { words: 'One lane.' } }, shown)).toEqual({ ok: true, result: { words: 'One lane.' }, console: shown });
  });
});

describe('a read, narrowed', () => {
  const refused = (answer: AgentAnswer): string => {
    expect(answer.ok, JSON.stringify(answer)).toBe(false);
    return (answer as { error: { message: string } }).error.message;
  };
  /** A world whose one station camera is placed on the bench, so that nothing is wrong on it. */
  const sound = (): World => {
    const at = world();
    changed(call('bench.place', { thing: 'camera:1', at: { x: 0, y: 0.5, z: 0 } }, at));
    return at;
  };
  /** What the site showed in the scene last built: its camera and its robots, a recording, and no lane. */
  const sight = { id: 'bench-a', label: 'bench-a.lan', robots: [], cameras: [{ key: 'camera:1', label: 'Camera 1' }], thermals: [], timeline: {}, lanes: [] } as unknown as SiteInput;

  it('answers console.describe in a few lines where no detail is said: a site a line, its robots, cameras and lanes, the screen, and what is wrong', () => {
    // Catches the summary growing back into the whole description (60,600 characters a read on a bench of five robots), and one that leaves out what is wrong.
    const said = result(call('console.describe'));
    expect(said.words.split('\n')).toEqual([
      'site bench-a (bench-a.lan): station connected; readings 0 ms old; motion off; timeline live',
      '  robots: SO-101 follower, SO-101 leader',
      '  cameras: Camera 1 (video, live)',
      "  lanes, the console's choice: system/rx.cpu[0].usage",
      'screen: 1616 × 1016, the tree made from what is connected, 4 panels',
      'What is wrong on the console:',
      '- nothing says where Camera 1 is: it is shown live, and is not on the bench',
    ]);
    // Beside the words, only what a next call names: each site as the full answer names it, and what is wrong with what it is about.
    expect(said).toEqual({ words: said.words, sites: [{ id: 'bench-a', label: 'bench-a.lan' }], wrong: [{ site: 'bench-a', camera: 'Camera 1', said: 'nothing says where Camera 1 is: it is shown live, and is not on the bench' }] });
    const full = result(call('console.describe', { detail: 'full' }));
    expect(full.sites[0]).toMatchObject(said.sites[0]);
  });

  it('answers only what is wrong for "problems", each problem with what it is about, and in a line where nothing is', () => {
    // Catches a quiet console answered at length: the read an agent begins with must cost next to nothing when all is well.
    const said = result(call('console.describe', { detail: 'problems' }));
    expect(said).toEqual({
      words: 'What is wrong on the console:\n- nothing says where Camera 1 is: it is shown live, and is not on the bench',
      wrong: [{ site: 'bench-a', camera: 'Camera 1', said: 'nothing says where Camera 1 is: it is shown live, and is not on the bench' }],
    });
    const quiet = result(call('console.describe', { detail: 'problems' }, sound()));
    expect(quiet).toEqual({ words: 'Nothing is wrong on the console.', wrong: [] });
    for (const method of ['console.describe', 'layout.get', 'library.list', 'bench.describe']) {
      const nothing = result(call(method, { detail: 'problems' }, sound()));
      expect(JSON.stringify(nothing).length, method).toBeLessThan(200);
      expect(nothing.words, method).toMatch(/^Nothing is wrong /);
    }
  });

  it('answers everything for "full", as it did before a read could be narrowed', () => {
    // Catches a field of the full answer lost to the summary's making: what an agent read before, it reads still.
    expect(Object.keys(result(call('console.describe', { detail: 'full' })))).toEqual(['sites', 'window', 'layout']);
    expect(Object.keys(result(call('library.list', { detail: 'full' })))).toEqual(['kinds', 'parts', 'naming', 'orbit', 'shots']);
    expect(Object.keys(result(call('bench.describe', { detail: 'full' })))).toEqual(['words', 'robots', 'cameras', 'links', 'notes', 'problems', 'site']);
  });

  it('narrows console.describe to a site and to a robot, in the summary and in full', () => {
    // Catches a narrowing taken and not applied: the agent asks for one robot and pays for the bench.
    const at = world(['bench-b']);
    const one = result(call('console.describe', null, at, 'bench-b'));
    expect(one.words.split('\n')[0]).toMatch(/^site bench-b \(bench-b\.lan\): station connected; readings 0 ms old; motion off; timeline paused at \d\d:\d\d:\d\d$/);
    expect(one.words).not.toContain('site bench-a');
    expect(one.sites).toEqual([{ id: 'bench-b', label: 'bench-b.lan' }]);
    // The site's own problems, and how many more there are outside it.
    expect(one.wrong.map((problem: { site: string }) => problem.site)).toEqual(['bench-b', 'bench-b']);
    expect(one.words).toContain('- the tree places none of its components: they are placed with {"site":"bench-b"}');
    expect(one.words.split('\n').at(-1)).toBe('1 more thing is wrong elsewhere: console.describe with "detail": "problems" lists it.');
    const robot = result(call('console.describe', { robot: 'SO-101 leader' }, at));
    expect(robot.words.split('\n')).toEqual([
      'site bench-a (bench-a.lan): station connected; readings 0 ms old; motion off; timeline live',
      '  robots: SO-101 leader',
      'Nothing is wrong with SO-101 leader on site bench-a. 3 more things are wrong elsewhere: console.describe with "detail": "problems" lists them.',
    ]);
    const full = result(call('console.describe', { robot: 'bus:A|1', detail: 'full' }, at, 'bench-b'));
    expect(full.sites.map((site: { id: string }) => site.id)).toEqual(['bench-b']);
    expect(full.sites[0].robots.map((each: { label: string }) => each.label)).toEqual(['SO-101 leader']);
  });

  it('narrows console.describe to one camera, and says what a thermal camera measures, or plainly that it gives no temperatures', () => {
    // Catches the hottest reading of a thermal camera found only in the site's full read, some 30,000 characters.
    const withThermal = (thermal: StationForAgent['cameras'][number]): World => {
      const base = world();
      const site: SiteWorld = { ...base.site()!, station: () => ({ ...station, cameras: [...station.cameras, thermal] }) };
      return { ...base, sites: () => [site], site: (id?: string) => (id === undefined || id === site.id ? site : null) };
    };
    const heat = { key: 'camera:2', label: 'Thermal 1', stream: 'thermal' as const, state: 'live', hidden: false, showing: 'live' as const, picture: { atMs: 1_700_000_000_000, recorded: false, minC: 16.84, maxC: 58.9, centerC: 19.5, avgC: 21.9 }, calibrated: true };
    const at = withThermal(heat);
    expect(result(call('console.describe', null, at)).words).toContain('\n  cameras: Camera 1 (video, live), Thermal 1 (thermal, live; 16.8 to 58.9 °C, centre 19.5 °C)\n');
    // One camera, by its label or its key: the site's line and that camera's, and what is wrong with it.
    const one = result(call('console.describe', { camera: 'thermal 1' }, at));
    expect(one.words.split('\n')).toEqual([
      'site bench-a (bench-a.lan): station connected; readings 0 ms old; motion off; timeline live',
      '  camera: Thermal 1 (thermal, live; 16.8 to 58.9 °C, centre 19.5 °C)',
      expect.stringMatching(/^Nothing is wrong with Thermal 1 on site bench-a\. 1 more thing is wrong elsewhere/),
    ]);
    expect(result(call('console.describe', { camera: 'Camera 1', detail: 'problems' }, at)).wrong).toEqual([{ site: 'bench-a', camera: 'Camera 1', said: 'nothing says where Camera 1 is: it is shown live, and is not on the bench' }]);
    // In full, that camera alone.
    expect(result(call('console.describe', { camera: 'camera:2', detail: 'full' }, at))).toEqual({ sites: [{ id: 'bench-a', label: 'bench-a.lan', cameras: [heat] }] });
    // Not calibrated: said plainly, whether a picture of it is drawn yet or not.
    const raw = { ...heat, picture: { ...heat.picture, minC: null, maxC: null, centerC: null, avgC: null }, calibrated: false };
    expect(result(call('console.describe', { camera: 'Thermal 1' }, withThermal(raw))).words).toContain('  camera: Thermal 1 (thermal, live; no temperatures: not calibrated)');
    expect(result(call('console.describe', { camera: 'Thermal 1' }, withThermal({ ...raw, picture: null }))).words).toContain('  camera: Thermal 1 (thermal, live; no temperatures: not calibrated)');
    // Not drawn yet, and nothing said of its calibration: nothing is said of temperatures.
    expect(result(call('console.describe', { camera: 'Thermal 1' }, withThermal({ ...heat, picture: null, calibrated: null }))).words).toContain('  camera: Thermal 1 (thermal, live)\n');
  });

  it('refuses a scope that names nothing with what there is, and a scope a read cannot use as one it does not take', () => {
    // Catches a mistyped robot answered as the whole console, and a joint on a read of the layout taken and ignored.
    const at = world(['bench-b']);
    expect(refused(call('console.describe', { robot: 'Lamp' }, at))).toBe('there is no robot "Lamp" on site bench-a; its robots are SO-101 follower, SO-101 leader');
    expect(refused(call('console.describe', null, at, 'nowhere'))).toBe('there is no site "nowhere"; the console shows several: bench-a, bench-b');
    expect(refused(call('console.describe', { joint: 2 }, at))).toBe('"console.describe" takes "site", "robot", "camera", "detail"; not "joint"');
    expect(refused(call('layout.get', { joint: 2, robot: 'SO-101 leader' }, at))).toBe('"layout.get" takes "site", "detail"; not "joint", "robot"');
    expect(refused(call('library.list', { robot: 'SO-101 leader' }, at))).toBe('"library.list" takes "detail"; not "robot"');
    // The library is the console's, and no site's.
    expect(refused(call('library.list', null, at, 'bench-b'))).toBe('"library.list" takes "detail"; not "site"');
    expect(refused(call('bench.describe', { joint: 1, robot: 'SO-101 leader' }, at))).toBe('"bench.describe" takes "site", "robot", "link", "detail"; not "joint"');
    // A camera is read in place of a robot, and a link is a robot's.
    expect(refused(call('console.describe', { camera: 'Camera 9' }, at))).toBe('there is no station camera "Camera 9" on site bench-a; its station cameras are Camera 1');
    expect(refused(call('console.describe', { camera: 'Camera 1', robot: 'SO-101 leader' }, at))).toBe('a read is of a robot or of a camera: name one of them');
    expect(refused(call('bench.describe', { link: 'gripper' }, at))).toBe('"link" is a link of a robot: name the robot too, as "robot"');
    expect(refused(call('bench.describe', { detail: 'everything' }, at))).toBe(
      '"detail" is how much to answer: "problems" (only what is wrong), "summary" (what is answered where it is left out) or "full" (everything)',
    );
    // A site is said beside a call's parameters, as every call has it.
    expect(refused(call('console.describe', { site: 'bench-b' }, at))).toBe('a call\'s site is said beside its parameters, not among them: { "method": "console.describe", "params": { … }, "site": "bench-b" }');
  });

  it('draws the layout in lines for layout.get, each panel by its name with its title, and says why a panel shows nothing', () => {
    // Catches an empty panel read as a full one: the agent placed the traces, saw them in the tree, and could not tell that no lane was shown.
    const at = world();
    at.shown.push(sight);
    const said = result(call('layout.get', null, at));
    expect(said.words.split('\n')).toEqual([
      'The tree made from what is connected, in a window 1616 × 1016:',
      'column',
      '  column',
      '    row (3)',
      '      bench (3) at least 320  [1161 × 497]',
      '      camera camera:1 (1) at least 160  [387 × 497]  "Camera 1"',
      '    signals at least 142  [1560 × 166]  shows nothing: no signal is shown as a lane',
      '  timeline (0.15) at least 230  [1560 × 230]',
      'What is wrong on the screen:',
      '- panel signals shows nothing: no signal is shown as a lane',
      '1 more thing is wrong elsewhere: console.describe with "detail": "problems" lists it.',
    ]);
    expect(said).toEqual({ words: said.words, default: true, wrong: [{ site: 'bench-a', panel: 'signals', said: 'panel signals shows nothing: no signal is shown as a lane' }] });
    expect(result(call('layout.get', { detail: 'problems' }, at))).toEqual({ words: said.words.split('\n').slice(-3).join('\n'), wrong: said.wrong });
    // In full, the tree as it always was, and each panel as a call names it.
    const full = result(call('layout.get', { detail: 'full' }, at));
    expect(full.default).toBe(said.default);
    expect(full.panels.map((panel: { name: string; title?: string; empty: string | null }) => [panel.name, panel.title, panel.empty])).toEqual([
      ['bench', undefined, null],
      ['camera camera:1', 'Camera 1', null],
      ['signals', undefined, 'no signal is shown as a lane'],
      ['timeline', undefined, null],
    ]);
  });

  it('draws only a site\'s panels for layout.get of a site, and says so where the tree places none of them', () => {
    // Catches a second site's layout answered with the first site's panels, which the agent then edits.
    const at = world(['bench-b']);
    changed(call('layout.set', { row: [{ kind: 'bench' }, { column: [{ kind: 'bench', site: 'bench-b' }, { kind: 'timeline', site: 'bench-b' }] }] }, at));
    expect(result(call('layout.get', null, at, 'bench-b')).words.split('\n').slice(0, 5)).toEqual([
      'The tree as it was set, in a window 1616 × 1016; the panels of site bench-b:',
      'row',
      '  column',
      '    [bench-b] bench at least 240  [774 × 452]',
      '    [bench-b] timeline at least 150  [774 × 452]',
    ]);
    const none = result(call('layout.get', null, world(['bench-b']), 'bench-b'));
    expect(none.words.split('\n').slice(0, 4)).toEqual([
      'The tree made from what is connected, in a window 1616 × 1016; the panels of site bench-b:',
      '  none: the tree places no component of it',
      'What is wrong on the screen for site bench-b:',
      '- the tree places none of its components: they are placed with {"site":"bench-b"}',
    ]);
    expect(none.wrong).toEqual([{ site: 'bench-b', said: 'the tree places none of its components: they are placed with {"site":"bench-b"}' }]);
  });

  it('lists the library a line a kind for library.list, with the names of the presets and the shots', () => {
    // Catches the library read whole to learn a kind's name: 8,700 characters a read, for a handful of names.
    const said = result(call('library.list', null, sound()));
    const lines: string[] = said.words.split('\n');
    expect(lines[0]).toBe('Kinds a tree places, each by its name:');
    expect(lines).toContain('  robot, keyed by a robot: One robot in 3D, on its own, filling the space it is given');
    expect(lines.find((line) => line.startsWith('Orbit presets'))).toContain('still, overview, close, overhead');
    expect(lines.find((line) => line.startsWith('Shots'))).toContain('establishing, arc, orbit, close-up');
    expect(lines.at(-1)).toBe('Nothing is wrong in the library.');
    expect(said).toEqual({ words: said.words, wrong: [] });
    expect(said.words.length).toBeLessThan(2000);
    // What is wrong elsewhere is not the library's, and is only pointed to.
    expect(result(call('library.list', { detail: 'problems' })).words).toBe('Nothing is wrong in the library. 1 more thing is wrong elsewhere: console.describe with "detail": "problems" lists it.');
  });

  it('says where each thing of a bench is in a line for bench.describe, and narrows to a robot', () => {
    // Catches the bench read whole to learn where one arm stands: 16,200 characters a read on a bench of five robots.
    const said = result(call('bench.describe'));
    expect(said.words.split('\n')).toEqual([
      "The bench of site bench-a, in its own frame (x to the operator's right, y up, z towards the operator):",
      '  SO-101 follower: on the bench at x 0.40 m, y 0.00 m, z -0.35 m, upright, facing towards the operator',
      '  SO-101 leader: on the bench at x 0.40 m, y 0.00 m, z 0.35 m, upright, facing towards the operator',
      '  Camera 1: video; nowhere anything says: shown live, and not on the bench',
      'What is wrong on the bench of site bench-a:',
      '- nothing says where Camera 1 is: it is shown live, and is not on the bench',
    ]);
    expect(said).toEqual({ words: said.words, site: 'bench-a', wrong: [{ site: 'bench-a', camera: 'Camera 1', said: 'nothing says where Camera 1 is: it is shown live, and is not on the bench' }] });
    expect(result(call('bench.describe', { detail: 'problems' }))).toEqual({ words: said.words.split('\n').slice(-2).join('\n'), site: 'bench-a', wrong: said.wrong });
    const one = result(call('bench.describe', { robot: 'SO-101 leader' }));
    expect(one.words.split('\n')).toEqual([
      "The bench of site bench-a, in its own frame (x to the operator's right, y up, z towards the operator):",
      '  SO-101 leader: on the bench at x 0.40 m, y 0.00 m, z 0.35 m, upright, facing towards the operator',
      'Nothing is wrong with SO-101 leader on site bench-a. 1 more thing is wrong elsewhere: console.describe with "detail": "problems" lists it.',
    ]);
  });

  it('says why a robot has no link frames in bench.describe in full, where the console has not drawn it', () => {
    // Catches a robot with no frames answered as one with none to give: the agent aims at a link the console never placed.
    const said = result(call('bench.describe', { detail: 'full' }));
    expect(said.robots.map((robot: { frames: unknown }) => robot.frames)).toEqual([
      { why: "the console has not read SO-101 follower's description yet" },
      { why: 'the console has no description of SO-101 leader' },
    ]);
    expect(said.words.split('\n').slice(2)).toEqual([
      "Link frames, at the pose each robot is drawn in now; in the bench's frame, x to the operator's right, y up, z towards the operator:",
      "  SO-101 follower: no link frames: the console has not read SO-101 follower's description yet",
      '  SO-101 leader: no link frames: the console has no description of SO-101 leader',
    ]);
    // With a robot named, that robot alone.
    const one = result(call('bench.describe', { robot: 'SO-101 leader', detail: 'full' }));
    expect(one.robots.map((robot: { label: string }) => robot.label)).toEqual(['SO-101 leader']);
    expect(one.cameras).toEqual([]);
    // What a part is made of is given in full only, and by the names bench.paint takes its fields by, narrowed to a robot or not.
    const at = world();
    changed(call('bench.paint', { thing: 'SO-101 follower', part: 'servos', baseColor: '#1b1b1b', metallic: 0.6 }, at));
    const painted = result(call('bench.describe', { robot: 'SO-101 follower', detail: 'full' }, at));
    expect(painted.robots[0].materials).toEqual({ servos: { baseColor: '#1b1b1b', metallic: 0.6 } });
    expect(JSON.stringify(result(call('bench.describe', { robot: 'SO-101 follower' }, at)))).not.toContain('baseColor');
  });
});
