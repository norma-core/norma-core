/**
 * What a change altered, said thing by thing for the log of changes
 * (`changes.ts`): the panels a tree placed, took off, moved or gave another
 * share, what was said anew of a bench's robots and cameras, the orbit a
 * view's camera walks; and how long what it set gliding takes, where that is
 * known as the change is made.
 * Nothing here holds state: each reads what was before and what is after.
 */
import type { BenchConfig, ResolvedBench } from '../bench/document.ts';
import { gapOf, identityOf, isComponent, panelName, weightOf, type ComponentRef, type LayoutNode, type Leaf, type Share, type Split } from '../layout/tree.ts';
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
    panel: panelName(found),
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

/** A node's share as the screen takes it: its weight, one where none is said, and its least size where it has one. */
function shareTaken(node: LayoutNode): Share {
  const least = node.min !== undefined && Number.isFinite(node.min) && node.min > 0 ? node.min : undefined;
  return { weight: weightOf(node), ...(least === undefined ? {} : { min: least }) };
}

/**
 * A tree as the screen takes it: every panel in its site, with its options as
 * taken, each share and gap as the screen reads it, and no share where it
 * divides nothing (the whole screen's, or a node alone in its split). Two
 * trees that are the same so show the same screen.
 */
function treeTaken(node: LayoutNode, first: string | undefined, beside = false): LayoutNode {
  const share = beside ? shareTaken(node) : {};
  if (isComponent(node)) {
    const { kind, key, site = first } = node.component;
    // Said in one order, so that two that say the same are the same written out.
    return { component: { kind, ...(key === undefined ? {} : { key }), ...(site === undefined ? {} : { site }), options: optionsTaken(node.component) }, ...share };
  }
  const several = node.children.length > 1;
  return { axis: node.axis, children: node.children.map((child) => treeTaken(child, first, several)), ...(several ? { gap: gapOf(node) } : {}), ...share };
}

/** Each panel of a taken tree by its identity, in reading order. */
function leavesOf(node: LayoutNode, into = new Map<string, Leaf>()): Map<string, Leaf> {
  if (isComponent(node)) {
    into.set(identityOf(node.component), node);
  } else {
    node.children.forEach((child) => leavesOf(child, into));
  }
  return into;
}

/**
 * How panels stand among each other, and nothing of how much room each has:
 * a panel by its identity, or a row or a column of such. A split of one
 * thing is that thing, and a split inside one of its own way is part of it,
 * since both show the panels in the same order the same way.
 */
type Shape = string | { axis: Split['axis']; parts: Shape[] };

/** The shape of a taken tree with only the panels kept in it; nothing where none is kept. */
function shapeOf(node: LayoutNode, kept: ReadonlySet<string>): Shape | null {
  if (isComponent(node)) {
    const id = identityOf(node.component);
    return kept.has(id) ? id : null;
  }
  const parts = node.children
    .map((child) => shapeOf(child, kept))
    .filter((part): part is Shape => part !== null)
    .flatMap((part) => (typeof part !== 'string' && part.axis === node.axis ? part.parts : [part]));
  return parts.length === 0 ? null : parts.length === 1 ? parts[0]! : { axis: node.axis, parts };
}

/** Every panel of a shape, in reading order. */
const panelsOf = (shape: Shape): string[] => (typeof shape === 'string' ? [shape] : shape.parts.flatMap(panelsOf));

/** Where a panel stands in a shape: the row or column it is in, and which of its parts it is; nothing where it is the whole screen or not there. */
function standing(shape: Shape | null, id: string): { axis: Split['axis']; parts: Shape[]; index: number } | null {
  if (shape === null || typeof shape === 'string') {
    return null;
  }
  const index = shape.parts.indexOf(id);
  if (index >= 0) {
    return { axis: shape.axis, parts: shape.parts, index };
  }
  for (const part of shape.parts) {
    const found = standing(part, id);
    if (found) {
      return found;
    }
  }
  return null;
}

/** Every way of choosing `size` of `ids`, in their order. */
function* choices(ids: readonly string[], size: number, from = 0): Generator<string[]> {
  if (size === 0) {
    yield [];
    return;
  }
  for (let at = from; at <= ids.length - size; at++) {
    for (const rest of choices(ids, size - 1, at + 1)) {
      yield [ids[at]!, ...rest];
    }
  }
}

/** The most sets of panels tried, taken out of both trees, to find which moved: enough for five moves among fourteen panels. */
const MOST_TRIED = 4096;

/**
 * The panels on both screens that now stand elsewhere among the others. They
 * are the fewest that, taken out of both trees, leave the rest standing alike;
 * where several sets that small would, every panel of them moved (two that
 * swapped places both did). A panel that stands elsewhere only because
 * another was placed or taken off did not move. Where finding the fewest
 * would take too long, a panel moved whose neighbours or way changed.
 */
function movedOf(before: LayoutNode, after: LayoutNode, common: readonly string[]): Set<string> {
  const alike = (out: ReadonlySet<string>): boolean => {
    const kept = new Set(common.filter((id) => !out.has(id)));
    return same(shapeOf(before, kept), shapeOf(after, kept));
  };
  if (alike(new Set())) {
    return new Set();
  }
  let tried = 0;
  for (let size = 1; size < common.length; size++) {
    const moved = new Set<string>();
    for (const out of choices(common, size)) {
      if (++tried > MOST_TRIED) {
        return new Set(common.filter((id) => !same(besideOf(shapeOf(before, new Set(common)), id), besideOf(shapeOf(after, new Set(common)), id))));
      }
      if (alike(new Set(out))) {
        out.forEach((id) => moved.add(id));
      }
    }
    if (moved.size > 0) {
      return moved;
    }
  }
  return new Set(common);
}

/** What a panel stands beside in a shape, and which way: the part before it and the part after it in its row or column. */
function besideOf(shape: Shape | null, id: string): { axis: Split['axis']; before?: Shape; after?: Shape } | null {
  const at = standing(shape, id);
  return at === null ? null : { axis: at.axis, before: at.parts[at.index - 1], after: at.parts[at.index + 1] };
}

/** The site whose part of the screen a panel stands in: the one site of every other panel in its row or column, where they have one. */
function partOf(shape: Shape | null, id: string, siteOf: (id: string) => string | undefined): string | undefined {
  const at = standing(shape, id);
  const sites = new Set(at?.parts.filter((_, index) => index !== at.index).flatMap(panelsOf).map(siteOf));
  return sites.size === 1 ? [...sites][0] : undefined;
}

/**
 * Where a panel moved to, in words: what it now stands right or left of in a
 * row, below or above in a column, each named as a receipt names a panel (a
 * bench by its view), with its site where that is another's; and the site
 * whose part of the screen it is now in, where that is another site's and it
 * was not in it before.
 */
function movedSaid(before: Shape | null, after: Shape | null, id: string, found: ReadonlyMap<string, ComponentRef>): string {
  const siteOf = (one: string): string | undefined => found.get(one)?.site;
  const own = siteOf(id);
  const named = (one: string): string => {
    const panel = found.get(one)!;
    const site = panel.site !== undefined && panel.site !== own ? `${panel.site}'s ` : '';
    return `${site}${panel.kind === 'bench' ? `view ${panel.key ?? DEFAULT_VIEW}` : `panel ${panelName(panel)}`}`;
  };
  const shapeNamed = (shape: Shape): string => {
    if (typeof shape === 'string') {
      return named(shape);
    }
    const names = panelsOf(shape).map(named);
    return `the ${shape.axis} of ${listSaid(names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names)}`;
  };
  const beside = besideOf(after, id);
  if (beside === null) {
    return 'moved to fill the screen';
  }
  const [ahead, behind] = beside.axis === 'row' ? ['right of', 'left of'] : ['below', 'above'];
  const where = [
    ...(beside.before === undefined ? [] : [`${ahead} ${shapeNamed(beside.before)}`]),
    ...(beside.after === undefined ? [] : [`${behind} ${shapeNamed(beside.after)}`]),
  ];
  const part = partOf(after, id, siteOf);
  const into = part !== undefined && part !== own && part !== partOf(before, id, siteOf) ? ` in ${part}'s part of the screen` : '';
  return `moved ${where.join(' and ')}${into}`;
}

/** What became of a panel's share, in words: its weight and its least size, each with what it was; nothing where it divides nothing on either screen. */
function shareSaid(before: Leaf, after: Leaf): string[] {
  if (before.weight === undefined || after.weight === undefined) {
    return [];
  }
  const least = (min: number | undefined): string => (min === undefined ? 'none' : `${min} px`);
  return [
    ...(before.weight === after.weight ? [] : [`its share is now ${after.weight} (was ${before.weight})`]),
    ...(before.min === after.min ? [] : [`its least size is now ${least(after.min)} (was ${least(before.min)})`]),
  ];
}

/**
 * What became of each panel between one tree and another, one entry a panel:
 * placed, taken off; or, for one on both screens, each option that changed
 * with what it is now, where it moved among the others, and its share and
 * least size where they changed. Where the two trees show the same screen
 * (one names what the other leaves to the default), nothing changed; where
 * only the rows and columns were given other room, the panels are said to
 * be arranged anew. `first` is the site of a component that names none.
 */
export function treeChanged(before: LayoutNode, after: LayoutNode, first: string | undefined): Changed[] {
  const was = treeTaken(before, first);
  const is = treeTaken(after, first);
  if (same(was, is)) {
    return [];
  }
  const leavesWas = leavesOf(was);
  const leavesIs = leavesOf(is);
  const common = [...leavesIs.keys()].filter((id) => leavesWas.has(id));
  const moved = movedOf(was, is, common);
  const found = new Map([...leavesWas, ...leavesIs].map(([id, leaf]) => [id, leaf.component]));
  const shapeWas = shapeOf(was, new Set(leavesWas.keys()));
  const shapeIs = shapeOf(is, new Set(leavesIs.keys()));
  const changed: Changed[] = [];
  for (const [id, leaf] of leavesIs) {
    const old = leavesWas.get(id);
    if (!old) {
      changed.push(panelNamed(leaf.component, first, 'placed on the screen'));
      continue;
    }
    const said = [
      ...(same(old.component.options, leaf.component.options) ? [] : [fieldsSaid(old.component.options, leaf.component.options)]),
      ...(moved.has(id) ? [movedSaid(shapeWas, shapeIs, id, found)] : []),
      ...shareSaid(old, leaf),
    ];
    if (said.length > 0) {
      changed.push(panelNamed(leaf.component, first, said.join(', ')));
    }
  }
  for (const [id, leaf] of leavesWas) {
    if (!leavesIs.has(id)) {
      changed.push(panelNamed(leaf.component, first, 'taken off the screen'));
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
