/**
 * The bench camera's orbit: the viewpoints it moves between, how long it
 * rests on each and how long the move takes. An agent writes one as data; the
 * scene walks it until another arrives. Nothing here knows a camera: this
 * says where the camera stands and what it looks at, at any moment.
 */

/** One viewpoint of the bench. */
export interface ViewPoint {
  /** A name, for a person or an agent to refer to it by. */
  name?: string;
  /**
   * Where the camera stands around the bench, in degrees: 0 is the
   * operator's side of it, 90 its right, 180 the far side, 270 its left.
   */
  azimuth: number;
  /** Degrees above the horizon: 0 is level with the bench, 90 directly above it. */
  elevation: number;
  /**
   * How far back the camera stands, as a multiple of the distance at which
   * everything the target can reach fits the view: 1 holds all of it with a
   * little room, 1.6 stands well back, 0.6 comes close to what it looks at.
   * The named viewpoints stand at 0.7, which crops the far corners of what a
   * robot might reach, at full stretch, for the sake of the robots as they
   * are: a stretched arm may leave the view at the edge of the bench.
   */
  distance: number;
  /** What it looks at: the middle of the bench where not said. */
  target?: { robot?: string; at?: { x: number; y: number; z: number } };
  /** The lens, as the vertical angle it takes in, in degrees; the bench's own where not said. */
  lens?: number;
}

export interface Orbit {
  points: ViewPoint[];
  /** Seconds the camera rests on each point before setting off. Zero holds the first. */
  dwell: number;
  /** Seconds the move from one point to the next takes. */
  travel: number;
  /** Whether the last point leads back to the first. */
  loop: boolean;
  /** Whether it goes on for good, or stops on the last point after one round. */
  repeat: 'forever' | 'once';
}

export const ORBIT_DEFAULTS = { dwell: 8, travel: 2, loop: true, repeat: 'forever' } as const;
/**
 * The lens the bench is seen through where a point says none, as the angle it
 * takes in across the view's height. A long one: the camera stands further
 * back for the same view, and the robots at the front of the bench are not so
 * much larger than the ones behind them.
 */
export const BENCH_LENS = 30;
const LIMITS = { azimuth: 360, elevation: 89.5, distance: [0.15, 8] as const, lens: [10, 120] as const, dwell: [0, 3600] as const, travel: [0, 120] as const };

/** The viewpoints the bench is shown from by default, named so that an agent can start from them. */
export const VIEWPOINTS = {
  /** Standing at the bench, a little to the right of it and looking down as one does at a table. */
  'front-right': { azimuth: 30, elevation: 34, distance: 0.7 },
  /** Standing squarely at it. */
  front: { azimuth: 0, elevation: 30, distance: 0.7 },
  /** Standing at the bench, a little to the left of it. */
  'front-left': { azimuth: -30, elevation: 34, distance: 0.7 },
  /** From its right end. */
  right: { azimuth: 80, elevation: 28, distance: 0.75 },
  /** From above, as a plan of it. */
  overhead: { azimuth: 0, elevation: 78, distance: 0.7 },
  /** From the far side, looking back at the operator's place. */
  behind: { azimuth: 180, elevation: 34, distance: 0.7 },
} as const satisfies Record<string, ViewPoint>;

/** The three views round the front of the bench, at a distance as a multiple of the fit. */
function around(distance: number): ViewPoint[] {
  return [
    { ...VIEWPOINTS['front-right'], distance, name: 'front right' },
    { ...VIEWPOINTS.front, distance, name: 'front' },
    { ...VIEWPOINTS['front-left'], distance, name: 'front left' },
  ];
}

/** The name the default view is selected by. */
export const DEFAULT_ORBIT_PRESET = 'still';

/**
 * How far back a view that holds the whole bench stands, as a multiple of the
 * fit: exactly as far as everything every robot could reach needs. It was
 * 1.2, a fifth of the view more floor round robots that seldom reach that far.
 */
const HOLDING = 1;

/**
 * The orbits worth starting from, by name: one still view that holds the
 * bench; the same still view from above; and the three views round the front
 * of it, either standing back enough to hold every robot or close enough to
 * read one. A person or an agent names one, or writes an orbit of their own.
 */
export const ORBIT_PRESETS = {
  still: {
    points: [{ ...VIEWPOINTS['front-right'], distance: HOLDING, name: 'front right' }],
    dwell: 0,
    travel: 0,
    loop: false,
    repeat: 'once',
  },
  overview: { points: around(HOLDING), dwell: 9, travel: 2.4, loop: true, repeat: 'forever' },
  close: { points: around(0.7), dwell: 9, travel: 2.4, loop: true, repeat: 'forever' },
  overhead: {
    points: [{ ...VIEWPOINTS.overhead, distance: HOLDING, name: 'overhead' }],
    dwell: 0,
    travel: 0,
    loop: false,
    repeat: 'once',
  },
} satisfies Record<string, Orbit>;

/** What the bench is shown from before anyone says otherwise: the still view that holds every robot on it. */
export function defaultOrbit(): Orbit {
  const still = ORBIT_PRESETS.still;
  return { ...still, points: still.points.map((point) => ({ ...point })) };
}

function number(value: unknown, fallback: number, low: number, high: number, name: string, problems: string[]): number {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    problems.push(`${name} is a number; ${JSON.stringify(value)} is not`);
    return fallback;
  }
  if (value < low || value > high) {
    problems.push(`${name} runs from ${low} to ${high}; ${value} is outside it`);
    return fallback;
  }
  return value;
}

/** An orbit as a new value, so that what is handed out is never the preset itself. */
function copyOrbit(orbit: Orbit): Orbit {
  return {
    ...orbit,
    points: orbit.points.map((point) => ({
      ...point,
      ...(point.target === undefined ? {} : { target: { ...point.target, ...(point.target.at === undefined ? {} : { at: { ...point.target.at } }) } }),
    })),
  };
}

/**
 * Reads an orbit from JSON, as an agent writes it: a preset by its name
 * ("overview"), an object naming a preset ("{ "preset": "close" }"), or the
 * orbit itself. A point may be a viewpoint's name ("overhead") in place of
 * the angles. What is wrong is replaced by its default and said; a point that
 * cannot be read at all is left out; an orbit with no point left is the
 * default one.
 */
export function parseOrbit(value: unknown, problems: string[] = []): Orbit {
  if (value === undefined || value === null) {
    return defaultOrbit();
  }
  if (typeof value === 'string') {
    const preset = ORBIT_PRESETS[value as keyof typeof ORBIT_PRESETS];
    if (preset) {
      return copyOrbit(preset);
    }
    problems.push(`"${value}" is not an orbit preset; the presets are ${Object.keys(ORBIT_PRESETS).join(', ')}`);
    return defaultOrbit();
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    problems.push('an orbit is an object with points, dwell, travel, loop and repeat');
    return defaultOrbit();
  }
  const record = value as Record<string, unknown>;
  if (record.preset !== undefined) {
    if (typeof record.preset !== 'string') {
      problems.push('"preset" is the name of a preset');
      return defaultOrbit();
    }
    const preset = ORBIT_PRESETS[record.preset as keyof typeof ORBIT_PRESETS];
    if (!preset) {
      problems.push(`"${record.preset}" is not an orbit preset; the presets are ${Object.keys(ORBIT_PRESETS).join(', ')}`);
      return defaultOrbit();
    }
    const rest = { ...record };
    delete rest.preset;
    return Object.keys(rest).length === 0 ? copyOrbit(preset) : parseOrbit({ ...copyOrbit(preset), ...rest }, problems);
  }
  const unknown = Object.keys(record).filter((field) => !['points', 'dwell', 'travel', 'loop', 'repeat', 'preset'].includes(field));
  if (unknown.length > 0) {
    problems.push(`an orbit has points, dwell, travel, loop and repeat; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  const points: ViewPoint[] = [];
  if (record.points === undefined) {
    problems.push('an orbit has points; there were none');
  } else if (!Array.isArray(record.points)) {
    problems.push('"points" is a list of viewpoints');
  } else {
    record.points.forEach((raw, index) => {
      const point = parsePoint(raw, problems, index);
      if (point) {
        points.push(point);
      }
    });
  }
  if (points.length === 0) {
    return defaultOrbit();
  }
  const loop = record.loop === undefined ? ORBIT_DEFAULTS.loop : record.loop === true ? true : record.loop === false ? false : ORBIT_DEFAULTS.loop;
  if (record.loop !== undefined && typeof record.loop !== 'boolean') {
    problems.push('"loop" is true or false');
  }
  const repeat = record.repeat === 'once' ? 'once' : record.repeat === 'forever' || record.repeat === undefined ? 'forever' : ORBIT_DEFAULTS.repeat;
  if (record.repeat !== undefined && record.repeat !== 'once' && record.repeat !== 'forever') {
    problems.push('"repeat" is "forever" or "once"');
  }
  const dwell = number(record.dwell, ORBIT_DEFAULTS.dwell, ...LIMITS.dwell, 'dwell', problems);
  const travel = number(record.travel, ORBIT_DEFAULTS.travel, ...LIMITS.travel, 'travel', problems);
  if (points.length === 1 && dwell > 0) {
    // One point is a place to stand, not a journey.
    return { points, dwell: 0, travel, loop: false, repeat: 'once' };
  }
  return { points, dwell, travel, loop, repeat };
}

function parsePoint(raw: unknown, problems: string[], index: number): ViewPoint | null {
  const at = `point ${index + 1}`;
  if (typeof raw === 'string') {
    const named = VIEWPOINTS[raw as keyof typeof VIEWPOINTS];
    if (!named) {
      problems.push(`${at}: "${raw}" is not a viewpoint; the named ones are ${Object.keys(VIEWPOINTS).join(', ')}`);
      return null;
    }
    return { ...named, name: raw };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    problems.push(`${at} is a viewpoint: an object, or the name of one`);
    return null;
  }
  const record = raw as Record<string, unknown>;
  const fields = ['name', 'azimuth', 'elevation', 'distance', 'target', 'lens'];
  const unknown = Object.keys(record).filter((field) => !fields.includes(field));
  if (unknown.length > 0) {
    problems.push(`${at} has ${fields.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  // A point that is only a name, or has no angles, is the named viewpoint; its other fields, if any, are kept.
  const named = typeof record.name === 'string' ? VIEWPOINTS[record.name as keyof typeof VIEWPOINTS] : undefined;
  if (record.name !== undefined && typeof record.name !== 'string') {
    problems.push(`${at}: "name" is text`);
  }
  if (record.azimuth === undefined && record.elevation === undefined && named) {
    const rest = { ...record } as Partial<ViewPoint>;
    delete rest.name;
    return { ...named, ...rest, name: typeof record.name === 'string' ? record.name : undefined };
  }
  if (record.azimuth === undefined || record.elevation === undefined) {
    const known = record.azimuth === undefined ? 'azimuth' : 'elevation';
    problems.push(`${at}: a viewpoint has an azimuth and an elevation; "${known}" is missing`);
    return null;
  }
  const point: ViewPoint = {
    azimuth: number(record.azimuth, 0, -LIMITS.azimuth, LIMITS.azimuth, `${at}: azimuth`, problems),
    elevation: number(record.elevation, 30, -LIMITS.elevation, LIMITS.elevation, `${at}: elevation`, problems),
    distance: number(record.distance, 1, ...LIMITS.distance, `${at}: distance`, problems),
  };
  if (typeof record.name === 'string' && record.name.trim() !== '') {
    point.name = record.name.trim();
  }
  if (record.lens !== undefined) {
    point.lens = number(record.lens, BENCH_LENS, ...LIMITS.lens, `${at}: lens`, problems);
  }
  if (record.target !== undefined) {
    point.target = parseTarget(record.target, `${at}: target`, problems);
  }
  return point;
}

function parseTarget(raw: unknown, name: string, problems: string[]): ViewPoint['target'] {
  // A robot's key on its own means the robot.
  if (typeof raw === 'string') {
    return raw.trim() === '' ? (problems.push(`${name}: a robot's key is text`), undefined) : { robot: raw.trim() };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    problems.push(`${name} is a robot's key, { "robot": "<key>" } or { "at": { "x", "y", "z" } }`);
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  if (record.robot !== undefined && record.at !== undefined) {
    problems.push(`${name} is a robot or a place, not both; the robot was kept`);
  }
  const out: NonNullable<ViewPoint['target']> = {};
  if (record.robot !== undefined) {
    if (typeof record.robot === 'string' && record.robot.trim() !== '') {
      out.robot = record.robot.trim();
    } else {
      problems.push(`${name}: "robot" is the key of a robot on the bench`);
    }
  }
  if (record.at !== undefined && record.robot === undefined) {
    const at = record.at;
    if (typeof at === 'object' && at !== null && !Array.isArray(at) && ['x', 'y', 'z'].every((axis) => typeof (at as Record<string, unknown>)[axis] === 'number' && Number.isFinite((at as Record<string, number>)[axis]))) {
      const { x, y, z } = at as { x: number; y: number; z: number };
      out.at = { x, y, z };
    } else {
      problems.push(`${name}: "at" is a point in metres: { "x": 0, "y": 0, "z": 0 }`);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * What an orbit's robot targets name that is not on the bench, in words, one
 * line a point: the camera looks at the middle of the bench in its place, and
 * nothing said so. `robots` are the site's robots by their keys; a target may
 * name one with its site's id before it, as the scene does.
 */
export function targetsOffBench(orbit: Orbit, robots: ReadonlyArray<{ key: string; hidden?: boolean }>, site: string): string[] {
  const problems: string[] = [];
  orbit.points.forEach((point, index) => {
    const robot = point.target?.robot;
    if (robot === undefined) {
      return;
    }
    const found = robots.find((one) => one.key === robot || `${site}:${one.key}` === robot);
    const which = `point ${index}${point.name ? ` (${point.name})` : ''}`;
    if (!found) {
      const keys = robots.filter((one) => !one.hidden).map((one) => one.key);
      problems.push(
        `${which}: the target ${JSON.stringify(robot)} names no robot on the bench of site ${site}, so the camera looks at the middle of the bench there; its robots are ${keys.join(', ') || 'none'}`,
      );
    } else if (found.hidden) {
      problems.push(`${which}: the target ${JSON.stringify(robot)} is hidden on the bench, so the camera looks at the middle of the bench there`);
    }
  });
  return problems;
}

/** Where the camera is at a moment: a viewpoint between two of the orbit's, with how far it has got from the first towards the second. */
export interface CameraMoment {
  from: ViewPoint;
  to: ViewPoint;
  /** 0 while it rests on `from`, then from 0 to 1 over the move to `to`; it rests on `to` at 1. */
  along: number;
  /** The index of the point it rests on or leaves. */
  index: number;
  /** False once an orbit that does not repeat has come to its end. */
  moving: boolean;
}

/** The ease of a move: slow at both ends, quickest in the middle, and half way at half time. */
export const ease = (t: number): number => t * t * (3 - 2 * t);

/**
 * The camera's moment `seconds` into an orbit. The orbit rests on a point,
 * moves to the next, and goes round; an orbit of one point, or one told to
 * hold, rests on its first point for good.
 */
export function orbitMoment(orbit: Orbit, seconds: number): CameraMoment {
  const { points } = orbit;
  const dwell = Math.max(0, orbit.dwell);
  const travel = Math.max(0, orbit.travel);
  const count = points.length;
  // One point is held; so is an orbit that neither rests nor moves. A `dwell` of 0 with points to go to is no rest at
  // all: it once held the first point for good, though 0 was taken and nothing said so. The time before the orbit
  // begins, while the camera glides in to it (`BenchView.setOrbit`), is at the first point too.
  if (count === 1 || (dwell === 0 && travel === 0) || seconds < 0) {
    return { from: points[0]!, to: points[0]!, along: 0, index: 0, moving: false };
  }
  const forever = orbit.loop && orbit.repeat === 'forever';
  const laps = forever ? count : count - 1;
  const lap = dwell + travel;
  const whole = seconds;
  const step = Math.floor(whole / lap);
  if (!forever && step >= laps) {
    const last = points[Math.min(laps, count - 1)]!;
    return { from: last, to: last, along: 0, index: laps, moving: false };
  }
  const at = forever ? step % count : step;
  const into = whole - step * lap;
  const from = points[at]!;
  const to = points[(at + 1) % count]!;
  if (into < dwell) {
    return { from, to, along: 0, index: at, moving: false };
  }
  // A move that takes no time is over as soon as it begins.
  return { from, to, along: travel > 0 ? ease((into - dwell) / travel) : 1, index: at, moving: true };
}

/** The angle that turns from `from` to `to` by the shorter way, as a point's azimuth. */
export function turnBy(from: number, to: number): number {
  let delta = ((to - from) % 360 + 540) % 360 - 180;
  return from + delta;
}

/**
 * Where the camera stands and what it looks at, at a moment: azimuth,
 * elevation, distance and lens in between the two points. What it looks at
 * is said twice, as the place it looks at now and the one it comes to: the
 * same while it rests. A target that is a robot names it; the scene knows
 * where a robot is, and moves the look from one to the other as the camera
 * goes, so that it never jumps.
 */
export interface CameraPose extends ViewPoint {
  /** What it comes to look at; the same as `target` while it rests. */
  comingTo: ViewPoint['target'];
  /** How far the look has gone from `target` to `comingTo`: 0 while it rests. */
  along: number;
}

export function poseAt(moment: CameraMoment): CameraPose {
  const { from, to, along } = moment;
  const mix = (a: number, b: number): number => a + (b - a) * along;
  return {
    name: along < 0.5 ? from.name : to.name,
    azimuth: along === 0 ? from.azimuth : mix(from.azimuth, turnBy(from.azimuth, to.azimuth)),
    elevation: mix(from.elevation, to.elevation),
    distance: mix(from.distance, to.distance),
    lens: from.lens === undefined && to.lens === undefined ? undefined : mix(from.lens ?? BENCH_LENS, to.lens ?? BENCH_LENS),
    target: from.target,
    comingTo: along === 0 ? from.target : to.target,
    along,
  };
}

/** The orbit as JSON, as `parseOrbit` reads it and an agent writes it. */
export function orbitToJson(orbit: Orbit): Record<string, unknown> {
  return { ...orbit, points: orbit.points.map((point) => ({ ...point })) };
}
