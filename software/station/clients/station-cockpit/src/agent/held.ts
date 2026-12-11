/**
 * The changes an agent asked for ahead of time, held until their moment.
 *
 * An agent is slow between calls, twenty seconds to a minute and more, so it
 * cannot land a change on a beat by calling at the beat. It asks ahead: a
 * call that changes what the console shows may say when the change is to be
 * made (`atMs`, a moment on the console's clock, beside the call's
 * parameters). Such a call is answered at once, and the change is made when
 * its moment comes, exactly as a call made then would be: the same checks,
 * the same events, the agent's change. Nothing of it is checked ahead: what
 * would refuse the call then is known only then.
 *
 * It has no number until it is made, so the answer is no receipt: it says
 * what is waiting and until when. What becomes of it is read off the log of
 * changes. Made, its entry carries the moment asked for, and what of the
 * call could not be done; not made (refused, or nothing to change), it is an
 * entry of its own that altered nothing, with why. A held change is never
 * gone without a word.
 *
 * Motion is never held: a servo is moved at once or not at all. A read has
 * nothing to make at a moment. A moment already past is made now.
 *
 * Nothing here knows what a call does or how it is made: whoever asks hands
 * over the making, the clock is the log's and the timer is given, so that
 * this is tried without waiting. Held changes are the page's: they do not
 * survive its reloading, or the console restarting.
 */

import { METHODS, MOST_AHEAD_MS, MOST_HELD, isMotion, isTimed } from '../../shared/agent-methods.ts';
import type { AgentAnswer } from '../../shared/bridge.ts';
import { clockOf } from '../../shared/console-stamp.ts';
import type { ChangeLog } from '../console/changes.ts';

/** A change held, as an agent is told of it: the moment it is to be made at, on the console's clock, the method, and the site the call named where it named one. */
export interface Waiting {
  atMs: number;
  method: string;
  site?: string;
}

/** A call that says when it is to be made: the method, the site it named, and the moment as the caller wrote it. */
export interface Asked {
  method: string;
  site?: string;
  atMs?: unknown;
}

/** Makes a call as any call is made, with its checks and its events, and resolves with its answer. */
export type Make = () => Promise<AgentAnswer>;

/** Calls `fire` once `ms` milliseconds have passed; what it returns calls that off. */
export type After = (ms: number, fire: () => void) => () => void;

/**
 * The page's own timer. A held change lands on its moment only because the
 * page's timers keep time while nobody can see the window: Chromium lets the
 * timers of a hidden or covered page go once a second, and the console's
 * page is not throttled while there is a link to call it through
 * (`drawsUnseen` in `electron/main.ts`). Without that, a change held for a
 * beat would be made up to a second late whenever the window is covered,
 * which is where an agent's console most often is.
 */
const pageTimer: After = (ms, fire) => {
  const timer = setTimeout(fire, ms);
  return () => clearTimeout(timer);
};

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string): AgentAnswer => ({ ok: false, error: { message } });
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const wordsIn = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []);

/** A stretch of time as a few words: to the millisecond under a second, to a tenth of a second under two minutes, in minutes beyond. */
export function spanSaid(ms: number): string {
  const span = Math.max(0, ms);
  return span < 1000 ? `${Math.round(span)} ms` : span < 120_000 ? `${(span / 1000).toFixed(1)} s` : `${Math.round(span / 60_000)} min`;
}

/** The call a held change is of, as a few words: its method, and the site it named. */
export const callSaid = (held: Pick<Waiting, 'method' | 'site'>): string => (held.site === undefined ? held.method : `${held.method} for ${held.site}`);

/** A held change with the way to make it. */
interface Held extends Waiting {
  make: Make;
}

const told = (held: Waiting): Waiting => ({ atMs: held.atMs, method: held.method, ...(held.site === undefined ? {} : { site: held.site }) });

export class Holding {
  /** The changes held, in the order of their moments; of equal moments, in the order asked. */
  private held: Held[] = [];
  /** Calls off the one timer there is: for the earliest moment held. */
  private callOff: (() => void) | null = null;
  /** True while the changes whose moment has come are being made, one after another. */
  private making = false;
  /**
   * The change being made now, where one is: its moment has come and its
   * answer has not. It still counts as held, so that nobody is told nothing
   * is held between its moment and its entry in the log.
   */
  private inHand: Held | null = null;

  /**
   * `log` is the console's log of changes: its clock is the clock every
   * moment here is on, and what becomes of a held change is noted in it.
   * `after` is the timer: the page's own, unless a test moves time by hand.
   */
  constructor(
    private readonly log: ChangeLog,
    private readonly after: After = pageTimer,
  ) {}

  /** What is held, in the order it will be made: the one being made now first. */
  waiting(): Waiting[] {
    return [...(this.inHand ? [this.inHand] : []), ...this.held].map(told);
  }

  /** Lets go of every change held, unmade, and gives them: whoever dropped them says so. The one being made now is past dropping. */
  drop(): Waiting[] {
    const dropped = this.held.map(told);
    this.held = [];
    this.arm();
    return dropped;
  }

  /**
   * Answers a call that says when it is to be made. Refused in words: a
   * moment that is no moment, motion, a read, a moment further ahead than
   * `MOST_AHEAD_MS`, and one change more than `MOST_HELD`. A moment already
   * past is made now, as if none were said, and the answer says how long ago
   * it was. Any other is held, and answered at once with what is waiting.
   */
  async answer(call: Asked, make: Make): Promise<AgentAnswer> {
    const { method, site, atMs } = call;
    if (!(method in METHODS)) {
      // Refused as any call of a method that is not there is.
      return make();
    }
    if (typeof atMs !== 'number' || !Number.isFinite(atMs)) {
      return fail('"atMs" is when a change is to be made: a moment on the console\'s clock, in milliseconds since the epoch, as "console.nowMs" in every answer gives it');
    }
    if (isMotion(method)) {
      // A lamp's light and a camera's format move nothing, and are commands to a station all the same.
      return fail(`${method} takes no "atMs": ${method.startsWith('servos.') || method.startsWith('dogzilla.') ? 'motion' : 'a command to a station'} is made at once, and is never set for a later moment`);
    }
    if (!isTimed(method)) {
      return fail(`${method} takes no "atMs": it changes nothing the console shows, so there is nothing to make at a later moment`);
    }
    const now = this.log.now();
    if (atMs <= now) {
      return madePast(await make(), atMs, now);
    }
    if (atMs - now > MOST_AHEAD_MS) {
      return fail(`"atMs" is ${spanSaid(atMs - now)} ahead, at ${clockOf(atMs)}: a change is held for ${MOST_AHEAD_MS / 60_000} minutes at most`);
    }
    if (this.waiting().length >= MOST_HELD) {
      return fail(`${MOST_HELD} changes are held already, and no more are taken: console.changes lists them, and console.restore drops them`);
    }
    const held: Held = { atMs, method, ...(site === undefined ? {} : { site }), make };
    // After every change held for that moment or an earlier one: equal moments are made in the order asked.
    const before = this.held.findIndex((other) => other.atMs > atMs);
    this.held.splice(before === -1 ? this.held.length : before, 0, held);
    this.arm();
    return ok({
      waiting: told(held),
      words: `Held: ${callSaid(held)} will be made at ${clockOf(atMs)}, in ${spanSaid(atMs - now)}. It gets its number then: console.wait with no change named waits for it, and console.changes says what it changed, or why it could not be made.`,
    });
  }

  /** Sets the one timer, for the earliest moment held; none while nothing is held, or while what is due is being made. */
  private arm(): void {
    this.callOff?.();
    this.callOff = null;
    const next = this.held[0];
    if (next && !this.making) {
      // Rounded up: a change is never made before its moment, so how late it was is never less than nothing.
      this.callOff = this.after(Math.max(0, Math.ceil(next.atMs - this.log.now())), () => void this.makeDue());
    }
  }

  /**
   * Makes every change whose moment has come, one after another in their
   * order. Each is taken off the list before it is made, and the list is
   * looked at again after: a restore among them drops the ones still held,
   * those of its own moment asked after it too.
   */
  private async makeDue(): Promise<void> {
    this.callOff = null;
    if (this.making) {
      return;
    }
    this.making = true;
    try {
      for (;;) {
        const next = this.held[0];
        // A timer that fired a little early waits out the rest: it is set again below.
        if (!next || next.atMs > this.log.now()) {
          break;
        }
        this.held.shift();
        this.inHand = next;
        // oxlint-disable-next-line no-await-in-loop
        await this.makeOne(next);
        this.inHand = null;
      }
    } finally {
      this.inHand = null;
      this.making = false;
      this.arm();
    }
  }

  /**
   * Makes one held change and notes in the log what became of it: nobody
   * waits for its answer any more. Made, its entry is said to have been
   * asked for that moment, with what of the call could not be done; refused,
   * or with nothing to change, it is an entry that altered nothing, with why.
   */
  private async makeOne(held: Held): Promise<void> {
    let answer: AgentAnswer;
    try {
      answer = await held.make();
    } catch (error) {
      answer = fail(error instanceof Error ? error.message : String(error));
    }
    const how = { by: 'agent' as const, forMs: held.atMs };
    if (!answer.ok) {
      this.log.unmade(`${callSaid(held)} was refused: ${[answer.error.message, ...(answer.error.problems ?? [])].join('; ')}`, how);
      return;
    }
    const result = isRecord(answer.result) ? answer.result : {};
    const untold = [...wordsIn(result.problems), ...wordsIn(result.warnings)];
    const change = isRecord(result.receipt) ? result.receipt.change : undefined;
    if (typeof change !== 'number') {
      this.log.unmade(`${[`${callSaid(held)} found the console already as asked`, ...untold].join('; ')}`, how);
      return;
    }
    this.log.heldFor(change, held.atMs, untold.length > 0 ? `not everything asked for was done: ${untold.join('; ')}` : undefined);
  }
}

/** The answer of a call whose moment was already past, made at once: it says so in a warning and in its words, with how long ago the moment was. */
function madePast(answer: AgentAnswer, atMs: number, now: number): AgentAnswer {
  if (!answer.ok || !isRecord(answer.result)) {
    return answer;
  }
  const past = `the moment asked for, ${clockOf(atMs)}, was ${spanSaid(now - atMs)} ago: this was made at once`;
  const { words } = answer.result;
  return {
    ...answer,
    result: {
      ...answer.result,
      ...(typeof words === 'string' ? { words: `${words} ${past[0]!.toUpperCase()}${past.slice(1)}.` } : {}),
      warnings: [...wordsIn(answer.result.warnings), past],
    },
  };
}
