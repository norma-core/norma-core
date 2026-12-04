import { describe, expect, it } from 'vitest';
import { applyEdit } from './edits.ts';
import { component, componentsOf, parseTree, resolveTree, row, column, type LayoutNode } from './tree.ts';

const bench = component('bench', undefined, { weight: 3 });
const side = column([component('camera', 'a'), component('signals')], { weight: 1 });
const start: LayoutNode = column([row([bench, side]), component('timeline', undefined, { min: 230 })]);

/** The tree after an edit, and what was wrong with it. */
function edit(tree: LayoutNode | null, raw: unknown): { tree: LayoutNode | null; problems: string[] } {
  const problems: string[] = [];
  return { tree: applyEdit(tree, raw, problems), problems };
}

describe('the edits an agent makes to the tree', () => {
  it('resizes by weight and by a minimum, and leaves the rest alone', () => {
    const { tree, problems } = edit(start, { op: 'resize', kind: 'camera', key: 'a', weight: 2, min: 200 });
    expect(problems).toEqual([]);
    const camera = componentsOf(tree!).find((c) => c.kind === 'camera')!;
    expect(camera.key).toBe('a');
    const placed = resolveTree(tree!, { x: 0, y: 0, w: 1000, h: 800 });
    const wide = resolveTree(start, { x: 0, y: 0, w: 1000, h: 800 });
    const at = (p: typeof placed, kind: string) => p.find((x) => x.component.kind === kind)!.rect;
    expect(at(placed, 'camera').h).toBeGreaterThan(at(wide, 'camera').h);
    expect(at(placed, 'bench').w).toBeCloseTo(at(wide, 'bench').w, 6);
  });

  it('gives a component its options, or adds to those it has', () => {
    const { tree, problems } = edit(start, { op: 'options', kind: 'bench', options: { orbit: { points: ['overhead'] } } });
    expect(problems).toEqual([]);
    expect(componentsOf(tree!)[0]).toEqual({ kind: 'bench', options: { orbit: { points: ['overhead'] } } });
    const merged = edit(tree, { op: 'options', kind: 'bench', merge: true, options: { other: 1 } }).tree!;
    expect(componentsOf(merged)[0]).toEqual({ kind: 'bench', options: { orbit: { points: ['overhead'] }, other: 1 } });
    // Without `merge`, what is given is all it has.
    expect(componentsOf(edit(tree, { op: 'options', kind: 'bench', options: { other: 1 } }).tree!)[0]).toEqual({ kind: 'bench', options: { other: 1 } });
  });

  it('replaces a component where it stands, keeping its share', () => {
    const { tree, problems } = edit(start, { op: 'replace', kind: 'signals', with: { kind: 'robot', key: 'bus:1' } });
    expect(problems).toEqual([]);
    const kinds = componentsOf(tree!).map((c) => c.kind);
    expect(kinds).toEqual(['bench', 'camera', 'robot', 'timeline']);
    const placed = resolveTree(tree!, { x: 0, y: 0, w: 1000, h: 800 });
    expect(placed.find((x) => x.component.kind === 'robot')!.rect).toEqual(resolveTree(start, { x: 0, y: 0, w: 1000, h: 800 }).find((x) => x.component.kind === 'signals')!.rect);
  });

  it('takes a component away, and what is left takes up its room', () => {
    const { tree, problems } = edit(start, { op: 'remove', kind: 'camera', key: 'a' });
    expect(problems).toEqual([]);
    expect(componentsOf(tree!).map((c) => c.kind)).toEqual(['bench', 'signals', 'timeline']);
  });

  it('puts a new component beside one that is there, in the split that already divides that way', () => {
    const { tree, problems } = edit(start, { op: 'place', component: { kind: 'camera', key: 'b' }, beside: { kind: 'camera', key: 'a' }, side: 'below' });
    expect(problems).toEqual([]);
    expect(tree).toEqual(column([row([bench, column([component('camera', 'a'), component('camera', 'b'), component('signals')], { weight: 1 })]), component('timeline', undefined, { min: 230 })]));
  });

  it('wraps a component in a new split where its own does not divide that way, and the pair keeps the share', () => {
    const { tree, problems } = edit(start, { op: 'place', component: 'status', beside: { kind: 'timeline' }, side: 'right' });
    expect(problems).toEqual([]);
    // The pair takes the timeline's minimum between them; inside the pair it would mean a width, not a height.
    expect(tree).toEqual(column([row([bench, side]), row([component('timeline'), component('status')], { min: 230 })]));
  });

  it('puts a component beside the whole screen where nothing is said to go beside', () => {
    expect(edit(start, { op: 'place', component: 'status', side: 'above' }).tree).toEqual(column([component('status'), start]));
    expect(edit(null, { op: 'place', component: 'status', side: 'left' }).tree).toEqual(component('status'));
  });

  it('moves a component out of where it is and into a new place, carrying its options', () => {
    const withOptions = parseTree({ column: [{ row: [{ kind: 'bench', options: { orbit: { dwell: 3 } } }, { kind: 'camera', key: 'a', options: { still: true } }] }, { kind: 'timeline' }] }).node!;
    const { tree, problems } = edit(withOptions, { op: 'move', kind: 'camera', key: 'a', beside: { kind: 'timeline' }, side: 'above' });
    expect(problems).toEqual([]);
    // Out of the row, which gives way to the bench that is left in it; above the timeline, in the column that already divides that way.
    expect(tree).toEqual(parseTree({ column: [{ kind: 'bench', options: { orbit: { dwell: 3 } } }, { kind: 'camera', key: 'a', options: { still: true } }, { kind: 'timeline' }] }).node);
    // Going beside itself is going nowhere, and it stays where it was.
    expect(edit(withOptions, { op: 'move', kind: 'camera', key: 'a', beside: { kind: 'camera', key: 'a' }, side: 'left' })).toEqual({
      tree: withOptions,
      problems: ['nothing on the screen is camera a to go beside'],
    });
    // So does one sent to a side there is not.
    expect(edit(withOptions, { op: 'move', kind: 'camera', key: 'a', beside: { kind: 'timeline' }, side: 'up' }).tree).toBe(withOptions);
  });

  it('moves a component beside the whole screen where nothing is said to go beside', () => {
    const { tree, problems } = edit(start, { op: 'move', kind: 'signals', side: 'left', weight: 2 });
    expect(problems).toEqual([]);
    // Out of its column, which gives way to the camera left in it; and to the left of everything else.
    expect(tree).toEqual(row([component('signals', undefined, { weight: 2 }), column([row([bench, component('camera', 'a', { weight: 1 })]), component('timeline', undefined, { min: 230 })])]));
    // The only component there is has nowhere else to go.
    expect(edit(component('bench'), { op: 'move', kind: 'bench', side: 'left' })).toEqual({ tree: component('bench'), problems: [] });
  });

  it('tells the component with no key from the keyed ones of its kind by a key of null', () => {
    const views = row([component('bench', 'close'), component('bench'), component('timeline')]);
    // A key left out is any of the kind: the first in the tree's order, which here is the keyed one.
    expect(componentsOf(edit(views, { op: 'options', kind: 'bench', options: { camera: 'top' } }).tree!)[0]).toEqual({ kind: 'bench', key: 'close', options: { camera: 'top' } });
    // A key of null is the one without a key, wherever it stands.
    const named = edit(views, { op: 'options', kind: 'bench', key: null, options: { camera: 'top' } });
    expect(named.problems).toEqual([]);
    expect(componentsOf(named.tree!)).toEqual([{ kind: 'bench', key: 'close' }, { kind: 'bench', options: { camera: 'top' } }, { kind: 'timeline' }]);
    expect(componentsOf(edit(views, { op: 'remove', kind: 'bench', key: null }).tree!)).toEqual([{ kind: 'bench', key: 'close' }, { kind: 'timeline' }]);
    expect(componentsOf(edit(views, { op: 'swap', first: { kind: 'bench', key: null }, second: { kind: 'timeline' } }).tree!)).toEqual([{ kind: 'bench', key: 'close' }, { kind: 'timeline' }, { kind: 'bench' }]);
    // Where every one of the kind has a key, there is none to name so.
    expect(edit(row([component('bench', 'close'), component('timeline')]), { op: 'resize', kind: 'bench', key: null, weight: 2 }).problems).toEqual(['nothing on the screen is bench']);
  });

  it('swaps two components where they stand', () => {
    const { tree, problems } = edit(start, { op: 'swap', first: { kind: 'camera', key: 'a' }, second: { kind: 'signals' } });
    expect(problems).toEqual([]);
    expect(componentsOf(tree!)).toEqual([
      { kind: 'bench' },
      { kind: 'signals' },
      { kind: 'camera', key: 'a' },
      { kind: 'timeline' },
    ]);
  });

  it('says what cannot be done, in words, and does the rest', () => {
    const { tree, problems } = edit(start, { op: 'resize', kind: 'camera', key: 'nope', weight: 2 });
    expect(tree).toBe(start);
    expect(problems).toEqual(['nothing on the screen is camera nope']);
    expect(edit(start, { op: 'spin' }).problems).toEqual(['"spin" is not an edit; the edits are resize, options, replace, remove, place, move, swap']);
    expect(edit(start, 'make it nice').problems).toEqual(['an edit is an object with an "op"; the edits are resize, options, replace, remove, place, move, swap']);
    const wrong = edit(start, { op: 'place', component: { kind: 'camera', key: 'b' }, beside: { kind: 'bench' }, side: 'up' });
    expect(wrong.tree).toBe(start);
    expect(wrong.problems).toEqual(['"side" is left, right, above, below; "up" is not']);
  });

  it('keeps the tree as it was where an edit names nothing', () => {
    expect(edit(start, { op: 'remove', kind: 'camera', key: 'nope' }).tree).toBe(start);
    expect(edit(start, { op: 'replace', kind: 'camera', key: 'a', with: 7 })).toEqual({
      tree: start,
      problems: ['a tree is an object', 'a component is brought as { "kind": "...", "key": "...", "site": "...", "options": { ... } }'],
    });
    // A kind on its own stands for a component of it.
    expect(componentsOf(edit(start, { op: 'replace', kind: 'camera', key: 'a', with: 'status' }).tree!)[1]).toEqual({ kind: 'status' });
  });

  it('names a site where the console shows several; a site left out is the first site', () => {
    const two = row([
      column([component('bench', undefined, {}, undefined, 'bench-a'), component('timeline', undefined, {}, undefined, 'bench-a')]),
      column([component('bench', undefined, {}, undefined, 'lab'), component('timeline', undefined, {}, undefined, 'lab')]),
    ]);
    /** The leaf a site's component is, share and all. */
    const leaf = (tree: LayoutNode, kind: string, site: string): LayoutNode | undefined => {
      const walk = (node: LayoutNode): LayoutNode | undefined => {
        if ('component' in node) {
          return node.component.kind === kind && node.component.site === site ? node : undefined;
        }
        for (const child of node.children) {
          const found = walk(child);
          if (found) {
            return found;
          }
        }
        return undefined;
      };
      return walk(tree);
    };
    const of = (tree: LayoutNode, kind: string, site: string) => {
      const found = leaf(tree, kind, site);
      return found && 'component' in found ? found.component : undefined;
    };
    // Where no first site is known, a target that names no site names no component that names one.
    expect(edit(two, { op: 'resize', kind: 'bench', weight: 2 })).toEqual({ tree: two, problems: ['nothing on the screen is bench'] });
    const problems: string[] = [];
    // A target that names no site is of the first site's component.
    const named = applyEdit(two, { op: 'resize', kind: 'bench', weight: 2 }, problems, 'bench-a');
    expect(problems).toEqual([]);
    expect(of(named!, 'bench', 'bench-a')).toMatchObject({ kind: 'bench', site: 'bench-a' });
    expect(leaf(named!, 'bench', 'bench-a')).toMatchObject({ weight: 2 });
    expect(of(named!, 'bench', 'lab')).toEqual(of(two, 'bench', 'lab'));
    // The other site's by name, and the first one's left alone.
    const options = applyEdit(named, { op: 'options', kind: 'bench', site: 'lab', options: { orbit: { points: ['front'] } } }, problems, 'bench-a');
    expect(of(options!, 'bench', 'lab')).toMatchObject({ site: 'lab', options: { orbit: { points: ['front'] } } });
    expect(of(options!, 'bench', 'bench-a')).toMatchObject({ site: 'bench-a' });
    expect(leaf(options!, 'bench', 'bench-a')).toMatchObject({ weight: 2 });
    // A site nothing is in is said so, in the words a missing component is.
    expect(applyEdit(named, { op: 'resize', kind: 'bench', site: 'field', weight: 3 }, problems, 'bench-a')).toBe(named);
    expect(problems).toEqual(['nothing on the screen is bench']);
    // A site that is not text, and the fields each edit takes.
    // A site that is not text reads as none, which is the first site's: said, and made.
    expect(applyEdit(named, { op: 'resize', kind: 'bench', site: 4 }, problems, 'bench-a')).toEqual(named);
    expect(problems.at(-1)).toBe('"kind": "site" is the id of a site, as text');
    // An edit with a field it does not take is made all the same, and the field is said.
    const removed = applyEdit(named, { op: 'remove', kind: 'bench', colour: 'red' }, problems, 'bench-a');
    expect(of(removed!, 'bench', 'bench-a')).toBeUndefined();
    expect(problems.at(-1)).toBe('"remove" takes op, kind, key, site; not "colour"');
    // A component moved keeps its site; one replaced takes the site of what replaces it, as it says it.
    const moved = applyEdit(two, { op: 'move', kind: 'timeline', site: 'lab', beside: { kind: 'bench', site: 'bench-a' }, side: 'right' }, problems, 'bench-a');
    expect(componentsOf(moved!).filter((c) => c.kind === 'timeline').map((c) => c.site).toSorted()).toEqual(['bench-a', 'lab']);
    const replaced = applyEdit(two, { op: 'replace', kind: 'bench', site: 'lab', with: { kind: 'robot', key: 'bus:B|0', site: 'lab' } }, problems, 'bench-a');
    expect(of(replaced!, 'robot', 'lab')).toEqual({ kind: 'robot', key: 'bus:B|0', site: 'lab' });
    expect(of(replaced!, 'bench', 'lab')).toBeUndefined();
    expect(of(replaced!, 'bench', 'bench-a')).toBeDefined();
    // Taking the first site's bench away leaves the other's.
    const first = applyEdit(two, { op: 'remove', kind: 'bench' }, problems, 'bench-a');
    expect(of(first!, 'bench', 'bench-a')).toBeUndefined();
    expect(of(first!, 'bench', 'lab')).toBeDefined();
    // A component brought beside one of a site is brought as it says, site or none.
    const late: string[] = [];
    const placed = applyEdit(two, { op: 'place', component: { kind: 'robot', key: 'bus:B|0', site: 'lab' }, beside: { kind: 'bench', site: 'lab' }, side: 'below' }, late, 'bench-a');
    expect(of(placed!, 'robot', 'lab')).toEqual({ kind: 'robot', key: 'bus:B|0', site: 'lab' });
    expect(late).toEqual([]);
  });
});
