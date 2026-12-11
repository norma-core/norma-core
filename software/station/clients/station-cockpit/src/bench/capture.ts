/**
 * A USB camera's capture format, read and set through the station's
 * `usbvideo/rx` control queue.
 *
 * The station's `usbvideo` driver takes each `STC_USB_VIDEO_COMMAND` off the
 * `commands` queue, copies it to `usbvideo/tx`, and publishes camera lifecycle
 * events (`connected`, `started`, `ended`, `disabled`, `disconnected`) and
 * per-command answers (`command_success`, `command_rejected`, `command_failed`,
 * keyed by `command_id`) to `usbvideo/rx`.
 *
 * Stations without a `usbvideo/rx` queue do not support live USB camera format
 * control: their cameras are listed for reading only and `setCapture` refuses
 * before sending anything.
 *
 * Nothing here knows a console, a site or an agent: it is given the station's
 * latest facts, the person's leave, a way to enqueue one command pack and
 * ways to read what a queue was written.
 */

import {
  CAPTURE_EVENTS_QUEUE,
  captureCommandPack,
  captureFormatSaid,
  readCaptureEntry,
  sameCaptureFormat,
  type CaptureEntry,
  type CaptureFormat,
  type CaptureMode,
} from '@normacore/station-client';
import { streamOf, type StationFacts } from './facts.ts';
import type { QueueEntry } from './lamp.ts';

export interface CaptureTiming {
  /** How long to wait between reads of `usbvideo/rx` for the driver's answer. */
  pollMs: number;
  /** How long to wait for the driver's answer on `usbvideo/rx`, in milliseconds. */
  replyMs: number;
}

const TIMING: CaptureTiming = { pollMs: 200, replyMs: 12_000 };

/** How many of the newest entries of `usbvideo/rx` are read to reconstruct camera state. */
export const EVENTS_READ = 256;

/** The station as format listing and commands need it. */
export interface CaptureStation {
  facts(): StationFacts;
  /** True while the station is connected and its readings have arrived recently. */
  live(): boolean;
  /** Whether a person currently allows an agent to command the site's station. */
  allowed(): boolean;
  enqueue(queueId: string, packets: readonly Uint8Array[]): Promise<Uint8Array[]>;
  /** Every entry a queue was written after the entry `after`, oldest first; with `after` null, its newest entry alone. */
  entriesAfter(queueId: string, after: bigint | null): Promise<QueueEntry[]>;
  /** The newest `most` entries of a queue, oldest first. */
  tail(queueId: string, most: number): Promise<QueueEntry[]>;
  entry(queueId: string, id: bigint): Promise<QueueEntry>;
}

/** A format a camera offers, by the name a call asks for it by. */
export interface OfferedFormat {
  name: string;
  format: CaptureFormat;
}

/**
 * What a camera is doing now: `capturing` where it is recording frames;
 * `starting` where the station found it or started a session without a frame
 * recorded yet; `stopped` where it is disabled, awaiting another format, or
 * its capture ended; `unread` where its queue could not be read.
 */
export type CaptureState = 'capturing' | 'starting' | 'stopped' | 'unread';

export type CommandOutcome = 'success' | 'rejected' | 'failed';

export interface LastFormatCommand {
  mode: CaptureMode;
  format: string | null;
  frameSkip: number | null;
  resizeTarget: number | null;
  outcome: CommandOutcome;
  error: string | null;
}

/** A camera whose frames the station records, or a USB camera reported on `usbvideo/rx`. */
export interface CameraCapture {
  queue: string;
  /** Whether the station's latest frame has the camera's video queue. */
  recorded: boolean;
  /** Whether the station has `usbvideo/rx` and this camera belongs to its `usbvideo` driver. */
  commandable: boolean;
  /** Whether `usbvideo/rx` reports the camera as currently connected (including disabled). */
  connected: boolean;
  /** What a command names the camera by; null until an entry that says it has been read. */
  uniqueId: string | null;
  product: string | null;
  offered: OfferedFormat[];
  state: CaptureState;
  /** The exact format the driver is capturing with, as reported on `usbvideo/rx`; null when not capturing or unknown. */
  activeFormat: CaptureFormat | null;
  /** The size of the frames it records now, as stored (or from `activeFormat`). */
  frame: { width: number; height: number } | null;
  /** The newest answered format command for this camera in the station's present run. */
  asked: LastFormatCommand | null;
  /** Whether `usbvideo/rx` explicitly reports the camera as disabled (`set_format none`). */
  disabled: boolean;
  /** Why it could not be read, in words. */
  problem: string | null;
}

const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const hexOf = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** Whether a queue is one the `usbvideo` driver names for a camera: `usbvideo/<hash of its unique id>`. */
export function isUsbCameraQueue(queueId: string): boolean {
  return /(?:^|\/)usbvideo\/[0-9a-f]{32}$/.test(queueId);
}

/** Whether a queue is one the Raspberry Pi `ov5647` driver names for its CSI camera: `video/ov5647`. */
export function isOv5647Queue(queueId: string): boolean {
  return /(?:^|\/)video\/ov5647(?:\/.*)?$/.test(queueId);
}

/** A queue of the camera's station, beside `usbvideo/*` or `video/*`: e.g. `commands` or `usbvideo/rx`. */
export function besideCamera(queue: string, name: string): string {
  for (const marker of ['usbvideo/', 'video/']) {
    const at = queue.lastIndexOf(marker);
    if (at >= 0) {
      return `${at === 0 ? '' : queue.slice(0, at)}${name}`;
    }
  }
  return name;
}

/** The formats a camera offers, each once, by name: two that read alike are told apart by their place among those that do ("… #2"). */
export function offeredOf(formats: readonly CaptureFormat[]): OfferedFormat[] {
  const offered: OfferedFormat[] = [];
  const seen = new Map<string, number>();
  for (const format of formats) {
    if (offered.some((one) => sameCaptureFormat(one.format, format) && one.format.framesPerSecond === format.framesPerSecond)) {
      continue;
    }
    const base = captureFormatSaid(format);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    offered.push({ name: count === 1 ? base : `${base} #${count}`, format });
  }
  return offered;
}

/** The name a camera offers a format by; the format in words where it offers none like it. */
export function formatNamed(offered: readonly OfferedFormat[], format: CaptureFormat): string {
  return offered.find((one) => sameCaptureFormat(one.format, format))?.name ?? captureFormatSaid(format);
}

/** VP8 stores an odd edge one short. */
const stored = (edge: number): number => edge - (edge % 2);

/** The formats a camera offers that give frames of a size. */
export function formatsOfSize(offered: readonly OfferedFormat[], frame: { width: number; height: number }): OfferedFormat[] {
  return offered.filter((one) => stored(one.format.width) === stored(frame.width) && stored(one.format.height) === stored(frame.height));
}

/** Finds the station's `usbvideo/rx` queue id from its latest facts or beside a known camera queue. */
export function findCaptureEventsQueue(facts: StationFacts, cameraQueues: readonly string[] = []): string | null {
  const indexed = facts.queues.find((queue) => queue.type === 'QDT_USB_VIDEO_RX' || queue.id === CAPTURE_EVENTS_QUEUE || queue.id.endsWith(`/${CAPTURE_EVENTS_QUEUE}`));
  if (indexed) {
    return indexed.id;
  }
  const known = (queue: string): boolean => isUsbCameraQueue(queue) || isOv5647Queue(queue);
  const camera = cameraQueues.find(known) ?? facts.cameras.map((one) => one.id).find(known);
  return camera ? besideCamera(camera, CAPTURE_EVENTS_QUEUE) : null;
}

/** Reads the newest entries of `usbvideo/rx`; null where the station has no such queue. */
export async function readCaptureEvents(station: Pick<CaptureStation, 'tail'>, rxQueue: string): Promise<CaptureEntry[] | null> {
  try {
    const entries = await station.tail(rxQueue, EVENTS_READ);
    return entries.map((entry) => readCaptureEntry(entry.data)).filter((one): one is CaptureEntry => one !== null);
  } catch {
    return null;
  }
}

interface RxCameraState {
  uniqueId: string;
  queue: string | null;
  product: string | null;
  offered: OfferedFormat[];
  connected: boolean;
  disabled: boolean;
  state: CaptureState;
  activeFormat: CaptureFormat | null;
  asked: LastFormatCommand | null;
}

/** Folds chronological `usbvideo/rx` events of the station's current run into per-camera state. */
export function foldCaptureEvents(events: readonly CaptureEntry[], run: string | null): Map<string, RxCameraState> {
  const byId = new Map<string, RxCameraState>();
  const ensure = (uniqueId: string): RxCameraState => {
    let current = byId.get(uniqueId);
    if (!current) {
      current = { uniqueId, queue: null, product: null, offered: [], connected: true, disabled: false, state: 'starting', activeFormat: null, asked: null };
      byId.set(uniqueId, current);
    }
    return current;
  };
  for (const event of events) {
    if (run !== null && event.appStartId !== null && String(event.appStartId) !== run) {
      continue;
    }
    const uniqueId = event.uniqueId ?? event.command?.camera ?? null;
    if (!uniqueId) {
      continue;
    }
    // Only device presence events (or a command_success carrying a real camera)
    // may create an entry; rejections/failures/disconnects must never conjure
    // a phantom camera from an unknown target ID.
    const mayCreate =
      event.kind === 'connected' ||
      event.kind === 'started' ||
      event.kind === 'disabled' ||
      (event.kind === 'command_success' && event.uniqueId !== null);
    const cam = mayCreate ? ensure(uniqueId) : byId.get(uniqueId);
    if (!cam) {
      continue;
    }
    if (event.queueId) {
      cam.queue = event.queueId;
    }
    if (event.product) {
      cam.product = event.product;
    }
    switch (event.kind) {
      case 'connected':
        cam.connected = true;
        cam.disabled = false;
        cam.state = 'starting';
        cam.activeFormat = null;
        if (event.formats.length > 0) {
          cam.offered = offeredOf(event.formats);
        }
        break;
      case 'started':
        cam.connected = true;
        cam.disabled = false;
        cam.state = 'starting';
        cam.activeFormat = event.formats[0] ?? null;
        break;
      case 'ended':
        cam.state = 'stopped';
        cam.activeFormat = null;
        break;
      case 'disabled':
        cam.connected = true;
        cam.disabled = true;
        cam.state = 'stopped';
        cam.activeFormat = null;
        if (event.formats.length > 0) {
          cam.offered = offeredOf(event.formats);
        }
        break;
      case 'disconnected':
        cam.connected = false;
        cam.disabled = false;
        cam.state = 'stopped';
        cam.activeFormat = null;
        if (event.formats.length > 0) {
          cam.offered = offeredOf(event.formats);
        }
        break;
      case 'command_success': {
        const mode = event.command?.mode;
        if (mode) {
          cam.asked = {
            mode,
            format: event.command?.format ? formatNamed(cam.offered, event.command.format) : null,
            frameSkip: event.command?.frameSkip ?? null,
            resizeTarget: event.command?.resizeTarget ?? null,
            outcome: 'success',
            error: null,
          };
        }
        if (mode === 'none') {
          cam.connected = true;
          cam.disabled = true;
          cam.state = 'stopped';
          cam.activeFormat = null;
        } else if (event.formats[0]) {
          cam.connected = true;
          cam.disabled = false;
          cam.state = 'capturing';
          cam.activeFormat = event.formats[0];
        }
        break;
      }
      case 'command_rejected':
      case 'command_failed': {
        const mode = event.command?.mode;
        if (event.formats.length > 0) {
          cam.offered = offeredOf(event.formats);
        }
        if (mode) {
          cam.asked = {
            mode,
            format: event.command?.format ? formatNamed(cam.offered, event.command.format) : null,
            frameSkip: event.command?.frameSkip ?? null,
            resizeTarget: event.command?.resizeTarget ?? null,
            outcome: event.kind === 'command_rejected' ? 'rejected' : 'failed',
            error: event.error || null,
          };
        }
        break;
      }
      default:
        break;
    }
  }
  return byId;
}

const VIDEO_STATES: Record<CaptureEntry['kind'], CaptureState> = {
  frames: 'capturing',
  connected: 'starting',
  started: 'starting',
  session: 'starting',
  ended: 'stopped',
  disabled: 'stopped',
  disconnected: 'stopped',
  error: 'stopped',
  command: 'unread',
  command_success: 'unread',
  command_rejected: 'unread',
  command_failed: 'unread',
  other: 'unread',
};

/** Reads the newest entry of one video queue (plus its session record if the frame omits formats). */
async function readVideoHead(
  station: Pick<CaptureStation, 'entriesAfter' | 'entry'>,
  queue: string,
): Promise<{ entry: CaptureEntry | null; problem: string | null }> {
  try {
    const newest = (await station.entriesAfter(queue, null)).at(-1);
    if (!newest) {
      return { entry: null, problem: 'the station has recorded nothing of it' };
    }
    let entry = readCaptureEntry(newest.data);
    if (entry?.kind === 'frames' && entry.formats.length === 0 && entry.sessionId !== null) {
      const session = await station.entry(queue, entry.sessionId).then(
        (record) => readCaptureEntry(record.data),
        () => null,
      );
      entry = { ...entry, uniqueId: entry.uniqueId ?? session?.uniqueId ?? null, product: entry.product ?? session?.product ?? null, formats: session?.formats ?? [] };
    }
    if (!entry) {
      return { entry: null, problem: 'the newest entry of its queue is none this console reads' };
    }
    return { entry, problem: null };
  } catch (error) {
    return { entry: null, problem: `its queue could not be read: ${said(error)}` };
  }
}

/**
 * Reads every video camera of a station, combining `usbvideo/rx` (when present)
 * with the live video queues in the station's latest frame.
 *
 * When `usbvideo/rx` exists, disabled USB cameras are discovered directly from
 * it even if they were disabled before this console connected. When `usbvideo/rx`
 * does not exist, USB cameras are still listed for reading but marked
 * `commandable: false`.
 */
export async function readStationCaptures(station: Pick<CaptureStation, 'facts' | 'entriesAfter' | 'tail' | 'entry'>): Promise<{ rxQueue: string | null; hasControl: boolean; cameras: CameraCapture[] }> {
  const facts = station.facts();
  const recordedQueues = facts.cameras.filter((camera) => streamOf(camera) === 'video').map((camera) => camera.id);
  const rxQueue = findCaptureEventsQueue(facts, recordedQueues);
  const events = rxQueue === null ? null : await readCaptureEvents(station, rxQueue);
  const hasControl = events !== null;
  const rxById = events === null ? new Map<string, RxCameraState>() : foldCaptureEvents(events, facts.run);
  const rxByQueue = new Map<string, RxCameraState>();
  for (const cam of rxById.values()) {
    if (cam.queue) {
      rxByQueue.set(cam.queue, cam);
    }
  }

  const seenQueues = new Set<string>();
  const captures: CameraCapture[] = [];

  // 1. Every live video camera in the station's latest frame.
  const heads = await Promise.all(recordedQueues.map((queue) => readVideoHead(station, queue)));
  for (let index = 0; index < recordedQueues.length; index += 1) {
    const queue = recordedQueues[index]!;
    const { entry, problem } = heads[index]!;
    seenQueues.add(queue);
    const usb = isUsbCameraQueue(queue);
    const rx = rxByQueue.get(queue) ?? null;
    const uniqueId = rx?.uniqueId ?? entry?.uniqueId ?? null;
    const matchedRx = rx ?? (uniqueId ? (rxById.get(uniqueId) ?? null) : null);
    const offered = matchedRx && matchedRx.offered.length > 0 ? matchedRx.offered : entry && entry.formats.length > 0 && entry.kind !== 'started' && entry.kind !== 'ended' ? offeredOf(entry.formats) : [];
    const activeFormat = matchedRx?.activeFormat ?? (entry?.kind === 'started' ? (entry.formats[0] ?? null) : null);
    const state: CaptureState = entry ? VIDEO_STATES[entry.kind] : matchedRx ? matchedRx.state : 'unread';
    const frame = entry?.kind === 'frames' ? entry.frame : activeFormat && state === 'capturing' ? { width: activeFormat.width, height: activeFormat.height } : null;
    captures.push({
      queue,
      recorded: true,
      commandable: (usb || matchedRx !== null) && hasControl,
      connected: matchedRx ? matchedRx.connected : true,
      uniqueId,
      product: matchedRx?.product ?? entry?.product ?? null,
      offered,
      state,
      activeFormat,
      frame,
      asked: matchedRx?.asked ?? null,
      disabled: matchedRx?.disabled ?? false,
      problem: entry ? null : problem,
    });
  }

  // 2. USB cameras reported as connected on `usbvideo/rx` whose video queue is not currently recording
  //    (e.g. disabled via `none`, stopped after an unmatched command, or starting up).
  for (const rx of rxById.values()) {
    if (!rx.connected) {
      continue;
    }
    const queue = rx.queue ?? `usbvideo/${rx.uniqueId}`;
    if (seenQueues.has(queue)) {
      continue;
    }
    seenQueues.add(queue);
    captures.push({
      queue,
      recorded: false,
      commandable: hasControl,
      connected: true,
      uniqueId: rx.uniqueId,
      product: rx.product,
      offered: rx.offered,
      state: rx.state,
      activeFormat: rx.activeFormat,
      frame: rx.activeFormat && rx.state === 'capturing' ? { width: rx.activeFormat.width, height: rx.activeFormat.height } : null,
      asked: rx.asked,
      disabled: rx.disabled,
      problem: null,
    });
  }

  return { rxQueue: hasControl ? rxQueue : null, hasControl, cameras: captures };
}

/** What a camera is asked to capture with: the station's own choice, one format it offers (with optional manual frameSkip/resizeTarget), or nothing. */
export type CaptureWanted = { mode: 'automatic' | 'none' } | { mode: 'manual'; format: OfferedFormat; frameSkip?: number; resizeTarget?: number };

export interface CaptureSet {
  /** The camera's unique id, as the command named it. */
  camera: string;
  mode: CaptureMode;
  /** Whether the camera captures after it. */
  capturing: boolean;
  /** The format the station answered it is capturing in; null when disabled (`none`). */
  format: CaptureFormat | null;
  /** Frame dimensions of the active format; null when disabled. */
  frame: { width: number; height: number } | null;
  /** For a format asked by name: whether the station started in that exact format. */
  asAsked: boolean | null;
  /** What waiting on `usbvideo/rx` cost: how long, and how many control entries/bytes were read. */
  waited: { ms: number; entries: number; bytes: number };
  said: string;
}

export type CaptureOutcome = { ok: true; result: CaptureSet } | { ok: false; problem: string; /** Whether the command reached the station's queue. */ sent: boolean };

/** Why a camera cannot be sent this, in words; null where it can. Judged from what was read, with nothing sent. */
export function captureProblem(camera: CameraCapture, wanted: CaptureWanted): string | null {
  const name = camera.uniqueId ?? camera.queue;
  if (!camera.commandable) {
    return isUsbCameraQueue(camera.queue)
      ? `this station has no ${CAPTURE_EVENTS_QUEUE} queue; live USB camera format control is not supported by this station`
      : `${camera.queue} is no queue of the station's usbvideo driver, which is what takes a format command`;
  }
  if (camera.uniqueId === null) {
    return `the console has not read what the station calls the camera of ${camera.queue}${camera.problem ? ` (${camera.problem})` : ''}; a command names a camera by that`;
  }
  if (!camera.connected) {
    return `camera ${name} is disconnected`;
  }
  if (camera.disabled && wanted.mode === 'none') {
    return `camera ${name} is disabled already`;
  }
  if (wanted.mode === 'manual' && !camera.offered.some((one) => one === wanted.format)) {
    return `camera ${name} does not offer ${wanted.format.name}`;
  }
  return null;
}

/**
 * Sends a camera one format command and waits for the driver's answer with
 * matching `command_id` on `usbvideo/rx`.
 *
 * Refused with nothing sent where `captureProblem` rejects it, the station is
 * away, a person has not allowed motion, or `usbvideo/rx` is absent.
 */
export async function setCapture(
  station: CaptureStation,
  camera: CameraCapture,
  wanted: CaptureWanted,
  timing: CaptureTiming = TIMING,
  commandId: Uint8Array = crypto.getRandomValues(new Uint8Array(8)),
): Promise<CaptureOutcome> {
  const refused = (problem: string): CaptureOutcome => ({ ok: false, problem, sent: false });
  const wrong = captureProblem(camera, wanted);
  if (wrong !== null) {
    return refused(wrong);
  }
  if (!station.live()) {
    return refused('the station is not connected, or its readings have stopped');
  }
  if (!station.allowed()) {
    return refused('motion is not allowed for this site; a person must turn it on in the console');
  }
  const uniqueId = camera.uniqueId!;
  const rxQueue = findCaptureEventsQueue(station.facts(), [camera.queue]) ?? besideCamera(camera.queue, CAPTURE_EVENTS_QUEUE);
  let rxAfter: bigint | null;
  try {
    rxAfter = (await station.tail(rxQueue, 1)).at(-1)?.id ?? null;
  } catch (error) {
    return refused(`this station has no readable ${CAPTURE_EVENTS_QUEUE} queue (${said(error)}); live USB camera format control is not supported`);
  }
  // Re-check live/motion right before enqueueing in case the person turned
  // Motion off or the station dropped while `tail` was in flight.
  if (!station.live()) {
    return refused('the station is not connected, or its readings have stopped');
  }
  if (!station.allowed()) {
    return refused('motion is not allowed for this site; a person must turn it on in the console');
  }
  try {
    await station.enqueue(
      besideCamera(rxQueue, 'commands'),
      [
        captureCommandPack(
          uniqueId,
          wanted.mode === 'manual'
            ? { mode: 'manual', format: wanted.format.format, ...(wanted.frameSkip !== undefined ? { frameSkip: wanted.frameSkip } : {}), ...(wanted.resizeTarget !== undefined ? { resizeTarget: wanted.resizeTarget } : {}) }
            : { mode: wanted.mode },
          commandId,
        ),
      ],
    );
  } catch (error) {
    return refused(`the station did not take the command: ${said(error)}`);
  }

  const id = hexOf(commandId);
  const sentAt = Date.now();
  const until = sentAt + timing.replyMs;
  const read = { entries: 0, bytes: 0 };
  let unread: string | null = null;

  for (;;) {
    try {
      // oxlint-disable-next-line no-await-in-loop
      const entries = rxAfter === null ? await station.tail(rxQueue, EVENTS_READ) : await station.entriesAfter(rxQueue, rxAfter);
      unread = null;
      for (const entry of entries) {
        rxAfter = entry.id;
        read.entries += 1;
        read.bytes += entry.data.byteLength;
        const parsed = readCaptureEntry(entry.data);
        if (!parsed || parsed.command?.commandId !== id) {
          continue;
        }
        const waited = { ms: Date.now() - sentAt, ...read };
        if (parsed.kind === 'command_success') {
          if (wanted.mode === 'none') {
            return {
              ok: true,
              result: {
                camera: uniqueId,
                mode: 'none',
                capturing: false,
                format: null,
                frame: null,
                asAsked: null,
                waited,
                said: `camera ${uniqueId} is now disabled: the station stopped its capture`,
              },
            };
          }
          const chosen = parsed.formats[0] ?? null;
          const name = chosen ? formatNamed(camera.offered, chosen) : 'a format';
          const asAsked = wanted.mode === 'manual' && chosen !== null ? sameCaptureFormat(chosen, wanted.format.format) : null;
          return {
            ok: true,
            result: {
              camera: uniqueId,
              mode: wanted.mode,
              capturing: true,
              format: chosen,
              frame: chosen ? { width: chosen.width, height: chosen.height } : null,
              asAsked,
              waited,
              said: `camera ${uniqueId} captures with ${name}${wanted.mode === 'manual' && asAsked === false ? `, not ${wanted.format.name} as asked` : ''}${wanted.mode === 'automatic' ? ", the station's own choice" : ''}`,
            },
          };
        }
        if (parsed.kind === 'command_rejected') {
          return {
            ok: false,
            sent: true,
            problem: `the station rejected the format command${parsed.error ? `: ${parsed.error}` : ''}`,
          };
        }
        if (parsed.kind === 'command_failed') {
          return {
            ok: false,
            sent: true,
            problem: `the station failed to apply the format command${parsed.error ? `: ${parsed.error}` : ''}`,
          };
        }
      }
    } catch (error) {
      unread = said(error);
    }
    if (Date.now() >= until) {
      break;
    }
    // oxlint-disable-next-line no-await-in-loop
    await sleep(timing.pollMs);
  }

  const seconds = `${(timing.replyMs / 1000).toFixed(0)} s`;
  return {
    ok: false,
    sent: true,
    problem:
      unread !== null
        ? `the command was sent, and ${CAPTURE_EVENTS_QUEUE} could not be read for the station's answer: ${unread}`
        : `the command was sent, and the station did not answer it on ${CAPTURE_EVENTS_QUEUE} within ${seconds}`,
  };
}
