import { describe, expect, it } from 'vitest';
import { benchChanged, benchGlideMs, lanesSaid, orbitSaid, treeChanged } from './changed.ts';
import { column, component, row } from '../layout/tree.ts';
import { EMPTY_BENCH, type BenchConfig, type ResolvedBench } from '../bench/document.ts';
import { placeOf } from '../bench/place.ts';
import { GLIDE_MS } from '../hud/glide.ts';
import { defaultOrbit, parseOrbit } from '../layout/orbit.ts';

describe('what a change altered, thing by thing', () => {
  it('says which panels a tree placed, took off and gave other options, each in its site and a bench by its view', () => {
    const before = row([component('bench'), component('signals'), component('camera', 'camera:top')]);
    const after = column([component('bench', undefined, {}, { camera: 'inspect' }), component('bench', 'close'), component('signals', undefined, {}, undefined, 'bench-b')]);
    expect(treeChanged(before, after, 'bench-a')).toEqual([
      { site: 'bench-a', view: 'default', panel: 'bench', said: 'camera is now "inspect"' },
      { site: 'bench-a', view: 'close', panel: 'bench close', said: 'placed on the screen' },
      { site: 'bench-b', panel: 'signals', said: 'placed on the screen' },
      { site: 'bench-a', panel: 'signals', said: 'taken off the screen' },
      { site: 'bench-a', panel: 'camera camera:top', said: 'taken off the screen' },
    ]);
    // A component that names no site is the first site's: naming it changes nothing.
    expect(treeChanged(row([component('bench'), component('signals')]), column([component('signals', undefined, {}, undefined, 'bench-a'), component('bench')]), 'bench-a')).toEqual([{ said: 'the panels are arranged anew' }]);
    // A bench view that names no camera looks through its own, and a tree that is set comes back with it named: that alone is no change to the view.
    const named = column([component('signals'), component('bench', undefined, {}, { camera: 'main' }), component('bench', 'close', {}, { camera: 'close' })]);
    expect(treeChanged(row([component('bench'), component('bench', 'close'), component('signals')]), named, 'bench-a')).toEqual([{ said: 'the panels are arranged anew' }]);
    // The same tree with the cameras left unsaid shows the same screen: nothing changed. A view given another camera than its own did.
    expect(treeChanged(named, column([component('signals'), component('bench'), component('bench', 'close')]), 'bench-a')).toEqual([]);
    expect(treeChanged(named, column([component('signals'), component('bench', undefined, {}, { camera: 'main' }), component('bench', 'close', {}, { camera: 'main' })]), 'bench-a')).toEqual([
      { site: 'bench-a', view: 'close', panel: 'bench close', said: 'camera is now "main"' },
    ]);
  });

  it('says what was said anew of a bench: each robot and camera, field by field, and the links', () => {
    const before: BenchConfig = { ...EMPTY_BENCH, things: { 'bus:5A00000001': { label: 'Arm', hidden: true } }, cameras: { 'camera:top': { label: 'Top' } } };
    const after: BenchConfig = { ...EMPTY_BENCH, things: { 'bus:5A00000001': { label: 'Lamp' }, 'bus:5A00000002': { role: 'leader' } }, cameras: {}, links: [{ from: 'bus:5A00000002', to: 'bus:5A00000001' }] };
    expect(benchChanged(before, after)).toEqual([
      { robot: 'bus:5A00000001', said: 'label is now "Lamp", hidden no longer said' },
      { robot: 'bus:5A00000002', said: 'role is now "leader"' },
      { camera: 'camera:top', said: 'what was said of it is taken back' },
      { said: 'the links are now bus:5A00000002 to bus:5A00000001' },
    ]);
    expect(benchChanged(after, after)).toEqual([]);
    // Whoever knows a better name for a robot or a camera than its key gives it: the things and the links are named by it.
    const named = (key: string): string => ({ 'bus:5A00000001': 'Lamp', 'camera:top': 'Top' })[key] ?? key;
    expect(benchChanged(before, after, named)).toEqual([
      { robot: 'Lamp', said: 'label is now "Lamp", hidden no longer said' },
      { robot: 'bus:5A00000002', said: 'role is now "leader"' },
      { camera: 'Top', said: 'what was said of it is taken back' },
      { said: 'the links are now bus:5A00000002 to Lamp' },
    ]);
  });

  it('says what became of a site\'s lanes by what the lanes show, one or several, and of lanes there are none of', () => {
    expect(lanesSaid(['Lamp shoulder'], 'pinned')).toBe('Lamp shoulder is pinned as a lane');
    expect(lanesSaid(['Lamp shoulder', 'Lamp elbow · current'], 'pinned')).toBe('Lamp shoulder and Lamp elbow · current are pinned as lanes');
    expect(lanesSaid(['Lamp shoulder'], 'unpinned')).toBe('Lamp shoulder is no longer a lane');
    expect(lanesSaid(['Lamp shoulder', 'Lamp elbow', 'cpu[0].usage'], 'unpinned')).toBe('Lamp shoulder, Lamp elbow and cpu[0].usage are no longer lanes');
    expect(lanesSaid(['Lamp shoulder', 'Lamp elbow'], 'said')).toBe('the lanes are as said: Lamp shoulder and Lamp elbow');
    expect(lanesSaid([], 'said')).toBe('no lane is pinned, as said');
    expect(lanesSaid(['Lamp shoulder', 'Lamp elbow'], 'automatic')).toBe("the lanes are the console's choice again: Lamp shoulder and Lamp elbow, which moved the most");
    expect(lanesSaid([], 'automatic')).toBe("the lanes are the console's choice again: it pins the signals that move the most once it has seen enough of the station");
    expect(lanesSaid(['Lamp shoulder'], 'chosen')).toBe('the console pinned Lamp shoulder, which moved the most');
  });

  it('knows how long the robots glide to where they were put: the longest of them, and none for one put on something else or hidden', () => {
    const robot = (key: string, x: number, more: Record<string, unknown> = {}) => ({ key, hidden: false, place: placeOf({ at: { x, y: 0, z: 0 } }), ...more });
    const bench = (...robots: unknown[]): ResolvedBench => ({ robots }) as unknown as ResolvedBench;
    // A metre along the bench: the least a glide takes, and half a second more.
    expect(benchGlideMs(bench(robot('a', 0)), bench(robot('a', 1)))).toBe(GLIDE_MS.least + GLIDE_MS.perMetre);
    expect(benchGlideMs(bench(robot('a', 0), robot('b', 0)), bench(robot('a', 0.2), robot('b', 1)))).toBe(GLIDE_MS.least + GLIDE_MS.perMetre);
    expect(benchGlideMs(bench(robot('a', 0)), bench(robot('a', 0)))).toBe(0);
    expect(benchGlideMs(bench(robot('a', 0)), bench(robot('a', 1, { hidden: true })))).toBe(0);
    expect(benchGlideMs(bench(robot('a', 0)), bench({ ...robot('a', 1), place: placeOf({ on: 'bus:5A00000002', at: { x: 1, y: 0, z: 0 } }) }))).toBe(0);
    // One the bench did not have before is stood there at once.
    expect(benchGlideMs(bench(), bench(robot('a', 1)))).toBe(0);
  });

  it('says an orbit in a few words', () => {
    expect(orbitSaid(defaultOrbit())).toMatch(/^holds one viewpoint/);
    const walk = parseOrbit({ points: ['front', 'right'], dwell: 4, travel: 3, repeat: 'once' });
    expect(orbitSaid(walk)).toBe('walks 2 viewpoints (front, right), 3 s between them and 4 s on each, once');
  });
});
