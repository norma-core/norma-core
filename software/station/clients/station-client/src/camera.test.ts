import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket } from '../test/fake-socket.js';
import { MockStation } from '../test/mock-station.js';
import { CameraStream, fourccToString, keyframeOf, webCodecsVp8, type DecoderApi, type Picture } from './camera.js';
import { bytesToId, idToUintN } from './ids.js';
import { frame, normfs, usbvideo } from './proto/proto.js';
import Long from 'long';

const QUEUE = '/dev/usbvideo/cam1';
const ADDRESS = 'ws://station.local:8889/api';
const NS = 1_000_000_000;

/** A picture a fake decoder hands out: it remembers whether it was closed. */
interface FakePicture extends Picture {
  readonly timestamp: number;
  closed: boolean;
  close(): void;
}

/** A bitmap a fake decoder makes: it remembers whether it was closed. */
interface FakeBitmap {
  readonly width: number;
  readonly height: number;
  closed: boolean;
  close(): void;
}

/** A decoder that decodes nothing by itself: the test says when a picture comes out. */
function fakeDecoder() {
  const chunks: Array<{ type: 'key' | 'delta'; timestamp: number; bytes: Uint8Array }> = [];
  const pictures: FakePicture[] = [];
  const bitmaps: FakeBitmap[] = [];
  let output: ((picture: FakePicture) => void) | null = null;
  let error: ((reason: unknown) => void) | null = null;
  let decoder: { state: string; configure(config: object): void; decode(chunk: unknown): void; close(): void } | null = null;
  const api: DecoderApi<FakePicture> = {
    createDecoder(init) {
      output = init.output;
      error = init.error;
      decoder = {
        state: 'unconfigured',
        configure(config) {
          expect(config).toEqual({ codec: 'vp8', optimizeForLatency: true });
          decoder!.state = 'configured';
        },
        decode(chunk) {
          const { type, timestamp, data } = chunk as { type: 'key' | 'delta'; timestamp: number; data: Uint8Array };
          chunks.push({ type, timestamp, bytes: data });
        },
        close() {
          decoder!.state = 'closed';
        },
      };
      return decoder;
    },
    createChunk: (init) => init,
    async toBitmap() {
      const bitmap: FakeBitmap = { width: 640, height: 480, closed: false, close: () => void (bitmap.closed = true) };
      bitmaps.push(bitmap);
      return bitmap as unknown as ImageBitmap;
    },
  };
  return {
    api,
    chunks,
    pictures,
    bitmaps,
    get output() {
      return output;
    },
    get error() {
      return error;
    },
    /** The decoder hands out the picture decoded from the chunk with this timestamp. */
    emit(timestamp: number): FakePicture {
      const picture: FakePicture = {
        timestamp,
        closed: false,
        close() {
          picture.closed = true;
        },
      };
      pictures.push(picture);
      output!(picture);
      return picture;
    },
    get state() {
      return decoder?.state ?? 'none';
    },
  };
}

/** The reads a socket sent after its first `skip` messages, as offset type, limit and offset id. */
function readsAfter(socket: FakeSocket, skip: number): Array<[normfs.OffsetType | null | undefined, number, bigint]> {
  return socket.sent
    .slice(skip)
    .map((bytes) => normfs.ClientRequest.decode(bytes).read)
    .filter((read) => read !== null && read !== undefined)
    .map((read) => [read?.offset?.type, read?.limit?.toNumber() ?? -1, bytesToId(read?.offset?.id?.raw) ?? -1n]);
}

/** A queue entry: a camera envelope, written as a station would. */
function entry(partial: object): Uint8Array {
  return Uint8Array.from(usbvideo.RxEnvelope.encode(usbvideo.RxEnvelope.fromObject(partial as usbvideo.IRxEnvelope)).finish());
}

/** A queue as a camera's starts: an entry saying the camera connected, then the session record. */
function openCamera(station: MockStation): void {
  station.append(QUEUE, entry({ type: usbvideo.RxEnvelopeType.ET_DEVICE_CONNECTED }));
  station.append(QUEUE, session());
}

const session = (): Uint8Array =>
  entry({
    type: usbvideo.RxEnvelopeType.ET_CAPTURE_SESSION,
    camera: { product: 'Bench cam', uniqueId: 'cam-1' },
    formats: [{ fourcc: 0x56503830, width: 640, height: 480, framesPerSecond: 30 }],
  });

const pack = (stampNs: number, keyframe: boolean, keyframeId?: bigint) => ({
  format: { width: 640, height: 480, kind: frame.FrameFormatKind.FF_VP8 },
  framesData: [Uint8Array.of(keyframe ? 0x10 : 0x20, stampNs & 0xff)],
  stamps: [{ monotonicStampNs: stampNs }],
  keyframe,
  keyframePtr: keyframeId === undefined ? undefined : idToUintN(keyframeId),
});

const keyframe = (stampNs: number): Uint8Array => entry({ type: usbvideo.RxEnvelopeType.ET_FRAMES, sessionPtr: idToUintN(1n), frames: pack(stampNs, true) });
const delta = (stampNs: number, keyframeId: bigint): Uint8Array =>
  entry({ type: usbvideo.RxEnvelopeType.ET_FRAMES, sessionPtr: idToUintN(1n), frames: pack(stampNs, false, keyframeId) });
const jpeg = (stampNs: number): Uint8Array =>
  entry({
    type: usbvideo.RxEnvelopeType.ET_FRAMES,
    camera: { product: 'Still cam', uniqueId: 'cam-2' },
    frames: { format: { width: 320, height: 240, kind: frame.FrameFormatKind.FF_JPEG }, framesData: [Uint8Array.of(0xff, 0xd8)], stamps: [{ monotonicStampNs: stampNs }] },
  });

async function flush(): Promise<void> {
  // Every socket reply is one or two microtask hops; give a handshake or a read a few rounds to finish.
  for (let i = 0; i < 20; i += 1) {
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

const TIMINGS = { deadlineMs: 1000, firstRetryMs: 100, maxRetryMs: 400, healthyMs: 5000, restMs: 3000, checkMs: 100, maxSilenceMs: 5000 };

function harness(station: MockStation, decoder = fakeDecoder()) {
  FakeSocket.reset();
  const stream = new CameraStream(QUEUE, {
    socketFactory: () => new FakeSocket(station),
    decoder: async () => decoder.api,
    still: async () => {
      const bitmap: FakeBitmap = { width: 320, height: 240, closed: false, close: () => void (bitmap.closed = true) };
      return bitmap as unknown as ImageBitmap;
    },
    timings: TIMINGS,
  });
  const frames: Array<{ id: bigint; kind: string }> = [];
  const statuses: string[] = [];
  stream.on('frame', (frame_) => frames.push({ id: frame_.id, kind: frame_.kind }));
  stream.on('status', (status) => statuses.push(`${status.state}${status.reason ? `: ${status.reason}` : ''}`));
  /** Opens the newest socket, as the network would. */
  const connect = async (): Promise<void> => {
    await flush();
    FakeSocket.latest().open();
    await flush();
  };
  /** The decoder hands out the picture of a chunk; the frame reaches the listener a moment later. */
  const show = async (timestamp: number): Promise<void> => {
    decoder.emit(timestamp);
    await flush();
  };
  return { stream, decoder, frames, statuses, connect, show };
}

describe('a camera\'s frames', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('are known by their keyframe: a frame is one itself, or says which it decodes from', () => {
    const key = usbvideo.RxEnvelope.decode(keyframe(5));
    const child = usbvideo.RxEnvelope.decode(delta(6, 5n));
    const orphan = usbvideo.RxEnvelope.decode(delta(6, 6n));
    const still = usbvideo.RxEnvelope.decode(jpeg(7));
    expect(keyframeOf(5n, key)).toBe(5n);
    expect(keyframeOf(6n, child)).toBe(5n);
    // A delta that names itself, or a later entry, has no keyframe it could have come from.
    expect(keyframeOf(6n, orphan)).toBeNull();
    expect(keyframeOf(3n, still)).toBeNull();
    expect(fourccToString(0x56503830)).toBe('VP80');
    expect(fourccToString(null)).toBe('');
  });

  it('have no WebCodecs decoder on a platform without one', async () => {
    // Node has no VideoDecoder; a browser and a worker in Electron do.
    expect(await webCodecsVp8()).toBeNull();
  });
});

describe('a camera stream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('follows from the keyframe of the newest frame, shows that frame and what follows, and nothing older', async () => {
    const station = new MockStation();
    openCamera(station);
    station.append(QUEUE, keyframe(NS));
    station.append(QUEUE, delta(2 * NS, 2n));
    const { stream, decoder, frames, statuses, connect, show } = harness(station);
    stream.start(ADDRESS);
    await connect();

    // It asked for the newest entry, then to follow from that frame's keyframe, and for nothing more.
    // The third read is the session record behind the keyframe, asked for on its own.
    expect(readsAfter(FakeSocket.latest(), 1)).toEqual([
      [normfs.OffsetType.OT_SHIFT_FROM_TAIL, 1, 0n],
      [normfs.OffsetType.OT_ABSOLUTE, 0, 2n],
      [normfs.OffsetType.OT_ABSOLUTE, 1, 1n],
    ]);
    expect(decoder.chunks.map((chunk) => [chunk.type, chunk.timestamp])).toEqual([
      ['key', 2000],
      ['delta', 3000],
    ]);
    // The keyframe is decoded only so that the frame after it can be: it is older than the newest, and not shown.
    await show(2000);
    expect(decoder.pictures[0]!.closed).toBe(true);
    expect(frames).toEqual([]);
    await show(3000);
    expect(frames).toEqual([{ id: 3n, kind: 'vp8' }]);
    expect(statuses.at(-1)).toBe('live');
    expect(stream.status).toMatchObject({ state: 'live', reason: null, width: 640, height: 480 });
    // The session record sits behind the keyframe following started from; read on its own, it says what the camera is.
    expect(stream.info).toMatchObject({ product: 'Bench cam', uniqueId: 'cam-1', current: { width: 640, height: 480 } });
    expect(stream.info.formats).toEqual([{ kind: 'VP80', width: 640, height: 480, framesPerSecond: 30 }]);

    station.append(QUEUE, delta(4 * NS, 2n));
    await flush();
    await show(4000);
    expect(frames.map((frame_) => frame_.id)).toEqual([3n, 4n]);
    expect(stream.framesShown).toBe(2);
    stream.close();
  });

  it('hands a frame over with the station\'s moment of it, where its entry carries one', async () => {
    const station = new MockStation();
    // The station's wall clock at the frame, in nanoseconds: past what a number keeps exactly, so it travels as a Long.
    const still = (stamps: object): Uint8Array =>
      entry({ type: usbvideo.RxEnvelopeType.ET_FRAMES, camera: { product: 'Still cam', uniqueId: 'cam-2' }, frames: { format: { width: 320, height: 240, kind: frame.FrameFormatKind.FF_JPEG }, framesData: [Uint8Array.of(0xff, 0xd8)], stamps: [stamps] } });
    station.append(QUEUE, still({ monotonicStampNs: NS, localStampNs: Long.fromString('1700000000123456789', true) }));
    const { stream, connect } = harness(station);
    const moments: Array<{ stampNs: number | null; localStampMs: number | null }> = [];
    stream.on('frame', (frame_) => moments.push({ stampNs: frame_.stampNs, localStampMs: frame_.localStampMs }));
    stream.start(ADDRESS);
    await connect();
    // A camera that stamps only its own clock has no moment on the station's.
    station.append(QUEUE, still({ monotonicStampNs: 2 * NS }));
    await flush();
    expect(moments).toEqual([
      // In milliseconds, with what is finer than one as its fraction.
      { stampNs: NS, localStampMs: 1_700_000_000_123 + 456_789 / 1_000_000 },
      { stampNs: 2 * NS, localStampMs: null },
    ]);
    stream.close();
  });

  it('follows a tail that is a session record from the next entry, and shows the first frame after it', async () => {
    const station = new MockStation();
    openCamera(station);
    const { stream, decoder, frames, connect, show } = harness(station);
    stream.start(ADDRESS);
    await connect();
    expect(decoder.chunks).toEqual([]);
    station.append(QUEUE, keyframe(NS));
    await flush();
    expect(decoder.chunks.map((chunk) => [chunk.type, chunk.timestamp])).toEqual([['key', 2000]]);
    await show(2000);
    expect(frames).toEqual([{ id: 2n, kind: 'vp8' }]);
    stream.close();
  });

  it('shows a frame stored as an image at once, without a decoder, and follows from itself', async () => {
    const station = new MockStation();
    station.append(QUEUE, jpeg(NS));
    const { stream, decoder, frames, connect } = harness(station);
    stream.start(ADDRESS);
    await connect();
    expect(decoder.chunks).toEqual([]);
    expect(frames).toEqual([{ id: 0n, kind: 'jpeg' }]);
    expect(stream.info).toMatchObject({ product: 'Still cam', current: { width: 320, height: 240 } });
    expect(stream.status).toMatchObject({ state: 'live', width: 320, height: 240 });
    station.append(QUEUE, jpeg(2 * NS));
    await flush();
    expect(frames).toHaveLength(2);
    stream.close();
  });

  it('starts over when a frame cannot be decoded, because the frames before it are not all there', async () => {
    const station = new MockStation();
    openCamera(station);
    station.append(QUEUE, keyframe(NS));
    const { stream, decoder, frames, statuses, connect, show } = harness(station);
    stream.start(ADDRESS);
    await connect();
    await show(2000);
    expect(frames.map((frame_) => frame_.id)).toEqual([2n]);
    // The station loses a frame: an entry that is no frame, then one that names a keyframe that never came.
    station.append(QUEUE, entry({ type: usbvideo.RxEnvelopeType.ET_ERROR, error: 'frame dropped' }));
    station.append(QUEUE, delta(4 * NS, 9n));
    await flush();
    expect(decoder.chunks).toHaveLength(1);
    expect(statuses.at(-1)).toBe('retrying: the frames came with a hole in them');
    expect(FakeSocket.latest().readyState).toBe(3);

    // After the retry delay it connects again, and follows a new keyframe from itself.
    station.append(QUEUE, keyframe(5 * NS));
    await tick(TIMINGS.firstRetryMs);
    await connect();
    expect(FakeSocket.all).toHaveLength(2);
    // Its timestamp is its entry id in microseconds: the keyframe is the sixth entry.
    expect(decoder.chunks.slice(1).map((chunk) => [chunk.type, chunk.timestamp])).toEqual([['key', 5000]]);
    await show(5000);
    expect(frames.map((frame_) => frame_.id)).toEqual([2n, 5n]);
    expect(statuses.at(-1)).toBe('live');
    stream.close();
  });

  it('is left alone while it keeps up: a follow has no timeout', async () => {
    const station = new MockStation();
    openCamera(station);
    station.append(QUEUE, keyframe(NS));
    const { stream, frames, connect, show } = harness(station);
    stream.start(ADDRESS);
    await connect();
    await show(2000);
    // Half a minute, a frame a second: far past the 30 s a read is otherwise given.
    for (let second = 2; second <= 30; second += 1) {
      station.append(QUEUE, delta(second * NS, 2n));
      // oxlint-disable-next-line no-await-in-loop
      await tick(1000);
      // Entry ids run one ahead of the seconds: the second entry is the keyframe.
      // oxlint-disable-next-line no-await-in-loop
      await show((second + 1) * 1000);
    }
    expect(FakeSocket.all).toHaveLength(1);
    expect(frames).toHaveLength(30);
    expect(stream.status.state).toBe('live');
    expect(stream.status.framesPerSecond).toBeGreaterThan(0.8);
    expect(stream.status.framesPerSecond).toBeLessThan(1.2);
    stream.close();
  });

  it('counts falling behind soon after catching up as a failure, and rests after three in a row', async () => {
    const station = new MockStation();
    openCamera(station);
    station.append(QUEUE, keyframe(NS));
    const { stream, decoder, frames, statuses, connect, show } = harness(station);
    stream.start(ADDRESS);
    await connect();
    await show(2000);
    // A frame whose picture the decoder never gives out, every time: each leaves the stream further behind.
    const falls = [6, 11, 16];
    for (const [attempt, seconds] of falls.entries()) {
      station.append(QUEUE, delta(seconds * NS, 2n));
      // oxlint-disable-next-line no-await-in-loop
      await flush();
      expect(statuses.at(-1), `fall ${attempt + 1}`).toBe(attempt < 2 ? 'retrying: 5.0 s behind' : 'resting: failed to keep up 3 times: 5.0 s behind');
      expect(FakeSocket.latest().readyState).toBe(3);
      if (attempt < 2) {
        // oxlint-disable-next-line no-await-in-loop
        await tick(TIMINGS.firstRetryMs);
      } else {
        // Resting: nothing is tried for the rest, then the stream connects like before.
        // oxlint-disable-next-line no-await-in-loop
        await tick(TIMINGS.firstRetryMs);
        expect(FakeSocket.all).toHaveLength(3);
        // oxlint-disable-next-line no-await-in-loop
        await tick(TIMINGS.restMs - TIMINGS.firstRetryMs);
      }
      // oxlint-disable-next-line no-await-in-loop
      await connect();
      // oxlint-disable-next-line no-await-in-loop
      await show(decoder.chunks.at(-1)!.timestamp);
    }
    expect(FakeSocket.all).toHaveLength(4);
    expect(frames.map((frame_) => frame_.id)).toEqual([2n, 3n, 4n, 5n]);
    stream.close();
  });

  it('starts over when the camera goes quiet, without counting it against the stream', async () => {
    const station = new MockStation();
    openCamera(station);
    station.append(QUEUE, keyframe(NS));
    const { stream, statuses, connect, show } = harness(station);
    stream.start(ADDRESS);
    await connect();
    await show(2000);
    // No frame for longer than the camera's quiet limit: it starts over, and that is not held against it.
    await tick(TIMINGS.deadlineMs + TIMINGS.checkMs + 1);
    expect(statuses.at(-1)).toBe('retrying: no frame for 1 s');
    expect(statuses.filter((status) => status.startsWith('resting'))).toEqual([]);
    await tick(TIMINGS.firstRetryMs);
    await connect();
    expect(statuses.at(-1)).toBe('live');
    stream.close();
  });

  it('gives up on a newest frame that does not come in time, and tries again', async () => {
    const station = new MockStation();
    const { stream, statuses } = harness(station);
    stream.start(ADDRESS);
    // The socket never opens.
    await tick(TIMINGS.deadlineMs + TIMINGS.checkMs);
    expect(statuses.at(-1)).toBe('retrying: no newest frame in 1 s');
    await tick(TIMINGS.firstRetryMs);
    expect(FakeSocket.all).toHaveLength(2);
    stream.close();
  });

  it('ends for good when closed, and closes a frame nobody waits for', async () => {
    const station = new MockStation();
    openCamera(station);
    station.append(QUEUE, keyframe(NS));
    FakeSocket.reset();
    const decoder = fakeDecoder();
    const stream = new CameraStream(QUEUE, {
      socketFactory: () => new FakeSocket(station),
      decoder: async () => decoder.api,
      timings: TIMINGS,
    });
    const states: string[] = [];
    stream.on('status', (status) => states.push(status.state));
    stream.start(ADDRESS);
    await flush();
    FakeSocket.latest().open();
    await flush();
    // Nobody listens for frames: the bitmap is closed at once, not left to the garbage collector.
    decoder.emit(2000);
    await flush();
    expect(decoder.bitmaps).toHaveLength(1);
    expect(decoder.bitmaps[0]!.closed).toBe(true);
    stream.close();
    expect(states.at(-1)).toBe('closed');
    expect(FakeSocket.latest().readyState).toBe(3);
    expect(decoder.state).toBe('closed');
    // Nothing more is read, decoded or handed over.
    station.append(QUEUE, delta(2 * NS, 2n));
    await tick(5000);
    expect(decoder.chunks).toHaveLength(1);
    expect(decoder.bitmaps).toHaveLength(1);
  });

  it('lets the listener keep a frame: the stream closes none that was handed over', async () => {
    const station = new MockStation();
    openCamera(station);
    station.append(QUEUE, keyframe(NS));
    FakeSocket.reset();
    const decoder = fakeDecoder();
    const stream = new CameraStream(QUEUE, {
      socketFactory: () => new FakeSocket(station),
      decoder: async () => decoder.api,
      timings: TIMINGS,
    });
    const bitmaps: FakeBitmap[] = [];
    stream.on('frame', (frame_) => bitmaps.push(frame_.bitmap as unknown as FakeBitmap));
    stream.start(ADDRESS);
    await flush();
    FakeSocket.latest().open();
    await flush();
    decoder.emit(2000);
    await flush();
    station.append(QUEUE, delta(2 * NS, 2n));
    await flush();
    decoder.emit(3000);
    await flush();
    expect(bitmaps).toHaveLength(2);
    expect(bitmaps.map((bitmap) => bitmap.closed)).toEqual([false, false]);
    stream.close();
  });

  it('starts over when the station stops following, as it does when a queue closes', async () => {
    const station = new MockStation();
    openCamera(station);
    station.append(QUEUE, keyframe(NS));
    const { stream, statuses, connect, show } = harness(station);
    stream.start(ADDRESS);
    await connect();
    await show(2000);
    station.closeQueue(QUEUE);
    await flush();
    expect(statuses.at(-1)).toBe("retrying: the station stopped following the camera's queue");
    stream.close();
  });

  it('lets a dropped connection go with what was pending on it: a read left unanswered there does not start the next one over', async () => {
    const station = new MockStation();
    openCamera(station);
    station.append(QUEUE, keyframe(NS));
    // The first connection answers the handshake and never the read of the newest frame; then the network drops it.
    const slow = new FakeSocket(station);
    const answer = slow.send.bind(slow);
    slow.send = (data) => {
      if (normfs.ClientRequest.decode(data).setup) {
        answer(data);
      } else {
        slow.sent.push(data);
      }
    };
    FakeSocket.reset();
    const decoder = fakeDecoder();
    let sockets = 0;
    const stream = new CameraStream(QUEUE, {
      socketFactory: () => (sockets++ === 0 ? slow : new FakeSocket(station)),
      decoder: async () => decoder.api,
      // Long enough that nothing but the unanswered read could start the stream over in the half minute below.
      timings: { ...TIMINGS, deadlineMs: 60_000, maxSilenceMs: 60_000 },
    });
    const statuses: string[] = [];
    stream.on('status', (status) => statuses.push(`${status.state}${status.reason ? `: ${status.reason}` : ''}`));
    stream.start(ADDRESS);
    await flush();
    slow.open();
    await flush();
    expect(slow.sent.map((bytes) => normfs.ClientRequest.decode(bytes).read?.limit?.toString())).toContain('1');
    slow.drop();
    await tick(TIMINGS.firstRetryMs);
    FakeSocket.latest().open();
    await flush();
    decoder.emit(2000);
    await flush();
    expect(statuses.at(-1)).toBe('live');
    const live = statuses.length;
    // The dropped connection's read would time out half a minute after it was sent, and start the live one over.
    await tick(31_000);
    expect(statuses.slice(live)).toEqual([]);
    stream.close();
  });
});
