import { drivers, inference } from './proto/proto.js';
import { decodeQueueData, type DecodeOptions, type Decoded } from './decoders.js';
import { longToBigint, sameBytes } from './ids.js';
import { NormFsError, type NormFsClient } from './normfs.js';

export interface FrameEntry {
  queueId: string;
  queueType: drivers.QueueDataType;
  /** Pointer to the entry inside its own queue. */
  ptr: Uint8Array;
  /** Decoded payload; null when the payload was skipped, or never read successfully. */
  data: Decoded | null;
  /** The pointer changed but its payload was deliberately not read. */
  skipped: boolean;
  /** The pointer changed and its payload could not be read; `data` is then the last good payload. */
  error: NormFsError | null;
}

/**
 * One inference state: the index entry and the queue entries it points to.
 * A frame is the unit of both live view and history.
 */
export interface Frame {
  id: bigint;
  /** Station wall-clock time of the index entry, in nanoseconds. */
  localStampNs: bigint | null;
  monotonicStampNs: bigint | null;
  appStartId: bigint | null;
  index: inference.InferenceRx;
  entries: FrameEntry[];
}

/**
 * Queue data types whose payloads are left unread unless asked for: the large
 * ones, and the raw serial traffic a servo bus receives, which is bytes under
 * an envelope and nothing a signal is read from. Left unread, a queue is
 * reported as skipped; without this it was read on every frame, or reported as
 * a failure on every frame where no decoder knew it.
 */
export const BULK_QUEUE_TYPES: ReadonlySet<drivers.QueueDataType> = new Set([
  drivers.QueueDataType.QDT_USB_VIDEO_FRAMES,
  drivers.QueueDataType.QDT_HIKMICRO_THERMAL,
  drivers.QueueDataType.QDT_FFMPEG_VIDEO_STREAM_RX,
  drivers.QueueDataType.QDT_ST3215_SERIAL_RX,
  drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_RX,
  drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_TX,
]);

export interface ParseFrameOptions {
  /** Reuses payloads from this frame for queues whose pointer did not change. */
  previous?: Frame | null;
  /** Queue data types whose payloads are left unread. */
  skipQueueTypes?: ReadonlySet<drivers.QueueDataType>;
  /** What a payload's decoding leaves out. */
  decode?: DecodeOptions;
}

type Reader = Pick<NormFsClient, 'readEntry'>;

/**
 * The error of a queue entry that could not be read, made without a stack.
 *
 * A stack keeps the functions it was made on, and a function keeps the scope
 * it was made in. The scope of `parseFrame` holds the frame before the one
 * being read, so an error made there, in every frame, chained each frame to
 * the one before it through the errors' stacks: the newest frame kept every
 * frame there ever was. A station whose frames held a queue this client had no
 * decoder for did that in every frame, and a console following it ran out of
 * memory after nine hours. The stack is the same place every time and says
 * nothing about what went wrong; the code and the message do.
 */
function unreadable(queueId: string, error: unknown): NormFsError {
  if (error instanceof NormFsError) {
    return error;
  }
  const errors = Error as V8Errors;
  const limit = errors.stackTraceLimit;
  errors.stackTraceLimit = 0;
  try {
    return new NormFsError('invalid-response', `queue ${queueId}: ${String(error)}`);
  } finally {
    errors.stackTraceLimit = limit;
  }
}

/**
 * Errors as V8 has them, Node's and Chromium's alike: with the number of
 * frames a new one records. The standard library does not say so, and the
 * package is built without Node's types.
 */
type V8Errors = ErrorConstructor & { stackTraceLimit: number };

/**
 * Reads the queue entries an index entry points to. Reads run in parallel;
 * entries whose pointer is unchanged from `previous` are reused without I/O.
 */
export async function parseFrame(
  index: inference.InferenceRx,
  id: bigint,
  reader: Reader,
  options: ParseFrameOptions = {},
): Promise<Frame> {
  const previous = options.previous ?? null;
  // Pointers are only comparable within one station run.
  const sameRun = previous !== null && previous.appStartId === longToBigint(index.appStartId);
  const last = new Map<string, FrameEntry>();
  if (sameRun) {
    for (const entry of previous.entries) {
      last.set(entry.queueId, entry);
    }
  }
  const skip = options.skipQueueTypes ?? BULK_QUEUE_TYPES;

  const entries = await Promise.all(
    (index.entries ?? []).map(async (descriptor) => {
      const queueId = descriptor.queue;
      const ptr = descriptor.ptr;
      if (!queueId || !ptr) {
        return null;
      }
      const queueType = descriptor.type ?? drivers.QueueDataType.QDT_SYSTEM;
      const before = last.get(queueId);
      if (before && !before.error && sameBytes(before.ptr, ptr)) {
        return before;
      }
      if (skip.has(queueType)) {
        return { queueId, queueType, ptr, data: null, skipped: true, error: null };
      }
      try {
        const entry = await reader.readEntry(queueId, ptr);
        return {
          queueId,
          queueType,
          ptr,
          data: decodeQueueData(queueId, queueType, entry.data, options.decode),
          skipped: false,
          error: null,
        };
      } catch (error) {
        return {
          queueId,
          queueType,
          ptr,
          data: before?.data ?? null,
          skipped: false,
          error: unreadable(queueId, error),
        };
      }
    }),
  );

  return {
    id,
    localStampNs: longToBigint(index.localStampNs),
    monotonicStampNs: longToBigint(index.monotonicStampNs),
    appStartId: longToBigint(index.appStartId),
    index,
    entries: entries.filter((entry): entry is FrameEntry => entry !== null),
  };
}
