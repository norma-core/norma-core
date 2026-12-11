import { aboutAxis, across, fromRollPitchYaw, send, turnBetween, unit, type Vec3 } from '../robot/kinematics.ts';

/**
 * Where a thing is, said the same way for a robot and a camera: what it is on,
 * where on that, and which way it is turned. Every frame is said alike, as an
 * origin with a y that is its up and a z that is its front:
 *
 * - the bench: the middle of its floor, x to the right, y up, z towards the
 *   operator;
 * - a robot: where its base meets what it is fixed to, y its up, z the way
 *   it faces, x its left (`RobotDevice.stand`);
 * - a link of a robot: the link's own frame, as its description has it, which
 *   moves with the link.
 *
 * A thing's own frame is its place: its origin at `at` (a robot's base, a
 * camera's lens), its y along `up` (its top) and its z along `front` (where it
 * faces; where a camera looks). A robot on a wall is a robot whose up points
 * out of the wall; on a ceiling, down; on a sphere, out from its middle.
 */

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** What a thing on nothing else is on. */
export const ON_BENCH = 'bench';

/** A place as it is said: anything left out is the default. */
export interface PlaceSaid {
  /** The bench, or a robot by its key. */
  on?: string;
  /** On a robot: one of its links by name, which the thing moves with; left out, the robot's own frame. */
  link?: string;
  /** Where its origin is, in metres in the frame of what it is on. */
  at?: Point;
  /** Where its top points, in that frame. */
  up?: Point;
  /** Where it faces, in that frame. */
  front?: Point;
}

/** A place as it is drawn: every part of it said or taken, its up and front unit long and square to each other. */
export interface Place {
  on: string;
  link: string | null;
  at: Point;
  up: Point;
  front: Point;
}

const ORIGIN: Point = { x: 0, y: 0, z: 0 };
const UP: Vec3 = [0, 1, 0];
const FRONT: Vec3 = [0, 0, 1];
const FIELDS = ['on', 'link', 'at', 'up', 'front'] as const;
/** Nothing is further than this from the origin of what it is on, in metres. */
const MOST_AT = 20;
const MAX_NAME = 64;
/** A place's directions are written to six places: enough for a hundredth of a millimetre at a metre, and no noise. */
const PLACES = 1e6;

const vec = (point: Point): Vec3 => [point.x, point.y, point.z];
const tidy = (value: number): number => Math.round(value * PLACES) / PLACES + 0;
const point = (vector: Vec3): Point => ({ x: tidy(vector[0]), y: tidy(vector[1]), z: tidy(vector[2]) });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether a key names a robot: a servo bus (`bus:…`) or a DOGZILLA (`dogzilla:…`). */
export const isRobotKey = (value: unknown): value is string =>
  typeof value === 'string' &&
  ((value.startsWith('bus:') && value.length > 'bus:'.length) || (value.startsWith('dogzilla:') && value.length > 'dogzilla:'.length));

/**
 * Up and front as they are drawn. What is said is kept; what is not is turned
 * with it the shortest way from upright and facing +z. Both said, the up is
 * kept and the front made square to it. Left out, both are the frame's own.
 * Turned right round, up about z and front about y: the other stays as it was.
 */
function turned(up: Point | undefined, front: Point | undefined): { up: Vec3; front: Vec3 } {
  if (up && front) {
    const top = unit(vec(up));
    return { up: top, front: unit(across(vec(front), top)) };
  }
  if (up) {
    const top = unit(vec(up));
    return { up: top, front: send(turnBetween(UP, top, FRONT), FRONT) };
  }
  if (front) {
    const ahead = unit(vec(front));
    return { up: send(turnBetween(FRONT, ahead, UP), UP), front: ahead };
  }
  return { up: UP, front: FRONT };
}

/** The place a said place comes to. `at` is where it is where the place does not say: the origin of what it is on, unless the caller knows better. */
export function placeOf(said: PlaceSaid, at: Point = ORIGIN): Place {
  const on = said.on ?? ON_BENCH;
  const { up, front } = turned(said.up, said.front);
  return { on, link: on === ON_BENCH ? null : (said.link ?? null), at: { ...(said.at ?? at) }, up: point(up), front: point(front) };
}

/** A point said as { "x", "y", "z" }: undefined, and a problem said, where it is not one. */
function pointOf(value: unknown): Point | undefined {
  if (!isRecord(value) || Object.keys(value).some((key) => key !== 'x' && key !== 'y' && key !== 'z')) {
    return undefined;
  }
  const { x, y, z } = value;
  return typeof x === 'number' && typeof y === 'number' && typeof z === 'number' && [x, y, z].every(Number.isFinite) ? { x, y, z } : undefined;
}

/** The words that refuse a place written as the console wrote it before, with the same place written as it is now. */
function writtenNow(said: PlaceSaid): string {
  return `a place says what it is on ("on"), where ("at") and which way it is turned ("up", "front"), each a point { "x", "y", "z" }; written so, this one is ${JSON.stringify(said)}`;
}

/** How a place was written before: x, z and yaw on the floor, and for a camera on a stand a height and a tilt. */
function oldPlace(value: Record<string, unknown>, camera: boolean): PlaceSaid {
  const number = (field: string, otherwise: number): number => (typeof value[field] === 'number' && Number.isFinite(value[field]) ? (value[field] as number) : otherwise);
  const yaw = number('yaw', 0);
  // A camera stood 0.3 m up where nothing said how high, and a robot on the floor.
  const height = number('y', camera ? 0.3 : 0);
  const pitch = number('pitch', 0);
  const turn = aboutAxis(UP, yaw);
  // Turned about the upright by yaw, and a camera tilted down by pitch before that.
  const front = send(turn, [0, -Math.sin(pitch), Math.cos(pitch)]);
  const up = send(turn, [0, Math.cos(pitch), Math.sin(pitch)]);
  const said: PlaceSaid = { at: point([number('x', 0), height, number('z', 0)]) };
  if (pitch !== 0) {
    said.up = point(up);
  }
  if (yaw !== 0 || pitch !== 0) {
    said.front = point(front);
  }
  return said;
}

/** How a camera on a robot was written before: the robot it was on, and a mount on one of its links turned by roll, pitch and yaw. */
export function oldMount(mountedOn: unknown, mount: unknown): PlaceSaid | null {
  if (!isRobotKey(mountedOn)) {
    return null;
  }
  const said: PlaceSaid = { on: mountedOn };
  if (isRecord(mount)) {
    if (typeof mount.link === 'string' && mount.link.trim() !== '') {
      said.link = mount.link.trim();
    }
    const at = pointOf(mount.at);
    if (at) {
      said.at = at;
    }
    const rpy = isRecord(mount.rpy) ? mount.rpy : null;
    if (rpy && [rpy.roll, rpy.pitch, rpy.yaw].every((angle) => typeof angle === 'number' && Number.isFinite(angle)) && (rpy.roll !== 0 || rpy.pitch !== 0 || rpy.yaw !== 0)) {
      const turn = fromRollPitchYaw([rpy.roll as number, rpy.pitch as number, rpy.yaw as number]);
      said.up = point(send(turn, UP));
      said.front = point(send(turn, FRONT));
    }
  }
  return said;
}

/** A place written as the console wrote it before, written as it is now; null where it was not written so. */
export function placeFromOld(value: unknown, camera: boolean): PlaceSaid | null {
  return isRecord(value) && ['x', 'z', 'yaw', 'pitch'].some((field) => field in value) ? oldPlace(value, camera) : null;
}

/**
 * Checks a place as it is said: returns what is right in it, and says what is
 * not, in words that say what would be. Whether a robot it names is on the
 * bench, and has the link it names, is for whoever knows the bench.
 */
export function readPlace(value: unknown, problems: string[], camera = false): PlaceSaid | undefined {
  if (!isRecord(value)) {
    problems.push('a place is { "on", "link", "at", "up", "front" }, each of which may be left out');
    return undefined;
  }
  const old = placeFromOld(value, camera);
  if (old) {
    problems.push(writtenNow(old));
    return undefined;
  }
  const said: PlaceSaid = {};
  const before = problems.length;
  for (const [field, content] of Object.entries(value)) {
    if (!(FIELDS as readonly string[]).includes(field)) {
      problems.push(`"${field}" is not something a place says; it says ${FIELDS.map((name) => `"${name}"`).join(', ')}`);
    } else if (field === 'on') {
      if (content === ON_BENCH || isRobotKey(content)) {
        said.on = content as string;
      } else {
        problems.push(`"on" is "bench", or the key of a robot on the bench ("bus:…", "dogzilla:…"): a thing is on the bench, or on a robot`);
      }
    } else if (field === 'link') {
      if (typeof content === 'string' && content.trim() !== '' && content.length <= MAX_NAME) {
        said.link = content.trim();
      } else {
        problems.push('"link" is the name of a link of the robot the thing is on, as bench.describe lists its links');
      }
    } else if (field === 'at') {
      const at = pointOf(content);
      if (at && [at.x, at.y, at.z].every((metres) => Math.abs(metres) <= MOST_AT)) {
        said.at = at;
      } else {
        problems.push(`"at" is { "x", "y", "z" } in metres from the origin of what the thing is on, each no further from 0 than ${MOST_AT}`);
      }
    } else {
      const direction = pointOf(content);
      if (direction && Math.hypot(direction.x, direction.y, direction.z) > 1e-6) {
        said[field as 'up' | 'front'] = direction;
      } else {
        problems.push(`"${field}" is a direction { "x", "y", "z" }, not all of them 0, in the frame of what the thing is on`);
      }
    }
  }
  if (said.link !== undefined && !isRobotKey(said.on)) {
    problems.push('"link" names a link of the robot the thing is on: say "on" with the robot\'s key');
  }
  if (said.up && said.front && Math.hypot(...across(unit(vec(said.front)), unit(vec(said.up)))) < 1e-3) {
    problems.push('"up" and "front" lie along one line: the front has to point some way across the up');
  }
  return problems.length > before ? undefined : said;
}

/** Six directions of a frame, by what each is called there: the bench's, a robot's own, a link's. */
const NAMES = {
  bench: ['right', 'left', 'up', 'down', 'towards the operator', 'away from the operator'],
  robot: ["to the robot's left", "to the robot's right", "along the robot's up", "against the robot's up", 'the way the robot faces', 'away from the way the robot faces'],
  link: ["along the link's +x", "along the link's -x", "along the link's +y", "along the link's -y", "along the link's +z", "along the link's -z"],
} as const;
const AXES: readonly Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/** A direction in words: the axis of the frame it lies along, to within a degree or so, or its numbers. */
function directionWords(direction: Point, frame: keyof typeof NAMES): string {
  const along = AXES.findIndex((axis) => axis[0] * direction.x + axis[1] * direction.y + axis[2] * direction.z > 0.9998);
  return along >= 0 ? NAMES[frame][along]! : `(${direction.x.toFixed(2)}, ${direction.y.toFixed(2)}, ${direction.z.toFixed(2)})`;
}

const METRES = (at: Point, digits: number): string => `x ${at.x.toFixed(digits)} m, y ${at.y.toFixed(digits)} m, z ${at.z.toFixed(digits)} m`;

/** A place in words, for a person or an agent to check against the bench as it really is. `named` says a robot's key as the bench calls it. */
export function placeWords(place: Place, named: (key: string) => string = (key) => key): string {
  const frame = place.on === ON_BENCH ? 'bench' : place.link === null ? 'robot' : 'link';
  const where = frame === 'bench' ? 'on the bench' : frame === 'robot' ? `on ${named(place.on)}` : `on ${named(place.on)}'s link ${place.link}`;
  const top = directionWords(place.up, frame);
  const standing = frame !== 'link' && place.up.y > 0.9998 ? 'upright' : `its top ${top}`;
  return `${where} at ${METRES(place.at, frame === 'bench' ? 2 : 3)}, ${standing}, facing ${directionWords(place.front, frame)}`;
}
