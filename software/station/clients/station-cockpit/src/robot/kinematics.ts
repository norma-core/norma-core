/**
 * Rotations as quaternions, for posing a robot from its description. Kept as
 * plain tuples so it runs anywhere and can be tested without a renderer.
 */

/** x, y, z, w. */
export type Quat = readonly [number, number, number, number];

export type Vec3 = readonly [number, number, number];

export const NO_ROTATION: Quat = [0, 0, 0, 1];

/** A turn about an axis by an angle in radians. The axis need not be unit length. */
export function aboutAxis(axis: Vec3, angle: number): Quat {
  const length = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const half = angle / 2;
  const s = Math.sin(half) / length;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(half)];
}

/** The product of two turns: `second` applied after `first`, both about the same frame. */
function product(first: Quat, second: Quat): Quat {
  const [x1, y1, z1, w1] = first;
  const [x2, y2, z2, w2] = second;
  return [
    w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
    w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
    w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2,
    w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2,
  ];
}

/**
 * Turning by `first`, then by `second`, as one turn. Not named `then`: a module that
 * exports `then` reads as a promise to whatever imports it.
 */
export function after(first: Quat, second: Quat): Quat {
  return product(second, first);
}

/**
 * URDF roll, pitch and yaw: about the fixed X axis, then the fixed Y axis, then
 * the fixed Z axis. (The fixed axes are what make the order matter.)
 */
export function fromRollPitchYaw(rpy: Vec3): Quat {
  return after(after(aboutAxis([1, 0, 0], rpy[0]), aboutAxis([0, 1, 0], rpy[1])), aboutAxis([0, 0, 1], rpy[2]));
}

/** Where a turn sends a vector. */
export function send(turn: Quat, vector: Vec3): Vec3 {
  const [x, y, z, w] = turn;
  const [vx, vy, vz] = vector;
  // v' = v + 2w(u × v) + 2u × (u × v), with u the turn's axis.
  const cx = y * vz - z * vy;
  const cy = z * vx - x * vz;
  const cz = x * vy - y * vx;
  const ccx = y * cz - z * cy;
  const ccy = z * cx - x * cz;
  const ccz = x * cy - y * cx;
  return [vx + 2 * (w * cx + ccx), vy + 2 * (w * cy + ccy), vz + 2 * (w * cz + ccz)];
}
