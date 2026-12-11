/**
 * Cinematic shots: the names an agent may ask a view camera for, and the
 * orbits they make. A shot is a small vocabulary (a subject, how wide the
 * framing is, how far the camera goes round, how high it stands and how long
 * it takes) expanded here into the viewpoints `orbit.ts` walks. The distance
 * stays a multiple of the fit the scene computes from what is actually on the
 * bench, so a shot holds its subject whatever the bench turns out to be.
 */

import { BENCH_LENS, type Orbit, type ViewPoint } from './orbit.ts';

export type ShotName = 'establishing' | 'arc' | 'orbit' | 'close-up' | 'hero' | 'top-down' | 'dolly-in' | 'dolly-out' | 'crane' | 'profile';

/** How much of the view the subject fills: a multiple of the distance at which it just fits. */
export type Framing = 'wide' | 'medium' | 'close';

/** A shot as an agent asks for it. */
export interface Shot {
  shot: ShotName;
  /** "bench" for the whole bench (the default), or one robot: by its key, or as an agent wrote it, which may be its label. */
  subject?: string;
  /** How far round the subject the camera goes, in degrees: 10 to 360. */
  arc?: number;
  /** Degrees above the horizon, 0 to 89.5. */
  elevation?: number;
  /** The vertical angle the lens takes in, 10 to 120 degrees. */
  lens?: number;
  framing?: Framing;
  /** Seconds the camera rests on each viewpoint. */
  dwell?: number;
  /** Seconds a move between viewpoints takes. */
  travel?: number;
  /** Which way it goes round: clockwise (the default) or counterclockwise. */
  direction?: 'cw' | 'ccw';
}

export const SHOT_NAMES: readonly ShotName[] = ['establishing', 'arc', 'orbit', 'close-up', 'hero', 'top-down', 'dolly-in', 'dolly-out', 'crane', 'profile'];

/** The distance of each framing, as a multiple of the fit. */
export const FRAMINGS: Record<Framing, number> = { wide: 1.3, medium: 1, close: 0.5 };

const AZIMUTH = 30;
const LIMITS = { arc: [10, 360] as const, elevation: [0, 89.5] as const, lens: [10, 120] as const, dwell: [0, 3600] as const, travel: [0, 120] as const };

/** The target a shot looks at: the whole bench where no subject is named. */
function targetOf(subject: string | undefined): ViewPoint['target'] {
  return subject === undefined || subject === 'bench' ? undefined : { robot: subject };
}

function point(azimuth: number, elevation: number, distance: number, target: ViewPoint['target'], lens: number): ViewPoint {
  return { azimuth, elevation, distance, ...(target === undefined ? {} : { target }), lens };
}

/** One viewpoint set, held still: what a close-up, a plan or a profile is. */
function still(elevation: number, distance: number, target: ViewPoint['target'], lens: number, azimuth = AZIMUTH): Orbit {
  return { points: [point(azimuth, elevation, distance, target, lens)], dwell: 0, travel: 0, loop: false, repeat: 'once' };
}

/**
 * The viewpoints of an arc, each turn at most 90 degrees so that the camera
 * takes the way it was told and not the shorter way round. A full turn does
 * not repeat its first viewpoint: the orbit loops back to it.
 */
function around(start: number, degrees: number, direction: 'cw' | 'ccw', elevation: number, distance: number, target: ViewPoint['target'], lens: number): ViewPoint[] {
  const sign = direction === 'ccw' ? -1 : 1;
  const full = degrees >= 360;
  const turns = full ? 4 : Math.max(1, Math.ceil(degrees / 90));
  const count = full ? turns : turns + 1;
  const step = full ? 90 : degrees / turns;
  return Array.from({ length: count }, (_, index) => point(start + sign * step * index, elevation, distance, target, lens));
}

/** Three viewpoints round the front: the camera drifts from one side to the other and back. */
function threePoint(start: number, spread: number, elevation: number, distance: number, target: ViewPoint['target'], lens: number, dwell: number, travel: number): Orbit {
  return {
    points: [point(start - spread, elevation, distance, target, lens), point(start, elevation, distance, target, lens), point(start + spread, elevation, distance, target, lens)],
    dwell,
    travel,
    loop: true,
    repeat: 'forever',
  };
}

/** The orbit a shot makes, with the shot's own defaults filled in. */
export function orbitOfShot(shot: Shot): Orbit {
  const target = targetOf(shot.subject);
  const elevation = shot.elevation;
  const lens = shot.lens ?? BENCH_LENS;
  const distance = FRAMINGS[shot.framing ?? 'medium'];
  const dwell = shot.dwell;
  const travel = shot.travel;
  const direction = shot.direction ?? 'cw';
  switch (shot.shot) {
    case 'establishing':
      return threePoint(AZIMUTH, 35, elevation ?? 26, FRAMINGS[shot.framing ?? 'wide'], target, lens, dwell ?? 9, travel ?? 2.4);
    case 'hero':
      return threePoint(AZIMUTH, 25, elevation ?? 8, FRAMINGS[shot.framing ?? 'medium'], target, lens, dwell ?? 9, travel ?? 2.4);
    case 'arc': {
      const degrees = shot.arc ?? 90;
      return {
        points: around(AZIMUTH, degrees, direction, elevation ?? 30, distance, target, lens),
        dwell: dwell ?? (degrees >= 360 ? 3 : 2),
        travel: travel ?? 6,
        loop: degrees >= 360,
        repeat: degrees >= 360 ? 'forever' : 'once',
      };
    }
    case 'orbit': {
      const degrees = shot.arc ?? 360;
      return {
        points: around(AZIMUTH, degrees, direction, elevation ?? 30, distance, target, lens),
        dwell: dwell ?? 3,
        travel: travel ?? 6,
        loop: degrees >= 360,
        repeat: degrees >= 360 ? 'forever' : 'once',
      };
    }
    case 'close-up':
      return still(elevation ?? 22, FRAMINGS[shot.framing ?? 'close'], target, shot.lens ?? 45);
    case 'top-down':
      return still(elevation ?? 78, FRAMINGS[shot.framing ?? 'wide'], target, lens, 0);
    case 'profile':
      return still(elevation ?? 28, FRAMINGS[shot.framing ?? 'medium'], target, lens, 80);
    case 'dolly-in':
      return {
        points: [point(AZIMUTH, elevation ?? 30, FRAMINGS.wide, target, lens), point(AZIMUTH, elevation ?? 30, FRAMINGS.close, target, lens)],
        dwell: dwell ?? 2,
        travel: travel ?? 8,
        loop: false,
        repeat: 'once',
      };
    case 'dolly-out':
      return {
        points: [point(AZIMUTH, elevation ?? 30, FRAMINGS.close, target, lens), point(AZIMUTH, elevation ?? 30, FRAMINGS.wide, target, lens)],
        dwell: dwell ?? 2,
        travel: travel ?? 8,
        loop: false,
        repeat: 'once',
      };
    case 'crane':
      return {
        points: [point(AZIMUTH, 14, FRAMINGS.medium, target, lens), point(AZIMUTH, elevation ?? 62, FRAMINGS.medium, target, lens)],
        dwell: dwell ?? 2,
        travel: travel ?? 8,
        loop: false,
        repeat: 'once',
      };
  }
}

function number(value: unknown, fallback: number | undefined, [low, high]: readonly [number, number], name: string, problems: string[]): number | undefined {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) {
    problems.push(`${name} runs from ${low} to ${high}; ${JSON.stringify(value)} is not in it`);
    return fallback;
  }
  return value;
}

const FIELDS = ['shot', 'subject', 'arc', 'elevation', 'lens', 'framing', 'dwell', 'travel', 'direction'];

/** The shot as it is kept with a camera: the fields it was given, normalized. */
export function shotToJson(shot: Shot): Record<string, unknown> {
  return Object.fromEntries(Object.entries(shot).filter(([, value]) => value !== undefined));
}

/**
 * Reads a shot as an agent writes it: its name ("hero"), or an object naming
 * one with a subject, an arc, an elevation, a lens, a framing, times and a
 * direction. What is wrong is said and the shot's own default kept; a shot
 * that cannot be read at all is null.
 */
export function parseShot(value: unknown, problems: string[] = []): { shot: Shot; orbit: Orbit } | null {
  let name: unknown = value;
  let record: Record<string, unknown> = {};
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    record = value as Record<string, unknown>;
    name = record.shot;
    const unknown = Object.keys(record).filter((field) => !FIELDS.includes(field));
    if (unknown.length > 0) {
      problems.push(`a shot has ${FIELDS.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
    }
  } else if (typeof value !== 'string') {
    problems.push('a shot is its name, or an object with "shot" and its fields');
    return null;
  }
  if (typeof name !== 'string' || !SHOT_NAMES.includes(name as ShotName)) {
    problems.push(`${JSON.stringify(name)} is not a shot; the shots are ${SHOT_NAMES.join(', ')}`);
    return null;
  }
  const shot: Shot = { shot: name as ShotName };
  if (record.subject !== undefined) {
    if (typeof record.subject === 'string' && record.subject.trim() !== '') {
      shot.subject = record.subject.trim();
    } else {
      problems.push('"subject" is "bench", or a robot on the bench by its label or its key');
    }
  }
  if (record.framing !== undefined) {
    if (record.framing === 'wide' || record.framing === 'medium' || record.framing === 'close') {
      shot.framing = record.framing;
    } else {
      problems.push('"framing" is "wide", "medium" or "close"');
    }
  }
  if (record.direction !== undefined) {
    if (record.direction === 'cw' || record.direction === 'ccw') {
      shot.direction = record.direction;
    } else {
      problems.push('"direction" is "cw" or "ccw"');
    }
  }
  const arc = number(record.arc, undefined, LIMITS.arc, '"arc"', problems);
  const elevation = number(record.elevation, undefined, LIMITS.elevation, '"elevation"', problems);
  const lens = number(record.lens, undefined, LIMITS.lens, '"lens"', problems);
  const dwell = number(record.dwell, undefined, LIMITS.dwell, '"dwell"', problems);
  const travel = number(record.travel, undefined, LIMITS.travel, '"travel"', problems);
  if (arc !== undefined) {
    shot.arc = arc;
  }
  if (elevation !== undefined) {
    shot.elevation = elevation;
  }
  if (lens !== undefined) {
    shot.lens = lens;
  }
  if (dwell !== undefined) {
    shot.dwell = dwell;
  }
  if (travel !== undefined) {
    shot.travel = travel;
  }
  return { shot, orbit: orbitOfShot(shot) };
}
