import { article, defaultLabel, defaultPlacements, guessBus } from './defaults.ts';
import { streamOf, type BusFacts, type CameraFacts, type DogzillaFacts, type StationFacts } from './facts.ts';
import { deviceForModel, DOGZILLA_LABELS, modelLabel, MODELS, roleByVoltage, type BusRobotModel, type Origin, type Role, type RobotModel } from './models.ts';
import type { RobotDevice } from '../robot/identify.ts';
import { isRobotKey, ON_BENCH, oldMount, placeFromOld, placeOf, placeWords, readPlace, type Place, type PlaceSaid } from './place.ts';
import { linkProblem, materialsWords, readMaterials, type MaterialsSaid } from './materials.ts';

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
  /** Where it is, and which way it is turned; null, in a change, takes back what was said, and it stands where the console puts it. */
  place?: PlaceSaid | null;
  /** Which motor drives each joint, in the order of the robot's description. Motor k drives joint k unless said otherwise. */
  jointMotors?: number[];
  hidden?: boolean;
  /** What its parts are made of: its printed parts, its servos, its plate, and those of any of its links. Null, in a change, takes it back to the theme's. */
  materials?: MaterialsSaid | null;
}

export interface CameraConfig {
  label?: string;
  /**
   * Where it is and which way it looks, as a robot's place is said: on the
   * bench, on a robot, or on one of a robot's links, which it moves with. Its
   * lens is at `at`, its top points along `up` and it looks along `front`.
   * Null, in a change, takes back what was said: a camera nothing places is
   * nowhere on the bench, and shown live only.
   */
  place?: PlaceSaid | null;
  hidden?: boolean;
  /** What it is made of: its body, drawn flat in its colour, which is also the dot before its name on its picture. Null takes it back to the theme's. */
  materials?: MaterialsSaid | null;
}

/** One robot drives another, as a leader does the arm that follows it. */
export interface LinkConfig {
  from: string;
  to: string;
}

export interface BenchConfig {
  /** 2 since a place said what a thing is on and which way it is turned; a configuration of version 1 is read and written anew. */
  version: 2;
  things: Record<string, ThingConfig>;
  cameras: Record<string, CameraConfig>;
  links: LinkConfig[];
}

export const EMPTY_BENCH: BenchConfig = { version: 2, things: {}, cameras: {}, links: [] };

/** How a thing on the bench is named in the configuration: a robot by its bus or DOGZILLA port, a camera by its queue. */
export const ROBOT_PREFIX = 'bus:';
export const DOGZILLA_PREFIX = 'dogzilla:';
export const robotKey = (bus: Pick<BusFacts, 'key'>): string => `bus:${bus.key}`;
export const dogzillaKey = (dogzilla: Pick<DogzillaFacts, 'port'>): string => `${DOGZILLA_PREFIX}${dogzilla.port}`;
export const isDogzillaKey = (value: unknown): value is string => typeof value === 'string' && value.startsWith(DOGZILLA_PREFIX) && value.length > DOGZILLA_PREFIX.length;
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

/** Where a robot on the bench comes from: a servo bus, or a Yahboom DOGZILLA driver. */
export type RobotSource = { kind: 'bus'; bus: BusFacts } | { kind: 'dogzilla'; dogzilla: DogzillaFacts };

export interface ResolvedRobot {
  key: string;
  source: RobotSource;
  /** The servo bus this robot lives on; null for a robot that is not on a bus (a DOGZILLA). */
  bus: BusFacts | null;
  /** The DOGZILLA device this robot is; null for a bus robot. */
  dogzilla: DogzillaFacts | null;
  model: RobotModel | 'unknown' | 'none';
  role: Role | null;
  /** High where every servo of the model answers (or the driver names the robot); low where the bus shows fewer, or no known model. */
  confidence: 'high' | 'low';
  label: string;
  /** Where it is, as it is drawn: what was said, or where the console stands it. */
  place: Place;
  jointMotors: number[];
  hidden: boolean;
  /** What its parts are made of, as said: empty where nothing is, and it is drawn in the theme's. */
  materials: MaterialsSaid;
  /** The console's description of the robot, where it has one for this model and role. */
  device: RobotDevice | null;
  /** What the reading of the bus or driver was made of. */
  because: string;
  origins: { model: Origin; role: Origin; label: Origin; place: Origin; materials: Origin };
}

export interface ResolvedCamera {
  key: string;
  camera: CameraFacts;
  label: string;
  /** Where it is and which way it looks; null for a camera nothing places, which is shown live and is not on the bench. */
  place: Place | null;
  hidden: boolean;
  /** What it is made of, as said: empty where nothing is. */
  materials: MaterialsSaid;
  origins: { label: Origin; place: Origin; materials: Origin };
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

const THING_FIELDS = new Set(['model', 'role', 'label', 'place', 'jointMotors', 'hidden', 'materials']);
const CAMERA_FIELDS = new Set(['label', 'place', 'hidden', 'materials']);
const FIELDS_WORDS = (fields: ReadonlySet<string>): string => [...fields].map((field) => `"${field}"`).join(', ');
const MAX_LABEL = 64;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keyOf(value: unknown, kind: 'robot' | 'camera'): string | null {
  if (kind === 'robot') {
    return isRobotKey(value) ? value : null;
  }
  return typeof value === 'string' && value.startsWith('camera:') && value.length > 'camera:'.length ? value : null;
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
      problems.push(`"${field}" is not something a robot is described by; it is by ${FIELDS_WORDS(THING_FIELDS)}`);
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
      out.place = content === null ? null : readPlace(content, problems);
    } else if (field === 'materials') {
      out.materials = content === null ? null : readMaterials(content, problems, 'robot');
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

/** Checks what is said about a camera. Whether a place names a link its robot has is for `applyOperations`, which knows the robot. */
export function cameraProblems(value: unknown, problems: string[]): CameraConfig {
  if (!isRecord(value)) {
    problems.push('a camera is described by an object');
    return {};
  }
  const out: CameraConfig = {};
  // A camera on a robot was said with "mountedOn" and "mount": it is a place now, as anything's is, and is written so in the answer.
  if ('mountedOn' in value || 'mount' in value) {
    const now = oldMount(value.mountedOn, value.mount);
    problems.push(
      `a camera is placed as a robot is, with "place"; "mountedOn" and "mount" are no more` +
        (now ? `: written so, this one is { "place": ${JSON.stringify(now)} }` : ': { "place": { "on": "bus:…", "link": …, "at": …, "up": …, "front": … } }, or "place": null for nowhere'),
    );
  }
  for (const [field, content] of Object.entries(value)) {
    if (field === 'mountedOn' || field === 'mount') {
      continue;
    } else if (!CAMERA_FIELDS.has(field)) {
      problems.push(`"${field}" is not something a camera is described by; it is by ${FIELDS_WORDS(CAMERA_FIELDS)}`);
    } else if (field === 'label') {
      out.label = labelOf(content, problems);
    } else if (field === 'place') {
      out.place = content === null ? null : readPlace(content, problems, true);
    } else if (field === 'materials') {
      out.materials = content === null ? null : readMaterials(content, problems, 'camera');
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
 * What is wrong with putting the thing `key` at `place`, given what the bench
 * says of the robots already: a link its robot does not have, a robot on
 * itself, or a robot on another that is on it in turn. Null where nothing is.
 */
function placeProblem(key: string, place: PlaceSaid, things: Record<string, ThingConfig>, linksOf: (robot: string) => readonly string[] | null): string | null {
  const on = place.on ?? ON_BENCH;
  if (on === ON_BENCH) {
    return null;
  }
  const known = linksOf(on);
  if (place.link !== undefined && known && !known.includes(place.link)) {
    return `${on}'s description has no link "${place.link}"; its links are ${known.join(', ')}`;
  }
  if (on === key) {
    return 'a robot cannot be on itself';
  }
  // A robot on a robot on … has to come down to the bench: one that comes back to this one never does.
  const chain = [key, on];
  for (let next = things[on]?.place?.on; next !== undefined && isRobotKey(next) && chain.length <= Object.keys(things).length + 1; next = things[next]?.place?.on) {
    chain.push(next);
    if (next === key) {
      return `${chain.join(' would be on ')}: nothing of that rests on the bench`;
    }
  }
  return null;
}

/**
 * Makes the operations, one after the other, and says in words which could
 * not be made. One that could not is skipped whole; the rest stand.
 *
 * `linksOf` says which links the description of a robot has, where the
 * console knows it; a place naming another is not made.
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
        const key = keyOf(raw.key, raw.op === 'set' ? 'robot' : 'camera');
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
        if (raw.op === 'set' && isDogzillaKey(key)) {
          const fixed = (['model', 'role', 'jointMotors'] as const).filter((field) => field in change);
          if (fixed.length > 0) {
            problems.push(`${at}: ${fixed.map((field) => `"${field}"`).join(', ')} cannot be set on a DOGZILLA: its model, role and joints come from its driver`);
            break;
          }
        }
        const wrong = (change.place ? placeProblem(key, change.place, things, linksOf) : null) ?? (change.materials ? linkProblem(key, change.materials, linksOf(key)) : null);
        if (wrong) {
          problems.push(`${at}: ${wrong}`);
          break;
        }
        // A place, and what a thing is made of, are each said whole: what they leave out is the default, not what was said before. Null takes them back.
        const made: ThingConfig & CameraConfig = { ...(raw.op === 'set' ? things[key] : cameras[key]), ...change };
        if (made.place === null) {
          delete made.place;
        }
        if (made.materials === null) {
          delete made.materials;
        }
        // A thing left with nothing said of it is not kept: taking back the one thing said is saying nothing.
        const kept = Object.keys(made).length > 0;
        if (raw.op === 'set') {
          things = kept ? { ...things, [key]: made as ThingConfig } : (without(things, key) as Record<string, ThingConfig>);
        } else {
          cameras = kept ? { ...cameras, [key]: made as CameraConfig } : (without(cameras, key) as Record<string, CameraConfig>);
        }
        break;
      }
      case 'remove':
      case 'removeCamera': {
        const key = keyOf(raw.key, raw.op === 'remove' ? 'robot' : 'camera');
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
        const from = keyOf(raw.from, 'robot');
        const to = keyOf(raw.to, 'robot');
        if (from === null || to === null || from === to) {
          problems.push(`${at}: a link goes from one robot's key to another's`);
          break;
        }
        if (isDogzillaKey(from) || isDogzillaKey(to)) {
          problems.push(`${at}: a DOGZILLA is a standalone robot and cannot be linked to another robot`);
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
  return { config: { version: 2, things, cameras, links }, problems };
}

/**
 * A configuration of version 1 written as version 2: a robot's place was x, z
 * and a turn about the upright on the floor; a camera was on a robot by
 * `mountedOn` and `mount`, or stood on the bench at such a place with a height
 * and a tilt. Each is the same place said as a place is said now.
 */
function fromVersion1(value: Record<string, unknown>): Record<string, unknown> {
  const things = Object.fromEntries(
    Object.entries(isRecord(value.things) ? value.things : {}).map(([key, thing]) => {
      if (!isRecord(thing)) {
        return [key, thing];
      }
      const place = placeFromOld(thing.place, false);
      return [key, place ? { ...thing, place } : thing];
    }),
  );
  const cameras = Object.fromEntries(
    Object.entries(isRecord(value.cameras) ? value.cameras : {}).map(([key, camera]) => {
      if (!isRecord(camera)) {
        return [key, camera];
      }
      const { mountedOn, mount, ...rest } = camera;
      // On a robot where one was named, as before: what it said of a stand then was not drawn.
      const place = oldMount(mountedOn, mount) ?? placeFromOld(camera.place, true);
      if (place) {
        return [key, { ...rest, place }];
      }
      delete rest.place;
      return [key, rest];
    }),
  );
  return { ...value, version: 2, things, cameras };
}

/** Reads a configuration from JSON, as kept or as written by hand. What is wrong in it is left out and said. One of version 1 is read as version 2. */
export function parseBench(raw: unknown): { config: BenchConfig; problems: string[] } {
  if (!isRecord(raw)) {
    return { config: EMPTY_BENCH, problems: ['the configuration is not an object'] };
  }
  const value = raw.version === 1 ? fromVersion1(raw) : raw;
  const problems: string[] = value.version === 2 ? [] : ['the configuration is not version 2'];
  const things: Record<string, ThingConfig> = {};
  if (isRecord(value.things)) {
    for (const [key, thing] of Object.entries(value.things)) {
      if (keyOf(key, 'robot') === null) {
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
      if (keyOf(key, 'camera') === null) {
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
  return { config: { version: 2, things, cameras, links }, problems };
}

/** Whether the station's mirroring names a bus: by its port or by its adapter. */
function namedBy(bus: BusFacts, uniqueId: string): boolean {
  return uniqueId === bus.port || uniqueId === bus.adapter || uniqueId === bus.key;
}

/** Puts the station, the defaults and the configuration together. `seen` is the motor ids each bus has shown, by bus. */
export function resolveBench(facts: StationFacts, config: BenchConfig, seen: ReadonlyMap<string, ReadonlySet<number>> = new Map()): ResolvedBench {
  const notes: Note[] = [];
  const buses = facts.servoDevices.flatMap((device) => device.buses);
  const dogzillas = facts.dogzillas ?? [];
  const guesses = new Map(buses.map((bus) => [bus.key, guessBus(bus, seen.get(bus.key))] as const));
  const places = defaultPlacements([
    ...buses.map((bus) => ({ key: robotKey(bus), role: guesses.get(bus.key)!.role })),
    ...dogzillas.map((dogzilla) => ({ key: dogzillaKey(dogzilla), role: 'standalone' as const })),
  ]);

  // Two things taken for the same robot are told apart by a number.
  const counts = new Map<string, number>();
  for (const bus of buses) {
    const guess = guesses.get(bus.key)!;
    const kind = `${guess.model}/${guess.role ?? ''}`;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  for (const dogzilla of dogzillas) {
    const kind = `${dogzilla.model}/standalone`;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const numbered = new Map<string, number>();

  const busRobots: ResolvedRobot[] = buses.map((bus) => {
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
      source: { kind: 'bus', bus },
      bus,
      dogzilla: null,
      model,
      role,
      confidence: guess.confidence,
      label: said.label ?? defaultLabel({ model, role }, counts.get(kind) ?? 1, index),
      // On the bench, a robot whose place does not say where stands where the console would stand it.
      place: placeOf(said.place ?? {}, (said.place?.on ?? ON_BENCH) === ON_BENCH ? places.get(key) : undefined),
      jointMotors: said.jointMotors ?? (device ? device.motors.map((_, joint) => joint + 1) : bus.motors.map((motor) => motor.id)),
      hidden: said.hidden ?? false,
      materials: said.materials ?? {},
      device,
      because: guess.because,
      origins: {
        model: said.model !== undefined ? 'config' : 'default',
        role: said.role !== undefined ? 'config' : stationRole ? 'station' : 'default',
        label: said.label !== undefined ? 'config' : 'default',
        place: said.place !== undefined ? 'config' : 'default',
        materials: said.materials ? 'config' : 'default',
      },
    };
  });

  const dogzillaRobots: ResolvedRobot[] = dogzillas.map((dogzilla) => {
    const key = dogzillaKey(dogzilla);
    const said = config.things[key] ?? {};
    const kind = `${dogzilla.model}/standalone`;
    const index = numbered.get(kind) ?? 0;
    numbered.set(kind, index + 1);
    const device = deviceForModel(dogzilla.model, 'standalone');
    return {
      key,
      source: { kind: 'dogzilla', dogzilla },
      bus: null,
      dogzilla,
      model: dogzilla.model,
      role: 'standalone',
      confidence: 'high',
      label: said.label ?? defaultLabel({ model: dogzilla.model, role: 'standalone' }, counts.get(kind) ?? 1, index),
      place: placeOf(said.place ?? {}, (said.place?.on ?? ON_BENCH) === ON_BENCH ? places.get(key) : undefined),
      jointMotors: [],
      hidden: said.hidden ?? false,
      materials: said.materials ?? {},
      device,
      because: `DOGZILLA driver on ${dogzilla.port}${dogzilla.firmware ? ` (firmware ${dogzilla.firmware})` : ''}`,
      origins: {
        model: 'station',
        role: 'station',
        label: said.label !== undefined ? 'config' : 'default',
        place: said.place !== undefined ? 'config' : 'default',
        materials: said.materials ? 'config' : 'default',
      },
    };
  });

  const robots: ResolvedRobot[] = [...busRobots, ...dogzillaRobots];
  const robotByKey = new Map(robots.map((robot) => [robot.key, robot]));

  const cameraCounts = new Map<string, number>();
  const cameras: ResolvedCamera[] = facts.cameras.map((camera) => {
    const said = config.cameras[cameraKey(camera)] ?? {};
    const index = cameraCounts.get(camera.type) ?? 0;
    cameraCounts.set(camera.type, index + 1);
    return {
      key: cameraKey(camera),
      camera,
      label: said.label ?? `${streamOf(camera) === 'thermal' ? 'Thermal' : 'Camera'} ${index + 1}`,
      // Nothing on a station says where a camera is: one nothing places is nowhere on the bench.
      place: said.place ? placeOf(said.place) : null,
      hidden: said.hidden ?? false,
      materials: said.materials ?? {},
      origins: {
        label: said.label !== undefined ? 'config' : 'default',
        place: said.place !== undefined ? 'config' : 'default',
        materials: said.materials ? 'config' : 'default',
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
  // What a thing is on has to be on the bench, with the link named, and come down to the bench in the end. A place is checked
  // when it is made; these are ones kept from before, or made before the robot was known for what it is.
  const things: { key: string; label: string; place: Place | null }[] = [...robots, ...cameras];
  for (const thing of things) {
    const place = thing.place;
    if (!place || place.on === ON_BENCH) {
      continue;
    }
    const robot = robotByKey.get(place.on);
    if (!robot) {
      notes.push({ level: 'error', about: thing.key, text: `${thing.label} is said to be on ${place.on}, which is not a robot on the bench: it is drawn nowhere until it is` });
    } else if (place.link !== null && robot.device && !robot.device.links.includes(place.link)) {
      notes.push({ level: 'error', about: thing.key, text: `${thing.label} is said to be on ${robot.label}'s link "${place.link}", which its description does not have; its links are ${robot.device.links.join(', ')}` });
    }
    const chain = [thing.key];
    for (let on: string | undefined = place.on; on !== undefined && on !== ON_BENCH; on = robotByKey.get(on)?.place.on) {
      if (chain.includes(on)) {
        notes.push({ level: 'error', about: thing.key, text: `${thing.label} is on ${chain.slice(1).concat(on).join(', on ')}, which comes back round and never rests on the bench: it is drawn nowhere` });
        break;
      }
      chain.push(on);
    }
  }
  // Materials kept from before the robot was known for what it is may name links it has not: those are drawn as the robot's.
  for (const robot of robots) {
    const wrong = robot.device ? linkProblem(robot.label, robot.materials, robot.device.links) : null;
    if (wrong) {
      notes.push({ level: 'warn', about: robot.key, text: `${wrong}: those parts are drawn as the rest of the robot` });
    }
  }
  for (const camera of cameras) {
    if (camera.place === null) {
      notes.push({ level: 'info', about: camera.key, text: `nothing says where ${camera.label} is: it is shown live, and is not on the bench` });
    }
  }
  for (const robot of robots) {
    if (robot.dogzilla !== null) {
      if (robot.device === null) {
        notes.push({
          level: 'warn',
          about: robot.key,
          text: `${robot.label} (${robot.dogzilla.port}): the console has no description of ${DOGZILLA_LABELS[robot.dogzilla.model]}, so it is not drawn`,
        });
      }
      continue;
    }
    const bus = robot.bus!;
    const name = `${robot.label} (${bus.port})`;
    if (robot.model === 'unknown') {
      notes.push({ level: 'warn', about: robot.key, text: `${name}: ${robot.because}` });
    } else if (robot.confidence === 'low') {
      notes.push({ level: 'warn', about: robot.key, text: `${name}: taken for ${article(MODELS[robot.model as BusRobotModel].label)} ${MODELS[robot.model as BusRobotModel].label} from the servos it has shown before, but ${robot.because}` });
    }
    if (robot.model === 'so101' || robot.model === 'elrobot') {
      if (robot.role === null) {
        notes.push({ level: 'info', about: robot.key, text: `${name}: no voltage reading yet, so whether it is a leader or a follower is not known` });
      }
      const missing = robot.jointMotors.filter((id) => !bus.motors.some((motor) => motor.id === id));
      if (missing.length > 0) {
        notes.push({ level: 'warn', about: robot.key, text: `${name}: no servo answers for motor ${missing.join(', ')}; the joints it drives hang still` });
      }
    }
  }
  const uncalibrated = robots
    .filter((robot) => robot.model !== 'none' && robot.bus !== null)
    .flatMap((robot) => robot.bus!.motors)
    .filter((motor) => !motor.range.calibrated).length;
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
const SAID_BY = (origin: Origin): string => (origin === 'config' ? 'as configured' : origin === 'station' ? 'as the station says' : 'by default');

/** The bench in words, for a person or an agent to read before changing it. */
export function describeBench(bench: ResolvedBench, facts: StationFacts): string {
  const many = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`;
  const lines: string[] = [];
  const nameOf = (key: string): string => {
    const robot = bench.robots.find((each) => each.key === key);
    return robot ? `${robot.label} (${key})` : key;
  };
  const busCount = bench.robots.filter((robot) => robot.bus !== null).length;
  const dogzillaCount = bench.robots.filter((robot) => robot.dogzilla !== null).length;
  lines.push(
    `The station has ${many(facts.servoDevices.length, 'servo device')}, ${many(busCount, 'bus')}` +
      (dogzillaCount > 0 ? `, ${many(dogzillaCount, 'DOGZILLA')}` : '') +
      `, ${facts.cameras.length > 0 ? many(facts.cameras.length, 'camera') : 'no cameras'}` +
      (facts.mirroring.length > 0 ? `, mirroring for ${many(facts.mirroring.length, 'bus')}` : ', no mirroring configured') +
      (facts.jointQueues.length > 0 ? `, and ${many(facts.jointQueues.length, 'arm')} described joint by joint (${facts.jointQueues.map((queue) => queue.id).join(', ')})` : '') +
      '.',
  );
  bench.robots.forEach((robot, index) => {
    const what = robot.model === 'unknown' || robot.model === 'none' ? robot.model : `${modelLabel(robot.model)}${robot.role === 'leader' || robot.role === 'follower' ? ` ${robot.role}` : ''}`;
    lines.push(
      `${index + 1}. ${robot.label}: ${what}; model ${SAID_BY(robot.origins.model)}, ` +
        (robot.role ? `role ${SAID_BY(robot.origins.role)}` : 'no role') +
        `, named ${SAID_BY(robot.origins.label)}, placed ${SAID_BY(robot.origins.place)}${robot.hidden ? '; hidden' : ''}`,
    );
    if (robot.bus !== null) {
      const motors = robot.bus.motors;
      lines.push(
        `   bus ${robot.bus.port}${robot.bus.adapter ? ` on adapter ${robot.bus.adapter}` : ''}: ${motors.length} servos, ids ${motors.map((motor) => motor.id).join(' ')}, ` +
          `${VOLTS(robot.bus.voltageDecivolts)}; read from ${robot.because}.`,
      );
      lines.push(`   ${placeWords(robot.place, nameOf)}.`);
      lines.push(`   ${materialsWords(robot.materials)}.`);
      lines.push(`   joints: ${robot.jointMotors.map((id, joint) => `${joint + 1} <- motor ${id}`).join(', ')}.`);
    } else if (robot.dogzilla !== null) {
      const dog = robot.dogzilla;
      const details = [
        `DOGZILLA on ${dog.port}`,
        ...(dog.serial !== '' ? [`serial ${dog.serial}`] : []),
        ...(dog.firmware !== '' ? [`firmware ${dog.firmware}`] : []),
        dog.connected ? 'connected' : 'disconnected',
        ...(dog.battery !== null ? [`battery ${dog.battery}%`] : []),
        ...(robot.device === null ? ['no description (not drawn)'] : []),
      ];
      lines.push(`   ${details.join('; ')}.`);
      lines.push(`   ${placeWords(robot.place, nameOf)}.`);
      lines.push(`   ${materialsWords(robot.materials)}.`);
    }
  });
  bench.cameras.forEach((camera, index) => {
    const named = `named ${SAID_BY(camera.origins.label)}${camera.hidden ? '; hidden' : ''}`;
    const where = camera.place ? `${placeWords(camera.place, nameOf)} (${SAID_BY(camera.origins.place)})` : 'nowhere anything says: shown live, and not on the bench';
    lines.push(`${index + 1}. ${camera.label}: ${camera.camera.type} in ${camera.camera.id}; ${where}; ${named}; ${materialsWords(camera.materials)}.`);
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
