import { describe, expect, it } from 'vitest';
import { frameTurn, send, turnAngle, type Quat, type Vec3 } from '../robot/kinematics.ts';
import { GLIDE_MS, glideAt, glideMs, samePose, type Pose } from './glide.ts';

const UPRIGHT: Quat = frameTurn([0, 1, 0], [0, 0, 1]);
const close = (a: readonly number[], b: readonly number[]): void => a.forEach((value, index) => expect(value).toBeCloseTo(b[index]!, 6));
const pose = (at: Vec3, up: Vec3 = [0, 1, 0], front: Vec3 = [0, 0, 1]): Pose => ({ at, turn: frameTurn(up, front) });

describe('a robot gliding to a new place', () => {
  // The lamp hung from the ceiling: a metre up and turned over.
  const floor = pose([0, 0, -0.3]);
  const ceiling = pose([0, 0.85, -0.3], [0, -1, 0], [0, 0, 1]);

  it('starts where it stood and ends exactly where it was said to be', () => {
    expect(glideAt(floor, ceiling, 0)).toEqual(floor);
    expect(glideAt(floor, ceiling, 1)).toBe(ceiling);
    // Past its end, and before its start, it is at the end and at the start: nothing overshoots.
    expect(glideAt(floor, ceiling, 1.5)).toBe(ceiling);
    close(glideAt(floor, ceiling, -0.2).at, floor.at);
  });

  it('eases out of where it was and into where it goes, quickest half way', () => {
    const height = (along: number): number => glideAt(floor, ceiling, along).at[1];
    const first = height(0.1) - height(0);
    const middle = height(0.55) - height(0.45);
    const last = height(1) - height(0.9);
    expect(middle).toBeGreaterThan(first * 2);
    expect(middle).toBeGreaterThan(last * 2);
    let previous = height(0);
    for (let along = 0.05; along <= 1; along += 0.05) {
      expect(height(along)).toBeGreaterThanOrEqual(previous);
      previous = height(along);
    }
  });

  it('turns about one axis, by the share of the way it has come', () => {
    const half = glideAt(floor, ceiling, 0.5).turn;
    expect(turnAngle(floor.turn, half)).toBeCloseTo(Math.PI / 2, 5);
    expect(turnAngle(half, ceiling.turn)).toBeCloseTo(Math.PI / 2, 5);
    // Half way over, its top points sideways: neither up nor down.
    expect(send(half, [0, 1, 0])[1]).toBeCloseTo(0, 5);
  });

  it('turns the short way round', () => {
    // A leader turned to face its follower: from facing +z to facing -z by way of a quarter turn, not three.
    const facing = pose([-0.4, 0, -0.3]);
    const turned = pose([-0.4, 0, 0.3], [0, 1, 0], [0.05, 0, -1]);
    const steps = Array.from({ length: 11 }, (_, index) => glideAt(facing, turned, index / 10).turn);
    let total = 0;
    for (let index = 1; index < steps.length; index += 1) {
      total += turnAngle(steps[index - 1]!, steps[index]!);
    }
    expect(total).toBeLessThan(turnAngle(facing.turn, turned.turn) + 1e-6);
    // The same turn written with its sign flipped is the same turn: no glide the long way round.
    const flipped: Pose = { at: facing.at, turn: [-UPRIGHT[0], -UPRIGHT[1], -UPRIGHT[2], -UPRIGHT[3]] };
    expect(samePose(pose(facing.at), flipped)).toBe(true);
  });

  it('takes longer the further it goes and turns, within a span the eye follows', () => {
    const still = glideMs(floor, floor);
    const step = glideMs(floor, pose([0.1, 0, -0.3]));
    const across = glideMs(floor, pose([1, 0, -0.3]));
    expect(still).toBe(GLIDE_MS.least);
    expect(step).toBeGreaterThan(still);
    expect(across).toBeGreaterThan(step);
    expect(glideMs(floor, ceiling)).toBeGreaterThan(across - GLIDE_MS.perMetre * 0.2);
    expect(glideMs(floor, pose([10, 0, 10], [0, -1, 0]))).toBe(GLIDE_MS.most);
  });

  it('does not glide to where it already is', () => {
    expect(samePose(floor, pose([0, 0.00001, -0.3]))).toBe(true);
    expect(samePose(floor, pose([0, 0.01, -0.3]))).toBe(false);
    expect(samePose(floor, pose([0, 0, -0.3], [0, 1, 0], [0.1, 0, 1]))).toBe(false);
  });
});
