/**
 * A USB camera's capture format, as a station's `usbvideo` driver takes it
 * and as its queues tell of it.
 *
 * The driver takes a `usbvideo.Command` off the station's commands queue
 * (`STC_USB_VIDEO_COMMAND`), copies it with its command id to `usbvideo/tx`
 * before it judges it, and then acts: it stops capturing and starts over
 * with the format asked, or not at all. It writes no answer to the command.
 * What a client can read is the copy on `usbvideo/tx`, which says the
 * command was taken off the queue and nothing of whether it was obeyed, and
 * what the camera's own queue is written afterwards.
 */

import { fourccToString } from './camera.js';
import { leaveOut, type LeftOut } from './fields.js';
import { bytesToId, longToBigint, sameBytes } from './ids.js';
import { commands, drivers, usbvideo } from './proto/proto.js';

/** Where the driver copies each command it takes, within its station. */
export const CAPTURE_COMMANDS_TAKEN_QUEUE = 'usbvideo/tx';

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

export type CaptureAsked = { mode: 'automatic' | 'none' } | { mode: 'manual'; format: CaptureFormat };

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
    setFormat: { mode: MODES[asked.mode], ...(asked.mode === 'manual' ? { format: asked.format } : {}) },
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
  /** The run of the station that took it. */
  appStartId: bigint | null;
}

/** An entry of `usbvideo/tx`; null for bytes that are none. */
export function readCaptureCommand(data: Uint8Array): CaptureCommandTaken | null {
  let envelope: usbvideo.TxEnvelope;
  try {
    envelope = usbvideo.TxEnvelope.decode(data);
  } catch {
    return null;
  }
  const set = envelope.command?.setFormat;
  const mode = !set ? null : set.mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL ? 'manual' : set.mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE ? 'none' : 'automatic';
  return {
    commandId: hexOf(envelope.commandId),
    camera: (envelope.targetCameraUniqueId || envelope.command?.targetCameraUniqueId || '').trim(),
    mode,
    format: mode === 'manual' && set?.format ? captureFormatOf(set.format) : null,
    appStartId: longToBigint(envelope.appStartId),
  };
}

/**
 * What an entry of a camera's queue is. `connected` is the camera found, with
 * every format it offers; `started` a capture begun, with the one format it
 * is in; `ended` that capture over; `disconnected` the camera's queue closed,
 * which is written when it is unplugged and when it is restarted for another
 * format alike; `session` the record frames name for their camera.
 */
export type CaptureEntryKind = 'frames' | 'connected' | 'started' | 'ended' | 'disconnected' | 'session' | 'error' | 'other';

export interface CaptureEntry {
  kind: CaptureEntryKind;
  uniqueId: string | null;
  product: string | null;
  /** The formats the entry carries: all the camera offers, or the one a capture is in, by its kind. */
  formats: CaptureFormat[];
  /** The size of the frames it carries, as they were stored. */
  frame: { width: number; height: number } | null;
  /** The session record a frame names in place of carrying the formats. */
  sessionId: bigint | null;
  /** The run of the station that wrote it. */
  appStartId: bigint | null;
  error: string;
}

const KINDS: Partial<Record<usbvideo.RxEnvelopeType, CaptureEntryKind>> = {
  [usbvideo.RxEnvelopeType.ET_FRAMES]: 'frames',
  [usbvideo.RxEnvelopeType.ET_DEVICE_CONNECTED]: 'connected',
  [usbvideo.RxEnvelopeType.ET_DEVICE_RECORDING_START]: 'started',
  [usbvideo.RxEnvelopeType.ET_DEVICE_RECORDING_END]: 'ended',
  [usbvideo.RxEnvelopeType.ET_DEVICE_DISCONNECTED]: 'disconnected',
  [usbvideo.RxEnvelopeType.ET_CAPTURE_SESSION]: 'session',
  [usbvideo.RxEnvelopeType.ET_ERROR]: 'error',
};

/** `RxEnvelope.frames` without the pictures: `linear_data` and `frames_data`. */
const NO_PICTURES: LeftOut = new Map([[10, new Map([[11, null], [12, null]])]]);

/** An entry of a camera's queue, read without its pictures; null for bytes that are none. */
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
    formats: (envelope.formats ?? []).map(captureFormatOf),
    frame: format ? { width: format.width ?? 0, height: format.height ?? 0 } : null,
    sessionId: envelope.sessionPtr && envelope.sessionPtr.length > 0 ? bytesToId(envelope.sessionPtr) : null,
    appStartId: stamp ? longToBigint(stamp.appStartId) : null,
    error: envelope.error ?? '',
  };
}
