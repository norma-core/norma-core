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
    // A component that names no site is the first site's: naming it changes nothing, and the two that went from a row to a column both moved.
    expect(treeChanged(row([component('bench'), component('signals')]), column([component('signals', undefined, {}, undefined, 'bench-a'), component('bench')]), 'bench-a')).toEqual([
      { site: 'bench-a', panel: 'signals', said: 'moved above view default' },
      { site: 'bench-a', view: 'default', panel: 'bench', said: 'moved below panel signals' },
    ]);
    // A bench view that names no camera looks through its own, and a tree that is set comes back with it named: that alone is no change to the view.
    const named = column([component('signals'), component('bench', undefined, {}, { camera: 'main' }), component('bench', 'close', {}, { camera: 'close' })]);
    expect(treeChanged(row([component('bench'), component('bench', 'close'), component('signals')]), named, 'bench-a')).toEqual([
      { site: 'bench-a', panel: 'signals', said: 'moved above view default' },
      { site: 'bench-a', view: 'default', panel: 'bench', said: 'moved below panel signals and above view close' },
      { site: 'bench-a', view: 'close', panel: 'bench close', said: 'moved below view default' },
    ]);
    // The same tree with the cameras left unsaid shows the same screen: nothing changed. A view given another camera than its own did.
    expect(treeChanged(named, column([component('signals'), component('bench'), component('bench', 'close')]), 'bench-a')).toEqual([]);
    expect(treeChanged(named, column([component('signals'), component('bench', undefined, {}, { camera: 'main' }), component('bench', 'close', {}, { camera: 'main' })]), 'bench-a')).toEqual([
      { site: 'bench-a', view: 'close', panel: 'bench close', said: 'camera is now "main"' },
    ]);
  });

  it('says each panel that moved among the others, and no other: the fewest that stand elsewhere, not those beside one placed or taken off', () => {
    const [bench, signals, timeline] = [component('bench'), component('signals'), component('timeline')];
    // One panel taken from the front of a row to its end moved; the two it passed did not.
    expect(treeChanged(row([bench, signals, timeline]), row([signals, timeline, bench]), 'bench-a')).toEqual([{ site: 'bench-a', view: 'default', panel: 'bench', said: 'moved right of panel timeline' }]);
    // Two that changed places both moved, each said beside what it stands beside now.
    expect(treeChanged(row([bench, signals, timeline]), row([signals, bench, timeline]), 'bench-a')).toEqual([
      { site: 'bench-a', panel: 'signals', said: 'moved left of view default' },
      { site: 'bench-a', view: 'default', panel: 'bench', said: 'moved right of panel signals and left of panel timeline' },
    ]);
    // A panel taken off leaves the others standing alike: none of them moved.
    expect(treeChanged(column([bench, signals, timeline]), column([bench, timeline]), 'bench-a')).toEqual([{ site: 'bench-a', panel: 'signals', said: 'taken off the screen' }]);
    // A picture put beside the traces moved; the bench it left alone in its row stands where it stood among the rest.
    const picture = component('camera', 'camera:1');
    expect(treeChanged(column([row([bench, picture]), signals, timeline]), column([bench, row([signals, picture]), timeline]), 'bench-a')).toEqual([
      { site: 'bench-a', panel: 'camera camera:1', said: 'moved right of panel signals' },
    ]);
    // A panel put beside a row or a column stands beside all of it, which is named by what is in it; one in a row is said beside the others of its row.
    expect(treeChanged(row([column([bench, signals]), timeline]), column([timeline, row([bench, signals])]), 'bench-a')).toEqual([
      { site: 'bench-a', panel: 'timeline', said: 'moved above the row of view default and panel signals' },
      { site: 'bench-a', view: 'default', panel: 'bench', said: 'moved left of panel signals' },
      { site: 'bench-a', panel: 'signals', said: 'moved right of view default' },
    ]);
  });

  it('says a panel moved whose neighbours changed where too many moved to find the fewest', () => {
    const pictures = Array.from({ length: 16 }, (_, index) => component('camera', `camera:${index + 1}`));
    const moved = treeChanged(row(pictures), row([...pictures].reverse()), 'bench-a');
    expect(moved).toHaveLength(16);
    expect(moved[0]).toEqual({ site: 'bench-a', panel: 'camera camera:16', said: 'moved left of panel camera camera:15' });
  });

  it("says a panel put in another site's part of the screen, with the share it was given, in one entry", () => {
    const site = (id: string, ...nodes: ReturnType<typeof component>[]) => nodes.map((node) => ({ ...node, component: { ...node.component, site: id } }));
    const [benchA, thermal, timelineA] = site('bench-a', component('bench'), component('thermal', 'thermal:1'), component('timeline'));
    const [signalsB, timelineB] = site('bench-b', component('signals'), component('timeline'));
    const before = row([column([benchA, thermal, timelineA]), column([signalsB, timelineB])]);
    const after = row([column([benchA, timelineA]), column([row([signalsB, { ...thermal, weight: 2 }]), timelineB])]);
    expect(treeChanged(before, after, 'bench-a')).toEqual([
      { site: 'bench-a', panel: 'thermal thermal:1', said: "moved right of bench-b's panel signals in bench-b's part of the screen, its share is now 2 (was 1)" },
    ]);
  });

  it('says a panel whose share or least size changed, and nothing of what shows the same screen', () => {
    const traces = component('signals');
    const before = column([component('bench'), traces, component('timeline', undefined, { weight: 0.15, min: 120 })]);
    expect(treeChanged(before, column([component('bench'), traces, component('timeline', undefined, { weight: 0.6 })]), 'bench-a')).toEqual([
      { site: 'bench-a', panel: 'timeline', said: 'its share is now 0.6 (was 0.15), its least size is now none (was 120 px)' },
    ]);
    expect(treeChanged(before, column([component('bench', undefined, { min: 200 }), traces, before.children[2]!]), 'bench-a')).toEqual([
      { site: 'bench-a', view: 'default', panel: 'bench', said: 'its least size is now 200 px (was none)' },
    ]);
    // A weight of one, a least size of none and the gap the screen leaves anyway are what is left unsaid; the whole screen's share and that of a node alone divide nothing.
    const plain = column([component('bench'), row([component('signals')])]);
    const written = column([component('bench', undefined, { weight: 1, min: 0 }), row([component('signals', undefined, { weight: 3 })], { weight: 1 })], { gap: 12, weight: 5 });
    expect(treeChanged(plain, written, 'bench-a')).toEqual([]);
    // Where only a row or a column was given other room, no panel moved or was given another share of its own.
    expect(treeChanged(row([column([component('bench'), traces], { weight: 2 }), component('timeline')]), row([column([component('bench'), traces]), component('timeline')]), 'bench-a')).toEqual([
      { said: 'the panels are arranged anew' },
    ]);
  });

  it('says a panel given other options, moved and given another share in one entry', () => {
    expect(treeChanged(row([component('bench'), component('signals')]), row([component('signals'), component('bench', undefined, { weight: 2 }, { camera: 'inspect' })]), 'bench-a')).toEqual([
      { site: 'bench-a', panel: 'signals', said: 'moved left of view default' },
      { site: 'bench-a', view: 'default', panel: 'bench', said: 'camera is now "inspect", moved right of panel signals, its share is now 2 (was 1)' },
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
