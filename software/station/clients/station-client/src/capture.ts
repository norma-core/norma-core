/**
 * A USB camera's capture format, as a station's `usbvideo` driver takes it
 * and as its queues tell of it.
 *
 * The driver takes a `usbvideo.Command` off the station's commands queue
 * (`STC_USB_VIDEO_COMMAND`), copies it with its command id to `usbvideo/tx`,
 * and publishes device lifecycle events (connected, recording start/end,
 * disabled, disconnected) and per-command outcomes (`ET_COMMAND_SUCCESS`,
 * `ET_COMMAND_REJECTED`, `ET_COMMAND_FAILED`) to `usbvideo/rx`.
 */

import { fourccToString } from './camera.js';
import { leaveOut, type LeftOut } from './fields.js';
import { bytesToId, longToBigint, sameBytes } from './ids.js';
import { commands, drivers, usbvideo } from './proto/proto.js';

/** Where the driver copies each command it takes, within its station. */
export const CAPTURE_COMMANDS_TAKEN_QUEUE = 'usbvideo/tx';

/** Where the driver publishes camera lifecycle and command-result events, within its station. */
export const CAPTURE_EVENTS_QUEUE = 'usbvideo/rx';

/** A format a camera offers, with every field the station tells one from another by. */
export interface CaptureFormat {
  fourcc: number;
  index: number;
  width: number;
  height: number;
  framesPerSecond: number;
  guid: Uint8Array;
  frameIndex: number;
}

/** Which format a camera is to capture with: the station's own choice, one said, or none, which stops its capture. */
export type CaptureMode = 'automatic' | 'manual' | 'none';

export type CaptureAsked = { mode: 'automatic' | 'none' } | { mode: 'manual'; format: CaptureFormat; frameSkip?: number; resizeTarget?: number };

/** The station's `FPS_EPSILON`: two rates this close are one to it. */
const SAME_RATE = 0.05;

export function captureFormatOf(format: usbvideo.ICameraFormat): CaptureFormat {
  return {
    fourcc: (format.fourcc ?? 0) >>> 0,
    index: format.index ?? 0,
    width: format.width ?? 0,
    height: format.height ?? 0,
    framesPerSecond: format.framesPerSecond ?? 0,
    guid: Uint8Array.from(format.guid ?? []),
    frameIndex: format.frameIndex ?? 0,
  };
}

/** Whether two formats are one to the station (`same_camera_format` in the driver): a manual format that matches none a camera offers is never captured with. */
export function sameCaptureFormat(first: CaptureFormat, second: CaptureFormat): boolean {
  return (
    first.fourcc === second.fourcc &&
    first.index === second.index &&
    first.width === second.width &&
    first.height === second.height &&
    Math.abs(first.framesPerSecond - second.framesPerSecond) <= SAME_RATE &&
    sameBytes(first.guid, second.guid) &&
    first.frameIndex === second.frameIndex
  );
}

/** A format in words: its code, its size and its rate, as "MJPG 1280x720 30 fps". */
export function captureFormatSaid(format: CaptureFormat): string {
  const rate = Number(format.framesPerSecond.toFixed(2));
  return `${fourccToString(format.fourcc) || 'unknown'} ${format.width}x${format.height} ${rate} fps`;
}

const MODES: Record<CaptureMode, usbvideo.SetFormatMode> = {
  automatic: usbvideo.SetFormatMode.SET_FORMAT_MODE_AUTO,
  manual: usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL,
  none: usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE,
};

/** One format command for one camera, by its unique id, as the station takes it off its commands queue. */
export function captureCommandPack(cameraUniqueId: string, asked: CaptureAsked, commandId: Uint8Array): Uint8Array {
  const body = usbvideo.Command.encode({
    targetCameraUniqueId: cameraUniqueId,
    setFormat: {
      mode: MODES[asked.mode],
      ...(asked.mode === 'manual'
        ? {
            format: asked.format,
            ...(asked.frameSkip !== undefined ? { frameSkip: asked.frameSkip } : {}),
            ...(asked.resizeTarget !== undefined ? { resizeTarget: asked.resizeTarget } : {}),
          }
        : {}),
    },
  }).finish();
  const pack = commands.StationCommandsPack.encode({
    commands: [{ commandId, type: drivers.StationCommandType.STC_USB_VIDEO_COMMAND, body }],
  }).finish();
  return Uint8Array.from(pack);
}

const hexOf = (bytes: Uint8Array | null | undefined): string => [...(bytes ?? [])].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** A command as the driver copied it when it took it. */
export interface CaptureCommandTaken {
  /** The command's id, in hex. */
  commandId: string;
  /** The camera it names, by its unique id. */
  camera: string;
  /** What it asks; null for a command that sets no format. */
  mode: CaptureMode | null;
  format: CaptureFormat | null;
  /** Manual frame-skip override (0 keeps every frame); null for non-manual modes. */
  frameSkip: number | null;
  /** Manual resize-target override (0 disables resizing); null for non-manual modes. */
  resizeTarget: number | null;
  /** The run of the station that took it. */
  appStartId: bigint | null;
}

function captureCommandOf(envelope: usbvideo.ITxEnvelope): CaptureCommandTaken {
  const set = envelope.command?.setFormat;
  const mode = !set ? null : set.mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL ? 'manual' : set.mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE ? 'none' : 'automatic';
  return {
    commandId: hexOf(envelope.commandId),
    camera: (envelope.targetCameraUniqueId || envelope.command?.targetCameraUniqueId || '').trim(),
    mode,
    format: mode === 'manual' && set?.format ? captureFormatOf(set.format) : null,
    frameSkip: mode === 'manual' ? (set?.frameSkip ?? 0) : null,
    resizeTarget: mode === 'manual' ? (set?.resizeTarget ?? 0) : null,
    appStartId: longToBigint(envelope.appStartId),
  };
}

/** An entry of `usbvideo/tx`; null for bytes that are none. */
export function readCaptureCommand(data: Uint8Array): CaptureCommandTaken | null {
  let envelope: usbvideo.TxEnvelope;
  try {
    envelope = usbvideo.TxEnvelope.decode(data);
  } catch {
    return null;
  }
  return captureCommandOf(envelope);
}

/**
 * What an entry of a camera's queue or `usbvideo/rx` is. `connected` is the
 * camera found, with every format it offers; `started` a capture begun, with
 * the one format it is in; `ended` that capture over; `disabled` capture
 * stopped by `none`, with the formats offered; `disconnected` the camera
 * gone (or on a video queue, the queue closed); `session` the record frames
 * name for their camera; `command_success`, `command_rejected` and
 * `command_failed` are the driver's answers on `usbvideo/rx`.
 */
export type CaptureEntryKind =
  | 'frames'
  | 'connected'
  | 'started'
  | 'ended'
  | 'disabled'
  | 'disconnected'
  | 'session'
  | 'error'
  | 'command'
  | 'command_success'
  | 'command_rejected'
  | 'command_failed'
  | 'other';

export interface CaptureEntry {
  kind: CaptureEntryKind;
  uniqueId: string | null;
  product: string | null;
  /** The camera's full video queue ID, populated on `usbvideo/rx` events; null on video-queue frames. */
  queueId: string | null;
  /** The formats the entry carries: all the camera offers, or the one a capture is in, by its kind. */
  formats: CaptureFormat[];
  /** The size of the frames it carries, as they were stored. */
  frame: { width: number; height: number } | null;
  /** The session record a frame names in place of carrying the formats. */
  sessionId: bigint | null;
  /** The run of the station that wrote it. */
  appStartId: bigint | null;
  /** The command this `usbvideo/rx` entry answers, if any. */
  command: CaptureCommandTaken | null;
  error: string;
}

const KINDS: Partial<Record<usbvideo.RxEnvelopeType, CaptureEntryKind>> = {
  [usbvideo.RxEnvelopeType.ET_FRAMES]: 'frames',
  [usbvideo.RxEnvelopeType.ET_DEVICE_CONNECTED]: 'connected',
  [usbvideo.RxEnvelopeType.ET_DEVICE_RECORDING_START]: 'started',
  [usbvideo.RxEnvelopeType.ET_DEVICE_RECORDING_END]: 'ended',
  [usbvideo.RxEnvelopeType.ET_DEVICE_DISABLED]: 'disabled',
  [usbvideo.RxEnvelopeType.ET_DEVICE_DISCONNECTED]: 'disconnected',
  [usbvideo.RxEnvelopeType.ET_CAPTURE_SESSION]: 'session',
  [usbvideo.RxEnvelopeType.ET_ERROR]: 'error',
  [usbvideo.RxEnvelopeType.ET_COMMAND]: 'command',
  [usbvideo.RxEnvelopeType.ET_COMMAND_SUCCESS]: 'command_success',
  [usbvideo.RxEnvelopeType.ET_COMMAND_REJECTED]: 'command_rejected',
  [usbvideo.RxEnvelopeType.ET_COMMAND_FAILED]: 'command_failed',
};

/** `RxEnvelope.frames` without the pictures: `linear_data` and `frames_data`. */
const NO_PICTURES: LeftOut = new Map([[10, new Map([[11, null], [12, null]])]]);

/** An entry of a camera's queue or `usbvideo/rx`, read without its pictures; null for bytes that are none. */
export function readCaptureEntry(data: Uint8Array): CaptureEntry | null {
  let envelope: usbvideo.RxEnvelope;
  try {
    envelope = usbvideo.RxEnvelope.decode(leaveOut(data, NO_PICTURES));
  } catch {
    return null;
  }
  const format = envelope.frames?.format;
  const stamp = envelope.stamp ?? envelope.frames?.stamps?.[0];
  return {
    kind: KINDS[envelope.type] ?? 'other',
    uniqueId: envelope.camera?.uniqueId || null,
    product: envelope.camera?.product || null,
    queueId: envelope.queueId || null,
    formats: (envelope.formats ?? []).map(captureFormatOf),
    frame: format ? { width: format.width ?? 0, height: format.height ?? 0 } : null,
    sessionId: envelope.sessionPtr && envelope.sessionPtr.length > 0 ? bytesToId(envelope.sessionPtr) : null,
    appStartId: stamp ? longToBigint(stamp.appStartId) : null,
    command: envelope.command ? captureCommandOf(envelope.command) : null,
    error: envelope.error ?? '',
  };
}
