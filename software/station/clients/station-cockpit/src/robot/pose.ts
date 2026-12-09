import type { DrivenJoint, Drives } from './identify.ts';
import { aboutAxis, after, fromRollPitchYaw, send, type Quat, type Vec3 } from './kinematics.ts';
import { rootLink, type Joint, type Pose, type RobotDescription } from './urdf.ts';

/** Where a link's frame is: its origin and its turn. */
export interface Frame {
  position: Vec3;
  rotation: Quat;
}

/** A joint as a servo drives it: where it runs from and to, and which way. */
export interface Drive extends DrivenJoint {
  origin: Pose;
  axis: Vec3;
  prismatic: boolean;
  lower: number;
  upper: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

/**
 * How a servo drives a joint of the description. Null for a joint that does
 * not move, or that the description does not have.
 */
export function driveOf(joint: Joint | undefined, driven: DrivenJoint): Drive | null {
  if (!joint || joint.type === 'fixed') {
    return null;
  }
  // A joint that turns freely has no limits: it is taken as a full turn about its middle.
  const free = joint.type === 'continuous';
  return {
    ...driven,
    origin: joint.origin,
    axis: joint.axis,
    prismatic: joint.type === 'prismatic',
    lower: free ? -Math.PI : (joint.lower ?? 0),
    upper: free ? Math.PI : (joint.upper ?? Math.PI * 2),
  };
}

/** The joint's value for a servo at `at`: 0 at one end of its range, 1 at the other. */
export function jointValue(drive: Drive, at: number): number {
  const across = drive.lower + clamp01(at) * (drive.upper - drive.lower);
  return drive.mirror ? drive.upper - across : across;
}

/** Where a joint puts its child link, in the parent link's frame. */
export function localFrame(drive: Drive, at: number): Frame {
  const value = jointValue(drive, at);
  const turn = fromRollPitchYaw(drive.origin.rpy);
  if (!drive.prismatic) {
    return { position: drive.origin.xyz, rotation: after(aboutAxis(drive.axis, value), turn) };
  }
  // It slides along its axis, which is turned by the joint's origin.
  const along = send(turn, [drive.axis[0] * value, drive.axis[1] * value, drive.axis[2] * value]);
  return { position: add(drive.origin.xyz, along), rotation: turn };
}

/** Applies a frame to a point: where the point is in the frame's parent once the frame is placed. */
function apply(frame: Frame, point: Vec3): Vec3 {
  return add(frame.position, send(frame.rotation, point));
}

function compose(outer: Frame, inner: Frame): Frame {
  return { position: apply(outer, inner.position), rotation: after(outer.rotation, inner.rotation) };
}

const STILL: Frame = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };

/** Where a joint that does not move puts its child link: at its origin, turned as its origin says. */
function fixedFrame(joint: Joint): Frame {
  return { position: joint.origin.xyz, rotation: fromRollPitchYaw(joint.origin.rpy) };
}

/** How far along its range a joint no servo drives sits. */
const UNDRIVEN = 0.5;

/**
 * Where every link's frame is, in the robot's own frame, for servos at
 * `pose`. The robot's base is not applied: this is the description's own
 * frame. A joint no servo drives sits in the middle of its range.
 */
export function forwardKinematics(description: RobotDescription, motors: Drives, pose: readonly number[]): Map<string, Frame> {
  const byName = new Map(description.joints.map((joint) => [joint.name, joint]));
  // How each servo drives each joint, where one does: which servo, and which way the joint runs.
  const servos = new Map<string, { servo: number; driven: DrivenJoint }>();
  motors.forEach((driven, servo) => {
    for (const joint of driven) {
      servos.set(joint.name, { servo, driven: joint });
    }
  });

  const frames = new Map<string, Frame>([[rootLink(description).name, STILL]]);
  let pending = description.joints;
  while (pending.length > 0) {
    const rest: Joint[] = [];
    for (const joint of pending) {
      const parent = frames.get(joint.parent);
      if (!parent) {
        // Its parent link is not placed yet: it comes round again.
        rest.push(joint);
        continue;
      }
      const servo = servos.get(joint.name);
      const moved = driveOf(byName.get(joint.name), servo?.driven ?? { name: joint.name });
      if (!moved) {
        frames.set(joint.child, compose(parent, fixedFrame(joint)));
        continue;
      }
      frames.set(joint.child, compose(parent, localFrame(moved, servo ? (pose[servo.servo] ?? UNDRIVEN) : UNDRIVEN)));
    }
    if (rest.length === pending.length) {
      break;
    }
    pending = rest;
  }
  return frames;
}
