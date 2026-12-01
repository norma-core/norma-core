import { describe, expect, it } from 'vitest';
import type { TimeWindow } from '../timeline/model.ts';
import { sampleTrace, TRACE_SAMPLES, type SampleSource } from './trace.ts';

const window: TimeWindow = { startMs: 0, endMs: 1000 };

/** A series as a source reads it: in place, by index. */
function source(times: number[], values: number[]): SampleSource & { reads: number } {
  const read = { reads: 0 };
  return {
    get length() {
      return times.length;
    },
    time: (index) => times[index]!,
    value: (index) => {
      read.reads += 1;
      return values[index]!;
    },
    ...read,
  };
}

describe('sampleTrace', () => {
  it('puts the last value before each point there, and the range around everything shown', () => {
    // Catches a trace drawn outside its lane: the range has to be the seen one
    // and the shown one together.
    const target = new Float32Array(8);
    const range = sampleTrace(target, window, [source([100, 300, 600], [10, 20, 30])], { min: 0, max: 10 });
    expect(range).toEqual({ min: 0, max: 30 });
    // Eight points, 142.86 ms apart.
    expect([...target].map((value) => (Number.isNaN(value) ? 'gap' : Number(value.toFixed(3))))).toEqual(['gap', 0.333, 0.333, 0.667, 0.667, 1, 1, 1]);
  });

  it('reads several sources in time order, as one series', () => {
    // Catches history and live drawn apart: the live samples take over from where they start, not where history ends.
    const target = new Float32Array(5);
    sampleTrace(target, window, [source([0, 300], [0, 3]), source([500, 800], [6, 9])], { min: 0, max: 0 });
    // Five points, 250 ms apart; the range is 0 to 9.
    expect([...target].map((value) => Number(value.toFixed(3)))).toEqual([0, 0, 0.667, 0.667, 1]);
  });

  it('leaves a gap where the samples stop', () => {
    const target = new Float32Array(11);
    sampleTrace(target, window, [source([0, 100, 200], [0, 1, 2])], { min: 0, max: 0 });
    // Every point is 100 ms apart, so a sample is held for four points, and for three of the source's
    // intervals (300 ms), whichever is longer: the last sample, at 200 ms, reaches to 600 ms.
    // Over the range, 0 to 2, which the samples themselves span.
    expect([...target].map((value) => (Number.isNaN(value) ? 'gap' : value))).toEqual([0, 0.5, 1, 1, 1, 1, 1, 'gap', 'gap', 'gap', 'gap']);
  });

  it('holds a missing value as a gap for as long as it would have held a value', () => {
    const target = new Float32Array(11);
    sampleTrace(target, window, [source([0, 100, 200, 600, 700], [0, 1, Number.NaN, 3, 4])], { min: 0, max: 0 });
    expect([...target].map((value) => (Number.isNaN(value) ? 'gap' : value))).toEqual([0, 0.25, 'gap', 'gap', 'gap', 'gap', 0.75, 1, 1, 1, 1]);
  });

  it('keeps a recording whole where its history was read thinned', () => {
    // Catches a trace in dashes over recorded history: a window's history is read as at most so many samples,
    // further apart than four points, and held for four points alone it comes apart between them.
    const target = new Float32Array(TRACE_SAMPLES);
    const thirtySeconds: TimeWindow = { startMs: 0, endMs: 30_000 };
    // Every 200 ms, as the read thins ten a second to.
    const times = Array.from({ length: 151 }, (_, index) => index * 200);
    sampleTrace(target, thirtySeconds, [source(times, times.map((time) => time / 1000))], { min: 0, max: 0 });
    expect([...target].every((value) => Number.isFinite(value))).toBe(true);
    // The last sample, at 30 s, is the last point: the top of the range.
    expect(target.at(-1)).toBeCloseTo(1, 6);
  });

  it('keeps a hole in the recording a gap, however thinned its history was read', () => {
    const target = new Float32Array(TRACE_SAMPLES);
    const thirtySeconds: TimeWindow = { startMs: 0, endMs: 30_000 };
    // Every 200 ms, with five seconds left out in the middle.
    const times = Array.from({ length: 151 }, (_, index) => index * 200).filter((time) => time < 12_000 || time >= 17_000);
    sampleTrace(target, thirtySeconds, [source(times, times.map((time) => time / 1000))], { min: 0, max: 0 });
    const gaps = [...target].map((value) => Number.isNaN(value));
    // A sample is held for three intervals, 600 ms here: the hole shows from 12.6 s, a little short of 17 s.
    const at = (ms: number): boolean => gaps[Math.round((ms / 30_000) * (TRACE_SAMPLES - 1))]!;
    expect(at(11_900)).toBe(false);
    expect(at(12_500)).toBe(false);
    expect(at(13_000)).toBe(true);
    expect(at(16_500)).toBe(true);
    expect(at(17_000)).toBe(false);
  });

  it('fills the grid the GPU reads, without copying the samples', () => {
    const target = new Float32Array(TRACE_SAMPLES);
    const times = Array.from({ length: 5000 }, (_, index) => index * 0.2);
    const values = times.map((time) => Math.sin(time));
    const history = source(times.slice(0, 4000), values.slice(0, 4000));
    const live = source(times.slice(3000), values.slice(3000));
    sampleTrace(target, window, [history, live], { min: -1, max: 1 });
    expect(target.length).toBe(TRACE_SAMPLES);
    // Over the range seen, -1 to 1: the last sample, a fifth of a millisecond short of the end.
    expect(target.at(-1)).toBeCloseTo((Math.sin(999.8) + 1) / 2, 4);
    expect(target[0]).toBeCloseTo(0.5, 6);
    expect([...target].every((value) => Number.isNaN(value) || (value >= 0 && value <= 1))).toBe(true);
  });
});
