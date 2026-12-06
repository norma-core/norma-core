import { describe, expect, it } from 'vitest';
import { benchViewsOf, drawnSaid, frustumsOf, type FrustumSite, type FrustumView } from './frustums.ts';
import type { LayoutNode } from './tree.ts';

const view = (name: string, camera: string, frustums: unknown = null): FrustumView => ({ view: name, camera, frustums });

const site = (views: FrustumView[], extra: Partial<FrustumSite> = {}): FrustumSite => ({
  id: 'bench-a',
  views,
  cameras: [...new Set(views.map((entry) => entry.camera))].map((name) => ({ name })),
  stations: [],
  ...extra,
});

describe('what a view draws by way of frustums', () => {
  it('draws nothing where it asks for none, and for a view the site has not', () => {
    const at = site([view('default', 'main'), view('top', 'top')]);
    expect(frustumsOf('default', at)).toEqual({ drawn: [], undrawn: [] });
    expect(frustumsOf('nowhere', at)).toEqual({ drawn: [], undrawn: [] });
  });

  it('takes "all" as the site\'s other views, in the tree\'s order', () => {
    const at = site([view('default', 'main'), view('top', 'top', 'all'), view('close', 'main')]);
    expect(frustumsOf('top', at).drawn).toEqual([
      { view: 'default', camera: 'main', eyeKept: true },
      { view: 'close', camera: 'main', eyeKept: true },
    ]);
  });

  it('says that "all" on a site\'s only view draws nothing, and why', () => {
    // Catches the trial's silence: a view asked for every frustum on a site with one view was told it was done, and drew none.
    expect(frustumsOf('default', site([view('default', 'main', 'all')]))).toEqual({
      drawn: [],
      undrawn: [
        {
          asked: 'all',
          kind: 'alone',
          why: '"all" is the site\'s other views, and site bench-a has no view but default: a view never draws its own frustum, which is the whole of what it shows',
        },
      ],
    });
  });

  it('names a view by its own name or by its camera, once however often', () => {
    const at = site([view('default', 'main'), view('close', 'main'), view('top', 'above', ['main', 'close', 'default'])]);
    expect(frustumsOf('top', at)).toEqual({
      drawn: [
        { view: 'default', camera: 'main', eyeKept: true },
        { view: 'close', camera: 'main', eyeKept: true },
      ],
      undrawn: [],
    });
  });

  it('draws nothing of itself, of a camera only it looks through, or of a camera no view looks through', () => {
    const at = site([view('default', 'main', ['default', 'main', 'spare'])], { cameras: [{ name: 'main' }, { name: 'spare' }] });
    expect(frustumsOf('default', at).drawn).toEqual([]);
    expect(frustumsOf('default', at).undrawn.map((one) => [one.asked, one.kind])).toEqual([
      ['default', 'own'],
      ['main', 'unused'],
      ['spare', 'unused'],
    ]);
    expect(frustumsOf('default', at).undrawn[1]!.why).toBe('no other view looks through camera main: default does, and a view never draws its own frustum, which is the whole of what it shows');
    expect(frustumsOf('default', at).undrawn[2]!.why).toBe("no view looks through camera spare: a view camera's frustum is that of a view that looks through it");
  });

  it('draws the frustum of another view that shares its camera', () => {
    const at = site([view('default', 'main', ['main']), view('close', 'main')]);
    expect(frustumsOf('default', at)).toEqual({ drawn: [{ view: 'close', camera: 'main', eyeKept: true }], undrawn: [] });
  });

  it('keeps in frame the eye of a view that draws no view\'s frustum, and of no view that does', () => {
    // Two views cannot each stand back far enough to show where the other stands: asked of both, each went on standing
    // back for the other. A station camera's frustum keeps no eye, so a view that draws only those is kept like any.
    const stations = [{ key: 'camera:1', label: 'Camera 1', undrawn: null }];
    const at = site([view('default', 'main', 'all'), view('top', 'above', 'all'), view('close', 'near', ['Camera 1'])], { stations });
    expect(frustumsOf('default', at).drawn).toEqual([
      { view: 'top', camera: 'above', eyeKept: false },
      { view: 'close', camera: 'near', eyeKept: true },
    ]);
    expect(frustumsOf('top', at).drawn).toEqual([
      { view: 'default', camera: 'main', eyeKept: false },
      { view: 'close', camera: 'near', eyeKept: true },
    ]);
  });

  it('draws a station camera on the bench by its label or its key, and says why of one it does not draw', () => {
    const stations = [
      { key: 'camera:1', label: 'Camera 1', undrawn: null },
      { key: 'camera:2', label: 'Camera 2', undrawn: 'it is placed nowhere, so the bench does not draw it (bench.place places it)' },
    ];
    const at = (frustums: unknown) => site([view('default', 'main', frustums)], { stations });
    expect(frustumsOf('default', at(['camera 1'])).drawn).toEqual([{ station: 'camera:1', label: 'Camera 1' }]);
    expect(frustumsOf('default', at(['camera:1', 'Camera 1'])).drawn).toEqual([{ station: 'camera:1', label: 'Camera 1' }]);
    expect(frustumsOf('default', at(['Camera 2'])).undrawn).toEqual([
      { asked: 'Camera 2', kind: 'off bench', why: 'the bench draws no frustum of station camera "Camera 2": it is placed nowhere, so the bench does not draw it (bench.place places it)' },
    ]);
  });

  it('draws no frustum of the station camera the view looks through', () => {
    const at = site([view('default', 'main', ['Camera 1'])], { cameras: [{ name: 'main', through: 'camera:1' }], stations: [{ key: 'camera:1', label: 'Camera 1', undrawn: null }] });
    expect(frustumsOf('default', at).undrawn).toEqual([
      { asked: 'Camera 1', kind: 'through', why: 'default looks through station camera Camera 1: a view never draws its own frustum, which is the whole of what it shows' },
    ]);
  });

  it('refuses a label two station cameras share, with their keys', () => {
    const stations = [
      { key: 'camera:1', label: 'Wrist', undrawn: null },
      { key: 'camera:2', label: 'Wrist', undrawn: null },
    ];
    expect(frustumsOf('default', site([view('default', 'main', ['Wrist'])], { stations })).undrawn).toEqual([
      { asked: 'Wrist', kind: 'ambiguous', why: 'more than one station camera on site bench-a is called "Wrist"; name it by its key: camera:1 (Wrist), camera:2 (Wrist)' },
    ]);
  });

  it('says a name that is nothing of the site, with what there is to name', () => {
    expect(frustumsOf('default', site([view('default', 'main', ['close'])])).undrawn).toEqual([
      {
        asked: 'close',
        kind: 'unknown',
        why: 'site bench-a has no view or view camera "close"; a frustum is of one of the site\'s views (default), of a camera they may look through (main), or of a station camera on the bench',
      },
    ]);
  });

  it('says what is no way to ask at all', () => {
    expect(frustumsOf('default', site([view('default', 'main', 42)])).undrawn).toEqual([{ asked: '42', kind: 'form', why: '"frustums" is "all", a list of view or camera names, or null' }]);
    expect(frustumsOf('default', site([view('default', 'main', [7])])).undrawn.map((one) => one.kind)).toEqual(['form']);
  });
});

describe('the bench views of a tree', () => {
  it('gives each view of a site its camera and what it asks for, the first site\'s where none is named', () => {
    const tree: LayoutNode = {
      axis: 'row',
      children: [
        { component: { kind: 'bench' } },
        { component: { kind: 'bench', key: 'top', options: { camera: 'above', frustums: 'all' } } },
        { component: { kind: 'bench', site: 'bench-b', key: 'far' } },
        { component: { kind: 'timeline' } },
      ],
    };
    expect(benchViewsOf(tree, 'bench-a', 'bench-a')).toEqual([
      { view: 'default', camera: 'main', frustums: null },
      { view: 'top', camera: 'above', frustums: 'all' },
    ]);
    expect(benchViewsOf(tree, 'bench-b', 'bench-a')).toEqual([{ view: 'far', camera: 'far', frustums: null }]);
  });
});

describe('what a view draws, in words', () => {
  it('says the views with their cameras, then the station cameras', () => {
    expect(drawnSaid([{ view: 'default', camera: 'main', eyeKept: true }])).toBe('view default (through camera main)');
    expect(
      drawnSaid([
        { view: 'default', camera: 'main', eyeKept: true },
        { view: 'close', camera: 'near', eyeKept: true },
        { station: 'camera:1', label: 'Camera 1' },
      ]),
    ).toBe('views default (through camera main) and close (through camera near), and of station camera Camera 1');
    expect(drawnSaid([{ station: 'camera:1', label: 'Camera 1' }])).toBe('station camera Camera 1');
  });

  it('says whose eye is not kept in frame, and why', () => {
    expect(drawnSaid([{ view: 'top', camera: 'above', eyeKept: false }])).toBe('view top (through camera above), without keeping the eye of top in frame: it draws frustums itself');
    expect(
      drawnSaid([
        { view: 'top', camera: 'above', eyeKept: false },
        { view: 'close', camera: 'near', eyeKept: true },
        { view: 'far', camera: 'far', eyeKept: false },
      ]),
    ).toBe('views top (through camera above), close (through camera near) and far (through camera far), without keeping the eye of top and far in frame: they draw frustums themselves');
  });
});
