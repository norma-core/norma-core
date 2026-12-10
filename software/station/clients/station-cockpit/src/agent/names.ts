/**
 * The bench's own words for what an agent names, and what the console works
 * with behind them. A person at the screen says "the Lamp's shoulder"; the
 * console keeps a key (`bus:<adapter>|<port>`), a motor's id, a signal's id
 * and a position in ticks. This turns the one into the other and back: a
 * robot by its label, a joint and a link by their names in the robot's
 * description, a station camera by its label, a thing of the bench (either
 * of the two) the one way, a servo's reading by robot, joint and field, what
 * a camera's orbit looks at, and degrees beside ticks.
 *
 * Every form a call names these by today goes on resolving: a robot's key, a
 * joint's number counted from 1 at the base, a camera's key. What cannot be
 * resolved is answered as a problem, in words that say what there is to name
 * instead. Nothing here reads the console: each function takes plain data
 * its caller holds, a robot as the bench resolved it among them.
 *
 * An angle is the description's and never a measurement (`bench/degrees.ts`),
 * so everything here that says one says "by the description".
 */

import { angleAt, angleEnds, positionAt, stepDegrees, stepTicks } from '../bench/degrees.ts';
import { DOGZILLA_PREFIX, isDogzillaKey, ROBOT_PREFIX } from '../bench/document.ts';
import type { Turning } from '../bench/frames.ts';
import { TICKS_A_TURN, type ServoRange } from '../bench/servo.ts';
import type { Orbit } from '../layout/orbit.ts';
import type { RobotDevice } from '../robot/identify.ts';
import { DOGZILLA_SERVOS } from '../robot/devices.mjs';
import { driveOf, type Drive } from '../robot/pose.ts';
import type { Joint } from '../robot/urdf.ts';
import { SERVO_FIELDS, type ServoField } from '../session/readings.ts';

/** A robot or a station camera, as far as naming one needs it: `console.describe` and the bench list them so. */
export interface Labelled {
  /** What the console knows it by within its site: `bus:<adapter>|<port>` for a robot, `camera:<queue>` for a camera. */
  key: string;
  /** Its label on the screen, as the bench has it. */
  label: string;
}

/**
 * A robot as its joints and links are named. A robot as the bench resolved
 * it (`ResolvedRobot`) is one as it stands, and so is the little a call has
 * of a robot today (its key, its label and `jointMotors`): what is left out
 * is what cannot be said of it.
 */
export interface NamedRobot extends Labelled {
  /** Which motor drives each joint, in the order of the robot's description. */
  jointMotors: readonly number[];
  /** The console's description of the robot: the joints each servo drives, and its links. Null, or left out, where it has none. */
  device?: Pick<RobotDevice, 'motors' | 'links'> | null;
  /** The robot's bus as the station's latest frame reads it: each motor's range, in ticks; null or left out for a robot not on a servo bus. */
  bus?: { motors: readonly { id: number; range: ServoRange }[] } | null;
  /** The joints of the description the station serves (`RobotDescription.joints`), once it has been read: where each begins and ends. */
  joints?: readonly Joint[] | null;
}

/** A joint of a robot: what an agent names it by, what the console works it by, and what degrees need. */
export interface NamedJoint {
  /** Its robot's label. */
  robot: string;
  /** Its robot's key. */
  key: string;
  /** Its name in the robot's description: the first of the joints its servo drives, which the others follow. Null where the console has no description of it. */
  name: string | null;
  /** Its number, counted from 1 at the base, as servos.list numbers them. */
  number: number;
  /** The bus its servo is on, as the bench keys it: `<adapter>|<port>`. */
  bus: string;
  /** Its servo's id on that bus. */
  motor: number;
  /** True where more ticks take it toward its lower limit, false toward its upper; null where the console has no description of it. */
  mirror: boolean | null;
  /** How the description lays it out, with where it begins and ends (`driveOf`); null until the description has been read. */
  drive: Drive | null;
  /** Its servo's range, in ticks; null where the station shows no such motor on the bus. */
  range: ServoRange | null;
}

/** A signal as the console has seen it (`SignalInfo`), as far as naming one needs it. */
export interface SeenSignal {
  id: string;
  path?: string;
  label?: string;
  servo?: { bus: string; motor: number; field: string };
  dogzilla?: { port: string; field: string; servo?: number };
}

/** What a call is told a thing may be named by, where what it said is no name at all. */
const ROBOT_FORM = 'a robot is its label on the screen ("Lamp"), or its key ("bus:…", "dogzilla:…")';
const JOINT_FORM = 'a joint is its name in its robot\'s description ("shoulder"), or its number counted from 1 at the base';
const LINK_FORM = 'a link is its name in its robot\'s description ("head")';
const CAMERA_FORM = 'a station camera is its label on the screen ("Camera 1"), or its key ("camera:…")';

/** What was said, where it is text with something in it; null otherwise. */
const textOf = (said: unknown): string | null => (typeof said === 'string' && said.trim() !== '' ? said.trim() : null);

/** The things a name names: those called exactly that, or where none is, those called that without regard to case. */
function called<T>(name: string, things: readonly T[], nameOf: (thing: T) => string): T[] {
  const exactly = things.filter((thing) => nameOf(thing) === name);
  if (exactly.length > 0) {
    return exactly;
  }
  const folded = name.toLowerCase();
  return things.filter((thing) => nameOf(thing).toLowerCase() === folded);
}

/** Things in a refusal, each with the key that tells it from another of the same label. */
const withKeys = (things: readonly Labelled[]): string => things.map((thing) => `${thing.key} (${thing.label})`).join(', ');

/**
 * What an answer names a robot or a station camera by: its label, where no
 * other of its site has the same, and its key where one has, or where the
 * bench has no such thing. `things` are the site's of its kind. Either is
 * what a call takes it by.
 */
export function nameFor(key: string, things: readonly Labelled[]): string {
  const thing = things.find((one) => one.key === key);
  return thing && things.filter((one) => one.label === thing.label).length === 1 ? thing.label : key;
}

/**
 * The robot a call names: by its label on the screen, exactly or failing that
 * without regard to case, or by its key as calls name it today: whole, with
 * "bus:" left off, or qualified with its site as an orbit's target may be.
 * `site` is the id of the site the robots are of.
 */
export function robotNamed<T extends Labelled>(said: unknown, robots: readonly T[], site: string): { robot: T } | { problem: string } {
  const name = textOf(said);
  if (name === null) {
    return { problem: `${JSON.stringify(said)} is no robot: ${ROBOT_FORM}` };
  }
  // A key is one robot's own, so it is looked for before any label.
  const byKey = robots.filter(
    (robot) => robot.key === name || robot.key === `${ROBOT_PREFIX}${name}` || robot.key === `${DOGZILLA_PREFIX}${name}` || `${site}:${robot.key}` === name,
  );
  const found = byKey.length > 0 ? byKey : called(name, robots, (robot) => robot.label);
  if (found.length === 1) {
    return { robot: found[0]! };
  }
  if (found.length === 0) {
    return { problem: `there is no robot ${JSON.stringify(name)} on site ${site}; its robots are ${robots.map((robot) => robot.label).join(', ') || 'none'}` };
  }
  return { problem: `more than one robot on site ${site} is called ${JSON.stringify(name)}; name it by its key: ${withKeys(found)}` };
}

/** The robot a servo bus is, by the bus as the bench keys it (`<adapter>|<port>`); null where the bench has none on it. */
export function robotOfBus<T extends Labelled>(bus: string, robots: readonly T[]): T | null {
  return robots.find((robot) => robot.key === `${ROBOT_PREFIX}${bus}`) ?? null;
}

/**
 * Every joint of a robot, from its base outwards: one for each motor the
 * bench has driving a joint, with the joint's name where the console has a
 * description of it.
 */
export function jointsOf(robot: NamedRobot): NamedJoint[] {
  const bus = robot.key.startsWith(ROBOT_PREFIX) ? robot.key.slice(ROBOT_PREFIX.length) : robot.key;
  return robot.jointMotors.map((motor, index) => {
    // A servo may drive several joints, the rest following the first: the first is the one it is named by.
    const driven = robot.device?.motors[index]?.[0];
    const described = driven ? robot.joints?.find((joint) => joint.name === driven.name) : undefined;
    return {
      robot: robot.label,
      key: robot.key,
      name: driven?.name ?? null,
      number: index + 1,
      bus,
      motor,
      mirror: driven ? driven.mirror === true : null,
      drive: driven ? driveOf(described, driven) : null,
      range: robot.bus?.motors.find((entry) => entry.id === motor)?.range ?? null,
    };
  });
}

/**
 * The joint of a robot a call names: by its name in the robot's description,
 * exactly or failing that without regard to case, or as calls name it today,
 * by its number counted from 1 at the base. A robot the console has no
 * description of has no names for its joints, and is said so.
 */
export function jointNamed(said: unknown, robot: NamedRobot): { joint: NamedJoint } | { problem: string } {
  const joints = jointsOf(robot);
  const names = joints.flatMap((joint) => (joint.name === null ? [] : [joint.name]));
  if (typeof said === 'number') {
    const joint = Number.isInteger(said) ? joints[said - 1] : undefined;
    return joint
      ? { joint }
      : { problem: `${robot.label} (${robot.key}) has ${joints.length} joint${joints.length === 1 ? '' : 's'}, counted from 1 at the base${names.length > 0 ? `: ${names.join(', ')}` : ''}` };
  }
  const name = textOf(said);
  if (name === null) {
    return { problem: `${JSON.stringify(said)} is no joint: ${JOINT_FORM}` };
  }
  const device = robot.device;
  if (!device) {
    return {
      problem: `the console has no description of ${robot.label} (${robot.key}), so its joints have no names; name one by its number, counted from 1 at the base, or its servo by "bus" and "motor"`,
    };
  }
  // Every joint a servo drives names that servo's joint: the ElRobot's jaws follow its gear.
  const driven = joints.flatMap((joint, index) => (device.motors[index] ?? []).map((each) => ({ joint, name: each.name })));
  const found = [...new Set(called(name, driven, (each) => each.name).map((each) => each.joint))];
  if (found.length === 1) {
    return { joint: found[0]! };
  }
  if (found.length === 0) {
    return { problem: `${robot.label}'s description has no joint ${JSON.stringify(name)}; its joints are ${names.join(', ') || 'none'}` };
  }
  return { problem: `more than one joint of ${robot.label} is called ${JSON.stringify(name)}; name it as its description writes it: ${found.map((joint) => joint.name).join(', ')}` };
}

/** The joint of a robot a motor drives, by the motor's id on the robot's bus; null where it drives none. */
export function jointOfMotor(motor: number, robot: NamedRobot): NamedJoint | null {
  return jointsOf(robot).find((joint) => joint.motor === motor) ?? null;
}

/** The link of a robot a call names, by its name in the robot's description, exactly or failing that without regard to case. */
export function linkNamed(said: unknown, robot: NamedRobot): { link: string } | { problem: string } {
  const name = textOf(said);
  if (name === null) {
    return { problem: `${JSON.stringify(said)} is no link: ${LINK_FORM}` };
  }
  if (!robot.device) {
    return { problem: `the console has no description of ${robot.label} (${robot.key}), so it knows no link of it` };
  }
  const found = called(name, robot.device.links, (link) => link);
  if (found.length === 1) {
    return { link: found[0]! };
  }
  if (found.length === 0) {
    return { problem: `${robot.label}'s description has no link ${JSON.stringify(name)}; its links are ${robot.device.links.join(', ') || 'none'}` };
  }
  return { problem: `more than one link of ${robot.label} is called ${JSON.stringify(name)}; name it as its description writes it: ${found.join(', ')}` };
}

/**
 * An orbit as a call wrote it, with what its points look at found on the
 * site's bench: a robot by its label or its key, made its key, which is
 * what the scene finds a robot by; and a link of it by its name in the
 * robot's description, as the description writes it. What a point names
 * that is not there is said, one line a point, with what the camera looks
 * at in its place; the orbit is set all the same. `robots` are the site's as
 * its station lists them, hidden or not, and `described` those the bench
 * has a description of.
 */
export function targetsNamed(
  orbit: Orbit,
  robots: readonly (Labelled & { hidden?: boolean })[],
  described: readonly NamedRobot[],
  site: string,
): { orbit: Orbit; problems: string[] } {
  const problems: string[] = [];
  const points = orbit.points.map((point, index) => {
    const target = point.target;
    if (target?.robot === undefined) {
      return point;
    }
    const which = `point ${index + 1}${point.name ? ` (${point.name})` : ''}`;
    const found = robotNamed(target.robot, robots, site);
    if ('problem' in found) {
      problems.push(`${which} looks at the middle of the bench: ${found.problem}`);
      return point;
    }
    const robot = found.robot;
    if (robot.hidden) {
      problems.push(`${which} looks at the middle of the bench: ${robot.label} is hidden on the bench`);
      return { ...point, target: { ...target, robot: robot.key } };
    }
    const { link: said, ...rest } = target;
    if (said === undefined) {
      return { ...point, target: { ...rest, robot: robot.key } };
    }
    const link = linkNamed(said, described.find((one) => one.key === robot.key) ?? { ...robot, jointMotors: [] });
    if ('problem' in link) {
      problems.push(`${which} looks at ${robot.label} as a whole: ${link.problem}`);
      return { ...point, target: { ...rest, robot: robot.key } };
    }
    return { ...point, target: { ...rest, robot: robot.key, link: link.link } };
  });
  return { orbit: { ...orbit, points }, problems };
}

/**
 * The station camera a call names: by its label on the screen, exactly or
 * failing that without regard to case, or by its key. It is one of the
 * station's own, which the bench lists; a view's camera is another thing,
 * and is named by `views.camera`.
 */
export function stationCameraNamed<T extends Labelled>(said: unknown, cameras: readonly T[], site: string): { camera: T } | { problem: string } {
  const name = textOf(said);
  if (name === null) {
    return { problem: `${JSON.stringify(said)} is no station camera: ${CAMERA_FORM}` };
  }
  const byKey = cameras.filter((camera) => camera.key === name);
  const found = byKey.length > 0 ? byKey : called(name, cameras, (camera) => camera.label);
  if (found.length === 1) {
    return { camera: found[0]! };
  }
  if (found.length === 0) {
    return { problem: `there is no station camera ${JSON.stringify(name)} on site ${site}; its station cameras are ${cameras.map((camera) => camera.label).join(', ') || 'none'}` };
  }
  return { problem: `more than one station camera on site ${site} is called ${JSON.stringify(name)}; name it by its key: ${withKeys(found)}` };
}

/** What marks a key as a station camera's, as the bench writes one. */
const CAMERA_PREFIX = 'camera:';
const THING_FORM = 'a thing on the bench is a robot or a station camera, by its label on the screen ("Lamp", "Camera 1") or its key ("bus:…", "dogzilla:…", "camera:…")';

/**
 * The thing on a site's bench a call names, robot or station camera, one way
 * for both: by its key (a robot's whole, with "bus:" left off, or qualified
 * with its site; a camera's whole), and failing that by its label on the
 * screen, exactly or without regard to case, among the robots and the cameras
 * together. What is written as a key ("bus:…", "camera:…") and is not on the
 * bench is taken as it is written, since a thing may be said of before its
 * station shows it. A label two things share is refused with their keys.
 */
export function thingNamed(said: unknown, robots: readonly Labelled[], cameras: readonly Labelled[], site: string): { thing: 'robot' | 'camera'; key: string } | { problem: string } {
  const name = textOf(said);
  if (name === null) {
    return { problem: `${JSON.stringify(said)} is no thing on the bench: ${THING_FORM}` };
  }
  const all = [...robots.map((one) => ({ thing: 'robot' as const, key: one.key, label: one.label })), ...cameras.map((one) => ({ thing: 'camera' as const, key: one.key, label: one.label }))];
  // A key is one thing's own, so it is looked for before any label.
  const byKey = all.filter(
    (one) => one.key === name || (one.thing === 'robot' && (one.key === `${ROBOT_PREFIX}${name}` || one.key === `${DOGZILLA_PREFIX}${name}` || `${site}:${one.key}` === name)),
  );
  const found = byKey.length > 0 ? byKey : called(name, all, (one) => one.label);
  if (found.length === 1) {
    return { thing: found[0]!.thing, key: found[0]!.key };
  }
  if (found.length > 1) {
    return { problem: `more than one thing on site ${site}'s bench is called ${JSON.stringify(name)}; name it by its key: ${withKeys(found)}` };
  }
  for (const [prefix, thing] of [[ROBOT_PREFIX, 'robot'], [DOGZILLA_PREFIX, 'robot'], [CAMERA_PREFIX, 'camera']] as const) {
    if (name.startsWith(prefix) && name.length > prefix.length) {
      return { thing, key: name };
    }
  }
  const listed = (things: readonly Labelled[]): string => things.map((thing) => thing.label).join(', ') || 'none';
  return { problem: `there is no robot or station camera ${JSON.stringify(name)} on site ${site}; its robots are ${listed(robots)}, and its station cameras ${listed(cameras)}` };
}

/**
 * A servo's reading among the signals the console has seen, by the bus it
 * is read off (as the bench keys it), its motor and its field: its id, as
 * every call takes a signal today.
 */
export function readingOf(bus: string, motor: number, field: ServoField, signals: readonly SeenSignal[]): { id: string } | { problem: string } {
  const onBus = signals.filter((signal) => signal.servo?.bus === bus);
  const found = onBus.find((signal) => signal.servo!.motor === motor && signal.servo!.field === field);
  if (found) {
    return { id: found.id };
  }
  const motors = [...new Set(onBus.map((signal) => signal.servo!.motor))].sort((a, b) => a - b);
  return {
    problem: `the console has seen no ${field} of motor ${motor} on bus ${bus}; ${motors.length === 0 ? 'it has seen no motor report there' : `the motors it has seen there are ${motors.join(', ')}`}`,
  };
}

/**
 * The servo's reading a call names by robot, joint and field, each as
 * `robotNamed` and `jointNamed` take them; the field is the position where
 * none is said. Answers its id, with the joint and the field it is of.
 */
export function readingNamed(
  said: { robot?: unknown; joint?: unknown; field?: unknown },
  robots: readonly NamedRobot[],
  signals: readonly SeenSignal[],
  site: string,
): { id: string; joint: NamedJoint; field: ServoField } | { problem: string } {
  const field = said.field ?? 'position';
  if (typeof field !== 'string' || !(SERVO_FIELDS as readonly string[]).includes(field)) {
    return { problem: `"field" is what is read off the servo: ${SERVO_FIELDS.join(', ')}` };
  }
  const robot = robotNamed(said.robot, robots, site);
  if ('problem' in robot) {
    return robot;
  }
  if (isDogzillaKey(robot.robot.key)) {
    return {
      problem: `${robot.robot.label} is a DOGZILLA, whose servos are not ST3215 servos on a bus; name its signals by label (such as "${robot.robot.label} FL thigh · angle" or "${robot.robot.label} · battery")`,
    };
  }
  const named = jointNamed(said.joint, robot.robot);
  if ('problem' in named) {
    return named;
  }
  const reading = readingOf(named.joint.bus, named.joint.motor, field as ServoField, signals);
  return 'problem' in reading ? reading : { id: reading.id, joint: named.joint, field: field as ServoField };
}

/** A joint as a sentence names it: by its name; as "joint 3" where its name is a number, as the SO-101's are; by its motor where it has none. */
export function jointSaid(joint: Pick<NamedJoint, 'name' | 'motor'>): string {
  if (joint.name === null) {
    return `motor ${joint.motor}`;
  }
  return /^\d+$/.test(joint.name) ? `joint ${joint.name}` : joint.name;
}

/**
 * What a lane shows a signal by, in the bench's words: a servo's reading by
 * its robot and joint ("Lamp shoulder"), and by its field too where that is
 * not the position ("Lamp shoulder · current"). Any other signal, and a
 * reading off a bus the bench has no robot on, keeps the name it has.
 */
export function signalLabel(signal: SeenSignal, robots: readonly NamedRobot[]): string {
  const dogzilla = signal.dogzilla;
  if (dogzilla) {
    const robot = robots.find((entry) => entry.key === `${DOGZILLA_PREFIX}${dogzilla.port}`);
    const prefix = robot ? robot.label : dogzilla.port.slice(dogzilla.port.lastIndexOf('/') + 1);
    if (dogzilla.field === 'angle' || dogzilla.field === 'position') {
      const servo = DOGZILLA_SERVOS.find((item) => item.id === dogzilla.servo);
      return `${prefix} ${servo?.label ?? `servo ${dogzilla.servo}`} · ${dogzilla.field}`;
    }
    return `${prefix} · ${dogzilla.field}`;
  }
  const servo = signal.servo;
  const robot = servo ? robotOfBus(servo.bus, robots) : null;
  if (!servo || !robot) {
    return signal.label ?? signal.path ?? signal.id;
  }
  // A lane is named with every scene, so only the joint's name is looked up: the first joint its servo drives, as `jointsOf` names it.
  const joint = robot.device?.motors[robot.jointMotors.indexOf(servo.motor)]?.[0]?.name ?? null;
  const name = `${robot.label} ${jointSaid({ name: joint, motor: servo.motor })}`;
  return servo.field === 'position' ? name : `${name} · ${servo.field}`;
}

/** An angle or a step as it is written: to a tenth of a degree, about what one tick of a servo is. */
export function degreesSaid(degrees: number): string {
  // Adding zero keeps a small negative angle from being written as -0.0.
  return `${(Math.round(degrees * 10) / 10 + 0).toFixed(1)}°`;
}

/** A joint as an answer gives it beside its motor: its name, or its number, counted from 1 at the base, where the console has no description to name it by. Either is what a call takes it by. */
export const jointGiven = (joint: Pick<NamedJoint, 'name' | 'number'>): string | number => joint.name ?? joint.number;

/** A joint as the subject of a sentence, with its robot: "Lamp's shoulder". */
export const ofRobot = (joint: NamedJoint): string => `${joint.robot}'s ${jointSaid(joint)}`;

/** What is said of a joint the console has no description of: without one it has no name, no angle and no direction. */
const undescribed = (joint: NamedJoint): string => `the console has no description of ${joint.robot}'s joint ${joint.number}`;

/**
 * The ticks of a step said in degrees: as many as the servo counts for
 * them, signed by the description, more degrees being toward the joint's
 * upper limit. Refused for a joint the console has no description of, where
 * degrees have no direction.
 */
export function ticksOfStep(degrees: number, joint: NamedJoint): { ticks: number } | { problem: string } {
  return joint.mirror === null
    ? { problem: `${undescribed(joint)}, so it does not know which way more ticks turn it; say a step there in ticks` }
    : { ticks: stepTicks(degrees, { mirror: joint.mirror }) };
}

/** The degrees of a step in ticks, signed by the description: what an answer gives beside the ticks. */
export function degreesOfStep(ticks: number, joint: NamedJoint): { degrees: number } | { problem: string } {
  return joint.mirror === null
    ? { problem: `${undescribed(joint)}, so it does not know which way more ticks turn it; a step there is said in ticks` }
    : { degrees: stepDegrees(ticks, { mirror: joint.mirror }) };
}

/** What laying an angle over a joint needs: how the description has it run, and its servo's own range; or why it has no angle, in words. */
function layOf(joint: NamedJoint): { drive: Drive; range: ServoRange } | { why: string } {
  if (joint.mirror === null) {
    return { why: undescribed(joint) };
  }
  if (joint.drive === null) {
    return { why: 'the console has not read where the description has it begin and end' };
  }
  if (joint.drive.prismatic) {
    return { why: 'it slides, and has a distance in place of an angle' };
  }
  if (joint.range === null) {
    return { why: `the station shows no motor ${joint.motor} on its bus` };
  }
  if (!joint.range.calibrated) {
    return { why: 'its servo has no calibrated range' };
  }
  return { drive: joint.drive, range: joint.range };
}

/**
 * The angle a joint is at for a position of its servo, in degrees by the
 * description: the angle it is drawn at. Whoever says it says "by the
 * description".
 */
export function angleOf(position: number, joint: NamedJoint): { degrees: number } | { problem: string } {
  const lay = layOf(joint);
  return 'why' in lay ? { problem: `${ofRobot(joint)} has no angle by the description: ${lay.why}` } : { degrees: angleAt(position, lay.drive, lay.range) };
}

/**
 * The position of a joint's servo for an angle said by the description, in
 * ticks. An angle outside the joint's range is refused, with the range: taken
 * to the nearer end, a joint asked for an angle it has not would be sent to
 * its limit in silence.
 */
export function positionOf(degrees: number, joint: NamedJoint): { position: number } | { problem: string } {
  const lay = layOf(joint);
  if ('why' in lay) {
    return { problem: `${ofRobot(joint)} has no angle by the description: ${lay.why}` };
  }
  const position = positionAt(degrees, lay.drive, lay.range);
  if (position === null) {
    const { bottom, top } = angleEnds(lay.drive);
    return { problem: `${ofRobot(joint)} goes from ${degreesSaid(Math.min(bottom, top))} to ${degreesSaid(Math.max(bottom, top))} by the description; ${degreesSaid(degrees)} is outside that` };
  }
  return { position };
}

/**
 * A number of degrees as an answer gives it beside ticks: to a thousandth,
 * which is finer than a tick of any servo, so that said back it is the same
 * ticks. What is written in a sentence is to a tenth (`degreesSaid`).
 */
const degreesGiven = (degrees: number): number => Math.round(degrees * 1000) / 1000 + 0;

/** How many ticks a servo went from one position to another, counted the short way round its turn, as the motion counts them. */
const ticksBetween = (from: number, to: number): number => ((to - from + TICKS_A_TURN * 1.5) % TICKS_A_TURN) - TICKS_A_TURN / 2;

/**
 * The step a servo made from one position to where it came to rest, in its
 * own degrees and signed by the description, as an answer gives it beside
 * the ticks; null where the console does not know which way the joint goes.
 */
export function stepBeside(from: number, settled: number, joint: NamedJoint): number | null {
  const step = degreesOfStep(ticksBetween(from, settled), joint);
  return 'degrees' in step ? degreesGiven(step.degrees) : null;
}

/** The angles of a joint beside positions of its servo: each under its position's name with "Deg" after it, or why the joint has none. */
export type AnglesBeside<K extends string> = Record<`${K}Deg`, number> | { why: string };

/**
 * The angles by the description that an answer gives beside positions in
 * ticks: `{ from: 2000 }` is answered `{ fromDeg: 50 }`. They are the angles
 * the joint is drawn at and never a measurement, so whoever gives them
 * gives them as by the description. Where the joint has no angle, `why`
 * says so in their place.
 */
export function anglesBeside<K extends string>(positions: Record<K, number>, joint: NamedJoint): AnglesBeside<K> {
  const lay = layOf(joint);
  if ('why' in lay) {
    return { why: `${ofRobot(joint)} has no angle by the description: ${lay.why}` };
  }
  const angles = Object.entries<number>(positions).map(([name, position]) => [`${name}Deg`, degreesGiven(angleAt(position, lay.drive, lay.range))]);
  return Object.fromEntries(angles) as Record<`${K}Deg`, number>;
}

/**
 * The angle by the description a joint is at for any position of its servo,
 * to a thousandth as an answer gives it beside the ticks; or why the joint
 * has none, in words that follow "no angle by the description". A record of
 * many positions lays each over the joint by this, the joint looked up once.
 */
export function anglesFor(joint: NamedJoint): ((position: number) => number) | { why: string } {
  const lay = layOf(joint);
  return 'why' in lay ? { why: lay.why } : (position) => degreesGiven(angleAt(position, lay.drive, lay.range));
}

/** Where a joint's servo is, in ticks and in degrees by the description; in ticks alone for a joint the console has no description of. */
export function placeSaid(joint: NamedJoint, position: number): string {
  if (joint.mirror === null) {
    return `${position} ticks`;
  }
  const lay = layOf(joint);
  return `${position} ticks, ${'why' in lay ? `no angle by the description (${lay.why})` : `${degreesSaid(angleAt(position, lay.drive, lay.range))} by the description`}`;
}

/**
 * How far a joint's servo went from one position to where it came to rest,
 * as a sentence says it after the joint's name: the ticks, the step they are
 * in the servo's own degrees, and the angles by the description it left and
 * came to. The ticks are counted the short way round the servo's turn.
 */
export function travelSaid(joint: NamedJoint, from: number, settled: number): string {
  const ticks = ticksBetween(from, settled);
  if (ticks === 0) {
    return `stayed at ${placeSaid(joint, settled)}`;
  }
  const step = degreesOfStep(ticks, joint);
  const went = `went ${ticks} tick${Math.abs(ticks) === 1 ? '' : 's'}${'degrees' in step ? `, a step of ${degreesSaid(step.degrees)}` : ''}`;
  if (joint.mirror === null) {
    return went;
  }
  const lay = layOf(joint);
  return 'why' in lay
    ? `${went}; no angle by the description (${lay.why})`
    : `${went}: from ${degreesSaid(angleAt(from, lay.drive, lay.range))} to ${degreesSaid(angleAt(settled, lay.drive, lay.range))} by the description`;
}

/**
 * How far past its two ends a joint was read on the way, where that is more than `beyond` ticks: the fewest and the
 * most ticks it was read at; null for a joint that went no further than where it began and where it settled.
 */
export function wentFurther(from: number, settled: number, least: number, most: number, beyond: number): { least: number; most: number } | null {
  return least < Math.min(from, settled) - beyond || most > Math.max(from, settled) + beyond ? { least, most } : null;
}

/**
 * Where a joint went over a chain of poses, in the few words of a move's answer, after the joint's name: the angles
 * by the description it left and came to, with the ticks it settled at, what it was asked where it settled elsewhere,
 * and where it was read on the way where that went past its two ends by more than `beyond` ticks (out and back). A
 * joint the console has no angle for is said in ticks alone.
 */
export function poseTravelSaid(joint: NamedJoint | null, from: number, asked: number, settled: number, least: number, most: number, beyond: number): string {
  const lay = joint && joint.mirror !== null ? layOf(joint) : null;
  const at = (ticks: number): string | null => (lay && !('why' in lay) ? degreesSaid(angleAt(ticks, lay.drive, lay.range)) : null);
  const ticks = `${settled} ticks${asked === settled ? '' : `, asked ${asked}`}`;
  const further = wentFurther(from, settled, least, most, beyond);
  const way = further ? `, read from ${at(further.least) ?? further.least} to ${at(further.most) ?? `${further.most} ticks`} on the way` : '';
  if (ticksBetween(from, settled) === 0) {
    return `${further ? 'came back to' : 'stayed at'} ${at(settled) ?? ''}${at(settled) ? ` (${ticks})` : ticks}${way}`;
  }
  return at(from) ? `${at(from)} to ${at(settled)} (${ticks})${way}` : `${from} to ${ticks}${way}`;
}

/** Where a joint goes from and to by the description, the lesser angle first: "35.0° to 105.0°". Null where it has no angle to say that by: no description, one not read yet, or a joint that slides. */
function rangeSaid(joint: NamedJoint): string | null {
  if (joint.mirror === null || joint.drive === null || joint.drive.prismatic) {
    return null;
  }
  const { bottom, top } = angleEnds(joint.drive);
  return `${degreesSaid(Math.min(bottom, top))} to ${degreesSaid(Math.max(bottom, top))}`;
}

/**
 * Which way a few more ticks move a joint on the bench, as a list says it:
 * in the robot's own directions, as `jointTurnings` found them for the pose
 * the robot is drawn in, from where the robot stands now, and whether more
 * degrees go the same way or the other (a summary says only the other); or
 * why that is not known. `brief` is a summary's fewer words, whose list says once above its
 * lines that they are from where the robot stands now, and that left and
 * right are the robot's own.
 */
function turnsWords(joint: NamedJoint, turning: Turning, brief = false): string {
  if (joint.mirror === null) {
    return `which way more ticks move it is not known: ${undescribed(joint)}`;
  }
  if ('why' in turning) {
    return `which way more ticks move it on the bench is not known: ${turning.why}`;
  }
  // More degrees are more ticks, or fewer where the servo is mirrored to the joint: said, so a step in degrees needs no sum.
  // A summary, held under 2,000 characters, says only the joints whose degrees go against their ticks.
  if (brief) {
    return `more ticks${joint.mirror ? ' (fewer degrees)' : ''} ${turning.brief}`;
  }
  return `more ticks ${joint.mirror ? '(fewer degrees)' : 'and degrees'} ${turning.said}, from where it stands now`;
}

/**
 * One sentence of which way a few more ticks move a joint on the bench,
 * from where its robot stands now, in the robot's own directions: "more ticks
 * tip the head back, from where it stands now". `turning` is what
 * `jointTurnings` found for the joint, or why it found nothing.
 */
export function turnsSaid(joint: NamedJoint, turning: Turning): string {
  return turnsWords(joint, turning);
}

/**
 * One line for a joint in a list of servos: its name, where its servo is in
 * ticks and in degrees by the description, whether it is free or holding,
 * which way a few more ticks move it on the bench from where it stands now
 * (`turning`, as `jointTurnings` found it), and the angles it goes between by
 * the description. `reading` is the servo's latest, null where the station
 * has none; a servo with torque on is holding, and one whose torque is null
 * is said neither, where the list says it once for all its joints. `brief` is the line as a
 * summary has it, shorter: its turning in fewer words and without the angles
 * it goes between. Its angles are by the description, its turning from where
 * it stands now and its left and right the robot's all the same, which
 * whoever lists the lines says once above them.
 */
export function servoLine(joint: NamedJoint, reading: { position: number; torque: boolean | null } | null, turning: Turning, brief = false): string {
  const held = reading === null || reading.torque === null ? [] : [reading.torque ? 'holding' : 'free'];
  if (joint.mirror === null) {
    return [`${jointSaid(joint)}: ${reading === null ? 'no reading' : `${reading.position} ticks`}`, ...held, `no name, angle or direction: ${undescribed(joint)}`].join('; ');
  }
  const range = rangeSaid(joint);
  if (!brief) {
    return [`${jointSaid(joint)}: ${reading === null ? 'no reading' : placeSaid(joint, reading.position)}`, ...held, turnsWords(joint, turning), ...(range === null ? [] : [`it goes from ${range} by the description`])].join('; ');
  }
  const lay = layOf(joint);
  const at = reading === null ? 'no reading' : `${reading.position} ticks, ${'why' in lay ? `no angle (${lay.why})` : degreesSaid(angleAt(reading.position, lay.drive, lay.range))}`;
  // A summary's line leaves out the angles the joint goes between, which full says: a summary of a bench is held under 2,000 characters.
  return [`${jointSaid(joint)}: ${at}`, ...held, turnsWords(joint, turning, true)].join('; ');
}
