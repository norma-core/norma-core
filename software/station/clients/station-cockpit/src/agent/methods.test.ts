import { describe, expect, it } from 'vitest';
import { callAgent, consoleWait, servosOf, stamped, type AgentAnswer, type ServoWorld, type SignalWorld, type SiteWorld, type StationForAgent, type ViewWorld, type World } from './methods.ts';
import { viewsCall } from './views.ts';
import { benchForAgent, type BenchForAgent } from './bench.ts';
import { Holding, type After, type Make } from './held.ts';
import type { SignalInfo } from '../session/catalogue.ts';
import { defaultTree } from '../layout/default.ts';
import { treeToJson, type LayoutNode } from '../layout/tree.ts';
import { defaultOrbit, orbitToJson } from '../layout/orbit.ts';
import type { ViewCamera } from '../layout/views.ts';
import { applyOperations, EMPTY_BENCH, type BenchConfig } from '../bench/document.ts';
import { placeOf } from '../bench/place.ts';
import type { DrawnStyle } from '../../shared/materials.ts';
import { ChangeLog, clockOf, type Change, type Changed, type How } from '../console/changes.ts';
import { alteredSince, differing, putBackSaid, type Arrangement } from '../console/arrangement.ts';
import type { SettleReport } from '../hud/settle.ts';
import { defineKind } from '../layout/custom.ts';
import { removeKind } from '../layout/kinds.ts';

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
            bus: { motors: [] } as never,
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
            camera: {} as never,
            label: was?.label ?? camera.label,
            place: was?.place ? placeOf(was.place) : null,
            hidden: false,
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
    apply: (operations: unknown[]) => {
      const made = applyOperations(said, operations, linksOf);
      const changed = JSON.stringify(made.config) !== JSON.stringify(said);
      if (changed) {
        said = made.config;
        note({ site: 'arc', said: 'the bench was said anew' });
      }
      return { problems: made.problems, changed };
    },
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
  facts: () => ({ frameId: null, timeMs: null, servoDevices: [], jointQueues: [], mirroring: [], cameras: [], queues: [] }),
  robots: () => station.robots.map((robot) => ({ key: robot.key, label: robot.label, jointMotors: [], device: LINKS.has(robot.key) ? { links: LINKS.get(robot.key)!, motors: [] } : null })),
  enqueue: async () => [],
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

/** A site's views and cameras as these tests do not lay out a bench: one default view through main. */
const fakeViews = (note: Note = () => undefined, site = 'arc'): ViewWorld => {
  const cameras = new Map<string, ViewCamera>([['main', { name: 'main', orbit: defaultOrbit() }]]);
  return {
    views: () => [{ view: 'default', camera: 'main', rect: null, frustums: null }],
    cameras: () => [...cameras.values()],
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
    visibility: async (view, samples) => ({ view, samples: samples ?? 16, objects: [], overall: 0, min: 0, max: 0 }),
  };
};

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
} {
  let tree: LayoutNode | null = null;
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
  const benches = new Map([['arc', bench]]);
  const arrangement = (): Arrangement => ({
    tree,
    kinds: [],
    sites: new Map([...benches].map(([id, one]) => [id, { attach: 1, bench: one.said(), cameras: new Map(), lanes: 'automatic' as const, timeline: { follow: true, spanMs: 60_000, window: null, cursorMs: 0 } }])),
  });
  const stood = new Map<number, Arrangement>([[0, arrangement()]]);
  changes.onMade = (change) => void stood.set(change.change, arrangement());
  const siteViews = fakeViews(note);
  const site: SiteWorld = { id: 'arc', label: 'bench-a.lan', station: () => station, bench: () => bench, servos: fakeServos, views: () => siteViews, signals: fakeSignals };
  const rest: SiteWorld[] = others.map((id, index) => {
    const views = fakeViews(note, id);
    return {
      id,
      label: `${id}.server`,
      station: () => ({ ...station, endpoint: `${id}-arm-01:8889`, recording: { ...station.recording, follow: false, cursorMs: 1_760_000_030_000 + index * 1000, clockOffsetMs: 12 + (index + 1) * 40 } }),
      bench: () => bench,
      servos: fakeServos,
      views: () => views,
      signals: fakeSignals,
    };
  });
  const every = [site, ...rest];
  return {
    tree: () => tree,
    alsoBench: (id, one) => {
      benches.set(id, one);
      stood.set(0, arrangement());
    },
    added,
    removed,
    left,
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
      return { site: { id: 'new', label: 'new.server', address } };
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
      defaultTree: () => defaultTree({ cameras: ['camera:1'], robots: ['bus:A|0', 'bus:A|1'] }),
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
const layoutOf = (at: World): Record<string, any> => result(call('layout.get', null, at));
/** A site's bench as a read gives it. */
const benchOf = (at: World, site?: string): Record<string, any> => result(call('bench.describe', null, at, site));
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
    const set = found.changes.record({ site: 'arc', view: 'default', said: 'looks through main, which walks 3 viewpoints' }, { by: 'agent', glideMs: 2000 })!;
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
    found.changes.record({ site: 'arc', view: 'default', said: 'looks through main, which walks 3 viewpoints' }, { by: 'agent', glideMs: 8000 });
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
    found.changes.record({ site: 'arc', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    const said = result(await found.wait());
    expect(said).toMatchObject({ done: true, change: 1, waitedMs: 100, still: [], doneAtMs: T0, frameAtMs: T0 + 100 });
    expect(found.slept).toEqual([50, 50]);

    // One that is never drawn is said so when the time runs out.
    const never = waiting();
    never.changes.record({ site: 'arc', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    expect(result(await never.wait({ timeout: 0.1 }))).toMatchObject({ done: false, waitedMs: 100, still: ['change 1 is not drawn yet'] });
  });

  it('waits for what the screen says is still on its way, and says it where the time ran out', async () => {
    const found = waiting((timeoutMs, at) => {
      at.now += timeoutMs;
      return { settled: false, waitedMs: timeoutMs, still: ['arc view default: robot r still arriving'] };
    });
    expect(result(await found.wait({ timeout: 2 }))).toMatchObject({ done: false, change: 0, waitedMs: 2000, still: ['arc view default: robot r still arriving'], doneAtMs: null });
    expect(found.slept).toEqual([]);
    // A wait longer than any other call may take ends in its own time too, with its own answer.
    const long = waiting((timeoutMs, at) => {
      at.now += timeoutMs;
      return { settled: false, waitedMs: timeoutMs, still: ['arc view default: robot r still arriving'] };
    });
    const said = result(await long.wait({ timeout: 20 }));
    expect(said).toMatchObject({ done: false, waitedMs: 20_000, still: ['arc view default: robot r still arriving'] });
    expect(said.words).toBe('Change 0 is not done after 20.0 s; still on its way: arc view default: robot r still arriving.');
  });

  it('answers at once where the drawing is failing, whatever is still on its way', async () => {
    const failing = ['the graphics device was lost'];
    const found = waiting(() => ({ settled: false, waitedMs: 0, still: [], failing }));
    found.changes.record({ site: 'arc', view: 'default', said: 'looks through main' }, { by: 'agent', glideMs: 8000 });
    const said = result(await found.wait());
    expect(said).toMatchObject({ done: false, change: 1, waitedMs: 0, failing, doneAtMs: T0 + 8000 });
    expect(said.still).toEqual(['change 1 is not drawn yet', `change 1 is on its way until ${clockOf(T0 + 8000)}`]);
    expect(said.words).toContain('the graphics device was lost');
    expect(found.slept).toEqual([]);
  });

  it('waits for the change named, not for one made after it; and not for one not made yet', async () => {
    const found = waiting();
    found.changes.record({ site: 'arc', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    found.at.now += 1000;
    found.changes.record({ site: 'arc', view: 'default', said: 'looks through main' }, { by: 'person', glideMs: 8000 });
    found.at.drawn = 2;
    expect(result(await found.wait({ change: 1 }))).toMatchObject({ done: true, change: 1, waitedMs: 0, doneAtMs: T0 });
    expect(found.slept).toEqual([]);
    expect(await found.wait({ change: 3 })).toEqual({ ok: false, error: { message: 'there is no change 3 yet: the latest is 2' } });
  });

  it('says what is wrong with what it was asked', async () => {
    const found = waiting();
    expect(await found.wait({ timeout: 0 })).toEqual({ ok: false, error: { message: '"timeout" is how long to wait at most, in seconds: 0.1 to 30' } });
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
    await found.hold('views.camera', T0 + 1000, 'the camera looks down', 0, 'arc');
    await found.hold('layout.apply', T0 + 2000, 'the panels are arranged anew', 400);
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

  it('says what is still held and until when where the time asked for ends first', async () => {
    const found = waiting();
    await found.hold('views.camera', T0 + 60_000, 'the camera looks down', 0, 'arc');
    await found.hold('layout.apply', T0 + 61_000, 'the panels are arranged anew');
    const said = result(await found.wait({ timeout: 1 }));
    const still = [`views.camera for arc is held until ${clockOf(T0 + 60_000)}`, `layout.apply is held until ${clockOf(T0 + 61_000)}`];
    expect(said).toEqual({
      done: false,
      change: 0,
      waitedMs: 1000,
      still,
      doneAtMs: null,
      waiting: [
        { atMs: T0 + 60_000, method: 'views.camera', site: 'arc' },
        { atMs: T0 + 61_000, method: 'layout.apply' },
      ],
      words: `Not done after 1.0 s; still on its way: ${still.join('; ')}.`,
    });
    // Nothing was made, and both are held as before.
    expect(found.changes.latest).toBe(0);
    expect(found.held.waiting()).toHaveLength(2);
  });

  it('waits only for the change named where one is, whatever is held', async () => {
    const found = waiting();
    found.changes.record({ site: 'arc', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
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
    const lamp = found.changes.record({ site: 'arc', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' })!;
    await found.hold('layout.apply', T0 + 9000, 'the panels are arranged anew');
    await found.hold('views.camera', T0 + 4200, 'the camera looks down', 0, 'arc');
    const waitingNow = [
      { atMs: T0 + 4200, method: 'views.camera', site: 'arc' },
      { atMs: T0 + 9000, method: 'layout.apply' },
    ];
    expect(result(call('console.changes', null, found.world))).toEqual({
      changes: [lamp],
      waiting: waitingNow,
      words: [`1. ${clockOf(T0)}, the agent: arc, robot bus:A|0: label is now "Lamp"`, `Held until ${clockOf(T0 + 4200)}, in 4.2 s: views.camera for arc`, `Held until ${clockOf(T0 + 9000)}, in 9.0 s: layout.apply`].join('\n'),
    });
    // Where nothing was changed since, that is said first, and what is held after it.
    expect(result(call('console.changes', { since: 1 }, found.world))).toEqual({
      changes: [],
      waiting: waitingNow,
      words: ['No change has been made since change 1.', `Held until ${clockOf(T0 + 4200)}, in 4.2 s: views.camera for arc`, `Held until ${clockOf(T0 + 9000)}, in 9.0 s: layout.apply`].join('\n'),
    });
  });

  it('lists the changes made after one, in order, each as logged and as one line, whoever made it', () => {
    const found = waiting();
    const lamp = found.changes.record({ site: 'arc', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' })!;
    found.at.now += 2000;
    const lanes = found.changes.record({ site: 'arc', lanes: ['system/rx.cpu[0].usage'], said: 'cpu[0].usage is pinned as a lane' })!;
    found.at.now += 3000;
    const orbit = found.changes.record({ site: 'arc', view: 'default', said: 'looks through main, which holds one viewpoint (front)' }, { by: 'agent', glideMs: 1500 })!;
    const off = found.changes.record({ site: 'arc', said: 'Motion is withdrawn: the station is reconnecting' }, { by: 'station' })!;

    // Every change kept, where none is named.
    expect(result(call('console.changes', null, found.world))).toEqual({
      changes: [lamp, lanes, orbit, off],
      waiting: [],
      words: [
        `1. ${clockOf(T0)}, the agent: arc, robot bus:A|0: label is now "Lamp"`,
        `2. ${clockOf(T0 + 2000)}, a person: arc, lane system/rx.cpu[0].usage: cpu[0].usage is pinned as a lane`,
        `3. ${clockOf(T0 + 5000)}, the agent: arc, view default: looks through main, which holds one viewpoint (front) (at rest at ${clockOf(T0 + 6500)})`,
        `4. ${clockOf(T0 + 5000)}, the station: arc: Motion is withdrawn: the station is reconnecting`,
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
    found.changes.record({ site: 'arc', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    expect(result(call('console.changes', { since: 1 }, found.world))).toEqual({ changes: [], waiting: [], words: 'No change has been made since change 1.' });
  });

  it('says which changes are no longer kept, where more were made than it keeps', () => {
    const found = waiting();
    for (let made = 0; made < 503; made += 1) {
      found.changes.record({ site: 'arc', robot: 'bus:A|0', said: `label is now "Lamp ${made}"` }, { by: 'agent' });
    }
    const all = result(call('console.changes', null, found.world));
    expect(all.dropped).toEqual({ from: 1, to: 3 });
    expect(all.changes).toHaveLength(500);
    expect(all.changes[0].change).toBe(4);
    expect(all.words.split('\n').slice(0, 2)).toEqual(['Changes 1 to 3 are no longer kept.', `4. ${clockOf(T0)}, the agent: arc, robot bus:A|0: label is now "Lamp 3"`]);
    // Asked from a change still kept, nothing asked for is gone.
    expect(result(call('console.changes', { since: 500 }, found.world))).toMatchObject({ changes: [{ change: 501 }, { change: 502 }, { change: 503 }] });
    expect(result(call('console.changes', { since: 500 }, found.world))).not.toHaveProperty('dropped');
  });

  it('says what is wrong with what it was asked', () => {
    const found = waiting();
    found.changes.record({ site: 'arc', robot: 'bus:A|0', said: 'label is now "Lamp"' }, { by: 'agent' });
    expect(call('console.changes', { since: -1 }, found.world)).toMatchObject({ ok: false });
    expect(call('console.changes', { since: '1' }, found.world)).toMatchObject({ ok: false });
    expect(call('console.changes', { after: 1 }, found.world)).toEqual({ ok: false, error: { message: '"console.changes" takes "since"; not "after"' } });
    // A number kept from another run of the console: an empty list would say nothing had happened.
    expect(call('console.changes', { since: 41 }, found.world)).toEqual({ ok: false, error: { message: 'there is no change 41 yet: the latest is 1' } });
  });

  it('reads what a call just changed by the number its receipt gave', () => {
    const at = world();
    const { receipt } = changed(call('layout.apply', { op: 'remove', kind: 'signals' }, at));
    expect(result(call('console.changes', { since: receipt.change - 1 }, at)).changes).toEqual([receipt]);
    // A read is no change.
    call('console.describe', null, at);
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
    expect(call('console.restore', { to: 0, sites: ['arc'] }, at)).toEqual({ ok: false, error: { message: '"console.restore" takes "to" and nothing else; not "sites"' } });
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
    await at.held().answer({ method: 'views.camera', site: 'arc', atMs: soon }, never);
    await at.held().answer({ method: 'layout.reset', atMs: soon + 1000 }, never);
    const dropped = [
      { atMs: soon, method: 'views.camera', site: 'arc' },
      { atMs: soon + 1000, method: 'layout.reset' },
    ];
    const said = `the 2 changes held for a later moment are dropped, unmade: views.camera for arc at ${clockOf(soon)}; layout.reset at ${clockOf(soon + 1000)}`;
    const back = result(call('console.restore', { to: 0 }, at));
    expect(back.receipt).toMatchObject({ change: 2, by: 'agent', changed: [{ said: 'the panels are back as found; altered since by change 1 (the agent)' }, { said }] });
    expect(back.words).toContain(`Change 2: the panels are back as found; altered since by change 1 (the agent); ${said}.`);
    expect(back.dropped).toEqual(dropped);
    expect(at.held().waiting()).toEqual([]);
    // The log tells of it as of anything a change did.
    expect(result(call('console.changes', { since: 1 }, at)).words).toContain(said);

    // Back to the latest change there is nothing to put back: what it dropped is the change, and not that nothing changed.
    await at.held().answer({ method: 'bench.orbit', atMs: soon }, never);
    const only = result(call('console.restore', { to: 2 }, at));
    expect(only).toEqual({
      receipt: { change: 3, by: 'agent', atMs: expect.any(Number), doneAtMs: expect.any(Number), changed: [{ said: `the change held for a later moment is dropped, unmade: bench.orbit at ${clockOf(soon)}` }] },
      words: `Change 3: the change held for a later moment is dropped, unmade: bench.orbit at ${clockOf(soon)}.`,
      dropped: [{ atMs: soon, method: 'bench.orbit' }],
    });
    // The arrangement stood through it: going back to before it finds nothing to put back, and holds nothing again.
    expect(result(call('console.restore', { to: 2 }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    expect(at.held().waiting()).toEqual([]);

    // A restore that is refused drops nothing.
    await at.held().answer({ method: 'bench.orbit', atMs: soon }, never);
    expect(call('console.restore', { to: 9 }, at)).toMatchObject({ ok: false });
    expect(call('console.restore', { to: '0' }, at)).toMatchObject({ ok: false });
    expect(at.held().waiting()).toEqual([{ atMs: soon, method: 'bench.orbit' }]);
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

describe('what an agent is told of the station and the library', () => {
  it('is told the methods there are, with what each takes', () => {
    const said = result(call('agent.describe'));
    expect(said.map((entry: { method: string }) => entry.method)).toEqual([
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
      'layout.apply',
      'sites.add',
      'sites.remove',
      'sites.seek',
      'sites.live',
      'signals.pin',
      'signals.unpin',
      'signals.history',
      'layout.reset',
      'bench.describe',
      'bench.apply',
      'bench.orbit',
      'servos.list',
      'servos.move',
      'servos.pose',
      'servos.release',
      'views.list',
      'views.camera',
      'views.view',
      'views.remove',
      'views.visibility',
    ]);
    // The moment a seek shows is "toMs" or "ago": "atMs" says when a change is to be made, and is no parameter of any method.
    expect(said.find((entry: { method: string }) => entry.method === 'sites.seek').params).toContain('"toMs"');
    expect(said.find((entry: { method: string }) => entry.method === 'sites.seek').params).toContain('"ago"');
    expect(said.filter((entry: { params: string }) => entry.params.includes('atMs'))).toEqual([]);
    expect(said.find((entry: { method: string }) => entry.method === 'bench.orbit').params).toContain('azimuth');
    expect(call('station.fly')).toEqual({
      ok: false,
      error: {
        message:
          'there is no method "station.fly"; the methods are agent.describe, console.describe, console.wait, console.changes, console.restore, library.list, component.define, component.remove, layout.get, layout.set, layout.apply, sites.add, sites.remove, sites.seek, sites.live, signals.pin, signals.unpin, signals.history, layout.reset, bench.describe, bench.apply, bench.orbit, servos.list, servos.move, servos.pose, servos.release, views.list, views.camera, views.view, views.remove, views.visibility',
      },
    });
    // There is one way back, console.restore: the calls that took a tree's or a bench's last change back are no methods, under no name.
    for (const gone of ['layout.undo', 'layout.redo', 'bench.undo', 'bench.redo']) {
      const refused = call(gone);
      expect(refused.ok === false && refused.error.message, gone).toContain(`there is no method "${gone}"; the methods are agent.describe, `);
    }
  });

  it('is told the console: its sites, each a station with its queues, robots, cameras and signals, and the layout as it stands', () => {
    const said = result(call('console.describe'));
    expect(said.sites.map((site: { id: string }) => site.id)).toEqual(['arc']);
    const [arc] = said.sites;
    expect(arc.endpoint).toBe('bench-a.lan:8889');
    expect(arc.label).toBe('bench-a.lan');
    expect(arc.robots.map((robot: { key: string }) => robot.key)).toEqual(['bus:A|0', 'bus:A|1']);
    expect(arc.cameras).toHaveLength(1);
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
    const said = result(call('library.list'));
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
    const said = result(call('library.list')).kinds.find((kind: { kind: string }) => kind.kind === 'servo-panel');
    expect(said).toMatchObject({ kind: 'servo-panel', keyed: 'robot', defined: true, title: 'Servos of $label', least: { w: 160, h: 120 }, queues: ['ST3215_INFERENCE'], several: true });
    expect(said.parts.column).toHaveLength(2);
    const placing = changed(call('layout.apply', { op: 'place', component: { kind: 'servo-panel', key: 'bus:A|0' }, beside: { kind: 'bench' }, side: 'right' }, at)).receipt;
    const placed = layoutOf(at);
    expect(JSON.stringify(placed.tree)).toContain('"kind":"servo-panel","key":"bus:A|0"');
    expect(placed.sketch.join('\n')).toContain('servo-panel bus:A|0');
    // Placed by a key the station has not: refused, as a camera or a robot would be.
    const refused = call('layout.apply', { op: 'place', component: { kind: 'servo-panel', key: 'bus:Z|9' }, side: 'left' }, at);
    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.error.problems).toEqual(['the station has no robot bus:Z|9 for a servo-panel']);
    expect(call('layout.apply', { op: 'place', component: { kind: 'servo-panel' }, side: 'left' }, at).ok).toBe(false);
    // And taken away, but not while one is on the screen.
    expect(call('component.remove', { name: 'servo-panel' }, at)).toEqual({ ok: false, error: { message: 'a servo-panel is on the screen: take it out of the tree first' } });
    // The screen as it stood before the panel was placed: the kind is defined still, and nothing shows it.
    changed(call('console.restore', { to: placing.change - 1 }, at));
    expect(JSON.stringify(layoutOf(at).tree)).not.toContain('servo-panel');
    // Removing it answers its receipt too, not the library.
    expect(changed(call('component.remove', { name: 'servo-panel' }, at)).receipt.changed).toEqual([{ kind: 'servo-panel', said: 'taken out of the library' }]);
    expect(result(call('library.list')).kinds.map((kind: { kind: string }) => kind.kind)).toEqual(['bench', 'robot', 'camera', 'thermal', 'recordings', 'signals', 'timeline']);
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
    expect(result(call('library.list')).kinds.map((kind: { kind: string }) => kind.kind)).not.toContain('servo-panel');
    expect(call('component.define', { name: 'camera', what: 'A camera again', parts: { readout: { signal: 'x' } } })).toEqual({
      ok: false,
      error: { message: 'the component was not defined', problems: ['"camera" is a kind the console was built with'] },
    });
    expect(call('component.remove', { name: 'camera' })).toEqual({ ok: false, error: { message: 'camera is a kind the console was built with' } });
    expect(call('component.remove', null)).toEqual({ ok: false, error: { message: '"name" is the name of a kind made on the way' } });
  });
});

describe('an agent changing the screen', () => {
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
    // The tree, whether it is the default, and its drawing: whether a change can be taken back is not a thing to ask, as any can.
    expect(Object.keys(said)).toEqual(['tree', 'default', 'sketch']);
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
    expect(callAgent('console.describe', null, at)).toMatchObject({ ok: true, result: { sites: [{ id: 'arc', cameras: [{ key: 'camera:1', stream: 'video' }, { key: 'camera:2', stream: 'thermal' }] }] } });
    changed(call('layout.set', { row: [{ kind: 'bench' }, { kind: 'thermal', key: 'camera:2' }] }, at));
    expect(layoutOf(at).tree).toEqual({ row: [{ kind: 'bench' }, { kind: 'thermal', key: 'camera:2' }] });
    const asCamera = call('layout.set', { row: [{ kind: 'bench' }, { kind: 'camera', key: 'camera:2' }] }, at);
    expect(asCamera.ok === false && asCamera.error.problems).toEqual(["the station's camera camera:2 records heat, not light: it is placed as a thermal"]);
    const asThermal = call('layout.set', { row: [{ kind: 'bench' }, { kind: 'thermal', key: 'camera:1' }] }, at);
    expect(asThermal.ok === false && asThermal.error.problems).toEqual(["the station's camera camera:1 records pictures of light, not heat: it is placed as a camera"]);
  });

  it('places a component by the label of its robot or its camera, in a tree and in an edit', () => {
    // Catches a component placed by its key alone: the camera a person calls "Camera 1" had to be looked up before it could be shown.
    const at = world();
    changed(call('layout.set', { row: [{ kind: 'bench', weight: 2 }, { kind: 'camera', key: 'Camera 1' }, { kind: 'robot', key: 'so-101 leader' }] }, at));
    // The tree keeps each by its key.
    expect(layoutOf(at).tree).toEqual({ row: [{ kind: 'bench', weight: 2 }, { kind: 'camera', key: 'camera:1' }, { kind: 'robot', key: 'bus:A|1' }] });
    changed(call('layout.apply', { edits: [{ op: 'remove', kind: 'robot', key: 'SO-101 leader' }, { op: 'place', component: { kind: 'robot', key: 'SO-101 follower' }, beside: { kind: 'camera', key: 'Camera 1' }, side: 'left' }] }, at));
    expect(layoutOf(at).tree).toEqual({ row: [{ kind: 'bench', weight: 2 }, { kind: 'robot', key: 'bus:A|0' }, { kind: 'camera', key: 'camera:1' }] });
    // A name that finds nothing is refused as a key the station has not, with what there is to name.
    const refused = call('layout.set', { row: [{ kind: 'bench' }, { kind: 'camera', key: 'Camera 9' }] }, at);
    expect(refused.ok === false && refused.error.problems).toEqual(['the station has no camera Camera 9', 'there is no station camera "Camera 9" on site arc; its station cameras are Camera 1']);
    const unmoved = call('layout.apply', { op: 'remove', kind: 'robot', key: 'the middle arm' }, at);
    expect(unmoved.ok === false && unmoved.error.problems).toEqual(['nothing on the screen is robot the middle arm', 'there is no robot "the middle arm" on site arc; its robots are SO-101 follower, SO-101 leader']);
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
    expect(result(call('layout.get', null, at)).default).toBe(true);
  });

  it('applies edits one at a time, and a change is taken back by restoring to the number before it', () => {
    const at = world();
    expect(changed(call('layout.apply', { op: 'resize', kind: 'bench', weight: 1 }, at)).receipt.change).toBe(1);
    const resized = layoutOf(at).tree;
    expect(resized.column[0].column[0].row[0]).toEqual({ kind: 'bench', weight: 1 });
    // Several edits in one call are one change.
    const moved = changed(call('layout.apply', { edits: [{ op: 'remove', kind: 'timeline' }, { op: 'place', component: { kind: 'timeline' }, side: 'below' }] }, at)).receipt;
    expect(moved.change).toBe(2);
    const rearranged = layoutOf(at).tree;
    expect(rearranged).toEqual({
      column: [{ column: [{ row: [{ kind: 'bench', weight: 1 }, { kind: 'camera', key: 'camera:1', weight: 1 }], weight: 3 }, { kind: 'signals', min: 142 }] }, { kind: 'timeline' }],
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

  it('is refused an edit that changes nothing, or names what is not there, and told why', () => {
    const at = world();
    expect(call('layout.apply', { op: 'resize', kind: 'camera', key: 'camera:9', weight: 2 }, at)).toEqual({
      ok: false,
      error: { message: 'nothing in the tree was changed', problems: ['nothing on the screen is camera camera:9'] },
    });
    expect(call('layout.apply', { edits: [] }, at).ok).toBe(false);
    // A robot the station does not have cannot be placed, even by an edit that otherwise could be made.
    expect(call('layout.apply', { op: 'place', component: { kind: 'robot', key: 'bus:Z|9' }, side: 'right' }, at)).toEqual({
      ok: false,
      error: { message: 'the tree was not changed: some of what the edits name cannot be placed', problems: ['the station has no robot bus:Z|9'] },
    });
    expect(at.tree()).toBeNull();
  });

  it('changes the tree where an edit could mostly be made, and says what it could not', () => {
    const at = world();
    const said = changed(call('layout.apply', { op: 'resize', kind: 'bench', weight: 1, colour: 'red' }, at));
    expect(said.warnings).toEqual(['"resize" takes op, kind, key, site, weight, min; not "colour"']);
    expect(said.words).toContain('Not everything asked for was done: "resize" takes op, kind, key, site, weight, min; not "colour".');
    expect(JSON.parse(JSON.stringify(treeToJson(at.tree()!))).column[0].column[0].row[0]).toEqual({ kind: 'bench', weight: 1 });
  });

  it('gives the bench camera an orbit, read from what the agent wrote, with what was wrong with it', () => {
    const at = world();
    const said = changed(call('bench.orbit', { points: ['overhead', { name: 'the lamp', azimuth: 40, elevation: 20, distance: 0.5, target: { robot: 'bus:A|0' } }], dwell: 6 }, at));
    // The receipt names the view and the camera the orbit went to, and when the camera reaches its first point: the orbit itself is read with views.list.
    expect(said.receipt).toMatchObject({ doneAtMs: said.receipt.atMs + 2000, changed: [{ site: 'arc', view: 'default', camera: 'main' }] });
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
    const mended = changed(call('bench.orbit', { points: ['front', 'side'], speed: 3 }, at));
    expect(mended.problems).toEqual(['an orbit has points, dwell, travel, loop and repeat; not "speed"', 'point 2: "side" is not a viewpoint; the named ones are front-right, front, front-left, right, overhead, behind']);
    expect(at.site()!.views().cameras().find((entry) => entry.name === 'main')!.orbit.points).toHaveLength(1);
  });

  it('gives the bench camera a default orbit by its preset name', () => {
    const at = world();
    const main = () => orbitToJson(at.site()!.views().cameras().find((entry) => entry.name === 'main')!.orbit) as Record<string, any>;
    changed(call('bench.orbit', { preset: 'overview' }, at));
    expect(main().points.map((point: { name: string }) => point.name)).toEqual(['front right', 'front', 'front left']);
    expect(main()).toMatchObject({ dwell: 9, travel: 2.4, loop: true, repeat: 'forever' });
    changed(call('bench.orbit', { preset: 'close' }, at));
    expect(main().points[0]).toMatchObject({ distance: 0.7 });
    // The same orbit again changes nothing: there is no receipt, and the answer says so.
    expect(result(call('bench.orbit', { preset: 'close' }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.', problems: [] });
    expect(at.changes().latest).toBe(2);
  });

  it('lists a site\'s views and cameras, defines a named camera, and keeps main', async () => {
    const at = world();
    const listed = result(await viewsCall('views.list', null, at));
    expect(listed.sites[0].views).toEqual([{ view: 'default', camera: 'main', rect: null, frustums: null }]);
    expect(listed.sites[0].cameras.map((camera: { name: string }) => camera.name)).toEqual(['main']);

    const set = changed(await viewsCall('views.camera', { camera: 'close', orbit: { preset: 'close' } }, at));
    expect(set.receipt.changed).toEqual([{ site: 'arc', camera: 'close', said: 'made' }]);
    expect(set.problems).toEqual([]);
    expect((await camerasOf(at)).map((camera) => camera.name)).toEqual(['main', 'close']);

    // A view that is not there, a camera that is not there, and main that must stay.
    expect(await viewsCall('views.view', { view: 'nope' }, at)).toMatchObject({ ok: false, error: { message: expect.stringContaining('there is no view "nope"') } });
    expect(await viewsCall('views.view', { view: 'default', camera: 'nope' }, at)).toMatchObject({ ok: false, error: { message: expect.stringContaining('there is no camera "nope"') } });
    expect(await viewsCall('views.remove', { camera: 'main' }, at)).toMatchObject({ ok: false, error: { message: expect.stringContaining('main camera stays') } });

    // Nothing uses close: it may go. A cinematic shot becomes an orbit round its subject.
    expect(changed(await viewsCall('views.remove', { camera: 'close' }, at)).receipt.changed).toEqual([{ site: 'arc', camera: 'close', said: 'taken out' }]);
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
    expect(set.problems).toEqual(['point 2 (gone) looks at the middle of the bench: there is no robot "bus:Z|9" on site arc; its robots are SO-101 follower, SO-101 leader']);
    expect((await camerasOf(at)).map((camera) => camera.name)).toContain('close');
    // A target may name the robot with its site, as the scene does.
    expect(changed(await viewsCall('views.camera', { camera: 'close', orbit: { points: [{ azimuth: 0, elevation: 20, target: 'arc:bus:A|1' }] } }, at)).problems).toEqual([]);
    const shot = changed(await viewsCall('views.camera', { camera: 'hero', shot: { shot: 'arc', subject: 'bus:Q|1' } }, at));
    // One line for each of its points, every one of which looks at the subject.
    expect(shot.problems!.length).toBeGreaterThan(1);
    expect(shot.problems!.every((line: string) => line.includes('looks at the middle of the bench: there is no robot "bus:Q|1" on site arc'))).toBe(true);
    const orbit = changed(call('bench.orbit', { points: [{ azimuth: 0, elevation: 20, target: 'bus:Z|9' }] }, at));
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
    // The bench's own camera takes the same, and a shot its subject.
    expect(changed(call('bench.orbit', { points: [{ azimuth: 0, elevation: 20, target: { robot: 'SO-101 follower', link: 'gripperframe' } }] }, at)).problems).toEqual([]);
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
    expect(changed(call('bench.orbit', { points: [{ azimuth: 0, elevation: 20, target: { link: 'wrist' } }] }, at)).problems).toEqual(['point 1: target: "link" is a link of a robot, and no robot is named: "robot" is its label or its key']);
  });

  it('reports what a view has in frame, and refuses a view it does not show', async () => {
    const at = world();
    const seen = result(await viewsCall('views.visibility', { view: 'default', samples: 8 }, at));
    expect(seen).toMatchObject({ site: 'arc', view: 'default', samples: 8, objects: [], overall: 0 });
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
    const said = result(call('bench.describe'));
    expect(said.words).toBe('two arms, laid out by default');
    expect(said.robots.map((robot: { key: string; origins: { label: string; place: string } }) => [robot.key, robot.origins.label, robot.origins.place])).toEqual([
      ['bus:A|0', 'default', 'default'],
      ['bus:A|1', 'default', 'default'],
    ]);
    // Whether a change to it can be taken back is not said: any can, with console.restore.
    expect(said).not.toHaveProperty('canUndo');
    expect(said).not.toHaveProperty('canRedo');
  });

  it('says what a thing is or where it stands, one operation at a time, and takes it back by restoring to the number before', () => {
    const at = world();
    // The answer is the change's receipt, with what could not be made: the bench as it stands is a read's.
    expect(result(call('bench.apply', { op: 'set', key: 'bus:A|0', change: { label: 'the left arm', place: { at: { x: -0.4, y: 0, z: 0 }, front: { x: 1, y: 0, z: 0 } } } }, at))).toEqual({
      receipt: { change: 1, by: 'agent', atMs: expect.any(Number), doneAtMs: expect.any(Number), changed: [{ site: 'arc', said: 'the bench was said anew' }] },
      words: 'Change 1: arc: the bench was said anew.',
      problems: [],
    });
    const named = benchOf(at);
    expect(named.robots[0]).toMatchObject({
      key: 'bus:A|0',
      label: 'the left arm',
      place: { on: 'bench', link: null, at: { x: -0.4, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, front: { x: 1, y: 0, z: 0 } },
      origins: { label: 'config', place: 'config' },
    });
    // What cannot be made is said, and the rest stands.
    const mixed = changed(call('bench.apply', { operations: [{ op: 'spin' }, { op: 'set', key: 'bus:A|1', change: { label: 'the right arm' } }] }, at));
    expect(mixed.problems).toEqual(['operation 1: "spin" is not an operation']);
    expect(mixed.words).toBe('Change 2: arc: the bench was said anew. Not everything asked for was done: operation 1: "spin" is not an operation.');
    expect(benchOf(at).robots[1].label).toBe('the right arm');
    // Taken back: the bench as it stood after the change before, in a change of its own that says whose it put back.
    const undone = changed(call('console.restore', { to: mixed.receipt.change - 1 }, at)).receipt;
    expect(undone).toMatchObject({ change: 3, changed: [{ site: 'arc', said: 'what is said of its bench is back as after change 1; altered since by change 2 (the agent)' }] });
    const back = benchOf(at);
    expect(back.robots[1].label).toBe('SO-101 leader');
    expect(back.robots[0].label).toBe('the left arm');
    // And the restore taken back, by the number before it.
    changed(call('console.restore', { to: undone.change - 1 }, at));
    expect(benchOf(at).robots[1].label).toBe('the right arm');
    // As found, nothing is said of the bench; and from there, there is nothing to put back.
    expect(changed(call('console.restore', { to: 0 }, at)).receipt.changed).toEqual([
      { site: 'arc', said: 'what is said of its bench is back as found; altered since by change 1 (the agent), change 2 (the agent), change 3 (the agent) and change 4 (the agent)' },
    ]);
    expect(benchOf(at).robots.map((robot: { label: string; origins: { label: string } }) => [robot.label, robot.origins.label])).toEqual([
      ['SO-101 follower', 'default'],
      ['SO-101 leader', 'default'],
    ]);
    expect(result(call('console.restore', { to: 0 }, at))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
  });

  it('takes a robot and a station camera by the label the bench shows, wherever an operation names one by its key', () => {
    // Catches an operation that took keys alone: "put Camera 1 on the left arm's wrist" needed two keys looked up first.
    const at = world();
    // The fake bench tells of no links, so they are read from what was said of it.
    const links = () => (at.site()!.bench() as unknown as { said(): BenchConfig }).said().links;
    changed(call('bench.apply', { op: 'set', key: 'SO-101 follower', change: { label: 'the left arm' } }, at));
    expect(benchOf(at).robots[0]).toMatchObject({ key: 'bus:A|0', label: 'the left arm' });
    // The camera by its label, on a robot by the label it has now, on a link written as a person would.
    changed(call('bench.apply', { operations: [{ op: 'setCamera', key: 'camera 1', change: { place: { on: 'the left arm', link: 'Wrist' } } }, { op: 'link', from: 'SO-101 leader', to: 'the left arm' }] }, at));
    expect(benchOf(at).cameras[0]).toMatchObject({ key: 'camera:1', place: { on: 'bus:A|0', link: 'wrist' } });
    expect(links()).toEqual([{ from: 'bus:A|1', to: 'bus:A|0' }]);
    // A name that is not there is said with what there is, in the operation's place among the others, and the rest stands.
    const mixed = changed(
      call('bench.apply', { operations: [{ op: 'set', key: 'the middle arm', change: { label: 'x' } }, { op: 'spin' }, { op: 'unlink', from: 'SO-101 leader', to: 'the left arm' }, { op: 'removeCamera', key: 'Camera 9' }] }, at),
    );
    expect(mixed.problems).toEqual([
      'operation 1: there is no robot "the middle arm" on site arc; its robots are the left arm, SO-101 leader',
      'operation 2: "spin" is not an operation',
      'operation 4: there is no station camera "Camera 9" on site arc; its station cameras are Camera 1',
    ]);
    expect(links()).toEqual([]);
    // A key is taken as it is written, on the bench or not, as before.
    expect(changed(call('bench.apply', { op: 'set', key: 'bus:Z|9', change: { label: 'not here yet' } }, at)).problems).toEqual([]);
  });

  it('is told where each camera is and which links of a robot it may be on, says it, and is refused a link the robot has not', () => {
    const at = world();
    const said = result(call('bench.describe', null, at));
    expect(said.robots.map((robot: { key: string; links: string[] }) => [robot.key, robot.links])).toEqual([
      ['bus:A|0', ['base', 'wrist', 'gripperframe']],
      // The console has no description of the other arm: it cannot say what links it has.
      ['bus:A|1', []],
    ]);
    expect(said.cameras).toEqual([expect.objectContaining({ key: 'camera:1', label: 'Camera 1', place: null, origins: { label: 'default', place: 'default', materials: 'default' } })]);
    // A link the robot has not: refused, with the ones it has, and nothing changed.
    expect(call('bench.apply', { op: 'setCamera', key: 'camera:1', change: { place: { on: 'bus:A|0', link: 'wristy' } } }, at)).toEqual({
      ok: false,
      error: { message: 'nothing on the bench was changed', problems: ['operation 1: SO-101 follower\'s description has no link "wristy"; its links are base, wrist, gripperframe'] },
    });
    // A link is one of the robot's the camera is on: on the bench, there is none.
    expect(call('bench.apply', { op: 'setCamera', key: 'camera:1', change: { place: { link: 'wrist' } } }, at).ok).toBe(false);
    const onWrist = { on: 'bus:A|0', link: 'gripperframe', up: { x: 0, y: 0, z: 1 }, front: { x: 0, y: -1, z: 0 } };
    changed(call('bench.apply', { op: 'setCamera', key: 'camera:1', change: { label: 'Wrist', place: onWrist } }, at));
    expect(benchOf(at).cameras[0]).toMatchObject({ label: 'Wrist', place: { ...onWrist, at: { x: 0, y: 0, z: 0 } }, origins: { label: 'config', place: 'config' } });
    // The way a camera was put on a robot before is refused, with the same place written as it is said now.
    const old = call('bench.apply', { op: 'setCamera', key: 'camera:1', change: { mountedOn: 'bus:A|0', mount: { link: 'wrist', at: { x: 0, y: 0.02, z: 0 } } } }, at);
    expect(old.ok === false && old.error.problems).toEqual([
      'operation 1: a camera is placed as a robot is, with "place"; "mountedOn" and "mount" are no more: written so, this one is { "place": {"on":"bus:A|0","link":"wrist","at":{"x":0,"y":0.02,"z":0}} }',
    ]);
    const stood = changed(call('bench.apply', { op: 'setCamera', key: 'camera:1', change: { place: { at: { x: 1.1, y: 0.5, z: 0.7 }, front: { x: -1, y: -0.5, z: -0.6 } } } }, at)).receipt;
    expect(benchOf(at).cameras[0].place).toMatchObject({ on: 'bench', link: null, at: { x: 1.1, y: 0.5, z: 0.7 } });
    // Back as before it was stood on the bench: on the arm's link again.
    changed(call('console.restore', { to: stood.change - 1 }, at));
    expect(benchOf(at).cameras[0]).toMatchObject({ place: { on: 'bus:A|0', link: 'gripperframe' } });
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

  it('is refused where nothing on the bench changed, and told why', () => {
    const at = world();
    expect(call('bench.apply', { op: 'spin' }, at)).toEqual({
      ok: false,
      error: { message: 'nothing on the bench was changed', problems: ['operation 1: "spin" is not an operation'] },
    });
    expect(call('bench.apply', { operations: [] }, at).ok).toBe(false);
    // Nothing was changed, so no change was made: there is none to go back from.
    expect(at.changes().latest).toBe(0);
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
    const arc = base.site()!;
    // The other site's fakes note their changes in the one log, as its own.
    const note: Note = (made, how) => void base.changes().record({ ...made, site: 'bench-b' }, how);
    const otherBench = fakeBench(null, note);
    base.alsoBench('bench-b', otherBench);
    const otherViews = fakeViews(note, 'bench-b');
    const other: SiteWorld = { id: 'bench-b', label: 'bench-b.lan', station: () => lab, bench: () => otherBench, servos: fakeServos, views: () => otherViews, signals: fakeSignals };
    return {
      ...base,
      sites: () => [arc, other],
      site: (id?: string) => (id === undefined || id === arc.id ? arc : id === other.id ? other : null),
      other,
    };
  }

  it('are all told of in console.describe, each by its id, and a call that names no site is the first site', () => {
    const said = result(call('console.describe', null, two()));
    expect(said.sites.map((site: { id: string; label: string; endpoint: string }) => [site.id, site.label, site.endpoint])).toEqual([
      ['arc', 'bench-a.lan', 'bench-a.lan:8889'],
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
    expect(result(call('bench.describe', null, two())).site).toBe('arc');
    expect(result(call('bench.describe', null, two(), 'bench-b')).site).toBe('bench-b');
  });

  it('are worked one at a time by the calls about a bench: the one named, or else the first', () => {
    const at = two();
    const named = changed(call('bench.apply', { op: 'set', key: 'bus:A|0', change: { label: 'the arm by the window' } }, at, 'bench-b')).receipt;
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
    const first = changed(call('bench.apply', { op: 'set', key: 'bus:A|1', change: { label: 'the leader' } }, at)).receipt;
    expect(first.changed.map((one) => one.site)).toEqual(['arc']);
    expect(benchOf(at).robots[1].label).toBe('the leader');
    expect(benchOf(at, 'bench-b').robots[0].label).toBe('the arm by the window');
  });

  it('refuse a site the console does not show, in words that say which it does', () => {
    expect(call('bench.describe', null, two(), 'field')).toEqual({ ok: false, error: { message: 'there is no site "field"; the console shows several: arc, bench-b' } });
    expect(call('bench.apply', { op: 'set', key: 'bus:A|0', change: { label: 'the arm' } }, world(), 'lab')).toEqual({ ok: false, error: { message: 'there is no site "lab"; the console shows one: arc' } });
    // A console with no site connected.
    const none = world();
    expect(call('bench.describe', null, { ...none, sites: () => [], site: () => null })).toEqual({ ok: false, error: { message: 'there is no site connected; the console shows no site' } });
  });

  it('place a component in a site by its id, resolve its key in that site, and refuse a site that is not shown', () => {
    const at = two();
    // Each site's own bench, timeline and robot, the same robot key in both.
    const tree = { row: [
      { column: [{ kind: 'bench', site: 'arc' }, { kind: 'robot', key: 'bus:A|1', site: 'arc' }, { kind: 'timeline', site: 'arc' }] },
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
    expect(nowhere.ok === false && nowhere.error.problems).toEqual(['there is no site "field"; the console shows several: arc, bench-b']);
    // The same component twice in one site is refused; once in each site is not.
    const twice = call('layout.set', { row: [{ kind: 'bench', site: 'arc' }, { kind: 'bench', site: 'arc' }] }, at);
    expect(twice.ok === false && twice.error.problems).toEqual(['[arc] bench is named twice; the first of them is the one shown']);
  });

  it('are edited where an edit names their site, and a site left out is the first site', () => {
    const at = two();
    const set = changed(call('layout.set', { row: [{ kind: 'bench', site: 'arc' }, { kind: 'bench', site: 'bench-b' }] }, at));
    expect(set.warnings).toBeUndefined();
    // An edit that names no site is the first site's.
    changed(call('layout.apply', { op: 'options', kind: 'bench', options: { orbit: { points: ['front'] } } }, at));
    expect(layoutOf(at).tree).toMatchObject({ row: [{ kind: 'bench', site: 'arc', options: { orbit: { points: ['front'] } } }, { kind: 'bench', site: 'bench-b' }] });
    changed(call('layout.apply', { op: 'options', kind: 'bench', site: 'bench-b', options: { orbit: { points: ['overhead'] } } }, at));
    expect(layoutOf(at).tree).toMatchObject({ row: [{ kind: 'bench', site: 'arc', options: { orbit: { points: ['front'] } } }, { kind: 'bench', site: 'bench-b', options: { orbit: { points: ['overhead'] } } }] });
    // The second site's camera goes round its own bench when asked, and the receipt says whose it was.
    const orbit = changed(call('bench.orbit', { points: ['behind'] }, at, 'bench-b'));
    expect(orbit.receipt.changed).toEqual([{ site: 'bench-b', view: 'default', camera: 'main', said: 'looks through main' }]);
    expect(at.site('bench-b')!.views().cameras().find((entry) => entry.name === 'main')!.orbit).toMatchObject({ points: [{ name: 'behind' }] });
    // An edit for a bench of a site there is none of changes nothing, and is refused with the reason.
    const nowhere = call('layout.apply', { op: 'resize', kind: 'bench', site: 'field', weight: 2 }, at);
    expect(nowhere).toEqual({ ok: false, error: { message: 'nothing in the tree was changed', problems: ['nothing on the screen is bench'] } });
  });

  it('warn of a site the tree places nowhere, where the console shows several', () => {
    const at = two();
    // The first site's components need not name it.
    const firstOnly = changed(call('layout.set', { row: [{ kind: 'bench' }] }, at));
    expect(firstOnly.warnings).toEqual(['site "bench-b" is placed nowhere: its components are placed with {"site":"bench-b"}']);
    const secondOnly = changed(call('layout.set', { row: [{ kind: 'bench', site: 'bench-b' }] }, at));
    expect(secondOnly.warnings).toEqual(['site "arc" is placed nowhere: its components are placed with {"site":"arc"}']);
    const both = changed(call('layout.set', { row: [{ kind: 'bench' }, { kind: 'bench', site: 'bench-b' }] }, at));
    expect(both.warnings).toBeUndefined();
    // With one site there is nothing to warn of.
    expect(changed(call('layout.set', { row: [{ kind: 'bench' }] }, world())).warnings).toBeUndefined();
  });

  it('seek the sites to one moment of the console\'s clock, every site where none is named, and say each timeline after', () => {
    sought.length = 0;
    const both = world(['bench-b']);
    const said = changed(call('sites.seek', { toMs: 1_760_000_030_000 - 52 }, both));
    expect(sought).toEqual([{ seek: [1_760_000_030_000 - 52, ['arc', 'bench-b']], live: null }]);
    // One change of both sites' timelines; each timeline after is read with console.describe.
    expect(said.receipt.changed.map((one) => one.site)).toEqual(['arc', 'bench-b']);
    expect(result(call('console.describe', null, both)).sites[1].recording).toMatchObject({ follow: false, cursorMs: 1_760_000_030_000, clockOffsetMs: 52, extent: { startMs: 1_759_999_000_000, endMs: 1_760_000_060_000 } });
    expect(said).not.toHaveProperty('warnings');
    // Named sites: in the order named, once each; a site there is not is said beside the answer, and the rest are sought all the same.
    sought.length = 0;
    const at = world(['bench-b', 'field']);
    const named = changed(call('sites.seek', { toMs: 5, sites: ['arc', 'field', 'arc', 'nowhere', 4] }, at));
    expect(sought).toEqual([{ seek: [5, ['arc', 'field']], live: null }]);
    expect(named.receipt.changed.map((one) => one.site)).toEqual(['arc', 'field']);
    expect(named.warnings).toEqual([
      'there is no site "nowhere"; the console shows several: arc, bench-b, field',
      'there is no site 4; the console shows several: arc, bench-b, field',
      "field could not go there: its window runs from 1760000000000 to 1760000060000 on its station's clock, and its cursor stands at 1760000031000",
    ]);
    // What is wrong is said in words, and nothing is sought.
    sought.length = 0;
    expect(call('sites.seek', { toMs: 'soon' }, at)).toEqual({ ok: false, error: { message: '"toMs" is a moment on the console\'s clock, in milliseconds since the epoch' } });
    expect(call('sites.seek', { toMs: Number.POSITIVE_INFINITY }, at).ok).toBe(false);
    expect(call('sites.seek', { toMs: 5, sites: 'arc' }, at)).toEqual({ ok: false, error: { message: '"sites" is a list of the ids of sites' } });
    const empty = { ...at, sites: () => [], site: () => null };
    expect(call('sites.seek', { toMs: 5 }, empty)).toEqual({ ok: false, error: { message: 'there is no site to seek; the console shows no site' } });
    expect(sought).toEqual([]);
    // A site the console has not: nothing of it is sought, and only it is refused.
    expect(call('sites.seek', { toMs: 5, sites: ['nowhere'] }, at)).toEqual({ ok: false, error: { message: 'there is no site to seek; the console shows several: arc, bench-b, field' } });
    expect(sought).toEqual([]);
  });

  it('seek to a moment said as seconds ago, counted on the console\'s clock as the seek is made', () => {
    sought.length = 0;
    const at = { ...world(['bench-b']), changes: () => new ChangeLog(() => T0) };
    expect(call('sites.seek', { ago: 30 }, at).ok).toBe(true);
    expect(call('sites.seek', { ago: 0.25, sites: ['bench-b'] }, at).ok).toBe(true);
    expect(sought).toEqual([
      { seek: [T0 - 30_000, ['arc', 'bench-b']], live: null },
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
    expect(call('sites.seek', { sites: ['arc'] }, at)).toEqual(refused);
    expect(call('sites.seek', { toMs: 5, ago: 5 }, at)).toEqual(refused);
    expect(call('sites.seek', { atMs: 1_760_000_000_000 }, at)).toEqual(refused);
    expect(call('sites.seek', { atMs: 1_760_000_000_000, toMs: 5 }, at)).toEqual(refused);
    expect(sought).toEqual([]);
  });

  it('say where a site\'s cursor stands when its window could not reach the moment asked for', () => {
    const base = world();
    const arc = base.site()!;
    // The lab's timeline stays where it is whatever is asked of the world, as a timeline does whose recording has not the stretch.
    const stuck: StationForAgent = { ...station, endpoint: 'bench-b.lan:8889', recording: { ...station.recording, follow: false, cursorMs: 1_760_000_050_000, window: { startMs: 1_760_000_050_000, endMs: 1_760_000_110_000 }, clockOffsetMs: 0 } };
    const heldViews = fakeViews();
    const held: SiteWorld = { id: 'bench-b', label: 'bench-b.lan', station: () => stuck, bench: () => fakeBench(), servos: fakeServos, views: () => heldViews, signals: fakeSignals };
    const at = { ...base, sites: () => [arc, held], site: (id?: string) => (id === undefined || id === 'arc' ? arc : id === 'bench-b' ? held : null), seek: () => undefined };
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
    expect(sought).toEqual([{ seek: null, live: ['arc', 'bench-b', 'field'] }]);
    expect(said.receipt.changed.map((one) => one.site)).toEqual(['arc', 'bench-b', 'field']);
    expect(said).not.toHaveProperty('warnings');
    sought.length = 0;
    const named = changed(call('sites.live', { sites: ['field', 'nowhere'] }, at));
    expect(sought).toEqual([{ seek: null, live: ['field'] }]);
    expect(named.receipt.changed.map((one) => one.site)).toEqual(['field']);
    expect(named.warnings).toEqual(['there is no site "nowhere"; the console shows several: arc, bench-b, field']);
    expect(call('sites.live', { sites: 'arc' }, at)).toEqual({ ok: false, error: { message: '"sites" is a list of the ids of sites' } });
    expect(call('sites.live', { sites: ['nowhere'] }, at)).toEqual({ ok: false, error: { message: 'there is no site to return to live; the console shows several: arc, bench-b, field' } });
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
    expect(call('sites.remove', null, at)).toEqual({ ok: false, error: { message: 'name the site to remove, as "site"; the console shows one: arc' } });
    expect(changed(call('sites.remove', null, at, ' arc ')).receipt).toMatchObject({ change: 2, changed: [{ site: 'arc', said: 'taken out of the console' }] });
    expect(at.removed).toEqual(['arc']);
    expect(call('sites.remove', null, at, 'nowhere')).toEqual({ ok: false, error: { message: 'there is no site "nowhere"; the console shows one: arc' } });
  });

  it('tell of each site\'s recording in console.describe: whether it follows, its window, its cursor, its extent and its clock\'s offset', () => {
    const said = result(call('console.describe', null, two()));
    expect(said.sites.map((one: { recording: unknown }) => one.recording)).toEqual([station.recording, lab.recording]);
    expect(said.sites[0].recording.clockOffsetMs).toBe(12);
  });
});

describe('when an answer is, and what state it shows', () => {
  const shown = { nowMs: 1_760_000_000_000, change: 3, drawn: 3 };
  const behind = { nowMs: 1_760_000_000_000, change: 3, drawn: 1 };

  it('is carried by every answer, a read, a change and a refusal alike', () => {
    expect(stamped({ ok: true, result: { site: 'arc' } }, shown)).toEqual({ ok: true, result: { site: 'arc' }, console: shown });
    expect(stamped({ ok: true, result: [1, 2] }, shown)).toEqual({ ok: true, result: [1, 2], console: shown });
    expect(stamped({ ok: false, error: { message: 'there is no change to take back' } }, behind)).toEqual({ ok: false, error: { message: 'there is no change to take back' }, console: behind });
  });

  it('is said in the words of an answer that has words, where the screen has not drawn the latest change', () => {
    expect(stamped({ ok: true, result: { words: 'One lane.', site: 'arc' } }, behind)).toEqual({
      ok: true,
      result: { words: 'One lane.\nThe screen shows change 1: change 3 is not drawn yet.', site: 'arc' },
      console: behind,
    });
    // Where the screen shows the latest change there is nothing to add.
    expect(stamped({ ok: true, result: { words: 'One lane.' } }, shown)).toEqual({ ok: true, result: { words: 'One lane.' }, console: shown });
  });
});
