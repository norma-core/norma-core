import { describe, expect, it } from 'vitest';
import { parseStl } from './stl.ts';

/** A binary STL of one triangle, with the normal it is saved with. */
function stl(normal: number[], corners: number[]): ArrayBuffer {
  const buffer = new ArrayBuffer(84 + 50);
  const view = new DataView(buffer);
  new Uint8Array(buffer, 0, 80).fill(0x20);
  view.setUint32(80, 1, true);
  normal.forEach((value, index) => view.setFloat32(84 + index * 4, value, true));
  corners.forEach((value, index) => view.setFloat32(96 + index * 4, value, true));
  return buffer;
}

describe('parseStl', () => {
  it('reads the corners and the normal of each triangle, three vertices per triangle', () => {
    // Catches a stride or endianness slip: every mesh of every robot would be drawn as noise.
    const mesh = parseStl(stl([0, 0, 1], [0, 0, 0, 1, 0, 0, 0, 1, 0]));
    expect(mesh.triangles).toBe(1);
    expect([...mesh.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect([...mesh.normals]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  });

  it('gives a triangle saved without a normal the one its corners imply', () => {
    const mesh = parseStl(stl([0, 0, 0], [0, 0, 0, 1, 0, 0, 0, 1, 0]));
    expect([...mesh.normals.slice(0, 3)]).toEqual([0, 0, 1]);
  });

  it('refuses what is not a whole binary STL, and says which', () => {
    const cut = stl([0, 0, 1], [0, 0, 0, 1, 0, 0]).slice(0, 84 + 30);
    expect(() => parseStl(cut)).toThrow(/cut short/);
    const text = new TextEncoder().encode(`solid cube\nfacet normal 0 0 1\n${' '.repeat(100)}`);
    expect(() => parseStl(text.buffer as ArrayBuffer)).toThrow(/text form/);
    expect(() => parseStl(new ArrayBuffer(10))).toThrow(/too short/);
  });
});
