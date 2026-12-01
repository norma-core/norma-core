import type { SeriesBuffer } from '../session/live-buffer.ts';
import type { SeriesSlice } from '../timeline/history.ts';
import type { TimeWindow } from '../timeline/model.ts';

/**
 * How many points a trace is drawn from, whatever the window. The GPU draws
 * the line between them, so the main thread never builds geometry for it.
 */
export const TRACE_SAMPLES = 1024;

/** Samples in time order, read in place: nothing is copied to draw a trace. */
export interface SampleSource {
  readonly length: number;
  time(index: number): number;
  value(index: number): number;
}

/** History as it was read, in place. Set it to a series; it reads it until it is set again. */
export class SliceSource implements SampleSource {
  private times: Float64Array | null = null;
  private values: Float32Array | null = null;

  set(series: SeriesSlice | null): void {
    this.times = series?.times ?? null;
    this.values = series?.values ?? null;
  }

  get length(): number {
    return this.times?.length ?? 0;
  }

  time(index: number): number {
    return this.times![index]!;
  }

  value(index: number): number {
    return this.values![index]!;
  }
}

/** The live samples of a buffer from a time on, in place: the ring is read where it is. */
export class BufferSource implements SampleSource {
  private buffer: SeriesBuffer | null = null;
  private from = 0;

  set(buffer: SeriesBuffer, fromMs: number): void {
    this.buffer = buffer;
    this.from = Math.max(0, buffer.indexFrom(fromMs));
  }

  get length(): number {
    return this.buffer ? this.buffer.size - this.from : 0;
  }

  time(index: number): number {
    return this.buffer!.time(this.from + index);
  }

  value(index: number): number {
    return this.buffer!.value(this.from + index);
  }
}

/** Where each source has been read to, and for how long after one of its samples a point still shows it. Scratches of the module's own: this runs on one thread. */
const cursors = new Int32Array(4);
const holds = new Float64Array(4);

/** How far apart a source's samples are, on average: what it was read as, not what the station wrote. */
function cadence(source: SampleSource): number {
  return source.length > 1 ? (source.time(source.length - 1) - source.time(0)) / (source.length - 1) : 0;
}

export interface Range {
  min: number;
  max: number;
}

/**
 * Puts a signal's value across the window into `target`, one value for each
 * of its points, as a number from 0 at the bottom of the range to 1 at the
 * top; a gap is NaN. The sources are read in time order and never copied.
 *
 * The range the values are placed over is returned: what the station has
 * been seen to report (`seen`) together with everything in the sources, so
 * that history from a quieter or busier moment is inside the lane too.
 *
 * A point with no sample this close before it is a gap, not a value held:
 * four points, or three of its source's intervals, whichever is longer. A
 * window's history is read as at most so many samples, the further apart the
 * longer the window. Held for four points alone, a recording that never
 * stopped would come out as dashes, and over a long window as nothing at all.
 */
export function sampleTrace(
  target: Float32Array,
  window: TimeWindow,
  sources: ReadonlyArray<SampleSource>,
  seen: Range,
): Range {
  let low = seen.min;
  let high = seen.max;
  for (const source of sources) {
    for (let index = 0; index < source.length; index += 1) {
      const value = source.value(index);
      if (Number.isFinite(value)) {
        if (value < low) {
          low = value;
        }
        if (value > high) {
          high = value;
        }
      }
    }
  }
  const span = high - low || 1;

  const points = target.length;
  const across = window.endMs - window.startMs;
  cursors.fill(0);
  const floor = (across / (points - 1)) * 4;
  for (let source = 0; source < sources.length; source += 1) {
    holds[source] = Math.max(floor, 3 * cadence(sources[source]!));
  }
  let last = Number.NaN;
  let lastAt = Number.NEGATIVE_INFINITY;
  let lastHold = floor;
  for (let point = 0; point < points; point += 1) {
    const at = window.startMs + (point / (points - 1)) * across;
    // Take every sample up to this point, from whichever source comes next in time.
    for (;;) {
      let nextSource = -1;
      let nextTime = Number.POSITIVE_INFINITY;
      for (let source = 0; source < sources.length; source += 1) {
        const index = cursors[source]!;
        if (index < sources[source]!.length) {
          const time = sources[source]!.time(index);
          if (time <= at && time < nextTime) {
            nextTime = time;
            nextSource = source;
          }
        }
      }
      if (nextSource < 0) {
        break;
      }
      last = sources[nextSource]!.value(cursors[nextSource]!);
      lastAt = nextTime;
      lastHold = holds[nextSource]!;
      cursors[nextSource] = cursors[nextSource]! + 1;
    }
    target[point] = Number.isFinite(last) && at - lastAt <= lastHold ? (last - low) / span : Number.NaN;
  }
  return { min: low, max: high };
}
