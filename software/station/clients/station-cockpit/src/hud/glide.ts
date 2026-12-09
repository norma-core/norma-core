import { slerp, turnAngle, type Quat, type Vec3 } from '../robot/kinematics.ts';

/**
 * How a robot goes to a new place on the bench. Given a new place while it
 * stands in sight, it does not jump there: it glides, easing out of where it
 * was and into where it was said to be, along the straight line between and
 * turning about one axis, so that the eye can follow what moved and where to.
 * What is drawn at the end is the place as said, exactly.
 *
 * The time it takes grows with how far it goes and how far it turns, within a
 * span the eye follows without waiting on it: 0.6 s, and half a second more a
 * metre and 0.15 s more a radian, never more than 1.6 s.
 */

/** Where a thing stands in the frame of what it is on: its origin, and how it is turned. */
export interface Pose {
  at: Vec3;
  turn: Quat;
}

/** How long a glide takes, in milliseconds: the least, more for each metre and each radian, and the most. */
export const GLIDE_MS = { least: 600, perMetre: 500, perRadian: 150, most: 1600 } as const;

/** Closer than this, a pose is the same: a tenth of a millimetre, and a thousandth of a radian. */
const SAME = { metres: 1e-4, radians: 1e-3 } as const;

const apart = (from: Pose, to: Pose): number => Math.hypot(to.at[0] - from.at[0], to.at[1] - from.at[1], to.at[2] - from.at[2]);

/** Whether two poses are the same, to within what the eye can see: no glide between them. */
export function samePose(from: Pose, to: Pose): boolean {
  return apart(from, to) < SAME.metres && turnAngle(from.turn, to.turn) < SAME.radians;
}

/** How long a robot takes to glide from one pose to another, in milliseconds. */
export function glideMs(from: Pose, to: Pose): number {
  const ms = GLIDE_MS.least + apart(from, to) * GLIDE_MS.perMetre + turnAngle(from.turn, to.turn) * GLIDE_MS.perRadian;
  return Math.min(GLIDE_MS.most, ms);
}

/** Eased in and out: slow to leave, slow to arrive, quickest half way. */
const easeInOut = (t: number): number => t * t * (3 - 2 * t);

/** Where a gliding robot is `along` of the way through its glide (0 where it was, 1 where it was said to be). */
export function glideAt(from: Pose, to: Pose, along: number): Pose {
  if (along >= 1) {
    return to;
  }
  const t = easeInOut(Math.max(0, along));
  return {
    at: [from.at[0] + (to.at[0] - from.at[0]) * t, from.at[1] + (to.at[1] - from.at[1]) * t, from.at[2] + (to.at[2] - from.at[2]) * t],
    turn: slerp(from.turn, to.turn, t),
  };
}
