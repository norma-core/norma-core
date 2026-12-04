import { describe, expect, it } from 'vitest';
import { linkProblem, materialsOf, materialsWords, painted, partMaterial, readMaterials, unshown } from './materials.ts';
import { MATERIAL_FIELDS, materialWords, stylesWords } from '../../shared/materials.ts';

const THEME = { ink: 0x111111, inkMuted: 0x222222, inkFaint: 0x333333, live: 0x00ff00, pulse: 0x0000ff, warn: 0xffaa00, danger: 0xff0000, idle: 0x888888 };
const NIGHT = { ...THEME, warn: 0xffcc44 };

describe('what a thing is said to be made of', () => {
  it('is a material for each part: a colour on its own, or its fields, kept as said', () => {
    const problems: string[] = [];
    const said = {
      body: '#F26B1D',
      servos: { baseColor: '#1b1b1b', metallic: 0.6, roughness: 0.35 },
      plate: { metallic: 1 },
      links: { gripper: { body: 'warn', servos: { opacity: 0.5, emissive: '#00ffcc' } } },
    };
    // A colour is kept in small letters, so that the same colour said twice is said alike.
    expect(readMaterials(said, problems)).toEqual({ ...said, body: '#f26b1d' });
    expect(readMaterials({}, problems)).toEqual({});
    expect(readMaterials({ body: 'live' }, problems, 'camera')).toEqual({ body: 'live' });
    expect(problems).toEqual([]);
  });

  it('is said anew a thing at a time: the robot\'s own parts whole, or one link\'s, and the rest stays', () => {
    const was = { body: '#f26b1d', servos: '#1b1b1b', links: { gripper: { body: 'warn' }, wrist: { servos: 'live' } } };
    // The robot's own parts are said whole: the servos it leaves out are the theme's again, and its links keep theirs.
    expect(painted(was, null, { body: '#ffffff' })).toEqual({ body: '#ffffff', links: was.links });
    // One link's parts whole, and nothing else touched.
    expect(painted(was, 'gripper', { servos: 'danger' })).toEqual({ ...was, links: { gripper: { servos: 'danger' }, wrist: { servos: 'live' } } });
    expect(painted(was, 'base', { body: 'ink' })).toEqual({ ...was, links: { ...was.links, base: { body: 'ink' } } });
    // No part named takes them back: the one link's, or the robot's with every link's.
    expect(painted(was, 'gripper', {})).toEqual({ body: '#f26b1d', servos: '#1b1b1b', links: { wrist: { servos: 'live' } } });
    expect(painted(was, null, {})).toBeNull();
    // Where nothing is left said, nothing is: the bench takes that as the theme's.
    expect(painted({ links: { gripper: { body: 'warn' } } }, 'gripper', {})).toBeNull();
    expect(painted({}, 'gripper', {})).toBeNull();
    expect(painted({}, null, { body: 'warn' })).toEqual({ body: 'warn' });
  });

  it('is refused where it is wrong, in words that say what is right', () => {
    // Catches a field or a part that is taken quietly and drawn as nothing: the agent sees no change and cannot tell why.
    const refused = (value: unknown, thing: 'robot' | 'camera' = 'robot'): string[] => {
      const problems: string[] = [];
      expect(readMaterials(value, problems, thing)).toBeUndefined();
      return problems;
    };
    expect(refused({ body: 'orange' })).toEqual([expect.stringMatching(/^materials\.body: "orange" is not a colour; a colour is "#rrggbb", or one of the theme's colours by name \("ink", .*"warn"/)]);
    expect(refused({ body: { color: '#ffffff' } })).toEqual(['materials.body: "color" is not something a material says; it says "baseColor", "metallic", "roughness", "emissive", "opacity"']);
    expect(refused({ servos: { metallic: 2 } })).toEqual(['materials.servos.metallic is a number from 0 to 1: how much of a metal it is: 0 plastic, 1 bare metal']);
    expect(refused({ servos: { emissive: 12 } })[0]).toMatch(/^materials\.servos\.emissive is the light it gives off, "#000000" for none, as a colour: "#rrggbb"/);
    expect(refused({ wheels: '#ffffff' })[0]).toMatch(/^"wheels" is not a part of a robot; "materials" is \{ "body"\?: its printed parts, "servos"\?, "plate"\?/);
    expect(refused({ links: { gripper: { plate: '#ffffff' } } })).toEqual(['materials.links.gripper: "plate" is not a part of a link; a link has "body", "servos": the plate is the robot\'s, under its base']);
    expect(refused({ links: { gripper: '#ffffff' } })).toEqual(['materials.links.gripper is said by its parts: { "body"?: a material, "servos"?: a material }']);
    expect(refused('#ffffff')[0]).toMatch(/^"materials" is \{/);
    // A camera has a body and nothing else: no servos, and no links.
    expect(refused({ servos: '#ffffff' }, 'camera')).toEqual(['"servos" is not a part of a camera; "materials" is { "body"?: a material }: a camera is drawn flat, in its colour; null takes it back']);
    expect(refused({ links: {} }, 'camera')[0]).toMatch(/^"links" is not a part of a camera/);
  });

  it('names links its robot has, where the robot is known', () => {
    const said = { links: { gripper: { body: '#ffffff' }, claw: { body: '#000000' } } };
    expect(linkProblem('bus:a|1', said, ['base', 'gripper'])).toBe('materials.links names "claw", which bus:a|1\'s description has not; its links are base, gripper');
    expect(linkProblem('bus:a|1', said, null)).toBeNull();
    expect(linkProblem('bus:a|1', { body: '#ffffff' }, ['base'])).toBeNull();
  });
});

describe('what a thing is drawn in', () => {
  it('makes each colour a number, and a colour named by the theme the theme’s, so that it changes with the theme', () => {
    // Catches a named colour pinned when it is read: the person changes the theme and the part keeps the old one.
    const said = { body: 'warn', servos: { baseColor: '#1b1b1b', emissive: 'live', metallic: 0.6 } };
    expect(materialsOf(said, (name) => THEME[name])).toEqual({ body: { baseColor: 0xffaa00 }, servos: { baseColor: 0x1b1b1b, emissive: 0x00ff00, metallic: 0.6 } });
    expect(materialsOf(said, (name) => NIGHT[name]).body).toEqual({ baseColor: 0xffcc44 });
    expect(materialsOf({}, (name) => THEME[name])).toEqual({});
  });

  it('takes what a link leaves out from the robot, what the plate leaves out from the servos, and the rest from the theme', () => {
    // Catches a link's material that replaces the robot's whole: a gripper said to be metal would lose the robot's colour.
    const drawn = materialsOf(
      { body: '#f26b1d', servos: { baseColor: '#1b1b1b', roughness: 0.35 }, plate: { metallic: 1 }, links: { gripper: { body: { metallic: 0.8 } } } },
      (name) => THEME[name],
    );
    expect(partMaterial(drawn, 'body', 'gripper')).toEqual({ baseColor: 0xf26b1d, metallic: 0.8 });
    expect(partMaterial(drawn, 'body', 'wrist')).toEqual({ baseColor: 0xf26b1d });
    expect(partMaterial(drawn, 'body')).toEqual({ baseColor: 0xf26b1d });
    expect(partMaterial(drawn, 'servos', 'gripper')).toEqual({ baseColor: 0x1b1b1b, roughness: 0.35 });
    expect(partMaterial(drawn, 'plate')).toEqual({ baseColor: 0x1b1b1b, roughness: 0.35, metallic: 1 });
    expect(partMaterial({}, 'plate')).toEqual({});
  });

  it('says what the style the bench is drawn in does not show, and that a camera shows its colour only', () => {
    // Catches an agent left setting a value that never shows: it would try again, and again.
    const said = { body: { baseColor: '#f26b1d', metallic: 1 }, links: { gripper: { servos: { emissive: '#00ffcc', roughness: 0.2 } } } };
    expect(unshown(said, 'robot', 'solid')).toEqual([]);
    expect(unshown(said, 'robot', 'toon')).toEqual(['metallic', 'emissive']);
    expect(unshown(said, 'robot', 'hologram')).toEqual([]);
    expect(unshown({ body: { baseColor: 'warn', roughness: 0.5 } }, 'camera', 'solid')).toEqual(['roughness']);
    expect(unshown({ body: 'warn' }, 'camera', 'toon')).toEqual([]);
  });

  it('is said in words, as it was said', () => {
    expect(materialsWords({})).toBe("materials: the theme's");
    expect(materialsWords({ servos: { baseColor: '#1b1b1b', metallic: 0.6 }, body: '#f26b1d', links: { gripper: { body: 'warn' } } })).toBe(
      "materials: body #f26b1d; servos #1b1b1b, metallic 0.6; on link gripper, body warn; the rest the theme's",
    );
  });
});

describe('a material in words for an agent', () => {
  it('names every field the console reads, and what each style leaves out', () => {
    // Catches the table and the reading drifting apart: a field the words offer and the console refuses, or the other way round.
    for (const field of MATERIAL_FIELDS) {
      expect(materialWords()).toContain(`"${field.name}"`);
      const problems: string[] = [];
      expect(readMaterials({ body: { [field.name]: field.kind === 'colour' ? '#123456' : 0.5 } }, problems), field.name).toBeDefined();
      expect(problems).toEqual([]);
    }
    expect(stylesWords()).toBe(
      'solid shows all of it; toon shows baseColor, opacity, roughness as the size of its highlight, and not metallic or emissive; hologram shows metallic, roughness, opacity, baseColor as the colour of its light, made up with the theme’s where it is too dark to be seen, emissive in place of its glow',
    );
  });
});
