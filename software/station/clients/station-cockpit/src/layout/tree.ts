/**
 * The tree of station: how the screen is divided among the components that
 * show a station. Rows and columns share their space by weight; a component
 * is a leaf. A tree cannot describe two things in one place, and it fits any
 * window, so a person or an agent can arrange the screen by writing one down
 * and change it with one number.
 *
 * Nothing here knows what a component draws. A tree names components by kind
 * and, where a kind has several on a station, by key; `kinds.ts` says which
 * kinds exist and what each needs.
 */

import type { Rect } from '../hud/scene.ts';

/** A component as a tree names it. */
export interface ComponentRef {
  /** What it shows: a kind of the library, built in or defined on the way. */
  kind: string;
  /** Which one, where the station has several of the kind: a camera's or a robot's key. */
  key?: string;
  /**
   * The site it is in, by its id, where the console shows several: a site is
   * a station with its own bench and recording. Left out, it is the first
   * site's, so that a tree for one site says nothing of sites.
   */
  site?: string;
  /**
   * What the kind makes of it, as the kind says: the bench's camera orbit, the
   * signals a custom component shows. Not read here; each kind reads its own
   * and takes its defaults from what is left out.
   */
  options?: Record<string, unknown>;
}

/** What any node may say of its place beside its siblings. */
export interface Share {
  /** Its share of its parent's space, beside its siblings'; one where not said. */
  weight?: number;
  /** The least it is given along its parent's axis, in pixels, whatever its weight. */
  min?: number;
}

export interface Leaf extends Share {
  component: ComponentRef;
}

export interface Split extends Share {
  /** Which way the children lie: beside each other, or one under the other. */
  axis: 'row' | 'column';
  children: LayoutNode[];
  /** Space left between the children, in pixels. */
  gap?: number;
}

export type LayoutNode = Leaf | Split;

export function isComponent(node: LayoutNode): node is Leaf {
  return 'component' in node;
}

export function row(children: LayoutNode[], share: Share & { gap?: number } = {}): Split {
  return { axis: 'row', children, ...share };
}

export function column(children: LayoutNode[], share: Share & { gap?: number } = {}): Split {
  return { axis: 'column', children, ...share };
}

export function component(kind: string, key?: string, share: Share = {}, options?: Record<string, unknown>, site?: string): Leaf {
  return { component: { kind, ...(key === undefined ? {} : { key }), ...(site === undefined ? {} : { site }), ...(options === undefined ? {} : { options }) }, ...share };
}

/**
 * A component as it is named to be found in a tree: by its kind, its key and
 * its site. A key left out names any component of the kind; a key of null
 * names the one that has no key, as a site's unkeyed bench view is told from
 * its keyed ones.
 */
export interface Named {
  kind: string;
  key?: string | null;
  site?: string;
}

/**
 * Whether a leaf is the one a target names: of the kind, of the key where the
 * target names one (null for the leaf that has none), and of the site. A site
 * left out, on either side, is the first site's where the first is known
 * (`first`); where none is known, a site left out is no site at all, as it is
 * in a tree for one site.
 */
export function targeted(at: ComponentRef, target: Named, first?: string): boolean {
  const keyed = target.key === undefined || (target.key === null ? at.key === undefined : at.key === target.key);
  return at.kind === target.kind && keyed && (target.site ?? first) === (at.site ?? first);
}

/** A component's identity in the tree: its site, its kind and its key, each where it has one. Two components with one identity are placed once. */
export const identityOf = (found: ComponentRef): string => `${found.site === undefined ? '' : `${found.site}:`}${found.kind}:${found.key ?? ''}`;

/** The same tree with every component in a site: what a tree for one site says of nothing, a tree for several says of each. */
export function inSite(node: LayoutNode, site: string): LayoutNode {
  if (isComponent(node)) {
    return { ...node, component: { ...node.component, site } };
  }
  return { ...node, children: node.children.map((child) => inSite(child, site)) };
}

/** A component with the rectangle it was given. */
export interface Placed {
  component: ComponentRef;
  rect: Rect;
}

export const DEFAULT_GAP = 12;

/** A node's weight as the screen takes it: one where none is said or what is said is no weight. */
export const weightOf = (node: LayoutNode): number => {
  const weight = node.weight ?? 1;
  return Number.isFinite(weight) && weight > 0 ? weight : 1;
};
const minOf = (node: LayoutNode): number => node.min ?? 0;
/** The space a split leaves between its children as the screen takes it: the default where none is said or what is said is no space. */
export const gapOf = (split: Split): number => (split.gap !== undefined && Number.isFinite(split.gap) && split.gap >= 0 ? split.gap : DEFAULT_GAP);

/**
 * Divides `total` among `shares` by weight, giving each at least its minimum.
 * Where the weighted share of some falls short of their minimum, the rest
 * make room for it in proportion to their own weights; where there is not
 * enough for every minimum, all get an equal share of what there is.
 */
export function divide(total: number, shares: readonly { weight: number; min: number }[]): number[] {
  const count = shares.length;
  if (count === 0 || total <= 0) {
    return shares.map(() => 0);
  }
  if (shares.some((share) => share.min > 0) && shares.reduce((sum, share) => sum + share.min, 0) >= total) {
    return shares.map(() => total / count);
  }
  // Weights that add up to nothing divide nothing: they are read as one each.
  const norm = shares.map((share) => (share.weight > 0 && Number.isFinite(share.weight) ? share.weight : 1));
  let fixed = new Set<number>();
  let sizes: number[] = [];
  for (;;) {
    const free = norm.filter((_, index) => !fixed.has(index)).reduce((sum, weight) => sum + weight, 0);
    const spare = total - [...fixed].reduce((sum, index) => sum + shares[index]!.min, 0);
    sizes = shares.map((share, index) => (fixed.has(index) ? share.min : (spare * norm[index]!) / free));
    const short = sizes.findIndex((size, index) => !fixed.has(index) && size < shares[index]!.min);
    if (short === -1) {
      return sizes;
    }
    fixed = new Set([...fixed, short]);
  }
}

/**
 * Gives every component in the tree its rectangle inside `rect`. The tree is
 * trusted for its shape only: a weight or a minimum that makes no sense is
 * read as if it had not been written.
 */
export function resolveTree(node: LayoutNode, rect: Rect): Placed[] {
  if (isComponent(node)) {
    return [{ component: node.component, rect }];
  }
  const children = node.children.filter(Boolean);
  if (children.length === 0) {
    return [];
  }
  const gap = gapOf(node);
  const horizontal = node.axis === 'row';
  const inner = { ...rect };
  const room = (horizontal ? rect.w : rect.h) - gap * (children.length - 1);
  const sizes = divide(room, children.map((child) => ({ weight: weightOf(child), min: minOf(child) })));
  const placed: Placed[] = [];
  let offset = 0;
  children.forEach((child, index) => {
    const size = Math.max(0, sizes[index]!);
    const part = horizontal
      ? { ...inner, x: rect.x + offset, w: size }
      : { ...inner, y: rect.y + offset, h: size };
    placed.push(...resolveTree(child, part));
    offset += size + gap;
  });
  return placed;
}

/** Every component the tree names, in reading order. */
export function componentsOf(node: LayoutNode): ComponentRef[] {
  return isComponent(node) ? [node.component] : node.children.flatMap(componentsOf);
}

/** The same component named twice in a tree. */
export function duplicatesOf(node: LayoutNode): ComponentRef[] {
  const seen = new Map<string, ComponentRef>();
  const twice: ComponentRef[] = [];
  for (const found of componentsOf(node)) {
    const id = identityOf(found);
    if (seen.has(id) && !twice.some((one) => one.kind === found.kind && one.key === found.key)) {
      twice.push(found);
    }
    seen.set(id, found);
  }
  return twice;
}

/**
 * The tree as a line drawing, for a person or an agent to read and talk
 * about. Each node says what share it asked for and, in brackets, what it
 * was given.
 */
export function sketchTree(node: LayoutNode, rect: Rect, indent = ''): string[] {
  const said = `${node.weight !== undefined ? ` (${node.weight})` : ''}${node.min !== undefined ? ` at least ${node.min}` : ''}`;
  if (isComponent(node)) {
    const { w, h } = rect;
    return [`${indent}${describeComponent(node.component)}${said}  [${Math.round(w)} × ${Math.round(h)}]`];
  }
  const gap = node.gap ?? DEFAULT_GAP;
  const head = `${indent}${node.axis}${said}${gap !== DEFAULT_GAP ? ` gap ${gap}` : ''}`;
  const children = node.children.filter(Boolean);
  const room = (node.axis === 'row' ? rect.w : rect.h) - gap * Math.max(0, children.length - 1);
  const sizes = divide(room, children.map((child) => ({ weight: weightOf(child), min: minOf(child) })));
  const lines = [head];
  children.forEach((child, index) => {
    const part = node.axis === 'row' ? { ...rect, w: Math.max(0, sizes[index]!) } : { ...rect, h: Math.max(0, sizes[index]!) };
    lines.push(...sketchTree(child, part, `${indent}  `));
  });
  return lines;
}

/**
 * What a panel is called wherever one is named in words: its kind, and its
 * key where it has one (`bench`, `bench close`, `camera camera:top`). The
 * line drawing writes it so, a change's receipt names a panel so, and a
 * call that names a panel is understood so (`console/panels.ts`).
 */
export const panelName = (found: Pick<ComponentRef, 'kind' | 'key'>): string => (found.key === undefined ? found.kind : `${found.kind} ${found.key}`);

/** A component as a line of text has it: its site in brackets where it names one, then its kind and its key. */
export function describeComponent(found: ComponentRef): string {
  const named = panelName(found);
  return found.site === undefined ? named : `[${found.site}] ${named}`;
}

/**
 * Reads one number a node says of its place, where it says one: `"weight"`,
 * `"min"` or `"gap"`. What is not a number in its range is left out and said.
 */
function numberOf(record: Record<string, unknown>, field: string, min: number, max: number, problems: string[]): number | undefined {
  const raw = record[field];
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max) {
    problems.push(`"${field}" is a number from ${min} to ${max}; ${JSON.stringify(raw)} is not`);
    return undefined;
  }
  return raw;
}

/** A component as a tree's leaf, read from JSON: `{ "kind": "bench", "key": "...", "site": "...", "options": { ... }, "weight": 2, "min": 200 }`. Null where the object names no kind. */
function readComponent(record: Record<string, unknown>, problems: string[]): Leaf | null {
  if (typeof record.kind !== 'string' || record.kind === '') {
    return null;
  }
  const key = record.key === undefined || record.key === null ? undefined : typeof record.key === 'string' && record.key !== '' ? record.key.trim() : undefined;
  if (record.key !== undefined && record.key !== null && key === undefined) {
    problems.push('"key" is text, where there is one');
  }
  const unknown = Object.keys(record).filter((field) => !['kind', 'key', 'site', 'options', 'weight', 'min'].includes(field));
  if (unknown.length > 0) {
    problems.push(`a component has a kind, a key, a site, options, a weight and a min; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  const site = record.site === undefined || record.site === null ? undefined : typeof record.site === 'string' && record.site.trim() !== '' ? record.site.trim() : undefined;
  if (record.site !== undefined && record.site !== null && site === undefined) {
    problems.push('"site" is the id of a site, as text');
  }
  let options: Record<string, unknown> | undefined;
  if (record.options !== undefined && record.options !== null) {
    if (typeof record.options === 'object' && !Array.isArray(record.options)) {
      options = record.options as Record<string, unknown>;
    } else {
      problems.push('"options" is an object of what the kind reads');
    }
  }
  return component(record.kind.trim(), key, readShare(record, problems), options, site);
}

/** A leaf's weight and min, as it says them. */
export function readShare(record: Record<string, unknown>, problems: string[]): Share {
  const share: Share = {};
  const weight = numberOf(record, 'weight', 0.01, 1000, problems);
  const min = numberOf(record, 'min', 0, 100_000, problems);
  if (weight !== undefined) {
    share.weight = weight;
  }
  if (min !== undefined) {
    share.min = min;
  }
  return share;
}

/**
 * How a leaf is read from JSON. Null where the object is not a leaf, and the
 * split is looked for instead; false where it is a leaf that could not be
 * read, which the reader has said itself.
 */
export type LeafReader = (record: Record<string, unknown>, problems: string[]) => Leaf | null | false;

/**
 * Reads a tree from JSON, as an agent or a file writes it, with its leaves
 * read by `leaf`: `{ "row": [...], "weight": 3 }`, `{ "column": [...] }`, or
 * a leaf. What is not a tree is left out and said, so that one wrong node
 * costs its own place and no more.
 */
export function parseWith(value: unknown, leaf: LeafReader, expects: string, problems: string[] = []): { node: LayoutNode | null; problems: string[] } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    problems.push('a tree is an object');
    return { node: null, problems };
  }
  const record = value as Record<string, unknown>;
  const found = leaf(record, problems);
  if (found) {
    return { node: found, problems };
  }
  if (found === false) {
    return { node: null, problems };
  }
  const axis = typeof record.row === 'object' && record.row !== null && Array.isArray(record.row) ? 'row' : typeof record.column === 'object' && record.column !== null && Array.isArray(record.column) ? 'column' : null;
  if (axis === null) {
    problems.push(`${expects}; ${JSON.stringify(value).slice(0, 80)} is neither`);
    return { node: null, problems };
  }
  const children = (record[axis] as unknown[])
    .filter((child) => {
      if (child === null || child === undefined || (typeof child === 'object' && !Array.isArray(child) && Object.keys(child as object).length > 0)) {
        return true;
      }
      problems.push('a split holds trees; an empty one was left out');
      return false;
    })
    .map((child) => parseWith(child, leaf, expects, problems).node)
    .filter((child): child is LayoutNode => child !== null);
  if (children.length === 0) {
    problems.push(`a ${axis} with nothing in it was left out`);
    return { node: null, problems };
  }
  const unknown = Object.keys(record).filter((field) => ![axis, 'weight', 'min', 'gap'].includes(field));
  if (unknown.length > 0) {
    problems.push(`a split has ${axis}, weight, min and gap; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  return {
    node: {
      axis,
      children,
      ...shareOf(numberOf(record, 'weight', 0.01, 1000, problems), numberOf(record, 'min', 0, 100_000, problems), numberOf(record, 'gap', 0, 200, problems)),
    },
    problems,
  };
}

/** A tree of components, as a tree of station is written: its leaves are components. */
export function parseTree(value: unknown, problems: string[] = []): { node: LayoutNode | null; problems: string[] } {
  return parseWith(value, readComponent, 'a tree is a component ({ "kind": ... }) or a split ({ "row": [...] } or { "column": [...] })', problems);
}

/** A share with only what was said in it. */
function shareOf(weight: number | undefined, min: number | undefined, gap: number | undefined): Share & { gap?: number } {
  return {
    ...(weight === undefined ? {} : { weight }),
    ...(min === undefined ? {} : { min }),
    ...(gap === undefined ? {} : { gap }),
  };
}

/** The tree as JSON, as `parseTree` reads it and an agent writes it. */
/** A node's share, as JSON carries it. */
function shareToJson(node: LayoutNode): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of ['weight', 'min', 'gap'] as const) {
    const value = (node as Partial<Record<typeof field, number>>)[field];
    if (value !== undefined) {
      out[field] = value;
    }
  }
  return out;
}

export function treeToJson(node: LayoutNode): Record<string, unknown> {
  if (isComponent(node)) {
    return { ...node.component, ...shareToJson(node) };
  }
  return { [node.axis]: node.children.map(treeToJson), ...shareToJson(node) };
}

/** The same tree with one node's share changed; nothing else in it moves. */
export function withShare(node: LayoutNode, found: Named, share: Share, first?: string): LayoutNode {
  if (isComponent(node)) {
    return targeted(node.component, found, first) ? { ...node, ...share } : node;
  }
  return { ...node, children: node.children.map((child) => withShare(child, found, share, first)) };
}

/** The tree without one component. A split left with one child gives way to it, which takes the split's share where it had none of its own; one left with none is nothing. */
export function without(node: LayoutNode, found: Named, first?: string): LayoutNode | null {
  if (isComponent(node)) {
    return targeted(node.component, found, first) ? null : node;
  }
  const kept = node.children.map((child) => without(child, found, first));
  if (kept.every((child, index) => child === node.children[index])) {
    return node;
  }
  const left = kept.filter((child): child is LayoutNode => child !== null);
  if (left.length === 0) {
    return null;
  }
  if (left.length === 1) {
    const only = left[0]!;
    return only.weight === undefined && only.min === undefined && (node.weight !== undefined || node.min !== undefined) ? { ...only, weight: node.weight, min: node.min } : only;
  }
  return { ...node, children: left };
}
