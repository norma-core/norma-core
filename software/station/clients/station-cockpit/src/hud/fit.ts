/**
 * What a camera keeps in view, and how far back it stands for all of it to
 * be seen. Pure maths over boxes, for the robot tiles and the bench's orbit
 * alike; nothing here knows a camera.
 */

import type { Vec3 } from '../robot/kinematics.ts';

/** What a camera keeps in view: the middle of a box and half of each of its sides, in the scene's space. */
export interface Sight {
  centre: Vec3;
  half: Vec3;
}

/** A thing with a place and a reach, as every robot on a bench is measured: the box that holds it in every pose. */
export interface Reach {
  centre: Vec3;
  half: Vec3;
}

/**
 * The box that holds everything given: one thing's is its own; several make
 * the one box that holds them all, wide and flat as a bench is, about the
 * middle of them.
 */
export function sightOf(things: readonly Reach[]): Sight {
  if (things.length === 0) {
    return { centre: [0, 0.2, 0], half: [0.6, 0.4, 0.6] };
  }
  const low: [number, number, number] = [Infinity, Infinity, Infinity];
  const high: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const { centre, half } of things) {
    for (const axis of [0, 1, 2] as const) {
      low[axis] = Math.min(low[axis], centre[axis] - half[axis]);
      high[axis] = Math.max(high[axis], centre[axis] + half[axis]);
    }
  }
  return {
    centre: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2],
    half: [(high[0] - low[0]) / 2 || 0.01, (high[1] - low[1]) / 2 || 0.01, (high[2] - low[2]) / 2 || 0.01],
  };
}

/**
 * The box about `about` that holds everything given: as wide, on each axis, as
 * the farthest side of any of them is from that point. It is what a camera
 * that looks at `about` has to keep in view to show every one of them: a
 * stand at the corner of the bench, wherever the bench's box has its middle.
 */
export function holdingOf(things: readonly Reach[], about: Vec3): Sight {
  const half: [number, number, number] = [0, 0, 0];
  for (const thing of things) {
    for (const axis of [0, 1, 2] as const) {
      const reach = thing.half[axis] + Math.abs(thing.centre[axis] - about[axis]);
      half[axis] = Math.max(half[axis], reach);
    }
  }
  return { centre: [about[0], about[1], about[2]], half };
}

/**
 * The direction from a place to where a camera stands `azimuth` degrees round
 * it and `elevation` degrees above it. Azimuth 0 is the operator's side of the
 * bench, 90 its right, 180 the far side.
 */
export function directionOf(azimuth: number, elevation: number): Vec3 {
  const round = (azimuth * Math.PI) / 180;
  const up = (elevation * Math.PI) / 180;
  return [Math.cos(up) * Math.sin(round), Math.sin(up), Math.cos(up) * Math.cos(round)];
}

/** The camera's own axes, from the direction it stands in: looking back along `back`, across `right`, up `up`. */
export interface CameraBasis {
  /** From the look point towards the camera. */
  back: Vec3;
  right: Vec3;
  up: Vec3;
}

/**
 * The axes of a camera looking back along the opposite of `direction`: its
 * right and up stand square to the look, with the horizon level; from right
 * above, where there is no horizon, the far side of the bench is the top.
 */
export function cameraBasis(direction: Vec3): CameraBasis {
  const length = Math.hypot(...direction) || 1;
  const d: Vec3 = [direction[0] / length, direction[1] / length, direction[2] / length];
  const worldUp: Vec3 = Math.abs(d[1]) > 0.9999 ? [0, 0, -1] : [0, 1, 0];
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (v: Vec3): Vec3 => {
    const size = Math.hypot(...v) || 1;
    return [v[0] / size, v[1] / size, v[2] / size];
  };
  const back: Vec3 = [-d[0], -d[1], -d[2]];
  const right = unit(cross(back, worldUp));
  const up = cross(right, back);
  return { back, right, up };
}

/**
 * How far back a camera stands from the middle of a box, along `direction`,
 * for the whole of it to be inside the view: a lens of `lens` degrees across
 * the view's height, `width` by `height`. Each corner of the box is put in
 * the camera's place and the one that needs the most room decides; so a bench
 * seen from above needs less than the same bench seen from its end, where its
 * depth counts.
 */
export function fitDistance(sight: Sight, direction: Vec3, lens: number, width: number, height: number): number {
  const { back, right, up: upScreen } = cameraBasis(direction);
  // The direction the camera looks along, from the camera to the box.
  const d: Vec3 = [-back[0], -back[1], -back[2]];
  // What a step of one towards the camera lets the view take in: up the view, and across it.
  const up = Math.tan((lens * Math.PI) / 360);
  const side = up * (Math.max(1, width) / Math.max(1, height));
  const { half } = sight;
  let distance = 0;
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) {
        const corner: Vec3 = [x * half[0], y * half[1], z * half[2]];
        // How far the corner lies towards the camera, and how far from the look, across the view and up it.
        const towards = corner[0] * d[0] + corner[1] * d[1] + corner[2] * d[2];
        const across = Math.abs(corner[0] * right[0] + corner[1] * right[1] + corner[2] * right[2]);
        const above = Math.abs(corner[0] * upScreen[0] + corner[1] * upScreen[1] + corner[2] * upScreen[2]);
        distance = Math.max(distance, towards + across / side, towards + above / up);
      }
    }
  }
  return Math.max(0.05, distance);
}

