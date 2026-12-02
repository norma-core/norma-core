import { describe, expect, it } from 'vitest';
import { settle, SETTLE_POLL_MS, type Screen } from './settle.ts';

/**
 * A screen on a clock of its own: the scene holding the change is sent at
 * `sentAt`, the layout moves until `assembledAt`, and the renderer reports
 * what each answer in `moving` says, one answer to each asking, the last for
 * good.
 */
function screenOf(options: { sentAt?: number; assembledAt?: number; moving?: string[][] }): Screen & { asked: number } {
  let clock = 1000;
  const moving = options.moving ?? [[]];
  const screen = {
    asked: 0,
    sentSince: (at: number) => clock >= (options.sentAt ?? 0) && (options.sentAt ?? at) >= at,
    assembling: (now: number) => now < (options.assembledAt ?? 0),
    stillMoving: async () => moving[Math.min(screen.asked++, moving.length - 1)]!,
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
});
