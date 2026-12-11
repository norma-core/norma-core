import { BrowserAdapter, DOMAdapter, type Mesh } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRACE_SAMPLES } from '../console/trace.ts';
import type { Scene } from './scene.ts';
import { Traces } from './traces.ts';

function lanes(count: number): NonNullable<Scene['traces']> {
  return {
    count: TRACE_SAMPLES,
    values: new Float32Array(TRACE_SAMPLES * count).fill(0.5),
    lanes: Array.from({ length: count }, (_, row) => ({ row, rect: { x: 100 + row * 300, y: 300, w: 200, h: 30 }, color: 0x4fc3f7, width: 1.5, haloAlpha: 0.3, haloSpread: 3 })),
  };
}

describe('the one draw that makes every trace', () => {
  // A GL program asks a canvas for the precision it may use; here there is no GL, and the answer is the default.
  beforeAll(() => DOMAdapter.set({ ...BrowserAdapter, createCanvas: () => ({ getContext: () => null }) as unknown as HTMLCanvasElement }));
  afterAll(() => DOMAdapter.set(BrowserAdapter));

  it('is never visible without its own shader', () => {
    // Catches the white strip: a mesh PixiJS drew once without a shader, it kept drawing as a white quad over every
    // lane once the mesh was made visible and given its shader in one update.
    const traces = new Traces();
    const mesh = traces.view as Mesh;
    expect(mesh.visible).toBe(false);
    traces.draw(null, 1200, 700);
    expect(mesh.visible).toBe(false);
    traces.draw(lanes(4), 1200, 700);
    expect(mesh.shader).not.toBeNull();
    expect(mesh.visible).toBe(true);
    traces.destroy();
  });

  it('keeps its shader and stays visible while the lanes change, and hides when there are none', () => {
    const traces = new Traces();
    const mesh = traces.view as Mesh;
    traces.draw(lanes(4), 1200, 700);
    const first = mesh.shader;
    // More lanes need more rows of samples: a new texture, and a new shader to read it.
    traces.draw(lanes(8), 1200, 700);
    expect(mesh.shader).not.toBeNull();
    expect(mesh.shader).not.toBe(first);
    expect(mesh.visible).toBe(true);
    traces.draw({ ...lanes(8), lanes: [] }, 1200, 700);
    expect(mesh.visible).toBe(false);
    traces.destroy();
  });
});
