import type { Frame } from '@normacore/station-client';
import { readingsOf, type Reading } from './readings.ts';

/** One number of one queue, tracked across frames. */
export interface SignalInfo {
  readonly id: string;
  readonly queueId: string;
  readonly path: string;
  readonly queueType: number;
  last: number | null;
  min: number | null;
  max: number | null;
  /** Station wall-clock time of the latest value, in milliseconds. */
  updatedAt: number | null;
  /** How many samples were seen. */
  samples: number;
  /** Exponential average of the relative change between samples; 0 for a value that never moves. */
  activity: number;
  /** A name to show it by where its path is not one a person reads: a servo's reading, say. */
  readonly label?: string;
  /** The unit the value is in, where it has one. */
  readonly unit?: string;
  /** A servo's register, read off its bus. One device's detail: it is not picked for a lane by itself. */
  readonly servo?: { readonly bus: string; readonly motor: number; readonly field: string };
  /** A DOGZILLA reading, keyed by port so device list order never matters. */
  readonly dogzilla?: { readonly port: string; readonly field: string; readonly servo?: number };
}

export interface SignalTarget {
  queueId: string;
  path: string;
  queueType: number;
}

export function signalId(queueId: string, path: string): string {
  return `${queueId}#${path}`;
}

export function parseSignalId(id: string): { queueId: string; path: string } | null {
  const separator = id.indexOf('#');
  if (separator < 0) {
    return null;
  }
  return { queueId: id.slice(0, separator), path: id.slice(separator + 1) };
}

interface Tracked extends SignalInfo {
  previous: number | null;
}

/**
 * The signals lanes are made from by default: the ones that move most. A
 * servo's reading is left out: one device's detail, jittering as registers
 * do, would take every lane from the station's own state.
 */
export function lanesByThemselves(all: readonly SignalInfo[], count: number): SignalInfo[] {
  const station = all.filter((signal) => signal.servo === undefined && signal.dogzilla?.servo === undefined);
  const moving = station.filter((signal) => signal.activity > 0);
  return (moving.length >= count ? moving : station).slice(0, count);
}

/** The public view of a tracked signal; the bookkeeping field stays private. */
function copyInfo(tracked: Tracked | undefined): SignalInfo | undefined {
  if (!tracked) {
    return undefined;
  }
  return {
    id: tracked.id,
    queueId: tracked.queueId,
    path: tracked.path,
    queueType: tracked.queueType,
    last: tracked.last,
    min: tracked.min,
    max: tracked.max,
    updatedAt: tracked.updatedAt,
    samples: tracked.samples,
    activity: tracked.activity,
    ...(tracked.label === undefined ? {} : { label: tracked.label }),
    ...(tracked.unit === undefined ? {} : { unit: tracked.unit }),
    ...(tracked.servo === undefined ? {} : { servo: { ...tracked.servo } }),
    ...(tracked.dogzilla === undefined ? {} : { dogzilla: { ...tracked.dogzilla } }),
  };
}

/** What a tracked signal keeps of where it was read. */
type Origin = Pick<Reading, 'label' | 'unit' | 'servo' | 'dogzilla'>;

const originOf = (reading: Reading): Origin => ({
  ...(reading.label === undefined ? {} : { label: reading.label }),
  ...(reading.unit === undefined ? {} : { unit: reading.unit }),
  ...(reading.servo === undefined ? {} : { servo: { ...reading.servo } }),
  ...(reading.dogzilla === undefined ? {} : { dogzilla: { ...reading.dogzilla } }),
});

const DEFAULT_MAX_SIGNALS = 2000;
const ACTIVITY_DECAY = 0.9;

/** Station wall-clock nanoseconds as milliseconds, without losing the fraction. */
export function stampToMs(stampNs: bigint | null): number | null {
  if (stampNs === null) {
    return null;
  }
  return Number(stampNs / 1_000_000n) + Number(stampNs % 1_000_000n) / 1_000_000;
}

/**
 * Everything numeric the station is reporting right now. Signals are
 * discovered as they appear, so a queue type this console knows nothing about
 * is still listed and plottable.
 */
export class SignalCatalogue {
  private readonly signals = new Map<string, Tracked>();
  private readonly maxSignals: number;
  /** Increases whenever any signal changed; lets viewers skip work when nothing did. */
  version = 0;

  constructor(maxSignals = DEFAULT_MAX_SIGNALS) {
    this.maxSignals = maxSignals;
  }

  get size(): number {
    return this.signals.size;
  }

  get(id: string): SignalInfo | undefined {
    return copyInfo(this.signals.get(id));
  }

  /** Adds one frame. Returns how many signals are new or changed. */
  ingest(frame: Frame): number {
    const timeMs = stampToMs(frame.localStampNs) ?? Date.now();
    let changed = 0;
    for (const entry of frame.entries) {
      if (!entry.data) {
        continue;
      }
      // How a queue is read is the queue's: a servo bus by its motors, any other leaf by leaf.
      for (const signal of readingsOf(entry.queueId, entry.queueType, entry.data)) {
        const id = signalId(entry.queueId, signal.path);
        let tracked = this.signals.get(id);
        if (!tracked) {
          if (this.signals.size >= this.maxSignals) {
            continue;
          }
          tracked = {
            id,
            queueId: entry.queueId,
            path: signal.path,
            queueType: entry.queueType,
            last: null,
            min: null,
            max: null,
            updatedAt: null,
            samples: 0,
            activity: 0,
            previous: null,
            ...originOf(signal),
          };
          this.signals.set(id, tracked);
        }
        const span = tracked.min === null || tracked.max === null ? 0 : tracked.max - tracked.min;
        if (tracked.previous !== null) {
          const change = Math.abs(signal.value - tracked.previous);
          tracked.activity = tracked.activity * ACTIVITY_DECAY + (change / (span || 1)) * (1 - ACTIVITY_DECAY);
        }
        tracked.previous = signal.value;
        tracked.last = signal.value;
        tracked.min = tracked.min === null ? signal.value : Math.min(tracked.min, signal.value);
        tracked.max = tracked.max === null ? signal.value : Math.max(tracked.max, signal.value);
        tracked.updatedAt = timeMs;
        tracked.samples += 1;
        changed += 1;
      }
    }
    if (changed > 0) {
      this.version += 1;
    }
    return changed;
  }

  /**
   * The signals that pass a test, in the order of their ids. Allocates; for a
   * question asked now and then, as when a screen is arranged.
   */
  find(test: (signal: SignalInfo) => boolean): SignalInfo[] {
    const found: SignalInfo[] = [];
    for (const tracked of this.signals.values()) {
      const info = copyInfo(tracked);
      if (info && test(info)) {
        found.push(info);
      }
    }
    return found.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /** All signals, the most active first. Allocates; call when `version` changed. */
  list(): SignalInfo[] {
    const all: SignalInfo[] = [];
    for (const tracked of this.signals.values()) {
      const info = copyInfo(tracked);
      if (info) {
        all.push(info);
      }
    }
    all.sort((a, b) => b.activity - a.activity || (a.id < b.id ? -1 : 1));
    return all;
  }

  target(id: string): SignalTarget | null {
    const parsed = parseSignalId(id);
    const tracked = parsed ? this.signals.get(id) : undefined;
    if (!parsed || !tracked) {
      return null;
    }
    return { queueId: parsed.queueId, path: parsed.path, queueType: tracked.queueType };
  }

  reset(): void {
    this.signals.clear();
    this.version += 1;
  }
}
