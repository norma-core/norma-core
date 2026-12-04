/**
 * Where each link of a robot is on the bench and which way its axes point,
 * at the pose the robot is drawn in: what an agent needs to place a thing on
 * a link, or to aim a camera along one, without guessing which way the
 * link's own x, y and z run.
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

import type { DrivenJoint, Drives, Stand } from '../robot/identify.ts';
import { after, frameTurn, fromRollPitchYaw, send, undo, type Vec3 } from '../robot/kinematics.ts';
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
  device: { motors: Drives; links: readonly string[]; stand: Stand } | null;
  /** The joints of the description the station serves, once a console has read it to draw the robot; null until then. */
  joints: readonly Joint[] | null;
  /** Where each servo is along its range, 0 at the bottom and 1 at the top, in the order of the description; a servo it leaves out is taken at the middle, as the view takes it. */
  pose: readonly number[];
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

/** The bench's six directions, a pair an axis: what a positive part of a direction points along, and a negative one. */
const BENCH_WAYS = [
  ['right', 'left'],
  ['up', 'down'],
  ['towards the operator', 'away from the operator'],
] as const;

/**
 * How a direction is said in a few words. A part of it under `SLIGHT` is
 * not said at all (under six degrees off an axis), and one under `MUCH`
 * (under thirty degrees) is said as "a little" that way. The console has no
 * judgement of its own to take these from: they are how the words are
 * chosen, and the numbers are always beside them.
 */
const SLIGHT = 0.1;
const MUCH = 0.5;

/** A unit direction in the bench's own words, the way it mostly points first: "up", "up and a little towards the operator". */
export function directionSaid(direction: Vec3): string {
  const parts = direction
    .map((part, axis) => ({ size: Math.abs(part), way: BENCH_WAYS[axis]![part >= 0 ? 0 : 1] }))
    .sort((a, b) => b.size - a.size);
  const [most, ...rest] = parts;
  const others = rest.filter((part) => part.size >= SLIGHT).map((part) => (part.size >= MUCH ? part.way : `a little ${part.way}`));
  const all = [most!.way, ...others];
  return all.length === 1 ? all[0]! : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
}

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
type Standing = { own: Frame; links: Map<string, Frame> } | { why: string };

/**
 * Where every link of every robot is on the bench, by the robot's key. A
 * robot the console has no description of, or has not read the description
 * of yet, or that is on something that is not there, is answered with why.
 */
export function linkFrames(robots: readonly PosedRobot[]): Map<string, RobotFrames> {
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
      // The stand is the robot's own frame said in the description's; the description's frame in the robot's is the stand undone.
      const turn = undo(frameTurn(robot.device.stand.up, robot.device.stand.front));
      const base = send(turn, robot.device.stand.at);
      const described = within(own, { position: [-base[0], -base[1], -base[2]], rotation: turn });
      const links = new Map<string, Frame>();
      for (const [link, at] of describedFrames(robot.joints, robot.device.motors, robot.pose)) {
        links.set(link, within(described, at));
      }
      return { own, links };
    })();
    if (under.length === 0 || !('why' in found)) {
      standing.set(robot.key, found);
    }
    return found;
  };
  const frames = new Map<string, RobotFrames>();
  for (const robot of robots) {
    const found = stand(robot, []);
    if ('why' in found) {
      frames.set(robot.key, found);
      continue;
    }
    // From the base outwards, as the description's links are listed; a link the console's list leaves out comes after.
    const order = [...(robot.device?.links ?? []).filter((link) => found.links.has(link)), ...[...found.links.keys()].filter((link) => !robot.device?.links.includes(link))];
    frames.set(robot.key, {
      links: order.map((link) => {
        const at = found.links.get(link)!;
        const axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map((axis) => send(at.rotation, axis));
        return {
          link,
          at: pointOf(at.position),
          x: pointOf(axes[0]!),
          y: pointOf(axes[1]!),
          z: pointOf(axes[2]!),
          said: `x points ${directionSaid(axes[0]!)}, y points ${directionSaid(axes[1]!)}, z points ${directionSaid(axes[2]!)}`,
        };
      }),
    });
  }
  return frames;
}
