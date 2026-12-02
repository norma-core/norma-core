import { describe, expect, it, vi } from 'vitest';
import { drivers, type IndexEntry, type StationStats } from '@normacore/station-client';
import { ConsoleModel } from './model.svelte.ts';
import { SiteModel } from './site.svelte.ts';
import { StationSession } from '../session/station.svelte.ts';
import { DEFAULT_THEME } from '../hud/themes.ts';
import type { HudTheme } from '../hud/theme.ts';
import { TRACE_SAMPLES } from './trace.ts';
import { buildScene } from '../hud/scene.ts';
import { component, componentsOf, row } from '../layout/tree.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import { TimeAxis } from '../timeline/model.ts';
import { onConsoleClock } from '../timeline/merge.ts';

/**
 * What a site holds the pictures at while its timeline is paused: the frame
 * each thermal camera had recorded by the moment shown, found from the
 * station's index. The index is answered by hand here, so that a read can be
 * left in flight while the moment moves on, as it does while a person scrubs.
 */

const THERMAL = '/d/hikmicro-thermal/EA64';

/** An entry id as the station writes one: eight bytes, least significant first. */
const pointer = (id: bigint): Uint8Array => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, id, true);
  return bytes;
};

/** The index entry of a frame: it names the thermal queue's newest entry, where the camera had recorded one. */
const indexAt = (id: bigint, thermal: bigint | null): IndexEntry => ({
  id,
  localStampNs: BigInt(id) * 20_000_000n,
  appStartId: null,
  queues: thermal === null ? [] : [{ queueId: THERMAL, queueType: drivers.QueueDataType.QDT_HIKMICRO_THERMAL, ptr: pointer(thermal) }],
});

/** Lets a read's landing run to where the next is started. */
async function settle(): Promise<void> {
  // A hop at a time is the point: the landing is a chain of microtasks.
  // oxlint-disable-next-line no-await-in-loop
  for (let hop = 0; hop < 10; hop += 1) {
    // oxlint-disable-next-line no-await-in-loop
    await Promise.resolve();
  }
}

type Read = { frameId: bigint; resolve: (entry: IndexEntry) => void; reject: (error: Error) => void };

function harness() {
  const session = new StationSession();
  session.status = 'connected';
  session.bench.noteFrame({ id: 10n, localStampNs: '200000000', entries: [{ queueId: THERMAL, queueType: 'QDT_HIKMICRO_THERMAL', data: {} }] });
  // A recording of two seconds at fifty frames a second: frame `id` was recorded at `id` × 20 ms.
  const axis = new TimeAxis(Array.from({ length: 101 }, (_, id) => ({ id: BigInt(id), timeMs: id * 20 })));
  const timeline = new Timeline(vi.fn());
  timeline.overview = { first: 0n, last: 100n, axis, buckets: 1, activity: new Uint8Array(1), families: new Uint8Array(1), startups: [] };
  const reads: Read[] = [];
  const readIndex = vi.fn(
    (frameId: bigint) =>
      new Promise<IndexEntry>((resolve, reject) => {
        reads.push({ frameId, resolve, reject });
      }),
  );
  const site = new SiteModel('arc', 'bench-a.lan', 'ws://station.local', session, timeline, readIndex);
  /** Pauses the timeline on a window ending at `endMs`. */
  const pause = (endMs: number): void => {
    timeline.follow = false;
    timeline.window = { startMs: endMs - 1000, endMs };
  };
  return { site, timeline, session, reads, readIndex, pause };
}

describe('pictures held while the timeline is paused', () => {
  it('are held at the end of the window, and at the cursor where there is one; nowhere while live', async () => {
    const { site, timeline, reads, readIndex, pause } = harness();
    expect(site.heldAtMs()).toBeNull();
    site.step();
    expect(readIndex).not.toHaveBeenCalled();
    pause(2000);
    expect(site.heldAtMs()).toBe(2000);
    // Nothing is held until the station's index has said which entry that was.
    site.step();
    expect(reads.map((read) => read.frameId)).toEqual([100n]);
    expect(site.recordedFrame(THERMAL)).toBeNull();
    reads[0]!.resolve(indexAt(100n, 4242n));
    await settle();
    expect(site.recordedFrame(THERMAL)).toEqual({ timeMs: 2000, entry: 4242n });
    // The same moment is not read again.
    site.step();
    expect(readIndex).toHaveBeenCalledTimes(1);
    // A cursor of its own is the moment: another read, for that frame.
    timeline.scrubTo(1500);
    expect(site.heldAtMs()).toBe(1500);
    site.step();
    expect(reads[1]!.frameId).toBe(75n);
    reads[1]!.resolve(indexAt(75n, 4000n));
    await settle();
    expect(site.recordedFrame(THERMAL)).toEqual({ timeMs: 1500, entry: 4000n });
    // Back to live, nothing is held.
    timeline.followLive();
    site.step();
    expect(site.recordedFrame(THERMAL)).toBeNull();
    expect(readIndex).toHaveBeenCalledTimes(2);
  });

  it('are read one moment at a time while the timeline is scrubbed: the station is asked for the moment shown last, once', async () => {
    const { site, timeline, reads, readIndex, pause } = harness();
    pause(2000);
    site.step();
    // The moment moves on twice while the first read is in flight: neither is asked for yet.
    timeline.scrubTo(1800);
    site.step();
    timeline.scrubTo(1600);
    site.step();
    expect(readIndex).toHaveBeenCalledTimes(1);
    reads[0]!.resolve(indexAt(100n, 1n));
    await settle();
    // What landed was for a moment gone by; the one shown now is read at once, and no other.
    expect(readIndex).toHaveBeenCalledTimes(2);
    expect(reads[1]!.frameId).toBe(80n);
    reads[1]!.resolve(indexAt(80n, 2n));
    await settle();
    expect(site.recordedFrame(THERMAL)).toEqual({ timeMs: 1600, entry: 2n });
    expect(readIndex).toHaveBeenCalledTimes(2);
  });

  it('hold nothing where the index could not be read, and read the next moment all the same', async () => {
    const { site, timeline, reads, readIndex, pause } = harness();
    pause(2000);
    site.step();
    reads[0]!.reject(new Error('timeout'));
    await settle();
    expect(site.recordedFrame(THERMAL)).toBeNull();
    // Nor asked for the same moment again and again.
    site.step();
    expect(readIndex).toHaveBeenCalledTimes(1);
    timeline.scrubTo(1700);
    site.step();
    expect(reads[1]!.frameId).toBe(85n);
  });

  it('hold nothing where the camera had recorded no frame by that moment', async () => {
    const { site, reads, readIndex, pause } = harness();
    pause(2000);
    site.step();
    reads[0]!.resolve(indexAt(100n, null));
    await settle();
    expect(site.recordedFrame(THERMAL)).toBeNull();
    site.step();
    expect(readIndex).toHaveBeenCalledTimes(1);
  });

  it('let a read that was on its way when the console went live land nowhere', async () => {
    const { site, timeline, reads, readIndex, pause } = harness();
    pause(2000);
    site.step();
    timeline.followLive();
    site.step();
    reads[0]!.resolve(indexAt(100n, 5n));
    await settle();
    expect(site.recordedFrame(THERMAL)).toBeNull();
    expect(readIndex).toHaveBeenCalledTimes(1);
  });

  it('are not read for while the station is not connected', () => {
    const { site, session, readIndex, pause } = harness();
    session.status = 'reconnecting';
    pause(2000);
    site.step();
    expect(readIndex).not.toHaveBeenCalled();
  });
});

describe('a console of several sites', () => {
  const viewport = { width: 1600, height: 1000 };
  /** A site attached to nothing yet: its station has shown nothing, so it has no robots and no cameras. */
  const site = (id: string): SiteModel => new SiteModel(id, id, `ws://${id}`, new StationSession(), new Timeline(vi.fn()));

  it('keeps its sites in order, finds one by its id, and takes the first where none is named', () => {
    const arc = site('arc');
    const lab = site('bench-b');
    const model = new ConsoleModel([arc, lab]);
    expect(model.sites.map((shown) => shown.id)).toEqual(['arc', 'bench-b']);
    expect(model.site()).toBe(arc);
    expect(model.site('bench-b')).toBe(lab);
    expect(model.site('field')).toBeUndefined();
    // The bar acts on the first site until another is made current; a site taken out is not current any more.
    expect(model.current).toBe(arc);
    model.currentId = 'bench-b';
    expect(model.current).toBe(lab);
    model.removeSite('bench-b');
    expect(model.sites.map((shown) => shown.id)).toEqual(['arc']);
    expect(model.current).toBe(arc);
    expect(model.currentId).toBeNull();
    // Nothing comes of taking out a site the console does not show.
    model.removeSite('nowhere');
    expect(model.sites).toHaveLength(1);
  });

  it('shows every site in one scene input, each with a stretch of its own in the one grid the GPU reads', () => {
    const model = new ConsoleModel([site('arc'), site('bench-b')]);
    const input = model.compose(viewport, DEFAULT_THEME as HudTheme);
    expect(input.sites.map((shown) => [shown.id, shown.label])).toEqual([
      ['arc', 'arc'],
      ['bench-b', 'bench-b'],
    ]);
    // Each site's sight is its own; its keys are the ones its station knows, as a tree names them.
    expect(input.sites[0]!.robots).toEqual([]);
    expect(input.sites[0]!.timeline?.follow).toBe(true);
    expect(input.sites[0]!.timeline?.loading).toBe(true);
    const [arc, lab] = input.sites;
    expect(arc!.traces).toHaveLength(8 * TRACE_SAMPLES);
    // The sites' grids are one after another in the scene's, in the sites' order.
    expect(lab!.traces.byteOffset - arc!.traces.byteOffset).toBe(arc!.traces.byteLength);
    expect(arc!.traces.buffer).toBe(input.traces.buffer);
    expect(input.traces).toHaveLength(32 * TRACE_SAMPLES);
    // With no tree set, the default is a column a site, each its traces over its own timeline.
    const { regions } = buildScene(input);
    expect(regions.sites.map((own) => own.site)).toEqual(['arc', 'bench-b']);
    expect(regions.sites[0]!.timeline).not.toBeNull();
    expect(regions.sites[1]!.timeline).not.toBeNull();
    expect(regions.sites[0]!.timeline!.x).toBeLessThan(regions.sites[1]!.timeline!.x);
    expect(regions.sites.every((own) => own.bench === null && own.signals !== null)).toBe(true);
  });

  it('says of each site for itself whether its robots stand on its bench or in tiles', () => {
    const model = new ConsoleModel([site('arc'), site('lab')]);
    // No tree set: the default gives every site a bench where it has robots.
    expect(model.robotsStandIn(model.sites[0]!)).toBe('bench');
    expect(model.robotsStandIn(model.sites[1]!)).toBe('bench');
    // A tree with a bench in one site only: the other's robots go in tiles.
    model.setLayout(row([component('bench', undefined, {}, undefined, 'lab')]));
    expect(model.robotsStandIn(model.sites[0]!)).toBe('tile');
    expect(model.robotsStandIn(model.sites[1]!)).toBe('bench');
  });

  it('gives each bench view a named camera, migrating an inline orbit into it', () => {
    const arc = site('arc');
    const model = new ConsoleModel([arc]);
    expect(arc.viewCamera('main')).not.toBeNull();
    model.setLayout(
      row([
        component('bench', undefined, {}, { orbit: 'overhead' }),
        component('bench', 'inspect', {}, { orbit: { preset: 'close' }, camera: 'inspect', frustums: 'all' }),
      ]),
    );
    // The unkeyed view's inline orbit became the main camera; the keyed view's became its own camera.
    expect(arc.viewCamera('main')!.orbit.points[0]).toMatchObject({ name: 'overhead', elevation: 78 });
    expect(arc.viewCamera('inspect')!.orbit.points).toHaveLength(3);
    // The tree no longer carries an orbit: each view names its camera.
    expect(componentsOf(model.layout!).map((found) => [found.key, found.options])).toEqual([
      [undefined, { camera: 'main' }],
      ['inspect', { camera: 'inspect', frustums: 'all' }],
    ]);
    // The same camera may be used by another view, and one camera's orbit belongs to the site, not the view.
    model.setLayout(
      row([
        component('bench', undefined, {}, { camera: 'inspect' }),
        component('bench', 'second', {}, { camera: 'inspect' }),
      ]),
    );
    expect(arc.viewCameras.size).toBe(2);
    const input = model.compose(viewport, DEFAULT_THEME as HudTheme);
    expect([...input.viewCameras!.get('arc')!.keys()]).toEqual(['main', 'inspect']);
  });

  it('seek every site to one moment of the console\'s clock, each by its own station\'s clock, and return them all to live', () => {
    const arc = site('arc');
    const lab = site('bench-b');
    const base = 1_760_000_000_000;
    const recorded = new TimeAxis(Array.from({ length: 21 }, (_, id) => ({ id: BigInt(id), timeMs: base + id * 10_000 })));
    for (const at of [arc, lab]) {
      at.timeline.overview = { first: 0n, last: 20n, axis: recorded, buckets: 2, activity: new Uint8Array(2), families: new Uint8Array(2), startups: [] };
      at.timeline.noteFrame({ id: 20n, timeMs: base + 200_000 });
    }
    // Arc's station clock runs 12 ms ahead of the console's, the lab's 40 ms behind; neither window reaches the moment asked for.
    arc.session.stats = { clockOffsetMs: 12 } as StationStats;
    lab.session.stats = { clockOffsetMs: -40 } as StationStats;
    const model = new ConsoleModel([arc, lab]);
    expect(model.sites.map((shown) => shown.clockOffsetMs())).toEqual([12, -40]);
    const moment = base + 50_000;
    model.seek(moment);
    expect([arc.timeline.follow, lab.timeline.follow]).toEqual([false, false]);
    // Each cursor is the one moment on its own station's clock; both windows moved to hold it.
    expect([arc.timeline.cursorMs, lab.timeline.cursorMs]).toEqual([moment + 12, moment - 40]);
    expect([arc, lab].every((at) => at.timeline.window.startMs < moment && moment < at.timeline.window.endMs)).toBe(true);
    expect([onConsoleClock(arc.timeline.cursorMs!, 12), onConsoleClock(lab.timeline.cursorMs!, -40)]).toEqual([moment, moment]);
    // A moment inside a window moves the window not at all.
    const window = arc.timeline.window;
    model.seek(moment + 1000);
    expect(arc.timeline.window).toEqual(window);
    expect(arc.timeline.cursorMs).toBe(moment + 1000 + 12);
    // Back to live, every site.
    model.followLive();
    expect([arc.timeline.follow, lab.timeline.follow]).toEqual([true, true]);
    expect([arc.timeline.cursorMs, lab.timeline.cursorMs]).toEqual([null, null]);
    // Only the sites named.
    model.seek(moment, [lab]);
    expect([arc.timeline.follow, lab.timeline.follow]).toEqual([true, false]);
  });

  it('shows on the recordings band the sites the tree names there, or every site, with the axis of their recordings on the console\'s clock', () => {
    const arc = site('arc');
    const lab = site('bench-b');
    const base = 1_760_000_000_000;
    const recorded = new TimeAxis([{ id: 0n, timeMs: base }, { id: 1n, timeMs: base + 200_000 }]);
    for (const at of [arc, lab]) {
      at.timeline.overview = { first: 0n, last: 1n, axis: recorded, buckets: 1, activity: new Uint8Array([200]), families: new Uint8Array([1]), startups: [] };
    }
    arc.session.stats = { clockOffsetMs: 12 } as StationStats;
    lab.session.stats = { clockOffsetMs: -40 } as StationStats;
    const model = new ConsoleModel([arc, lab]);
    // No band on screen: nothing is shown on it, and a seek is every site's.
    model.compose(viewport, DEFAULT_THEME as HudTheme);
    expect([model.recordingsShown.length, model.recordingsAxis]).toEqual([0, null]);
    // A band naming one site shows that one; its axis is that site's recording on the console's clock.
    model.setLayout(row([component('recordings', undefined, {}, { sites: ['bench-b'] })]));
    model.compose(viewport, DEFAULT_THEME as HudTheme);
    expect(model.recordingsShown).toEqual([lab]);
    expect(model.recordingsAxis).toEqual({ startMs: base + 40, endMs: base + 200_040 });
    // A band naming none shows every site; the axis reaches from the earliest start to the latest end.
    model.setLayout(row([component('recordings')]));
    model.compose(viewport, DEFAULT_THEME as HudTheme);
    expect(model.recordingsShown).toEqual([arc, lab]);
    expect(model.recordingsAxis).toEqual({ startMs: base - 12, endMs: base + 200_040 });
  });
});
