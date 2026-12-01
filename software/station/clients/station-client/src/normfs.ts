import Long from 'long';
import { decompress } from 'fzstd';
import { Emitter, type Unsubscribe } from './emitter.js';
import { bytesToId, idToBytes } from './ids.js';
import { normfs } from './proto/proto.js';

export const CLIENT_VERSION = 1;
const SETUP_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 30_000;
const ACCEPT_ENCODINGS = [normfs.Encoding.ENC_ZSTD];

export type NormFsErrorCode =
  | 'not-connected'
  | 'timeout'
  | 'queue-not-found'
  | 'entry-not-found'
  | 'server-error'
  | 'closed'
  | 'invalid-response'
  | 'version-mismatch';

export class NormFsError extends Error {
  constructor(
    readonly code: NormFsErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'NormFsError';
  }
}

const NOT_CONNECTED = new NormFsError('not-connected');
const TIMEOUT = new NormFsError('timeout');
const QUEUE_NOT_FOUND = new NormFsError('queue-not-found');
const ENTRY_NOT_FOUND = new NormFsError('entry-not-found');
const SERVER_ERROR = new NormFsError('server-error');
const CLOSED = new NormFsError('closed');

export function normFsErrorCode(error: unknown): NormFsErrorCode | null {
  return error instanceof NormFsError ? error.code : null;
}

export interface ReadEntry {
  id: bigint;
  data: Uint8Array;
}

export interface ReadEvents {
  data: ReadEntry;
  end: undefined;
  error: NormFsError;
}

/** The entries of one read request, in queue order. */
export class ReadStream extends Emitter<ReadEvents> {
  private finished = false;

  constructor(private readonly onFinished: () => void) {
    super();
  }

  /** Stops listening. The station may still send the remaining entries; they are dropped. */
  cancel(): void {
    this.finish();
  }

  /** Collects every entry; rejects on the first error. */
  toArray(): Promise<ReadEntry[]> {
    return new Promise((resolve, reject) => {
      const entries: ReadEntry[] = [];
      const offData = this.on('data', (entry) => {
        entries.push(entry);
      });
      const offEnd = this.on('end', () => {
        offData();
        offError();
        resolve(entries);
      });
      const offError = this.on('error', (error) => {
        offData();
        offEnd();
        reject(error);
      });
    });
  }

  /** Resolves with the first entry. */
  first(): Promise<ReadEntry> {
    return new Promise((resolve, reject) => {
      const subscriptions: Unsubscribe[] = [];
      const settle = () => {
        for (const unsubscribe of subscriptions) {
          unsubscribe();
        }
      };
      subscriptions.push(
        this.on('data', (entry) => {
          settle();
          resolve(entry);
        }),
        this.on('end', () => {
          settle();
          reject(ENTRY_NOT_FOUND);
        }),
        this.on('error', (error) => {
          settle();
          reject(error);
        }),
      );
    });
  }

  push(entry: ReadEntry): void {
    if (!this.finished) {
      this.emit('data', entry);
    }
  }

  complete(): void {
    if (this.finished) {
      return;
    }
    this.finish();
    this.emit('end', undefined);
  }

  fail(error: NormFsError): void {
    if (this.finished) {
      return;
    }
    this.finish();
    this.emit('error', error);
  }

  private finish(): void {
    this.finished = true;
    this.onFinished();
  }
}

export interface ReadRequest {
  /** Start at this entry id. */
  id?: Uint8Array;
  /** Start this many entries before the newest entry; zero reads the newest one. */
  fromTail?: Uint8Array;
  /** At most this many entries. Zero follows the queue: every entry from the start on is sent as it is written, until the connection closes. */
  limit: number;
  /** Advance this many entries between results. */
  step?: number;
}

type Send = (bytes: Uint8Array<ArrayBuffer>) => boolean;

interface PendingRead {
  stream: ReadStream;
  /** A follow has none: it is meant to stay open for as long as the connection does. */
  timeout: ReturnType<typeof setTimeout> | undefined;
}

interface PendingWrite {
  resolve: (ids: Uint8Array[]) => void;
  reject: (error: NormFsError) => void;
  timeout: ReturnType<typeof setTimeout>;
}

/** Encodes one client message, ready to send on the socket. */
export function encodeClientRequest(request: normfs.IClientRequest): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(normfs.ClientRequest.encode(normfs.ClientRequest.create(request)).finish());
}

const encodeRequest = encodeClientRequest;

function toNumber(value: number | Long | null | undefined): number {
  if (value == null) {
    return 0;
  }
  return typeof value === 'number' ? value : value.toNumber();
}

function toBytes(raw: string | Uint8Array | null | undefined): Uint8Array {
  if (!raw) {
    return new Uint8Array(0);
  }
  return typeof raw === 'string' ? Uint8Array.from(raw, (char) => char.charCodeAt(0)) : raw;
}

function decodeEntryData(
  encoding: normfs.Encoding | null | undefined,
  data: Uint8Array | null | undefined,
): Uint8Array {
  const bytes = data ?? new Uint8Array(0);
  switch (encoding) {
    case normfs.Encoding.ENC_ZSTD:
      return decompress(bytes);
    case normfs.Encoding.ENC_NONE:
    case null:
    case undefined:
      return bytes;
    default:
      throw new NormFsError('invalid-response', `entry has unknown encoding ${String(encoding)}`);
  }
}

/**
 * The NormFS protocol layer: reads and writes against the queues of one
 * station. It owns no socket; its owner feeds it an open connection.
 */
export class NormFsClient extends Emitter<{ ping: normfs.IPingResponse }> {
  private nextWriteId = 1;
  private nextReadId = 1;
  private ready = false;
  private readonly pendingReads = new Map<number, PendingRead>();
  private readonly pendingWrites = new Map<number, PendingWrite>();
  private settleSetup: ((error: NormFsError | null) => void) | null = null;

  constructor(private readonly send: Send) {
    super();
  }

  get isReady(): boolean {
    return this.ready;
  }

  /** Runs the version handshake. Call it each time the connection is open. */
  open(): Promise<void> {
    this.close();
    return new Promise<void>((resolve, reject) => {
      const finish = (error: NormFsError | null) => {
        this.settleSetup = null;
        clearTimeout(timeout);
        if (error) {
          reject(error);
        } else {
          this.ready = true;
          resolve();
        }
      };
      const timeout = setTimeout(
        () => finish(new NormFsError('timeout', 'setup response timeout')),
        SETUP_TIMEOUT_MS,
      );
      this.settleSetup = finish;
      const sent = this.send(encodeRequest({ setup: { version: Long.fromNumber(CLIENT_VERSION) } }));
      if (!sent) {
        finish(NOT_CONNECTED);
      }
    });
  }

  /** Fails every request that has not completed. Call it when the connection closes. */
  close(): void {
    this.ready = false;
    this.settleSetup?.(CLOSED);
    for (const pending of [...this.pendingReads.values()]) {
      clearTimeout(pending.timeout);
      pending.stream.fail(CLOSED);
    }
    for (const [writeId, pending] of this.pendingWrites) {
      clearTimeout(pending.timeout);
      pending.reject(CLOSED);
      this.pendingWrites.delete(writeId);
    }
  }

  /** Feeds one server message. Throws when the message is not a NormFS response. */
  handle(message: Uint8Array): void {
    const response = normfs.ServerResponse.decode(message);

    if (response.ping) {
      this.emit('ping', response.ping);
    }

    if (response.setup) {
      const version = toNumber(response.setup.version);
      this.settleSetup?.(
        version === CLIENT_VERSION
          ? null
          : new NormFsError(
              'version-mismatch',
              `station speaks NormFS protocol version ${version}, this client speaks ${CLIENT_VERSION}`,
            ),
      );
      return;
    }

    if (response.write) {
      this.settleWrite(response.write);
    }
    if (response.read) {
      this.dispatchRead(response.read);
    }
  }

  read(queueId: string, request: ReadRequest): ReadStream {
    const readId = this.nextReadId++;
    const stream = new ReadStream(() => {
      const pending = this.pendingReads.get(readId);
      if (pending?.stream === stream) {
        clearTimeout(pending.timeout);
        this.pendingReads.delete(readId);
      }
    });

    if (!this.ready) {
      queueMicrotask(() => stream.fail(NOT_CONNECTED));
      return stream;
    }

    const timeout = request.limit === 0 ? undefined : setTimeout(() => stream.fail(TIMEOUT), REQUEST_TIMEOUT_MS);
    this.pendingReads.set(readId, { stream, timeout });

    const sent = this.send(
      encodeRequest({
        read: {
          readId: Long.fromNumber(readId),
          queueId,
          step: Long.fromNumber(Math.max(1, Math.trunc(request.step ?? 1))),
          acceptEncodings: ACCEPT_ENCODINGS,
          offset: {
            id: { raw: request.fromTail ?? request.id ?? idToBytes(0n) },
            type: request.fromTail
              ? normfs.OffsetType.OT_SHIFT_FROM_TAIL
              : normfs.OffsetType.OT_ABSOLUTE,
          },
          limit: Long.fromNumber(Math.max(0, Math.trunc(request.limit))),
        },
      }),
    );
    if (!sent) {
      stream.fail(NOT_CONNECTED);
    }
    return stream;
  }

  /** Reads exactly one entry by id. */
  readEntry(queueId: string, id: Uint8Array): Promise<ReadEntry> {
    return this.read(queueId, { id, limit: 1 }).first();
  }

  /** Reads up to `limit` entries starting at `id`, advancing `step` ids between them. */
  readRange(queueId: string, id: Uint8Array, limit: number, step = 1): Promise<ReadEntry[]> {
    return this.read(queueId, { id, limit, step }).toArray();
  }

  /**
   * Reads the newest entry. Rejects with `queue-not-found` when nothing was
   * ever written to the queue, and with `entry-not-found` when it is empty.
   */
  readLast(queueId: string): Promise<ReadEntry> {
    return this.read(queueId, { fromTail: idToBytes(0n), limit: 1 }).first().catch(
      (error: unknown) => {
        if (error === ENTRY_NOT_FOUND) {
          throw new NormFsError('entry-not-found', `${queueId}: queue is empty`);
        }
        throw error;
      },
    );
  }

  /** Reads up to `count` newest entries, oldest first. */
  readTail(queueId: string, count: number): Promise<ReadEntry[]> {
    // The offset counts back from the newest entry, which is itself at offset zero.
    return this.read(queueId, { fromTail: idToBytes(BigInt(Math.max(0, count - 1))), limit: count }).toArray();
  }

  /** Appends packets to a queue and resolves with their entry ids. */
  enqueue(queueId: string, packets: readonly Uint8Array[]): Promise<Uint8Array[]> {
    if (packets.length === 0) {
      return Promise.resolve([]);
    }
    return new Promise<Uint8Array[]>((resolve, reject) => {
      if (!this.ready) {
        reject(NOT_CONNECTED);
        return;
      }
      const writeId = this.nextWriteId++;
      const timeout = setTimeout(() => {
        this.pendingWrites.delete(writeId);
        reject(TIMEOUT);
      }, REQUEST_TIMEOUT_MS);
      this.pendingWrites.set(writeId, { resolve, reject, timeout });
      const sent = this.send(
        encodeRequest({
          write: {
            writeId: Long.fromNumber(writeId),
            queueId,
            packets: [...packets],
          },
        }),
      );
      if (!sent) {
        this.pendingWrites.delete(writeId);
        clearTimeout(timeout);
        reject(NOT_CONNECTED);
      }
    });
  }

  private dispatchRead(response: normfs.IReadResponse): void {
    const readId = toNumber(response.readId);
    const pending = this.pendingReads.get(readId);
    if (!pending) {
      // Cancelled or timed out already.
      return;
    }
    const fail = (error: NormFsError): void => {
      this.pendingReads.delete(readId);
      clearTimeout(pending.timeout);
      pending.stream.fail(error);
    };

    switch (response.result) {
      case normfs.ReadResponse.Result.RR_START:
        return;
      case normfs.ReadResponse.Result.RR_END:
        this.pendingReads.delete(readId);
        clearTimeout(pending.timeout);
        pending.stream.complete();
        return;
      case normfs.ReadResponse.Result.RR_QUEUE_NOT_FOUND:
        fail(QUEUE_NOT_FOUND);
        return;
      case normfs.ReadResponse.Result.RR_NOT_FOUND:
        fail(ENTRY_NOT_FOUND);
        return;
      case normfs.ReadResponse.Result.RR_SERVER_ERROR:
        fail(SERVER_ERROR);
        return;
      case normfs.ReadResponse.Result.RR_ENTRY:
        try {
          pending.stream.push({
            id: bytesToId(response.id?.raw),
            data: decodeEntryData(response.encoding, response.data),
          });
        } catch (error) {
          fail(
            error instanceof NormFsError
              ? error
              : new NormFsError('invalid-response', `entry data could not be decoded: ${String(error)}`),
          );
        }
        return;
      default:
        fail(new NormFsError('invalid-response', `unknown read result ${String(response.result)}`));
    }
  }

  private settleWrite(response: normfs.IWriteResponse): void {
    const writeId = toNumber(response.writeId);
    const pending = this.pendingWrites.get(writeId);
    if (!pending) {
      return;
    }
    this.pendingWrites.delete(writeId);
    clearTimeout(pending.timeout);

    if (response.result === normfs.WriteResponse.Result.WR_DONE) {
      pending.resolve((response.ids ?? []).map((id) => toBytes(id.raw)));
    } else if (response.result === normfs.WriteResponse.Result.WR_SERVER_ERROR) {
      pending.reject(SERVER_ERROR);
    } else {
      pending.reject(
        new NormFsError('invalid-response', `unknown write result ${String(response.result)}`),
      );
    }
  }
}
