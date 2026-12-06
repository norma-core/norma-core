import {
  CAMERA_PARTS,
  CAMERA_SHOWS,
  COLOUR_WORDS,
  LINK_PARTS,
  MATERIAL_FIELDS,
  ROBOT_PARTS,
  THEME_COLOURS,
  materialWords,
  type DrawnStyle,
  type MaterialField,
  type ThemeColourName,
} from '../../shared/materials.ts';

/**
 * What a thing on the bench is made of, said the same way for a robot and a
 * camera: a material for each of its parts, and for a robot, for the parts of
 * any of its links. It is a fact about the bench, as where a thing is: an
 * agent says that an arm is printed in orange with black servos, to draw the
 * bench as it really is. How the bench is drawn is the person's choice, the
 * direction's style; each style draws what it can of a material, and what it
 * cannot is said (`unshown`).
 *
 * A material is a colour on its own, or `baseColor`, `metallic`, `roughness`,
 * `emissive` and `opacity` (`shared/materials.ts`). Whatever is left out is
 * what it would be without it: a link's part takes what it does not say from
 * the robot's part, and that from the theme; the plate takes what it does not
 * say from the servos.
 */

export type Part = (typeof ROBOT_PARTS)[number];
export type Thing = 'robot' | 'camera';

/** A material as it is said: a colour on its own, or its fields; a colour is "#rrggbb" or a theme's colour by name. */
export interface MaterialSaid {
  baseColor?: string;
  metallic?: number;
  roughness?: number;
  emissive?: string;
  opacity?: number;
}
export type MaterialValue = string | MaterialSaid;

export interface LinkMaterialsSaid {
  body?: MaterialValue;
  servos?: MaterialValue;
}

/** What a thing is made of, as it is said: anything left out is the theme's. */
export interface MaterialsSaid {
  body?: MaterialValue;
  servos?: MaterialValue;
  plate?: MaterialValue;
  /** A robot's links, by name, as `bench.describe` lists them. */
  links?: Record<string, LinkMaterialsSaid>;
}

/** A material as it is drawn: its colours made numbers. Anything left out is the theme's. */
export interface Material {
  baseColor?: number;
  metallic?: number;
  roughness?: number;
  emissive?: number;
  opacity?: number;
}

export interface LinkMaterials {
  body?: Material;
  servos?: Material;
}

/** What a thing is made of, as it is drawn. */
export interface Materials {
  body?: Material;
  servos?: Material;
  plate?: Material;
  links?: Record<string, LinkMaterials>;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const MAX_NAME = 64;
const quoted = (names: readonly string[]): string => names.map((name) => `"${name}"`).join(', ');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A colour as it is kept: "#rrggbb" in small letters, or the theme's colour by name. Undefined where it is not one. */
function colourSaid(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  if (HEX.test(value)) {
    return value.toLowerCase();
  }
  return (THEME_COLOURS as readonly string[]).includes(value) ? value : undefined;
}

/** What is wrong with one field of a material as it was said, in words that go after its name; null where nothing is. */
function fieldProblem(field: MaterialField, content: unknown): string | null {
  if (field.kind === 'colour') {
    return colourSaid(content) === undefined ? `is ${field.what}, as a colour: ${COLOUR_WORDS}` : null;
  }
  return typeof content === 'number' && Number.isFinite(content) && content >= 0 && content <= 1 ? null : `is a number from 0 to 1: ${field.what}`;
}

/** One material as it is said; `where` names it in what is said of anything wrong with it. */
function readMaterial(value: unknown, where: string, problems: string[]): MaterialValue | undefined {
  if (typeof value === 'string') {
    const colour = colourSaid(value);
    if (colour === undefined) {
      problems.push(`${where}: "${value}" is not a colour; a colour is ${COLOUR_WORDS}`);
    }
    return colour;
  }
  if (!isRecord(value)) {
    problems.push(`${where} is a material: ${materialWords()}`);
    return undefined;
  }
  const said: Record<string, string | number> = {};
  const before = problems.length;
  for (const [name, content] of Object.entries(value)) {
    const field = MATERIAL_FIELDS.find((each) => each.name === name);
    if (!field) {
      problems.push(`${where}: "${name}" is not something a material says; it says ${quoted(MATERIAL_FIELDS.map((each) => each.name))}`);
      continue;
    }
    const problem = fieldProblem(field, content);
    if (problem !== null) {
      problems.push(`${where}.${name} ${problem}`);
    } else {
      said[name] = field.kind === 'colour' ? colourSaid(content)! : (content as number);
    }
  }
  return problems.length > before ? undefined : (said as MaterialSaid);
}

/**
 * What is wrong with a material's fields said flat, each by its own name as
 * a verb takes them (`bench.paint`): said of the field as the call named it,
 * and nothing of where the bench keeps it. A name that is no field of a
 * material is none of this function's: the verb says which fields it takes.
 */
export function fieldProblems(fields: Readonly<Record<string, unknown>>): string[] {
  const problems: string[] = [];
  for (const field of MATERIAL_FIELDS) {
    const problem = field.name in fields ? fieldProblem(field, fields[field.name]) : null;
    if (problem !== null) {
      problems.push(`"${field.name}" ${problem}`);
    }
  }
  return problems;
}

/** The parts a thing has, by name, for a material each. */
export function partsOf(thing: Thing): readonly string[] {
  return thing === 'robot' ? ROBOT_PARTS : CAMERA_PARTS;
}

/** What a thing's materials say, in words: for a refusal to say what is right. */
function materialsShape(thing: Thing): string {
  return thing === 'robot'
    ? `"materials" is { "body"?: its printed parts, "servos"?, "plate"?: what it is fixed by, "links"?: { link name: { "body"?, "servos"? } } }, each part a material: ${materialWords()}; null takes them back`
    : `"materials" is { "body"?: a material }: a camera is drawn flat, in its colour; null takes it back`;
}

/**
 * Checks what a thing is said to be made of: returns what is right in it, and
 * says what is not, in words that say what would be. Whether a robot has the
 * links it names is for whoever knows the robot (`linkProblem`).
 */
export function readMaterials(value: unknown, problems: string[], thing: Thing = 'robot'): MaterialsSaid | undefined {
  if (!isRecord(value)) {
    problems.push(materialsShape(thing));
    return undefined;
  }
  const parts = partsOf(thing);
  const said: MaterialsSaid = {};
  const before = problems.length;
  for (const [field, content] of Object.entries(value)) {
    if (parts.includes(field)) {
      const material = readMaterial(content, `materials.${field}`, problems);
      if (material !== undefined) {
        said[field as Part] = material;
      }
    } else if (field === 'links' && thing === 'robot') {
      said.links = readLinks(content, problems);
    } else {
      problems.push(`"${field}" is not a part of a ${thing}; ${materialsShape(thing)}`);
    }
  }
  return problems.length > before ? undefined : said;
}

function readLinks(value: unknown, problems: string[]): Record<string, LinkMaterialsSaid> | undefined {
  if (!isRecord(value)) {
    problems.push('materials.links is { link name: { "body"?, "servos"? } }, by the names bench.describe lists for the robot');
    return undefined;
  }
  const links: Record<string, LinkMaterialsSaid> = {};
  for (const [name, parts] of Object.entries(value)) {
    const where = `materials.links.${name}`;
    if (name.trim() === '' || name.length > MAX_NAME) {
      problems.push(`${where}: a link is named as bench.describe lists the robot's links`);
      continue;
    }
    if (!isRecord(parts)) {
      problems.push(`${where} is said by its parts: { "body"?: a material, "servos"?: a material }`);
      continue;
    }
    const link: LinkMaterialsSaid = {};
    for (const [part, material] of Object.entries(parts)) {
      if (!(LINK_PARTS as readonly string[]).includes(part)) {
        problems.push(`${where}: "${part}" is not a part of a link; a link has ${quoted(LINK_PARTS)}${part === 'plate' ? ': the plate is the robot\'s, under its base' : ''}`);
        continue;
      }
      const read = readMaterial(material, `${where}.${part}`, problems);
      if (read !== undefined) {
        link[part as (typeof LINK_PARTS)[number]] = read;
      }
    }
    links[name] = link;
  }
  return links;
}

/** What is wrong with the links a robot's materials name, where the console knows its links: null where nothing is. */
export function linkProblem(robot: string, said: MaterialsSaid, known: readonly string[] | null): string | null {
  const unknown = Object.keys(said.links ?? {}).filter((name) => known && !known.includes(name));
  return unknown.length === 0 ? null : `materials.links names ${quoted(unknown)}, which ${robot}'s description has not; its links are ${known!.join(', ')}`;
}

/**
 * What a thing is said to be made of once one part of it is said anew: a
 * part of the robot or the camera itself (`link` null), or of one of a
 * robot's links. The part is said whole: `fields` are a material's fields as
 * a call wrote them, each by its name, and all that is said of the part from
 * now on. Its colour alone is kept as a colour on its own, as a material
 * always could be said. With no field the part is taken back, to what it is
 * without it: a link's to the robot's, the robot's to the theme's. What is
 * said of every other part, and of the other links, stays. Null where
 * nothing is left said. The fields are read where the bench reads what a
 * thing is made of (`readMaterials`).
 */
export function painted(was: MaterialsSaid, link: string | null, part: string, fields: Readonly<Record<string, unknown>>): Record<string, unknown> | null {
  const names = Object.keys(fields);
  const material = names.length === 1 && names[0] === 'baseColor' ? fields.baseColor : { ...fields };
  /** The parts of the thing, or of the link, with this one said anew or taken back. */
  const repainted = (parts: Readonly<Record<string, unknown>>): Record<string, unknown> => {
    const { [part]: _before, ...others } = parts;
    return names.length === 0 ? others : { ...parts, [part]: material };
  };
  const { links: linksWere, ...own } = was;
  const links: Record<string, unknown> = { ...linksWere };
  let now: Record<string, unknown>;
  if (link === null) {
    now = repainted(own);
  } else {
    const parts = repainted({ ...linksWere?.[link] });
    if (Object.keys(parts).length > 0) {
      links[link] = parts;
    } else {
      delete links[link];
    }
    now = { ...own };
  }
  if (Object.keys(links).length > 0) {
    now.links = links;
  }
  return Object.keys(now).length > 0 ? now : null;
}

/** What a thing is made of, as it is drawn: each colour named by the theme made the theme's `colour`. */
export function materialsOf(said: MaterialsSaid, colour: (name: ThemeColourName) => number): Materials {
  const colourOf = (value: string): number => (value.startsWith('#') ? Number.parseInt(value.slice(1), 16) : colour(value as ThemeColourName));
  const material = (value: MaterialValue): Material => {
    const fields: MaterialSaid = typeof value === 'string' ? { baseColor: value } : value;
    const out: Material = {};
    for (const field of MATERIAL_FIELDS) {
      const content = fields[field.name];
      if (content !== undefined) {
        out[field.name] = typeof content === 'string' ? colourOf(content) : content;
      }
    }
    return out;
  };
  const parts = (record: MaterialsSaid | LinkMaterialsSaid): Materials => {
    const out: Materials = {};
    for (const part of ROBOT_PARTS) {
      const value = (record as MaterialsSaid)[part];
      if (value !== undefined) {
        out[part] = material(value);
      }
    }
    return out;
  };
  const out = parts(said);
  if (said.links && Object.keys(said.links).length > 0) {
    out.links = Object.fromEntries(Object.entries(said.links).map(([name, link]) => [name, parts(link) as LinkMaterials]));
  }
  return out;
}

/**
 * What one part of a robot is drawn in: what its link says of it over what
 * the robot says, and the plate over the servos. What none of them says is
 * the theme's, and is left out.
 */
export function partMaterial(materials: Materials, part: Part, link: string | null = null): Material {
  if (part === 'plate') {
    return { ...materials.servos, ...materials.plate };
  }
  return { ...materials[part], ...(link === null ? undefined : materials.links?.[link]?.[part]) };
}

/** What a thing is made of, in words, for a person or an agent to check what was said. */
export function materialsWords(said: MaterialsSaid): string {
  const one = (value: MaterialValue): string =>
    typeof value === 'string'
      ? value
      : MATERIAL_FIELDS.flatMap((field) => (value[field.name] === undefined ? [] : [field.name === 'baseColor' ? String(value.baseColor) : `${field.name} ${value[field.name]}`])).join(', ') || 'as it would be';
  const parts = (record: MaterialsSaid | LinkMaterialsSaid): string[] =>
    ROBOT_PARTS.flatMap((part) => {
      const value = (record as MaterialsSaid)[part];
      return value === undefined ? [] : [`${part} ${one(value)}`];
    });
  const told = [...parts(said), ...Object.entries(said.links ?? {}).map(([name, link]) => `on link ${name}, ${parts(link).join(', ') || 'nothing'}`)];
  return told.length === 0 ? "materials: the theme's" : `materials: ${told.join('; ')}; the rest the theme's`;
}

/** The fields a thing's materials say that are not drawn: for a camera, all but its colour; for a robot, what the bench's style does not show. */
export function unshown(said: MaterialsSaid, thing: Thing, style: DrawnStyle): string[] {
  const named = new Set<string>();
  const add = (value: MaterialValue | undefined): void => {
    if (typeof value === 'string') {
      named.add('baseColor');
    } else if (value) {
      Object.keys(value).forEach((field) => named.add(field));
    }
  };
  ROBOT_PARTS.forEach((part) => add(said[part]));
  Object.values(said.links ?? {}).forEach((link) => LINK_PARTS.forEach((part) => add(link[part])));
  return MATERIAL_FIELDS.filter((field) => named.has(field.name) && (thing === 'camera' ? !CAMERA_SHOWS.includes(field.name) : field.shown[style] === null)).map((field) => field.name);
}
