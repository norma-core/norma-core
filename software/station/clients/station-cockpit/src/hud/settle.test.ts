import { describe, expect, it } from 'vitest';
import { settle, SETTLE_POLL_MS, type Screen } from './settle.ts';

/**
 * A screen on a clock of its own: the scene holding the change is sent at
 * `sentAt`, the layout moves until `assembledAt`, and the renderer reports
 * what each answer in `moving` says, one answer to each asking, the last for
 * good; and what is going wrong with the drawing, from `failingFrom` on.
 */
function screenOf(options: { sentAt?: number; assembledAt?: number; moving?: string[][]; failingFrom?: number; failing?: string[] }): Screen & { asked: number } {
  let clock = 1000;
  const moving = options.moving ?? [[]];
  const screen = {
    asked: 0,
    sentSince: (at: number) => clock >= (options.sentAt ?? 0) && (options.sentAt ?? at) >= at,
    assembling: (now: number) => now < (options.assembledAt ?? 0),
    afterNextFrame: async () => ({
      still: moving[Math.min(screen.asked++, moving.length - 1)]!,
      failing: clock >= (options.failingFrom ?? Number.POSITIVE_INFINITY) ? (options.failing ?? []) : [],
    }),
    now: () => clock,
    wait: async (ms: number) => {
      clock += ms;
    },
  };
  return screen;
}

describe('waiting for the screen to show a change', () => {
  it('ends at once where the change is drawn and nothing is moving', async () => {
    expect(await settle(screenOf({ sentAt: 1000 }), 3000)).toEqual({ settled: true, waitedMs: 0, still: [] });
  });

  it('waits for a scene built after the asking, and asks the renderer only once one is sent', async () => {
    const screen = screenOf({ sentAt: 1000 + 2 * SETTLE_POLL_MS });
    const report = await settle(screen, 3000);
    expect(report).toEqual({ settled: true, waitedMs: 2 * SETTLE_POLL_MS, still: [] });
    expect(screen.asked).toBe(1);
  });

  it('waits for the layout and for what the renderer says is moving', async () => {
    const screen = screenOf({ sentAt: 1000, assembledAt: 1000 + SETTLE_POLL_MS, moving: [['robot r rising'], ['robot r rising'], []] });
    expect(await settle(screen, 3000)).toEqual({ settled: true, waitedMs: 2 * SETTLE_POLL_MS, still: [] });
  });

  it('gives up when the time runs out, and says what was still on its way', async () => {
    const report = await settle(screenOf({ sentAt: 1000, moving: [['robot r still arriving']] }), 4 * SETTLE_POLL_MS);
    expect(report).toEqual({ settled: false, waitedMs: 4 * SETTLE_POLL_MS, still: ['robot r still arriving'] });
  });

  it('says so where no scene holding the change was ever sent', async () => {
    const report = await settle(screenOf({ sentAt: Number.POSITIVE_INFINITY }), SETTLE_POLL_MS);
    expect(report.settled).toBe(false);
    expect(report.still).toEqual(['the latest change is not yet sent to be drawn']);
  });

  // The bug it guards: a bench view shown again made the device drop every frame, and the answer was `settled: true`.
  it('is not settled, at once, where the drawing is failing, however still the screen is', async () => {
    const failing = ['the graphics device rejected 60 commands in the last 2 s, so what they drew is not on the screen; the latest: …'];
    const report = await settle(screenOf({ sentAt: 1000, failingFrom: 1000, failing }), 3000);
    expect(report).toEqual({ settled: false, waitedMs: 0, still: [], failing });
  });

  it('says what is failing along with what is still on its way, once it starts failing', async () => {
    const failing = ['drawing a frame failed 1 time in the last 2 s: boom'];
    const report = await settle(screenOf({ sentAt: 1000, moving: [['robot r rising']], failingFrom: 1000 + SETTLE_POLL_MS, failing }), 3000);
    expect(report).toEqual({ settled: false, waitedMs: SETTLE_POLL_MS, still: ['robot r rising'], failing });
  });
});
