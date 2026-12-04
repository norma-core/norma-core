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
 * Nothing here knows the console: it compares arrangements, part by part,
 * and says in words what was put back and whose change that was. The model
 * takes them and puts them back (`ConsoleModel.restore`).
 */

import type { BenchConfig } from '../bench/document.ts';
import type { Kind } from '../layout/kinds.ts';
import type { LayoutNode } from '../layout/tree.ts';
import type { ViewCamera } from '../layout/views.ts';
import type { TimelineShown } from '../timeline/model.ts';
import { listSaid, makerSaid, type Changed, type Maker } from './changes.ts';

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

/** A part to put back, with the changes that altered it since it stood as it is put back to, and who made each. */
export interface PutBack {
  part: Part;
  /** The changes the log keeps that altered it, in their order. */
  altered: { change: number; by: Maker }[];
  /** There where changes the log no longer keeps altered it too: which of them, and whose they were, is not told. */
  unkept?: true;
}

/**
 * What became of going back to an arrangement: why it could not be, in
 * words; or the parts put back, and the sites that are not as they were
 * then and are left: attached since, or taken out since.
 */
export type Restored = { problem: string } | { putBack: PutBack[]; attachedSince: string[]; takenOutSince: string[] };

/**
 * Whether going back is refused for whose changes it would put back; null
 * where it is not, and it never is: a restore puts a person's changes back
 * as it does an agent's, and its receipt says whose each was. Whether it
 * should refuse over a person's instead is to be settled in a trial. This
 * is where it would: it is asked before anything is put back, with every
 * part to be put back and the changes that altered it, and what it returns
 * is the refusal, in words.
 */
export function restoreRefused(_putBack: readonly PutBack[]): string | null {
  return null;
}

/** How the arrangement gone back to is named: by the change it stood after, or as the console was found. */
export function stoodSaid(to: number): string {
  return to === 0 ? 'as found' : `as after change ${to}`;
}

/** The most changes named as having altered one part; where there are more, the first of them and the latest are, and the rest are counted. */
const MOST_NAMED = 6;

/** Whose change it was that a part is put back over: each change that altered it since, by its number and who made it. */
export function alteredSaid(putBack: Pick<PutBack, 'altered' | 'unkept'>): string {
  const each = putBack.altered.map((one) => `change ${one.change} (${makerSaid(one.by)})`);
  const kept = each.length > MOST_NAMED ? [...each.slice(0, MOST_NAMED - 2), `${each.length - (MOST_NAMED - 1)} more`, each.at(-1)!] : each;
  const named = [...(putBack.unkept ? ['changes no longer kept'] : []), ...kept];
  if (named.length === 0) {
    // What nobody is logged as having done: a window the console itself kept inside a recording as it grew.
    return 'altered since by no change the log tells of';
  }
  return `altered since by ${listSaid(named)}`;
}

/**
 * One part put back, as a change says it: the thing by the name a read
 * names it by, that it is back as it stood, and whose change that was.
 * `now` is the arrangement once it is put back, and `lanes` the signals a
 * site's lanes show then: where they are the console's choice again, they
 * are the ones it chose now. `named` is what a lane shows a signal by, given
 * its id: the sentence names the lanes so, beside their ids.
 */
export function putBackSaid(putBack: PutBack, to: number, now: Arrangement, lanes: readonly string[] = [], named: (id: string) => string = (id) => id): Changed {
  const { part } = putBack;
  const stood = stoodSaid(to);
  const whose = alteredSaid(putBack);
  const there = partIn(now, part) !== undefined;
  switch (part.part) {
    case 'tree':
      return { said: `the panels are back ${stood}; ${whose}` };
    case 'kind':
      return { kind: part.kind, said: there ? `back ${stood}; ${whose}` : `out of the library again, ${stood}; ${whose}` };
    case 'bench':
      return { site: part.site, said: `what is said of its bench is back ${stood}; ${whose}` };
    case 'camera':
      return { site: part.site, camera: part.camera, said: there ? `back ${stood}; ${whose}` : `taken out again, ${stood}; ${whose}` };
    case 'lanes': {
      const these = listSaid(lanes.map(named));
      if (partIn(now, part) === 'automatic') {
        // The console chooses anew: the signals that move the most now may not be the ones it chose then.
        return lanes.length > 0
          ? { site: part.site, lanes: [...lanes], said: `the console's choice again, ${stood}: ${these} now, which may not be what it chose then; ${whose}` }
          : { site: part.site, said: `the lanes are the console's choice again, ${stood}: it pins the signals that move the most once it has seen enough of the station; ${whose}` };
      }
      return lanes.length > 0 ? { site: part.site, lanes: [...lanes], said: `back ${stood}, showing ${these}; ${whose}` } : { site: part.site, said: `no lane is pinned, ${stood}; ${whose}` };
    }
    default:
      return { site: part.site, said: `its timeline is back ${stood}; ${whose}` };
  }
}

/** What a site attached since is told of besides: how it is put back too. */
const ATTACHED_SINCE_WAY = '; going back to a change made after it was attached puts it back too';

/**
 * The sites that are not as they were then, and are left: one attached
 * since is left as it is, and one taken out since is not attached again.
 * Each is said by its id. A site taken out and attached again is both, and
 * is said once.
 */
export function sitesLeftSaid(left: { attachedSince: readonly string[]; takenOutSince: readonly string[] }, to: number): string[] {
  const then = to === 0 ? 'the console was found' : `change ${to}`;
  return [
    ...left.takenOutSince.map((id) =>
      left.attachedSince.includes(id)
        ? `site ${JSON.stringify(id)} has been taken out and attached again since ${then}: it is left as it is`
        : `site ${JSON.stringify(id)} has been taken out since ${then}: it is not attached again`,
    ),
    // Said with the way to put it back as well: the console as found is from before a station attached from the form, and an agent's own beginning is the change its first answer named.
    ...left.attachedSince.filter((id) => !left.takenOutSince.includes(id)).map((id) => `site ${JSON.stringify(id)} was attached after ${then}: it is left as it is${ATTACHED_SINCE_WAY}`),
  ];
}
