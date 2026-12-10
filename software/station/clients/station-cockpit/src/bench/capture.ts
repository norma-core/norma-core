/**
 * A USB camera's capture format, read and set: which format the station's
 * `usbvideo` driver captures a camera with, or that it captures none.
 *
 * The driver writes no answer to a format command. It copies the command,
 * with its id, to `usbvideo/tx` as it takes it off the commands queue, before
 * it has judged it; a command it refuses is a line in the station's log and
 * nothing a client can read. One it obeys shows only in what the camera's own
 * queue is written next, which carries no command id: the queue is closed
 * (`disconnected`), and for a format the camera is found again and a capture
 * started in it (`started`, with the format), then frames. So what became of
 * a command is observed, not answered: taken is the copy with the command's
 * id, and the outcome is the queue changing afterwards.
 *
 * A camera told to capture nothing leaves the station's frames, and its queue
 * ends in the same `disconnected` an unplugged camera's does. That it was
 * disabled is inferred from the newest command the driver copied for it in
 * the station's present run.
 *
 * Nothing here knows a console, a site or an agent: it is given the station's
 * latest facts, the person's leave, a way to enqueue one command pack and
 * ways to read what a queue was written.
 */

import {
  CAPTURE_COMMANDS_TAKEN_QUEUE,
  captureCommandPack,
  captureFormatSaid,
  readCaptureCommand,
  readCaptureEntry,
  sameCaptureFormat,
  type CaptureCommandTaken,
  type CaptureEntry,
  type CaptureFormat,
  type CaptureMode,
} from '@normacore/station-client';
import type { StationFacts } from './facts.ts';
import type { QueueEntry } from './lamp.ts';

export interface CaptureTiming {
  /** How long to wait between reads of the queues for what became of a command. */
  pollMs: number;
  /**
   * How long to wait for the camera's queue to change, in milliseconds. The
   * driver ends the capture (on an older station, every stream it has),
   * looks for cameras once a second, and opens the camera again: a few
   * seconds where all goes well.
   */
  replyMs: number;
}

const TIMING: CaptureTiming = { pollMs: 200, replyMs: 12_000 };

/** How many of the driver's newest copies of commands are read for the last one a camera was sent. */
export const COMMANDS_READ = 64;

/** The station as a format command needs it. */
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
 * What a camera is doing, as its queue's newest entry says: `capturing`
 * where that is a frame; `starting` where the station has found the camera
 * or begun a capture and recorded no frame of it yet; `stopped` where the
 * queue ends with a capture over or the camera gone; `unread` where the
 * queue could not be read, or holds nothing this reads.
 */
export type CaptureState = 'capturing' | 'starting' | 'stopped' | 'unread';

/** A camera whose frames the `usbvideo` driver records, as its queue and the driver's copies of commands tell of it. */
export interface CameraCapture {
  queue: string;
  /** Whether the station's latest frame has the queue: a camera stopped or gone has left it. */
  recorded: boolean;
  /** Whether the queue is one the `usbvideo` driver names, and so whether a format command is for this camera at all. */
  commandable: boolean;
  /** What a command names the camera by; null until an entry that says it has been read. */
  uniqueId: string | null;
  product: string | null;
  offered: OfferedFormat[];
  state: CaptureState;
  /** The size of the frames it records now, as they are stored. */
  frame: { width: number; height: number } | null;
  /** The newest format command the driver copied for it in the station's present run, among the newest `COMMANDS_READ`; null where there is none, or the run is not known. */
  asked: { mode: CaptureMode; format: string | null } | null;
  /** Inferred: the queue ends with the camera gone, and the newest command for it in this run asked for no capture. An unplugged camera reads the same. */
  disabled: boolean;
  /** The id of the queue's newest entry. */
  newest: bigint | null;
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

/** A queue of the camera's station, beside the camera's own: the commands queue, or the driver's copies. */
export function besideCamera(cameraQueue: string, name: string): string {
  const at = cameraQueue.lastIndexOf('usbvideo/');
  return `${at <= 0 ? '' : cameraQueue.slice(0, at)}${name}`;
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

/** The formats a camera offers that give frames of a size: which of them it captures with, the frames do not say. */
export function formatsOfSize(offered: readonly OfferedFormat[], frame: { width: number; height: number }): OfferedFormat[] {
  return offered.filter((one) => stored(one.format.width) === stored(frame.width) && stored(one.format.height) === stored(frame.height));
}

/**
 * The driver's newest copies of the commands it took, oldest first; null
 * where its queue could not be read, which is so on a station whose
 * `usbvideo` driver is not running.
 */
export async function commandsTaken(station: Pick<CaptureStation, 'tail'>, cameraQueue: string): Promise<CaptureCommandTaken[] | null> {
  try {
    const entries = await station.tail(besideCamera(cameraQueue, CAPTURE_COMMANDS_TAKEN_QUEUE), COMMANDS_READ);
    return entries.map((entry) => readCaptureCommand(entry.data)).filter((taken): taken is CaptureCommandTaken => taken !== null);
  } catch {
    return null;
  }
}

/** What is known of a camera from an earlier read of it, for a queue whose newest entry no longer says. */
export type CaptureKnown = Pick<CameraCapture, 'uniqueId' | 'product' | 'offered'>;

const STATES: Record<CaptureEntry['kind'], CaptureState> = {
  frames: 'capturing',
  connected: 'starting',
  started: 'starting',
  session: 'starting',
  ended: 'stopped',
  disconnected: 'stopped',
  error: 'stopped',
  other: 'unread',
};

/**
 * A camera as the newest entry of its queue tells of it, with the session
 * record a frame names where the frame leaves the formats to it. `taken` is
 * the driver's copies of commands, and `known` what an earlier read said.
 */
export async function readCapture(
  station: Pick<CaptureStation, 'facts' | 'entriesAfter' | 'entry'>,
  queue: string,
  taken: readonly CaptureCommandTaken[] | null,
  known: CaptureKnown | null = null,
): Promise<CameraCapture> {
  const facts = station.facts();
  const camera: CameraCapture = {
    queue,
    recorded: facts.cameras.some((one) => one.id === queue),
    commandable: isUsbCameraQueue(queue),
    uniqueId: known?.uniqueId ?? null,
    product: known?.product ?? null,
    offered: known?.offered ?? [],
    state: 'unread',
    frame: null,
    asked: null,
    disabled: false,
    newest: null,
    problem: null,
  };
  let entry: CaptureEntry | null;
  try {
    const newest = (await station.entriesAfter(queue, null)).at(-1);
    if (!newest) {
      return { ...camera, problem: 'the station has recorded nothing of it' };
    }
    camera.newest = newest.id;
    entry = readCaptureEntry(newest.data);
    // A frame leaves its camera's formats to the session record it names.
    if (entry?.kind === 'frames' && entry.formats.length === 0 && entry.sessionId !== null) {
      // A station keeps a queue for a time: a record no longer there leaves what an earlier read said.
      const session = await station.entry(queue, entry.sessionId).then(
        (record) => readCaptureEntry(record.data),
        () => null,
      );
      entry = { ...entry, uniqueId: entry.uniqueId ?? session?.uniqueId ?? null, product: entry.product ?? session?.product ?? null, formats: session?.formats ?? [] };
    }
  } catch (error) {
    return { ...camera, problem: `its queue could not be read: ${said(error)}` };
  }
  if (!entry) {
    return { ...camera, problem: 'the newest entry of its queue is none this console reads' };
  }
  camera.state = STATES[entry.kind];
  camera.uniqueId = entry.uniqueId ?? camera.uniqueId;
  camera.product = entry.product ?? camera.product;
  camera.frame = entry.kind === 'frames' ? entry.frame : null;
  // A capture's start and its end carry the one format of that capture, not what the camera offers.
  if (entry.formats.length > 0 && entry.kind !== 'started' && entry.kind !== 'ended') {
    camera.offered = offeredOf(entry.formats);
  }
  const last = camera.uniqueId === null || facts.run === null ? undefined : (taken ?? []).findLast((one) => one.camera === camera.uniqueId && one.mode !== null && String(one.appStartId) === facts.run);
  if (last) {
    camera.asked = { mode: last.mode!, format: last.format ? formatNamed(camera.offered, last.format) : null };
  }
  camera.disabled = entry.kind === 'disconnected' && camera.asked?.mode === 'none';
  return camera;
}

/** What a camera is asked to capture with: the station's own choice, one format it offers, or nothing. */
export type CaptureWanted = { mode: 'automatic' | 'none' } | { mode: 'manual'; format: OfferedFormat };

export interface CaptureSet {
  /** The camera's unique id, as the command named it. */
  camera: string;
  mode: CaptureMode;
  /** Whether the driver's copy of the command, with its id, was read: the station took it off its queue. */
  taken: boolean;
  /** Whether the camera captures after it. */
  capturing: boolean;
  /** The format the capture was started in, as the camera's queue says; null where it captures nothing. */
  format: CaptureFormat | null;
  /** The size of the first frame recorded after it. */
  frame: { width: number; height: number } | null;
  /** For a format asked by name: whether the capture started in that one. */
  asAsked: boolean | null;
  /** What waiting cost: how long, and what was read of the camera's queue meanwhile, pictures and all. */
  waited: { ms: number; entries: number; bytes: number };
  said: string;
}

export type CaptureOutcome = { ok: true; result: CaptureSet } | { ok: false; problem: string; /** Whether the command reached the station's queue. */ sent: boolean };

/** Why a camera cannot be sent this, in words; null where it can. Judged from what was read, with nothing sent. */
export function captureProblem(camera: CameraCapture, wanted: CaptureWanted): string | null {
  const name = camera.uniqueId ?? camera.queue;
  if (!camera.commandable) {
    return `${camera.queue} is no queue of the station's usbvideo driver, which is what takes a format command`;
  }
  if (camera.uniqueId === null) {
    return `the console has not read what the station calls the camera of ${camera.queue}${camera.problem ? ` (${camera.problem})` : ''}; a command names a camera by that`;
  }
  if (!camera.recorded && !camera.disabled) {
    return `the station records nothing of camera ${name} now, and no command of its present run that the console read disabled it: it reads as unplugged, and on an older station a command would restart the station's other cameras`;
  }
  if (camera.disabled && wanted.mode === 'none') {
    return `camera ${name} reads as disabled already: its queue ends with the camera gone, and the newest format command for it asked for no capture`;
  }
  if (wanted.mode === 'manual' && !camera.offered.some((one) => one === wanted.format)) {
    return `camera ${name} does not offer ${wanted.format.name}`;
  }
  return null;
}

/**
 * Sends a camera one format command and watches for what becomes of it.
 * Refused, with nothing sent, where the camera cannot be sent it
 * (`captureProblem`), the station is away, a person has not given leave, or
 * the driver's copies of commands cannot be read, which is how a station
 * with no `usbvideo` driver is told.
 */
export async function setCapture(station: CaptureStation, camera: CameraCapture, wanted: CaptureWanted, timing: CaptureTiming = TIMING, commandId: Uint8Array = crypto.getRandomValues(new Uint8Array(8))): Promise<CaptureOutcome> {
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
  const copies = besideCamera(camera.queue, CAPTURE_COMMANDS_TAKEN_QUEUE);
  // Where both queues stand before the command: what is written after is the command's, or newer than it.
  let copiesAfter: bigint | null;
  let after: bigint;
  try {
    // The driver makes the queue as it starts and writes it only for a command: one that is there and empty is a driver never yet commanded.
    copiesAfter = (await station.tail(copies, 1)).at(-1)?.id ?? null;
  } catch (error) {
    return refused(`the station's ${CAPTURE_COMMANDS_TAKEN_QUEUE} could not be read, where its usbvideo driver copies each command it takes: ${said(error)}`);
  }
  try {
    const newest = (await station.entriesAfter(camera.queue, null)).at(-1);
    if (!newest) {
      return refused(`the station has recorded nothing of camera ${uniqueId}`);
    }
    after = newest.id;
  } catch (error) {
    return refused(`the queue of camera ${uniqueId} could not be read: ${said(error)}`);
  }
  try {
    await station.enqueue(besideCamera(camera.queue, 'commands'), [captureCommandPack(uniqueId, wanted.mode === 'manual' ? { mode: 'manual', format: wanted.format.format } : { mode: wanted.mode }, commandId)]);
  } catch (error) {
    return refused(`the station did not take the command: ${said(error)}`);
  }

  const id = hexOf(commandId);
  const sentAt = Date.now();
  const until = sentAt + timing.replyMs;
  const read = { entries: 0, bytes: 0 };
  let taken = false;
  // A queue already closed is written no second time: a camera stopped is started from where it is.
  let gone = camera.state === 'stopped';
  let started: CaptureFormat | null = null;
  let ended: string | null = null;
  let unread: string | null = null;
  const done = (set: Pick<CaptureSet, 'capturing' | 'format' | 'frame' | 'asAsked'>, words: string): CaptureOutcome => ({
    ok: true,
    result: { camera: uniqueId, mode: wanted.mode, taken, ...set, waited: { ms: Date.now() - sentAt, ...read }, said: `${words}${taken ? '' : `; the driver's copy of the command was not read on ${CAPTURE_COMMANDS_TAKEN_QUEUE}`}` },
  });
  for (;;) {
    try {
      // oxlint-disable-next-line no-await-in-loop
      const copied = copiesAfter === null ? await station.tail(copies, COMMANDS_READ) : await station.entriesAfter(copies, copiesAfter);
      for (const entry of copied) {
        copiesAfter = entry.id;
        taken ||= readCaptureCommand(entry.data)?.commandId === id;
      }
      // oxlint-disable-next-line no-await-in-loop
      const entries = await station.entriesAfter(camera.queue, after);
      unread = null;
      for (const entry of entries) {
        after = entry.id;
        read.entries += 1;
        read.bytes += entry.data.byteLength;
        const now = readCaptureEntry(entry.data);
        if (!now) {
          continue;
        }
        if (now.kind === 'disconnected') {
          gone = true;
          started = null;
          if (wanted.mode === 'none') {
            return done({ capturing: false, format: null, frame: null, asAsked: null }, `camera ${uniqueId} is no longer captured: its queue was closed after the command`);
          }
        } else if (now.kind === 'started' && gone) {
          started = now.formats[0] ?? null;
        } else if (now.kind === 'ended' && started !== null) {
          ended = `${formatNamed(camera.offered, started)}${now.error ? `: ${now.error}` : ''}`;
          started = null;
        } else if (now.kind === 'frames' && started !== null && wanted.mode !== 'none') {
          const name = formatNamed(camera.offered, started);
          const asAsked = wanted.mode === 'manual' ? sameCaptureFormat(started, wanted.format.format) : null;
          return done(
            { capturing: true, format: started, frame: now.frame, asAsked },
            `camera ${uniqueId} captures with ${name}${wanted.mode === 'manual' && asAsked === false ? `, not ${wanted.format.name} as asked` : ''}${wanted.mode === 'automatic' ? ', the station\'s own choice' : ''}: its capture was started again after the command`,
          );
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
  const waited = `${(timing.replyMs / 1000).toFixed(0)} s`;
  const seen =
    unread !== null
      ? `the camera's queue could not be read for what became of it: ${unread}`
      : started !== null
        ? `a capture was started with ${formatNamed(camera.offered, started)}, and no frame of it was recorded in ${waited}`
        : ended !== null
          ? `a capture with ${ended} ended, and none was recording after ${waited}`
          : gone
            ? `the camera's queue was closed, and no capture was started in ${waited}`
            : `the camera's queue showed no change in ${waited}`;
  return {
    ok: false,
    sent: true,
    problem: `${taken ? 'the station took the command off its queue' : `the command was sent, and the driver's copy of it was not read on ${CAPTURE_COMMANDS_TAKEN_QUEUE}`}; ${seen}. The station writes no answer to a format command, so one it refused and one it is slow with read the same: cameras.list says what the camera does now`,
  };
}
