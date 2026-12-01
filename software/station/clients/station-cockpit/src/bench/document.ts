import { article, defaultLabel, defaultPlacements, guessBus, type Placement } from './defaults.ts';
import { streamOf, type BusFacts, type CameraFacts, type StationFacts } from './facts.ts';
import { deviceForModel, MODELS, roleByVoltage, type Origin, type Role, type RobotModel } from './models.ts';
import type { RobotDevice } from '../robot/identify.ts';

/**
 * The bench: what is on it, and what a person or an agent has said about that.
 *
 * The station says what is there; the defaults say what each thing is taken to
 * be; the configuration says what it really is, and wins wherever it speaks.
 * Every fact about a resolved thing remembers which of the three it came from,
 * so it can be read back as "this was given, that was assumed" and corrected
 * one operation at a time. Nothing here needs a station, a window or Svelte.
 */

export interface ThingConfig {
  model?: RobotModel | 'unknown' | 'none';
  role?: Role;
  label?: string;
  place?: Placement;
  /** Which motor drives each joint, in the order of the robot's description. Motor k drives joint k unless said otherwise. */
  jointMotors?: number[];
  hidden?: boolean;
}

/**
 * About where on a robot something is fixed: in the frame of one of the links
 * of its description. The frame is the link's own: x, y and z as the
 * description turns them, which turns with the joint that moves the link.
 */
export interface MountConfig {
  /** The link, by its name in the robot's description; the base link, which every other hangs from, where none is named. */
  link?: string;
  /** Where on the link, in metres: for a camera, its lens. */
  at?: { x: number; y: number; z: number };
  /** How it is turned from the link's frame, in radians. A camera looks along the +z of its own frame, with +y up. */
  rpy?: { roll: number; pitch: number; yaw: number };
}

export interface CameraConfig {
  label?: string;
  /** The robot a camera is fixed to, by its key; null for none. */
  mountedOn?: string | null;
  /** About where on that robot; null says nothing about it, which is the base link. */
  mount?: MountConfig | null;
  /**
   * Where it stands on the bench, for a camera fixed to no robot. Besides a
   * robot's place it may say how high the camera is (`y`, in metres above the
   * floor) and how far it is tilted down (`pitch`, in radians).
   */
  place?: Placement & { y?: number; pitch?: number };
  hidden?: boolean;
}

/** One robot drives another, as a leader does the arm that follows it. */
export interface LinkConfig {
  from: string;
  to: string;
}

export interface BenchConfig {
  version: 1;
  things: Record<string, ThingConfig>;
  cameras: Record<string, CameraConfig>;
  links: LinkConfig[];
}

export const EMPTY_BENCH: BenchConfig = { version: 1, things: {}, cameras: {}, links: [] };

/** How a thing on the bench is named in the configuration: a robot by its bus, a camera by its queue. */
export const ROBOT_PREFIX = 'bus:';
export const robotKey = (bus: Pick<BusFacts, 'key'>): string => `bus:${bus.key}`;
export const cameraKey = (camera: Pick<CameraFacts, 'id'>): string => `camera:${camera.id}`;

/** One change, as data, so that a person, a script or an agent makes it the same way. */
export type Operation =
  | { op: 'set'; key: string; change: ThingConfig }
  | { op: 'remove'; key: string }
  | { op: 'setCamera'; key: string; change: CameraConfig }
  | { op: 'removeCamera'; key: string }
  | { op: 'link'; from: string; to: string }
  | { op: 'unlink'; from: string; to: string }
  | { op: 'reset' };

export interface ResolvedRobot {
  key: string;
  bus: BusFacts;
  model: RobotModel | 'unknown' | 'none';
  role: Role | null;
  /** High where every servo of the model answers; low where the bus shows fewer, or no known model. */
  confidence: 'high' | 'low';
  label: string;
  place: Placement;
  jointMotors: number[];
  hidden: boolean;
  /** The console's description of the robot, where it has one for this model and role. */
  device: RobotDevice | null;
  /** What the reading of the bus was made of. */
  because: string;
  origins: { model: Origin; role: Origin; label: Origin; place: Origin };
}

export interface ResolvedMount {
  /** Null where the console has no description of the robot, so does not know its links. */
  link: string | null;
  at: { x: number; y: number; z: number };
  rpy: { roll: number; pitch: number; yaw: number };
}

/** Where a camera stands on the bench. */
export interface CameraPlace extends Placement {
  /** How high its lens is above the floor, in metres. */
  y: number;
  /** How far it is tilted down, in radians. */
  pitch: number;
}

export interface ResolvedCamera {
  key: string;
  camera: CameraFacts;
  label: string;
  /** The robot it is fixed to, by its key; null for one that stands on the bench, or nowhere. */
  mountedOn: string | null;
  /** About where on that robot: its base link's origin, turned as the link is, where nothing says. */
  mount: ResolvedMount;
  /** Where it stands on the bench; null for one on a robot, and for one nothing places. */
  place: CameraPlace | null;
  hidden: boolean;
  origins: { label: Origin; mountedOn: Origin; mount: Origin; place: Origin; height: Origin; pitch: Origin };
}

export interface ResolvedLink {
  from: string;
  to: string;
}

/** Something worth saying about the bench, in words: an `error` cannot be right, a `warn` probably is not, an `info` was assumed. */
export interface Note {
  level: 'info' | 'warn' | 'error';
  /** What it is about: a thing's key, or the bench. */
  about: string;
  text: string;
}

export interface ResolvedBench {
  robots: ResolvedRobot[];
  cameras: ResolvedCamera[];
  links: ResolvedLink[];
  notes: Note[];
}

const THING_FIELDS = new Set(['model', 'role', 'label', 'place', 'jointMotors', 'hidden']);
const CAMERA_FIELDS = new Set(['label', 'mountedOn', 'mount', 'place', 'hidden']);
const MAX_LABEL = 64;
/** Nothing on a bench is further from its middle than this, in metres. */
const MAX_OFFSET = 20;
/** Nothing is fixed this far from the link it is fixed to, in metres. */
const MAX_AT = 5;
/** No turn given in radians is further than this from no turn: a little more than a whole circle either way. */
const MOST_ANGLE = 6.5;
/** How high a camera stands where nothing says how high, in metres: on a small stand, on the table. */
export const STAND_HEIGHT = 0.3;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keyOf(value: unknown, prefix: 'bus:' | 'camera:'): string | null {
  return typeof value === 'string' && value.startsWith(prefix) && value.length > prefix.length ? value : null;
}

function placementOf(value: unknown, problems: string[]): Placement | undefined {
  if (!isRecord(value)) {
    problems.push('a place needs x, z and yaw');
    return undefined;
  }
  for (const axis of ['x', 'z', 'yaw']) {
    const number = value[axis];
    if (typeof number !== 'number' || !Number.isFinite(number)) {
      problems.push(`a place's ${axis} is not a number`);
      return undefined;
    }
    if (axis !== 'yaw' && Math.abs(number) > MAX_OFFSET) {
      problems.push(`a place's ${axis} is further than ${MAX_OFFSET} m from the middle of the bench`);
      return undefined;
    }
  }
  return { x: value.x as number, z: value.z as number, yaw: value.yaw as number };
}

/** The numbers a mount is placed and turned by: each of `fields`, where each is a finite number no further from nought than `most`; one problem for the lot where any is not. */
function numbersOf<F extends string>(value: unknown, fields: readonly F[], what: string, most: number, problems: string[]): Record<F, number> | undefined {
  if (!isRecord(value)) {
    problems.push(`a mount's "${what}" needs ${fields.join(', ')}`);
    return undefined;
  }
  for (const field of fields) {
    const number = value[field];
    if (typeof number !== 'number' || !Number.isFinite(number) || Math.abs(number) > most) {
      problems.push(`a mount's "${what}" needs ${fields.join(', ')}, each a number no further from zero than ${most}`);
      return undefined;
    }
  }
  return Object.fromEntries(fields.map((field) => [field, value[field]])) as Record<F, number>;
}

/**
 * Checks what is said about where on a robot something is fixed. Undefined
 * where nothing is said (not an object, or an empty one), null where what is
 * said is to say nothing.
 */
function mountOf(value: unknown, problems: string[]): MountConfig | null | undefined {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    problems.push('a mount is described by an object: { "link", "at", "rpy" }');
    return undefined;
  }
  const out: MountConfig = {};
  for (const [field, content] of Object.entries(value)) {
    if (field === 'link') {
      if (typeof content === 'string' && content.trim().length > 0 && content.length <= MAX_LABEL) {
        out.link = content.trim();
      } else {
        problems.push('a mount\'s "link" is the name of a link of the robot\'s description');
      }
    } else if (field === 'at') {
      out.at = numbersOf(content, ['x', 'y', 'z'], 'at', MAX_AT, problems);
    } else if (field === 'rpy') {
      out.rpy = numbersOf(content, ['roll', 'pitch', 'yaw'], 'rpy', MOST_ANGLE, problems);
    } else {
      problems.push(`"${field}" is not something a mount is described by`);
    }
  }
  // An object that says nothing is nothing said.
  return Object.keys(out).length === 0 ? undefined : out;
}

/** Where a camera that is not on a robot stands: its place, with how high it is and how far it is tilted where anything says. */
function cameraPlaceOf(value: unknown, problems: string[]): CameraConfig['place'] | undefined {
  const place = placementOf(value, problems);
  if (!place) {
    return undefined;
  }
  const out: NonNullable<CameraConfig['place']> = { ...place };
  for (const field of ['y', 'pitch'] as const) {
    const number = isRecord(value) ? value[field] : undefined;
    if (number === undefined) {
      continue;
    }
    const least = field === 'y' ? 0 : -MOST_ANGLE;
    const most = field === 'y' ? MAX_OFFSET : MOST_ANGLE;
    if (typeof number !== 'number' || !Number.isFinite(number) || number < least || number > most) {
      problems.push(field === 'y' ? `a camera's "y" is its height above the floor, in metres, from 0 to ${most}` : `a camera's "pitch" is how far it is tilted down, in radians, from ${least} to ${most}`);
      return undefined;
    }
    out[field] = number;
  }
  return out;
}

function labelOf(value: unknown, problems: string[]): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_LABEL) {
    return value.trim();
  }
  problems.push(`a label is text, up to ${MAX_LABEL} characters`);
  return undefined;
}

function flagOf(field: string, value: unknown, problems: string[]): boolean | undefined {
  if (typeof value === 'boolean') {
    return value;
  }
  problems.push(`"${field}" is true or false`);
  return undefined;
}

/** Checks what is said about a robot: returns what is right in it, and says what is not. */
export function thingProblems(value: unknown, problems: string[]): ThingConfig {
  if (!isRecord(value)) {
    problems.push('a robot is described by an object');
    return {};
  }
  const out: ThingConfig = {};
  for (const [field, content] of Object.entries(value)) {
    if (!THING_FIELDS.has(field)) {
      problems.push(`"${field}" is not something a robot is described by`);
    } else if (field === 'model') {
      if (content === 'unknown' || content === 'none' || (typeof content === 'string' && content in MODELS)) {
        out.model = content as ThingConfig['model'];
      } else {
        problems.push(`"${String(content)}" is not a robot the console knows`);
      }
    } else if (field === 'role') {
      if (content === 'leader' || content === 'follower' || content === 'standalone') {
        out.role = content;
      } else {
        problems.push(`"${String(content)}" is not a role: leader, follower or standalone`);
      }
    } else if (field === 'label') {
      out.label = labelOf(content, problems);
    } else if (field === 'place') {
      out.place = placementOf(content, problems);
    } else if (field === 'jointMotors') {
      const motors = Array.isArray(content) ? content : [];
      if (motors.length > 0 && motors.every((id) => Number.isInteger(id) && (id as number) > 0) && new Set(motors).size === motors.length) {
        out.jointMotors = motors as number[];
      } else {
        problems.push('jointMotors is a list of motor ids, whole numbers above zero, none twice');
      }
    } else {
      out.hidden = flagOf(field, content, problems);
    }
  }
  return out;
}

/** Checks what is said about a camera. Whether a mount names a link its robot has is for `applyOperations`, which knows the robot. */
export function cameraProblems(value: unknown, problems: string[]): CameraConfig {
  if (!isRecord(value)) {
    problems.push('a camera is described by an object');
    return {};
  }
  const out: CameraConfig = {};
  for (const [field, content] of Object.entries(value)) {
    if (!CAMERA_FIELDS.has(field)) {
      problems.push(`"${field}" is not something a camera is described by`);
    } else if (field === 'label') {
      out.label = labelOf(content, problems);
    } else if (field === 'mountedOn') {
      if (content === null || keyOf(content, 'bus:') !== null) {
        out.mountedOn = content as string | null;
      } else {
        problems.push('mountedOn is the key of a robot, or null');
      }
    } else if (field === 'mount') {
      const mount = mountOf(content, problems);
      if (mount !== undefined) {
        out.mount = mount;
      }
    } else if (field === 'place') {
      out.place = cameraPlaceOf(content, problems);
    } else {
      out.hidden = flagOf(field, content, problems);
    }
  }
  return out;
}

/** A record without the key, when there is nothing right in the value for it. */
function without(record: Record<string, unknown>, key: string): Record<string, unknown> {
  const copy = { ...record };
  delete copy[key];
  return copy;
}

/**
 * Makes the operations, one after the other, and says in words which could
 * not be made. One that could not is skipped whole; the rest stand.
 *
 * `linksOf` says which links the description of a robot has, where the
 * console knows it; a mount naming another is not made.
 */
export function applyOperations(
  config: BenchConfig,
  operations: readonly unknown[],
  linksOf: (robot: string) => readonly string[] | null = () => null,
): { config: BenchConfig; problems: string[] } {
  const problems: string[] = [];
  let things: Record<string, ThingConfig> = { ...config.things };
  let cameras: Record<string, CameraConfig> = { ...config.cameras };
  let links = config.links.slice();
  for (const [index, raw] of operations.entries()) {
    const at = `operation ${index + 1}`;
    if (!isRecord(raw)) {
      problems.push(`${at} is not an operation`);
      continue;
    }
    switch (raw.op) {
      case 'reset':
        things = {};
        cameras = {};
        links = [];
        break;
      case 'set':
      case 'setCamera': {
        const key = keyOf(raw.key, raw.op === 'set' ? 'bus:' : 'camera:');
        if (key === null) {
          problems.push(`${at}: "key" is not the key of a ${raw.op === 'set' ? 'robot' : 'camera'}`);
          break;
        }
        const fields: string[] = [];
        const change = raw.op === 'set' ? thingProblems(raw.change, fields) : cameraProblems(raw.change, fields);
        if (fields.length > 0 || Object.keys(change).length === 0) {
          problems.push(`${at}: ${fields.length > 0 ? fields.join('; ') : 'nothing is said about it'}`);
          break;
        }
        if (raw.op === 'set') {
          things = { ...things, [key]: { ...things[key], ...change } };
        } else {
          const said = change as CameraConfig;
          if (said.mount) {
            // A mount says where on a robot the camera is: it has to be on one, and the link has to be one the robot has.
            const robot = said.mountedOn !== undefined ? said.mountedOn : (cameras[key]?.mountedOn ?? null);
            if (robot === null) {
              problems.push(`${at}: a mount says where on a robot the camera is; say "mountedOn" with it, or before it`);
              break;
            }
            const known = linksOf(robot);
            if (said.mount.link !== undefined && known && !known.includes(said.mount.link)) {
              problems.push(`${at}: ${robot}'s description has no link "${said.mount.link}"; its links are ${known.join(', ')}`);
              break;
            }
          }
          cameras = { ...cameras, [key]: { ...cameras[key], ...said } };
        }
        break;
      }
      case 'remove':
      case 'removeCamera': {
        const key = keyOf(raw.key, raw.op === 'remove' ? 'bus:' : 'camera:');
        if (key === null) {
          problems.push(`${at}: "key" is not the key of a ${raw.op === 'remove' ? 'robot' : 'camera'}`);
          break;
        }
        if (raw.op === 'remove') {
          things = without(things, key) as Record<string, ThingConfig>;
        } else {
          cameras = without(cameras, key) as Record<string, CameraConfig>;
        }
        break;
      }
      case 'link':
      case 'unlink': {
        const from = keyOf(raw.from, 'bus:');
        const to = keyOf(raw.to, 'bus:');
        if (from === null || to === null || from === to) {
          problems.push(`${at}: a link goes from one robot's key to another's`);
          break;
        }
        const same = (link: LinkConfig) => link.from === from && link.to === to;
        links = raw.op === 'link' ? (links.some(same) ? links : [...links, { from, to }]) : links.filter((link) => !same(link));
        break;
      }
      default:
        problems.push(`${at}: "${String(raw.op)}" is not an operation`);
    }
  }
  return { config: { version: 1, things, cameras, links }, problems };
}

/** Reads a configuration from JSON, as kept or as written by hand. What is wrong in it is left out and said. */
export function parseBench(value: unknown): { config: BenchConfig; problems: string[] } {
  if (!isRecord(value)) {
    return { config: EMPTY_BENCH, problems: ['the configuration is not an object'] };
  }
  const problems: string[] = value.version === 1 ? [] : ['the configuration is not version 1'];
  const things: Record<string, ThingConfig> = {};
  if (isRecord(value.things)) {
    for (const [key, thing] of Object.entries(value.things)) {
      if (keyOf(key, 'bus:') === null) {
        problems.push(`"${key}" is not the key of a robot`);
      } else {
        const checked = thingProblems(thing, problems);
        if (Object.keys(checked).length > 0) {
          things[key] = checked;
        }
      }
    }
  }
  const cameras: Record<string, CameraConfig> = {};
  if (isRecord(value.cameras)) {
    for (const [key, camera] of Object.entries(value.cameras)) {
      if (keyOf(key, 'camera:') === null) {
        problems.push(`"${key}" is not the key of a camera`);
      } else {
        const checked = cameraProblems(camera, problems);
        if (Object.keys(checked).length > 0) {
          cameras[key] = checked;
        }
      }
    }
  }
  const links: LinkConfig[] = [];
  if (Array.isArray(value.links)) {
    const made = applyOperations(
      EMPTY_BENCH,
      value.links.map((link) => ({ op: 'link', from: isRecord(link) ? link.from : null, to: isRecord(link) ? link.to : null })),
    );
    links.push(...made.config.links);
    problems.push(...made.problems);
  }
  return { config: { version: 1, things, cameras, links }, problems };
}

/** Whether the station's mirroring names a bus: by its port or by its adapter. */
function namedBy(bus: BusFacts, uniqueId: string): boolean {
  return uniqueId === bus.port || uniqueId === bus.adapter || uniqueId === bus.key;
}

/** Puts the station, the defaults and the configuration together. `seen` is the motor ids each bus has shown, by bus. */
export function resolveBench(facts: StationFacts, config: BenchConfig, seen: ReadonlyMap<string, ReadonlySet<number>> = new Map()): ResolvedBench {
  const notes: Note[] = [];
  const buses = facts.servoDevices.flatMap((device) => device.buses);
  const guesses = new Map(buses.map((bus) => [bus.key, guessBus(bus, seen.get(bus.key))] as const));
  const places = defaultPlacements(buses.map((bus) => ({ key: robotKey(bus), role: guesses.get(bus.key)!.role })));

  // Two things taken for the same robot are told apart by a number.
  const counts = new Map<string, number>();
  for (const bus of buses) {
    const guess = guesses.get(bus.key)!;
    const kind = `${guess.model}/${guess.role ?? ''}`;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const numbered = new Map<string, number>();

  const robots: ResolvedRobot[] = buses.map((bus) => {
    const key = robotKey(bus);
    const guess = guesses.get(bus.key)!;
    const said = config.things[key] ?? {};
    const kind = `${guess.model}/${guess.role ?? ''}`;
    const index = numbered.get(kind) ?? 0;
    numbered.set(kind, index + 1);
    const model = said.model ?? guess.model;
    const fromStation = facts.mirroring.find((entry) => namedBy(bus, entry.uniqueId))?.mode ?? null;
    const stationRole = fromStation === 'leader' || fromStation === 'follower' ? fromStation : null;
    const assumed: Role | null = model === 'lamp' ? 'standalone' : model === 'so101' || model === 'elrobot' ? roleByVoltage(bus.voltageDecivolts) : null;
    const role = said.role ?? stationRole ?? assumed;
    const device = deviceForModel(model, role);
    return {
      key,
      bus,
      model,
      role,
      confidence: guess.confidence,
      label: said.label ?? defaultLabel({ model, role }, counts.get(kind) ?? 1, index),
      place: said.place ?? places.get(key) ?? { x: 0, z: 0, yaw: 0 },
      jointMotors: said.jointMotors ?? (device ? device.motors.map((_, joint) => joint + 1) : bus.motors.map((motor) => motor.id)),
      hidden: said.hidden ?? false,
      device,
      because: guess.because,
      origins: {
        model: said.model !== undefined ? 'config' : 'default',
        role: said.role !== undefined ? 'config' : stationRole ? 'station' : 'default',
        label: said.label !== undefined ? 'config' : 'default',
        place: said.place !== undefined ? 'config' : 'default',
      },
    };
  });
  const robotByKey = new Map(robots.map((robot) => [robot.key, robot]));

  const cameraCounts = new Map<string, number>();
  const cameras: ResolvedCamera[] = facts.cameras.map((camera) => {
    const said = config.cameras[cameraKey(camera)] ?? {};
    const index = cameraCounts.get(camera.type) ?? 0;
    cameraCounts.set(camera.type, index + 1);
    // On the robot named, where one is; standing on the bench otherwise, where anything places it.
    const mountedOn = said.mountedOn === undefined ? null : said.mountedOn;
    const onBench = mountedOn === null && said.place !== undefined;
    return {
      key: cameraKey(camera),
      camera,
      label: said.label ?? `${streamOf(camera) === 'thermal' ? 'Thermal' : 'Camera'} ${index + 1}`,
      mountedOn,
      mount: {
        link: said.mount?.link ?? robotByKey.get(mountedOn ?? '')?.device?.links[0] ?? null,
        at: said.mount?.at ?? { x: 0, y: 0, z: 0 },
        rpy: said.mount?.rpy ?? { roll: 0, pitch: 0, yaw: 0 },
      },
      // How high a camera stands, and how far it is tilted, nothing on a station says: the defaults are the console's, and say so.
      place: onBench && said.place ? { x: said.place.x, z: said.place.z, yaw: said.place.yaw, y: said.place.y ?? STAND_HEIGHT, pitch: said.place.pitch ?? 0 } : null,
      hidden: said.hidden ?? false,
      origins: {
        label: said.label !== undefined ? 'config' : 'default',
        mountedOn: said.mountedOn !== undefined ? 'config' : 'default',
        mount: said.mount !== undefined && said.mount !== null ? 'config' : 'default',
        place: onBench ? 'config' : 'default',
        height: onBench && said.place?.y !== undefined ? 'config' : 'default',
        pitch: onBench && said.place?.pitch !== undefined ? 'config' : 'default',
      },
    };
  });

  const links: ResolvedLink[] = [];
  for (const { from, to } of config.links) {
    if (robotByKey.has(from) && robotByKey.has(to)) {
      links.push({ from, to });
    } else {
      notes.push({ level: 'error', about: 'bench', text: `the link from ${from} to ${to} names a robot that is not on the bench` });
    }
  }
  for (const key of Object.keys(config.things)) {
    if (!robotByKey.has(key)) {
      notes.push({ level: 'warn', about: key, text: 'the configuration describes a robot the station does not report; it is kept for when it does' });
    }
  }
  for (const key of Object.keys(config.cameras)) {
    if (!cameras.some((camera) => camera.key === key)) {
      notes.push({ level: 'warn', about: key, text: 'the configuration describes a camera the station does not report; it is kept for when it does' });
    }
  }
  for (const camera of cameras) {
    const said = config.cameras[camera.key];
    const robot = camera.mountedOn === null ? null : (robotByKey.get(camera.mountedOn) ?? null);
    if (camera.mountedOn !== null && !robot) {
      notes.push({ level: 'error', about: camera.key, text: `${camera.label} is said to be mounted on ${camera.mountedOn}, which is not a robot on the bench` });
    }
    // A mount is checked when it is made; this is one kept from before, or made before the robot was known for what it is.
    if (robot?.device && said?.mount?.link !== undefined && said.mount.link !== null && !robot.device.links.includes(said.mount.link)) {
      notes.push({ level: 'error', about: camera.key, text: `${camera.label} is said to be mounted on ${robot.label}'s link "${said.mount.link}", which its description does not have; its links are ${robot.device.links.join(', ')}` });
    }
    if (robot && said?.place !== undefined) {
      notes.push({ level: 'warn', about: camera.key, text: `${camera.label} is said to stand on the bench and to be mounted on ${robot.label}: it is taken to be on the robot` });
    }
    if (camera.mountedOn === null && camera.place === null) {
      notes.push({ level: 'info', about: camera.key, text: `nothing says where ${camera.label} is: it is shown live, and is not on the bench` });
    }
  }
  for (const robot of robots) {
    const name = `${robot.label} (${robot.bus.port})`;
    if (robot.model === 'unknown') {
      notes.push({ level: 'warn', about: robot.key, text: `${name}: ${robot.because}` });
    } else if (robot.confidence === 'low') {
      notes.push({ level: 'warn', about: robot.key, text: `${name}: taken for ${article(MODELS[robot.model as RobotModel].label)} ${MODELS[robot.model as RobotModel].label} from the servos it has shown before, but ${robot.because}` });
    }
    if (robot.model === 'so101' || robot.model === 'elrobot') {
      if (robot.role === null) {
        notes.push({ level: 'info', about: robot.key, text: `${name}: no voltage reading yet, so whether it is a leader or a follower is not known` });
      }
      const missing = robot.jointMotors.filter((id) => !robot.bus.motors.some((motor) => motor.id === id));
      if (missing.length > 0) {
        notes.push({ level: 'warn', about: robot.key, text: `${name}: no servo answers for motor ${missing.join(', ')}; the joints it drives hang still` });
      }
    }
  }
  const uncalibrated = robots.filter((robot) => robot.model !== 'none').flatMap((robot) => robot.bus.motors).filter((motor) => !motor.range.calibrated).length;
  if (uncalibrated > 0) {
    notes.push({ level: 'info', about: 'bench', text: `${uncalibrated} servos report no range of their own; each is taken to run over its whole turn` });
  }
  for (const entry of facts.mirroring) {
    if (!buses.some((bus) => namedBy(bus, entry.uniqueId))) {
      notes.push({ level: 'info', about: 'bench', text: `the station's mirroring names ${entry.uniqueId}, which is no bus by port or by adapter` });
    }
  }
  return { robots, cameras, links, notes };
}

const VOLTS = (decivolts: number | null): string => (decivolts === null ? 'no voltage reading' : `${(decivolts / 10).toFixed(1)} V`);
const AT = (place: Placement | null): string => (place ? `at x ${place.x.toFixed(2)} m, z ${place.z.toFixed(2)} m, turned ${place.yaw.toFixed(2)} rad` : 'nowhere yet');
const MOUNT_AT = (at: ResolvedMount['at']): string => (at.x === 0 && at.y === 0 && at.z === 0 ? "at the link's origin" : `x ${at.x.toFixed(3)} m, y ${at.y.toFixed(3)} m, z ${at.z.toFixed(3)} m from the link's origin`);
const TURNED = (rpy: ResolvedMount['rpy']): string => (rpy.roll === 0 && rpy.pitch === 0 && rpy.yaw === 0 ? 'turned as the link is' : `turned ${rpy.roll.toFixed(2)}, ${rpy.pitch.toFixed(2)}, ${rpy.yaw.toFixed(2)} rad from the link`);
const SAID_BY = (origin: Origin): string => (origin === 'config' ? 'as configured' : origin === 'station' ? 'as the station says' : 'by default');

/** The bench in words, for a person or an agent to read before changing it. */
export function describeBench(bench: ResolvedBench, facts: StationFacts): string {
  const many = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`;
  const lines: string[] = [];
  lines.push(
    `The station has ${many(facts.servoDevices.length, 'servo device')}, ${many(bench.robots.length, 'bus')}, ` +
      (facts.cameras.length > 0 ? many(facts.cameras.length, 'camera') : 'no cameras') +
      (facts.mirroring.length > 0 ? `, mirroring for ${many(facts.mirroring.length, 'bus')}` : ', no mirroring configured') +
      (facts.jointQueues.length > 0 ? `, and ${many(facts.jointQueues.length, 'arm')} described joint by joint (${facts.jointQueues.map((queue) => queue.id).join(', ')})` : '') +
      '.',
  );
  bench.robots.forEach((robot, index) => {
    const motors = robot.bus.motors;
    const what = robot.model === 'unknown' || robot.model === 'none' ? robot.model : `${MODELS[robot.model].label}${robot.role === 'leader' || robot.role === 'follower' ? ` ${robot.role}` : ''}`;
    lines.push(
      `${index + 1}. ${robot.label}: ${what}; model ${SAID_BY(robot.origins.model)}, ` +
        (robot.role ? `role ${SAID_BY(robot.origins.role)}` : 'no role') +
        `, named ${SAID_BY(robot.origins.label)}, placed ${SAID_BY(robot.origins.place)}${robot.hidden ? '; hidden' : ''}`,
    );
    lines.push(
      `   bus ${robot.bus.port}${robot.bus.adapter ? ` on adapter ${robot.bus.adapter}` : ''}: ${motors.length} servos, ids ${motors.map((motor) => motor.id).join(' ')}, ` +
        `${VOLTS(robot.bus.voltageDecivolts)}; read from ${robot.because}. ${AT(robot.place)}.`,
    );
    lines.push(`   joints: ${robot.jointMotors.map((id, joint) => `${joint + 1} <- motor ${id}`).join(', ')}.`);
  });
  bench.cameras.forEach((camera, index) => {
    const named = `named ${SAID_BY(camera.origins.label)}${camera.hidden ? '; hidden' : ''}`;
    const where =
      camera.mountedOn !== null
        ? `mounted on ${camera.mountedOn} (${SAID_BY(camera.origins.mountedOn)}), ` +
          (camera.mount.link === null
            ? 'about where on it nothing can say, the console having no description of that robot'
            : `on its link ${camera.mount.link} (${SAID_BY(camera.origins.mount)}), ${MOUNT_AT(camera.mount.at)}, ${TURNED(camera.mount.rpy)}`)
        : camera.place
          ? `standing on the bench at x ${camera.place.x.toFixed(2)} m, z ${camera.place.z.toFixed(2)} m, turned ${camera.place.yaw.toFixed(2)} rad (${SAID_BY(camera.origins.place)}), ` +
            `${camera.place.y.toFixed(2)} m up (${SAID_BY(camera.origins.height)}), tilted ${camera.place.pitch.toFixed(2)} rad down (${SAID_BY(camera.origins.pitch)})`
          : 'nowhere anything says: shown live, and not on the bench';
    lines.push(`${index + 1}. ${camera.label}: ${camera.camera.type} in ${camera.camera.id}; ${where}; ${named}.`);
  });
  for (const link of bench.links) {
    lines.push(`${link.from} drives ${link.to}, as configured.`);
  }
  const doubtful = bench.notes.filter((note) => note.level !== 'info');
  if (doubtful.length > 0) {
    lines.push('', 'Worth a look:');
    for (const note of doubtful) {
      lines.push(`- ${note.level === 'error' ? 'cannot be right' : 'probably not right'}: ${note.text}`);
    }
  }
  const assumed = bench.notes.filter((note) => note.level === 'info');
  if (assumed.length > 0) {
    lines.push('', 'Assumed:');
    for (const note of assumed) {
      lines.push(`- ${note.text}`);
    }
  }
  return lines.join('\n');
}
