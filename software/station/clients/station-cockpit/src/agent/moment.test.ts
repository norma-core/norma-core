import { afterEach, describe, expect, it, vi } from 'vitest';
import { History, NormFsClient, type Frame } from '@normacore/station-client';
import { MockStation, appendSyntheticFrame } from '@normacore/station-client/testing';
import type { AgentAnswer } from '../../shared/bridge.ts';
import { MOST_AHEAD_MS, MOST_HELD } from '../../shared/agent-methods.ts';
import { ChangeLog, clockOf } from '../console/changes.ts';
import { ConsoleModel } from '../console/model.svelte.ts';
import { SiteModel } from '../console/site.svelte.ts';
import { StationSession } from '../session/station.svelte.ts';
import { TimeAxis } from '../timeline/model.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import { agentScreen, agentWorld, attachAgentLink } from './link.ts';

/**
 * A change asked for a later moment, as an agent asks it: calls arrive over
 * the bridge as the main process sends them, the moment beside the
 * parameters, and are answered by the link over a console's own model. The
 * clock and the page's timer are the test's, so a second passes when it
 * says. What the holding does by itself is tried beside it (`held.test.ts`);
 * here it is the way through the link, and what the console's log, its
 * events and its answers say of it.
 */

const BASE = 1_760_000_000_000;
/** Now, as the test begins: the station has recorded two hundred seconds. */
const NOW = BASE + 200_000;
const CPU = 'system#data.cpu[0].usage';
const TREE = { row: [{ kind: 'timeline' }, { kind: 'signals', weight: 2 }] };

/** The first `count` synthetic frames of a mock station, read back as the live feed delivers them. */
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

/**
 * A console of one site whose station has recorded two hundred seconds, on
 * the clock the test moves, with the link attached to a bridge the test
 * calls through and reads the answers and the events off.
 */
async function linked() {
  const session = new StationSession();
  for (const frame of await readFrames(40)) {
    (session as unknown as { onFrame(frame: Frame): void }).onFrame(frame);
  }
  const timeline = new Timeline(vi.fn());
  const recorded = new TimeAxis(Array.from({ length: 21 }, (_, at) => ({ id: BigInt(at), timeMs: BASE + at * 10_000 })));
  timeline.overview = { first: 0n, last: 20n, axis: recorded, buckets: 2, activity: new Uint8Array(2), families: new Uint8Array(2), startups: [] };
  timeline.noteFrame({ id: 20n, timeMs: NOW });
  const site = new SiteModel('bench-a', 'bench-a.lan', 'ws://bench-a.lan', session, timeline);
  // From here the clock and the timer are the test's: the log reads the clock each time it is asked.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: NOW });
  const model = new ConsoleModel([site], new ChangeLog(() => Date.now()));

  let handler: ((call: AgentCall) => void) | null = null;
  const replies = new Map<number, AgentAnswer>();
  const events: { name: string; detail: unknown; atMs: number }[] = [];
  vi.stubGlobal('window', {
    cockpit: {
      agent: {
        onCall: (answer: (call: AgentCall) => void) => {
          handler = answer;
          return () => {
            handler = null;
          };
        },
        reply: (id: number, answer: AgentAnswer) => void replies.set(id, answer),
        event: (name: string, detail: unknown) => void events.push({ name, detail, atMs: Date.now() }),
      },
    },
  });
  const stop = attachAgentLink(agentWorld(model), agentScreen(model));
  let calls = 0;
  /** A call as the main process sends it: the site and the moment beside the parameters. No time passes while it is answered. */
  const call = async (method: string, params: unknown = null, beside: { site?: string; atMs?: unknown } = {}): Promise<AgentAnswer> => {
    calls += 1;
    const id = calls;
    handler!({ id, method, params, ...beside });
    await vi.advanceTimersByTimeAsync(0);
    expect(replies.has(id), `${method} was not answered`).toBe(true);
    return replies.get(id)!;
  };
  /** Lets time pass, and what comes due in it be made. */
  const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
  return { model, site, call, pass, events, stop, log: model.changes };
}

const result = (answer: AgentAnswer): Record<string, any> => {
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  return (answer as { result: Record<string, any> }).result;
};
const refusal = (answer: AgentAnswer): string => {
  expect(answer.ok, JSON.stringify(answer)).toBe(false);
  return (answer as { error: { message: string } }).error.message;
};

afterEach(() => {
  vi.useRealTimers();
});

describe('a change asked for a later moment, as an agent asks it', () => {
  it('lands three changes asked ahead a second apart each on its moment, in order, as the agent\'s, with the events a call made then sets off', async () => {
    const { call, pass, events, log } = await linked();
    const camera = await call('views.camera', { camera: 'top', orbit: 'overhead' }, { atMs: NOW + 1000 });
    const layout = await call('layout.set', TREE, { atMs: NOW + 2000 });
    const lanes = await call('signals.pin', { signal: CPU, only: true }, { site: 'bench-a', atMs: NOW + 3000 });
    // Each is answered at once with what is waiting, and no receipt: it has no number yet.
    expect(result(camera)).toEqual({
      waiting: { atMs: NOW + 1000, method: 'views.camera' },
      words: `Held: views.camera will be made at ${clockOf(NOW + 1000)}, in 1.0 s. It gets its number then: console.wait with no change named waits for it, and console.changes says what it changed, or why it could not be made.`,
    });
    expect(result(lanes).waiting).toEqual({ atMs: NOW + 3000, method: 'signals.pin', site: 'bench-a' });
    // Every answer says how many are held, where any is.
    expect([camera, layout, lanes].map((answer) => answer.console)).toEqual([1, 2, 3].map((waiting) => ({ nowMs: NOW, change: 0, drawn: 0, waiting })));
    expect(log.latest).toBe(0);
    expect(events).toEqual([]);

    // What is held is listed, in the order of the moments.
    const held = result(await call('console.changes'));
    expect(held.changes).toEqual([]);
    expect(held.waiting).toEqual([
      { atMs: NOW + 1000, method: 'views.camera' },
      { atMs: NOW + 2000, method: 'layout.set' },
      { atMs: NOW + 3000, method: 'signals.pin', site: 'bench-a' },
    ]);
    expect(held.words.split('\n')).toEqual([
      'No change has been made: the console is as it was found.',
      `Held until ${clockOf(NOW + 1000)}, in 1.0 s: views.camera`,
      `Held until ${clockOf(NOW + 2000)}, in 2.0 s: layout.set`,
      `Held until ${clockOf(NOW + 3000)}, in 3.0 s: signals.pin for bench-a`,
    ]);

    // Nothing before its moment; each at its own.
    await pass(999);
    expect(log.latest).toBe(0);
    await pass(1);
    expect(log.latest).toBe(1);
    await pass(2000);
    const made = result(await call('console.changes'));
    expect(made.waiting).toEqual([]);
    expect(made.changes.map((change: { change: number; by: string; atMs: number; forMs: number }) => [change.change, change.by, change.atMs, change.forMs])).toEqual([
      [1, 'agent', NOW + 1000, NOW + 1000],
      [2, 'agent', NOW + 2000, NOW + 2000],
      [3, 'agent', NOW + 3000, NOW + 3000],
    ]);
    expect(made.changes[0].changed).toMatchObject([{ site: 'bench-a', camera: 'top' }]);
    // The console's own lanes gave way to the one pinned alone: all of it is the one change.
    expect(made.changes[2].changed.at(-1)).toEqual({ site: 'bench-a', lanes: [CPU], said: 'data.cpu[0].usage is pinned as a lane' });
    // A line each, and after them that no screen is drawing here.
    const lines = made.words.split('\n');
    expect(lines).toHaveLength(4);
    for (const line of lines.slice(0, 3)) {
      expect(line).toMatch(/asked for \d\d:\d\d:\d\d, on the moment/);
    }
    // No answer says anything is held any more.
    expect((await call('console.changes')).console).toEqual({ nowMs: NOW + 3000, change: 3, drawn: 0 });
    // The events are the ones a call made then sets off, at the moment it was made.
    expect(events.map((event) => [event.name, (event.detail as { by: string }).by, event.atMs])).toEqual([
      ['layout', 'layout.set', NOW + 2000],
      ['signals', 'signals.pin', NOW + 3000],
    ]);
    expect(events[0]!.detail).toEqual({ by: 'layout.set', tree: TREE });
    expect(events[1]!.detail).toEqual({ by: 'signals.pin', site: 'bench-a', lanes: [CPU] });
  });

  it('makes a moment already past at once, with its receipt and a warning of how long ago it was', async () => {
    const { call, log } = await linked();
    const past = result(await call('views.camera', { camera: 'top', orbit: 'overhead' }, { atMs: NOW - 42_000 }));
    expect(past.receipt).toMatchObject({ change: 1, by: 'agent', atMs: NOW });
    expect(past.receipt).not.toHaveProperty('forMs');
    expect(past.warnings).toEqual([`the moment asked for, ${clockOf(NOW - 42_000)}, was 42.0 s ago: this was made at once`]);
    expect(past.words).toContain(`The moment asked for, ${clockOf(NOW - 42_000)}, was 42.0 s ago: this was made at once.`);
    expect(log.latest).toBe(1);
    expect(result(await call('console.changes')).waiting).toEqual([]);
  });

  it('refuses motion in words, a read, a moment that is none, and one too far ahead, and holds none of them', async () => {
    const { call, log } = await linked();
    for (const [method, params] of [
      ['servos.move', { bus: '5A00000001', motor: 1, by: 10 }],
      ['servos.pose', { bus: '5A00000001', poses: [{ 1: 2048 }] }],
      ['servos.release', { bus: '5A00000001' }],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop
      const refused = await call(method, params, { atMs: NOW + 1000 });
      expect(refusal(refused)).toBe(`${method} takes no "atMs": motion is made at once, and is never set for a later moment`);
      // A refusal says when it is as any answer does, and that nothing is held.
      expect(refused.console).toEqual({ nowMs: NOW, change: 0, drawn: 0 });
    }
    expect(refusal(await call('console.changes', null, { atMs: NOW + 1000 }))).toBe('console.changes takes no "atMs": it changes nothing the console shows, so there is nothing to make at a later moment');
    expect(refusal(await call('views.list', null, { atMs: NOW + 1000 }))).toContain('views.list takes no "atMs"');
    expect(refusal(await call('views.camera', { camera: 'top', orbit: 'overhead' }, { atMs: '14:02:11' }))).toContain('"atMs" is when a change is to be made');
    expect(refusal(await call('views.camera', { camera: 'top', orbit: 'overhead' }, { atMs: NOW + MOST_AHEAD_MS + 1000 }))).toBe(
      `"atMs" is 10 min ahead, at ${clockOf(NOW + MOST_AHEAD_MS + 1000)}: a change is held for 10 minutes at most`,
    );
    // The moment is never a parameter: a method finds it among its own as any field it does not take.
    expect(refusal(await call('sites.seek', { atMs: NOW + 1000 }))).toContain('"atMs" is not it');
    expect(refusal(await call('views.fly', null, { atMs: NOW + 1000 }))).toContain('there is no method "views.fly"');
    expect(log.latest).toBe(0);
    expect(result(await call('console.changes')).waiting).toEqual([]);
  });

  it(`holds ${MOST_HELD} changes and refuses one more`, async () => {
    const { call, pass, log } = await linked();
    for (let held = 1; held <= MOST_HELD; held += 1) {
      // oxlint-disable-next-line no-await-in-loop
      expect(result(await call('views.camera', { camera: `c${held}`, orbit: 'overhead' }, { atMs: NOW + held * 100 })).waiting.atMs).toBe(NOW + held * 100);
    }
    const more = await call('views.camera', { camera: 'more', orbit: 'overhead' }, { atMs: NOW + 50 });
    expect(refusal(more)).toBe(`${MOST_HELD} changes are held already, and no more are taken: console.changes lists them, and console.restore drops them`);
    expect(more.console).toMatchObject({ waiting: MOST_HELD });
    await pass(MOST_HELD * 100);
    expect(log.latest).toBe(MOST_HELD);
    expect(log.since().changes.every((change) => change.atMs === change.forMs)).toBe(true);
  });

  it('tells in the log of a held change that was refused at its moment, as a call made then would be', async () => {
    const { call, pass } = await linked();
    // Asked ahead, nothing is checked: there is no such camera, and the call is held all the same.
    expect(result(await call('views.remove', { camera: 'left' }, { atMs: NOW + 1000 })).waiting).toEqual({ atMs: NOW + 1000, method: 'views.remove' });
    const now = refusal(await call('views.remove', { camera: 'left' }));
    await pass(1000);
    const said = result(await call('console.changes'));
    expect(said.changes).toEqual([{ change: 1, by: 'agent', atMs: NOW + 1000, doneAtMs: NOW + 1000, changed: [], forMs: NOW + 1000, problem: `views.remove was refused: ${now}` }]);
    expect(said.words.split('\n')[0]).toBe(`1. ${clockOf(NOW + 1000)}, the agent: nothing was altered: views.remove was refused: ${now} (asked for ${clockOf(NOW + 1000)}, on the moment)`);
    expect(said.waiting).toEqual([]);
  });

  it('drops what is held when the console is put back, says each, and makes none of them after', async () => {
    const { call, pass, log } = await linked();
    const first = result(await call('layout.set', TREE)).receipt.change;
    await call('views.camera', { camera: 'top', orbit: 'overhead' }, { atMs: NOW + 5000 });
    await call('signals.pin', { signal: CPU, only: true }, { atMs: NOW + 6000 });
    const back = await call('console.restore', { to: 0 });
    const dropped = [
      { atMs: NOW + 5000, method: 'views.camera' },
      { atMs: NOW + 6000, method: 'signals.pin' },
    ];
    expect(result(back).dropped).toEqual(dropped);
    expect(result(back).words).toContain(`the 2 changes held for a later moment are dropped, unmade: views.camera at ${clockOf(NOW + 5000)}; signals.pin at ${clockOf(NOW + 6000)}`);
    expect(result(back).receipt.changed.at(-1)).toEqual({ said: `the 2 changes held for a later moment are dropped, unmade: views.camera at ${clockOf(NOW + 5000)}; signals.pin at ${clockOf(NOW + 6000)}` });
    expect(back.console).toEqual({ nowMs: NOW, change: first + 1, drawn: 0 });
    await pass(10_000);
    expect(log.latest).toBe(first + 1);

    // Back to the latest change there is nothing to put back, and what it dropped is said all the same.
    await call('views.camera', { camera: 'top', orbit: 'overhead' }, { atMs: NOW + 20_000 });
    const only = result(await call('console.restore', { to: first + 1 }));
    expect(only.words.split('\n')[0]).toBe(`Change ${first + 2}: the change held for a later moment is dropped, unmade: views.camera at ${clockOf(NOW + 20_000)}.`);
    expect(only.dropped).toEqual([{ atMs: NOW + 20_000, method: 'views.camera' }]);
    await pass(20_000);
    expect(log.latest).toBe(first + 2);
  });

  it('puts the console back at a moment asked ahead, and that drops what is held for later', async () => {
    const { call, pass, model } = await linked();
    const first = result(await call('layout.set', TREE)).receipt.change;
    await call('views.camera', { camera: 'top', orbit: 'overhead' }, { atMs: NOW + 1000 });
    await call('console.restore', { to: 0 }, { atMs: NOW + 2000 });
    await call('signals.pin', { signal: CPU, only: true }, { atMs: NOW + 3000 });
    await pass(5000);
    const said = result(await call('console.changes', { since: first }));
    // The camera was made, the restore put it and the tree back and dropped the pin, and the pin was never made.
    expect(said.changes.map((change: { change: number; atMs: number; forMs: number }) => [change.change, change.atMs, change.forMs])).toEqual([
      [first + 1, NOW + 1000, NOW + 1000],
      [first + 2, NOW + 2000, NOW + 2000],
    ]);
    expect(said.changes[1].changed.at(-1)).toEqual({ said: `the change held for a later moment is dropped, unmade: signals.pin at ${clockOf(NOW + 3000)}` });
    expect(said.waiting).toEqual([]);
    expect(model.layout).toBeNull();
    // The way back still goes by the numbers: before the restore, the tree and the camera are there again.
    result(await call('console.restore', { to: first + 1 }));
    expect(model.layout).not.toBeNull();
  });

  it('shows a moment said as seconds ago, counted when the seek is made: at once, or at the moment it was asked for', async () => {
    const { call, pass, site } = await linked();
    result(await call('sites.seek', { ago: 30 }));
    expect(site.timeline.follow).toBe(false);
    expect(site.timeline.cursorMs).toBe(NOW - 30_000);
    // Asked for two seconds from now, the thirty seconds are counted back from then.
    result(await call('sites.seek', { ago: 30 }, { atMs: NOW + 2000 }));
    await pass(2000);
    expect(site.timeline.cursorMs).toBe(NOW + 2000 - 30_000);
  });

  // The bug it guards: a timeline's changes are a run in the log, and of two seeks asked for half a second apart only the
  // later was kept, so the earlier beat could not be checked.
  it('keeps each of two seeks asked for half a second apart as an entry of its own', async () => {
    const { call, pass, log } = await linked();
    result(await call('sites.seek', { ago: 60 }, { atMs: NOW + 1000 }));
    result(await call('sites.seek', { ago: 30 }, { atMs: NOW + 1500 }));
    await pass(1500);
    expect(log.since().changes.map((change) => [change.by, change.forMs, change.atMs])).toEqual([
      ['agent', NOW + 1000, NOW + 1000],
      ['agent', NOW + 1500, NOW + 1500],
    ]);
  });

  it('lets go of what is held when the link is taken off', async () => {
    const { call, pass, stop, log } = await linked();
    await call('views.camera', { camera: 'top', orbit: 'overhead' }, { atMs: NOW + 1000 });
    stop();
    await pass(5000);
    expect(log.latest).toBe(0);
  });
});
