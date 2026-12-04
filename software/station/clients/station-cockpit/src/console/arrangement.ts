/**
 * The arrangement of the screen, as data: everything of what the console
 * shows that a person or an agent arranges, and so everything that can be
 * put back as it stood. The tree of station as it was said, the kinds of the
 * library defined on the way, and for each site what was said of its bench,
 * its view cameras, its lanes and what its timeline shows.
 *
 * Not in it, and never put back: which sites are attached, whether Motion
 * is allowed, where any servo is, and the size of the window. Those are not
 * how the screen is arranged: they are what there is to arrange, what a
 * person has allowed, and the world.
 *
 * Every value here is one the console replaces whole when it changes and
 * never alters in place: a tree, a kind, a bench's configuration, a view
 * camera, the map of a site's cameras. So an arrangement keeps them by
 * reference, and keeping the arrangement after each of the changes the log
 * keeps costs little more than the references. The lanes and the timeline
 * are copied as they are read: a few ids and a few numbers, out of state
 * that is the screen's.
 *
 * Nothing here knows the console: it compares arrangements, part by part.
 * The model takes them and puts them back (`ConsoleModel`).
 */

import type { BenchConfig } from '../bench/document.ts';
import type { Kind } from '../layout/kinds.ts';
import type { LayoutNode } from '../layout/tree.ts';
import type { ViewCamera } from '../layout/views.ts';
import type { TimelineShown } from '../timeline/model.ts';

/** One site's part of an arrangement. */
export interface SiteArrangement {
  /**
   * Which attaching of a station the site is, counted by the console: a site
   * taken out and attached again goes by the same id and is another site,
   * with a session, cameras, lanes and a timeline of its own.
   */
  attach: number;
  /** What was said of its bench. */
  bench: BenchConfig;
  /** Its view cameras, by name. */
  cameras: ReadonlyMap<string, ViewCamera>;
  /** Its lanes: the console's own choice, or the signals said, in their order. */
  lanes: 'automatic' | readonly string[];
  /** What its timeline shows: following its station live, or its window and its cursor. */
  timeline: TimelineShown;
}

export interface Arrangement {
  /** The tree of station as it was said; null where it is left to the default made from what is connected. */
  tree: LayoutNode | null;
  /** The kinds of the library defined on the way. */
  kinds: readonly Kind[];
  /** Each site's part, by the site's id. */
  sites: ReadonlyMap<string, SiteArrangement>;
}

/**
 * One part of an arrangement: a thing that is put back whole, and of which
 * it can be said who altered it. The tree; a kind, by its name; and of a
 * site its bench, a view camera by its name, its lanes and its timeline.
 */
export type Part =
  | { part: 'tree' }
  | { part: 'kind'; kind: string }
  | { part: 'bench'; site: string }
  | { part: 'camera'; site: string; camera: string }
  | { part: 'lanes'; site: string }
  | { part: 'timeline'; site: string };

/** What an arrangement has for a part; undefined where it has none: a kind not defined, a camera not made, a site not in it. */
export function partIn(arrangement: Arrangement, part: Part): unknown {
  switch (part.part) {
    case 'tree':
      return arrangement.tree;
    case 'kind':
      return arrangement.kinds.find((kind) => kind.name === part.kind);
    case 'bench':
      return arrangement.sites.get(part.site)?.bench;
    case 'camera':
      return arrangement.sites.get(part.site)?.cameras.get(part.camera);
    case 'lanes':
      return arrangement.sites.get(part.site)?.lanes;
    default:
      return arrangement.sites.get(part.site)?.timeline;
  }
}

/** Whether two values of a part are the same: the one value kept, or two that say the same written out. */
function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The sites of two arrangements, told apart: those both have, as the same
 * attaching of a station; those only the later has, attached since; and
 * those only the earlier has, taken out since. A site taken out and
 * attached again is both of the last two: what was there then is gone, and
 * what is there now was not there then.
 */
export function sitesBetween(now: Arrangement, then: Arrangement): { both: string[]; attachedSince: string[]; takenOutSince: string[] } {
  const both = [...then.sites.keys()].filter((id) => now.sites.get(id)?.attach === then.sites.get(id)!.attach);
  return {
    both,
    attachedSince: [...now.sites.keys()].filter((id) => !both.includes(id)),
    takenOutSince: [...then.sites.keys()].filter((id) => !both.includes(id)),
  };
}

/** Every part either of two arrangements has, of the sites both have: the tree, each kind and each camera either names, each site's bench, lanes and timeline. */
function partsBetween(now: Arrangement, then: Arrangement): Part[] {
  const parts: Part[] = [{ part: 'tree' }];
  for (const kind of new Set([...then.kinds, ...now.kinds].map((defined) => defined.name))) {
    parts.push({ part: 'kind', kind });
  }
  for (const site of sitesBetween(now, then).both) {
    parts.push({ part: 'bench', site });
    for (const camera of new Set([...then.sites.get(site)!.cameras.keys(), ...now.sites.get(site)!.cameras.keys()])) {
      parts.push({ part: 'camera', site, camera });
    }
    parts.push({ part: 'lanes', site }, { part: 'timeline', site });
  }
  return parts;
}

/** The parts in which one arrangement is not as another: what putting the other back has to put back. Sites only one of them has are not compared. */
export function differing(now: Arrangement, then: Arrangement): Part[] {
  return partsBetween(now, then).filter((part) => !same(partIn(now, part), partIn(then, part)));
}

/** An arrangement kept, with the number of the change it stood after. */
export interface Stood {
  change: number;
  arrangement: Arrangement;
}

/**
 * The changes that altered a part, by their numbers: `stood` is the
 * arrangements kept, in the order of their changes, the first being the one
 * to go back to. Each is compared with the one before it: a change after
 * which the part is not as it was before is one that altered it, whatever
 * the change said of itself.
 */
export function alteredSince(part: Part, stood: readonly Stood[]): number[] {
  return stood.slice(1).filter((after, index) => !same(partIn(after.arrangement, part), partIn(stood[index]!.arrangement, part))).map((after) => after.change);
}
