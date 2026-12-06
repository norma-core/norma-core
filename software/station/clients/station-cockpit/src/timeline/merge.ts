import type { TimelineInput } from '../hud/scene.ts';

/**
 * Several sites' recordings on one clock. Each site's timeline is read
 * against its own station's wall clock, and no two stations agree to the
 * millisecond; the console has measured each station's clock against its own
 * (`clockOffsetMs`, the station's wall clock minus the console's), and that
 * is what puts the recordings beside each other. Nothing here reads a station
 * or knows the screen: rows go where they go on the console's clock, and a
 * row whose site's clock has not been read yet stands on its raw time and
 * says so.
 */

/** A site as its recording is merged: its timeline as the scene has it, and how far its station's clock is from the console's. */
export interface RecordingOf {
  id: string;
  label: string;
  timeline: TimelineInput | null;
  /** The station's wall clock minus the console's, in milliseconds; null until the console has read it. */
  clockOffsetMs: number | null;
}

/** One site's recording on the console's clock. */
export interface RecordingRow {
  site: RecordingOf;
  /** What was taken off the site's station times to put them on the console's clock; nothing where the clock was not read. */
  offsetMs: number;
  /** Whether the site's clock has been read; where not, the row stands on its raw time, a few milliseconds or a few seconds out. */
  clockRead: boolean;
  /** When the recording starts and ends, on the console's clock; null while its shape is being sampled. */
  startMs: number | null;
  endMs: number | null;
  /** The window the site's timeline shows, on the console's clock; null while the shape is being sampled. */
  window: { startMs: number; endMs: number } | null;
  /** Where the site's cursor is, on the console's clock; null while it follows live. */
  cursorMs: number | null;
  /** Whether the site's timeline follows its station. */
  follow: boolean;
  /** The site's recording has no shape yet, its overview still being sampled: its row says so and shows nothing. */
  sampling: boolean;
}

export interface MergedRecordings {
  rows: RecordingRow[];
  /** The stretch of time the rows are drawn over, on the console's clock: from the earliest start to the latest end among them. */
  startMs: number;
  endMs: number;
}

/** A station time on the console's clock. */
export const onConsoleClock = (stationMs: number, offsetMs: number): number => stationMs - offsetMs;

/** A console time on a station's clock. */
export const onStationClock = (consoleMs: number, offsetMs: number): number => consoleMs + offsetMs;

/**
 * Puts the recordings of the sites on one axis, the console's clock. Where
 * no site's recording has a shape yet, the axis is a minute ending now, so
 * that there is a band to draw and to drag on all the same; and where the
 * shape is no longer than a moment, it is made a second, for the same reason.
 */
export function mergeRecordings(sites: readonly RecordingOf[], nowMs: number = Date.now()): MergedRecordings {
  const rows = sites.map((site): RecordingRow => {
    const offsetMs = site.clockOffsetMs ?? 0;
    const timeline = site.timeline;
    // An overview always has its buckets; a timeline without them has had none read yet. (Its `loading` is of the window's history, which the row shows all the same.)
    const sampling = timeline === null || timeline.activity.length === 0;
    return {
      site,
      offsetMs,
      clockRead: site.clockOffsetMs !== null,
      startMs: timeline && !sampling ? onConsoleClock(timeline.axis.startMs, offsetMs) : null,
      endMs: timeline && !sampling ? onConsoleClock(timeline.axis.endMs, offsetMs) : null,
      window: timeline && !sampling ? { startMs: onConsoleClock(timeline.window.startMs, offsetMs), endMs: onConsoleClock(timeline.window.endMs, offsetMs) } : null,
      cursorMs: timeline && !sampling && timeline.cursorMs !== null ? onConsoleClock(timeline.cursorMs, offsetMs) : null,
      follow: timeline ? timeline.follow : true,
      sampling,
    };
  });
  const starts = rows.flatMap((row) => (row.startMs === null ? [] : [row.startMs]));
  const ends = rows.flatMap((row) => (row.endMs === null ? [] : [row.endMs]));
  const startMs = starts.length === 0 ? nowMs - 60_000 : Math.min(...starts);
  const endMs = Math.max(ends.length === 0 ? nowMs : Math.max(...ends), startMs + 1000);
  return { rows, startMs, endMs };
}
