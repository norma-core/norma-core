import type { DecodeOptions } from './decoders.js';
import { Emitter } from './emitter.js';
import type { Frame } from './frame.js';
import { History } from './history.js';
import { LiveFeed } from './live.js';
import { NormFsClient, encodeClientRequest, normFsErrorCode } from './normfs.js';
import type { drivers } from './proto/proto.js';
import { TimeSync } from './time-sync.js';
import { Transport, browserSocketFactory, type SocketFactory } from './transport.js';
import { parseStationAddress, type StationEndpoint } from './url.js';

export type StationStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface StationStats {
  endpoint: string;
  status: StationStatus;
  packetsReceived: number;
  bytesReceived: number;
  framesReceived: number;
  /** Live frames per second over the last two seconds; null until it can be measured. */
  fps: number | null;
  /** Round-trip time to the station, in milliseconds; null before the first ping reply. */
  rttMs: number | null;
  /** The station's wall clock minus this machine's, in milliseconds; from the quickest of the last pings. Null until the clock has been read. */
  clockOffsetMs: number | null;
  clockSynced: boolean;
  connectedAt: number | null;
  reconnectAttempts: number;
}

export type StationProblemKind = 'invalid-address' | 'version-mismatch' | 'protocol' | 'live';

export interface StationProblem {
  kind: StationProblemKind;
  message: string;
  /** True when retrying cannot fix it. */
  fatal: boolean;
}

export interface StationEvents {
  status: StationStatus;
  stats: StationStats;
  frame: Frame;
  /** The connection is up but the station has not recorded any state yet. */
  waiting: undefined;
  problem: StationProblem;
  close: { code: number; reason: string };
}

export interface StationClientOptions {
  socketFactory?: SocketFactory;
  /** Reconnect with growing delays after an unexpected close. Default true. */
  reconnect?: boolean;
  minBackoffMs?: number;
  maxBackoffMs?: number;
  minPollGapMs?: number;
  /** How often statistics are published while data flows. */
  statsIntervalMs?: number;
  skipQueueTypes?: ReadonlySet<drivers.QueueDataType>;
  /** What a payload's decoding leaves out, in the live feed and in history alike. */
  decode?: DecodeOptions;
}

const FPS_WINDOW_MS = 2000;
const DEFAULT_MIN_BACKOFF_MS = 500;
const DEFAULT_MAX_BACKOFF_MS = 10_000;

/**
 * One connection to a station, local or remote. It owns the socket, the
 * NormFS protocol layer, clock sync, the live feed and history reads, and it
 * reconnects by itself when the connection drops.
 */
export class StationClient extends Emitter<StationEvents> {
  readonly history: History;

  private transport: Transport | null = null;
  private endpoint: StationEndpoint | null = null;
  private intentionalClose = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private backoffMs: number;
  private lastStatsAt = 0;
  private readonly frameTimes: number[] = [];
  private readonly counters: StationStats = {
    endpoint: '',
    status: 'idle',
    packetsReceived: 0,
    bytesReceived: 0,
    framesReceived: 0,
    fps: null,
    rttMs: null,
    clockOffsetMs: null,
    clockSynced: false,
    connectedAt: null,
    reconnectAttempts: 0,
  };

  private readonly normfs = new NormFsClient((bytes) => this.transport?.send(bytes) ?? false);
  private readonly clock = new TimeSync();
  private readonly live: LiveFeed;

  constructor(private readonly options: StationClientOptions = {}) {
    super();
    this.backoffMs = options.minBackoffMs ?? DEFAULT_MIN_BACKOFF_MS;
    this.live = new LiveFeed(this.normfs, {
      minPollGapMs: options.minPollGapMs,
      skipQueueTypes: options.skipQueueTypes,
      decode: options.decode,
    });
    this.history = new History(this.normfs, options.decode);

    this.normfs.on('ping', (ping) => this.clock.handle(ping));
    this.clock.on('update', () => this.emitStats());
    this.live.on('frame', (frame) => {
      this.counters.framesReceived += 1;
      this.frameTimes.push(Date.now());
      this.emit('frame', frame);
      this.emitStats();
    });
    this.live.on('waiting', () => {
      this.emit('waiting', undefined);
    });
    this.live.on('error', (error) => {
      this.emit('problem', {
        kind: 'live',
        message: `live update failed: ${error.message}`,
        fatal: false,
      });
    });
  }

  get status(): StationStatus {
    return this.counters.status;
  }

  get stats(): Readonly<StationStats> {
    return this.counters;
  }

  /** The station this client is connected or reconnecting to. */
  get current(): StationEndpoint | null {
    return this.endpoint;
  }

  /** The newest frame so far. */
  get latestFrame(): Frame | null {
    return this.live.latest;
  }

  /**
   * Appends packets to a queue on the station, as a client's command does: the
   * queue is the full address (`/station/commands`) or the station-relative
   * name (`commands`). Resolves with the entries' ids once the station has
   * acknowledged the write; rejects when it is not connected or does not.
   */
  enqueue(queueId: string, packets: readonly Uint8Array[]): Promise<Uint8Array[]> {
    return this.normfs.enqueue(queueId, packets);
  }

  /** Connects to a station and keeps the connection up until `disconnect`. */
  connect(input: string): StationEndpoint {
    // Throws InvalidStationAddress before any state changes.
    const endpoint = parseStationAddress(input);
    this.teardown();
    this.intentionalClose = false;
    this.endpoint = endpoint;
    this.backoffMs = this.options.minBackoffMs ?? DEFAULT_MIN_BACKOFF_MS;
    this.frameTimes.length = 0;
    Object.assign(this.counters, {
      endpoint: endpoint.url,
      packetsReceived: 0,
      bytesReceived: 0,
      framesReceived: 0,
      fps: null,
      rttMs: null,
      clockOffsetMs: null,
      clockSynced: false,
      connectedAt: null,
      reconnectAttempts: 0,
    });
    this.setStatus('connecting');
    this.open();
    return endpoint;
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.teardown();
    this.setStatus('disconnected');
  }

  private open(): void {
    const url = this.endpoint?.url;
    if (!url) {
      return;
    }
    const transport = new Transport(url, this.options.socketFactory ?? browserSocketFactory);
    this.transport = transport;
    transport.on('open', () => {
      void this.onOpen(transport);
    });
    transport.on('message', (message) => this.onMessage(message));
    // A socket error is always followed by a close event, which carries the outcome.
    transport.on('error', () => undefined);
    transport.on('close', (event) => this.connectionClosed(transport, event));

    try {
      transport.open();
    } catch (error) {
      this.transport = null;
      this.intentionalClose = true;
      this.emit('problem', {
        kind: 'invalid-address',
        message: error instanceof Error ? error.message : String(error),
        fatal: true,
      });
      this.setStatus('disconnected');
    }
  }

  private async onOpen(transport: Transport): Promise<void> {
    try {
      await this.normfs.open();
    } catch (error) {
      if (this.transport !== transport) {
        return;
      }
      const mismatch = normFsErrorCode(error) === 'version-mismatch';
      // No retry can fix a protocol mismatch, so stop reconnecting.
      if (mismatch) {
        this.intentionalClose = true;
      }
      this.emit('problem', {
        kind: mismatch ? 'version-mismatch' : 'protocol',
        message: error instanceof Error ? error.message : String(error),
        fatal: mismatch,
      });
      // Closing silences the socket's own close event, so finish the connection here.
      transport.close();
      this.connectionClosed(transport, { code: 1006, reason: 'setup failed' });
      return;
    }

    if (this.transport !== transport) {
      return;
    }
    this.backoffMs = this.options.minBackoffMs ?? DEFAULT_MIN_BACKOFF_MS;
    this.counters.connectedAt = Date.now();
    this.clock.start((ping) => {
      transport.send(encodeClientRequest({ ping }));
    });
    this.history.reset();
    this.live.start();
    this.setStatus('connected');
  }

  private onMessage(message: ArrayBuffer): void {
    this.counters.packetsReceived += 1;
    this.counters.bytesReceived += message.byteLength;
    try {
      this.normfs.handle(new Uint8Array(message));
    } catch (error) {
      this.emit('problem', {
        kind: 'protocol',
        message: `unreadable message from the station: ${String(error)}`,
        fatal: false,
      });
    }
    this.emitStats();
  }

  /** Ends the connection, then schedules a retry unless the close was intended. */
  private connectionClosed(transport: Transport, event: { code: number; reason: string }): void {
    if (this.transport !== transport) {
      return;
    }
    this.transport = null;
    this.live.stop();
    this.normfs.close();
    this.clock.stop();
    this.emit('close', event);
    this.emitStats(true);

    if (this.intentionalClose || this.options.reconnect === false) {
      this.setStatus('disconnected');
      return;
    }
    this.setStatus('reconnecting');
    this.counters.reconnectAttempts += 1;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(this.backoffMs * 2, this.options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }

  private teardown(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const transport = this.transport;
    if (transport) {
      this.transport = null;
      transport.close();
      this.live.stop();
      this.normfs.close();
      this.clock.stop();
    }
  }

  private setStatus(status: StationStatus): void {
    this.counters.status = status;
    this.emit('status', status);
    this.emitStats(true);
  }

  private emitStats(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastStatsAt < (this.options.statsIntervalMs ?? 250)) {
      return;
    }
    this.lastStatsAt = now;

    while (this.frameTimes.length > 0 && now - this.frameTimes[0]! > FPS_WINDOW_MS) {
      this.frameTimes.shift();
    }
    const span = this.frameTimes.length > 1 ? now - this.frameTimes[0]! : 0;
    const clock = this.clock.current;
    this.counters.fps = span >= 500 ? ((this.frameTimes.length - 1) * 1000) / span : null;
    this.counters.rttMs = clock.syncCount > 0 ? clock.pingMs : null;
    const offset = this.clock.wallOffset();
    this.counters.clockOffsetMs = offset === null ? null : Number(offset / 1_000_000n) + Number(offset % 1_000_000n) / 1_000_000;
    this.counters.clockSynced = this.clock.isSynced;
    this.emit('stats', { ...this.counters });
  }
}
