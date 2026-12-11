import { describe, expect, it, vi } from 'vitest';
import { drivers, History, NormFsClient, type Frame, type IndexEntry, type StationStats } from '@normacore/station-client';
import { MockStation, appendSyntheticFrame } from '@normacore/station-client/testing';
import { ConsoleModel } from './model.svelte.ts';
import { SiteModel, withdrawMotion } from './site.svelte.ts';
import { StationSession } from '../session/station.svelte.ts';
import { DEFAULT_THEME } from '../hud/themes.ts';
import type { HudTheme } from '../hud/theme.ts';
import { TRACE_SAMPLES } from './trace.ts';
import { buildScene, placeTree } from '../hud/scene.ts';
import { turnMs } from '../layout/motion.ts';
import { component, componentsOf, row } from '../layout/tree.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import { TimeAxis } from '../timeline/model.ts';
import { onConsoleClock } from '../timeline/merge.ts';
import { CHANGES_KEPT, ChangeLog } from './changes.ts';
import { kindOf } from '../layout/kinds.ts';
import { parseOrbit } from '../layout/orbit.ts';
import { EMPTY_BENCH } from '../bench/document.ts';
import type { Arrangement } from './arrangement.ts';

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
  const site = new SiteModel('bench-a', 'bench-a.lan', 'ws://station.local', session, timeline, readIndex);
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
    const benchA = site('bench-a');
    const lab = site('bench-b');
    const model = new ConsoleModel([benchA, lab]);
    expect(model.sites.map((shown) => shown.id)).toEqual(['bench-a', 'bench-b']);
    expect(model.site()).toBe(benchA);
    expect(model.site('bench-b')).toBe(lab);
    expect(model.site('field')).toBeUndefined();
    // The bar acts on the first site until another is made current; a site taken out is not current any more.
    expect(model.current).toBe(benchA);
    model.currentId = 'bench-b';
    expect(model.current).toBe(lab);
    model.removeSite('bench-b');
    expect(model.sites.map((shown) => shown.id)).toEqual(['bench-a']);
    expect(model.current).toBe(benchA);
    expect(model.currentId).toBeNull();
    // Nothing comes of taking out a site the console does not show.
    model.removeSite('nowhere');
    expect(model.sites).toHaveLength(1);
  });

  it('shows every site in one scene input, each with a stretch of its own in the one grid the GPU reads', () => {
    const model = new ConsoleModel([site('bench-a'), site('bench-b')]);
    const input = model.compose(viewport, DEFAULT_THEME as HudTheme);
    expect(input.sites.map((shown) => [shown.id, shown.label])).toEqual([
      ['bench-a', 'bench-a'],
      ['bench-b', 'bench-b'],
    ]);
    // Each site's sight is its own; its keys are the ones its station knows, as a tree names them.
    expect(input.sites[0]!.robots).toEqual([]);
    expect(input.sites[0]!.timeline?.follow).toBe(true);
    expect(input.sites[0]!.timeline?.loading).toBe(true);
    const [benchA, lab] = input.sites;
    expect(benchA!.traces).toHaveLength(8 * TRACE_SAMPLES);
    // The sites' grids are one after another in the scene's, in the sites' order.
    expect(lab!.traces.byteOffset - benchA!.traces.byteOffset).toBe(benchA!.traces.byteLength);
    expect(benchA!.traces.buffer).toBe(input.traces.buffer);
    expect(input.traces).toHaveLength(32 * TRACE_SAMPLES);
    // With no tree set, the default is a column a site, each its traces over its own timeline.
    const { regions } = buildScene(input);
    expect(regions.sites.map((own) => own.site)).toEqual(['bench-a', 'bench-b']);
    expect(regions.sites[0]!.timeline).not.toBeNull();
    expect(regions.sites[1]!.timeline).not.toBeNull();
    expect(regions.sites[0]!.timeline!.x).toBeLessThan(regions.sites[1]!.timeline!.x);
    expect(regions.sites.every((own) => own.bench === null && own.signals !== null)).toBe(true);
  });

  it('gives each bench view a named camera, migrating an inline orbit into it', () => {
    const benchA = site('bench-a');
    const model = new ConsoleModel([benchA]);
    expect(benchA.viewCamera('main')).not.toBeNull();
    model.setLayout(
      row([
        component('bench', undefined, {}, { orbit: 'overhead' }),
        component('bench', 'inspect', {}, { orbit: { preset: 'close' }, camera: 'inspect', frustums: 'all' }),
      ]),
    );
    // The unkeyed view's inline orbit became the main camera; the keyed view's became its own camera.
    expect(benchA.viewCamera('main')!.orbit.points[0]).toMatchObject({ name: 'overhead', elevation: 78 });
    expect(benchA.viewCamera('inspect')!.orbit.points).toHaveLength(3);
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
    expect(benchA.viewCameras.size).toBe(2);
    const input = model.compose(viewport, DEFAULT_THEME as HudTheme);
    expect([...input.viewCameras!.get('bench-a')!.keys()]).toEqual(['main', 'inspect']);
  });

  it('seek every site to one moment of the console\'s clock, each by its own station\'s clock, and return them all to live', () => {
    const benchA = site('bench-a');
    const lab = site('bench-b');
    const base = 1_760_000_000_000;
    const recorded = new TimeAxis(Array.from({ length: 21 }, (_, id) => ({ id: BigInt(id), timeMs: base + id * 10_000 })));
    for (const at of [benchA, lab]) {
      at.timeline.overview = { first: 0n, last: 20n, axis: recorded, buckets: 2, activity: new Uint8Array(2), families: new Uint8Array(2), startups: [] };
      at.timeline.noteFrame({ id: 20n, timeMs: base + 200_000 });
    }
    // Bench A's station clock runs 12 ms ahead of the console's, the lab's 40 ms behind; neither window reaches the moment asked for.
    benchA.session.stats = { clockOffsetMs: 12 } as StationStats;
    lab.session.stats = { clockOffsetMs: -40 } as StationStats;
    const model = new ConsoleModel([benchA, lab]);
    expect(model.sites.map((shown) => shown.clockOffsetMs())).toEqual([12, -40]);
    const moment = base + 50_000;
    model.seek(moment);
    expect([benchA.timeline.follow, lab.timeline.follow]).toEqual([false, false]);
    // Each cursor is the one moment on its own station's clock; both windows moved to hold it.
    expect([benchA.timeline.cursorMs, lab.timeline.cursorMs]).toEqual([moment + 12, moment - 40]);
    expect([benchA, lab].every((at) => at.timeline.window.startMs < moment && moment < at.timeline.window.endMs)).toBe(true);
    expect([onConsoleClock(benchA.timeline.cursorMs!, 12), onConsoleClock(lab.timeline.cursorMs!, -40)]).toEqual([moment, moment]);
    // A moment inside a window moves the window not at all.
    const window = benchA.timeline.window;
    model.seek(moment + 1000);
    expect(benchA.timeline.window).toEqual(window);
    expect(benchA.timeline.cursorMs).toBe(moment + 1000 + 12);
    // Back to live, every site.
    model.followLive();
    expect([benchA.timeline.follow, lab.timeline.follow]).toEqual([true, true]);
    expect([benchA.timeline.cursorMs, lab.timeline.cursorMs]).toEqual([null, null]);
    // Only the sites named.
    model.seek(moment, [lab]);
    expect([benchA.timeline.follow, lab.timeline.follow]).toEqual([true, false]);
  });

  it('shows on the recordings band the sites the tree names there, or every site, with the axis of their recordings on the console\'s clock', () => {
    const benchA = site('bench-a');
    const lab = site('bench-b');
    const base = 1_760_000_000_000;
    const recorded = new TimeAxis([{ id: 0n, timeMs: base }, { id: 1n, timeMs: base + 200_000 }]);
    for (const at of [benchA, lab]) {
      at.timeline.overview = { first: 0n, last: 1n, axis: recorded, buckets: 1, activity: new Uint8Array([200]), families: new Uint8Array([1]), startups: [] };
    }
    benchA.session.stats = { clockOffsetMs: 12 } as StationStats;
    lab.session.stats = { clockOffsetMs: -40 } as StationStats;
    const model = new ConsoleModel([benchA, lab]);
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
    expect(model.recordingsShown).toEqual([benchA, lab]);
    expect(model.recordingsAxis).toEqual({ startMs: base - 12, endMs: base + 200_040 });
  });
});

describe('every change to what the console shows is logged where it is made', () => {
  const viewport = { width: 1600, height: 1000 };
  const site = (id: string): SiteModel => new SiteModel(id, id, `ws://${id}`, new StationSession(), new Timeline(vi.fn()));
  /** A console of one site, or two, with its log on a clock the test moves. */
  const consoleOf = (...ids: string[]) => {
    const clock = { now: 1_760_000_000_000 };
    const sites = ids.map(site);
    const model = new ConsoleModel(sites, new ChangeLog(() => clock.now));
    return { model, clock, sites, changes: () => model.changes.since().changes };
  };

  it('logs a tree set at the screen as one change of a person, with each panel and the camera it made', () => {
    const { model, changes } = consoleOf('bench-a');
    model.setLayout(row([component('bench', undefined, {}, { orbit: 'overhead' }), component('signals')]));
    expect(changes()).toHaveLength(1);
    const [made] = changes();
    expect(made).toMatchObject({ change: 1, by: 'person' });
    expect(made!.changed).toEqual(
      expect.arrayContaining([
        { site: 'bench-a', camera: 'main', said: 'now holds one viewpoint (overhead)' },
        { site: 'bench-a', view: 'default', panel: 'bench', said: 'placed on the screen' },
      ]),
    );
    // The same tree again is no change.
    model.setLayout(row([component('bench', undefined, {}, { orbit: 'overhead' }), component('signals')]));
    expect(model.changes.latest).toBe(1);
    // Going back is a change like another, a person's here, and says what it put back; where the console is as it stood then already, it is none.
    model.restore(0);
    expect(changes()[1]).toMatchObject({ change: 2, by: 'person' });
    // The camera the tree named is the site's own from the start: the orbit the tree gave it goes, and the camera stays.
    expect(changes()[1]!.changed).toEqual([
      { site: 'bench-a', camera: 'main', said: 'back as found; altered since by change 1 (a person)' },
      { said: 'the panels are back as found; altered since by change 1 (a person)' },
    ]);
    model.restore(0);
    expect(model.changes.latest).toBe(2);
    // Forward again is going back to the change before the restore: the tree, and the orbit it gave the camera.
    model.restore(1);
    expect(changes()[2]!.changed).toEqual([
      { site: 'bench-a', camera: 'main', said: 'back as after change 1; altered since by change 2 (a person)' },
      { said: 'the panels are back as after change 1; altered since by change 2 (a person)' },
    ]);
    expect(model.layout).toEqual(model.arrangementAfter(1)!.tree);
  });

  it('says a tree is at rest once its panels have travelled, where the screen has been drawn', () => {
    const { model, clock, changes } = consoleOf('bench-a');
    // Before a scene is drawn nothing is on its way anywhere.
    model.setLayout(row([component('signals'), component('timeline')]));
    expect(changes()[0]).toMatchObject({ atMs: clock.now, doneAtMs: clock.now });
    model.compose(viewport, DEFAULT_THEME as HudTheme, undefined, 0);
    // Long after, the panels changing places take as long as the farthest of them travels.
    model.compose(viewport, DEFAULT_THEME as HudTheme, undefined, 60_000);
    clock.now += 5000;
    vi.spyOn(performance, 'now').mockReturnValue(60_000);
    try {
      model.setLayout(row([component('timeline'), component('signals')]));
    } finally {
      vi.restoreAllMocks();
    }
    const glide = turnMs(placeTree(1600, 1000, row([component('signals'), component('timeline')])), placeTree(1600, 1000, row([component('timeline'), component('signals')])));
    expect(glide).toBeGreaterThan(300);
    expect(changes()[1]).toMatchObject({ atMs: clock.now, doneAtMs: clock.now + glide });
  });

  it('says a camera set walking is at rest when it reaches its first point, where a view looks through it', () => {
    const { model, clock, sites, changes } = consoleOf('bench-a');
    model.setLayout(row([component('bench'), component('signals')]));
    const walk = { name: 'main', orbit: { ...sites[0]!.viewCamera('main')!.orbit, travel: 3 } };
    sites[0]!.setViewCamera(walk);
    expect(changes()[1]).toMatchObject({ by: 'person', atMs: clock.now, doneAtMs: clock.now + 3000 });
    expect(changes()[1]!.changed).toEqual([{ site: 'bench-a', view: 'default', camera: 'main', said: expect.stringMatching(/^looks through main, which holds one viewpoint/) }]);
    // The same camera said again is no change; one no view looks through moves nothing on the screen.
    sites[0]!.setViewCamera(walk);
    expect(model.changes.latest).toBe(2);
    sites[0]!.setViewCamera({ name: 'spare', orbit: walk.orbit });
    expect(changes()[2]).toMatchObject({ doneAtMs: clock.now, changed: [{ site: 'bench-a', camera: 'spare' }] });
    expect(sites[0]!.removeViewCamera('spare')).toBe(true);
    expect(changes()[3]!.changed).toEqual([{ site: 'bench-a', camera: 'spare', said: "taken out of the site's cameras" }]);
    // A tree that gives a view already shown another orbit sets its camera gliding too.
    model.setLayout(row([component('bench', undefined, {}, { orbit: { points: ['front', 'right'], travel: 4 } }), component('signals')]));
    expect(changes()[4]).toMatchObject({ change: 5, doneAtMs: clock.now + 4000 });
    // A camera that stands at a station camera walks nothing and is there at once; its receipt says what it sees with, and what was assumed.
    sites[0]!.setViewCamera({ ...walk, through: 'camera:top' });
    expect(changes()[5]).toMatchObject({ change: 6, doneAtMs: clock.now });
    expect(changes()[5]!.changed).toEqual([
      {
        site: 'bench-a',
        view: 'default',
        camera: 'main',
        said: "looks through main, which stands at station camera camera:top and looks the way it looks, seeing 60° across and 46.8° down (4:3, as it has shown no frame yet); the 60° across is assumed: nothing the console reads says this camera's own",
      },
    ]);
  });

  it('says who made a change: a person at the screen, the agent for what its call alters, the station for what its connection does', () => {
    const { model, sites, changes } = consoleOf('bench-a');
    const [benchA] = sites;
    benchA!.start();
    benchA!.allowMotion(true);
    benchA!.allowMotion(true);
    expect(changes()).toMatchObject([{ change: 1, by: 'person', changed: [{ site: 'bench-a', said: 'Motion is allowed: an agent may move its servos' }] }]);
    // The station leaving takes Motion away, and that is the station's doing; once is once.
    const client = benchA!.session.client as unknown as { emit(event: 'status', status: string): void };
    client.emit('status', 'reconnecting');
    client.emit('status', 'disconnected');
    expect(benchA!.motionAllowed).toBe(false);
    expect(changes()[1]).toMatchObject({ change: 2, by: 'station', changed: [{ site: 'bench-a', said: 'Motion is withdrawn: the station is reconnecting' }] });
    expect(model.changes.latest).toBe(2);
    // What a call alters through the model's own mutators is the agent's, the cameras a tree made with it.
    const { change } = model.changes.together(() => model.setLayout(row([component('bench', 'close', {}, { orbit: 'overhead' })])), 'agent');
    expect(change).toMatchObject({ change: 3, by: 'agent' });
    expect(change!.changed.map((changed) => changed.camera ?? changed.panel)).toEqual(expect.arrayContaining(['close', 'bench close']));
    benchA!.stop();
  });

  it('withdraws Motion from one site or from every site, as a person, and logs only what it changed', () => {
    const { sites, changes } = consoleOf('bench-a', 'bench-b');
    const [benchA, benchB] = sites;
    benchA!.allowMotion(true);
    benchB!.allowMotion(true);
    // The tray's line for one site turns that site's off.
    withdrawMotion(sites, 'bench-b');
    expect([benchA!.motionAllowed, benchB!.motionAllowed]).toEqual([true, false]);
    // The tray's line for every site, and the Motion panel's button, turn off what is on; a site already off is no change.
    withdrawMotion(sites);
    expect(benchA!.motionAllowed).toBe(false);
    expect(changes().map((change) => [change.by, change.changed[0]!.site, change.changed[0]!.said])).toEqual([
      ['person', 'bench-a', 'Motion is allowed: an agent may move its servos'],
      ['person', 'bench-b', 'Motion is allowed: an agent may move its servos'],
      ['person', 'bench-b', 'Motion is withdrawn: an agent may not move its servos'],
      ['person', 'bench-a', 'Motion is withdrawn: an agent may not move its servos'],
    ]);
  });

  it('logs lanes, the bench and the library where each is changed', () => {
    const { model, sites, changes } = consoleOf('bench-a');
    const session = sites[0]!.session;
    const unsaid = session.bench.config;
    session.bench.apply([{ op: 'set', key: 'bus:5A00000001', change: { label: 'Lamp' } }]);
    expect(changes()[0]).toMatchObject({ by: 'person', changed: [{ site: 'bench-a', robot: 'bus:5A00000001', said: 'label is now "Lamp"' }] });
    // Operations that change nothing are no change.
    session.bench.apply([{ op: 'set', key: 'bus:5A00000001', change: { label: 'Lamp' } }]);
    expect(model.changes.latest).toBe(1);
    // The whole of what was said of it, put as it was before: a change, told by what became of each thing.
    expect(session.bench.put(unsaid)).toBe(true);
    expect(changes()[1]!.changed).toEqual([{ site: 'bench-a', robot: 'bus:5A00000001', said: 'what was said of it is taken back' }]);
    // Lanes the session chose by itself are the station's; an unpin of what is no lane is nothing.
    session.onLanes!(['system/cpu'], 'chosen');
    session.unpin('system/none');
    expect(changes()[2]).toMatchObject({ by: 'station', changed: [{ site: 'bench-a', lanes: ['system/cpu'] }] });
    expect(model.changes.latest).toBe(3);
    // A kind defined, defined again, and removed.
    const gauge = { name: 'test-gauge', what: 'how warm the servos of one arm are', of: 'robot', parts: { bars: { bus: '$key', field: 'temperature', max: 80 } } };
    const problems: string[] = [];
    const defined = model.defineKind(gauge, problems);
    if (defined) {
      model.defineKind(gauge);
      expect(model.removeKind('test-gauge')).toBe(true);
      expect(changes().slice(3).map((made) => made.changed[0])).toEqual([
        { kind: 'test-gauge', said: 'defined: a tree may place it' },
        { kind: 'test-gauge', said: 'defined again' },
        { kind: 'test-gauge', said: 'taken out of the library' },
      ]);
    }
    expect(defined, problems.join('; ')).not.toBeNull();
    expect(kindOf('test-gauge')).toBeNull();
    expect(model.removeKind('test-gauge')).toBe(false);
    expect(model.removeKind('bench')).toBe(false);
  });

  it('says of lanes left to the console that they are its choice again, by whoever left them to it', () => {
    const { model, sites, changes } = consoleOf('bench-a');
    const session = sites[0]!.session;
    // The session has seen nothing of a station here, so what it tells of is told for it.
    session.onLanes!(['system/cpu', 'system/memory'], 'automatic');
    expect(changes()[0]).toMatchObject({ by: 'person', changed: [{ site: 'bench-a', lanes: ['system/cpu', 'system/memory'], said: "the lanes are the console's choice again: system/cpu and system/memory, which moved the most" }] });
    // Left to it before it has seen enough to choose: there are no lanes to name, and the sentence says what becomes of them.
    model.changes.together(() => session.onLanes!([], 'automatic'), 'agent');
    expect(changes()[1]).toMatchObject({ by: 'agent' });
    expect(changes()[1]!.changed).toEqual([{ site: 'bench-a', said: "the lanes are the console's choice again: it pins the signals that move the most once it has seen enough of the station" }]);
    // Lanes said whole, as they were said before.
    session.onLanes!(['system/cpu'], 'said');
    session.onLanes!([], 'said');
    expect(changes().slice(2).map((made) => made.changed[0])).toEqual([
      { site: 'bench-a', lanes: ['system/cpu'], said: 'the lanes are as said: system/cpu' },
      { site: 'bench-a', said: 'no lane is pinned, as said' },
    ]);
    // The session's own mutators tell of theirs: a session that pins nothing it has not seen changes nothing.
    expect(session.lanesToConsole()).toBe(false);
    expect(model.changes.latest).toBe(4);
  });

  it('logs the timelines of several sites moved as one change, and a drag as what it came to', () => {
    const { model, clock, sites, changes } = consoleOf('bench-a', 'bench-b');
    const base = 1_760_000_000_000;
    const recorded = new TimeAxis(Array.from({ length: 21 }, (_, id) => ({ id: BigInt(id), timeMs: base + id * 10_000 })));
    for (const at of sites) {
      at.timeline.overview = { first: 0n, last: 20n, axis: recorded, buckets: 2, activity: new Uint8Array(2), families: new Uint8Array(2), startups: [] };
      at.timeline.noteFrame({ id: 20n, timeMs: base + 200_000 });
    }
    // The station's frames arriving move a window that follows it, and are no change.
    expect(model.changes.latest).toBe(0);
    model.seek(base + 50_000);
    expect(changes()).toHaveLength(1);
    // The window moved to hold the moment and the cursor put there are said once for each site, as they came to be.
    expect(changes()[0]!.changed.map((changed) => changed.site)).toEqual(['bench-a', 'bench-b']);
    expect(changes()[0]!.changed[0]!.said).toContain(`(${base + 50_000} on the station's clock)`);
    // A drag: a change at every move, of which the log keeps the last.
    for (let move = 1; move <= 20; move += 1) {
      clock.now += 16;
      model.seek(base + 50_000 + move * 100);
    }
    expect(model.changes.latest).toBe(21);
    expect(changes().map((made) => made.change)).toEqual([21]);
    // Back to live is a change; again, with every site live already, it is none.
    clock.now += 5000;
    model.followLive();
    model.followLive();
    expect(changes().map((made) => made.change)).toEqual([21, 22]);
    expect(changes()[1]!.changed.map((changed) => changed.said)).toEqual([expect.stringContaining('follows the station live'), expect.stringContaining('follows the station live')]);
    // One site's own timeline, at the screen.
    sites[1]!.timeline.setSpan(300_000);
    expect(changes()[2]).toMatchObject({ change: 23, by: 'person', changed: [{ site: 'bench-b' }] });
  });

  it('logs a site taken out, and nothing of the console as it is found', () => {
    const { model, changes } = consoleOf('bench-a', 'bench-b');
    model.changes.asFound(() => model.setLayout(row([component('signals')])));
    expect(model.changes.latest).toBe(0);
    model.removeSite('bench-b');
    model.removeSite('nowhere');
    expect(changes()).toMatchObject([{ change: 1, by: 'person', changed: [{ site: 'bench-b', said: 'taken out of the console, its station let go' }] }]);
  });
});

describe('the arrangement of the screen is kept as it stood after each change', () => {
  const site = (id: string, session = new StationSession()): SiteModel => new SiteModel(id, id, `ws://${id}`, session, new Timeline(vi.fn()));
  const consoleOf = (...sites: SiteModel[]) => {
    const clock = { now: 1_760_000_000_000 };
    const model = new ConsoleModel(sites, new ChangeLog(() => clock.now));
    return { model, clock };
  };
  /** An arrangement written out, its maps as lists: what it said when it was taken, to hold against what it says later. */
  const written = (arrangement: Arrangement | null): string =>
    JSON.stringify(arrangement && { ...arrangement, sites: [...arrangement.sites].map(([id, at]) => [id, { ...at, cameras: [...at.cameras] }]) });
  const GAUGE = { name: 'kept-gauge', what: 'how warm the servos of one arm are', of: 'robot', parts: { bars: { bus: '$key', field: 'temperature', max: 80 } } };

  it('keeps every part by the change it stood after, and as found at 0: none is altered by what comes later', () => {
    const benchA = site('bench-a');
    const session = benchA.session;
    const { model } = consoleOf(benchA);
    expect(model.arrangementAfter(0)).toEqual({
      tree: null,
      kinds: [],
      sites: new Map([['bench-a', { attach: 1, bench: EMPTY_BENCH, cameras: benchA.viewCameras, lanes: 'automatic', timeline: { follow: true, spanMs: 60_000, window: null, cursorMs: null } }]]),
    });
    const stood: string[] = [written(model.arrangementAfter(0))];
    const made = (change: () => void): Arrangement => {
      change();
      const after = model.arrangementAfter(model.changes.latest)!;
      expect(model.changes.latest).toBe(stood.length);
      stood.push(written(after));
      return after;
    };
    const at = (arrangement: Arrangement) => arrangement.sites.get('bench-a')!;

    // The tree, and the camera it made on the way.
    const tree = made(() => model.setLayout(row([component('bench', undefined, {}, { orbit: 'overhead' }), component('signals')])));
    expect(tree.tree).toBe(model.layout);
    expect(at(tree).cameras.get('main')!.orbit).toEqual(parseOrbit('overhead'));
    // What is said of the bench.
    const bench = made(() => session.bench.apply([{ op: 'set', key: 'bus:5A00000001', change: { label: 'Lamp' } }]));
    expect(at(bench).bench).toBe(session.bench.config);
    expect(at(tree).bench).toBe(EMPTY_BENCH);
    // A view camera.
    const camera = made(() => benchA.setViewCamera({ name: 'top', orbit: parseOrbit('overhead') }));
    expect(at(camera).cameras).toBe(benchA.viewCameras);
    expect([...at(camera).cameras.keys()]).toEqual(['main', 'top']);
    expect([...at(bench).cameras.keys()]).toEqual(['main']);
    // The lanes. The session has seen nothing of a station here, so they are put by hand and told as the session tells of them.
    const lanes = made(() => {
      session.pinned = ['system/cpu'];
      session.lanesAutomatic = false;
      session.onLanes!(['system/cpu'], 'said');
    });
    expect(at(lanes).lanes).toEqual(['system/cpu']);
    expect(at(camera).lanes).toBe('automatic');
    // The timeline.
    const timeline = made(() => benchA.timeline.setSpan(300_000));
    expect(at(timeline).timeline).toEqual({ follow: true, spanMs: 300_000, window: null, cursorMs: null });
    expect(at(lanes).timeline.spanMs).toBe(60_000);
    // The library.
    const library = made(() => expect(model.defineKind(GAUGE)).not.toBeNull());
    expect(library.kinds.map((kind) => kind.name)).toEqual(['kept-gauge']);
    expect(library.kinds[0]).toBe(kindOf('kept-gauge'));
    expect(timeline.kinds).toEqual([]);
    const removed = made(() => model.removeKind('kept-gauge'));
    expect(removed.kinds).toEqual([]);

    // The latest is the console as it stands; a change not made yet has none.
    expect(written(model.arrangementAfter(7))).toBe(written(model.arrangement()));
    expect(model.arrangementAfter(8)).toBeNull();
    // Every one says what it said when it was taken: what came later altered none of them.
    expect(stood.map((_, change) => written(model.arrangementAfter(change)))).toEqual(stood);
    // Each change altered something of it; the kind taken out again left it as it stood before the kind was defined.
    expect(new Set(stood.slice(0, 7)).size).toBe(7);
    expect(stood[7]).toBe(stood[5]);
    // Motion is not of the arrangement, though it is a change: the arrangement stands as it stood.
    benchA.allowMotion(true);
    expect(model.changes.latest).toBe(8);
    expect(written(model.arrangementAfter(8))).toBe(stood[7]);
  });

  it('keeps none for a change the log no longer keeps; as found stays for as long as the console runs', () => {
    const benchA = site('bench-a');
    const { model, clock } = consoleOf(benchA);
    // A run: a later change of the same gesture takes the place of the one before.
    benchA.timeline.setSpan(5_000);
    clock.now += 16;
    benchA.timeline.setSpan(15_000);
    expect(model.changes.since().changes.map((change) => change.change)).toEqual([2]);
    expect(model.arrangementAfter(1)).toBeNull();
    expect(model.arrangementAfter(2)!.sites.get('bench-a')!.timeline.spanMs).toBe(15_000);
    // More changes than are kept: the oldest go, and their arrangements with them.
    clock.now += 5_000;
    for (let change = 0; change < CHANGES_KEPT + 3; change += 1) {
      benchA.allowMotion(change % 2 === 0);
    }
    const kept = model.changes.since().changes.map((change) => change.change);
    expect(kept).toHaveLength(CHANGES_KEPT);
    expect(kept[0]).toBe(6);
    expect([2, 3, 4, 5].map((change) => model.arrangementAfter(change))).toEqual([null, null, null, null]);
    expect(kept.every((change) => model.arrangementAfter(change) !== null)).toBe(true);
    expect(model.arrangementAfter(0)!.sites.get('bench-a')!.timeline.spanMs).toBe(60_000);
  });

  it('takes the console as it opens for as found: a tree and a station given with its address are no change', () => {
    const { model } = consoleOf(site('bench-a'));
    model.changes.asFound(() => model.setLayout(row([component('signals')])));
    expect(model.changes.latest).toBe(0);
    expect(model.arrangementAfter(0)!.tree).toBe(model.layout);
    expect(model.layout).not.toBeNull();
  });

  it('takes the configuration kept for a bench as what the bench was said to be all along, once its station shows what is on it', () => {
    // What was said of this bench in another run, kept where the window keeps it.
    const keptConfig = { version: 2, things: {}, cameras: { [`camera:${THERMAL}`]: { label: 'Heat' } }, links: [] };
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key.startsWith('normacore-cockpit.bench.') ? JSON.stringify(keptConfig) : null), setItem: () => undefined });
    try {
      const benchA = site('bench-a');
      const session = benchA.session;
      const { model } = consoleOf(benchA);
      // A change made before the station has shown anything: the bench is not yet known for the one it is.
      model.setLayout(row([component('signals')]));
      expect(model.arrangementAfter(1)!.sites.get('bench-a')!.bench).toBe(EMPTY_BENCH);
      session.bench.noteFrame({ id: 10n, localStampNs: '200000000', entries: [{ queueId: THERMAL, queueType: 'QDT_HIKMICRO_THERMAL', data: {} }] });
      expect(session.bench.config).toEqual(keptConfig);
      // No change was made; the console as found, and as it stood after the change made meanwhile, has the bench as it was kept.
      expect(model.changes.latest).toBe(1);
      expect(model.arrangementAfter(0)!.sites.get('bench-a')!.bench).toBe(session.bench.config);
      expect(model.arrangementAfter(1)!.sites.get('bench-a')!.bench).toBe(session.bench.config);
      // What is said of it from here on is a change like any other, and alters none before it.
      const loaded = session.bench.config;
      session.bench.apply([{ op: 'setCamera', key: `camera:${THERMAL}`, change: { label: 'Warmth' } }]);
      expect(model.arrangementAfter(2)!.sites.get('bench-a')!.bench).toBe(session.bench.config);
      expect(model.arrangementAfter(1)!.sites.get('bench-a')!.bench).toBe(loaded);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('tells a site taken out and attached again from the one that was there', () => {
    const { model } = consoleOf(site('bench-a'), site('bench-b'));
    const attachOf = (change: number, id: string): number | undefined => model.arrangementAfter(change)!.sites.get(id)?.attach;
    expect([attachOf(0, 'bench-a'), attachOf(0, 'bench-b')]).toEqual([1, 2]);
    model.removeSite('bench-b');
    expect(attachOf(1, 'bench-b')).toBeUndefined();
    // Attached again, as the console attaches a station: here without one to connect to.
    (model as unknown as { add(site: SiteModel): void }).add(site('bench-b'));
    model.changes.record({ site: 'bench-b', said: 'attached, at ws://bench-b' });
    expect(attachOf(2, 'bench-b')).toBe(3);
    expect(attachOf(0, 'bench-b')).toBe(2);
  });
});

/** The first `count` synthetic frames of a mock station, read back as the live feed delivers them: four signals of the station's own. */
async function readFrames(count: number): Promise<Frame[]> {
  const station = new MockStation();
  for (let n = 0; n < count; n += 1) {
    appendSyntheticFrame(station, n);
  }
  const client = new NormFsClient((bytes) => {
    for (const response of station.handle(bytes)) {
      queueMicrotask(() => client.handle(response));
    }
    return true;
  });
  await client.open();
  return new History(client).readFrames(Array.from({ length: count }, (_, n) => BigInt(n)));
}

describe('putting the arrangement back as it stood after a change', () => {
  const viewport = { width: 1600, height: 1000 };
  const BASE = 1_760_000_000_000;
  const CPU = 'system#data.cpu[0].usage';
  const MEMORY = 'system#data.memory.usedBytes';
  const GAUGE = { name: 'put-back-gauge', what: 'how warm the servos of one arm are', of: 'robot', parts: { bars: { bus: '$key', field: 'temperature', max: 80 } } };
  /**
   * A site whose station has shown `frames` of itself before the console had it: enough of them, and its lanes are chosen
   * already, as found. Its recording is two hundred seconds long, so that its timeline can be held somewhere.
   */
  const site = (id: string, frames: Frame[] = []): SiteModel => {
    const session = new StationSession();
    for (const frame of frames) {
      (session as unknown as { onFrame(frame: Frame): void }).onFrame(frame);
    }
    const timeline = new Timeline(vi.fn());
    const recorded = new TimeAxis(Array.from({ length: 21 }, (_, at) => ({ id: BigInt(at), timeMs: BASE + at * 10_000 })));
    timeline.overview = { first: 0n, last: 20n, axis: recorded, buckets: 2, activity: new Uint8Array(2), families: new Uint8Array(2), startups: [] };
    timeline.noteFrame({ id: 20n, timeMs: BASE + 200_000 });
    return new SiteModel(id, id, `ws://${id}`, session, timeline);
  };
  const consoleOf = (...sites: SiteModel[]) => {
    const clock = { now: BASE };
    const model = new ConsoleModel(sites, new ChangeLog(() => clock.now));
    /** A change as an agent's call makes it. */
    const agent = <T>(work: () => T) => model.changes.together(work, 'agent');
    return { model, clock, agent, changes: () => model.changes.since().changes };
  };
  const written = (arrangement: Arrangement | null): string =>
    JSON.stringify(arrangement && { ...arrangement, sites: [...arrangement.sites].map(([id, at]) => [id, { ...at, cameras: [...at.cameras] }]) });
  const put = (made: ReturnType<ConsoleModel['restore']>) => {
    if ('problem' in made) {
      throw new Error(made.problem);
    }
    return made;
  };

  it('puts every part back as found after changes to every part, as one change that says of each whose change it was', async () => {
    const benchA = site('bench-a', await readFrames(40));
    const session = benchA.session;
    const { model, agent, changes } = consoleOf(benchA);
    const found = written(model.arrangementAfter(0));
    const chosen = [...session.pinned];
    expect(chosen).toHaveLength(4);

    agent(() => model.setLayout(row([component('signals'), component('bench', 'close', {}, { orbit: 'overhead' })])));
    session.bench.apply([{ op: 'set', key: 'bus:5A00000001', change: { label: 'Lamp' } }]);
    agent(() => benchA.setViewCamera({ name: 'main', orbit: parseOrbit('overhead') }));
    session.unpin(chosen[0]!);
    model.seek(BASE + 50_000);
    agent(() => expect(model.defineKind(GAUGE)).not.toBeNull());
    // Motion is a change, and no part of the arrangement: it is not put back.
    benchA.motionAllowed = true;
    model.changes.record({ site: 'bench-a', said: 'Motion is allowed: an agent may move its servos' });
    expect(model.changes.latest).toBe(7);
    expect(written(model.arrangement())).not.toBe(found);

    const { made, change } = agent(() => model.restore(0));
    expect(put(made)).toEqual({
      putBack: [
        { part: { part: 'tree' }, altered: [{ change: 1, by: 'agent' }] },
        { part: { part: 'kind', kind: 'put-back-gauge' }, altered: [{ change: 6, by: 'agent' }] },
        { part: { part: 'bench', site: 'bench-a' }, altered: [{ change: 2, by: 'person' }] },
        { part: { part: 'camera', site: 'bench-a', camera: 'main' }, altered: [{ change: 3, by: 'agent' }] },
        { part: { part: 'camera', site: 'bench-a', camera: 'close' }, altered: [{ change: 1, by: 'agent' }] },
        { part: { part: 'lanes', site: 'bench-a' }, altered: [{ change: 4, by: 'person' }] },
        { part: { part: 'timeline', site: 'bench-a' }, altered: [{ change: 5, by: 'person' }] },
      ],
      attachedSince: [],
      takenOutSince: [],
    });
    // One change, the agent's, with a number of its own: each part put back is said once, by the name a read names it by.
    expect(changes().at(-1)).toBe(change);
    expect(change).toMatchObject({ change: 8, by: 'agent' });
    expect(change!.changed).toEqual([
      { site: 'bench-a', camera: 'main', said: 'back as found; altered since by change 3 (the agent)' },
      { said: 'the panels are back as found; altered since by change 1 (the agent)' },
      { site: 'bench-a', camera: 'close', said: 'taken out again, as found; altered since by change 1 (the agent)' },
      { kind: 'put-back-gauge', said: 'out of the library again, as found; altered since by change 6 (the agent)' },
      { site: 'bench-a', said: 'what is said of its bench is back as found; altered since by change 2 (a person)' },
      // The lanes by their signals' ids, and the sentence by what the lanes show: the path, for a signal the station gives no other name.
      {
        site: 'bench-a',
        lanes: [...session.pinned],
        said: "the console's choice again, as found: data.memory.usedBytes, data.cpu[0].usage, data.cpu[1].usage and data.memory.totalBytes now, which may not be what it chose then; altered since by change 4 (a person)",
      },
      { site: 'bench-a', said: 'its timeline is back as found; altered since by change 5 (a person)' },
    ]);
    // The console is arranged as it was found, and the arrangement kept for the restore is that.
    expect(written(model.arrangement())).toBe(found);
    expect(written(model.arrangementAfter(8))).toBe(found);
    expect(model.layout).toBeNull();
    expect(session.bench.config).toBe(EMPTY_BENCH);
    expect([...benchA.viewCameras.keys()]).toEqual(['main']);
    expect(session.lanesAutomatic).toBe(true);
    expect(session.pinned).toHaveLength(4);
    expect(benchA.timeline.follow).toBe(true);
    expect(kindOf('put-back-gauge')).toBeNull();
    expect(benchA.motionAllowed).toBe(true);
  });

  it('puts a person\'s change back as it does an agent\'s, and says whose each was', () => {
    const benchA = site('bench-a');
    const { model, agent } = consoleOf(benchA);
    benchA.setViewCamera({ name: 'main', orbit: parseOrbit('overhead') });
    agent(() => benchA.setViewCamera({ name: 'main', orbit: parseOrbit('close') }));
    benchA.setViewCamera({ name: 'main', orbit: parseOrbit('overview') });
    benchA.timeline.setSpan(300_000);
    const { change } = agent(() => model.restore(0));
    expect(change!.changed).toEqual([
      { site: 'bench-a', camera: 'main', said: 'back as found; altered since by change 1 (a person), change 2 (the agent) and change 3 (a person)' },
      { site: 'bench-a', said: 'its timeline is back as found; altered since by change 4 (a person)' },
    ]);
    // Back to after the person's first change: what the agent and the person did after it is put back, and the restore that undid it.
    const back = agent(() => model.restore(1)).change!;
    expect(back.changed).toEqual([{ site: 'bench-a', camera: 'main', said: 'back as after change 1; altered since by change 2 (the agent), change 3 (a person) and change 5 (the agent)' }]);
    expect(benchA.viewCamera('main')!.orbit).toEqual(parseOrbit('overhead'));
  });

  it('is itself a change: a restore to the number before it puts back what it undid, and there is no other redo', () => {
    const benchA = site('bench-a');
    const { model, agent } = consoleOf(benchA);
    agent(() => model.setLayout(row([component('signals'), component('bench', 'close', {}, { orbit: 'overhead' })])));
    benchA.timeline.setSpan(300_000);
    const after = written(model.arrangementAfter(2));
    const undo = agent(() => model.restore(0)).change!;
    expect(undo.change).toBe(3);
    expect(written(model.arrangement())).toBe(written(model.arrangementAfter(0)));
    const redo = agent(() => model.restore(undo.change - 1)).change!;
    expect(redo.change).toBe(4);
    expect(written(model.arrangement())).toBe(after);
    expect(redo.changed).toEqual([
      { site: 'bench-a', camera: 'close', said: 'back as after change 2; altered since by change 3 (the agent)' },
      { said: 'the panels are back as after change 2; altered since by change 3 (the agent)' },
      { site: 'bench-a', said: 'its timeline is back as after change 2; altered since by change 3 (the agent)' },
    ]);
    // Already as it stood then, the latest change being the one gone back to: nothing is altered, and there is no change.
    const again = agent(() => model.restore(4));
    expect(put(again.made).putBack).toEqual([]);
    expect(again.change).toBeNull();
    expect(agent(() => model.restore(2)).change).toBeNull();
    expect(model.changes.latest).toBe(4);
  });

  // The bug it guards: a held change that could not be made is an entry of the log that altered nothing. Kept without an
  // arrangement, it could not be gone back to; counted among the changes that altered a part, a restore blamed it.
  it('keeps the arrangement as it stood through an entry that altered nothing, goes back to it, and names it for no part', () => {
    const benchA = site('bench-a');
    const { model, agent } = consoleOf(benchA);
    agent(() => benchA.setViewCamera({ name: 'main', orbit: parseOrbit('overhead') }));
    const unmade = model.changes.unmade('views.camera was refused: there is no site "bench-b"', { by: 'agent', forMs: BASE });
    expect(unmade.change).toBe(2);
    expect(written(model.arrangementAfter(2))).toBe(written(model.arrangementAfter(1)));
    benchA.setViewCamera({ name: 'main', orbit: parseOrbit('close') });
    // Back to the entry itself: the screen as it stood then, which is as it stood after the change before it.
    const back = agent(() => model.restore(2));
    expect(put(back.made).putBack).toEqual([{ part: { part: 'camera', site: 'bench-a', camera: 'main' }, altered: [{ change: 3, by: 'person' }] }]);
    expect(benchA.viewCamera('main')!.orbit).toEqual(parseOrbit('overhead'));
    // Back as found, over it: the camera is said to have been altered by the changes that altered it, the entry not among them.
    const found = agent(() => model.restore(0)).change!;
    expect(found.changed).toEqual([{ site: 'bench-a', camera: 'main', said: 'back as found; altered since by change 1 (the agent), change 3 (a person) and change 4 (the agent)' }]);
  });

  it('puts lanes that were said back as said, in their order, and lanes that were the console\'s choice back to it, to choose anew', async () => {
    const benchA = site('bench-a', await readFrames(40));
    const session = benchA.session;
    const { model, agent } = consoleOf(benchA);
    session.setLanes([MEMORY, CPU]);
    agent(() => session.unpin(MEMORY));
    const said = agent(() => model.restore(1)).change!;
    expect(said.changed).toEqual([{ site: 'bench-a', lanes: [MEMORY, CPU], said: 'back as after change 1, showing data.memory.usedBytes and data.cpu[0].usage; altered since by change 2 (the agent)' }]);
    expect(session.pinned).toEqual([MEMORY, CPU]);
    expect(session.lanesAutomatic).toBe(false);
    const automatic = agent(() => model.restore(0)).change!;
    expect(session.lanesAutomatic).toBe(true);
    expect(session.pinned).toHaveLength(4);
    expect(automatic.changed).toEqual([
      {
        site: 'bench-a',
        lanes: [...session.pinned],
        said: "the console's choice again, as found: data.memory.usedBytes, data.cpu[0].usage, data.cpu[1].usage and data.memory.totalBytes now, which may not be what it chose then; altered since by change 1 (a person), change 2 (the agent) and change 3 (the agent)",
      },
    ]);
    // No lanes said, and a station the console has not seen enough of to choose for: both are said without lanes to name.
    session.setLanes([]);
    agent(() => session.pin(CPU));
    expect(agent(() => model.restore(5)).change!.changed).toEqual([{ site: 'bench-a', said: 'no lane is pinned, as after change 5; altered since by change 6 (the agent)' }]);
    expect(session.pinned).toEqual([]);
    expect(session.lanesAutomatic).toBe(false);
    const fresh = site('bench-b');
    const other = consoleOf(fresh);
    fresh.session.pinned = [CPU];
    fresh.session.lanesAutomatic = false;
    fresh.session.onLanes!([CPU], 'said');
    expect(other.agent(() => other.model.restore(0)).change!.changed).toEqual([
      { site: 'bench-b', said: "the lanes are the console's choice again, as found: it pins the signals that move the most once it has seen enough of the station; altered since by change 1 (a person)" },
    ]);
    expect(fresh.session.pinned).toEqual([]);
  });

  it('leaves a site attached since as it is and does not attach again one taken out since: both are told, by id', () => {
    const benchA = site('bench-a');
    const lab = site('bench-b');
    const { model } = consoleOf(benchA, lab);
    lab.setViewCamera({ name: 'main', orbit: parseOrbit('overhead') });
    model.removeSite('bench-b');
    const field = site('field');
    (model as unknown as { add(site: SiteModel): void }).add(field);
    model.changes.record({ site: 'field', said: 'attached, at ws://field' });
    field.setViewCamera({ name: 'main', orbit: parseOrbit('close') });
    benchA.timeline.setSpan(300_000);
    const made = put(model.restore(0));
    expect(made).toEqual({
      putBack: [{ part: { part: 'timeline', site: 'bench-a' }, altered: [{ change: 5, by: 'person' }] }],
      attachedSince: ['field'],
      takenOutSince: ['bench-b'],
    });
    // The sites are the ones there were before the restore, and the one attached since is as it was.
    expect(model.sites.map((shown) => shown.id)).toEqual(['bench-a', 'field']);
    expect(field.viewCamera('main')!.orbit).toEqual(parseOrbit('close'));
    expect(benchA.timeline.spanMs).toBe(60_000);
    // A site of the same id attached again is not the one that was there: it is left, and told as both.
    const again = site('bench-b');
    (model as unknown as { add(site: SiteModel): void }).add(again);
    model.changes.record({ site: 'bench-b', said: 'attached, at ws://bench-b' });
    expect(put(model.restore(1))).toMatchObject({ putBack: [], attachedSince: ['field', 'bench-b'], takenOutSince: ['bench-b'] });
    expect(again.viewCamera('main')!.orbit).not.toEqual(parseOrbit('overhead'));
  });

  it('refuses a change not made yet, and one whose arrangement is no longer kept, saying which is', () => {
    const benchA = site('bench-a');
    const { model, clock } = consoleOf(benchA);
    expect(model.restore(1)).toEqual({ problem: 'there is no change 1 yet: the latest is 0' });
    // A run: the change a later one of the same gesture took the place of.
    benchA.setViewCamera({ name: 'main', orbit: parseOrbit('overhead') });
    benchA.timeline.setSpan(5_000);
    clock.now += 16;
    benchA.timeline.setSpan(15_000);
    expect(model.restore(2)).toEqual({ problem: 'change 2 is no longer kept: change 3, of the same gesture, took its place; the one kept before it is 1' });
    expect(model.restore(9)).toEqual({ problem: 'there is no change 9 yet: the latest is 3' });
    // More changes than are kept: the oldest are gone, and as found is not.
    clock.now += 5_000;
    for (let change = 0; change < CHANGES_KEPT + 2; change += 1) {
      benchA.allowMotion(change % 2 === 0);
    }
    const earliest = model.changes.since().changes[0]!.change;
    expect(model.restore(1)).toEqual({ problem: `change 1 is no longer kept: the earliest kept is ${earliest}, and 0, the console as found, always is` });
    expect(model.changes.latest).toBe(CHANGES_KEPT + 5);
    // What altered a part is told as far back as the changes are kept. The camera's change and the timeline's are gone from the log,
    // and whose they were with them: they are not laid on the earliest change kept, which altered neither. What a change still
    // kept altered is said of it.
    benchA.timeline.setSpan(30_000);
    const made = put(model.restore(0));
    expect(made.putBack).toEqual([
      { part: { part: 'camera', site: 'bench-a', camera: 'main' }, altered: [], unkept: true },
      { part: { part: 'timeline', site: 'bench-a' }, altered: [{ change: CHANGES_KEPT + 6, by: 'person' }], unkept: true },
    ]);
    expect(model.changes.get(model.changes.latest)!.changed).toEqual([
      { site: 'bench-a', camera: 'main', said: 'back as found; altered since by changes no longer kept' },
      { site: 'bench-a', said: `its timeline is back as found; altered since by changes no longer kept and change ${CHANGES_KEPT + 6} (a person)` },
    ]);
    // The arrangement kept on for telling that is not one to go back to.
    expect(model.arrangementAfter(earliest - 1)).toBeNull();
    expect(model.restore(earliest - 1)).toMatchObject({ problem: expect.stringContaining('is no longer kept') });
  });

  it('says of a part nobody is logged as having altered that no change tells of it', () => {
    const benchA = site('bench-a');
    const { model } = consoleOf(benchA);
    benchA.setViewCamera({ name: 'main', orbit: parseOrbit('overhead') });
    // A timeline held, and its window moved by the console itself as the recording grew: no change, and not as it stood.
    model.seek(BASE + 50_000);
    benchA.timeline.window = { startMs: benchA.timeline.window.startMs + 1000, endMs: benchA.timeline.window.endMs + 1000 };
    expect(put(model.restore(2)).putBack).toEqual([{ part: { part: 'timeline', site: 'bench-a' }, altered: [] }]);
    expect(model.changes.get(3)!.changed).toEqual([{ site: 'bench-a', said: 'its timeline is back as after change 2; altered since by no change the log tells of' }]);
  });

  it('says when the screen shows what it put back at rest: the panels\' travel and a camera\'s glide are in it', () => {
    const benchA = site('bench-a');
    const { model, clock, agent } = consoleOf(benchA);
    const first = row([component('bench'), component('signals')]);
    const second = row([component('signals'), component('bench')]);
    // As found: a camera that takes three seconds over a move, and the bench before the signals.
    model.changes.asFound(() => {
      benchA.setViewCamera({ name: 'main', orbit: { ...parseOrbit('overhead'), travel: 3 } });
      model.setLayout(first);
    });
    model.compose(viewport, DEFAULT_THEME as HudTheme, undefined, 0);
    const drawnAt = (now: number, work: () => void): void => {
      vi.spyOn(performance, 'now').mockReturnValue(now);
      try {
        work();
      } finally {
        vi.restoreAllMocks();
      }
    };
    // The panels the other way about, long since at rest: putting them back takes as long as the farthest of them travels.
    drawnAt(60_000, () => model.setLayout(second));
    model.compose(viewport, DEFAULT_THEME as HudTheme, undefined, 60_000);
    model.compose(viewport, DEFAULT_THEME as HudTheme, undefined, 120_000);
    clock.now += 120_000;
    let panels: ReturnType<typeof agent<unknown>>['change'] = null;
    drawnAt(120_000, () => {
      panels = agent(() => model.restore(0)).change;
    });
    const turn = turnMs(placeTree(viewport.width, viewport.height, second), placeTree(viewport.width, viewport.height, first));
    expect(turn).toBeGreaterThan(300);
    expect(panels).toMatchObject({ change: 2, atMs: clock.now, doneAtMs: clock.now + turn });
    // The camera of a view on the screen, set elsewhere: put back, it goes to the first point of the orbit it had in the time that orbit gives a move.
    model.compose(viewport, DEFAULT_THEME as HudTheme, undefined, 120_000);
    model.compose(viewport, DEFAULT_THEME as HudTheme, undefined, 180_000);
    clock.now += 60_000;
    benchA.setViewCamera({ name: 'main', orbit: parseOrbit('close') });
    const camera = agent(() => model.restore(2)).change;
    expect(camera).toMatchObject({ change: 4, atMs: clock.now, doneAtMs: clock.now + 3000 });
    expect(camera!.changed).toEqual([{ site: 'bench-a', camera: 'main', said: 'back as after change 2; altered since by change 3 (a person)' }]);
  });
});
