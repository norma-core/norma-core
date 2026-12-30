import {
  History,
  drivers,
  sameBytes,
  type Decoded,
  type StartupMarker,
} from '@normacore/station-client';
import { stampToMs, type SignalTarget } from '../session/catalogue.ts';
import { pickReading } from '../session/readings.ts';
import { TimeAxis } from './model.ts';

/** What a queue is about; drives the colour of activity on the overview. */
export type QueueFamily = 'system' | 'motion' | 'video' | 'sensor' | 'command';

export const FAMILY_BITS: Record<QueueFamily, number> = {
  system: 1,
  motion: 2,
  video: 4,
  sensor: 8,
  command: 16,
};

const Q = drivers.QueueDataType;

export function queueFamily(queueType: number): QueueFamily {
  switch (queueType) {
    case Q.QDT_NORMFS_CONNECTIONS:
    case Q.QDT_SYSTEM:
      return 'system';
    case Q.QDT_ST3215_INFERENCE:
    case Q.QDT_VESC_TRAMPA_INFERENCE:
    case Q.QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE:
    case Q.QDT_MOTOR_MIRRORING_RX:
    case Q.QDT_INFERENCE_FRAMES:
      return 'motion';
    case Q.QDT_USB_VIDEO_FRAMES:
    case Q.QDT_HIKMICRO_THERMAL:
    case Q.QDT_FFMPEG_VIDEO_STREAM_RX:
      return 'video';
    case Q.QDT_ST3215_SERIAL_TX:
    case Q.QDT_VESC_TRAMPA_SERIAL_TX:
    case Q.QDT_USB_VIDEO_TX:
    case Q.QDT_PWM_OUTPUT_TX:
    case Q.QDT_STATION_COMMANDS:
      return 'command';
    default:
      return 'sensor';
  }
}

/** The whole recording of a station, reduced to one line: when was anything happening. */
export interface Overview {
  readonly first: bigint;
  readonly last: bigint;
  readonly axis: TimeAxis;
  readonly buckets: number;
  /** Per bucket: how many queues produced new data, scaled to 0..255. */
  readonly activity: Uint8Array;
  /** Per bucket: the families (see `FAMILY_BITS`) that produced new data. */
  readonly families: Uint8Array;
  readonly startups: StartupMarker[];
}

/**
 * The overview is of the whole recording, however long: its samples are read
 * from the station a point at a time where the recording is too long to walk
 * through (`History.sampleIndex` says where that line is), so a station that
 * has recorded for weeks is asked for the same few hundred reads as one that
 * has recorded for minutes.
 */

const ACTIVITY_SCALE = 24;

export async function loadOverview(history: History, buckets: number): Promise<Overview> {
  const first = await history.firstFrameId();
  const last = await history.lastFrameId();
  const samples = await history.sampleIndex(first, last, buckets * 2);

  const marks: { id: bigint; timeMs: number }[] = [];
  for (const sample of samples) {
    const timeMs = stampToMs(sample.localStampNs);
    if (timeMs !== null) {
      marks.push({ id: sample.id, timeMs });
    }
  }
  // Sampling may stop short of the newest frame; the axis has to reach it, or
  // "now" would sit outside the timeline.
  const newest = samples.at(-1);
  if (!newest || newest.id !== last) {
    const tail = await history.readIndex(last).catch(() => null);
    const tailMs = tail ? stampToMs(tail.localStampNs) : null;
    if (tail && tailMs !== null) {
      marks.push({ id: tail.id, timeMs: tailMs });
    }
  }

  const span = Number(last - first) + 1;
  const activity = new Uint8Array(buckets);
  const families = new Uint8Array(buckets);
  const lastPointer = new Map<string, Uint8Array>();
  let current = -1;
  let changed = 0;
  let bits = 0;
  const commit = (bucket: number): void => {
    if (bucket >= 0) {
      activity[bucket] = Math.min(255, changed * ACTIVITY_SCALE);
      families[bucket] = bits;
    }
  };

  for (const sample of samples) {
    const bucket = Math.min(buckets - 1, Math.floor((Number(sample.id - first) / span) * buckets));
    if (bucket !== current) {
      commit(current);
      current = bucket;
      changed = 0;
      bits = 0;
    }
    for (const queue of sample.queues) {
      const before = lastPointer.get(queue.queueId);
      if (before && !sameBytes(before, queue.ptr)) {
        changed += 1;
        bits |= FAMILY_BITS[queueFamily(queue.queueType)];
      }
      lastPointer.set(queue.queueId, queue.ptr);
    }
  }
  commit(current);

  // A station that never wrote its startups queue simply has no markers.
  const startups = await history.startupMarkers().catch(() => []);

  return { first, last, axis: new TimeAxis(marks), buckets, activity, families, startups };
}

/** Samples of one signal over a window; a NaN value is a gap. */
export interface SeriesSlice {
  readonly times: Float64Array;
  readonly values: Float32Array;
}

export interface WindowData {
  readonly first: bigint;
  readonly last: bigint;
  /** The frame each sample was read at, in the order of a series' samples; none where nothing was read. */
  readonly frames: readonly bigint[];
  /** By signal id; only for the targets that were found in the index. */
  readonly series: Map<string, SeriesSlice>;
}

/**
 * Samples the window once and reads every queue once, so lanes that come
 * from the same queue (for example all CPU cores) share their reads. Each
 * signal is read from its payload as its queue is read (`pickReading`): a
 * servo's register by its bus and motor, any other number by its path.
 */
export async function loadWindow(
  history: History,
  targets: ReadonlyMap<string, SignalTarget>,
  from: bigint,
  to: bigint,
  maxSamples: number,
  read: (queueId: string, queueType: number, payload: unknown, path: string) => number | null = pickReading,
): Promise<WindowData> {
  const series = new Map<string, SeriesSlice>();
  if (to < from || targets.size === 0) {
    return { first: from, last: to, frames: [], series };
  }
  const samples = await history.sampleIndex(from, to, maxSamples);
  if (samples.length === 0) {
    return { first: from, last: to, frames: [], series };
  }
  const times = Float64Array.from(samples, (sample) => stampToMs(sample.localStampNs) ?? Number.NaN);

  const groups = new Map<string, { queueType: number; signals: Array<{ id: string; path: string }> }>();
  for (const [id, target] of targets) {
    const group = groups.get(target.queueId) ?? { queueType: target.queueType, signals: [] };
    group.signals.push({ id, path: target.path });
    groups.set(target.queueId, group);
  }

  await Promise.all(
    [...groups].map(async ([queueId, group]) => {
      // One entry per sample: which pointer the index named for this queue.
      const pointers: Array<Uint8Array | null> = samples.map(
        (sample) => sample.queues.find((queue) => queue.queueId === queueId)?.ptr ?? null,
      );
      const present = pointers.filter((pointer): pointer is Uint8Array => pointer !== null);
      // A queue the index never names in this window has no series at all.
      if (present.length === 0) {
        return;
      }
      const payloads = await history.readPayloads(queueId, group.queueType, present);
      let next = 0;
      const perSample: Array<Decoded | null> = pointers.map((pointer) =>
        pointer === null ? null : (payloads[next++] ?? null),
      );
      for (const signal of group.signals) {
        const values = new Float32Array(samples.length);
        for (let i = 0; i < samples.length; i += 1) {
          const payload = perSample[i];
          values[i] = payload ? (read(queueId, group.queueType, payload, signal.path) ?? Number.NaN) : Number.NaN;
        }
        series.set(signal.id, { times, values });
      }
    }),
  );

  return { first: samples[0]!.id, last: samples.at(-1)!.id, frames: samples.map((sample) => sample.id), series };
}
