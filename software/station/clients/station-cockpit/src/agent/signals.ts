/**
 * What an agent may ask of a site's signals: which of them the site's
 * `signals` component shows as lanes, and what each was over a stretch of
 * the site's recording. A servo's reading is a signal here like any other,
 * named by its id, or in the bench's words by its robot, its joint and its
 * field (`names.ts`), or by its bus, motor and field: the person at the
 * screen names it by its row in the Signals list.
 *
 * The history is read back from the station as the window's own is: the
 * index sampled once over the stretch, and each queue read once at those
 * samples (`loadWindow`, through the site's `SignalWorld`). A station goes on
 * walking a read after a client has stopped waiting, so a site's reads go one
 * at a time. Every moment an agent gives or is given is on the console's
 * clock, as `sites.seek` takes it, so a moment found here can be sought there.
 */

import { busNamed } from '../bench/motion.ts';
import { formatDuration } from '../lib/format.ts';
import type { SignalInfo } from '../session/catalogue.ts';
import { SERVO_FIELDS, type ServoField } from '../session/readings.ts';
import type { SeriesSlice, WindowData } from '../timeline/history.ts';
import { onConsoleClock, onStationClock } from '../timeline/merge.ts';
import { asAgent, receiptAnswer, type AgentAnswer, type SignalWorld, type SiteWorld, type World } from './methods.ts';
import { anglesFor, degreesSaid, jointNamed, jointOfMotor, readingNamed, robotNamed, robotOfBus, signalLabel } from './names.ts';
import type { Problem } from './problems.ts';
import { detailAsked, whereSaid, wrongIn } from './reads.ts';

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string, problems?: string[]): AgentAnswer => ({ ok: false, error: problems && problems.length > 0 ? { message, problems } : { message } });

/**
 * How many samples a read of history takes where nothing is said, and the
 * fewest and most it may be asked for. Each sample is a read of the index and
 * of each queue, and the queue's are the dear ones: on a real bench, through
 * the console, 30 samples of its servo record took 4 to 6 s and 60 took 7 to
 * 9 s, once more than 15 s where it met the timeline's own read of the
 * overview, and an answer is waited for 15 s. At 240, the first limit, a read
 * of minutes of servo record ran past that and was left running on the station.
 */
export const HISTORY_SAMPLES = { default: 30, least: 2, most: 60 } as const;
/** The most signals one read of history takes: as many as a site has lanes. */
const MOST_SIGNALS = 8;
/** How many of a signal's largest changes an answer says. */
const MOST_STEPS = 5;

/** What a call is told a signal may be, where what it named is none of them. */
const SIGNAL_FORM = 'a signal is its id or the name its lane shows, or a servo\'s reading as { "robot", "joint", "field"? } or { "bus", "motor", "field"? }';
/** What a servo's reading is named by in the bench's words, where a call said only part of it. */
const READING_FORM =
  'a servo\'s reading is named by "robot" (the robot\'s label or its key) and "joint" (the joint\'s name in its description, or its number counted from 1 at the base), with "field" where it is not the position';
/** The fields that name one servo's reading among a call's own. */
const READING_FIELDS = ['robot', 'joint', 'field'] as const;

/** The words for a site a call names and the console does not show. */
function noSite(world: World, site?: string): string {
  const sites = world.sites().map((entry) => entry.id);
  return site === undefined
    ? 'the console has no site attached; attach a station first'
    : `there is no site ${JSON.stringify(site)}; the console shows ${sites.join(', ') || 'none'}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isWhole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/** What a call's fields are, where it has one it does not take: said, with those it does. */
function unexpected(asked: Record<string, unknown>, method: string, takes: readonly string[]): string | null {
  const unknown = Object.keys(asked).filter((field) => !takes.includes(field));
  return unknown.length === 0 ? null : `${method} takes ${takes.map((field) => `"${field}"`).join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`;
}

/** Whether a call names one servo's reading among its own fields, by "robot", "joint" and "field". */
const namesReading = (asked: Record<string, unknown>): boolean => READING_FIELDS.some((field) => asked[field] !== undefined);

/**
 * The signals a call names, as it names them: "signal" for one, "signals"
 * for several, or one servo's reading by "robot", "joint" and "field" among
 * the call's own fields.
 */
function namesIn(asked: Record<string, unknown>, method: string): unknown[] | string {
  if (namesReading(asked)) {
    if (asked.signal !== undefined || asked.signals !== undefined) {
      return `${method} names one servo's reading by "robot", "joint" and "field", or its signals as "signal" or "signals"; not both`;
    }
    if (asked.robot === undefined || asked.joint === undefined) {
      return READING_FORM;
    }
    return [{ robot: asked.robot, joint: asked.joint, ...(asked.field === undefined ? {} : { field: asked.field }) }];
  }
  if (asked.signal !== undefined && asked.signals !== undefined) {
    return `${method} takes "signal" or "signals", not both`;
  }
  const named = asked.signals ?? asked.signal;
  if (named === undefined || (Array.isArray(named) && named.length === 0)) {
    return `${method} names its signals: "signals" is a list of them, "signal" one, or "robot", "joint" and "field" one servo's reading; ${SIGNAL_FORM}`;
  }
  return Array.isArray(named) ? named : [named];
}

/** A servo's reading on the site, by the bus it is read off (as the bench keys it), its motor and its field. */
function servoReading(at: SiteWorld, bus: string, motor: number, field: ServoField): { id: string } | { problem: string } {
  const found = at.signals().find((signal) => signal.servo?.bus === bus && signal.servo.motor === motor && signal.servo.field === field);
  if (found.length > 0) {
    return { id: found[0]!.id };
  }
  const motors = [...new Set(at.signals().find((signal) => signal.servo?.bus === bus).map((signal) => signal.servo!.motor))].sort((a, b) => a - b);
  return {
    problem: `the console has seen no ${field} of motor ${motor} on bus ${bus}; ${motors.length === 0 ? 'it has seen no motor report there' : `the motors it has seen there are ${motors.join(', ')}`}`,
  };
}

/**
 * The signal a call names: by its id (or, where one signal answers to it, by
 * its path, the name the Signals list shows it by or the name its lane
 * does), or a servo's reading by its robot and joint, or by its bus and
 * motor; the field is its position where none is said. What names none is
 * said in words.
 */
export function signalNamed(raw: unknown, at: SiteWorld): { id: string } | { problem: string } {
  const signals = at.signals();
  if (typeof raw === 'string') {
    const name = raw.trim();
    const byId = signals.find((signal) => signal.id === name);
    if (byId.length > 0) {
      return { id: byId[0]!.id };
    }
    const robots = at.servos().robots();
    const byName = signals.find((signal) => signal.path === name || signal.label === name || signalLabel(signal, robots) === name);
    if (byName.length === 1) {
      return { id: byName[0]!.id };
    }
    if (byName.length > 1) {
      return { problem: `${JSON.stringify(name)} is the name of ${byName.length} signals on site ${at.id}; name one by its id: ${byName.map((signal) => signal.id).join(', ')}` };
    }
    return { problem: `the console has seen no signal ${JSON.stringify(name)} on site ${at.id}; console.describe lists its signals, and its servos a bus at a time` };
  }
  if (!isRecord(raw)) {
    return { problem: `${JSON.stringify(raw)} is no signal: ${SIGNAL_FORM}` };
  }
  const wrong = unexpected(raw, 'a servo\'s reading', ['bus', 'motor', 'robot', 'joint', 'field']);
  if (wrong) {
    return { problem: wrong };
  }
  const field = raw.field ?? 'position';
  if (typeof field !== 'string' || !(SERVO_FIELDS as readonly string[]).includes(field)) {
    return { problem: `"field" is what is read off the servo: ${SERVO_FIELDS.join(', ')}` };
  }
  const byRobot = raw.robot !== undefined || raw.joint !== undefined;
  if (byRobot && (raw.bus !== undefined || raw.motor !== undefined)) {
    return { problem: 'a servo\'s reading is named by "bus" and "motor", or by "robot" and "joint"; not both' };
  }
  if (byRobot) {
    if (raw.robot === undefined || raw.joint === undefined) {
      return { problem: READING_FORM };
    }
    const named = readingNamed(raw, at.servos().robots(), signals.find((signal) => signal.servo !== undefined), at.id);
    return 'problem' in named ? named : { id: named.id };
  }
  if (typeof raw.bus !== 'string' || raw.bus.trim() === '' || !isWhole(raw.motor) || raw.motor < 0) {
    return { problem: '"bus" is the adapter serial (or the bus key or port) servos.list shows, and "motor" the servo\'s id on it, a whole number' };
  }
  const bus = busNamed(at.servos().facts(), raw.bus.trim());
  if ('problem' in bus) {
    return bus;
  }
  return servoReading(at, bus.bus.key, raw.motor, field as ServoField);
}

/** Every signal a call names, as ids, and what of it named none. */
function idsNamed(names: unknown[], at: SiteWorld): { ids: string[]; problems: string[] } {
  const ids: string[] = [];
  const problems: string[] = [];
  for (const raw of names) {
    const named = signalNamed(raw, at);
    if ('problem' in named) {
      problems.push(named.problem);
    } else if (!ids.includes(named.id)) {
      ids.push(named.id);
    }
  }
  return { ids, problems };
}

/**
 * A signal as an agent is told of it: its id, its name as its lane shows it
 * and its unit, and for a servo's reading the bus, motor and field, with the
 * robot and joint where the bench knows them.
 */
function signalSaid(info: SignalInfo | undefined, id: string, at: SiteWorld): Record<string, unknown> {
  if (!info) {
    return { id };
  }
  const servo = info.servo;
  const robots = at.servos().robots();
  const robot = servo ? robots.find((entry) => entry.key === `bus:${servo.bus}`) : undefined;
  const joint = servo && robot ? robot.jointMotors.indexOf(servo.motor) : -1;
  return {
    id,
    ...(info.label === undefined ? {} : { label: signalLabel(info, robots) }),
    ...(info.unit === undefined ? {} : { unit: info.unit }),
    ...(servo ? { servo: { bus: servo.bus, motor: servo.motor, field: servo.field, ...(robot && joint >= 0 ? { robot: robot.key, joint: joint + 1 } : {}) } } : {}),
  };
}

/** One signal by its id, as the console has seen it on the site. */
const infoOf = (at: SiteWorld, id: string): SignalInfo | undefined => at.signals().find((signal) => signal.id === id)[0];

/** What a signal is called in words: what its lane shows it by (a servo's reading in the bench's words), or its path. */
const nameOf = (at: SiteWorld, id: string): string => {
  const info = infoOf(at, id);
  return info ? signalLabel(info, at.servos().robots()) : id;
};

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, index) => id === b[index]);

/** Makes signals lanes of the site's `signals` component, after the ones there are; with "only", in their place. */
function pin(params: unknown, world: World, at: SiteWorld): AgentAnswer {
  const asked = isRecord(params) ? params : {};
  const wrong = unexpected(asked, 'signals.pin', ['signals', 'signal', ...READING_FIELDS, 'only']);
  if (wrong) {
    return fail(wrong);
  }
  if (asked.only !== undefined && typeof asked.only !== 'boolean') {
    return fail('"only" is true to take every other lane away, or false');
  }
  const names = namesIn(asked, 'signals.pin');
  if (typeof names === 'string') {
    return fail(names);
  }
  const { ids, problems } = idsNamed(names, at);
  // Nothing named a signal: the lanes stay as they are, even where "only" would have taken them away.
  if (ids.length === 0) {
    return fail('no lane was changed', problems);
  }
  const signals = at.signals();
  const before = signals.lanes();
  const chosen = signals.automatic();
  // The lanes taken away and the ones made are one change.
  const { receipt } = asAgent(world, () => {
    if (asked.only === true) {
      for (const id of before) {
        signals.unpin(id);
      }
    }
    for (const id of ids) {
      if (signals.lanes().includes(id)) {
        problems.push(`${nameOf(at, id)} is a lane already`);
      } else if (signals.lanes().length >= signals.room) {
        problems.push(`there is no room for ${nameOf(at, id)}: a site shows ${signals.room} lanes at most; unpin one first`);
      } else if (!signals.pin(id)) {
        problems.push(`${nameOf(at, id)} could not be made a lane`);
      }
    }
    // The console's own lanes stay beside the ones pinned, kept from now on as if said: an agent that meant these alone was not told.
    const kept = before.filter((id) => signals.lanes().includes(id));
    if (chosen && asked.only !== true && kept.length > 0 && !sameList(before, signals.lanes())) {
      world.changes().record({
        site: at.id,
        said: `the ${kept.length === 1 ? 'lane' : `${kept.length} lanes`} the console chose stay${kept.length === 1 ? 's' : ''} beside them, as said from now on: ${kept.map((id) => nameOf(at, id)).join(', ')}; "only": true shows the ones named alone`,
      });
    }
  });
  if (sameList(before, signals.lanes())) {
    return fail(asked.only === true ? 'no lane was changed: the site shows these lanes already' : 'no lane was changed', problems);
  }
  // The lanes as they stand are read with `console.describe`.
  return receiptAnswer(receipt, problems.length > 0 ? { problems } : {});
}

/**
 * Takes lanes off the site's `signals` component, the ones named. With no
 * signal named the lanes are left to the console again, which chooses them
 * anew; an empty list is not that, and is refused: a list that came out
 * empty was meant to name something.
 */
function unpin(params: unknown, world: World, at: SiteWorld): AgentAnswer {
  const asked = isRecord(params) ? params : {};
  const wrong = unexpected(asked, 'signals.unpin', ['signals', 'signal', ...READING_FIELDS]);
  if (wrong) {
    return fail(wrong);
  }
  if (asked.signal === undefined && asked.signals === undefined && !namesReading(asked)) {
    // Lanes that are the console's choice already alter nothing, and are answered as any call that alters nothing.
    return receiptAnswer(asAgent(world, () => at.signals().leaveToConsole()).receipt);
  }
  if (Array.isArray(asked.signals) && asked.signals.length === 0) {
    return fail('"signals" is an empty list, which names no lane: name the lanes to take off, or leave it out for the lanes to be the console\'s choice again');
  }
  const names = namesIn(asked, 'signals.unpin');
  if (typeof names === 'string') {
    return fail(names);
  }
  const { ids, problems } = idsNamed(names, at);
  const signals = at.signals();
  const before = signals.lanes();
  const { receipt } = asAgent(world, () => {
    for (const id of ids) {
      if (signals.lanes().includes(id)) {
        signals.unpin(id);
      } else {
        problems.push(`${nameOf(at, id)} is not a lane`);
      }
    }
  });
  if (sameList(before, signals.lanes())) {
    return fail('no lane was changed', problems);
  }
  return receiptAnswer(receipt, problems.length > 0 ? { problems } : {});
}

/** A site's reads of history on their way, the last of them by site: the next waits for it. */
const reading = new Map<string, Promise<void>>();

/** How long a read is kept, once it is in, for the same call asked again. */
export const KEPT_READ_MS = 60_000;
type KeptRead = { plan: ReturnType<typeof readPlan>; data: Promise<WindowData>; inAt: number | null };
/**
 * Each site's reads by the call that asked for them. On a real bench a read
 * now and then took longer than an answer is waited for (15 s); it went on,
 * as the station walks a read through whoever waits, and the agent asked
 * again: the same read queued behind itself, twice the station's work, and
 * the answer later still. The same call asked again while its read is on its
 * way, or within `KEPT_READ_MS` of its coming in, is answered from that read.
 */
const keptReads = new WeakMap<SignalWorld, Map<string, KeptRead>>();

/**
 * `untilIn` is for a stretch that ends now (`ago`): asked again while its
 * read is on its way it is answered from that read, and once the read is in
 * it is read anew, since now has moved on.
 */
function keptRead(signals: SignalWorld, key: string, read: () => KeptRead, untilIn = false): KeptRead {
  const reads = keptReads.get(signals) ?? new Map<string, KeptRead>();
  keptReads.set(signals, reads);
  const now = Date.now();
  for (const [asked, kept] of reads) {
    if (kept.inAt !== null && now - kept.inAt > KEPT_READ_MS) {
      reads.delete(asked);
    }
  }
  const kept = reads.get(key);
  if (kept && !(untilIn && kept.inAt !== null)) {
    return kept;
  }
  const fresh = read();
  reads.set(key, fresh);
  // A read that failed is not kept: asked again, it is read again.
  fresh.data.then(
    () => {
      fresh.inAt = Date.now();
    },
    () => {
      if (reads.get(key) === fresh) {
        reads.delete(key);
      }
    },
  );
  return fresh;
}

/**
 * Runs a read of a site's history once the one before it is done: a station
 * walks each read through, and goes on walking after a client has stopped
 * waiting, so an agent's calls made at once are read one after another.
 */
export async function oneAtATime<T>(site: string, work: () => Promise<T>): Promise<T> {
  const before = reading.get(site) ?? Promise.resolve();
  const mine = before.then(work);
  const done = mine.then(
    () => undefined,
    () => undefined,
  );
  reading.set(site, done);
  try {
    return await mine;
  } finally {
    if (reading.get(site) === done) {
      reading.delete(site);
    }
  }
}

/** A value as it was recorded, as many digits as a lane's sample holds (a 32-bit float's). */
const valueSaid = (value: number): number => Number(value.toPrecision(7));

/** A sample: its moment and its value, and for a joint's position the angle by the description that value is, null where the value is. */
type Sample = [atMs: number, value: number | null] | [atMs: number, value: number | null, degrees: number | null];
/** A value and when it was, with the angle by the description it is where the signal is a joint's position. */
type Moment = { atMs: number; value: number; valueDeg?: number };
/** A change between two recorded samples: the moments and the frames it fell between, and the value either side, with the angles by the description they are where the signal is a joint's position. */
type Step = { fromMs: number; toMs: number; fromFrame: number; toFrame: number; from: number; to: number; fromDeg?: number; toDeg?: number };

/** What one signal was over the samples read, as `seriesSaid` tells it. */
export interface SeriesSaid {
  /** Each sample on the console's clock, its value null where none was recorded. */
  samples: Sample[];
  /**
   * How many samples hold a value, the first and last of them, and the sample
   * before the first, which held nothing (`beganAfter`; null where the first
   * sample held one): a station may keep a queue for less time than its index,
   * so a long stretch can hold a signal only at its end, and its record began
   * between those two.
   */
  recorded: { samples: number; fromMs: number; toMs: number; fromFrame: number; toFrame: number; beganAfter: { atMs: number; frame: number } | null } | null;
  first: Moment | null;
  last: Moment | null;
  least: Moment | null;
  most: Moment | null;
  /** The first change and the last: when it began to move, and when it came to rest. */
  firstChange: Step | null;
  lastChange: Step | null;
  /** Its largest changes, in the order they happened. */
  steps: Step[];
}

/**
 * What one signal was over the samples read: each sample on the console's
 * clock, the first and the last value, the least and the most and when
 * each was, its first and last change, and its largest changes, each change
 * with the two moments and the two frames it fell between. `angle`, given
 * for a joint's position, is the angle by the description of a value: every
 * value is then given with its angle beside it.
 */
export function seriesSaid(slice: SeriesSlice | undefined, frames: readonly bigint[], offsetMs: number, angle?: (value: number) => number): SeriesSaid {
  const samples: Sample[] = [];
  const recorded: Array<Moment & { frame: number }> = [];
  // The last sample that held nothing before the first that held something.
  let empty: { atMs: number; frame: number } | null = null;
  if (slice) {
    for (let index = 0; index < slice.times.length; index += 1) {
      const time = slice.times[index]!;
      if (!Number.isFinite(time)) {
        continue;
      }
      const atMs = Math.round(onConsoleClock(time, offsetMs));
      const value = Number.isFinite(slice.values[index]!) ? valueSaid(slice.values[index]!) : null;
      const frame = Number(frames[index] ?? -1n);
      samples.push(angle ? [atMs, value, value === null ? null : angle(value)] : [atMs, value]);
      if (value !== null) {
        recorded.push({ atMs, value, frame });
      } else if (recorded.length === 0) {
        empty = { atMs, frame };
      }
    }
  }
  const moment = (found: Moment | undefined): Moment | null => (found ? { atMs: found.atMs, value: found.value, ...(angle ? { valueDeg: angle(found.value) } : {}) } : null);
  let least: Moment | undefined;
  let most: Moment | undefined;
  for (const found of recorded) {
    if (least === undefined || found.value < least.value) {
      least = found;
    }
    if (most === undefined || found.value > most.value) {
      most = found;
    }
  }
  // A change is between two recorded samples, a gap between them or not: it happened somewhere between the two.
  const changes: Step[] = [];
  for (let index = 1; index < recorded.length; index += 1) {
    const a = recorded[index - 1]!;
    const b = recorded[index]!;
    if (a.value !== b.value) {
      changes.push({ fromMs: a.atMs, toMs: b.atMs, fromFrame: a.frame, toFrame: b.frame, from: a.value, to: b.value, ...(angle ? { fromDeg: angle(a.value), toDeg: angle(b.value) } : {}) });
    }
  }
  const steps = [...changes]
    .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from) || a.fromMs - b.fromMs)
    .slice(0, MOST_STEPS)
    .sort((a, b) => a.fromMs - b.fromMs);
  const earliest = recorded[0];
  const latest = recorded.at(-1);
  return {
    samples,
    recorded:
      earliest && latest
        ? { samples: recorded.length, fromMs: earliest.atMs, toMs: latest.atMs, fromFrame: earliest.frame, toFrame: latest.frame, beganAfter: empty }
        : null,
    first: moment(recorded[0]),
    last: moment(recorded.at(-1)),
    least: moment(least),
    most: moment(most),
    firstChange: changes[0] ?? null,
    lastChange: changes.at(-1) ?? null,
    steps,
  };
}

/**
 * The read that takes in both frames asked for, `samples` at most, evenly
 * spaced. `History.sampleIndex` steps a whole number of frames and stops
 * short of the last frame where the span is not a multiple of its samples, so
 * a change found between two samples could fall outside the next read of
 * that stretch. The samples are laid to end on the last frame, beginning at
 * or before the first; where that would begin before the recording, to begin
 * on the first, ending at or past the last; and where neither fits (the whole
 * recording, near enough), to end on the newest frame, the oldest few frames,
 * fewer than a step, left unread.
 */
export function readPlan(first: bigint, last: bigint, samples: number, recording: { first: bigint; last: bigint }): { from: bigint; to: bigint; samples: number; step: bigint } {
  const across = last - first;
  const step = across <= 0n ? 1n : (across + BigInt(samples - 2)) / BigInt(samples - 1);
  let count = Number((across + step - 1n) / step) + 1;
  const reach = step * BigInt(count - 1);
  let from: bigint;
  if (last - reach >= recording.first) {
    from = last - reach;
  } else if (first + reach <= recording.last) {
    from = first;
  } else {
    from = last - step * ((last - recording.first) / step);
    count = Number((last - from) / step) + 1;
  }
  // `sampleIndex` takes the span over the samples as its step: a span of `count` steps gives `count` samples, `step` apart.
  return { from, to: from + step * BigInt(count) - 1n, samples: count, step };
}

/** A value with its unit, as a sentence says it. */
const withUnit = (value: number, unit: string | undefined): string => (unit ? `${value} ${unit}` : String(value));

/** A value as a sentence says it: with its unit, and with the angle by the description it is where it has one. */
const valueWords = (moment: Moment, unit: string | undefined): string => `${withUnit(moment.value, unit)}${moment.valueDeg === undefined ? '' : ` (${degreesSaid(moment.valueDeg)})`}`;

/** A change in words: from what to what, with the angles where they are said, between which moments and frames, and whether those are neighbours. */
function changeWords(step: Step, unit: string | undefined): string {
  const frames = step.toFrame - step.fromFrame <= 1 ? `neighbouring frames ${step.fromFrame} and ${step.toFrame}` : `frames ${step.fromFrame} and ${step.toFrame}`;
  const angles = step.fromDeg === undefined || step.toDeg === undefined ? '' : ` (${degreesSaid(step.fromDeg)} to ${degreesSaid(step.toDeg)})`;
  return `${step.from} to ${withUnit(step.to, unit)}${angles}, between ${step.fromMs} and ${step.toMs} (${frames})`;
}

/**
 * How a signal's values are angles: for a servo's position of a joint the
 * console has a description of, the angle by the description each position
 * is, or why the joint has none; null for any other signal, a joint with no
 * description among them, whose values are only themselves.
 */
function anglesOfSignal(info: SignalInfo | undefined, at: SiteWorld): ((position: number) => number) | { why: string } | null {
  const servo = info?.servo;
  if (!servo || servo.field !== 'position') {
    return null;
  }
  const robot = robotOfBus(servo.bus, at.servos().robots());
  const joint = robot ? jointOfMotor(servo.motor, robot) : null;
  return joint === null || joint.mirror === null ? null : anglesFor(joint);
}

/** What a signal's history says, in a sentence: what it did, and where to look next. */
function historyWords(name: string, unit: string | undefined, said: SeriesSaid): string {
  const recorded = said.recorded;
  if (recorded === null || said.first === null || said.last === null || said.least === null || said.most === null) {
    return said.samples.length === 0 ? `${name}: none of the samples recorded it` : `${name}: none of the ${said.samples.length} samples recorded it`;
  }
  // Said first where some samples hold nothing: "in every sample" of a signal kept for the last minutes of a day was one value said of a day.
  // And where its record began, which the agent reads next: from the first frame that held something there was one frame.
  const partly = recorded.samples < said.samples.length;
  const began = recorded.beganAfter
    ? `, none at or before ${recorded.beganAfter.atMs} (frame ${recorded.beganAfter.frame}): read from frame ${recorded.beganAfter.frame} on to see where its record begins`
    : '';
  const coverage = !partly
    ? ''
    : recorded.samples === 1
      ? `recorded in 1 of ${said.samples.length} samples, at ${recorded.fromMs} (frame ${recorded.fromFrame})${began}; `
      : `recorded in ${recorded.samples} of ${said.samples.length} samples, from ${recorded.fromMs} to ${recorded.toMs} (frames ${recorded.fromFrame} to ${recorded.toFrame})${began}; `;
  if (recorded.samples === 1) {
    return `${name}: ${coverage}${valueWords(said.first, unit)}`;
  }
  if (said.firstChange === null || said.lastChange === null || said.steps.length === 0) {
    return `${name}: ${coverage}${valueWords(said.first, unit)} in ${partly ? 'each of them' : 'every sample'}; a change that came and went between two samples is not seen, so read a shorter stretch to look closer`;
  }
  const largest = said.steps.reduce((best, step) => (Math.abs(step.to - step.from) > Math.abs(best.to - best.from) ? step : best));
  const told = [`it first changed ${changeWords(said.firstChange, unit)}`];
  if (largest !== said.firstChange) {
    told.push(`most ${changeWords(largest, unit)}`);
  }
  if (said.lastChange !== said.firstChange && said.lastChange !== largest) {
    told.push(`last ${changeWords(said.lastChange, unit)}`);
  }
  const closer = [said.firstChange, largest, said.lastChange].some((step) => step.toFrame - step.fromFrame > 1)
    ? 'read a change\'s frames again to find it closer'
    : 'sites.seek to a change\'s second moment shows it just after';
  return (
    `${name}: ${coverage}${valueWords(said.first, unit)} at first and ${valueWords(said.last, unit)} at last, ` +
    `the least ${valueWords(said.least, unit)} at ${said.least.atMs} and the most ${valueWords(said.most, unit)} at ${said.most.atMs}; ` +
    `${told.join('; ')}; ${closer}`
  );
}

/** A frame as a call names it: a whole number, or its digits as text; null where it is neither. */
function frameOf(value: unknown): bigint | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return BigInt(value);
  }
  return typeof value === 'string' && /^\d+$/.test(value.trim()) ? BigInt(value.trim()) : null;
}

/**
 * What is wrong where a read of history looked: with the joint whose reading
 * it named by "robot" and "joint", and else with the site's station alone,
 * which is all a signal's record hangs on. A robot or a joint that names
 * nothing is refused with what there is, as the read itself refuses it.
 */
function wrongWhere(asked: Record<string, unknown>, at: SiteWorld, world: World): { wrong: Problem[]; said: string } | { refused: string } {
  const robot = asked.robot === undefined ? null : robotNamed(asked.robot, at.servos().robots(), at.id);
  if (robot && 'problem' in robot) {
    return { refused: robot.problem };
  }
  const joint = robot && asked.joint !== undefined ? jointNamed(asked.joint, robot.robot) : null;
  if (joint && 'problem' in joint) {
    return { refused: joint.problem };
  }
  if (robot && joint) {
    const scope = { at, robot: robot.robot, joint: joint.joint };
    return wrongIn(world, scope, whereSaid(scope, 'on'), ['robot', 'joint']);
  }
  return wrongIn(world, { at, robot: null, joint: null }, `with the station of site ${at.id}`, []);
}

/**
 * Reads back what signals were over a stretch of the site's recording, said
 * by moments on the console's clock, by frames, or as seconds before now
 * (`ago`, counted on the console's clock as the call is made, as
 * `sites.seek` counts them, and read from then until now). The summary is the sentence of each signal,
 * and beside it the signal's first, last, least and most value and its
 * first and last change; in full, its samples too, its largest changes and
 * where in the stretch it was recorded. A servo's position of a joint the
 * console has a description of is given in degrees by the description beside
 * every value in ticks, in the sentence too; where the joint has no angle,
 * why is said in their place. The problems are only what is wrong where it
 * would read, and nothing is read for them.
 */
async function history(params: unknown, at: SiteWorld, world: World): Promise<AgentAnswer> {
  const asked = isRecord(params) ? params : {};
  const wrong = unexpected(asked, 'signals.history', ['signals', 'signal', ...READING_FIELDS, 'ago', 'fromMs', 'toMs', 'fromFrame', 'toFrame', 'samples', 'detail']);
  if (wrong) {
    return fail(wrong);
  }
  const level = detailAsked(asked);
  if ('refused' in level) {
    return fail(level.refused);
  }
  if (level.detail === 'problems') {
    const troubles = wrongWhere(asked, at, world);
    return 'refused' in troubles ? fail(troubles.refused) : ok({ words: troubles.said, site: at.id, wrong: troubles.wrong });
  }
  const names = namesIn(asked, 'signals.history');
  if (typeof names === 'string') {
    return fail(names);
  }
  if (names.length > MOST_SIGNALS) {
    return fail(`one read takes ${MOST_SIGNALS} signals at most; ask for the rest in another`);
  }
  const count = asked.samples ?? HISTORY_SAMPLES.default;
  if (!isWhole(count) || count < HISTORY_SAMPLES.least || count > HISTORY_SAMPLES.most) {
    return fail(`"samples" is how many moments to read, a whole number from ${HISTORY_SAMPLES.least} to ${HISTORY_SAMPLES.most}`);
  }
  const byFrame = asked.fromFrame !== undefined || asked.toFrame !== undefined;
  const byMoment = asked.fromMs !== undefined || asked.toMs !== undefined;
  const ago = asked.ago;
  if ([byFrame, byMoment, ago !== undefined].filter(Boolean).length > 1) {
    return fail('a stretch is said by "ago", or by "fromMs" and "toMs", or by "fromFrame" and "toFrame"; not by two of them');
  }
  if (ago !== undefined && (typeof ago !== 'number' || !Number.isFinite(ago) || ago <= 0)) {
    return fail('"ago" is how long before now the stretch begins, in seconds: more than 0; it is read from then until now');
  }
  for (const field of ['fromMs', 'toMs'] as const) {
    if (asked[field] !== undefined && (typeof asked[field] !== 'number' || !Number.isFinite(asked[field]))) {
      return fail(`"${field}" is a moment on the console's clock, in milliseconds since the epoch, as sites.seek takes it`);
    }
  }
  for (const field of ['fromFrame', 'toFrame'] as const) {
    if (asked[field] !== undefined && frameOf(asked[field]) === null) {
      return fail(`"${field}" is a frame of the recording, a whole number, as a step of an earlier read gives it`);
    }
  }
  const { ids, problems } = idsNamed(names, at);
  if (ids.length === 0) {
    return fail('nothing was read', problems);
  }
  const signals = at.signals();
  const extent = signals.extent();
  if (!extent) {
    return fail(`the shape of site ${at.id}'s recording is still being sampled, and no moment can be found in it yet; console.describe says "extentKnown": true once it can`);
  }
  // The recording is on its station's clock; what an agent says and is told is on the console's, as sites.seek takes it.
  const offsetMs = at.station().recording.clockOffsetMs;
  const offset = offsetMs ?? 0;
  const whole = { startMs: onConsoleClock(extent.startMs, offset), endMs: onConsoleClock(extent.endMs, offset) };
  const recording = { first: extent.frameAt(extent.startMs), last: extent.frameAt(extent.endMs) };
  const recordingSaid = `site ${at.id}'s recording runs from ${Math.round(whole.startMs)} to ${Math.round(whole.endMs)} on the console's clock, frames ${recording.first} to ${recording.last}`;
  let first: bigint;
  let last: bigint;
  if (byFrame) {
    const from = frameOf(asked.fromFrame) ?? recording.first;
    const to = frameOf(asked.toFrame) ?? recording.last;
    if (to < recording.first || from > recording.last) {
      return fail(`nothing was recorded in those frames: ${recordingSaid}`, problems);
    }
    if (to < from) {
      return fail('"toFrame" is a frame at or after "fromFrame"');
    }
    if (from < recording.first || to > recording.last) {
      problems.push(`the stretch asked for reaches past the recording, and only what was recorded is read: ${recordingSaid}`);
    }
    first = from < recording.first ? recording.first : from;
    last = to > recording.last ? recording.last : to;
  } else {
    // Seconds before now are counted on the console's clock as the call is made, as sites.seek counts them; the stretch ends where the recording does, which is now while its station is heard.
    const fromMs = ago === undefined ? ((asked.fromMs as number | undefined) ?? whole.startMs) : world.changes().now() - ago * 1000;
    const toMs = ago === undefined ? ((asked.toMs as number | undefined) ?? whole.endMs) : Math.max(fromMs, whole.endMs);
    if (toMs < whole.startMs || fromMs > whole.endMs) {
      return fail(`nothing was recorded ${ago === undefined ? 'between those moments' : `in the last ${ago} s`}: ${recordingSaid}`, problems);
    }
    if (toMs < fromMs) {
      return fail('"toMs" is a moment at or after "fromMs"');
    }
    if (fromMs < whole.startMs || toMs > whole.endMs) {
      problems.push(`the stretch asked for reaches past the recording, and only what was recorded is read: ${recordingSaid}`);
    }
    // A moment is found in the recording by the timeline's own measure, which is close and not exact: a step's frames are.
    first = extent.frameAt(onStationClock(Math.max(fromMs, whole.startMs), offset));
    last = extent.frameAt(onStationClock(Math.min(toMs, whole.endMs), offset));
  }
  // The call as it was asked: the same call asked again is answered from the same read (`keptRead`).
  const askedAs = JSON.stringify([ids, asked.fromMs ?? null, asked.toMs ?? null, asked.fromFrame ?? null, asked.toFrame ?? null, count, ago ?? null]);
  const kept = keptRead(
    signals,
    askedAs,
    () => {
      const planned = readPlan(first, last, count, recording);
      return { plan: planned, data: oneAtATime(at.id, () => signals.read(ids, planned.from, planned.to, planned.samples)), inAt: null };
    },
    ago !== undefined,
  );
  const plan = kept.plan;
  let data: WindowData;
  try {
    data = await kept.data;
  } catch (error) {
    return fail(`site ${at.id}'s history could not be read: ${error instanceof Error ? error.message : String(error)}`, problems);
  }
  // Every series of one read has the same moments: those of the index samples.
  const times = [...data.series.values()][0]?.times ?? new Float64Array(0);
  const moments = [...times].filter((time) => Number.isFinite(time)).map((time) => Math.round(onConsoleClock(time, offset)));
  const read = moments.length;
  const stepMs = read > 1 ? Math.round((moments[read - 1]! - moments[0]!) / (read - 1)) : 0;
  const framesApart = plan.samples > 1 ? Number(plan.step) : 0;
  const words: string[] = [];
  const told = ids.map((id) => {
    const info = infoOf(at, id);
    // A joint's position is given in degrees by the description beside its ticks, each value with its angle; where the joint has no angle, why is said once.
    const angles = anglesOfSignal(info, at);
    const angle = typeof angles === 'function' ? angles : undefined;
    const noAngle = angles !== null && 'why' in angles ? { noAngle: `no angle by the description: ${angles.why}` } : {};
    const said = seriesSaid(data.series.get(id), data.frames, offset, angle);
    const name = nameOf(at, id);
    words.push(historyWords(angles === null ? name : `${name} (${angle ? 'angles by the description' : noAngle.noAngle})`, info?.unit, said));
    if (level.detail === 'full') {
      return { ...signalSaid(info, id, at), ...noAngle, ...said };
    }
    // The samples are the bulk of an answer, and its largest changes the next: the summary has the sentence, which says the largest,
    // and beside it what the signal is called, its first, last, least and most value and its first and last change.
    const { id: _id, label, unit } = signalSaid(info, id, at);
    return {
      id,
      ...(label === undefined ? {} : { label }),
      ...(unit === undefined ? {} : { unit }),
      ...noAngle,
      first: said.first,
      last: said.last,
      least: said.least,
      most: said.most,
      firstChange: said.firstChange,
      lastChange: said.lastChange,
    };
  });
  // A real station records a frame a millisecond or more often: neighbouring frames were said to be "0ms" apart.
  const span =
    read > 1
      ? `${read} samples from ${moments[0]} to ${moments[read - 1]}, ${stepMs < 1 ? 'under a millisecond' : formatDuration(stepMs)} (${framesApart} frame${framesApart === 1 ? '' : 's'}) apart`
      : read === 1
        ? `one sample, at ${moments[0]}`
        : 'no sample: nothing of these was recorded there';
  // What the read named has been found by now, so what is wrong with it is never refused here.
  const found = level.detail === 'full' ? null : wrongWhere(asked, at, world);
  const troubles = found && 'wrong' in found ? found : null;
  return ok({
    site: at.id,
    fromMs: moments[0] ?? null,
    toMs: moments.at(-1) ?? null,
    clockOffsetMs: offsetMs,
    frames: { first: Number(data.first), last: Number(data.last) },
    samples: read,
    stepMs,
    framesApart,
    signals: told,
    words: [`site ${at.id}: ${span}`, ...words, ...(troubles ? [troubles.said] : [])].join('\n'),
    ...(problems.length > 0 ? { problems } : {}),
    ...(troubles ? { wrong: troubles.wrong } : {}),
  });
}

/** The calls about a site's signals, for the site the call named or the first. */
export async function signalsCall(method: string, params: unknown, world: World, site?: string): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  switch (method) {
    case 'signals.pin':
      return pin(params, world, at);
    case 'signals.unpin':
      return unpin(params, world, at);
    case 'signals.history':
      return history(params, at, world);
    default:
      return fail(`there is no method ${JSON.stringify(method)}`);
  }
}
