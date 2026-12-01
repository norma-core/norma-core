/**
 * The edits an agent, a script or a person makes to the tree of station, one
 * at a time: what goes beside what, what is taken away, what is made wider,
 * what a component is given by way of options. Each is read from JSON, said
 * in words where it cannot be done, and changes the tree by as much as it
 * says and no more.
 */

import { isComponent, parseTree, targeted, withShare, without, column, component, row, type LayoutNode, type Leaf, type Share } from './tree.ts';

/** Which way of something a component goes. */
export type Side = 'left' | 'right' | 'above' | 'below';

/** A component as an edit names it: by kind, by key where the kind has several, and by site where the console shows several. */
export interface Target {
  kind: string;
  key?: string;
  /** The site it is in; the first site's where none is named. */
  site?: string;
}

export type Edit =
  | { op: 'resize'; kind: string; key?: string; weight?: number; min?: number }
  | { op: 'options'; kind: string; key?: string; options: Record<string, unknown>; merge?: boolean }
  | { op: 'replace'; kind: string; key?: string; with: unknown }
  | { op: 'remove'; kind: string; key?: string }
  | { op: 'place'; component: unknown; beside?: Target | null; side: Side; weight?: number }
  | { op: 'move'; kind: string; key?: string; beside: Target; side: Side; weight?: number }
  | { op: 'swap'; first: Target; second: Target };

const OPS = ['resize', 'options', 'replace', 'remove', 'place', 'move', 'swap'];
const SIDES: Side[] = ['left', 'right', 'above', 'below'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The first leaf a target names, or null where the tree has none. A target that names no site is of the first site (`first`). */
function leafOf(node: LayoutNode, target: Target, first?: string): Leaf | null {
  if (isComponent(node)) {
    return targeted(node.component, target, first) ? node : null;
  }
  for (const child of node.children) {
    const leaf = leafOf(child, target, first);
    if (leaf) {
      return leaf;
    }
  }
  return null;
}

/** The same tree with the first leaf a target names changed by `change`; null from `change` takes the leaf out. */
function changeLeaf(node: LayoutNode, target: Target, change: (leaf: Leaf) => LayoutNode | null, first?: string): LayoutNode | null {
  if (isComponent(node)) {
    return targeted(node.component, target, first) ? change(node) : node;
  }
  let changed = false;
  const kept = node.children.map((child) => {
    if (changed) {
      return child;
    }
    const next = changeLeaf(child, target, change, first);
    if (next !== child) {
      changed = true;
    }
    return next;
  });
  if (!changed) {
    return node;
  }
  const left = kept.filter((child): child is LayoutNode => child !== null);
  if (left.length === 0) {
    return null;
  }
  // A split left with one child gives way to it, as `without` has it.
  if (left.length === 1) {
    const only = left[0]!;
    return only.weight === undefined && only.min === undefined ? { ...only, weight: node.weight, min: node.min } : only;
  }
  return { ...node, children: left };
}

/** A leaf with its component changed and its share kept. */
function withComponent(leaf: Leaf, next: Leaf['component']): Leaf {
  return { ...leaf, component: next };
}

/** Puts a new node beside a leaf, in a split of the axis the side is on; the leaf's share becomes the split's. */
function wrap(leaf: Leaf, side: Side, fresh: LayoutNode): LayoutNode {
  const split = side === 'left' || side === 'right' ? row : column;
  const was: Leaf = component(leaf.component.kind, leaf.component.key, {}, leaf.component.options, leaf.component.site);
  const children = side === 'left' || side === 'above' ? [fresh, was] : [was, fresh];
  const share: Share = { ...(leaf.weight !== undefined ? { weight: leaf.weight } : {}), ...(leaf.min !== undefined ? { min: leaf.min } : {}) };
  return split(children, share);
}

/**
 * Puts a new node beside what a target names: into the leaf's own split
 * where that splits the way the side is on, and round the leaf in a new
 * split where it does not.
 */
function beside(node: LayoutNode, target: Target, side: Side, fresh: LayoutNode, first?: string): LayoutNode {
  if (isComponent(node)) {
    return targeted(node.component, target, first) ? wrap(node, side, fresh) : node;
  }
  const along = (side === 'left' || side === 'right') === (node.axis === 'row');
  const index = along ? node.children.findIndex((child) => isComponent(child) && targeted(child.component, target, first)) : -1;
  if (index !== -1) {
    const children = [...node.children];
    children.splice(side === 'right' || side === 'below' ? index + 1 : index, 0, fresh);
    return { ...node, children };
  }
  return { ...node, children: node.children.map((child) => beside(child, target, side, fresh, first)) };
}

/** Reads the component an edit brings, as `parseTree` reads it; null where there is none to bring. */
function brought(raw: unknown, weight: number | undefined, problems: string[]): LayoutNode | null {
  const read = parseTree(typeof raw === 'string' ? { kind: raw } : raw, problems);
  const node = read.node;
  if (!node || !isComponent(node)) {
    problems.push('a component is brought as { "kind": "...", "key": "...", "site": "...", "options": { ... } }');
    return null;
  }
  return weight === undefined ? node : { ...node, weight };
}

/** A number where one was given and it is one, undefined where none was, and a problem where it is not. */
function number(value: unknown, name: string, problems: string[]): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    problems.push(`"${name}" is a number; ${JSON.stringify(value)} is not`);
    return undefined;
  }
  return value;
}

function targetOf(raw: unknown, name: string, problems: string[]): Target | null {
  if (!isRecord(raw) || typeof raw.kind !== 'string' || raw.kind === '') {
    problems.push(`"${name}" names a component: { "kind": "...", "key": "...", "site": "..." }`);
    return null;
  }
  const key = raw.key === undefined || raw.key === null ? undefined : typeof raw.key === 'string' && raw.key !== '' ? raw.key.trim() : undefined;
  if (raw.key !== undefined && raw.key !== null && key === undefined) {
    problems.push(`"${name}": "key" is text, where there is one`);
  }
  const site = raw.site === undefined || raw.site === null ? undefined : typeof raw.site === 'string' && raw.site.trim() !== '' ? raw.site.trim() : undefined;
  if (raw.site !== undefined && raw.site !== null && site === undefined) {
    problems.push(`"${name}": "site" is the id of a site, as text`);
  }
  return { kind: raw.kind.trim(), ...(key === undefined ? {} : { key }), ...(site === undefined ? {} : { site }) };
}

/**
 * Reads one edit from JSON and makes it to the tree. Returns the tree as it
 * is after, which is the tree as it was where nothing could be done; what
 * was wrong is said in `problems`, and one wrong field costs its own change
 * and no more.
 */
/**
 * `first` is the first site's id: a component or a target that names no site
 * belongs to it, where the console shows several. Left out, nothing names a
 * site, and an unnamed target is of an unnamed component.
 */
export function applyEdit(node: LayoutNode | null, raw: unknown, problems: string[] = [], first?: string): LayoutNode | null {
  if (!isRecord(raw) || typeof raw.op !== 'string') {
    problems.push(`an edit is an object with an "op"; the edits are ${OPS.join(', ')}`);
    return node;
  }
  if (!OPS.includes(raw.op)) {
    problems.push(`"${raw.op}" is not an edit; the edits are ${OPS.join(', ')}`);
    return node;
  }
  const fields = FIELDS[raw.op as string]!;
  const unknown = Object.keys(raw).filter((field) => !fields.includes(field));
  if (unknown.length > 0) {
    problems.push(`"${raw.op}" takes ${fields.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  const target: Target | null = 'kind' in raw ? targetOf(raw, 'kind', problems) : null;
  switch (raw.op) {
    case 'resize': {
      if (!target || !node) {
        return node;
      }
      if (!leafOf(node, target, first)) {
        problems.push(`nothing on the screen is ${target.key === undefined ? target.kind : `${target.kind} ${target.key}`}`);
        return node;
      }
      return withShare(
        node,
        target,
        {
          ...(raw.weight === undefined ? {} : { weight: number(raw.weight, 'weight', problems) ?? 1 }),
          ...(raw.min === undefined ? {} : { min: number(raw.min, 'min', problems) ?? 0 }),
        },
        first,
      );
    }
    case 'options': {
      if (!target || !node) {
        return node;
      }
      if (!leafOf(node, target, first)) {
        problems.push(`nothing on the screen is ${target.key === undefined ? target.kind : `${target.kind} ${target.key}`}`);
        return node;
      }
      if (!isRecord(raw.options)) {
        problems.push('"options" is an object of what the kind reads');
        return node;
      }
      const options: Record<string, unknown> = raw.options;
      const merge = raw.merge === true;
      return changeLeaf(node, target, (leaf) => withComponent(leaf, { ...leaf.component, options: merge ? { ...leaf.component.options, ...options } : options }), first);
    }
    case 'replace': {
      if (!target || !node) {
        return node;
      }
      const was = leafOf(node, target, first);
      if (!was) {
        problems.push(`nothing on the screen is ${target.key === undefined ? target.kind : `${target.kind} ${target.key}`}`);
        return node;
      }
      const next = brought(raw.with, undefined, problems);
      return next && isComponent(next) ? changeLeaf(node, target, () => withComponent(was, next.component), first) : node;
    }
    case 'remove': {
      if (!target || !node) {
        return node;
      }
      if (!leafOf(node, target, first)) {
        problems.push(`nothing on the screen is ${target.key === undefined ? target.kind : `${target.kind} ${target.key}`}`);
        return node;
      }
      return without(node, target, first);
    }
    case 'place': {
      const weight = number(raw.weight, 'weight', problems);
      const fresh = brought(raw.component, weight, problems);
      if (!fresh) {
        return node;
      }
      const side = readSide(raw.side, problems);
      if (!side) {
        return node;
      }
      const at = raw.beside === undefined || raw.beside === null ? null : targetOf(raw.beside, 'beside', problems);
      if (raw.beside !== undefined && raw.beside !== null && !at) {
        return node;
      }
      if (!node) {
        return fresh;
      }
      if (!at) {
        return isComponent(node) ? wrap(node, side, fresh) : { axis: side === 'left' || side === 'right' ? 'row' : 'column', children: side === 'left' || side === 'above' ? [fresh, node] : [node, fresh] };
      }
      if (!leafOf(node, at, first)) {
        problems.push(`nothing on the screen is ${at.key === undefined ? at.kind : `${at.kind} ${at.key}`} to go beside`);
        return node;
      }
      return beside(node, at, side, fresh, first);
    }
    case 'move': {
      if (!node) {
        return node;
      }
      const at = targetOf(raw.beside, 'beside', problems);
      if (!target || !at) {
        return node;
      }
      const was = leafOf(node, target, first);
      if (!was) {
        problems.push(`nothing on the screen is ${target.key === undefined ? target.kind : `${target.kind} ${target.key}`}`);
        return node;
      }
      // Out of where it is, with the share it had there left to the rest, and into its new place with the share it is given.
      const rest = without(node, target, first);
      const fresh = component(was.component.kind, was.component.key, {}, was.component.options, was.component.site);
      return applyEdit(rest, { op: 'place', component: treeToJsonOf(fresh), beside: raw.beside, side: raw.side, weight: raw.weight ?? was.weight }, problems, first);
    }
    case 'swap': {
      if (!node) {
        return node;
      }
      const firstTarget = targetOf(raw.first, 'first', problems);
      const second = targetOf(raw.second, 'second', problems);
      if (!firstTarget || !second) {
        return node;
      }
      const one = leafOf(node, firstTarget, first);
      const two = leafOf(node, second, first);
      if (!one || !two) {
        problems.push(`nothing on the screen is ${[!one ? firstTarget : second].map((t) => (t.key === undefined ? t.kind : `${t.kind} ${t.key}`)).join(' or ')}`);
        return node;
      }
      // In one pass, by the leaves themselves: changed one at a time by kind, the second change would find the first again.
      const swap = (at: LayoutNode): LayoutNode =>
        isComponent(at)
          ? at === one
            ? withComponent(at, two.component)
            : at === two
              ? withComponent(at, one.component)
              : at
          : { ...at, children: at.children.map(swap) };
      return swap(node);
    }
    default:
      return node;
  }
}

function readSide(raw: unknown, problems: string[]): Side | null {
  if (typeof raw === 'string' && (SIDES as string[]).includes(raw)) {
    return raw as Side;
  }
  problems.push(`"side" is ${SIDES.join(', ')}; ${JSON.stringify(raw)} is not`);
  return null;
}

function treeToJsonOf(leaf: Leaf): Record<string, unknown> {
  const { kind, key, site, options } = leaf.component;
  return { kind, ...(key === undefined ? {} : { key }), ...(site === undefined ? {} : { site }), ...(options === undefined ? {} : { options }) };
}

/** The fields each edit takes, for saying what an edit does not. */
const FIELDS: Record<string, string[]> = {
  resize: ['op', 'kind', 'key', 'site', 'weight', 'min'],
  options: ['op', 'kind', 'key', 'site', 'options', 'merge'],
  replace: ['op', 'kind', 'key', 'site', 'with'],
  remove: ['op', 'kind', 'key', 'site'],
  place: ['op', 'component', 'beside', 'side', 'weight'],
  move: ['op', 'kind', 'key', 'site', 'beside', 'side', 'weight'],
  swap: ['op', 'first', 'second'],
};
