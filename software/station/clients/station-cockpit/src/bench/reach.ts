/**
 * Where a robot's joints would have to go for a goal said of its point:
 * a place for the point, a step, a place or a way for its axis to point, or
 * a pose. Nothing here moves anything or knows of servos beyond their ranges:
 * it is the description's arithmetic, a pose at a time, over the frames the
 * bench composes (`linksAtPose`), so that a plan and `bench.describe` agree.
 *
 * Joints are worked in degrees by the description, as an agent says them;
 * a pose of the frames is each servo's place along its range, 0 to 1. The
 * joint angles for a goal are found by damped least squares on a numerical
 * Jacobian, inside each joint's range with the motion's margin, weighing a
 * little every degree moved and more every degree near a limit.
 *
 * A straight line is followed in steps, each pose found from the one before
 * and never afresh, so that the arm keeps its shape all the way; a step whose
 * joints would go further than `POSE_STEP_DEG` is halved until they do not.
 * Every plan is then checked all the way along as the joints will move,
 * straight from pose to pose, and not only at its poses.
 */

import type { RobotPoint } from '../robot/identify.ts';
import { send, unit, type Vec3 } from '../robot/kinematics.ts';
import type { Frame } from '../robot/pose.ts';

/** A joint as a plan moves it: by its angle in degrees by the description, inside where it may go. */
export interface ReachJoint {
  name: string;
  /** Its servo's place in a pose of the frames. */
  servo: number;
  /** The angles by the description at either end of its servo's range: where 0 and 1 of a pose lie. */
  bottomDeg: number;
  topDeg: number;
  /** Where a plan may take it, in degrees, low to high: its range by the description, inside its servo's with the motion's margin. */
  lowDeg: number;
  highDeg: number;
  /** How many of its servo's ticks a degree is. */
  ticksPerDeg: number;
}

/** A robot as a plan works it: its joints, its servos as they stand, its links for any pose, and its point. */
export interface Reach {
  joints: readonly ReachJoint[];
  /** Every servo's place as it stands, 0 to 1: a servo no joint here names keeps its own. */
  pose: readonly number[];
  links: (pose: readonly number[]) => Map<string, Frame>;
  point: RobotPoint;
}

/** A pose as a plan says it: each joint's angle in degrees, in the order of `Reach.joints`. */
export type Angles = number[];

/** What a plan is asked for. Each part is optional; a goal has a place, an aim or a pose. */
export interface Goal {
  /** Where the point goes. */
  at?: Vec3;
  /** A place the axis points at, all the way where the point goes somewhere too. */
  lookAt?: Vec3;
  /** A direction the axis keeps, all the way. */
  look?: Vec3;
  /** A pose, every joint. */
  to?: Angles;
  /** Joints that stay as they are, by their index. */
  fixed?: readonly number[];
  /** True where the point goes to `at` in a straight line; else the joints go straight to the pose at the end. */
  straight?: boolean;
}

/** A plan: its poses after the one the robot stands in, and how near they come, checked all the way along. */
export interface Planned {
  poses: Angles[];
  /** The point's worst distance from its line, on a straight line; null where the point has no line. */
  wayOffM: number | null;
  /** The point's distance from where it was to go, at the end; null where it was to go nowhere. */
  endOffM: number | null;
  /** The axis's worst angle from where it was to point: all the way where it keeps a way or points at a place while the point goes somewhere, else at the end. */
  aimOffDeg: number | null;
  /** True where the goal is met: the point within `NEAR_M` at its end and of its line, the axis within `NEAR_DEG`. */
  reached: boolean;
  /** Where it could be followed no further: how far along its line, and the point there. Null where all of it could. */
  lost: { alongM: number; at: Vec3 } | null;
  /** How far the point moves, at worst along the plan, were every joint `SETTLE_TICKS` from where it is sent. */
  settleM: number;
}

/** How near the point is to come: within this of its place and its line. */
export const NEAR_M = 0.002;
/** And the axis within this of where it is to point. */
export const NEAR_DEG = 1;
/** The most any joint goes between two poses of a straight line. */
export const POSE_STEP_DEG = 2;
/** The most a straight line's poses are apart. */
export const LINE_STEP_M = 0.005;
/** How many times a line's step is halved before the line is taken as lost there. */
const HALVINGS = 6;
/** The most ticks a joint goes between two poses where the joints go straight: under the motion's 64. */
const CHAIN_TICKS = 56;
/** How many points between two poses a plan is checked at. */
const CHECKS = 12;
/** How far a servo may settle from where it is sent: what `settleM` is worked out for. */
export const SETTLE_TICKS = 4;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t));

/** The angle between two directions, in degrees. */
export function angleBetween(a: Vec3, b: Vec3): number {
  const cos = dot(unit(a), unit(b));
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/** A point's distance from the segment a to b. */
export function offSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a);
  const span = dot(ab, ab);
  const t = span < 1e-12 ? 0 : Math.min(1, Math.max(0, dot(sub(p, a), ab) / span));
  return length(sub(p, lerp(a, b, t)));
}

/** The servos' places for a pose said in degrees: each joint's servo laid over its angles, the others as they stand. */
export function poseOf(reach: Reach, q: Angles): number[] {
  const pose = [...reach.pose];
  reach.joints.forEach((joint, index) => {
    const span = joint.topDeg - joint.bottomDeg;
    pose[joint.servo] = span === 0 ? 0.5 : (q[index]! - joint.bottomDeg) / span;
  });
  return pose;
}

/** Where the robot's point is and which way its axis points, for a pose in degrees. */
export function pointAt(reach: Reach, q: Angles): { at: Vec3; axis: Vec3 } {
  const frame = reach.links(poseOf(reach, q)).get(reach.point.link);
  if (!frame) {
    throw new Error(`the description has no link ${reach.point.link}`);
  }
  return { at: frame.position, axis: unit(send(frame.rotation, reach.point.axis)) };
}

/** A small random number source that says the same each time, so that a plan asked twice is the same plan. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Solves `a x = b` by Gaussian elimination with pivoting; a column with nothing in it gives 0. */
function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) {
        pivot = r;
      }
    }
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    if (Math.abs(m[col]![col]!) < 1e-12) {
      continue;
    }
    for (let r = 0; r < n; r++) {
      if (r !== col) {
        const f = m[r]![col]! / m[col]![col]!;
        for (let c = col; c <= n; c++) {
          m[r]![c] = m[r]![c]! - f * m[col]![c]!;
        }
      }
    }
  }
  return m.map((row, i) => (Math.abs(row[i]!) > 1e-12 ? row[n]! / row[i]! : 0));
}

/** What a pose is asked to meet, beside where it starts from. */
interface Aim {
  at?: Vec3;
  lookAt?: Vec3;
  look?: Vec3;
}

/** How far a pose is from meeting an aim: the point from its place, and the axis from where it is to point. */
function missOf(reach: Reach, q: Angles, aim: Aim): { offM: number; offDeg: number } {
  const { at, axis } = pointAt(reach, q);
  const offM = aim.at ? length(sub(at, aim.at)) : 0;
  const offDeg = aim.lookAt ? angleBetween(axis, sub(aim.lookAt, at)) : aim.look ? angleBetween(axis, aim.look) : 0;
  return { offM, offDeg };
}

/**
 * The pose nearest `q0` that meets the aim, inside every joint's limits; the
 * joints `free` does not name stay as in `q0`. With `seeds`, it also starts
 * from that many poses around `q0` and anywhere in the limits, and keeps the
 * nearest to the aim, then the one that moves least.
 */
export function solve(reach: Reach, q0: Angles, aim: Aim, free: readonly number[], seeds = 16): { q: Angles; offM: number; offDeg: number } {
  const joints = reach.joints;
  // How near a limit a joint may come before it is pushed back: 12 degrees, or a fifth of a narrow range.
  const room = joints.map((joint) => Math.min(12, (joint.highDeg - joint.lowDeg) / 5));
  const residual = (q: Angles): number[] => {
    const r: number[] = [];
    const { at, axis } = pointAt(reach, q);
    // 2 mm counts as much as a degree of the axis.
    if (aim.at) {
      r.push(...scale(sub(at, aim.at), 1 / 0.002));
    }
    if (aim.lookAt) {
      r.push(...scale(sub(axis, unit(sub(aim.lookAt, at))), 1 / 0.0175));
    }
    if (aim.look) {
      r.push(...scale(sub(axis, unit(aim.look)), 1 / 0.0175));
    }
    for (const i of free) {
      // A little for every degree moved, and more for every degree inside its room of a limit.
      r.push((q[i]! - q0[i]!) * 0.02);
      r.push(0.08 * (Math.max(0, joints[i]!.lowDeg + room[i]! - q[i]!) + Math.max(0, q[i]! - (joints[i]!.highDeg - room[i]!))));
    }
    return r;
  };
  const clamp = (q: Angles): Angles => q.map((v, i) => (free.includes(i) ? Math.min(joints[i]!.highDeg, Math.max(joints[i]!.lowDeg, v)) : q0[i]!));
  const descend = (start: Angles): Angles => {
    let q = clamp(start);
    let r = residual(q);
    let cost = r.reduce((s, x) => s + x * x, 0);
    let damping = 1;
    for (let round = 0; round < 200; round++) {
      const jac = free.map((i) => {
        const dq = [...q];
        dq[i] = dq[i]! + 0.01;
        const rj = residual(dq);
        return rj.map((v, k) => (v - r[k]!) / 0.01);
      });
      const n = free.length;
      const a = jac.map((row, i) => jac.map((other, j) => row.reduce((s, v, k) => s + v * other[k]!, 0) + (i === j ? damping : 0)));
      const g = jac.map((row) => -row.reduce((s, v, k) => s + v * r[k]!, 0));
      const step = n === 0 ? [] : solveLinear(a, g);
      const trial = clamp(q.map((v, i) => (free.includes(i) ? v + step[free.indexOf(i)]! : v)));
      const rt = residual(trial);
      const ct = rt.reduce((s, x) => s + x * x, 0);
      if (ct < cost) {
        q = trial;
        r = rt;
        cost = ct;
        damping = Math.max(damping * 0.3, 1e-6);
        if (Math.max(0, ...step.map(Math.abs)) < 1e-4) {
          break;
        }
      } else {
        damping *= 10;
        if (damping > 1e8) {
          break;
        }
      }
    }
    return q;
  };
  const candidates = [descend(q0)];
  const random = seeded(7);
  for (let k = 0; k < seeds; k++) {
    // Half near where it stands, half anywhere inside the limits.
    candidates.push(
      descend(q0.map((v, i) => (!free.includes(i) ? v : k % 2 === 0 ? v + (random() * 2 - 1) * 25 : joints[i]!.lowDeg + random() * (joints[i]!.highDeg - joints[i]!.lowDeg)))),
    );
  }
  // First how near (to a millimetre and half a degree), then how little it moves.
  const rank = (q: Angles): [number, number] => {
    const { offM, offDeg } = missOf(reach, q, aim);
    return [Math.round(offM * 1000) + Math.round(offDeg / 0.5), q.reduce((s, v, i) => s + Math.abs(v - q0[i]!), 0)];
  };
  const ranked = candidates.map((q) => ({ q, rank: rank(q) })).sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1]);
  const best = ranked[0]!.q;
  return { q: best, ...missOf(reach, best, aim) };
}

/** Poses from `from` to `to`, not counting `from`, the joints going straight and none more than `CHAIN_TICKS` between two. */
export function chainTo(reach: Reach, from: Angles, to: Angles): Angles[] {
  const most = Math.max(0, ...reach.joints.map((joint, i) => Math.abs((to[i]! - from[i]!) * joint.ticksPerDeg)));
  const n = Math.max(1, Math.ceil(most / CHAIN_TICKS - 1e-9));
  return Array.from({ length: n }, (_, k) => from.map((v, i) => v + ((to[i]! - v) * (k + 1)) / n));
}

/** Poses from `from` to `to`, no joint more than `POSE_STEP_DEG` between two. */
function stepsTo(from: Angles, to: Angles): Angles[] {
  const most = Math.max(0, ...to.map((v, i) => Math.abs(v - from[i]!)));
  const n = Math.max(1, Math.ceil(most / POSE_STEP_DEG - 1e-9));
  return Array.from({ length: n }, (_, k) => from.map((v, i) => v + ((to[i]! - v) * (k + 1)) / n));
}

/**
 * A straight line for the point from where it is to `target`, each pose
 * found from the one before. Where the axis must point at a place it does not
 * point at now, it is turned there first, the point standing still.
 */
function line(reach: Reach, q0: Angles, target: Vec3, aim: Aim, free: readonly number[]): { poses: Angles[]; lost: { alongM: number; at: Vec3 } | null } {
  const poses: Angles[] = [];
  let q = q0;
  const start = pointAt(reach, q0);
  if (aim.lookAt && angleBetween(start.axis, sub(aim.lookAt, start.at)) > NEAR_DEG) {
    const turned = solve(reach, q, { at: start.at, lookAt: aim.lookAt }, free);
    if (turned.offM > NEAR_M || turned.offDeg > NEAR_DEG) {
      return { poses: [], lost: { alongM: 0, at: start.at } };
    }
    poses.push(...stepsTo(q, turned.q));
    q = turned.q;
  }
  const reachTo = (from: Angles, a: Vec3, b: Vec3, depth: number): { poses: Angles[]; stuck: Vec3 | null } => {
    const found = solve(reach, from, { ...aim, at: b }, free, 0);
    const jump = Math.max(0, ...found.q.map((v, i) => Math.abs(v - from[i]!)));
    const missed = found.offM > NEAR_M || found.offDeg > NEAR_DEG;
    if ((missed || jump > POSE_STEP_DEG) && depth < HALVINGS) {
      const middle = lerp(a, b, 0.5);
      const first = reachTo(from, a, middle, depth + 1);
      if (first.stuck) {
        return first;
      }
      const rest = reachTo(first.poses[first.poses.length - 1] ?? from, middle, b, depth + 1);
      return { poses: [...first.poses, ...rest.poses], stuck: rest.stuck };
    }
    return missed ? { poses: [], stuck: a } : { poses: stepsTo(from, found.q), stuck: null };
  };
  const span = length(sub(target, start.at));
  const n = Math.max(1, Math.ceil(span / LINE_STEP_M - 1e-9));
  let last = start.at;
  for (let k = 1; k <= n; k++) {
    const next = lerp(start.at, target, k / n);
    const got = reachTo(q, last, next, 0);
    poses.push(...got.poses);
    q = poses[poses.length - 1] ?? q;
    if (got.stuck) {
      return { poses, lost: { alongM: length(sub(got.stuck, start.at)), at: got.stuck } };
    }
    last = next;
  }
  return { poses, lost: null };
}

/** How far the point moves, at worst over the poses, were every joint `SETTLE_TICKS` from where it is sent. */
function settleOf(reach: Reach, poses: readonly Angles[]): number {
  let worst = 0;
  for (const q of poses) {
    const here = pointAt(reach, q).at;
    let sum = 0;
    reach.joints.forEach((joint, i) => {
      const moved = [...q];
      moved[i] = moved[i]! + SETTLE_TICKS / joint.ticksPerDeg;
      sum += length(sub(pointAt(reach, moved).at, here));
    });
    worst = Math.max(worst, sum);
  }
  return worst;
}

/**
 * The point's way through a chain as the joints will move, straight from pose
 * to pose: where it is at the start, then `CHECKS` places along each step.
 */
export function wayThrough(reach: Reach, q0: Angles, poses: readonly Angles[]): Vec3[] {
  const way = [pointAt(reach, q0).at];
  let before = q0;
  for (const q of poses) {
    for (let s = 1; s <= CHECKS; s++) {
      way.push(pointAt(reach, before.map((v, i) => v + ((q[i]! - v) * s) / CHECKS)).at);
    }
    before = q;
  }
  return way;
}

/** A place's distance from a way: from the nearest of its segments. */
export function offWay(p: Vec3, way: readonly Vec3[]): number {
  if (way.length === 1) {
    return length(sub(p, way[0]!));
  }
  let least = Infinity;
  for (let i = 1; i < way.length; i++) {
    least = Math.min(least, offSegment(p, way[i - 1]!, way[i]!));
  }
  return least;
}

/**
 * Where a place stands against a way's end: how far from it (`offM`), how much of that is along the way's last
 * direction (`pastM`: past the end where positive, short of it where negative), and how much to the side (`sideM`). A
 * way whose points are all one place has no direction at its end: all of it is to the side.
 */
export function againstEnd(p: Vec3, way: readonly Vec3[]): { offM: number; pastM: number; sideM: number } {
  const end = way[way.length - 1]!;
  const off = sub(p, end);
  const offM = length(off);
  for (let i = way.length - 2; i >= 0; i--) {
    const last = sub(end, way[i]!);
    const span = length(last);
    if (span > 1e-6) {
      const pastM = dot(off, last) / span;
      return { offM, pastM, sideM: Math.sqrt(Math.max(0, offM * offM - pastM * pastM)) };
    }
  }
  return { offM, pastM: 0, sideM: offM };
}

/**
 * A place's distance from a way that goes on past its end the way it was going: a point that overshoots the end along
 * the way's last direction is not off the way, and where it ended says how far past it went (`againstEnd`).
 */
export function offWayOn(p: Vec3, way: readonly Vec3[]): number {
  const near = offWay(p, way);
  const end = againstEnd(p, way);
  return end.pastM > 0 ? Math.min(near, end.sideM) : near;
}

/** Works out a plan for a goal from a pose the robot stands in. */
export function plan(reach: Reach, q0: Angles, goal: Goal): Planned {
  const free = reach.joints.map((_, i) => i).filter((i) => !(goal.fixed ?? []).includes(i));
  const start = pointAt(reach, q0);
  const aim: Aim = { ...(goal.lookAt ? { lookAt: goal.lookAt } : {}), ...(goal.look ? { look: goal.look } : {}) };
  let poses: Angles[];
  let lost: Planned['lost'] = null;
  const straight = goal.straight ?? true;
  if (goal.to) {
    poses = chainTo(reach, q0, goal.to);
  } else if (goal.at && straight) {
    ({ poses, lost } = line(reach, q0, goal.at, aim, free));
  } else {
    const found = solve(reach, q0, { ...(goal.at ? { at: goal.at } : {}), ...aim }, free);
    poses = chainTo(reach, q0, found.q);
  }
  if (poses.length === 0) {
    poses = [q0];
  }
  // Checked all the way along, as the joints will move straight from pose to pose.
  const along: { at: Vec3; axis: Vec3 }[] = [];
  let before = q0;
  for (const q of poses) {
    for (let s = 1; s <= CHECKS; s++) {
      along.push(pointAt(reach, before.map((v, i) => v + ((q[i]! - v) * s) / CHECKS)));
    }
    before = q;
  }
  const end = along[along.length - 1]!;
  const wayOffM = goal.at && straight ? Math.max(...along.map((p) => offSegment(p.at, start.at, goal.at!))) : null;
  const endOffM = goal.at ? length(sub(end.at, goal.at)) : null;
  let aimOffDeg: number | null = null;
  if (goal.look) {
    aimOffDeg = Math.max(...along.map((p) => angleBetween(p.axis, goal.look!)));
  } else if (goal.lookAt) {
    const offs = along.map((p) => angleBetween(p.axis, sub(goal.lookAt!, p.at)));
    // Where the axis is turned onto the place first, "all the way" is from where it is on it.
    const on = goal.at ? offs.findIndex((off) => off <= NEAR_DEG) : -1;
    aimOffDeg = goal.at ? Math.max(...offs.slice(on < 0 ? offs.length - 1 : on)) : offs[offs.length - 1]!;
  }
  const reached = lost === null && (endOffM === null || endOffM <= NEAR_M) && (wayOffM === null || wayOffM <= NEAR_M) && (aimOffDeg === null || aimOffDeg <= NEAR_DEG);
  return { poses, wayOffM, endOffM, aimOffDeg, reached, lost, settleM: settleOf(reach, [q0, ...poses]) };
}
