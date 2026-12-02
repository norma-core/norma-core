import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CubeGeometry, Mesh3D, type Container3D } from '@pixi/3d';
import { ToonMaterial } from '@pixi/3d/extras';
import { parseUrdf } from '../robot/urdf.ts';
import { MeshGeometries, RobotModel, type RobotSpec } from './robot.ts';
import { DIRECTIONS } from './themes.ts';

/**
 * A robot drawn in what its parts are said to be made of: each part of a link
 * in its own material where the link says one, the plate in the servos'
 * unless it says its own, each material made once for every part said alike,
 * and the ones drawn in before let go of when the robot is painted again.
 */

const viewer = join(import.meta.dirname, '..', '..', '..', 'station-viewer', 'public', 'devices', 'so101', 'so101_robot_follower.urdf');
const description = parseUrdf(readFileSync(viewer, 'utf8'));
const spec: RobotSpec = { id: 'bus:A|0', model: '/devices/so101/', description, motors: [], stand: { at: [0, 0, 0], up: [0, 0, 1], front: [1, 0, 0] } };
const solid = DIRECTIONS.find((theme) => theme.robot.style === 'solid')!.robot;
const toon = DIRECTIONS.find((theme) => theme.robot.style === 'toon')!.robot;

/** A triangle for a mesh file: what it looks like does not matter here, only which material it is drawn in. */
const triangle = () => ({ positions: new Float32Array([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), triangles: 1 });
/** The meshes drawn on a link: the robot's own parts, shown, and not its ghost, put away. */
const meshesOn = (node: Container3D | undefined): Mesh3D[] => (node?.children ?? []).filter((child): child is Mesh3D => child instanceof Mesh3D && child.visible);

describe('a robot drawn in what it is made of', () => {
  it('draws the parts of a link said to be made of something else in that, and every other part as the robot', () => {
    // Catches a link's parts drawn as the rest of the robot, or every part given a material of its own (a pipeline each).
    const model = new RobotModel(spec, solid, new MeshGeometries());
    model.setStyle(solid, { body: { baseColor: 0xf26b1d }, servos: { baseColor: 0x1b1b1b }, links: { gripper: { body: { metallic: 1 } } } });
    for (const file of new Set(description.links.flatMap((link) => link.visuals.map((visual) => visual.mesh)).filter((mesh) => mesh !== ''))) {
      model.addMesh(file, triangle);
    }
    model.showParts();
    model.hideGhosts();
    const body = model.material('body');
    expect(body.baseColor).toBe(0xf26b1d);
    expect(model.material('body', 'wrist')).toBe(body);
    expect(model.material('body', 'gripper')).not.toBe(body);
    expect(model.material('body', 'gripper').baseColor).toBe(0xf26b1d);
    // The gripper's own printed parts are drawn in its material, and the wrist's in the robot's.
    const printedOn = (link: string) => meshesOn(model.link(link)).filter((mesh) => mesh.material !== model.material('servos', link));
    expect(printedOn('gripper').length).toBeGreaterThan(0);
    expect(printedOn('gripper').every((mesh) => mesh.material === model.material('body', 'gripper'))).toBe(true);
    expect(printedOn('wrist').every((mesh) => mesh.material === body)).toBe(true);
    model.destroy();
  });

  it('keeps the plate in the servos’ material unless it says its own, and lets go of what it was drawn in before', () => {
    // Catches a plate left in the theme's colour when the robot is painted, or the materials of every paint kept for as long as the robot is drawn.
    const model = new RobotModel(spec, solid, new MeshGeometries());
    model.setStyle(solid, { servos: { baseColor: 0x1b1b1b } });
    expect(model.material('plate')).toBe(model.material('servos'));
    const plate = model.paint(new Mesh3D({ geometry: new CubeGeometry(), material: model.material('plate') }), 'plate');
    const before = model.material('servos');
    model.setStyle(solid, { servos: { baseColor: 0x1b1b1b }, plate: { baseColor: 0xc8ccd0, metallic: 1 } });
    expect(before.destroyed).toBe(true);
    expect(plate.material).toBe(model.material('plate'));
    expect(plate.material).not.toBe(model.material('servos'));
    expect(plate.material.baseColor).toBe(0xc8ccd0);
    // Painted the same again, nothing is made again.
    const now = model.material('plate');
    model.setStyle(solid, { servos: { baseColor: 0x1b1b1b }, plate: { baseColor: 0xc8ccd0, metallic: 1 } });
    expect(model.material('plate')).toBe(now);
    model.destroy();
  });

  it('draws a part in the toon style with its colour, how much it hides, and how rough it is as the size of its highlight', () => {
    const model = new RobotModel(spec, toon, new MeshGeometries());
    model.setStyle(toon, { body: { baseColor: 0xf26b1d, roughness: 0.2, opacity: 0.5, metallic: 1 } });
    const body = model.material('body');
    expect(body).toBeInstanceOf(ToonMaterial);
    expect(body.baseColor).toBe(0xf26b1d);
    expect((body as ToonMaterial).data.specularSize).toBeCloseTo(0.24, 5);
    expect([body.alphaMode, body.alpha]).toEqual(['blend', 0.5]);
    // Nothing said of the servos: the theme's colour, and the library's own highlight.
    expect(model.material('servos').baseColor).toBe(toon.servos);
    expect((model.material('servos') as ToonMaterial).data.specularSize).toBeCloseTo(0.15, 5);
    model.destroy();
  });
});
