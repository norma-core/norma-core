import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import elrobotFollower from '../../../station-viewer/public/devices/elrobot/elrobot_follower.urdf?raw';
import elrobotLeader from '../../../station-viewer/public/devices/elrobot/elrobot_leader.urdf?raw';
import so101Follower from '../../../station-viewer/public/devices/so101/so101_robot_follower.urdf?raw';
import so101Leader from '../../../station-viewer/public/devices/so101/so101_robot_leader.urdf?raw';
import lamp from '../../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import { DEVICES, deviceById, deviceFor } from './identify.ts';
import { LAMP } from '../bench/models.ts';
import { meshFiles, parseUrdf, rootLink } from './urdf.ts';

/** Where the station serves each registered robot's files, as the web viewer's are laid out. */
const devices = new URL('../../../station-viewer/public/', import.meta.url);
const descriptions: Record<string, string> = {
  'so101-follower': so101Follower,
  'so101-leader': so101Leader,
  'elrobot-follower': elrobotFollower,
  'elrobot-leader': elrobotLeader,
};

function isWholeBinaryStl(path: URL): boolean {
  const bytes = statSync(path).size;
  const triangles = readFileSync(path).readUInt32LE(80);
  return bytes === 84 + triangles * 50;
}

/** Every link is hung under the root through the joints: no orphan, no loop. */
function reachable(description: ReturnType<typeof parseUrdf>): number {
  const seen = new Set([rootLink(description).name]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const joint of description.joints) {
      if (seen.has(joint.parent) && !seen.has(joint.child)) {
        seen.add(joint.child);
        grew = true;
      }
    }
  }
  return seen.size;
}

describe('the registered robots', () => {
  for (const device of DEVICES) {
    it(`draws ${device.label} from a description and meshes that are all there`, () => {
      // Catches a robot that changed shape and left the console drawing half of it, or
      // driving a joint that is no longer there.
      const description = parseUrdf(descriptions[device.id]!);
      expect(description.links.length).toBeGreaterThan(0);
      expect(reachable(description)).toBe(description.links.length);
      for (const joint of description.joints) {
        expect(description.links.map((link) => link.name)).toEqual(expect.arrayContaining([joint.parent, joint.child]));
      }
      // Something to draw for most links, and every mesh a whole binary STL where the station serves it.
      const visuals = description.links.flatMap((link) => link.visuals);
      expect(visuals.length).toBeGreaterThan(description.links.length / 2);
      for (const file of meshFiles(description)) {
        const path = new URL(file, new URL(device.urdf, devices));
        expect(existsSync(path), `${device.id}: ${file}`).toBe(true);
        expect(isWholeBinaryStl(path), `${device.id}: ${file}`).toBe(true);
      }
      // Every servo drives joints that exist and move.
      const movable = new Set(description.joints.filter((joint) => joint.type !== 'fixed').map((joint) => joint.name));
      for (const driven of device.motors) {
        expect(driven.length).toBeGreaterThan(0);
        for (const { name } of driven) {
          expect(movable.has(name), `${device.id} drives ${name}`).toBe(true);
        }
      }
      // The links a camera may be mounted on are the description's, none left out and none made up, the root first.
      expect([...device.links].toSorted()).toEqual(description.links.map((link) => link.name).toSorted());
      expect(device.links[0]).toBe(rootLink(description).name);
    });
  }

  it("tells a frame's robot by its servos, and it is the arm a policy acts on", () => {
    expect(deviceFor(6)?.id).toBe('so101-follower');
    expect(deviceFor(8)?.id).toBe('elrobot-follower');
    expect(deviceFor(7)).toBeNull();
    expect(deviceById('elrobot-leader')?.motors).toHaveLength(DEVICES.find((device) => device.id === 'elrobot-follower')!.motors.length);
  });

  it("drives the ElRobot's gripper with one servo: the gear and both jaws, the jaws opposite ways", () => {
    // Catches a gripper that closes one jaw and opens the other: the viewer mirrors every joint but the first.
    const gripper = deviceById('elrobot-follower')!.motors.at(-1)!;
    expect(gripper.map(({ name, mirror }) => [name, mirror ?? false])).toEqual([
      ['rev_motor_08', true],
      ['rev_motor_08_1', false],
      ['rev_motor_08_2', true],
    ]);
    expect(deviceById('elrobot-leader')!.motors.at(-1)).toEqual([{ name: 'trigger' }]);
  });

  it("reads a description written another way: the lamp's, in millimetres", () => {
    // Catches a reader that assumes the arms' layout: elements on one line, scaled meshes, materials by name.
    const description = parseUrdf(lamp);
    expect(reachable(description)).toBe(description.links.length);
    expect([...LAMP.links].toSorted()).toEqual(description.links.map((link) => link.name).toSorted());
    expect(LAMP.links[0]).toBe(rootLink(description).name);
    expect(description.joints.map((joint) => joint.name)).toEqual(
      expect.arrayContaining(['base_yaw', 'shoulder', 'elbow', 'wrist', 'head_roll']),
    );
    for (const visual of description.links.flatMap((link) => link.visuals)) {
      expect(visual.scale).toEqual([0.001, 0.001, 0.001]);
      const path = new URL(visual.mesh, new URL('../../../../../../hardware/lamp/simulation/nc_lamp.urdf', import.meta.url));
      expect(existsSync(path), visual.mesh).toBe(true);
      expect(isWholeBinaryStl(path), visual.mesh).toBe(true);
    }
  });
});
