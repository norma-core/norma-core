import Long from 'long';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendSyntheticFrame, indexFrame, START_NS, STEP_NS, SYSTEM_QUEUE } from '../test/fixtures.js';
import { MockStation } from '../test/mock-station.js';
import { History, INFERENCE_STATES_QUEUE, type IndexEntry } from './history.js';
import { bytesToId, idToBytes } from './ids.js';
import { NormFsClient } from './normfs.js';
import { drivers, normfs, startups } from './proto/proto.js';
import { pickSignal } from './signals.js';

/** A NormFS client that finished its handshake with a station in process. */
async function connect(station: MockStation, onRequest?: (request: normfs.ClientRequest) => void): Promise<NormFsClient> {
  const client = new NormFsClient((bytes) => {
    onRequest?.(normfs.ClientRequest.decode(bytes));
    for (const response of station.handle(bytes)) {
      queueMicrotask(() => client.handle(response));
    }
    return true;
  });
  await client.open();
  return client;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('History', () => {
  it('reads one connection event once when consecutive frames point to it', async () => {
    const station = new MockStation();
    const queueId = '/7f3a/normfs/connections';
    const queueType = drivers.QueueDataType.QDT_NORMFS_CONNECTIONS;
    const { Event, Kind, Service, Transport, CloseReason } = normfs.connections;
    const event = {
      kind: Kind.CK_DISCONNECTED,
      service: Service.CS_WEBSOCKET,
      path: { transport: Transport.CT_TCP, remote: '192.0.2.1:56238' },
      closeReason: CloseReason.CR_WEBSOCKET_CLOSE,
      activeCount: 9,
    };
    const ptr = station.append(queueId, Event.encode(event).finish());
    const pointers = [{ queueId, queueType, ptr }];
    station.append(INFERENCE_STATES_QUEUE, indexFrame(pointers, START_NS));
    station.append(INFERENCE_STATES_QUEUE, indexFrame(pointers, START_NS + STEP_NS));
    let reads = 0;
    const history = new History(await connect(station, (request) => {
      if (request.read?.queueId === queueId) {
        reads += 1;
      }
    }));

    const first = await history.readFrame(0n);
    const second = await history.readFrame(1n, { previous: first });

    expect(first.entries[0]).toMatchObject({ error: null, data: event });
    expect(second.entries[0]?.data).toBe(first.entries[0]?.data);
    expect(reads).toBe(1);
  });

  it('finds the oldest frame that is still stored after the station dropped earlier ones', async () => {
    const station = new MockStation();
    for (let n = 0; n < 100; n += 1) {
      appendSyntheticFrame(station, n);
    }
    const history = new History(await connect(station));

    expect(await history.lastFrameId()).toBe(99n);
    expect(await history.firstFrameId()).toBe(0n);

    station.trimStart(INFERENCE_STATES_QUEUE, 37);
    history.reset();
    expect(await history.firstFrameId()).toBe(37n);

    station.trimStart(INFERENCE_STATES_QUEUE, 62);
    history.reset();
    expect(await history.firstFrameId()).toBe(99n);
  });

  it('samples a range evenly, in a single strided read', async () => {
    const station = new MockStation();
    for (let n = 0; n < 1000; n += 1) {
      appendSyntheticFrame(station, n);
    }
    const requests: normfs.IReadRequest[] = [];
    const history = new History(await connect(station, (request) => {
      if (request.read) {
        requests.push(request.read);
      }
    }));

    const samples: IndexEntry[] = await history.sampleIndex(0n, 999n, 20);

    expect(samples).toHaveLength(20);
    expect(samples[0]!.id).toBe(0n);
    expect(samples.at(-1)!.id).toBeLessThanOrEqual(999n);
    expect(new Set(samples.map((sample) => sample.id)).size).toBe(20);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ queueId: INFERENCE_STATES_QUEUE });
    expect(Number(requests[0]!.limit)).toBe(20);
    expect(Number(requests[0]!.step)).toBe(50);
    expect(bytesToId(requests[0]!.offset?.id?.raw)).toBe(0n);

    // An index entry carries time and pointers, never a payload.
    expect(samples[3]!.localStampNs).toBe(START_NS + samples[3]!.id * STEP_NS);
    expect(samples[3]!.queues[0]).toMatchObject({
      queueId: SYSTEM_QUEUE,
      queueType: drivers.QueueDataType.QDT_SYSTEM,
    });
    expect(await history.sampleIndex(10n, 4n, 50)).toEqual([]);
  });

  it('samples a range too wide to walk through by reading its entries as points, a few at a time', async () => {
    const station = new MockStation();
    for (let n = 0; n < 1000; n += 1) {
      appendSyntheticFrame(station, n);
    }
    const requests: normfs.IReadRequest[] = [];
    let atOnce = 0;
    let reading = 0;
    const history = new History(
      await connect(station, (request) => {
        if (request.read) {
          requests.push(request.read);
          reading += 1;
          atOnce = Math.max(atOnce, reading);
          queueMicrotask(() => {
            reading -= 1;
          });
        }
      }),
    );

    // As wide as a long recording, over the thousand frames there are: every sample is one read of one entry, thirty-two
    // asked at a time at most, and the ids the station does not hold are skipped, as a strided read skips them.
    const samples: IndexEntry[] = await history.sampleIndex(0n, 47_628_616n, 480);
    expect(samples.map((sample) => sample.id)).toEqual([0n]);
    expect(requests).toHaveLength(480);
    expect(requests.every((read) => Number(read.step) === 1 && Number(read.limit) === 1)).toBe(true);
    expect(atOnce).toBeLessThanOrEqual(32);
    expect(atOnce).toBeGreaterThan(1);
    // What a sample holds is as a strided read would give it.
    expect(samples[0]!.localStampNs).toBe(START_NS);
    expect(samples[0]!.queues[0]).toMatchObject({ queueId: SYSTEM_QUEUE });

    // The boundary is the walk's: a range the station can walk through is one read.
    requests.length = 0;
    await history.sampleIndex(0n, 159_999n, 480);
    expect(requests).toHaveLength(1);
    expect(Number(requests[0]!.step)).toBe(333);
  });

  it('reads a frame with its payloads and samples one signal across many frames', async () => {
    const station = new MockStation();
    const frames = Array.from({ length: 30 }, (_, n) => appendSyntheticFrame(station, n));
    const history = new History(await connect(station));

    const frame = await history.readFrame(12n);
    expect(frame.id).toBe(12n);
    expect(frame.entries).toHaveLength(1);
    expect(pickSignal(frame.entries[0]!.data, 'data.cpu[0].usage')).toBeCloseTo(frames[12]!.cpuUsage, 4);

    const index = await Promise.all(frames.map((_, n) => history.readIndex(BigInt(n))));
    const pointers = index.map((entry) => entry.queues[0]!.ptr);
    const used = await history.sampleQueue(
      SYSTEM_QUEUE,
      drivers.QueueDataType.QDT_SYSTEM,
      pointers,
      (payload) => pickSignal(payload, 'data.memory.usedBytes'),
    );
    expect(used).toHaveLength(30);
    expect(used[5]).toBeCloseTo(frames[5]!.usedBytes, 0);

    // A pointer the station no longer has yields null instead of failing the series.
    station.trimStart(SYSTEM_QUEUE, 3);
    const head = await history.sampleQueue(
      SYSTEM_QUEUE,
      drivers.QueueDataType.QDT_SYSTEM,
      pointers.slice(0, 5),
      () => 1,
    );
    expect(head).toEqual([null, null, null, 1, 1]);
  });

  it('reads every entry a queue was written after one, in order, and none where there is none', async () => {
    // Catches an answer missed: a driver writes that it took a command, what became of it, and a reading after, and a
    // client that looks at the newest entry alone sees the reading and nothing of the command.
    const station = new MockStation();
    const queue = 'wifi-lamp/192.0.2.10/rx';
    const write = (text: string): bigint => station.append(queue, new TextEncoder().encode(text));
    const said = (entries: { id: bigint; data: Uint8Array }[]): [bigint, string][] => entries.map((entry) => [entry.id, new TextDecoder().decode(entry.data)]);
    write('reading');
    const history = new History(await connect(station));

    // Where to read on from: the newest entry alone.
    expect(said(await history.entriesAfter(queue, null))).toEqual([[0n, 'reading']]);
    expect(await history.entriesAfter(queue, 0n)).toEqual([]);
    write('taken');
    expect(said(await history.entriesAfter(queue, 0n))).toEqual([[1n, 'taken']]);
    write('succeeded');
    write('reading after');
    expect(said(await history.entriesAfter(queue, 0n))).toEqual([
      [1n, 'taken'],
      [2n, 'succeeded'],
      [3n, 'reading after'],
    ]);
    // Far behind, the newest are answered, and never an id the queue has not.
    expect(said(await history.entriesAfter(queue, 0n, 2))).toEqual([
      [2n, 'succeeded'],
      [3n, 'reading after'],
    ]);
    expect(await history.entriesAfter(queue, 3n)).toEqual([]);
  });

  it('reports a station that has recorded nothing yet', async () => {
    const history = new History(await connect(new MockStation()));
    await expect(history.lastFrameId()).rejects.toMatchObject({ code: 'entry-not-found' });
  });

  it('lists station starts with the frame each one began at', async () => {
    const station = new MockStation();
    station.append(
      'startups',
      Uint8Array.from(
        startups.StationStartup.encode({
          inferenceQueuePtr: idToBytes(40n),
          version: '0.1.0-beta.11',
          gitHash: 'abc1234',
          localStampNs: Long.fromBigInt(START_NS),
        }).finish(),
      ),
    );
    const history = new History(await connect(station));
    expect(await history.startupMarkers()).toEqual([
      { id: 0n, frame: 40n, version: '0.1.0-beta.11', gitHash: 'abc1234', localStampNs: START_NS },
    ]);
    // A station that never wrote the queue has no markers rather than an error.
    expect(await new History(await connect(new MockStation())).startupMarkers()).toEqual([]);
  });
});
