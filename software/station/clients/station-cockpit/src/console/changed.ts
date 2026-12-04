/**
 * What a change altered, said thing by thing for the log of changes
 * (`changes.ts`): the panels a tree placed or took off, what was said anew of
 * a bench's robots and cameras, the orbit a view's camera walks; and how
 * long what it set gliding takes, where that is known as the change is made.
 * Nothing here holds state: each reads what was before and what is after.
 */
import type { BenchConfig, ResolvedBench } from '../bench/document.ts';
import { componentsOf, identityOf, isComponent, type ComponentRef, type LayoutNode } from '../layout/tree.ts';
import type { Orbit } from '../layout/orbit.ts';
import { cameraNameFor, DEFAULT_VIEW } from '../layout/views.ts';
import { glideMs, type Pose } from '../hud/glide.ts';
import { frameTurn } from '../robot/kinematics.ts';
import type { Place } from '../bench/place.ts';
import type { LanesHow } from '../session/station.svelte.ts';
import { listSaid, type Changed } from './changes.ts';

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A panel as a change names it: its site, its kind and key as the tree's line drawing has them, and for a bench the view it is. */
function panelNamed(found: ComponentRef, first: string | undefined, said: string): Changed {
  const site = found.site ?? first;
  return {
    ...(site === undefined ? {} : { site }),
    ...(found.kind === 'bench' ? { view: found.key ?? DEFAULT_VIEW } : {}),
    panel: found.key === undefined ? found.kind : `${found.kind} ${found.key}`,
    said,
  };
}

/** What was said anew of one thing: each field that changed with what it is now, and each no longer said. */
function fieldsSaid(before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined): string {
  if (after === undefined) {
    return 'what was said of it is taken back';
  }
  const fields = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after)])].filter((field) => !same(before?.[field], after[field]));
  return fields.map((field) => (after[field] === undefined ? `${field} no longer said` : `${field} is now ${JSON.stringify(after[field])}`)).join(', ');
}

/**
 * A panel's options as the screen takes them. A bench view that names no
 * camera looks through its own (`cameraNameFor`), and a tree an agent sets
 * comes back with that camera named: naming the one a view looked through
 * already alters nothing, and is not said as a change.
 */
function optionsTaken(found: ComponentRef): Record<string, unknown> {
  const options = { ...(found.options ?? {}) };
  if (found.kind !== 'bench') {
    return options;
  }
  // The camera first, said or not, so that two that say the same are the same written out.
  delete options.camera;
  return { camera: cameraNameFor(found.key ?? DEFAULT_VIEW, found.options), ...options };
}

/** A tree as the screen takes it: every panel in its site, with its options as taken. Two trees that are the same so show the same screen. */
function treeTaken(node: LayoutNode, first: string | undefined): LayoutNode {
  if (isComponent(node)) {
    const { kind, key, site = first } = node.component;
    // Said in one order, so that two that say the same are the same written out.
    return { ...node, component: { kind, ...(key === undefined ? {} : { key }), ...(site === undefined ? {} : { site }), options: optionsTaken(node.component) } };
  }
  return { ...node, children: node.children.map((child) => treeTaken(child, first)) };
}

/**
 * What became of each panel between one tree and another: placed, taken off,
 * or given other options, each option that changed said with what it is now.
 * Where the same panels stand with the same options, the one thing altered
 * is how they are arranged; and where the two trees show the same screen
 * (one names what the other leaves to the default), nothing is. `first` is
 * the site of a component that names none.
 */
export function treeChanged(before: LayoutNode, after: LayoutNode, first: string | undefined): Changed[] {
  if (same(treeTaken(before, first), treeTaken(after, first))) {
    return [];
  }
  const byIdentity = (tree: LayoutNode): Map<string, ComponentRef> => new Map(componentsOf(tree).map((found) => [identityOf({ ...found, site: found.site ?? first }), found]));
  const was = byIdentity(before);
  const is = byIdentity(after);
  const changed: Changed[] = [];
  for (const [id, found] of is) {
    const old = was.get(id);
    if (!old) {
      changed.push(panelNamed(found, first, 'placed on the screen'));
    } else if (!same(optionsTaken(old), optionsTaken(found))) {
      changed.push(panelNamed(found, first, fieldsSaid(optionsTaken(old), optionsTaken(found))));
    }
  }
  for (const [id, found] of was) {
    if (!is.has(id)) {
      changed.push(panelNamed(found, first, 'taken off the screen'));
    }
  }
  return changed.length > 0 ? changed : [{ said: 'the panels are arranged anew' }];
}

/**
 * What became of each robot and each camera of a bench between what was said
 * about it and what is said now, and of its links. `named` is what a change
 * calls a robot or a station camera by, given its key: the key itself where
 * the caller has no better name.
 */
export function benchChanged(before: BenchConfig, after: BenchConfig, named: (key: string) => string = (key) => key): Changed[] {
  const changed: Changed[] = [];
  for (const key of new Set([...Object.keys(before.things), ...Object.keys(after.things)])) {
    if (!same(before.things[key], after.things[key])) {
      changed.push({ robot: named(key), said: fieldsSaid(before.things[key] as Record<string, unknown> | undefined, after.things[key] as Record<string, unknown> | undefined) });
    }
  }
  for (const key of new Set([...Object.keys(before.cameras), ...Object.keys(after.cameras)])) {
    if (!same(before.cameras[key], after.cameras[key])) {
      changed.push({ camera: named(key), said: fieldsSaid(before.cameras[key] as Record<string, unknown> | undefined, after.cameras[key] as Record<string, unknown> | undefined) });
    }
  }
  if (!same(before.links, after.links)) {
    changed.push({ said: after.links.length === 0 ? 'no robot drives another now' : `the links are now ${after.links.map((link) => `${named(link.from)} to ${named(link.to)}`).join(', ')}` });
  }
  return changed;
}

/**
 * What became of a site's lanes, as the sentence beside their signals' ids:
 * `names` are the signals as their lanes show them ("Lamp shoulder"), in
 * the order of the ids, and `how` is what was done with them. Where there
 * are none, the sentence says what became of the lanes as a whole.
 */
export function lanesSaid(names: readonly string[], how: LanesHow): string {
  const these = listSaid(names);
  const one = names.length === 1;
  switch (how) {
    case 'pinned':
      return `${these} ${one ? 'is pinned as a lane' : 'are pinned as lanes'}`;
    case 'unpinned':
      return `${these} ${one ? 'is no longer a lane' : 'are no longer lanes'}`;
    case 'said':
      return names.length > 0 ? `the lanes are as said: ${these}` : 'no lane is pinned, as said';
    case 'automatic':
      // Left to the console before it has seen enough to choose: there are no lanes to name yet.
      return names.length > 0
        ? `the lanes are the console's choice again: ${these}, which moved the most`
        : "the lanes are the console's choice again: it pins the signals that move the most once it has seen enough of the station";
    default:
      return `the console pinned ${these}, which moved the most`;
  }
}

const poseOf = (place: Place): Pose => ({ at: [place.at.x, place.at.y, place.at.z], turn: frameTurn([place.up.x, place.up.y, place.up.z], [place.front.x, place.front.y, place.front.z]) });

/**
 * How long the robots of a bench take to glide to where they now stand, in
 * milliseconds: the longest of them, as the HUD glides each (`glideMs`). A
 * robot glides where it is shown and stays on what it was on; one put on
 * something else, or hidden, is there at once. The camera taking in the
 * bench after is not in it: how far it goes is known only once they stand.
 */
export function benchGlideMs(before: ResolvedBench, after: ResolvedBench): number {
  let longest = 0;
  for (const robot of after.robots) {
    const was = before.robots.find((one) => one.key === robot.key);
    if (!was || was.hidden || robot.hidden || was.place.on !== robot.place.on || was.place.link !== robot.place.link || same(was.place, robot.place)) {
      continue;
    }
    longest = Math.max(longest, glideMs(poseOf(was.place), poseOf(robot.place)));
  }
  return longest;
}

/** An orbit in a few words: where it holds still, or how many viewpoints it walks, how long between them and on each, and whether for good. */
export function orbitSaid(orbit: Orbit): string {
  const names = orbit.points.map((point) => point.name).filter((name): name is string => name !== undefined);
  const named = names.length === orbit.points.length && names.length > 0 ? ` (${names.join(', ')})` : '';
  if (orbit.points.length <= 1) {
    return `holds one viewpoint${named}`;
  }
  return `walks ${orbit.points.length} viewpoints${named}, ${orbit.travel} s between them and ${orbit.dwell} s on each, ${orbit.repeat === 'forever' ? 'for good' : 'once'}`;
}
