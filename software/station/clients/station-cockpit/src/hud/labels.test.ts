import { describe, expect, it } from 'vitest';
import { namesOnBench, type NameSpot } from './labels.ts';

/**
 * The names over robots on a bench: none written over another, none outside
 * the bench's panel. The renderer says where each name hangs and how big it
 * is; this says where it goes.
 */

const PANEL = { x: 0, y: 0, w: 600, h: 400 };
const spot = (x: number, y: number, width = 100, height = 16): NameSpot => ({ x, y, width, height });

/** Whether two placed names would be written over each other. */
function overlap(first: { x: number; y: number }, second: { x: number; y: number }, width = 100, height = 16): boolean {
  return first.x - width / 2 < second.x + width / 2 && first.x + width / 2 > second.x - width / 2 && first.y - height < second.y && first.y > second.y - height;
}

describe('names on a bench', () => {
  it('leaves names that are apart where they hang', () => {
    const spots = [spot(100, 200), spot(400, 300)];
    expect(namesOnBench(spots, PANEL)).toEqual([
      { x: 100, y: 200 },
      { x: 400, y: 300 },
    ]);
  });

  it('lifts a name that would be written over another just above it, so that both read', () => {
    // Two robots whose crowns are on one line and whose names would meet, as two SO-101s side by side did.
    const spots = [spot(300, 200), spot(330, 200)];
    const places = namesOnBench(spots, PANEL);
    expect(places.every((place) => place !== null)).toBe(true);
    const [first, second] = places as Array<{ x: number; y: number }>;
    expect(overlap(first, second)).toBe(false);
    // The second, placed after the first at the same height, hangs just above it; both keep their x.
    expect([first.x, second.x]).toEqual([300, 330]);
    expect(second.y).toBe(200 - 16 - 2);
  });

  it('keeps a name inside the panel, and leaves out one wider than it or with no room left above', () => {
    // A name at the panel's left edge is moved in, and stays whole.
    expect(namesOnBench([spot(10, 200)], PANEL)).toEqual([{ x: 50, y: 200 }]);
    // Wider than the bench: no place for it.
    expect(namesOnBench([spot(300, 200, 700)], PANEL)).toEqual([null]);
    // Two at the very top: the lower is placed, and the other has no room above it.
    const top = namesOnBench([spot(300, 16), spot(320, 16)], PANEL);
    expect(top[0]).toEqual({ x: 300, y: 16 });
    expect(top[1]).toBeNull();
  });

  it('stacks three names that would all meet, and says null for the one that cannot be lifted clear', () => {
    const spots = [spot(300, 200), spot(320, 200), spot(340, 200)];
    const places = namesOnBench(spots, PANEL);
    expect(places.every((place) => place !== null)).toBe(true);
    const [a, b, c] = places as Array<{ x: number; y: number }>;
    expect(overlap(a, b) || overlap(a, c) || overlap(b, c)).toBe(false);
    // The three stand one above the next.
    expect(new Set([a.y, b.y, c.y]).size).toBe(3);
    // A tight panel has room for two and says so of the third.
    const tight = namesOnBench(spots, { ...PANEL, y: 160, h: 60 });
    expect(tight.filter((place) => place === null)).toHaveLength(1);
  });
});
