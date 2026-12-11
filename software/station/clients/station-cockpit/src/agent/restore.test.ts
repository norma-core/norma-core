import { describe, expect, it, vi } from 'vitest';
import { History, NormFsClient, type Frame } from '@normacore/station-client';
import { MockStation, appendSyntheticFrame } from '@normacore/station-client/testing';
import { ConsoleModel } from '../console/model.svelte.ts';
import { SiteModel } from '../console/site.svelte.ts';
import { ChangeLog } from '../console/changes.ts';
import { StationSession } from '../session/station.svelte.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import { TimeAxis } from '../timeline/model.ts';
import { agentWorld } from './link.ts';
import { callAgent, type AgentAnswer, type World } from './methods.ts';
import { signalsCall } from './signals.ts';
import { viewsCall } from './views.ts';

/**
 * `console.restore` over the console itself: the calls an agent makes are
 * answered from a console's own model, as the link answers them, and what
 * was put back is read with the reads an agent has. What the model puts
 * back and how it says it is tried beside the model
 * (`console/model.test.ts`); here it is the way back as an agent goes it.
 */

const BASE = 1_760_000_000_000;
const CPU = 'system#data.cpu[0].usage';
const TREE = { row: [{ kind: 'timeline' }, { kind: 'signals', weight: 2 }] };
const GAUGE = { name: 'restore-gauge', what: 'how warm the servos of one arm are', of: 'robot', parts: { bars: { bus: '$key', field: 'temperature', max: 80 } } };

/** The first `count` synthetic frames of a mock station, read back as the live feed delivers them: four signals of the station's own. */
async function readFrames(count: number): Promise<Frame[]> {
  const station = new MockStation();
  for (let n = 0; n < count; n += 1) {
    appendSyntheticFrame(station, n);
  }
  const client = new NormFsClient((bytes) => {
    for (const response of station.handle(bytes)) {
      queueMicrotask(() => client.handle(response));
    }
    return true;
  });
  await client.open();
  return new History(client).readFrames(Array.from({ length: count }, (_, n) => BigInt(n)));
}

/** A console of one site, whose station has shown forty frames of itself and recorded two hundred seconds, and the link's world over it. */
async function consoleOf() {
  const session = new StationSession();
  for (const frame of await readFrames(40)) {
    (session as unknown as { onFrame(frame: Frame): void }).onFrame(frame);
  }
  const timeline = new Timeline(vi.fn());
  const recorded = new TimeAxis(Array.from({ length: 21 }, (_, at) => ({ id: BigInt(at), timeMs: BASE + at * 10_000 })));
  timeline.overview = { first: 0n, last: 20n, axis: recorded, buckets: 2, activity: new Uint8Array(2), families: new Uint8Array(2), startups: [] };
  timeline.noteFrame({ id: 20n, timeMs: BASE + 200_000 });
  const site = new SiteModel('bench-a', 'bench-a.lan', 'ws://bench-a.lan', session, timeline);
  const model = new ConsoleModel([site], new ChangeLog());
  const world = agentWorld(model);
  /** A call as the link routes it. */
  const call = async (method: string, params: unknown = null): Promise<AgentAnswer> =>
    method.startsWith('views.') ? viewsCall(method, params, world) : method.startsWith('signals.') ? signalsCall(method, params, world) : callAgent(method, params, world);
  return { model, site, session, world, call };
}

const result = (answer: AgentAnswer): Record<string, any> => {
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  return (answer as { result: Record<string, any> }).result;
};

/** What the reads an agent has say of the console: the tree, the site's lanes, timeline, cameras and bench, and the library's own kinds. */
async function read(world: World, call: (method: string, params?: unknown) => Promise<AgentAnswer>) {
  const layout = result(await call('layout.get', { detail: 'full' }));
  const [site] = result(await call('console.describe', { detail: 'full' })).sites;
  const views = result(await call('views.list'));
  const bench = result(await call('bench.describe', { detail: 'full' }));
  const library = result(await call('library.list', { detail: 'full' }));
  return {
    tree: layout.tree,
    default: layout.default,
    lanes: site.lanes.map((lane: { id: string }) => lane.id),
    lanesAutomatic: site.lanesAutomatic,
    follow: site.recording.follow,
    cursorMs: site.recording.cursorMs,
    cameras: views.sites[0].cameras,
    // What was said of the bench is of a robot the mock station does not report: the bench notes that it keeps it.
    bench: bench.notes,
    kinds: library.kinds.filter((kind: { defined: boolean }) => kind.defined).map((kind: { kind: string }) => kind.kind),
    sites: world.sites().map((one) => one.id),
  };
}

describe('the one way back, as an agent goes it', () => {
  it('puts it all back as found after changes to every part, and reads as at the start', async () => {
    const { session, world, call } = await consoleOf();
    const start = await read(world, call);
    expect(start).toMatchObject({ default: true, lanesAutomatic: true, follow: true, kinds: [], cameras: [{ name: 'main' }] });
    expect(start.lanes).toHaveLength(4);

    expect(result(await call('layout.set', TREE)).receipt.change).toBe(1);
    expect(result(await call('bench.set', { thing: 'bus:5A00000001', label: 'Lamp' })).receipt.change).toBe(2);
    expect(result(await call('views.camera', { camera: 'top', orbit: 'overhead' })).receipt.change).toBe(3);
    expect(result(await call('signals.pin', { signal: CPU, only: true })).receipt.change).toBe(4);
    expect(result(await call('sites.seek', { toMs: BASE + 50_000 })).receipt.change).toBe(5);
    expect(result(await call('component.define', GAUGE)).receipt.change).toBe(6);
    // A person at the screen, meanwhile.
    session.unpin(CPU);
    const changed = await read(world, call);
    expect(changed).toMatchObject({ default: false, tree: TREE, lanes: [], lanesAutomatic: false, follow: false, kinds: ['restore-gauge'] });
    expect(changed.bench).not.toEqual(start.bench);
    expect(changed.cameras.map((camera: { name: string }) => camera.name)).toEqual(['main', 'top']);

    const back = result(await call('console.restore', { to: 0 }));
    expect(back.receipt).toMatchObject({ change: 8, by: 'agent' });
    expect(back.receipt.changed.map((one: { said: string }) => one.said)).toEqual([
      'the panels are back as found; altered since by change 1 (the agent)',
      'taken out again, as found; altered since by change 3 (the agent)',
      'out of the library again, as found; altered since by change 6 (the agent)',
      'what is said of its bench is back as found; altered since by change 2 (the agent)',
      // The lanes were the agent's, and then a person's.
      "the console's choice again, as found: data.memory.usedBytes, data.cpu[0].usage, data.cpu[1].usage and data.memory.totalBytes now, which may not be what it chose then; altered since by change 4 (the agent) and change 7 (a person)",
      'its timeline is back as found; altered since by change 5 (the agent)',
    ]);
    expect(back.words).toMatch(/^Change 8: the panels are back as found; altered since by change 1 \(the agent\); bench-a, camera top: taken out again, as found;/);
    expect(back).not.toHaveProperty('warnings');
    expect(await read(world, call)).toEqual(start);
  });

  it('takes one change back by restoring to the number before it, and puts back what a restore undid by restoring to the number before the restore', async () => {
    const { world, call } = await consoleOf();
    result(await call('layout.set', TREE));
    const pinned = result(await call('signals.pin', { signal: CPU, only: true })).receipt;
    const after = await read(world, call);
    // The lanes alone go back: the tree was set before the change taken back, and stays.
    const undone = result(await call('console.restore', { to: pinned.change - 1 })).receipt;
    expect(undone.changed).toMatchObject([{ site: 'bench-a', said: "the console's choice again, as after change 1: data.memory.usedBytes, data.cpu[0].usage, data.cpu[1].usage and data.memory.totalBytes now, which may not be what it chose then; altered since by change 2 (the agent)" }]);
    expect(await read(world, call)).toMatchObject({ tree: TREE, lanesAutomatic: true });
    // There is no redo: the restore is a change, and the number before it is how the console stood before it.
    const redone = result(await call('console.restore', { to: undone.change - 1 })).receipt;
    expect(redone).toMatchObject({ change: 4, by: 'agent', changed: [{ site: 'bench-a', lanes: [CPU], said: 'back as after change 2, showing data.cpu[0].usage; altered since by change 3 (the agent)' }] });
    expect(await read(world, call)).toEqual(after);
    // The latest change is how the console stands: going back to it alters nothing.
    expect(result(await call('console.restore', { to: redone.change }))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    expect(world.changes().latest).toBe(4);
  });

  it('goes back and forward by number, and a change made after going back closes nothing: what was gone back from is still there to go to', async () => {
    const { world, call } = await consoleOf();
    const EVEN = { row: [{ kind: 'timeline' }, { kind: 'signals' }] };
    const STACKED = { column: [{ kind: 'signals' }, { kind: 'timeline' }] };
    const treeNow = async (): Promise<unknown> => (await read(world, call)).tree;
    const first = result(await call('layout.set', TREE)).receipt.change;
    const second = result(await call('layout.set', EVEN)).receipt.change;
    expect([first, second]).toEqual([1, 2]);
    // Back one, and forward again: each a change, by the number of the arrangement gone to.
    result(await call('console.restore', { to: first }));
    expect(await treeNow()).toEqual(TREE);
    result(await call('console.restore', { to: second }));
    expect(await treeNow()).toEqual(EVEN);
    // Back, and another way on from there. Where changes were taken back and put again one by one, the tree gone back from would be out of reach now.
    result(await call('console.restore', { to: first }));
    expect(result(await call('layout.set', STACKED)).receipt.change).toBe(6);
    // It is not: every arrangement the log keeps is one to go to, whatever was done after it; and the receipt says all that was done to the tree since.
    expect(result(await call('console.restore', { to: second })).receipt.changed).toEqual([
      { said: 'the panels are back as after change 2; altered since by change 3 (the agent), change 4 (the agent), change 5 (the agent) and change 6 (the agent)' },
    ]);
    expect(await treeNow()).toEqual(EVEN);
    // Setting what is shown already changes nothing, and is nothing to go back from.
    expect(result(await call('layout.set', EVEN))).toEqual({ words: 'Nothing changed: the console was already as asked.' });
    expect(world.changes().latest).toBe(7);
  });

  it('refuses a change not made yet, and one a later change of its run took the place of, saying which is kept', async () => {
    const { world, call } = await consoleOf();
    expect(await call('console.restore', { to: 3 })).toEqual({ ok: false, error: { message: 'there is no change 3 yet: the latest is 0' } });
    // Two seeks within a second are one gesture: the log keeps what it came to.
    result(await call('layout.set', TREE));
    result(await call('sites.seek', { toMs: BASE + 50_000 }));
    const second = result(await call('sites.seek', { toMs: BASE + 60_000 })).receipt;
    expect(second.change).toBe(3);
    expect(await call('console.restore', { to: 2 })).toEqual({ ok: false, error: { message: 'change 2 is no longer kept: change 3, of the same gesture, took its place; the one kept before it is 1' } });
    expect(result(await call('console.restore', { to: 1 })).receipt.changed).toEqual([{ site: 'bench-a', said: 'its timeline is back as after change 1; altered since by change 3 (the agent)' }]);
    expect(world.changes().latest).toBe(4);
  });

  it('leaves a site attached since as it is, and says so in its words and in warnings', async () => {
    const { model, world, call } = await consoleOf();
    result(await call('layout.set', TREE));
    const field = new SiteModel('field', 'field.lan', 'ws://field.lan', new StationSession(), new Timeline(vi.fn()));
    (model as unknown as { add(site: SiteModel): void }).add(field);
    model.changes.record({ site: 'field', said: 'attached, at ws://field.lan' });
    const back = result(await call('console.restore', { to: 0 }));
    expect(back.warnings).toEqual(['site "field" was attached after the console was found: it is left as it is; going back to a change made after it was attached puts it back too']);
    expect(back.words).toBe('Change 3: the panels are back as found; altered since by change 1 (the agent). Not put back: site "field" was attached after the console was found: it is left as it is; going back to a change made after it was attached puts it back too.');
    expect(world.sites().map((site) => site.id)).toEqual(['bench-a', 'field']);
    // Taken out since: not attached again, and said.
    model.removeSite('field');
    const again = result(await call('console.restore', { to: 3 }));
    expect(again).toEqual({ words: 'Nothing changed: the console was already as asked. Not put back: site "field" has been taken out since change 3: it is not attached again.', warnings: ['site "field" has been taken out since change 3: it is not attached again'] });
    expect(world.sites().map((site) => site.id)).toEqual(['bench-a']);
  });
});
