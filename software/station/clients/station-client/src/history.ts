import { decodeQueueData, type Decoded, type DecodeOptions } from './decoders.js';
import { parseFrame, type Frame, type ParseFrameOptions } from './frame.js';
import { bytesToId, idToBytes, longToBigint } from './ids.js';
import { INFERENCE_STATES_QUEUE } from './live.js';
import { NormFsError, normFsErrorCode, type NormFsClient, type ReadEntry } from './normfs.js';
import { drivers, inference, startups } from './proto/proto.js';

export { INFERENCE_STATES_QUEUE };

export const STARTUPS_QUEUE = 'startups';

/** Where an index entry says a queue's current data lives. */
export interface QueuePointer {
  queueId: string;
  queueType: drivers.QueueDataType;
  ptr: Uint8Array;
}

/** One inference-states entry: the index of a frame, without any queue payload. */
export interface IndexEntry {
  id: bigint;
  /** Station wall-clock time, in nanoseconds. */
  localStampNs: bigint | null;
  appStartId: bigint | null;
  queues: QueuePointer[];
}

export interface StartupMarker {
  id: bigint;
  /** Frame at which the station run started; null for records from before this field existed. */
  frame: bigint | null;
  version: string;
  gitHash: string;
  localStampNs: bigint | null;
}

type Reader = Pick<NormFsClient, 'readEntry' | 'readRange' | 'readLast' | 'readTail'>;

function toIndexEntry(id: bigint, data: Uint8Array): IndexEntry {
  const index = inference.InferenceRx.decode(data);
  const queues: QueuePointer[] = [];
  for (const entry of index.entries ?? []) {
    if (entry.queue && entry.ptr) {
      queues.push({
        queueId: entry.queue,
        queueType: entry.type ?? drivers.QueueDataType.QDT_SYSTEM,
        ptr: entry.ptr,
      });
    }
  }
  return { id, localStampNs: longToBigint(index.localStampNs), appStartId: longToBigint(index.appStartId), queues };
}

async function mapConcurrent<T>(count: number, concurrency: number, task: (index: number) => Promise<T>): Promise<T[]> {
  const results = new Array<T>(count);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < count) {
      const index = next;
      next += 1;
      // A pool of `concurrency` workers, each pulling the next item.
      // oxlint-disable-next-line no-await-in-loop
      results[index] = await task(index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, count) }, worker));
  return results;
}

/**
 * A range up to this many entries long is sampled in one strided read; a wider
 * one is read a point at a time. A strided read has the station walk through
 * every entry from the first sample to the last, sampled or not: a station read
 * twenty thousand entries in a seventh of a second, and would need minutes for
 * the tens of millions a long recording holds, past the time a client waits.
 * Reading one entry costs the same wherever in the recording it is, and a
 * station answers many at once (measured on one: a hundred and ten
 * milliseconds each one at a time, seven at thirty-two at a time), so the
 * samples of a wide range are read as points, many at a time: the cost is in
 * the samples, not the span.
 */
const WALKS_THROUGH_MOST = 160_000n;
const POINTS_AT_A_TIME = 32;

/** Recorded history of a station, read on demand. */
export class History {
  private firstId: bigint | null = null;

  constructor(private readonly normfs: Reader, private readonly decode: DecodeOptions = {}) {}

  /** Forgets what was learned about this station; call after reconnecting. */
  reset(): void {
    this.firstId = null;
  }

  /** The id of the newest frame. Rejects with `entry-not-found` while the station has recorded none. */
  lastFrameId(): Promise<bigint> {
    return this.normfs.readLast(INFERENCE_STATES_QUEUE).then(
      (entry) => entry.id,
      (error: unknown) => {
        if (normFsErrorCode(error) === 'queue-not-found') {
          throw new NormFsError('entry-not-found', 'the station has not recorded any state yet');
        }
        throw error;
      },
    );
  }

  /** The id of the oldest frame still stored; stations drop their oldest entries over time. */
  async firstFrameId(): Promise<bigint> {
    if (this.firstId !== null) {
      return this.firstId;
    }
    // Probe forwards in doubling steps to pass the gap, then bisect it.
    const last = await this.lastFrameId();
    let missing = -1n;
    let found = last;
    for (let probe = 0n; probe <= last; probe = probe === 0n ? 1n : probe * 2n) {
      // Each probe narrows where the next one may look.
      // oxlint-disable-next-line no-await-in-loop
      if (await this.hasEntry(INFERENCE_STATES_QUEUE, probe)) {
        found = probe;
        break;
      }
      missing = probe;
    }
    this.firstId = await this.firstAvailable(INFERENCE_STATES_QUEUE, missing + 1n, found);
    return this.firstId;
  }

  private async hasEntry(queueId: string, id: bigint): Promise<boolean> {
    try {
      await this.normfs.readEntry(queueId, idToBytes(id));
      return true;
    } catch (error) {
      const code = normFsErrorCode(error);
      // A cloud-only run without a bucket reports queue-not-found for
      // earlier IDs. The tail has already confirmed that the queue exists.
      if (code === 'entry-not-found' || code === 'queue-not-found') return false;
      throw error;
    }
  }

  // The upper bound is an entry we have already read.
  private async firstAvailable(queueId: string, low: bigint, high: bigint): Promise<bigint> {
    while (low < high) {
      const middle = (low + high) / 2n;
      // oxlint-disable-next-line no-await-in-loop
      if (await this.hasEntry(queueId, middle)) {
        high = middle;
      } else {
        low = middle + 1n;
      }
    }
    return low;
  }

  readIndex(id: bigint): Promise<IndexEntry> {
    return this.normfs
      .readEntry(INFERENCE_STATES_QUEUE, idToBytes(id))
      .then((entry) => toIndexEntry(entry.id, entry.data));
  }

  /**
   * Evenly spaced index entries from `from` to `to`, at most `maxSamples` of
   * them: in one strided read where the range is short enough for the station
   * to walk through, and a point at a time where it is not. An id the station
   * no longer holds is skipped, as a strided read would skip it.
   */
  async sampleIndex(from: bigint, to: bigint, maxSamples: number): Promise<IndexEntry[]> {
    if (to < from || maxSamples < 1) {
      return [];
    }
    const span = to - from + 1n;
    const step = span / BigInt(maxSamples) < 1n ? 1n : span / BigInt(maxSamples);
    const limit = Number((span + step - 1n) / step);
    const count = Math.min(limit, maxSamples);
    if (span <= WALKS_THROUGH_MOST) {
      const entries = await this.normfs.readRange(INFERENCE_STATES_QUEUE, idToBytes(from), count, Number(step));
      return entries.map((entry) => toIndexEntry(entry.id, entry.data));
    }
    const read = await mapConcurrent(count, POINTS_AT_A_TIME, async (index) => {
      try {
        const entry = await this.normfs.readEntry(INFERENCE_STATES_QUEUE, idToBytes(from + BigInt(index) * step));
        return toIndexEntry(entry.id, entry.data);
      } catch (error) {
        if (normFsErrorCode(error) === 'entry-not-found') {
          return null;
        }
        throw error;
      }
    });
    return read.filter((entry): entry is IndexEntry => entry !== null);
  }

  /** Reads one frame with every payload its index entry points to. */
  async readFrame(id: bigint, options: ParseFrameOptions = {}): Promise<Frame> {
    const entry = await this.normfs.readEntry(INFERENCE_STATES_QUEUE, idToBytes(id));
    return parseFrame(inference.InferenceRx.decode(entry.data), entry.id, this.normfs, options);
  }

  /** Reads several frames, a few at a time. */
  readFrames(ids: readonly bigint[], options: ParseFrameOptions = {}, concurrency = 8): Promise<Frame[]> {
    return mapConcurrent(ids.length, concurrency, async (index) => this.readFrame(ids[index]!, options));
  }

  /**
   * Reads and decodes each pointer of a queue, a few at a time. A pointer
   * that cannot be read or decoded yields null rather than failing the rest.
   */
  readPayloads(
    queueId: string,
    queueType: drivers.QueueDataType,
    pointers: readonly Uint8Array[],
    concurrency = 8,
  ): Promise<(Decoded | null)[]> {
    return mapConcurrent(pointers.length, concurrency, async (index) => {
      try {
        const entry = await this.normfs.readEntry(queueId, pointers[index]!);
        return decodeQueueData(queueId, queueType, entry.data, this.decode);
      } catch {
        return null;
      }
    });
  }

  /**
   * Reads one value per pointer from a queue. A pointer that cannot be read or
   * decoded yields null rather than failing the whole series.
   */
  async sampleQueue(
    queueId: string,
    queueType: drivers.QueueDataType,
    pointers: readonly Uint8Array[],
    pick: (payload: Decoded) => number | null,
    concurrency = 8,
  ): Promise<(number | null)[]> {
    const payloads = await this.readPayloads(queueId, queueType, pointers, concurrency);
    return payloads.map((payload) => (payload ? pick(payload) : null));
  }

  /**
   * The entries of a queue written after the entry `after`, oldest first, as
   * the station recorded them: every one, in order. The live feed gives only
   * the newest frame at each of its polls, so an entry written and followed
   * by another between two polls is in no frame a client was handed; it is
   * here. With `after` null, the queue's newest entry alone: where to read on
   * from.
   *
   * The newest entry is read first and then exactly the ids up to it, so
   * nothing is asked for that the queue does not hold. More than `most`
   * entries behind, the newest `most` are answered.
   */
  async entriesAfter(queueId: string, after: bigint | null, most = 256): Promise<ReadEntry[]> {
    const last = await this.normfs.readLast(queueId);
    if (after === null) {
      return [last];
    }
    if (last.id <= after) {
      return [];
    }
    if (last.id === after + 1n) {
      return [last];
    }
    const kept = BigInt(Math.max(1, Math.trunc(most)));
    const from = last.id - after > kept ? last.id - kept + 1n : after + 1n;
    const range = (start: bigint) => this.normfs.readRange(queueId, idToBytes(start), Number(last.id - start + 1n));
    try {
      return await range(from);
    } catch (error) {
      // A volatile restart keeps the next ID, so a fresh replay can
      // start before this run's first model or result. A caller resuming
      // from a specific entry must still be told about a missing ID.
      const code = normFsErrorCode(error);
      if (after !== -1n || (code !== 'entry-not-found' && code !== 'queue-not-found')) throw error;
      const first = await this.firstAvailable(queueId, from + 1n, last.id);
      return first === last.id ? [last] : range(first);
    }
  }

  /** The newest `most` entries of a queue, oldest first, as the station recorded them. */
  tail(queueId: string, most: number): Promise<ReadEntry[]> {
    return this.normfs.readTail(queueId, Math.max(1, Math.trunc(most)));
  }

  /** One entry of a queue, by its id. */
  entry(queueId: string, id: bigint): Promise<ReadEntry> {
    return this.normfs.readEntry(queueId, idToBytes(id));
  }

  /** The most recent station starts, oldest first. */
  async startupMarkers(limit = 1000): Promise<StartupMarker[]> {
    const entries = await this.normfs.readTail(STARTUPS_QUEUE, limit).catch((error: unknown) => {
      // A station that never wrote this queue has no markers.
      return normFsErrorCode(error) === 'queue-not-found' ? [] : Promise.reject(error);
    });
    return entries.map((entry) => {
      const startup = startups.StationStartup.decode(entry.data);
      const frame = bytesToId(startup.inferenceQueuePtr ?? undefined);
      return {
        id: entry.id,
        frame: startup.inferenceQueuePtr?.length ? frame : null,
        version: startup.version ?? '',
        gitHash: startup.gitHash ?? '',
        localStampNs: longToBigint(startup.localStampNs),
      };
    });
  }
}
