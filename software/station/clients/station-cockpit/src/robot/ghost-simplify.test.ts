import { describe, expect, it } from 'vitest';
import { simplifyStl } from './ghost-simplify.ts';

/**
 * A mesh simplified for a ghost: snapped to a grid, degenerate triangles
 * dropped, no triangle drawn twice. The ghost needs the shape, not the detail.
 */

/** A square of `size` at the origin, in two triangles, with the corners at `0` and `size`. */
function square(size: number): Float32Array {
  return Float32Array.from([0, 0, 0, size, 0, 0, size, size, 0, 0, 0, 0, size, size, 0, 0, size, 0]);
}

describe('a simplified mesh', () => {
  it('keeps the shape’s corners while dropping the triangles that collapse', () => {
    // A grid of 0.04 over a 0.1 square: the corners stay, the diagonal is one triangle's.
    const said = simplifyStl(square(0.1), 0.04);
    expect(said.triangles).toBeGreaterThan(0);
    expect(said.indices.length % 3).toBe(0);
    expect(said.positions.length % 3).toBe(0);
    const xs = [...said.positions].filter((_, index) => index % 3 === 0);
    const ys = [...said.positions].filter((_, index) => index % 3 === 1);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBeCloseTo(0.1, 6);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeCloseTo(0.1, 6);
    // Every index is a vertex there is.
    expect(Math.max(...said.indices)).toBeLessThan(said.positions.length / 3);
  });

  it('leaves nothing of a triangle smaller than its grid', () => {
    // A sliver of a millimetre, snapped to a centimetre: all three corners in one cell.
    const sliver = Float32Array.from([0, 0, 0, 0.0005, 0, 0, 0, 0.0005, 0]);
    expect(simplifyStl(sliver, 0.01)).toEqual({ positions: simplifyStl(sliver, 0.01).positions, indices: new Uint32Array(0), triangles: 0 });
  });

  it('draws the same triangle once, whichever order it comes in', () => {
    // The square's two halves both name the same three cells at a grid wide enough to merge the diagonal's ends.
    const said = simplifyStl(square(0.1), 0.5);
    expect(said.triangles).toBeLessThanOrEqual(2);
    const keys = new Set<string>();
    for (let triangle = 0; triangle < said.triangles; triangle += 1) {
      keys.add([...said.indices.slice(triangle * 3, triangle * 3 + 3)].sort((a, b) => a - b).join(','));
    }
    expect(keys.size).toBe(said.triangles);
  });
});
