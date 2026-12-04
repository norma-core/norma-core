/**
 * The bench as an agent is told of it: what the station has, what each thing
 * is taken to be and why, and what was said about any of it instead. Every
 * fact says where it came from, so that an agent knows what it may correct:
 * the defaults are the console's mechanical reading of the buses, and nothing
 * more. What a bench *is*, which arms stand on it and where, is for an agent
 * to say, through `bench.apply`.
 */

import { ROBOT_PREFIX, type ResolvedBench, type ResolvedCamera, type ResolvedRobot } from '../bench/document.ts';
import { streamOf, type CameraStream } from '../bench/facts.ts';
import { ON_BENCH, type Place } from '../bench/place.ts';
import { partsOf, unshown, type MaterialsSaid } from '../bench/materials.ts';
import type { DrawnStyle } from '../../shared/materials.ts';
import { linkNamed, robotNamed, stationCameraNamed } from './names.ts';

/** A robot on the bench, as an agent sees it. */
export interface RobotForAgent {
  key: string;
  label: string;
  model: string;
  role: string | null;
  /**
   * Where it is and which way it is turned, whole, as it is drawn: what it is
   * on, `at` in metres in that frame, where its top points (`up`) and where it
   * faces (`front`). Written back as it is read, changed where it should be.
   */
  place: Place;
  /** True where the console does not show it. */
  hidden: boolean;
  /**
   * What its parts are made of, as said: a material for each of `parts`, and
   * for the parts of any of `links`. Empty where nothing is said, and it is
   * drawn in the theme's: the words say what each part is drawn in.
   */
  materials: MaterialsSaid;
  /** The parts a material may be said for. */
  parts: string[];
  /** Which motor drives each joint, in the order of the robot's description. */
  jointMotors: number[];
  /** The motors the bus has shown, and where each is: its position as the servo reports it, between its limits. */
  motors: { id: number; position: number | null; range: [number, number]; voltageDecivolts: number | null }[];
  /** How sure the console is of the model: high where every servo of it answers. */
  confidence: 'high' | 'low';
  /** What the reading was made of, in words. */
  because: string;
  /** Where each fact came from: the station, the console's default, or what someone said. */
  origins: { model: string; role: string; label: string; place: string; materials: string };
  /**
   * The links of its description, from the base outwards: what a thing may be
   * placed on, to move with it (`place.link`). Empty where the console has no
   * description of it.
   */
  links: string[];
}

export interface CameraForAgent {
  key: string;
  label: string;
  /** What it records, told by its queue: pictures of light (`video`), which are placed as a `camera`, or heat (`thermal`), placed as a `thermal`. */
  /** What it records: light, or heat; null where its stream is of a kind no component shows. */
  stream: CameraStream | null;
  /** Where it is and which way it looks, as a robot's place says it: its lens at `at`, looking along `front`. Null for a camera nothing places: shown live, and not on the bench. */
  place: Place | null;
  hidden: boolean;
  /** What it is made of, as said: its body, drawn flat in its colour, which is also the dot before its name on its picture. */
  materials: MaterialsSaid;
  parts: string[];
  /** Where each fact came from: the station, the console's default, or what someone said. */
  origins: { label: string; place: string; materials: string };
}

export interface BenchForAgent {
  /** The bench in words: what there is, and what was assumed. */
  words: string;
  robots: RobotForAgent[];
  cameras: CameraForAgent[];
  /** Which robot drives which, as a leader does the arm that follows it. */
  links: { from: string; to: string }[];
  notes: { level: string; about: string; text: string }[];
  /** What was wrong in the configuration kept for this bench, where any of it was. */
  problems: string[];
}

/**
 * The bench as an agent is told of it. `drawn` is the style the bench is
 * drawn in, where the console knows it: what a thing is said to be made of
 * that the style does not show is said, in the notes and the words, so that
 * an agent which sees no change knows why.
 */
export function benchForAgent(resolved: ResolvedBench, words: string, problems: readonly string[], drawn: DrawnStyle | null = null): BenchForAgent {
  const hidden: { level: string; about: string; text: string }[] = [];
  if (drawn) {
    for (const [thing, all] of [
      ['robot', resolved.robots],
      ['camera', resolved.cameras],
    ] as const) {
      for (const each of all) {
        const fields = unshown(each.materials, thing, drawn);
        if (fields.length > 0) {
          const why = thing === 'camera' ? 'a camera is drawn flat, in its colour' : `the bench is drawn ${drawn}`;
          hidden.push({ level: 'info', about: each.key, text: `${each.label}'s materials say ${fields.join(', ')}, which is not shown: ${why}` });
        }
      }
    }
  }
  return {
    words: hidden.length > 0 ? `${words}\n\nNot shown:\n${hidden.map((note) => `- ${note.text}`).join('\n')}` : words,
    robots: resolved.robots.map((robot: ResolvedRobot) => ({
      key: robot.key,
      label: robot.label,
      model: robot.model,
      role: robot.role,
      place: robot.place,
      hidden: robot.hidden,
      materials: robot.materials,
      parts: [...partsOf('robot')],
      jointMotors: robot.jointMotors,
      motors: robot.bus.motors.map((motor) => ({
        id: motor.id,
        position: motor.live ? motor.live.position : null,
        range: [motor.range.min, motor.range.max],
        voltageDecivolts: motor.live ? motor.live.voltageDecivolts : null,
      })),
      confidence: robot.confidence,
      because: robot.because,
      origins: { model: robot.origins.model, role: robot.origins.role, label: robot.origins.label, place: robot.origins.place, materials: robot.origins.materials },
      links: robot.device ? [...robot.device.links] : [],
    })),
    cameras: resolved.cameras.map((camera: ResolvedCamera) => ({
      key: camera.key,
      label: camera.label,
      stream: streamOf(camera.camera),
      place: camera.place,
      hidden: camera.hidden,
      materials: camera.materials,
      parts: [...partsOf('camera')],
      origins: { label: camera.origins.label, place: camera.origins.place, materials: camera.origins.materials },
    })),
    links: resolved.links.map((link) => ({ from: link.from, to: link.to })),
    notes: [...resolved.notes.map((note) => ({ level: note.level, about: note.about, text: note.text })), ...hidden],
    problems: [...problems],
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** What marks a key as a station camera's, as the bench writes one. */
const CAMERA_PREFIX = 'camera:';
/** Whether what was said is written as a key: the bench takes one as it is, on the bench yet or not. */
const writtenAsKey = (said: unknown, prefix: string): boolean => typeof said === 'string' && said.startsWith(prefix) && said.length > prefix.length;

/**
 * The operations of a `bench.apply` with what they name found on the bench:
 * a robot or a station camera named by its label is given its key, which is
 * what the bench keeps a thing by, and the link a place names on a robot
 * the console has a description of is written as the description writes it.
 * What is written as a key is left as it is, since a thing may be said of
 * before its station shows it. The labels are the bench's as it stood
 * before the call.
 *
 * An operation that names what is not there is left out: `problems` has
 * why, by the operation's place in the list counted from 0, and `operations`
 * has null in its place, so that the bench numbers the rest as the call did.
 */
export function operationsNamed(
  operations: readonly unknown[],
  bench: Pick<BenchForAgent, 'robots' | 'cameras'>,
  site: string,
): { operations: unknown[]; problems: Map<number, string> } {
  const problems = new Map<number, string>();
  // What is no text, or a key, is the bench's to judge.
  const robotKey = (said: unknown): { key: unknown } | { problem: string } => {
    if (typeof said !== 'string' || writtenAsKey(said, ROBOT_PREFIX)) {
      return { key: said };
    }
    const found = robotNamed(said, bench.robots, site);
    return 'problem' in found ? found : { key: found.robot.key };
  };
  const cameraKey = (said: unknown): { key: unknown } | { problem: string } => {
    if (typeof said !== 'string' || writtenAsKey(said, CAMERA_PREFIX)) {
      return { key: said };
    }
    const found = stationCameraNamed(said, bench.cameras, site);
    return 'problem' in found ? found : { key: found.camera.key };
  };
  const placeNamed = (place: Record<string, unknown>): { place: Record<string, unknown> } | { problem: string } => {
    if (place.on === undefined || place.on === ON_BENCH) {
      return { place };
    }
    const on = robotKey(place.on);
    if ('problem' in on) {
      return on;
    }
    const robot = bench.robots.find((one) => one.key === on.key);
    // A link is one of the robot's description; of a robot the console has none of, the name stands as written.
    if (typeof place.link !== 'string' || !robot || robot.links.length === 0) {
      return { place: { ...place, on: on.key } };
    }
    const link = linkNamed(place.link, { ...robot, device: { links: robot.links, motors: [] } });
    return 'problem' in link ? link : { place: { ...place, on: on.key, link: link.link } };
  };
  const named = operations.map((raw, index) => {
    if (!isRecord(raw)) {
      return raw;
    }
    const left = (problem: string): null => {
      problems.set(index, problem);
      return null;
    };
    switch (raw.op) {
      case 'set':
      case 'remove':
      case 'setCamera':
      case 'removeCamera': {
        const key = raw.op === 'set' || raw.op === 'remove' ? robotKey(raw.key) : cameraKey(raw.key);
        if ('problem' in key) {
          return left(key.problem);
        }
        const change = raw.change;
        if (!isRecord(change) || !isRecord(change.place)) {
          return { ...raw, key: key.key };
        }
        const place = placeNamed(change.place);
        return 'problem' in place ? left(place.problem) : { ...raw, key: key.key, change: { ...change, place: place.place } };
      }
      case 'link':
      case 'unlink': {
        const from = robotKey(raw.from);
        const to = robotKey(raw.to);
        if ('problem' in from) {
          return left(from.problem);
        }
        return 'problem' in to ? left(to.problem) : { ...raw, from: from.key, to: to.key };
      }
      default:
        return raw;
    }
  });
  return { operations: named, problems };
}

/**
 * What a `bench.apply` could not make, in the order of its operations: what
 * the bench said of each, and for an operation left out for what it named
 * (`operationsNamed`), why, in place of the bench's word for an operation
 * that is not there.
 */
export function applyProblems(said: readonly string[], named: ReadonlyMap<number, string>): string[] {
  const placeOf = (problem: string): number => Number(/^operation (\d+)/.exec(problem)?.[1] ?? 0) - 1;
  return [
    ...said.filter((problem) => !named.has(placeOf(problem))).map((problem) => ({ at: placeOf(problem), problem })),
    ...[...named].map(([at, problem]) => ({ at, problem: `operation ${at + 1}: ${problem}` })),
  ]
    .sort((a, b) => a.at - b.at)
    .map((entry) => entry.problem);
}
