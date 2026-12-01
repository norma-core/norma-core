/**
 * A mesh simplified for a ghost: the shape a robot comes in with, before its
 * own meshes have arrived. Pure, and used by the script that makes the ghosts
 * (`scripts/make-ghosts.mjs`) and by its test, never by the app at run time.
 */

export interface Simplified {
  /** Three vertices a triangle, averaged into their cells; x y z each. */
  positions: Float32Array;
  /** Three indices a triangle; the triangle of a cell whose corners all fell in one is gone. */
  indices: Uint32Array;
  triangles: number;
}

/**
 * A simplified copy of a mesh: its vertices snapped to a grid of `cell` in the
 * mesh's own units, and the triangles that collapse onto nothing or onto
 * another dropped. The ghost keeps the shape's proportions and outline; it
 * loses the detail nobody can see at the distance a bench is looked at from.
 */
export function simplifyStl(positions: Float32Array, cell = 0.012): Simplified {
  interface Cell {
    x: number;
    y: number;
    z: number;
    n: number;
    at: number;
  }
  const cells = new Map<string, Cell>();
  const cellOf = (x: number, y: number, z: number): number => {
    const key = `${Math.round(x / cell)},${Math.round(y / cell)},${Math.round(z / cell)}`;
    let held = cells.get(key);
    if (!held) {
      held = { x: 0, y: 0, z: 0, n: 0, at: cells.size };
      cells.set(key, held);
    }
    held.x += x;
    held.y += y;
    held.z += z;
    held.n += 1;
    return held.at;
  };
  const indices: number[] = [];
  const seen = new Set<string>();
  for (let triangle = 0; triangle < positions.length / 9; triangle += 1) {
    const base = triangle * 9;
    const a = cellOf(positions[base]!, positions[base + 1]!, positions[base + 2]!);
    const b = cellOf(positions[base + 3]!, positions[base + 4]!, positions[base + 5]!);
    const c = cellOf(positions[base + 6]!, positions[base + 7]!, positions[base + 8]!);
    // A triangle whose corners fall in fewer than three cells has no area left.
    if (a === b || b === c || a === c) {
      continue;
    }
    // The same three cells in another order is the same triangle: one copy stands for both.
    const key = [a, b, c].sort((one, two) => one - two).join(',');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    indices.push(a, b, c);
  }
  const out = new Float32Array(cells.size * 3);
  for (const held of cells.values()) {
    out[held.at * 3] = held.x / held.n;
    out[held.at * 3 + 1] = held.y / held.n;
    out[held.at * 3 + 2] = held.z / held.n;
  }
  return { positions: out, indices: Uint32Array.from(indices), triangles: indices.length / 3 };
}
