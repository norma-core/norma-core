/**
 * The arm of the sample station, as the robot describes itself. The motor
 * order is the web viewer's device configuration, and every joint's limits are
 * read from the URDF the viewer ships; a servo's ticks map onto its joint's
 * limits the way the viewer maps them. Only the motion is invented.
 *
 * Both are imported from beside this package, so the repository keeps one
 * description of each robot and not a copy of it here.
 *
 * The Lamp stands in for an arm too. The viewer does not describe it: its
 * URDF is the repository's own, under `hardware/lamp/simulation`, and its
 * servos are numbered along it, 1 at the base to 5 at the head, which is the
 * order that description lists its joints in.
 */
import { elrobotFollowerJointNames, so101JointNames } from './viewer-devices.mjs';
import lamp from '../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import elrobotFollower from '../../station-viewer/public/devices/elrobot/elrobot_follower.urdf?raw';
import so101Follower from '../../station-viewer/public/devices/so101/so101_robot_follower.urdf?raw';

export interface UrdfJoint {
  readonly name: string;
  /** Radians; a continuous joint turns freely and has none, so it is taken as a full turn. */
  readonly lower: number;
  readonly upper: number;
}

/** The joints a description lets something drive, by name. Fixed joints are left out. */
export function readUrdfJoints(urdf: string): Map<string, UrdfJoint> {
  const joints = new Map<string, UrdfJoint>();
  const element = /<joint\s+name="([^"]+)"\s+type="([^"]+)"[^>]*>([\s\S]*?)<\/joint>/g;
  for (const [, name, type, body] of urdf.matchAll(element)) {
    if (type === 'fixed') {
      continue;
    }
    const limit = /<limit\b[^>]*>/.exec(body ?? '')?.[0] ?? '';
    const bound = (key: string): number => Number(new RegExp(`\\b${key}="([^"]+)"`).exec(limit)?.[1] ?? Number.NaN);
    joints.set(name!, { name: name!, lower: bound('lower'), upper: bound('upper') });
  }
  return joints;
}

/** A servo of the arm: the joint it drives and how its ticks map onto that joint. */
export interface Motor {
  readonly joint: string;
  readonly lower: number;
  readonly upper: number;
  /** Servo ticks at the joint's lower and upper limit. */
  readonly rangeMin: number;
  readonly rangeMax: number;
}

/** How an arm moves by itself. Where a servo is, is written as 0 at its joint's lower limit and 1 at its upper. */
export interface Moves {
  /** Where every servo rests before anything has moved it. */
  readonly home: readonly number[];
  /** Where servo `index` is `since` seconds into a take. */
  at(index: number, since: number): number;
  /**
   * How much of its joint's range a servo covers in a second on its way home once a take is over. An arm that says
   * none holds the pose the take left it in.
   */
  readonly homeward?: number;
}

export interface Arm {
  readonly id: string;
  readonly label: string;
  readonly motors: readonly Motor[];
  readonly moves: Moves;
}

/** A pick-and-place every nine seconds: reach, close, lift, place, open. */
const CYCLE_SECONDS = 9;

/** An arm at work: every joint swings about its middle, and the last servo, the gripper, closes on what is carried. */
function pickAndPlace(motors: readonly Motor[]): Moves {
  const gripper = motors.length - 1;
  return {
    // Home: the middle of every joint, the gripper open.
    home: motors.map((_, index) => (index === gripper ? 0.08 : 0.5)),
    at(index, since) {
      if (index === gripper) {
        // Closed while the arm lifts and carries, with a quarter second to open or close.
        const inCycle = since % CYCLE_SECONDS;
        return 0.08 + 0.84 * Math.max(0, Math.min(1, Math.min((inCycle - 3.4) / 0.25, (6.6 - inCycle) / 0.25)));
      }
      return 0.5 + 0.32 * Math.cos((2 * Math.PI * since) / CYCLE_SECONDS - index * 0.9);
    },
  };
}

const DEGREE = Math.PI / 180;

/**
 * The Lamp's home, in degrees of its description: standing straight up, its upper arm, forearm and neck in one line
 * over its base, its head level and facing ahead. Nothing leans there, so nothing would fall were its servos let go:
 * it is the pose a lamp can rest free in.
 */
const LAMP_HOME: Readonly<Record<string, number>> = { base_yaw: 0, shoulder: 90, elbow: 0, wrist: 0, head_roll: 0 };

/**
 * How the Lamp moves by itself: it looks from side to side, nods and tilts its head, a few degrees each and slowly,
 * as a lamp does and an arm at work does not. Each joint sways so many degrees either side of home, there and back
 * in so many seconds.
 */
const LAMP_SWAY: Readonly<Record<string, { readonly degrees: number; readonly seconds: number }>> = {
  base_yaw: { degrees: 24, seconds: 16 },
  shoulder: { degrees: 5, seconds: 8 },
  elbow: { degrees: 10, seconds: 8 },
  wrist: { degrees: 12, seconds: 8 },
  head_roll: { degrees: 14, seconds: 12 },
};

/** The Lamp looking about. Every take begins at home, and once it is over the Lamp comes back there and stands. */
function lampLooksAbout(motors: readonly Motor[]): Moves {
  const joints = motors.map((motor) => {
    const home = LAMP_HOME[motor.joint];
    const sway = LAMP_SWAY[motor.joint];
    if (home === undefined || sway === undefined) {
      throw new Error(`lamp: the sample station has no home and no sway for the joint ${motor.joint}`);
    }
    const span = motor.upper - motor.lower;
    return { home: (home * DEGREE - motor.lower) / span, sway: (sway.degrees * DEGREE) / span, seconds: sway.seconds };
  });
  return {
    home: joints.map((joint) => joint.home),
    at(index, since) {
      const joint = joints[index]!;
      return joint.home + joint.sway * Math.sin((2 * Math.PI * since) / joint.seconds);
    },
    // As gently as it sways: a twentieth of a joint's range a second is nine degrees of the base's.
    homeward: 0.05,
  };
}

/** One turn of the servo, in ticks. */
const SERVO_TICKS = 4095;

function describe(
  id: string,
  label: string,
  urdf: string,
  motorJoints: ReadonlyArray<string | readonly string[]>,
  moves: (motors: readonly Motor[]) => Moves = pickAndPlace,
): Arm {
  const joints = readUrdfJoints(urdf);
  const motors = motorJoints.map((names, index) => {
    // Where one servo drives several joints of the description, the first stands for them.
    const name = typeof names === 'string' ? names : names[0];
    const joint = name ? joints.get(name) : undefined;
    if (!joint) {
      throw new Error(`${id}: the description has no joint for motor ${index + 1}`);
    }
    const lower = Number.isFinite(joint.lower) ? joint.lower : -Math.PI;
    const upper = Number.isFinite(joint.upper) ? joint.upper : Math.PI;
    const ticks = (radians: number): number => Math.round(((radians + Math.PI) / (2 * Math.PI)) * SERVO_TICKS);
    return { joint: joint.name, lower, upper, rangeMin: ticks(lower), rangeMax: ticks(upper) };
  });
  return { id, label, motors, moves: moves(motors) };
}

export const ARMS = {
  so101: describe('so101', 'SO-101 follower', so101Follower, so101JointNames),
  elrobot: describe('elrobot', 'elrobot follower', elrobotFollower, elrobotFollowerJointNames),
  lamp: describe('lamp', 'Lamp', lamp, [...readUrdfJoints(lamp).keys()], lampLooksAbout),
} as const;

export type ArmId = keyof typeof ARMS;

/** One servo's state, as the station records it in an inference frame. */
export interface ServoState {
  readonly rangeMin: number;
  readonly rangeMax: number;
  readonly position: number;
  readonly positionNorm: number;
  readonly goal: number;
  readonly goalNorm: number;
  readonly currentMa: number;
  readonly velocity: number;
}

/** The goal leads the position by this much, as a commanded position does. */
const GOAL_LEAD_SECONDS = 0.12;

/**
 * Moves an arm the way it says it moves by itself (`Moves`), inside every
 * joint's limits: through its takes, and while the station is idle holding
 * the pose, or on its way home where the arm says it goes there. Where a
 * servo is, is written as 0 at its joint's lower limit and 1 at its upper.
 */
export class ArmMotion {
  private readonly at: number[];
  private readonly angle: number[];

  constructor(readonly arm: Arm) {
    this.at = [...arm.moves.home];
    this.angle = arm.motors.map((motor, index) => ArmMotion.radians(motor, this.at[index]!));
  }

  /** The servos `since` seconds into a take, or `dt` further into resting when `since` is null. */
  servos(since: number | null, dt: number, noise: () => number): ServoState[] {
    const moves = this.arm.moves;
    return this.arm.motors.map((motor, index) => {
      const target = since === null ? this.resting(index, dt) : moves.at(index, since);
      const ahead = since === null ? target : moves.at(index, since + GOAL_LEAD_SECONDS);
      const angle = ArmMotion.radians(motor, target);
      const before = this.angle[index]!;
      const moved = Math.abs(target - this.at[index]!);
      this.at[index] = target;
      this.angle[index] = angle;
      const goalNorm = Math.round(ahead * 100) / 100;
      return {
        rangeMin: motor.rangeMin,
        rangeMax: motor.rangeMax,
        position: Math.round(motor.rangeMin + target * (motor.rangeMax - motor.rangeMin)),
        positionNorm: target,
        goal: Math.round(motor.rangeMin + goalNorm * (motor.rangeMax - motor.rangeMin)),
        goalNorm,
        // Speed in degrees a second; current rises with how fast the servo has to move.
        velocity: Math.round((Math.abs(angle - before) / Math.max(dt, 1e-3)) * (180 / Math.PI)),
        currentMa: Math.round(Math.max(60, 95 + 620 * Math.min(1, moved / Math.max(dt, 1e-3) / 0.9) + 40 * noise())),
      };
    });
  }

  /** Where a servo at rest is `dt` seconds on: where it was, or that much nearer home where the arm goes there. */
  private resting(index: number, dt: number): number {
    const { home, homeward } = this.arm.moves;
    const at = this.at[index]!;
    if (homeward === undefined) {
      return at;
    }
    const left = home[index]! - at;
    const step = homeward * dt;
    return Math.abs(left) <= step ? home[index]! : at + Math.sign(left) * step;
  }

  private static radians(motor: Motor, at: number): number {
    return motor.lower + at * (motor.upper - motor.lower);
  }
}

/** The registers of a servo an obedient arm takes writes to (the console's `bench/motion.ts` writes the same). */
const WRITTEN = { torque: 0x28, acceleration: 0x29, goal: 0x2a, speed: 0x2e } as const;
/** How fast a servo turns when it was told no speed, in ticks a second. */
const FREE_SPEED = 3000;

interface Obedient {
  /** Ticks, kept finer than a servo reports them, so a slow move is not lost between two frames. */
  position: number;
  goal: number;
  torque: boolean;
  /** Ticks a second; zero is as fast as the servo goes. */
  speed: number;
  /** In the servo's units: hundreds of ticks a second, each second. */
  acceleration: number;
  /** Ticks a second, signed. */
  velocity: number;
}

/**
 * An arm that does what its servos are told and nothing else, so that what moves one can be tried without a real one:
 * it rests where it is, free, until a goal is written; a goal arms the servo, which then turns to it at the speed and
 * acceleration it was given and holds there; torque written off frees it where it stands. There is no gravity and no
 * load: a freed joint stays put, and a held one reaches its mark exactly.
 */
export class ObedientArm {
  private readonly servo: Obedient[];
  /** The Lamp's pitch joints by their index, where a box stands in its way (`MOCK_LAMP_BOX`); null for any other arm, or no box. */
  private readonly box: { top: number; near: number; pitch: readonly number[] } | null;
  /** The pitch joints held back by the box on the last step, so that they draw the current of a servo pushing. */
  private pressing = new Set<number>();

  /** `at` is where every servo starts, in ticks, in the arm's motor order. */
  constructor(
    readonly arm: Arm,
    at: readonly number[],
  ) {
    this.servo = arm.motors.map((motor, index) => {
      const position = at[index] ?? Math.round((motor.rangeMin + motor.rangeMax) / 2);
      return { position, goal: position, torque: false, speed: 0, acceleration: 0, velocity: 0 };
    });
    this.box = lampBox(arm);
  }

  /** The Lamp's head (the end of its neck) where its servos stand at `positions`: how far ahead of its base's axis, and how high over its underside, in metres. */
  private head(positions: readonly number[]): { reach: number; height: number } {
    const [shoulder, elbow, wrist] = this.box!.pitch.map((index) => {
      const motor = this.arm.motors[index]!;
      return motor.lower + ((positions[index]! - motor.rangeMin) / (motor.rangeMax - motor.rangeMin)) * (motor.upper - motor.lower);
    });
    // Each pitch joint turns about the arm's -y: a link at angle a from level runs (cos a, sin a) in (ahead, up).
    const a1 = shoulder!;
    const a2 = a1 + elbow!;
    const a3 = a2 + wrist!;
    return {
      reach: LAMP_SHOULDER.ahead + LAMP_LINKS[0] * Math.cos(a1) + LAMP_LINKS[1] * Math.cos(a2) + LAMP_LINKS[2] * Math.cos(a3),
      height: LAMP_SHOULDER.up + LAMP_LINKS[0] * Math.sin(a1) + LAMP_LINKS[1] * Math.sin(a2) + LAMP_LINKS[2] * Math.sin(a3),
    };
  }

  private inBox(positions: readonly number[]): number {
    const head = this.head(positions);
    return head.reach >= this.box!.near ? Math.max(0, this.box!.top - head.height) : 0;
  }

  /** One register write to motor `id` (counted from one), as a station's bus driver makes it. Others are taken and forgotten. */
  write(id: number, address: number, value: Uint8Array): void {
    const servo = this.servo[id - 1];
    if (!servo) {
      return;
    }
    const word = (value[0] ?? 0) | ((value[1] ?? 0) << 8);
    if (address === WRITTEN.torque) {
      servo.torque = (value[0] ?? 0) !== 0;
      if (!servo.torque) {
        servo.velocity = 0;
      }
    } else if (address === WRITTEN.acceleration) {
      servo.acceleration = value[0] ?? 0;
    } else if (address === WRITTEN.speed) {
      servo.speed = word;
    } else if (address === WRITTEN.goal) {
      // On this servo's firmware a goal is what arms it.
      servo.goal = word & 0xfff;
      servo.torque = true;
    }
  }

  /** The servos `dt` seconds on, and whether each holds. */
  servos(dt: number, noise: () => number): Array<ServoState & { torque: boolean }> {
    const before = this.servo.map((servo) => servo.position);
    this.arm.motors.forEach((_, index) => this.turn(this.servo[index]!, dt));
    this.pressing = new Set();
    if (this.box) {
      // The head may not go into the box, nor deeper where it is in: the pitch joints stay where they were, pushing
      // for as long as their goals lie the other side of it.
      if (this.inBox(this.servo.map((servo) => servo.position)) > this.inBox(before) + 1e-9) {
        for (const index of this.box.pitch) {
          const servo = this.servo[index]!;
          if (servo.position !== before[index]) {
            this.pressing.add(index);
          }
          servo.position = before[index]!;
          servo.velocity = 0;
        }
      }
    }
    return this.arm.motors.map((motor, index) => {
      const servo = this.servo[index]!;
      const span = motor.rangeMax - motor.rangeMin;
      const turning = Math.abs(servo.velocity);
      return {
        rangeMin: motor.rangeMin,
        rangeMax: motor.rangeMax,
        position: Math.round(servo.position),
        positionNorm: (servo.position - motor.rangeMin) / span,
        goal: servo.goal,
        goalNorm: Math.round(((servo.goal - motor.rangeMin) / span) * 100) / 100,
        velocity: Math.round(servo.velocity),
        // A free servo draws next to nothing, a holding one a little, a turning one more with its speed, and one
        // pushing against the box a lot (under the console's guard, as a servo at its torque limit would).
        currentMa: Math.round(
          Math.max(0, this.pressing.has(index) ? 430 + 25 * noise() : servo.torque ? 28 + 0.9 * Math.min(turning, 200) + 4 * noise() : 3 + 2 * noise()),
        ),
        torque: servo.torque,
      };
    });
  }

  /** One servo `dt` seconds on: toward its goal where it holds, at the speed and acceleration it was given. */
  private turn(servo: Obedient, dt: number): void {
    if (!servo.torque) {
      return;
    }
    const left = servo.goal - servo.position;
    const ramp = Math.max(1, servo.acceleration) * 100;
    const top = servo.speed > 0 ? servo.speed : FREE_SPEED;
    // As fast as it may go and still stop on its mark.
    const wanted = Math.sign(left) * Math.min(top, Math.sqrt(2 * ramp * Math.abs(left)));
    const change = Math.max(-ramp * dt, Math.min(ramp * dt, wanted - servo.velocity));
    servo.velocity += change;
    if (Math.abs(left) <= Math.max(0.5, Math.abs(servo.velocity) * dt)) {
      servo.position = servo.goal;
      servo.velocity = 0;
    } else {
      servo.position += servo.velocity * dt;
    }
  }
}

/** Where the Lamp's shoulder axis is from its base (ahead of the base's axis, up from its underside) and how long its upper arm, forearm and neck are, in metres, by its description. */
const LAMP_SHOULDER = { ahead: -0.031, up: 0.10826 } as const;
const LAMP_LINKS = [0.13, 0.13, 0.0753] as const;

/**
 * A box in the Lamp's way, for trying a move that stops where it touches something: `MOCK_LAMP_BOX=<top>,<near>` puts
 * the top of a wide box `top` metres over the Lamp's underside, from `near` metres ahead of its base's axis outwards,
 * whichever way the base is turned. The head (the end of the neck) does not go into it: the shoulder, elbow and wrist
 * stop where they touch it, and draw the current of a servo pushing for as long as they are told to go on.
 */
function lampBox(arm: Arm): { top: number; near: number; pitch: readonly number[] } | null {
  const said = process.env.MOCK_LAMP_BOX;
  if (!said || arm.id !== 'lamp') {
    return null;
  }
  const [top, near] = said.split(',').map(Number);
  const pitch = ['shoulder', 'elbow', 'wrist'].map((joint) => arm.motors.findIndex((motor) => motor.joint === joint));
  if (!Number.isFinite(top) || !Number.isFinite(near) || pitch.some((index) => index < 0)) {
    throw new Error(`MOCK_LAMP_BOX=${said}: give "<top>,<near>" in metres, for an arm with a shoulder, elbow and wrist`);
  }
  return { top: top!, near: near!, pitch };
}
