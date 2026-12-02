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
