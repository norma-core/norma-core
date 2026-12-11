/**
 * A servo moved a little, several servos of one bus moved together through a
 * short chain of small poses, and let go again, with the guards a person would
 * want between an agent and a bench.
 *
 * The station sends register writes, nothing more: a goal-position write also
 * arms the servo on this firmware, so a move writes the measured pose as the
 * goal first and verifies that the joint did not jump before it asks for a
 * new one. It keeps the move inside the servo's calibrated range, bounds the
 * step, speed, acceleration and torque limit, watches current, temperature,
 * voltage, status and direction while it moves, and nudges out the shortfall
 * the servo's P-control leaves, to within a tick. A station may report only a few times a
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
import { FULL_RANGE, TICKS_A_TURN, type ServoState } from './servo.ts';

/** The bound a person agreed to: small steps, low speeds, and a torque limit well under the servo's own. */
export const MOTION = {
  /** The most ticks one call may ask for: about 5.6 degrees of a servo's turn. In a chain of poses, the most one pose may be from the last. */
  mostTicks: 64,
  /** The most poses one call may take several joints through: a gesture, not a program. */
  mostPoses: 12,
  /**
   * How near its mark a joint must be, in ticks, before the next pose is asked of it where it goes on the same way: it
   * is given its next mark before it slows for this one, so a chain flows. A joint that turns back is asked only once
   * it is at rest, as a turn mid-stride would carry it past where it began.
   */
  throughTicks: 12,
  /** How far inside a calibrated range a target must lie. */
  marginTicks: 8,
  /**
   * How near the mark a joint must end for a move to have reached it, in ticks, once its nudges are spent; and how near
   * it must be for a chain to take it as there before its last pose.
   */
  toleranceTicks: 4,
  /**
   * How near the mark a joint is nudged to, in ticks. A servo's control stops a few ticks short, and always on the same
   * side of a joint that gravity pulls: a lamp whose joints were put back after each of three runs stood 12 ticks
   * further forward at the end. Within `toleranceTicks` is still a move that reached its mark when nudges do no better.
   */
  settleTicks: 1,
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
   * How long a move goes on while no new frame of the station reaches the console, in milliseconds, before it stops
   * for want of one. The station writes its frames far more often than the console's live feed takes them, a few a
   * second from a station far away, and now and then the next is a second and a half late; the joint goes on to the
   * goal it was given meanwhile, a step of at most `mostTicks`.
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
  /** A servo reading older than this is not acted on; the console's live feed may take a far station's frames but a few times a second. */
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

export interface PosesAsked {
  /** The bus by its adapter serial, its key, or its port. */
  bus: string;
  /**
   * The poses, in order: each an absolute target in ticks for some of the bus's motors, by id. A motor a pose leaves
   * out stays where the pose before sent it; every motor any pose names is driven from the first.
   */
  poses: ReadonlyArray<Readonly<Record<string, number>>>;
  /**
   * Steps a second for the joint that goes furthest in the chain's longest step. Every pose is given about the time
   * that step takes: a pose that asks less of its joints is taken slower, so that poses spaced closer at a gesture's
   * ends ease it in and out. In each pose the others go slower than the one that goes furthest, so that they arrive
   * together.
   */
  speed?: number;
  acceleration?: number;
  torque?: number;
  /**
   * Shown each new frame the chain is watched on, and the frame it ends on: for a caller that keeps the way the joints
   * went, as a plan's move keeps its robot's point. It judges nothing and stops nothing.
   */
  watch?: (facts: StationFacts) => void;
}

export interface PosedJoint {
  motor: number;
  from: number;
  /** The last pose's target. */
  to: number;
  settled: number;
  /**
   * The fewest ticks and the most it was read at from the chain's start to where it settled, its start and its end among
   * them: how far it went on the way, which its two ends do not say of a chain that goes out and comes back. As the
   * frames the console took read it, a few a second of the many the station writes, so a turn between two of them may
   * have gone a little further.
   */
  least: number;
  most: number;
  holding: boolean;
  peakCurrent: number;
  temperatureC: number;
  voltageDecivolts: number;
  range: [number, number];
}

export interface MovedPoses {
  bus: string;
  poses: number;
  joints: PosedJoint[];
  nudges: number;
  otherMoved: { id: number; from: number; to: number }[];
  tookMs: number;
  said: string;
}

export type PosesOutcome =
  | { ok: true; result: MovedPoses }
  | { ok: false; problem: string; holding?: { motor: number; position: number }[] };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const byte = (value: number): Uint8Array => Uint8Array.from([value & 0xff]);
const le16 = (value: number): Uint8Array => Uint8Array.from([value & 0xff, (value >> 8) & 0xff]);
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** A distance around the servo's turn, so a move that crosses zero is still a short one. */
function around(a: number, b: number): number {
  let delta = a - b;
  if (delta > TICKS_A_TURN / 2) delta -= TICKS_A_TURN;
  if (delta < -TICKS_A_TURN / 2) delta += TICKS_A_TURN;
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

/** What a judgement of a motor is about: which of the things that keep it from being moved. */
export type MotorTroubleKind = 'no reading' | 'error' | 'no range' | 'fault' | 'voltage' | 'temperature' | 'current' | 'old reading';

/** One thing that keeps a motor from being moved: which it is, and in words. */
export interface MotorTrouble {
  kind: MotorTroubleKind;
  said: string;
}

/**
 * Everything that keeps a motor from being moved, in the order a move checks
 * them: no reading, an error the bus reports, no calibrated range, a fault in
 * its status, a voltage under its floor, heat or current past the guards, a
 * reading too old. A motor with no reading has nothing else to judge. These
 * are the console's judgements of a servo; whoever says what is wrong with
 * one says these (`agent/problems.ts`), so that no second threshold is kept.
 */
export function motorTroubles(motor: MotorFacts): MotorTrouble[] {
  if (!motor.live) {
    return [{ kind: 'no reading', said: `the station has no reading for motor ${motor.id}` }];
  }
  const troubles: MotorTrouble[] = [];
  if (motor.error) {
    troubles.push({ kind: 'error', said: `motor ${motor.id} reports ${motor.error}` });
  }
  if (!motor.range.calibrated) {
    troubles.push({ kind: 'no range', said: `motor ${motor.id} has no calibrated range; the console will not guess where it may go` });
  }
  if (motor.live.status !== 0) {
    troubles.push({ kind: 'fault', said: `motor ${motor.id} has status ${motor.live.status}; clear the fault before moving it` });
  }
  const floor = voltageFloorDecivolts(motor.live);
  if (motor.live.voltageDecivolts < floor) {
    troubles.push({ kind: 'voltage', said: `the motor reads ${(motor.live.voltageDecivolts / 10).toFixed(1)} V, below its floor of ${(floor / 10).toFixed(1)} V` });
  }
  if (motor.live.temperatureC > MOTION.temperatureGuardC) {
    troubles.push({ kind: 'temperature', said: `motor ${motor.id} is ${motor.live.temperatureC} C, above ${MOTION.temperatureGuardC} C` });
  }
  if (motor.live.current > MOTION.currentGuardMa) {
    troubles.push({ kind: 'current', said: `motor ${motor.id} draws ${motor.live.current} mA at rest` });
  }
  if (motor.ageMs !== null && motor.ageMs > MOTION.oldestReadingMs) {
    troubles.push({ kind: 'old reading', said: `the reading of motor ${motor.id} is ${Math.round(motor.ageMs)} ms old` });
  }
  return troubles;
}

/** Why a motor may not be moved or read for a move, the first reason there is; or null where it may. */
function movable(motor: MotorFacts): string | null {
  return motorTroubles(motor)[0]?.said ?? null;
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
  if (asked.to !== undefined && (!Number.isInteger(asked.to) || asked.to < FULL_RANGE.min || asked.to > FULL_RANGE.max)) {
    return `"to" is a whole position from ${FULL_RANGE.min} to ${FULL_RANGE.max}`;
  }
  if (asked.by !== undefined && (!Number.isInteger(asked.by) || asked.by === 0 || Math.abs(asked.by) > MOTION.mostTicks)) {
    return `"by" is a whole number of ticks from -${MOTION.mostTicks} to ${MOTION.mostTicks}, and not zero`;
  }
  const target = asked.to ?? from + asked.by!;
  if (target < FULL_RANGE.min || target > FULL_RANGE.max) {
    return `the target ${target} is outside the servo's turn (${FULL_RANGE.min}..${FULL_RANGE.max})`;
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
): Promise<{ motor: MotorFacts; peakCurrent: number } | { problem: string; motor: MotorFacts | null; late?: true }> {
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
    // At the mark is within a tick: a joint a few short is one the still frames below find stopped, to be nudged.
    const within = Math.abs(around(motor.live.position, target)) <= MOTION.settleTicks && !motor.live.moving && Math.abs(motor.live.velocity) <= 20;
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
  return { problem: 'it did not settle in time', motor: current(station.facts(), serial, motorId), late: true };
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
      // A nudge the call's time ran out on leaves a joint that had reached its mark, a few ticks short as before it.
      const lateAt = 'problem' in outcome && outcome.late === true && attempt > 0 ? outcome.motor?.live : null;
      const nudgedLate = lateAt != null && Math.abs(around(lateAt.position, target)) <= MOTION.toleranceTicks && !lateAt.moving;
      if ('problem' in outcome && !nudgedLate) {
        // oxlint-disable-next-line no-await-in-loop
        const stopped = await stopAt(station, queue, bus.adapter, motor.id, timing);
        return { ok: false, problem: `motor ${motor.id}: ${outcome.problem}`, ...(stopped ? { holding: stopped } : {}) };
      }
      const reached = outcome.motor!;
      const off = Math.abs(around(reached.live!.position, target));
      if (off <= MOTION.settleTicks || (off <= MOTION.toleranceTicks && (attempt === timing.nudgeLimit || nudgedLate))) {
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
      command = clamp(command + clamp(shortfall, -MOTION.nudgeMostTicks, MOTION.nudgeMostTicks), FULL_RANGE.min, FULL_RANGE.max);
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

/** One joint of a chain of poses: the motor, where it was when the chain was asked, and its target in each pose. */
interface ChainJoint {
  id: number;
  range: [number, number];
  from: number;
  targets: number[];
}

/**
 * The joints a chain of poses drives and each one's target in every pose, checked: a pose names motors on the bus by
 * id, each joint is one a move may take, inside its calibrated range, and no pose asks a joint for more than
 * `mostTicks` from where the pose before left it (the first, from where it is).
 */
function chainOf(bus: BusFacts, poses: PosesAsked['poses']): ChainJoint[] | string {
  if (!Array.isArray(poses) || poses.length === 0) {
    return '"poses" is a list of at least one pose, each { "<motor id>": <target>, ... }';
  }
  if (poses.length > MOTION.mostPoses) {
    return `"poses" has ${poses.length} poses; one call may go through at most ${MOTION.mostPoses}`;
  }
  const ids: number[] = [];
  for (const [index, pose] of poses.entries()) {
    if (typeof pose !== 'object' || pose === null || Array.isArray(pose)) {
      return `pose ${index + 1} is not an object of motor ids and targets, as { "1": 2400, "3": 1900 }`;
    }
    const entries = Object.entries(pose);
    if (entries.length === 0) {
      return `pose ${index + 1} names no motor`;
    }
    for (const [key, value] of entries) {
      if (!/^[1-9]\d*$/.test(key)) {
        return `pose ${index + 1} names ${JSON.stringify(key)}; a motor is named by its whole id on the bus`;
      }
      const id = Number(key);
      if (!motorNamed(bus, id)) {
        return `pose ${index + 1} names motor ${id}; bus ${bus.adapter ?? bus.port} has ${bus.motors.map((entry) => entry.id).join(', ') || 'none'}`;
      }
      if (typeof value !== 'number' || !Number.isInteger(value) || value < FULL_RANGE.min || value > FULL_RANGE.max) {
        return `pose ${index + 1} asks motor ${id} for ${JSON.stringify(value)}; a target is a whole position from ${FULL_RANGE.min} to ${FULL_RANGE.max}`;
      }
      if (!ids.includes(id)) {
        ids.push(id);
      }
    }
  }
  const joints: ChainJoint[] = [];
  for (const id of ids.sort((a, b) => a - b)) {
    const motor = motorNamed(bus, id)!;
    const why = movable(motor);
    if (why) {
      return why;
    }
    const from = motor.live!.position;
    const { min, max } = motor.range;
    if (from < min || from > max) {
      return `motor ${id} is outside its calibrated range ${min}..${max} at ${from}; walk it in with servos.move first`;
    }
    const targets: number[] = [];
    let before = from;
    for (const [index, pose] of poses.entries()) {
      const target = pose[String(id)] ?? before;
      const step = Math.abs(around(target, before));
      if (step > MOTION.mostTicks) {
        return (
          `pose ${index + 1} asks motor ${id} to go ${step} ticks from ${index === 0 ? `where it is, ${from}` : `where pose ${index} left it, ${before}`}; ` +
          `a pose may be at most ${MOTION.mostTicks} ticks from the last`
        );
      }
      if (target < min + MOTION.marginTicks || target > max - MOTION.marginTicks) {
        return `pose ${index + 1} asks motor ${id} for ${target}, outside its calibrated range ${min}..${max} with a ${MOTION.marginTicks}-tick margin`;
      }
      targets.push(target);
      before = target;
    }
    joints.push({ id, range: [min, max], from, targets });
  }
  return joints;
}

/**
 * One joint's part of one pose: where it was when the pose was asked, where it goes, and which way, 0 for a joint
 * that stays. `rest` is a joint that must come to rest at this pose before the next is asked: the last pose, or one
 * the joint turns back from.
 */
interface Leg {
  id: number;
  from: number;
  target: number;
  ticks: number;
  direction: number;
  rest: boolean;
}

/** What is wrong with a joint during a pose that is acted on at once, or null. A joint that stays may not be pushed off where it was. */
function legWrong(motor: MotorFacts, leg: Leg): string | null {
  if (leg.direction !== 0) {
    return midMove(motor, leg.target, leg.from, leg.direction);
  }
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
  if (Math.abs(around(live.position, leg.from)) > MOTION.passTicks) {
    return `motor ${motor.id} was pushed off its pose: ${live.position}, held at ${leg.from}`;
  }
  return null;
}

/** What a chain keeps of each joint as it watches it: the most current it drew, and the fewest and the most ticks it was read at. */
interface Watched {
  peak: number;
  least: number;
  most: number;
}

/**
 * Watches every joint of a pose until each is through it: within `throughTicks` of its mark where it goes on the same
 * way after, at rest at its mark (or where its P-control leaves it) where it must stop. Every joint is judged on every
 * poll for current, status and where it is, and on fresh frames for temperature and voltage, as one joint's move is;
 * a joint already through is still watched until the pose is done. What each was read at is kept in `watched`.
 */
async function throughLegs(
  station: MotionStation,
  serial: string,
  legs: readonly Leg[],
  timing: MotionTiming,
  notBefore: number,
  deadline: number,
  watched: Map<number, Watched>,
  markTicks: number = MOTION.toleranceTicks,
  watch?: (facts: StationFacts) => void,
): Promise<{ problem: string } | null> {
  const state = new Map(legs.map((leg) => [leg.id, { atMark: 0, still: 0, restingAt: 0, wrongFor: 0, done: leg.direction === 0 }]));
  let poll = 0;
  let seen: string | null = null;
  while (Date.now() < deadline) {
    // oxlint-disable-next-line no-await-in-loop
    await sleep(timing.pollMs);
    poll += 1;
    if (!station.allowed()) {
      return { problem: 'motion was turned off' };
    }
    if (!station.live()) {
      const age = station.frameAgeMs();
      if (age === null || age > MOTION.quietMs) {
        return { problem: `the station stopped answering${age === null ? '' : `: no frame for ${Math.round(age)} ms`}` };
      }
      continue;
    }
    const facts = station.facts();
    const motors = new Map<number, MotorFacts>();
    for (const leg of legs) {
      const motor = current(facts, serial, leg.id);
      if (!motor?.live) {
        return { problem: `the station stopped showing motor ${leg.id}` };
      }
      const mine = watched.get(leg.id);
      if (mine) {
        mine.peak = Math.max(mine.peak, motor.live.current);
        mine.least = Math.min(mine.least, motor.live.position);
        mine.most = Math.max(mine.most, motor.live.position);
      }
      const problem = legWrong(motor, leg);
      if (problem) {
        return { problem };
      }
      motors.set(leg.id, motor);
    }
    const frame = frameOf(facts, poll);
    if (frame === seen) {
      continue;
    }
    seen = frame;
    watch?.(facts);
    let doubtful = false;
    for (const leg of legs) {
      const mine = state.get(leg.id)!;
      const slow = slowlyWrong(motors.get(leg.id)!);
      mine.wrongFor = slow ? mine.wrongFor + 1 : 0;
      if (slow && mine.wrongFor >= MOTION.confirmFrames) {
        return { problem: `${slow}, on ${mine.wrongFor} frames in a row` };
      }
      doubtful ||= slow !== null;
    }
    if (doubtful) {
      // Nothing is concluded on a frame that may be a misread: the next one confirms it or clears it.
      continue;
    }
    const early = Date.now() < notBefore;
    for (const leg of legs) {
      const mine = state.get(leg.id)!;
      if (mine.done) {
        continue;
      }
      const live = motors.get(leg.id)!.live!;
      const off = Math.abs(around(live.position, leg.target));
      if (!leg.rest && off <= MOTION.throughTicks) {
        mine.done = true;
        continue;
      }
      const within = off <= markTicks && !live.moving && Math.abs(live.velocity) <= 20;
      mine.atMark = within ? mine.atMark + 1 : 0;
      // Two frames at the mark: a single one can catch it on the way through.
      if (mine.atMark >= 2) {
        mine.done = true;
        continue;
      }
      if (early) {
        mine.still = 0;
        continue;
      }
      if (mine.still > 0 && Math.abs(around(live.position, mine.restingAt)) <= 1) {
        mine.still += 1;
      } else {
        mine.still = 1;
        mine.restingAt = live.position;
      }
      mine.done = mine.still >= MOTION.stillFrames;
    }
    if ([...state.values()].every((mine) => mine.done)) {
      return null;
    }
  }
  return { problem: 'it did not come through in time' };
}

/**
 * The speed each pose of a chain is taken at: the speed asked for its longest step, and for each pose the share of
 * it that its own longest step is of that one, so that every pose takes about as long as the longest. Poses spaced
 * evenly go at the speed asked; poses spaced closer at a gesture's ends go slower there, and the gesture eases in
 * and out. Never below the least speed a servo is given.
 */
export function paceOf(chain: readonly { from: number; targets: readonly number[] }[], speed: number): number[] {
  const count = chain[0]?.targets.length ?? 0;
  const steps: number[] = [];
  for (let index = 0; index < count; index += 1) {
    steps.push(Math.max(0, ...chain.map((joint) => Math.abs(around(joint.targets[index]!, index === 0 ? joint.from : joint.targets[index - 1]!)))));
  }
  const longest = Math.max(1, ...steps);
  return steps.map((step) => clamp(Math.round((speed * step) / longest), MOTION.leastSpeed, speed));
}

/** A chain's move in words: each motor from where it began to where it settled, as asked, and how far it went on the way. */
export function posesSaid(serial: string, count: number, tookMs: number, joints: readonly PosedJoint[], otherMoved: MovedPoses['otherMoved']): string {
  return (
    `bus ${serial}, ${count} pose${count === 1 ? '' : 's'} in ${(tookMs / 1000).toFixed(1)} s: ` +
    joints.map((joint) => `motor ${joint.motor} ${joint.from} -> ${joint.settled} (asked ${joint.to}${joint.least === joint.most ? '' : `; read from ${joint.least} to ${joint.most} on the way`})`).join(', ') +
    `; holding with torque on; peak ${Math.max(...joints.map((joint) => joint.peakCurrent))} mA, hottest ${Math.max(...joints.map((joint) => joint.temperatureC))} C` +
    `${otherMoved.length > 0 ? `; also moved: ${otherMoved.map((entry) => `motor ${entry.id} ${entry.from} -> ${entry.to}`).join(', ')}` : ''}`
  );
}

/**
 * Moves several joints of one bus together through a short chain of poses, and leaves them holding where the last
 * one put them. Each pose is at most `mostTicks` from the last for every joint, and inside the joint's calibrated
 * range. The joints are armed at their measured poses as one joint's move arms it. Every pose is given about the time
 * the chain's longest step takes at the speed asked (`paceOf`), and in each the joint that goes furthest goes at the
 * pose's speed and the others slower, so that they arrive together; a joint that goes on the same
 * way is given its next mark as it nears this one, so the chain flows, and one that turns back is given it only at
 * rest. A joint is so never asked for more than `mostTicks` and `throughTicks` beyond where it was last seen. Every
 * joint is watched all the way as one joint's move is, and whatever stops one stops them all where they are, holding.
 */
export async function movePoses(station: MotionStation, asked: PosesAsked, timing: MotionTiming = TIMING): Promise<PosesOutcome> {
  const began = Date.now();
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
  const serial = bus.adapter;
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
  const chain = chainOf(bus, asked.poses);
  if (typeof chain === 'string') {
    return { ok: false, problem: chain };
  }
  for (const joint of chain) {
    const live = motorNamed(bus, joint.id)!.live!;
    if (live.moving || Math.abs(live.velocity) > 10) {
      return { ok: false, problem: `motor ${joint.id} is already moving at ${live.position}; wait for it to stop or release it` };
    }
  }
  const ids = chain.map((joint) => joint.id);
  const others = new Map(bus.motors.filter((entry) => entry.live && !ids.includes(entry.id)).map((entry) => [entry.id, entry.live!.position]));

  // Whatever stops one joint stops them all where they are. A joint still free is left free: a goal write would arm it.
  const failed = async (problem: string): Promise<PosesOutcome> => {
    const holding: { motor: number; position: number }[] = [];
    for (const id of ids) {
      if (current(station.facts(), serial, id)?.live?.torque !== true) {
        continue;
      }
      // oxlint-disable-next-line no-await-in-loop
      const stopped = await stopAt(station, queue, serial, id, timing).catch(() => null);
      if (stopped) {
        holding.push(stopped);
      }
    }
    return { ok: false, problem, ...(holding.length > 0 ? { holding } : {}) };
  };

  try {
    // Speed, acceleration and torque limit first, for every joint: none of them arms a servo.
    await station.enqueue(queue, [
      writesFor(
        serial,
        chain.flatMap((joint) => [
          { motor: joint.id, address: REGISTER.speed, value: le16(speed) },
          { motor: joint.id, address: REGISTER.acceleration, value: byte(acceleration) },
          { motor: joint.id, address: REGISTER.torqueLimit, value: le16(torqueLimit) },
        ]),
      ),
    ]);
    await sleep(timing.writeMs);
    const fresh = station.facts();
    for (const joint of chain) {
      const now = current(fresh, serial, joint.id);
      if (!now?.live) {
        // oxlint-disable-next-line no-await-in-loop
        return await failed(`the station stopped showing motor ${joint.id} before the goal was set`);
      }
      if (Math.abs(around(now.live.position, joint.from)) > MOTION.toleranceTicks) {
        // oxlint-disable-next-line no-await-in-loop
        return await failed(`motor ${joint.id} moved to ${now.live.position} before the goal was set; it may be too weak for the requested torque limit`);
      }
      joint.from = now.live.position;
    }
    // The goal at the measured pose, for every joint in one pack: on this servo firmware it is what arms torque.
    await station.enqueue(queue, [writesFor(serial, chain.map((joint) => ({ motor: joint.id, address: REGISTER.goal, value: le16(joint.from) })))]);
    const armed = Date.now() + timing.armMs;
    for (const joint of chain) {
      // oxlint-disable-next-line no-await-in-loop
      const held = await waitFor(station, serial, joint.id, timing, armed, (sample) => sample.live?.torque === true);
      if (!held?.live) {
        // oxlint-disable-next-line no-await-in-loop
        return await failed(`the station stopped showing motor ${joint.id} after torque came on`);
      }
      if (!held.live.torque) {
        // oxlint-disable-next-line no-await-in-loop
        return await failed(`motor ${joint.id} did not take torque`);
      }
      if (Math.abs(around(held.live.position, joint.from)) > MOTION.toleranceTicks) {
        // oxlint-disable-next-line no-await-in-loop
        return await failed(`motor ${joint.id} moved from ${joint.from} to ${held.live.position} when torque came on`);
      }
    }

    // Each joint from where it was armed: what it reads on the way widens it, and where it settles closes it.
    const watched = new Map<number, Watched>(chain.map((joint) => [joint.id, { peak: 0, least: joint.from, most: joint.from }]));
    const goal = new Map(chain.map((joint) => [joint.id, joint.from]));
    const count = asked.poses.length;
    const paces = paceOf(chain, speed);
    for (let index = 0; index < count; index += 1) {
      const last = index === count - 1;
      const now = station.facts();
      const legs: Leg[] = chain.map((joint) => {
        const at = current(now, serial, joint.id)?.live?.position ?? goal.get(joint.id)!;
        const target = joint.targets[index]!;
        const toGo = around(target, at);
        const direction = Math.abs(toGo) <= MOTION.toleranceTicks ? 0 : Math.sign(toGo);
        const after = last ? 0 : Math.sign(around(joint.targets[index + 1]!, target));
        return { id: joint.id, from: at, target, ticks: Math.abs(toGo), direction, rest: last || (after !== 0 && after !== direction) };
      });
      const longest = Math.max(1, ...legs.map((leg) => leg.ticks));
      const pace = paces[index]!;
      const writes: { motor: number; address: number; value: Uint8Array }[] = [];
      for (const leg of legs) {
        if (leg.target === goal.get(leg.id)) {
          // Its goal stands: it is on its way there, or there.
          continue;
        }
        const share = clamp(Math.round((pace * leg.ticks) / longest), MOTION.leastSpeed, pace);
        writes.push({ motor: leg.id, address: REGISTER.speed, value: le16(share) }, { motor: leg.id, address: REGISTER.goal, value: le16(leg.target) });
        goal.set(leg.id, leg.target);
      }
      if (writes.length > 0) {
        // oxlint-disable-next-line no-await-in-loop
        await station.enqueue(queue, [writesFor(serial, writes)]);
      }
      const notBefore = Date.now() + timing.travelScale * travelMs(longest, pace, acceleration);
      // oxlint-disable-next-line no-await-in-loop
      const stopped = await throughLegs(station, serial, legs, timing, notBefore, Date.now() + timing.settleMs, watched, MOTION.toleranceTicks, asked.watch);
      if (stopped) {
        // oxlint-disable-next-line no-await-in-loop
        return await failed(`pose ${index + 1}: ${stopped.problem}`);
      }
    }

    // The last pose: the shortfall a servo's P-control leaves is nudged out, a few ticks at a time, as one joint's is,
    // to within `settleTicks`; each nudge is waited for at that mark, so a joint already near is not taken as there.
    const final = new Map(chain.map((joint) => [joint.id, joint.targets[count - 1]!]));
    let nudges = 0;
    for (let attempt = 0; attempt < timing.nudgeLimit; attempt += 1) {
      const now = station.facts();
      const legs: Leg[] = chain.map((joint) => {
        const at = current(now, serial, joint.id)?.live?.position ?? goal.get(joint.id)!;
        const target = final.get(joint.id)!;
        const toGo = around(target, at);
        const direction = Math.abs(toGo) <= MOTION.settleTicks ? 0 : Math.sign(toGo);
        return { id: joint.id, from: at, target, ticks: Math.abs(toGo), direction, rest: true };
      });
      const short = legs.filter((leg) => leg.direction !== 0);
      if (short.length === 0) {
        break;
      }
      nudges += 1;
      for (const leg of short) {
        goal.set(leg.id, clamp(goal.get(leg.id)! + clamp(leg.target - leg.from, -MOTION.nudgeMostTicks, MOTION.nudgeMostTicks), FULL_RANGE.min, FULL_RANGE.max));
      }
      // oxlint-disable-next-line no-await-in-loop
      await station.enqueue(queue, [writesFor(serial, short.map((leg) => ({ motor: leg.id, address: REGISTER.goal, value: le16(goal.get(leg.id)!) })))]);
      const notBefore = Date.now() + timing.travelScale * travelMs(MOTION.nudgeMostTicks, speed, acceleration);
      // oxlint-disable-next-line no-await-in-loop
      const stopped = await throughLegs(station, serial, legs, timing, notBefore, Date.now() + timing.settleMs, watched, MOTION.settleTicks, asked.watch);
      if (stopped) {
        // oxlint-disable-next-line no-await-in-loop
        return await failed(`the last pose: ${stopped.problem}`);
      }
    }
    const landed = station.facts();
    const at = new Map(chain.map((joint) => [joint.id, current(landed, serial, joint.id)?.live?.position ?? goal.get(joint.id)!]));
    const missed = chain.filter((joint) => Math.abs(around(at.get(joint.id)!, final.get(joint.id)!)) > MOTION.toleranceTicks);
    if (missed.length > 0) {
      return await failed(missed.map((joint) => `motor ${joint.id} stopped at ${at.get(joint.id)}, not ${final.get(joint.id)}`).join('; '));
    }
    // Hold exactly where each stopped, rather than asking past the mark.
    await station.enqueue(queue, [writesFor(serial, chain.map((joint) => ({ motor: joint.id, address: REGISTER.goal, value: le16(at.get(joint.id)!) })))]);
    const holdUntil = Date.now() + timing.holdMs;
    for (const joint of chain) {
      // oxlint-disable-next-line no-await-in-loop
      await holdingAt(station, serial, joint.id, timing, at.get(joint.id)!, holdUntil);
    }
    const after = station.facts();
    asked.watch?.(after);
    const joints: PosedJoint[] = chain.map((joint) => {
      const live = current(after, serial, joint.id)?.live;
      const settled = live?.position ?? at.get(joint.id)!;
      const seen = watched.get(joint.id)!;
      return {
        motor: joint.id,
        from: joint.from,
        to: final.get(joint.id)!,
        settled,
        least: Math.min(seen.least, settled),
        most: Math.max(seen.most, settled),
        holding: live?.torque ?? true,
        peakCurrent: seen.peak,
        temperatureC: live?.temperatureC ?? 0,
        voltageDecivolts: live?.voltageDecivolts ?? 0,
        range: joint.range,
      };
    });
    const afterBus = busesOf(after).find((candidate) => candidate.adapter === serial);
    const otherMoved = (afterBus?.motors ?? [])
      .filter((entry) => others.has(entry.id) && entry.live)
      .map((entry) => ({ id: entry.id, from: others.get(entry.id)!, to: entry.live!.position }))
      .filter((entry) => Math.abs(around(entry.to, entry.from)) > MOTION.otherMovedTicks);
    const tookMs = Date.now() - began;
    return { ok: true, result: { bus: serial, poses: count, joints, nudges, otherMoved, tookMs, said: posesSaid(serial, count, tookMs, joints, otherMoved) } };
  } catch (error) {
    return await failed(`the command could not be sent: ${error instanceof Error ? error.message : String(error)}`).catch(() => ({
      ok: false as const,
      problem: `the command could not be sent: ${error instanceof Error ? error.message : String(error)}`,
    }));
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
