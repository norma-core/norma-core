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

/** The turn that undoes another. */
export function undo(turn: Quat): Quat {
  return [-turn[0], -turn[1], -turn[2], turn[3]];
}

/** How far apart two turns are, in radians: the angle of the one turn that takes the first to the second. */
export function turnAngle(from: Quat, to: Quat): number {
  const cos = Math.abs(from[0] * to[0] + from[1] * to[1] + from[2] * to[2] + from[3] * to[3]);
  return 2 * Math.acos(Math.min(1, cos));
}

/**
 * The turn `along` of the way from one turn to another (0 the first, 1 the
 * second), about one axis at an even rate, the short way round.
 */
export function slerp(from: Quat, to: Quat, along: number): Quat {
  let cos = from[0] * to[0] + from[1] * to[1] + from[2] * to[2] + from[3] * to[3];
  // q and -q are the same turn: the one nearer the first is the short way.
  const sign = cos < 0 ? -1 : 1;
  cos *= sign;
  let a = 1 - along;
  let b = along * sign;
  if (cos < 0.9995) {
    const angle = Math.acos(cos);
    const sin = Math.sin(angle);
    a = Math.sin((1 - along) * angle) / sin;
    b = (Math.sin(along * angle) / sin) * sign;
  }
  const blend: Vec3 = [a * from[0] + b * to[0], a * from[1] + b * to[1], a * from[2] + b * to[2]];
  const w = a * from[3] + b * to[3];
  const length = Math.hypot(blend[0], blend[1], blend[2], w);
  return [blend[0] / length, blend[1] / length, blend[2] / length, w / length];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** A vector a unit long, the way it points; nought where it points nowhere. */
export function unit(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length > 0 ? [vector[0] / length, vector[1] / length, vector[2] / length] : [0, 0, 0];
}

/** What of `vector` is square to the unit `axis`: the rest of it, once what runs along the axis is taken out. */
export function across(vector: Vec3, axis: Vec3): Vec3 {
  const along = dot(vector, axis);
  return [vector[0] - axis[0] * along, vector[1] - axis[1] * along, vector[2] - axis[2] * along];
}

/**
 * The shortest turn that takes the unit direction `from` onto the unit
 * direction `to`. Where they point opposite ways every axis square to them is
 * as short as another, and the turn is half a turn about `aside`, which has to
 * be square to `from`.
 */
export function turnBetween(from: Vec3, to: Vec3, aside: Vec3): Quat {
  const cosine = Math.max(-1, Math.min(1, dot(from, to)));
  if (cosine > 1 - 1e-12) {
    return NO_ROTATION;
  }
  const axis = cross(from, to);
  if (Math.hypot(axis[0], axis[1], axis[2]) < 1e-9) {
    return aboutAxis(aside, Math.PI);
  }
  return aboutAxis(axis, Math.acos(cosine));
}

/**
 * The turn of a frame whose y points along `up` and whose z points along
 * `front`: what is upright and faces +z, turned so that its top points along
 * `up` and its front along `front`. The front is made square to the up first;
 * the two must not lie along one line. x is the third side, y × z.
 */
export function frameTurn(up: Vec3, front: Vec3): Quat {
  const y = unit(up);
  const z = unit(across(front, y));
  const x = cross(y, z);
  // From the turn's matrix, whose columns are x, y and z, by its largest diagonal for accuracy.
  const [m00, m10, m20] = x;
  const [m01, m11, m21] = y;
  const [m02, m12, m22] = z;
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}
