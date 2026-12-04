import { describe, expect, it } from 'vitest';
import lampUrdf from '../../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import so101Follower from '../../../station-viewer/public/devices/so101/so101_robot_follower.urdf?raw';
import { deviceById } from '../robot/identify.ts';
import { unit, type Vec3 } from '../robot/kinematics.ts';
import type { Joint } from '../robot/urdf.ts';
import { parseUrdf } from '../robot/urdf.ts';
import { directionSaid, jointTurnings, linkFrames, placedFacing, robotDirectionSaid, type LinkFrame, type PosedRobot } from './frames.ts';
import { LAMP } from './models.ts';
import { placeOf } from './place.ts';
import { servoNorm } from './servo.ts';

const QUARTER = Math.PI / 2;

/** A joint that does not move, for a description written by hand. */
const fixed = (name: string, parent: string, child: string, xyz: [number, number, number], rpy: [number, number, number]): Joint => ({
  name,
  type: 'fixed',
  parent,
  child,
  origin: { xyz, rpy },
  axis: [1, 0, 0],
  lower: null,
  upper: null,
});

/** A robot described the robotics way: z up, its front along +x, its base at the origin. Placed nowhere in particular it stands at the bench's middle, upright, facing the operator. */
const robot = (key: string, joints: readonly Joint[] | null, more: Partial<PosedRobot> = {}): PosedRobot => ({
  key,
  label: key.toUpperCase(),
  place: placeOf({}),
  device: { motors: [], links: ['a', 'b', 'c'], stand: { at: [0, 0, 0], up: [0, 0, 1], front: [1, 0, 0] } },
  joints,
  pose: [],
  ...more,
});

/** Two joints, each turned: the second a quarter turn about its parent's x, which the first has already turned to point along the description's y. */
const CHAIN = [fixed('j1', 'a', 'b', [0, 0, 0], [0, 0, QUARTER]), fixed('j2', 'b', 'c', [1, 0, 0], [QUARTER, 0, 0])];

const linksOf = (robots: readonly PosedRobot[], key: string): LinkFrame[] => {
  const found = linkFrames(robots).get(key)!;
  expect('links' in found, JSON.stringify(found)).toBe(true);
  return (found as { links: LinkFrame[] }).links;
};
const why = (robots: readonly PosedRobot[], key: string): string => (linkFrames(robots).get(key) as { why: string }).why;
const length = (point: { x: number; y: number; z: number }): number => Math.hypot(point.x, point.y, point.z);
const dot = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => a.x * b.x + a.y * b.y + a.z * b.z;

describe('where a link is on the bench, and which way its axes point', () => {
  it('composes each joint onto its parent link, two turned joints deep', () => {
    // Catches a link's turn composed before its parent's: right one joint deep, and two deep the second link's z was
    // said to point down the description's -y where it points along its +x.
    const links = linksOf([robot('r', CHAIN)], 'r');
    expect(links.map((link) => link.link)).toEqual(['a', 'b', 'c']);
    // The description's x is the robot's front (towards the operator), its y the robot's left (the bench's right), its z up.
    expect(links[0]).toMatchObject({ at: { x: 0, y: 0, z: 0 }, x: { x: 0, y: 0, z: 1 }, y: { x: 1, y: 0, z: 0 }, z: { x: 0, y: 1, z: 0 } });
    // The third link is a metre along the second's x, which the first joint turned to the description's y.
    expect(links[2]).toMatchObject({ at: { x: 1, y: 0, z: 0 }, x: { x: 1, y: 0, z: 0 }, y: { x: 0, y: 1, z: 0 }, z: { x: 0, y: 0, z: 1 } });
    expect(links[2]!.said).toBe('x points right, y points up, z points towards the operator');
  });

  it("stands a real arm's base upright on the bench, every axis a unit long and square to the others", () => {
    // Catches a stand that is not undone: the SO-101's description has its z up, and its base's z was said to point
    // towards the operator, as it does before the robot is stood on its base.
    const device = deviceById('so101-follower')!;
    const arm: PosedRobot = { key: 'bus:5A00000001|/dev/ttyUSB0', label: 'SO-101', place: placeOf({ at: { x: 0.4, y: 0, z: -0.35 } }), device, joints: parseUrdf(so101Follower).joints, pose: device.motors.map(() => 0.5) };
    const links = linksOf([arm], arm.key);
    expect(links.map((link) => link.link)).toEqual(device.links);
    const base = links[0]!;
    expect(base.z).toEqual({ x: 0, y: 1, z: 0 });
    expect(base.said).toContain('z points up');
    for (const link of links) {
      for (const axis of [link.x, link.y, link.z]) {
        expect(length(axis)).toBeCloseTo(1, 3);
      }
      expect(dot(link.x, link.y)).toBeCloseTo(0, 3);
      expect(dot(link.y, link.z)).toBeCloseTo(0, 3);
      // Right-handed: z is x × y.
      expect(link.x.y * link.y.z - link.x.z * link.y.y).toBeCloseTo(link.z.x, 3);
    }
    // The robot is placed by the underside of its base, which its description has three centimetres over its origin: the base link's frame is that far under the floor.
    expect(base.at.y).toBeCloseTo(-device.stand.at[2], 3);
    // The shoulder turns about the upright: its origin is over the place the robot stands at.
    const shoulder = links.find((link) => link.link === 'shoulder')!;
    expect(shoulder.at.x).toBeCloseTo(0.4, 3);
    expect(shoulder.at.z).toBeCloseTo(-0.35, 3);
  });

  it('moves a link with the servo that drives its joint, and leaves the links before it where they were', () => {
    // Catches frames said at a pose of their own (every joint at its middle): a camera aimed along a link was aimed
    // where the link is not.
    const device = deviceById('so101-follower')!;
    const at = (pose: number[]): LinkFrame[] =>
      linksOf([{ key: 'bus:a', label: 'Arm', place: placeOf({}), device, joints: parseUrdf(so101Follower).joints, pose }], 'bus:a');
    const middle = at(device.motors.map(() => 0.5));
    const turned = at(device.motors.map((_, servo) => (servo === 0 ? 1 : 0.5)));
    const link = (links: LinkFrame[], name: string): LinkFrame => links.find((one) => one.link === name)!;
    expect(link(turned, 'base')).toEqual(link(middle, 'base'));
    expect(link(turned, 'gripper').at).not.toEqual(link(middle, 'gripper').at);
    // The first joint turns the arm about the upright: the gripper keeps its height.
    expect(link(turned, 'gripper').at.y).toBeCloseTo(link(middle, 'gripper').at.y, 3);
  });

  it('turns with the robot: one on a wall has its base pointing out of the wall', () => {
    // Catches frames said in the robot's own frame: a robot on a wall was told as if it stood on the floor.
    const onWall = robot('r', CHAIN, { place: placeOf({ at: { x: 0, y: 1, z: -0.5 }, up: { x: 0, y: 0, z: 1 } }) });
    const [base] = linksOf([onWall], 'r');
    expect(base).toMatchObject({ at: { x: 0, y: 1, z: -0.5 }, z: { x: 0, y: 0, z: 1 } });
    expect(base!.said).toContain('z points towards the operator');
  });

  it('follows what a robot is on: another robot, or one of its links', () => {
    // Catches a robot on a link told as if it stood on the bench: the place is in the link's frame, which the arm carries.
    const carrier = robot('carrier', CHAIN, { place: placeOf({ at: { x: 0.5, y: 0, z: 0 } }) });
    const rider = robot('rider', [], { place: placeOf({ on: 'bus:carrier', link: 'c', at: { x: 0, y: 0, z: 0.1 } }), device: { motors: [], links: ['a'], stand: { at: [0, 0, 0], up: [0, 0, 1], front: [1, 0, 0] } }, joints: [fixed('only', 'a', 'tip', [0, 0, 0], [0, 0, 0])] });
    const robots = [{ ...carrier, key: 'bus:carrier' }, rider];
    const [base] = linksOf(robots, 'rider');
    // Link c is at x 1.5 on the bench, its z towards the operator: a tenth of a metre along it.
    expect(base!.at).toEqual({ x: 1.5, y: 0, z: 0.1 });
    // On the carrier's own frame, with no link, it is where the carrier stands.
    const onRobot = [{ ...carrier, key: 'bus:carrier' }, { ...rider, place: placeOf({ on: 'bus:carrier' }) }];
    expect(linksOf(onRobot, 'rider')[0]!.at).toEqual({ x: 0.5, y: 0, z: 0 });
  });

  it('says why where it cannot say where a robot is', () => {
    // Catches a robot with no frames and no word of why: an agent could not tell one still being read from one that is nowhere.
    expect(why([robot('r', CHAIN, { device: null })], 'r')).toBe('the console has no description of R');
    expect(why([robot('r', null)], 'r')).toBe("the console has not read R's description yet");
    expect(why([robot('r', CHAIN, { place: placeOf({ on: 'bus:gone' }) })], 'r')).toBe('R is said to be on bus:gone, which is not a robot on the bench');
    const carrier = { ...robot('c', CHAIN), key: 'bus:c' };
    expect(why([carrier, robot('r', CHAIN, { place: placeOf({ on: 'bus:c', link: 'wrist' }) })], 'r')).toBe('R is said to be on C\'s link "wrist", which its description does not have');
    expect(why([{ ...carrier, joints: null }, robot('r', CHAIN, { place: placeOf({ on: 'bus:c' }) })], 'r')).toBe("R is on C, and the console has not read C's description yet");
    // A ring of robots each on the next rests nowhere, whichever of them is asked.
    const ring = [
      { ...robot('a', CHAIN, { place: placeOf({ on: 'bus:b' }) }), key: 'bus:a' },
      { ...robot('b', CHAIN, { place: placeOf({ on: 'bus:a' }) }), key: 'bus:b' },
    ];
    expect(why(ring, 'bus:a')).toBe('A is on B, and B is on A, which comes back round to it and never rests on the bench');
    expect(why(ring, 'bus:b')).toBe('B is on A, and A is on B, which comes back round to it and never rests on the bench');
  });
});

describe('a direction in the bench\'s words', () => {
  it('says the way it mostly points, and what else it leans to', () => {
    // Catches a direction a little off an axis said as its numbers alone, which is what an agent could not read.
    expect(directionSaid([0, 1, 0])).toBe('up');
    expect(directionSaid([-1, 0, 0])).toBe('left');
    expect(directionSaid([0, 0, -1])).toBe('away from the operator');
    // Under six degrees off is not said.
    expect(directionSaid([0.05, 0.998, 0.03])).toBe('up');
    expect(directionSaid([0, 0.94, 0.342])).toBe('up and a little towards the operator');
    expect(directionSaid([0.707, 0, -0.707])).toBe('right and away from the operator');
    expect(directionSaid([0.3, -0.9, -0.316])).toBe('down, a little away from the operator and a little right');
  });
});

/** The Lamp's servos at its home, and the range each is calibrated over, from the base outwards: base 0°, shoulder 90°, elbow, wrist and head 0°, standing straight up. */
const LAMP_HOME = [2048, 3071, 2048, 2047, 2048];
const LAMP_RANGES = [
  [1024, 3071],
  [2446, 3242],
  [1138, 2503],
  [1706, 3185],
  [1138, 2957],
] as const;

/** The Lamp at its home, placed nowhere in particular: at the bench's middle facing the operator, so its own frame is the bench's (its left is the bench's x). */
const lampAtHome = (): PosedRobot => ({
  key: 'bus:5A00000001|/dev/ttyACM0',
  label: 'Lamp',
  place: placeOf({}),
  device: LAMP,
  joints: parseUrdf(lampUrdf).joints,
  pose: LAMP_HOME.map((ticks, servo) => servoNorm(ticks, { min: LAMP_RANGES[servo]![0], max: LAMP_RANGES[servo]![1], calibrated: true })),
});

/** The SO-101 follower with every servo at the middle of its range, as the bench draws one it has no reading of. */
const so101AtMiddle = (): PosedRobot => {
  const device = deviceById('so101-follower')!;
  return { key: 'bus:5A00000002|/dev/ttyACM1', label: 'SO-101', place: placeOf({}), device, joints: parseUrdf(so101Follower).joints, pose: device.motors.map(() => 0.5) };
};

const turningsOf = (posed: PosedRobot): string[] => {
  const found = jointTurnings([posed]).get(posed.key)!;
  expect('joints' in found, JSON.stringify(found)).toBe(true);
  return (found as { joints: { said?: string; why?: string }[] }).joints.map((joint) => joint.said ?? `why: ${joint.why}`);
};

const vecOf = (point: { x: number; y: number; z: number }): Vec3 => [point.x, point.y, point.z];

/**
 * What a few more ticks of one servo do, found apart from the words: the
 * robot drawn with that servo a little before where it is and a little
 * after, and which way each link went between the two and how its axes
 * turned, in the bench's frame (the robot's own, where it is placed nowhere
 * in particular). Taken from either side, the bend of a link's path does not
 * lean the way it went, as a step from where it is alone would.
 */
function nudged(posed: PosedRobot, servo: number): Map<string, { went: Vec3; up: Vec3; before: LinkFrame; after: LinkFrame }> {
  const at = (step: number): LinkFrame[] => linksOf([{ ...posed, pose: posed.pose.map((along, index) => (index === servo ? along + step : along)) }], posed.key);
  const now = at(0);
  const before = at(-0.01);
  const after = at(0.01);
  // The side of a link that faces up now, as the link's own: carried with it either way, and which way it went between.
  const carried = (frame: LinkFrame, side: readonly [number, number, number]): Vec3 => [0, 1, 2].map((part) => side[0] * vecOf(frame.x)[part]! + side[1] * vecOf(frame.y)[part]! + side[2] * vecOf(frame.z)[part]!) as unknown as Vec3;
  return new Map(
    now.map((link, index) => {
      const side = [link.x.y, link.y.y, link.z.y] as const;
      const [from, to] = [carried(before[index]!, side), carried(after[index]!, side)];
      return [
        link.link,
        {
          went: unit([after[index]!.at.x - before[index]!.at.x, after[index]!.at.y - before[index]!.at.y, after[index]!.at.z - before[index]!.at.z]),
          up: unit([to[0] - from[0], to[1] - from[1], to[2] - from[2]]),
          before: before[index]!,
          after: after[index]!,
        },
      ];
    }),
  );
}

/** Which way a horizontal axis of a link turned, seen from above: positive is counterclockwise, toward the robot's left. */
const turnedFromAbove = (from: Vec3, to: Vec3): number => from[2] * to[0] - from[0] * to[2];

describe('which way more ticks move each joint, in the robot\'s own words', () => {
  it('says the Lamp at its home as a few more ticks of each servo move it', () => {
    // Catches "more ticks turn it toward its upper limit", which said nothing of the bench: an agent sent the Lamp's
    // shoulder the wrong way, having taken the upper limit for forward.
    const lamp = lampAtHome();
    expect(turningsOf(lamp)).toEqual([
      "turn the turntable and all it carries to the robot's left (counterclockwise seen from above)",
      'tip the head back',
      'tip the head back',
      'tip the head back',
      "turn the head to the robot's left (counterclockwise seen from above)",
    ]);
    // A summary's fewer words: its list says once that left and right are the robot's, and a turn about the upright is clockwise or not.
    expect((jointTurnings([lamp]).get(lamp.key) as { joints: { brief: string }[] }).joints.map((joint) => joint.brief)).toEqual([
      'turn it counterclockwise',
      'tip the head back',
      'tip the head back',
      'tip the head back',
      'turn it counterclockwise',
    ]);
    // The truth, apart from the words: the shoulder, the elbow and the wrist each send the head away from the operator, which the Lamp faces.
    for (const servo of [1, 2, 3]) {
      const head = nudged(lamp, servo).get('head')!;
      expect(robotDirectionSaid(head.went), `servo ${servo}`).toBe('back');
    }
    // The base and the head turn about the upright: a level axis of the link each moves turns counterclockwise seen from above.
    for (const [servo, link] of [[0, 'turntable'], [4, 'head']] as const) {
      const moved = nudged(lamp, servo).get(link)!;
      const level = (['x', 'y', 'z'] as const).find((axis) => Math.abs(moved.before[axis].y) < 0.1)!;
      expect(turnedFromAbove(vecOf(moved.before[level]), vecOf(moved.after[level])), `servo ${servo}`).toBeGreaterThan(0);
    }
  });

  it('says the SO-101 at the middle of its ranges, the gripper turned about itself where what it carries ends on its axis', () => {
    const arm = so101AtMiddle();
    expect(turningsOf(arm)).toEqual([
      "turn the shoulder and all it carries to the robot's right (clockwise seen from above)",
      'tip the gripperframe down and a little back',
      'tip the gripperframe down',
      'tip the gripperframe down',
      "turn the gripper and all it carries about the joint's axis, the side of it that faces up going to the robot's right",
      "turn the moving_jaw_so101_v1 about the joint's axis, the side of it that faces up going forward",
    ]);
    expect((jointTurnings([arm]).get(arm.key) as { joints: { brief: string }[] }).joints.map((joint) => joint.brief)).toEqual([
      'turn it clockwise',
      'tip the gripperframe down',
      'tip the gripperframe down',
      'tip the gripperframe down',
      'roll its top right',
      'roll its top forward',
    ]);
    for (const servo of [1, 2, 3]) {
      const end = nudged(arm, servo).get('gripperframe')!;
      expect(robotDirectionSaid(end.went), `servo ${servo}`).toBe(turningsOf(arm)[servo]!.replace('tip the gripperframe ', ''));
    }
    const pan = nudged(arm, 0).get('shoulder')!;
    const level = (['x', 'y', 'z'] as const).find((axis) => Math.abs(pan.before[axis].y) < 0.1)!;
    expect(turnedFromAbove(vecOf(pan.before[level]), vecOf(pan.after[level]))).toBeLessThan(0);
    // The side of the gripper that faces up goes to the robot's right as it rolls, and the jaw's goes forward.
    expect(robotDirectionSaid(nudged(arm, 4).get('gripper')!.up)).toBe("to the robot's right");
    expect(robotDirectionSaid(nudged(arm, 5).get('moving_jaw_so101_v1')!.up)).toBe('forward');
  });

  it('says them in the robot\'s own directions wherever it stands, and the other way for a servo mirrored to its joint', () => {
    // Catches the bench's directions said for the robot's: a Lamp turned to face away from the operator tips its head back all the same.
    const lamp = lampAtHome();
    const turned = { ...lamp, place: placeOf({ at: { x: 0.3, y: 0, z: -0.2 }, front: { x: 0, y: 0, z: -1 } }) };
    expect(turningsOf(turned)).toEqual(turningsOf(lamp));
    // A servo mirrored to its joint lays its range over the joint's the other way (`jointValue`): the shoulder mirrored at a fifth of its servo's range
    // stands where it does plain at three tenths of it, and there more ticks tip the head the other way.
    const shoulderAt = (posed: PosedRobot, along: number): PosedRobot => ({ ...posed, pose: posed.pose.map((at, servo) => (servo === 1 ? along : at)) });
    const plain = shoulderAt(lamp, 0.3);
    const mirrored = shoulderAt({ ...lamp, device: { ...LAMP, motors: LAMP.motors.map((drives, servo) => (servo === 1 ? [{ ...drives[0]!, mirror: true }] : drives)) } }, 0.2);
    const head = (posed: PosedRobot): LinkFrame => linksOf([posed], posed.key).find((link) => link.link === 'head')!;
    expect(head(mirrored).at.y).toBeCloseTo(head(plain).at.y, 3);
    expect(head(mirrored).at.z).toBeCloseTo(head(plain).at.z, 3);
    expect([turningsOf(plain)[1], turningsOf(mirrored)[1]]).toEqual(['tip the head back and up', 'tip the head forward and down']);
  });

  it('says why where it cannot say where a robot is, and for a servo that drives no joint that moves', () => {
    expect(jointTurnings([robot('r', CHAIN, { device: null })]).get('r')).toEqual({ why: 'the console has no description of R' });
    expect(jointTurnings([robot('r', null)]).get('r')).toEqual({ why: "the console has not read R's description yet" });
    const drivesFixed = robot('r', CHAIN, { device: { motors: [[{ name: 'j1' }], []], links: ['a', 'b', 'c'], stand: { at: [0, 0, 0], up: [0, 0, 1], front: [1, 0, 0] } } });
    expect(jointTurnings([drivesFixed]).get('r')).toEqual({ joints: [{ why: 'the description has no joint "j1" that moves' }, { why: 'its servo drives no joint of the description' }] });
  });
});

describe('a direction in the robot\'s own words', () => {
  it('says left, up and forward as the robot has them', () => {
    expect(robotDirectionSaid([1, 0, 0])).toBe("to the robot's left");
    expect(robotDirectionSaid([0, 0, -1])).toBe('back');
    expect(robotDirectionSaid([0, -0.94, 0.342])).toBe('down and a little forward');
  });
});

describe('which way a placed camera looks', () => {
  it('says a camera on a link the way the link carries it, on the bench and in the robot\'s own words', () => {
    // Catches a camera on a robot told only in its link's axes: an agent could not say whether it looked at the bench or at the ceiling.
    const lamp = { ...lampAtHome(), place: placeOf({ front: { x: 1, y: 0, z: 0 } }) };
    const facing = placedFacing([lamp]);
    const head = linksOf([lamp], lamp.key).find((link) => link.link === 'head')!;
    // At home the head's +x points up, along the Lamp; its +z points to the Lamp's back, which, the Lamp facing the bench's right, is the bench's left.
    expect(facing(placeOf({ on: lamp.key, link: 'head', front: { x: 1, y: 0, z: 0 } }))).toMatchObject({ bench: head.x, said: 'up', robot: { said: 'up' } });
    const onHead = facing(placeOf({ on: lamp.key, link: 'head', front: { x: 0, y: 0, z: 1 } }));
    expect(onHead).toEqual({ bench: head.z, said: 'left', robot: { key: lamp.key, label: 'Lamp', said: 'back' } });
    // On the robot's own frame, its front is the robot's own: the Lamp faces the bench's right here.
    expect(facing(placeOf({ on: lamp.key }))).toMatchObject({ said: 'right', robot: { said: 'forward' } });
    // On the bench, the bench's words alone.
    expect(facing(placeOf({ front: { x: 0, y: -0.5, z: 0.866 } }))).toEqual({ bench: { x: 0, y: -0.5, z: 0.866 }, said: 'towards the operator and down', robot: null });
  });

  it('says why where the robot a camera is on stands nowhere the console can say', () => {
    const facing = placedFacing([robot('r', null, { key: 'bus:r' })]);
    expect(facing(placeOf({ on: 'bus:r' }))).toEqual({ why: "the console has not read R's description yet" });
    expect(facing(placeOf({ on: 'bus:gone' }))).toEqual({ why: 'it is said to be on bus:gone, which is not a robot on the bench' });
    const drawn = placedFacing([lampAtHome()]);
    expect(drawn(placeOf({ on: lampAtHome().key, link: 'tail' }))).toEqual({ why: 'it is said to be on Lamp\'s link "tail", which its description does not have' });
  });
});
