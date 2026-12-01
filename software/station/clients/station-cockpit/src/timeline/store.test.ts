import { NormFsError, type History } from '@normacore/station-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Overview } from './history.ts';
import { TimeAxis } from './model.ts';
import { Timeline } from './store.svelte.ts';

const overviewOf = (first: bigint, last: bigint): Overview => ({
  first,
  last,
  axis: new TimeAxis([{ id: first, timeMs: 0 }, { id: last, timeMs: Number(last - first) * 100 }]),
  buckets: 240,
  activity: new Uint8Array(240),
  families: new Uint8Array(240),
  startups: [],
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the timeline', () => {
  it('reads one overview at a time, the next a minute after each, and longer after one that failed', async () => {
    vi.useFakeTimers();
    const pending: Array<{ resolve: (overview: Overview) => void; reject: (error: Error) => void }> = [];
    const read = vi.fn(
      () =>
        new Promise<Overview>((resolve, reject) => {
          pending.push({ resolve, reject });
        }),
    );
    const timeline = new Timeline(read);
    timeline.attach({} as unknown as History);
    // The first is read at once, and nothing is shown until it is answered.
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    expect(timeline.overview).toBeNull();
    expect(timeline.error).toBeNull();
    // Asked for again while it is being read: the station is not asked twice, and once it has answered, it is asked once more.
    void timeline.refreshOverview();
    void timeline.refreshOverview();
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    pending[0]!.resolve(overviewOf(0n, 99n));
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(2);
    expect(timeline.overview?.last).toBe(99n);
    pending[1]!.resolve(overviewOf(0n, 199n));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(3);
    // One that fails is said in words, and the next is left twice as long; and twice again while they keep failing.
    pending[2]!.reject(new NormFsError('timeout'));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(read).toHaveBeenCalledTimes(3);
    expect(timeline.error).toBe('history unavailable: timeout');
    expect(timeline.overview?.last).toBe(199n);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(4);
    pending[3]!.reject(new NormFsError('timeout'));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(read).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(5);
    // One that succeeds clears what was said, and the waits go back to the usual one.
    pending[4]!.resolve(overviewOf(0n, 299n));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(timeline.error).toBeNull();
    expect(read).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(6);
    // Detached, nothing more is asked.
    timeline.detach();
    pending[5]!.resolve(overviewOf(0n, 399n));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(read).toHaveBeenCalledTimes(6);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not say a station that has recorded nothing, or one it is between connections with, as a failure', async () => {
    vi.useFakeTimers();
    for (const code of ['entry-not-found', 'not-connected', 'closed'] as const) {
      const timeline = new Timeline(async () => {
        throw new NormFsError(code);
      });
      timeline.attach({} as unknown as History);
      // oxlint-disable-next-line no-await-in-loop
      await vi.advanceTimersByTimeAsync(0);
      // oxlint-disable-next-line no-await-in-loop
      await vi.advanceTimersByTimeAsync(0);
      expect(timeline.error, code).toBeNull();
      expect(timeline.overview, code).toBeNull();
      timeline.detach();
    }
  });
});
