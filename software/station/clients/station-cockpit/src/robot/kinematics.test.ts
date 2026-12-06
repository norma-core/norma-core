import { describe, expect, it } from 'vitest';
import { NO_ROTATION, aboutAxis, across, after, frameTurn, fromRollPitchYaw, send, slerp, turnAngle, turnBetween, unit, type Quat, type Vec3 } from './kinematics.ts';

// Rounded, with negative zero made into zero, so that results compare as numbers.
const near = (vector: readonly number[]): number[] => vector.map((value) => Number(value.toFixed(6)) || 0);

describe('rotations', () => {
  it('turns a vector about an axis by the angle given', () => {
    expect(near(send(aboutAxis([0, 0, 1], Math.PI / 2), [1, 0, 0]))).toEqual([0, 1, 0]);
    // The axis is normalised, so its length does not count.
    expect(near(send(aboutAxis([0, 0, 5], Math.PI / 2), [1, 0, 0]))).toEqual([0, 1, 0]);
  });

  it('reads roll, pitch and yaw about the fixed axes, in that order', () => {
    // Catches the order three.js's Euler takes for granted: a URDF's roll comes
    // first, about the frame's own X, whatever the yaw after it does.
    expect(near(send(fromRollPitchYaw([0, 0, Math.PI / 2]), [1, 0, 0]))).toEqual([0, 1, 0]);
    expect(near(send(fromRollPitchYaw([Math.PI / 2, 0, 0]), [0, 1, 0]))).toEqual([0, 0, 1]);
    expect(near(send(fromRollPitchYaw([Math.PI / 2, 0, Math.PI / 2]), [0, 1, 0]))).toEqual([0, 0, 1]);
  });

  it('composes turns so that the first one given is the first one applied', () => {
    const roll = aboutAxis([1, 0, 0], Math.PI / 2);
    const yaw = aboutAxis([0, 0, 1], Math.PI / 2);
    expect(near(send(after(roll, yaw), [0, 1, 0]))).toEqual([0, 0, 1]);
    expect(near(send(after(yaw, roll), [0, 1, 0]))).toEqual([-1, 0, 0]);
    expect(near(send(after(roll, NO_ROTATION), [0, 1, 0]))).toEqual([0, 0, 1]);
    expect(near(send(after(roll, aboutAxis([1, 0, 0], -Math.PI / 2)), [0, 1, 0]))).toEqual([0, 1, 0]);
  });
});

describe('frames said by where their top and front point', () => {
  const ways: Vec3[] = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
    [0.3, -0.8, 0.52],
  ];

  it('turns what is upright and faces +z so that its top and its front point where they are said to', () => {
    // Catches a matrix read by rows for columns, or a branch of the conversion with a sign wrong: every pair of
    // directions square to each other, along the axes and off them, comes back as it was said.
    for (const up of ways) {
      for (const front of ways) {
        const u = unit(up);
        const square = across(front, u);
        // A front along the up says nothing of which way the thing faces.
        if (Math.hypot(...square) < 0.5) {
          continue;
        }
        const f = unit(square);
        const turn = frameTurn(up, front);
        expect(near(send(turn, [0, 1, 0]))).toEqual(near(u));
        expect(near(send(turn, [0, 0, 1]))).toEqual(near(f));
        expect(Math.hypot(...turn)).toBeCloseTo(1, 9);
      }
    }
    expect(near(frameTurn([0, 1, 0], [0, 0, 1]))).toEqual([0, 0, 0, 1]);
  });

  it('keeps the up and squares the front to it', () => {
    const turn = frameTurn([0, 2, 0], [1, 1, 0]);
    expect(near(send(turn, [0, 1, 0]))).toEqual([0, 1, 0]);
    expect(near(send(turn, [0, 0, 1]))).toEqual([1, 0, 0]);
  });

  it('takes one direction onto another the shortest way, and half round about the axis given where they are opposite', () => {
    const tilted = turnBetween([0, 1, 0], [0, 0, 1], [0, 0, 1]);
    // Tipped towards the operator, about x: what faced the operator faces down.
    expect(near(send(tilted, [0, 0, 1]))).toEqual([0, -1, 0]);
    // Upside down, turned about z: it still faces the operator.
    expect(near(send(turnBetween([0, 1, 0], [0, -1, 0], [0, 0, 1]), [0, 0, 1]))).toEqual([0, 0, 1]);
    expect(near(turnBetween([0, 1, 0], [0, 1, 0], [0, 0, 1]))).toEqual([0, 0, 0, 1]);
  });
});

describe('a turn part of the way to another', () => {
  it('goes about one axis at an even rate, and ends on the turn it goes to', () => {
    const quarter = aboutAxis([0, 1, 0], Math.PI / 2);
    expect(near(slerp(NO_ROTATION, quarter, 0))).toEqual(near(NO_ROTATION));
    expect(near(slerp(NO_ROTATION, quarter, 1))).toEqual(near(quarter));
    expect(near(slerp(NO_ROTATION, quarter, 0.5))).toEqual(near(aboutAxis([0, 1, 0], Math.PI / 4)));
    expect(turnAngle(NO_ROTATION, slerp(NO_ROTATION, quarter, 0.25))).toBeCloseTo(Math.PI / 8, 6);
  });

  it('goes the short way round, whichever sign the turn is written with', () => {
    const quarter = aboutAxis([0, 1, 0], Math.PI / 2);
    const negated: Quat = [-quarter[0], -quarter[1], -quarter[2], -quarter[3]];
    expect(turnAngle(NO_ROTATION, slerp(NO_ROTATION, negated, 0.5))).toBeCloseTo(Math.PI / 4, 6);
    expect(turnAngle(quarter, negated)).toBeCloseTo(0, 6);
  });

  it('stays a turn between turns nearly the same', () => {
    const tiny = aboutAxis([1, 0, 0], 1e-4);
    const half = slerp(NO_ROTATION, tiny, 0.5);
    expect(Math.hypot(...half)).toBeCloseTo(1, 9);
    expect(turnAngle(NO_ROTATION, half)).toBeCloseTo(5e-5, 7);
  });
});
