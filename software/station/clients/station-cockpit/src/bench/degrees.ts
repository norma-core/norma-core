/**
 * A joint's place and a servo's step, in degrees.
 *
 * The console does not measure a joint's angle. It draws a joint by where its
 * servo sits in its calibrated range, laid over the range the robot's
 * description gives that joint (`servoNorm`, `jointValue`). So an angle here
 * is the description's, the one the joint is drawn at, and whoever says one
 * says "by the description". A step is the servo's own: a tick is the same
 * part of a turn wherever the range begins, and only which way the joint
 * goes as the ticks go up is the description's to say.
 */

import type { DrivenJoint } from '../robot/identify.ts';
import { jointValue, type Drive } from '../robot/pose.ts';
import { FULL_RANGE, servoNorm, type ServoRange } from './servo.ts';

/**
 * The ticks a servo counts in one turn: the 4,096 that `FULL_RANGE` runs
 * over. Every bus the console reads is of ST3215 servos and no reading says a
 * servo's model, so one number stands for them all.
 */
export const TICKS_A_TURN = FULL_RANGE.max - FULL_RANGE.min + 1;

/**
 * How far past an end of its range an angle may be said and still be that
 * end, in degrees: half of the tenth of a degree an angle is written to, so
 * that an end read from an answer can be said back.
 */
const END_SLACK = 0.05;

const inDegrees = (radians: number): number => (radians * 180) / Math.PI;

/** Which way a joint goes as its servo's ticks go up, by its description: 1 toward its upper limit, -1 toward its lower where it is mirrored. */
const wayOf = (driven: Pick<DrivenJoint, 'mirror'>): 1 | -1 => (driven.mirror ? -1 : 1);

/**
 * The ticks of a step said in degrees, to the nearest whole tick. More
 * degrees are toward the upper limit of the joint's description, so they are
 * more ticks, or fewer where the joint is mirrored.
 */
export function stepTicks(degrees: number, driven: Pick<DrivenJoint, 'mirror'>): number {
  // Adding zero makes a step of no ticks 0 for a mirrored joint too, where it would be -0.
  return wayOf(driven) * Math.round((degrees * TICKS_A_TURN) / 360) + 0;
}

/** The degrees of a step in ticks, signed as the description has the joint go: more is toward its upper limit. */
export function stepDegrees(ticks: number, driven: Pick<DrivenJoint, 'mirror'>): number {
  return (wayOf(driven) * ticks * 360) / TICKS_A_TURN + 0;
}

/**
 * The angles the description has a joint at with its servo at the bottom of
 * its range and at the top, in degrees. They are taken from `jointValue`, so
 * they are the angles the joint is drawn at: its lower and upper limits, the
 * other way about where it is mirrored.
 */
export function angleEnds(drive: Drive): { bottom: number; top: number } {
  return { bottom: inDegrees(jointValue(drive, 0)), top: inDegrees(jointValue(drive, 1)) };
}

/**
 * The angle the description has a joint at for a servo's position, in
 * degrees: where the position sits in the servo's range, laid over the
 * joint's, exactly as the joint is drawn. A position outside the range is the
 * nearer end, as it is drawn. For a joint that turns: one that slides has a
 * distance, which this is not.
 */
export function angleAt(position: number, drive: Drive, range: ServoRange): number {
  return inDegrees(jointValue(drive, servoNorm(position, range)));
}

/**
 * The servo's position for an angle said by the description, to the nearest
 * tick: `angleAt` the other way about. Null for an angle outside the joint's
 * range, which the joint is drawn at for no position of the servo, and where
 * the joint or the servo has no range to lay one over the other.
 */
export function positionAt(degrees: number, drive: Drive, range: ServoRange): number | null {
  const { bottom, top } = angleEnds(drive);
  const ticks = range.max - range.min;
  if (top === bottom || ticks <= 0) {
    return null;
  }
  const along = (degrees - bottom) / (top - bottom);
  const slack = END_SLACK / Math.abs(top - bottom);
  // Written so that what is no number is refused with what is outside.
  if (!(along >= -slack && along <= 1 + slack)) {
    return null;
  }
  return Math.round(range.min + Math.min(1, Math.max(0, along)) * ticks);
}
