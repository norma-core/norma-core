import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeSocket } from '../../test/fake-socket.js';
import { MockStation } from '../../test/mock-station.js';
import Long from 'long';
import { idToUintN } from '../ids.js';
import { hikmicro, normfs } from '../proto/proto.js';
import { ThermalStream, type ThermalFrameEvent, type ThermalStatus } from './stream.js';

const QUEUE = '/dev/hikmicro-thermal/EA0000001';
const RECORDS = '/dev/hikmicro-thermal/device-info/EA0000001';
const ADDRESS = 'ws://station.local:8889/api';
const PIXELS = 256 * 192;

async function flush(): Promise<void> {
  // Every socket reply is one or two microtask hops; give a handshake or a read a few rounds to finish.
  for (let i = 0; i < 20; i += 1) {
    // oxlint-disable-next-line no-await-in-loop
    await Promise.resolve();
  }
}

/** A frame's raw payload: a plane of values rising across it, and the 2 kB runtime block after it. */
function payload(base: number): Uint8Array {
  const bytes = new Uint8Array(PIXELS * 2 + 2048);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < PIXELS; i++) {
    view.setUint16(i * 2, base + (i % 100), true);
  }
  return bytes;
}

/** A queue entry as the driver writes one: a block of frames, pointing at the device's record. */
function block(sequence: number, base: number, ref?: bigint): Uint8Array {
  return Uint8Array.from(
    hikmicro.RxEnvelope.encode({
      frames: { sequence, frameCount: 1, frames: [{ monotonicStampNs: Long.fromBigInt(BigInt(sequence) * 1_000_000_000n), localStampNs: Long.fromBigInt(1_700_000_000_000_000_000n + BigInt(sequence) * 1_000_000_000n), payload: payload(base) }] },
      deviceInfoRef: ref === undefined ? undefined : { queue: RECORDS, id: idToUintN(ref) },
    }).finish(),
  );
}

/** The device's record: what the camera is, and whether its calibration was read. */
function record(calibrated: boolean): Uint8Array {
  return Uint8Array.from(
    hikmicro.RxEnvelope.encode({
      deviceInfo: {
        usb: { product: 'HIKMICRO Camera', serialNumber: 'EA0000001' },
        calibration: calibrated ? { ok: true, container: new Uint8Array(0x3800), factoryBlobOffset: 0, factoryBlobLength: 0x3800 } : { attempted: true, ok: false, error: 'the camera would not give it' },
      },
    }).finish(),
  );
}

const TIMINGS = { firstRetryMs: 100, maxRetryMs: 400, rateWindowMs: 2000 };

function harness(station: MockStation) {
  FakeSocket.reset();
  const stream = new ThermalStream(QUEUE, { socketFactory: () => new FakeSocket(station), timings: TIMINGS, now: () => Date.now() });
  const frames: ThermalFrameEvent[] = [];
  const statuses: ThermalStatus[] = [];
  stream.on('frame', (frame) => frames.push(frame));
  stream.on('status', (status) => statuses.push(status));
  const connect = async (): Promise<void> => {
    await flush();
    FakeSocket.latest().open();
    await flush();
  };
  const readsOf = (queue: string): number =>
    FakeSocket.all.flatMap((socket) => socket.sent.map((bytes) => normfs.ClientRequest.decode(bytes).read)).filter((read) => read?.queueId === queue).length;
  return { stream, frames, statuses, connect, readsOf };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

it('shows the newest frame first, with the device record read once, and goes on from there', async () => {
  const station = new MockStation();
  station.append(QUEUE, block(1, 100));
  station.append(QUEUE, block(2, 200));
  const ref = station.append(RECORDS, record(true));
  const newest = station.append(QUEUE, block(3, 300, ref));
  const { stream, frames, statuses, connect, readsOf } = harness(station);
  stream.start(ADDRESS);
  await connect();
  // Following starts at the newest entry: the two older ones are history, not shown, even where the follow is answered from the first one.
  expect(frames.map((frame) => frame.id)).toEqual([newest]);
  expect(frames[0]!.stampNs).toBe(3_000_000_000);
  expect(frames[0]!.envelope.deviceInfo?.usb?.product).toBe('HIKMICRO Camera');
  expect([...frames[0]!.frame.payload!].slice(0, 4)).toEqual([44, 1, 45, 1]);
  expect(readsOf(RECORDS)).toBe(1);
  expect(statuses.at(-1)).toMatchObject({ state: 'live', reason: null, calibrated: true, device: { product: 'HIKMICRO Camera', serialNumber: 'EA0000001' } });

  // Each new entry is one frame; the record is not asked for again.
  const later = station.append(QUEUE, block(5, 500, ref));
  await flush();
  expect(frames.map((frame) => frame.id)).toEqual([newest, later]);
  expect(readsOf(RECORDS)).toBe(1);
  stream.close();
  expect(statuses.at(-1)?.state).toBe('closed');
});

it("goes on with the picture of raw values where the record holds no calibration, and says so", async () => {
  const station = new MockStation();
  const ref = station.append(RECORDS, record(false));
  station.append(QUEUE, block(1, 300, ref));
  const { stream, frames, statuses, connect } = harness(station);
  stream.start(ADDRESS);
  await connect();
  expect(frames).toHaveLength(1);
  expect(frames[0]!.envelope.deviceInfo?.calibration?.attempted).toBe(true);
  expect(frames[0]!.envelope.deviceInfo?.calibration?.ok).not.toBe(true);
  expect(statuses.at(-1)).toMatchObject({ state: 'live', calibrated: false, reason: 'the picture is of raw values: the camera would not give it' });
  stream.close();
});

it('counts the frames a second over the window it keeps', async () => {
  const station = new MockStation();
  station.append(QUEUE, block(1, 300));
  const { stream, statuses, connect } = harness(station);
  stream.start(ADDRESS);
  await connect();
  expect(statuses.at(-1)?.framesPerSecond).toBeNull();
  for (let sequence = 2; sequence <= 5; sequence += 1) {
    vi.advanceTimersByTime(250);
    station.append(QUEUE, block(sequence, 300));
    // oxlint-disable-next-line no-await-in-loop
    await flush();
  }
  // Five frames over the second since the first.
  expect(stream.status.framesPerSecond).toBeCloseTo(5, 5);
  stream.close();
});

it('starts over from the newest frame after the connection drops, waiting a moment first', async () => {
  const station = new MockStation();
  station.append(QUEUE, block(1, 300));
  const { stream, frames, statuses, connect } = harness(station);
  stream.start(ADDRESS);
  await connect();
  expect(frames).toHaveLength(1);
  FakeSocket.latest().drop();
  await flush();
  expect(statuses.at(-1)).toMatchObject({ state: 'retrying', reason: 'the connection closed' });
  station.append(QUEUE, block(2, 400));
  await vi.advanceTimersByTimeAsync(TIMINGS.firstRetryMs);
  await flush();
  expect(statuses.at(-1)?.state).toBe('connecting');
  await connect();
  // From the newest: the frame recorded while the connection was down is shown, once.
  expect(frames.map((frame) => frame.id)).toEqual([0n, 1n]);
  expect(statuses.at(-1)?.state).toBe('live');
  stream.close();
});

it('waits for a camera that has recorded nothing yet', async () => {
  const station = new MockStation();
  const { stream, statuses, connect } = harness(station);
  stream.start(ADDRESS);
  await connect();
  expect(statuses.at(-1)).toMatchObject({ state: 'retrying', reason: 'the camera has recorded nothing yet' });
  station.append(QUEUE, block(1, 300));
  await vi.advanceTimersByTimeAsync(TIMINGS.firstRetryMs);
  await connect();
  expect(statuses.at(-1)?.state).toBe('live');
  stream.close();
});

it("reads an entry as it was recorded, on the stream's own connection, and hands nothing over as a frame", async () => {
  const station = new MockStation();
  const ref = station.append(RECORDS, record(true));
  const first = station.append(QUEUE, block(1, 100, ref));
  station.append(QUEUE, block(2, 200, ref));
  const newest = station.append(QUEUE, block(3, 300, ref));
  const { stream, frames, statuses, connect, readsOf } = harness(station);
  stream.start(ADDRESS);
  await connect();
  expect(frames.map((frame) => frame.id)).toEqual([newest]);
  const readsBefore = readsOf(QUEUE);
  const recorded = await stream.at(first);
  expect(recorded.id).toBe(first);
  expect(recorded.stampNs).toBe(1_000_000_000);
  expect(recorded.localStampMs).toBe(1_700_000_000_000 + 1000);
  // The record is the stream's own, read for the live frames: it is not asked for again.
  expect(recorded.envelope.deviceInfo?.usb?.serialNumber).toBe('EA0000001');
  expect(readsOf(QUEUE)).toBe(readsBefore + 1);
  expect(readsOf(RECORDS)).toBe(1);
  // A recorded frame is not a frame the camera recorded now: nothing is handed over, and the state is as it was.
  expect(frames.map((frame) => frame.id)).toEqual([newest]);
  expect(statuses.at(-1)?.state).toBe('live');
  stream.close();
  await expect(stream.at(first)).rejects.toThrow('the stream is closed');
});

it('makes a read asked for before there was a connection on the next one', async () => {
  const station = new MockStation();
  const only = station.append(QUEUE, block(1, 300));
  const { stream, connect } = harness(station);
  stream.start(ADDRESS);
  const asked = stream.at(only);
  await connect();
  await expect(asked).resolves.toMatchObject({ id: only, stampNs: 1_000_000_000 });
  stream.close();
});

it('says nothing more once it is closed, with a read of its connection still unanswered', async () => {
  const station = new MockStation();
  station.append(QUEUE, block(1, 300));
  // A station slow to answer: the tail read is sent, and its reply waits.
  const slow = new FakeSocket(station);
  const answer = slow.send.bind(slow);
  slow.send = (data) => {
    if (normfs.ClientRequest.decode(data).setup) {
      answer(data);
    } else {
      slow.sent.push(data);
    }
  };
  const stream = new ThermalStream(QUEUE, { socketFactory: () => slow, timings: TIMINGS, now: () => Date.now() });
  const statuses: ThermalStatus[] = [];
  stream.on('status', (status) => statuses.push(status));
  stream.start(ADDRESS);
  slow.open();
  await flush();
  expect(slow.sent.map((bytes) => normfs.ClientRequest.decode(bytes).read?.limit?.toString())).toContain('1');
  stream.close();
  // The read would have timed out half a minute later, and said the stream was trying again.
  vi.advanceTimersByTime(31_000);
  await flush();
  expect(statuses.at(-1)?.state).toBe('closed');
  expect(statuses.slice(0, -1).map((status) => status.state)).not.toContain('retrying');
});
