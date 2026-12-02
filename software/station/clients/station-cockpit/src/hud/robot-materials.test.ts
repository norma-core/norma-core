import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CubeGeometry, Material3D, Mesh3D, type Container3D } from '@pixi/3d';
import { ToonMaterial } from '@pixi/3d/extras';
import { parseUrdf } from '../robot/urdf.ts';
import { linearOf, lightnessOf, luminanceOf } from './colour.ts';
import { LIT, MeshGeometries, RobotModel, lightingOf, type RobotSpec } from './robot.ts';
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
const hologram = DIRECTIONS.find((theme) => theme.robot.style === 'hologram')!.robot;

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

  it('draws a part in the toon style with its colour, how much it hides, and a highlight the smaller the rougher it is', () => {
    const model = new RobotModel(spec, toon, new MeshGeometries());
    model.setStyle(toon, { body: { baseColor: 0xf26b1d, roughness: 0.2, opacity: 0.5, metallic: 1 } });
    const body = model.material('body');
    expect(body).toBeInstanceOf(ToonMaterial);
    expect(body.baseColor).toBe(0xf26b1d);
    const highlight = (material: unknown): number => (material as ToonMaterial).data.specularSize;
    expect([body.alphaMode, body.alpha]).toEqual(['blend', 0.5]);
    // Nothing said of the servos: the theme's colour, and a highlight smaller than the glossy body's.
    expect(model.material('servos').baseColor).toBe(toon.servos);
    expect(highlight(model.material('servos'))).toBeGreaterThan(0);
    expect(highlight(model.material('servos'))).toBeLessThan(highlight(body));
    // A matte part has none: a highlight that covers a face is read as another colour.
    model.setStyle(toon, { body: { roughness: 1 } });
    expect(highlight(model.material('body'))).toBe(0);
    model.destroy();
  });

  it('gives a toon part an outline of its own for the units its mesh is in', () => {
    // Catches an outline as wide in millimetres as in metres: an ElRobot's meshes are in millimetres, and it had no ink at all.
    const model = new RobotModel(spec, toon, new MeshGeometries());
    expect(model.material('body', null, 0.001)).not.toBe(model.material('body', null, 1));
    expect(model.material('body', null, 0.001)).toBe(model.material('body', null, 0.001));
    // Only the toon style draws an outline: the others draw every mesh of a part in one material.
    model.setStyle(solid, {});
    expect(model.material('body', null, 0.001)).toBe(model.material('body', null, 1));
    model.destroy();
  });

  it('draws a see-through toon part without its ink outline, and every other part with it', () => {
    // Catches a see-through part drawn over its own outline: the ink is drawn solid before it, behind it, and the part is drawn grey.
    // The library says whether a material is drawn in a pass only in the options it would be made again from.
    // oxlint-disable-next-line no-underscore-dangle
    const outlined = (material: unknown): boolean => (material as { _toOptions(): { outline: boolean } })._toOptions().outline;
    const model = new RobotModel(spec, toon, new MeshGeometries());
    model.setStyle(toon, { body: { baseColor: 0xffffff, opacity: 0.45 }, servos: { opacity: 1 } });
    expect(outlined(model.material('body'))).toBe(false);
    expect(outlined(model.material('servos'))).toBe(true);
    model.destroy();
  });

  it('has a hologram part give off a share of its colour, and the light on it add the rest', () => {
    // Catches a colour lost to the glow: an orange arm drawn as a white hologram, or as the theme's cyan.
    const model = new RobotModel(spec, hologram, new MeshGeometries());
    model.setStyle(hologram, { body: { baseColor: 0xf26b1d }, servos: { baseColor: 0x1b1b1b, emissive: 0xff3355 }, links: { gripper: { body: { metallic: 1 } } } });
    const of = (part: 'body' | 'servos', link: string | null = null) => model.material(part, link) as Material3D;
    expect(of('body').emissive!.color).toBe(0xf26b1d);
    expect(of('body').emissive!.strength).toBe(hologram.glow);
    // What it gives off and what it gives back of the light on it come to its colour.
    const said = linearOf(0xf26b1d);
    const under = linearOf(of('body').baseColor as number);
    for (const channel of [0, 1, 2]) {
      expect(said[channel]! * hologram.glow + under[channel]!).toBeCloseTo(said[channel]!, 2);
    }
    // A light of its own is given off as said, over the part as said.
    expect(of('servos').emissive).toMatchObject({ color: 0xff3355, strength: 1 });
    expect(of('servos').baseColor).toBe(0x1b1b1b);
    // A link that says nothing of its colour takes the robot's, and glows in it.
    expect(of('body', 'gripper').emissive!.color).toBe(0xf26b1d);
    model.setStyle(hologram, {});
    expect(of('body').emissive!.color).toBe(hologram.body);
    model.destroy();
  });

  it('makes a hologram part too dark to be seen as light up with the theme’s, and leaves a full blue or red as said', () => {
    // Catches a black arm that is not there: black gives off no light. And a floor so high that a strong colour is turned.
    const model = new RobotModel(spec, hologram, new MeshGeometries());
    model.setStyle(hologram, { body: { baseColor: 0x000000 } });
    const glow = () => (model.material('body') as Material3D).emissive!.color as number;
    expect(lightnessOf(glow())).toBeGreaterThan(0.4);
    // It is the theme's light, dimmer: the same balance of red, green and blue.
    const [lit, theme] = [linearOf(glow()), linearOf(hologram.wire)];
    expect(lit[1]! / lit[2]!).toBeCloseTo(theme[1]! / theme[2]!, 1);
    for (const strong of [0x0000ff, 0xff0000]) {
      model.setStyle(hologram, { body: { baseColor: strong } });
      expect(glow()).toBe(strong);
    }
    model.destroy();
  });
});

describe('the light on a robot', () => {
  it('adds up, on a face turned to it, to the part’s own colour in every direction, on a tile and on the bench', () => {
    // Catches a theme lit past its colours (an orange arm drawn apricot), and a tile lit otherwise than the bench.
    for (const theme of DIRECTIONS) {
      for (const where of ['tile', 'bench'] as const) {
        const lit = lightingOf(theme.robot, where);
        // The toon shader takes the sun whole and two fifths of the fill; a lit surface gives back a π-th of both, and the sky's light on it.
        const sum = theme.robot.style === 'toon' ? lit.sun + 0.4 * lit.fill : (lit.sun + lit.fill) / Math.PI + lit.sky * luminanceOf(linearOf(theme.robot.sky));
        expect(sum, `${theme.id} on a ${where}`).toBeCloseTo(theme.robot.light, 5);
        expect(theme.robot.light, theme.id).toBe(1);
        expect(lit.fill).toBeGreaterThanOrEqual(0);
        expect(lit.sky).toBeLessThanOrEqual(LIT[where].sky);
      }
      // The bench gives the sun what it takes from the fill: its shadows show, and its robots are as bright.
      expect(lightingOf(theme.robot, 'bench').sun).toBeGreaterThan(lightingOf(theme.robot, 'tile').sun);
    }
  });

  it('takes the sky for part of the fill, and no more of it than the fill has room for', () => {
    // Catches a bright sky lighting a part past its colour: white parts on a tile were one flat white.
    const bright = { ...solid, sky: 0xffffff, fill: 0.2 };
    const lit = lightingOf(bright, 'tile');
    expect(lit.fill).toBe(0);
    expect(lit.sky).toBeCloseTo(0.2, 5);
  });
});
