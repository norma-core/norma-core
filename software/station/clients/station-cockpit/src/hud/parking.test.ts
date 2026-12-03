import { describe, expect, it } from 'vitest';
import { viewChanges } from './parking.ts';

const views = (entries: Record<string, boolean>): Array<[string, { parked: boolean }]> => Object.entries(entries).map(([id, parked]) => [id, { parked }]);

describe('which bench views a scene parks and wakes', () => {
  it('leaves alone a view shown before and now', () => {
    expect(viewChanges(views({ 'arc:default': false }), new Set(['arc:default']))).toEqual({ park: [], wake: [] });
  });

  // The bug it guards: a view kept hidden past the collector lost its camera's buffer, and shown again blanked every frame.
  it('parks a view on the edge from shown to hidden, and only then', () => {
    expect(viewChanges(views({ 'arc:default': false, 'arc:beside': false }), new Set(['arc:default']))).toEqual({ park: ['arc:beside'], wake: [] });
    expect(viewChanges(views({ 'arc:default': false, 'arc:beside': true }), new Set(['arc:default']))).toEqual({ park: [], wake: [] });
  });

  it('wakes a parked view the scene shows again', () => {
    expect(viewChanges(views({ 'arc:default': true, 'arc:beside': false }), new Set(['arc:default', 'arc:beside']))).toEqual({ park: [], wake: ['arc:default'] });
  });

  it('parks every view where the scene shows no bench at all', () => {
    expect(viewChanges(views({ 'arc:default': false, 'lab:default': false }), new Set())).toEqual({ park: ['arc:default', 'lab:default'], wake: [] });
  });
});
