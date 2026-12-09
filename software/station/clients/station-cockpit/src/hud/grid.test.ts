import { describe, expect, it } from 'vitest';
import type { Rect, SceneGrid } from './scene.ts';
import { gridDots, gridLines } from './grid.ts';

const WIDTH = 1000;
const HEIGHT = 600;
/** Panels as a console lays them: one at the top left, a lane under it, the DOM's on the right. */
const status: Rect = { x: 28, y: 28, w: 400, h: 150 };
const lane: Rect = { x: 28, y: 200, w: 540, h: 120 };
const side: Rect = { x: 600, y: 28, w: 372, h: 552 };

function lines(covered: Rect[], step = 100): Float32Array {
  const grid: SceneGrid = { style: 'lines', step, dot: 0, origin: 28, color: 0, alpha: 1, covered };
  return gridLines(grid, WIDTH, HEIGHT);
}

function dots(covered: Rect[]): Float32Array {
  const grid: SceneGrid = { style: 'dots', step: 50, dot: 2, origin: 28, color: 0, alpha: 1, covered };
  return gridDots(grid, WIDTH, HEIGHT);
}

/** Whether a point is inside a panel, its edges included, as the grid counts it. */
function under(x: number, y: number, covered: Rect[]): boolean {
  return covered.some((rect) => x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h);
}

/** Every stretch as [x0, y0, x1, y1]. */
function stretches(points: Float32Array): number[][] {
  const out: number[][] = [];
  for (let index = 0; index < points.length; index += 4) {
    out.push([points[index]!, points[index + 1]!, points[index + 2]!, points[index + 3]!]);
  }
  return out;
}

describe('the background grid', () => {
  it('runs whole where there are no panels', () => {
    const points = lines([]);
    // Lines from 28 every 100: ten vertical, six horizontal; none stops short of the edge.
    expect(stretches(points)).toHaveLength(16);
    expect(stretches(points)[0]).toEqual([28, 0, 28, 600]);
    expect(stretches(points).at(-1)).toEqual([0, 528, 1000, 528]);
  });

  it('stops at a panel and goes on after it', () => {
    // Catches a line drawn through a panel: the panels are glass, and the grid showed through them.
    const all = stretches(lines([status, lane]));
    // The vertical line at 128 passes through the status panel and the lane: three stretches are left of its whole.
    expect(all.filter(([x0, , x1]) => x0 === 128 && x1 === 128)).toEqual([
      [128, 0, 128, 28],
      [128, 178, 128, 200],
      [128, 320, 128, 600],
    ]);
    // The vertical line at 528 passes through the lane only.
    expect(all.filter(([x0, , x1]) => x0 === 528 && x1 === 528)).toEqual([
      [528, 0, 528, 200],
      [528, 320, 528, 600],
    ]);
    // The horizontal line at 228 passes through the lane only, from its left edge to its right.
    expect(all.filter(([, y0, , y1]) => y0 === 228 && y1 === 228)).toEqual([
      [0, 228, 28, 228],
      [568, 228, 1000, 228],
    ]);
    // Nothing is drawn inside a panel, and nothing that is drawn is a point.
    for (const [x0, y0, x1, y1] of all) {
      expect(under((x0 + x1) / 2, (y0 + y1) / 2, [status, lane])).toBe(false);
      expect(x0 === x1 || y0 === y1).toBe(true);
      expect(x0 === x1 ? y0 !== y1 : x0 !== x1).toBe(true);
    }
  });

  it('is left out altogether where a panel covers the whole line', () => {
    // Catches a stretch of no length: a line from a point to itself.
    const whole: Rect = { x: 0, y: 200, w: 1000, h: 100 };
    const all = stretches(lines([whole]));
    expect(all.filter(([, y0]) => y0 >= 200 && y0 < 300)).toEqual([]);
    expect(all.filter(([x0, , x1]) => x0 === 328 && x1 === 328)).toEqual([
      [328, 0, 328, 200],
      [328, 300, 328, 600],
    ]);
  });

  it('leaves no dot inside a panel', () => {
    const covered = [status, lane, side];
    const points = dots(covered);
    let drawn = 0;
    for (let index = 0; index < points.length; index += 2) {
      expect(under(points[index]!, points[index + 1]!, covered)).toBe(false);
      drawn += 1;
    }
    // Every place on the lattice, less those under a panel.
    let places = 0;
    for (let x = 28; x <= WIDTH; x += 50) {
      for (let y = 28; y <= HEIGHT; y += 50) {
        if (!under(x, y, covered)) {
          places += 1;
        }
      }
    }
    expect(drawn).toBe(places);
  });
});
