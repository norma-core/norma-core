import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../robot/kinematics.ts';
import { directionOf, fitDistance, holdingOf, sightOf, type Reach, type Sight } from './fit.ts';

const LENS = 42;
/** A bench's panel on a laptop screen: wide, and half as tall. */
const WIDE: readonly [number, number] = [1149, 558];

/** Where a corner of the box lands in the view from `distance` along `direction`: its depth, and how far it lies across the view and up it, each as a share of the view's half-size at that depth. A corner is inside while both shares are within 1. */
function lands(sight: Sight, direction: Vec3, distance: number, corner: Vec3, lens: number, width: number, height: number): { depth: number; across: number; up: number } {
  const size = Math.hypot(...direction);
  const d: Vec3 = [direction[0] / size, direction[1] / size, direction[2] / size];
  const worldUp: Vec3 = Math.abs(d[1]) > 0.9999 ? [0, 0, -1] : [0, 1, 0];
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const back: Vec3 = [-d[0], -d[1], -d[2]];
  const turned = cross(back, worldUp);
  const turn = Math.hypot(...turned);
  const right: Vec3 = [turned[0] / turn, turned[1] / turn, turned[2] / turn];
  const up = cross(right, back);
  const { centre } = sight;
  const from: Vec3 = [corner[0] - centre[0], corner[1] - centre[1], corner[2] - centre[2]];
  const depth = distance - dot(from, d);
  const tanUp = Math.tan((lens * Math.PI) / 360);
  return { depth, across: dot(from, right) / (depth * tanUp * (width / height)), up: dot(from, up) / (depth * tanUp) };
}

const rounded = (values: Vec3): number[] => values.map((value) => Math.round(value * 1e9) / 1e9);

function corners(sight: Sight): Vec3[] {
  const { centre, half } = sight;
  return [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [centre[0] + x * half[0], centre[1] + y * half[1], centre[2] + z * half[2]] as Vec3)));
}

/** The farthest any corner is out of the view, as a share: 1 is at its edge. */
function fill(sight: Sight, direction: Vec3, distance: number, lens = LENS, [width, height] = WIDE): number {
  return Math.max(...corners(sight).map((corner) => lands(sight, direction, distance, corner, lens, width, height)).map((at) => Math.max(Math.abs(at.across), Math.abs(at.up))));
}

describe('how far back a camera stands for a box to fill the view', () => {
  it('is two of a cube\'s halves back for a cube through a lens of ninety degrees', () => {
    const cube: Sight = { centre: [0, 0, 0], half: [1, 1, 1] };
    expect(fitDistance(cube, [0, 0, 1], 90, 100, 100)).toBeCloseTo(2, 10);
    // Through a longer lens it stands further back for the same cube: half its depth nearer than the middle, and a half to each side of a view that opens by 21 degrees.
    expect(fitDistance(cube, [0, 0, 1], LENS, 100, 100)).toBeCloseTo(1 + 1 / Math.tan((21 * Math.PI) / 180), 10);
  });

  it('has every corner of any box inside the view, and one of them at its edge', () => {
    let seed = 11;
    const next = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (let trial = 0; trial < 300; trial += 1) {
      const sight: Sight = {
        centre: [next() * 2 - 1, next(), next() * 2 - 1],
        half: [0.05 + next() * 3, 0.05 + next() * 2, 0.05 + next() * 2],
      };
      const direction = directionOf(next() * 720 - 360, next() * 89);
      const [width, height] = next() < 0.3 ? [600, 900] : next() < 0.5 ? [800, 800] : [1149, 558];
      const lens = 15 + next() * 80;
      const distance = fitDistance(sight, direction, lens, width, height);
      const at = fill(sight, direction, distance, lens, [width, height]);
      expect(at, `trial ${trial}: at the distance`).toBeLessThanOrEqual(1 + 1e-9);
      expect(at, `trial ${trial}: at the distance`).toBeGreaterThanOrEqual(1 - 1e-9);
      // Any nearer, and the box would be cut.
      expect(fill(sight, direction, distance * 0.96, lens, [width, height]), `trial ${trial}: nearer`).toBeGreaterThan(1);
    }
  });

  it('gives a wide bench the least room from above, and the most from its end, where the near end comes half its length towards the camera', () => {
    const bench: Sight = { centre: [0, 0.4, 0], half: [2.05, 0.4, 1.15] };
    const [width, height] = WIDE;
    const front = fitDistance(bench, directionOf(0, 25), LENS, width, height);
    const above = fitDistance(bench, directionOf(0, 78), LENS, width, height);
    const end = fitDistance(bench, directionOf(90, 25), LENS, width, height);
    // From the front its width is across the view, and its depth counts for little on a screen twice as wide as tall.
    expect(front).toBeCloseTo(1.15 * Math.cos((25 * Math.PI) / 180) + 0.4 * Math.sin((25 * Math.PI) / 180) + 2.05 / (Math.tan((21 * Math.PI) / 180) * (width / height)), 6);
    expect(above).toBeLessThan(front);
    expect(end).toBeGreaterThan(front);
    // And each is only just enough: the box fills the view from each.
    for (const direction of [directionOf(0, 25), directionOf(0, 78), directionOf(90, 25)]) {
      const distance = fitDistance(bench, direction, LENS, width, height);
      expect(fill(bench, direction, distance)).toBeCloseTo(1, 9);
    }
  });
});

describe('the box a camera keeps in view', () => {
  it('is one robot\'s own, and the one about the middle of several', () => {
    const arm: Reach = { centre: [-1.6, 0.4, 0.2], half: [0.45, 0.4, 0.35] };
    const one = sightOf([arm]);
    expect([rounded(one.centre), rounded(one.half)]).toEqual([
      [-1.6, 0.4, 0.2],
      [0.45, 0.4, 0.35],
    ]);
    const other: Reach = { centre: [1.6, 0.5, -0.3], half: [0.45, 0.3, 0.35] };
    const both = sightOf([arm, other]);
    expect([rounded(both.centre), rounded(both.half)]).toEqual([
      [0, 0.4, -0.05],
      [2.05, 0.4, 0.6],
    ]);
  });

  it('is a bench of a robot and a half where there is nothing standing on it yet', () => {
    expect(sightOf([])).toEqual({ centre: [0, 0.2, 0], half: [0.6, 0.4, 0.6] });
  });
});

describe('where a viewpoint stands', () => {
  it('is on the operator\'s side at no azimuth, at the bench\'s right at ninety, and above it at ninety degrees of elevation', () => {
    expect(directionOf(0, 0).map((value) => Math.round(value * 1e9) / 1e9)).toEqual([0, 0, 1]);
    expect(directionOf(90, 0).map((value) => Math.round(value * 1e9) / 1e9)).toEqual([1, 0, 0]);
    expect(directionOf(0, 90).map((value) => Math.round(value * 1e9) / 1e9)).toEqual([0, 1, 0]);
    // The far side, looking back at the operator's place.
    expect(directionOf(180, 0).map((value) => Math.round(value * 1e9) / 1e9)).toEqual([0, 0, -1]);
  });
});

describe('the box about a point that holds everything', () => {
  it('is symmetrical about the point, holds every thing given, and is no wider than that needs', () => {
    // Catches a stand on the bench left out of the view by a box that was the things' own and not about where the camera looks:
    // a stand at the corner of the bench was cut off by the panel's edge.
    const stand: Reach = { centre: [1.8, 0.22, 1.2], half: [0.06, 0.28, 0.06] };
    const about: Vec3 = [0.1, 0.25, -0.2];
    const held = holdingOf([stand], about);
    expect(held.centre).toEqual(about);
    // As far from the point as the stand's far side is, on every axis.
    expect(held.half[0]).toBeCloseTo(1.8 + 0.06 - 0.1, 10);
    expect(held.half[1]).toBeCloseTo(Math.max(0.22 + 0.28 - 0.25, 0.25 - (0.22 - 0.28)), 10);
    expect(held.half[2]).toBeCloseTo(1.2 + 0.06 + 0.2, 10);
    // A camera fitted to it, looking at the point, has every corner of every thing in view, from any side.
    let seed = 7;
    const next = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (let trial = 0; trial < 200; trial += 1) {
      const things: Reach[] = Array.from({ length: 1 + Math.floor(next() * 3) }, () => ({ centre: [next() * 3 - 1.5, next() * 0.5, next() * 3 - 1.5], half: [0.05 + next() * 0.1, 0.05 + next() * 0.3, 0.05 + next() * 0.1] }));
      const middle: Vec3 = [next() * 0.6 - 0.3, 0.2 + next() * 0.1, next() * 0.6 - 0.3];
      const direction = directionOf(next() * 720 - 360, 5 + next() * 80);
      const distance = fitDistance(holdingOf(things, middle), direction, LENS, WIDE[0], WIDE[1]);
      for (const thing of things) {
        const sight: Sight = { centre: middle, half: [0, 0, 0] };
        for (const corner of corners({ centre: thing.centre, half: thing.half })) {
          const at = lands(sight, direction, distance, corner, LENS, WIDE[0], WIDE[1]);
          expect(Math.max(Math.abs(at.across), Math.abs(at.up)), `trial ${trial}`).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
    }
  });
});
