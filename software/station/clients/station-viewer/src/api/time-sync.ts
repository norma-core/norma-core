import { normfs } from "./proto.js";
import Long from "long";

export interface TimeSyncState {
  /** Time adjustment in nanoseconds (server time - client time) */
  timeAdjustmentNs: number;
  serverStartId: Long | null;
  lastSyncRequestTime: number;
  pingTimeMs: number;
  isActive: boolean;
  syncCount: number;
}

export interface AdjustedTimestamp {
  originalMonotonicNs: Long;
  adjustedMonotonicNs: Long;
  adjustmentAppliedAt: number;
}

class TimeSyncManager {
  private state: TimeSyncState = {
    timeAdjustmentNs: 0,
    serverStartId: null,
    lastSyncRequestTime: 0,
    pingTimeMs: 0,
    isActive: false,
    syncCount: 0,
  };

  private monotonicOffsetMs?: number;
  private readonly pingStarts = new Map<number, number>();

  public stationMonotonicMs(): number | undefined {
    if (this.monotonicOffsetMs === undefined) return undefined;
    return Math.round(performance.now() + this.monotonicOffsetMs);
  }

  private syncInterval: number | null = null;
  private readonly SYNC_INTERVAL_MS = 1000; // 1 second
  private sendPingRequest: ((request: normfs.IPingRequest) => void) | null = null;
  private nextSequence: number = 0;

  /**
   * Initialize time sync with a callback to send ping requests
   */
  public initialize(sendRequest: (request: normfs.IPingRequest) => void): void {
    this.sendPingRequest = sendRequest;
    this.startPeriodicSync();
  }

  /**
   * Stop time sync
   */
  public stop(): void {
    this.stopPeriodicSync();
    this.monotonicOffsetMs = undefined;
    this.pingStarts.clear();
    this.state.syncCount = 0;
    this.state.timeAdjustmentNs = 0;
    this.state.pingTimeMs = 0;
    this.state.isActive = false;
  }

  /**
   * Start periodic time sync requests
   */
  private startPeriodicSync(): void {
    if (this.syncInterval !== null) {
      return; // Already running
    }

    this.state.isActive = true;
    
    // Send initial sync request immediately
    this.sendSyncRequest();

    // Set up periodic sync
    this.syncInterval = window.setInterval(() => {
      this.sendSyncRequest();
    }, this.SYNC_INTERVAL_MS);
  }

  /**
   * Stop periodic time sync requests
   */
  private stopPeriodicSync(): void {
    if (this.syncInterval !== null) {
      window.clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  /**
   * Send a ping request with current client timestamp
   */
  private sendSyncRequest(): void {
    if (!this.sendPingRequest) {
      console.warn("TimeSyncManager: No send request callback configured");
      return;
    }

    const sequence = this.nextSequence++;
    this.state.lastSyncRequestTime = Date.now();
    const request: normfs.IPingRequest = {
      sequence: Long.fromNumber(sequence),
      clientTimestampNs: Long.fromNumber(this.state.lastSyncRequestTime * 1_000_000),
    };
    // Bound outstanding pings even if the socket stays open without replies.
    this.pingStarts.delete(sequence - 16);
    this.pingStarts.set(sequence, performance.now());
    this.sendPingRequest(request);
  }

  /**
   * Convert a value that can be either number or Long to a number
   */
  private toLongValue(value: number | Long | null | undefined): Long | null {
    if (value === null || value === undefined) {
      return null;
    }
    if (typeof value === 'number') {
      return Long.fromNumber(value);
    }
    if (Long.isLong(value)) {
      return value;
    }
    // Try to convert if it's a Long-like object
    return Long.fromValue(value);
  }

  /**
   * Process ping response from server for time sync
   */
  public processPingResponse(response: normfs.IPingResponse): void {
    const received = performance.now();
    if (!response.request || !response.monotonicStampNs) return;
    const sequence = this.toLongValue(response.request.sequence)?.toNumber() ?? 0;
    const sent = this.pingStarts.get(sequence);
    if (sent === undefined) return;
    for (const id of this.pingStarts.keys()) {
      if (id <= sequence) this.pingStarts.delete(id);
    }

    // A wall clock adjustment in flight must not change the RTT or the
    // connection age. Only the frame timestamp adjustment needs epoch time.
    this.state.pingTimeMs = received - sent;
    const halfRttMs = this.state.pingTimeMs / 2;
    const serverNs = Long.fromValue(response.monotonicStampNs).toNumber();
    this.monotonicOffsetMs = serverNs / 1_000_000 + halfRttMs - received;
    this.state.timeAdjustmentNs = serverNs - (Date.now() - halfRttMs) * 1_000_000;
    this.state.syncCount++;
  }

  /**
   * Adjust a server monotonic timestamp using current time sync
   */
  public adjustTimestamp(serverMonotonicNs: number | Long): AdjustedTimestamp {
    const serverMonotonicLong = this.toLongValue(serverMonotonicNs);
    if (!serverMonotonicLong) {
      throw new Error("Invalid server monotonic timestamp");
    }

    const originalNs = serverMonotonicLong.toNumber();
    const adjustedNs = originalNs + this.state.timeAdjustmentNs;
    
    return {
      originalMonotonicNs: serverMonotonicLong,
      adjustedMonotonicNs: Long.fromNumber(adjustedNs),
      adjustmentAppliedAt: Date.now(),
    };
  }

  /**
   * Get current time sync state (read-only)
   */
  public getState(): Readonly<TimeSyncState> {
    return { ...this.state };
  }

  /**
   * Get current time adjustment in nanoseconds
   */
  public getTimeAdjustmentNs(): number {
    return this.state.timeAdjustmentNs;
  }

  /**
   * Get current ping time in milliseconds
   */
  public getPingTimeMs(): number {
    return this.state.pingTimeMs;
  }

  /**
   * Check if time sync is active and has received at least one response
   */
  public isTimeSyncActive(): boolean {
    return this.state.isActive && this.state.syncCount > 0;
  }
}

// Global time sync manager instance
export const timeSyncManager = new TimeSyncManager();

// Export for external access to time adjustment
export function getGlobalTimeAdjustmentNs(): number {
  return timeSyncManager.getTimeAdjustmentNs();
}

export function adjustServerTimestamp(serverMonotonicNs: number | Long): AdjustedTimestamp {
  return timeSyncManager.adjustTimestamp(serverMonotonicNs);
}

export function isTimeSyncActive(): boolean {
  return timeSyncManager.isTimeSyncActive();
}