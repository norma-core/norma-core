// oxlint-disable-next-line import/no-unassigned-import
import 'pixi.js/unsafe-eval';
import { GpuUboSystem, uniformParsers, type UboElement } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { completeUniformUpload } from './ubo.ts';

/**
 * PixiJS keeps one sync function per layout of uniforms and calls it for every
 * group of that layout. Each bench view's camera is such a group: a copier that
 * kept the value it was made from uploaded the first camera into every view, on
 * WebGPU, while the names over the robots were placed from each view's own.
 */

type Sync = (uniforms: Record<string, unknown>, data: Float32Array, dataInt32: Int32Array | null, offset: number) => void;

// Parsers added after ubo.ts was evaluated, as the 3D package adds its own: the stand-in has no function for them.
uniformParsers.push(
  { type: 'mat4x4<f32>', test: (data) => (data.value as { elements?: ArrayLike<number> }).elements?.length === 16, ubo: '', uniform: '' },
  { type: 'vec3<f32>', test: (data) => (data.value as { x?: number }).x !== undefined, ubo: '', uniform: '' },
);
completeUniformUpload();
// The name is PixiJS's: the generator the stand-in for eval overrides, and ubo.ts in turn.
// oxlint-disable-next-line no-underscore-dangle
const generate = (GpuUboSystem.prototype as unknown as { _generateUboSync: (elements: UboElement[]) => Sync })._generateUboSync;

/** A camera's uniforms: a view matrix whose first element is `marker`, and a position. */
function camera(marker: number, position: { x: number; y: number; z: number }): Record<string, unknown> {
  const elements = new Float32Array(16);
  elements[0] = marker;
  elements[15] = 1;
  return { uView: { elements }, uPosition: position };
}

function layoutOf(uniforms: Record<string, unknown>): UboElement[] {
  return [
    { data: { name: 'uView', type: 'mat4x4<f32>', size: 1, value: uniforms.uView }, offset: 0, size: 64 },
    { data: { name: 'uPosition', type: 'vec3<f32>', size: 1, value: uniforms.uPosition }, offset: 64, size: 12 },
  ];
}

describe('uniform upload without eval', () => {
  it('copies the group it is called with, not the one its layout was made from', () => {
    const first = camera(1, { x: 1, y: 2, z: 3 });
    const second = camera(7, { x: 4, y: 5, z: 6 });
    const sync = generate(layoutOf(first));
    const data = new Float32Array(19);
    sync(second, data, new Int32Array(data.buffer), 0);
    expect(data[0]).toBe(7);
    expect([...data.slice(16, 19)]).toEqual([4, 5, 6]);
  });

  it('copies what a group holds now, after it has changed', () => {
    const only = camera(1, { x: 1, y: 2, z: 3 });
    const sync = generate(layoutOf(only));
    (only.uView as { elements: Float32Array }).elements[0] = 9;
    only.uPosition = { x: 8, y: 8, z: 8 };
    const data = new Float32Array(19);
    sync(only, data, new Int32Array(data.buffer), 0);
    expect(data[0]).toBe(9);
    expect([...data.slice(16, 19)]).toEqual([8, 8, 8]);
  });
});
