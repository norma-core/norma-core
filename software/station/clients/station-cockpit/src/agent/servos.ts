/**
 * What an agent may ask of a site's servos: read every bus, move one joint a
 * little, move several of one bus together through a short chain of small
 * poses, or let go. The station facts and the command queue come through the
 * site's `ServoWorld`; the guards and the move itself are the bench's
 * (`bench/motion.ts`). A move is refused unless a person has allowed motion
 * for the site, and only one move or release runs on a site at a time.
 *
 * A servo is named in the bench's words, by its robot and its joint, or as
 * the station has it, by its bus and its id; and a move says where the joint
 * goes in ticks or in degrees (`names.ts`). Either way what reaches the
 * motion is a bus, a motor and ticks: its bounds and its guard are its own,
 * and see nothing of how the call was said.
 *
 * An answer says the same both ways: the robot and the joint by their
 * names, and degrees beside the ticks. A step's degrees are the servo's own;
 * an angle is the description's, the one the joint is drawn at, and is given
 * under `byDescription`.
 */

import {
  busNamed,
  busesOf,
  MOTION,
  moveMotor,
  movePoses,
  posesSaid,
  releaseMotors,
  voltageFloorDecivolts,
  type MotionStation,
  type MotionTiming,
  type MoveAsked,
  type MovedPoses,
  type PosedJoint,
  type PosesAsked,
  type ReleaseAsked,
} from '../bench/motion.ts';
import { isDogzillaKey, robotKey } from '../bench/document.ts';
import { jointTurnings, type Turning } from '../bench/frames.ts';
import { TICKS_A_TURN } from '../bench/servo.ts';
import type { Change } from '../console/changes.ts';
import type { AgentAnswer, SiteWorld, World } from './methods.ts';
import { keepFound, keepMoved, plannedRobot, planSent, planServos, pointLine, towardAsked, type PlanSent } from './plan.ts';
import { readingsSaid, scopeAsked, whereSaid, wrongIn } from './reads.ts';
import {
  anglesBeside,
  degreesSaid,
  jointGiven,
  jointNamed,
  jointOfMotor,
  jointSaid,
  jointsOf,
  nameFor,
  ofRobot,
  placeSaid,
  positionOf,
  robotNamed,
  robotOfBus,
  servoLine,
  stepBeside,
  ticksOfStep,
  poseTravelSaid,
  travelSaid,
  wentFurther,
  turnsSaid,
  type NamedJoint,
  type NamedRobot,
} from './names.ts';

/** Sites with a move or a release in flight: one at a time, so two agents cannot interleave writes on one bus. */
const busy = new Set<string>();
const busyTold = new Set<() => void>();

/** Notes that a site's move or release began or ended, and tells whoever watches (the tray). */
function markBusy(site: string, running: boolean): void {
  if (running) {
    busy.add(site);
  } else {
    busy.delete(site);
  }
  for (const told of busyTold) {
    told();
  }
}

/** The sites with a move or a release running now, by their ids. */
export function movesRunning(): ReadonlySet<string> {
  return busy;
}

/** Told whenever a move or a release begins or ends on any site; returns what stops it. */
export function onMovesRunning(told: () => void): () => void {
  busyTold.add(told);
  return () => {
    busyTold.delete(told);
  };
}

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string): AgentAnswer => ({ ok: false, error: { message } });

/** The words for a site a call names and the console does not show. */
export function noSite(world: World, site?: string): string {
  const sites = world.sites().map((entry) => entry.id);
  return site === undefined
    ? 'the console has no site attached; attach a station first'
    : `there is no site ${JSON.stringify(site)}; the console shows ${sites.join(', ') || 'none'}`;
}

/**
 * Notes a servo's motion in the console's log of changes, as the agent's:
 * made when the call began, and at rest the moment the move ended, which is
 * now. The robot is the one of the bus asked for, where the bench has it,
 * by the name a call takes it by.
 */
function noteMotion(world: World, at: SiteWorld, bus: string, startedMs: number, said: string): Change | null {
  const found = busNamed(at.servos().facts(), bus);
  const changes = world.changes();
  const change = changes.record({ site: at.id, ...('bus' in found ? { robot: nameFor(robotKey(found.bus), at.servos().robots()) } : {}), said }, { by: 'agent', atMs: startedMs, doneAtMs: changes.now() });
  // Where the robot stands after it, for a plan that takes it back there (`asAt`).
  if (change && 'bus' in found) {
    keepMoved(at, found.bus.key, change.change);
  }
  return change;
}

/**
 * Which way a few more ticks move each joint of a site's robots, from where
 * each stands now, as the bench draws them (`jointTurnings`), by the robot's
 * key; a robot the bench does not draw is said so.
 */
function turningsOn(at: SiteWorld): (robot: NamedRobot, joint: NamedJoint) => Turning {
  const turnings = jointTurnings(at.bench().drawn().robots);
  return (robot, joint) => {
    const found = turnings.get(robot.key);
    if (!found) {
      return { why: `the bench does not draw ${robot.label}` };
    }
    return 'why' in found ? found : (found.joints[joint.number - 1] ?? { why: `the console's description of ${robot.label} has no joint ${joint.number}` });
  };
}

/**
 * A joint in the bench's words beside its motor in a list: its name, its
 * angle by the description where its servo reads and the angles at either
 * end of its servo's range, and which way a few more ticks move it on the
 * bench from where it stands now. Nothing for a joint the console has no
 * description of, which is said once of its robot.
 */
function jointListed(joint: NamedJoint, position: number | null, turning: Turning): Record<string, unknown> {
  if (joint.name === null) {
    return {};
  }
  const positions: Record<string, number> = { ...(position === null ? {} : { angle: position }), ...(joint.range === null ? {} : { bottom: joint.range.min, top: joint.range.max }) };
  return { name: joint.name, ...(Object.keys(positions).length === 0 ? {} : { byDescription: anglesBeside(positions, joint) }), turns: turnsSaid(joint, turning) };
}

/**
 * The lines of a list of servos that say a robot's joints in the bench's
 * words, one a joint, or the one joint a read named; one line for a robot
 * the console has no description of. `brief` is a summary's: each line
 * shorter, and said once at the robot's head what its angles are by, what
 * its ways are, and, where every joint listed holds or every one is free,
 * that.
 */
function robotLines(robot: NamedRobot, bus: ReturnType<typeof busesOf>[number], turning: (robot: NamedRobot, joint: NamedJoint) => Turning, only: NamedJoint | null = null, brief = false): string[] {
  const joints = jointsOf(robot).filter((joint) => only === null || joint.motor === only.motor);
  // A summary's site line does not list the buses, so a robot's header says how many servos its bus has.
  const where = brief ? `  ${robot.label}, bus ${bus.adapter ?? bus.port}, ${servosSaid(bus.motors.length)}` : `  ${robot.label}, on bus ${bus.adapter ?? bus.port}`;
  const liveOf = (joint: NamedJoint) => bus.motors.find((motor) => motor.id === joint.motor)?.live ?? null;
  if (jointsOf(robot).every((joint) => joint.name === null)) {
    const undescribed = 'the console has no description of it, so its joints have no names, angles or directions';
    // In full the motors' ticks are beside the words; a summary has them here, each joint by the number a call takes it by.
    return brief ? [`${where}; ${undescribed}:`, ...joints.map((joint) => bareLine(`joint ${joint.number} (motor ${joint.motor})`, liveOf(joint)))] : [`${where}: ${undescribed}; they are told by motor, in ticks`];
  }
  // Said once where it is the same for every joint: a summary of a bench is held under 2,000 characters.
  const torques = new Set(joints.map((joint) => liveOf(joint)?.torque ?? null));
  const alike = brief && joints.length > 1 && torques.size === 1 && !torques.has(null) ? (torques.has(true) ? 'holding' : 'free') : null;
  return [
    `${where}${alike === null ? '' : `, all ${alike}`}${brief ? "; angles by the description, ways the robot's as it stands now" : ''}:`,
    ...joints.map((joint) => {
      const live = liveOf(joint);
      return `    ${servoLine(joint, live ? { position: live.position, torque: alike === null ? live.torque : null } : null, turning(robot, joint), brief)}`;
    }),
  ];
}

const servosSaid = (count: number): string => `${count} servo${count === 1 ? '' : 's'}`;

/** A servo's line where nothing names its joint: where it is in ticks, and whether it is free or holding. */
const bareLine = (subject: string, live: { position: number; torque: boolean } | null): string => `    ${subject}: ${live ? `${live.position} ticks; ${live.torque ? 'holding' : 'free'}` : 'no reading'}`;

/** The facts and the command queue a motion needs, from the site's world. */
function stationOf(servos: ReturnType<SiteWorld['servos']>): MotionStation {
  return {
    facts: () => servos.facts(),
    live: () => servos.fresh(),
    frameAgeMs: () => servos.frameAgeMs(),
    allowed: () => servos.allowed(),
    enqueue: (queueId, packets) => servos.enqueue(queueId, packets),
  };
}

/** How a call names a servo, where it named none. */
const SERVO_FORM =
  'a servo is named by "robot" and "joint" (the robot\'s label or key; the joint\'s name in its description, or its number counted from 1 at the base), or by "bus" (the adapter serial, the bus key or the port that servos.list shows) and "motor" (its id there)';

/** The servo a call is about, or every servo of a bus: as the motion takes it, and as the bench has it. */
interface ServoNamed {
  /** The bus as the motion finds one: its key where a robot named it, or as the call said it. */
  bus: string;
  /** The servo's id on the bus; none where the call is about every servo of it. */
  motor?: number;
  /** The robot the bus is, where the bench has one on it. */
  robot: NamedRobot | null;
  /** The joint the servo drives, where the bench has it driving one. */
  joint: NamedJoint | null;
}

/**
 * The servo a call names: by "robot" and "joint", in the bench's words, or
 * by "bus" and "motor" as before. `whole` is whether the call may name no
 * joint and mean every servo of the bus. What names none is said in words.
 */
function servoNamed(asked: Record<string, unknown>, at: SiteWorld, method: string, whole: boolean): ServoNamed | string {
  const robots = at.servos().robots();
  if (asked.robot !== undefined || asked.joint !== undefined) {
    if (asked.bus !== undefined || asked.motor !== undefined) {
      return `${method} names a servo by "robot" and "joint", or by "bus" and "motor"; not both`;
    }
    if (asked.robot === undefined) {
      return '"joint" is a joint of a robot: name the robot as "robot", by its label or its key';
    }
    const robot = robotNamed(asked.robot, robots, at.id);
    if ('problem' in robot) {
      return robot.problem;
    }
    if (isDogzillaKey(robot.robot.key)) {
      return `${robot.robot.label} is a DOGZILLA, whose servos are not ST3215 servos on a bus; read it with dogzilla.list, or use dogzilla.action and dogzilla.stop`;
    }
    if (asked.joint === undefined && whole) {
      return { bus: jointBus(robot.robot), robot: robot.robot, joint: null };
    }
    // A joint left out is told with the joints there are: what a number out of range is answered.
    const joint = jointNamed(asked.joint ?? 0, robot.robot);
    if ('problem' in joint) {
      return asked.joint === undefined ? `"joint" says which joint: ${joint.problem}` : joint.problem;
    }
    return { bus: joint.joint.bus, motor: joint.joint.motor, robot: robot.robot, joint: joint.joint };
  }
  if (typeof asked.bus !== 'string' || asked.bus.trim() === '') {
    return SERVO_FORM;
  }
  if (asked.motor === undefined ? !whole : typeof asked.motor !== 'number' || !Number.isInteger(asked.motor) || asked.motor <= 0) {
    return whole ? '"motor" is a positive whole servo id on that bus, where one is named' : '"motor" is a positive whole servo id on that bus';
  }
  // The robot and the joint are found for what is said of them after; a bus the station has not is the motion's to refuse.
  const found = busNamed(at.servos().facts(), asked.bus);
  const robot = 'bus' in found ? robotOfBus(found.bus.key, robots) : null;
  const motor = asked.motor as number | undefined;
  return { bus: asked.bus, ...(motor === undefined ? {} : { motor }), robot, joint: robot && motor !== undefined ? jointOfMotor(motor, robot) : null };
}

/** The bus a robot is, as the bench keys it: its key without what marks it a robot's. */
const jointBus = (robot: NamedRobot): string => robot.key.replace(/^bus:/, '');

/** The fields of a call that are numbers where they are there; the first that is not is said. */
function notNumbers(asked: Record<string, unknown>, fields: readonly string[]): string | null {
  const wrong = fields.find((field) => asked[field] !== undefined && (typeof asked[field] !== 'number' || !Number.isFinite(asked[field])));
  return wrong === undefined ? null : `"${wrong}" is a number`;
}

/** The speed, acceleration and torque a call says, as the motion takes them. */
function paceAsked(asked: Record<string, unknown>): Pick<MoveAsked, 'speed' | 'acceleration' | 'torque'> {
  return {
    ...(asked.speed === undefined ? {} : { speed: asked.speed as number }),
    ...(asked.acceleration === undefined ? {} : { acceleration: asked.acceleration as number }),
    ...(asked.torque === undefined ? {} : { torque: asked.torque as number }),
  };
}

/** A move as it was asked: what the motion is given, the servo as the bench has it, and what was said in degrees where it was. */
interface MoveNamed {
  asked: MoveAsked;
  named: ServoNamed;
  /** What the call said in degrees and the ticks it came to, in words; null where it said ticks. */
  inDegrees: string | null;
}

/**
 * The parameters of `servos.move`, checked, with the servo found and degrees
 * made ticks; or what is wrong with them, in words. Where the joint goes is
 * said once: "to" or "by" in ticks, or "toDeg" or "byDeg" in degrees. What
 * the ticks may be is the motion's to judge.
 */
function moveAsked(params: unknown, at: SiteWorld): MoveNamed | string {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return 'servos.move takes { "robot", "joint" } or { "bus", "motor" }, one of "to", "by", "toDeg" and "byDeg", and optionally "speed", "acceleration" and "torque"';
  }
  const asked = params as Record<string, unknown>;
  const known = ['robot', 'joint', 'bus', 'motor', 'to', 'by', 'toDeg', 'byDeg', 'speed', 'acceleration', 'torque'];
  const unknown = Object.keys(asked).filter((field) => !known.includes(field));
  if (unknown.length > 0) {
    return `servos.move takes ${known.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`;
  }
  const named = servoNamed(asked, at, 'servos.move', false);
  if (typeof named === 'string') {
    return named;
  }
  const wrong = notNumbers(asked, ['to', 'by', 'toDeg', 'byDeg', 'speed', 'acceleration', 'torque']);
  if (wrong) {
    return wrong;
  }
  const motion = { bus: named.bus, motor: named.motor!, ...paceAsked(asked) };
  const said = ['to', 'by', 'toDeg', 'byDeg'].filter((field) => asked[field] !== undefined);
  if (asked.toDeg === undefined && asked.byDeg === undefined) {
    // In ticks, as before: that one of the two is said, and only one, is the motion's to say.
    return {
      asked: { ...motion, ...(asked.to === undefined ? {} : { to: asked.to as number }), ...(asked.by === undefined ? {} : { by: asked.by as number }) },
      named,
      inDegrees: null,
    };
  }
  if (said.length > 1) {
    return `where the joint goes is said once, as "to" or "by" in ticks or as "toDeg" or "byDeg" in degrees; not as ${said.map((field) => `"${field}"`).join(' and ')}`;
  }
  const joint = named.joint;
  if (!joint) {
    return `motor ${named.motor} on bus ${named.bus} drives no joint of a robot on the bench, so degrees say nothing of it; say "to" or "by" in ticks`;
  }
  if (asked.byDeg !== undefined) {
    const step = ticksOfStep(asked.byDeg as number, joint);
    if ('problem' in step) {
      return step.problem;
    }
    if (step.ticks === 0) {
      // A step of no ticks is no step, said in ticks or in degrees.
      return `"byDeg" ${asked.byDeg as number} is under half a tick of the servo, a step of nothing: one tick is ${(360 / TICKS_A_TURN).toFixed(3)}°`;
    }
    return { asked: { ...motion, by: step.ticks }, named, inDegrees: `a step of ${degreesSaid(asked.byDeg as number)} is ${step.ticks} ticks` };
  }
  const place = positionOf(asked.toDeg as number, joint);
  if ('problem' in place) {
    return place.problem;
  }
  return { asked: { ...motion, to: place.position }, named, inDegrees: `${degreesSaid(asked.toDeg as number)} by the description is ${place.position} ticks` };
}

/** A chain of poses as it was asked: what the motion is given, the robot its bus is where the bench has one, and what was said in degrees where it was. */
interface PosesNamed {
  asked: PosesAsked;
  named: ServoNamed;
  /** The poses said in degrees, in the ticks they came to, each joint by its name; null where they were said in ticks. */
  inDegrees: string | null;
  /** The plan moved by its number, in its chains; null where the poses were said. */
  plan: PlanSent | null;
}

/** What a chain's poses are, where a call said none of them or said them wrong. */
const POSES_FORM =
  'a chain\'s poses are said once: "poses" in ticks, each { "<joint name or motor id>": <target in ticks>, ... }, "posesDeg" in degrees by the description, each { "<joint name>": <degrees>, ... }, "stepsDeg" in steps of degrees from where each joint stands, each { "<joint name>": <degrees>, ... }, or "plan", a plan\'s number as servos.plan gave it';

/** The ways a chain's poses may be said, one of which a call says. */
const POSE_FORMS = ['poses', 'posesDeg', 'stepsDeg', 'plan'] as const;

/**
 * The poses of a chain said in degrees, each joint by its name in the
 * robot's description and its angle by the description, made the ticks the
 * motion takes, by each joint's motor's id. An angle outside a joint's range
 * is refused as `toDeg` refuses it, with the pose it is in.
 */
function posesInTicks(written: unknown[], named: ServoNamed): { poses: Record<string, number>[]; said: Record<string, number>[] } | string {
  const robot = named.robot;
  if (!robot) {
    return `the bench has no robot on bus ${named.bus} whose joints have names, so degrees say nothing of its motors; say the poses in ticks, as "poses"`;
  }
  const poses: Record<string, number>[] = [];
  const said: Record<string, number>[] = [];
  for (const [index, angles] of written.entries()) {
    if (typeof angles !== 'object' || angles === null || Array.isArray(angles)) {
      return `pose ${index + 1} of "posesDeg" is no pose: each is { "<joint name>": <degrees by the description>, ... }, as { "shoulder": 80 }`;
    }
    const byId: Record<string, number> = {};
    const byName: Record<string, number> = {};
    for (const [key, degrees] of Object.entries(angles as Record<string, unknown>)) {
      if (typeof degrees !== 'number' || !Number.isFinite(degrees)) {
        return `pose ${index + 1} asks ${JSON.stringify(key)} for ${JSON.stringify(degrees)}; an angle is a number of degrees by the description`;
      }
      const joint = jointNamed(key, robot);
      if ('problem' in joint) {
        return `pose ${index + 1}: ${joint.problem}`;
      }
      const id = String(joint.joint.motor);
      if (id in byId) {
        return `pose ${index + 1} names ${jointSaid(joint.joint)} twice, ${JSON.stringify(key)} among them`;
      }
      const place = positionOf(degrees, joint.joint);
      if ('problem' in place) {
        return `pose ${index + 1}: ${place.problem}`;
      }
      byId[id] = place.position;
      byName[jointSaid(joint.joint)] = place.position;
    }
    poses.push(byId);
    said.push(byName);
  }
  return { poses, said };
}

/**
 * The poses of a chain said as steps in degrees, each joint by its name and
 * its step in the servo's own degrees, signed as `byDeg` is, from where the
 * joint stands as the call begins: not from where the pose before left it,
 * so a gesture that goes out and back says 5 and then 0. They are made the
 * ticks the motion takes, by each joint's motor's id. A pose further than
 * the motion takes from the one before, for any joint, is refused here in
 * the words it was said in, the pose, the joint and its step in degrees,
 * with the motion's own bound in ticks: the console spaces nothing itself.
 */
function posesOfSteps(written: unknown[], named: ServoNamed, at: SiteWorld): { poses: Record<string, number>[]; said: Record<string, number>[] } | string {
  const robot = named.robot;
  if (!robot) {
    return `the bench has no robot on bus ${named.bus} whose joints have names, so degrees say nothing of its motors; say the poses in ticks, as "poses"`;
  }
  const found = busNamed(at.servos().facts(), named.bus);
  const standing = (motor: number): number | null => ('bus' in found ? (found.bus.motors.find((one) => one.id === motor)?.live?.position ?? null) : null);
  const poses: Record<string, number>[] = [];
  const said: Record<string, number>[] = [];
  // Where each joint was left by the pose before, by its motor's id: where it stands, before the first.
  const left = new Map<number, number>();
  for (const [index, steps] of written.entries()) {
    if (typeof steps !== 'object' || steps === null || Array.isArray(steps)) {
      return `pose ${index + 1} of "stepsDeg" is no pose: each is { "<joint name>": <degrees from where it stands>, ... }, as { "shoulder": 5 }`;
    }
    const byId: Record<string, number> = {};
    const byName: Record<string, number> = {};
    for (const [key, degrees] of Object.entries(steps as Record<string, unknown>)) {
      if (typeof degrees !== 'number' || !Number.isFinite(degrees)) {
        return `pose ${index + 1} asks ${JSON.stringify(key)} for ${JSON.stringify(degrees)}; a step is a number of degrees from where the joint stands`;
      }
      const joint = jointNamed(key, robot);
      if ('problem' in joint) {
        return `pose ${index + 1}: ${joint.problem}`;
      }
      const id = String(joint.joint.motor);
      if (id in byId) {
        return `pose ${index + 1} names ${jointSaid(joint.joint)} twice, ${JSON.stringify(key)} among them`;
      }
      const step = ticksOfStep(degrees, joint.joint);
      if ('problem' in step) {
        return `pose ${index + 1}: ${step.problem}`;
      }
      const from = standing(joint.joint.motor);
      if (from === null) {
        return `pose ${index + 1} steps ${jointSaid(joint.joint)}, and the station gives no reading of it to step from`;
      }
      const target = from + step.ticks;
      const before = left.get(joint.joint.motor) ?? from;
      const apart = Math.abs(target - before);
      if (apart > MOTION.mostTicks) {
        const whence = left.has(joint.joint.motor) ? `where pose ${index} left it, ${before}` : `where it stands, ${from}`;
        return `pose ${index + 1} steps ${jointSaid(joint.joint)} ${degreesSaid(degrees)} (${step.ticks} ticks) from where it stood, which is ${apart} ticks from ${whence}; a pose may be at most ${MOTION.mostTicks} ticks from the last`;
      }
      left.set(joint.joint.motor, target);
      byId[id] = target;
      byName[jointSaid(joint.joint)] = target;
    }
    poses.push(byId);
    said.push(byName);
  }
  return { poses, said };
}

/**
 * The parameters of `servos.pose`, checked for their shape, with the bus
 * found and each joint a pose names by its name made its motor's id; or
 * what is wrong with them, in words. The poses are said once: in ticks
 * ("poses"), in degrees by the description ("posesDeg"), or in steps of
 * degrees from where each joint stands ("stepsDeg"); degrees are made ticks
 * here, before the motion sees them. What each pose asks is the move's to
 * judge.
 */
function posesAsked(params: unknown, at: SiteWorld): PosesNamed | string {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return 'servos.pose takes { "robot" or "bus", "poses", "posesDeg" or "stepsDeg": [{ "<joint name>": <target>, ... }, ...] } or { "plan": <a plan\'s number> }, and optionally "speed", "acceleration" and "torque"';
  }
  let asked = params as Record<string, unknown>;
  const known = ['robot', 'bus', ...POSE_FORMS, 'speed', 'acceleration', 'torque'];
  const unknown = Object.keys(asked).filter((field) => !known.includes(field));
  if (unknown.length > 0) {
    return `servos.pose takes ${known.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`;
  }
  if (asked.plan !== undefined && asked.robot === undefined && asked.bus === undefined) {
    // A plan names its robot.
    const planned = plannedRobot(asked.plan);
    if ('problem' in planned) {
      return planned.problem;
    }
    asked = { ...asked, robot: planned.robot };
  }
  if (asked.robot === undefined && (typeof asked.bus !== 'string' || asked.bus.trim() === '')) {
    return 'the servos are one robot\'s: "robot" is its label or its key, or "bus" the adapter serial (or the bus key or port) that servos.list shows';
  }
  const named = servoNamed(asked, at, 'servos.pose', true);
  if (typeof named === 'string') {
    return named;
  }
  const forms = POSE_FORMS.filter((form) => asked[form] !== undefined);
  if (forms.length > 1) {
    return `${POSES_FORM}; not ${forms.map((form) => `"${form}"`).join(' and ')}`;
  }
  const form = forms[0];
  if (form === undefined) {
    return POSES_FORM;
  }
  if (form !== 'plan' && !Array.isArray(asked[form])) {
    return `"${form}" is a list of poses: ${POSES_FORM}`;
  }
  const wrong = notNumbers(asked, ['speed', 'acceleration', 'torque']);
  if (wrong) {
    return wrong;
  }
  if (form === 'plan') {
    if (!named.robot) {
      return `a plan is of a robot the bench has drawn from its description, and bus ${named.bus} has none`;
    }
    const sent = planSent(at, named.robot, asked.plan);
    if (typeof sent === 'string') {
      return sent;
    }
    return { asked: { bus: named.bus, poses: sent.chains[0]!, ...paceAsked(asked) }, named, inDegrees: null, plan: sent };
  }
  if (form !== 'poses') {
    const made = form === 'posesDeg' ? posesInTicks(asked.posesDeg as unknown[], named) : posesOfSteps(asked.stepsDeg as unknown[], named, at);
    if (typeof made === 'string') {
      return made;
    }
    return { asked: { bus: named.bus, poses: made.poses, ...paceAsked(asked) }, named, inDegrees: `the ${form === 'posesDeg' ? 'poses' : 'steps'} in degrees came to ${JSON.stringify(made.said)} in ticks`, plan: null };
  }
  const poses: Record<string, number>[] = [];
  for (const [index, written] of (asked.poses as unknown[]).entries()) {
    if (typeof written !== 'object' || written === null || Array.isArray(written)) {
      // What is no pose at all is the motion's to say, as before.
      poses.push(written as Record<string, number>);
      continue;
    }
    const byId: Record<string, number> = {};
    for (const [key, target] of Object.entries(written as Record<string, number>)) {
      // Digits are a motor's id, as before; anything else is a joint's name in the robot's description.
      let id = key;
      if (!/^\d+$/.test(key)) {
        if (!named.robot) {
          return `pose ${index + 1} names ${JSON.stringify(key)}, and the bench has no robot on bus ${named.bus} whose joints have names; a motor there is named by its whole id`;
        }
        const joint = jointNamed(key, named.robot);
        if ('problem' in joint) {
          return `pose ${index + 1}: ${joint.problem}`;
        }
        id = String(joint.joint.motor);
      }
      if (id in byId) {
        return `pose ${index + 1} names motor ${id} twice, ${JSON.stringify(key)} among them`;
      }
      byId[id] = target;
    }
    poses.push(byId);
  }
  return { asked: { bus: named.bus, poses, ...paceAsked(asked) }, named, inDegrees: null, plan: null };
}

/** The parameters of `servos.release`, checked, with the servo found; or what is wrong with them, in words. */
function releaseAsked(params: unknown, at: SiteWorld): { asked: ReleaseAsked; named: ServoNamed } | string {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return 'servos.release takes { "robot", "joint"? } or { "bus", "motor"? }';
  }
  const asked = params as Record<string, unknown>;
  const known = ['robot', 'joint', 'bus', 'motor'];
  const unknown = Object.keys(asked).filter((field) => !known.includes(field));
  if (unknown.length > 0) {
    return `servos.release takes ${known.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`;
  }
  const named = servoNamed(asked, at, 'servos.release', true);
  if (typeof named === 'string') {
    return named;
  }
  return { asked: { bus: named.bus, ...(named.motor === undefined ? {} : { motor: named.motor }) }, named };
}

/**
 * Every site's servo buses, or one site's, one robot's or one joint's
 * (`scopeAsked`). In full: what may be moved and what is where, every
 * register of every servo. The summary: a header a bus and a line a joint
 * (`servoLine`), then what is wrong with the servos read. The problems:
 * only what is wrong with them.
 */
function listServos(world: World, params: unknown, site?: string): AgentAnswer {
  const scope = scopeAsked('servos.list', params, world, site, ['site', 'robot', 'joint'], ['towardX', 'towardY', 'towardZ']);
  if ('refused' in scope) {
    return fail(scope.refused);
  }
  if (scope.robot && isDogzillaKey(scope.robot.key)) {
    return fail(`${scope.robot.label} is a DOGZILLA, whose servos are not ST3215 servos on a bus; read it with dogzilla.list`);
  }
  const toward = towardAsked(typeof params === 'object' && params !== null ? (params as Record<string, unknown>) : {});
  if (toward && 'problem' in toward) {
    return fail(toward.problem);
  }
  const sites = scope.at ? [scope.at] : world.sites();
  if (sites.length === 0) {
    return fail(noSite(world, site));
  }
  const troubles = wrongIn(world, scope, whereSaid(scope, 'with the servos on'), ['robot', 'joint']);
  if (scope.detail === 'problems') {
    return ok({ words: troubles.said, wrong: troubles.wrong });
  }
  const said: string[] = [];
  const listed = sites.map((at) => {
    const servos = at.servos();
    const facts = servos.facts();
    const robots = servos.robots();
    const turning = turningsOn(at);
    // A read of one robot is of its bus alone, and of one joint, of its servo alone.
    const buses = busesOf(facts).filter((bus) => scope.robot === null || robotOfBus(bus.key, robots)?.key === scope.robot.key);
    const motion = servos.allowed() ? 'motion allowed' : 'motion off';
    const station = servos.station();
    const ageMs = servos.frameAgeMs();
    const fresh = servos.fresh();
    // The station's connection and the age of its readings are told apart: a connected station can be quiet a moment,
    // and a reading that is old is not a station that is away.
    const brief = scope.detail === 'summary';
    // In full the site's line lists its buses, as it always did; in a summary each bus has a header of its own, and the line does not say them twice.
    const busesSaid = brief ? [] : [buses.map((bus) => `bus ${bus.adapter ?? bus.port} on ${bus.port}: ${servosSaid(bus.motors.length)}`).join('; ')];
    said.push(
      [`site ${at.id} (${at.label}): ${motion}`, `station ${station}`, readingsSaid(servos), ...(buses.length === 0 ? ['no servo bus'] : busesSaid)].join('; '),
      ...buses.flatMap((bus) => {
        const robot = robotOfBus(bus.key, robots);
        if (robot) {
          // A robot whose description names its point says where the point is, in a read of the robot and not of one joint.
          const point = scope.joint === null ? pointLine(at, robot, toward) : null;
          return [...robotLines(robot, bus, turning, scope.joint, brief), ...(point ? [`  ${point.said}.`] : [])];
        }
        // A bus that is no robot of the bench has its motors beside the words in full; a summary has a line a motor.
        return brief ? [`  bus ${bus.adapter ?? bus.port}, ${servosSaid(bus.motors.length)}, no robot of the bench:`, ...bus.motors.map((motor) => bareLine(`motor ${motor.id}`, motor.live))] : [];
      }),
    );
    return {
      id: at.id,
      label: at.label,
      motion: servos.allowed() ? ('allowed' as const) : ('off' as const),
      station,
      readings: { fresh, ageMs },
      buses: buses.map((bus) => {
        const robot = robotOfBus(bus.key, robots);
        return {
          serial: bus.adapter,
          port: bus.port,
          key: bus.key,
          // The robot the bus is, as the bench calls it, and where its point is.
          ...(robot ? { label: robot.label } : {}),
          ...((): Record<string, unknown> => {
            const point = robot && scope.joint === null ? pointLine(at, robot, toward) : null;
            return point ? { point: point.data } : {};
          })(),
          voltageV: bus.voltageDecivolts === null ? null : bus.voltageDecivolts / 10,
          motors: bus.motors.filter((motor) => scope.joint === null || motor.id === scope.joint.motor).map((motor) => {
            const live = motor.live;
            const joint = robot ? jointOfMotor(motor.id, robot) : null;
            const floor = live ? voltageFloorDecivolts(live) : null;
            return {
              id: motor.id,
              ...(robot && joint ? { robot: robot.key, joint: joint.number, ...jointListed(joint, live?.position ?? null, turning(robot, joint)) } : {}),
              position: live?.position ?? null,
              // With torque off a goal register is stale: the servo is not holding what it last said.
              goal: live && live.torque ? live.goal : null,
              goalHeld: live?.torque ?? null,
              range: { min: motor.range.min, max: motor.range.max, calibrated: motor.range.calibrated },
              torque: live?.torque ?? null,
              moving: live?.moving ?? null,
              status: live?.status ?? null,
              currentMa: live?.current ?? null,
              voltageV: live ? live.voltageDecivolts / 10 : null,
              voltageFloorV: floor === null ? null : floor / 10,
              temperatureC: live?.temperatureC ?? null,
              ageMs: motor.ageMs,
              error: motor.error,
            };
          }),
        };
      }),
    };
  });
  if (scope.detail === 'full') {
    return ok({ words: said.join('\n'), sites: listed });
  }
  return ok({ words: [...said, troubles.said].join('\n'), wrong: troubles.wrong });
}

/** What a call is refused with while a person has not allowed motion for the site. */
export const notAllowed = (at: SiteWorld): string => `motion is not allowed for site ${at.id}; a person must turn it on in the console's Motion panel`;

/**
 * Moves one servo a little, on a site whose motion a person has allowed.
 * What the call names is found before that is asked: a joint that is not
 * there is said so whether or not motion is allowed, since naming reads the
 * bench and writes nothing.
 */
async function move(world: World, params: unknown, site?: string, timing?: MotionTiming): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const servos = at.servos();
  const named = moveAsked(params, at);
  if (typeof named === 'string') {
    return fail(named);
  }
  if (!servos.allowed()) {
    return fail(notAllowed(at));
  }
  if (busy.has(at.id)) {
    return fail(`a servo move is already running on site ${at.id}; wait for it to finish or turn motion off`);
  }
  const { asked, inDegrees } = named;
  markBusy(at.id, true);
  const startedMs = world.changes().now();
  try {
    const outcome = await moveMotor(stationOf(servos), asked, timing);
    if (!outcome.ok) {
      servos.note(`agent move: ${outcome.problem}`);
      const holding = outcome.holding
        ? ` Motor ${outcome.holding.motor} is holding at ${outcome.holding.position} with torque on; call servos.release to let it go.`
        : '';
      if (outcome.holding) {
        // A move that stopped part way left the joint somewhere else, held: that is a change, though the call is refused.
        noteMotion(world, at, asked.bus, startedMs, `a move stopped: motor ${outcome.holding.motor} is holding at ${outcome.holding.position} with torque on`);
      }
      // What was said in degrees is said with the refusal in ticks it led to: the bounds are the motion's, and are in ticks.
      return fail(`${outcome.problem}${inDegrees === null || outcome.holding ? '' : ` (${inDegrees})`}.${holding}`);
    }
    const moved = outcome.result;
    const { robot, joint } = named.named;
    // In the bench's words first, where the console has a description to say them by: the joint by its name, the step in degrees and the angles by the description.
    const travel = joint && joint.name !== null ? travelSaid(joint, moved.from, moved.settled) : null;
    // A move to where the joint already is writes nothing to the servo, and is no change: it has no receipt, and its words say the joint was there.
    const receipt =
      moved.to !== moved.from || moved.settled !== moved.from
        ? noteMotion(world, at, asked.bus, startedMs, travel === null ? moved.said : `${jointSaid(joint!)} ${travel}; ${moved.said}`)
        : null;
    servos.note(`agent moved bus ${moved.bus} motor ${moved.motor}: ${moved.from} -> ${moved.settled}; ${moved.holding ? 'holding' : 'torque off'}`);
    return ok({
      ...(robot ? { robot: nameFor(robot.key, servos.robots()) } : {}),
      ...(joint ? { joint: jointGiven(joint) } : {}),
      ...moved,
      ...(joint ? { stepDeg: stepBeside(moved.from, moved.settled, joint), byDescription: anglesBeside({ from: moved.from, to: moved.to, settled: moved.settled }, joint) } : {}),
      site: at.id,
      words: travel === null ? moved.said : `${ofRobot(joint!)} ${travel}. ${moved.said}`,
      ...(receipt ? { receipt } : {}),
    });
  } finally {
    markBusy(at.id, false);
  }
}

/** Moves several servos of one bus together through a short chain of poses, on a site whose motion a person has allowed. */
async function pose(world: World, params: unknown, site?: string, timing?: MotionTiming): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const servos = at.servos();
  const named = posesAsked(params, at);
  if (typeof named === 'string') {
    return fail(named);
  }
  if (!servos.allowed()) {
    return fail(notAllowed(at));
  }
  if (busy.has(at.id)) {
    return fail(`a servo move is already running on site ${at.id}; wait for it to finish or turn motion off`);
  }
  const { asked, plan } = named;
  markBusy(at.id, true);
  const startedMs = world.changes().now();
  try {
    // A plan goes in its chains, one after another; poses said go as one.
    const chains = plan ? plan.chains : [asked.poses];
    const done: MovedPoses[] = [];
    let outcome: Awaited<ReturnType<typeof movePoses>> | null = null;
    for (const [index, poses] of chains.entries()) {
      // oxlint-disable-next-line no-await-in-loop
      const one = await movePoses(stationOf(servos), { ...asked, poses, ...(plan?.way ? { watch: plan.way.watch } : {}) }, timing);
      if (!one.ok) {
        outcome = chains.length === 1 ? one : { ...one, problem: `chain ${index + 1} of ${chains.length}: ${one.problem}` };
        break;
      }
      done.push(one.result);
    }
    outcome ??= { ok: true, result: mergedMoves(done) };
    if (!outcome.ok) {
      servos.note(`agent poses: ${outcome.problem}`);
      const held = outcome.holding && outcome.holding.length > 0 ? outcome.holding.map((entry) => `motor ${entry.motor} at ${entry.position}`).join(', ') : '';
      // Chains a plan moved before the one that failed have moved the robot, and it holds where they left it.
      const before = done.length > 0 ? mergedMoves(done) : null;
      const holding =
        held !== ''
          ? ` Holding with torque on: ${held}; call servos.release to let them go.`
          : before
            ? ` The chain${done.length > 1 ? 's' : ''} before it moved: ${before.said}.`
            : '';
      if (held !== '' || before) {
        noteMotion(world, at, asked.bus, startedMs, held !== '' ? `a chain of poses stopped: holding with torque on, ${held}` : `a plan stopped after ${done.length} chain${done.length > 1 ? 's' : ''}: ${before!.said}`);
      }
      // What was said in degrees is said with a refusal in ticks: the motion's bounds are in ticks, as for a move.
      return fail(`${outcome.problem}${named.inDegrees === null || held !== '' ? '' : ` (${named.inDegrees})`}.${holding}`);
    }
    const moved = outcome.result;
    const robot = named.named.robot;
    const joints = moved.joints.map((posed) => ({ posed, joint: robot ? jointOfMotor(posed.motor, robot) : null }));
    // Each joint under the name a pose takes it by: its name, or its number where the console has none; a bare bus's motors by id.
    const keyOf = (posed: PosedJoint, joint: NamedJoint | null): string => String(joint ? jointGiven(joint) : posed.motor);
    const byJoint = (value: (posed: PosedJoint, joint: NamedJoint | null) => unknown): Record<string, unknown> =>
      Object.fromEntries(joints.flatMap(({ posed, joint }) => {
        const one = value(posed, joint);
        return one === undefined ? [] : [[keyOf(posed, joint), one]];
      }));
    const settledDeg = byJoint((posed, joint) => {
      const angles = joint ? anglesBeside({ settled: posed.settled }, joint) : null;
      return angles && !('why' in angles) ? angles.settledDeg : undefined;
    });
    const further = byJoint((posed) => wentFurther(posed.from, posed.settled, posed.least, posed.most, MOTION.toleranceTicks) ?? undefined);
    // In words: the move, each joint by its name and angles where the console has them, the plan's way as the frames read it, and where the point stands now.
    const who = robot ? robot.label : `bus ${moved.bus}`;
    const pieces = plan && plan.chains.length > 1 ? `, in ${plan.chains.length} chains of at most ${plan.chains[0]!.length}, standing still ${plan.chains.length - 1 === 1 ? 'once' : `${plan.chains.length - 1} times`} between them` : '';
    const peak = Math.max(...moved.joints.map((posed) => posed.peakCurrent));
    const hottest = Math.max(...moved.joints.map((posed) => posed.temperatureC));
    const also = moved.otherMoved.length > 0 ? `; also moved: ${moved.otherMoved.map((entry) => `motor ${entry.id} ${entry.from} -> ${entry.to}`).join(', ')}` : '';
    const head = `${who} went through ${moved.poses} pose${moved.poses === 1 ? '' : 's'} in ${(moved.tookMs / 1000).toFixed(1)} s${pieces}, and holds there with torque on; peak ${peak} mA, hottest ${hottest} C${also}.`;
    const travels = joints.map(({ posed, joint }) => `${joint ? jointSaid(joint) : `motor ${posed.motor}`} ${poseTravelSaid(joint, posed.from, posed.to, posed.settled, posed.least, posed.most, MOTION.toleranceTicks)}`);
    const jointsLine = `${Object.keys(settledDeg).length > 0 ? 'By the description: ' : ''}${travels.join('; ')}.`;
    const way = plan?.way?.said() ?? null;
    const point = robot ? pointLine(at, robot, null) : null;
    const planSaid = plan && way ? `Plan ${plan.plan}, as ${way.readings} frame${way.readings === 1 ? '' : 's'} on the way read it: the ${point?.data.link ?? 'point'} went ${wayMmSaid(way.offM)} off the plan's way, and ${endSaid(way.end)}.` : null;
    const receipt = noteMotion(world, at, asked.bus, startedMs, [travels.join('; '), ...(plan ? [`plan ${plan.plan}${way ? `: ${wayMmSaid(way.offM)} off its way, ${endSaid(way.end)}` : ''}`] : [])].join('; '));
    servos.note(`agent moved bus ${moved.bus} through ${moved.poses} pose${moved.poses === 1 ? '' : 's'}: ${moved.joints.map((joint) => `motor ${joint.motor} ${joint.from} -> ${joint.settled}`).join(', ')}; holding`);
    return ok({
      ...(robot ? { robot: nameFor(robot.key, servos.robots()) } : {}),
      site: at.id,
      bus: moved.bus,
      poses: moved.poses,
      tookMs: moved.tookMs,
      // Poses in the shape a pose is said in: each joint to its ticks, and to its angle by the description where it has one.
      from: byJoint((posed) => posed.from),
      asked: byJoint((posed) => posed.to),
      settled: byJoint((posed) => posed.settled),
      ...(Object.keys(settledDeg).length > 0 ? { settledDeg } : {}),
      wentFurther: further,
      holding: true,
      peakCurrentMa: byJoint((posed) => posed.peakCurrent),
      hottestC: hottest,
      nudges: moved.nudges,
      otherMoved: moved.otherMoved,
      ...(plan ? { plan: plan.plan, chains: plan.chains.length, way: way ? { offM: metres(way.offM), end: { offM: metres(way.end.offM), pastM: metres(way.end.pastM), sideM: metres(way.end.sideM) }, readings: way.readings } : null } : {}),
      ...(point ? { point: point.data } : {}),
      words: [head, jointsLine, planSaid, point ? `${point.said}.` : null].filter((line) => line !== null).join('\n'),
      ...(receipt ? { receipt } : {}),
    });
  } finally {
    markBusy(at.id, false);
  }
}

/** A distance in metres as an answer gives it: to a tenth of a millimetre. */
const metres = (m: number): number => Number(m.toFixed(4)) + 0;

/** A distance off a plan's way in words: to a tenth of a millimetre, and below that, less than one. */
const wayMmSaid = (m: number): string => (m < 0.00005 ? 'less than 0.1 mm' : `${(m * 1000).toFixed(1)} mm`);

/** Where a move ended against its plan's end, in words: how far, and how much of it along the way and to the side. */
function endSaid(end: { offM: number; pastM: number; sideM: number }): string {
  if (end.offM < 0.00005) {
    return "ended at the plan's end";
  }
  const along = Math.abs(end.pastM) < 0.00005 ? null : `${wayMmSaid(Math.abs(end.pastM))} ${end.pastM > 0 ? 'past it' : 'short of it'} along the way`;
  return `ended ${wayMmSaid(end.offM)} from the plan's end${along ? `: ${along}, ${wayMmSaid(end.sideM)} to the side` : ', to the side'}`;
}

/** Several chains' moves as one: each joint from where the first began to where the last settled, and how far it went on the way. */
function mergedMoves(done: readonly MovedPoses[]): MovedPoses {
  if (done.length === 1) {
    return done[0]!;
  }
  const first = done[0]!;
  const last = done[done.length - 1]!;
  const joints = last.joints.map((joint) => {
    const all = done.flatMap((one) => one.joints.filter((other) => other.motor === joint.motor));
    return {
      ...joint,
      from: first.joints.find((other) => other.motor === joint.motor)?.from ?? joint.from,
      least: Math.min(...all.map((other) => other.least)),
      most: Math.max(...all.map((other) => other.most)),
      peakCurrent: Math.max(...all.map((other) => other.peakCurrent)),
    };
  });
  const others = new Map<number, { id: number; from: number; to: number }>();
  for (const one of done) {
    for (const entry of one.otherMoved) {
      others.set(entry.id, { id: entry.id, from: others.get(entry.id)?.from ?? entry.from, to: entry.to });
    }
  }
  const poses = done.reduce((sum, one) => sum + one.poses, 0);
  const tookMs = done.reduce((sum, one) => sum + one.tookMs, 0);
  const otherMoved = [...others.values()];
  return { bus: last.bus, poses, joints, nudges: done.reduce((sum, one) => sum + one.nudges, 0), otherMoved, tookMs, said: posesSaid(last.bus, poses, tookMs, joints, otherMoved) };
}

/** Lets go of one servo or every servo on a bus, on a site whose motion a person has allowed. */
async function release(world: World, params: unknown, site?: string, timing?: MotionTiming): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const servos = at.servos();
  const named = releaseAsked(params, at);
  if (typeof named === 'string') {
    return fail(named);
  }
  if (!servos.allowed()) {
    return fail(notAllowed(at));
  }
  if (busy.has(at.id)) {
    return fail(`a servo move is already running on site ${at.id}; wait for it to finish or turn motion off`);
  }
  const { asked } = named;
  markBusy(at.id, true);
  const startedMs = world.changes().now();
  try {
    const outcome = await releaseMotors(stationOf(servos), asked, timing);
    if (!outcome.ok) {
      servos.note(`agent release: ${outcome.problem}`);
      return fail(outcome.problem);
    }
    const released = outcome.result;
    const robot = named.named.robot;
    // A motor that gives no reading has no place to say: the motion says so of it, and gives it no position.
    const motors = released.motors.map((motor) => ({ motor, joint: robot ? jointOfMotor(motor.id, robot) : null, read: !motor.said.endsWith('no reading') }));
    // In the bench's words first, where each joint the console has a name for is now.
    const places = motors.flatMap(({ motor, joint, read }) => (joint && joint.name !== null && read ? [`${jointSaid(joint)} is at ${placeSaid(joint, motor.after)}`] : []));
    // A motor that was free already, or gives no reading, is left alone: only one written to is a change.
    const receipt = released.motors.some((motor) => motor.torque || motor.said.includes('released at')) ? noteMotion(world, at, asked.bus, startedMs, [...places, released.said].join('; ')) : null;
    servos.note(`agent released bus ${released.bus}: ${released.said}`);
    return ok({
      ...(robot ? { robot: nameFor(robot.key, servos.robots()) } : {}),
      ...released,
      motors: motors.map(({ motor, joint, read }) => ({
        ...(joint ? { joint: jointGiven(joint) } : {}),
        ...motor,
        ...(joint && read ? { byDescription: anglesBeside({ from: motor.from, after: motor.after }, joint) } : {}),
      })),
      site: at.id,
      words: places.length === 0 ? released.said : `${robot!.label}: ${places.join('; ')}. ${released.said}`,
      ...(receipt ? { receipt } : {}),
    });
  } finally {
    markBusy(at.id, false);
  }
}

/**
 * The methods that read or move servos. The link sends these here instead
 * of the synchronous `callAgent`. `timing` is how long the motion waits at
 * each step: its own, unless a test moves a station of its own faster.
 */
export async function servoCall(method: string, params: unknown, world: World, site?: string, timing?: MotionTiming): Promise<AgentAnswer> {
  // Every robot as the console first read it for an agent: what a plan's "asAt": 0 takes back.
  const at = world.site(site);
  if (at) {
    keepFound(at);
  }
  switch (method) {
    case 'servos.plan':
      return planServos(world, params, site);
    case 'servos.list':
      return listServos(world, params, site);
    case 'servos.move':
      return move(world, params, site, timing);
    case 'servos.pose':
      return pose(world, params, site, timing);
    case 'servos.release':
      return release(world, params, site, timing);
    default:
      return fail(`there is no method ${JSON.stringify(method)}`);
  }
}
