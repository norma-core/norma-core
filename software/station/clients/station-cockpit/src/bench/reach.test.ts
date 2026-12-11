import { describe, expect, it } from 'vitest';
import lampUrdf from '../../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import { send, unit, type Vec3 } from '../robot/kinematics.ts';
import { driveOf } from '../robot/pose.ts';
import { parseUrdf } from '../robot/urdf.ts';
import { angleEnds } from './degrees.ts';
import { linkFrames, linksAtPose, type PosedRobot } from './frames.ts';
import { LAMP } from './models.ts';
import { placeOf } from './place.ts';
import { againstEnd, angleBetween, chainTo, LINE_STEP_M, offSegment, offWay, offWayOn, plan, pointAt, POSE_STEP_DEG, type Angles, type Reach } from './reach.ts';
import { servoNorm } from './servo.ts';

/** The Lamp's servos' calibrated ranges, and where they stand at its home, as the frames' tests have them. */
const RANGES = [
  [1024, 3071],
  [2446, 3242],
  [1138, 2503],
  [1706, 3185],
  [1138, 2957],
] as const;
const HOME = [2048, 3071, 2048, 2047, 2048];
const MARGIN_TICKS = 8;

const JOINTS = parseUrdf(lampUrdf).joints;

/** The Lamp drawn with its servos at these ticks, placed nowhere in particular: at the bench's middle, facing the operator. */
const lampAt = (ticks: readonly number[]): PosedRobot => ({
  key: 'bus:5A00000001|/dev/ttyACM0',
  label: 'Lamp',
  place: placeOf({}),
  device: LAMP,
  joints: JOINTS,
  pose: ticks.map((t, servo) => servoNorm(t, { min: RANGES[servo]![0], max: RANGES[servo]![1], calibrated: true })),
});

/** The Lamp as a plan works it, standing at these ticks, as `agent/plan.ts` makes it; and its joints' angles there. */
function reachAt(ticks: readonly number[]): { reach: Reach; q: Angles } {
  const drawn = lampAt(ticks);
  const links = linksAtPose([drawn], drawn.key);
  if ('why' in links) {
    throw new Error(links.why);
  }
  const q: Angles = [];
  const joints = LAMP.motors.map((drives, servo) => {
    const drive = driveOf(
      JOINTS.find((joint) => joint.name === drives[0]!.name),
      drives[0]!,
    )!;
    const { bottom, top } = angleEnds(drive);
    const [min, max] = RANGES[servo]!;
    const atTicks = (t: number): number => bottom + ((t - min) / (max - min)) * (top - bottom);
    const ends = [atTicks(min + MARGIN_TICKS), atTicks(max - MARGIN_TICKS)];
    q.push(atTicks(ticks[servo]!));
    return { name: drives[0]!.name, servo, bottomDeg: bottom, topDeg: top, lowDeg: Math.min(...ends), highDeg: Math.max(...ends), ticksPerDeg: (max - min) / Math.abs(top - bottom) };
  });
  return { reach: { joints, pose: drawn.pose, links, point: LAMP.point! }, q };
}

/** A pose a little out of home, its joints off their limits: where a plan has room to go either way. */
const OUT = [2048, 2900, 1900, 2300, 2048];

const vec = (p: { x: number; y: number; z: number }): Vec3 => [p.x, p.y, p.z];
const plus = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const times = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];

/** Every pose of a plan inside where each joint may go. */
function insideLimits(reach: Reach, poses: readonly Angles[]): void {
  for (const q of poses) {
    reach.joints.forEach((joint, i) => {
      expect(q[i]!, `${joint.name} in ${JSON.stringify(q)}`).toBeGreaterThanOrEqual(joint.lowDeg - 1e-9);
      expect(q[i]!, `${joint.name} in ${JSON.stringify(q)}`).toBeLessThanOrEqual(joint.highDeg + 1e-9);
    });
  }
}

/** The point's worst distance from the segment, checked as the joints move straight between each two poses. */
function worstOff(reach: Reach, q0: Angles, poses: readonly Angles[], a: Vec3, b: Vec3): number {
  let worst = 0;
  let before = q0;
  for (const q of poses) {
    for (let k = 1; k <= 12; k += 1) {
      const between = before.map((v, i) => v + ((q[i]! - v) * k) / 12);
      worst = Math.max(worst, offSegment(pointAt(reach, between).at, a, b));
    }
    before = q;
  }
  return worst;
}

describe('where a robot\'s point is', () => {
  it('is its link\'s origin, its axis the link\'s own turned onto the bench, as bench.describe has them', () => {
    // Catches a point worked by other frames than the ones the bench is drawn by: a plan and a read would disagree.
    for (const ticks of [HOME, OUT]) {
      const { reach, q } = reachAt(ticks);
      const head = (linkFrames([lampAt(ticks)]).get('bus:5A00000001|/dev/ttyACM0') as { links: { link: string; at: { x: number; y: number; z: number }; z: { x: number; y: number; z: number } }[] }).links.find((link) => link.link === 'head')!;
      const point = pointAt(reach, q);
      point.at.forEach((v, i) => expect(v).toBeCloseTo(vec(head.at)[i]!, 4));
      // The light is along the head's -z; bench.describe says its axes to four places.
      expect(angleBetween(point.axis, times(vec(head.z), -1))).toBeLessThan(0.01);
    }
  });

  it('is found from the link frames once stood, at any pose', () => {
    const { reach, q } = reachAt(OUT);
    const frame = reach.links(reach.pose).get('head')!;
    const turned = unit(send(frame.rotation, [0, 0, -1]));
    expect(angleBetween(turned, pointAt(reach, q).axis)).toBeLessThan(1e-6);
  });
});

describe('a plan', () => {
  it('follows a straight line in steps of at most 5 mm, its light kept, within 2 mm of the line all the way', () => {
    // Catches a line planned as one solve at its end: the joints going straight there swing the head off the line.
    const { reach, q } = reachAt(OUT);
    const start = pointAt(reach, q);
    const target = plus(start.at, [0, -0.025, 0]);
    const planned = plan(reach, q, { at: target, look: start.axis, straight: true });
    expect(planned.reached, JSON.stringify(planned)).toBe(true);
    expect(planned.lost).toBeNull();
    expect(planned.wayOffM!).toBeLessThan(0.002);
    expect(planned.aimOffDeg!).toBeLessThan(1);
    expect(worstOff(reach, q, planned.poses, start.at, target)).toBeLessThan(0.002);
    // No two poses further apart than a step along the line, and no joint more than 2 degrees.
    let before = q;
    for (const pose of planned.poses) {
      const moved = Math.hypot(...pointAt(reach, pose).at.map((v, i) => v - pointAt(reach, before).at[i]!));
      expect(moved).toBeLessThanOrEqual(LINE_STEP_M + 1e-4);
      pose.forEach((v, i) => expect(Math.abs(v - before[i]!)).toBeLessThanOrEqual(POSE_STEP_DEG + 1e-9));
      before = pose;
    }
    insideLimits(reach, planned.poses);
    const end = pointAt(reach, planned.poses[planned.poses.length - 1]!);
    expect(Math.hypot(...end.at.map((v, i) => v - target[i]!))).toBeLessThan(0.002);
  });

  it('turns the light onto a place, ending within a degree of it, and inside every joint\'s limits', () => {
    const { reach, q } = reachAt(OUT);
    const start = pointAt(reach, q);
    // A place on the bench a little to one side of where the light falls now.
    const place = plus(start.at, plus(times(start.axis, 0.3), [0.05, 0, 0]));
    const planned = plan(reach, q, { lookAt: place });
    expect(planned.reached, JSON.stringify(planned)).toBe(true);
    const end = pointAt(reach, planned.poses[planned.poses.length - 1]!);
    expect(angleBetween(end.axis, minus(place, end.at))).toBeLessThan(1);
    insideLimits(reach, planned.poses);
  });

  it('keeps the joints it is told to keep', () => {
    const { reach, q } = reachAt(OUT);
    const start = pointAt(reach, q);
    const place = plus(start.at, plus(times(start.axis, 0.3), [0.05, 0, 0]));
    const planned = plan(reach, q, { lookAt: place, fixed: [1, 2, 3, 4] });
    for (const pose of planned.poses) {
      [1, 2, 3, 4].forEach((i) => expect(pose[i]).toBe(q[i]));
    }
    expect(planned.poses.some((pose) => Math.abs(pose[0]! - q[0]!) > 0.5)).toBe(true);
  });

  it('says how far along a line it can go where a joint meets its limit, and stays inside it', () => {
    // Up and out past where the arm reaches: the line runs out, and the plan says where.
    const { reach, q } = reachAt(OUT);
    const start = pointAt(reach, q);
    const planned = plan(reach, q, { at: plus(start.at, [0, 0.5, 0]), straight: true });
    expect(planned.reached).toBe(false);
    expect(planned.lost).not.toBeNull();
    expect(planned.lost!.alongM).toBeLessThan(0.5);
    insideLimits(reach, planned.poses);
  });

  it('goes to a pose with the joints going straight, none more than 56 ticks between two poses', () => {
    const { reach, q } = reachAt(OUT);
    const to = q.map((v, i) => (i === 1 ? v - 10 : v));
    const chain = chainTo(reach, q, to);
    let before = q;
    for (const pose of chain) {
      reach.joints.forEach((joint, i) => expect(Math.abs((pose[i]! - before[i]!) * joint.ticksPerDeg)).toBeLessThanOrEqual(56 + 1e-6));
      before = pose;
    }
    chain[chain.length - 1]!.forEach((v, i) => expect(v).toBeCloseTo(to[i]!, 9));
    expect(plan(reach, q, { to }).poses).toEqual(chain);
  });

  it('says how far the servos\' settling moves the point', () => {
    const { reach, q } = reachAt(OUT);
    const planned = plan(reach, q, { to: q.map((v, i) => (i === 2 ? v + 3 : v)) });
    // Four ticks on every joint, at some 0.3 m of reach, is a few millimetres.
    expect(planned.settleM).toBeGreaterThan(0.0005);
    expect(planned.settleM).toBeLessThan(0.02);
  });
});

describe('a move against its plan\'s way', () => {
  // A way along x, 2 cm long.
  const way: Vec3[] = [
    [0, 0, 0],
    [0.01, 0, 0],
    [0.02, 0, 0],
  ];

  it('is not off the way where it went on past the end along it, and says that as where it ended', () => {
    // Catches an overshoot along a line read as going off it: the real Lamp ended 3.3 mm past a line's end, 0.2 mm to its side, and an agent scored the line failed.
    const past: Vec3 = [0.0233, 0.0002, 0];
    expect(offWay(past, way)).toBeGreaterThan(0.003);
    expect(offWayOn(past, way)).toBeCloseTo(0.0002, 9);
    const end = againstEnd(past, way);
    expect(end.pastM).toBeCloseTo(0.0033, 9);
    expect(end.sideM).toBeCloseTo(0.0002, 9);
    expect(end.offM).toBeCloseTo(Math.hypot(0.0033, 0.0002), 9);
  });

  it('says a move that stopped short as short of the end, and a way of one place as all to the side', () => {
    const short = againstEnd([0.018, 0.0001, 0], way);
    expect(short.pastM).toBeCloseTo(-0.002, 9);
    expect(short.sideM).toBeCloseTo(0.0001, 9);
    expect(offWayOn([0.018, 0.0001, 0], way)).toBeCloseTo(0.0001, 9);
    expect(againstEnd([0.001, 0, 0], [[0, 0, 0]])).toEqual({ offM: 0.001, pastM: 0, sideM: 0.001 });
  });
});
