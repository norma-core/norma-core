import Long from 'long';
import { Emitter } from './emitter.js';
import { normfs } from './proto/proto.js';

export interface TimeSyncState {
  /** Station monotonic time minus client wall-clock time, in nanoseconds. */
  adjustmentNs: number;
  /**
   * Station wall-clock time minus client wall-clock time, in nanoseconds;
   * from the ping with the least round trip of the last `KEPT`, since the
   * shorter the trip the less of it the station spent on either side of its
   * stamp. Null until one is answered.
   */
  wallOffsetNs: number | null;
  /** Round-trip time of the latest ping, in milliseconds. */
  pingMs: number;
  isActive: boolean;
  syncCount: number;
}

const SYNC_INTERVAL_MS = 1000;
/** How many past pings the best estimate is chosen among: long enough for a quiet moment to come, short enough for a drifting clock to be followed. */
const KEPT = 16;

/** One answer: how long the round trip took, and what the station's clock read halfway through it, less what the client's did. */
type Sample = { roundTripNs: bigint; offsetNs: bigint };

/** A stamp off the wire, as a signed count of nanoseconds: a stamp is never negative, but a difference of two stamps may be, and the difference of two unsigned ones wraps. */
function toLong(value: number | Long | null | undefined): Long | null {
  if (value === null || value === undefined) {
    return null;
  }
  return Long.fromValue(value).toSigned();
}

/**
 * Aligns the client's clock with the station's monotonic clock by pinging it
 * once a second, the same way the web viewer does.
 */
export class TimeSync extends Emitter<{ update: TimeSyncState }> {
  private readonly state: TimeSyncState = {
    adjustmentNs: 0,
    wallOffsetNs: null,
    pingMs: 0,
    isActive: false,
    syncCount: 0,
  };
  /** The last few answers, the best of which stands for the station's clock. */
  private samples: Sample[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private sequence = 0;
  private sendPing: ((request: normfs.IPingRequest) => void) | null = null;

  get current(): Readonly<TimeSyncState> {
    return { ...this.state };
  }

  get isSynced(): boolean {
    return this.state.isActive && this.state.syncCount > 0;
  }

  start(send: (request: normfs.IPingRequest) => void, intervalMs = SYNC_INTERVAL_MS): void {
    if (this.timer !== null) {
      return;
    }
    this.sendPing = send;
    this.state.isActive = true;
    this.ping();
    this.timer = setInterval(() => this.ping(), intervalMs);
  }

  private ping(): void {
    if (!this.sendPing) {
      return;
    }
    this.sendPing({
      sequence: Long.fromNumber(this.sequence++),
      clientTimestampNs: Long.fromNumber(Date.now()).multiply(1_000_000),
    });
  }

  stop(): void {
    if (this.timer === null) {
      return;
    }
    clearInterval(this.timer);
    this.timer = null;
    this.sendPing = null;
    this.samples = [];
    this.state.wallOffsetNs = null;
    this.state.isActive = false;
    this.emit('update', this.current);
  }

  handle(response: normfs.IPingResponse): void {
    const now = Date.now();
    const sentAtNs = toLong(response.request?.clientTimestampNs);
    const stationLocalNs = toLong(response.localStampNs);
    const stationMonotonicNs = toLong(response.monotonicStampNs);
    if (!sentAtNs || !stationLocalNs || !stationMonotonicNs) {
      return;
    }

    // Whole-number arithmetic: wall-clock nanoseconds do not fit a double exactly,
    // and a float round trip can turn a very short round trip into a negative one. Signed throughout: a station's clock
    // may stand behind the client's, and the same arithmetic on unsigned counts turned that into 2^64 nanoseconds less.
    const receivedNs = Long.fromNumber(now).multiply(1_000_000);
    const roundTripNs = receivedNs.subtract(sentAtNs);
    this.state.pingMs = roundTripNs.toNumber() / 1_000_000;

    // Assume the station processed the request halfway through the round trip.
    const processedAtClientNs = sentAtNs.add(roundTripNs.divide(2));
    this.state.adjustmentNs = stationMonotonicNs.subtract(processedAtClientNs).toNumber();
    // The wall clock is read the same way, but kept from the best of the last few answers rather than the latest one.
    // In whole nanoseconds: a wall-clock count is past what a number keeps exactly.
    this.samples.push({ roundTripNs: roundTripNs.toBigInt(), offsetNs: stationLocalNs.subtract(processedAtClientNs).toBigInt() });
    if (this.samples.length > KEPT) {
      this.samples.shift();
    }
    const best = this.best()!.offsetNs;
    // In milliseconds and the rest of it apart: the whole count of nanoseconds is past what a number keeps exactly.
    this.state.wallOffsetNs = Number(best / 1_000_000n) * 1_000_000 + Number(best % 1_000_000n);
    this.state.syncCount += 1;

    this.emit('update', this.current);
  }

  /** Expresses station monotonic nanoseconds on the client's wall clock. */
  toClientNs(stationMonotonicNs: bigint): bigint {
    return stationMonotonicNs - BigInt(Math.trunc(this.state.adjustmentNs));
  }

  /**
   * Station wall-clock nanoseconds on the client's wall clock; null until the
   * station's clock has been read. In whole nanoseconds, for comparing the
   * recordings of stations whose clocks do not agree.
   */
  toClientWallNs(stationWallNs: bigint): bigint | null {
    const best = this.best();
    return best === null ? null : stationWallNs - best.offsetNs;
  }

  /** The station's wall clock minus the client's, in whole nanoseconds; null until it has been read. */
  wallOffset(): bigint | null {
    return this.best()?.offsetNs ?? null;
  }

  private best(): Sample | null {
    return this.samples.reduce<Sample | null>((best, sample) => (best === null || sample.roundTripNs < best.roundTripNs ? sample : best), null);
  }
}
