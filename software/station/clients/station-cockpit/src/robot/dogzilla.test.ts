import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BODY_BELLY_HEIGHT, DEFAULT_SERVO_ANGLES, DOGZILLA_LITE_URDF, DOGZILLA_SERVOS, GRIPPER_SERVO_INDEX } from './devices.mjs';
import { bodyTurn, dogzillaBody, dogzillaBodyHeight, dogzillaPose } from './dogzilla.ts';
import { send } from './kinematics.ts';
import { parseUrdf } from './urdf.ts';

const urdfPath = fileURLToPath(new URL(`../../../station-viewer/public/${DOGZILLA_LITE_URDF}`, import.meta.url));
const description = parseUrdf(readFileSync(urdfPath, 'utf8'));

describe('DOGZILLA Lite kinematics and pose', () => {
  it('maps the 15 driver servos to the URDF joints with the shared signs', () => {
    expect(DOGZILLA_SERVOS).toHaveLength(15);
    expect(DOGZILLA_SERVOS[GRIPPER_SERVO_INDEX]!.id).toBe(51);
    expect(DOGZILLA_SERVOS[GRIPPER_SERVO_INDEX]!.joint).toBeNull();
    const urdfJoints = new Set(description.joints.map((joint) => joint.name));
    for (const servo of DOGZILLA_SERVOS) {
      if (servo.joint !== null) {
        expect(urdfJoints.has(servo.joint)).toBe(true);
      }
    }
  });

  it('converts default standing angles into in-range 0..1 pose values', () => {
    const result = dogzillaPose(DEFAULT_SERVO_ANGLES, description.joints);
    expect(result.pose).toHaveLength(15);
    expect(result.outOfLimits).toEqual([]);
    for (const value of result.pose) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    expect(result.pose[GRIPPER_SERVO_INDEX]).toBe(0.5);
  });

  it('clamps angles outside the URDF limits and reports them in outOfLimits', () => {
    const extreme = [...DEFAULT_SERVO_ANGLES];
    extreme[1] = 175; // FL thigh way past limit
    extreme[13] = -170; // forearm way past limit
    const result = dogzillaPose(extreme, description.joints);
    expect(result.pose[1]).toBe(1);
    expect(result.pose[13]).toBe(0);
    expect(result.outOfLimits.map((one) => one.servo.joint)).toEqual(['FL_thigh_joint', 'forearm_joint']);
  });

  it('computes body lift from the lowest foot and lowers when crouching', () => {
    const standing = dogzillaPose(DEFAULT_SERVO_ANGLES, description.joints).pose;
    const standLift = dogzillaBodyHeight(description.joints, standing);
    expect(standLift).toBeGreaterThan(BODY_BELLY_HEIGHT);
    expect(standLift).toBeLessThan(0.25);

    const crouchedAngles = [...DEFAULT_SERVO_ANGLES];
    for (const base of [0, 3, 6, 9]) {
      crouchedAngles[base] = -60;
      crouchedAngles[base + 1] = 55;
    }
    const crouched = dogzillaPose(crouchedAngles, description.joints).pose;
    const crouchLift = dogzillaBodyHeight(description.joints, crouched);
    expect(crouchLift).toBeGreaterThanOrEqual(BODY_BELLY_HEIGHT);
    expect(crouchLift).toBeLessThan(standLift);
  });

  it('builds body lift and roll/pitch tilt while ignoring yaw', () => {
    const standing = dogzillaPose(DEFAULT_SERVO_ANGLES, description.joints).pose;
    const body = dogzillaBody({ roll: 12, pitch: -8 }, description.joints, standing);
    expect(body.liftM).toBeGreaterThan(BODY_BELLY_HEIGHT);
    expect(body.rollDeg).toBe(12);
    expect(body.pitchDeg).toBe(-8);

    // Zero tilt leaves up (+y) and forward (+z) untouched.
    const identity = bodyTurn(0, 0);
    expect(send(identity, [0, 1, 0])).toEqual([0, 1, 0]);
    expect(send(identity, [0, 0, 1])).toEqual([0, 0, 1]);

    // Positive roll tilts +y toward -x (about +z), leaving +z unchanged.
    const rolled = bodyTurn(90, 0);
    const upRolled = send(rolled, [0, 1, 0]);
    expect(upRolled[0]).toBeCloseTo(-1, 5);
    expect(upRolled[1]).toBeCloseTo(0, 5);
    expect(send(rolled, [0, 0, 1])[2]).toBeCloseTo(1, 5);

    // Positive pitch tilts +y toward +z (about +x), leaving +x unchanged.
    const pitched = bodyTurn(0, 90);
    const upPitched = send(pitched, [0, 1, 0]);
    expect(upPitched[1]).toBeCloseTo(0, 5);
    expect(upPitched[2]).toBeCloseTo(1, 5);
    expect(send(pitched, [1, 0, 0])[0]).toBeCloseTo(1, 5);
  });
});
