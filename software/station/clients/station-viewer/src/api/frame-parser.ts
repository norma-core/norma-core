import Long from 'long';
import { decodeConnection, type ConnectionRow } from './connections';
import { airgradient_open_air_o_1pst, arduino_nicla_sense_env, dmesg, hikmicro, ina226, yahboom_dogzilla_lite, drivers, inference, motors_mirroring, normvla, pwm_output, wifi_lamp, st3215, sysinfo, usbvideo, vesc_trampa, victron_smartsolar_mppt, arduino_nicla_sense_me } from '@/api/proto.js';
import { ErrEntryNotFound, NormFsClient, type StreamEntry } from "./normfs.js";
import { getGlobalTimeAdjustmentNs, isTimeSyncActive } from '@/api/time-sync.js';
import { decodeUsbVideoPicture } from '@/usbvideo/vp8-frames.js';
import { isVp8 } from '@/usbvideo/vp8-chain.js';
import { resolveCaptureSession } from '@/usbvideo/capture-session.js';
import {
  createLiveCameraMetadataEnvelope,
  publishLiveCameraFrame,
  publishLiveCameraPicture,
} from '@/usbvideo/live-camera-store';

export interface FrameEntry<T> {
  queueId: string;
  ptr: Uint8Array;
  data: T;
  rawData?: Uint8Array | null;
  queueType: drivers.QueueDataType;
  advancedStampNs?: Long;
}

export interface Frame {
  // Queue descriptors are already carried in the inference index; no payload reads.
  availableQueues?: inference.InferenceRx.IEntry[];
  stateId?: Uint8Array;
  st3215?: FrameEntry<st3215.IInferenceState>;
  st3215Tx?: FrameEntry<st3215.ITxEnvelope>;
  vescTrampa?: FrameEntry<vesc_trampa.IInferenceState>;
  vescTrampaRx?: FrameEntry<vesc_trampa.IRxEnvelope>;
  vescTrampaTx?: FrameEntry<vesc_trampa.ITxEnvelope>;
  pwmOutputRx?: FrameEntry<pwm_output.IRxEnvelope>;
  pwmOutputTx?: FrameEntry<pwm_output.ITxEnvelope>;
  /** One entry per lamp: each lamp has its own RX queue. */
  wifiLampRx?: FrameEntry<wifi_lamp.IRxEnvelope>[];
  wifiLampTx?: FrameEntry<wifi_lamp.ITxEnvelope>;
  usbVideoTx?: FrameEntry<usbvideo.ITxEnvelope>;
  usbVideoRx?: FrameEntry<usbvideo.IRxEnvelope>;
  videoQueues?: FrameEntry<usbvideo.IRxEnvelope>[];
  hikmicroThermal?: FrameEntry<hikmicro.IRxEnvelope>[];
  mirroring?: FrameEntry<motors_mirroring.IRxEnvelope>;
  sysinfo?: FrameEntry<sysinfo.IEnvelope>;
  connections?: FrameEntry<ConnectionRow>;
  arduinoNiclaSenseEnv?: FrameEntry<arduino_nicla_sense_env.IRxEnvelope>;
  arduinoNiclaSenseMe?: FrameEntry<arduino_nicla_sense_me.IRxEnvelope>[];
  ina226?: FrameEntry<ina226.IRxEnvelope>[];
  airgradientOpenAir?: FrameEntry<airgradient_open_air_o_1pst.IRxEnvelope>[];
  victronSmartSolar?: FrameEntry<victron_smartsolar_mppt.IRxEnvelope>[];
  dmesg?: FrameEntry<dmesg.IRxEnvelope>;
  yahboom_dogzilla_lite?: FrameEntry<yahboom_dogzilla_lite.IInferenceState>;
  normvla?: FrameEntry<normvla.IFrame>;

  // Other entries that weren't decoded (raw bytes with pointers)
  otherEntries?: { [queueId: string]: { ptr: Uint8Array; data: Uint8Array } };

  // Timestamps from InferenceRx
  localStampNs?: Long;
  monotonicStampNs?: Long;
  appStartId?: Long;

  timeAdjustment?: {
    isActive: boolean;
    adjustmentNs: Long;
    adjustmentNsNumber: number;
  };
}

// Find entry in previous frame with matching queue and pointer
type DecodedEntry = ConnectionRow | st3215.IInferenceState | st3215.ITxEnvelope | usbvideo.IRxEnvelope | usbvideo.ITxEnvelope | hikmicro.IRxEnvelope | motors_mirroring.IRxEnvelope | sysinfo.IEnvelope | arduino_nicla_sense_env.IRxEnvelope | ina226.IRxEnvelope | airgradient_open_air_o_1pst.IRxEnvelope | victron_smartsolar_mppt.IRxEnvelope | dmesg.IRxEnvelope | yahboom_dogzilla_lite.IInferenceState | normvla.IFrame | vesc_trampa.IInferenceState | vesc_trampa.IRxEnvelope | vesc_trampa.ITxEnvelope | pwm_output.IRxEnvelope | pwm_output.ITxEnvelope | wifi_lamp.IRxEnvelope | wifi_lamp.ITxEnvelope | arduino_nicla_sense_me.IRxEnvelope | null;

interface ParseFrameOptions {
  queueAllowlist?: ReadonlySet<string> | null;
  shouldReadQueue?: (queue: string) => boolean;
  retainRawData?: boolean;
  thermalDiscoveryOnly?: boolean;
  shouldPublishVideoFrames?: () => boolean;
  shouldLoadVideoFrame?: (
    queueId: string,
    previousEnvelope?: usbvideo.IRxEnvelope,
  ) => boolean;
}

function findPreviousEntry(
  previousFrame: Frame | undefined,
  queue: string,
  ptr: Uint8Array
): { decoded: DecodedEntry; rawData: Uint8Array | null } | null {
  if (!previousFrame) return null;

  const log = previousFrame.connections;
  if (log?.queueId === queue && log.ptr.length === ptr.length && log.ptr.every((b, i) => b === ptr[i])) {
    return { decoded: log.data, rawData: log.rawData ?? null };
  }

  // Check st3215
  if (previousFrame.st3215?.queueId === queue) {
    const prevPtr = previousFrame.st3215.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.st3215.data, rawData: previousFrame.st3215.rawData ?? null };
    }
  }

  // Check videoQueues
  if (previousFrame.videoQueues) {
    const match = previousFrame.videoQueues.find(v => v.queueId === queue);
    if (match) {
      const prevPtr = match.ptr;
      if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
        return { decoded: match.data, rawData: match.rawData ?? null };
      }
    }
  }

  // Check HIKMICRO thermal
  if (previousFrame.hikmicroThermal) {
    const match = previousFrame.hikmicroThermal.find(entry => entry.queueId === queue);
    if (match) {
      const prevPtr = match.ptr;
      if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
        return { decoded: match.data, rawData: match.rawData ?? null };
      }
    }
  }

  // Check vescTrampa
  if (previousFrame.vescTrampa?.queueId === queue) {
    const prevPtr = previousFrame.vescTrampa.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.vescTrampa.data, rawData: previousFrame.vescTrampa.rawData ?? null };
    }
  }

  // Check vescTrampaRx
  if (previousFrame.vescTrampaRx?.queueId === queue) {
    const prevPtr = previousFrame.vescTrampaRx.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.vescTrampaRx.data, rawData: previousFrame.vescTrampaRx.rawData ?? null };
    }
  }

  // Check vescTrampaTx
  if (previousFrame.vescTrampaTx?.queueId === queue) {
    const prevPtr = previousFrame.vescTrampaTx.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.vescTrampaTx.data, rawData: previousFrame.vescTrampaTx.rawData ?? null };
    }
  }

  // Check pwmOutputRx
  if (previousFrame.pwmOutputRx?.queueId === queue) {
    const prevPtr = previousFrame.pwmOutputRx.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.pwmOutputRx.data, rawData: previousFrame.pwmOutputRx.rawData ?? null };
    }
  }

  // Check pwmOutputTx
  if (previousFrame.pwmOutputTx?.queueId === queue) {
    const prevPtr = previousFrame.pwmOutputTx.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.pwmOutputTx.data, rawData: previousFrame.pwmOutputTx.rawData ?? null };
    }
  }
  // Check wifiLampRx
  if (previousFrame.wifiLampRx) {
    const match = previousFrame.wifiLampRx.find(entry => entry.queueId === queue);
    if (match) {
      const prevPtr = match.ptr;
      if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
        return { decoded: match.data, rawData: match.rawData ?? null };
      }
    }
  }
  // Check wifiLampTx
  if (previousFrame.wifiLampTx?.queueId === queue) {
    const prevPtr = previousFrame.wifiLampTx.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.wifiLampTx.data, rawData: previousFrame.wifiLampTx.rawData ?? null };
    }
  }

  // Check usbVideoTx
  if (previousFrame.usbVideoTx?.queueId === queue) {
    const prevPtr = previousFrame.usbVideoTx.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.usbVideoTx.data, rawData: previousFrame.usbVideoTx.rawData ?? null };
    }
  }

  // Check usbVideoRx
  if (previousFrame.usbVideoRx?.queueId === queue) {
    const prevPtr = previousFrame.usbVideoRx.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.usbVideoRx.data, rawData: previousFrame.usbVideoRx.rawData ?? null };
    }
  }

  // Check mirroring
  if (previousFrame.mirroring?.queueId === queue) {
    const prevPtr = previousFrame.mirroring.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.mirroring.data, rawData: previousFrame.mirroring.rawData ?? null };
    }
  }

  // Check sysinfo
  if (previousFrame.sysinfo?.queueId === queue) {
    const prevPtr = previousFrame.sysinfo.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.sysinfo.data, rawData: previousFrame.sysinfo.rawData ?? null };
    }
  }

  // Check Arduino Nicla Sense Env
  if (previousFrame.arduinoNiclaSenseEnv?.queueId === queue) {
    const prevPtr = previousFrame.arduinoNiclaSenseEnv.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.arduinoNiclaSenseEnv.data, rawData: previousFrame.arduinoNiclaSenseEnv.rawData ?? null };
    }
  }

  // Check Arduino Nicla Sense ME
  if (previousFrame.arduinoNiclaSenseMe) {
    const match = previousFrame.arduinoNiclaSenseMe.find(entry => entry.queueId === queue);
    if (match) {
      const prevPtr = match.ptr;
      if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
        return { decoded: match.data, rawData: match.rawData ?? null };
      }
    }
  }

  // Check INA226
  if (previousFrame.ina226) {
    const match = previousFrame.ina226.find(entry => entry.queueId === queue);
    if (match) {
      const prevPtr = match.ptr;
      if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
        return { decoded: match.data, rawData: match.rawData ?? null };
      }
    }
  }

  // Check AirGradient Open Air O-1PST
  if (previousFrame.airgradientOpenAir) {
    const match = previousFrame.airgradientOpenAir.find(entry => entry.queueId === queue);
    if (match) {
      const prevPtr = match.ptr;
      if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
        return { decoded: match.data, rawData: match.rawData ?? null };
      }
    }
  }

  // Check Victron SmartSolar MPPT
  if (previousFrame.victronSmartSolar) {
    const match = previousFrame.victronSmartSolar.find(entry => entry.queueId === queue);
    if (match) {
      const prevPtr = match.ptr;
      if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
        return { decoded: match.data, rawData: match.rawData ?? null };
      }
    }
  }

  // Check dmesg
  if (previousFrame.dmesg?.queueId === queue) {
    const prevPtr = previousFrame.dmesg.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.dmesg.data, rawData: previousFrame.dmesg.rawData ?? null };
    }
  }

  // Check yahboom_dogzilla_lite
  if (previousFrame.yahboom_dogzilla_lite?.queueId === queue) {
    const prevPtr = previousFrame.yahboom_dogzilla_lite.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.yahboom_dogzilla_lite.data, rawData: previousFrame.yahboom_dogzilla_lite.rawData ?? null };
    }
  }

  // Check normvla
  if (previousFrame.normvla?.queueId === queue) {
    const prevPtr = previousFrame.normvla.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.normvla.data, rawData: previousFrame.normvla.rawData ?? null };
    }
  }

  // Check st3215Tx
  if (previousFrame.st3215Tx?.queueId === queue) {
    const prevPtr = previousFrame.st3215Tx.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: previousFrame.st3215Tx.data, rawData: previousFrame.st3215Tx.rawData ?? null };
    }
  }

  // Check otherEntries
  if (previousFrame.otherEntries?.[queue]) {
    const prevEntry = previousFrame.otherEntries[queue];
    const prevPtr = prevEntry.ptr;
    if (prevPtr.length === ptr.length && prevPtr.every((b, i) => b === ptr[i])) {
      return { decoded: null, rawData: prevEntry.data };
    }
  }

  return null;
}

function videoAdvancedStampNs(
  previousFrame: Frame | undefined,
  queue: string,
  ptr: Uint8Array,
  readEnvelope: usbvideo.IRxEnvelope | undefined,
  snapshotStampNs: Long | undefined,
): Long | undefined {
  if (readEnvelope) {
    const stamp = readEnvelope.stamp?.monotonicStampNs;
    return stamp ? Long.fromValue(stamp) : snapshotStampNs;
  }
  const previous = previousFrame?.videoQueues?.find((entry) => entry.queueId === queue);
  if (previous && previous.ptr.length === ptr.length && previous.ptr.every((b, i) => b === ptr[i])) {
    const stamp = previous.data.stamp?.monotonicStampNs;
    return previous.advancedStampNs ?? (stamp ? Long.fromValue(stamp) : undefined);
  }
  return snapshotStampNs;
}

export async function parseFrame(
  inferenceRx: inference.IInferenceRx,
  entryIdBytes: Uint8Array,
  normFs: NormFsClient,
  previousFrame?: Frame,
  options: ParseFrameOptions = {},
): Promise<Frame> {
  const retainRawData = options.retainRawData ?? true;
  const frame: Frame = {
    stateId: new Uint8Array(Array.from(entryIdBytes)),
    availableQueues: inferenceRx.entries ?? [],
    videoQueues: [],
    hikmicroThermal: [],
    arduinoNiclaSenseMe: [],
    ina226: [],
    airgradientOpenAir: [],
    victronSmartSolar: [],
    wifiLampRx: [],
    otherEntries: retainRawData ? {} : undefined
  };

  // Add timestamps from InferenceRx
  if (inferenceRx.localStampNs) {
    frame.localStampNs = Long.fromValue(inferenceRx.localStampNs);
  }
  if (inferenceRx.monotonicStampNs) {
    frame.monotonicStampNs = Long.fromValue(inferenceRx.monotonicStampNs);
  }
  if (inferenceRx.appStartId) {
    frame.appStartId = Long.fromValue(inferenceRx.appStartId);
  }

  // Add time adjustment information
  const timeSyncActive = isTimeSyncActive();
  const adjustmentNsNumber = getGlobalTimeAdjustmentNs();

  frame.timeAdjustment = {
    isActive: timeSyncActive,
    adjustmentNs: Long.fromNumber(adjustmentNsNumber),
    adjustmentNsNumber: adjustmentNsNumber,
  };

  // Read entries: reuse unchanged, fetch only changed ones in parallel
  if (inferenceRx.entries && inferenceRx.entries.length > 0) {
    const entryPromises = inferenceRx.entries.map((entry) => {
      if (!entry.queue || !entry.ptr) {
        console.warn("Entry missing queue or ptr:", entry);
        return Promise.resolve(null);
      }

      // Live connections already follow the event log independently. Only
      // History should fetch the exact event referenced by this snapshot.
      if (entry.type === drivers.QueueDataType.QDT_NORMFS_CONNECTIONS && !retainRawData) {
        return Promise.resolve(null);
      }

      if (options.queueAllowlist && !options.queueAllowlist.has(entry.queue)) {
        return Promise.resolve(null);
      }
      // Throttle before I/O and preserve the old pointer with cached data, so a
      // skipped sample cannot be mistaken for an already downloaded new sample.
      if (options.shouldReadQueue && !options.shouldReadQueue(entry.queue)) {
        const cached = [previousFrame?.vescTrampa,
          ...(previousFrame?.victronSmartSolar ?? []),
          ...(previousFrame?.arduinoNiclaSenseMe ?? [])].find(e => e?.queueId === entry.queue);
        if (cached) return Promise.resolve({ queue: entry.queue, type: entry.type,
          ptr: cached.ptr, decoded: cached.data, rawData: null, id: null,
          reused: true, isNormvla: false });
        return Promise.resolve(null);
      }

      // Live thermal viewers own their reads; a slow camera must not stall
      // unrelated sensors. History still follows the exact recorded pointer.
      if (options.thermalDiscoveryOnly && entry.type === drivers.QueueDataType.QDT_HIKMICRO_THERMAL) {
        return Promise.resolve({ queue: entry.queue, type: entry.type, ptr: entry.ptr,
          decoded: {}, rawData: null, id: null, reused: true, isNormvla: false });
      }

      // Check if we can reuse from previous frame
      const previousEntry = findPreviousEntry(previousFrame, entry.queue, entry.ptr);
      if (previousEntry) {
        // Reuse - return immediately without fetch
        return Promise.resolve({
          queue: entry.queue,
          type: entry.type,
          ptr: entry.ptr,
          decoded: previousEntry.decoded,
          rawData: previousEntry.rawData,
          id: null,
          reused: true,
          isNormvla: entry.queue?.endsWith('/inference/normvla') ?? false
        });
      }

      const previousVideoEntry = entry.type === drivers.QueueDataType.QDT_USB_VIDEO_FRAMES
        ? previousFrame?.videoQueues?.find((videoEntry) => videoEntry.queueId === entry.queue)
        : undefined;
      if (
        previousVideoEntry
        && options.shouldLoadVideoFrame
        && !options.shouldLoadVideoFrame(entry.queue, previousVideoEntry.data)
      ) {
        // Keep the camera in the known source list while avoiding the
        // StreamFS read and video-envelope decode for an unobserved camera.
        return Promise.resolve({
          queue: entry.queue,
          type: entry.type,
          ptr: entry.ptr,
          decoded: previousVideoEntry.data,
          rawData: null,
          id: null,
          reused: true,
          isNormvla: false,
        });
      }

      // Pointer changed, fetch from StreamFS
      return (async () => {
        try {
          let streamEntry: StreamEntry;
          let resolvedPtr = entry.ptr;
          try {
            streamEntry = await normFs.readSingleEntry(entry.queue!, entry.ptr!);
          } catch (error) {
            // A live snapshot can outlast a thermal entry's retention window.
            // Recover once from the tail, keeping history reads exact and
            // allowing connection/server errors to follow normal handling.
            if (error !== ErrEntryNotFound || entry.type !== drivers.QueueDataType.QDT_HIKMICRO_THERMAL || !options.shouldPublishVideoFrames?.()) throw error;
            streamEntry = await normFs.readLastEntry(entry.queue!);
            resolvedPtr = streamEntry.id;
          }

          // Decode based on queue data type
          let decoded = null;

          switch (entry.type) {
            case drivers.QueueDataType.QDT_NORMFS_CONNECTIONS:
              try {
                decoded = decodeConnection(streamEntry);
              } catch {
                // Preserve an unreadable event as raw data, like other History queues.
              }
              break;
            case drivers.QueueDataType.QDT_ST3215_INFERENCE:
              try {
                decoded = st3215.InferenceState.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode st3215.InferenceState:", error);
              }
              break;
            case drivers.QueueDataType.QDT_USB_VIDEO_FRAMES:
              try {
                decoded = await resolveCaptureSession(normFs, entry.queue!, usbvideo.RxEnvelope.decode(streamEntry.data));
              } catch (error) {
                console.error("Failed to decode usbvideo.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_USB_VIDEO_TX:
              try {
                decoded = usbvideo.TxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode usbvideo.TxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_USB_VIDEO_RX:
              try {
                decoded = usbvideo.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode usbvideo.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_HIKMICRO_THERMAL:
              try {
                decoded = hikmicro.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode hikmicro.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_MOTOR_MIRRORING_RX:
              try {
                decoded = motors_mirroring.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode motors_mirroring.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_SYSTEM:
              try {
                decoded = sysinfo.Envelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode sysinfo.Envelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_ARDUINO_NICLA_SENSE_ENV_RX:
              try {
                decoded = arduino_nicla_sense_env.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode arduino_nicla_sense_env.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_ARDUINO_NICLA_SENSE_ME_RX:
              try {
                decoded = arduino_nicla_sense_me.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode arduino_nicla_sense_me.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_INA226_RX:
              try {
                decoded = ina226.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode ina226.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_AIRGRADIENT_OPEN_AIR_O_1PST_RX:
              try {
                decoded = airgradient_open_air_o_1pst.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode airgradient_open_air_o_1pst.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_VICTRON_SMARTSOLAR_MPPT_RX:
              try {
                decoded = victron_smartsolar_mppt.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode victron_smartsolar_mppt.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_DMESG_RX:
              try {
                decoded = dmesg.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode dmesg.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE:
              try {
                decoded = yahboom_dogzilla_lite.InferenceState.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode yahboom_dogzilla_lite.InferenceState:", error);
              }
              break;
            case drivers.QueueDataType.QDT_ST3215_SERIAL_TX:
              try {
                decoded = st3215.TxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode st3215.TxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_VESC_TRAMPA_SERIAL_RX:
              try {
                decoded = vesc_trampa.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode vesc_trampa.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_VESC_TRAMPA_INFERENCE:
              try {
                decoded = vesc_trampa.InferenceState.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode vesc_trampa.InferenceState:", error);
              }
              break;
            case drivers.QueueDataType.QDT_VESC_TRAMPA_SERIAL_TX:
              try {
                decoded = vesc_trampa.TxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode vesc_trampa.TxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_PWM_OUTPUT_RX:
              try {
                decoded = pwm_output.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode pwm_output.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_PWM_OUTPUT_TX:
              try {
                decoded = pwm_output.TxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode pwm_output.TxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_WIFI_LAMP_RX:
              try {
                decoded = wifi_lamp.RxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode wifi_lamp.RxEnvelope:", error);
              }
              break;
            case drivers.QueueDataType.QDT_WIFI_LAMP_TX:
              try {
                decoded = wifi_lamp.TxEnvelope.decode(streamEntry.data);
              } catch (error) {
                console.error("Failed to decode wifi_lamp.TxEnvelope:", error);
              }
              break;
            default:
              if (entry.queue?.endsWith('/inference/normvla')) {
                try {
                  decoded = normvla.Frame.decode(streamEntry.data);
                } catch (error) {
                  console.error("Failed to decode normvla.Frame:", error);
                }
              }
              break;
          }

          return {
            queue: entry.queue,
            type: entry.type,
            ptr: resolvedPtr,
            decoded,
            rawData: streamEntry.data,
            id: streamEntry.id,
            reused: false,
            isNormvla: entry.queue?.endsWith('/inference/normvla') ?? false
          };
        } catch (error) {
          console.error(`Failed to read entry from queue ${entry.queue}:`, error);
          // Keep a live thermal surface mounted through a temporary queue-read
          // failure, including native fullscreen and its last image. Retain the
          // OLD pointer/data identity so the view can mark it stale and the next
          // observation will retry the failed pointer. History stays exact.
          if (entry.type === drivers.QueueDataType.QDT_HIKMICRO_THERMAL && options.shouldPublishVideoFrames?.()) {
            const previous = previousFrame?.hikmicroThermal?.find(camera => camera.queueId === entry.queue);
            if (previous) {
              return {
                queue: entry.queue,
                type: entry.type,
                ptr: previous.ptr,
                decoded: previous.data,
                rawData: previous.rawData ?? null,
                id: null,
                reused: true,
                isNormvla: false,
              };
            }
          }
          return null;
        }
      })();
    });

    const results = await Promise.all(entryPromises);

    // Build Frame from results
    for (const result of results) {
      if (!result || !result.queue || !result.ptr) continue;

      if (result.decoded) {
        switch (result.type) {
          case drivers.QueueDataType.QDT_NORMFS_CONNECTIONS:
            frame.connections = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as ConnectionRow,
              rawData: result.rawData,
              queueType: result.type,
            };
            break;
          case drivers.QueueDataType.QDT_ST3215_INFERENCE:
            frame.st3215 = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as st3215.IInferenceState,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_USB_VIDEO_FRAMES: {
            const publishCurrentVideoFrame = options.shouldPublishVideoFrames?.() ?? false;
            if (publishCurrentVideoFrame) {
              const { queue, id } = result;
              const envelope = result.decoded as usbvideo.IRxEnvelope;
              if (isVp8(envelope) && id) {
                // Decoded off the snapshot, so a slow decode holds back no other device.
                publishLiveCameraPicture(queue, envelope, () => decodeUsbVideoPicture(normFs, queue, id, envelope));
              } else {
                publishLiveCameraFrame(queue, envelope);
              }
            }
            frame.videoQueues!.push({
              queueId: result.queue,
              ptr: result.ptr,
              advancedStampNs: videoAdvancedStampNs(
                previousFrame,
                result.queue,
                result.ptr,
                result.reused ? undefined : result.decoded as usbvideo.IRxEnvelope,
                frame.monotonicStampNs,
              ),
              data: publishCurrentVideoFrame
                ? createLiveCameraMetadataEnvelope(result.decoded as usbvideo.IRxEnvelope)
                : result.decoded as usbvideo.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            });
            break;
          }
          case drivers.QueueDataType.QDT_HIKMICRO_THERMAL:
            frame.hikmicroThermal!.push({
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as hikmicro.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            });
            break;
          case drivers.QueueDataType.QDT_MOTOR_MIRRORING_RX:
            frame.mirroring = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as motors_mirroring.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_SYSTEM:
            frame.sysinfo = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as sysinfo.IEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_ARDUINO_NICLA_SENSE_ENV_RX:
            frame.arduinoNiclaSenseEnv = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as arduino_nicla_sense_env.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_ARDUINO_NICLA_SENSE_ME_RX:
            frame.arduinoNiclaSenseMe!.push({
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as arduino_nicla_sense_me.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            });
            break;
          case drivers.QueueDataType.QDT_INA226_RX:
            frame.ina226!.push({
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as ina226.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            });
            break;
          case drivers.QueueDataType.QDT_AIRGRADIENT_OPEN_AIR_O_1PST_RX:
            frame.airgradientOpenAir!.push({
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as airgradient_open_air_o_1pst.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            });
            break;
          case drivers.QueueDataType.QDT_VICTRON_SMARTSOLAR_MPPT_RX:
            frame.victronSmartSolar!.push({
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as victron_smartsolar_mppt.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            });
            break;
          case drivers.QueueDataType.QDT_DMESG_RX:
            frame.dmesg = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as dmesg.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE:
            frame.yahboom_dogzilla_lite = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as yahboom_dogzilla_lite.IInferenceState,
              rawData: result.rawData ?? null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_ST3215_SERIAL_TX:
            frame.st3215Tx = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as st3215.ITxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_VESC_TRAMPA_SERIAL_RX:
            frame.vescTrampaRx = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as vesc_trampa.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_VESC_TRAMPA_INFERENCE:
            frame.vescTrampa = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as vesc_trampa.IInferenceState,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_VESC_TRAMPA_SERIAL_TX:
            frame.vescTrampaTx = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as vesc_trampa.ITxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_PWM_OUTPUT_RX:
            frame.pwmOutputRx = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as pwm_output.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_PWM_OUTPUT_TX:
            frame.pwmOutputTx = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as pwm_output.ITxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_WIFI_LAMP_RX:
            frame.wifiLampRx!.push({
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as wifi_lamp.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            });
            break;
          case drivers.QueueDataType.QDT_WIFI_LAMP_TX:
            frame.wifiLampTx = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as wifi_lamp.ITxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_USB_VIDEO_TX:
            frame.usbVideoTx = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as usbvideo.ITxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
          case drivers.QueueDataType.QDT_USB_VIDEO_RX:
            frame.usbVideoRx = {
              queueId: result.queue,
              ptr: result.ptr,
              data: result.decoded as usbvideo.IRxEnvelope,
              rawData: retainRawData ? result.rawData ?? null : null,
              queueType: result.type
            };
            break;
        }
        if (result.isNormvla && result.decoded) {
          frame.normvla = {
            queueId: result.queue,
            ptr: result.ptr,
            data: result.decoded as normvla.IFrame,
            rawData: retainRawData ? result.rawData ?? null : null,
            queueType: result.type ?? drivers.QueueDataType.QDT_SYSTEM
          };
        }
      } else if (retainRawData && result.rawData) {
        // Store unknown entries as raw bytes with pointers
        frame.otherEntries![result.queue] = {
          ptr: result.ptr,
          data: result.rawData
        };
      }
    }
  }

  return frame;
}
