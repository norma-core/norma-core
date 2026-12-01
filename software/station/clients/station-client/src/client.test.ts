import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket } from '../test/fake-socket.js';
import { appendSyntheticFrame } from '../test/fixtures.js';
import { MockStation } from '../test/mock-station.js';
import { StationClient } from './client.js';
import type { StationClientOptions, StationProblem, StationStatus } from './client.js';
import { InvalidStationAddress } from './url.js';

async function flush(): Promise<void> {
  // Every socket reply is one microtask hop; give a handshake or a poll a few rounds to finish.
  for (let i = 0; i < 12; i += 1) {
    // oxlint-disable-next-line no-await-in-loop
    await Promise.resolve();
  }
}

/** Advances the clock by exactly `ms`, with replies settled before and after. */
async function tick(ms: number): Promise<void> {
  await flush();
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}

function create(station: MockStation, options: StationClientOptions = {}) {
  FakeSocket.reset();
  const client = new StationClient({
    socketFactory: () => new FakeSocket(station),
    minPollGapMs: 5,
    minBackoffMs: 100,
    maxBackoffMs: 400,
    statsIntervalMs: 0,
    ...options,
  });
  const statuses: StationStatus[] = [];
  const problems: StationProblem[] = [];
  client.on('status', (status) => {
    statuses.push(status);
  });
  client.on('problem', (problem) => {
    problems.push(problem);
  });
  return { client, statuses, problems };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('StationClient', () => {
  it('connects to a station from a bare address and streams its live frames', async () => {
    const station = new MockStation();
    appendSyntheticFrame(station, 0);
    const { client, statuses, problems } = create(station);

    const endpoint = client.connect('robot.local');
    expect(endpoint.url).toBe('ws://robot.local:8889/api');
    expect(statuses).toEqual(['connecting']);
    // Nothing travels until the socket is open.
    expect(FakeSocket.latest().sent).toEqual([]);

    FakeSocket.latest().open();
    await tick(30);

    expect(statuses).toEqual(['connecting', 'connected']);
    expect(client.stats.framesReceived).toBe(1);
    expect(client.latestFrame?.id).toBe(0n);
    expect(client.stats.endpoint).toBe('ws://robot.local:8889/api');
    // The clock synced through the station's ping.
    expect(client.stats.clockSynced).toBe(true);
    expect(client.stats.rttMs).toBeGreaterThanOrEqual(0);
    expect(problems).toEqual([]);
    client.disconnect();
  });

  it('appends packets to a station queue, and refuses when it is not connected', async () => {
    const station = new MockStation();
    const { client } = create(station);
    await expect(client.enqueue('commands', [Uint8Array.from([1])])).rejects.toMatchObject({ code: 'not-connected' });

    client.connect('robot.local');
    FakeSocket.latest().open();
    await tick(30);
    const ids = await client.enqueue('commands', [Uint8Array.from([1, 2, 3])]);
    expect(ids).toHaveLength(1);
    expect(station.count('commands')).toBe(1);
    expect(station.lastId('commands')).toBe(0n);
    client.disconnect();
  });

  it('shows a station that has not recorded anything yet as waiting, not as failing', async () => {
    const { client, problems } = create(new MockStation());
    let waiting = 0;
    client.on('waiting', () => {
      waiting += 1;
    });
    client.connect('robot.local');
    FakeSocket.latest().open();
    await tick(60);

    expect(client.status).toBe('connected');
    expect(client.stats.framesReceived).toBe(0);
    expect(waiting).toBeGreaterThan(0);
    expect(problems).toEqual([]);
    client.disconnect();
  });

  it('rejects an address that cannot be a station before touching the network', () => {
    const { client, statuses } = create(new MockStation());
    expect(() => client.connect('robot local')).toThrow(InvalidStationAddress);
    expect(statuses).toEqual([]);
    expect(FakeSocket.all).toHaveLength(0);
    expect(client.status).toBe('idle');
  });

  it('reconnects with a growing delay while the link is down', async () => {
    const station = new MockStation();
    const { client, statuses } = create(station);
    client.connect('10.0.0.5');
    const first = FakeSocket.latest();
    first.open();
    await tick(5);
    expect(statuses.at(-1)).toBe('connected');

    first.drop();
    expect(statuses.at(-1)).toBe('reconnecting');
    await tick(99);
    expect(FakeSocket.all).toHaveLength(1);
    await tick(2);
    expect(FakeSocket.all).toHaveLength(2);

    // Still no link: the retry itself fails, so the next wait doubles.
    FakeSocket.latest().drop();
    expect(statuses.at(-1)).toBe('reconnecting');
    await tick(199);
    expect(FakeSocket.all).toHaveLength(2);
    await tick(2);
    expect(FakeSocket.all).toHaveLength(3);

    FakeSocket.latest().open();
    await tick(5);
    expect(statuses.at(-1)).toBe('connected');
    expect(client.stats.reconnectAttempts).toBe(2);

    // A link that worked resets the delay, so the next outage retries after the short wait again.
    FakeSocket.latest().drop();
    await tick(99);
    expect(FakeSocket.all).toHaveLength(3);
    await tick(2);
    expect(FakeSocket.all).toHaveLength(4);
    client.disconnect();
  });

  it('resumes live frames after a reconnect, including a frame whose id did not change', async () => {
    const station = new MockStation();
    appendSyntheticFrame(station, 0);
    const { client } = create(station);
    const frames: bigint[] = [];
    client.on('frame', (frame) => {
      frames.push(frame.id);
    });

    client.connect('robot.local');
    FakeSocket.latest().open();
    await tick(20);
    FakeSocket.latest().drop();
    await tick(101);
    FakeSocket.latest().open();
    await tick(20);
    client.disconnect();

    expect(frames).toEqual([0n, 0n]);
  });

  it('ignores messages that arrive on a connection that was already replaced', async () => {
    const station = new MockStation();
    appendSyntheticFrame(station, 0);
    const { client, problems } = create(station);
    client.connect('10.0.0.5');
    const stale = FakeSocket.latest();
    stale.open();
    await tick(20);

    stale.drop();
    const received = client.stats.packetsReceived;
    // A reply that was already in flight on the old socket.
    stale.onmessage?.(new MessageEvent('message', { data: new ArrayBuffer(64) }));
    await tick(150);

    expect(client.stats.packetsReceived).toBe(received);
    expect(problems).toEqual([]);
    client.disconnect();
  });

  it('stops reconnecting when the station speaks another protocol version', async () => {
    const station = new MockStation();
    station.serverVersion = 2;
    const { client, statuses, problems } = create(station);
    client.connect('robot.local');
    FakeSocket.latest().open();
    await tick(1000);

    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.latest().readyState).toBe(3);
    expect(statuses).toEqual(['connecting', 'disconnected']);
    expect(problems).toEqual([
      { kind: 'version-mismatch', message: expect.stringContaining('version 2'), fatal: true },
    ]);
  });

  it('does not reconnect after an explicit disconnect', async () => {
    const { client, statuses } = create(new MockStation());
    client.connect('robot.local');
    FakeSocket.latest().open();
    await tick(5);
    client.disconnect();
    await tick(5000);

    expect(FakeSocket.all).toHaveLength(1);
    expect(statuses.at(-1)).toBe('disconnected');
  });

  it('can be pointed at another station', async () => {
    const first = new MockStation();
    appendSyntheticFrame(first, 0);
    const second = new MockStation();
    appendSyntheticFrame(second, 0);
    appendSyntheticFrame(second, 1);
    FakeSocket.reset();
    const firstSocket = new FakeSocket(first);
    const secondSocket = new FakeSocket(second);
    const { client } = create(first, {
      socketFactory: () => {
        FakeSocket.all.push(FakeSocket.all.length === 0 ? firstSocket : secondSocket);
        return FakeSocket.all.at(-1)!;
      },
    });

    client.connect('one.local');
    firstSocket.open();
    await tick(20);
    expect(client.stats.framesReceived).toBe(1);

    client.connect('two.local');
    expect(client.current?.label).toBe('two.local');
    expect(firstSocket.readyState).toBe(3);
    secondSocket.open();
    await tick(20);

    // Only the newest frame of the new station is published.
    expect(client.stats.framesReceived).toBe(1);
    expect(client.latestFrame?.id).toBe(1n);
    client.disconnect();
  });

  it('reports an address the browser refuses to connect to', () => {
    const { client, statuses, problems } = create(new MockStation(), {
      socketFactory: () => {
        throw new TypeError('bad url');
      },
    });

    client.connect('robot.local');

    expect(statuses).toEqual(['connecting', 'disconnected']);
    expect(problems).toEqual([{ kind: 'invalid-address', message: 'bad url', fatal: true }]);
  });
});
