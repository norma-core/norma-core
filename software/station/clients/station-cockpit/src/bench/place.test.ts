import { describe, expect, it } from 'vitest';
import { placeOf, placeWords, readPlace, type Point } from './place.ts';

const X: Point = { x: 1, y: 0, z: 0 };
const Y: Point = { x: 0, y: 1, z: 0 };
const Z: Point = { x: 0, y: 0, z: 1 };
const minus = (point: Point): Point => ({ x: -point.x || 0, y: -point.y || 0, z: -point.z || 0 });

describe('a place as it is drawn', () => {
  it('is on the bench at the origin, upright and facing +z, where nothing is said', () => {
    expect(placeOf({})).toEqual({ on: 'bench', link: null, at: { x: 0, y: 0, z: 0 }, up: Y, front: Z });
    // Where the caller knows better: a robot's spot on the floor by default.
    expect(placeOf({}, { x: 0.4, y: 0, z: -0.35 }).at).toEqual({ x: 0.4, y: 0, z: -0.35 });
    // Said, it is what was said, whatever the default.
    expect(placeOf({ at: { x: 1, y: 2, z: 3 } }, { x: 0.4, y: 0, z: -0.35 }).at).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('turns what is not said with what is, the shortest way from upright and facing +z', () => {
    // Catches an up said alone that leaves the front where it was, so that it is no longer square to the up (the
    // robot is drawn sheared or not at all), or a turn the long way round, which faces the robot backwards.
    // On the far wall, its top towards the operator: it faces down, as an arm on a wall hangs.
    expect(placeOf({ up: Z })).toMatchObject({ up: Z, front: minus(Y) });
    // On the left wall, its top to the right: it still faces the operator.
    expect(placeOf({ up: X })).toMatchObject({ up: X, front: Z });
    // On the ceiling, upside down: turned about the line towards the operator, so it still faces the operator.
    expect(placeOf({ up: minus(Y) })).toMatchObject({ up: minus(Y), front: Z });
    // Facing right, or away: it stays upright.
    expect(placeOf({ front: X })).toMatchObject({ up: Y, front: X });
    expect(placeOf({ front: minus(Z) })).toMatchObject({ up: Y, front: minus(Z) });
    // A camera looking straight down: its top towards the operator.
    expect(placeOf({ front: minus(Y) })).toMatchObject({ up: Z, front: minus(Y) });
  });

  it('keeps the up when both are said, and squares the front to it; each unit long', () => {
    const place = placeOf({ up: { x: 0, y: 3, z: 0 }, front: { x: 1, y: 1, z: 0 } });
    expect(place.up).toEqual(Y);
    expect(place.front).toEqual(X);
    // On a sphere, out from its middle: the up is the way out, and the front is across it.
    const out = { x: 1, y: 1, z: 1 };
    const onSphere = placeOf({ on: 'bus:a|1', link: 'shell', at: { x: 0.1, y: 0.1, z: 0.1 }, up: out, front: { x: 0, y: 0, z: 1 } });
    const third = Math.round(Math.sqrt(1 / 3) * 1e6) / 1e6;
    expect(onSphere.up).toEqual({ x: third, y: third, z: third });
    expect(onSphere.up.x * onSphere.front.x + onSphere.up.y * onSphere.front.y + onSphere.up.z * onSphere.front.z).toBeCloseTo(0, 5);
    expect(Math.hypot(onSphere.front.x, onSphere.front.y, onSphere.front.z)).toBeCloseTo(1, 5);
  });

  it('names a link only on a robot', () => {
    expect(placeOf({ on: 'bus:a|1', link: 'wrist' })).toMatchObject({ on: 'bus:a|1', link: 'wrist', at: { x: 0, y: 0, z: 0 } });
    expect(placeOf({ on: 'bus:a|1' }).link).toBeNull();
  });
});

describe('a place as it is said', () => {
  it('is taken as said where it is right', () => {
    const problems: string[] = [];
    const said = { on: 'bus:a|1', link: 'wrist', at: { x: 0, y: 0.02, z: 0 }, up: X, front: Z };
    expect(readPlace(said, problems)).toEqual(said);
    expect(readPlace({}, problems)).toEqual({});
    expect(readPlace({ on: 'bench' }, problems)).toEqual({ on: 'bench' });
    expect(problems).toEqual([]);
  });

  it('is refused where it is written as before, with the same place written as it is now', () => {
    // A robot turned a quarter round faced right; a camera tilted down a quarter looked down.
    const problems: string[] = [];
    expect(readPlace({ x: 0.5, z: 0.2, yaw: Math.PI / 2 }, problems)).toBeUndefined();
    expect(readPlace({ x: 0, z: 0, yaw: 0, pitch: Math.PI / 2 }, problems, true)).toBeUndefined();
    expect(problems.map((problem) => JSON.parse(problem.slice(problem.indexOf('{"'))))).toEqual([
      { at: { x: 0.5, y: 0, z: 0.2 }, front: X },
      { at: { x: 0, y: 0.3, z: 0 }, up: Z, front: minus(Y) },
    ]);
  });
});

describe('a place in words', () => {
  const named = (key: string) => (key === 'bus:a|1' ? `Arm (${key})` : key);

  it('says it in the frame it is in, by the names of that frame', () => {
    expect(placeWords(placeOf({ at: { x: 0.4, y: 0, z: -0.35 } }))).toBe('on the bench at x 0.40 m, y 0.00 m, z -0.35 m, upright, facing towards the operator');
    expect(placeWords(placeOf({ at: { x: 0, y: 0.4, z: -1 }, up: Z }))).toBe('on the bench at x 0.00 m, y 0.40 m, z -1.00 m, its top towards the operator, facing down');
    expect(placeWords(placeOf({ up: minus(Y), front: minus(Z) }))).toBe('on the bench at x 0.00 m, y 0.00 m, z 0.00 m, its top down, facing away from the operator');
    expect(placeWords(placeOf({ on: 'bus:a|1', up: X }), named)).toBe("on Arm (bus:a|1) at x 0.000 m, y 0.000 m, z 0.000 m, its top to the robot's left, facing the way the robot faces");
    expect(placeWords(placeOf({ on: 'bus:a|1', link: 'wrist', front: minus(Y) }), named)).toBe("on Arm (bus:a|1)'s link wrist at x 0.000 m, y 0.000 m, z 0.000 m, its top along the link's +z, facing along the link's -y");
    // Off every axis, by its numbers.
    expect(placeWords(placeOf({ front: { x: 1, y: 0, z: 1 } }))).toBe('on the bench at x 0.00 m, y 0.00 m, z 0.00 m, upright, facing (0.71, 0.00, 0.71)');
  });
});
