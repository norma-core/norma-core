/**
 * Whether a robot's name is behind another robot. The names over a bench are
 * written on the picture, not in the scene, so a robot nearer the camera did
 * not hide the name of one behind it: the SO-101 follower's name was written
 * across the lamp hung in front of it. A few rays are cast through the name as
 * the camera sees it; one that meets a part of another robot before it reaches
 * the name is hidden there. A name hidden at enough of its points fades out,
 * and fades back once it is clear. Pure, so that the rule is tested without a
 * window: the bench view casts the rays and says where the parts are.
 */
import { Matrix4, Ray, Vector3, type Box } from '@pixi/3d';

/**
 * A part a name can be hidden behind: its box in its own frame, that frame in
 * the scene's space, and the way back. A part's own box follows it as it
 * turns, where the box round it in the scene's space would stand a slanted
 * arm in a square of empty air.
 */
export interface Solid {
  box: Box;
  readonly world: Matrix4;
  readonly inverse: Matrix4;
}

/** Hidden at two points of five, and clear again only at none: a name on the edge of a robot does not flicker as the camera goes round. */
export const NAME_HIDES_AT = 0.4;
export const NAME_CLEARS_BELOW = 0.2;
/** How long a name takes to fade out, or back. */
export const NAME_FADE_MS = 180;
/** How many rays go through a name, across the middle of it. */
export const NAME_RAYS = 5;

const local = new Ray();
const point = new Vector3();

/** How far along `ray` it first meets the part, in the scene's units; -1 where it misses. A part drawn in millimetres and scaled down is measured in metres all the same. */
export function meets(ray: Ray, solid: Solid): number {
  ray.applyMatrix4(solid.inverse, local);
  const t = local.intersectBoxT(solid.box);
  if (t < 0) {
    return -1;
  }
  local.at(t, point).applyMatrix4(solid.world);
  return point.distanceTo(ray.origin);
}

/** The share of the rays that meet one of the parts before `depth`, the distance from the camera to the name. */
export function shareHidden(rays: readonly Ray[], depth: number, solids: readonly Solid[], count = solids.length): number {
  if (rays.length === 0) {
    return 0;
  }
  let hidden = 0;
  for (const ray of rays) {
    for (let index = 0; index < count; index += 1) {
      const distance = meets(ray, solids[index]!);
      if (distance >= 0 && distance < depth) {
        hidden += 1;
        break;
      }
    }
  }
  return hidden / rays.length;
}

/** Whether a name is hidden now, from the share of it behind a nearer robot and whether it was. */
export function stillHidden(was: boolean, share: number): boolean {
  return share >= (was ? NAME_CLEARS_BELOW : NAME_HIDES_AT);
}

/** How plainly a name is written after `elapsedMs` more of its fade: on its way out while hidden, back while not. */
export function faded(seen: number, hidden: boolean, elapsedMs: number): number {
  const step = Math.max(0, elapsedMs) / NAME_FADE_MS;
  return hidden ? Math.max(0, seen - step) : Math.min(1, seen + step);
}

/**
 * The points a name's rays go through on the screen: spread across the middle
 * of it, from near one end to near the other. `x` and `y` are the middle of
 * its bottom edge, where it hangs from.
 */
export function namePoints(x: number, y: number, width: number, height: number, count = NAME_RAYS): Array<{ x: number; y: number }> {
  const middle = y - height / 2;
  return Array.from({ length: count }, (_, index) => ({ x: x - width / 2 + (width * (index + 0.5)) / count, y: middle }));
}
