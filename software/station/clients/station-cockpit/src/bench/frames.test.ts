import { describe, expect, it } from 'vitest';
import so101Follower from '../../../station-viewer/public/devices/so101/so101_robot_follower.urdf?raw';
import { deviceById } from '../robot/identify.ts';
import type { Joint } from '../robot/urdf.ts';
import { parseUrdf } from '../robot/urdf.ts';
import { directionSaid, linkFrames, type LinkFrame, type PosedRobot } from './frames.ts';
import { placeOf } from './place.ts';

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
