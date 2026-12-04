import { describe, expect, it } from 'vitest';
import { component, row, type Placed } from './tree.ts';
import { Assembly, idOf, sameArrangement } from './motion.ts';
import { layout, placeTree } from '../hud/scene.ts';

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const at = (kind: string, x: number, y: number, w: number, h: number): Placed => ({ component: { kind }, rect: rect(x, y, w, h) });

describe('the screen going from one arrangement to another', () => {
  const before = [at('bench', 0, 0, 1000, 800), at('signals', 1000, 0, 280, 800)];
  const after = [at('bench', 0, 0, 700, 800), at('signals', 980, 300, 300, 500), at('camera', 980, 0, 300, 280)];

  it('travels from where each component was to where it is going, and is there in the end', () => {
    const screen = new Assembly(before);
    expect(screen.moving(0)).toBe(false);
    screen.turn(after, 1000);
    expect(screen.moving(1000)).toBe(true);
    const shown = screen.at(1000);
    // It begins where it was: nothing jumps at the start.
    expect(shown.find((place) => place.component.kind === 'bench')!.rect).toEqual(rect(0, 0, 1000, 800));
    expect(shown.find((place) => place.component.kind === 'signals')!.rect).toEqual(rect(1000, 0, 280, 800));
    const middle = screen.at(1000 + 100);
    const bench = middle.find((place) => place.component.kind === 'bench')!.rect;
    expect(bench.w).toBeGreaterThan(700);
    expect(bench.w).toBeLessThan(1000);
    expect(screen.moving(1000 + 5000)).toBe(false);
    expect(screen.at(1000 + 5000)).toEqual(after);
  });

  it('shows what a component says now where the arrangement is the same, and moves nothing', () => {
    // Catches a scene built from the copy of the tree made when the arrangement last changed: an orbit given to the
    // bench through the link was written into the tree, and never reached the camera.
    const screen = new Assembly(before);
    screen.turn(after, 0);
    const said: Placed[] = [{ component: { kind: 'bench', options: { orbit: { points: ['front'] } } }, rect: rect(0, 0, 700, 800) }, ...after.slice(1)];
    expect(sameArrangement(said, screen.settled)).toBe(true);
    const midway = screen.at(100).find((place) => place.component.kind === 'bench')!.rect;
    screen.restate(said);
    expect(screen.at(100).find((place) => place.component.kind === 'bench')!.component.options).toEqual({ orbit: { points: ['front'] } });
    expect(screen.at(100).find((place) => place.component.kind === 'bench')!.rect).toEqual(midway);
    expect(screen.moving(100)).toBe(true);
    expect(screen.at(5000)).toEqual(said);
  });

  it('has a component that was not there before grow into its place from its middle', () => {
    const screen = new Assembly(before);
    screen.turn(after, 0);
    const first = screen.at(0).find((place) => place.component.kind === 'camera')!.rect;
    // Two fifths of its size, about the middle of where it is going.
    expect(first.w).toBeCloseTo(120, 6);
    expect(first.h).toBeCloseTo(112, 6);
    expect(first.x + first.w / 2).toBeCloseTo(980 + 150, 6);
    expect(first.y + first.h / 2).toBeCloseTo(140, 6);
    expect(screen.at(10_000).find((place) => place.component.kind === 'camera')!.rect).toEqual(rect(980, 0, 300, 280));
  });

  it('drops a component that is gone at once, and moves quickly at first, settling at the end', () => {
    const screen = new Assembly([...before, at('timeline', 0, 800, 1280, 200)]);
    screen.turn(after, 0);
    expect(screen.at(0).some((place) => place.component.kind === 'timeline')).toBe(false);
    const steps = [0, 50, 100, 200, 300, 600].map((ms) => screen.at(ms).find((place) => place.component.kind === 'bench')!.rect.w);
    expect(steps.every((width, index) => index === 0 || width < steps[index - 1]!)).toBe(true);
    expect(1000 - steps[1]!).toBeGreaterThan(steps[3]! - steps[4]!);
  });

  it('keeps moving where it is when the tree changes again under way', () => {
    const screen = new Assembly(before);
    screen.turn(after, 0);
    const halfway = screen.at(100);
    const bench = halfway.find((place) => place.component.kind === 'bench')!.rect;
    screen.turn([at('bench', 0, 0, 400, 800)], 100);
    expect(screen.at(100).find((place) => place.component.kind === 'bench')!.rect).toEqual(bench);
    expect(screen.at(5000)).toEqual([at('bench', 0, 0, 400, 800)]);
  });

  it('follows a window that changed size at once, edge for edge', () => {
    const screen = new Assembly(before);
    screen.jump([at('bench', 0, 0, 600, 400)]);
    expect(screen.moving(0)).toBe(false);
    expect(screen.at(0)).toEqual([at('bench', 0, 0, 600, 400)]);
    expect(screen.settled).toEqual([at('bench', 0, 0, 600, 400)]);
  });

  it('knows one arrangement from another by component and edge', () => {
    expect(sameArrangement(before, before)).toBe(true);
    expect(sameArrangement(before, [...before].reverse())).toBe(true);
    expect(sameArrangement(before, after)).toBe(false);
    expect(sameArrangement(before, [before[0]!, { ...before[1]!, rect: rect(1000, 0, 281, 800) }])).toBe(false);
    expect(idOf({ kind: 'camera', key: 'camera:1' })).toBe('camera:camera:1');
  });
});

describe('a scene built while the screen is on its way', () => {
  const tree = row([component('bench'), component('signals')], { gap: 10 });
  const settled = placeTree(1000, 800, tree);

  it('draws the rectangles it is shown, and keeps room for what the traces are going to', () => {
    // Half way: the traces' panel is far shorter than it is going to be.
    const shown = settled.map((place) => (place.component.kind === 'signals' ? { ...place, rect: { ...place.rect, h: 70 } } : place));
    const going = layout(1000, 800, tree, [{ id: 'bench-a', lanes: 4 }], shown, settled);
    expect(going.sites[0]!.lanes).toHaveLength(4);
    expect(going.sites[0]!.lanes[0]).toMatchObject({ x: shown[1]!.rect.x, w: shown[1]!.rect.w });
    expect(going.placed).toEqual(shown);
    // With nothing said of where it is going, two traces fit 70 pixels, side by side in a panel that wide; in a narrow one, one.
    const onItsOwn = layout(1000, 800, tree, [{ id: 'bench-a', lanes: 4 }], shown).sites[0]!.lanes;
    expect(onItsOwn).toHaveLength(2);
    expect(onItsOwn[1]!.x).toBeGreaterThan(onItsOwn[0]!.x + onItsOwn[0]!.w);
    const narrow = settled.map((place) => (place.component.kind === 'signals' ? { ...place, rect: { ...place.rect, w: 300, h: 70 } } : place));
    expect(layout(1000, 800, tree, [{ id: 'bench-a', lanes: 4 }], narrow).sites[0]!.lanes).toHaveLength(1);
    // And with nothing moving, the settled arrangement.
    expect(layout(1000, 800, tree, [{ id: 'bench-a', lanes: 4 }]).placed).toEqual(settled);
  });
});
