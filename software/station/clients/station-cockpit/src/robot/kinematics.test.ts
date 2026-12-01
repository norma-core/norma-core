import { describe, expect, it } from 'vitest';
import { NO_ROTATION, aboutAxis, fromRollPitchYaw, after, send } from './kinematics.ts';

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
