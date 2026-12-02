import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseUrdf } from '../robot/urdf.ts';
import { MeshGeometries, RobotModel, type RobotSpec } from './robot.ts';
import { DEFAULT_THEME } from './themes.ts';
import { REVEAL_MS } from './reveal.ts';

/**
 * The ghost a robot stands in before its meshes arrive: the shape of the
 * parts the console has a copy of, or its bones, posed and placed by the same
 * nodes; and put away when the robot itself is shown.
 */

const viewer = join(import.meta.dirname, '..', '..', '..', 'station-viewer', 'public', 'devices', 'so101', 'so101_robot_follower.urdf');

function specOf(urdf: string, model = '/devices/so101/'): RobotSpec {
  return { id: 'bus:A|0', model, description: parseUrdf(urdf), motors: [], stand: { at: [0, 0, 0], up: [0, 0, 1], front: [1, 0, 0] } };
}

const style = DEFAULT_THEME.robot;

describe('a robot’s ghost', () => {
  it('stands in the shape of its parts before any of the station’s meshes is drawn', () => {
    const model = new RobotModel(specOf(readFileSync(viewer, 'utf8')), style, new MeshGeometries());
    expect(model.ghosted).toBe(true);
    model.showParts();
    // Shown, the ghost fades over the rise and is gone at its end.
    const began = performance.now();
    model.fadeGhosts(began);
    expect(model.tickGhost(began + REVEAL_MS / 2)).toBe(true);
    expect(model.tickGhost(began + REVEAL_MS + 1)).toBe(false);
    expect(model.ghosted).toBe(false);
    model.destroy();
  });

  it('follows a live reading from where its joints are drawn, on the ticks after, and draws a held one at once', () => {
    // One joint, turning about z from 0 to a full turn as its servo goes from 0 to 1.
    const bones = `<robot name="x"><link name="base"/><link name="arm"/><joint name="shoulder" type="revolute"><parent link="base"/><child link="arm"/><origin xyz="0 0.2 0" rpy="0 0 0"/><axis xyz="0 0 1"/><limit lower="0" upper="${Math.PI}"/></joint></robot>`;
    const model = new RobotModel({ ...specOf(bones, '/devices/unknown/'), motors: [[{ name: 'shoulder' }]] }, style, new MeshGeometries());
    const arm = model.link('arm')!;
    // The joint's angle as drawn, from the node's turn about z.
    const angle = (): number => 2 * Math.atan2(arm.quaternion.z, arm.quaternion.w);
    model.setPose([0], true, 0);
    expect(angle()).toBeCloseTo(0, 6);
    model.setPose([0.5], true, 1000);
    // Live: drawn where it was at first, on its way after, and at the reading at the end of the step.
    expect(angle()).toBeCloseTo(0, 6);
    expect(model.tickPose(1100)).toBe(true);
    expect(angle()).toBeGreaterThan(0.1);
    expect(angle()).toBeLessThan(Math.PI / 2 - 0.1);
    expect(model.tickPose(2000)).toBe(true);
    expect(angle()).toBeCloseTo(Math.PI / 2, 6);
    expect(model.tickPose(2100)).toBe(false);
    // Held at a moment of the recording: drawn there at once, with nothing left to tick.
    model.setPose([1], false, 3000);
    expect(angle()).toBeCloseTo(Math.PI, 6);
    expect(model.tickPose(3050)).toBe(false);
    model.destroy();
  });

  it('draws the bones of a model it has no ghost of, and nothing of one with no joints at all', () => {
    const bones = `<robot name="x"><link name="base"/><link name="arm"/><joint name="shoulder" type="revolute"><parent link="base"/><child link="arm"/><origin xyz="0 0.2 0" rpy="0 0 0"/><axis xyz="0 0 1"/></joint></robot>`;
    const boned = new RobotModel(specOf(bones, '/devices/unknown/'), style, new MeshGeometries());
    expect(boned.ghosted).toBe(true);
    boned.hideGhosts();
    expect(boned.ghosted).toBe(false);
    boned.destroy();

    const nothing = `<robot name="y"><link name="base"/></robot>`;
    const bare = new RobotModel(specOf(nothing, '/devices/unknown/'), style, new MeshGeometries());
    expect(bare.ghosted).toBe(false);
    bare.destroy();
  });
});
