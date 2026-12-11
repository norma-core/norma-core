/**
 * Binary STL, the form every mesh of the robots' descriptions is in: 80 bytes
 * of header, a count, and for each triangle its normal, its three corners and
 * two spare bytes. A triangle brings no index, so its corners are written out
 * as they are: three vertices per triangle, each with the triangle's normal.
 */

export interface MeshGeometry {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly triangles: number;
}

const HEADER_BYTES = 80;
const COUNT_BYTES = 4;
const TRIANGLE_BYTES = 50;

export function parseStl(buffer: ArrayBuffer): MeshGeometry {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.byteLength < HEADER_BYTES + COUNT_BYTES) {
    throw new Error('STL: the file is too short to be a mesh');
  }
  const count = view.getUint32(HEADER_BYTES, true);
  if (HEADER_BYTES + COUNT_BYTES + count * TRIANGLE_BYTES !== bytes.byteLength) {
    const text = bytes.byteLength >= 5 && bytes.subarray(0, 5).every((byte, index) => byte === 'solid'.charCodeAt(index));
    throw new Error(text ? 'STL in text form is not supported; save the mesh as binary' : 'STL: the file is cut short');
  }

  const positions = new Float32Array(count * 9);
  const normals = new Float32Array(count * 9);
  let offset = HEADER_BYTES + COUNT_BYTES;
  for (let triangle = 0; triangle < count; triangle += 1) {
    let nx = view.getFloat32(offset, true);
    let ny = view.getFloat32(offset + 4, true);
    let nz = view.getFloat32(offset + 8, true);
    const corners = offset + 12;
    for (let corner = 0; corner < 3; corner += 1) {
      const at = corners + corner * 12;
      positions[triangle * 9 + corner * 3] = view.getFloat32(at, true);
      positions[triangle * 9 + corner * 3 + 1] = view.getFloat32(at + 4, true);
      positions[triangle * 9 + corner * 3 + 2] = view.getFloat32(at + 8, true);
    }
    // A triangle saved without its normal is given the one its corners imply.
    if (nx === 0 && ny === 0 && nz === 0) {
      const a = triangle * 9;
      const ux = positions[a + 3]! - positions[a]!;
      const uy = positions[a + 4]! - positions[a + 1]!;
      const uz = positions[a + 5]! - positions[a + 2]!;
      const vx = positions[a + 6]! - positions[a]!;
      const vy = positions[a + 7]! - positions[a + 1]!;
      const vz = positions[a + 8]! - positions[a + 2]!;
      nx = uy * vz - uz * vy;
      ny = uz * vx - ux * vz;
      nz = ux * vy - uy * vx;
      const length = Math.hypot(nx, ny, nz) || 1;
      nx /= length;
      ny /= length;
      nz /= length;
    }
    for (let corner = 0; corner < 3; corner += 1) {
      normals[triangle * 9 + corner * 3] = nx;
      normals[triangle * 9 + corner * 3 + 1] = ny;
      normals[triangle * 9 + corner * 3 + 2] = nz;
    }
    offset += TRIANGLE_BYTES;
  }
  return { positions, normals, triangles: count };
}
