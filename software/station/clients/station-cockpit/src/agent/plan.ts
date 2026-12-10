/**
 * A robot's point, and plans for it: where the point of a robot is and where
 * its axis points, said in every read of its servos, and `servos.plan`, which
 * works out how the robot would move to one goal and moves nothing.
 *
 * A robot's point is the link its description names as "it", with the axis
 * of that link that points (`RobotPoint`): the Lamp's head, and its light.
 * Where it is comes from the frames the bench composes (`linksAtPose`), so a
 * read, a plan and `bench.describe` say the same.
 *
 * A plan is the description's arithmetic (`reach.ts`) from where the robot's
 * servos read now: a chain of poses in degrees and in ticks, as servos.pose
 * takes them, numbered, with the change the robot stood at when it was made
 * and the ticks it stood at. It is not a change: it has no receipt, and
 * nothing on the screen is altered. What the robot does when the chain is
 * sent is read after, with servos.list: its servos settle a few ticks from
 * where they are sent, and a plan says how far that moves its point.
 *
 * The pose a robot stood in after each change that moved it is kept here
 * too, so that a plan can take it back there (`asAt`): 0 is as the console
 * first read it for an agent.
 */

import { busesOf } from '../bench/motion.ts';
import { isDogzillaKey, robotKey } from '../bench/document.ts';
import { angleEnds } from '../bench/degrees.ts';
import { directionSaid, linksAtPose, type PosedRobot } from '../bench/frames.ts';
import { againstEnd, offWayOn, plan as planFor, pointAt, SETTLE_TICKS, wayThrough, type Angles, type Goal, type Planned, type Reach, type ReachJoint } from '../bench/reach.ts';
import type { StationFacts } from '../bench/facts.ts';
import { servoNorm } from '../bench/servo.ts';
import type { RobotPoint } from '../robot/identify.ts';
import type { Vec3 } from '../robot/kinematics.ts';
import type { AgentAnswer, SiteWorld, World } from './methods.ts';
import { angleOf, degreesSaid, jointsOf, positionOf, robotNamed, type NamedJoint, type NamedRobot } from './names.ts';

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string): AgentAnswer => ({ ok: false, error: { message } });
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The motion's margin at either end of a servo's calibrated range, in ticks: a plan keeps inside it. */
const MARGIN_TICKS = 8;
/** A joint within this many degrees of where a plan may take it is said to be near its limit. */
const NEAR_LIMIT_DEG = 2;
/** The most poses servos.pose moves as one chain; a plan longer goes as several, standing still a moment between two. */
const POSES_A_CHAIN = 12;
/** The most chains a plan sent by its number goes in: what is moved within the time the console waits for a move's answer. */
const MOST_CHAINS = 3;
/** How far a joint may have moved, in ticks, before a plan made where it stood is no longer from where it stands. */
const STILL_TICKS = 3;

/** Every field servos.plan takes. */
const PLAN_FIELDS = ['robot', 'x', 'y', 'z', 'byX', 'byY', 'byZ', 'lookX', 'lookY', 'lookZ', 'keepLook', 'toDeg', 'asAt', 'fixed', 'straight'] as const;

/** A plan as the console keeps it: where the robot stood when it was made, its chain, and the way its point goes. */
interface PlanKept {
  plan: number;
  site: string;
  robot: string;
  madeAtChange: number;
  /** Each joint's ticks when it was made, by its name; and its motor's id. */
  fromTicks: Record<string, number>;
  motors: Record<string, number>;
  /** Each joint's angle when it was made, in the order of the robot's joints. */
  q0: Angles;
  posesDeg: Record<string, number>[];
  /** The chain in ticks, each pose by motor id, as the motion takes it. */
  posesByMotor: Record<string, number>[];
  /** The point's way through the chain as the joints will move; null for a robot with no point. */
  way: Vec3[] | null;
}

/** Plans by number, every site's: the latest 50 are kept. */
const plans: PlanKept[] = [];
let lastPlan = 0;
/** Where each robot's joints stood after each change that moved it, by `site|robot key`: motor ids to ticks. */
const poses = new Map<string, { change: number; ticks: Map<number, number> }[]>();

const fmt = (value: number, places = 3): string => (Math.round(value * 10 ** places) / 10 ** places + 0).toFixed(places);
const pointSaid = (p: Vec3): string => `x ${fmt(p[0])}, y ${fmt(p[1])}, z ${fmt(p[2])}`;
const pointOf = (p: Vec3): { x: number; y: number; z: number } => ({ x: Number(fmt(p[0], 4)), y: Number(fmt(p[1], 4)), z: Number(fmt(p[2], 4)) });

/** A robot's servos as the latest frame reads them: each joint's ticks, by motor id; null where its bus is not in the frame. */
export function ticksOf(at: SiteWorld, robot: NamedRobot): Map<number, number> | null {
  const bus = busesOf(at.servos().facts()).find((one) => robotKey(one) === robot.key);
  if (!bus) {
    return null;
  }
  const ticks = new Map<number, number>();
  for (const motor of bus.motors) {
    if (motor.live) {
      ticks.set(motor.id, motor.live.position);
    }
  }
  return ticks;
}

/** Keeps where a robot stands, after a change that moved it, or as first read (0). */
function keep(at: SiteWorld, robot: NamedRobot, change: number): void {
  const ticks = ticksOf(at, robot);
  if (!ticks || ticks.size === 0) {
    return;
  }
  const key = `${at.id}|${robot.key}`;
  const kept = poses.get(key) ?? [];
  kept.push({ change, ticks });
  poses.set(key, kept.slice(-500));
}

/** Keeps every robot of a site as first read, where none of it is kept yet: what `asAt: 0` takes back. Called on every servo call. */
export function keepFound(at: SiteWorld): void {
  for (const robot of at.servos().robots()) {
    if (!poses.has(`${at.id}|${robot.key}`)) {
      keep(at, robot, 0);
    }
  }
}

/** Keeps where the robot on a bus stands after a change that moved it. */
export function keepMoved(at: SiteWorld, busKey: string, change: number): void {
  const robot = at.servos().robots().find((one) => one.key === robotKey({ key: busKey }));
  if (robot) {
    keep(at, robot, change);
  }
}

/** The robot drawn on the bench, and its point, with each joint as a plan works it; or why it cannot be planned for. */
interface Planning {
  robot: NamedRobot;
  joints: NamedJoint[];
  reach: Reach | null;
  point: RobotPoint | null;
  /** Each joint's angle now, in degrees by the description. */
  q: Angles;
  /** Each joint's ticks now, by its name. */
  ticks: Record<string, number>;
}

/** What a plan of a robot is worked from: its joints as they read now, and its links for any pose. */
function planning(at: SiteWorld, robot: NamedRobot): Planning | { problem: string } {
  const drawn = at.bench().drawn().robots as readonly PosedRobot[];
  const posed = drawn.find((one) => one.key === robot.key);
  if (!posed || !posed.device || !posed.joints) {
    return { problem: `the console has not drawn ${robot.label} from a description yet, so it cannot work out where its joints would go` };
  }
  const reading = ticksOf(at, robot);
  const joints = jointsOf(robot);
  const reachJoints: ReachJoint[] = [];
  const q: Angles = [];
  const ticks: Record<string, number> = {};
  const pose = [...posed.pose];
  for (const joint of joints) {
    const position = reading?.get(joint.motor);
    if (joint.name === null || joint.drive === null || joint.range === null || !joint.range.calibrated || position === undefined) {
      return { problem: `${robot.label}'s joint ${joint.name ?? joint.number} has no angle to plan by: ${position === undefined ? 'its servo is not read' : 'the console has no description of it or its servo no calibrated range'}` };
    }
    const angle = angleOf(position, joint);
    if ('problem' in angle) {
      return { problem: angle.problem };
    }
    const { bottom, top } = angleEnds(joint.drive);
    const span = joint.range.max - joint.range.min;
    const atTicks = (t: number): number => bottom + ((t - joint.range!.min) / span) * (top - bottom);
    const ends = [atTicks(joint.range.min + MARGIN_TICKS), atTicks(joint.range.max - MARGIN_TICKS)];
    reachJoints.push({ name: joint.name, servo: joint.number - 1, bottomDeg: bottom, topDeg: top, lowDeg: Math.min(...ends), highDeg: Math.max(...ends), ticksPerDeg: span / Math.abs(top - bottom) });
    q.push(angle.degrees);
    ticks[joint.name] = position;
    pose[joint.number - 1] = servoNorm(position, joint.range);
  }
  const links = linksAtPose(drawn, robot.key);
  const point = posed.device.point ?? null;
  const reach = 'why' in links || !point ? null : { joints: reachJoints, pose, links, point };
  return { robot, joints, reach, point, q, ticks };
}

/** Where a robot's point is and where its axis points, in words and as data; with a place, how far it is and how far the axis is off it. */
function pointSaidOf(robot: string, point: RobotPoint, where: { at: Vec3; axis: Vec3 }, toward: Vec3 | null): { said: string; data: Record<string, unknown> } {
  const below = (Math.asin(Math.max(-1, Math.min(1, -where.axis[1]))) * 180) / Math.PI;
  let said =
    `${robot}'s point, its ${point.link}: at ${pointSaid(where.at)} m on the bench, ${fmt(where.at[1])} m over its floor; ` +
    `its ${point.word} (the ${point.link}'s ${point.axisSaid}) points ${directionSaid(where.axis)}, ${degreesSaid(Math.abs(below))} ${below >= 0 ? 'below' : 'above'} level`;
  const data: Record<string, unknown> = {
    link: point.link,
    axis: point.axisSaid,
    word: point.word,
    at: pointOf(where.at),
    heightM: Number(fmt(where.at[1], 4)),
    points: pointOf(where.axis),
    pointsSaid: directionSaid(where.axis),
    belowLevelDeg: Number(fmt(below, 2)),
  };
  if (toward) {
    const to: Vec3 = [toward[0] - where.at[0], toward[1] - where.at[1], toward[2] - where.at[2]];
    const distance = Math.hypot(...to);
    const off = (Math.acos(Math.max(-1, Math.min(1, (to[0] * where.axis[0] + to[1] * where.axis[1] + to[2] * where.axis[2]) / (distance || 1)))) * 180) / Math.PI;
    said += `. Toward ${pointSaid(toward)}: ${fmt(distance)} m away, its ${point.word} ${degreesSaid(off)} off it`;
    data.toward = { at: pointOf(toward), distanceM: Number(fmt(distance, 4)), offDeg: Number(fmt(off, 2)) };
  }
  return { said, data };
}

/**
 * The line of a robot's point for a read of its servos, and the same as
 * data; null for a robot whose description names no point, or that the
 * console has not drawn. `toward` is a place to say the axis against.
 */
export function pointLine(at: SiteWorld, robot: NamedRobot, toward: Vec3 | null): { said: string; data: Record<string, unknown> } | null {
  const found = planning(at, robot);
  if ('problem' in found || !found.reach || !found.point) {
    return null;
  }
  return pointSaidOf(robot.label, found.point, pointAt(found.reach, found.q), toward);
}

/** A place said as three numbers by their names; null where none is said, or why it is not a place. */
function placeAsked(asked: Record<string, unknown>, names: readonly [string, string, string], what: string): Vec3 | null | { problem: string } {
  const given = names.filter((name) => asked[name] !== undefined);
  if (given.length === 0) {
    return null;
  }
  if (given.length !== 3 || names.some((name) => typeof asked[name] !== 'number' || !Number.isFinite(asked[name]))) {
    return { problem: `${what} is three numbers, in metres in the bench's frame: "${names[0]}", "${names[1]}" and "${names[2]}"` };
  }
  return [asked[names[0]] as number, asked[names[1]] as number, asked[names[2]] as number];
}

/** The place a toward is said as, for servos.list: three numbers or none. */
export function towardAsked(asked: Record<string, unknown>): Vec3 | null | { problem: string } {
  return placeAsked(asked, ['towardX', 'towardY', 'towardZ'], 'a place to say the robot\'s point against');
}

/** Works out a plan for one goal of one robot, and keeps it by its number. Nothing moves. */
export function planServos(world: World, params: unknown, site?: string): AgentAnswer {
  const at = world.site(site);
  if (!at) {
    return fail(site === undefined ? 'the console shows no site' : `there is no site ${JSON.stringify(site)}`);
  }
  const asked = isRecord(params) ? params : {};
  const unknown = Object.keys(asked).filter((field) => !(PLAN_FIELDS as readonly string[]).includes(field));
  if (unknown.length > 0) {
    return fail(`"servos.plan" takes ${PLAN_FIELDS.map((field) => `"${field}"`).join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  keepFound(at);
  const named = robotNamed(asked.robot, at.servos().robots(), at.id);
  if ('problem' in named) {
    return fail(named.problem);
  }
  const robot = named.robot;
  if (isDogzillaKey(robot.key)) {
    return fail(`${robot.label} is a DOGZILLA, whose servos are not ST3215 servos on a bus and cannot be planned one joint at a time; read it with dogzilla.list, or use dogzilla.action and dogzilla.stop`);
  }
  const found = planning(at, robot);
  if ('problem' in found) {
    return fail(found.problem);
  }
  const names = found.joints.map((joint) => joint.name!);
  const place = placeAsked(asked, ['x', 'y', 'z'], 'where the point goes');
  const look = placeAsked(asked, ['lookX', 'lookY', 'lookZ'], 'where the axis points');
  for (const said of [place, look]) {
    if (said && 'problem' in said) {
      return fail(said.problem);
    }
  }
  const byGiven = ['byX', 'byY', 'byZ'].filter((name) => asked[name] !== undefined);
  if (byGiven.some((name) => typeof asked[name] !== 'number' || !Number.isFinite(asked[name]))) {
    return fail('a step of the point is "byX", "byY" and "byZ", in metres along the bench\'s axes; a step not said is 0');
  }
  const keepLook = asked.keepLook === true;
  if (asked.keepLook !== undefined && typeof asked.keepLook !== 'boolean') {
    return fail('"keepLook" is true, or not said');
  }
  if (asked.straight !== undefined && typeof asked.straight !== 'boolean') {
    return fail('"straight" is true or false');
  }
  const goals = [place ? 'a place ("x", "y", "z")' : null, byGiven.length > 0 ? 'a step ("byX"…)' : null, asked.toDeg !== undefined ? 'a pose ("toDeg")' : null, asked.asAt !== undefined ? 'a change to stand as after ("asAt")' : null].filter((goal) => goal !== null);
  if (goals.length > 1) {
    return fail(`one goal a plan: ${goals.join(' and ')} were both said`);
  }
  if (look && keepLook) {
    return fail('the axis is turned to a place ("lookX", "lookY", "lookZ") or kept as it points ("keepLook"), not both');
  }
  if ((asked.toDeg !== undefined || (asked.asAt !== undefined && asked.straight !== true)) && (look || keepLook)) {
    return fail('a pose says every joint, and so where the axis points: it takes no aim beside it');
  }
  if (goals.length === 0 && !look) {
    return fail('say one goal: where the point goes ("x", "y", "z", or a step "byX", "byY", "byZ"), where its axis points ("lookX", "lookY", "lookZ"), a pose ("toDeg"), or the change to stand as after ("asAt")');
  }
  const fixedSaid = asked.fixed ?? [];
  if (!Array.isArray(fixedSaid) || fixedSaid.some((joint) => typeof joint !== 'string' || !names.includes(joint))) {
    return fail(`"fixed" lists joints that stay as they are, by name: ${names.map((name) => `"${name}"`).join(', ')}`);
  }
  const fixed = (fixedSaid as string[]).map((name) => names.indexOf(name));
  const needsPoint = place !== null || byGiven.length > 0 || look !== null || keepLook;
  if (needsPoint && !found.reach) {
    return fail(`the console's description of ${robot.label} names no point of it, so it plans for its joints alone ("toDeg", "asAt")`);
  }
  const reach = found.reach;
  const q0 = found.q;
  const now = reach ? pointAt(reach, q0) : null;
  const goal: Goal = { fixed, straight: asked.straight !== false };
  let kind: string;
  let to: Angles | null = null;
  if (asked.toDeg !== undefined || asked.asAt !== undefined) {
    if (asked.asAt !== undefined) {
      if (typeof asked.asAt !== 'number' || !Number.isInteger(asked.asAt) || asked.asAt < 0) {
        return fail('"asAt" is a change\'s number, as its receipt gives it; 0 for as the console first read the robot');
      }
      if (asked.asAt > world.changes().latest) {
        return fail(`there is no change ${asked.asAt} yet: the latest is ${world.changes().latest}`);
      }
      const kept = (poses.get(`${at.id}|${robot.key}`) ?? []).filter((one) => one.change <= (asked.asAt as number));
      const then = kept[kept.length - 1];
      if (!then) {
        return fail(`the console kept no pose of ${robot.label} at or before change ${asked.asAt}`);
      }
      to = [];
      for (const joint of found.joints) {
        const ticks = then.ticks.get(joint.motor);
        const angle = ticks === undefined ? null : angleOf(ticks, joint);
        if (!angle || 'problem' in angle) {
          return fail(`the console kept no angle of ${robot.label}'s ${joint.name} at change ${asked.asAt}`);
        }
        to.push(angle.degrees);
      }
      kind = asked.asAt === 0 ? 'the pose it was first read in' : `the pose it stood in after change ${asked.asAt}`;
    } else {
      if (!isRecord(asked.toDeg) || Object.entries(asked.toDeg).some(([name, value]) => !names.includes(name) || typeof value !== 'number' || !Number.isFinite(value))) {
        return fail(`"toDeg" is a pose: joints by name (${names.map((name) => `"${name}"`).join(', ')}) to angles in degrees by the description`);
      }
      const toDeg = asked.toDeg as Record<string, number>;
      to = q0.map((v, i) => toDeg[names[i]!] ?? v);
      kind = 'the pose asked';
    }
    for (const [i, joint] of found.joints.entries()) {
      const position = positionOf(to[i]!, joint);
      if ('problem' in position) {
        return fail(`${position.problem}; nothing is planned`);
      }
    }
    if (asked.asAt !== undefined && asked.straight === true && reach) {
      // Back to where the point stood then, in a straight line, its axis kept as it pointed then.
      const then = pointAt(reach, to);
      goal.at = then.at;
      goal.look = then.axis;
      kind = `${kind}, the ${reach.point.link} in a straight line`;
    } else {
      goal.to = to;
    }
  } else {
    if (place) {
      goal.at = place as Vec3;
    } else if (byGiven.length > 0) {
      const by: Vec3 = [(asked.byX as number | undefined) ?? 0, (asked.byY as number | undefined) ?? 0, (asked.byZ as number | undefined) ?? 0];
      goal.at = [now!.at[0] + by[0], now!.at[1] + by[1], now!.at[2] + by[2]];
    }
    if (look) {
      goal.lookAt = look as Vec3;
    }
    if (keepLook) {
      goal.look = now!.axis;
    }
    kind = goal.at ? (goal.straight ? 'a straight line' : `the place, the joints going straight (the ${reach!.point.link}'s way between them bends)`) : `its ${reach!.point.word} turned`;
  }
  let planned: Planned;
  if (reach) {
    planned = planFor(reach, q0, goal);
  } else {
    // Without a point the chain is worked in degrees alone, no joint more than 56 ticks between two poses, under the motion's 64.
    const ticksPerDeg = found.joints.map((joint) => (joint.range!.max - joint.range!.min) / Math.abs(angleEnds(joint.drive!).top - angleEnds(joint.drive!).bottom));
    const most = Math.max(0, ...q0.map((v, i) => Math.abs((goal.to![i]! - v) * ticksPerDeg[i]!)));
    const n = Math.max(1, Math.ceil(most / 56 - 1e-9));
    planned = { poses: Array.from({ length: n }, (_, k) => q0.map((v, i) => v + ((goal.to![i]! - v) * (k + 1)) / n)), wayOffM: null, endOffM: null, aimOffDeg: null, reached: true, lost: null, settleM: 0 };
  }
  const chain = planned.poses;
  const end = chain[chain.length - 1]!;
  const posesDeg = chain.map((q) => Object.fromEntries(names.map((name, i) => [name, Number(fmt(q[i]!, 2))])));
  const posesTicks: Record<string, number>[] = [];
  for (const q of chain) {
    const pose: Record<string, number> = {};
    for (const [i, joint] of found.joints.entries()) {
      const position = positionOf(Math.round(q[i]! * 100) / 100, joint);
      if ('problem' in position) {
        return fail(`${position.problem}; nothing is planned`);
      }
      pose[names[i]!] = position.position;
    }
    posesTicks.push(pose);
  }
  // Each joint in all, its first step from where it stands, and its largest from pose to pose.
  const steps = names.map((name, i) => {
    let largest = 0;
    let before = q0;
    for (const q of chain) {
      largest = Math.max(largest, Math.abs(q[i]! - before[i]!));
      before = q;
    }
    return { name, totalDeg: end[i]! - q0[i]!, firstDeg: chain[0]![i]! - q0[i]!, largestDeg: largest };
  });
  const near = reach
    ? reach.joints.flatMap((joint, i) => {
        const closest = Math.min(...[q0, ...chain].map((q) => Math.min(q[i]! - joint.lowDeg, joint.highDeg - q[i]!)));
        return closest < NEAR_LIMIT_DEG ? [{ joint: joint.name, withinDeg: Number(fmt(Math.max(0, closest), 2)), lowDeg: Number(fmt(joint.lowDeg, 2)), highDeg: Number(fmt(joint.highDeg, 2)) }] : [];
      })
    : [];
  const madeAtChange = world.changes().latest;
  lastPlan += 1;
  const number = lastPlan;
  plans.push({
    plan: number,
    site: at.id,
    robot: robot.key,
    madeAtChange,
    fromTicks: found.ticks,
    motors: Object.fromEntries(found.joints.map((joint) => [joint.name!, joint.motor])),
    q0,
    posesDeg,
    posesByMotor: posesTicks.map((pose) => Object.fromEntries(found.joints.map((joint) => [String(joint.motor), pose[joint.name!]!]))),
    way: reach ? wayThrough(reach, q0, chain) : null,
  });
  plans.splice(0, Math.max(0, plans.length - 50));
  const chains = Math.ceil(chain.length / POSES_A_CHAIN);
  const sent =
    chains <= MOST_CHAINS
      ? `servos_pose moves it by its number ("plan": ${number})${chains > 1 ? `, in ${chains} chains of at most ${POSES_A_CHAIN} poses (the robot stands still a moment between two)` : ''}`
      : `it is longer than servos_pose moves by a plan's number (${MOST_CHAINS * POSES_A_CHAIN} poses): plan a nearer goal, or send "posesDeg" below in parts of at most ${POSES_A_CHAIN}`;
  const lines: string[] = [
    `Plan ${number} for ${robot.label}, from where it stands at change ${madeAtChange}; nothing moved. ${chain.length} pose${chain.length === 1 ? '' : 's'} to ${kind}: ${sent}.`,
  ];
  if (reach) {
    const how: string[] = [];
    if (planned.wayOffM !== null) {
      how.push(`the ${reach.point.link} within ${fmt(planned.wayOffM * 1000, 1)} mm of its line all the way`);
    } else if (planned.endOffM !== null) {
      how.push(`the ${reach.point.link} ending ${fmt(planned.endOffM * 1000, 1)} mm from the place`);
    }
    if (planned.aimOffDeg !== null) {
      how.push(
        goal.lookAt && !goal.at
          ? `its ${reach.point.word} ending ${degreesSaid(planned.aimOffDeg)} off the place`
          : `its ${reach.point.word} within ${degreesSaid(planned.aimOffDeg)} of ${goal.lookAt ? 'the place' : goal.look && asked.asAt !== undefined ? 'how it pointed then' : 'how it points now'} all the way${goal.lookAt ? ' from where it is turned onto it' : ''}`,
      );
    }
    if (how.length > 0) {
      lines.push(`${planned.reached ? 'Reached' : 'Not reached'}, by the description's arithmetic, checked all the way along as the joints will move between the poses: ${how.join(', ')}.`);
    }
    if (planned.lost) {
      const atLimit = near.filter((one) => one.withinDeg < 0.1).map((one) => one.joint);
      const limits = `inside the joints' limits${atLimit.length > 0 ? `: ${atLimit.join(', ')} at a limit` : ''}`;
      lines.push(
        planned.lost.alongM < 0.0005
          ? `It cannot be followed at all ${limits}.`
          : `It can be followed for its first ${fmt(planned.lost.alongM * 100, 1)} cm, to ${pointSaid(planned.lost.at)}, and no further ${limits}.`,
      );
    }
    lines.push(`The servos settle up to about ${SETTLE_TICKS} ticks from where they are sent, which moves the ${reach.point.link} up to ${fmt(planned.settleM * 1000, 1)} mm along this plan: servos_pose says where it went.`);
  }
  const moving = steps.filter((step) => Math.abs(step.totalDeg) >= 0.05);
  const staying = steps.filter((step) => Math.abs(step.totalDeg) < 0.05).map((step) => step.name);
  lines.push(
    moving.length === 0
      ? 'No joint moves: it stands there already.'
      : `Each joint in all (its first step from where it stands, its largest between two poses): ${moving.map((step) => `${step.name} ${step.totalDeg >= 0 ? '+' : ''}${fmt(step.totalDeg, 1)}° (first ${step.firstDeg >= 0 ? '+' : ''}${fmt(step.firstDeg, 1)}°, largest ${fmt(step.largestDeg, 1)}°)`).join('; ')}${staying.length > 0 ? `; ${staying.join(', ')} stay` : ''}.`,
  );
  if (near.length > 0) {
    lines.push(`Near a limit: ${near.map((one) => `${one.joint} comes within ${degreesSaid(one.withinDeg)} of where it may go (${degreesSaid(one.lowDeg)} to ${degreesSaid(one.highDeg)})`).join('; ')}.`);
  }
  let head: Record<string, unknown> | null = null;
  if (reach) {
    const there = pointSaidOf(robot.label, reach.point, pointAt(reach, end), goal.lookAt ?? null);
    lines.push(`There: ${there.said}.`);
    head = there.data;
  }
  lines.push(`It is moved from where ${robot.label} stands now (each joint within ${STILL_TICKS} ticks of "fromTicks"); once ${robot.label} has moved, it is refused: plan again.`);
  return ok({
    words: lines.join('\n'),
    plan: number,
    robot: robot.label,
    madeAtChange,
    poses: chain.length,
    chains,
    reached: planned.reached,
    wayOffM: planned.wayOffM === null ? null : Number(fmt(planned.wayOffM, 4)),
    endOffM: planned.endOffM === null ? null : Number(fmt(planned.endOffM, 4)),
    aimOffDeg: planned.aimOffDeg === null ? null : Number(fmt(planned.aimOffDeg, 2)),
    settleM: Number(fmt(planned.settleM, 4)),
    followedM: planned.lost ? Number(fmt(planned.lost.alongM, 4)) : null,
    steps: Object.fromEntries(steps.map((step) => [step.name, { totalDeg: Number(fmt(step.totalDeg, 2)), firstDeg: Number(fmt(step.firstDeg, 2)), largestDeg: Number(fmt(step.largestDeg, 2)) }])),
    nearLimit: near,
    fromTicks: found.ticks,
    from: Object.fromEntries(names.map((name, i) => [name, Number(fmt(q0[i]!, 2))])),
    to: Object.fromEntries(names.map((name, i) => [name, Number(fmt(end[i]!, 2))])),
    ...(head ? { point: head } : {}),
    posesDeg,
    posesTicks,
  });
}

/** The robot a plan is of, and its site, by the plan's number; or why there is no such plan. */
export function plannedRobot(number: unknown): { site: string; robot: string } | { problem: string } {
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1) {
    return { problem: '"plan" is a plan\'s number, as servos.plan gave it' };
  }
  const kept = plans.find((one) => one.plan === number);
  if (kept) {
    return { site: kept.site, robot: kept.robot };
  }
  return {
    problem:
      number > lastPlan
        ? `there is no plan ${number}: ${lastPlan === 0 ? 'no plan has been made since the console started' : `the latest is plan ${lastPlan}`}`
        : `plan ${number} is no longer kept: the console keeps the latest 50; plan again`,
  };
}

/** Keeps the ticks of a robot's joints on each frame of a move, and says how far its point went from a plan's way. */
export interface WayKept {
  /** Shown each frame the move is watched on: keeps the robot's ticks, judges nothing. */
  watch: (facts: StationFacts) => void;
  /** How the point went against the plan's way, over the frames kept; null where none could be read. */
  said: () => WayRead | null;
}

/**
 * A plan's way as the frames read it: the point's worst distance from the way, going on past its end along it not
 * counted (`offM`); where the last frame put it against the plan's end (`end`, as `againstEnd` says it); and how many
 * frames there were.
 */
export interface WayRead {
  offM: number;
  end: { offM: number; pastM: number; sideM: number };
  readings: number;
}

/** A plan as servos.pose moves it by its number: its chains of poses in ticks, by motor id, and a keeper of its point's way. */
export interface PlanSent {
  plan: number;
  madeAtChange: number;
  chains: Record<string, number>[][];
  way: WayKept | null;
}

/**
 * A plan for servos.pose to move, by its number: refused where it is of
 * another robot, and where the robot has moved since it was made, with when.
 */
export function planSent(at: SiteWorld, robot: NamedRobot, number: unknown): PlanSent | string {
  const planned = plannedRobot(number);
  if ('problem' in planned) {
    return planned.problem;
  }
  const kept = plans.find((one) => one.plan === number)!;
  if (kept.site !== at.id || kept.robot !== robot.key) {
    const of = at.servos().robots().find((one) => one.key === kept.robot);
    return `plan ${kept.plan} is of ${of?.label ?? kept.robot} on site ${kept.site}, not of ${robot.label} on site ${at.id}`;
  }
  const now = ticksOf(at, robot);
  const moved = Object.entries(kept.fromTicks).filter(([name, ticks]) => {
    const reading = now?.get(kept.motors[name]!);
    return reading === undefined || Math.abs(reading - ticks) > STILL_TICKS;
  });
  if (moved.length > 0) {
    const since = (poses.get(`${at.id}|${robot.key}`) ?? []).filter((one) => one.change > kept.madeAtChange).map((one) => one.change);
    const when = since.length > 0 ? `change ${since[since.length - 1]} moved it since` : 'it has moved since, by hand or under its weight';
    const where = moved.map(([name, ticks]) => `${name} is at ${now?.get(kept.motors[name]!) ?? 'no reading'} ticks, not ${ticks}`).join(', ');
    return `plan ${kept.plan} was made at change ${kept.madeAtChange} for ${robot.label} as it stood then, and ${when}: ${where}. Plan again from where it stands`;
  }
  if (kept.posesByMotor.length > MOST_CHAINS * POSES_A_CHAIN) {
    return `plan ${kept.plan} has ${kept.posesByMotor.length} poses, and servos.pose moves at most ${MOST_CHAINS * POSES_A_CHAIN} by a plan's number (${MOST_CHAINS} chains of ${POSES_A_CHAIN}); plan a nearer goal, or send its "posesDeg" in parts`;
  }
  const chains: Record<string, number>[][] = [];
  for (let start = 0; start < kept.posesByMotor.length; start += POSES_A_CHAIN) {
    chains.push(kept.posesByMotor.slice(start, start + POSES_A_CHAIN));
  }
  return { plan: kept.plan, madeAtChange: kept.madeAtChange, chains, way: kept.way ? wayKept(at, robot, kept.way) : null };
}

/** A keeper of a robot's point's way during a move, against a plan's way. */
function wayKept(at: SiteWorld, robot: NamedRobot, way: readonly Vec3[]): WayKept | null {
  const found = planning(at, robot);
  if ('problem' in found || !found.reach) {
    return null;
  }
  const { reach, joints } = found;
  const frames: Map<number, number>[] = [];
  return {
    watch: (facts) => {
      const bus = busesOf(facts).find((one) => robotKey(one) === robot.key);
      if (!bus) {
        return;
      }
      frames.push(new Map(bus.motors.flatMap((motor) => (motor.live ? [[motor.id, motor.live.position] as const] : []))));
    },
    said: () => {
      let worst = 0;
      let readings = 0;
      let last: Vec3 | null = null;
      for (const ticks of frames) {
        const q: Angles = [];
        for (const joint of joints) {
          const position = ticks.get(joint.motor);
          const angle = position === undefined ? null : angleOf(position, joint);
          if (!angle || 'problem' in angle) {
            break;
          }
          q.push(angle.degrees);
        }
        if (q.length !== joints.length) {
          continue;
        }
        last = pointAt(reach, q).at;
        worst = Math.max(worst, offWayOn(last, way));
        readings += 1;
      }
      return last === null ? null : { offM: worst, end: againstEnd(last, way), readings };
    },
  };
}

/** For tests: forgets every plan and every pose kept. */
export function forgetPlans(): void {
  plans.length = 0;
  lastPlan = 0;
  poses.clear();
}

