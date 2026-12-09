import { describe, expect, it } from 'vitest';
import { viewChanges } from './parking.ts';
import { standingFor } from './standing.ts';

const arm = { id: 'bench-a:bus:arm' };
const lamp = { id: 'bench-a:bus:lamp' };
const scene = (tiles: Array<{ id: string; failed?: boolean }>, benches: Array<Array<{ id: string; failed?: boolean }>>) => ({
  robots: tiles,
  benches: benches.map((robots) => ({ robots })),
});

describe('where a scene stands each robot', () => {
  // The bug it guards: a robot described while its bench was on the screen had no tile view, and its tile drew nothing.
  it('gives a robot in a tile of its own a tile view, whatever was on the screen when it was described', () => {
    expect(standingFor(scene([arm], []), new Set([arm.id]))).toEqual({ tiles: [arm.id], missing: [] });
  });

  it('wants no tile for a robot on its bench alone: every bench view of its site has it', () => {
    expect(standingFor(scene([], [[arm, lamp]]), new Set([arm.id, lamp.id]))).toEqual({ tiles: [], missing: [] });
  });

  it('stands a robot on its bench and in a tile at once', () => {
    expect(standingFor(scene([arm], [[arm, lamp]]), new Set([arm.id, lamp.id]))).toEqual({ tiles: [arm.id], missing: [] });
  });

  it('says which robots placed anywhere have nothing here to draw yet, once each', () => {
    expect(standingFor(scene([arm], [[arm, lamp], [lamp]]), new Set())).toEqual({ tiles: [], missing: [arm.id, lamp.id] });
  });

  it('does not wait for a robot whose description could not be read', () => {
    expect(standingFor(scene([{ ...arm, failed: true }], [[{ ...lamp, failed: true }]]), new Set())).toEqual({ tiles: [], missing: [] });
  });

  // The other half of the bug: a robot described as a tile stayed a tile, its bench drawn without it.
  it('stands a robot described while it was in a tile on the bench the scene adds later', () => {
    const described = new Set([arm.id]);
    expect(standingFor(scene([arm], []), described)).toEqual({ tiles: [arm.id], missing: [] });
    expect(standingFor(scene([], [[arm]]), described)).toEqual({ tiles: [], missing: [] });
  });

  it('parks the tile view of a robot taken out of its tile, and wakes it when the tile comes back', () => {
    expect(viewChanges([[arm.id, { parked: false }]], new Set())).toEqual({ park: [arm.id], wake: [] });
    expect(viewChanges([[arm.id, { parked: true }]], new Set([arm.id]))).toEqual({ park: [], wake: [arm.id] });
  });
});
