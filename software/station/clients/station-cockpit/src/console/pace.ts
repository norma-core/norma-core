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

export class Pace {
  private seen = true;
  private running = 0;
  private answeredAt = -Infinity;
  private readonly woken = new Set<() => void>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** Whether the window can be seen: shown and not minimised. Until the main process says, it can. */
  see(seen: boolean): void {
    const was = this.full();
    this.seen = seen;
    this.tellIfWoken(was);
  }

  /** An agent's call began; what is returned says it was answered (once, however often it is called). */
  call(): () => void {
    const was = this.full();
    this.running += 1;
    this.tellIfWoken(was);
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

  /**
   * Told the moment the console goes back to full rate: a call arrived or the window was shown. Resting, the
   * drawing waits on a timer a quarter of a second long, which a call should not wait out. Returns what stops it.
   */
  onWake(told: () => void): () => void {
    this.woken.add(told);
    return () => this.woken.delete(told);
  }

  private tellIfWoken(was: boolean): void {
    if (!was && this.full()) {
      for (const told of [...this.woken]) {
        told();
      }
    }
  }
}

/** The page's pace: one window, seen or not as a whole, and one agent link. */
export const pace = new Pace();
