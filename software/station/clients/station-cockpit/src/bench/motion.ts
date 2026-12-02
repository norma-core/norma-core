/**
 * A servo moved a little, and let go again, with the guards a person would
 * want between an agent and a bench.
 *
 * The station sends register writes, nothing more: a goal-position write also
 * arms the servo on this firmware, so a move writes the measured pose as the
 * goal first and verifies that the joint did not jump before it asks for a
 * new one. It keeps the move inside the servo's calibrated range, bounds the
 * step, speed, acceleration and torque limit, watches current, temperature,
 * voltage, status and direction while it moves, and nudges out the shortfall
 * the servo's P-control leaves. A station may report only a few times a
 * second, so a joint is taken to be at rest on frames not seen before, and no
 * sooner than the step could have travelled; and each nudge asks a few ticks
 * beyond the goal before it, less than the guard lets a joint pass its mark.
 * Read on every poll, one frame made a joint that had not begun to move look
 * as if it had stopped short, and the nudge asked for the whole step again: on
 * a real lamp each move went up to its own size past its mark. A bus now and
 * then misreads a register for one frame, so temperature and voltage, which
 * change slowly, stop a move only when two fresh frames in a row say so, and a
 * station a moment late is waited for (`quietMs`); current, status and
 * position stop it at the first frame. On success the
 * joint is left holding at the pose it reached; on failure it is stopped where
 * it is and left holding, and what it saw is said. Letting go is a separate
 * call, because a free joint may move under gravity.
 *
 * Nothing here knows a console, a site or an agent: it is given the station's
 * latest facts and a way to enqueue one command pack.
 */

import { commands, drivers, st3215 } from '@normacore/station-client';
import type { BusFacts, MotorFacts, StationFacts } from './facts.ts';
import type { ServoState } from './servo.ts';

/** The bound a person agreed to: small steps, low speeds, and a torque limit well under the servo's own. */
export const MOTION = {
  /** The most ticks one call may ask for: about 5.6 degrees of a servo's turn. */
  mostTicks: 64,
  /** How far inside a calibrated range a target must lie. */
  marginTicks: 8,
  /** How near the mark a joint must settle, in ticks. */
  toleranceTicks: 4,
  /** How far a joint may pass its mark, or go back past where it began, before the move is stopped, in ticks. */
  passTicks: 8,
  /** The most one nudge adds to the goal before it, in ticks: what a P-control leaves is a few, and one nudge stays short of the guard. */
  nudgeMostTicks: 6,
  /** How many frames in a row a joint must read the same, not moving, to be taken to be at rest. */
  stillFrames: 3,
  /**
   * How many fresh frames in a row a slow reading (temperature, voltage) must be past its guard before a move is
   * stopped for it. A station's bus now and then misreads a register for one frame (a lamp servo at 34 C read 53, 57
   * and 62 C, one frame each), and a motor neither heats nor sags and recovers between two frames. Current, status and
   * position are acted on at the first frame.
   */
  confirmFrames: 2,
  /**
   * How long a move goes on through a station whose frames are late, in milliseconds, before it stops for want of
   * them. A station that reports a few times a second is now and then a second and a half late; the joint goes on to
   * the goal it was given meanwhile, a step of at most `mostTicks`.
   */
  quietMs: 3000,
  leastSpeed: 10,
  mostSpeed: 150,
  defaultSpeed: 80,
  leastAcceleration: 1,
  mostAcceleration: 20,
  defaultAcceleration: 6,
  leastTorque: 50,
  mostTorque: 400,
  defaultTorque: 300,
  /** Abort a move when the motor draws more than this, gets hotter than this, or its bus falls below what it needs. */
  currentGuardMa: 800,
  temperatureGuardC: 55,
  /** The lowest a 12 V bus may read, and the lowest a 5 V (leader) bus may. */
  voltageFloor12Decivolts: 110,
  voltageFloor5Decivolts: 45,
  /** A bus below this reads as 5 V; one at or above it, 12 V. */
  voltageClassDecivolts: 90,
  /** A servo configured for at least this maximum voltage is a 12 V one, whatever a sagging bus reads. */
  voltageConfigured12Decivolts: 130,
  /** A servo reading older than this is not acted on; a busy station may report but a few times a second. */
  oldestReadingMs: 1500,
  /** A motor that moved this far while another was driven is named in the answer. */
  otherMovedTicks: 25,
} as const;

export interface MotionTiming {
  /** How long to wait between polls while a joint moves. */
  pollMs: number;
  /** How long to wait for the servo to take torque after the goal is written. */
  armMs: number;
  /** How long to wait after a command pack before the next step. */
  writeMs: number;
  /** The whole time one call may spend moving a joint, nudges included. */
  settleMs: number;
  /** How long to wait for the joint to come to rest at the pose it is to hold. */
  holdMs: number;
  /** How long to wait for a released joint to let go, and then to settle, before saying where it is. */
  releaseMs: number;
  /** How many times to ask beyond the mark for the residual a servo leaves. */
  nudgeLimit: number;
  /**
   * How much of a step's travel time (`travelMs`) to wait before a joint that reads the same is taken to have stopped:
   * 1 for a servo; 0 for a test double that moves the moment it is written to.
   */
  travelScale: number;
}

const TIMING: MotionTiming = { pollMs: 100, armMs: 2000, writeMs: 100, settleMs: 8000, holdMs: 1500, releaseMs: 2000, nudgeLimit: 3, travelScale: 1 };

/** The station as a move needs it: its latest facts, that it is still live, the person's permission, and its command queue. */
export interface MotionStation {
  facts(): StationFacts;
  /** True while the station is connected and its readings have arrived recently. */
  live(): boolean;
  /** How old the station's newest frame is, in milliseconds; null before one has. */
  frameAgeMs(): number | null;
  /** Whether a person currently allows agent motion for the site. */
  allowed(): boolean;
  enqueue(queueId: string, packets: readonly Uint8Array[]): Promise<Uint8Array[]>;
}

export interface MoveAsked {
  /** The bus by its adapter serial, its key, or its port. */
  bus: string;
  motor: number;
  /** An absolute position in the servo's ticks; one of `to` and `by`. */
  to?: number;
  /** A signed step in ticks; one of `to` and `by`. */
  by?: number;
  speed?: number;
  acceleration?: number;
  torque?: number;
}

export interface MovedMotor {
  bus: string;
  motor: number;
  from: number;
  to: number;
  settled: number;
  holding: boolean;
  nudges: number;
  peakCurrent: number;
  temperatureC: number;
  voltageDecivolts: number;
  range: [number, number];
  /** True where the joint was outside its calibrated range and the move was toward it. */
  outside: boolean;
  otherMoved: { id: number; from: number; to: number }[];
  said: string;
}

export interface ReleaseAsked {
  bus: string;
  /** One motor; every motor on the bus where none is named. */
  motor?: number;
}

export interface ReleasedMotor {
  id: number;
  from: number;
  after: number;
  torque: boolean;
  moved: number;
  said: string;
}

export interface ReleasedMotors {
  bus: string;
  motors: ReleasedMotor[];
  said: string;
}

export type MoveOutcome =
  | { ok: true; result: MovedMotor }
  | { ok: false; problem: string; holding?: { motor: number; position: number } };

export type ReleaseOutcome = { ok: true; result: ReleasedMotors } | { ok: false; problem: string };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const byte = (value: number): Uint8Array => Uint8Array.from([value & 0xff]);
const le16 = (value: number): Uint8Array => Uint8Array.from([value & 0xff, (value >> 8) & 0xff]);
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** A distance around the servo's turn, so a move that crosses zero is still a short one. */
function around(a: number, b: number): number {
  let delta = a - b;
  if (delta > 2048) delta -= 4096;
  if (delta < -2048) delta += 4096;
  return delta;
}

/**
 * How long a servo takes to go a number of ticks at a speed (steps a second) and an acceleration (the Feetech unit, a
 * hundred steps a second squared), ramping up and down: an upper bound, since a short step never reaches the speed.
 * Until then a joint that has not moved may not have begun to.
 */
export function travelMs(ticks: number, speed: number, acceleration: number): number {
  const cruise = (Math.abs(ticks) / Math.max(1, speed)) * 1000;
  const ramps = ((2 * Math.max(1, speed)) / (Math.max(1, acceleration) * 100)) * 1000;
  return cruise + ramps;
}

/**
 * What tells one frame of the station's from the next: its id, or its time. A station that says neither is taken to
 * send a new one every poll. A move judges a joint on frames it has not seen: a station may report a few times a
 * second, and the same frame read ten times is one reading, not ten.
 */
function frameOf(facts: StationFacts, poll: number): string {
  if (facts.frameId !== null) {
    return `frame ${facts.frameId}`;
  }
  if (facts.timeMs !== null) {
    return `at ${facts.timeMs}`;
  }
  return `poll ${poll}`;
}

/** The address of a register this file writes. */
const REGISTER = { torque: 0x28, acceleration: 0x29, goal: 0x2a, speed: 0x2e, torqueLimit: 0x30 } as const;

/** One pack of register writes for one bus, in the order the station will make them. */
function writesFor(serial: string, writes: ReadonlyArray<{ motor: number; address: number; value: Uint8Array }>): Uint8Array {
  const pack = commands.StationCommandsPack.encode({
    commands: writes.map((write) => ({
      type: drivers.StationCommandType.STC_ST3215_COMMAND,
      body: st3215.Command.encode({
        targetBusSerial: serial,
        write: { motorId: write.motor, address: write.address, value: write.value },
      }).finish(),
    })),
  }).finish();
  return Uint8Array.from(pack);
}

/** The queue a station's st3215 driver subscribes to for commands: the sibling of its inference queue. */
export function commandsQueueOf(facts: StationFacts): string | null {
  const absolute = facts.queues.find((queue) => queue.id.endsWith('/st3215/inference'));
  const relative = facts.queues.find((queue) => queue.id === 'st3215/inference');
  const id = absolute?.id ?? relative?.id;
  if (!id) {
    return null;
  }
  const at = id.lastIndexOf('/st3215/inference');
  const prefix = at < 0 ? '' : id.slice(0, at);
  return prefix === '' ? 'commands' : `${prefix}/commands`;
}

/** Every bus the station reports, whichever device or port it came from. */
export function busesOf(facts: StationFacts): BusFacts[] {
  return facts.servoDevices.flatMap((device) => device.buses);
}

/** The bus a name points at: its serial, its `adapter|port` key, or its port where that is unique. */
export function busNamed(facts: StationFacts, asked: string): { bus: BusFacts } | { problem: string } {
  const all = busesOf(facts);
  const byKey = all.filter((bus) => bus.key === asked);
  const bySerial = all.filter((bus) => bus.adapter === asked);
  const byPort = all.filter((bus) => bus.port === asked);
  const found = byKey.length > 0 ? byKey : bySerial.length > 0 ? bySerial : byPort;
  if (found.length === 0) {
    return { problem: `there is no servo bus ${JSON.stringify(asked)}; the station has ${all.map((bus) => bus.adapter ?? bus.port).join(', ') || 'none'}` };
  }
  if (found.length > 1) {
    return { problem: `more than one servo bus answers to ${JSON.stringify(asked)}; name it by its adapter serial` };
  }
  return { bus: found[0]! };
}

function motorNamed(bus: BusFacts, id: number): MotorFacts | null {
  return bus.motors.find((motor) => motor.id === id) ?? null;
}

/** The bus and motor as they are in the station's latest frame, by the serial a command targets. */
function sampleOf(facts: StationFacts, serial: string, motorId: number): { bus: BusFacts; motor: MotorFacts } | null {
  const bus = busesOf(facts).find((candidate) => candidate.adapter === serial);
  const motor = bus ? motorNamed(bus, motorId) : null;
  return bus && motor ? { bus, motor } : null;
}

/**
 * A motor at rest at a pose, seen on two frames: one frame can catch a servo in motion through the mark, and the same
 * frame read twice is one sight of it.
 */
async function holdingAt(
  station: MotionStation,
  serial: string,
  motorId: number,
  timing: MotionTiming,
  pose: number,
  deadline: number,
): Promise<MotorFacts | null> {
  let count = 0;
  let poll = 0;
  let seen: string | null = null;
  let facts = station.facts();
  let motor = current(facts, serial, motorId);
  while (Date.now() < deadline) {
    const frame = frameOf(facts, poll);
    if (frame !== seen) {
      seen = frame;
      if (motor?.live && Math.abs(around(motor.live.position, pose)) <= 2) {
        count += 1;
        if (count >= 2) {
          return motor;
        }
      } else {
        count = 0;
      }
    }
    // oxlint-disable-next-line no-await-in-loop
    await sleep(timing.pollMs);
    poll += 1;
    facts = station.facts();
    motor = current(facts, serial, motorId);
  }
  return motor;
}

/**
 * The lowest voltage this motor may run at. A 5 V (leader) bus may run down
 * to 4.5 V and a 12 V one down to 11 V; a servo whose own configured minimum
 * is higher than that floor keeps its own. The class is the live reading,
 * where it is clear, or a maximum the servo is configured for of 13 V or
 * more, which a 5 V leader bus does not carry: a 12 V bus that has sagged
 * below 9 V is still refused.
 */
export function voltageFloorDecivolts(live: ServoState): number {
  const twelve = live.voltageDecivolts >= MOTION.voltageClassDecivolts || (live.voltageMaxDecivolts ?? 0) >= MOTION.voltageConfigured12Decivolts;
  const floor = twelve ? MOTION.voltageFloor12Decivolts : MOTION.voltageFloor5Decivolts;
  return Math.max(floor, live.voltageMinDecivolts ?? 0);
}

/** Why a motor may not be moved or read for a move, or null where it may. */
function movable(motor: MotorFacts): string | null {
  if (!motor.live) {
    return `the station has no reading for motor ${motor.id}`;
  }
  if (motor.error) {
    return `motor ${motor.id} reports ${motor.error}`;
  }
  if (!motor.range.calibrated) {
    return `motor ${motor.id} has no calibrated range; the console will not guess where it may go`;
  }
  if (motor.live.status !== 0) {
    return `motor ${motor.id} has status ${motor.live.status}; clear the fault before moving it`;
  }
  const floor = voltageFloorDecivolts(motor.live);
  if (motor.live.voltageDecivolts < floor) {
    return `the motor reads ${(motor.live.voltageDecivolts / 10).toFixed(1)} V, below its floor of ${(floor / 10).toFixed(1)} V`;
  }
  if (motor.live.temperatureC > MOTION.temperatureGuardC) {
    return `motor ${motor.id} is ${motor.live.temperatureC} C, above ${MOTION.temperatureGuardC} C`;
  }
  if (motor.live.current > MOTION.currentGuardMa) {
    return `motor ${motor.id} draws ${motor.live.current} mA at rest`;
  }
  if (motor.ageMs !== null && motor.ageMs > MOTION.oldestReadingMs) {
    return `the reading of motor ${motor.id} is ${Math.round(motor.ageMs)} ms old`;
  }
  return null;
}

/** The target a ask makes, checked against the step bound and the calibrated range. */
function targetOf(motor: MotorFacts, asked: MoveAsked): { target: number; from: number; outside: boolean } | string {
  const live = motor.live!;
  const from = live.position;
  if (asked.to === undefined && asked.by === undefined) {
    return '"to" (an absolute position in ticks) or "by" (a signed step in ticks) is needed';
  }
  if (asked.to !== undefined && asked.by !== undefined) {
    return '"to" and "by" cannot both be named';
  }
  if (asked.to !== undefined && (!Number.isInteger(asked.to) || asked.to < 0 || asked.to > 4095)) {
    return '"to" is a whole position from 0 to 4095';
  }
  if (asked.by !== undefined && (!Number.isInteger(asked.by) || asked.by === 0 || Math.abs(asked.by) > MOTION.mostTicks)) {
    return `"by" is a whole number of ticks from -${MOTION.mostTicks} to ${MOTION.mostTicks}, and not zero`;
  }
  const target = asked.to ?? from + asked.by!;
  if (target < 0 || target > 4095) {
    return `the target ${target} is outside the servo's turn (0..4095)`;
  }
  if (Math.abs(target - from) > MOTION.mostTicks) {
    return `the move is ${Math.abs(target - from)} ticks; one call may ask for at most ${MOTION.mostTicks}`;
  }
  const { min, max } = motor.range;
  const margin = MOTION.marginTicks;
  const outside = from < min || from > max;
  if (!outside) {
    if (target < min + margin || target > max - margin) {
      return `the target ${target} is outside the calibrated range ${min}..${max}, with a ${margin}-tick margin`;
    }
  } else if (from < min) {
    if (target <= from) {
      return `motor ${motor.id} is below its range at ${from}; a move must go toward the range (a target above ${from})`;
    }
    if (target > max - margin) {
      return `the target ${target} is beyond the top of the calibrated range ${min}..${max}`;
    }
  } else {
    if (target >= from) {
      return `motor ${motor.id} is above its range at ${from}; a move must go toward the range (a target below ${from})`;
    }
    if (target < min + margin) {
      return `the target ${target} is beyond the bottom of the calibrated range ${min}..${max}`;
    }
  }
  return { target, from, outside };
}

/** A bound number of the ask, or why it is not one. */
function bounded(value: number | undefined, least: number, most: number, fallback: number, field: string): number | string {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isInteger(value) || value < least || value > most) {
    return `"${field}" is a whole number from ${least} to ${most}`;
  }
  return value;
}

/** The current sample of the motor a move is about, or null where the station no longer shows it. */
function current(facts: StationFacts, serial: string, id: number): MotorFacts | null {
  return sampleOf(facts, serial, id)?.motor ?? null;
}

/**
 * Polls the station's latest facts until the motor shows what is looked for,
 * or the deadline passes: a station's inference state can lag a command by
 * more than a frame, so one read after a write is not enough.
 */
async function waitFor(
  station: MotionStation,
  serial: string,
  motorId: number,
  timing: MotionTiming,
  deadline: number,
  want: (motor: MotorFacts) => boolean,
): Promise<MotorFacts | null> {
  let motor = current(station.facts(), serial, motorId);
  while (Date.now() < deadline) {
    if (motor && want(motor)) {
      return motor;
    }
    // oxlint-disable-next-line no-await-in-loop
    await sleep(timing.pollMs);
    motor = current(station.facts(), serial, motorId);
  }
  return motor;
}

/** A move that failed: stops the motor where it is by making the measured pose the goal, and says where. */
async function stopAt(
  station: MotionStation,
  queue: string,
  serial: string,
  motorId: number,
  timing: MotionTiming,
): Promise<{ motor: number; position: number } | null> {
  const motor = current(station.facts(), serial, motorId);
  if (!motor?.live) {
    return null;
  }
  try {
    await station.enqueue(queue, [writesFor(serial, [{ motor: motorId, address: REGISTER.goal, value: le16(motor.live.position) }])]);
    await sleep(timing.writeMs);
    const after = current(station.facts(), serial, motorId);
    return { motor: motorId, position: after?.live?.position ?? motor.live.position };
  } catch {
    return null;
  }
}

/**
 * What is wrong with a reading that changes slowly, temperature or voltage, or null. A move stops for it only once
 * `confirmFrames` fresh frames in a row say so: one frame may be a misread.
 */
function slowlyWrong(motor: MotorFacts): string | null {
  const live = motor.live;
  if (!live) {
    return null;
  }
  if (live.temperatureC > MOTION.temperatureGuardC) {
    return `motor ${motor.id} is ${live.temperatureC} C`;
  }
  const floor = voltageFloorDecivolts(live);
  if (live.voltageDecivolts < floor) {
    return `the motor reads ${(live.voltageDecivolts / 10).toFixed(1)} V, below its floor of ${(floor / 10).toFixed(1)} V`;
  }
  return null;
}

/** What is wrong with the motor during a move that is acted on at once (current, status, where it is), or null where it may go on. */
function midMove(motor: MotorFacts, target: number, from: number, direction: number): string | null {
  const live = motor.live;
  if (!live) {
    return `the station stopped showing motor ${motor.id}`;
  }
  if (live.current > MOTION.currentGuardMa) {
    return `motor ${motor.id} draws ${live.current} mA at ${live.position}`;
  }
  if (live.status !== 0) {
    return `motor ${motor.id} reports status ${live.status}`;
  }
  const past = direction > 0 ? around(live.position, target) : around(target, live.position);
  if (past > MOTION.passTicks) {
    return `motor ${motor.id} passed its mark: ${live.position} against ${target}`;
  }
  const behind = direction > 0 ? around(from, live.position) : around(live.position, from);
  if (behind > MOTION.passTicks) {
    return `motor ${motor.id} went the wrong way: ${live.position}, from ${from}`;
  }
  return null;
}

/**
 * Waits for a joint to stop after a goal was written: at its mark, or short of it where a P-control leaves it. Only
 * frames not seen before are judged. A joint is taken to have stopped short when it reads the same on `stillFrames`
 * such frames all come after `notBefore`, the moment the step could have been travelled by: until then a joint that
 * reads where it was may not have begun to move.
 */
async function settledAt(
  station: MotionStation,
  serial: string,
  motorId: number,
  target: number,
  from: number,
  direction: number,
  timing: MotionTiming,
  notBefore: number,
  deadline: number,
): Promise<{ motor: MotorFacts; peakCurrent: number } | { problem: string; motor: MotorFacts | null }> {
  let peakCurrent = 0;
  let poll = 0;
  let seen: string | null = null;
  let restingAt = 0;
  let still = 0;
  let atMark = 0;
  let wrongFor = 0;
  while (Date.now() < deadline) {
    // oxlint-disable-next-line no-await-in-loop
    await sleep(timing.pollMs);
    poll += 1;
    if (!station.allowed()) {
      return { problem: 'motion was turned off', motor: current(station.facts(), serial, motorId) };
    }
    if (!station.live()) {
      // Late for a moment is not gone: the joint goes on to its goal, and the move waits for the next frame.
      const age = station.frameAgeMs();
      if (age === null || age > MOTION.quietMs) {
        return { problem: `the station stopped answering${age === null ? '' : `: no frame for ${Math.round(age)} ms`}`, motor: current(station.facts(), serial, motorId) };
      }
      continue;
    }
    const facts = station.facts();
    const motor = current(facts, serial, motorId);
    if (!motor?.live) {
      return { problem: `the station stopped showing motor ${motorId}`, motor: motor ?? null };
    }
    peakCurrent = Math.max(peakCurrent, motor.live.current);
    const problem = midMove(motor, target, from, direction);
    if (problem) {
      return { problem, motor };
    }
    const frame = frameOf(facts, poll);
    if (frame === seen) {
      continue;
    }
    seen = frame;
    const slow = slowlyWrong(motor);
    wrongFor = slow ? wrongFor + 1 : 0;
    if (slow && wrongFor >= MOTION.confirmFrames) {
      return { problem: `${slow}, on ${wrongFor} frames in a row`, motor };
    }
    if (slow) {
      // Nothing is concluded on a frame that may be a misread: the next one confirms it or clears it.
      continue;
    }
    const within = Math.abs(around(motor.live.position, target)) <= MOTION.toleranceTicks && !motor.live.moving && Math.abs(motor.live.velocity) <= 20;
    atMark = within ? atMark + 1 : 0;
    // Two frames at the mark: a single one can catch it on the way through.
    if (atMark >= 2) {
      return { motor, peakCurrent };
    }
    if (Date.now() < notBefore) {
      still = 0;
      continue;
    }
    if (still > 0 && Math.abs(around(motor.live.position, restingAt)) <= 1) {
      still += 1;
    } else {
      still = 1;
      restingAt = motor.live.position;
    }
    if (still >= MOTION.stillFrames) {
      return { motor, peakCurrent };
    }
  }
  return { problem: 'it did not settle in time', motor: current(station.facts(), serial, motorId) };
}

/** Moves one servo a little, inside its calibrated range, and leaves it holding at the pose it reached. */
export async function moveMotor(station: MotionStation, asked: MoveAsked, timing: MotionTiming = TIMING): Promise<MoveOutcome> {
  if (!station.live()) {
    const age = station.frameAgeMs();
    return { ok: false, problem: `the station is not connected, or its readings have stopped${age === null ? ' (no frame yet)' : ` (the last frame was ${Math.round(age)} ms ago)`}` };
  }
  if (!station.allowed()) {
    return { ok: false, problem: 'motion is not allowed for this site; a person must turn it on in the console' };
  }
  const facts = station.facts();
  const queue = commandsQueueOf(facts);
  if (!queue) {
    return { ok: false, problem: 'the station shows no st3215 inference queue, so there is no servo bus to command' };
  }
  const found = busNamed(facts, asked.bus);
  if ('problem' in found) {
    return { ok: false, problem: found.problem };
  }
  const { bus } = found;
  if (!bus.adapter) {
    return { ok: false, problem: `the bus on ${bus.port} has no adapter serial, so the station cannot be told which bus to write` };
  }
  const motor = motorNamed(bus, asked.motor);
  if (!motor) {
    return { ok: false, problem: `bus ${bus.adapter} has no motor ${asked.motor}; it has ${bus.motors.map((entry) => entry.id).join(', ') || 'none'}` };
  }
  const why = movable(motor);
  if (why) {
    return { ok: false, problem: why };
  }
  const speed = bounded(asked.speed, MOTION.leastSpeed, MOTION.mostSpeed, MOTION.defaultSpeed, 'speed');
  if (typeof speed === 'string') {
    return { ok: false, problem: speed };
  }
  const acceleration = bounded(asked.acceleration, MOTION.leastAcceleration, MOTION.mostAcceleration, MOTION.defaultAcceleration, 'acceleration');
  if (typeof acceleration === 'string') {
    return { ok: false, problem: acceleration };
  }
  const torqueLimit = bounded(asked.torque, MOTION.leastTorque, MOTION.mostTorque, MOTION.defaultTorque, 'torque');
  if (typeof torqueLimit === 'string') {
    return { ok: false, problem: torqueLimit };
  }
  const planned = targetOf(motor, asked);
  if (typeof planned === 'string') {
    return { ok: false, problem: planned };
  }
  const { target, outside } = planned;
  let from = planned.from;
  const live = motor.live!;
  if (Math.abs(around(target, from)) === 0) {
    return {
      ok: true,
      result: {
        bus: bus.adapter,
        motor: motor.id,
        from,
        to: target,
        settled: from,
        holding: live.torque,
        nudges: 0,
        peakCurrent: live.current,
        temperatureC: live.temperatureC,
        voltageDecivolts: live.voltageDecivolts,
        range: [motor.range.min, motor.range.max],
        outside,
        otherMoved: [],
        said: `motor ${motor.id} is already at ${from}${live.torque ? ', holding with torque on' : ', with torque off'}`,
      },
    };
  }
  if (live.moving || Math.abs(live.velocity) > 10) {
    return { ok: false, problem: `motor ${motor.id} is already moving at ${live.position}; wait for it to stop or release it` };
  }
  const before = busesOf(facts).find((candidate) => candidate.adapter === bus.adapter)!;
  const others = new Map(before.motors.filter((entry) => entry.live).map((entry) => [entry.id, entry.live!.position]));

  try {
    // Speed, acceleration and torque limit first: none of them arms the servo.
    await station.enqueue(queue, [
      writesFor(bus.adapter, [
        { motor: motor.id, address: REGISTER.speed, value: le16(speed) },
        { motor: motor.id, address: REGISTER.acceleration, value: byte(acceleration) },
        { motor: motor.id, address: REGISTER.torqueLimit, value: le16(torqueLimit) },
      ]),
    ]);
    await sleep(timing.writeMs);
    const fresh = current(station.facts(), bus.adapter, motor.id);
    if (!fresh?.live) {
      return { ok: false, problem: `the station stopped showing motor ${motor.id} before the goal was set` };
    }
    if (Math.abs(around(fresh.live.position, from)) > MOTION.toleranceTicks) {
      await stopAt(station, queue, bus.adapter, motor.id, timing);
      return {
        ok: false,
        problem: `motor ${motor.id} moved to ${fresh.live.position} before the goal was set; it may be too weak for the requested torque limit`,
        holding: { motor: motor.id, position: fresh.live.position },
      };
    }
    from = fresh.live.position;
    // The goal at the measured pose: on this servo firmware this is what arms torque. It must be the present pose, never a stale one.
    await station.enqueue(queue, [writesFor(bus.adapter, [{ motor: motor.id, address: REGISTER.goal, value: le16(from) }])]);
    const held = await waitFor(station, bus.adapter, motor.id, timing, Date.now() + timing.armMs, (sample) => sample.live?.torque === true);
    if (!held?.live) {
      return { ok: false, problem: `the station stopped showing motor ${motor.id} after torque came on` };
    }
    if (!held.live.torque) {
      return { ok: false, problem: `motor ${motor.id} did not take torque` };
    }
    if (Math.abs(around(held.live.position, from)) > MOTION.toleranceTicks) {
      await stopAt(station, queue, bus.adapter, motor.id, timing);
      return {
        ok: false,
        problem: `motor ${motor.id} moved from ${from} to ${held.live.position} when torque came on`,
        holding: { motor: motor.id, position: held.live.position },
      };
    }

    const direction = Math.sign(around(target, from));
    const deadline = Date.now() + timing.settleMs;
    let command = target;
    let travelling = from;
    let nudges = 0;
    let peakCurrent = held.live.current;
    for (let attempt = 0; attempt <= timing.nudgeLimit; attempt += 1) {
      if (!station.allowed()) {
        // oxlint-disable-next-line no-await-in-loop
        const stopped = await stopAt(station, queue, bus.adapter, motor.id, timing);
        return { ok: false, problem: 'motion was turned off', ...(stopped ? { holding: stopped } : {}) };
      }
      // oxlint-disable-next-line no-await-in-loop
      await station.enqueue(queue, [writesFor(bus.adapter, [{ motor: motor.id, address: REGISTER.goal, value: le16(command) }])]);
      const notBefore = Date.now() + timing.travelScale * travelMs(around(command, travelling), speed, acceleration);
      // oxlint-disable-next-line no-await-in-loop
      const outcome = await settledAt(station, bus.adapter, motor.id, target, from, direction, timing, notBefore, deadline);
      peakCurrent = Math.max(peakCurrent, outcome.motor?.live?.current ?? 0, 'peakCurrent' in outcome ? outcome.peakCurrent : 0);
      if ('problem' in outcome) {
        // oxlint-disable-next-line no-await-in-loop
        const stopped = await stopAt(station, queue, bus.adapter, motor.id, timing);
        return { ok: false, problem: `motor ${motor.id}: ${outcome.problem}`, ...(stopped ? { holding: stopped } : {}) };
      }
      const reached = outcome.motor;
      if (Math.abs(around(reached.live!.position, target)) <= MOTION.toleranceTicks) {
        // Hold exactly where it stopped, rather than asking past the mark.
        // oxlint-disable-next-line no-await-in-loop
        await station.enqueue(queue, [writesFor(bus.adapter, [{ motor: motor.id, address: REGISTER.goal, value: le16(reached.live!.position) }])]);
        // oxlint-disable-next-line no-await-in-loop
        const holding = await holdingAt(station, bus.adapter, motor.id, timing, reached.live!.position, Date.now() + timing.holdMs);
        const final = holding?.live ?? reached.live!;
        const after = busesOf(station.facts()).find((candidate) => candidate.adapter === bus.adapter);
        const otherMoved = (after?.motors ?? [])
          .filter((entry) => entry.id !== motor.id && entry.live && others.has(entry.id))
          .map((entry) => ({ id: entry.id, from: others.get(entry.id)!, to: entry.live!.position }))
          .filter((entry) => Math.abs(around(entry.to, entry.from)) > MOTION.otherMovedTicks);
        const said =
          `motor ${motor.id} on bus ${bus.adapter}: ${from} -> ${final.position} (asked ${target})` +
          `${outside ? '; it is still outside its calibrated range' : ''}; holding with torque on; ` +
          `peak ${peakCurrent} mA, ${final.temperatureC} C, ${(final.voltageDecivolts / 10).toFixed(1)} V` +
          `${otherMoved.length > 0 ? `; also moved: ${otherMoved.map((entry) => `motor ${entry.id} ${entry.from} -> ${entry.to}`).join(', ')}` : ''}`;
        return {
          ok: true,
          result: {
            bus: bus.adapter,
            motor: motor.id,
            from,
            to: target,
            settled: final.position,
            holding: final.torque,
            nudges,
            peakCurrent,
            temperatureC: final.temperatureC,
            voltageDecivolts: final.voltageDecivolts,
            range: [motor.range.min, motor.range.max],
            outside,
            otherMoved,
            said,
          },
        };
      }
      nudges += 1;
      // Ask beyond the last goal by what the joint fell short, a few ticks at a time: a joint taken to have stopped
      // that had not, asked for its whole step again, would go that far past its mark. A shortfall larger than one
      // nudge is closed over several.
      const shortfall = around(target, reached.live!.position);
      command = clamp(command + clamp(shortfall, -MOTION.nudgeMostTicks, MOTION.nudgeMostTicks), 0, 4095);
      travelling = reached.live!.position;
    }
    const stopped = await stopAt(station, queue, bus.adapter, motor.id, timing);
    return {
      ok: false,
      problem: `motor ${motor.id} stopped at ${stopped?.position ?? 'an unknown pose'}, not ${target}`,
      ...(stopped ? { holding: stopped } : {}),
    };
  } catch (error) {
    const stopped = await stopAt(station, queue, bus.adapter, motor.id, timing).catch(() => null);
    return {
      ok: false,
      problem: `the command could not be sent: ${error instanceof Error ? error.message : String(error)}`,
      ...(stopped ? { holding: stopped } : {}),
    };
  }
}

/** Lets go of one motor, or every motor on a bus: the measured pose is made the goal, then torque is switched off. */
export async function releaseMotors(station: MotionStation, asked: ReleaseAsked, timing: MotionTiming = TIMING): Promise<ReleaseOutcome> {
  if (!station.live()) {
    const age = station.frameAgeMs();
    return { ok: false, problem: `the station is not connected, or its readings have stopped${age === null ? ' (no frame yet)' : ` (the last frame was ${Math.round(age)} ms ago)`}` };
  }
  if (!station.allowed()) {
    return { ok: false, problem: 'motion is not allowed for this site; a person must turn it on in the console' };
  }
  const facts = station.facts();
  const queue = commandsQueueOf(facts);
  if (!queue) {
    return { ok: false, problem: 'the station shows no st3215 inference queue, so there is no servo bus to command' };
  }
  const found = busNamed(facts, asked.bus);
  if ('problem' in found) {
    return { ok: false, problem: found.problem };
  }
  const { bus } = found;
  if (!bus.adapter) {
    return { ok: false, problem: `the bus on ${bus.port} has no adapter serial, so the station cannot be told which bus to write` };
  }
  const motors = asked.motor === undefined ? bus.motors : [motorNamed(bus, asked.motor)].filter((motor): motor is MotorFacts => motor !== null);
  if (asked.motor !== undefined && motors.length === 0) {
    return { ok: false, problem: `bus ${bus.adapter} has no motor ${asked.motor}` };
  }
  const released: ReleasedMotor[] = [];
  try {
    for (const motor of motors) {
      if (!motor.live) {
        released.push({ id: motor.id, from: 0, after: 0, torque: false, moved: 0, said: `motor ${motor.id}: no reading` });
        continue;
      }
      const before = motor.live;
      if (!before.torque) {
        // A goal write would arm it; leave a free motor alone.
        released.push({ id: motor.id, from: before.position, after: before.position, torque: false, moved: 0, said: `motor ${motor.id} was already free at ${before.position}` });
        continue;
      }
      // oxlint-disable-next-line no-await-in-loop
      await station.enqueue(queue, [
        writesFor(bus.adapter, [
          { motor: motor.id, address: REGISTER.goal, value: le16(before.position) },
          { motor: motor.id, address: REGISTER.torque, value: byte(0) },
        ]),
      ]);
      // oxlint-disable-next-line no-await-in-loop
      const after = await waitFor(station, bus.adapter, motor.id, timing, Date.now() + timing.releaseMs, (sample) => sample.live?.torque === false);
      const live = after?.live;
      const position = live?.position ?? before.position;
      released.push({
        id: motor.id,
        from: before.position,
        after: position,
        torque: live?.torque ?? before.torque,
        moved: around(position, before.position),
        said: live && !live.torque ? `motor ${motor.id} released at ${position}${position !== before.position ? ` (from ${before.position})` : ''}` : `motor ${motor.id} did not release`,
      });
    }
  } catch (error) {
    return { ok: false, problem: `the command could not be sent: ${error instanceof Error ? error.message : String(error)}` };
  }
  const stillHeld = released.filter((entry) => entry.torque);
  const said =
    released.map((entry) => entry.said).join('; ') +
    (stillHeld.length > 0 ? `; still holding: ${stillHeld.map((entry) => `motor ${entry.id}`).join(', ')}` : '');
  return { ok: true, result: { bus: bus.adapter, motors: released, said } };
}
