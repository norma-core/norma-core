import { describe, expect, it } from 'vitest';
import {
  BENCH_LENS,
  VIEWPOINTS,
  defaultOrbit,
  orbitMoment,
  orbitToJson,
  parseOrbit,
  poseAt,
  turnBy,
  type Orbit,
} from './orbit.ts';

const orbit = (points: Orbit['points'], extra: Partial<Orbit> = {}): Orbit => ({
  points,
  dwell: 10,
  travel: 4,
  loop: true,
  repeat: 'forever',
  ...extra,
});

const round = (point: { azimuth: number; elevation: number; distance: number; lens?: number }) => ({
  azimuth: Math.round(point.azimuth * 100) / 100,
  elevation: Math.round(point.elevation * 100) / 100,
  distance: Math.round(point.distance * 100) / 100,
  lens: point.lens === undefined ? undefined : Math.round(point.lens * 100) / 100,
});

describe('an orbit in time', () => {
  const three = orbit([
    { azimuth: 0, elevation: 20, distance: 1 },
    { azimuth: 90, elevation: 30, distance: 2 },
    { azimuth: 180, elevation: 10, distance: 1 },
  ]);

  it('rests on each point in turn, then moves to the next, and goes round for good', () => {
    expect(orbitMoment(three, 0)).toMatchObject({ index: 0, along: 0, moving: false });
    expect(orbitMoment(three, 9.9)).toMatchObject({ index: 0, along: 0, moving: false });
    expect(orbitMoment(three, 10)).toMatchObject({ index: 0, along: 0, moving: true });
    // Half way through the move, the ease has come half way too: it is symmetric about its middle.
    expect(orbitMoment(three, 12)).toMatchObject({ index: 0, along: 0.5, moving: true });
    expect(orbitMoment(three, 14)).toMatchObject({ index: 1, along: 0, moving: false });
    expect(orbitMoment(three, 28)).toMatchObject({ index: 2, along: 0, moving: false });
    // The last point leads back to the first, and the round begins again where it started.
    expect(orbitMoment(three, 40)).toMatchObject({ from: three.points[2], to: three.points[0], moving: true, index: 2 });
    expect(orbitMoment(three, 42)).toMatchObject({ index: 0, along: 0, moving: false });
    expect(orbitMoment(three, 42.001)).toMatchObject({ index: 0, moving: false });
    expect(orbitMoment(three, 46)).toMatchObject({ index: 0, along: 0, moving: false });
    expect(orbitMoment(three, 46 + 3 * 14)).toMatchObject({ index: 0, along: 0, moving: false });
  });

  it('stops on the last point when told to go once, or not to loop', () => {
    const once = orbit(three.points, { repeat: 'once' });
    expect(orbitMoment(once, 27.9)).toMatchObject({ index: 1, moving: true });
    expect(orbitMoment(once, 28)).toMatchObject({ index: 2, moving: false });
    expect(orbitMoment(once, 500)).toMatchObject({ index: 2, moving: false });
    const open = orbit(three.points, { loop: false });
    expect(orbitMoment(open, 500)).toMatchObject({ index: 2, moving: false });
  });

  it('holds its first point for good where it neither rests nor moves, or has one point only', () => {
    const held = orbit(three.points, { dwell: 0, travel: 0 });
    expect(orbitMoment(held, 0)).toMatchObject({ index: 0, moving: false });
    expect(orbitMoment(held, 999)).toMatchObject({ index: 0, along: 0, moving: false });
    const one = orbit([{ azimuth: 45, elevation: 50, distance: 1 }]);
    expect(orbitMoment(one, 999)).toMatchObject({ index: 0, along: 0, moving: false });
  });

  // The bug it guards: 0 was taken for dwell, and an orbit of several points then held its first for good.
  it('rests nowhere with a dwell of 0: it moves on every leg, and rests on the last point of an orbit walked once', () => {
    const walk = orbit(three.points, { dwell: 0, travel: 2, loop: false, repeat: 'once' });
    expect(orbitMoment(walk, 0)).toMatchObject({ index: 0, moving: true });
    expect(orbitMoment(walk, 1).along).toBeGreaterThan(0);
    expect(orbitMoment(walk, 1)).toMatchObject({ index: 0, moving: true });
    expect(orbitMoment(walk, 2)).toMatchObject({ index: 1, moving: true });
    expect(orbitMoment(walk, 3.9)).toMatchObject({ index: 1, moving: true });
    expect(orbitMoment(walk, 4)).toMatchObject({ index: 2, moving: false });
    expect(orbitMoment(walk, 100)).toMatchObject({ index: 2, moving: false });
  });

  it('is at its first point, resting, before it begins: while the camera glides in to it', () => {
    expect(orbitMoment(three, -5)).toMatchObject({ index: 0, along: 0, moving: false });
    expect(orbitMoment(orbit(three.points, { dwell: 0, travel: 2 }), -1)).toMatchObject({ index: 0, along: 0, moving: false });
  });

  // The other half: the orbit's clock started with the glide into it, and the first rest was shorter by the glide.
  it('rests at its first point for the whole dwell once the clock starts where the glide ends', () => {
    const walk = orbit(three.points, { dwell: 4, travel: 2, loop: false, repeat: 'once' });
    expect(orbitMoment(walk, 3.99)).toMatchObject({ index: 0, moving: false });
    expect(orbitMoment(walk, 4.01)).toMatchObject({ index: 0, moving: true });
  });
});

const twoPoints = (): Orbit['points'] => [
  { azimuth: 0, elevation: 20, distance: 1 },
  { azimuth: 90, elevation: 30, distance: 2 },
];

describe('where the camera stands at a moment', () => {
  it('is the point it rests on, and in between while it moves', () => {
    const two = orbit(
      [
        { azimuth: 0, elevation: 20, distance: 1, lens: 40 },
        { azimuth: 90, elevation: 40, distance: 2, lens: 50 },
      ],
      { travel: 10 },
    );
    expect(round(poseAt(orbitMoment(two, 3)))).toEqual({ azimuth: 0, elevation: 20, distance: 1, lens: 40 });
    // Five seconds into a ten-second move: the ease has come half way.
    expect(round(poseAt(orbitMoment(two, 15)))).toEqual({ azimuth: 45, elevation: 30, distance: 1.5, lens: 45 });
    expect(round(poseAt(orbitMoment(two, 19.9))).elevation).toBeCloseTo(40, 0);
  });

  it('turns the shorter way round, across the north of the compass too', () => {
    expect(turnBy(350, 10)).toBe(370);
    expect(turnBy(10, 350)).toBe(-10);
    // Half a turn is as short either way.
    expect(Math.abs(turnBy(0, 180))).toBe(180);
    const over = orbit(
      [
        { azimuth: 350, elevation: 20, distance: 1 },
        { azimuth: 10, elevation: 20, distance: 1 },
      ],
      { travel: 10 },
    );
    expect(poseAt(orbitMoment(over, 15)).azimuth).toBeCloseTo(360, 6);
  });

  it('looks at the point it has left first and at the one it comes to last, and says both for the scene to move between', () => {
    const look = orbit(
      [
        { azimuth: 0, elevation: 20, distance: 1, target: { robot: 'a' } },
        { azimuth: 30, elevation: 20, distance: 1, target: { robot: 'b' } },
      ],
      { dwell: 2, travel: 10 },
    );
    const resting = poseAt(orbitMoment(look, 1));
    expect(resting).toMatchObject({ target: { robot: 'a' }, comingTo: { robot: 'a' }, along: 0 });
    const going = poseAt(orbitMoment(look, 3));
    expect(going).toMatchObject({ target: { robot: 'a' }, comingTo: { robot: 'b' } });
    expect(going.along).toBeGreaterThan(0);
    expect(going.along).toBeLessThan(0.5);
    const almost = poseAt(orbitMoment(look, 9));
    expect(almost).toMatchObject({ target: { robot: 'a' }, comingTo: { robot: 'b' } });
    expect(almost.along).toBeGreaterThan(0.5);
    expect(poseAt(orbitMoment(look, 12))).toMatchObject({ target: { robot: 'b' }, comingTo: { robot: 'b' }, along: 0 });
  });

  it('is over at once where the move takes no time', () => {
    const jump = orbit(twoPoints(), { travel: 0 });
    expect(orbitMoment(jump, 9.9)).toMatchObject({ index: 0, along: 0, moving: false });
    expect(orbitMoment(jump, 10)).toMatchObject({ index: 1, along: 0, moving: false });
    expect(Number.isFinite(poseAt(orbitMoment(jump, 10.5)).azimuth)).toBe(true);
  });

  it('takes its lens from the points where they say one, and leaves it to the bench where they do not', () => {
    const plain = orbit([{ azimuth: 0, elevation: 20, distance: 1 }]);
    expect(poseAt(orbitMoment(plain, 0)).lens).toBeUndefined();
    expect(BENCH_LENS).toBe(30);
  });
});

describe('reading an orbit from JSON', () => {
  it('reads what an agent writes, with viewpoints by name and by angle', () => {
    const problems: string[] = [];
    const read = parseOrbit(
      {
        points: ['overhead', { name: 'close', azimuth: 40, elevation: 15, distance: 0.6, target: { robot: 'bus:A|0' }, lens: 50 }, { azimuth: -30, elevation: 25, distance: 1.2, target: { at: { x: 0, y: 0.1, z: 0 } } }],
        dwell: 5,
        travel: 1.5,
        repeat: 'once',
      },
      problems,
    );
    expect(problems).toEqual([]);
    expect(read).toEqual({
      points: [
        { ...VIEWPOINTS.overhead, name: 'overhead' },
        { name: 'close', azimuth: 40, elevation: 15, distance: 0.6, target: { robot: 'bus:A|0' }, lens: 50 },
        { azimuth: -30, elevation: 25, distance: 1.2, target: { at: { x: 0, y: 0.1, z: 0 } } },
      ],
      dwell: 5,
      travel: 1.5,
      loop: true,
      repeat: 'once',
    });
  });

  it('fills in what is left out, and says what is wrong without losing the rest', () => {
    const problems: string[] = [];
    const read = parseOrbit({ points: ['front', { azimuth: 400, elevation: 20 }, 'side'], speed: 3 }, problems);
    expect(read).toEqual({
      points: [{ ...VIEWPOINTS.front, name: 'front' }, { azimuth: 0, elevation: 20, distance: 1 }],
      ...{ dwell: 8, travel: 2, loop: true, repeat: 'forever' },
    });
    expect(problems).toEqual([
      'an orbit has points, dwell, travel, loop and repeat; not "speed"',
      'point 2: azimuth runs from -360 to 360; 400 is outside it',
      'point 3: "side" is not a viewpoint; the named ones are front-right, front, front-left, right, overhead, behind',
    ]);
    // Two points hold by default? No: they are gone between, at the default pace.
    expect(read.points).toHaveLength(2);
    expect(orbitMoment(read, 0).moving).toBe(false);
    expect(orbitMoment({ ...read, dwell: 8 }, 9).moving).toBe(true);
  });

  it('makes a single point a place to stand', () => {
    const problems: string[] = [];
    const read = parseOrbit({ points: [{ azimuth: 25, elevation: 30, distance: 1.2 }], dwell: 5 }, problems);
    expect(problems).toEqual([]);
    expect(read).toMatchObject({ dwell: 0, loop: false, repeat: 'once' });
    expect(orbitMoment(read, 400)).toMatchObject({ index: 0, along: 0, moving: false });
  });

  it('takes a target that is a robot, or a place, but not both', () => {
    const problems: string[] = [];
    const read = parseOrbit({ points: [{ azimuth: 10, elevation: 20, target: 'bus:A|0' }, { azimuth: 20, elevation: 20, target: { robot: 'bus:A|1', at: { x: 1, y: 0, z: 0 } } }] }, problems);
    expect(read.points.map((point) => point.target)).toEqual([{ robot: 'bus:A|0' }, { robot: 'bus:A|1' }]);
    expect(problems).toEqual(['point 2: target is a robot or a place, not both; the robot was kept']);
  });

  it('takes a link of the robot a target names, and none without a robot', () => {
    // Catches a target that could only be a whole robot: the camera could not be asked to look at a lamp's head.
    const problems: string[] = [];
    const read = parseOrbit(
      { points: [{ azimuth: 10, elevation: 20, target: { robot: 'Lamp', link: ' head ' } }, { azimuth: 20, elevation: 20, target: { link: 'head' } }, { azimuth: 30, elevation: 20, target: { robot: 'Lamp', link: 3 } }] },
      problems,
    );
    expect(read.points.map((point) => point.target)).toEqual([{ robot: 'Lamp', link: 'head' }, undefined, { robot: 'Lamp' }]);
    expect(problems).toEqual(['point 2: target: "link" is a link of a robot, and no robot is named: "robot" is its label or its key', 'point 3: target: "link" is the name of a link in the robot\'s description']);
    // It is written back as it was read.
    expect(parseOrbit(orbitToJson(read)).points[0]!.target).toEqual({ robot: 'Lamp', link: 'head' });
  });

  it('selects a default orbit by its name, or in a preset field', () => {
    const overview = parseOrbit('overview');
    expect(overview.points.map((point) => point.name)).toEqual(['front right', 'front', 'front left']);
    expect(overview).toMatchObject({ dwell: 9, travel: 2.4, loop: true, repeat: 'forever' });
    expect(overview.points[0]).toMatchObject({ distance: 1 });
    const close = parseOrbit({ preset: 'close' });
    expect(close.points[0]).toMatchObject({ distance: 0.7 });
    const problems: string[] = [];
    expect(parseOrbit({ preset: 'nowhere' }, problems).points).toEqual(defaultOrbit().points);
    expect(problems).toEqual(['"nowhere" is not an orbit preset; the presets are still, overview, close, overhead']);
  });

  it('is the default orbit where nothing can be read', () => {
    expect(parseOrbit(undefined, []).points).toEqual(defaultOrbit().points);
    expect(parseOrbit('nonsense', []).points).toHaveLength(1);
    expect(parseOrbit({ points: [] }).points).toEqual(defaultOrbit().points);
    expect(parseOrbit({ points: ['nowhere', 7, {}] }, []).points).toEqual(defaultOrbit().points);
    expect(parseOrbit({ points: [{ azimuth: 10 }] }, []).points).toHaveLength(1);
  });

  it('reads back what it wrote', () => {
    const written = parseOrbit({ points: ['front', 'overhead'], dwell: 3, travel: 1, loop: false, repeat: 'once' });
    expect(parseOrbit(JSON.parse(JSON.stringify(orbitToJson(written))))).toEqual(written);
  });
});

describe('the default orbit', () => {
  it('holds one still view of the whole bench until an orbit is asked for', () => {
    const shown = defaultOrbit();
    expect(shown.points.map((point) => point.name)).toEqual(['front right']);
    expect(shown).toMatchObject({ dwell: 0, travel: 0, loop: false, repeat: 'once' });
    // As far back as everything every robot could reach needs, and no further.
    expect(shown.points[0]).toMatchObject({ distance: 1 });
    // Nothing moves: a camera that walks while robots arrive makes the robots look as if they are jumping.
    expect(orbitMoment(shown, 0)).toMatchObject({ index: 0, moving: false });
    expect(orbitMoment(shown, 500)).toMatchObject({ index: 0, moving: false });
  });
});
