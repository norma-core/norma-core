/**
 * The arm of the sample station, as the robot describes itself. The motor
 * order is the web viewer's device configuration, and every joint's limits are
 * read from the URDF the viewer ships; a servo's ticks map onto its joint's
 * limits the way the viewer maps them. Only the motion is invented.
 *
 * Both are imported from beside this package, so the repository keeps one
 * description of each robot and not a copy of it here.
 */
import { elrobotFollowerJointNames, so101JointNames } from './viewer-devices.mjs';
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

export interface Arm {
  readonly id: string;
  readonly label: string;
  readonly motors: readonly Motor[];
}

/** One turn of the servo, in ticks. */
const SERVO_TICKS = 4095;

function describe(id: string, label: string, urdf: string, motorJoints: ReadonlyArray<string | readonly string[]>): Arm {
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
  return { id, label, motors };
}

export const ARMS = {
  so101: describe('so101', 'SO-101 follower', so101Follower, so101JointNames),
  elrobot: describe('elrobot', 'elrobot follower', elrobotFollower, elrobotFollowerJointNames),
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

/** A pick-and-place every nine seconds: reach, close, lift, place, open. */
const CYCLE_SECONDS = 9;
/** The goal leads the position by this much, as a commanded position does. */
const GOAL_LEAD_SECONDS = 0.12;

/**
 * Moves an arm through a pick-and-place, inside every joint's limits, and
 * holds the pose while the station is idle. Where a servo is, is written as 0
 * at its joint's lower limit and 1 at its upper.
 */
export class ArmMotion {
  private readonly at: number[];
  private readonly angle: number[];

  constructor(readonly arm: Arm) {
    // Home: the middle of every joint, the gripper open.
    this.at = arm.motors.map((_, index) => (index === arm.motors.length - 1 ? 0.08 : 0.5));
    this.angle = arm.motors.map((motor, index) => ArmMotion.radians(motor, this.at[index]!));
  }

  /** The servos `since` seconds into a take, or holding the pose when `since` is null. */
  servos(since: number | null, dt: number, noise: () => number): ServoState[] {
    return this.arm.motors.map((motor, index) => {
      const last = index === this.arm.motors.length - 1;
      const target = since === null ? this.at[index]! : ArmMotion.target(index, last, since);
      const ahead = since === null ? target : ArmMotion.target(index, last, since + GOAL_LEAD_SECONDS);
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

  private static radians(motor: Motor, at: number): number {
    return motor.lower + at * (motor.upper - motor.lower);
  }

  private static target(index: number, gripper: boolean, since: number): number {
    if (gripper) {
      // Closed while the arm lifts and carries, with a quarter second to open or close.
      const inCycle = since % CYCLE_SECONDS;
      return 0.08 + 0.84 * Math.max(0, Math.min(1, Math.min((inCycle - 3.4) / 0.25, (6.6 - inCycle) / 0.25)));
    }
    return 0.5 + 0.32 * Math.cos((2 * Math.PI * since) / CYCLE_SECONDS - index * 0.9);
  }
}
