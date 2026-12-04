import { normFsErrorCode, type History } from '@normacore/station-client';
import { loadOverview, type Overview } from './history.ts';
import {
  WINDOW_SPANS_MS,
  TimeAxis,
  clampWindow,
  panWindow,
  windowAt,
  zoomWindow,
  type TimeWindow,
  type TimelineShown,
} from './model.ts';

const OVERVIEW_BUCKETS = 240;
/** How soon after one overview the next is read: the station keeps recording, and the strip has to keep up with it. Each is a few hundred reads, so they are spaced. */
const REFRESH_MS = 60_000;
/** How long to wait after an overview that failed, doubled each time up to this: a station that cannot give it is not asked again and again. */
const RETRY_MS = { least: 30_000, most: 600_000 };
/** How often the DOM is told the window moved while the station streams. */
const CLOCK_INTERVAL_MS = 100;

/**
 * What the timeline shows and whether it follows the station. All state is
 * Svelte 5 state; history loading is started from here and consumed by the
 * console.
 */
export class Timeline {
  overview = $state<Overview | null>(null);
  /**
   * Not state: it moves with every frame while following, and nothing that
   * changes with it needs to be redrawn more than ten times a second.
   * `clockTick` is; anything of the window the DOM shows reads it first.
   */
  window: TimeWindow = { startMs: 0, endMs: 0 };
  /** Increases at most ten times a second, and at once on anything a person does. */
  clockTick = $state(0);
  follow = $state(true);
  spanMs = $state<number>(WINDOW_SPANS_MS[3]!);
  cursorMs = $state<number | null>(null);
  /** History for the visible window is being read from the station. */
  loading = $state(false);
  error = $state<string | null>(null);

  private history: History | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  /** An overview is being read: none other is asked for until it is answered, and one asked for meanwhile follows it. */
  private reading = false;
  private again = false;
  /** Overviews in a row that failed. */
  private failures = 0;
  private clockAt = -Infinity;
  private newestFrame: { id: bigint; timeMs: number } | null = null;
  private extentCache: { frameId: bigint; axis: TimeAxis } | null = null;

  /**
   * The recorded time range, stretched to the newest frame. The overview is
   * only read now and then, so without this "now" would fall outside the axis.
   */
  get extent(): TimeAxis | null {
    const recorded = this.overview?.axis ?? null;
    const frame = this.newestFrame;
    if (!recorded || !frame || frame.timeMs <= recorded.endMs) {
      return recorded;
    }
    if (this.extentCache?.frameId !== frame.id) {
      this.extentCache = { frameId: frame.id, axis: new TimeAxis([...recorded.marks, frame]) };
    }
    return this.extentCache.axis;
  }

  constructor(private readonly read: (history: History, buckets: number) => Promise<Overview> = loadOverview) {}

  attach(history: History): void {
    this.detach();
    this.history = history;
    this.reading = false;
    this.again = false;
    this.failures = 0;
    this.overview = null;
    this.error = null;
    this.follow = true;
    this.cursorMs = null;
    this.newestFrame = null;
    this.extentCache = null;
    // There is nothing to read until the connection is up; the caller refreshes
    // when it is, and each next one a while after the last, for as long as the station is there.
    this.refreshIn(0);
  }

  detach(): void {
    this.clearTimer();
    this.history = null;
  }

  private clearTimer(): void {
    if (this.refreshTimer !== null) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private refreshIn(ms: number): void {
    this.clearTimer();
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.refreshOverview();
    }, ms);
  }

  /**
   * Reads the recording's shape again; the station keeps recording. One is read
   * at a time: a station walks through the recording for each, and goes on
   * walking after a client has stopped waiting, so two at once would be twice
   * the work for one strip. After one that failed the next is left longer,
   * twice as long each time.
   */
  async refreshOverview(): Promise<void> {
    const history = this.history;
    if (!history) {
      return;
    }
    if (this.reading) {
      this.again = true;
      return;
    }
    this.clearTimer();
    this.reading = true;
    let wait = REFRESH_MS;
    try {
      const overview = await this.read(history, OVERVIEW_BUCKETS);
      if (this.history === history) {
        this.overview = overview;
        this.extentCache = null;
        this.error = null;
        this.failures = 0;
        if (!this.follow) {
          this.window = clampWindow(this.window, this.extent ?? overview.axis);
          this.clockTick += 1;
        }
      }
    } catch (error) {
      wait = Math.min(RETRY_MS.most, RETRY_MS.least * 2 ** Math.min(10, this.failures));
      if (this.history === history) {
        // A station that has not recorded anything yet has no overview; that is not a failure.
        // Being between connections is a state, not a failure to report.
        const code = normFsErrorCode(error);
        if (code !== 'entry-not-found' && code !== 'not-connected' && code !== 'closed') {
          this.error = error instanceof Error ? `history unavailable: ${error.message}` : String(error);
          this.failures += 1;
        }
      }
    } finally {
      this.reading = false;
      if (this.history === history) {
        this.refreshIn(this.again ? 0 : wait);
        this.again = false;
      }
    }
  }

  /** Lets the DOM catch up with the window: at most ten times a second while the station streams. */
  private tickClock(): void {
    const now = performance.now();
    if (now - this.clockAt < CLOCK_INTERVAL_MS) {
      return;
    }
    this.clockAt = now;
    this.clockTick += 1;
  }

  /** Tells the timeline about the newest frame; the window follows it while live. */
  noteFrame(frame: { id: bigint; timeMs: number }): void {
    this.newestFrame = frame;
    if (this.follow) {
      this.window = this.followWindow(frame.timeMs);
      this.tickClock();
    }
  }

  /**
   * Told once what the timeline shows has been changed by whoever looks at
   * it: its span, its window, its cursor, or whether it follows the station.
   * Not of the window following the station by itself. Set by whoever keeps
   * an account of changes.
   */
  onChange: (() => void) | null = null;

  /** What a change is told by: everything of the timeline that whoever looks at it can set. */
  private shown(): string {
    return `${this.follow}:${this.spanMs}:${this.cursorMs}:${this.follow ? '' : `${this.window.startMs}:${this.window.endMs}`}`;
  }

  /** Tells of a change where what the timeline shows is not what it was. */
  private tell(before: string): void {
    if (this.onChange && this.shown() !== before) {
      this.onChange();
    }
  }

  /** What the timeline shows, as data: what `onChange` tells a change of, and nothing of a window that follows the station by itself. */
  showing(): TimelineShown {
    return { follow: this.follow, spanMs: this.spanMs, window: this.follow ? null : { startMs: this.window.startMs, endMs: this.window.endMs }, cursorMs: this.cursorMs };
  }

  /**
   * Shows what it showed before, as `showing` gave it: following the station
   * over that stretch, or held at that window and that cursor. One change,
   * told once.
   */
  show(shown: TimelineShown): void {
    const before = this.shown();
    this.spanMs = shown.spanMs;
    if (shown.follow || shown.window === null) {
      this.follow = true;
      this.cursorMs = null;
      this.window = this.followWindow(this.newestFrame?.timeMs ?? this.extent?.endMs ?? this.window.endMs);
    } else {
      this.follow = false;
      this.window = { startMs: shown.window.startMs, endMs: shown.window.endMs };
      this.cursorMs = shown.cursorMs;
    }
    this.clockTick += 1;
    this.tell(before);
  }

  setSpan(spanMs: number): void {
    const before = this.shown();
    this.spanMs = spanMs;
    this.clockTick += 1;
    this.tell(before);
  }

  zoom(pivotMs: number, factor: number): void {
    const axis = this.extent;
    if (!axis) {
      return;
    }
    const before = this.shown();
    this.follow = false;
    this.window = zoomWindow(this.window, axis, pivotMs, factor);
    this.clockTick += 1;
    if (this.cursorMs !== null) {
      this.cursorMs = Math.min(Math.max(this.cursorMs, this.window.startMs), this.window.endMs);
    }
    this.tell(before);
  }

  pan(deltaMs: number): void {
    const axis = this.extent;
    if (!axis) {
      return;
    }
    const before = this.shown();
    this.follow = false;
    this.window = panWindow(this.window, axis, deltaMs);
    this.clockTick += 1;
    if (this.cursorMs !== null) {
      this.cursorMs = Math.min(Math.max(this.cursorMs, this.window.startMs), this.window.endMs);
    }
    this.tell(before);
  }

  /** Stops following and moves the window so that `timeMs` sits in its middle. */
  moveTo(timeMs: number): void {
    const axis = this.extent;
    if (!axis) {
      return;
    }
    const before = this.shown();
    this.follow = false;
    const span = this.window.endMs - this.window.startMs;
    this.window = clampWindow({ startMs: timeMs - span / 2, endMs: timeMs + span / 2 }, axis);
    this.clockTick += 1;
    if (this.cursorMs !== null) {
      this.cursorMs = Math.min(Math.max(this.cursorMs, this.window.startMs), this.window.endMs);
    }
    this.tell(before);
  }

  /** Stops following and puts the cursor at a time in the window. */
  scrubTo(timeMs: number): void {
    const before = this.shown();
    this.follow = false;
    this.cursorMs = Math.min(Math.max(timeMs, this.window.startMs), this.window.endMs);
    this.clockTick += 1;
    this.tell(before);
  }

  /** Back to the newest frame. */
  followLive(): void {
    const before = this.shown();
    this.follow = true;
    this.cursorMs = null;
    this.window = this.followWindow(this.newestFrame?.timeMs ?? this.extent?.endMs ?? this.window.endMs);
    this.clockTick += 1;
    this.tell(before);
  }

  private followWindow(endMs: number): TimeWindow {
    const axis = this.extent;
    return axis ? windowAt(axis, endMs, this.spanMs) : { startMs: endMs - this.spanMs, endMs };
  }
}
