import Long from 'long';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockStation } from '../test/mock-station.js';
import { bytesToId, idToBytes } from './ids.js';
import { NormFsClient, encodeClientRequest } from './normfs.js';
import { normfs } from './proto/proto.js';

const flush = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/** Attaches a handler at once, so a rejection is never unhandled, and returns what the promise settled with. */
const outcome = <T>(promise: Promise<T>): Promise<unknown> =>
  promise.then(
    (value) => value,
    (error: unknown) => error,
  );

/** A client connected to a station in process: every sent message is answered in a microtask. */
function pipe(station: MockStation) {
  const sent: Uint8Array[] = [];
  const client = new NormFsClient((bytes) => send(bytes));
  // Exposed so tests can put a raw message on the wire.
  const send = (bytes: Uint8Array): boolean => {
    sent.push(bytes);
    for (const response of station.handle(bytes)) {
      queueMicrotask(() => client.handle(response));
    }
    return true;
  };
  return { client, sent, send };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('NormFsClient', () => {
  it('completes the handshake only when the station speaks the same protocol version', async () => {
    const matching = pipe(new MockStation());
    await matching.client.open();
    expect(matching.client.isReady).toBe(true);
    expect(normfs.ClientRequest.decode(matching.sent[0]!).setup?.version?.toNumber()).toBe(1);

    const other = new MockStation();
    other.serverVersion = 7;
    const mismatching = pipe(other);
    await expect(mismatching.client.open()).rejects.toMatchObject({
      code: 'version-mismatch',
      message: expect.stringContaining('version 7'),
    });
    expect(mismatching.client.isReady).toBe(false);
  });

  it('reads one entry, a strided range, the newest entry and the newest entries', async () => {
    const station = new MockStation();
    const { client } = pipe(station);
    await client.open();
    for (let i = 0; i < 12; i += 1) {
      station.append('q', Uint8Array.of(i));
    }

    expect((await client.readEntry('q', idToBytes(5n))).data).toEqual(Uint8Array.of(5));
    expect((await client.readRange('q', idToBytes(0n), 4, 3)).map((entry) => entry.id)).toEqual([0n, 3n, 6n, 9n]);
    expect((await client.readLast('q')).id).toBe(11n);
    expect((await client.readTail('q', 3)).map((entry) => entry.id)).toEqual([9n, 10n, 11n]);
  });

  it('tells a missing queue, an empty queue and a missing entry apart', async () => {
    const station = new MockStation();
    const { client } = pipe(station);
    await client.open();
    station.append('q', Uint8Array.of(1));
    station.ensureQueue('empty');

    await expect(client.readLast('absent')).rejects.toMatchObject({ code: 'queue-not-found' });
    await expect(client.readLast('empty')).rejects.toMatchObject({
      code: 'entry-not-found',
      message: 'empty: queue is empty',
    });
    await expect(client.readEntry('q', idToBytes(9n))).rejects.toMatchObject({ code: 'entry-not-found' });
  });

  it('reads the newest entries from the first one when fewer exist than asked for', async () => {
    const station = new MockStation();
    for (let i = 0; i < 3; i += 1) {
      station.append('startups', Uint8Array.of(i));
    }
    const { client } = pipe(station);
    await client.open();
    expect((await client.readTail('startups', 1000)).map((entry) => entry.id)).toEqual([0n, 1n, 2n]);
  });

  it('fails requests that are still pending when the connection closes', async () => {
    // A send that reaches nobody leaves every request pending.
    const client = new NormFsClient(() => true);
    const setup = client.open();
    const setupOutcome = outcome(setup);
    client.close();
    expect(await setupOutcome).toMatchObject({ code: 'closed' });

    const ready = client.open();
    client.handle(
      Uint8Array.from(normfs.ServerResponse.encode({ setup: { version: Long.fromNumber(1) } }).finish()),
    );
    await ready;
    const read = outcome(client.readLast('q'));
    const write = outcome(client.enqueue('q', [new Uint8Array(1)]));
    client.close();

    expect(await read).toMatchObject({ code: 'closed' });
    expect(await write).toMatchObject({ code: 'closed' });
    expect(client.isReady).toBe(false);
  });

  it('rejects requests made before the handshake completed', async () => {
    const client = new NormFsClient(() => true);
    await expect(client.readEntry('q', idToBytes(0n))).rejects.toMatchObject({ code: 'not-connected' });
    await expect(client.enqueue('q', [new Uint8Array(1)])).rejects.toMatchObject({ code: 'not-connected' });
  });

  it('gives up on a station that never answers', async () => {
    vi.useFakeTimers();
    const client = new NormFsClient(() => true);

    const setup = outcome(client.open());
    await vi.advanceTimersByTimeAsync(10_001);
    expect(await setup).toMatchObject({ code: 'timeout' });
    expect(client.isReady).toBe(false);

    const ready = client.open();
    client.handle(
      Uint8Array.from(normfs.ServerResponse.encode({ setup: { version: Long.fromNumber(1) } }).finish()),
    );
    await ready;
    const read = outcome(client.readLast('q'));
    await vi.advanceTimersByTimeAsync(30_001);
    expect(await read).toMatchObject({ code: 'timeout' });
  });

  it('appends packets and returns their ids', async () => {
    const station = new MockStation();
    const { client, sent } = pipe(station);
    await client.open();
    const ids = await client.enqueue('commands', [Uint8Array.of(1), Uint8Array.of(2, 2)]);
    expect(ids.map(bytesToId)).toEqual([0n, 1n]);
    expect(station.count('commands')).toBe(2);
    expect(normfs.ClientRequest.decode(sent[1]!).write?.queueId).toBe('commands');
  });

  it('encodes a ping request the station answers', async () => {
    const station = new MockStation();
    const { client, send } = pipe(station);
    await client.open();
    const pings: normfs.IPingResponse[] = [];
    client.on('ping', (ping) => {
      pings.push(ping);
    });

    // The clock sends pings through the raw encoder, bypassing the request queue.
    send(encodeClientRequest({ ping: { sequence: Long.fromNumber(4) } }));
    await flush();

    expect(pings).toHaveLength(1);
    expect(pings[0]?.request?.sequence?.toNumber()).toBe(4);
    expect(pings[0]?.monotonicStampNs?.toNumber()).toBeGreaterThan(0);
  });
});

