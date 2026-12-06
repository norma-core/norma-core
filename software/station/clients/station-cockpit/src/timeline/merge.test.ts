import { describe, expect, it } from 'vitest';
import type { TimelineInput } from '../hud/scene.ts';
import { mergeRecordings, onConsoleClock, onStationClock, type RecordingOf } from './merge.ts';

/**
 * The recordings of several sites on one clock. Every site's timeline is
 * read against its own station's wall clock; the console has measured each
 * station's clock against its own, and takes that off to set the rows beside
 * each other.
 */

const NOW = 1_760_000_000_000;
/** A site whose recording runs from `startMs` to `endMs` on its station's clock, following live unless said otherwise. */
function recording(id: string, startMs: number, endMs: number, said: Partial<TimelineInput> = {}, clockOffsetMs: number | null = 0): RecordingOf {
  return {
    id,
    label: `${id}.lan`,
    clockOffsetMs,
    timeline: { axis: { startMs, endMs }, activity: new Uint8Array(60).fill(24), families: new Uint8Array(60).fill(2), startups: [], window: { startMs: endMs - 10_000, endMs }, follow: true, cursorMs: null, loading: false, ...said },
  };
}

describe('one clock for several recordings', () => {
  it('takes a station\'s clock off its times, and puts it back on when the console reaches into its recording', () => {
    // The station's wall clock is 12 ms ahead of the console's: what the station calls 1000 happened at 988 on the console.
    expect(onConsoleClock(1000, 12)).toBe(988);
    expect(onStationClock(988, 12)).toBe(1000);
    for (const offsetMs of [-40, -0.5, 0, 7, 2500]) {
      expect(onStationClock(onConsoleClock(1_760_000_000_123, offsetMs), offsetMs)).toBe(1_760_000_000_123);
    }
  });

  it('sets the recordings beside each other on the console\'s clock, over an axis from the earliest start to the latest end', () => {
    // On their own clocks the two seem to overlap from 60 s on; the lab's clock is a second ahead, so in truth it starts earlier.
    const merged = mergeRecordings([recording('bench-a', 0, 70_000), recording('bench-b', 60_000, 120_000, {}, 1000)], NOW);
    const [benchA, lab] = merged.rows;
    expect(benchA).toMatchObject({ clockRead: true, offsetMs: 0, startMs: 0, endMs: 70_000, follow: true, cursorMs: null, sampling: false });
    expect(lab).toMatchObject({ clockRead: true, offsetMs: 1000, startMs: 59_000, endMs: 119_000, follow: true, cursorMs: null, sampling: false });
    // The window is moved with the rest of the row.
    expect(benchA!.window).toEqual({ startMs: 60_000, endMs: 70_000 });
    expect(lab!.window).toEqual({ startMs: 109_000, endMs: 119_000 });
    expect([merged.startMs, merged.endMs]).toEqual([0, 119_000]);
  });

  it('shows a paused site\'s cursor on the console\'s clock, and which sites follow live', () => {
    const merged = mergeRecordings([recording('bench-a', 0, 70_000, { follow: false, cursorMs: 30_000 }), recording('bench-b', 0, 70_000, {}, -40)], NOW);
    expect(merged.rows[0]).toMatchObject({ follow: false, cursorMs: 30_000 });
    expect(merged.rows[1]).toMatchObject({ follow: true, cursorMs: null });
  });

  it('draws nothing of a site whose overview is still being sampled, and stands a site whose clock is not read on its raw time', () => {
    const sampling = { activity: new Uint8Array(0), families: new Uint8Array(0), loading: true };
    const merged = mergeRecordings([recording('bench-a', 0, 70_000), recording('lab', 0, 70_000, sampling), recording('field', 60_000, 120_000, {}, null)], NOW);
    const [, lab, field] = merged.rows;
    // Still sampling: no stretch, no window, no cursor; said so.
    expect(lab).toMatchObject({ sampling: true, startMs: null, endMs: null, window: null, cursorMs: null });
    // The clock not read yet: shown as it is, with nothing taken off, which may be a few milliseconds or a few seconds out.
    expect(field).toMatchObject({ sampling: false, clockRead: false, offsetMs: 0, startMs: 60_000, endMs: 120_000 });
    expect([merged.startMs, merged.endMs]).toEqual([0, 120_000]);
  });

  it('reads the window\'s history loading as no reason to hide a row: its shape is known', () => {
    const merged = mergeRecordings([recording('bench-a', 0, 70_000, { loading: true })], NOW);
    expect(merged.rows[0]).toMatchObject({ sampling: false, startMs: 0, endMs: 70_000 });
  });

  it('gives a band to draw and drag on where no recording has a shape yet: a minute ending now', () => {
    const sampling = { activity: new Uint8Array(0), families: new Uint8Array(0), loading: true };
    expect(mergeRecordings([], NOW)).toEqual({ rows: [], startMs: NOW - 60_000, endMs: NOW });
    expect(mergeRecordings([recording('bench-a', 0, 70_000, sampling)], NOW)).toMatchObject({ startMs: NOW - 60_000, endMs: NOW });
    // And where a recording is no longer than a moment, the axis is a second, so that there is a band all the same.
    expect(mergeRecordings([recording('bench-a', 70_000, 70_000)], NOW)).toMatchObject({ startMs: 70_000, endMs: 71_000 });
  });
});
