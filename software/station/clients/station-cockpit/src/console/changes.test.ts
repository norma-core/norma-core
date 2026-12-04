import { describe, expect, it } from 'vitest';
import { CHANGES_KEPT, ChangeLog, RUN_MS, changeLine, changeSaid, clockOf, listSaid, thingSaid } from './changes.ts';

/** A log on a clock the test moves by hand. */
function logAt(start = 1_760_000_000_000) {
  const clock = { now: start };
  return { clock, log: new ChangeLog(() => clock.now) };
}

describe('the log of changes', () => {
  it('numbers changes from 1 in the order they are made, and has 0 for the console as found', () => {
    const { log, clock } = logAt();
    expect(log.latest).toBe(0);
    expect(log.since()).toEqual({ changes: [], dropped: null });
    const first = log.record({ site: 'bench-a', said: 'Motion is allowed' });
    clock.now += 40;
    const second = log.record([{ site: 'bench-a', lanes: ['system/cpu'], said: 'cpu is pinned as a lane' }]);
    expect(first).toEqual({ change: 1, by: 'person', atMs: 1_760_000_000_000, doneAtMs: 1_760_000_000_000, changed: [{ site: 'bench-a', said: 'Motion is allowed' }] });
    expect(second).toMatchObject({ change: 2, atMs: 1_760_000_000_040 });
    expect(log.latest).toBe(2);
    expect(log.get(2)).toBe(second);
    expect(log.get(0)).toBeNull();
    expect(log.get(3)).toBeNull();
    // What altered nothing is not a change.
    expect(log.record([])).toBeNull();
    expect(log.latest).toBe(2);
  });

  it('gives the changes after one, and says which are no longer kept once there are more than it keeps', () => {
    const { log } = logAt();
    for (let made = 1; made <= CHANGES_KEPT + 20; made += 1) {
      log.record({ said: `change ${made}` });
    }
    expect(log.latest).toBe(CHANGES_KEPT + 20);
    const all = log.since();
    // The oldest twenty are gone: the list begins at 21 and says so.
    expect(all.changes).toHaveLength(CHANGES_KEPT);
    expect(all.changes[0]!.change).toBe(21);
    expect(all.dropped).toEqual({ from: 1, to: 20 });
    expect(log.since(10).dropped).toEqual({ from: 11, to: 20 });
    // From a change still kept, nothing after it is missing.
    expect(log.since(20)).toMatchObject({ dropped: null });
    expect(log.since(CHANGES_KEPT + 18).changes.map((change) => change.change)).toEqual([CHANGES_KEPT + 19, CHANGES_KEPT + 20]);
    expect(log.since(CHANGES_KEPT + 20)).toEqual({ changes: [], dropped: null });
    expect(log.get(20)).toBeNull();
  });

  it('says who made a change: a person unless said, whoever a call is gathered for, the station where it says so', () => {
    const { log } = logAt();
    expect(log.record({ said: 'at the screen' })!.by).toBe('person');
    expect(log.record({ said: 'the station left' }, { by: 'station' })!.by).toBe('station');
    const { made, change } = log.together(() => {
      // Gathered, it is not yet a change of its own.
      expect(log.record({ site: 'bench-a', camera: 'main', said: 'made' })).toBeNull();
      // What the call set off besides is the same change, the agent's, whoever would have made it alone.
      log.record({ site: 'bench-a', said: 'Motion is withdrawn' }, { by: 'station' });
      return 'answered';
    }, 'agent');
    expect(made).toBe('answered');
    expect(change).toMatchObject({ change: 3, by: 'agent', changed: [{ camera: 'main' }, { said: 'Motion is withdrawn' }] });
    // The gathering ends with the call: what comes after is a person's again.
    expect(log.record({ said: 'at the screen again' })).toMatchObject({ change: 4, by: 'person' });
    // A call that altered nothing made no change.
    expect(log.together(() => 1, 'agent')).toEqual({ made: 1, change: null });
    expect(log.latest).toBe(4);
  });

  it('gathers a mutator inside a call into the call: the outer maker stands, and there is one change', () => {
    const { log } = logAt();
    const inner = (): void => {
      log.together(() => {
        log.record({ panel: 'bench', said: 'placed on the screen' });
      });
    };
    const { change } = log.together(inner, 'agent');
    expect(change).toMatchObject({ change: 1, by: 'agent' });
    expect(log.latest).toBe(1);
    // What the work threw is thrown on, and what it altered first is logged all the same.
    expect(() =>
      log.together(() => {
        log.record({ said: 'half done' });
        throw new Error('no');
      }, 'agent'),
    ).toThrow('no');
    expect(log.get(2)).toMatchObject({ by: 'agent', changed: [{ said: 'half done' }] });
  });

  it('says when the screen shows a change at rest: when it was made, later by a glide, never earlier', () => {
    const { log, clock } = logAt(1000);
    expect(log.record({ said: 'nothing glides' })).toMatchObject({ atMs: 1000, doneAtMs: 1000 });
    expect(log.record({ said: 'a camera set walking' }, { glideMs: 2000 })).toMatchObject({ atMs: 1000, doneAtMs: 3000 });
    // A servo's move is logged once it has ended: made when it began, at rest when it ended.
    clock.now = 9000;
    expect(log.record({ said: 'a joint moved' }, { by: 'agent', atMs: 4000, doneAtMs: 9000 })).toMatchObject({ by: 'agent', atMs: 4000, doneAtMs: 9000 });
    expect(log.record({ said: 'done before it was made' }, { doneAtMs: 10 })).toMatchObject({ atMs: 9000, doneAtMs: 9000 });
    // Gathered, a change is at rest when the last of what it set gliding is.
    const { change } = log.together(() => {
      log.record({ said: 'the panels travel' }, { glideMs: 500 });
      log.record({ said: 'a camera glides' }, { glideMs: 2000 });
    });
    expect(change).toMatchObject({ atMs: 9000, doneAtMs: 11_000 });
  });

  it('keeps of a run what it came to: a drag is a change at every move, and one line in the log', () => {
    const { log, clock } = logAt();
    log.record({ site: 'bench-a', said: 'Motion is allowed' });
    for (let move = 0; move < 50; move += 1) {
      clock.now += 16;
      log.record({ site: 'bench-a', said: `its timeline is held at ${move}` }, { run: 'timeline:bench-a' });
    }
    // The numbers went on counting; of the drag, the last is kept.
    expect(log.latest).toBe(51);
    expect(log.since().changes.map((change) => change.change)).toEqual([1, 51]);
    expect(log.since(30).changes.map((change) => change.changed[0]!.said)).toEqual(['its timeline is held at 49']);
    // A change of the same run after a pause, by another maker, or after another change, is one of its own.
    clock.now += RUN_MS + 1;
    log.record({ site: 'bench-a', said: 'held later' }, { run: 'timeline:bench-a' });
    log.record({ site: 'bench-a', said: 'held by the station' }, { run: 'timeline:bench-a', by: 'station' });
    log.record({ site: 'bench-b', said: 'another site' }, { run: 'timeline:bench-b' });
    log.record({ site: 'bench-a', said: 'back to the first' }, { run: 'timeline:bench-a' });
    expect(log.since(51).changes.map((change) => change.change)).toEqual([52, 53, 54, 55]);
    // In one gathered change, a thing said twice is said as it came to be.
    const { change } = log.together(() => {
      log.record({ site: 'bench-a', said: 'window moved' }, { run: 'timeline:bench-a' });
      log.record({ site: 'bench-a', said: 'cursor put' }, { run: 'timeline:bench-a' });
      log.record({ site: 'bench-b', said: 'cursor put' }, { run: 'timeline:bench-b' });
    }, 'agent');
    expect(change!.changed).toEqual([{ site: 'bench-a', said: 'cursor put' }, { site: 'bench-b', said: 'cursor put' }]);
  });

  it('logs nothing of the console being put as it is found', () => {
    const { log } = logAt();
    expect(log.asFound(() => log.record({ site: 'bench-a', said: 'attached' }))).toBeNull();
    expect(log.asFound(() => log.together(() => log.record({ said: 'a tree given with the address' }), 'agent').change)).toBeNull();
    expect(log.latest).toBe(0);
    expect(log.record({ said: 'the first change' })).toMatchObject({ change: 1 });
  });

  it('tells of each change as it is logged, with the changes no longer kept for it, and of the console having been put as found', () => {
    const { log, clock } = logAt();
    const told: [number, number | null, readonly number[]][] = [];
    let found = 0;
    log.onMade = (change, gone) => told.push([change.change, gone.replaced, gone.dropped]);
    log.onFound = () => {
      found += 1;
    };
    // One change of a gathering is told once, when it is logged: not as each part of it is noted.
    log.together(() => {
      log.record({ site: 'bench-a', said: 'Motion is allowed' });
      log.record({ site: 'bench-b', said: 'Motion is allowed' });
      expect(told).toEqual([]);
    });
    // A run: the change before it of the same gesture is gone as this one is logged.
    log.record({ site: 'bench-a', said: 'its timeline is held' }, { run: 'timeline:bench-a' });
    clock.now += 16;
    log.record({ site: 'bench-a', said: 'its timeline is held' }, { run: 'timeline:bench-a' });
    expect(told).toEqual([[1, null, []], [2, null, []], [3, 2, []]]);
    // More than are kept: the oldest is gone as the newest is logged.
    clock.now += RUN_MS * 2;
    for (let made = 0; made < CHANGES_KEPT - 1; made += 1) {
      log.record({ said: 'another' });
    }
    expect(told.at(-1)).toEqual([CHANGES_KEPT + 2, null, [1]]);
    // Putting the console as found is told once it is done, the outermost of it; nothing of it is a change.
    log.asFound(() => log.asFound(() => log.record({ said: 'as it opens' })));
    expect(found).toBe(1);
    expect(log.latest).toBe(CHANGES_KEPT + 2);
  });

  it('has what a mutator altered said otherwise where a thing is put back as it stood, and keeps when the screen shows it at rest', () => {
    const { log, clock } = logAt();
    const { change } = log.together(() => {
      log.record({ site: 'bench-a', said: 'Motion is allowed' });
      // A mutator says what became of each thing, and what it set gliding; one of them is a change of a run.
      log.saidAs(
        () => {
          log.record([{ site: 'bench-a', robot: 'bus:5A00000001', said: 'hidden' }, { site: 'bench-a', robot: 'bus:5A00000002', said: 'hidden' }], { glideMs: 800 });
          log.record({ site: 'bench-a', said: 'its timeline is held' }, { run: 'timeline:bench-a' });
        },
        () => ({ site: 'bench-a', said: 'back as it stood' }),
      );
      // What altered nothing is not said, and is not asked how it would be.
      log.saidAs(
        () => undefined,
        () => {
          throw new Error('nothing was altered, so nothing is said');
        },
      );
    }, 'agent');
    expect(change).toEqual({
      change: 1,
      by: 'agent',
      atMs: clock.now,
      doneAtMs: clock.now + 800,
      changed: [{ site: 'bench-a', said: 'Motion is allowed' }, { site: 'bench-a', said: 'back as it stood' }],
    });
    // What was said otherwise is no part of a run: the change that follows within the second does not take its place.
    log.record({ site: 'bench-a', said: 'its timeline is held' }, { run: 'timeline:bench-a', by: 'agent' });
    expect(log.since().changes.map((kept) => kept.change)).toEqual([1, 2]);
    // Inside nothing, it is a change of its own, a person's, and may say several things.
    clock.now += RUN_MS * 2;
    log.saidAs(
      () => log.record({ said: 'one thing' }),
      () => [{ said: 'a thing put back' }, { said: 'another' }],
    );
    expect(log.get(3)).toMatchObject({ by: 'person', changed: [{ said: 'a thing put back' }, { said: 'another' }] });
  });

  it('says a change in words: each thing by what a read names it, and when it is at rest', () => {
    const at = new Date(2026, 0, 5, 14, 2, 9).getTime();
    expect(clockOf(at)).toBe('14:02:09');
    expect(thingSaid({ site: 'bench-a', view: 'default', camera: 'main', panel: 'bench', said: 'looks through main, which walks 3 viewpoints' })).toBe('bench-a, view default, camera main: looks through main, which walks 3 viewpoints');
    expect(thingSaid({ site: 'bench-a', lanes: ['system/cpu', 'system/mem'], said: 'cpu and mem are no longer lanes' })).toBe('bench-a, lanes system/cpu, system/mem: cpu and mem are no longer lanes');
    expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map(listSaid)).toEqual(['', 'a', 'a and b', 'a, b and c']);
    expect(thingSaid({ said: 'the panels are arranged anew' })).toBe('the panels are arranged anew');
    const change = { change: 41, by: 'agent' as const, atMs: at, doneAtMs: at + 2000, changed: [{ site: 'bench-a', robot: 'Lamp', said: 'label is now "Lamp"' }, { kind: 'gauge', said: 'defined' }] };
    expect(changeSaid(change)).toBe('bench-a, robot Lamp: label is now "Lamp"; kind gauge: defined. The screen shows it at rest at 14:02:11.');
    expect(changeLine(change)).toBe('41. 14:02:09, the agent: bench-a, robot Lamp: label is now "Lamp"; kind gauge: defined (at rest at 14:02:11)');
    expect(changeLine({ ...change, by: 'person', doneAtMs: at, changed: [{ site: 'bench-a', said: 'Motion is allowed' }] })).toBe('41. 14:02:09, a person: bench-a: Motion is allowed');
  });
});
