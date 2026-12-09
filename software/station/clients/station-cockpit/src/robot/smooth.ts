/**
 * A mesh's normals, rounded where its surface is. An STL gives every triangle
 * one flat normal, so a cylinder is lit as the many flat strips it was saved
 * as, and an outline drawn by pushing each triangle out along its own normal
 * (`OutlinePass`) comes apart into as many slivers. Here each corner takes
 * the normals of the triangles that meet at it and turn from its own by less
 * than the crease, weighed by the angle each has there: a curve is one
 * surface again, and an edge stays an edge.
 *
 * Corners are the same where their three numbers are, bit for bit, which is
 * how one saved mesh repeats a corner; nothing is welded by nearness.
 */

/** Triangles turning from each other by less than this, in degrees, are one surface: what a modeller's "auto smooth" takes. */
export const CREASE_DEGREES = 35;

/**
 * The normals of a triangle soup (`positions`, three corners a triangle, each
 * with its triangle's normal in `normals`) rounded across every edge gentler
 * than `crease` degrees. The arrays given are left as they are.
 */
export function smoothNormals(positions: Float32Array, normals: Float32Array, crease: number = CREASE_DEGREES): Float32Array {
  const corners = Math.floor(positions.length / 3);
  const out = new Float32Array(normals.length);
  if (corners === 0) {
    return out;
  }
  // The corners at one place, as a chain from the first of them found there: found through a table of the places, by their bits.
  const bits = new Int32Array(positions.buffer, positions.byteOffset, corners * 3);
  // Zero is written two ways; both are the one place.
  const bit = (index: number): number => (bits[index] === -0x80000000 ? 0 : bits[index]!);
  let size = 1;
  while (size < corners * 2) {
    size *= 2;
  }
  const mask = size - 1;
  const table = new Int32Array(size).fill(-1);
  const first = new Int32Array(corners);
  const next = new Int32Array(corners).fill(-1);
  for (let corner = 0; corner < corners; corner += 1) {
    const x = bit(corner * 3);
    const y = bit(corner * 3 + 1);
    const z = bit(corner * 3 + 2);
    let slot = (Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca6b) ^ Math.imul(z, 0xc2b2ae35)) & mask;
    for (;;) {
      const held = table[slot]!;
      if (held === -1) {
        table[slot] = corner;
        first[corner] = corner;
        break;
      }
      if (bit(held * 3) === x && bit(held * 3 + 1) === y && bit(held * 3 + 2) === z) {
        first[corner] = held;
        next[corner] = next[held]!;
        next[held] = corner;
        break;
      }
      slot = (slot + 1) & mask;
    }
  }

  // The angle a triangle has at each of its corners: a sliver that only touches a corner says little of the surface there.
  const angles = new Float32Array(corners);
  for (let triangle = 0; triangle + 2 < corners; triangle += 3) {
    for (let at = 0; at < 3; at += 1) {
      const a = (triangle + at) * 3;
      const b = (triangle + ((at + 1) % 3)) * 3;
      const c = (triangle + ((at + 2) % 3)) * 3;
      const ux = positions[b]! - positions[a]!;
      const uy = positions[b + 1]! - positions[a + 1]!;
      const uz = positions[b + 2]! - positions[a + 2]!;
      const vx = positions[c]! - positions[a]!;
      const vy = positions[c + 1]! - positions[a + 1]!;
      const vz = positions[c + 2]! - positions[a + 2]!;
      const lengths = Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz);
      angles[triangle + at] = lengths > 0 ? Math.acos(Math.min(1, Math.max(-1, (ux * vx + uy * vy + uz * vz) / lengths))) : 0;
    }
  }

  const least = Math.cos((crease * Math.PI) / 180);
  for (let corner = 0; corner < corners; corner += 1) {
    const at = corner * 3;
    const nx = normals[at]!;
    const ny = normals[at + 1]!;
    const nz = normals[at + 2]!;
    let x = 0;
    let y = 0;
    let z = 0;
    for (let other = first[corner]!; other !== -1; other = next[other]!) {
      const from = other * 3;
      const ox = normals[from]!;
      const oy = normals[from + 1]!;
      const oz = normals[from + 2]!;
      if (nx * ox + ny * oy + nz * oz >= least) {
        const weight = angles[other]!;
        x += ox * weight;
        y += oy * weight;
        z += oz * weight;
      }
    }
    const length = Math.hypot(x, y, z);
    // A corner whose triangle has no angle there (a triangle squeezed to a line) keeps the normal it came with.
    out[at] = length > 0 ? x / length : nx;
    out[at + 1] = length > 0 ? y / length : ny;
    out[at + 2] = length > 0 ? z / length : nz;
  }
  return out;
}
