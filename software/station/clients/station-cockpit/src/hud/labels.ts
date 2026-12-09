/**
 * The names over things on a bench, placed so that none is written over
 * another and none leaves the panel it belongs to. Pure, so that the rule can
 * be tested without a window: the renderer says only where each name would
 * hang and how big it is.
 */

export interface NameSpot {
  /** The middle of the name's bottom edge: it hangs from here, over the thing it names. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Panel {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where each name goes, in the order given, or null where it cannot be shown:
 * a name that would fall on one already placed is lifted just above it, and
 * one lifted past the panel's top is left out. A name wider than the panel is
 * left out too, and one near an edge is moved in, so that nothing is written
 * over a neighbour's panel.
 */
export function namesOnBench(spots: readonly NameSpot[], panel: Panel, gap = 2): Array<{ x: number; y: number } | null> {
  const places: Array<{ x: number; y: number } | null> = spots.map(() => null);
  // The lower names are placed first, so that a name making room for one is lifted above it, never down over it.
  const order = spots.map((_, index) => index).sort((a, b) => spots[b]!.y - spots[a]!.y || spots[a]!.x - spots[b]!.x);
  const boxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
  for (const index of order) {
    const spot = spots[index]!;
    if (spot.width > panel.w) {
      continue;
    }
    const x = Math.min(Math.max(spot.x, panel.x + spot.width / 2), panel.x + panel.w - spot.width / 2);
    let y = spot.y;
    for (let tries = 0; tries <= spots.length; tries += 1) {
      if (y - spot.height < panel.y) {
        break;
      }
      const box = { x0: x - spot.width / 2, y0: y - spot.height, x1: x + spot.width / 2, y1: y };
      const over = boxes.find((other) => box.x0 < other.x1 && box.x1 > other.x0 && box.y0 < other.y1 && box.y1 > other.y0);
      if (!over) {
        boxes.push(box);
        places[index] = { x, y };
        break;
      }
      y = over.y0 - gap;
    }
  }
  return places;
}
