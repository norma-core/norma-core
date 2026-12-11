import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOGZILLA_LITE, LAMP } from '../bench/models.ts';
import { DEFAULT_SERVO_ANGLES } from './devices.mjs';
import { dogzillaBodyHeight, dogzillaPose } from './dogzilla.ts';
import { DEVICES, type RobotDevice } from './identify.ts';
import { across, cross, dot, fromRollPitchYaw, send, unit, type Quat, type Vec3 } from './kinematics.ts';
import { forwardKinematics } from './pose.ts';
import { parseStl } from './stl.ts';
import { parseUrdf, rootLink, type RobotDescription } from './urdf.ts';

/**
 * Each robot's stand, measured again from its description and its meshes: the
 * frame a robot is placed by has to be where its base really is, and face
 * where its arm really reaches, or a robot said to be on a wall is drawn off it.
 */

const CLIENTS = resolve(__dirname, '../../..');
/** Each description, and the link that says which way the arm reaches: one on the arm's own line, not a jaw beside it. */
const MEASURED: Record<string, { urdf: string; reach: string }> = {
  'so101-follower': { urdf: 'station-viewer/public/devices/so101/so101_robot_follower.urdf', reach: 'gripperframe' },
  'so101-leader': { urdf: 'station-viewer/public/devices/so101/so101_robot_leader.urdf', reach: 'gripperframe' },
  'elrobot-follower': { urdf: 'station-viewer/public/devices/elrobot/elrobot_follower.urdf', reach: 'ST3215_7_v1_1' },
  'elrobot-leader': { urdf: 'station-viewer/public/devices/elrobot/elrobot_leader.urdf', reach: 'ST3215_7_v1_1' },
  lamp: { urdf: '../../../hardware/lamp/simulation/nc_lamp.urdf', reach: 'head' },
};

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** The links that never move: the root, and what is fixed to it. */
function stillLinks(description: RobotDescription): Set<string> {
  const still = new Set([rootLink(description).name]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const joint of description.joints) {
      if (joint.type === 'fixed' && still.has(joint.parent) && !still.has(joint.child)) {
        still.add(joint.child);
        grew = true;
      }
    }
  }
  return still;
}

function measure(device: RobotDevice) {
  const path = resolve(CLIENTS, MEASURED[device.id]!.urdf);
  const description = parseUrdf(readFileSync(path, 'utf8'));
  const frames = forwardKinematics(description, device.motors, device.motors.map(() => 0.5));
  /** Every vertex of the links named, in the description's frame, with the joints in the middle of their range. */
  const vertices = (links: Set<string>): Vec3[] => {
    const out: Vec3[] = [];
    for (const link of description.links.filter((each) => links.has(each.name))) {
      const frame = frames.get(link.name)!;
      for (const visual of link.visuals) {
        // A small file is read into a slice of a pool that Node shares: the mesh is only its own bytes.
        const bytes = readFileSync(resolve(dirname(path), visual.mesh));
        const mesh = parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
        const turn = fromRollPitchYaw(visual.origin.rpy);
        for (let at = 0; at < mesh.positions.length; at += 3) {
          const vertex: Vec3 = [mesh.positions[at]! * visual.scale[0], mesh.positions[at + 1]! * visual.scale[1], mesh.positions[at + 2]! * visual.scale[2]];
          out.push(add(send(frame.rotation as Quat, add(send(turn, vertex), visual.origin.xyz)), frame.position));
        }
      }
    }
    return out;
  };
  const still = stillLinks(description);
  const first = description.joints.find((joint) => still.has(joint.parent) && joint.type !== 'fixed')!;
  const turning = frames.get(first.child)!;
  return {
    axis: unit(send(turning.rotation as Quat, first.axis)),
    through: turning.position,
    base: vertices(still),
    body: vertices(new Set(description.links.map((link) => link.name))),
    reach: frames.get(MEASURED[device.id]!.reach)!.position,
  };
}

describe("each robot's stand", () => {
  for (const device of [...DEVICES, LAMP]) {
    it(`stands ${device.label} on the underside of its base, upright along its first axis, facing where its arm reaches`, () => {
      // Catches a stand copied from a viewer that turned the description another way: the ElRobot was drawn on its side
      // for as long as the console used the viewer's roll and yaw in the URDF's order, not three.js's.
      const { at, up, front } = device.stand;
      const measured = measure(device);
      const upward = unit(up);
      // Up runs along the first joint's axis, and the robot is on the up side of its base.
      expect(Math.hypot(...cross(upward, measured.axis))).toBeLessThan(1e-4);
      const middle = measured.body.reduce((sum, vertex) => add(sum, vertex), [0, 0, 0] as Vec3).map((value) => value / measured.body.length) as unknown as Vec3;
      expect(dot(minus(middle, at), upward)).toBeGreaterThan(0.05);
      // Its origin is on that axis, to half a millimetre, and at the underside of its base.
      expect(Math.hypot(...across(minus(at, measured.through), measured.axis))).toBeLessThan(0.0005);
      expect(measured.base.reduce((least, vertex) => Math.min(least, dot(minus(vertex, at), upward)), Infinity)).toBeCloseTo(0, 3);
      // It faces where its arm reaches, with every joint in the middle of its range: more ahead than to either side.
      const reach = across(minus(measured.reach, at), upward);
      const ahead = unit(across(front, upward));
      const aside = cross(upward, ahead);
      expect(dot(reach, ahead)).toBeGreaterThan(0.05);
      expect(Math.abs(dot(reach, aside))).toBeLessThan(dot(reach, ahead));
    });
  }

  it('stands DOGZILLA Lite upright on +z, facing its head along +x, and lifts its body onto its feet', () => {
    const path = resolve(CLIENTS, 'station-viewer/public/devices/yahboom-dogzilla-lite/lite3.urdf');
    const description = parseUrdf(readFileSync(path, 'utf8'));
    const { at, up, front } = DOGZILLA_LITE.stand;
    const upward = unit(up);
    const ahead = unit(across(front, upward));

    // At its default standing pose, every joint is inside its URDF limits and the body lifts above the floor.
    const { pose, outOfLimits } = dogzillaPose(DEFAULT_SERVO_ANGLES, description.joints);
    expect(pose).toHaveLength(15);
    expect(outOfLimits).toEqual([]);
    const liftM = dogzillaBodyHeight(description.joints, pose);
    expect(liftM).toBeGreaterThan(0.07);
    expect(liftM).toBeLessThan(0.15);

    // Its origin is at the body's origin (the lift puts the lowest foot on the floor).
    expect(at).toEqual([0, 0, 0]);
    // Front hips lie ahead of the body's origin along `front`, rear hips behind, and the arm sits above along `up`.
    const jointOf = (name: string) => description.joints.find((joint) => joint.name === name)!;
    expect(dot(jointOf('FL_hip_joint').origin.xyz, ahead)).toBeGreaterThan(0.05);
    expect(dot(jointOf('FR_hip_joint').origin.xyz, ahead)).toBeGreaterThan(0.05);
    expect(dot(jointOf('RL_hip_joint').origin.xyz, ahead)).toBeLessThan(-0.05);
    expect(dot(jointOf('RR_hip_joint').origin.xyz, ahead)).toBeLessThan(-0.05);
    expect(dot(jointOf('mainarm_joint').origin.xyz, upward)).toBeGreaterThan(0.02);
    // Every link declared on DOGZILLA_LITE exists in the URDF, and every driven joint exists.
    const linkNames = new Set(description.links.map((link) => link.name));
    for (const link of DOGZILLA_LITE.links) {
      expect(linkNames.has(link), `missing link ${link}`).toBe(true);
    }
    const jointNames = new Set(description.joints.map((joint) => joint.name));
    for (const drives of DOGZILLA_LITE.motors) {
      for (const driven of drives) {
        expect(jointNames.has(driven.name), `missing joint ${driven.name}`).toBe(true);
      }
    }
  });
});
