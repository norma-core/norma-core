import { once } from 'node:events';
import Long from 'long';
import { bytesToId, idToUintN } from '../src/ids.js';
import { normfs } from '../src/proto/proto.js';

const RESULT = normfs.ReadResponse.Result;

function encode(response: normfs.IServerResponse): Uint8Array {
  return Uint8Array.from(normfs.ServerResponse.encode(normfs.ServerResponse.create(response)).finish());
}

function nowNs(): Long {
  return Long.fromNumber(Date.now() * 1_000_000);
}

/**
 * An in-memory stand-in for a station's NormFS endpoint. It speaks the real
 * wire protocol, so clients can be exercised without hardware: in-process
 * through a fake socket, or over loopback through `listen`.
 */
/** A read with no limit, which the station answers entry by entry as they are written until the queue closes. */
interface Follower {
  readId: Long;
  step: bigint;
  /** Entry ids that count are this far from a multiple of `step`. */
  phase: bigint;
  connection: unknown;
  later: (bytes: Uint8Array) => void;
}

export class MockStation {
  serverVersion = 1;
  instanceId = 'mock-station';

  private readonly queues = new Map<string, Map<bigint, Uint8Array>>();
  private readonly tails = new Map<string, bigint>();
  private readonly followers = new Map<string, Follower[]>();

  queueIds(): string[] {
    return [...this.queues.keys()];
  }

  count(queueId: string): number {
    return this.queues.get(queueId)?.size ?? 0;
  }

  lastId(queueId: string): bigint | null {
    return this.tails.get(queueId) ?? null;
  }

  /** One entry of a queue as it was written; undefined where the queue holds none of that id. A mock driver reads what a client wrote with it. */
  entry(queueId: string, id: bigint): Uint8Array | undefined {
    return this.queues.get(queueId)?.get(id);
  }

  /** Creates a queue with no entries, as a station does before its first write. */
  ensureQueue(queueId: string): void {
    if (!this.queues.has(queueId)) {
      this.queues.set(queueId, new Map());
    }
  }

  append(queueId: string, data: Uint8Array): bigint {
    let queue = this.queues.get(queueId);
    if (!queue) {
      queue = new Map();
      this.queues.set(queueId, queue);
    }
    const id = (this.tails.get(queueId) ?? -1n) + 1n;
    this.tails.set(queueId, id);
    queue.set(id, data);
    for (const follower of this.followers.get(queueId) ?? []) {
      if ((id - follower.phase) % follower.step === 0n) {
        follower.later(
          encode({ read: { readId: follower.readId, result: RESULT.RR_ENTRY, id: { raw: idToUintN(id) }, data } }),
        );
      }
    }
    return id;
  }

  /** Ends every follow of a queue, as a station does when it closes one. */
  closeQueue(queueId: string): void {
    for (const follower of this.followers.get(queueId) ?? []) {
      follower.later(encode({ read: { readId: follower.readId, result: RESULT.RR_END } }));
    }
    this.followers.delete(queueId);
  }

  /** Ends the follows of a connection that is gone. */
  disconnect(connection: unknown): void {
    for (const [queueId, followers] of this.followers) {
      const kept = followers.filter((follower) => follower.connection !== connection);
      if (kept.length > 0) {
        this.followers.set(queueId, kept);
      } else {
        this.followers.delete(queueId);
      }
    }
  }

  /** Drops the oldest entries of a queue, as a station does when its storage fills up. */
  trimStart(queueId: string, count: number): void {
    const queue = this.queues.get(queueId);
    if (!queue) {
      return;
    }
    for (const id of [...queue.keys()].sort((a, b) => (a < b ? -1 : 1)).slice(0, count)) {
      queue.delete(id);
    }
  }

  /**
   * Answers one client message with the responses, in order. A follow also
   * answers later, through `later`, as entries are written; `connection` is
   * what `disconnect` then ends it by.
   */
  handle(message: Uint8Array, later: (bytes: Uint8Array) => void = () => undefined, connection: unknown = null): Uint8Array[] {
    const request = normfs.ClientRequest.decode(message);

    if (request.setup) {
      return [
        encode({
          setup: {
            version: Long.fromNumber(this.serverVersion),
            instanceId: this.instanceId,
          },
        }),
      ];
    }
    if (request.ping) {
      return [
        encode({
          ping: {
            request: request.ping,
            localStampNs: nowNs(),
            monotonicStampNs: Long.fromBigInt(process.hrtime.bigint()),
          },
        }),
      ];
    }
    if (request.write) {
      const queueId = request.write.queueId ?? '';
      const ids = (request.write.packets ?? []).map((packet) => {
        const bytes = packet instanceof Uint8Array ? packet : new Uint8Array(0);
        return this.append(queueId, bytes);
      });
      return [
        encode({
          write: {
            writeId: request.write.writeId,
            result: normfs.WriteResponse.Result.WR_DONE,
            ids: ids.map((id) => ({ raw: idToUintN(id) })),
          },
        }),
      ];
    }
    if (request.read) {
      return this.read(request.read, later, connection);
    }
    return [];
  }

  private read(request: normfs.IReadRequest, later: (bytes: Uint8Array) => void, connection: unknown): Uint8Array[] {
    const readId = request.readId ?? Long.ZERO;
    const queueId = request.queueId ?? '';
    const reply = (read: Partial<normfs.IReadResponse>): Uint8Array => encode({ read: { readId, ...read } });

    const queue = this.queues.get(queueId);
    if (!queue) {
      return [reply({ result: RESULT.RR_QUEUE_NOT_FOUND })];
    }
    const last = this.tails.get(queueId) ?? -1n;
    const offset = bytesToId(request.offset?.id?.raw);
    let start: bigint;
    if (request.offset?.type === normfs.OffsetType.OT_SHIFT_FROM_TAIL) {
      // NormFS clamps an offset that reaches past the oldest entry to the first one.
      start = offset > last ? 0n : last - offset;
    } else {
      start = offset;
    }
    const step = BigInt(Math.max(1, Number(request.step ?? 1) || 1));
    const limit = BigInt(Number(request.limit ?? 0));
    // A queue that exists but never received a write answers with no entries; a follow of it waits for the first.
    if (last < 0n) {
      if (limit === 0n) {
        this.follow(queueId, request, step, 0n, later, connection);
        return [reply({ result: RESULT.RR_START })];
      }
      return [reply({ result: RESULT.RR_START }), reply({ result: RESULT.RR_END })];
    }
    // A follow starts at the first entry where an offset reaches past the oldest one.
    if ((start > last && limit !== 0n) || (start <= last && !queue.has(start))) {
      return [reply({ result: RESULT.RR_NOT_FOUND })];
    }
    const first = start > last ? 0n : start;

    const available = (last - first) / step + 1n;
    const count = limit === 0n || limit > available ? available : limit;
    const responses = [reply({ result: RESULT.RR_START })];
    for (let taken = 0n, id = first; taken < count; taken += 1n, id += step) {
      const data = queue.get(id);
      if (data) {
        responses.push(reply({ result: RESULT.RR_ENTRY, id: { raw: idToUintN(id) }, data }));
      }
    }
    if (limit === 0n) {
      this.follow(queueId, request, step, first % step, later, connection);
    } else {
      responses.push(reply({ result: RESULT.RR_END }));
    }
    return responses;
  }

  private follow(
    queueId: string,
    request: normfs.IReadRequest,
    step: bigint,
    phase: bigint,
    later: (bytes: Uint8Array) => void,
    connection: unknown,
  ): void {
    const followers = this.followers.get(queueId) ?? [];
    followers.push({ readId: request.readId ?? Long.ZERO, step, phase, connection, later });
    this.followers.set(queueId, followers);
  }

  /** Serves the station over a real WebSocket, by default on a free loopback port. */
  async listen(port = 0, host = '127.0.0.1'): Promise<{ url: string; port: number; close: () => Promise<void> }> {
    const { WebSocketServer } = await import('ws');
    const server = new WebSocketServer({ port, host });
    server.on('connection', (socket) => {
      socket.binaryType = 'arraybuffer';
      socket.on('message', (data) => {
        for (const response of this.handle(new Uint8Array(data as ArrayBuffer), (bytes) => socket.send(bytes), socket)) {
          socket.send(response);
        }
      });
      socket.on('close', () => this.disconnect(socket));
    });
    await once(server, 'listening');
    const address = server.address();
    const bound = typeof address === 'object' && address ? address.port : port;
    return {
      url: `ws://${host}:${bound}/api`,
      port: bound,
      close: () => new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
    };
  }
}
