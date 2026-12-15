import { describe, expect, it } from 'vitest';
import { METHODS, MOST_AHEAD_MS, MOST_HELD, MOTION, TIMED } from '../../shared/agent-methods.ts';
import type { AgentAnswer } from '../../shared/bridge.ts';
import { clockOf } from '../../shared/console-stamp.ts';
import { ChangeLog, changeLine } from '../console/changes.ts';
import { Holding, spanSaid, type After, type Make } from './held.ts';

const T0 = 1_760_000_000_000;

/** A timer set, on the test's clock. */
interface Timer {
  atMs: number;
  fire: () => void;
  off: boolean;
}

/** Lets everything a fired timer set off run out: the makes here answer at once, or when the test says. */
const runOut = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A holding on a log, a clock and a timer the test moves by hand. */
function holdingAt(start = T0) {
  const clock = { now: start };
  const log = new ChangeLog(() => clock.now);
  const timers: Timer[] = [];
  const after: After = (ms, fire) => {
    const timer: Timer = { atMs: clock.now + ms, fire, off: false };
    timers.push(timer);
    return () => {
      timer.off = true;
    };
  };
  const holding = new Holding(log, after);
  /** The timers set and not called off or fired. */
  const set = (): Timer[] => timers.filter((timer) => !timer.off);
  /** Moves the clock to a moment, firing each timer due on the way at its own moment, `late` after it. */
  async function to(ms: number, late = 0): Promise<void> {
    for (;;) {
      const due = set()
        .filter((timer) => timer.atMs + late <= ms)
        .sort((a, b) => a.atMs - b.atMs)[0];
      if (!due) {
        break;
      }
      clock.now = Math.max(clock.now, due.atMs + late);
      due.off = true;
      due.fire();
      // oxlint-disable-next-line no-await-in-loop
      await runOut();
    }
    clock.now = Math.max(clock.now, ms);
  }
  /** A call's making: alters the console as a call does, the agent's change, and answers its receipt. */
  const making =
    (said: string, kept: { problems?: string[]; warnings?: string[] } = {}): Make =>
    () => {
      const { change } = log.together(() => log.record({ said }), 'agent');
      return Promise.resolve({ ok: true, result: { receipt: change, words: `Change ${change!.change}: ${said}.`, ...kept } });
    };
  return { clock, log, holding, timers, set, to, making };
}

const refusal = (answer: AgentAnswer): string => (answer.ok ? '' : answer.error.message);
const resultOf = (answer: AgentAnswer): Record<string, unknown> => (answer.ok ? (answer.result as Record<string, unknown>) : {});

describe('changes held for a later moment', () => {
  it('answers at once with what is waiting and until when, and makes the change at its moment as the agent', async () => {
    const { holding, log, to, making, clock } = holdingAt();
    const answer = await holding.answer({ method: 'views.camera', site: 'bench-a', atMs: T0 + 5000 }, making('the camera looks at the gripper'));
    expect(answer).toEqual({
      ok: true,
      result: {
        waiting: { atMs: T0 + 5000, method: 'views.camera', site: 'bench-a' },
        words: `Held: views.camera for bench-a will be made at ${clockOf(T0 + 5000)}, in 5.0 s. It gets its number then: console.wait with no change named waits for it, and console.changes says what it changed, or why it could not be made.`,
      },
    });
    // Nothing is made, and nothing has a number, until the moment.
    expect(log.latest).toBe(0);
    expect(holding.waiting()).toEqual([{ atMs: T0 + 5000, method: 'views.camera', site: 'bench-a' }]);
    await to(T0 + 4999);
    expect(log.latest).toBe(0);
    await to(T0 + 5000);
    expect(holding.waiting()).toEqual([]);
    expect(log.get(1)).toEqual({ change: 1, by: 'agent', atMs: T0 + 5000, doneAtMs: T0 + 5000, changed: [{ said: 'the camera looks at the gripper' }], forMs: T0 + 5000 });
    expect(changeLine(log.get(1)!)).toContain(`asked for ${clockOf(T0 + 5000)}, on the moment`);
    expect(clock.now).toBe(T0 + 5000);
  });

  it('makes them in the order of their moments, equal moments in the order asked, whatever order they were asked in', async () => {
    const { holding, log, to, making } = holdingAt();
    await holding.answer({ method: 'layout.resize', atMs: T0 + 3000 }, making('third'));
    await holding.answer({ method: 'views.camera', atMs: T0 + 1000 }, making('first'));
    await holding.answer({ method: 'bench.set', atMs: T0 + 2000 }, making('second, asked first'));
    await holding.answer({ method: 'sites.live', atMs: T0 + 2000 }, making('second, asked after'));
    expect(holding.waiting().map((held) => held.method)).toEqual(['views.camera', 'bench.set', 'sites.live', 'layout.resize']);
    await to(T0 + 10_000);
    expect(log.since().changes.map((change) => [change.changed[0]!.said, change.atMs, change.forMs])).toEqual([
      ['first', T0 + 1000, T0 + 1000],
      ['second, asked first', T0 + 2000, T0 + 2000],
      ['second, asked after', T0 + 2000, T0 + 2000],
      ['third', T0 + 3000, T0 + 3000],
    ]);
  });

  it('sets one timer, for the earliest moment held, and none once nothing is', async () => {
    const { holding, set, to, making } = holdingAt();
    expect(set()).toEqual([]);
    await holding.answer({ method: 'views.camera', atMs: T0 + 3000 }, making('later'));
    expect(set().map((timer) => timer.atMs)).toEqual([T0 + 3000]);
    // An earlier one takes the timer over.
    await holding.answer({ method: 'views.camera', atMs: T0 + 1000 }, making('sooner'));
    expect(set().map((timer) => timer.atMs)).toEqual([T0 + 1000]);
    // A later one leaves it.
    await holding.answer({ method: 'views.camera', atMs: T0 + 9000 }, making('last'));
    expect(set().map((timer) => timer.atMs)).toEqual([T0 + 1000]);
    await to(T0 + 1000);
    expect(set().map((timer) => timer.atMs)).toEqual([T0 + 3000]);
    await to(T0 + 9000);
    expect(set()).toEqual([]);
  });

  it('never makes a change before its moment: a moment between two milliseconds waits for the later, and a timer that fires early is set again', async () => {
    const { holding, log, set, timers, clock, making } = holdingAt();
    await holding.answer({ method: 'views.camera', atMs: T0 + 1000.4 }, making('on a fraction'));
    expect(set().map((timer) => timer.atMs)).toEqual([T0 + 1001]);
    // The timer goes off 300 ms early.
    clock.now = T0 + 700;
    timers[0]!.off = true;
    timers[0]!.fire();
    await runOut();
    expect(log.latest).toBe(0);
    expect(holding.waiting()).toHaveLength(1);
    expect(set().map((timer) => timer.atMs)).toEqual([T0 + 1001]);
  });

  it('says in the log how late a change was made, where the timer was late', async () => {
    const { holding, log, to, making } = holdingAt();
    await holding.answer({ method: 'views.camera', atMs: T0 + 2000 }, making('the camera moved'));
    await to(T0 + 2012, 12);
    expect(log.get(1)).toMatchObject({ atMs: T0 + 2012, forMs: T0 + 2000 });
    expect(changeLine(log.get(1)!)).toContain(`asked for ${clockOf(T0 + 2000)}, 12 ms late`);
  });

  it('makes one at a time: a change whose moment has come waits for the one before it to be answered', async () => {
    const { holding, log, to, making } = holdingAt();
    let answerSlow: (answer: AgentAnswer) => void = () => {};
    const slow: Make = () =>
      new Promise((resolve) => {
        answerSlow = resolve;
      });
    await holding.answer({ method: 'sites.add', atMs: T0 + 1000 }, slow);
    await holding.answer({ method: 'views.camera', atMs: T0 + 1000 }, making('after the slow one'));
    await to(T0 + 1500);
    expect(log.latest).toBe(0);
    // The one being made still counts as held: its moment has come, and its entry in the log has not.
    expect(holding.waiting().map((held) => held.method)).toEqual(['sites.add', 'views.camera']);
    // One asked meanwhile for a moment that comes while the slow one is still being made is made after it too.
    await holding.answer({ method: 'sites.live', atMs: T0 + 1600 }, making('asked meanwhile'));
    await to(T0 + 1700);
    expect(log.latest).toBe(0);
    answerSlow({ ok: true, result: { words: 'Nothing changed: the console was already as asked.' } });
    await runOut();
    expect(log.since().changes.map((change) => change.problem ?? change.changed[0]!.said)).toEqual(['sites.add found the console already as asked', 'after the slow one', 'asked meanwhile']);
    expect(holding.waiting()).toEqual([]);
  });

  it('makes a moment already past at once, as if none were said, and says how long ago it was', async () => {
    const { holding, log, set, making } = holdingAt();
    const answer = await holding.answer({ method: 'views.camera', atMs: T0 - 42_000 }, making('the camera moved', { warnings: ['no robot is on the bench'] }));
    const past = `the moment asked for, ${clockOf(T0 - 42_000)}, was 42.0 s ago: this was made at once`;
    expect(resultOf(answer)).toMatchObject({
      receipt: { change: 1, by: 'agent', atMs: T0 },
      words: `Change 1: the camera moved. The moment asked for, ${clockOf(T0 - 42_000)}, was 42.0 s ago: this was made at once.`,
      warnings: ['no robot is on the bench', past],
    });
    // It was never held: the entry is one made now, and nothing waits.
    expect(log.get(1)).not.toHaveProperty('forMs');
    expect(holding.waiting()).toEqual([]);
    expect(set()).toEqual([]);
    // The moment it is, is past as well.
    expect(resultOf(await holding.answer({ method: 'views.camera', atMs: T0 }, making('again')))).toMatchObject({ receipt: { change: 2 }, warnings: [expect.stringContaining('was 0 ms ago')] });
    // What refuses the call refuses it as it would with no moment said.
    const refused: Make = () => Promise.resolve({ ok: false, error: { message: 'there is no camera "left"' } });
    expect(await holding.answer({ method: 'views.remove', atMs: T0 - 1 }, refused)).toEqual({ ok: false, error: { message: 'there is no camera "left"' } });
  });

  it('refuses motion in words, a read, and a moment that is no moment, and makes none of them', async () => {
    const { holding, log, set } = holdingAt();
    let made = 0;
    const make: Make = () => {
      made += 1;
      return Promise.resolve({ ok: true, result: {} });
    };
    for (const method of ['servos.move', 'servos.pose', 'servos.release', 'dogzilla.action', 'dogzilla.stop']) {
      // oxlint-disable-next-line no-await-in-loop
      expect(refusal(await holding.answer({ method, atMs: T0 + 1000 }, make))).toBe(`${method} takes no "atMs": motion is made at once, and is never set for a later moment`);
      // A past moment is no way round: motion takes none.
      // oxlint-disable-next-line no-await-in-loop
      expect(refusal(await holding.answer({ method, atMs: T0 - 1000 }, make))).toContain('motion is made at once');
    }
    // A lamp's light moves nothing, and is a command to a station all the same: made at once, by a person's leave.
    expect(refusal(await holding.answer({ method: 'lamps.light', atMs: T0 + 1000 }, make))).toBe('lamps.light takes no "atMs": a command to a station is made at once, and is never set for a later moment');
    expect(refusal(await holding.answer({ method: 'cameras.format', atMs: T0 + 1000 }, make))).toBe('cameras.format takes no "atMs": a command to a station is made at once, and is never set for a later moment');
    for (const method of ['console.changes', 'console.wait', 'console.describe', 'layout.get', 'servos.list', 'signals.history', 'views.visibility', 'agent.describe']) {
      // oxlint-disable-next-line no-await-in-loop
      expect(refusal(await holding.answer({ method, atMs: T0 + 1000 }, make))).toBe(`${method} takes no "atMs": it changes nothing the console shows, so there is nothing to make at a later moment`);
    }
    for (const atMs of ['14:02:11', null, Number.NaN, Number.POSITIVE_INFINITY, { ms: T0 }]) {
      // oxlint-disable-next-line no-await-in-loop
      expect(refusal(await holding.answer({ method: 'views.camera', atMs }, make))).toContain('"atMs" is when a change is to be made: a moment on the console\'s clock, in milliseconds since the epoch');
    }
    expect(made).toBe(0);
    expect(log.latest).toBe(0);
    expect(set()).toEqual([]);
  });

  it('leaves a method that is not there to be refused as it always is', async () => {
    const { holding } = holdingAt();
    const refused: Make = () => Promise.resolve({ ok: false, error: { message: 'there is no method "views.fly"' } });
    expect(refusal(await holding.answer({ method: 'views.fly', atMs: T0 + 1000 }, refused))).toBe('there is no method "views.fly"');
    expect(holding.waiting()).toEqual([]);
  });

  it(`refuses a moment more than ${MOST_AHEAD_MS / 60_000} minutes ahead, and one change more than ${MOST_HELD}`, async () => {
    const { holding, making } = holdingAt();
    expect(resultOf(await holding.answer({ method: 'views.camera', atMs: T0 + MOST_AHEAD_MS }, making('at the limit')))).toHaveProperty('waiting');
    expect(refusal(await holding.answer({ method: 'views.camera', atMs: T0 + MOST_AHEAD_MS + 1000 }, making('beyond')))).toBe(
      `"atMs" is 10 min ahead, at ${clockOf(T0 + MOST_AHEAD_MS + 1000)}: a change is held for 10 minutes at most`,
    );
    for (let held = 2; held <= MOST_HELD; held += 1) {
      // oxlint-disable-next-line no-await-in-loop
      expect(resultOf(await holding.answer({ method: 'views.camera', atMs: T0 + held * 1000 }, making(`held ${held}`)))).toHaveProperty('waiting');
    }
    expect(holding.waiting()).toHaveLength(MOST_HELD);
    expect(refusal(await holding.answer({ method: 'views.camera', atMs: T0 + 500 }, making('one more')))).toBe(
      `${MOST_HELD} changes are held already, and no more are taken: console.changes lists them, and console.restore drops them`,
    );
    expect(holding.waiting()).toHaveLength(MOST_HELD);
    // A moment already past is not held, so it is made all the same.
    expect(resultOf(await holding.answer({ method: 'views.camera', atMs: T0 - 1 }, making('made now')))).toMatchObject({ receipt: { change: 1 } });
  });

  it('tells in the log of a held change that could not be made: refused, thrown, or with nothing to change', async () => {
    const { holding, log, to, making } = holdingAt();
    await holding.answer({ method: 'views.remove', site: 'bench-b', atMs: T0 + 1000 }, () =>
      Promise.resolve({ ok: false, error: { message: 'there is no camera "left"', problems: ['the cameras are main and top'] } }),
    );
    await holding.answer({ method: 'sites.live', atMs: T0 + 2000 }, () => Promise.resolve({ ok: true, result: { words: 'Nothing changed: the console was already as asked.', warnings: ['bench-b has no recording'] } }));
    await holding.answer({ method: 'layout.reset', atMs: T0 + 3000 }, () => Promise.reject(new Error('the page is going away')));
    await holding.answer({ method: 'views.camera', atMs: T0 + 4000 }, making('made after them all'));
    await to(T0 + 4000);
    expect(log.since().changes).toEqual([
      { change: 1, by: 'agent', atMs: T0 + 1000, doneAtMs: T0 + 1000, changed: [], forMs: T0 + 1000, problem: 'views.remove for bench-b was refused: there is no camera "left"; the cameras are main and top' },
      { change: 2, by: 'agent', atMs: T0 + 2000, doneAtMs: T0 + 2000, changed: [], forMs: T0 + 2000, problem: 'sites.live found the console already as asked; bench-b has no recording' },
      { change: 3, by: 'agent', atMs: T0 + 3000, doneAtMs: T0 + 3000, changed: [], forMs: T0 + 3000, problem: 'layout.reset was refused: the page is going away' },
      { change: 4, by: 'agent', atMs: T0 + 4000, doneAtMs: T0 + 4000, changed: [{ said: 'made after them all' }], forMs: T0 + 4000 },
    ]);
    expect(changeLine(log.get(1)!)).toContain('nothing was altered: views.remove for bench-b was refused');
  });

  it('keeps with a held change made what of the call could not be done', async () => {
    const { holding, log, to, making } = holdingAt();
    await holding.answer({ method: 'layout.set', atMs: T0 + 1000 }, making('the panels are as said', { problems: ['a panel "sky" is no kind'], warnings: ['bench-b is placed nowhere'] }));
    await to(T0 + 1000);
    expect(log.get(1)).toMatchObject({ changed: [{ said: 'the panels are as said' }], forMs: T0 + 1000, problem: 'not everything asked for was done: a panel "sky" is no kind; bench-b is placed nowhere' });
  });

  it('lets go of everything held when it is dropped, and says what that was', async () => {
    const { holding, log, set, to, making } = holdingAt();
    await holding.answer({ method: 'views.camera', site: 'bench-a', atMs: T0 + 2000 }, making('never made'));
    await holding.answer({ method: 'layout.reset', atMs: T0 + 1000 }, making('never made either'));
    expect(holding.drop()).toEqual([
      { atMs: T0 + 1000, method: 'layout.reset' },
      { atMs: T0 + 2000, method: 'views.camera', site: 'bench-a' },
    ]);
    expect(holding.waiting()).toEqual([]);
    expect(set()).toEqual([]);
    await to(T0 + 5000);
    expect(log.latest).toBe(0);
    expect(holding.drop()).toEqual([]);
    // What is asked after is held as before.
    await holding.answer({ method: 'views.camera', atMs: T0 + 6000 }, making('made'));
    await to(T0 + 6000);
    expect(log.latest).toBe(1);
  });

  it('makes nothing of what a held change dropped as it was made: later moments, and its own moment asked after it', async () => {
    const { holding, log, set, to, making } = holdingAt();
    let dropped: unknown = null;
    await holding.answer({ method: 'views.camera', atMs: T0 + 1000 }, making('made before the restore'));
    await holding.answer({ method: 'console.restore', atMs: T0 + 2000 }, () => {
      dropped = holding.drop();
      return making('everything is back as found')();
    });
    await holding.answer({ method: 'views.camera', atMs: T0 + 2000 }, making('of the same moment, asked after'));
    await holding.answer({ method: 'views.camera', atMs: T0 + 3000 }, making('later'));
    await to(T0 + 5000);
    expect(dropped).toEqual([
      { atMs: T0 + 2000, method: 'views.camera' },
      { atMs: T0 + 3000, method: 'views.camera' },
    ]);
    expect(log.since().changes.map((change) => change.changed[0]!.said)).toEqual(['made before the restore', 'everything is back as found']);
    expect(set()).toEqual([]);
  });
});

describe('which calls may say when', () => {
  it('has every method as one of three: a read, a change that may say a moment, or a command to a station', () => {
    // A method added goes in one of them here too: a change left out of TIMED could not be asked for ahead of time.
    const reads = ['agent.describe', 'console.describe', 'console.wait', 'console.changes', 'library.list', 'layout.get', 'signals.history', 'bench.describe', 'servos.list', 'servos.plan', 'lamps.list', 'cameras.list', 'dogzilla.list', 'kinematics.models', 'kinematics.solve', 'kinematics.pose', 'views.list', 'views.visibility'];
    expect([...reads, ...TIMED, ...MOTION].sort()).toEqual(Object.keys(METHODS).sort());
    // What commands a station is made by a person's leave and at once: the moves, a lamp's light, a camera's format, and DOGZILLA actions/stop.
    expect(MOTION).toEqual(['servos.move', 'servos.pose', 'servos.release', 'lamps.light', 'cameras.format', 'dogzilla.action', 'dogzilla.stop']);
    expect(TIMED).toContain('console.restore');
    // Every verb of the tree and of the bench is one change, so each may say a moment; reading either may not.
    const verbs = ['layout.place', 'layout.move', 'layout.swap', 'layout.remove', 'layout.resize', 'layout.options', 'layout.replace', 'bench.place', 'bench.set', 'bench.paint', 'bench.remove', 'bench.link', 'bench.unlink', 'bench.reset'];
    expect(verbs.filter((verb) => !(TIMED as readonly string[]).includes(verb))).toEqual([]);
    expect(Object.keys(METHODS).filter((method) => /^(layout|bench)\./.test(method) && !(TIMED as readonly string[]).includes(method))).toEqual(['layout.get', 'bench.describe']);
  });
});

describe('a stretch of time in words', () => {
  it('is said to the millisecond, to a tenth of a second, or in minutes', () => {
    expect(spanSaid(0)).toBe('0 ms');
    expect(spanSaid(999)).toBe('999 ms');
    expect(spanSaid(1000)).toBe('1.0 s');
    expect(spanSaid(42_040)).toBe('42.0 s');
    expect(spanSaid(119_900)).toBe('119.9 s');
    expect(spanSaid(120_000)).toBe('2 min');
    expect(spanSaid(601_000)).toBe('10 min');
    expect(spanSaid(-5)).toBe('0 ms');
  });
});
