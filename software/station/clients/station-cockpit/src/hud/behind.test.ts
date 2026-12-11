import { describe, expect, it } from 'vitest';
import { Box, Matrix4, Ray, Vector3 } from '@pixi/3d';
import { NAME_FADE_MS, faded, meets, namePoints, shareHidden, stillHidden, type Solid } from './behind.ts';

/**
 * A name over a bench is hidden where a nearer robot stands in front of it: a
 * ray through the name that meets one of that robot's parts on its way.
 */

function solid(half: [number, number, number], world: Matrix4): Solid {
  return {
    box: new Box(new Vector3(-half[0], -half[1], -half[2]), new Vector3(half[0], half[1], half[2])),
    world,
    inverse: new Matrix4().getInverse(world),
  };
}

function ray(origin: [number, number, number], direction: [number, number, number]): Ray {
  return new Ray(new Vector3(...origin), new Vector3(...direction).normalize());
}

describe('a name behind a robot', () => {
  it('measures how far a ray goes before it meets a part, in the scene’s units', () => {
    const cube = solid([0.5, 0.5, 0.5], new Matrix4().identity());
    expect(meets(ray([0, 0, 5], [0, 0, -1]), cube)).toBeCloseTo(4.5, 6);
    expect(meets(ray([2, 0, 5], [0, 0, -1]), cube)).toBe(-1);
    // A part drawn in millimetres and scaled to metres is met where it is, in metres.
    const millimetres = solid([500, 500, 500], new Matrix4().makeScale(0.001, 0.001, 0.001));
    expect(meets(ray([0, 0, 5], [0, 0, -1]), millimetres)).toBeCloseTo(4.5, 6);
    // Moved, it is met where it was moved to.
    const moved = solid([0.5, 0.5, 0.5], new Matrix4().makeTranslation(0, 0, 2));
    expect(meets(ray([0, 0, 5], [0, 0, -1]), moved)).toBeCloseTo(2.5, 6);
  });

  it('meets a slanted part where it is, not anywhere in the square round it', () => {
    // A thin bar along x, turned 45° about y: it lies along the diagonal x = −z.
    const bar = solid([0.5, 0.05, 0.05], new Matrix4().makeRotationY(Math.PI / 4));
    // Straight down onto the diagonal, it is met; down onto the far corner of the square round it, it is not.
    expect(meets(ray([0.3, 5, -0.3], [0, -1, 0]), bar)).toBeGreaterThan(0);
    expect(meets(ray([0.3, 5, 0.3], [0, -1, 0]), bar)).toBe(-1);
  });

  it('says what share of a name a nearer part hides, and nothing for a part behind the name', () => {
    const rays = [-0.4, -0.2, 0, 0.2, 0.4].map((x) => ray([x, 0, 5], [0, 0, -1]));
    // A part 0.3 wide, at the left of the name, between it and the camera.
    const near = solid([0.15, 0.5, 0.05], new Matrix4().makeTranslation(-0.3, 0, 2));
    expect(shareHidden(rays, 4, [near])).toBeCloseTo(0.4, 6);
    // The same part beyond the name hides none of it.
    expect(shareHidden(rays, 2, [near])).toBe(0);
    // Only the parts counted are looked at.
    expect(shareHidden(rays, 4, [near], 0)).toBe(0);
    expect(shareHidden([], 4, [near])).toBe(0);
  });

  it('hides a name at two points of five and shows it again only once it is clear', () => {
    expect(stillHidden(false, 0.2)).toBe(false);
    expect(stillHidden(false, 0.4)).toBe(true);
    expect(stillHidden(true, 0.2)).toBe(true);
    expect(stillHidden(true, 0)).toBe(false);
  });

  it('fades a hidden name out and a clear one back, over the fade’s time', () => {
    expect(faded(1, true, NAME_FADE_MS / 2)).toBeCloseTo(0.5, 6);
    expect(faded(0.5, true, NAME_FADE_MS)).toBe(0);
    expect(faded(0, false, NAME_FADE_MS / 4)).toBeCloseTo(0.25, 6);
    expect(faded(0.9, false, NAME_FADE_MS)).toBe(1);
    expect(faded(0.6, true, -5)).toBe(0.6);
  });

  it('casts its rays across the middle of the name', () => {
    expect(namePoints(100, 50, 100, 20)).toEqual([
      { x: 60, y: 40 },
      { x: 80, y: 40 },
      { x: 100, y: 40 },
      { x: 120, y: 40 },
      { x: 140, y: 40 },
    ]);
  });
});
