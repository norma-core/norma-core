import { Emitter } from './emitter.js';
import { bytesToId, idToBytes, longToBigint } from './ids.js';
import { NormFsClient } from './normfs.js';
import { frame, usbvideo } from './proto/proto.js';
import { Transport, browserSocketFactory, type SocketFactory } from './transport.js';

/**
 * One camera of a station, followed live. A camera records its frames into a
 * queue of its own, one encoded frame to an entry; this reads that queue from
 * its newest entry on, decodes what it reads and hands each frame over as a
 * bitmap. It is headless: the same code runs in a Web Worker, on the main
 * thread and in a test.
 *
 * It follows on a connection of its own, because NormFS has no way to cancel
 * a follow short of the connection closing, and a camera that is no longer
 * shown must stop being read.
 *
 * Ported from the web viewer's live video stream, with its rules kept: where
 * a follow starts, what makes a frame decodable, when a stream that is behind
 * starts over, and when it is given a rest.
 */

/** A decoded picture; its timestamp names the entry it was decoded from. */
export interface Picture {
  readonly timestamp: number;
  close(): void;
}

/** The parts of a video decoder this module uses. WebCodecs' `VideoDecoder` has them; a test can supply a fake. */
export interface ChainDecoder {
  readonly state: string;
  configure(config: { codec: string; optimizeForLatency?: boolean }): void;
  decode(chunk: unknown): void;
  close(): void;
}

export interface DecoderApi<F extends Picture> {
  createDecoder(init: { output: (picture: F) => void; error: (error: unknown) => void }): ChainDecoder;
  createChunk(init: { type: 'key' | 'delta'; timestamp: number; data: Uint8Array<ArrayBuffer> }): unknown;
  /** A drawable copy of the picture; the picture itself stays the caller's to close. */
  toBitmap(picture: F): Promise<ImageBitmap>;
}

/** A frame as it is handed over. */
export interface CameraFrame {
  /** The queue entry the frame was recorded as. */
  id: bigint;
  kind: 'vp8' | 'jpeg' | 'other';
  width: number;
  height: number;
  /** Station monotonic time of the frame, in nanoseconds; null where the entry carries none. */
  stampNs: number | null;
  /** Station wall-clock time of the frame, in milliseconds; null where the entry carries none. */
  localStampMs: number | null;
  /**
   * The picture, ready to draw. Whoever listens for frames owns it and closes
   * it when done; with nobody listening, the stream closes it at once.
   */
  bitmap: ImageBitmap;
}

export interface CameraFormat {
  kind: string;
  width: number;
  height: number;
  framesPerSecond: number | null;
}

/** What the camera says of itself, from the entries that describe it. */
export interface CameraInfo {
  queueId: string;
  product: string | null;
  uniqueId: string | null;
  /** The format the frames come in. */
  current: CameraFormat | null;
  /** Every format the camera can be set to, where the station has said. */
  formats: CameraFormat[];
}

export type CameraState =
  | 'connecting'
  /** Reading towards the newest frame; nothing is shown yet. */
  | 'catching-up'
  | 'live'
  /** Starting over, after a delay that grows with each attempt. */
  | 'retrying'
  /** Given up on for a while after failing to keep up again and again. */
  | 'resting'
  | 'closed';

export interface CameraStatus {
  state: CameraState;
  /** Why it is not live, in words, where there is a reason. */
  reason: string | null;
  framesPerSecond: number | null;
  /** How far behind the newest frame the one shown is, in milliseconds. */
  lagMs: number | null;
  width: number | null;
  height: number | null;
}

export interface CameraEvents {
  frame: CameraFrame;
  status: CameraStatus;
  info: CameraInfo;
}

/** The timings a stream keeps, in milliseconds; overridable so that a test need not wait. */
export interface CameraTimings {
  /** Behind this, a stream that had caught up starts over from the newest keyframe, in nanoseconds. */
  maxLagNs: number;
  /** For the newest entry, and for the backlog from a keyframe; a slow camera stretches the last. */
  deadlineMs: number;
  maxSilenceMs: number;
  firstRetryMs: number;
  maxRetryMs: number;
  /** Falling behind sooner than this after catching up counts as a failure. */
  healthyMs: number;
  /** After this many failures in a row the stream rests. */
  maxFailures: number;
  restMs: number;
  /** How often the stream checks that it is not stalled. */
  checkMs: number;
}

export /** A session record can still be on its way; asked for again after this. */
const ASK_SESSION_EVERY_MS = 5_000;

const CAMERA_TIMINGS: CameraTimings = {
  maxLagNs: 4_000_000_000,
  deadlineMs: 5000,
  maxSilenceMs: 60_000,
  firstRetryMs: 1000,
  maxRetryMs: 10_000,
  healthyMs: 20_000,
  maxFailures: 3,
  restMs: 30_000,
  checkMs: 1000,
};

export interface CameraOptions {
  socketFactory?: SocketFactory;
  /** The decoder, asked for when frames turn out to be VP8; null where the platform has none. */
  decoder?: () => Promise<DecoderApi<Picture> | null>;
  /** Turns a frame stored as an image, as a JPEG is, into a bitmap. The default is the platform's. */
  still?: (bytes: Uint8Array) => Promise<ImageBitmap>;
  timings?: Partial<CameraTimings>;
  now?: () => number;
}

/** Whether an entry is a frame of VP8, the kind a delta of which decodes only after its keyframe. */
export function isVp8Envelope(envelope: usbvideo.IRxEnvelope): boolean {
  return envelope.type === usbvideo.RxEnvelopeType.ET_FRAMES && envelope.frames?.format?.kind === frame.FrameFormatKind.FF_VP8;
}

/** The keyframe entry the VP8 frame at `id` decodes from, or null where that cannot be known. */
export function keyframeOf(id: bigint, envelope: usbvideo.IRxEnvelope): bigint | null {
  if (!isVp8Envelope(envelope)) {
    return null;
  }
  if (envelope.frames?.keyframe) {
    return id;
  }
  const raw = envelope.frames?.keyframePtr;
  // Empty would read as the first entry of all, which is no keyframe.
  if (!raw || raw.length === 0) {
    return null;
  }
  const keyframe = bytesToId(raw);
  return keyframe !== null && keyframe < id ? keyframe : null;
}

/** WebCodecs' VP8 decoder where the platform has one; null where it has not. */
export async function webCodecsVp8(): Promise<DecoderApi<VideoFrame> | null> {
  if (typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') {
    return null;
  }
  try {
    const support = await VideoDecoder.isConfigSupported({ codec: 'vp8', optimizeForLatency: true });
    if (!support.supported) {
      return null;
    }
  } catch {
    return null;
  }
  return {
    createDecoder: (init) =>
      new VideoDecoder({
        output: (videoFrame) => init.output(videoFrame),
        error: (error) => init.error(error),
      }),
    createChunk: (init) => new EncodedVideoChunk({ type: init.type, timestamp: init.timestamp, data: init.data }),
    toBitmap: (picture) => createImageBitmap(picture as VideoFrame),
  };
}

/** A format's four-character code, as a camera names it: `VP80`, `MJPG`, `YUYV`. */
export function fourccToString(code: number | null | undefined): string {
  if (code === null || code === undefined) {
    return '';
  }
  return String.fromCharCode((code >>> 24) & 0xff, (code >>> 16) & 0xff, (code >>> 8) & 0xff, code & 0xff).replace(/\0+$/, '');
}

/** A frame stored as a complete image, as a JPEG is, decoded by the platform. */
function platformStill(bytes: Uint8Array): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer]));
}

function stampOf(envelope: usbvideo.IRxEnvelope): number | null {
  const stamp = envelope.frames?.stamps?.[0]?.monotonicStampNs;
  const nanos = longToBigint(stamp);
  return nanos === null ? null : Number(nanos);
}

/** The frame's station wall-clock time, in milliseconds; null where its entry carries none, which an entry says by leaving it at zero too. */
function wallOf(envelope: usbvideo.IRxEnvelope): number | null {
  const wall = longToBigint(envelope.frames?.stamps?.[0]?.localStampNs);
  // In whole milliseconds and the fraction apart: the count of nanoseconds since the epoch is past what a number keeps exactly.
  return wall === null || wall <= 0n ? null : Number(wall / 1_000_000n) + Number(wall % 1_000_000n) / 1_000_000;
}

function formatOf(format: frame.IFrameFormat | null | undefined): CameraFormat | null {
  if (!format || !format.width || !format.height) {
    return null;
  }
  return {
    kind: format.kind === null || format.kind === undefined ? 'unknown' : String(frame.FrameFormatKind[format.kind] ?? format.kind),
    width: format.width,
    height: format.height,
    framesPerSecond: null,
  };
}

type Session = Pick<usbvideo.IRxEnvelope, 'camera' | 'formats'>;

/**
 * Follows one camera queue and hands its frames over as bitmaps. `start`
 * begins, `close` ends for good; in between the stream looks after itself.
 */
export class CameraStream extends Emitter<CameraEvents> {
  private readonly timings: CameraTimings;
  private readonly clock: () => number;
  private transport: Transport | null = null;
  private normfs: NormFsClient | null = null;
  private url = '';
  private closed = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private stallCheck: ReturnType<typeof setInterval> | undefined;

  private tailRead = false;
  private following = false;
  private followedAt = 0;
  private connectedAt = 0;
  private caughtUp = false;
  private caughtUpAt = 0;
  private retries = 0;
  private failures = 0;
  private silenceMs: number;
  private frameIntervalMs = 0;
  /** Arrival time less frame stamp; its minimum stands for no lag, so no clock sync is needed. */
  private minOffsetNs = Number.POSITIVE_INFINITY;
  private arrivalLagNs = 0;

  private api: DecoderApi<Picture> | null = null;
  private decoder: ChainDecoder | null = null;
  private readonly decoding = new Map<number, { id: bigint; envelope: usbvideo.IRxEnvelope }>();
  private keyframe: bigint | null = null;
  private last = 0n;
  private showFrom = 0n;
  private next: { decoder: ChainDecoder; picture: Picture; envelope: usbvideo.IRxEnvelope; id: bigint } | null = null;
  private drawing = false;

  private lastEntryAt = 0;
  private receivedNs: number | null = null;
  private drawnNs = 0;
  private shownAt = 0;
  /** The stamp of the frame shown before this one, where the camera stamps its frames. */
  private shownStampNs: number | null = null;
  private framesPerSecond: number | null = null;
  private state: CameraState = 'connecting';
  private reason: string | null = null;
  /** The session records read, by entry id: each says what the camera is and what formats it can be set to. */
  private readonly sessions = new Map<bigint, Session>();
  /** When each session record a frame named was last asked for, so that one still on its way is not asked for again at once. */
  private readonly askedSessions = new Map<bigint, number>();
  private latest: usbvideo.IRxEnvelope | null = null;

  readonly info: CameraInfo;

  constructor(
    readonly queueId: string,
    private readonly options: CameraOptions = {},
  ) {
    super();
    this.timings = { ...CAMERA_TIMINGS, ...options.timings };
    this.clock = options.now ?? (() => Date.now());
    this.silenceMs = this.timings.deadlineMs;
    this.info = { queueId, product: null, uniqueId: null, current: null, formats: [] };
  }

  /** How many frames have been handed over. */
  framesShown = 0;

  get status(): CameraStatus {
    return {
      state: this.state,
      reason: this.reason,
      framesPerSecond: this.framesPerSecond,
      lagMs: this.caughtUp ? this.arrivalLagNs / 1e6 : null,
      width: this.info.current?.width ?? null,
      height: this.info.current?.height ?? null,
    };
  }

  /** Starts following the camera's queue on the station at `url`, a WebSocket address. */
  start(url: string): void {
    if (this.closed || this.transport) {
      return;
    }
    this.url = url;
    this.connect();
    this.stallCheck = setInterval(() => this.checkDeadlines(), this.timings.checkMs);
  }

  close(): void {
    this.closed = true;
    clearInterval(this.stallCheck);
    this.stop();
    this.setState('closed', null);
  }

  private setState(state: CameraState, reason: string | null): void {
    if (this.state === state && this.reason === reason) {
      return;
    }
    this.state = state;
    this.reason = reason;
    this.emit('status', this.status);
  }

  private connect(): void {
    const transport = new Transport(this.url, this.options.socketFactory ?? browserSocketFactory);
    const normfs = new NormFsClient((bytes) => (this.transport === transport ? transport.send(bytes) : false));
    this.transport = transport;
    this.normfs = normfs;
    this.connectedAt = this.clock();
    this.setState('connecting', null);
    transport.on('open', () => void this.onOpen(transport));
    // A socket error is always followed by a close event, which carries the outcome.
    transport.on('error', () => undefined);
    transport.on('message', (message) => {
      try {
        normfs.handle(new Uint8Array(message));
      } catch (error) {
        // One unreadable message says nothing about the next.
        console.warn(`Camera ${this.queueId}: unreadable message: ${String(error)}`);
      }
    });
    transport.on('close', () => this.connectionClosed(transport));
    try {
      transport.open();
    } catch (error) {
      this.connectionClosed(transport, `the station's address could not be opened: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async onOpen(transport: Transport): Promise<void> {
    const normfs = this.normfs;
    try {
      await normfs?.open();
    } catch (error) {
      if (this.transport !== transport) {
        return;
      }
      this.restart(`the station would not set up a connection: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if (this.transport !== transport || !normfs) {
      return;
    }
    this.setState('catching-up', 'reading the newest frame');
    // The newest entry says where following should start.
    const tail = normfs.read(this.queueId, { fromTail: idToBytes(0n), limit: 1 });
    let found = false;
    tail.on('data', (entry) => {
      found = true;
      void this.follow(entry);
    });
    tail.on('error', (error) => {
      // A connection let go fails what was pending on it, and has said why already: the connection now is another's.
      if (this.transport !== transport) {
        return;
      }
      this.restart(`the camera's queue could not be read: ${error.message}`);
    });
    tail.on('end', () => {
      if (this.transport !== transport) {
        return;
      }
      // A tail read that ends before its entry found nothing, as for a camera that has not recorded yet.
      if (!found) {
        this.restart('the camera has recorded nothing yet');
      }
    });
  }

  private connectionClosed(transport: Transport, reason = 'the connection closed'): void {
    if (this.transport !== transport) {
      return;
    }
    this.stop();
    this.restart(reason);
  }

  /** Starts following from the entry that lets the tail be shown. */
  private async follow(tail: { id: bigint; data: Uint8Array }): Promise<void> {
    const transport = this.transport;
    const id = tail.id;
    let from = id;
    let envelope: usbvideo.IRxEnvelope;
    try {
      envelope = usbvideo.RxEnvelope.decode(tail.data);
    } catch (error) {
      this.restart(`the camera's newest entry could not be read: ${String(error)}`);
      return;
    }
    // A session record goes in ahead of a keyframe, so a tail that is one is followed by frames too.
    const record = envelope.type !== usbvideo.RxEnvelopeType.ET_FRAMES;
    if (record) {
      this.rememberSession(id, envelope);
    }
    if (isVp8Envelope(envelope) || record) {
      this.api = (await (this.options.decoder ?? webCodecsVp8)()) ?? null;
      if (this.transport !== transport) {
        return;
      }
      if (!this.api) {
        this.restart('this machine has no decoder for the camera\'s frames');
        return;
      }
      // Without its keyframe the tail cannot be shown; the next keyframe can.
      from = record ? id + 1n : (keyframeOf(id, envelope) ?? id + 1n);
    }
    this.showFrom = id;
    this.last = from - 1n;
    this.tailRead = true;
    this.following = true;
    this.followedAt = this.clock();
    this.lastEntryAt = this.followedAt;
    const normfs = this.normfs;
    if (!normfs) {
      return;
    }
    const follow = normfs.read(this.queueId, { id: idToBytes(from), limit: 0 });
    follow.on('data', (entry) => this.onEntry(entry));
    follow.on('error', (error) => {
      if (this.transport !== transport) {
        return;
      }
      this.restart(`following the camera's queue failed: ${error.message}`);
    });
    follow.on('end', () => {
      if (this.transport !== transport) {
        return;
      }
      // A follow never ends; one that did means the connection is gone.
      this.restart('the station stopped following the camera\'s queue');
    });
  }

  private onEntry(entry: { id: bigint; data: Uint8Array }): void {
    const now = this.clock();
    this.lastEntryAt = now;
    const id = entry.id;
    let envelope: usbvideo.IRxEnvelope;
    try {
      envelope = usbvideo.RxEnvelope.decode(entry.data);
    } catch (error) {
      console.warn(`Camera ${this.queueId}: entry ${id} could not be read: ${String(error)}`);
      return;
    }
    if (envelope.type !== usbvideo.RxEnvelopeType.ET_FRAMES) {
      if (envelope.type === usbvideo.RxEnvelopeType.ET_CAPTURE_SESSION) {
        this.rememberSession(id, envelope);
      }
      this.last = id;
      return;
    }
    this.latest = envelope;
    envelope = this.withSession(envelope);
    this.describe(envelope);
    this.askSession(envelope);
    const vp8 = isVp8Envelope(envelope);
    if (vp8 && (!this.api || !this.decode(id, envelope))) {
      this.restart('the frames came with a hole in them');
      return;
    }
    const previousNs = id === this.last + 1n ? this.receivedNs : null;
    this.last = id;
    this.receivedNs = stampOf(envelope);
    this.trackArrival(previousNs);
    // What came before the newest entry is old, from before following began; the newest itself is shown, as soon as the stream has caught up.
    if (id < this.showFrom) {
      return;
    }
    if (!this.caughtUp) {
      this.caughtUp = true;
      this.caughtUpAt = now;
      this.retries = 0;
      this.drawnNs = this.receivedNs ?? 0;
      this.setState('live', null);
    } else if (now - this.caughtUpAt > this.timings.healthyMs) {
      this.failures = 0;
    }
    if (!vp8) {
      void this.showStill(envelope);
      this.drawnNs = this.receivedNs ?? 0;
    }
    // The frame just received is still decoding: the one before it is what should have been drawn by now.
    const lagNs = Math.max((this.receivedNs ?? 0) - this.drawnNs, this.arrivalLagNs);
    if (lagNs > this.timings.maxLagNs) {
      const behind = `${(lagNs / 1e9).toFixed(1)} s behind`;
      if (now - this.caughtUpAt < this.timings.healthyMs) {
        this.fail(behind);
      } else {
        this.restart(behind);
      }
    }
  }

  private trackArrival(previousNs: number | null): void {
    const receivedNs = this.receivedNs;
    if (receivedNs === null || receivedNs === 0) {
      return;
    }
    const offsetNs = performance.now() * 1_000_000 - receivedNs;
    this.minOffsetNs = Math.min(this.minOffsetNs, offsetNs);
    this.arrivalLagNs = offsetNs - this.minOffsetNs;
    if (previousNs !== null && previousNs > 0 && receivedNs > previousNs) {
      const intervalMs = (receivedNs - previousNs) / 1_000_000;
      this.frameIntervalMs = this.frameIntervalMs === 0 ? intervalMs : this.frameIntervalMs * 0.9 + intervalMs * 0.1;
      this.silenceMs = Math.max(this.timings.deadlineMs, 3 * this.frameIntervalMs);
    }
  }

  /** Feeds one VP8 frame to the decoder. False where the frame cannot be decoded: then following starts over. */
  private decode(id: bigint, envelope: usbvideo.IRxEnvelope): boolean {
    const api = this.api!;
    const keyframe = keyframeOf(id, envelope);
    const packet = envelope.frames?.framesData?.[0];
    const isKey = keyframe === id;
    if (!packet || keyframe === null || (!isKey && (keyframe !== this.keyframe || id !== this.last + 1n))) {
      return false;
    }
    if (!this.decoder || this.decoder.state === 'closed') {
      const decoder = api.createDecoder({
        output: (picture) => this.show(decoder, picture),
        error: () => {
          if (this.decoder === decoder) {
            this.restart('the decoder failed');
          }
        },
      });
      decoder.configure({ codec: 'vp8', optimizeForLatency: true });
      this.decoder = decoder;
    }
    this.keyframe = keyframe;
    // In microseconds, as WebCodecs counts them; the same number names the entry when the picture comes out.
    const timestamp = Number(id) * 1000;
    this.decoding.set(timestamp, { id, envelope });
    try {
      this.decoder.decode(api.createChunk({ type: isKey ? 'key' : 'delta', timestamp, data: new Uint8Array(packet) }));
    } catch {
      return false;
    }
    return true;
  }

  private show(decoder: ChainDecoder, picture: Picture): void {
    const decoded = this.decoding.get(picture.timestamp);
    for (const timestamp of this.decoding.keys()) {
      if (timestamp > picture.timestamp) {
        break;
      }
      this.decoding.delete(timestamp);
    }
    if (this.decoder !== decoder || !this.caughtUp || !decoded || decoded.id < this.showFrom) {
      picture.close();
      return;
    }
    // Only the newest picture waits to be drawn: decoders stall on frames held open.
    this.next?.picture.close();
    this.next = { decoder, picture, envelope: decoded.envelope, id: decoded.id };
    if (!this.drawing) {
      void this.draw();
    }
  }

  private async draw(): Promise<void> {
    const next = this.next;
    if (!next || !this.api) {
      this.drawing = false;
      return;
    }
    this.drawing = true;
    this.next = null;
    const { decoder, picture, envelope, id } = next;
    try {
      const bitmap = await this.api.toBitmap(picture);
      if (this.decoder === decoder && !this.closed) {
        this.handOver(id, envelope, 'vp8', bitmap);
        this.drawnNs = Math.max(this.drawnNs, this.receivedNs ?? 0);
      } else {
        bitmap.close();
      }
    } catch (error) {
      console.warn(`Camera ${this.queueId}: a frame could not be made drawable: ${String(error)}`);
    } finally {
      picture.close();
    }
    void this.draw();
  }

  private async showStill(envelope: usbvideo.IRxEnvelope): Promise<void> {
    const bytes = envelope.frames?.framesData?.[0];
    if (!bytes) {
      return;
    }
    const kind = envelope.frames?.format?.kind === frame.FrameFormatKind.FF_JPEG ? 'jpeg' : 'other';
    try {
      this.handOver(this.last, envelope, kind, await (this.options.still ?? platformStill)(bytes));
    } catch (error) {
      console.warn(`Camera ${this.queueId}: a frame stored as an image could not be decoded: ${String(error)}`);
    }
  }

  private handOver(id: bigint, envelope: usbvideo.IRxEnvelope, kind: CameraFrame['kind'], bitmap: ImageBitmap): void {
    this.describe(envelope);
    if (!this.heard('frame')) {
      bitmap.close();
      return;
    }
    const stampNs = stampOf(envelope);
    const now = this.clock();
    // The camera's own stamps say how far apart its frames are; where it stamps nothing, their arrival does.
    const intervalMs =
      stampNs !== null && this.shownStampNs !== null && stampNs > this.shownStampNs
        ? (stampNs - this.shownStampNs) / 1_000_000
        : this.shownAt > 0
          ? now - this.shownAt
          : 0;
    // Two frames can land in the same millisecond, the first two especially: that says nothing about the rate.
    if (intervalMs > 0) {
      const rate = 1000 / intervalMs;
      this.framesPerSecond = this.framesPerSecond === null ? rate : this.framesPerSecond * 0.9 + rate * 0.1;
    }
    this.framesShown += 1;
    this.shownAt = now;
    this.shownStampNs = stampNs;
    this.emit('frame', { id, kind, width: bitmap.width, height: bitmap.height, stampNs, localStampMs: wallOf(envelope), bitmap });
    this.emit('status', this.status);
  }

  /**
   * Says what the camera is from an entry that describes it. An entry that
   * says nothing keeps what an earlier one did: a frame's own envelope is
   * fixed before the session record behind it has been read.
   */
  private describe(envelope: usbvideo.IRxEnvelope): void {
    const before = this.info;
    const product = envelope.camera?.product ?? before.product;
    const uniqueId = envelope.camera?.uniqueId ?? before.uniqueId;
    const current = formatOf(envelope.frames?.format) ?? before.current;
    const formats = envelope.formats?.length
      ? envelope.formats.map((format) => ({
          kind: fourccToString(format.fourcc),
          width: format.width ?? 0,
          height: format.height ?? 0,
          framesPerSecond: format.framesPerSecond ?? null,
        }))
      : before.formats;
    if (before.product === product && before.uniqueId === uniqueId && before.current === current && before.formats === formats) {
      return;
    }
    const info: CameraInfo = { ...before, product, uniqueId, current, formats };
    Object.assign(this.info, info);
    this.emit('info', { ...info, formats: formats.slice() });
  }

  /** A session record, written ahead of the frames of a recording: the camera and the formats it can be set to. */
  private rememberSession(id: bigint, envelope: usbvideo.IRxEnvelope): void {
    if (envelope.type !== usbvideo.RxEnvelopeType.ET_CAPTURE_SESSION) {
      return;
    }
    this.sessions.set(id, { camera: envelope.camera, formats: envelope.formats });
    if (this.latest) {
      this.describe(this.withSession(this.latest));
    }
  }

  /** The frame with what its session said, where that has been read. */
  private withSession(envelope: usbvideo.IRxEnvelope): usbvideo.IRxEnvelope {
    const raw = envelope.sessionPtr;
    if (envelope.formats?.length || !raw || raw.length === 0) {
      return envelope;
    }
    const session = this.sessions.get(bytesToId(raw) ?? -1n);
    return session ? Object.assign(Object.create(Object.getPrototypeOf(envelope)), envelope, { camera: envelope.camera ?? session.camera, formats: session.formats }) : envelope;
  }

  /**
   * Reads the session record a frame names, where it has not been read. A
   * record can be behind the keyframe following started from, so it is not
   * among the entries read; without it a frame says nothing of its camera.
   */
  private askSession(envelope: usbvideo.IRxEnvelope): void {
    const raw = envelope.sessionPtr;
    const id = raw && raw.length > 0 ? bytesToId(raw) : null;
    const normfs = this.normfs;
    if (id === null || normfs === null || envelope.formats?.length || this.sessions.has(id)) {
      return;
    }
    const now = this.clock();
    if (now - (this.askedSessions.get(id) ?? Number.NEGATIVE_INFINITY) < ASK_SESSION_EVERY_MS) {
      return;
    }
    this.askedSessions.set(id, now);
    const transport = this.transport;
    normfs
      .readEntry(this.queueId, idToBytes(id))
      .then((entry) => {
        if (this.transport !== transport) {
          return;
        }
        this.rememberSession(id, usbvideo.RxEnvelope.decode(entry.data));
      })
      .catch(() => {
        // Not readable yet, or gone: the frames go on without what it would have said.
      });
  }

  private checkDeadlines(): void {
    const now = this.clock();
    if (this.transport && !this.tailRead && now - this.connectedAt > this.timings.deadlineMs) {
      this.fail(`no newest frame in ${this.timings.deadlineMs / 1000} s`);
    } else if (this.following && this.last < this.showFrom && now - this.followedAt > this.timings.deadlineMs) {
      this.fail(`the frames before the newest one were not read in ${this.timings.deadlineMs / 1000} s`);
    } else if (this.following && now - this.lastEntryAt > this.silenceMs) {
      this.restart(`no frame for ${Math.round(this.silenceMs / 1000)} s`);
      if (this.frameIntervalMs === 0) {
        this.silenceMs = Math.min(this.silenceMs * 2, this.timings.maxSilenceMs);
      }
    }
  }

  private fail(reason: string): void {
    this.failures += 1;
    if (this.failures < this.timings.maxFailures) {
      this.restart(reason);
      return;
    }
    // One more failure after the rest goes straight back to resting.
    this.failures = this.timings.maxFailures - 1;
    this.restart(`failed to keep up ${this.timings.maxFailures} times: ${reason}`, this.timings.restMs);
  }

  private restart(reason: string, delayMs?: number): void {
    this.stop();
    if (this.closed) {
      return;
    }
    const delay = delayMs ?? Math.min(this.timings.firstRetryMs * 2 ** this.retries, this.timings.maxRetryMs);
    this.retries += 1;
    this.setState(delayMs === undefined ? 'retrying' : 'resting', reason);
    this.retry = setTimeout(() => this.connect(), delay);
  }

  private stop(): void {
    clearTimeout(this.retry);
    const transport = this.transport;
    const normfs = this.normfs;
    this.transport = null;
    this.normfs = null;
    // What was pending on it fails at once, to handlers that see the connection is no longer the stream's. Left to its
    // timeout, a read of a dropped connection failed half a minute later and started the next connection over.
    normfs?.close();
    if (transport) {
      // Closing silences its own close event, which would start a retry.
      transport.close();
    }
    if (this.decoder && this.decoder.state !== 'closed') {
      this.decoder.close();
    }
    this.decoder = null;
    this.api = null;
    this.decoding.clear();
    this.next?.picture.close();
    this.next = null;
    this.shownStampNs = null;
    this.tailRead = false;
    this.following = false;
    this.caughtUp = false;
    this.keyframe = null;
    this.last = 0n;
    this.receivedNs = null;
    this.arrivalLagNs = 0;
    this.drawnNs = 0;
  }
}
