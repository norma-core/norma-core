/**
 * A Wi-Fi lamp's light, set and confirmed: the one command this console sends
 * a station besides a servo's register writes.
 *
 * The station's `wifi-lamp` driver takes a command off the station's commands
 * queue, records in the lamp's own queue that it took it, sends it to the
 * lamp, and records there what became of it: the lamp took it (with the state
 * the lamp answered), the station rejected it, or the lamp refused it or could
 * not be reached. A command names its lamp by its address and carries an id;
 * what became of it is the entry with that id.
 *
 * The answer is read from the lamp's own queue, every entry written after
 * the command in order, and not from the console's frames. The station writes
 * a frame for every entry, and skips none; it is the console's live feed
 * that takes the newest frame at each of its polls, a few a second from a
 * station far away. The driver reads the lamp again a second after a command,
 * so the frames a console was handed may hold nothing of the answer.
 *
 * Only the light is set here. The same queue takes a gesture, a pose and
 * torque, which move the lamp: none of them is made here.
 *
 * Nothing here knows a console, a site or an agent: it is given the station's
 * latest facts, the person's leave, a way to enqueue one command pack and a
 * way to read what a queue was written.
 */

import { commands, drivers, wifi_lamp } from '@normacore/station-client';
import { readLamp, type LampFacts, type LampLightFacts, type StationFacts } from './facts.ts';

export const LAMP = {
  /** The most a light's brightness may be, in the lamp's own units. */
  mostBrightness: 255,
} as const;

export interface LampTiming {
  /** How long to wait between reads of the lamp's queue for the answer. */
  pollMs: number;
  /**
   * How long to wait for the answer, in milliseconds. The station drops a
   * light command that waited 3 s for a slow lamp, and says so; a lamp that
   * cannot be reached at all is told once the station's own request gives up.
   */
  replyMs: number;
}

const TIMING: LampTiming = { pollMs: 100, replyMs: 8000 };

/** An entry of a station's queue, as it was recorded. */
export interface QueueEntry {
  id: bigint;
  data: Uint8Array;
}

/** The station as a light command needs it: its latest facts, that it is still live, the person's leave, its command queue, and what its queues were written. */
export interface LampStation {
  facts(): StationFacts;
  /** True while the station is connected and its readings have arrived recently. */
  live(): boolean;
  /** Whether a person currently allows an agent to command the site's station. */
  allowed(): boolean;
  enqueue(queueId: string, packets: readonly Uint8Array[]): Promise<Uint8Array[]>;
  /** Every entry a queue was written after the entry `after`, oldest first; with `after` null, its newest entry alone. */
  entriesAfter(queueId: string, after: bigint | null): Promise<QueueEntry[]>;
}

/** What a light is asked to be: what is left out stays as the lamp has it. */
export interface LightAsked {
  /** The lamp, by its address; may be left out where the station has one lamp. */
  lamp?: string;
  /** "off", or another of the lamp's modes, which turns it on. */
  mode?: string;
  /** "#rrggbb". */
  color?: string;
  /** From 0 to 255. */
  brightness?: number;
}

/** A light as an answer gives it. */
export type LightSaid = Pick<LampLightFacts, 'mode' | 'color' | 'brightness'>;

export interface LightSet {
  /** The lamp's address. */
  lamp: string;
  /** Its light before the command, as the station last read it; null where it had not read the lamp. */
  was: LightSaid | null;
  /** Its light after, as the lamp answered the command. */
  light: LightSaid;
  /** Whether the light reads otherwise than before. */
  changed: boolean;
  said: string;
}

export type LightOutcome = { ok: true; result: LightSet } | { ok: false; problem: string; /** Whether the command reached the station's queue. */ sent: boolean };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const lightOf = (light: LampLightFacts): LightSaid => ({ mode: light.mode, color: light.color, brightness: light.brightness });

/** A light in words: "off", or its mode with its colour and brightness. An unlit lamp keeps both for when it is lit again. */
export function lightSaid(light: LightSaid): string {
  const look = `${light.color === '' ? '' : `${light.color}, `}brightness ${light.brightness} of ${LAMP.mostBrightness}`;
  return light.mode === 'off' ? `off (${look} when lit)` : `${light.mode === '' ? 'on' : light.mode}, ${look}`;
}

/** What a light became, in words: what it is now, and what it was where that was read. */
export function lightBecame(was: LightSaid | null, light: LightSaid): string {
  return `${lightSaid(light)}${was === null ? '' : `; it was ${lightSaid(was)}`}`;
}

/** The station's lamps by their addresses, in words, for saying which there are. */
function lampsSaid(lamps: readonly LampFacts[]): string {
  return lamps.length === 0 ? 'none' : lamps.map((lamp) => lamp.address).join(', ');
}

/** The lamp a name points at: its address, or the station's only lamp where none is named. */
export function lampNamed(facts: StationFacts, asked?: string): { lamp: LampFacts } | { problem: string } {
  const lamps = facts.lamps;
  if (asked === undefined) {
    if (lamps.length === 1) {
      return { lamp: lamps[0]! };
    }
    return { problem: lamps.length === 0 ? 'the station has no Wi-Fi lamp' : `the station has ${lamps.length} Wi-Fi lamps: name one as "lamp", by its address: ${lampsSaid(lamps)}` };
  }
  const lamp = lamps.find((one) => one.address === asked);
  return lamp ? { lamp } : { problem: `there is no Wi-Fi lamp ${JSON.stringify(asked)}; the station has ${lampsSaid(lamps)}` };
}

/** Why a light cannot be asked to be this, in words; null where it can. What the station would reject is said here, before anything is sent. */
export function lightProblem(lamp: LampFacts, asked: LightAsked): string | null {
  const { mode, color, brightness } = asked;
  if (mode === undefined && color === undefined && brightness === undefined) {
    return 'a light is asked to be something: "mode", "color" or "brightness", one of them at least';
  }
  const modes = lamp.light?.modes ?? [];
  if (mode !== undefined) {
    if (typeof mode !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(mode)) {
      return `"mode" is "off" or another of the lamp's modes${modes.length > 0 ? `: ${modes.join(', ')}` : ''}`;
    }
    if (modes.length > 0 && !modes.includes(mode)) {
      return `lamp ${lamp.address} has no mode ${JSON.stringify(mode)}; it has ${modes.join(', ')}`;
    }
  }
  if (color !== undefined && (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color))) {
    return '"color" is a colour as "#rrggbb"';
  }
  if (brightness !== undefined && (typeof brightness !== 'number' || !Number.isInteger(brightness) || brightness < 0 || brightness > LAMP.mostBrightness)) {
    return `"brightness" is a whole number from 0 to ${LAMP.mostBrightness}`;
  }
  return null;
}

/**
 * The queue a station's drivers take commands from: the sibling of the
 * lamp's own queue, `wifi-lamp/<address>/rx`, on its station.
 */
export function lampCommandsQueue(lamp: Pick<LampFacts, 'id'>): string {
  const at = lamp.id.lastIndexOf('wifi-lamp/');
  const prefix = at <= 0 ? '' : lamp.id.slice(0, at - 1);
  return prefix === '' ? 'commands' : `${prefix}/commands`;
}

/** One light command for one lamp, as the station takes it off its commands queue. */
export function lightPack(address: string, asked: LightAsked, commandId: Uint8Array): Uint8Array {
  const light: wifi_lamp.ISetLight = {
    ...(asked.mode === undefined ? {} : { mode: asked.mode }),
    ...(asked.color === undefined ? {} : { color: asked.color.toLowerCase() }),
    ...(asked.brightness === undefined ? {} : { setBri: true, bri: asked.brightness }),
  };
  const pack = commands.StationCommandsPack.encode({
    commands: [
      {
        commandId,
        type: drivers.StationCommandType.STC_WIFI_LAMP_COMMAND,
        body: wifi_lamp.Command.encode({ target: address, light }).finish(),
      },
    ],
  }).finish();
  return Uint8Array.from(pack);
}

/** What of a light is not as it was asked to be, in words; none where it is all as asked. */
function unlike(asked: LightAsked, light: LightSaid): string[] {
  return [
    ...(asked.mode !== undefined && asked.mode !== light.mode ? [`mode ${light.mode === '' ? 'none' : light.mode}, not ${asked.mode}`] : []),
    ...(asked.color !== undefined && asked.color.toLowerCase() !== light.color ? [`colour ${light.color === '' ? 'none' : light.color}, not ${asked.color.toLowerCase()}`] : []),
    ...(asked.brightness !== undefined && asked.brightness !== light.brightness ? [`brightness ${light.brightness}, not ${asked.brightness}`] : []),
  ];
}

const hexOf = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** An id no other command of the station has: what tells this command's answer from another's. */
function newCommandId(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(8));
}

/** A lamp as one entry of its queue tells of it; null for an entry that is no reading of a lamp. */
function lampIn(queueId: string, data: Uint8Array): LampFacts | null {
  try {
    return readLamp(queueId, wifi_lamp.RxEnvelope.decode(data) as unknown as Record<string, unknown>);
  } catch {
    return null;
  }
}

/**
 * Sets a lamp's light and waits for what became of it. Refused, with nothing
 * sent, where the lamp is not there, what is asked is no light the lamp has,
 * the station is away, a person has not given leave, or the station could
 * not reach the lamp when it last tried.
 */
export async function setLight(station: LampStation, asked: LightAsked, timing: LampTiming = TIMING, commandId: Uint8Array = newCommandId()): Promise<LightOutcome> {
  const refused = (problem: string): LightOutcome => ({ ok: false, problem, sent: false });
  const found = lampNamed(station.facts(), asked.lamp);
  if ('problem' in found) {
    return refused(found.problem);
  }
  const lamp = found.lamp;
  const wrong = lightProblem(lamp, asked);
  if (wrong !== null) {
    return refused(wrong);
  }
  if (!station.live()) {
    return refused('the station is not connected, or its readings have stopped');
  }
  if (!station.allowed()) {
    return refused('motion is not allowed for this site; a person must turn it on in the console');
  }
  // Where the lamp's queue stands before the command: what is written after this is the command's, or newer than it.
  const id = hexOf(commandId);
  const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));
  let after: bigint;
  let latest = lamp;
  try {
    const newest = (await station.entriesAfter(lamp.id, null)).at(-1);
    if (!newest) {
      return refused(`the station has recorded nothing of lamp ${lamp.address}`);
    }
    after = newest.id;
    latest = lampIn(lamp.id, newest.data) ?? lamp;
  } catch (error) {
    return refused(`the queue of lamp ${lamp.address} could not be read: ${said(error)}`);
  }
  if (!latest.online) {
    return refused(`the station could not reach lamp ${lamp.address} when it last tried${latest.error ? ` (${latest.error})` : ''}`);
  }
  const was = latest.light ? lightOf(latest.light) : null;
  try {
    await station.enqueue(lampCommandsQueue(lamp), [lightPack(lamp.address, asked, commandId)]);
  } catch (error) {
    return refused(`the station did not take the command: ${said(error)}`);
  }

  // The driver's entry that it took the command, then what became of it: each is the entry with the command's id.
  const until = Date.now() + timing.replyMs;
  let taken = false;
  let unread: string | null = null;
  for (;;) {
    try {
      // oxlint-disable-next-line no-await-in-loop
      const entries = await station.entriesAfter(lamp.id, after);
      unread = null;
      for (const entry of entries) {
        after = entry.id;
        const now = lampIn(lamp.id, entry.data);
        if (!now) {
          continue;
        }
        latest = now;
        if (now.command !== id) {
          continue;
        }
        if (now.signal === 'success' && now.light) {
          const light = lightOf(now.light);
          const changed = was === null || was.mode !== light.mode || was.color !== light.color || was.brightness !== light.brightness;
          const differs = unlike(asked, light);
          const words = [
            changed ? `the light of lamp ${lamp.address} is ${lightBecame(was, light)}` : `the light of lamp ${lamp.address} was already ${lightSaid(light)}`,
            ...(differs.length === 0 ? [] : [`the lamp took the command and reads ${differs.join(', ')}`]),
          ].join('; ');
          return { ok: true, result: { lamp: lamp.address, was, light, changed, said: words } };
        }
        if (now.signal === 'rejected') {
          return { ok: false, sent: true, problem: `the station rejected the command${now.error ? `: ${now.error}` : ''}` };
        }
        if (now.signal === 'failed') {
          return { ok: false, sent: true, problem: `lamp ${lamp.address} did not take the command${now.error ? `: ${now.error}` : ''}` };
        }
        taken = true;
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
  const reads = latest.light ? `its light reads ${lightSaid(lightOf(latest.light))}` : 'the station has no reading of its light';
  return {
    ok: false,
    sent: true,
    problem:
      unread !== null
        ? `the command was sent, and the queue of lamp ${lamp.address} could not be read for its answer: ${unread}`
        : `${taken ? 'the station took the command, and recorded no answer to it' : 'the command was sent, and the station recorded nothing of it'} in ${waited}; ${latest.online ? '' : `the station cannot reach lamp ${lamp.address}, and `}${reads}`,
  };
}
