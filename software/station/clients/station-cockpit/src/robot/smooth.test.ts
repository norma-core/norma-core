import { describe, expect, it } from 'vitest';
import { smoothNormals } from './smooth.ts';

/** Two triangles sharing the edge from the origin along z, the second turned from the first's plane by `degrees` about it. */
function hinge(degrees: number): { positions: Float32Array; normals: Float32Array } {
  const turn = (degrees * Math.PI) / 180;
  const flat = [0, 1, 0];
  const turned = [-Math.sin(turn), Math.cos(turn), 0];
  return {
    // The first lies in the floor, on the +x side; the second on the -x side, lifted or dropped by the turn.
    positions: Float32Array.from([0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, -Math.cos(turn), -Math.sin(turn), 0, 0, 0, 1]),
    normals: Float32Array.from([...flat, ...flat, ...flat, ...turned, ...turned, ...turned]),
  };
}
const at = (normals: Float32Array, corner: number): number[] => [...normals.slice(corner * 3, corner * 3 + 3)];

describe('a mesh’s normals rounded where its surface is', () => {
  it('gives the corners two triangles share across a gentle edge one normal, between theirs, and leaves the rest', () => {
    // Catches a curve left as flat strips: an outline pushed out along them comes apart at every edge.
    const { positions, normals } = hinge(20);
    const smooth = smoothNormals(positions, normals);
    // The shared corners: the origin (0 and 3) and the far end of the edge (1 and 5).
    expect(at(smooth, 0)).toEqual(at(smooth, 3));
    expect(at(smooth, 1)).toEqual(at(smooth, 5));
    const [x, y, z] = at(smooth, 0);
    expect(Math.hypot(x!, y!, z!)).toBeCloseTo(1, 5);
    // Both triangles have a right angle at the origin, so the normal there is half-way: turned by ten degrees.
    expect(Math.atan2(-x!, y!) * (180 / Math.PI)).toBeCloseTo(10, 3);
    // The corners that are one triangle's own keep its normal.
    expect(at(smooth, 2)).toEqual([0, 1, 0]);
    expect(at(smooth, 4)).toEqual(at(normals, 4));
    // What was given is left as it was.
    expect(at(normals, 0)).toEqual([0, 1, 0]);
  });

  it('keeps an edge an edge', () => {
    // Catches a box lit as a ball: every corner of it given the average of its three faces.
    const { positions, normals } = hinge(90);
    expect([...smoothNormals(positions, normals)]).toEqual([...normals]);
  });

  it('takes zero written as minus zero for the same place', () => {
    const { positions, normals } = hinge(20);
    positions[9] = -0;
    const smooth = smoothNormals(positions, normals);
    expect(at(smooth, 0)).toEqual(at(smooth, 3));
  });
});
