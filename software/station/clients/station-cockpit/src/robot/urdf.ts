/**
 * A robot as its URDF describes it, read with a small parser of our own. The
 * format is regular, and this has to run on the main thread and in a worker
 * alike, where there is no `DOMParser`.
 */

export type Vec3 = readonly [number, number, number];

/** A placement: where, and how it is turned about the fixed X, Y and Z axes in that order (radians). */
export interface Pose {
  xyz: Vec3;
  rpy: Vec3;
}

/** What to draw for a link: one mesh, placed and coloured. */
export interface Visual {
  origin: Pose;
  /** Where the mesh is, relative to the description's own location. */
  mesh: string;
  scale: Vec3;
  /** Red, green, blue and alpha from 0 to 1; black when the description names no colour. */
  color: readonly [number, number, number, number];
}

export interface Link {
  name: string;
  visuals: Visual[];
}

export type JointType = 'revolute' | 'continuous' | 'prismatic' | 'fixed';

export interface Joint {
  name: string;
  type: JointType;
  parent: string;
  child: string;
  /** The child's frame, in the parent's. */
  origin: Pose;
  /** The axis a moving joint turns or slides along, in the joint's own frame. */
  axis: Vec3;
  /** How far a moving joint goes; null for a joint without limits. */
  lower: number | null;
  upper: number | null;
}

export interface RobotDescription {
  links: Link[];
  joints: Joint[];
}

const NOTHING: Pose = { xyz: [0, 0, 0], rpy: [0, 0, 0] };
const BLACK: readonly [number, number, number, number] = [0, 0, 0, 1];

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, name, value] of tag.matchAll(/([\w:.-]+)="([^"]*)"/g)) {
    out[name!] = value!;
  }
  return out;
}

function numbers(text: string | undefined, fallback: Vec3): Vec3 {
  if (text === undefined) {
    return fallback;
  }
  const [x = 0, y = 0, z = 0] = text.trim().split(/[\s,]+/).map(Number);
  return [x, y, z];
}

/** One element, with its attributes and what lies between its tags. */
interface Element {
  attrs: Record<string, string>;
  body: string;
}

/** Every `<tag …>` in `xml`, in order. A tag is assumed not to nest in itself. */
function elements(xml: string, tag: string): Element[] {
  const out: Element[] = [];
  for (const match of xml.matchAll(new RegExp(`<${tag}(?=[\\s/>])[^>]*>`, 'g'))) {
    const text = match[0]!;
    const empty = text.endsWith('/>');
    const attrs = attributes(text.slice(tag.length + 1, text.length - (empty ? 2 : 1)));
    let body = '';
    if (!empty) {
      const from = match.index! + text.length;
      const end = xml.indexOf(`</${tag}>`, from);
      body = end < 0 ? '' : xml.slice(from, end);
    }
    out.push({ attrs, body });
  }
  return out;
}

/** The one element of a tag that a URDF puts where this is called, if there is one. */
function single(xml: string, tag: string): Element | undefined {
  return elements(xml, tag)[0];
}

/**
 * Reads a URDF: its links with the meshes that show them, and the joints
 * between them. Only what drawing and posing a robot needs is kept; collision
 * geometry, inertia and transmission are not.
 */
export function parseUrdf(text: string): RobotDescription {
  // Colours are named once at the top and referred to by name.
  const palette = new Map<string, readonly [number, number, number, number]>();
  for (const material of elements(text, 'material')) {
    const color = single(material.body, 'color')?.attrs.rgba;
    if (material.attrs.name !== undefined && color !== undefined) {
      const [r = 0, g = 0, b = 0, a = 1] = color.trim().split(/\s+/).map(Number);
      palette.set(material.attrs.name, [r, g, b, a]);
    }
  }

  const colorOf = (xml: string): readonly [number, number, number, number] => {
    const material = single(xml, 'material');
    if (!material) {
      return BLACK;
    }
    const own = single(material.body, 'color')?.attrs.rgba;
    if (own !== undefined) {
      const [r = 0, g = 0, b = 0, a = 1] = own.trim().split(/\s+/).map(Number);
      return [r, g, b, a];
    }
    return palette.get(material.attrs.name ?? '') ?? BLACK;
  };

  const links: Link[] = elements(text, 'link').map((link) => ({
    name: link.attrs.name ?? '',
    visuals: elements(link.body, 'visual').map((visual) => {
      const origin = single(visual.body, 'origin')?.attrs;
      const mesh = single(visual.body, 'mesh')?.attrs;
      return {
        origin: {
          xyz: numbers(origin?.xyz, NOTHING.xyz),
          rpy: numbers(origin?.rpy, NOTHING.rpy),
        },
        mesh: (mesh?.filename ?? '').replace(/&amp;/g, '&'),
        scale: numbers(mesh?.scale, [1, 1, 1]),
        color: colorOf(visual.body),
      };
    }),
  }));

  const joints: Joint[] = elements(text, 'joint').map((joint) => {
    const origin = single(joint.body, 'origin')?.attrs;
    const limit = single(joint.body, 'limit')?.attrs;
    const type = (joint.attrs.type ?? 'fixed') as JointType;
    const limited = limit?.lower !== undefined && limit.upper !== undefined;
    return {
      name: joint.attrs.name ?? '',
      type,
      parent: single(joint.body, 'parent')?.attrs.link ?? '',
      child: single(joint.body, 'child')?.attrs.link ?? '',
      origin: {
        xyz: numbers(origin?.xyz, NOTHING.xyz),
        rpy: numbers(origin?.rpy, NOTHING.rpy),
      },
      axis: numbers(single(joint.body, 'axis')?.attrs.xyz, [1, 0, 0]),
      lower: limited ? Number(limit!.lower) : null,
      upper: limited ? Number(limit!.upper) : null,
    };
  });

  return { links, joints };
}

/** The link every other link hangs from: the one that is no joint's child. */
export function rootLink(description: RobotDescription): Link {
  const children = new Set(description.joints.map((joint) => joint.child));
  return description.links.find((link) => !children.has(link.name)) ?? description.links[0]!;
}

/** Every mesh file the description draws, each once. */
export function meshFiles(description: RobotDescription): string[] {
  return [...new Set(description.links.flatMap((link) => link.visuals.map((visual) => visual.mesh)).filter((file) => file !== ''))];
}
