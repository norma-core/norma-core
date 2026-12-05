import { formatDay, formatTick } from '../lib/format.ts';

/** A frame id and the station time it was recorded at. */
export interface TimeMark {
  id: bigint;
  timeMs: number;
}

/** The stretch of time the timeline shows. */
export interface TimeWindow {
  startMs: number;
  endMs: number;
}

/**
 * What a timeline shows, as whoever looks at it set it: whether it follows
 * the station live and over how long a stretch; and where it does not, the
 * window it shows and where its cursor is.
 */
export interface TimelineShown {
  follow: boolean;
  /** The stretch it shows while it follows the station, in milliseconds. */
  spanMs: number;
  /** The window it shows where it does not follow; null while it does, since the window then moves with every frame of the station's. */
  window: TimeWindow | null;
  cursorMs: number | null;
}

export interface Tick {
  timeMs: number;
  label: string;
}

export const MIN_WINDOW_MS = 2_000;

/** Window lengths offered as presets. */
export const WINDOW_SPANS_MS = [5_000, 15_000, 30_000, 60_000, 300_000, 900_000, 3_600_000];

/**
 * Maps frame ids to station time and back. The station only reports times at
 * index entries, so the mapping is a line between two neighbouring samples.
 */
export class TimeAxis {
  readonly marks: TimeMark[];

  constructor(marks: Iterable<TimeMark>) {
    const sorted = [...marks].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    this.marks = sorted.filter((mark, index) => index === 0 || mark.id !== sorted[index - 1]!.id);
  }

  get isEmpty(): boolean {
    return this.marks.length === 0;
  }

  get startMs(): number {
    return this.marks[0]?.timeMs ?? Number.NaN;
  }

  get endMs(): number {
    return this.marks.at(-1)?.timeMs ?? Number.NaN;
  }

  get firstId(): bigint {
    return this.marks[0]?.id ?? 0n;
  }

  get lastId(): bigint {
    return this.marks.at(-1)?.id ?? 0n;
  }

  idToTime(id: bigint): number {
    const marks = this.marks;
    if (marks.length === 0) {
      return Number.NaN;
    }
    if (id <= marks[0]!.id) {
      return marks[0]!.timeMs;
    }
    const last = marks.length - 1;
    if (id >= marks[last]!.id) {
      return marks[last]!.timeMs;
    }
    let low = 0;
    let high = last;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (marks[middle]!.id <= id) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    const left = marks[low]!;
    const right = marks[low + 1]!;
    const ratio = Number(id - left.id) / Number(right.id - left.id);
    return left.timeMs + ratio * (right.timeMs - left.timeMs);
  }

  timeToId(timeMs: number): bigint {
    const marks = this.marks;
    if (marks.length === 0) {
      return 0n;
    }
    if (timeMs <= marks[0]!.timeMs) {
      return marks[0]!.id;
    }
    const last = marks.length - 1;
    if (timeMs >= marks[last]!.timeMs) {
      return marks[last]!.id;
    }
    let low = 0;
    let high = last;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (marks[middle]!.timeMs <= timeMs) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    const left = marks[low]!;
    const right = marks[low + 1]!;
    const ratio = (timeMs - left.timeMs) / (right.timeMs - left.timeMs);
    return left.id + BigInt(Math.round(ratio * Number(right.id - left.id)));
  }
}

/** Keeps the window inside what the station has recorded. */
export function clampWindow(window: TimeWindow, axis: TimeAxis): TimeWindow {
  if (axis.isEmpty) {
    return { startMs: 0, endMs: 0 };
  }
  const start = axis.startMs;
  const end = axis.endMs;
  const requested = window.endMs - window.startMs;
  // A window that makes no sense (not yet set, or not a number) becomes the whole recording.
  const span = Number.isFinite(requested) ? Math.max(MIN_WINDOW_MS, requested) : end - start;
  // A recording shorter than the window is shown whole.
  if (end - start <= span) {
    return { startMs: start, endMs: end };
  }
  const requestedStart = Number.isFinite(window.startMs) ? window.startMs : start;
  const startMs = Math.min(Math.max(requestedStart, start), end - span);
  return { startMs, endMs: startMs + span };
}

/** Scales the window around `pivotMs`, which stays where it is on screen. A factor above 1 zooms out. */
export function zoomWindow(window: TimeWindow, axis: TimeAxis, pivotMs: number, factor: number): TimeWindow {
  const span = window.endMs - window.startMs;
  const newSpan = Math.max(MIN_WINDOW_MS, Math.min(axis.endMs - axis.startMs, span * factor));
  if (newSpan === span) {
    return window;
  }
  const ratio = span > 0 ? (pivotMs - window.startMs) / span : 0.5;
  const startMs = pivotMs - ratio * newSpan;
  return clampWindow({ startMs, endMs: startMs + newSpan }, axis);
}

/** Slides the window in time. */
export function panWindow(window: TimeWindow, axis: TimeAxis, deltaMs: number): TimeWindow {
  return clampWindow({ startMs: window.startMs + deltaMs, endMs: window.endMs + deltaMs }, axis);
}

/** The window of `spanMs` that ends at `endMs`. */
export function windowAt(axis: TimeAxis, endMs: number, spanMs: number): TimeWindow {
  const span = Math.max(MIN_WINDOW_MS, Math.min(spanMs, axis.endMs - axis.startMs));
  const startMs = Math.min(Math.max(endMs - span, axis.startMs), axis.endMs - span);
  return { startMs, endMs: startMs + span };
}

const STEPS_MS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000];
// A second's steps, and then days, weeks, months and years: an overview of a long recording is months wide, and a
// step no longer than a day drew a label a day across it, crowded into one another.
const STEPS_SECONDS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14_400, 43_200, 86_400, 172_800, 604_800, 1_209_600, 2_592_000, 7_776_000, 15_552_000, 31_536_000, 63_072_000, 157_680_000, 315_360_000];

/** Evenly spaced, round-valued ticks that label the window without crowding it. */
export function windowTicks(window: TimeWindow, maxTicks: number): Tick[] {
  if (maxTicks < 1 || !(window.endMs > window.startMs)) {
    return [];
  }
  const span = window.endMs - window.startMs;
  const candidates = span < 1000 ? STEPS_MS : STEPS_SECONDS.map((step) => step * 1000);
  // Strictly below the maximum, because both ends of the window can carry a tick.
  const step = candidates.find((candidate) => span / candidate < maxTicks) ?? candidates.at(-1)!;
  const withDate = span > 12 * 3_600_000;
  const withYear = span > 300 * 86_400_000;
  const ticks: Tick[] = [];
  for (let time = Math.ceil(window.startMs / step) * step; time <= window.endMs; time += step) {
    // A tick a day or more apart is a day: the clock would be noise, and a label wider than the room between ticks.
    ticks.push({ timeMs: time, label: step >= 86_400_000 ? formatDay(time, withYear) : formatTick(time, withDate, step < 1000) });
  }
  return ticks;
}
