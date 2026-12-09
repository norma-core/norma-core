import type { Rect, SceneGrid } from './scene.ts';

/**
 * Where the field's grid is drawn. The grid is the background's, and the
 * panels' business is their own: a line stops at a panel's edge and goes on
 * after it, and no dot falls inside one. The panels are glass, so a grid
 * drawn under them would show through.
 */

/** A rectangle as a line through it sees it: where it starts and ends along the line, and what of the line it spans. */
type Reach = { from: number; to: number; low: number; high: number };

function reach(rect: Rect, vertical: boolean): Reach {
  return vertical
    ? { from: rect.y, to: rect.y + rect.h, low: rect.x, high: rect.x + rect.w }
    : { from: rect.x, to: rect.x + rect.w, low: rect.y, high: rect.y + rect.h };
}

/** The parts of the way from 0 to `far` along a line at `across` that no panel covers: `from, to` pairs. */
function openStretches(covered: readonly Rect[], vertical: boolean, across: number, far: number): number[] {
  const crossed = covered
    .map((rect) => reach(rect, vertical))
    .filter((part) => across >= part.low && across <= part.high)
    .sort((first, second) => first.from - second.from);
  const open: number[] = [];
  let from = 0;
  for (const part of crossed) {
    if (part.from > from) {
      open.push(from, Math.min(part.from, far));
    }
    from = Math.max(from, part.to);
  }
  if (from < far) {
    open.push(from, far);
  }
  return open;
}

/** Every line of a grid of lines as the stretches of it outside the panels: `x0, y0, x1, y1`, the vertical first. */
export function gridLines(grid: SceneGrid, width: number, height: number): Float32Array {
  const lines: number[] = [];
  for (let x = grid.origin; x <= width; x += grid.step) {
    const open = openStretches(grid.covered, true, x, height);
    for (let index = 0; index < open.length; index += 2) {
      lines.push(x, open[index]!, x, open[index + 1]!);
    }
  }
  for (let y = grid.origin; y <= height; y += grid.step) {
    const open = openStretches(grid.covered, false, y, width);
    for (let index = 0; index < open.length; index += 2) {
      lines.push(open[index]!, y, open[index + 1]!, y);
    }
  }
  return Float32Array.from(lines);
}

/** The centres of a grid of dots outside the panels: `x, y`. */
export function gridDots(grid: SceneGrid, width: number, height: number): Float32Array {
  const dots: number[] = [];
  for (let x = grid.origin; x <= width; x += grid.step) {
    for (let y = grid.origin; y <= height; y += grid.step) {
      // A dot is left out where a panel is, its edges included: a dot on an edge is half under the panel's border.
      const under = grid.covered.some((rect) => x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h);
      if (!under) {
        dots.push(x, y);
      }
    }
  }
  return Float32Array.from(dots);
}
