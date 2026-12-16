/**
 * Where each link of a robot is on the bench and which way its axes point,
 * at the pose the robot is drawn in: what an agent needs to place a thing on
 * a link, or to aim a camera along one, without guessing which way the
 * link's own x, y and z run. And, from the same frames, which way a few more
 * ticks move each joint, in the robot's own directions: what an agent needs
 * to know which way to send a joint, without guessing what a description's
 * upper limit means on the bench.
 *
 * Everything is said in the bench's frame (`place.ts`): its origin the middle
 * of the floor, x to the operator's right, y up, z towards the operator. A
 * link's frame is found as the bench view draws it (`hud/bench.ts`,
 * `hud/robot.ts`): the robot's place in the frame of what it is on, its
 * stand undone, and then each joint's frame composed onto its parent link's,
 * a driven joint where its servo is along its range and any other at its
 * origin. The joints are walked here with the functions the view poses a
 * robot by (`driveOf`, `localFrame`); `forwardKinematics` is not used, since
 * it composes a link's turn before its parent's, which holds only one turned
 * joint deep.
 *
 * Nothing here needs a renderer: it is a few products a link, on plain
 * tuples.
 */

import { bodyTurn, type RobotBody } from '../robot/dogzilla.ts';
import type { DrivenJoint, Drives, RobotPoint, Stand } from '../robot/identify.ts';
import { across, after, cross, frameTurn, fromRollPitchYaw, send, undo, unit, type Vec3 } from '../robot/kinematics.ts';
import { driveOf, localFrame, type Drive, type Frame } from '../robot/pose.ts';
import type { Joint } from '../robot/urdf.ts';
import { ON_BENCH, type Place, type Point } from './place.ts';

/** A robot of the bench as it is drawn: where it is, what the console has read of its description, and where its servos are. */
export interface PosedRobot {
  key: string;
  label: string;
  /** Where it is and which way it is turned, in the frame of what it is on. */
  place: Place;
  /** The console's description of it: the joints each servo drives, its links from the base outwards, and how it stands. Null where it has none. */
  device: { motors: Drives; links: readonly string[]; stand: Stand; point?: RobotPoint } | null;
  /** The joints of the description the station serves, once a console has read it to draw the robot; null until then. */
  joints: readonly Joint[] | null;
  /** Where each servo is along its range, 0 at the bottom and 1 at the top, in the order of the description; a servo it leaves out is taken at the middle, as the view takes it. */
  pose: readonly number[];
  /** Body lift and IMU tilt in the robot's own frame, where the robot stands on legs (DOGZILLA). */
  body?: RobotBody;
}

/** One link's frame on the bench: its origin, and where each of its axes points, as unit vectors in the bench's frame and in a few words. */
export interface LinkFrame {
  link: string;
  /** Where the origin of the link's frame is, in metres. */
  at: Point;
  x: Point;
  y: Point;
  z: Point;
  /** Where the three axes point, in the bench's own directions: "x points right, y points up, z points towards the operator". */
  said: string;
}

/** A robot's links as they stand on the bench, from the base outwards; or why the console cannot say where they are. */
export type RobotFrames = { links: LinkFrame[] } | { why: string };

const STILL: Frame = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };

/** A frame said in another, in what that other is said in: turned by its own turn first, then by the outer one. */
function within(outer: Frame, inner: Frame): Frame {
  const moved = send(outer.rotation, inner.position);
  return { position: [outer.position[0] + moved[0], outer.position[1] + moved[1], outer.position[2] + moved[2]], rotation: after(inner.rotation, outer.rotation) };
}

const vec = (point: Point): Vec3 => [point.x, point.y, point.z];

/** A length or a direction's part as it is written: to a tenth of a millimetre, with no noise and no negative nought. */
const tidy = (value: number): number => Math.round(value * 1e4) / 1e4 + 0;
const pointOf = (vector: Vec3): Point => ({ x: tidy(vector[0]), y: tidy(vector[1]), z: tidy(vector[2]) });

/** Six directions, a pair an axis: what a positive part of a direction points along, and a negative one. */
type Ways = readonly (readonly [string, string])[];

/** The bench's six directions. */
const BENCH_WAYS: Ways = [
  ['right', 'left'],
  ['up', 'down'],
  ['towards the operator', 'away from the operator'],
];

/** A robot's own six directions, in its own frame: x its left, y its up, z the way it faces, which is forward. */
const ROBOT_WAYS: Ways = [
  ["to the robot's left", "to the robot's right"],
  ['up', 'down'],
  ['forward', 'back'],
];
/** The same in fewer words, for a list that says once above its lines that left and right are the robot's own: only the parts of a direction of thirty degrees or more are said. */
const ROBOT_WAYS_BRIEF: Ways = [
  ['left', 'right'],
  ['up', 'down'],
  ['forward', 'back'],
];

/**
 * How a direction is said in a few words. A part of it under `SLIGHT` is
 * not said at all (under six degrees off an axis), and one under `MUCH`
 * (under thirty degrees) is said as "a little" that way. The console has no
 * judgement of its own to take these from: they are how the words are
 * chosen, and the numbers are always beside them.
 */
const SLIGHT = 0.1;
const MUCH = 0.5;

/** A unit direction in a frame's own words, the way it mostly points first; `least` is the smallest part said, a little that way where it is under `MUCH`. */
function waySaid(direction: Vec3, ways: Ways, least = SLIGHT): string {
  const parts = direction.map((part, axis) => ({ size: Math.abs(part), way: ways[axis]![part >= 0 ? 0 : 1] })).sort((a, b) => b.size - a.size);
  const [most, ...rest] = parts;
  const others = rest.filter((part) => part.size >= least).map((part) => (part.size >= MUCH ? part.way : `a little ${part.way}`));
  const all = [most!.way, ...others];
  return all.length === 1 ? all[0]! : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
}

/** A unit direction in the bench's own words, the way it mostly points first: "up", "up and a little towards the operator". */
export const directionSaid = (direction: Vec3): string => waySaid(direction, BENCH_WAYS);

/** A unit direction in a robot's own words, said in its own frame: "forward and a little down", "to the robot's left". */
export const robotDirectionSaid = (direction: Vec3): string => waySaid(direction, ROBOT_WAYS);

/**
 * Every link's frame in the description's own frame, for servos at `pose`,
 * as the view builds and poses a robot: a joint a servo drives is where the
 * servo is along its range, and any other is at its origin. The root is the
 * link that is no joint's child.
 */
function describedFrames(joints: readonly Joint[], motors: Drives, pose: readonly number[]): Map<string, Frame> {
  const byName = new Map(joints.map((joint) => [joint.name, joint]));
  const driven = new Map<string, { drive: Drive; servo: number }>();
  motors.forEach((drives: readonly DrivenJoint[], servo) => {
    for (const joint of drives) {
      const drive = driveOf(byName.get(joint.name), joint);
      if (drive) {
        driven.set(joint.name, { drive, servo });
      }
    }
  });
  const children = new Set(joints.map((joint) => joint.child));
  const root = joints.find((joint) => !children.has(joint.parent))?.parent;
  const frames = new Map<string, Frame>(root === undefined ? [] : [[root, STILL]]);
  // A joint is placed once its parent link is, whatever order the description lists them in.
  let pending = joints;
  while (pending.length > 0) {
    const rest: Joint[] = [];
    for (const joint of pending) {
      const parent = frames.get(joint.parent);
      if (!parent) {
        rest.push(joint);
        continue;
      }
      const moved = driven.get(joint.name);
      const local = moved ? localFrame(moved.drive, pose[moved.servo] ?? 0.5) : { position: joint.origin.xyz, rotation: fromRollPitchYaw(joint.origin.rpy) };
      frames.set(joint.child, within(parent, local));
    }
    if (rest.length === pending.length) {
      break;
    }
    pending = rest;
  }
  return frames;
}

/** A robot as it stands on the bench: its own frame, and each link's, in the bench's; or why it stands nowhere the console can say. */
type Standing = { own: Frame; described: Frame; links: Map<string, Frame> } | { why: string };

/**
 * Where every robot stands on the bench, by its key: its own frame and its
 * links'. A robot the console has no description of, or has not read the
 * description of yet, or that is on something that is not there, is answered
 * with why.
 */
function standings(robots: readonly PosedRobot[]): Map<string, Standing> {
  const standing = new Map<string, Standing>();
  const stand = (robot: PosedRobot, under: readonly string[]): Standing => {
    // What a robot answered while another waited on it is kept only where it stands: asked from inside a ring it is told as part of the ring.
    const kept = standing.get(robot.key);
    if (kept && (under.length === 0 || !('why' in kept))) {
      return kept;
    }
    const found = ((): Standing => {
      if (!robot.device) {
        return { why: `the console has no description of ${robot.label}` };
      }
      if (!robot.joints) {
        return { why: `the console has not read ${robot.label}'s description yet` };
      }
      let frame = STILL;
      const place = robot.place;
      if (place.on !== ON_BENCH) {
        const on = robots.find((one) => one.key === place.on);
        if (!on) {
          return { why: `${robot.label} is said to be on ${place.on}, which is not a robot on the bench` };
        }
        if (on.key === robot.key || under.includes(on.key)) {
          return { why: `${robot.label} is on ${on.label}, which comes back round to it and never rests on the bench` };
        }
        const below = stand(on, [...under, robot.key]);
        if ('why' in below) {
          return { why: `${robot.label} is on ${on.label}, and ${below.why}` };
        }
        const link = place.link === null ? below.own : below.links.get(place.link);
        if (!link) {
          return { why: `${robot.label} is said to be on ${on.label}'s link "${place.link}", which its description does not have` };
        }
        frame = link;
      }
      const own = within(frame, { position: vec(place.at), rotation: frameTurn(vec(place.up), vec(place.front)) });
      const lifted = robot.body ? within(own, { position: [0, robot.body.liftM, 0], rotation: bodyTurn(robot.body.rollDeg, robot.body.pitchDeg) }) : own;
      // The stand is the robot's own frame said in the description's; the description's frame in the robot's is the stand undone.
      const turn = undo(frameTurn(robot.device.stand.up, robot.device.stand.front));
      const base = send(turn, robot.device.stand.at);
      const described = within(lifted, { position: [-base[0], -base[1], -base[2]], rotation: turn });
      const links = new Map<string, Frame>();
      for (const [link, at] of describedFrames(robot.joints, robot.device.motors, robot.pose)) {
        links.set(link, within(described, at));
      }
      return { own, described, links };
    })();
    if (under.length === 0 || !('why' in found)) {
      standing.set(robot.key, found);
    }
    return found;
  };
  for (const robot of robots) {
    stand(robot, []);
  }
  return standing;
}

/**
 * Where every link of every robot is on the bench, by the robot's key. A
 * robot the console has no description of, or has not read the description
 * of yet, or that is on something that is not there, is answered with why.
 */
export function linkFrames(robots: readonly PosedRobot[]): Map<string, RobotFrames> {
  const standing = standings(robots);
  const frames = new Map<string, RobotFrames>();
  for (const robot of robots) {
    const found = standing.get(robot.key)!;
    if ('why' in found) {
      frames.set(robot.key, found);
      continue;
    }
    // From the base outwards, as the description's links are listed; a link the console's list leaves out comes after.
    const order = [...(robot.device?.links ?? []).filter((link) => found.links.has(link)), ...[...found.links.keys()].filter((link) => !robot.device?.links.includes(link))];
    frames.set(robot.key, { links: order.map((link) => frameOf(link, found.links.get(link)!)) });
  }
  return frames;
}

/**
 * One robot's links on the bench for servos at any pose, taken or not: what
 * a plan needs to know where a robot's point would be. Where the robot stands
 * is found once, from the bench as it is; each pose then composes only the
 * robot's own joints, as the view and `linkFrames` do. Why it cannot be said,
 * where it cannot.
 */
export function linksAtPose(robots: readonly PosedRobot[], key: string): ((pose: readonly number[]) => Map<string, Frame>) | { why: string } {
  const robot = robots.find((one) => one.key === key);
  if (!robot) {
    return { why: `there is no robot ${key} on the bench` };
  }
  const found = standings(robots).get(key)!;
  if ('why' in found) {
    return found;
  }
  const { joints, device } = robot;
  return (pose) => {
    const links = new Map<string, Frame>();
    for (const [link, at] of describedFrames(joints!, device!.motors, pose)) {
      links.set(link, within(found.described, at));
    }
    return links;
  };
}

/** A link's axes on the bench, as unit vectors: x, y and z. */
const axesOf = (at: Frame): Vec3[] => ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map((axis) => send(at.rotation, axis));

/** A link's frame as it is said: its origin and its axes on the bench, in numbers and words. */
function frameOf(link: string, at: Frame): LinkFrame {
  const axes = axesOf(at);
  return {
    link,
    at: pointOf(at.position),
    x: pointOf(axes[0]!),
    y: pointOf(axes[1]!),
    z: pointOf(axes[2]!),
    said: `x points ${directionSaid(axes[0]!)}, y points ${directionSaid(axes[1]!)}, z points ${directionSaid(axes[2]!)}`,
  };
}

/** One link's frame on the bench, with where its axes point in its robot's own words too (`robotSaid`: "x points to the robot's left, …"). */
export interface LinkFrameOfRobot extends LinkFrame {
  robotSaid: string;
}

/**
 * Where one link of one robot is on the bench and which way its axes point,
 * in the bench's words and in the robot's own (its left, up and front, as
 * it is placed), at the pose it is drawn in; or why the console cannot say,
 * as `linkFrames` says it. The link is named as its description writes it.
 */
export function linkFrameOf(robots: readonly PosedRobot[], key: string, link: string): LinkFrameOfRobot | { why: string } {
  const robot = robots.find((one) => one.key === key);
  const found = robot ? standings(robots).get(key) : undefined;
  if (!robot || !found) {
    return { why: `the console draws no robot ${key}` };
  }
  if ('why' in found) {
    return found;
  }
  const at = found.links.get(link);
  if (!at) {
    return { why: `${robot.label}'s description, as the console has read it, has no link "${link}"` };
  }
  const toRobot = undo(found.own.rotation);
  const own = axesOf(at).map((axis) => robotDirectionSaid(unit(send(toRobot, axis))));
  return { ...frameOf(link, at), robotSaid: `x points ${own[0]!}, y points ${own[1]!}, z points ${own[2]!}` };
}

/**
 * Which way a few more ticks move one joint, in a few words that follow
 * "more ticks": "tip the head back"; and the same in fewer words, for a list
 * that says once that left and right are the robot's own; or why the console
 * cannot say.
 */
export type Turning = { said: string; brief: string } | { why: string };

/** Which way more ticks move each joint of a robot, one a servo in the order of its description; or why none of it can be said. */
export type RobotTurnings = { joints: Turning[] } | { why: string };

/** How near the robot's up a joint's axis lies for the joint to be said to turn what it carries to the robot's left or right: within about 25 degrees. */
const UPRIGHT = 0.9;
/** How near a joint's axis the last link it carries may lie and still be said to be tipped one way: a centimetre. Nearer, the joint turns it about itself. */
const ON_AXIS = 0.01;

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/**
 * The links a joint carries, from the one it moves outwards, and the last of
 * them: the one most joints out, the first the console lists of those as far.
 */
function carriedBy(child: string, joints: readonly Joint[], order: readonly string[]): { links: string[]; last: string } {
  const depth = new Map<string, number>([[child, 0]]);
  const links = [child];
  for (let index = 0; index < links.length; index += 1) {
    const link = links[index]!;
    for (const joint of joints) {
      if (joint.parent === link && !depth.has(joint.child)) {
        depth.set(joint.child, depth.get(link)! + 1);
        links.push(joint.child);
      }
    }
  }
  const listed = (link: string): number => (order.includes(link) ? order.indexOf(link) : order.length);
  const last = links.reduce((best, link) => (depth.get(link)! > depth.get(best)! || (depth.get(link) === depth.get(best) && listed(link) < listed(best)) ? link : best));
  return { links, last };
}

/**
 * Which way a few more ticks move the joint a servo drives first, said in
 * the robot's own directions; `toRobot` turns the bench's directions into the
 * robot's. More ticks raise the joint's value about or along its axis, or
 * lower it where the servo is mirrored to it.
 */
function turningOf(driven: DrivenJoint | undefined, joints: readonly Joint[], order: readonly string[], links: Map<string, Frame>, toRobot: Frame['rotation']): Turning {
  if (!driven) {
    return { why: 'its servo drives no joint of the description' };
  }
  const joint = joints.find((one) => one.name === driven.name);
  const drive = driveOf(joint, driven);
  const moved = joint ? links.get(joint.child) : undefined;
  if (!joint || !drive || !moved) {
    return { why: `the description has no joint "${driven.name}" that moves` };
  }
  const sign = drive.mirror ? -1 : 1;
  // The axis turns with the link the joint moves, so it is said in that link's frame on the bench; then in the robot's.
  const axis = unit(send(toRobot, send(moved.rotation, drive.axis)));
  const way: Vec3 = [axis[0] * sign, axis[1] * sign, axis[2] * sign];
  const carried = carriedBy(joint.child, joints, order);
  const what = carried.links.length === 1 ? `the ${joint.child}` : `the ${joint.child} and all it carries`;
  const brief = (direction: Vec3): string => waySaid(direction, ROBOT_WAYS_BRIEF, MUCH);
  if (drive.prismatic) {
    return { said: `slide ${what} ${robotDirectionSaid(way)}`, brief: `slide it ${brief(way)}` };
  }
  if (Math.abs(way[1]) >= UPRIGHT) {
    // Turned about +y, the way a robot faces goes to its left (+x): counterclockwise seen from above. Which way is said both ways, since a link behind the axis goes the other way.
    // In fewer words, the way it faces: "look left" is what an agent is asked, and the list says once that left is the robot's.
    const [side, clock] = way[1] > 0 ? ['left', 'counterclockwise'] : ['right', 'clockwise'];
    return { said: `turn ${what} to the robot's ${side} (${clock} seen from above)`, brief: `turn it ${side}` };
  }
  const arm = send(toRobot, minus(links.get(carried.last)!.position, moved.position));
  const off = across(arm, way);
  if (Math.hypot(off[0], off[1], off[2]) >= ON_AXIS) {
    const went = unit(cross(way, arm));
    return { said: `tip the ${carried.last} ${robotDirectionSaid(went)}`, brief: `tip the ${carried.last} ${brief(went)}` };
  }
  // What it carries ends on its axis: it turns about itself, and the side of it that faces up says which way.
  const top = unit(cross(way, unit(across([0, 1, 0], way))));
  return { said: `turn ${what} about the joint's axis, the side of it that faces up going ${robotDirectionSaid(top)}`, brief: `roll its top ${brief(top)}` };
}

/**
 * Which way a few more ticks move each joint of each robot, by the robot's
 * key, from where it is drawn now, in the robot's own directions: x its left,
 * y its up, z the way it faces, which is forward. A joint whose axis is near
 * the robot's up turns what it carries to the robot's left or right, what is
 * in front of the axis going that way, and says too which way that is seen
 * from above; one that slides slides it one way; any other tips the last link
 * it carries, and the words say which way that link goes, the largest parts
 * of its motion first. Where that link lies on the joint's axis, the joint
 * turns it about itself, and the words say which way the side of it that
 * faces up goes. A robot that stands nowhere the console can say is answered
 * with why, as `linkFrames` answers it.
 */
export function jointTurnings(robots: readonly PosedRobot[]): Map<string, RobotTurnings> {
  const standing = standings(robots);
  const turnings = new Map<string, RobotTurnings>();
  for (const robot of robots) {
    const found = standing.get(robot.key)!;
    if ('why' in found || !robot.device || !robot.joints) {
      turnings.set(robot.key, 'why' in found ? found : { why: `the console has no description of ${robot.label}` });
      continue;
    }
    const { device, joints } = robot;
    const toRobot = undo(found.own.rotation);
    turnings.set(robot.key, { joints: device.motors.map((drives) => turningOf(drives[0], joints, device.links, found.links, toRobot)) });
  }
  return turnings;
}

/**
 * Which way a thing placed on the bench looks, along its front: in the
 * bench's frame and words, and where it is on a robot, in that robot's own
 * words too, as it stands now; or why the console cannot say.
 */
export type Facing = { bench: Point; said: string; robot: { key: string; label: string; said: string } | null } | { why: string };

/**
 * Which way each thing placed with `Place` looks on the bench, for the robots
 * as they are drawn now: its front turned by what it is on, a robot's own
 * frame or one of its links. One on a robot is said in that robot's own
 * directions too, as `jointTurnings` says a joint's way. One on a robot the
 * console cannot stand anywhere is answered with why, as `linkFrames`
 * answers it.
 */
export function placedFacing(robots: readonly PosedRobot[]): (place: Place) => Facing {
  const standing = standings(robots);
  return (place) => {
    const front = unit(vec(place.front));
    if (place.on === ON_BENCH) {
      return { bench: pointOf(front), said: directionSaid(front), robot: null };
    }
    const robot = robots.find((one) => one.key === place.on);
    const found = robot ? standing.get(robot.key) : undefined;
    if (!robot || !found) {
      return { why: `it is said to be on ${place.on}, which is not a robot on the bench` };
    }
    if ('why' in found) {
      return { why: found.why };
    }
    const frame = place.link === null ? found.own : found.links.get(place.link);
    if (!frame) {
      return { why: `it is said to be on ${robot.label}'s link "${place.link}", which its description does not have` };
    }
    const looks = unit(send(frame.rotation, front));
    return { bench: pointOf(looks), said: directionSaid(looks), robot: { key: robot.key, label: robot.label, said: robotDirectionSaid(unit(send(undo(found.own.rotation), looks))) } };
  };
}
