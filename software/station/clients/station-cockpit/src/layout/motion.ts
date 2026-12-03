/**
 * How the screen goes from one arrangement of the tree of station to another.
 * Nothing jumps: every component travels from the rectangle it had to the one
 * it is going to, over a time set by how far that is, and one that was not
 * there before grows into its place from its middle. Whoever looks at the
 * screen sees the tree change and sees what became of every part of it.
 *
 * Nothing here knows what a component draws: it says where each rectangle is
 * at each moment, and the scene is built from that as from any other.
 */

import type { Rect } from '../hud/scene.ts';
import { identityOf, type Placed } from './tree.ts';

/** A component's identity in an arrangement: its site, its kind and, where it has one, its key (`identityOf`). */
export const idOf = identityOf;

/** The share of its size a component has as it begins to grow into its place. */
const START = 0.4;
/** How long a change takes, by the farthest any component travels: a short way in a third of a second, a long way in three quarters. */
const MS = { base: 320, perPixel: 0.3, most: 750 };

/** Quick at first and settling at the end: a change that comes while one is under way keeps the screen moving. */
const ease = (along: number): number => 1 - Math.pow(1 - along, 3);

const between = (from: number, to: number, along: number): number => from + (to - from) * along;

const lerp = (from: Rect, to: Rect, along: number): Rect => ({
  x: between(from.x, to.x, along),
  y: between(from.y, to.y, along),
  w: between(from.w, to.w, along),
  h: between(from.h, to.h, along),
});

/** A rectangle shrunk to a share of its size about its middle. */
function shrunk(rect: Rect, share: number): Rect {
  return { x: rect.x + (rect.w * (1 - share)) / 2, y: rect.y + (rect.h * (1 - share)) / 2, w: rect.w * share, h: rect.h * share };
}

function byId(placed: readonly Placed[]): Map<string, Placed> {
  return new Map(placed.map((at) => [idOf(at.component), at]));
}

/** How far a component travels from one rectangle to another: how far its corner goes, and how much its size changes. */
const travelled = (from: Rect, to: Rect): number => Math.hypot(to.x - from.x, to.y - from.y) + Math.abs(to.w - from.w) + Math.abs(to.h - from.h);

/** How long a change takes by the farthest any component travels, in milliseconds: none where nothing does. */
const msFor = (farthest: number): number => (farthest > 0.5 ? Math.min(MS.most, MS.base + farthest * MS.perPixel) : 0);

/**
 * How long the screen takes to go from the arrangement it shows to another,
 * in milliseconds, as `Assembly.turn` makes it: said before the change is
 * drawn, for whoever tells when the screen will be at rest.
 */
export function turnMs(shown: readonly Placed[], target: readonly Placed[]): number {
  const from = new Map(shown.map((at) => [idOf(at.component), at.rect]));
  let farthest = 0;
  for (const at of target) {
    farthest = Math.max(farthest, travelled(from.get(idOf(at.component)) ?? shrunk(at.rect, START), at.rect));
  }
  return msFor(farthest);
}

/** Whether two arrangements are the same, component by component and edge by edge. */
export function sameArrangement(a: readonly Placed[], b: readonly Placed[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const other = byId(b);
  return a.every((at) => {
    const there = other.get(idOf(at.component));
    return there !== undefined && there.rect.x === at.rect.x && there.rect.y === at.rect.y && there.rect.w === at.rect.w && there.rect.h === at.rect.h;
  });
}

export class Assembly {
  /** Where each component was when the change began. */
  private leaving = new Map<string, Rect>();
  /** Where each component is going: the arrangement the tree settles in. */
  private going = new Map<string, Placed>();
  private began = 0;
  private over = 0;

  /** From an arrangement shown at once, as when nothing was shown before. */
  constructor(first: readonly Placed[] = []) {
    this.going = byId(first);
  }

  /** The arrangement the tree settles in. */
  get settled(): Placed[] {
    return [...this.going.values()];
  }

  /** Whether the screen is still going there. */
  moving(now: number): boolean {
    return now - this.began < this.over;
  }

  /** Shows an arrangement at once: the window changed size, and it must follow the window edge for edge. */
  jump(target: readonly Placed[]): void {
    this.going = byId(target);
    this.leaving.clear();
    this.over = 0;
  }

  /**
   * The same arrangement, with a component that says something else now: an
   * orbit given to the bench, say. What each component is changes from now;
   * where each is, and where it is going, are as they were.
   */
  restate(target: readonly Placed[]): void {
    const said = byId(target);
    this.going = new Map([...this.going.keys()].map((id) => [id, said.get(id) ?? this.going.get(id)!]));
  }

  /**
   * The tree has changed: go there from where each component is now. One
   * that is going and was not there grows into its place; one that was there
   * and is not going is gone, and the rest take up its room as they travel.
   */
  turn(target: readonly Placed[], now: number): void {
    const leaving = new Map(this.at(now).map((at) => [idOf(at.component), at.rect]));
    const going = byId(target);
    let farthest = 0;
    for (const [id, at] of going) {
      const from = leaving.get(id) ?? shrunk(at.rect, START);
      leaving.set(id, from);
      farthest = Math.max(farthest, travelled(from, at.rect));
    }
    for (const id of [...leaving.keys()]) {
      if (!going.has(id)) {
        leaving.delete(id);
      }
    }
    this.leaving = leaving;
    this.going = going;
    this.began = now;
    this.over = msFor(farthest);
  }

  /** The arrangement to show now: each component between where it was and where it is going. */
  at(now: number): Placed[] {
    const along = this.over > 0 ? ease(Math.min(1, Math.max(0, (now - this.began) / this.over))) : 1;
    return [...this.going.values()].map((at) => {
      const from = this.leaving.get(idOf(at.component));
      return from && along < 1 ? { component: at.component, rect: lerp(from, at.rect, along) } : at;
    });
  }
}
