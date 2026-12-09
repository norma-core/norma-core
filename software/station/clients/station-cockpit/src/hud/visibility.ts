/**
 * What a view's camera has in frame: a box-frustum test over a box about each
 * robot, with no occlusion. It is the number an agent can act on before a
 * picture is worth taking; the renderer says whether the box is in the view,
 * not what pixels of it are seen.
 */

import type { Vec3 } from '../robot/kinematics.ts';
import { cameraBasis, type Sight } from './fit.ts';

/** Where a camera is, for a visibility test: the eye, the direction it looks back along, and the lens and frame. */
export interface VisibilityPose {
  position: Vec3;
  /** From the look point towards the camera, as the orbit gives it. */
  direction: Vec3;
  lens: number;
  /** Width over height of the view's rectangle. */
  aspect: number;
  near: number;
  far: number;
}

/** One object's visibility over an orbit: how many samples had it at least partly in frame, and the fraction. */
export interface ViewVisibilityObject {
  id: string;
  label: string;
  /** The samples that had the object at least partly in frame. */
  seen: number;
  /** The fraction of samples, 0..1. */
  visible: number;
}

/** What a view sees over its orbit: per object, and the fraction of objects in frame, averaged over the samples. */
export interface ViewVisibilityReport {
  view: string;
  samples: number;
  objects: ViewVisibilityObject[];
  /** The mean fraction of objects in frame, 0..1: 1 means every object was in every sample. */
  overall: number;
  /** The least and the most fraction of objects in frame at one sample. */
  min: number;
  max: number;
  /** The station camera the view stood at and looked through, by its key on the bench, where it did: the report is then of that one moment. */
  through?: string;
  /**
   * The frustums the view draws, each by the name of the view or the station
   * camera it is of: the samples that had its eye in frame, where that eye
   * is now. A frustum whose eye is out of frame shows as a tint over the
   * floor at most. Left out where the view draws none, and counted apart
   * from `objects`, which stay the robots.
   */
  frustums?: ViewVisibilityObject[];
}

/** An object the camera may see, as a box about it. */
export interface VisibilityBox {
  id: string;
  label: string;
  sight: Sight;
}

/** Whether any part of the box is inside the camera's frame: its centre, or one of its eight corners. */
export function sees(pose: VisibilityPose, sight: Sight): boolean {
  const { right, up } = cameraBasis(pose.direction);
  // `direction` says where the camera stands from the look point; it looks the other way.
  const forward: Vec3 = [-pose.direction[0], -pose.direction[1], -pose.direction[2]];
  const tanUp = Math.tan((pose.lens * Math.PI) / 360);
  const tanSide = tanUp * Math.max(0.1, pose.aspect);
  const at = (point: Vec3): boolean => {
    const rel: Vec3 = [point[0] - pose.position[0], point[1] - pose.position[1], point[2] - pose.position[2]];
    const depth = rel[0] * forward[0] + rel[1] * forward[1] + rel[2] * forward[2];
    if (depth < pose.near || depth > pose.far) {
      return false;
    }
    const across = Math.abs(rel[0] * right[0] + rel[1] * right[1] + rel[2] * right[2]);
    const above = Math.abs(rel[0] * up[0] + rel[1] * up[1] + rel[2] * up[2]);
    return across <= depth * tanSide && above <= depth * tanUp;
  };
  if (at(sight.centre)) {
    return true;
  }
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) {
        if (at([sight.centre[0] + x * sight.half[0], sight.centre[1] + y * sight.half[1], sight.centre[2] + z * sight.half[2]])) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * The report over a set of sampled poses: each object's visible samples, and
 * the mean, least and most fraction in frame. `eyes` are the eyes of the
 * frustums the view draws, each a point: they are said beside the objects,
 * and are no part of the fractions.
 */
export function visibilityReport(view: string, boxes: readonly VisibilityBox[], poses: readonly VisibilityPose[], eyes: readonly VisibilityBox[] = []): ViewVisibilityReport {
  const count = Math.max(1, poses.length);
  const seenSamples = new Map<string, number>(boxes.map((box) => [box.id, 0]));
  let sum = 0;
  let least = 1;
  let most = 0;
  for (const pose of poses) {
    let inFrame = 0;
    for (const box of boxes) {
      if (sees(pose, box.sight)) {
        inFrame += 1;
        seenSamples.set(box.id, (seenSamples.get(box.id) ?? 0) + 1);
      }
    }
    const share = boxes.length === 0 ? 0 : inFrame / boxes.length;
    sum += share;
    least = Math.min(least, share);
    most = Math.max(most, share);
  }
  return {
    view,
    samples: count,
    objects: boxes.map((box) => {
      const seen = seenSamples.get(box.id) ?? 0;
      return { id: box.id, label: box.label, seen, visible: seen / count };
    }),
    overall: boxes.length === 0 ? 0 : sum / count,
    min: boxes.length === 0 ? 0 : least,
    max: boxes.length === 0 ? 0 : most,
    ...(eyes.length === 0
      ? {}
      : {
          frustums: eyes.map((eye) => {
            const seen = poses.filter((pose) => sees(pose, eye.sight)).length;
            return { id: eye.id, label: eye.label, seen, visible: seen / count };
          }),
        }),
  };
}
