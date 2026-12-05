import { describe, expect, it } from 'vitest';
import elrobotFollower from '../../../station-viewer/public/devices/elrobot/elrobot_follower.urdf?raw';
import elrobotLeader from '../../../station-viewer/public/devices/elrobot/elrobot_leader.urdf?raw';
import so101Follower from '../../../station-viewer/public/devices/so101/so101_robot_follower.urdf?raw';
import { deviceById } from './identify.ts';
import { send, type Quat } from './kinematics.ts';
import { forwardKinematics, type Frame } from './pose.ts';
import { parseUrdf } from './urdf.ts';

const near = (values: readonly number[]): number[] => values.map((value) => Number(value.toFixed(4)) || 0);

/** The turn that undoes another. */
function conjugate(turn: Quat): Quat {
  return [-turn[0], -turn[1], -turn[2], turn[3]];
}

describe('forwardKinematics', () => {
  const elrobot = deviceById('elrobot-follower')!;

  /** Where each link's origin is in another link's frame. */
  function from(base: Frame, link: Frame): number[] {
    const turned = send(conjugate(base.rotation), [
      link.position[0] - base.position[0],
      link.position[1] - base.position[1],
      link.position[2] - base.position[2],
    ]);
    return [...turned];
  }

  it("closes the ElRobot's gripper with both jaws at once, from one servo", () => {
    // Catches a jaw driven the wrong way, which would slide one jaw out as the
    // other comes in. The description ties both jaws to the gear by mimic
    // joints, with multipliers of opposite sign; the viewer writes the same as
    // every joint of the gripper running backwards but the first.
    const description = parseUrdf(elrobotFollower);
    const jaws = ['Gripper_Jaw_01_v1_1', 'Gripper_Jaw_02_v1_1'];
    const axis = description.joints.find((joint) => joint.name === 'rev_motor_08_1')!.axis;
    // Where each jaw's origin is in the gripper's frame, for the gripper's servo at `servo`.
    const positions = (servo: number): number[][] => {
      const frames = forwardKinematics(description, elrobot.motors, elrobot.motors.map((_, index) => (index === 7 ? servo : 0.5)));
      const base = frames.get('Gripper_Base_v1_1')!;
      return jaws.map((jaw) => from(base, frames.get(jaw)!));
    };
    const shut = positions(1);
    let middle: number[] | null = null;
    for (const servo of [0, 0.25, 0.5, 0.75, 1]) {
      const at = positions(servo);
      // The jaws stay symmetric about one point, wherever the servo is. The
      // description ties them to the gear to within a fifth of a millimetre,
      // so that is as exact as the point holds still.
      const midpoint = at[0]!.map((value, which) => (value + at[1]![which]!) / 2);
      middle ??= midpoint;
      midpoint.forEach((value, which) => expect(value).toBeCloseTo(middle![which]!, 3));
      // Each slides the same distance along the axis from where it shuts, the one
      // against the other: 25.5 mm when open, nothing when shut, a straight line between.
      const slides = at.map((origin, jaw) =>
        (origin[0]! - shut[jaw]![0]!) * axis[0] + (origin[1]! - shut[jaw]![1]!) * axis[1] + (origin[2]! - shut[jaw]![2]!) * axis[2],
      );
      expect(slides[0]).toBeCloseTo(-slides[1]!, 5);
      expect(Math.abs(slides[0]!)).toBeCloseTo(0.0255 * (1 - servo), 3);
    }
  });

  it("turns the SO-101 about its base joint through the joint's whole range", () => {
    const so101 = deviceById('so101-follower')!;
    const description = parseUrdf(so101Follower);
    const tip = (servo: number): number[] => {
      const frames = forwardKinematics(description, so101.motors, so101.motors.map(() => servo));
      return near(send(frames.get('shoulder')!.rotation, [0.1, 0, 0]));
    };
    // Swept angle, summed in steps small enough for each to be less than a half turn.
    let swept = 0;
    for (let step = 0; step < 8; step += 1) {
      const before = tip(step / 8);
      const after = tip((step + 1) / 8);
      swept += Math.acos(Math.min(1, Math.max(-1, before.reduce((sum, value, axis) => sum + value * after[axis]!, 0) / 0.01)));
    }
    // The joint's limits are 110 degrees each way of straight ahead.
    expect(swept).toBeCloseTo(1.91986 * 2, 2);
  });

  it("moves the ElRobot leader's trigger, and has no jaws to move", () => {
    const leader = deviceById('elrobot-leader')!;
    const frames = forwardKinematics(parseUrdf(elrobotLeader), leader.motors, leader.motors.map(() => 0.5));
    expect(frames.has('Trigger_SO101_1')).toBe(true);
    expect(frames.has('Gripper_Jaw_01_v1_1')).toBe(false);
  });
});
