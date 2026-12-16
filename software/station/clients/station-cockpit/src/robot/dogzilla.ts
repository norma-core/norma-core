/**
 * Pure kinematics and pose conversion for the Yahboom DOGZILLA Lite.
 *
 * The station's `yahboom-dogzilla-lite/inference` queue reports 15 servo
 * angles in degrees and 15 raw positions (0..255), plus IMU roll/pitch/yaw.
 * This module turns those into:
 * - the normalised 0..1 pose array the HUD's `RobotModel` takes, clamped to
 *   each joint's URDF limits, together with any joints outside those limits;
 * - the body's height above the floor (`liftM`) from the lowest foot, matching
 *   the web viewer's `bodyHeightAboveGround`;
 * - the body's tilt quaternion from IMU roll and pitch (yaw is not drawn).
 *
 * Kept free of PixiJS and Svelte so it is tested in Node and shared between
 * the renderer and the bench's link-frame maths.
 */

import {
  BODY_BELLY_HEIGHT,
  DOGZILLA_LEGS,
  DOGZILLA_SERVOS,
  FOOT_CENTER_X,
  FOOT_CENTER_Y,
  FOOT_RADIUS,
  type DogzillaServo,
} from './devices.mjs';
import { aboutAxis, after, send, type Quat, type Vec3 } from './kinematics.ts';
import { driveOf, localFrame, type Frame } from './pose.ts';
import type { Joint } from './urdf.ts';

const DEG_TO_RAD = Math.PI / 180;

/** A robot's body offset and tilt inside its own frame, between the floor (`y = 0`) and the root link. */
export interface RobotBody {
  /** Height of the body's origin above the floor, in metres. */
  readonly liftM: number;
  /** IMU roll in degrees (about the robot's forward axis, +z). */
  readonly rollDeg: number;
  /** IMU pitch in degrees (about the robot's left axis, +x). */
  readonly pitchDeg: number;
}

/** A DOGZILLA joint whose angle from the driver lies outside the URDF's limits. */
export interface DogzillaJointLimit {
  readonly servo: DogzillaServo;
  readonly angleDeg: number;
  readonly jointRad: number;
  readonly lowerRad: number;
  readonly upperRad: number;
  readonly clampedRad: number;
}

export interface DogzillaPoseResult {
  /** One value from 0 to 1 per servo in driver order (15 values); gripper (index 12) is 0.5. */
  readonly pose: number[];
  /** Joints whose angle exceeded the URDF limits and were clamped when drawn. */
  readonly outOfLimits: DogzillaJointLimit[];
}

/**
 * Turns the driver's 15 servo angles (in degrees) into the 0..1 pose array for
 * `RobotModel`, using the shared servo-to-joint table and the URDF's limits.
 * Angles outside a joint's limits are clamped to [0, 1] and listed in `outOfLimits`.
 */
export function dogzillaPose(angles: readonly number[], joints: readonly Joint[]): DogzillaPoseResult {
  const byName = new Map(joints.map((joint) => [joint.name, joint]));
  const pose: number[] = [];
  const outOfLimits: DogzillaJointLimit[] = [];

  for (const servo of DOGZILLA_SERVOS) {
    if (servo.joint === null) {
      pose.push(0.5);
      continue;
    }
    const drive = driveOf(byName.get(servo.joint), { name: servo.joint });
    if (!drive || drive.upper === drive.lower) {
      pose.push(0.5);
      continue;
    }
    const angleDeg = angles[servo.index] ?? 0;
    const jointRad = servo.sign * angleDeg * DEG_TO_RAD;
    const clampedRad = Math.min(drive.upper, Math.max(drive.lower, jointRad));
    const norm = (clampedRad - drive.lower) / (drive.upper - drive.lower);
    pose.push(norm);
    if (jointRad < drive.lower - 1e-6 || jointRad > drive.upper + 1e-6) {
      outOfLimits.push({
        servo,
        angleDeg,
        jointRad,
        lowerRad: drive.lower,
        upperRad: drive.upper,
        clampedRad,
      });
    }
  }
  return { pose, outOfLimits };
}

function within(outer: Frame, inner: Frame): Frame {
  const moved = send(outer.rotation, inner.position);
  return {
    position: [outer.position[0] + moved[0], outer.position[1] + moved[1], outer.position[2] + moved[2]],
    rotation: after(inner.rotation, outer.rotation),
  };
}

/**
 * Height of the DOGZILLA body's origin above the floor (in metres) so that its
 * lowest foot (or belly) touches the floor, matching the web viewer's
 * `bodyHeightAboveGround`. Computed in the URDF's own frame (z up).
 */
export function dogzillaBodyHeight(joints: readonly Joint[], pose: readonly number[]): number {
  const byName = new Map(joints.map((joint) => [joint.name, joint]));
  let lowest = -BODY_BELLY_HEIGHT;

  for (let legIndex = 0; legIndex < DOGZILLA_LEGS.length; legIndex += 1) {
    const leg = DOGZILLA_LEGS[legIndex]!;
    const base = legIndex * 3;
    const hipDrive = driveOf(byName.get(`${leg.prefix}_hip_joint`), { name: `${leg.prefix}_hip_joint` });
    const thighDrive = driveOf(byName.get(`${leg.prefix}_thigh_joint`), { name: `${leg.prefix}_thigh_joint` });
    const shankDrive = driveOf(byName.get(`${leg.prefix}_shank_joint`), { name: `${leg.prefix}_shank_joint` });
    if (!hipDrive || !thighDrive || !shankDrive) {
      continue;
    }
    const hipFrame = localFrame(hipDrive, pose[base + 2] ?? 0.5);
    const thighFrame = within(hipFrame, localFrame(thighDrive, pose[base + 1] ?? 0.5));
    const shankFrame = within(thighFrame, localFrame(shankDrive, pose[base] ?? 0.5));
    const footLocal: Vec3 = [FOOT_CENTER_X, leg.hipSign * FOOT_CENTER_Y, 0];
    const footOffset = send(shankFrame.rotation, footLocal);
    const footZ = shankFrame.position[2] + footOffset[2];
    lowest = Math.min(lowest, footZ - FOOT_RADIUS);
  }
  return -lowest;
}

/**
 * Body lift and IMU tilt for a DOGZILLA reading. Yaw is intentionally omitted:
 * the robot stays oriented as placed on the bench.
 */
export function dogzillaBody(
  reading: { readonly roll: number | null; readonly pitch: number | null },
  joints: readonly Joint[],
  pose: readonly number[],
): RobotBody {
  return {
    liftM: dogzillaBodyHeight(joints, pose),
    rollDeg: reading.roll ?? 0,
    pitchDeg: reading.pitch ?? 0,
  };
}

/**
 * The quaternion that tilts a robot's body in its own frame (+x left, +y up,
 * +z forward) by IMU roll and pitch in degrees, matching the web viewer's
 * orientation convention (`roll` about forward, `pitch` nose-down about left).
 */
export function bodyTurn(rollDeg: number, pitchDeg: number): Quat {
  return after(aboutAxis([1, 0, 0], pitchDeg * DEG_TO_RAD), aboutAxis([0, 0, 1], rollDeg * DEG_TO_RAD));
}
