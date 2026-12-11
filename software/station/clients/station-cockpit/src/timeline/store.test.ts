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

describe('what a timeline shows, as data', () => {
  /** A timeline over a recording of a hundred seconds, its newest frame at the end. */
  const timelineOf = () => {
    const timeline = new Timeline(vi.fn());
    timeline.overview = overviewOf(0n, 1000n);
    timeline.noteFrame({ id: 1000n, timeMs: 100_000 });
    const told: string[] = [];
    timeline.onChange = () => told.push(JSON.stringify(timeline.showing()));
    return { timeline, told };
  };

  it('says whether it follows the station and over how long; and held, its window and its cursor', () => {
    const { timeline } = timelineOf();
    expect(timeline.showing()).toEqual({ follow: true, spanMs: 60_000, window: null, cursorMs: null });
    timeline.setSpan(15_000);
    expect(timeline.showing()).toEqual({ follow: true, spanMs: 15_000, window: null, cursorMs: null });
    // The window takes the new stretch with the station's next frame, and is held at that length.
    timeline.noteFrame({ id: 1000n, timeMs: 100_000 });
    timeline.moveTo(50_000);
    timeline.scrubTo(52_000);
    expect(timeline.showing()).toEqual({ follow: false, spanMs: 15_000, window: { startMs: 42_500, endMs: 57_500 }, cursorMs: 52_000 });
    // The window is a value of its own: what was read is not what the timeline goes on to alter.
    const read = timeline.showing();
    timeline.pan(1_000);
    expect(read.window).toEqual({ startMs: 42_500, endMs: 57_500 });
  });

  it('shows again what it showed before, as one change: held where it was held, live where it followed', () => {
    const { timeline, told } = timelineOf();
    const live = timeline.showing();
    timeline.moveTo(50_000);
    timeline.scrubTo(52_000);
    const held = timeline.showing();
    timeline.followLive();
    timeline.setSpan(300_000);
    told.length = 0;
    timeline.show(held);
    expect(timeline.showing()).toEqual(held);
    expect(timeline.follow).toBe(false);
    expect(timeline.window).toEqual({ startMs: 20_000, endMs: 80_000 });
    expect(told).toEqual([JSON.stringify(held)]);
    // The same again is no change.
    timeline.show(held);
    expect(told).toHaveLength(1);
    // Live again, over the stretch it followed then: the window ends at the newest frame.
    timeline.show(live);
    expect(timeline.showing()).toEqual(live);
    expect(timeline.window).toEqual({ startMs: 40_000, endMs: 100_000 });
    expect(told).toHaveLength(2);
  });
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
