import { describe, expect, it } from 'vitest';
import elrobotFollower from '../../../station-viewer/public/devices/elrobot/elrobot_follower.urdf?raw';
import lamp from '../../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import { deviceById } from '../robot/identify.ts';
import { driveOf, type Drive } from '../robot/pose.ts';
import { parseUrdf } from '../robot/urdf.ts';
import { angleAt, angleEnds, positionAt, stepDegrees, stepTicks } from './degrees.ts';
import { LAMP } from './models.ts';
import { FULL_RANGE, TICKS_A_TURN } from './servo.ts';

/** How a model's servo drives the first of its joints, read from the model's own description. */
function driveNamed(urdf: string, motors: typeof LAMP.motors, name: string): Drive {
  const driven = motors.map((joints) => joints[0]!).find((joint) => joint.name === name)!;
  return driveOf(parseUrdf(urdf).joints.find((joint) => joint.name === name), driven)!;
}

/** The lamp's shoulder runs from 35 to 105 degrees in its description; the ElRobot's gripper gear from 0 to 126.2, mirrored. */
const shoulder = driveNamed(lamp, LAMP.motors, 'shoulder');
const gripper = driveNamed(elrobotFollower, deviceById('elrobot-follower')!.motors, 'rev_motor_08');
const range = { min: 1000, max: 3000, calibrated: true };

describe('a step in degrees', () => {
  it('is the servo\'s: 4,096 ticks a turn', () => {
    // Catches a step scaled by the joint's range in place of the servo's turn: 64 ticks are the 5.6 degrees servos.move says they are.
    expect(TICKS_A_TURN).toBe(4096);
    expect(stepTicks(360, shoulder)).toBe(4096);
    expect(stepTicks(5.625, shoulder)).toBe(64);
    expect(stepDegrees(64, shoulder)).toBe(5.625);
    expect(stepTicks(10, shoulder)).toBe(114);
  });

  it('goes the other way for a mirrored joint', () => {
    // Catches the gripper asked to open by degrees and sent shut.
    expect(gripper.mirror).toBe(true);
    expect(stepTicks(10, gripper)).toBe(-114);
    expect(stepDegrees(64, gripper)).toBe(-5.625);
    expect(stepTicks(0, gripper)).toBe(0);
    expect(stepDegrees(0, gripper)).toBe(0);
  });

  it('comes back as the ticks it was', () => {
    // Catches an answer's degrees, said back as a step, landing a tick off.
    for (const drive of [shoulder, gripper]) {
      for (let ticks = -64; ticks <= 64; ticks += 1) {
        expect(stepTicks(stepDegrees(ticks, drive), drive)).toBe(ticks);
      }
    }
  });
});

describe('an angle by the description', () => {
  it('is where the servo sits in its range, laid over the joint\'s', () => {
    // Catches an angle said that is not the angle drawn: the ends of the servo's range are the description's limits.
    expect(angleAt(1000, shoulder, range)).toBeCloseTo(35, 3);
    expect(angleAt(2000, shoulder, range)).toBeCloseTo(70, 3);
    expect(angleAt(3000, shoulder, range)).toBeCloseTo(105, 3);
    expect(angleEnds(shoulder).bottom).toBeCloseTo(35, 3);
    expect(angleEnds(shoulder).top).toBeCloseTo(105, 3);
  });

  it('runs from the upper limit down for a mirrored joint', () => {
    expect(angleAt(1000, gripper, range)).toBeCloseTo(126.211, 2);
    expect(angleAt(3000, gripper, range)).toBeCloseTo(0, 3);
    expect(angleEnds(gripper).bottom).toBeGreaterThan(angleEnds(gripper).top);
  });

  it('is the nearer end for a position outside the range, as the joint is drawn', () => {
    expect(angleAt(500, shoulder, range)).toBeCloseTo(35, 3);
    expect(angleAt(3500, shoulder, range)).toBeCloseTo(105, 3);
  });

  it('comes back as the position it was', () => {
    // Catches a position said as an angle and asked for again arriving a tick off, mirrored or not.
    for (const drive of [shoulder, gripper]) {
      for (let position = range.min; position <= range.max; position += 1) {
        expect(positionAt(angleAt(position, drive, range), drive, range)).toBe(position);
      }
    }
  });

  it('has no position outside the joint\'s range', () => {
    // Catches a joint sent to its limit when it was asked for an angle it does not have.
    expect(positionAt(70, shoulder, range)).toBe(2000);
    expect(positionAt(120, shoulder, range)).toBeNull();
    expect(positionAt(34.5, shoulder, range)).toBeNull();
    expect(positionAt(Number.NaN, shoulder, range)).toBeNull();
    // An end as an answer writes it, to a tenth of a degree, is that end.
    expect(positionAt(105.04, shoulder, range)).toBe(3000);
    expect(positionAt(34.96, shoulder, range)).toBe(1000);
    expect(positionAt(-0.04, gripper, range)).toBe(3000);
  });

  it('has no position where there is no range to lay it over', () => {
    expect(positionAt(70, shoulder, { min: 2000, max: 2000, calibrated: false })).toBeNull();
    expect(positionAt(0, { ...shoulder, lower: 1, upper: 1 }, range)).toBeNull();
    // A servo with no range of its own is laid over its whole turn, as the console draws it: a quarter of the way up the joint is a quarter of the turn.
    expect(positionAt(52.5, shoulder, { ...FULL_RANGE, calibrated: false })).toBe(1024);
  });
});
