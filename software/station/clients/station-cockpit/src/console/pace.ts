/**
 * How often the console draws. Where someone can see its window, or an agent
 * is working with it, it draws at full rate; where neither is so (a console
 * kept in the tray for agents that are not calling), a few times a second.
 *
 * Drawing unseen at full rate cost what drawing seen does, a third of a core
 * (AGENTS.md, Measurements), for pictures nobody looked at. An agent's call
 * wakes the console at once, and it stays awake a while after the answer: an
 * agent that is working calls every few seconds, and each call finds the
 * screen drawing at full rate, as it would find it in front of a person.
 */

/** How long the console stays at full rate after an agent's call was answered. Agents at work call every three to five seconds. */
export const WAKE_MS = 5_000;
/** How long between scenes while nobody sees the console and no agent is working with it. */
export const UNSEEN_MS = 250;
/** Frames a second the screen draws at most at full rate, and unseen. */
export const FULL_FPS = 60;
export const UNSEEN_FPS = 1000 / UNSEEN_MS;

export class Pace {
  private seen = true;
  private running = 0;
  private answeredAt = -Infinity;

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** Whether the window can be seen: shown and not minimised. Until the main process says, it can. */
  see(seen: boolean): void {
    this.seen = seen;
  }

  /** An agent's call began; what is returned says it was answered (once, however often it is called). */
  call(): () => void {
    this.running += 1;
    let answered = false;
    return () => {
      if (answered) {
        return;
      }
      answered = true;
      this.running -= 1;
      this.answeredAt = this.now();
    };
  }

  /** Whether the console draws at full rate now. */
  full(now: number = this.now()): boolean {
    return this.seen || this.running > 0 || now - this.answeredAt < WAKE_MS;
  }
}

/** The page's pace: one window, seen or not as a whole, and one agent link. */
export const pace = new Pace();
