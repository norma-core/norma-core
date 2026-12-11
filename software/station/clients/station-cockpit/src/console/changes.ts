/**
 * The changes made to what the console shows, numbered in the order they were
 * made. A change is anything that alters the console's own state: the tree of
 * station, a site's bench, its lanes, its timeline, a view's camera, the
 * library, the sites themselves, Motion being allowed, a servo moved. Whoever
 * made it is said with it (an agent over the link, a person at the screen, or
 * the station by what its connection did), and so is the moment the screen
 * will show it at rest.
 *
 * It is the one account of what happened that a person and an agent share:
 * an agent's answer is a change's receipt, a picture says which change it
 * shows, and an agent that looks away reads what it missed by number. What
 * is not a change is not here: a read, or the station's frames arriving.
 *
 * One thing is here that altered nothing: a change an agent asked for ahead
 * of time, held until its moment, that could not be made when it came
 * (`unmade`). Nobody waits for its answer by then, so the log is where what
 * became of it is told.
 *
 * Nothing here knows what a change is of: whoever makes one says it, where
 * it is made (the model's own mutators), so that a change is logged whoever
 * asked for it.
 */

import { clockOf } from '../../shared/console-stamp.ts';

/** Who made a change: an agent over the link, a person at the screen, or the station by what its connection did. */
export type Maker = 'agent' | 'person' | 'station';

/**
 * One thing a change altered, named in the words a read names it by, and one
 * plain sentence of what became of it. Only the fields that name the thing
 * are there: a robot by its label where no other of its site has the same
 * and by its key where one has, a station camera likewise, a view and its
 * camera by name, a Wi-Fi lamp by its address, a panel as the tree's line
 * drawing has it (its kind and key), the lanes by their signals' ids (the sentence names them as the
 * lanes show them), a kind of the library by its name.
 */
export interface Changed {
  site?: string;
  robot?: string;
  view?: string;
  camera?: string;
  /** A Wi-Fi lamp of the site's station, by its address. */
  lamp?: string;
  panel?: string;
  lanes?: string[];
  kind?: string;
  said: string;
}

export interface Change {
  /** Its number: 1 for the first change made, and one more for each after. 0 is the console as found when it started. */
  change: number;
  by: Maker;
  /** When it was made, on the console's clock. */
  atMs: number;
  /**
   * When the screen will show it at rest, on the console's clock: `atMs`
   * where nothing glides, later by the glides whose length is known as the
   * change is made. For a camera set walking it is the moment the camera
   * reaches its first point, whatever the walk does after.
   */
  doneAtMs: number;
  /** Each thing the change altered, asked for or not. */
  changed: Changed[];
  /**
   * The moment it was asked for, on the console's clock, where a call asked
   * for it ahead of time and it was held until then: `atMs` less this is how
   * late it was made, which is how near the beat it landed.
   */
  forMs?: number;
  /**
   * What became of a change held for a moment that `changed` does not say:
   * why it could not be made when its moment came, and `changed` is then
   * empty, the entry having altered nothing; or what of it could not be done,
   * beside what it altered. Nobody was waiting for the answer by then, so it
   * is told here.
   */
  problem?: string;
}

/** How many changes are kept: the latest, and no more. */
export const CHANGES_KEPT = 500;

/**
 * How soon one change of a run follows another to take its place, in
 * milliseconds. A drag on a timeline is a change at every move of the
 * pointer: kept one by one, a few seconds of it would be all the log held.
 */
export const RUN_MS = 1000;

/** How a change was made, where it is not as the log would take it. */
export interface How {
  /** Who made it, where it is not whoever the log is gathering for: the station, for what its connection did. */
  by?: Maker;
  /** When it was made, where that was not now: a servo's move is logged once it has ended. */
  atMs?: number;
  /** When the screen shows it at rest, where that is known as a moment. */
  doneAtMs?: number;
  /** How long what it set gliding takes, in milliseconds, where that is known as a length. */
  glideMs?: number;
  /**
   * The run it belongs to, by a name: a continuous gesture on one thing. A
   * change of a run that follows another of the same run by the same maker
   * within `RUN_MS`, with no other change between, takes its place: the one
   * before is no longer kept, and the numbers go on counting. A change asked
   * for a moment ahead (`forMs`) is the one kind whose place is never taken:
   * its entry is where what became of it is read, by whoever asked.
   */
  run?: string;
}

/** The changes after one, as `since` gives them. */
export interface ChangesSince {
  /** The changes kept that were made after the one asked from, in order. */
  changes: Change[];
  /** The numbers of the changes after the one asked from that are no longer kept, from and to; null where every one of them is there. */
  dropped: { from: number; to: number } | null;
}

/** The changes being gathered into one, while `together` runs. */
interface Gathering {
  by: Maker;
  atMs: number | null;
  doneAtMs: number;
  entries: { changed: Changed; run: string | undefined }[];
}

export class ChangeLog {
  private kept: Change[] = [];
  private count = 0;
  /** The number of the newest change dropped for there being more than are kept; 0 while none has been. */
  private droppedThrough = 0;
  /** The run the latest change belongs to, where it belongs to one. */
  private latestRun: string | null = null;
  private gathering: Gathering | null = null;
  private asFoundDepth = 0;

  /** `clock` is the console's clock, in milliseconds since the epoch: the renderer's own, unless a test answers. */
  constructor(private readonly clock: () => number = Date.now) {}

  /**
   * Told of each change once it is logged, with the numbers of the changes
   * no longer kept for it: the one of its run it took the place of
   * (`replaced`), and the oldest where there are more than are kept
   * (`dropped`). Set by whoever keeps something by change: the model, the
   * arrangement as it stood after each.
   */
  onMade: ((change: Change, gone: { replaced: number | null; dropped: readonly number[] }) => void) | null = null;

  /**
   * Told once the console has been put as it is found (`asFound`): what that
   * altered is no change, and is how the console stood at the latest change
   * there is, which is 0 as it starts.
   */
  onFound: (() => void) | null = null;

  /** The number of the latest change; 0 where none has been made. */
  get latest(): number {
    return this.count;
  }

  /** The console's clock now. */
  now(): number {
    return this.clock();
  }

  /** A change by its number; null for 0, for one not made yet, and for one no longer kept. */
  get(change: number): Change | null {
    return this.kept.find((kept) => kept.change === change) ?? null;
  }

  /**
   * Notes a change: what it altered, and how where that is not plain. Made
   * by a person unless `how` says who, or the log is gathering for someone
   * (`together`), whose change it then becomes a part of. Returns the change
   * as logged; null where it was gathered into one not yet made, where
   * nothing was altered, and where the console is being found (`asFound`).
   */
  record(changed: Changed | readonly Changed[], how: How = {}): Change | null {
    const list = Array.isArray(changed) ? (changed as readonly Changed[]) : [changed as Changed];
    if (list.length === 0 || this.asFoundDepth > 0) {
      return null;
    }
    const atMs = how.atMs ?? this.clock();
    const doneAtMs = Math.max(atMs, how.doneAtMs ?? atMs + Math.max(0, how.glideMs ?? 0));
    const gathering = this.gathering;
    if (gathering) {
      if (how.run !== undefined) {
        // The same thing said again in the one change: what it came to is what is kept.
        gathering.entries = gathering.entries.filter((entry) => entry.run !== how.run);
      }
      gathering.entries.push(...list.map((entry) => ({ changed: entry, run: how.run })));
      gathering.atMs = Math.min(gathering.atMs ?? atMs, atMs);
      gathering.doneAtMs = Math.max(gathering.doneAtMs, doneAtMs);
      return null;
    }
    return this.write(how.by ?? 'person', atMs, doneAtMs, [...list], how.run);
  }

  /**
   * Says of a change just made that a call asked for it ahead of time, and
   * it was held until its moment: the moment asked for, and what of the call
   * could not be done where there was any. Nothing where the change is no
   * longer kept.
   */
  heldFor(change: number, forMs: number, problem?: string): void {
    const kept = this.get(change);
    if (kept) {
      kept.forMs = forMs;
      if (problem !== undefined) {
        kept.problem = problem;
      }
    }
  }

  /**
   * Notes a change that was held for a moment and could not be made when it
   * came, with why: an entry of its own, numbered as a change is, that
   * altered nothing. It is there so that a held change never vanishes: what
   * became of each is read off the log. Whoever keeps something by change
   * is told of it as of any change, and finds everything as it stood before.
   */
  unmade(problem: string, how: { by?: Maker; forMs?: number } = {}): Change {
    const atMs = this.clock();
    return this.write(how.by ?? 'person', atMs, atMs, [], undefined, { ...(how.forMs === undefined ? {} : { forMs: how.forMs }), problem });
  }

  /**
   * Runs `work` and makes one change of everything it alters, by `by`: what
   * a call set off besides what it asked for is a part of the same change.
   * Only what `work` alters before it returns is gathered; what it leaves to
   * happen later is whoever's it is then. Inside another `together` it joins
   * that one, whose maker stands. Returns what `work` returned and the change
   * made; null where nothing was altered, or the change is the outer one's.
   */
  together<T>(work: () => T, by: Maker = 'person'): { made: T; change: Change | null } {
    if (this.gathering) {
      return { made: work(), change: null };
    }
    const gathering: Gathering = { by, atMs: null, doneAtMs: 0, entries: [] };
    this.gathering = gathering;
    let change: Change | null = null;
    let made: T;
    try {
      made = work();
    } finally {
      this.gathering = null;
      if (gathering.entries.length > 0) {
        const runs = [...new Set(gathering.entries.map((entry) => entry.run))];
        // A run of gathered changes is one only where everything gathered belongs to a run.
        const run = runs.includes(undefined) ? undefined : runs.sort().join('|');
        change = this.write(gathering.by, gathering.atMs!, gathering.doneAtMs, gathering.entries.map((entry) => entry.changed), run);
      }
    }
    return { made, change };
  }

  /**
   * Runs `work` and, where it altered something, adds to it what `after`
   * says followed from it that no mutator notes: a panel the screen shows
   * less in now. `after` is asked once `work` is done, and only where it
   * altered something. Gathered as `saidAs` is.
   */
  followedBy<T>(work: () => T, after: () => readonly Changed[]): T {
    const gathering = this.gathering;
    if (!gathering) {
      return this.together(() => this.followedBy(work, after)).made;
    }
    const before = gathering.entries.length;
    const made = work();
    if (gathering.entries.length > before) {
      gathering.entries = [...gathering.entries, ...after().map((changed) => ({ changed, run: undefined }))];
    }
    return made;
  }

  /**
   * Runs `work` and has what it altered said as `say` says it, where the
   * mutators it calls would each say their own: a thing put back as it
   * stood is said once, as that, whatever its mutator told of on the way.
   * When it was made and when the screen shows it at rest stay as the
   * mutators noted them. `say` is asked once `work` is done, and only where
   * it altered something: where it altered nothing, nothing is said. It is
   * gathered with whatever it is inside of (`together`), and is a change of
   * its own, a person's, where it is inside nothing.
   */
  saidAs<T>(work: () => T, say: () => Changed | readonly Changed[]): T {
    const gathering = this.gathering;
    if (!gathering) {
      return this.together(() => this.saidAs(work, say)).made;
    }
    const before = new Set(gathering.entries);
    const made = work();
    if (gathering.entries.some((entry) => !before.has(entry))) {
      const said = say();
      const list = Array.isArray(said) ? (said as readonly Changed[]) : [said as Changed];
      gathering.entries = [...gathering.entries.filter((entry) => before.has(entry)), ...list.map((changed) => ({ changed, run: undefined }))];
    }
    return made;
  }

  /**
   * Runs `work` with nothing it alters logged: the console being put as it
   * is found when it starts (the stations it opens on, a tree given with its
   * address), which is change 0.
   */
  asFound<T>(work: () => T): T {
    this.asFoundDepth += 1;
    try {
      return work();
    } finally {
      this.asFoundDepth -= 1;
      if (this.asFoundDepth === 0) {
        this.onFound?.();
      }
    }
  }

  /**
   * The changes made after one, by its number: every change kept, from 0.
   * Where some of them are no longer kept, their numbers are said. A change
   * a later one of its run took the place of is not counted as dropped: the
   * later one says what the run came to.
   */
  since(change = 0): ChangesSince {
    const from = Math.max(0, Math.floor(change));
    return {
      changes: this.kept.filter((kept) => kept.change > from),
      dropped: from < this.droppedThrough ? { from: from + 1, to: this.droppedThrough } : null,
    };
  }

  private write(by: Maker, atMs: number, doneAtMs: number, changed: Changed[], run: string | undefined, held: Pick<Change, 'forMs' | 'problem'> = {}): Change {
    const before = this.kept[this.kept.length - 1];
    const gone: { replaced: number | null; dropped: number[] } = { replaced: null, dropped: [] };
    // A change that was asked for a moment keeps its entry whatever follows: two seeks asked for half a second apart are two beats, and each is looked for in the log.
    if (run !== undefined && before && before.change === this.count && this.latestRun === run && before.by === by && before.forMs === undefined && atMs - before.atMs <= RUN_MS) {
      gone.replaced = this.kept.pop()!.change;
    }
    this.count += 1;
    const change: Change = { change: this.count, by, atMs, doneAtMs: Math.max(atMs, doneAtMs), changed, ...held };
    this.kept.push(change);
    this.latestRun = run ?? null;
    while (this.kept.length > CHANGES_KEPT) {
      this.droppedThrough = this.kept.shift()!.change;
      gone.dropped.push(this.droppedThrough);
    }
    this.onMade?.(change, gone);
    return change;
  }
}

// A moment as a person reads it off the wall is said the same way under a picture, in the main process.
export { clockOf };

const MAKERS: Record<Maker, string> = { agent: 'the agent', person: 'a person', station: 'the station' };

/** Who made a change, as a few words. */
export const makerSaid = (by: Maker): string => MAKERS[by];

/** A few things in a row, as a sentence names them: "a", "a and b", "a, b and c". */
export function listSaid(names: readonly string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** One thing a change altered, as a few words: where it is, what it is, and what became of it. */
export function thingSaid(changed: Changed): string {
  const named = [
    changed.site,
    changed.robot === undefined ? undefined : `robot ${changed.robot}`,
    changed.view === undefined ? undefined : `view ${changed.view}`,
    changed.camera === undefined ? undefined : `camera ${changed.camera}`,
    changed.lamp === undefined ? undefined : `lamp ${changed.lamp}`,
    // A bench's panel is its view, which is said already.
    changed.panel === undefined || changed.view !== undefined ? undefined : `panel ${changed.panel}`,
    changed.lanes === undefined ? undefined : changed.lanes.length === 1 ? `lane ${changed.lanes[0]}` : `lanes ${changed.lanes.join(', ')}`,
    changed.kind === undefined ? undefined : `kind ${changed.kind}`,
  ].filter((part): part is string => part !== undefined);
  return named.length === 0 ? changed.said : `${named.join(', ')}: ${changed.said}`;
}

/** What a change altered, as a few words: each thing in turn; that it altered nothing where it did not; and what of it could not be done. */
function whatSaid(change: Change): string {
  const things = change.changed.length > 0 ? change.changed.map(thingSaid).join('; ') : 'nothing was altered';
  return change.problem === undefined ? things : `${things}: ${change.problem}`;
}

/** How long after the moment asked for something came, as a few words: to the millisecond under a second, since a beat is judged by that. */
export function lateSaid(ms: number): string {
  const late = Math.round(ms);
  return late < 1 ? 'on the moment' : late < 1000 ? `${late} ms late` : `${(late / 1000).toFixed(1)} s late`;
}

/** The moment a held change was asked for and how late it was made, as a few words; nothing for a change nobody asked for ahead of time. */
function askedSaid(change: Change): string[] {
  return change.forMs === undefined ? [] : [`asked for ${clockOf(change.forMs)}, ${lateSaid(change.atMs - change.forMs)}`];
}

/** What a change altered, as a sentence or two: each thing in turn, and when the screen shows it at rest where that is later than it was made. */
export function changeSaid(change: Change): string {
  const rest = change.doneAtMs > change.atMs ? ` The screen shows it at rest at ${clockOf(change.doneAtMs)}.` : '';
  return `${whatSaid(change)}.${rest}`;
}

/**
 * A change as one line of a list: its number, when and by whom, and what it
 * altered; for one asked for ahead of time, the moment asked for and how
 * late it was made, and for one that could not be made then, why.
 */
export function changeLine(change: Change): string {
  const after = [...(change.doneAtMs > change.atMs ? [`at rest at ${clockOf(change.doneAtMs)}`] : []), ...askedSaid(change)];
  return `${change.change}. ${clockOf(change.atMs)}, ${MAKERS[change.by]}: ${whatSaid(change)}${after.length > 0 ? ` (${after.join('; ')})` : ''}`;
}
