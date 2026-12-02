/**
 * Waiting for the screen to show a change: until a scene built after the
 * asking has been drawn, and nothing it put anywhere is still on its way
 * there. An agent that takes a picture straight after a call sees the screen
 * as it was, or half way: a robot taken off the bench still standing, the
 * camera still swinging round to take in what is left.
 */

/** What the screen was found doing. */
export interface SettleReport {
  /** True where everything had arrived; false where the time ran out first. */
  settled: boolean;
  /** How long it was waited for, in milliseconds. */
  waitedMs: number;
  /** What was still on its way, in words, when the waiting ended: empty where it settled. */
  still: string[];
}

/** The screen as the waiting sees it. */
export interface Screen {
  /** Whether a scene built at or after `at` has been sent to be drawn. */
  sentSince(at: number): boolean;
  /** Whether the layout is moving from one arrangement to another. */
  assembling(now: number): boolean;
  /** What the renderer says is still moving, once it has drawn what it was sent. */
  stillMoving(): Promise<string[]>;
  now(): number;
  wait(ms: number): Promise<void>;
}

/** How often the screen is looked at again while it is not yet settled. */
export const SETTLE_POLL_MS = 50;

/** Waits until the screen shows what had changed when it was asked, or for `timeoutMs`, whichever is sooner. */
export async function settle(screen: Screen, timeoutMs: number): Promise<SettleReport> {
  const start = screen.now();
  for (;;) {
    const still: string[] = [];
    if (!screen.sentSince(start)) {
      still.push('the latest change is not yet sent to be drawn');
    } else {
      if (screen.assembling(screen.now())) {
        still.push('the layout moving to its new arrangement');
      }
      // oxlint-disable-next-line no-await-in-loop
      still.push(...(await screen.stillMoving()));
    }
    const waitedMs = Math.round(screen.now() - start);
    if (still.length === 0) {
      return { settled: true, waitedMs, still };
    }
    if (waitedMs >= timeoutMs) {
      return { settled: false, waitedMs, still };
    }
    // oxlint-disable-next-line no-await-in-loop
    await screen.wait(SETTLE_POLL_MS);
  }
}
