import { describe, expect, it } from 'vitest';
import { urdfJointAngles } from './arm';

describe('lamp joints to URDF', () => {
  it('maps names and converts degrees, skipping joints that did not answer', () => {
    const angles = urdfJointAngles([
      { name: 'yaw', ok: true, deg: 90 },
      { name: 'shoulder', ok: true, deg: 110 },
      { name: 'roll', ok: true, deg: -45 },
      { name: 'elbow', ok: false, deg: 12 },
      { name: 'unknown', ok: true, deg: 1 },
    ]);
    expect(Object.keys(angles).sort()).toEqual(['base_yaw', 'head_roll', 'shoulder']);
    expect(angles.base_yaw).toBeCloseTo(Math.PI / 2);
    expect(angles.shoulder).toBeCloseTo((110 * Math.PI) / 180);
    expect(angles.head_roll).toBeCloseTo(-Math.PI / 4);
    expect(urdfJointAngles(null)).toEqual({});
  });
});
