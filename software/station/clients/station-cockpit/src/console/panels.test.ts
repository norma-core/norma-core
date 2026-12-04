import { describe, expect, it } from 'vitest';
import { meantBySharedTitle, panelCalled, panelsOf, type Panel } from './panels.ts';
import { placeTree, type SiteInput } from '../hud/scene.ts';
import { column, component, row } from '../layout/tree.ts';

/** What a site shows, as far as a panel's title and whether it draws are read off it. */
function sight(id: string, has: Partial<Pick<SiteInput, 'robots' | 'cameras' | 'thermals' | 'lanes' | 'timeline' | 'components'>> = {}): SiteInput {
  return {
    id,
    label: `${id}.lan`,
    status: { word: 'live', tone: 'live', fps: null, rttMs: null, frames: 0, label: '' },
    clockOffsetMs: null,
    lanes: has.lanes ?? [{ key: 'usage', label: 'cpu usage', color: 0, valueText: '', rangeText: '', hasTrace: true }],
    traces: new Float32Array(0),
    robots: has.robots ?? [],
    cameras: has.cameras ?? [],
    thermals: has.thermals ?? [],
    timeline: has.timeline === undefined ? { axis: { startMs: 0, endMs: 1 }, activity: new Uint8Array(0), families: new Uint8Array(0), startups: [], window: { startMs: 0, endMs: 1 }, follow: true, cursorMs: null, loading: false } : has.timeline,
    components: has.components ?? [],
  };
}

const ARM = 'bus:5A00000001';
/** One site with a bench in two views, an arm in a tile of its own and in a panel of its readings, two cameras, a thermal camera, the traces and a timeline. */
const tree = column([
  row([component('bench'), component('bench', 'close'), component('robot', ARM)]),
  row([component('camera', 'camera:top'), component('camera', 'camera:wrist'), component('thermal', 'camera:heat'), component('servo-panel', ARM)]),
  component('signals'),
  component('timeline'),
  component('recordings'),
]);
const shown = [
  sight('bench-a', {
    robots: [{ id: ARM, label: 'Lamp', pose: null }],
    cameras: [
      { key: 'camera:top', label: 'Top camera' },
      { key: 'camera:wrist', label: 'Wrist' },
    ],
    thermals: [{ key: 'camera:heat', label: 'Heat', note: null, palette: 'iron', held: false, picture: null }],
    components: [{ kind: 'servo-panel', key: ARM, title: 'Lamp', parts: component('readout'), signals: [] }],
  }),
];
const placed = placeTree(1600, 1000, tree);
const panels = panelsOf(tree, placed, shown, ['bench-a']);
const named = (found: ReturnType<typeof panelCalled>): string => ('panel' in found ? found.panel.name : found.problem);

describe('the panels of the screen, as a call names one', () => {
  it('lists every panel the tree places, with what it is called, the title it shows and where the screen has it', () => {
    expect(panels.map((panel) => [panel.name, panel.title])).toEqual([
      ['bench', undefined],
      ['bench close', undefined],
      [`robot ${ARM}`, 'Lamp'],
      ['camera camera:top', 'Top camera'],
      ['camera camera:wrist', 'Wrist'],
      ['thermal camera:heat', 'Heat'],
      [`servo-panel ${ARM}`, 'Lamp'],
      ['signals', undefined],
      ['timeline', undefined],
      ['recordings', 'RECORDINGS'],
    ]);
    // Each has the rectangle the scene gave it, its site, and its kind and key apart.
    expect(panels[1]).toEqual({ site: 'bench-a', kind: 'bench', key: 'close', name: 'bench close', rect: placed[1]!.rect, empty: null });
    expect(panels.every((panel) => panel.rect !== null && panel.empty === null && panel.site === 'bench-a')).toBe(true);
    // Before any scene is built there is no rectangle, no title, and nothing said of what a panel draws.
    expect(panelsOf(tree, [], [], ['bench-a']).map((panel) => [panel.name, panel.title, panel.rect, panel.empty])).toEqual(panels.map((panel) => [panel.name, undefined, null, null]));
    // A component the tree names twice is one panel, the first; one in a site the console does not show is none.
    const twice = row([component('bench'), component('bench'), component('timeline', undefined, {}, undefined, 'gone')]);
    expect(panelsOf(twice, placeTree(800, 600, twice), [sight('bench-a')], ['bench-a']).map((panel) => panel.name)).toEqual(['bench']);
    // A console with no site has no panel.
    expect(panelsOf(tree, placed, [], [])).toEqual([]);
  });

  it('says what a panel holds and does not show where the arrangement comes to rest: lanes it does not draw, or a size under its kind\'s least', () => {
    // Catches what three agents met on the real bench: a pinned lane hidden (7 lanes, 6 drawn), and a panel landed too small to show anything; no read said so.
    const lanes = ['cpu 0', 'cpu 1', 'cpu 2', 'cpu 3', 'cpu 4', 'cpu 5', 'cpu 6'];
    const room = { width: 1600, height: 1000, lanes: () => lanes };
    // The traces in a narrow column: two lanes stacked, and no room across for a second column.
    const narrow = row([component('bench', undefined, { weight: 3 }), column([component('signals'), component('timeline', undefined, { weight: 4 })])]);
    const traces = panelsOf(narrow, [], [sight('bench-a')], ['bench-a'], room);
    expect(traces.map((panel) => [panel.name, panel.short])).toEqual([
      ['bench', undefined],
      ['signals', 'it draws 2 of its 7 lanes, so "cpu 2", "cpu 3", "cpu 4", "cpu 5", "cpu 6" are not shown; all 7 need 532 px of height at its width, and it has 178'],
      ['timeline', undefined],
    ]);
    // A row given little height: the layout keeps a kind's least along the way a split divides, not across it.
    const squeezed = column([component('bench', undefined, { weight: 20 }), row([component('camera', 'camera:top'), component('timeline')])]);
    const small = panelsOf(squeezed, [], [sight('bench-a', { cameras: [{ key: 'camera:top', label: 'Top camera' }] })], ['bench-a'], room);
    expect(small.map((panel) => [panel.name, panel.short])).toEqual([
      ['bench', undefined],
      ['camera camera:top', 'it is 766 × 42 px, under the 160 × 120 a camera panel needs'],
      ['timeline', 'it is 766 × 42 px, under the 320 × 150 a timeline panel needs'],
    ]);
    // It is judged where the screen comes to rest, whatever the scene last placed; a panel that draws nothing is said to, and no more.
    expect(panelsOf(squeezed, placeTree(1600, 1000, narrow), [sight('bench-a')], ['bench-a'], room).find((panel) => panel.kind === 'camera')).toMatchObject({ empty: 'the site shows no camera camera:top' });
    expect(panelsOf(squeezed, [], [sight('bench-a')], ['bench-a'], room).find((panel) => panel.kind === 'camera')!.short).toBeUndefined();
    // With no size to judge at, nothing is said.
    expect(panelsOf(squeezed, [], [], ['bench-a'], { ...room, width: 0, height: 0 }).every((panel) => panel.short === undefined)).toBe(true);
    expect(panels.every((panel) => panel.short === undefined)).toBe(true);
  });

  it('says why a panel shows nothing, where the scene draws nothing in it', () => {
    const bare = panelsOf(tree, placed, [sight('bench-a', { lanes: [], timeline: null })], ['bench-a']);
    expect(Object.fromEntries(bare.map((panel) => [panel.name, panel.empty]))).toEqual({
      bench: null,
      'bench close': null,
      [`robot ${ARM}`]: `the site shows no robot ${ARM}`,
      'camera camera:top': 'the site shows no camera camera:top',
      'camera camera:wrist': 'the site shows no camera camera:wrist',
      'thermal camera:heat': 'the site shows no thermal camera camera:heat',
      [`servo-panel ${ARM}`]: `the site has no servo-panel ${ARM} to draw`,
      signals: 'no signal is shown as a lane',
      timeline: 'the site has no recording to show yet',
      recordings: null,
    });
    // What is not drawn has no title to be called by.
    expect(bare.filter((panel) => panel.title !== undefined).map((panel) => panel.name)).toEqual(['recordings']);
  });

  it('finds a panel as a receipt names it, by the title it shows, and by its kind where the site has one', () => {
    // As a receipt and the line drawing name it: its kind and its key.
    expect(named(panelCalled('bench close', undefined, panels, ['bench-a']))).toBe('bench close');
    expect(named(panelCalled('camera camera:top', 'bench-a', panels, ['bench-a']))).toBe('camera camera:top');
    // The unkeyed bench is `bench` exactly, though the site has two benches.
    expect(named(panelCalled('bench', undefined, panels, ['bench-a']))).toBe('bench');
    // By its title, exactly; and failing that without regard to case.
    expect(named(panelCalled('Top camera', undefined, panels, ['bench-a']))).toBe('camera camera:top');
    expect(named(panelCalled('top CAMERA', undefined, panels, ['bench-a']))).toBe('camera camera:top');
    expect(named(panelCalled('  Wrist ', undefined, panels, ['bench-a']))).toBe('camera camera:wrist');
    expect(named(panelCalled('recordings', undefined, panels, ['bench-a']))).toBe('recordings');
    // An exact title is taken before one that differs only by case.
    const cased: Panel[] = [
      { site: 'bench-a', kind: 'camera', key: 'camera:a', name: 'camera camera:a', title: 'Top', rect: null, empty: null },
      { site: 'bench-a', kind: 'camera', key: 'camera:b', name: 'camera camera:b', title: 'TOP', rect: null, empty: null },
    ];
    expect(named(panelCalled('TOP', undefined, cased, ['bench-a']))).toBe('camera camera:b');
    expect(named(panelCalled('top', undefined, cased, ['bench-a']))).toBe('more than one panel on site bench-a is called "top"; name it by its kind and key: camera camera:a, camera camera:b');
    // By its kind alone, where the site has one panel of that kind.
    expect(named(panelCalled('timeline', undefined, panels, ['bench-a']))).toBe('timeline');
    expect(named(panelCalled('thermal', undefined, panels, ['bench-a']))).toBe('thermal camera:heat');
    expect(named(panelCalled('robot', undefined, panels, ['bench-a']))).toBe(`robot ${ARM}`);
    // A keyed bench alone on its site is found by `bench` too.
    const one = row([component('bench', 'close'), component('timeline')]);
    expect(named(panelCalled('bench', undefined, panelsOf(one, placeTree(800, 600, one), [sight('bench-a')], ['bench-a']), ['bench-a']))).toBe('bench close');
  });

  it('refuses what fits two panels with each by its kind and key, and what fits none with what the panels are called', () => {
    // A robot's tile and a panel of its readings both show the robot's name.
    expect(panelCalled('Lamp', undefined, panels, ['bench-a'])).toEqual({ problem: `more than one panel on site bench-a is called "Lamp"; name it by its kind and key: robot ${ARM}, servo-panel ${ARM}` });
    // The choice among panels that share a title is made in one place, and is to refuse.
    expect(meantBySharedTitle(panels.filter((panel) => panel.title === 'Lamp'))).toBeNull();
    // A kind the site has two of.
    expect(panelCalled('camera', undefined, panels, ['bench-a'])).toEqual({ problem: 'site bench-a has 2 panels of kind "camera"; name one by its kind and key: camera camera:top, camera camera:wrist' });
    // What fits none is answered with what there is, each with its title where it shows one. A bench view is no panel by its key alone.
    expect(panelCalled('close', undefined, panels, ['bench-a'])).toEqual({
      problem: `there is no panel "close" on site bench-a; its panels are bench, bench close, robot ${ARM} (Lamp), camera camera:top (Top camera), camera camera:wrist (Wrist), thermal camera:heat (Heat), servo-panel ${ARM} (Lamp), signals, timeline, recordings (RECORDINGS)`,
    });
    // What is no name at all says how a panel is called.
    for (const said of [undefined, null, '', '   ', 7, { kind: 'bench' }]) {
      expect(named(panelCalled(said, undefined, panels, ['bench-a'])), JSON.stringify(said)).toContain('is no panel: a panel is called as a receipt and the line drawing name it');
    }
    expect(panelCalled('bench', undefined, [], [])).toEqual({ problem: 'the console shows no site, and so no panel' });
  });

  it('looks in the site named, and in the first where none is', () => {
    const two = row([component('bench'), component('timeline'), component('bench', undefined, {}, undefined, 'bench-b'), component('camera', 'camera:top', {}, undefined, 'bench-b')]);
    const both = panelsOf(two, placeTree(1600, 1000, two), [sight('bench-a'), sight('bench-b', { cameras: [{ key: 'camera:top', label: 'Top camera' }] })], ['bench-a', 'bench-b']);
    expect(both.map((panel) => `${panel.site}: ${panel.name}`)).toEqual(['bench-a: bench', 'bench-a: timeline', 'bench-b: bench', 'bench-b: camera camera:top']);
    const found = panelCalled('bench', 'bench-b', both, ['bench-a', 'bench-b']);
    expect('panel' in found && found.panel.site).toBe('bench-b');
    const first = panelCalled('bench', undefined, both, ['bench-a', 'bench-b']);
    expect('panel' in first && first.panel.site).toBe('bench-a');
    // A panel of another site than the first is not found by leaving the site out, and the refusal says where it is.
    expect(panelCalled('Top camera', undefined, both, ['bench-a', 'bench-b'])).toEqual({
      problem: 'there is no panel "Top camera" on site bench-a; its panels are bench, timeline; site bench-b has one called that: name the site, as "site"',
    });
    expect(named(panelCalled('Top camera', 'bench-b', both, ['bench-a', 'bench-b']))).toBe('camera camera:top');
    // Named in a site, it is looked for there and nowhere else.
    expect(panelCalled('timeline', 'bench-b', both, ['bench-a', 'bench-b'])).toEqual({ problem: 'there is no panel "timeline" on site bench-b; its panels are bench, camera camera:top (Top camera)' });
    expect(panelCalled('bench', 'bench-c', both, ['bench-a', 'bench-b'])).toEqual({ problem: 'there is no site "bench-c"; the console shows several: bench-a, bench-b' });
  });
});
