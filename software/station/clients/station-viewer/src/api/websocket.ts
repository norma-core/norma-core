import Long from "long";
import { LiveQueuePolicy } from "@/api/live-queue-policy";
import { commandManager, type CommandManager } from "@/api/commands.js";
import { parseFrame, type Frame } from "@/api/frame-parser.js";
import { NormFsClient } from "@/api/normfs.js";
import { normfs, inference } from "@/api/proto.js";
import { timeSyncManager } from "@/api/time-sync.js";
import { WS_EVENTS } from "@/api/websocket-events.js";
import { createLiveCameraMetadataEnvelope, shouldLoadLiveCameraFrame } from "@/usbvideo/live-camera-store.js";
import { resolveCaptureSession } from "@/usbvideo/capture-session.js";
import { getLiveVideoEnvelope, isLiveVideoFollowing, syncLiveVideoStreams } from "@/usbvideo/live-video-stream.js";

import { cloudStationAddress } from "@/utils/platform";
import { openStationChannel, type StationChannel } from "@/api/station-channel";
import { meshAddressFromSetup } from "@/api/connections";
import { ConnectionFeed } from "@/api/connection-feed";

export const ErrConnectionNotOpen = new Error("NormFS: Connection not open.");

export interface ConnectionStats {
  endpoint: string;
  meshAddress?: string;
  connectionError?: string;
  status: 'connected' | 'connecting' | 'disconnected';
  packetsReceived: number;
  bytesReceived: number;
  stateIndex: number;
  connectedAt: number | null;
  fps: number;
  isFpsReady: boolean;
  acquisitionMode: 'live' | 'history';
  timeSync?: {
    isActive: boolean;
    adjustmentNs: number;
    pingMs: number;
    syncCount: number;
  };
}

export interface LiveSnapshot {
  frame: Frame | null;
  latestEntryId: number | null;
}

class WebSocketManager extends EventTarget {
  private channel: StationChannel | null = null;
  private url: string;
  private reconnectInterval: number = 100; // 100ms
  private historyModeLeases = new Set<symbol>();
  private acquisitionGeneration = 0;
  private pollingResumeTimeout: number | null = null;
  private liveQueuePolicy = new LiveQueuePolicy();
  private lastProcessedEntryId: number | null = null;

  private liveSnapshot: LiveSnapshot = {
    frame: null,
    latestEntryId: null,
  };
  public readonly normFs: NormFsClient;
  public readonly connections: ConnectionFeed;
  public readonly commands: CommandManager;

  private pollingInterval: number | null = null;
  private isPolling: boolean = false;
  private frameTimestamps: number[] = [];

  private stats: ConnectionStats = {
    endpoint: '',
    status: 'disconnected',
    packetsReceived: 0,
    bytesReceived: 0,
    stateIndex: 0,
    connectedAt: null,
    fps: 0,
    isFpsReady: false,
    acquisitionMode: 'live',
  };

  constructor(url: string) {
    super();
    this.url = url;
    this.stats = { ...this.stats, endpoint: url };
    this.normFs = new NormFsClient();
    this.connections = new ConnectionFeed(this.normFs);
    this.commands = commandManager;
    this.connect();
  }

  public getLiveSnapshot = (): LiveSnapshot => this.liveSnapshot;

  public subscribeLive = (listener: () => void): (() => void) => {
    this.addEventListener(WS_EVENTS.INFERENCE_STATE, listener);
    return () => this.removeEventListener(WS_EVENTS.INFERENCE_STATE, listener);
  };

  public async getFrame(entryId: Uint8Array, previousFrame?: Frame): Promise<Frame> {
    // Read the inference-states entry
    const streamEntry = await this.normFs.readSingleEntry('inference-states', entryId);

    // Decode as InferenceRx
    const inferenceRx = inference.InferenceRx.decode(streamEntry.data);

    // Parse frame using frame-parser, pass previous frame for optimization
    const frame = await parseFrame(inferenceRx, entryId, this.normFs, previousFrame);

    return frame;
  }

  public getConnectionStats = (): ConnectionStats => this.stats;

  public subscribeConnectionStats = (listener: () => void): (() => void) => {
    this.addEventListener(WS_EVENTS.STATS, listener);
    return () => this.removeEventListener(WS_EVENTS.STATS, listener);
  };

  private async pollLatestFrame() {
    if (!this.isLiveMode() || this.isPolling) {
      return; // Already polling
    }

    this.isPolling = true;
    const acquisitionGeneration = this.acquisitionGeneration;

    try {
      // Read the latest entry directly: offset 0 from the tail, limit 1.
      const entry = await this.normFs.readLastEntry('inference-states');
      const entryId = Long.fromBytesLE(Array.from(entry.id)).toNumber();

      // Only process if ID changed
      if (entryId !== this.lastProcessedEntryId) {
        // Decode as InferenceRx and parse frame
        const inferenceRx = inference.InferenceRx.decode(entry.data);
        let previousFrame: Frame | undefined;
        if (this.lastProcessedEntryId !== null && this.liveSnapshot.frame !== null) {
          previousFrame = this.liveSnapshot.frame;
          if (inferenceRx.appStartId?.toString() !== previousFrame.appStartId?.toString()) previousFrame = undefined;
        }
        const selection = this.liveQueuePolicy.select(inferenceRx, Date.now());
        const frame = await parseFrame(inferenceRx, entry.id, this.normFs, previousFrame, {
          queueAllowlist: selection.queues,
          shouldReadQueue: selection.shouldRead,
          retainRawData: false,
          thermalDiscoveryOnly: true,
          shouldLoadVideoFrame: (queueId, previousEnvelope) =>
            !isLiveVideoFollowing(queueId) && shouldLoadLiveCameraFrame(queueId, previousEnvelope),
          shouldPublishVideoFrames: () =>
            this.isLiveMode() && acquisitionGeneration === this.acquisitionGeneration,
        });

        if (!this.isLiveMode() || acquisitionGeneration !== this.acquisitionGeneration) {
          return;
        }

        // A followed camera's frames are not read here, so its metadata comes from its stream.
        // A stream resumed past its session record has not seen it, so that is read here.
        await Promise.all((frame.videoQueues ?? []).map(async (video) => {
          const envelope = getLiveVideoEnvelope(video.queueId);
          if (envelope) {
            video.data = createLiveCameraMetadataEnvelope(
              await resolveCaptureSession(this.normFs, video.queueId, envelope),
            );
          }
        }));
        if (!this.isLiveMode() || acquisitionGeneration !== this.acquisitionGeneration) {
          return;
        }

        // Update and dispatch
        this.lastProcessedEntryId = entryId;
        this.liveSnapshot = { frame, latestEntryId: entryId };
        this.frameTimestamps.push(Date.now());
        this.dispatchEvent(new Event(WS_EVENTS.INFERENCE_STATE));
      }
    } catch {
      // Silently ignore if queue is empty (not yet populated)
    } finally {
      this.isPolling = false;
      if (this.isLiveMode() && acquisitionGeneration === this.acquisitionGeneration) {
        syncLiveVideoStreams(this.url, this.liveSnapshot.frame?.videoQueues ?? []);
      }
    }
  }

  private startPolling() {
    if (!this.isLiveMode() || !this.isConnected()) {
      return;
    }

    this.stopPolling();

    console.log("NormFS: Starting frame polling at 50Hz...");

    // Poll immediately
    this.pollLatestFrame();

    // Then poll every 20ms (50Hz)
    this.pollingInterval = window.setInterval(() => {
      if (this.isLiveMode() && this.isConnected()) {
        this.pollLatestFrame();
      }
    }, 20);
  }

  private stopPolling() {
    if (this.pollingInterval !== null) {
      console.log("NormFS: Stopping frame polling.");
      clearInterval(this.pollingInterval);
      this.pollingInterval = null;
    }
  }

  public isConnected(): boolean {
    return this.channel?.open ?? false;
  }

  private isLiveMode(): boolean {
    return this.historyModeLeases.size === 0;
  }

  private cancelScheduledPollingResume(): void {
    if (this.pollingResumeTimeout === null) {
      return;
    }

    window.clearTimeout(this.pollingResumeTimeout);
    this.pollingResumeTimeout = null;
  }

  private schedulePollingResume(): void {
    this.cancelScheduledPollingResume();
    this.pollingResumeTimeout = window.setTimeout(() => {
      this.pollingResumeTimeout = null;
      this.startPolling();
    }, 0);
  }

  public acquireHistoryMode(): () => void {
    const lease = Symbol('history-mode');
    const entersHistoryMode = this.isLiveMode();
    this.historyModeLeases.add(lease);

    if (entersHistoryMode) {
      console.log("NormFS: Suspending live state updates.");
      this.acquisitionGeneration += 1;
      this.cancelScheduledPollingResume();
      this.stopPolling();
      syncLiveVideoStreams(this.url, []);
      this.emitStats();
    }

    let isReleased = false;
    return () => {
      if (isReleased) {
        return;
      }
      isReleased = true;

      this.historyModeLeases.delete(lease);
      if (!this.isLiveMode()) {
        return;
      }

      console.log("NormFS: Resuming live state updates.");
      this.acquisitionGeneration += 1;
      this.emitStats();
      if (this.isConnected()) {
        this.schedulePollingResume();
      }
    };
  }

  private calculateFPS(): { fps: number; isReady: boolean } {
    const now = Date.now();
    // Filter timestamps to keep only those from the last 5 seconds
    this.frameTimestamps = this.frameTimestamps.filter(ts => now - ts <= 5000);

    if (this.frameTimestamps.length < 2) {
      return { fps: 0, isReady: false };
    }

    const firstTimestamp = this.frameTimestamps[0];
    const lastTimestamp = this.frameTimestamps[this.frameTimestamps.length - 1];
    const elapsedMs = lastTimestamp - firstTimestamp;

    if (elapsedMs < 1500) {
      return { fps: 0, isReady: false };
    }

    const fps = ((this.frameTimestamps.length - 1) * 1000) / elapsedMs;
    return { fps: Number.isFinite(fps) ? fps : 0, isReady: true };
  }

  private emitStats(patch: Partial<ConnectionStats> = {}) {
    const fpsStats = this.calculateFPS();
    const timeSyncState = timeSyncManager.getState();
    this.stats = {
      ...this.stats,
      ...patch,
      fps: fpsStats.fps,
      isFpsReady: fpsStats.isReady,
      acquisitionMode: this.isLiveMode() ? 'live' : 'history',
      timeSync: {
        isActive: timeSyncState.isActive,
        adjustmentNs: timeSyncState.timeAdjustmentNs,
        pingMs: timeSyncState.pingTimeMs,
        syncCount: timeSyncState.syncCount,
      },
    };

    this.dispatchEvent(new Event(WS_EVENTS.STATS));
  }

  public connect() {
    this.emitStats({ status: 'connecting', meshAddress: undefined });

    this.channel = openStationChannel(this.url, {
      opened: () => {
        this.reconnectInterval = 100;
        console.log("NormFS: Connection established.");
        this.emitStats({
          status: 'connected',
          connectionError: undefined,
          connectedAt: Date.now(),
        });

        const socket = this.channel;
        void this.normFs.onOpen().then(setup => {
          if (socket === this.channel && socket?.open) {
            this.emitStats({ meshAddress: cloudStationAddress() ?? meshAddressFromSetup(setup) });
            this.connections.open();
          }
        }).catch(error => {
          if (socket === this.channel && socket?.open) {
            console.error("NormFS setup failed", error);
          }
        });

        if (this.isLiveMode()) {
          this.startPolling();
        }

        // Initialize time sync using StreamFS ping
        timeSyncManager.initialize((request) => {
          const clientRequest: normfs.IClientRequest = {
            ping: request
          };
          this.send(clientRequest);
        });
      },
      message: bytes => {
        try {
          const normFsResponse = normfs.ServerResponse.decode(bytes);

          // Handle ping response for time sync
          if (normFsResponse.ping) {
            timeSyncManager.processPingResponse(normFsResponse.ping);
          }

          this.normFs.processStreamFsResponse(normFsResponse);
        } catch (error) {
          console.error("NormFS: Error processing message:", error);
        } finally {
          this.emitStats({
            packetsReceived: this.stats.packetsReceived + 1,
            bytesReceived: this.stats.bytesReceived + bytes.byteLength,
          });
        }
      },
      closed: failure => {
        this.channel = null;
        this.acquisitionGeneration += 1;
        this.lastProcessedEntryId = null;
        this.liveQueuePolicy.reset();
        this.frameTimestamps = [];
        this.connections.close();
        this.normFs.onClose();

        // Stop time sync when connection closes
        timeSyncManager.stop();

        // Stop polling
        this.cancelScheduledPollingResume();
        this.stopPolling();
        syncLiveVideoStreams(this.url, []);

        this.emitStats({
          status: 'disconnected', connectedAt: null, meshAddress: undefined,
          connectionError: failure?.message,
        });
        if (failure?.retry !== false) this.reconnect();
      },
    });
  }

  private reconnect() {
    console.log(`NormFS: Reconnecting in ${this.reconnectInterval / 1000} seconds...`);
    setTimeout(() => {
      this.connect();
    }, this.reconnectInterval);
    if (cloudStationAddress()) this.reconnectInterval = Math.min(5000, Math.max(1000, this.reconnectInterval * 2));
  }

  public send(request: normfs.IClientRequest) {
    if (this.channel?.open) {
      const clientRequest = normfs.ClientRequest.create(request);
      const buffer = normfs.ClientRequest.encode(clientRequest).finish();
      this.channel.send(buffer);
    } else {
      throw ErrConnectionNotOpen;
    }
  }
}


// Use desktop preload API if available (Electron), otherwise derive from page host
// With file:// protocol, window.location.host is empty — fall back to localhost
const host = window.location.host;
const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
const endpoint = cloudStationAddress() ?? window.stationDesktop?.backendUrl ?? (host ? `${protocol}//${host}/api` : 'ws://127.0.0.1:8889/api');
const webSocketManager = new WebSocketManager(endpoint);

export default webSocketManager;
