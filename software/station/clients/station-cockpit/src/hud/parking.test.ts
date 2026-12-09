import { describe, expect, it } from 'vitest';
import { viewChanges } from './parking.ts';

const views = (entries: Record<string, boolean>): Array<[string, { parked: boolean }]> => Object.entries(entries).map(([id, parked]) => [id, { parked }]);

describe('which bench views a scene parks and wakes', () => {
  it('leaves alone a view shown before and now', () => {
    expect(viewChanges(views({ 'bench-a:default': false }), new Set(['bench-a:default']))).toEqual({ park: [], wake: [] });
  });

  // The bug it guards: a view kept hidden past the collector lost its camera's buffer, and shown again blanked every frame.
  it('parks a view on the edge from shown to hidden, and only then', () => {
    expect(viewChanges(views({ 'bench-a:default': false, 'bench-a:beside': false }), new Set(['bench-a:default']))).toEqual({ park: ['bench-a:beside'], wake: [] });
    expect(viewChanges(views({ 'bench-a:default': false, 'bench-a:beside': true }), new Set(['bench-a:default']))).toEqual({ park: [], wake: [] });
  });

  it('wakes a parked view the scene shows again', () => {
    expect(viewChanges(views({ 'bench-a:default': true, 'bench-a:beside': false }), new Set(['bench-a:default', 'bench-a:beside']))).toEqual({ park: [], wake: ['bench-a:default'] });
  });

  it('parks every view where the scene shows no bench at all', () => {
    expect(viewChanges(views({ 'bench-a:default': false, 'lab:default': false }), new Set())).toEqual({ park: ['bench-a:default', 'lab:default'], wake: [] });
  });
});
