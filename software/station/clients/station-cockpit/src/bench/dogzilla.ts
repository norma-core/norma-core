/**
 * DOGZILLA built-in actions and stop, sent and confirmed: the commands this
 * console sends a Yahboom DOGZILLA Lite driver on a station.
 *
 * The driver reads `STC_YAHBOOM_DOGZILLA_LITE_COMMAND` off the station's
 * `commands` queue, records every command it takes on
 * `yahboom-dogzilla-lite/tx` with its `command_id`, and records
 * `COMMAND_SUCCESS` or `COMMAND_FAILED` on `yahboom-dogzilla-lite/rx` for
 * actions (never for movement commands, which only record `COMMAND_FAILED`
 * when they fail). On hardware `COMMAND_SUCCESS` is written as soon as the
 * action goes out over serial, before the robot moves, so after confirmation
 * we follow the `yahboom-dogzilla-lite/inference` entries in order until the
 * servos move and come to rest.
 *
 * Non-neutral walking commands are never built or sent here: `dogzillaStopPack`
 * sends neutral (128, 128, 128) only.
 *
 * Nothing here knows a console, a site or an agent: it takes the station's
 * latest facts, the person's leave, a way to enqueue one command pack and a
 * way to read every entry written after a point on a queue.
 */

import { commands, drivers, yahboom_dogzilla_lite } from '@normacore/station-client';
import { DOGZILLA_SERVOS } from '../robot/devices.mjs';
import { nanosOf, readDogzillaInference, type DogzillaFacts, type StationFacts } from './facts.ts';
import type { QueueEntry } from './lamp.ts';
import { MOTION } from './motion.ts';

/** Motion thresholds and neutral movement value kept together in one place. */
export const DOGZILLA_MOTION = {
  /** A robot has moved once any servo angle differs by more than this from start, in degrees. */
  movedDeg: 1,
  /** Having moved, it is at rest once no servo angle changes by more than this over `restMs` of entries, in degrees. */
  restDeg: 1,
  /** Neutral value for `MovementCommand` (`moveX`, `moveY`, `moveYaw`). Only neutral is ever sent. */
  neutralMovement: 128,
} as const;

export interface DogzillaTiming {
  /** How long to wait between reads of the driver's queues. */
  pollMs: number;
  /** How long to wait for the driver's confirmation (`rx` for action, `tx` for stop), in milliseconds. */
  replyMs: number;
  /** How long angles must stay within `restDeg` across entries to count as at rest, in milliseconds. */
  restMs: number;
  /** How long to wait for any servo to move before reporting the action moved nothing, in milliseconds. */
  noMoveMs: number;
  /** Longest time to follow servo motion before reporting the robot is still moving, in milliseconds. */
  followMs: number;
}

export const DOGZILLA_TIMING: DogzillaTiming = {
  pollMs: 100,
  replyMs: 8000,
  restMs: 500,
  noMoveMs: 3000,
  followMs: 30_000,
};

/** Built-in action names derived directly from the protobuf `ActionType` enum (excluding `ACTION_UNSPECIFIED`). */
const ACTION_ENTRIES: readonly (readonly [string, yahboom_dogzilla_lite.ActionType])[] = Object.entries(yahboom_dogzilla_lite.ActionType)
  .filter(([key, value]) => key.startsWith('ACTION_') && key !== 'ACTION_UNSPECIFIED' && typeof value === 'number')
  .sort((first, second) => (first[1] as number) - (second[1] as number))
  .map(([key, value]) => [key.slice('ACTION_'.length).toLowerCase(), value as yahboom_dogzilla_lite.ActionType] as const);

/** Every built-in action name the driver knows, in enum order. */
export const DOGZILLA_ACTIONS: readonly string[] = ACTION_ENTRIES.map(([name]) => name);

const ACTION_CODES = new Map<string, yahboom_dogzilla_lite.ActionType>(ACTION_ENTRIES);

/** Resolves an action name (case-insensitive) to its canonical name and protobuf `ActionType`, or null where unknown. */
export function dogzillaActionCode(name: string): { name: string; code: yahboom_dogzilla_lite.ActionType } | null {
  const canonical = name.trim().toLowerCase();
  const code = ACTION_CODES.get(canonical);
  return code === undefined ? null : { name: canonical, code };
}

/** The station as a DOGZILLA command needs it. */
export interface DogzillaStation {
  facts(): StationFacts;
  /** True while the station is connected and its readings have arrived recently. */
  live(): boolean;
  /** Whether a person currently allows an agent to command the site's station. */
  allowed(): boolean;
  enqueue(queueId: string, packets: readonly Uint8Array[]): Promise<Uint8Array[]>;
  /** Every entry a queue was written after `after`, oldest first; with `after` null, its newest entry alone. */
  entriesAfter(queueId: string, after: bigint | null): Promise<QueueEntry[]>;
}

/** How the robot's servos behaved after a command was taken. */
export type DogzillaMotionState = 'rest' | 'none' | 'still-moving';

export interface DogzillaCommandDone {
  port: string;
  serial: string;
  /** For an action, the canonical action name; null for `dogzilla.stop`. */
  action: string | null;
  motion: DogzillaMotionState;
  /** Peak angle change seen on any servo from start, in degrees. */
  maxChangeDeg: number;
  /** Latest reading of the device when the command finished. */
  latest: DogzillaFacts;
  /** How it went and how the robot stands, in words. */
  said: string;
}

export type DogzillaCommandOutcome =
  | { ok: true; result: DogzillaCommandDone }
  | {
      ok: false;
      problem: string;
      /** Whether the command reached the station's `commands` queue. */
      sent: boolean;
      /** Whether the driver recorded taking the command on its `tx` queue. */
      taken: boolean;
    };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const hexOf = (bytes: Uint8Array | null | undefined): string =>
  bytes && bytes.length > 0 ? [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('') : '';

function newCommandId(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(8));
}

function dogzillaPrefix(dogzilla: Pick<DogzillaFacts, 'id'>): string {
  const marker = 'yahboom-dogzilla-lite/';
  const at = dogzilla.id.lastIndexOf(marker);
  if (at <= 0) {
    return '';
  }
  return dogzilla.id.slice(0, at).replace(/\/$/, '');
}

/** Sibling `commands` queue on the DOGZILLA's station. */
export function dogzillaCommandsQueue(dogzilla: Pick<DogzillaFacts, 'id'>): string {
  const prefix = dogzillaPrefix(dogzilla);
  return prefix === '' ? 'commands' : `${prefix}/commands`;
}

/** Sibling `yahboom-dogzilla-lite/rx` queue on the DOGZILLA's station. */
export function dogzillaRxQueue(dogzilla: Pick<DogzillaFacts, 'id'>): string {
  const prefix = dogzillaPrefix(dogzilla);
  return prefix === '' ? 'yahboom-dogzilla-lite/rx' : `${prefix}/yahboom-dogzilla-lite/rx`;
}

/** Sibling `yahboom-dogzilla-lite/tx` queue on the DOGZILLA's station. */
export function dogzillaTxQueue(dogzilla: Pick<DogzillaFacts, 'id'>): string {
  const prefix = dogzillaPrefix(dogzilla);
  return prefix === '' ? 'yahboom-dogzilla-lite/tx' : `${prefix}/yahboom-dogzilla-lite/tx`;
}

/** Encodes one built-in action command pack for the station's `commands` queue. */
export function dogzillaActionPack(serial: string, action: yahboom_dogzilla_lite.ActionType, commandId: Uint8Array): Uint8Array {
  const body = yahboom_dogzilla_lite.Command.encode({
    targetDeviceSerial: serial,
    action: { action },
  }).finish();
  const pack = commands.StationCommandsPack.encode({
    commands: [
      {
        commandId,
        type: drivers.StationCommandType.STC_YAHBOOM_DOGZILLA_LITE_COMMAND,
        body,
      },
    ],
  }).finish();
  return Uint8Array.from(pack);
}

/**
 * Encodes one neutral movement command (128, 128, 128) to stop a walk.
 * Non-neutral walking commands are never built by this console.
 */
export function dogzillaStopPack(serial: string, commandId: Uint8Array): Uint8Array {
  const body = yahboom_dogzilla_lite.Command.encode({
    targetDeviceSerial: serial,
    movement: {
      moveX: DOGZILLA_MOTION.neutralMovement,
      moveY: DOGZILLA_MOTION.neutralMovement,
      moveYaw: DOGZILLA_MOTION.neutralMovement,
    },
  }).finish();
  const pack = commands.StationCommandsPack.encode({
    commands: [
      {
        commandId,
        type: drivers.StationCommandType.STC_YAHBOOM_DOGZILLA_LITE_COMMAND,
        body,
      },
    ],
  }).finish();
  return Uint8Array.from(pack);
}

/**
 * Refuses where targeting `target.serial` would reach another DOGZILLA on the
 * same site: an empty serial reaches every device, and a shared serial reaches
 * every device with that serial.
 */
export function sharedSerialProblem(target: DogzillaFacts, all: readonly DogzillaFacts[]): string | null {
  const others = all.filter((other) => other.port !== target.port);
  if (others.length === 0) {
    return null;
  }
  if (target.serial === '') {
    return `refusing to send a command to ${target.port}: its serial number is empty, and the station has ${all.length} DOGZILLAs (${all.map((one) => one.port).join(', ')}); an empty target serial reaches every device`;
  }
  const same = others.filter((other) => other.serial === target.serial);
  if (same.length > 0) {
    return `refusing to send a command to ${target.port}: ${same.map((one) => one.port).join(', ')} shares serial ${JSON.stringify(target.serial)}, and the driver sends a command to every device with that serial`;
  }
  return null;
}

/** Largest absolute difference in degrees between two servo angle arrays. */
export function maxAngleDiff(first: readonly number[], second: readonly number[]): number {
  const count = Math.min(first.length, second.length);
  let worst = 0;
  for (let index = 0; index < count; index += 1) {
    const diff = Math.abs(first[index]! - second[index]!);
    if (diff > worst) {
      worst = diff;
    }
  }
  return worst;
}

/** Short human-readable summary of how a DOGZILLA stands (attitude, battery, and arm/legs). */
export function dogzillaStandSaid(dogzilla: DogzillaFacts): string {
  const parts: string[] = [];
  if (dogzilla.roll !== null && dogzilla.pitch !== null) {
    parts.push(`roll ${dogzilla.roll.toFixed(1)}°, pitch ${dogzilla.pitch.toFixed(1)}°`);
  }
  if (dogzilla.battery !== null) {
    parts.push(`battery ${dogzilla.battery}%`);
  }
  if (dogzilla.angles.length >= 12) {
    const legSummary = [
      ['FL', dogzilla.angles[1], dogzilla.angles[0]],
      ['FR', dogzilla.angles[4], dogzilla.angles[3]],
      ['RR', dogzilla.angles[7], dogzilla.angles[6]],
      ['RL', dogzilla.angles[10], dogzilla.angles[9]],
    ]
      .map(([leg, thigh, shank]) => `${leg} ${Number(thigh).toFixed(0)}°/${Number(shank).toFixed(0)}°`)
      .join(', ');
    parts.push(`thigh/shank ${legSummary}`);
  }
  return parts.length > 0 ? parts.join('; ') : 'no servo readings yet';
}

interface DecodedInference {
  facts: DogzillaFacts;
  entryMs: number;
}

function decodeInferenceForPort(queueId: string, port: string, data: Uint8Array, fallbackMs: number): DecodedInference | null {
  try {
    const decoded = yahboom_dogzilla_lite.InferenceState.decode(data);
    const raw = decoded as unknown as Record<string, unknown>;
    const list = readDogzillaInference(queueId, raw);
    const facts = list.find((one) => one.port === port);
    if (!facts) {
      return null;
    }
    const rawDevice = (decoded.devices ?? []).find((entry) => entry.device?.portName === port);
    const monoNs = nanosOf(rawDevice?.monotonicStampNs);
    const sysNs = nanosOf(rawDevice?.systemStampNs);
    const entryMs =
      monoNs !== null && monoNs > 0n
        ? Number(monoNs) / 1e6
        : sysNs !== null && sysNs > 0n
          ? Number(sysNs) / 1e6
          : fallbackMs;
    return { facts, entryMs };
  } catch {
    return null;
  }
}

interface DecodedRx {
  signal: yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType;
  commandId: string;
  errorMessage: string;
}

function decodeRx(data: Uint8Array): DecodedRx | null {
  try {
    const decoded = yahboom_dogzilla_lite.RxEnvelope.decode(data);
    return {
      signal: decoded.signalType,
      commandId: hexOf(decoded.command?.commandId),
      errorMessage: decoded.errorMessage ?? '',
    };
  } catch {
    return null;
  }
}

function decodeTxCommandId(data: Uint8Array): string | null {
  try {
    const decoded = yahboom_dogzilla_lite.TxEnvelope.decode(data);
    return hexOf(decoded.commandId);
  } catch {
    return null;
  }
}

async function readHead(station: DogzillaStation, queueId: string): Promise<{ after: bigint; newest: QueueEntry | null }> {
  try {
    const entries = await station.entriesAfter(queueId, null);
    const newest = entries.at(-1) ?? null;
    return { after: newest ? newest.id : -1n, newest };
  } catch {
    // Queue may not have any entry yet (for example `tx` before the first command).
    return { after: -1n, newest: null };
  }
}

const errorSaid = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function mergeTiming(overrides?: Partial<DogzillaTiming>): DogzillaTiming {
  return { ...DOGZILLA_TIMING, ...overrides };
}

/**
 * Common preflight, head capture, enqueue, confirmation, and motion following
 * for `dogzilla.action` and `dogzilla.stop`.
 */
async function sendDogzillaCommand(
  station: DogzillaStation,
  target: DogzillaFacts,
  kind: { kind: 'action'; name: string; code: yahboom_dogzilla_lite.ActionType } | { kind: 'stop' },
  timingOverrides?: Partial<DogzillaTiming>,
  commandId: Uint8Array = newCommandId(),
): Promise<DogzillaCommandOutcome> {
  const timing = mergeTiming(timingOverrides);
  const refused = (problem: string, sent = false, taken = false): DogzillaCommandOutcome => ({ ok: false, problem, sent, taken });

  if (!station.live()) {
    return refused('the station is not connected, or its readings have stopped');
  }
  if (!station.allowed()) {
    return refused('motion is not allowed for this site; a person must turn it on in the console');
  }
  const latestFacts = station.facts();
  const current = latestFacts.dogzillas.find((one) => one.port === target.port);
  if (!current) {
    return refused(`the station has no reading for DOGZILLA on ${target.port}`);
  }
  if (!current.connected) {
    return refused(`the driver reports DOGZILLA on ${current.port} disconnected`);
  }
  if (current.angles.length === 0) {
    return refused(`the station has no servo reading for DOGZILLA on ${current.port}`);
  }
  if (current.ageMs === null || current.ageMs > MOTION.oldestReadingMs) {
    return refused(
      current.ageMs === null
        ? `the reading of DOGZILLA on ${current.port} has no timestamp to judge freshness`
        : `the readings of DOGZILLA on ${current.port} are ${Math.round(current.ageMs)} ms old, too stale to command (limit ${MOTION.oldestReadingMs} ms)`,
    );
  }
  const shared = sharedSerialProblem(current, latestFacts.dogzillas);
  if (shared !== null) {
    return refused(shared);
  }

  const inferenceQueue = current.id;
  const rxQueue = dogzillaRxQueue(current);
  const txQueue = dogzillaTxQueue(current);
  const cmdQueue = dogzillaCommandsQueue(current);

  let inferenceAfter: bigint;
  let start: DogzillaFacts;
  let startEntryMs = Date.now();
  try {
    const newest = (await station.entriesAfter(inferenceQueue, null)).at(-1);
    if (!newest) {
      return refused(`the station has recorded nothing on ${inferenceQueue}`);
    }
    inferenceAfter = newest.id;
    const decoded = decodeInferenceForPort(inferenceQueue, current.port, newest.data, startEntryMs);
    if (!decoded) {
      return refused(`the newest entry on ${inferenceQueue} has no reading for DOGZILLA on ${current.port}`);
    }
    start = decoded.facts;
    startEntryMs = decoded.entryMs;
  } catch (error) {
    return refused(`the queue ${inferenceQueue} could not be read: ${errorSaid(error)}`);
  }
  if (!start.connected) {
    return refused(`the driver reports DOGZILLA on ${start.port} disconnected`);
  }
  if (start.angles.length === 0) {
    return refused(`the station has no servo reading for DOGZILLA on ${start.port}`);
  }

  let { after: rxAfter } = await readHead(station, rxQueue);
  let { after: txAfter } = await readHead(station, txQueue);

  const pack = kind.kind === 'action' ? dogzillaActionPack(start.serial, kind.code, commandId) : dogzillaStopPack(start.serial, commandId);
  try {
    await station.enqueue(cmdQueue, [pack]);
  } catch (error) {
    return refused(`the station did not take the command: ${errorSaid(error)}`);
  }

  const id = hexOf(commandId);
  const replyUntil = Date.now() + timing.replyMs;
  let taken = false;
  let confirmed = false;
  let unread: string | null = null;

  const pollRxTx = async (): Promise<{ failed?: string; succeeded?: boolean }> => {
    try {
      const txEntries = await station.entriesAfter(txQueue, txAfter);
      for (const entry of txEntries) {
        txAfter = entry.id;
        if (decodeTxCommandId(entry.data) === id) {
          taken = true;
        }
      }
    } catch {
      // `tx` may not exist until the driver writes its first command; keep trying.
    }
    try {
      const rxEntries = await station.entriesAfter(rxQueue, rxAfter);
      unread = null;
      for (const entry of rxEntries) {
        rxAfter = entry.id;
        const decoded = decodeRx(entry.data);
        if (!decoded || decoded.commandId !== id) {
          continue;
        }
        if (decoded.signal === yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_FAILED) {
          return { failed: decoded.errorMessage || 'the driver reported COMMAND_FAILED' };
        }
        if (decoded.signal === yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_SUCCESS) {
          return { succeeded: true };
        }
      }
    } catch (error) {
      const msg = errorSaid(error);
      // A queue that has no entries yet is not a read failure; wait for entries to arrive.
      if (!/queue-not-found|entry-not-found/i.test(msg)) {
        unread = msg;
      }
    }
    return {};
  };

  for (;;) {
    // oxlint-disable-next-line no-await-in-loop
    const step = await pollRxTx();
    if (step.failed !== undefined) {
      return refused(`the driver failed the command: ${step.failed}`, true, taken);
    }
    if (kind.kind === 'action' && step.succeeded) {
      confirmed = true;
      break;
    }
    if (kind.kind === 'stop' && taken) {
      confirmed = true;
      break;
    }
    if (Date.now() >= replyUntil) {
      break;
    }
    // oxlint-disable-next-line no-await-in-loop
    await sleep(timing.pollMs);
  }

  if (!confirmed) {
    const waited = `${(timing.replyMs / 1000).toFixed(0)} s`;
    if (kind.kind === 'stop') {
      return refused(
        unread !== null
          ? `the stop command reached the station's queue (${cmdQueue}), and ${rxQueue} could not be read for its answer: ${unread}`
          : `the stop command reached the station's queue (${cmdQueue}), and the driver did not record taking it on ${txQueue} within ${waited}`,
        true,
        taken,
      );
    }
    return refused(
      unread !== null && !taken
        ? `the action "${kind.name}" reached the station's queue (${cmdQueue}), and ${rxQueue} could not be read for its answer: ${unread}`
        : `the action "${kind.name}" reached the station's queue (${cmdQueue}), ${taken ? `the driver took it on ${txQueue}` : `the driver did not record taking it on ${txQueue}`}, and no answer arrived on ${rxQueue} within ${waited}`,
      true,
      taken,
    );
  }

  // Follow servo motion on `inference` entries in order.
  const startAngles = start.angles;
  let latest = start;
  let moved = false;
  let maxChangeDeg = 0;
  let anchorAngles = startAngles;
  let anchorTimeMs = startEntryMs;
  let hasAnchorEntry = false;
  const followStartMs = Date.now();

  for (;;) {
    // For stop commands, a late `COMMAND_FAILED` on `rx` still refuses the command.
    if (kind.kind === 'stop') {
      // oxlint-disable-next-line no-await-in-loop
      const rxCheck = await pollRxTx();
      if (rxCheck.failed !== undefined) {
        return refused(`the driver failed the stop command: ${rxCheck.failed}`, true, taken);
      }
    }
    try {
      // oxlint-disable-next-line no-await-in-loop
      const entries = await station.entriesAfter(inferenceQueue, inferenceAfter);
      for (const entry of entries) {
        inferenceAfter = entry.id;
        const decoded = decodeInferenceForPort(inferenceQueue, start.port, entry.data, Date.now());
        if (!decoded) {
          continue;
        }
        latest = decoded.facts;
        const diffFromStart = maxAngleDiff(startAngles, decoded.facts.angles);
        if (diffFromStart > maxChangeDeg) {
          maxChangeDeg = diffFromStart;
        }
        if (kind.kind === 'action') {
          if (!moved) {
            if (diffFromStart > DOGZILLA_MOTION.movedDeg) {
              moved = true;
              anchorAngles = decoded.facts.angles;
              anchorTimeMs = decoded.entryMs;
              hasAnchorEntry = true;
            }
          } else {
            const diffFromAnchor = maxAngleDiff(anchorAngles, decoded.facts.angles);
            if (diffFromAnchor > DOGZILLA_MOTION.restDeg) {
              anchorAngles = decoded.facts.angles;
              anchorTimeMs = decoded.entryMs;
            } else if (decoded.entryMs - anchorTimeMs >= timing.restMs) {
              return {
                ok: true,
                result: {
                  port: start.port,
                  serial: start.serial,
                  action: kind.name,
                  motion: 'rest',
                  maxChangeDeg: Math.round(maxChangeDeg * 10) / 10,
                  latest,
                  said: `action "${kind.name}" confirmed and followed to rest (servos moved up to ${maxChangeDeg.toFixed(1)}°); now standing at ${dogzillaStandSaid(latest)}`,
                },
              };
            }
          }
        } else {
          // Stop: watch for servos coming to rest (no angle changing by > restDeg over restMs of entries).
          if (!hasAnchorEntry) {
            anchorAngles = decoded.facts.angles;
            anchorTimeMs = decoded.entryMs;
            hasAnchorEntry = true;
          } else {
            const diffFromAnchor = maxAngleDiff(anchorAngles, decoded.facts.angles);
            if (diffFromAnchor > DOGZILLA_MOTION.restDeg) {
              moved = true;
              anchorAngles = decoded.facts.angles;
              anchorTimeMs = decoded.entryMs;
            } else if (decoded.entryMs - anchorTimeMs >= timing.restMs) {
              return {
                ok: true,
                result: {
                  port: start.port,
                  serial: start.serial,
                  action: null,
                  motion: 'rest',
                  maxChangeDeg: Math.round(maxChangeDeg * 10) / 10,
                  latest,
                  said: `the driver took the neutral stop command (a stop cannot be confirmed by the driver except by the servos coming to rest); the servos are at rest, standing at ${dogzillaStandSaid(latest)}`,
                },
              };
            }
          }
        }
      }
    } catch {
      // Transient read error while following: keep polling until the timeout.
    }

    const elapsed = Date.now() - followStartMs;
    if (kind.kind === 'action' && !moved && elapsed >= timing.noMoveMs) {
      return {
        ok: true,
        result: {
          port: start.port,
          serial: start.serial,
          action: kind.name,
          motion: 'none',
          maxChangeDeg: Math.round(maxChangeDeg * 10) / 10,
          latest,
          said: `action "${kind.name}" was confirmed by the driver, and moved nothing within ${(timing.noMoveMs / 1000).toFixed(0)} s (already in that pose, or the driver's simulation); standing at ${dogzillaStandSaid(latest)}`,
        },
      };
    }
    if (elapsed >= timing.followMs) {
      const prefix =
        kind.kind === 'action'
          ? `action "${kind.name}" was confirmed by the driver and servos moved (up to ${maxChangeDeg.toFixed(1)}°), and it was still moving after ${(timing.followMs / 1000).toFixed(0)} s`
          : `the driver took the neutral stop command (a stop cannot be confirmed by the driver except by the servos coming to rest), and the servos were still moving after ${(timing.followMs / 1000).toFixed(0)} s`;
      return {
        ok: true,
        result: {
          port: start.port,
          serial: start.serial,
          action: kind.kind === 'action' ? kind.name : null,
          motion: 'still-moving',
          maxChangeDeg: Math.round(maxChangeDeg * 10) / 10,
          latest,
          said: `${prefix}; last read at ${dogzillaStandSaid(latest)}`,
        },
      };
    }
    // oxlint-disable-next-line no-await-in-loop
    await sleep(timing.pollMs);
  }
}

/** Sends a built-in action, confirms it on `rx`, and follows the servos to rest on `inference`. */
export async function runDogzillaAction(
  station: DogzillaStation,
  target: DogzillaFacts,
  actionName: string,
  timing?: Partial<DogzillaTiming>,
  commandId?: Uint8Array,
): Promise<DogzillaCommandOutcome> {
  const action = dogzillaActionCode(actionName);
  if (!action) {
    return {
      ok: false,
      sent: false,
      taken: false,
      problem: `there is no DOGZILLA action ${JSON.stringify(actionName)}; the actions are ${DOGZILLA_ACTIONS.join(', ')}`,
    };
  }
  return sendDogzillaCommand(station, target, { kind: 'action', ...action }, timing, commandId);
}

/** Sends a neutral movement command (128, 128, 128) to stop a walk, confirms `tx`, and waits for servos to come to rest. */
export async function stopDogzilla(
  station: DogzillaStation,
  target: DogzillaFacts,
  timing?: Partial<DogzillaTiming>,
  commandId?: Uint8Array,
): Promise<DogzillaCommandOutcome> {
  return sendDogzillaCommand(station, target, { kind: 'stop' }, timing, commandId);
}

/** Formats each servo's reading for `dogzilla.list` (joint label, angle, and optionally raw position). */
export function dogzillaJointReadings(
  dogzilla: DogzillaFacts,
  includePositions = false,
): { servo: number; name: string; joint: string | null; angleDeg: number | null; position?: number | null }[] {
  return DOGZILLA_SERVOS.map((servo) => ({
    servo: servo.id,
    name: servo.label,
    joint: servo.joint,
    angleDeg: servo.index < dogzilla.angles.length ? Math.round(dogzilla.angles[servo.index]! * 10) / 10 : null,
    ...(includePositions ? { position: servo.index < dogzilla.positions.length ? dogzilla.positions[servo.index]! : null } : {}),
  }));
}
