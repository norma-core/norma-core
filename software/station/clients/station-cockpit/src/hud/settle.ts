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
  /**
   * What is going wrong with the drawing, in words; there only where something
   * is. A frame the graphics device dropped shows nothing it was sent, however
   * still the screen is: the answer is then not settled, at once.
   */
  failing?: string[];
  /** When the newest frame was drawn, on the console's clock, where the renderer said: what a picture taken now is of. */
  frameAtMs?: number;
}

/** What the renderer says once it has drawn what it was sent: what is still on its way, what is going wrong with the drawing, and when its newest frame was drawn. */
export interface FrameReport {
  still: string[];
  failing: string[];
  frameAtMs?: number | null;
}

/** The screen as the waiting sees it. */
export interface Screen {
  /** Whether a scene built at or after `at` has been sent to be drawn. */
  sentSince(at: number): boolean;
  /** Whether the layout is moving from one arrangement to another. */
  assembling(now: number): boolean;
  /** What the renderer says once it has drawn what it was sent, within the remaining time. */
  afterNextFrame(timeoutMs: number): Promise<FrameReport>;
  now(): number;
  wait(ms: number): Promise<void>;
}

/** How often the screen is looked at again while it is not yet settled. */
export const SETTLE_POLL_MS = 50;

/** What is still on its way where the renderer has not answered within the caller's timeout. */
export const HUD_BUSY = 'the HUD did not answer before the timeout: a frame slow to draw, or models still being read';

/** What is still on its way where the console has no screen drawing yet. */
export const NOT_DRAWING_YET = 'the screen is not drawing yet';

/** How one screen settles: `settle` over it, for at most the time given. */
export type Settling = (timeoutMs: number) => Promise<SettleReport>;

/**
 * Waits for a screen still starting, then for it to settle, all within
 * `timeoutMs`. An agent that asks straight after the console opens, where
 * software draws and the renderer takes seconds to start, is told what is on
 * its way rather than refused.
 */
export async function settleOnceDrawing(drawing: () => Settling | null, timeoutMs: number, clock: Pick<Screen, 'now' | 'wait'>): Promise<SettleReport> {
  const start = clock.now();
  for (;;) {
    const settleNow = drawing();
    const waitedMs = Math.round(clock.now() - start);
    if (settleNow) {
      // oxlint-disable-next-line no-await-in-loop
      const report = await settleNow(Math.max(0, timeoutMs - waitedMs));
      return { ...report, waitedMs: report.waitedMs + waitedMs };
    }
    if (waitedMs >= timeoutMs) {
      return { settled: false, waitedMs, still: [NOT_DRAWING_YET] };
    }
    // oxlint-disable-next-line no-await-in-loop
    await clock.wait(Math.min(SETTLE_POLL_MS, timeoutMs - waitedMs));
  }
}

/** Waits until the screen shows what had changed when it was asked, or for `timeoutMs`, whichever is sooner. */
export async function settle(screen: Screen, timeoutMs: number): Promise<SettleReport> {
  const start = screen.now();
  for (;;) {
    const still: string[] = [];
    let failing: string[] = [];
    let frame: { frameAtMs?: number } = {};
    if (!screen.sentSince(start)) {
      still.push('the latest change is not yet sent to be drawn');
    } else {
      if (screen.assembling(screen.now())) {
        still.push('the layout moving to its new arrangement');
      }
      // oxlint-disable-next-line no-await-in-loop
      const drawn = await screen.afterNextFrame(Math.max(0, timeoutMs - (screen.now() - start)));
      still.push(...drawn.still);
      failing = drawn.failing;
      frame = typeof drawn.frameAtMs === 'number' ? { frameAtMs: drawn.frameAtMs } : {};
    }
    const waitedMs = Math.round(screen.now() - start);
    if (failing.length > 0) {
      // Waiting longer would show nothing more: the frames are not drawn.
      return { settled: false, waitedMs, still, failing, ...frame };
    }
    if (still.length === 0) {
      return { settled: true, waitedMs, still, ...frame };
    }
    if (waitedMs >= timeoutMs) {
      return { settled: false, waitedMs, still, ...frame };
    }
    // oxlint-disable-next-line no-await-in-loop
    await screen.wait(Math.min(SETTLE_POLL_MS, timeoutMs - waitedMs));
  }
}
