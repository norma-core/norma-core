import { describe, expect, it } from 'vitest';
import { defaultTree, picturesShare, TIMELINE_HEIGHT } from './default.ts';
import { KINDS, addKind, kindOf, library, problemsPlacing, removeKind } from './kinds.ts';
import { kindSaid } from './custom.ts';
import { applyEdit } from './edits.ts';
import {
  component,
  componentsOf,
  describeComponent,
  divide,
  duplicatesOf,
  identityOf,
  inSite,
  isComponent,
  parseTree,
  resolveTree,
  row,
  column,
  sketchTree,
  targeted,
  treeToJson,
  withShare,
  without,
  type ComponentRef,
  type LayoutNode,
  type Split,
} from './tree.ts';

const whole = { x: 0, y: 0, w: 1000, h: 800 };
const rectOf = (placed: { component: ComponentRef; rect: { x: number; y: number; w: number; h: number } }, kind: string) =>
  placed.component.kind === kind ? [placed.rect.x, placed.rect.y, placed.rect.w, placed.rect.h] : null;
const rounded = (placed: ReturnType<typeof resolveTree>) => placed.map((one) => [describeComponent(one.component), one.rect.x, one.rect.y, one.rect.w, one.rect.h].map((value) => (typeof value === 'number' ? Math.round(value) : value)) as [string, number, number, number, number]);

describe('dividing a length by weights', () => {
  it('gives each its share, to the pixel', () => {
    expect(divide(300, [{ weight: 1, min: 0 }, { weight: 2, min: 0 }])).toEqual([100, 200]);
    expect(divide(100, [{ weight: 0, min: 0 }, { weight: 0, min: 0 }])).toEqual([50, 50]);
  });

  it('gives a minimum its due, and takes it from the others in proportion', () => {
    // A timeline that wants 190 of a thousand against a main area seven times its weight.
    expect(divide(1000, [{ weight: 1, min: 0 }, { weight: 0.15, min: 190 }])).toEqual([810, 190]);
    expect(divide(1000, [{ weight: 3, min: 0 }, { weight: 1, min: 400 }])).toEqual([600, 400]);
  });

  it('shares alike what there is when there is not enough for every minimum', () => {
    expect(divide(100, [{ weight: 1, min: 150 }, { weight: 1, min: 150 }])).toEqual([50, 50]);
  });

  it('gives nothing where there is nothing', () => {
    expect(divide(0, [{ weight: 1, min: 0 }, { weight: 1, min: 0 }])).toEqual([0, 0]);
    expect(divide(100, [])).toEqual([]);
  });
});

describe('a tree of station', () => {
  it('gives a lone component the whole of its rectangle', () => {
    expect(resolveTree(component('bench'), whole)).toEqual([{ component: { kind: 'bench' }, rect: whole }]);
  });

  it('lays a row out beside and a column one under the other, with a gap between', () => {
    const tree = row([column([component('camera', 'a'), component('signals')]), component('bench')], { gap: 10 });
    expect(rounded(resolveTree(tree, whole))).toEqual([
      ['camera a', 0, 0, 495, 394],
      ['signals', 0, 406, 495, 394],
      ['bench', 505, 0, 495, 800],
    ]);
  });

  it('follows weights on leaves as on splits, so that one thing can be made wider than another', () => {
    const tree = row([component('bench', undefined, { weight: 3 }), component('camera', 'a')], { gap: 12 });
    expect(rounded(resolveTree(tree, whole)).map(([name, , , w]) => [name, w])).toEqual([
      ['bench', 741],
      ['camera a', 247],
    ]);
  });

  it('keeps a minimum whatever the weights say, and never lets a gap push a child past the end', () => {
    const tree = column([component('bench'), component('timeline', undefined, { weight: 0.15, min: 190 })]);
    const placed = resolveTree(tree, whole);
    expect(rectOf(placed[1]!, 'timeline')).toEqual([0, 610, 1000, 190]);
    expect(placed[0]!.rect.y + placed[0]!.rect.h).toBe(610 - 12);
  });

  it('reads a weight or a minimum that makes no sense as if it were not written', () => {
    const tree = row([component('bench', undefined, { weight: Number.NaN }), component('camera', 'a', { weight: -5, min: Number.POSITIVE_INFINITY })], { gap: -3 });
    expect(rounded(resolveTree(tree, whole)).map(([name, , , w]) => [name, w])).toEqual([
      ['bench', 494],
      ['camera a', 494],
    ]);
  });

  it('lists what it names, and says when it names one thing twice', () => {
    const tree = column([component('bench'), row([component('camera', 'a'), component('camera', 'a'), component('camera', 'b')])]);
    expect(componentsOf(tree).map(describeComponent)).toEqual(['bench', 'camera a', 'camera a', 'camera b']);
    expect(duplicatesOf(tree).map(describeComponent)).toEqual(['camera a']);
    expect(duplicatesOf(defaultTree({ cameras: ['x', 'y'], robots: ['r'] }))).toEqual([]);
  });

  it('changes one share and takes one thing away without moving what else there is', () => {
    const tree = row([component('bench', undefined, { weight: 3 }), column([component('camera', 'a'), component('signals')])]);
    const wider = withShare(tree, { kind: 'bench' }, { weight: 1 });
    expect(resolveTree(wider, whole)[0]!.rect.w).toBe(494);
    // The camera gone, the traces stand in its place with the column's share: the bench keeps its width.
    const withoutCamera = without(tree, { kind: 'camera', key: 'a' })!;
    expect(withoutCamera).toEqual(row([component('bench', undefined, { weight: 3 }), component('signals')]));
    expect(resolveTree(withoutCamera, whole).map((one) => Math.round(one.rect.w))).toEqual([741, 247]);
    // The bench gone, nothing wraps the column for the sake of a row of one.
    const withoutBench = without(tree, { kind: 'bench' })!;
    expect(withoutBench).toEqual(column([component('camera', 'a'), component('signals')]));
    expect(without(component('bench'), { kind: 'bench' })).toBeNull();
  });
});

describe('the tree a station starts with', () => {
  const cameras = ['camera:/d/usbvideo/1', 'camera:/d/usbvideo/2'];
  const robots = ['bus:A|/dev/ttyACM0', 'bus:B|/dev/ttyACM1'];

  it('puts the bench first with the pictures in a column of their own beside it, the traces under both, and the timeline along the bottom', () => {
    // Catches the traces put back in the pictures' column: each picture was then a small one between two empty margins, and the traces a few lanes with their names cut.
    const tree = defaultTree({ cameras, robots });
    expect(rounded(resolveTree(tree, whole))).toEqual([
      ['bench', 0, 0, 741, 404],
      ['camera camera:/d/usbvideo/1', 753, 0, 247, 196],
      ['camera camera:/d/usbvideo/2', 753, 208, 247, 196],
      // Never less than two rows of lanes: one row was four narrow lanes, every name cut.
      ['signals', 0, 416, 1000, 142],
      ['timeline', 0, 570, 1000, TIMELINE_HEIGHT],
    ]);
  });

  it('gives the bench the whole width where there are no cameras, the traces under it', () => {
    expect(rounded(resolveTree(defaultTree({ cameras: [], robots }), whole))).toEqual([
      ['bench', 0, 0, 1000, 404],
      ['signals', 0, 416, 1000, 142],
      ['timeline', 0, 570, 1000, TIMELINE_HEIGHT],
    ]);
  });

  it('has no bench to show on a station without robots: its pictures stand side by side over its traces', () => {
    // Catches pictures stacked in a column as wide as the window, each a small picture between two empty margins.
    expect(rounded(resolveTree(defaultTree({ cameras, robots: [] }), whole))).toEqual([
      ['camera camera:/d/usbvideo/1', 0, 0, 494, 404],
      ['camera camera:/d/usbvideo/2', 506, 0, 494, 404],
      ['signals', 0, 416, 1000, 142],
      ['timeline', 0, 570, 1000, TIMELINE_HEIGHT],
    ]);
    // The row is as tall as its pictures are at the site's width: shorter in a narrow column beside a bench's site, and for more of them.
    // Catches one share for every site: small pictures in a short row in a wide window, and in tall tiles in a narrow column.
    expect(picturesShare(2, 1)).toBeGreaterThan(picturesShare(2, 1 / 3));
    expect(picturesShare(4, 1)).toBeLessThan(picturesShare(2, 1));
    const narrow = rounded(resolveTree(defaultTree([{ id: 'yard', cameras, robots: [] }, { id: 'hall', cameras: [], robots }]), whole));
    const [first, second] = narrow.filter(([name]) => String(name).includes('] camera '));
    expect(first![3]).toBe(second![3]);
    expect(first![4]!).toBeLessThan(first![3]! * 0.75 + 46 + 12);
    expect(first![4]!).toBeGreaterThan(first![3]! * 0.75 + 36);
    expect(componentsOf(defaultTree({ cameras: [], robots: [] })).map(describeComponent)).toEqual(['signals', 'timeline']);
  });

  it('is the same tree read back from JSON', () => {
    const tree = defaultTree({ cameras, robots });
    expect(parseTree(JSON.parse(JSON.stringify(treeToJson(tree)))).node).toEqual(tree);
  });
});

describe('reading a tree from JSON', () => {
  it('reads what an agent writes', () => {
    const read = parseTree({ row: [{ kind: 'bench', weight: 3 }, { column: [{ kind: 'camera', key: 'a' }], weight: 1, gap: 4 }], gap: 8 });
    expect(read.problems).toEqual([]);
    expect(read.node).toEqual(row([component('bench', undefined, { weight: 3 }), column([component('camera', 'a')], { weight: 1, gap: 4 })], { gap: 8 }));
  });

  it('leaves out what is not a tree and says so, keeping the rest', () => {
    const read = parseTree({ column: [{ kind: 'bench' }, 'nonsense', null, { row: [] }, { kind: 'signals', colour: 'red' }, { kind: 'timeline', weight: 'heavy' }] });
    expect(read.problems).toEqual([
      'a split holds trees; an empty one was left out',
      'a tree is an object',
      'a row with nothing in it was left out',
      'a component has a kind, a key, a site, options, a weight and a min; not "colour"',
      '"weight" is a number from 0.01 to 1000; "heavy" is not',
    ]);
    expect(read.node).toEqual(column([component('bench'), component('signals'), component('timeline')]));
    expect(parseTree(42).node).toBeNull();
    expect(parseTree({ kind: 'camera', key: 7 }).problems).toEqual(['"key" is text, where there is one']);
  });
});

describe('the library of kinds', () => {
  it('has the built-in kinds, each saying what it shows and needs', () => {
    expect(library().map((kind) => kind.name)).toEqual(['bench', 'robot', 'camera', 'thermal', 'recordings', 'signals', 'timeline']);
    expect(kindOf('camera')).toMatchObject({ several: true, queues: ['USB_VIDEO_FRAMES'], fixedShape: true, keyed: 'camera', stream: 'video' });
    expect(kindOf('thermal')).toMatchObject({ several: true, queues: ['HIKMICRO_THERMAL'], fixedShape: true, keyed: 'camera', stream: 'thermal' });
    expect(KINDS.every((kind) => kind.what.length > 20)).toBe(true);
  });

  it('takes a kind defined on the way, and gives it up again; a built-in one stays', () => {
    addKind({ name: 'servo-panel', what: 'Temperature and current of each servo on one bus.', queues: ['ST3215_INFERENCE'], several: true, min: { w: 120, h: 120 }, fixedShape: false });
    expect(kindOf('servo-panel')?.several).toBe(true);
    expect(removeKind('servo-panel')).toBe(true);
    expect(removeKind('bench')).toBe(false);
    expect(kindOf('servo-panel')).toBeNull();
  });

  it('says what stands in the way of placing a component on a station', () => {
    const station = { queueTypes: ['ST3215_INFERENCE', 'USB_VIDEO_FRAMES'], cameras: ['camera:/d/usbvideo/1'], robots: ['bus:A|0'] };
    expect(problemsPlacing({ kind: 'camera', key: 'camera:/d/usbvideo/1' }, station)).toEqual([]);
    expect(problemsPlacing({ kind: 'camera' }, station)).toEqual(['a camera is placed by its key; the station has one: camera:/d/usbvideo/1']);
    expect(problemsPlacing({ kind: 'camera', key: 'camera:/gone' }, station)).toEqual(['the station has no camera camera:/gone']);
    // A camera is placed as the kind that shows what it records: the station's thermal cameras are told apart from its others.
    const both = { ...station, queueTypes: [...station.queueTypes, 'HIKMICRO_THERMAL'], cameras: [...station.cameras, 'camera:/d/hikmicro-thermal/EA64'], thermals: ['camera:/d/hikmicro-thermal/EA64'] };
    expect(problemsPlacing({ kind: 'thermal', key: 'camera:/d/hikmicro-thermal/EA64' }, both)).toEqual([]);
    expect(problemsPlacing({ kind: 'camera', key: 'camera:/d/hikmicro-thermal/EA64' }, both)).toEqual(['the station\'s camera camera:/d/hikmicro-thermal/EA64 records heat, not light: it is placed as a thermal']);
    expect(problemsPlacing({ kind: 'thermal', key: 'camera:/d/usbvideo/1' }, both)).toEqual(['the station\'s camera camera:/d/usbvideo/1 records pictures of light, not heat: it is placed as a camera']);
    expect(problemsPlacing({ kind: 'thermal' }, both)).toEqual(['a thermal is placed by its key; the station has one: camera:/d/hikmicro-thermal/EA64']);
    // Where the station's thermal cameras are not told of, every camera may stand for either kind, as before.
    expect(problemsPlacing({ kind: 'thermal', key: 'camera:/d/usbvideo/1' }, { ...station, queueTypes: [...station.queueTypes, 'HIKMICRO_THERMAL'] })).toEqual([]);
    // And a thermal camera needs the queue it shows, as any kind does.
    expect(problemsPlacing({ kind: 'thermal', key: 'camera:/d/hikmicro-thermal/EA64' }, { ...both, queueTypes: station.queueTypes })).toEqual(['the station has no queue of type HIKMICRO_THERMAL for thermal to show']);
    // A bench is a view of a site: the unkeyed one is the default, and further views are named by their key.
    expect(problemsPlacing({ kind: 'bench', key: 'x' }, station)).toEqual([]);
    expect(problemsPlacing({ kind: 'bench', key: ' ' }, station)).toEqual(['a bench view is named by its key: a word, not an empty one']);
    expect(problemsPlacing({ kind: 'camera', key: 'camera:/d/usbvideo/1' }, { ...station, queueTypes: [] })).toEqual(['the station has no queue of type USB_VIDEO_FRAMES for camera to show']);
    expect(problemsPlacing({ kind: 'holodeck' }, station)).toEqual(['"holodeck" is not a kind in the library']);
    // A camera whose stream no component shows is placed as nothing, and said so by its type where a tree tries.
    // As the console tells a station: the camera is among neither kind's, and is named apart with its type.
    const unshown = { ...both, unshown: [{ key: 'camera:/d/ffmpeg-video/9', type: 'QDT_FFMPEG_VIDEO_STREAM_RX' }] };
    expect(problemsPlacing({ kind: 'camera', key: 'camera:/d/ffmpeg-video/9' }, unshown)).toEqual(['the station\'s camera camera:/d/ffmpeg-video/9 records a stream no component shows (a queue of type QDT_FFMPEG_VIDEO_STREAM_RX)']);
    expect(problemsPlacing({ kind: 'thermal', key: 'camera:/d/ffmpeg-video/9' }, unshown)).toEqual(['the station\'s camera camera:/d/ffmpeg-video/9 records a stream no component shows (a queue of type QDT_FFMPEG_VIDEO_STREAM_RX)']);
    expect(problemsPlacing({ kind: 'camera', key: 'camera:/d/ffmpeg-video/9' }, both)).toEqual(['the station has no camera camera:/d/ffmpeg-video/9']);
  });
});

describe('a tree as a line drawing', () => {
  it('says what each node asked for and what it was given', () => {
    expect(sketchTree(defaultTree({ cameras: ['a'], robots: ['r'] }), whole)).toEqual([
      'column',
      '  column',
      '    row (3)',
      '      bench (3)  [741 × 404]',
      '      camera a (1)  [247 × 404]',
      '    signals at least 142  [1000 × 142]',
      '  timeline (0.15) at least 230  [1000 × 230]',
    ]);
  });
});

describe("a component's options", () => {
  it('are carried as they are written, for the kind to read, and written back the same', () => {
    const problems: string[] = [];
    const { node } = parseTree({
      kind: 'bench',
      weight: 3,
      options: { orbit: { points: ['overhead', { azimuth: 30, elevation: 20, distance: 0.6, target: { robot: 'bus:A|0' } }], dwell: 5 } },
    });
    expect(problems).toEqual([]);
    expect(node).not.toBeNull();
    const written = JSON.parse(JSON.stringify(treeToJson(node!)));
    expect(written).toEqual({
      kind: 'bench',
      weight: 3,
      options: { orbit: { points: ['overhead', { azimuth: 30, elevation: 20, distance: 0.6, target: { robot: 'bus:A|0' } }], dwell: 5 } },
    });
    expect(component('bench').component).toEqual({ kind: 'bench' });
  });

  it('are said where they are not an object, and the component is kept without them', () => {
    const problems: string[] = [];
    const { node } = parseTree({ kind: 'bench', options: 'overhead' }, problems);
    expect(problems).toEqual(['"options" is an object of what the kind reads']);
    expect(node && isComponent(node) ? node.component : null).toEqual({ kind: 'bench' });
  });
});

describe('what a kind takes by way of options', () => {
  it('is said with the kind, and what is given is checked against it before a tree is shown', () => {
    const station = { queueTypes: ['HIKMICRO_THERMAL'], cameras: ['camera:/d/hikmicro-thermal/EA64'], thermals: ['camera:/d/hikmicro-thermal/EA64'], robots: [] };
    const thermal = 'camera:/d/hikmicro-thermal/EA64';
    // Any of the palettes there are; the library says which, and what the one is where nothing is said.
    expect(kindSaid(kindOf('thermal')!).options).toEqual({
      palette: { what: expect.any(String), default: 'iron', oneOf: ['arctic', 'iron', 'silver', 'terminator'] },
    });
    for (const palette of ['arctic', 'iron', 'silver', 'terminator']) {
      expect(problemsPlacing({ kind: 'thermal', key: thermal, options: { palette } }, station)).toEqual([]);
    }
    expect(problemsPlacing({ kind: 'thermal', key: thermal }, station)).toEqual([]);
    // What is not a palette is refused, in words that say what is.
    expect(problemsPlacing({ kind: 'thermal', key: thermal, options: { palette: 'lava' } }, station)).toEqual(['"palette" is one of arctic, iron, silver, terminator; "lava" is not']);
    expect(problemsPlacing({ kind: 'thermal', key: thermal, options: { palette: 3 } }, station)).toEqual(['"palette" is one of arctic, iron, silver, terminator; 3 is not']);
    // And so is a setting the kind does not take.
    expect(problemsPlacing({ kind: 'thermal', key: thermal, options: { scale: 2 } }, station)).toEqual(['a thermal takes "palette" by way of options; not "scale"']);
    // A kind that has not said what it takes refuses nothing on that account: the bench reads its orbit, and a kind made on the way its parts' own.
    expect(problemsPlacing({ kind: 'bench', options: { orbit: { points: ['front'] } } }, { queueTypes: ['ST3215_INFERENCE'], cameras: [], robots: [] })).toEqual([]);
  });

  it('is changed by an edit with "options", merged where asked, and kept wherever the component is moved', () => {
    const tree = row([column([component('bench')]), component('thermal', 'camera:/d/hikmicro-thermal/EA64')]);
    const arctic = applyEdit(tree, { op: 'options', kind: 'thermal', key: 'camera:/d/hikmicro-thermal/EA64', options: { palette: 'arctic' } }) as LayoutNode;
    expect(arctic).toMatchObject({ children: [expect.anything(), { component: { kind: 'thermal', options: { palette: 'arctic' } } }] });
    // With "merge", what was said stays beside what is said now.
    const both = applyEdit(arctic, { op: 'options', kind: 'thermal', key: 'camera:/d/hikmicro-thermal/EA64', options: { other: 1 }, merge: true }) as LayoutNode;
    expect(both).toMatchObject({ children: [expect.anything(), { component: { kind: 'thermal', options: { palette: 'arctic', other: 1 } } }] });
    // The settings travel with the component.
    const moved = applyEdit(both, { op: 'move', kind: 'thermal', key: 'camera:/d/hikmicro-thermal/EA64', beside: { kind: 'bench' }, side: 'above' }) as LayoutNode;
    expect(JSON.stringify(moved)).toContain('"palette":"arctic"');
  });
});

describe('sites', () => {
  const benchA = { id: 'bench-a', cameras: ['camera:/bench-a/usbvideo/1'], robots: ['bus:A|0'] };
  const lab = { id: 'bench-b', cameras: [], thermals: ['camera:/bench-b/hikmicro-thermal/1'], robots: ['bus:B|0'] };

  it('say nothing where there is one site, and name every component where there are several', () => {
    // One site: the tree as it always was, with nothing said of sites.
    const one = defaultTree({ cameras: benchA.cameras, robots: benchA.robots });
    expect(JSON.stringify(one)).not.toContain('"site"');
    expect(defaultTree([benchA])).toEqual(one);
    expect(defaultTree([])).toEqual(defaultTree({ cameras: [], robots: [] }));
    // Two: a row of columns, each its main area over its own timeline.
    const both = defaultTree([benchA, lab]);
    expect(treeToJson(both)).toMatchObject({
      row: [
        { column: [{ column: [{ row: [{ kind: 'bench', site: 'bench-a' }, { kind: 'camera', key: 'camera:/bench-a/usbvideo/1', site: 'bench-a' }] }, { kind: 'signals', site: 'bench-a' }] }, { kind: 'timeline', site: 'bench-a' }] },
        { column: [{ column: [{ row: [{ kind: 'bench', site: 'bench-b' }, { kind: 'thermal', key: 'camera:/bench-b/hikmicro-thermal/1', site: 'bench-b' }] }, { kind: 'signals', site: 'bench-b' }] }, { kind: 'timeline', site: 'bench-b' }] },
      ],
    });
    expect(componentsOf(both).every((found) => found.site !== undefined)).toBe(true);
    // A site with a bench is twice as wide as one without: the bench is a picture of a whole room. Two with benches are alike.
    expect((both as Split).children.map((child) => child.weight)).toEqual([2, 2]);
    const field = defaultTree([benchA, { id: 'field', cameras: [], robots: [] }]) as Split;
    expect(field.children.map((child) => child.weight)).toEqual([2, undefined]);
    // A site with nothing but signals has them as its main area, as one site with no robots and cameras has.
    expect(field.children[1]).toEqual(column([inSite(component('signals'), 'field'), inSite(component('timeline', undefined, { min: 230, weight: 0.15 }), 'field')]));
    // As many columns as sites.
    expect((defaultTree([benchA, lab, { id: 'field', cameras: [], robots: [] }]) as Split).children).toHaveLength(3);
  });

  it("are read and written as a component's field, and said of where they are not text", () => {
    expect(parseTree({ kind: 'bench', site: ' bench-b ' })).toEqual({ node: { component: { kind: 'bench', site: 'bench-b' } }, problems: [] });
    expect(parseTree({ kind: 'bench', site: 3 }).problems).toEqual(['"site" is the id of a site, as text']);
    expect(treeToJson(component('bench', undefined, {}, undefined, 'bench-a'))).toEqual({ kind: 'bench', site: 'bench-a' });
    expect(treeToJson(inSite(column([component('bench'), component('timeline', undefined, { min: 230 })]), 'lab'))).toEqual({ column: [{ kind: 'bench', site: 'lab' }, { kind: 'timeline', site: 'lab', min: 230 }] });
  });

  it('tell the same kind in two sites apart: in a sketch, among the duplicates, and as an identity', () => {
    const tree = row([component('bench', undefined, {}, undefined, 'bench-a'), component('bench', undefined, {}, undefined, 'bench-b')]);
    expect(duplicatesOf(tree)).toEqual([]);
    expect(duplicatesOf(row([component('bench', undefined, {}, undefined, 'bench-a'), component('bench', undefined, {}, undefined, 'bench-a')]))).toHaveLength(1);
    // Beside each other, with the gap between them.
    expect(sketchTree(tree, whole)).toEqual(['row', '  [bench-a] bench  [494 × 800]', '  [bench-b] bench  [494 × 800]']);
    expect(describeComponent({ kind: 'camera', key: 'camera:1', site: 'bench-a' })).toBe('[bench-a] camera camera:1');
    expect(describeComponent({ kind: 'camera', key: 'camera:1' })).toBe('camera camera:1');
    expect(identityOf({ kind: 'camera', key: 'camera:1' })).toBe('camera:camera:1');
    expect(identityOf({ kind: 'camera', key: 'camera:1', site: 'bench-a' })).toBe('bench-a:camera:camera:1');
  });

  it("are part of what a target names, a site left out being the first site's", () => {
    const benchABench = component('bench', undefined, {}, undefined, 'bench-a');
    const labBench = component('bench', undefined, {}, undefined, 'bench-b');
    const unnamed = component('bench');
    expect(targeted(benchABench.component, { kind: 'bench' }, 'bench-a')).toBe(true);
    expect(targeted(labBench.component, { kind: 'bench' }, 'bench-a')).toBe(false);
    expect(targeted(labBench.component, { kind: 'bench', site: 'bench-b' }, 'bench-a')).toBe(true);
    expect(targeted(labBench.component, { kind: 'bench', site: 'bench-a' }, 'bench-a')).toBe(false);
    // Where no first site is known, a target that names no site is of a component that names none.
    expect(targeted(benchABench.component, { kind: 'bench' })).toBe(false);
    expect(targeted(unnamed.component, { kind: 'bench' })).toBe(true);
    expect(targeted(unnamed.component, { kind: 'bench', site: 'bench-a' }, 'bench-a')).toBe(true);
    // A key still has to be the one named.
    expect(targeted({ kind: 'camera', key: 'camera:1', site: 'bench-a' }, { kind: 'camera', key: 'camera:2' }, 'bench-a')).toBe(false);
    // A key left out is any of the kind; a key of null is the one that has none.
    expect(targeted({ kind: 'bench', key: 'close' }, { kind: 'bench' })).toBe(true);
    expect(targeted({ kind: 'bench', key: 'close' }, { kind: 'bench', key: null })).toBe(false);
    expect(targeted(unnamed.component, { kind: 'bench', key: null })).toBe(true);
  });

  it('refuse a site the console does not show, in words that say which it does', () => {
    const station = { queueTypes: ['ST3215_INFERENCE'], cameras: [], robots: ['bus:A|0'] };
    expect(problemsPlacing({ kind: 'bench', site: 'bench-a' }, station, ['bench-a', 'bench-b'])).toEqual([]);
    expect(problemsPlacing({ kind: 'bench', site: 'lab' }, station, ['bench-a', 'bench-b'])).toEqual(['there is no site "lab"; the console shows several: bench-a, bench-b']);
    expect(problemsPlacing({ kind: 'bench', site: 'lab' }, station, ['bench-a'])).toEqual(['there is no site "lab"; the console shows one: bench-a']);
    expect(problemsPlacing({ kind: 'bench', site: 'lab' }, station, [])).toEqual(['there is no site "lab"; the console shows none']);
    // Not told of the console's sites, nothing is refused on that account.
    expect(problemsPlacing({ kind: 'bench', site: 'lab' }, station)).toEqual([]);
    expect(problemsPlacing({ kind: 'bench' }, station, ['bench-a'])).toEqual([]);
    // The site's own kinds say they are one to a site; the others say nothing.
    expect(kindSaid(kindOf('bench')!).perSite).toBe(true);
    expect(kindSaid(kindOf('signals')!).perSite).toBe(true);
    expect(kindSaid(kindOf('timeline')!).perSite).toBe(true);
    expect(kindSaid(kindOf('robot')!).perSite).toBeUndefined();
  });
});
