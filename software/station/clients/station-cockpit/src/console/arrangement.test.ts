import { describe, expect, it } from 'vitest';
import { alteredSince, differing, partIn, sitesBetween, type Arrangement, type SiteArrangement, type Stood } from './arrangement.ts';
import { EMPTY_BENCH, type BenchConfig } from '../bench/document.ts';
import type { Kind } from '../layout/kinds.ts';
import { component, row } from '../layout/tree.ts';
import { parseOrbit } from '../layout/orbit.ts';
import { defaultViewCamera, type ViewCamera } from '../layout/views.ts';

/**
 * Arrangements written out by hand, as the model takes them: what is
 * compared here is data, and nothing of a console is needed to compare it.
 */

const LIVE = { follow: true, spanMs: 60_000, window: null, cursorMs: null };
const MAIN = defaultViewCamera();
const OVERHEAD: ViewCamera = { name: 'top', orbit: parseOrbit('overhead') };
const LAMP: BenchConfig = { ...EMPTY_BENCH, things: { 'bus:5A00000001': { label: 'Lamp' } } };
const GAUGE = { name: 'gauge', what: 'how warm the servos of one arm are', parts: component('bars') } as unknown as Kind;

const site = (over: Partial<SiteArrangement> = {}): SiteArrangement => ({ attach: 1, bench: EMPTY_BENCH, cameras: new Map([['main', MAIN]]), lanes: 'automatic', timeline: LIVE, ...over });
const arrangement = (over: Partial<Arrangement> = {}, at: Partial<SiteArrangement> = {}): Arrangement => ({ tree: null, kinds: [], sites: new Map([['bench-a', site(at)]]), ...over });

describe('the arrangement of the screen, as data', () => {
  it('has a value for each of its parts, and none for a kind not defined, a camera not made or a site not in it', () => {
    const tree = row([component('bench'), component('signals')]);
    const stands = arrangement({ tree, kinds: [GAUGE] }, { bench: LAMP, lanes: ['system/cpu'], cameras: new Map([['main', MAIN], ['top', OVERHEAD]]) });
    expect(partIn(stands, { part: 'tree' })).toBe(tree);
    expect(partIn(stands, { part: 'kind', kind: 'gauge' })).toBe(GAUGE);
    expect(partIn(stands, { part: 'bench', site: 'bench-a' })).toBe(LAMP);
    expect(partIn(stands, { part: 'camera', site: 'bench-a', camera: 'top' })).toBe(OVERHEAD);
    expect(partIn(stands, { part: 'lanes', site: 'bench-a' })).toEqual(['system/cpu']);
    expect(partIn(stands, { part: 'timeline', site: 'bench-a' })).toBe(LIVE);
    expect(partIn(stands, { part: 'kind', kind: 'dial' })).toBeUndefined();
    expect(partIn(stands, { part: 'camera', site: 'bench-a', camera: 'side' })).toBeUndefined();
    expect(partIn(stands, { part: 'bench', site: 'bench-b' })).toBeUndefined();
  });

  it('differs from another in the parts that are not the same, each a thing put back whole', () => {
    const then = arrangement();
    expect(differing(arrangement(), then)).toEqual([]);
    const now = arrangement(
      { tree: row([component('signals')]), kinds: [GAUGE] },
      {
        bench: LAMP,
        cameras: new Map([['main', { ...MAIN, orbit: parseOrbit('overhead') }], ['top', OVERHEAD]]),
        lanes: ['system/cpu'],
        timeline: { follow: false, spanMs: 60_000, window: { startMs: 1000, endMs: 61_000 }, cursorMs: 30_000 },
      },
    );
    expect(differing(now, then)).toEqual([
      { part: 'tree' },
      { part: 'kind', kind: 'gauge' },
      { part: 'bench', site: 'bench-a' },
      { part: 'camera', site: 'bench-a', camera: 'main' },
      { part: 'camera', site: 'bench-a', camera: 'top' },
      { part: 'lanes', site: 'bench-a' },
      { part: 'timeline', site: 'bench-a' },
    ]);
    // The same the other way about: what one has and the other has not differs whichever is asked of.
    expect(differing(then, now)).toHaveLength(7);
  });

  it('takes two values that say the same for the same, whether they are the one value kept or not', () => {
    const tree = (): Arrangement['tree'] => row([component('bench', 'close', {}, { camera: 'top' }), component('signals')]);
    const one = arrangement({ tree: tree() }, { lanes: ['system/cpu', 'system/memory'], bench: { ...LAMP } });
    const other = arrangement({ tree: tree() }, { lanes: ['system/cpu', 'system/memory'], bench: { ...LAMP }, timeline: { ...LIVE } });
    expect(differing(one, other)).toEqual([]);
    // Lanes in another order are other lanes, and lanes said are not the console's choice of the same signals.
    expect(differing(one, arrangement({ tree: tree() }, { lanes: ['system/memory', 'system/cpu'], bench: LAMP }))).toEqual([{ part: 'lanes', site: 'bench-a' }]);
    expect(differing(arrangement({}, { lanes: [] }), arrangement())).toEqual([{ part: 'lanes', site: 'bench-a' }]);
    // A timeline that follows over another stretch shows another.
    expect(differing(arrangement({}, { timeline: { ...LIVE, spanMs: 300_000 } }), arrangement())).toEqual([{ part: 'timeline', site: 'bench-a' }]);
  });

  it('compares only the sites both have as the same attaching: one attached since and one taken out since are told, and left', () => {
    const then: Arrangement = { tree: null, kinds: [], sites: new Map([['bench-a', site()], ['bench-b', site({ attach: 2, lanes: ['system/cpu'] })]]) };
    const now: Arrangement = { tree: null, kinds: [], sites: new Map([['bench-a', site({ bench: LAMP })], ['bench-c', site({ attach: 3, bench: LAMP })]]) };
    expect(sitesBetween(now, then)).toEqual({ both: ['bench-a'], attachedSince: ['bench-c'], takenOutSince: ['bench-b'] });
    expect(differing(now, then)).toEqual([{ part: 'bench', site: 'bench-a' }]);
    // A site taken out and attached again goes by the same id, and is another: what was there is gone, what is there was not.
    const again: Arrangement = { tree: null, kinds: [], sites: new Map([['bench-a', site()], ['bench-b', site({ attach: 4 })]]) };
    expect(sitesBetween(again, then)).toEqual({ both: ['bench-a'], attachedSince: ['bench-b'], takenOutSince: ['bench-b'] });
    expect(differing(again, then)).toEqual([]);
  });

  it('says which changes altered a part by comparing each arrangement kept with the one before it', () => {
    const stood: Stood[] = [
      { change: 3, arrangement: arrangement() },
      { change: 4, arrangement: arrangement({}, { bench: LAMP }) },
      { change: 5, arrangement: arrangement({ tree: row([component('signals')]) }, { bench: LAMP }) },
      // A run of a person's: the changes between are no longer kept, and what the run came to is told of its last.
      { change: 9, arrangement: arrangement({ tree: row([component('signals')]) }, { bench: LAMP, timeline: { follow: false, spanMs: 60_000, window: { startMs: 0, endMs: 60_000 }, cursorMs: 500 } }) },
      { change: 10, arrangement: arrangement({ tree: row([component('signals')]) }, { bench: EMPTY_BENCH, timeline: { follow: false, spanMs: 60_000, window: { startMs: 0, endMs: 60_000 }, cursorMs: 500 } }) },
    ];
    expect(alteredSince({ part: 'bench', site: 'bench-a' }, stood)).toEqual([4, 10]);
    expect(alteredSince({ part: 'tree' }, stood)).toEqual([5]);
    expect(alteredSince({ part: 'timeline', site: 'bench-a' }, stood)).toEqual([9]);
    expect(alteredSince({ part: 'lanes', site: 'bench-a' }, stood)).toEqual([]);
    // Nothing after the one gone back to has altered anything.
    expect(alteredSince({ part: 'tree' }, stood.slice(0, 1))).toEqual([]);
  });
});
