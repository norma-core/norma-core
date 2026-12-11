/**
 * The bench as an agent is told of it: what the station has, what each thing
 * is taken to be and why, and what was said about any of it instead. Every
 * fact says where it came from, so that an agent knows what it may correct:
 * the defaults are the console's mechanical reading of the buses, and nothing
 * more. What a bench *is*, which arms stand on it and where, is for an agent
 * to say, a verb a call: where a thing is (`bench.place`), what it is
 * (`bench.set`), what it is made of (`bench.paint`), and the rest. Each verb
 * names its thing the one way, robot or station camera, and comes to one
 * operation of the bench's own engine (`bench/document.ts`), which makes it.
 */

import { isDogzillaKey, type ResolvedBench, type ResolvedCamera, type ResolvedRobot } from '../bench/document.ts';
import { streamOf, type CameraStream } from '../bench/facts.ts';
import type { PosedRobot } from '../bench/frames.ts';
import { isRobotKey, ON_BENCH, type Place } from '../bench/place.ts';
import { fieldProblems, painted, partsOf, unshown, type MaterialsSaid } from '../bench/materials.ts';
import { LINK_PARTS, MATERIAL_FIELDS, ROBOT_PARTS, type DrawnStyle } from '../../shared/materials.ts';
import { besideSaid } from '../../shared/agent-methods.ts';
import { linkNamed, robotNamed, thingNamed } from './names.ts';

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

/** A robot of the bench as the console draws it now: where it is, what the console has read of its description, where its servos are, and how far the console has got drawing it. */
export interface RobotDrawn extends PosedRobot {
  /** True where the console does not show it. */
  hidden: boolean;
  /** Why the console does not draw it whole, in words; null once it is drawn, and where the console has no description to draw it from. */
  waiting: string | null;
}

/**
 * The bench as the console draws it now: what `describe` does not say, for
 * being of this moment and not of what the bench is. Each robot's pose, with
 * how far the console has got drawing it; and for each station camera whose
 * stream a component shows, by its key, whether its picture is of live
 * frames, of a recorded one or there is none, and what its stream says of
 * itself, with why where it gives a reason (`state` null where no stream of
 * it has said anything yet).
 */
export interface BenchDrawn {
  robots: RobotDrawn[];
  streams: { key: string; showing: 'live' | 'recorded' | 'nothing'; state: string | null; reason: string | null }[];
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
      motors: robot.bus
        ? robot.bus.motors.map((motor) => ({
            id: motor.id,
            position: motor.live ? motor.live.position : null,
            range: [motor.range.min, motor.range.max],
            voltageDecivolts: motor.live ? motor.live.voltageDecivolts : null,
          }))
        : [],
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
const quoted = (names: readonly string[]): string => names.map((name) => `"${name}"`).join(', ');
/** What was said, where anything was: a field left out and one said as null are both nothing said. */
const given = (value: unknown): boolean => value !== undefined && value !== null;
/** Whether what was said is written as a robot's key: the bench takes one as it is, on the bench yet or not. */
const writtenAsKey = (said: unknown): said is string => isRobotKey(said);

/** The verbs that change a bench, each with the fields it takes, in the order they are said. */
export const BENCH_VERBS: Readonly<Record<string, readonly string[]>> = {
  'bench.place': ['thing', 'on', 'link', 'at', 'up', 'front'],
  'bench.set': ['thing', 'label', 'hidden', 'model', 'role', 'jointMotors'],
  // One part a call, and a material's fields beside it, each by its own name.
  'bench.paint': ['thing', 'link', 'part', ...MATERIAL_FIELDS.map((field) => field.name)],
  'bench.remove': ['thing'],
  'bench.link': ['from', 'to'],
  'bench.unlink': ['from', 'to'],
  'bench.reset': [],
};

/**
 * What `bench.paint` adds to its refusal of a field it does not take, where
 * the field is how a material was said before or is easily said: a part as
 * a field of its own, with its material inside, and the colour by another
 * name than a material's own.
 */
function paintedAs(unknown: readonly string[]): string {
  if (unknown.some((field) => (ROBOT_PARTS as readonly string[]).includes(field))) {
    return ': a part is named as "part", one a call, and its material by the fields beside it';
  }
  return unknown.some((field) => field === 'colour' || field === 'color') ? ': a part\'s colour is its "baseColor"' : '';
}

/** What `bench.set` says of a robot alone: a station camera has none of them. */
const OF_A_ROBOT = ['model', 'role', 'jointMotors'] as const;

/** The one operation a verb comes to, as the bench's engine reads it; or why the verb as said comes to none. */
export type OperationRead = { operation: Record<string, unknown> } | { problem: string };

/**
 * Reads one verb of the bench into the operation it comes to. What it names
 * is found on the bench as it stood before the call: the thing by its label
 * or its key, robot or station camera alike (`thingNamed`); the robot a
 * place is on, and the two a link joins, the same way; and a link of a robot
 * the console has a description of as the description writes it. What is
 * written as a key is left as it is, since a thing may be said of before
 * its station shows it. `materials` gives what a thing was said to be made
 * of, by its key: `bench.paint` says one part of one thing anew and keeps
 * the rest. A material's fields are the verb's own arguments, so what is
 * wrong with one is said here, by its name; whether a place can be is the
 * engine's to say.
 */
export function operationOf(method: string, params: unknown, bench: Pick<BenchForAgent, 'robots' | 'cameras'>, site: string, materials: (key: string) => MaterialsSaid): OperationRead {
  const fields = BENCH_VERBS[method];
  if (!fields) {
    return { problem: `${JSON.stringify(method)} is no verb of the bench; they are ${Object.keys(BENCH_VERBS).join(', ')}` };
  }
  if (given(params) && !isRecord(params)) {
    return { problem: fields.length === 0 ? `${JSON.stringify(method)} takes nothing` : `${JSON.stringify(method)} takes its arguments by name: ${quoted(fields)}` };
  }
  const asked = isRecord(params) ? params : {};
  const unknown = Object.keys(asked).filter((field) => !fields.includes(field));
  if (unknown.length > 0) {
    // On /rpc the site and the moment are none of the parameters, and are easily written among them.
    const beside = besideSaid(unknown) || (method === 'bench.paint' ? paintedAs(unknown) : '');
    return { problem: `${JSON.stringify(method)} takes ${fields.length === 0 ? 'nothing' : quoted(fields)}; not ${quoted(unknown)}${beside}` };
  }
  /** The robot a field names, by its key. */
  const robotIn = (field: string): { key: string } | { problem: string } => {
    const said = asked[field];
    if (writtenAsKey(said) && !bench.robots.some((robot) => robot.key === said)) {
      return { key: said };
    }
    const found = robotNamed(said, bench.robots, site);
    return 'problem' in found ? { problem: `"${field}": ${found.problem}` } : { key: found.robot.key };
  };
  /** A link of a robot as its description writes it; as it was said, of a robot the console has no description of. */
  const linkOf = (said: unknown, robot: string): { link: unknown } | { problem: string } => {
    const described = bench.robots.find((one) => one.key === robot);
    if (typeof said !== 'string' || !described || described.links.length === 0) {
      return { link: said };
    }
    const found = linkNamed(said, { ...described, device: { links: described.links, motors: [] } });
    return 'problem' in found ? { problem: `"link": ${found.problem}` } : found;
  };
  if (method === 'bench.reset') {
    return { operation: { op: 'reset' } };
  }
  if (method === 'bench.link' || method === 'bench.unlink') {
    const from = robotIn('from');
    if ('problem' in from) {
      return from;
    }
    const to = robotIn('to');
    if ('problem' in to) {
      return to;
    }
    if (from.key === to.key) {
      return { problem: `a link goes from one robot to another: "from" and "to" both name ${from.key}` };
    }
    if (isDogzillaKey(from.key) || isDogzillaKey(to.key)) {
      return { problem: 'a DOGZILLA is a standalone robot and cannot be linked to another robot' };
    }
    return { operation: { op: method === 'bench.link' ? 'link' : 'unlink', from: from.key, to: to.key } };
  }
  const found = thingNamed(asked.thing, bench.robots, bench.cameras, site);
  if ('problem' in found) {
    return { problem: `"thing": ${found.problem}` };
  }
  const { thing, key } = found;
  const label = (thing === 'robot' ? bench.robots : bench.cameras).find((one) => one.key === key)?.label ?? key;
  const set = thing === 'robot' ? 'set' : 'setCamera';
  switch (method) {
    case 'bench.remove':
      return { operation: { op: thing === 'robot' ? 'remove' : 'removeCamera', key } };
    case 'bench.set': {
      const change = Object.fromEntries(fields.filter((field) => field !== 'thing' && asked[field] !== undefined).map((field) => [field, asked[field]]));
      if (Object.keys(change).length === 0) {
        return { problem: '"bench.set" says what a thing is: name its "label" or "hidden", or for a robot its "model", "role" or "jointMotors"' };
      }
      const robots = OF_A_ROBOT.filter((field) => field in change);
      if (thing === 'camera' && robots.length > 0) {
        return { problem: `${quoted(robots)} ${robots.length === 1 ? 'is' : 'are'} said of a robot; ${label} is a station camera, of which "label" and "hidden" are said` };
      }
      if (thing === 'robot' && isDogzillaKey(key) && robots.length > 0) {
        return { problem: `${quoted(robots)} cannot be set on ${label}: a DOGZILLA's model, role and joints come from its driver; only "label" and "hidden" may be said of it with bench.set` };
      }
      return { operation: { op: set, key, change } };
    }
    case 'bench.place': {
      const place: Record<string, unknown> = Object.fromEntries(fields.filter((field) => field !== 'thing' && given(asked[field])).map((field) => [field, asked[field]]));
      // A call that names the thing alone takes its place back.
      if (Object.keys(place).length === 0) {
        return { operation: { op: set, key, change: { place: null } } };
      }
      const onRobot = 'on' in place && place.on !== ON_BENCH;
      if (onRobot) {
        const on = robotIn('on');
        if ('problem' in on) {
          return { problem: `${on.problem}; "on" is "bench", or a robot by its label or its key` };
        }
        place.on = on.key;
      }
      if ('link' in place) {
        if (!onRobot) {
          return { problem: '"link" names a link of the robot the thing is on: say that robot as "on"' };
        }
        const link = linkOf(place.link, place.on as string);
        if ('problem' in link) {
          return link;
        }
        place.link = link.link;
      }
      return { operation: { op: set, key, change: { place } } };
    }
    default: {
      // `bench.paint`: one part of the thing itself, or of one of a robot's links.
      let link: string | null = null;
      if (given(asked.link)) {
        if (thing === 'camera') {
          return { problem: `${label} is a station camera, which has no links: "link" names one of a robot's` };
        }
        const named = linkOf(asked.link, key);
        if ('problem' in named) {
          return named;
        }
        if (typeof named.link !== 'string' || named.link.trim() === '') {
          return { problem: '"link" is the name of one of the robot\'s links, as bench.describe lists them' };
        }
        link = named.link.trim();
      }
      // The parts a thing has are said here, in the verb's own words.
      const has: readonly string[] = thing === 'camera' ? partsOf('camera') : link === null ? ROBOT_PARTS : LINK_PARTS;
      const { part } = asked;
      if (typeof part !== 'string' || !has.includes(part)) {
        const whose =
          thing === 'camera'
            ? `${label} is a station camera, which has ${quoted(has)} and no other part: it is drawn flat, in its colour`
            : link === null
              ? `a robot has ${quoted(has)}`
              : `a link has ${quoted(has)}: the plate is the robot's, under its base`;
        return { problem: `"part" is the one part the call paints${given(part) ? `, and ${JSON.stringify(part)} is none` : ''}: ${whose}` };
      }
      // What the call says of the part: a material's fields, each by its name. None of them takes the part back.
      const said = Object.fromEntries(MATERIAL_FIELDS.filter((field) => given(asked[field.name])).map((field) => [field.name, asked[field.name]]));
      const wrong = fieldProblems(said);
      if (wrong.length > 0) {
        return { problem: wrong.join('; ') };
      }
      return { operation: { op: set, key, change: { materials: painted(materials(key), link, part, said) } } };
    }
  }
}

/** What the bench's engine said it could not make of a verb's one operation, without the number it gives an operation in a list. */
export const problemsSaid = (problems: readonly string[]): string[] => problems.map((problem) => problem.replace(/^operation \d+: /, ''));
