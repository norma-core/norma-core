/**
 * Where a scene stands each robot: on its site's bench views, in a tile of its
 * own, or both, as the tree places it now. It was decided once, when the robot
 * was described, from the layout of that moment: a robot described while its
 * bench was on the screen had no tile view, so a `robot` tile drew nothing; one
 * described while it was not stayed a flat tile, its bench drawn without it.
 * The renderer now keeps every robot's description and adds it to every bench
 * view of its site, and makes a tile's view the first time a scene places one.
 */

/** A robot as a scene places it: by its id, and whether its description could not be read. */
interface Placed {
  id: string;
  failed?: boolean;
}

export interface Standing {
  /** The robots the scene puts in tiles of their own that are described here: each wants a tile view. */
  tiles: string[];
  /** The robots the scene places, on a bench or in a tile, that are not described here yet and did not fail to be: nothing of them can be drawn. */
  missing: string[];
}

/** Where `scene` stands the robots, given which are described here. */
export function standingFor(
  scene: { robots: readonly Placed[]; benches: ReadonlyArray<{ robots: readonly Placed[] }> },
  described: { has(id: string): boolean },
): Standing {
  const tiles: string[] = [];
  const missing = new Set<string>();
  const note = (robot: Placed): boolean => {
    if (described.has(robot.id)) {
      return true;
    }
    if (!robot.failed) {
      missing.add(robot.id);
    }
    return false;
  };
  for (const robot of scene.robots) {
    if (note(robot)) {
      tiles.push(robot.id);
    }
  }
  for (const bench of scene.benches) {
    for (const robot of bench.robots) {
      note(robot);
    }
  }
  return { tiles, missing: [...missing] };
}
