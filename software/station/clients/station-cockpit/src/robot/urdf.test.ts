import { describe, expect, it } from 'vitest';
import so101 from '../../../station-viewer/public/devices/so101/so101_robot_follower.urdf?raw';
import { meshFiles, parseUrdf, rootLink } from './urdf.ts';

describe('parseUrdf', () => {
  it("reads the SO-101 as its description gives it, not as we'd guess it", () => {
    // Catches a parser that loses a link, a joint's limits or a mesh: the robot would be drawn or posed wrong.
    const robot = parseUrdf(so101);
    expect(robot.links).toHaveLength(9);
    expect(robot.joints.map((joint) => [joint.name, joint.type, joint.parent, joint.child])).toEqual([
      ['baseframe_frame', 'fixed', 'base', 'baseframe'],
      ['gripperframe_frame', 'fixed', 'gripper', 'gripperframe'],
      ['6', 'revolute', 'gripper', 'moving_jaw_so101_v1'],
      ['5', 'revolute', 'wrist', 'gripper'],
      ['4', 'revolute', 'lower_arm', 'wrist'],
      ['3', 'revolute', 'upper_arm', 'lower_arm'],
      ['2', 'revolute', 'shoulder', 'upper_arm'],
      ['1', 'revolute', 'base', 'shoulder'],
    ]);
    expect(rootLink(robot).name).toBe('base');

    const base = robot.joints.find((joint) => joint.name === '1')!;
    expect(base.origin.xyz).toEqual([-0.124202, -0.168068, 0.0948817]);
    expect(base.origin.rpy[0]).toBeCloseTo(Math.PI, 5);
    expect(base.axis).toEqual([0, 0, 1]);
    expect(base.lower).toBeCloseTo(-1.91986, 5);
    expect(base.upper).toBeCloseTo(1.91986, 5);

    // Seventeen things to draw, from thirteen files: the servo's mesh serves five links.
    const visuals = robot.links.flatMap((link) => link.visuals);
    expect(visuals).toHaveLength(17);
    expect(meshFiles(robot)).toHaveLength(13);
    expect(meshFiles(robot)[0]).toBe('assets/base_motor_holder_so101_v1.stl');
    expect(visuals.every((visual) => visual.mesh.startsWith('assets/'))).toBe(true);
    // Printed parts are red and the servos black in the description.
    const servo = visuals.find((visual) => visual.mesh.endsWith('sts3215_03a_v1.stl'))!;
    expect(servo.color).toEqual([0, 0, 0, 1]);
    expect(visuals.find((visual) => visual.mesh.endsWith('upper_arm_so101_v1.stl'))!.color).toEqual([1, 0, 0, 1]);
  });

  it("fills in what a description leaves out, as URDF says it means", () => {
    const robot = parseUrdf(`<?xml version="1.0"?>
<robot name="tiny">
  <material name="steel"><color rgba="0.5 0.5 0.6 1"/></material>
  <link name="a"><visual><geometry><mesh filename="a.dae"/></geometry><material name="steel"/></visual></link>
  <link name="b"/>
  <joint name="slide" type="prismatic"><parent link="a"/><child link="b"/></joint>
</robot>`);
    expect(robot.links[0]!.visuals[0]).toEqual({
      origin: { xyz: [0, 0, 0], rpy: [0, 0, 0] },
      mesh: 'a.dae',
      scale: [1, 1, 1],
      color: [0.5, 0.5, 0.6, 1],
    });
    // No origin, axis or limit written: at the parent's origin, about X, unlimited.
    expect(robot.joints[0]).toMatchObject({ type: 'prismatic', parent: 'a', child: 'b', axis: [1, 0, 0], lower: null, upper: null });
    expect(robot.joints[0]!.origin).toEqual({ xyz: [0, 0, 0], rpy: [0, 0, 0] });
  });
});
