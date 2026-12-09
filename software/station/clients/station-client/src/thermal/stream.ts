import { Emitter } from '../emitter.js';
import { idToBytes, longToBigint } from '../ids.js';
import { NormFsClient, normFsErrorCode } from '../normfs.js';
import { hikmicro } from '../proto/proto.js';
import { Transport, browserSocketFactory, type SocketFactory } from '../transport.js';
import { latestThermalFrame, type ThermalFrameData } from './frame.js';

/**
 * One thermal camera of a station, followed live. The camera writes frames
 * into a queue of its own, one block of frames to an entry, and says in each
 * entry where the device's record is: that record holds the factory
 * calibration the frames are read as temperatures with. This reads the queue
 * from its newest entry on and hands each block's newest frame over with the
 * record; drawing it is the listener's (`renderThermalFrame`), so that a
 * frame nobody will look at is never drawn.
 *
 * It follows on a connection of its own, as a video camera's stream does,
 * because NormFS has no way to cancel a follow short of the connection
 * closing, and a camera that is no longer shown must stop being read. The
 * same connection reads entries as they were recorded (`at`), for a picture
 * held at a moment of the recording.
 */

/** A frame as it is handed over: the newest of the entry it came in, with the device's record where there is one. */
export interface ThermalFrameEvent {
  /** The queue entry the block was recorded as. */
  id: bigint;
  /** Station monotonic time of the frame, in nanoseconds; null where the entry carries none. */
  stampNs: number | null;
  /** Station wall-clock time of the frame, in milliseconds since the epoch, without losing the fraction; null where the entry carries none. */
  localStampMs: number | null;
  envelope: hikmicro.IRxEnvelope;
  frame: ThermalFrameData;
}

export type ThermalState = 'connecting' | 'live' | 'retrying' | 'closed';

/** What the camera says of itself, from its record. */
export interface ThermalDevice {
  product: string | null;
  serialNumber: string | null;
}

export interface ThermalStatus {
  state: ThermalState;
  /** Why it is not live, in words, where there is a reason; and, while live without a calibration, that the picture is of raw values. */
  reason: string | null;
  framesPerSecond: number | null;
  device: ThermalDevice | null;
  /** Whether the camera's record was read and holds a calibration: null until the record is read, or until it is known not to be. */
  calibrated: boolean | null;
}

export interface ThermalEvents {
  frame: ThermalFrameEvent;
  status: ThermalStatus;
}

/** The timings a stream keeps, in milliseconds; overridable so that a test need not wait. */
export interface ThermalTimings {
  firstRetryMs: number;
  maxRetryMs: number;
  /** Over how long a past the frames a second are counted. */
  rateWindowMs: number;
}

const THERMAL_TIMINGS: ThermalTimings = { firstRetryMs: 1000, maxRetryMs: 10_000, rateWindowMs: 2000 };

export interface ThermalOptions {
  socketFactory?: SocketFactory;
  timings?: Partial<ThermalTimings>;
  now?: () => number;
}

export class ThermalStream extends Emitter<ThermalEvents> {
  private readonly timings: ThermalTimings;
  private readonly clock: () => number;
  private transport: Transport | null = null;
  private normfs: NormFsClient | null = null;
  private url = '';
  private closed = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private retryMs: number;
  private deviceInfo: hikmicro.IDeviceInfo | null = null;
  private deviceAsked: Promise<hikmicro.IDeviceInfo | null> | null = null;
  /** Reads asked for before there was a connection to read on; each is settled when the next connection is set up, or when the stream closes. */
  private readonly waiting: Array<{ resolve: (normfs: NormFsClient) => void; reject: (error: Error) => void }> = [];
  private readonly shownAt: number[] = [];
  /** The newest entry shown so far: one older than it is history, whatever a follow sends. */
  private last = -1n;
  private state: ThermalState = 'connecting';
  private reason: string | null = null;

  constructor(
    readonly queueId: string,
    private readonly options: ThermalOptions = {},
  ) {
    super();
    this.timings = { ...THERMAL_TIMINGS, ...options.timings };
    this.clock = options.now ?? (() => Date.now());
    this.retryMs = this.timings.firstRetryMs;
  }

  get status(): ThermalStatus {
    const usb = this.deviceInfo?.usb;
    return {
      state: this.state,
      reason: this.reason,
      framesPerSecond: this.framesPerSecond(),
      device: this.deviceInfo ? { product: usb?.product ?? null, serialNumber: usb?.serialNumber ?? null } : null,
      calibrated: this.deviceInfo ? this.deviceInfo.calibration?.ok === true : null,
    };
  }

  start(url: string): void {
    if (this.closed || this.transport) {
      return;
    }
    this.url = url;
    this.connect();
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retry);
    this.stop();
    for (const read of this.waiting.splice(0)) {
      read.reject(new Error('the stream is closed'));
    }
    this.setState('closed', null);
  }

  /**
   * One entry of the camera's queue as it was recorded: the frame it holds,
   * with the device's record where there is one to be had. It is read on the
   * stream's own connection, so holding a picture at a moment of the
   * recording costs the station one read. Asked for before there is a
   * connection, the read is made on the next one; nothing is handed over as
   * a frame, and the frame rate counts it not at all.
   */
  at(id: bigint): Promise<ThermalFrameEvent> {
    return this.connected().then(async (normfs) => {
      const entry = await normfs.readEntry(this.queueId, idToBytes(id));
      const frame = await this.frameOf(id, entry.data);
      if (!frame) {
        throw new Error(`entry ${id} of the camera's queue holds no frame`);
      }
      return frame;
    });
  }

  private setState(state: ThermalState, reason: string | null): void {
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
    this.setState('connecting', null);
    transport.on('open', () => void this.onOpen(transport));
    // A socket error is always followed by a close event, which carries the outcome.
    transport.on('error', () => undefined);
    transport.on('message', (message) => {
      try {
        normfs.handle(new Uint8Array(message));
      } catch (error) {
        // One unreadable message says nothing about the next.
        console.warn(`Thermal camera ${this.queueId}: unreadable message: ${String(error)}`);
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
    // Reads that waited for a connection are made on this one.
    for (const read of this.waiting.splice(0)) {
      read.resolve(normfs);
    }
    this.setState('connecting', 'reading the newest frame');
    // The newest entry is the first frame shown, and says where following goes on from.
    const tail = normfs.read(this.queueId, { fromTail: idToBytes(0n), limit: 1 });
    let found = false;
    tail.on('data', (entry) => {
      found = true;
      void this.follow(transport, entry);
    });
    tail.on('error', (error) => {
      // A connection let go on purpose fails what was pending on it, and has said why already.
      if (this.transport !== transport) {
        return;
      }
      // A camera that has not recorded yet has no queue, or none with an entry: a state to wait for, like a queue that is not written to.
      const missing = normFsErrorCode(error) === 'queue-not-found' || normFsErrorCode(error) === 'entry-not-found';
      this.restart(missing ? 'the camera has recorded nothing yet' : `the camera's queue could not be read: ${error.message}`);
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

  /** The connection's NormFS, set up: the one there is, or the next one where the stream is between connections; never, where the stream is closed. */
  private connected(): Promise<NormFsClient> {
    const normfs = this.normfs;
    if (this.transport && normfs?.isReady) {
      return Promise.resolve(normfs);
    }
    if (this.closed) {
      return Promise.reject(new Error('the stream is closed'));
    }
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
    });
  }

  /** Shows the newest entry, then follows the queue from the one after it. */
  private async follow(transport: Transport, tail: { id: bigint; data: Uint8Array }): Promise<void> {
    await this.onEntry(tail);
    if (this.transport !== transport || this.closed) {
      return;
    }
    const normfs = this.normfs;
    if (!normfs) {
      return;
    }
    const follow = normfs.read(this.queueId, { id: idToBytes(tail.id + 1n), limit: 0 });
    follow.on('data', (entry) => void this.onEntry(entry));
    follow.on('error', (error) => {
      // A connection let go on purpose fails what was pending on it, and has said why already.
      if (this.transport === transport) {
        this.restart(`following the camera's queue failed: ${error.message}`);
      }
    });
    follow.on('end', () => {
      // A follow never ends; one that did means the connection is gone.
      if (this.transport === transport) {
        this.restart('the station stopped following the camera\'s queue');
      }
    });
  }

  private async onEntry(entry: { id: bigint; data: Uint8Array }): Promise<void> {
    // A follow asked to start past the newest entry may be answered from the first one: what was shown is not shown again.
    if (entry.id <= this.last) {
      return;
    }
    this.last = entry.id;
    const shown = await this.frameOf(entry.id, entry.data);
    if (!shown || this.closed) {
      return;
    }
    this.shownAt.push(this.clock());
    this.emit('frame', shown);
    this.retryMs = this.timings.firstRetryMs;
    this.setState('live', this.status.calibrated === false ? `the picture is of raw values: ${this.deviceInfo?.calibration?.error || 'no calibration in the device\'s record'}` : null);
  }

  /**
   * The frame an entry holds, with the device's record where there is one to
   * be had: the stream's own where it has read one, and else the one the
   * entry names, asked for once. An id with no bytes is the first entry.
   * Null where the entry holds no frame that could be read.
   */
  private async frameOf(id: bigint, entry: Uint8Array): Promise<ThermalFrameEvent | null> {
    let envelope: hikmicro.IRxEnvelope;
    try {
      envelope = hikmicro.RxEnvelope.decode(entry);
    } catch (error) {
      console.warn(`Thermal camera ${this.queueId}: entry ${id} could not be read: ${String(error)}`);
      return null;
    }
    const frame = latestThermalFrame(envelope);
    if (!frame) {
      return null;
    }
    if (!envelope.deviceInfo && envelope.deviceInfoRef?.queue && envelope.deviceInfoRef.id) {
      const record = this.deviceInfo ?? (await this.device(envelope.deviceInfoRef));
      if (record) {
        envelope = { ...envelope, deviceInfo: record };
      }
    } else if (envelope.deviceInfo) {
      this.deviceInfo = envelope.deviceInfo;
    }
    const nanos = longToBigint(frame.monotonicStampNs);
    const wall = longToBigint(frame.localStampNs);
    return {
      id,
      stampNs: nanos === null ? null : Number(nanos),
      // In whole milliseconds and the fraction apart: the count of nanoseconds since the epoch is past what a number keeps exactly.
      localStampMs: wall === null ? null : Number(wall / 1_000_000n) + Number(wall % 1_000_000n) / 1_000_000,
      envelope,
      frame,
    };
  }

  private device(ref: hikmicro.IDeviceInfoRef): Promise<hikmicro.IDeviceInfo | null> {
    this.deviceAsked ??= (async (): Promise<hikmicro.IDeviceInfo | null> => {
      const normfs = this.normfs;
      if (!normfs || !ref.queue || !ref.id) {
        return null;
      }
      try {
        const record = await normfs.readEntry(ref.queue, ref.id);
        const info = hikmicro.RxEnvelope.decode(record.data).deviceInfo ?? null;
        if (info) {
          this.deviceInfo = info;
          this.emit('status', this.status);
        }
        return info;
      } catch (error) {
        console.warn(`Thermal camera ${this.queueId}: the device's record could not be read: ${String(error)}`);
        // Asked for again on the next frame: the record may still be on its way.
        this.deviceAsked = null;
        return null;
      }
    })();
    return this.deviceAsked;
  }

  private framesPerSecond(): number | null {
    const now = this.clock();
    const since = now - this.timings.rateWindowMs;
    while (this.shownAt.length > 0 && this.shownAt[0]! < since) {
      this.shownAt.shift();
    }
    return this.shownAt.length > 1 ? (this.shownAt.length * 1000) / (now - this.shownAt[0]!) : null;
  }

  private connectionClosed(transport: Transport, reason = 'the connection closed'): void {
    if (this.transport !== transport) {
      return;
    }
    this.stop();
    this.restart(reason);
  }

  /** Lets the connection go, if there is one. */
  private stop(): void {
    const transport = this.transport;
    const normfs = this.normfs;
    this.transport = null;
    this.normfs = null;
    this.deviceAsked = null;
    // What was pending on it fails at once. Left to its timeout, it would report a failure of a connection that was let go on purpose: a closed stream said it was retrying half a minute after it closed.
    normfs?.close();
    if (transport) {
      // Closing silences its own close event, which would start a retry.
      transport.close();
    }
  }

  private restart(reason: string): void {
    this.stop();
    if (this.closed) {
      return;
    }
    this.setState('retrying', reason);
    const wait = this.retryMs;
    this.retryMs = Math.min(this.timings.maxRetryMs, this.retryMs * 2);
    clearTimeout(this.retry);
    this.retry = setTimeout(() => {
      this.retry = undefined;
      if (!this.closed) {
        this.connect();
      }
    }, wait);
  }
}
