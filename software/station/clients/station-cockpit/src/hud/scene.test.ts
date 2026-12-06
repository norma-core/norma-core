import { describe, expect, it } from 'vitest';
import { TimeAxis, windowAt, windowTicks } from '../timeline/model.ts';
import { formatClock } from '../lib/format.ts';
import { column, component, row } from '../layout/tree.ts';
import { parseOrbit } from '../layout/orbit.ts';
import { defaultTree } from '../layout/default.ts';
import { drawComponent } from './components.ts';
import {
  buildScene,
  laneCapacityIn,
  laneColumnsIn,
  layout,
  recordingsMoment,
  recordingsTrack,
  type CameraInput,
  type ComponentInput,
  type LaneInput,
  type Rect,
  type RobotInput,
  type SignalShown,
  type SceneInput,
  type SiteInput,
  type SiteSight,
  type ThermalInput,
  type TimelineInput,
} from './scene.ts';
import { themeCss, type HudTheme } from './theme.ts';
import { DEFAULT_THEME, DIRECTIONS } from './themes.ts';
import type { LayoutNode } from '../layout/tree.ts';
import { TRACE_SAMPLES } from '../console/trace.ts';
import { fieldOf } from '../bench/field.ts';
import { placeOf } from '../bench/place.ts';

/** The one site most of these tests show, and how its keys are qualified in what the scene says of it. */
const SITE = 'bench-a';
const q = (key: string): string => `${SITE}:${key}`;

/** One site's parts as a test writes them at the top level, as they were before the console showed several sites. */
type OneSite = Partial<Omit<SiteSight, 'traces'>> & {
  width: number;
  height: number;
  theme: HudTheme;
  layout?: LayoutNode;
  placement?: SceneInput['placement'];
  components?: ComponentInput[];
  traces?: Float32Array;
};

/** Builds the scene of one site: what the test writes at the top level is the site's sight, wrapped as the scene is given a site. */
function sceneOf(one: OneSite): ReturnType<typeof buildScene> {
  const { width, height, theme, components, status, lanes, robots, cameras, thermals } = one;
  const traces = one.traces ?? new Float32Array(8 * TRACE_SAMPLES);
  return buildScene({
    width,
    height,
    theme,
    ...(one.layout === undefined ? {} : { layout: one.layout }),
    ...(one.placement === undefined ? {} : { placement: one.placement }),
    sites: [{ id: SITE, label: 'Bench A', status: status!, clockOffsetMs: one.clockOffsetMs ?? 0, lanes: lanes ?? [], traces, robots: robots ?? [], cameras: cameras ?? [], thermals: thermals ?? [], timeline: one.timeline ?? null, ...(components === undefined ? {} : { components }) }],
    traces,
  });
}

const COLORS = DEFAULT_THEME.colors;
const LANE_COLORS = DEFAULT_THEME.laneColors;

const axis = new TimeAxis(Array.from({ length: 61 }, (_, id) => ({ id: BigInt(id), timeMs: id * 1000 })));

function lane(key: string, overrides: Partial<LaneInput> = {}): LaneInput {
  return {
    key,
    label: `data.${key}`,
    color: LANE_COLORS[0]!,
    valueText: '1.23',
    rangeText: '0 … 2',
    hasTrace: false,
    ...overrides,
  };
}

function timeline(overrides: Partial<TimelineInput> = {}): TimelineInput {
  return {
    axis: { startMs: 0, endMs: 60_000 },
    activity: new Uint8Array(60).fill(24),
    families: new Uint8Array(60).fill(2),
    startups: [],
    window: windowAt(axis, 60_000, 10_000),
    follow: true,
    cursorMs: null,
    loading: false,
    ...overrides,
  };
}

const status: SiteSight['status'] = { word: 'live', tone: 'live', fps: 48, rttMs: 12.5, frames: 1234, label: 'ws://robot.local:8889/api' };

describe('layout', () => {
  // The window less its margins and the bar: where the tree is laid out.
  const area = { x: 28, y: 72, w: 1544, h: 900 };
  const beside = defaultTree({ cameras: ['camera:/d/usbvideo/1'], robots: ['bus:A|0', 'bus:B|1'] });

  it('gives the bench the main area with the camera beside it, the traces under both and the timeline the bottom, without overlap', () => {
    const regions = layout(1600, 1000, beside, [{ id: SITE, lanes: 3 }]);
    expect(regions.sites[0]!.status).toBeNull();
    // The bench and the camera weigh three against the traces' one; beside each other, the bench weighs three against the camera's one.
    const above = ((658 - 12) * 3) / 4;
    expect(regions.sites[0]!.bench).toEqual({ x: 28, y: 72, w: 1149, h: above });
    const traces = regions.placed.find((placed) => placed.component.kind === 'signals')?.rect;
    expect(regions.cameras[0]).toEqual({ x: 1189, y: 72, w: 383, h: above });
    expect(traces).toEqual({ x: 28, y: 72 + above + 12, w: 1544, h: (658 - 12) / 4 });
    // Three traces under the bench, across its width: as many columns as it takes for them all to keep a readable height.
    const lanes = regions.sites[0]!.lanes;
    expect(lanes).toHaveLength(3);
    expect(new Set(lanes.map((rect) => Math.round(rect.x))).size).toBe(2);
    for (const rect of lanes) {
      expect(rect.x).toBeGreaterThanOrEqual(traces!.x);
      expect(rect.y).toBeGreaterThanOrEqual(traces!.y);
      expect(rect.x + rect.w).toBeLessThanOrEqual(traces!.x + traces!.w + 1e-6);
      expect(rect.y + rect.h).toBeLessThanOrEqual(traces!.y + traces!.h + 1e-6);
      expect(rect.h).toBeGreaterThanOrEqual(64);
    }
    expect(regions.sites[0]!.timeline!).toEqual({ x: 28, y: 742, w: 1544, h: 230 });
    expect(regions.sites[0]!.overview!).toEqual({ x: 28, y: 776, w: 1544, h: 26 });
    // Nothing is above the bar, and everything is inside the window.
    for (const { rect } of regions.placed) {
      expect(rect.y).toBeGreaterThanOrEqual(72);
      expect(rect.y + rect.h).toBeLessThanOrEqual(1000 - 28);
      expect(rect.x + rect.w).toBeLessThanOrEqual(1600 - 28);
    }
    void area;
  });

  it('keeps the traces under the bench to two rows of lanes at least, in a short window', () => {
    // Catches the least height the default tree gives them falling out of step with a lane's: four lanes in one row, every name cut.
    const short = layout(1100, 800, defaultTree({ cameras: ['camera:/d/usbvideo/1'], robots: ['bus:A|0'] }), [{ id: SITE, lanes: 4 }]);
    expect(new Set(short.sites[0]!.lanes.map((rect) => Math.round(rect.y))).size).toBe(2);
    expect(short.sites[0]!.lanes.every((rect) => rect.h >= 64)).toBe(true);
  });

  it('gives a status block its rectangle only where the tree puts one', () => {
    const withStatus = column([component('status', undefined, { min: 220 }), component('signals'), component('timeline', undefined, { min: 190 })]);
    const regions = layout(1600, 1000, withStatus, [{ id: SITE, lanes: 2 }]);
    // Equal weights share alike; the minimums only matter where a share would fall short.
    expect(regions.sites[0]!.status).toEqual({ x: 28, y: 72, w: 1544, h: 292 });
    expect(regions.sites[0]!.lanes).toHaveLength(2);
    expect(regions.sites[0]!.bench).toBeNull();
  });

  it('gives a component of a kind not in the library no rectangle, and keeps the rest', () => {
    const regions = layout(1600, 1000, column([component('bench'), component('holodeck', undefined, { weight: 50 }), component('timeline')]), [{ id: SITE, lanes: 0 }]);
    expect(regions.placed.map((placed) => placed.component.kind)).toEqual(['bench', 'holodeck', 'timeline']);
    expect(regions.sites[0]!.bench).not.toBeNull();
    expect(regions.sites[0]!.timeline!).not.toBeNull();
  });

  it('shares the traces\' rectangle among the lanes within readable limits', () => {
    const one = layout(1600, 1000, defaultTree({ cameras: [], robots: [] }), [{ id: SITE, lanes: 1 }]).sites[0]!.lanes[0]!;
    const four = layout(1600, 1000, defaultTree({ cameras: [], robots: [] }), [{ id: SITE, lanes: 4 }]);
    // With the whole main area to themselves, four lanes share it evenly.
    expect([one.y, Math.round(one.h)]).toEqual([72, 658]);
    expect(four.sites[0]!.lanes.map((rect) => Math.round(rect.h))).toEqual([154, 154, 154, 154]);
  });

  it('says how many lanes fit a height, so nothing is placed that would be unreadable', () => {
    // Stacked in one column, as wide as the column beside the bench is.
    expect(laneCapacityIn(315, 800, 8)).toBe(8);
    expect(laneCapacityIn(315, 1200, 8)).toBe(8);
    expect(laneCapacityIn(315, 600, 8)).toBe(7);
    expect(laneCapacityIn(315, 300, 8)).toBe(4);
    // At least one lane always goes in.
    expect(laneCapacityIn(315, 100, 8)).toBe(1);
    expect(laneCapacityIn(315, 800, 0)).toBe(0);
    // A panel with little height takes columns where it has the width: four that would not stack go two by two.
    expect(laneCapacityIn(448, 168, 4)).toBe(4);
    expect(laneCapacityIn(448, 150, 4)).toBe(4);
    expect(laneCapacityIn(448, 100, 4)).toBe(2);
    // And where it has not: two lanes of 96 rather than four of 40.
    expect(laneCapacityIn(401, 206, 4)).toBe(2);
    expect(laneColumnsIn(1544, 658, 4)).toBe(1);
    expect(laneColumnsIn(1544, 154, 8)).toBe(4);
    expect(laneColumnsIn(1544, 100, 8)).toBe(7);
  });

  it('reads the lanes down a column before the next, with a gap between, inside the traces\' rectangle', () => {
    // A short, wide panel, as under a tall camera: four lanes would not stack in it.
    const tree = column([row([component('bench', undefined, { weight: 50 }), component('signals', undefined, { min: 448 })]), component('timeline', undefined, { weight: 4 })]);
    const regions = layout(1600, 1000, tree, [{ id: SITE, lanes: 4 }]);
    expect(regions.sites[0]!.lanes).toHaveLength(4);
    const traces = regions.placed.find((placed) => placed.component.kind === 'signals')!.rect;
    const card = { w: (traces.w - 14) / 2, h: (traces.h - 14) / 2 };
    // The first two down the left, the next two down the right.
    expect(regions.sites[0]!.lanes[0]).toMatchObject({ x: traces.x, y: traces.y });
    expect(regions.sites[0]!.lanes[1]).toMatchObject({ x: traces.x, y: traces.y + card.h + 14 });
    expect(regions.sites[0]!.lanes[2]).toMatchObject({ x: traces.x + card.w + 14, y: traces.y });
    expect(regions.sites[0]!.lanes[3]!.x).toBeCloseTo(traces.x + card.w + 14, 6);
    for (const rect of regions.sites[0]!.lanes) {
      expect(rect.w).toBeCloseTo(card.w, 6);
      expect(rect.h).toBeCloseTo(card.h, 6);
    }
    // Three take the left column and the top of the right, and leave the rest empty.
    expect(layout(1600, 1000, tree, [{ id: SITE, lanes: 3 }]).sites[0]!.lanes.map((rect) => [rect.x - traces.x > 1, rect.y - traces.y > 1])).toEqual([[false, false], [false, true], [true, false]]);
    expect(traces.w).toBe(448);
  });
});

describe('buildScene', () => {
  /** A tree with the status block as a component, which the default tree has no place for: the bar says it. */
  const withStatus = column([component('status', undefined, { min: 300 }), component('signals'), component('timeline', undefined, { min: 190 })]);
  const base: Omit<OneSite, 'lanes'> = {
    width: 1600,
    height: 1000,
    theme: DEFAULT_THEME,
    status,
    robots: [],
    cameras: [],
    traces: new Float32Array(0),
    timeline: timeline(),
  };

  it('draws only finite coordinates and keeps every key unique', () => {
    const scene = sceneOf({ ...base, lanes: [lane('a', { hasTrace: true })] });
    const items = [...scene.rects, ...scene.lines, ...scene.texts, ...scene.rings];
    const keys = items.map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const item of items) {
      if ('x' in item) {
        expect(Number.isFinite(item.x) && Number.isFinite(item.y)).toBe(true);
      }
      if ('points' in item) {
        expect([...item.points].every(Number.isFinite)).toBe(true);
      }
    }
    // A fresh scene on every call: nothing is shared that a caller could mutate by accident.
    const again = sceneOf({ ...base, lanes: [] });
    expect(again.rects[0]).not.toBe(scene.rects[0]);
  });

  it('says the cursor\'s time in the timeline\'s header, where it cannot be written over the last row', () => {
    const scene = sceneOf({ ...base, lanes: [lane('a'), lane('b')], timeline: timeline({ cursorMs: 55_000 }) });
    const band = scene.regions.sites[0]!.timeline!;
    const middle = scene.texts.find((text) => text.key === 'timeline.bench-a.span')!;
    // The window's length gives way to the moment the cursor stands at, in the warn colour, on the header's line.
    expect(middle.text).toBe(formatClock(55_000));
    expect(middle.color).toBe(DEFAULT_THEME.colors.warn);
    expect(middle.y).toBe(band.y + 10);
    // The cursor is the line through the band; no time hangs at its foot, over the rows.
    expect(scene.lines.some((line) => line.key === 'timeline.bench-a.cursor')).toBe(true);
    expect(scene.texts.some((text) => text.key === 'timeline.bench-a.cursor.label')).toBe(false);
    const foot = Math.max(...scene.rects.filter((rect) => rect.key.startsWith('timeline.bench-a.row.')).map((rect) => rect.y + rect.h));
    expect(middle.y + 17).toBeLessThan(foot);
  });

  it('keeps a narrow timeline\'s header from writing its start, its middle and its mode over one another', () => {
    const narrow = sceneOf({
      ...base,
      timeline: timeline({ cursorMs: 55_000, loading: true }),
      layout: row([component('timeline', undefined, { min: 320, weight: 0.1 }), component('bench', undefined, { weight: 10 })]),
    });
    const band = narrow.regions.sites[0]!.timeline!;
    expect(band.w).toBeLessThan(360);
    // The middle is left out where it would meet either end, and the loading word is cut short.
    expect(narrow.texts.some((text) => text.key === 'timeline.bench-a.span')).toBe(false);
    const start = narrow.texts.find((text) => text.key === 'timeline.bench-a.start')!;
    const mode = narrow.texts.find((text) => text.key === 'timeline.bench-a.mode')!;
    expect(mode.text).toBe('LOADING…');
    expect(start.x + start.text.length * 17 * 0.6).toBeLessThan(mode.x - mode.text.length * 17 * 0.6);
  });

  it('hands each lane with samples to the shader, where the lane is, and says so for one without', () => {
    // Catches a trace drawn out of its lane, or a lane left without its line: the
    // line itself is the shader's, so what the scene can get wrong is where it is told to draw.
    const scene = sceneOf({ ...base, lanes: [lane('a', { hasTrace: true }), lane('b')] });
    expect(scene.traces?.lanes).toHaveLength(1);
    const [trace] = scene.traces!.lanes;
    const panel = scene.regions.sites[0]!.lanes[0]!;
    expect(trace!.rect).toEqual({ x: panel.x + 300 + 24, y: panel.y + 36, w: panel.w - 300 - 48, h: panel.h - 52 });
    expect(trace!.color).toBe(LANE_COLORS[0]);
    expect(trace!.width).toBe(DEFAULT_THEME.trace.width);
    expect(trace!.haloAlpha).toBe(0);
    expect(scene.traces?.count).toBe(1024);
    // A lane without samples says so instead of drawing nothing.
    expect(scene.texts.some((text) => text.key === 'lane.bench-a.b.empty')).toBe(true);
    expect(scene.texts.some((text) => text.key === 'lane.bench-a.a.empty')).toBe(false);
    // The words stay in the lane's own trace: a narrow panel cut them to what it holds, and one narrower still says nothing.
    const note = scene.texts.find((text) => text.key === 'lane.bench-a.b.empty')!;
    expect(note.text).toBe('waiting for samples');
    const narrow = sceneOf({
      ...base,
      lanes: [lane('a')],
      layout: column([row([component('bench', undefined, { weight: 1 }), component('signals', undefined, { weight: 0.2 })]), component('timeline')]),
    });
    const laneRect = narrow.regions.sites[0]!.lanes[0]!;
    const plotWidth = laneRect.w - Math.max(108, Math.min(300, laneRect.w * 0.3)) - 48;
    const clipped = narrow.texts.find((text) => text.key === 'lane.bench-a.a.empty');
    expect(clipped).toBeDefined();
    expect(clipped!.text.endsWith('…')).toBe(true);
    expect(clipped!.text.length * 17 * 0.56).toBeLessThanOrEqual(plotWidth + 0.01);
    // A wide, short panel puts four lanes in two columns, each narrower than "waiting…" needs: none of them says it.
    const sliver = sceneOf({
      ...base,
      lanes: [lane('a'), lane('b'), lane('c'), lane('d')],
      layout: column([row([component('bench', undefined, { weight: 50 }), component('signals', undefined, { min: 448 })]), component('timeline', undefined, { weight: 4 })]),
    });
    expect(sliver.regions.sites[0]!.lanes[0]!.w).toBeLessThan(220);
    expect(sliver.texts.some((text) => text.key.endsWith('.empty'))).toBe(false);
    // Nothing of a trace is a line any more: the geometry is not built at all.
    expect(scene.lines.some((line) => line.key.startsWith('lane.bench-a.'))).toBe(false);
  });

  it('tells the shader each trace\'s own row of the grid: a lane without samples before it, or a site before its own, does not move it', () => {
    // Catches a line drawn from another lane's samples. The grid has a row for every lane of every site, the sites'
    // grids one after another; the shader reads the row a trace names, not the trace's place among those drawn.
    const grid = new Float32Array(16 * TRACE_SAMPLES);
    const siteWith = (id: string, lanes: LaneInput[], firstRow: number): SiteInput => ({
      id,
      label: id,
      status,
      clockOffsetMs: 0,
      lanes,
      traces: grid.subarray(firstRow * TRACE_SAMPLES, (firstRow + 8) * TRACE_SAMPLES),
      robots: [],
      cameras: [],
      thermals: [],
      timeline: timeline(),
    });
    const scene = buildScene({
      width: 1600,
      height: 1000,
      theme: DEFAULT_THEME,
      sites: [
        siteWith('bench-a', [lane('a'), lane('b', { hasTrace: true })], 0),
        siteWith('bench-b', [lane('c', { hasTrace: true }), lane('d'), lane('e', { hasTrace: true })], 8),
      ],
      traces: grid,
    });
    expect(scene.traces!.lanes.map((trace) => trace.row)).toEqual([1, 8, 10]);
    // Each is drawn in its own lane, in its own site.
    const [b, c, e] = scene.traces!.lanes;
    const inside = (trace: typeof b, panel: Rect): boolean => trace!.rect.x > panel.x && trace!.rect.y > panel.y && trace!.rect.x + trace!.rect.w < panel.x + panel.w && trace!.rect.y + trace!.rect.h < panel.y + panel.h;
    expect(inside(b, scene.regions.sites[0]!.lanes[1]!)).toBe(true);
    expect(inside(c, scene.regions.sites[1]!.lanes[0]!)).toBe(true);
    expect(inside(e, scene.regions.sites[1]!.lanes[2]!)).toBe(true);
  });

  it('keeps a lane value inside its card, shrinking it where the card is narrow', () => {
    // A lane in the side column is narrower than the value it would set at its height alone.
    const narrow = sceneOf({
      ...base,
      lanes: [lane('a', { label: 'data.memory.usedBytes', valueText: '1.59G' })],
      layout: column([row([component('bench', undefined, { weight: 1 }), component('signals', undefined, { weight: 0.2 })]), component('timeline')]),
    });
    const rect = narrow.regions.sites[0]!.lanes[0]!;
    const value = narrow.texts.find((text) => text.key === 'lane.bench-a.a.value')!;
    expect(value.text).toBe('1.59G');
    expect(value.text).not.toContain('…');
    expect(value.size).toBeLessThan(48);
    expect(value.x + value.text.length * value.size * 0.62).toBeLessThanOrEqual(rect.x + rect.w - 12);
    // A value too wide for the least readable size is set smaller, never cut: a number with an ellipsis is not a number.
    const long = sceneOf({
      ...base,
      lanes: [lane('a', { valueText: '1234567890' }), lane('b'), lane('c'), lane('d')],
      layout: column([row([component('bench', undefined, { weight: 50 }), component('signals', undefined, { min: 448 })]), component('timeline', undefined, { weight: 4 })]),
    });
    const longRect = long.regions.sites[0]!.lanes[0]!;
    const longValue = long.texts.find((text) => text.key === 'lane.bench-a.a.value')!;
    expect(longValue.text).toBe('1234567890');
    expect(longValue.text).not.toContain('…');
    expect(longValue.x + longValue.text.length * longValue.size * 0.62).toBeLessThanOrEqual(longRect.x + longRect.w - 12);
  });

  it("makes the direction's halo one soft light around the trace", () => {
    const cockpit = DIRECTIONS.find((theme) => theme.id === 'cockpit')!;
    const scene = sceneOf({ ...base, theme: cockpit, lanes: [lane('a', { hasTrace: true })] });
    const trace = scene.traces!.lanes[0]!;
    // The two halo layers' strengths add, and the light reaches as far as the wider of them.
    expect(trace.haloAlpha).toBeCloseTo(0.07 + 0.12, 6);
    expect(trace.haloSpread).toBe(4.5);
  });

  it('merges runs of equal activity into few rectangles and frames the visible window', () => {
    const activity = new Uint8Array(60).fill(24);
    activity.fill(0, 20, 30);
    const scene = sceneOf({ ...base, lanes: [], timeline: timeline({ activity }) });
    const heat = scene.rects.filter((rect) => rect.key.startsWith('timeline.bench-a.heat.'));
    expect(heat.length).toBeLessThanOrEqual(3);
    expect(heat[0]!.fill).toBe(COLORS.live);
    const frame = scene.rects.find((rect) => rect.key === 'timeline.bench-a.window')!;
    const overview = scene.regions.sites[0]!.overview!;
    // The last ten seconds of a sixty second recording sit in the right sixth.
    expect(frame.x).toBeCloseTo(overview.x + (overview.w * 5) / 6, 0);
    expect(frame.x + frame.w).toBeCloseTo(overview.x + overview.w, 0);
    expect(frame.stroke).toBe(COLORS.live);
    // Following live shows no cursor; pausing does.
    expect(scene.lines.some((line) => line.key === 'timeline.bench-a.cursor')).toBe(false);
    const paused = sceneOf({ ...base, lanes: [], timeline: timeline({ follow: false, cursorMs: 57_000 }) });
    expect(paused.lines.some((line) => line.key === 'timeline.bench-a.cursor')).toBe(true);
    expect(paused.rects.find((rect) => rect.key === 'timeline.bench-a.window')!.stroke).toBe(COLORS.warn);
  });

  it('marks station starts and labels the mode', () => {
    const scene = sceneOf({
      ...base,
      lanes: [],
      timeline: timeline({ startups: [10_000, 70_000], loading: true }),
    });
    expect(scene.lines.some((line) => line.key === 'timeline.bench-a.startup.0')).toBe(true);
    expect(scene.lines.some((line) => line.key === 'timeline.bench-a.startup.1')).toBe(false);
    expect(scene.texts.find((text) => text.key === 'timeline.bench-a.mode')!.text).toBe('SAMPLING HISTORY…');
  });

  it('leaves out a tick that would fall on the rows\' names', () => {
    // The window begins at a whole second, so its first tick is at the band's left edge, over the names.
    const scene = sceneOf({ ...base, lanes: [], timeline: timeline({ window: { startMs: 50_000, endMs: 60_000 } }) });
    const names = scene.texts.filter((text) => text.key.startsWith('timeline.bench-a.row.'));
    const namesRight = Math.max(...names.map((name) => name.x + name.text.length * 12 * 0.7));
    const tickLabels = scene.texts.filter((text) => text.key.startsWith('timeline.bench-a.ticklabel.'));
    expect(names.length).toBeGreaterThan(0);
    expect(tickLabels.length).toBeGreaterThan(0);
    // No tick's label reaches a name, and no tick's line is drawn through one.
    expect(tickLabels.every((text) => text.x - text.text.length * 15 * 0.33 >= namesRight)).toBe(true);
    expect(scene.lines.filter((line) => line.key.startsWith('timeline.bench-a.tick.')).every((line) => line.points[0] >= namesRight)).toBe(true);
    expect(tickLabels.some((text) => text.x === scene.regions.sites[0]!.timeline!.x + 24)).toBe(false);
  });

  it('reads the status as one big word with its numbers under it', () => {
    const scene = sceneOf({ ...base, lanes: [], status: { ...status, word: 'paused', tone: 'paused' }, layout: withStatus });
    expect(scene.texts.find((text) => text.key === 'status.bench-a.word')).toMatchObject({ text: 'PAUSED', color: COLORS.warn, size: expect.any(Number) });
    expect(scene.texts.find((text) => text.key === 'status.bench-a.readout.rtt.value')!.text).toBe('12.5');
    expect(scene.texts.find((text) => text.key === 'status.bench-a.readout.rtt.label')!.text).toBe('ROUND TRIP, MS');
    expect(scene.texts.find((text) => text.key === 'status.bench-a.readout.fps.value')!.text).toBe('48.0');
    expect(scene.rings[0]).toMatchObject({ progress: 0.8, color: COLORS.warn });
  });

  it('sets a long readout smaller, so that it keeps clear of the next one', () => {
    // Real stations: a round trip of three digits over a slow link, and many frames seen.
    const scene = sceneOf({ ...base, lanes: [], status: { ...status, rttMs: 159, frames: 1_234_567 }, layout: withStatus });
    const value = (key: string) => scene.texts.find((text) => text.key === `status.bench-a.readout.${key}.value`)!;
    expect(value('rtt')).toMatchObject({ text: '159.0', size: 30 });
    expect(value('frames')).toMatchObject({ text: '1,234,567', size: 21 });
    const slower = sceneOf({ ...base, lanes: [], status: { ...status, rttMs: 1234.5, frames: 999 }, layout: withStatus });
    expect(slower.texts.find((text) => text.key === 'status.bench-a.readout.rtt.value')).toMatchObject({ text: '1234.5', size: 25 });
    // Each readout has a third of the row to itself, and none is set wider than its share.
    for (const built of [scene, slower]) {
      const share = (built.regions.sites[0]!.status!.w - 48 - 96) / 3;
      for (const key of ['fps', 'rtt', 'frames']) {
        const text = built.texts.find((candidate) => candidate.key === `status.bench-a.readout.${key}.value`)!;
        expect(text.text.length * text.size * 0.62, key).toBeLessThan(share);
      }
    }
  });
});

describe('camera tiles', () => {
  const base: Omit<OneSite, 'lanes' | 'cameras'> = {
    width: 1600,
    height: 1000,
    theme: DEFAULT_THEME,
    status,
    robots: [],
    traces: new Float32Array(0),
    timeline: timeline(),
  };
  const camera = (key: string, extra: Partial<CameraInput> = {}): CameraInput => ({ key, label: key, ...extra });
  const a = 'camera:/d/usbvideo/a';
  const b = 'camera:/d/usbvideo/b';

  it('go where the tree puts each camera, by its key, and take their label from what the station says of them', () => {
    const tree = column([row([component('camera', a), component('camera', b)]), component('signals', undefined, { min: 100 })]);
    const scene = sceneOf({ ...base, lanes: [], cameras: [camera(a, { label: 'Wrist', note: '31 frames/s' }), camera(b, { label: 'Bench' })], layout: tree });
    expect(scene.regions.cameras).toEqual([
      { x: 28, y: 72, w: 766, h: 444 },
      { x: 806, y: 72, w: 766, h: 444 },
    ]);
    // The picture goes inside its tile, under its label.
    expect(scene.cameras[0]).toMatchObject({ key: q(a), label: 'Wrist', rect: { x: 28, y: 108, w: 766, h: 398 } });
    expect(scene.cameras[1]).toMatchObject({ key: q(b), rect: { x: 806, y: 108, w: 766, h: 398 } });
    expect(scene.texts.find((text) => text.key === `camera.bench-a:${a}.label`)!.text).toBe('Wrist: 31 frames/s');
    // The tree is followed, not the order the cameras were listed in.
    const swapped = sceneOf({ ...base, lanes: [], cameras: [camera(a), camera(b)], layout: column([row([component('camera', b), component('camera', a)])]) });
    expect(swapped.cameras.map((placed) => [placed.key, placed.rect.x])).toEqual([
      [q(b), 28],
      [q(a), 806],
    ]);
    // A camera the tree leaves out gets no tile.
    const one = sceneOf({ ...base, lanes: [], cameras: [camera(a), camera(b)], layout: component('camera', a) });
    expect(one.cameras.map((placed) => placed.key)).toEqual([q(a)]);
    // The grid keeps out of the tiles, as out of every panel: the traces' rectangle, then the tiles.
    expect(scene.grid?.covered).toEqual([expect.objectContaining({ y: 528 }), ...scene.regions.cameras]);
  });

  it('draws a camera said to be made of a colour in that colour, its dot and its marker on the bench alike', () => {
    // Catches the dot before a picture's name and the camera on the bench in two colours: the one tells the other apart by it.
    // A bench is laid out where there is a robot to stand on it.
    const tree = defaultTree({ cameras: [a, b], robots: ['bus:A|0'] });
    const warned = camera(a, { place: placeOf({ at: { x: 0, y: 0.5, z: 0 } }), materials: { body: 'warn' } });
    const orange = camera(b, { place: placeOf({ at: { x: 1, y: 0.5, z: 0 } }), materials: { body: { baseColor: '#f26b1d', roughness: 0.2 } } });
    const scene = sceneOf({ ...base, lanes: [], robots: [{ id: 'bus:A|0', label: 'Arm', pose: [0.5] }], cameras: [warned, orange], layout: tree });
    expect(scene.benches[0]!.cameras.map((placed) => placed.color)).toEqual([DEFAULT_THEME.colors.warn, 0xf26b1d]);
    expect([a, b].map((key) => scene.dots.find((dot) => dot.key === `camera.bench-a:${key}.mark`)!.color)).toEqual([DEFAULT_THEME.colors.warn, 0xf26b1d]);
  });

  it('puts each camera on the bench where it was said to be, in the colour of its picture; one nowhere said stays off it', () => {
    // Catches a camera on a robot that names the robot by its key in the station, where the bench knows it by its key in the
    // site (it was drawn nowhere), a line to a tile that is not the camera's, or a camera nothing places drawn somewhere.
    const arm: RobotInput = { id: 'bus:A|0', label: 'SO-101 follower', pose: [0.5], place: placeOf({ at: { x: 0.4, y: 0, z: -0.35 } }) };
    const tree = defaultTree({ cameras: [a, b], robots: [arm.id] });
    const onWrist: CameraInput = camera(a, { label: 'Wrist', place: placeOf({ on: arm.id, link: 'gripperframe', at: { x: 0.01, y: 0.02, z: 0 }, front: { x: 0, y: -1, z: 0.5 } }) });
    const standing: CameraInput = camera(b, { label: 'Bench', place: placeOf({ at: { x: 1.1, y: 0.5, z: 0.7 }, front: { x: -1.1, y: -0.5, z: -0.7 } }) });
    const scene = sceneOf({ ...base, lanes: [], robots: [arm], cameras: [onWrist, standing], layout: tree });
    const tileOf = (key: string): Rect => scene.regions.placed.find((at) => at.component.kind === 'camera' && at.component.key === key)!.rect;
    // Each with what it takes in, as its frustum is drawn: assumed, where the camera has said nothing of it.
    expect(scene.benches[0]!.cameras).toEqual([
      { key: q(a), label: 'Wrist', place: { ...onWrist.place!, on: q(arm.id) }, color: DEFAULT_THEME.cameraColors[0], field: fieldOf(null) },
      { key: q(b), label: 'Bench', place: standing.place, color: DEFAULT_THEME.cameraColors[1], field: fieldOf(null) },
    ]);
    // A robot on that robot is on it in the site, too; one on the bench is as it was said.
    const onArm = sceneOf({ ...base, lanes: [], robots: [arm, { ...arm, id: 'bus:B|0', place: placeOf({ on: arm.id, link: 'gripperframe' }) }], layout: defaultTree({ cameras: [], robots: [arm.id, 'bus:B|0'] }) });
    expect(onArm.benches[0]!.robots.map((robot) => [robot.id, robot.place.on])).toEqual([
      [q(arm.id), 'bench'],
      [q('bus:B|0'), q(arm.id)],
    ]);
    // Each picture carries the colour of the camera it comes from: a dot before its name, and the name set off to make room for it.
    const mark = (key: string) => scene.dots.find((dot) => dot.key === `camera.bench-a:${key}.mark`);
    const title = (key: string) => scene.texts.find((text) => text.key === `camera.bench-a:${key}.label`)!;
    expect(mark(a)).toMatchObject({ radius: 5, color: DEFAULT_THEME.cameraColors[0], alpha: 1 });
    expect([...mark(a)!.points]).toEqual([tileOf(a).x + 21, tileOf(a).y + 20]);
    expect(mark(b)).toMatchObject({ color: DEFAULT_THEME.cameraColors[1] });
    expect([title(a).x, title(b).x]).toEqual([tileOf(a).x + 32, tileOf(b).x + 32]);
    // A camera nothing places is shown live, and is nowhere on the bench: no dot before its name, and its name where it was.
    const nowhere = sceneOf({ ...base, lanes: [], robots: [arm], cameras: [camera(a), standing], layout: defaultTree({ cameras: [a, b], robots: [arm.id] }) });
    expect(nowhere.cameras.map((placed) => placed.key)).toEqual([q(a), q(b)]);
    expect(nowhere.benches[0]!.cameras.map((placed) => placed.key)).toEqual([q(b)]);
    expect(nowhere.dots.some((dot) => dot.key === `camera.bench-a:${a}.mark`)).toBe(false);
    expect(nowhere.texts.find((text) => text.key === `camera.bench-a:${a}.label`)!.x).toBe(nowhere.regions.cameras[0]!.x + 16);
    // With no bench on the screen there is nowhere to draw any of them.
    expect(sceneOf({ ...base, lanes: [], robots: [arm], cameras: [onWrist], layout: column([component('camera', a), component('timeline')]) }).benches).toEqual([]);
    // The ring at the lens is the same size however far the camera is.
    expect(scene.benches[0]!.ring).toEqual({ radius: 9, width: 1, alpha: 0.7 });
    // The first colour is the accent of the direction; in a hologram, which is that colour's own light, the warm one.
    expect(DEFAULT_THEME.cameraColors[0]).toBe(DEFAULT_THEME.colors.pulse);
    const night = DIRECTIONS.find((theme) => theme.id === 'cockpit')!;
    const hologram = sceneOf({ ...base, theme: night, lanes: [], robots: [arm], cameras: [onWrist], layout: tree });
    expect(hologram.benches[0]!.cameras[0]!.color).toBe(night.cameraColors[0]);
    expect(hologram.benches[0]!.cameras[0]!.color).toBe(night.colors.warn);
  });
});

describe('thermal tiles', () => {
  const base: Omit<OneSite, 'lanes' | 'thermals'> = {
    width: 1600,
    height: 1000,
    theme: DEFAULT_THEME,
    status,
    robots: [],
    cameras: [],
    traces: new Float32Array(0),
    timeline: timeline(),
  };
  const t = 'camera:/d/hikmicro-thermal/EA64';
  const measured = { width: 256, height: 192, atMs: null, recorded: false, min: 20.5, max: 23.2, center: 21.7, average: 21.9 };
  const thermal = (extra: Partial<ThermalInput> = {}): ThermalInput => ({ key: t, label: 'Thermal 1', note: null, palette: 'iron', held: false, picture: measured, ...extra });
  const wide = column([row([component('bench'), component('thermal', t, { weight: 2 })]), component('timeline')]);
  // Its tile: two thirds of the row beside the bench, over a timeline that weighs the same as that row.
  const tile = { x: 28 + 1532 / 3 + 12, y: 72, w: (1532 * 2) / 3, h: 444 };
  const place = { x: tile.x, y: tile.y + 36, w: tile.w, h: tile.h - 46 };
  const text = (scene: ReturnType<typeof buildScene>, key: string) => scene.texts.find((item) => item.key === key);
  const cross = (scene: ReturnType<typeof buildScene>) => scene.lines.filter((line) => line.key.startsWith(`thermal.bench-a:${t}.spot.`) && !line.key.includes('shadow'));
  /** A line's points to a hundredth of a pixel: they travel as single-precision floats. */
  const near = (points: ArrayLike<number>): number[] => Array.from(points, (value) => Math.round(value * 100) / 100);

  it('say what the picture measures, and mark the point its centre reading is of', () => {
    const scene = sceneOf({ ...base, lanes: [], thermals: [thermal()], layout: wide });
    expect(text(scene, `thermal.bench-a:${t}.label`)!.text).toBe('Thermal 1');
    expect(text(scene, `thermal.bench-a:${t}.range`)!.text).toBe('20.5 … 23.2 °C');
    expect(text(scene, `thermal.bench-a:${t}.center`)!.text).toBe('centre 21.7 °C');
    // Both on the name's line, right-aligned, the centre's reading before the range and clear of it.
    expect([text(scene, `thermal.bench-a:${t}.center`)!.y, text(scene, `thermal.bench-a:${t}.range`)!.y]).toEqual([72 + 12, 72 + 12]);
    expect(text(scene, `thermal.bench-a:${t}.center`)!.x).toBeLessThan(text(scene, `thermal.bench-a:${t}.range`)!.x - '20.5 … 23.2 °C'.length * 15 * 0.62);
    // The cross is at the centre of the picture, which keeps the sensor's shape inside the tile.
    const drawn = scene.thermals[0]!.rect;
    expect(drawn).toEqual(place);
    expect(cross(scene).map((line) => near(line.points))).toEqual([
      near([drawn.x + drawn.w / 2, drawn.y + drawn.h / 2 - 7, drawn.x + drawn.w / 2, drawn.y + drawn.h / 2 + 7]),
      near([drawn.x + drawn.w / 2 - 7, drawn.y + drawn.h / 2, drawn.x + drawn.w / 2 + 7, drawn.y + drawn.h / 2]),
    ]);
    expect(cross(scene)[0]).toMatchObject({ color: COLORS.ink, width: 1.25 });
    // Dark under light, so that it reads over any colour the picture has there.
    const shadows = scene.lines.filter((line) => line.key.startsWith(`thermal.bench-a:${t}.spot.shadow.`));
    expect(shadows).toHaveLength(2);
    expect(shadows[0]).toMatchObject({ color: 0x000000, width: 3.5 });
    // The palette goes with the picture, as the tree says of it, and the tile is not marked as held.
    expect(scene.thermals[0]!.palette).toBe('iron');
    expect(sceneOf({ ...base, lanes: [], thermals: [thermal({ palette: 'arctic' })], layout: wide }).thermals[0]!.palette).toBe('arctic');
    expect(scene.rects.find((rect) => rect.key === `thermal.bench-a:${t}.panel`)).toMatchObject({ stroke: COLORS.panelEdge, strokeAlpha: 0.6 });
    // Every key its own, the cross's among the rest.
    const keys = [...scene.rects, ...scene.lines, ...scene.texts].map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('say nothing of degrees where the camera is not calibrated, and still place the picture and its centre mark', () => {
    const raw = sceneOf({
      ...base,
      lanes: [],
      thermals: [thermal({ note: 'the picture is of raw values: the camera would not give it', picture: { ...measured, min: null, max: null, center: null, average: null } })],
      layout: wide,
    });
    expect(text(raw, `thermal.bench-a:${t}.label`)!.text).toBe('Thermal 1: the picture is of raw values: the camera would not give it');
    expect(text(raw, `thermal.bench-a:${t}.range`)).toBeUndefined();
    expect(text(raw, `thermal.bench-a:${t}.center`)).toBeUndefined();
    expect(cross(raw)).toHaveLength(2);
  });

  it('leave a reading out where it would leave the name less than ten characters: the centre\'s first, then the range', () => {
    // 383 pixels: the range fits beside the name, the centre's reading does not.
    const medium = column([row([component('thermal', t), component('signals', undefined, { weight: 3 })]), component('timeline')]);
    const scene = sceneOf({ ...base, lanes: [], thermals: [thermal()], layout: medium });
    expect(scene.regions.thermals[0]!.w).toBeCloseTo(1532 / 4, 6);
    expect(text(scene, `thermal.bench-a:${t}.range`)!.text).toBe('20.5 … 23.2 °C');
    expect(text(scene, `thermal.bench-a:${t}.center`)).toBeUndefined();
    expect(text(scene, `thermal.bench-a:${t}.label`)!.text).toBe('Thermal 1');
    // 255 pixels: neither does; the name is said whole, and the picture keeps its centre mark.
    const narrow = column([row([component('thermal', t), component('signals', undefined, { weight: 5 })]), component('timeline')]);
    const least = sceneOf({ ...base, lanes: [], thermals: [thermal()], layout: narrow });
    expect(least.regions.thermals[0]!.w).toBeCloseTo(1532 / 6, 6);
    expect(text(least, `thermal.bench-a:${t}.range`)).toBeUndefined();
    expect(text(least, `thermal.bench-a:${t}.label`)!.text).toBe('Thermal 1');
    expect(cross(least)).toHaveLength(2);
    // 613 pixels: both beside the name.
    const fit = column([row([component('thermal', t, { weight: 0.4 }), component('signals', undefined, { weight: 0.6 })]), component('timeline')]);
    const both = sceneOf({ ...base, lanes: [], thermals: [thermal()], layout: fit });
    expect(both.regions.thermals[0]!.w).toBeCloseTo(1532 * 0.4, 6);
    expect(text(both, `thermal.bench-a:${t}.center`)!.text).toBe('centre 21.7 °C');
    expect(text(both, `thermal.bench-a:${t}.label`)!.text).toBe('Thermal 1');
  });

  it('are outlined as the paused timeline is while the picture is held at a frame as it was recorded, and say when it was', () => {
    const held = sceneOf({ ...base, lanes: [], thermals: [thermal({ held: true, note: 'recorded 14:03:07', picture: { ...measured, recorded: true, atMs: 1_700_000_000_000 } })], layout: wide });
    expect(held.rects.find((rect) => rect.key === `thermal.bench-a:${t}.panel`)).toMatchObject({ stroke: COLORS.warn, strokeAlpha: 1 });
    expect(text(held, `thermal.bench-a:${t}.label`)!.text).toBe('Thermal 1: recorded 14:03:07');
    expect(text(held, `thermal.bench-a:${t}.center`)!.text).toBe('centre 21.7 °C');
  });

  it('leave a reading out of the corner while the picture is of raw values', () => {
    const raw = sceneOf({ ...base, lanes: [], thermals: [thermal({ picture: { ...measured, min: null, max: null, center: null, average: null } })], layout: wide });
    expect(raw.texts.some((item) => item.key === `thermal.bench-a:${t}.center` || item.key === `thermal.bench-a:${t}.range`)).toBe(false);
  });

  it('cut a name that would run past the edge of its tile, and keep it short of the readings in the corner across from it', () => {
    // A long reason is said as far as the tile is wide, and no further; the whole of it is told to an agent in words.
    const said = 'the picture is of raw values: the camera would not give its calibration up';
    const medium = column([row([component('thermal', t), component('signals', undefined, { weight: 3 })]), component('timeline')]);
    const tileW = 1532 / 4;
    const plain = sceneOf({ ...base, lanes: [], thermals: [thermal({ note: said, picture: null })], layout: medium });
    const label = text(plain, `thermal.bench-a:${t}.label`)!;
    expect(label.text).toBe('Thermal 1: the picture is of raw values:…');
    expect(label.text.length * 15 * 0.56).toBeLessThan(tileW - 32);
    // With the range in the corner, the name ends short of it.
    const read = sceneOf({ ...base, lanes: [], thermals: [thermal({ note: said })], layout: medium });
    const short = text(read, `thermal.bench-a:${t}.label`)!;
    const range = text(read, `thermal.bench-a:${t}.range`)!;
    expect(short.text).toBe('Thermal 1: the picture…');
    expect(range.x - range.text.length * 15 * 0.62).toBeGreaterThan(short.x + short.text.length * 15 * 0.56);
    // A name that fits is said whole.
    expect(sceneOf({ ...base, lanes: [], thermals: [thermal()], layout: medium }).texts.find((item) => item.key === `thermal.bench-a:${t}.label`)!.text).toBe('Thermal 1');
  });

  it('say only the name until a picture has come', () => {
    const waiting = sceneOf({ ...base, lanes: [], thermals: [thermal({ note: 'connecting', picture: null })], layout: wide });
    expect(text(waiting, `thermal.bench-a:${t}.label`)!.text).toBe('Thermal 1: connecting');
    expect(waiting.texts.some((item) => item.key.startsWith(`thermal.bench-a:${t}.`) && item.key !== `thermal.bench-a:${t}.label`)).toBe(false);
    expect(cross(waiting)).toHaveLength(0);
    // The picture's place is kept for it.
    expect(waiting.thermals[0]!.rect).toEqual(place);
  });
});

describe('robot tiles', () => {
  const base: Omit<OneSite, 'lanes' | 'robots'> = {
    width: 1600,
    height: 1000,
    theme: DEFAULT_THEME,
    status,
    cameras: [],
    traces: new Float32Array(0),
    timeline: timeline(),
  };
  const robot = (id: string, extra: Partial<RobotInput> = {}): RobotInput => ({ id, label: id, pose: [0.5, 0.5], ...extra });
  const alone = column([component('robot', 'SO-101'), component('timeline', undefined, { min: 190 })]);

  it('are for robots the tree places on their own; a robot on the bench has no tile', () => {
    const tiles = sceneOf({ ...base, lanes: [], robots: [robot('SO-101', { note: 'reading its description' })], layout: alone });
    expect(tiles.robots).toHaveLength(1);
    expect(tiles.robots[0]!.rect).toEqual({ x: 28, y: 108, w: 1544, h: 398 });
    expect(tiles.benches).toEqual([]);
    // On the bench: one scene, the robot stood where it was put, and no tile.
    const bench = sceneOf({ ...base, lanes: [], robots: [robot('SO-101', { place: placeOf({ at: { x: 0.3, y: 0, z: -0.1 }, front: { x: 1, y: 0, z: 0 } }) })], layout: defaultTree({ cameras: [], robots: ['SO-101'] }) });
    expect(bench.robots).toEqual([]);
    expect(bench.benches[0]).toMatchObject({
      site: SITE,
      rect: { x: 28, y: 72, w: 1544, h: ((658 - 12) * 3) / 4 },
      look: { style: expect.any(Object), field: DEFAULT_THEME.colors.field, floor: DEFAULT_THEME.robot.floor, line: DEFAULT_THEME.robot.floorLine, step: 0.25 },
      orbit: { points: expect.any(Array), dwell: expect.any(Number) },
      robots: [{ id: q('SO-101'), label: 'SO-101', pose: [0.5, 0.5], place: placeOf({ at: { x: 0.3, y: 0, z: -0.1 }, front: { x: 1, y: 0, z: 0 } }) }],
    });
  });

  it('carry what a robot is made of to its tile and to the bench, a colour the theme names in the theme\'s', () => {
    // Catches a robot painted on the bench and not in its tile, or a colour named by the theme left as a name the renderer cannot draw.
    const materials = { body: 'live', servos: { baseColor: '#1b1b1b', metallic: 0.6 }, links: { gripper: { body: '#ffffff' } } };
    const drawn = { body: { baseColor: DEFAULT_THEME.colors.live }, servos: { baseColor: 0x1b1b1b, metallic: 0.6 }, links: { gripper: { body: { baseColor: 0xffffff } } } };
    const tiles = sceneOf({ ...base, lanes: [], robots: [robot('SO-101', { materials })], layout: alone });
    expect(tiles.robots[0]!.materials).toEqual(drawn);
    const bench = sceneOf({ ...base, lanes: [], robots: [robot('SO-101', { materials }), robot('Lamp')], layout: defaultTree({ cameras: [], robots: ['SO-101', 'Lamp'] }) });
    expect(bench.benches[0]!.robots.map((each) => each.materials)).toEqual([drawn, {}]);
  });

  it('carry whether a robot\'s pose is followed live to its tile and to the bench, and say nothing of it while it is held', () => {
    const tiles = sceneOf({ ...base, lanes: [], robots: [robot('SO-101', { live: true })], layout: alone });
    expect(tiles.robots[0]!.live).toBe(true);
    const bench = sceneOf({ ...base, lanes: [], robots: [robot('SO-101', { live: true }), robot('Lamp')], layout: defaultTree({ cameras: [], robots: ['SO-101', 'Lamp'] }) });
    expect(bench.benches[0]!.robots.map((each) => each.live)).toEqual([true, undefined]);
  });

  it('say how far drawing has got where the tile is wide enough, and the name alone where it is not', () => {
    // A tile to itself: the name, then how far the console has got.
    const tiles = sceneOf({ ...base, lanes: [], robots: [robot('SO-101', { note: 'reading its description' })], layout: alone });
    expect(tiles.texts.find((text) => text.key === 'robot.bench-a:SO-101.label')!.text).toBe('SO-101: reading its description');
    // Two tiles, one made narrow by the other's weight: the words of one must not run into the other.
    const split = column([row([component('robot', 'SO-101', { weight: 20, min: undefined }), component('robot', 'ElRobot leader')]), component('timeline', undefined, { min: 190 })]);
    const paired = sceneOf({ ...base, lanes: [], robots: [robot('SO-101', { note: '3 of 14 parts' }), robot('ElRobot leader')], layout: split });
    const widths = paired.regions.robots.map((tile) => Math.round(tile.w));
    // A robot's tile is never narrower than its kind takes.
    expect(widths[1]).toBe(160);
    expect(widths[0]).toBe(1544 - 12 - 160);
    expect(paired.texts.find((text) => text.key === 'robot.bench-a:SO-101.label')!.text).toBe('SO-101: 3 of 14 parts');
    expect(paired.texts.find((text) => text.key === 'robot.bench-a:ElRobot leader.label')!.text).toBe('ElRobot leader');
  });

  it('outline in the danger colour a robot whose description could not be read, as its name is all that fits', () => {
    const scene = sceneOf({ ...base, lanes: [], robots: [robot('SO-101', { failed: true, note: 'its description could not be read' })], layout: alone });
    expect(scene.rects.find((rect) => rect.key === 'robot.bench-a:SO-101.panel')).toMatchObject({ stroke: COLORS.danger, strokeAlpha: 1 });
    expect(scene.texts.find((text) => text.key === 'robot.bench-a:SO-101.label')!.text).toBe('SO-101: its description could not be read');
  });
});

describe('a component made on the way', () => {
  const base: Omit<OneSite, 'lanes' | 'components'> = {
    width: 1600,
    height: 1000,
    theme: DEFAULT_THEME,
    status,
    robots: [],
    cameras: [],
    traces: new Float32Array(0),
    timeline: null,
  };
  const servo = (motor: number, field: string, value: number | null, least = 20, most = 60): SignalShown => ({
    id: `q#buses[A|0].motors[${motor}].${field}`,
    label: `ttyACM0 · ${motor} · ${field}`,
    unit: '°C',
    value,
    min: least,
    max: most,
    servo: { bus: 'A|0', motor, field },
  });
  const panel: ComponentInput = {
    kind: 'servo-panel',
    key: 'bus:A|0',
    title: 'Servos of the left arm',
    parts: column([
      row([component('readout', undefined, { weight: 1 }, { signal: 'q#buses[A|0].motors[2].temperature' }), component('bars', undefined, { weight: 3 }, { bus: '$key', field: 'temperature' })]),
      component('table', undefined, { min: 96 }, { bus: '$key', fields: ['current', 'voltage'] }),
    ]),
    signals: [
      [servo(2, 'temperature', 47)],
      [servo(1, 'temperature', 60), servo(2, 'temperature', 20), servo(3, 'temperature', 40)],
      [servo(1, 'current', 120, 0, 600), servo(2, 'current', 0, 0, 600), { ...servo(1, 'voltage', 12.1, 0, 14), unit: 'V' }, { ...servo(3, 'temperature', 44), servo: { bus: 'ADAPTER-Z|/dev/ttyACM9', motor: 3, field: 'temperature' } }],
    ],
  };
  const key = 'component.bench-a.servo-panel:bus:A|0';

  it('is a panel with its title, and its parts in it, each drawing what it is told as any other rect or text', () => {
    // Catches a part drawn outside its rectangle, a bar filled against a range it was not given, or a value without its unit.
    const tree = row([component('bench'), component('servo-panel', 'bus:A|0')]);
    const scene = sceneOf({ ...base, lanes: [], components: [panel], layout: tree });
    const rect = scene.regions.placed.find((placed) => placed.component.kind === 'servo-panel')!.rect;
    expect(rect).toEqual({ x: 806, y: 72, w: 766, h: 900 });
    expect(scene.rects.find((at) => at.key === `${key}.panel`)).toMatchObject({ ...rect, fill: DEFAULT_THEME.colors.panel, stroke: DEFAULT_THEME.colors.panelEdge });
    // The grid keeps out of it, as out of every panel.
    expect(scene.grid?.covered).toContain(rect);
    const text = (suffix: string): string | undefined => scene.texts.find((item) => item.key === `${key}.${suffix}`)?.text;
    expect(text('title')).toBe('Servos of the left arm');
    // The readout: the value with its unit, large, its name over it: the motor and the register, the arm being the title's.
    expect(text('0.value')).toBe('47 °C');
    expect(text('0.name')).toBe('2 · temperature');
    expect(scene.texts.find((item) => item.key === `${key}.0.value`)!.size).toBeGreaterThan(40);
    // The bars: a row a motor, named by the motor alone where every row is one register of one bus; full at the most, nothing at the least.
    expect([text('1.0.name'), text('1.1.name'), text('1.2.name')]).toEqual(['1', '2', '3']);
    expect([text('1.0.value'), text('1.1.value'), text('1.2.value')]).toEqual(['60 °C', '20 °C', '40 °C']);
    const track = (index: number) => scene.rects.find((at) => at.key === `${key}.1.${index}.track`)!;
    const fill = (index: number) => scene.rects.find((at) => at.key === `${key}.1.${index}.fill`);
    expect(track(0)).toMatchObject({ w: expect.any(Number), h: 6 });
    expect(track(1).y - track(0).y).toBe(26);
    expect(fill(0)).toMatchObject({ x: track(0).x, y: track(0).y, w: track(0).w, fill: DEFAULT_THEME.colors.pulse });
    expect(fill(2)!.w / track(2).w).toBeCloseTo(0.5, 6);
    expect(fill(1)).toBeUndefined();
    // Every bar is inside its part, which is inside the panel, under its title.
    for (const bar of scene.rects.filter((at) => at.key.startsWith(`${key}.1.`))) {
      expect(bar.x).toBeGreaterThanOrEqual(rect.x);
      expect(bar.x + bar.w).toBeLessThanOrEqual(rect.x + rect.w);
      expect(bar.y).toBeGreaterThan(rect.y + 36);
      expect(bar.y + bar.h).toBeLessThanOrEqual(rect.y + rect.h);
    }
    // The table: a row a reading, named by its motor and its register where the rows differ in it; now, least and most.
    expect([text('2.0.name'), text('2.2.name')]).toEqual(['1 · current', '1 · voltage']);
    // A reading of another arm says which: its port too.
    expect(text('2.3.name')).toBe('ttyACM9 · 3 · temperature');
    // A number is as large as its box allows and no larger than it fits the width: three characters in a 182-pixel part.
    const readout = scene.texts.find((item) => item.key === `${key}.0.value`)!;
    expect(readout.size * readout.text.length * 0.62).toBeLessThanOrEqual(scene.regions.placed.find((placed) => placed.component.kind === 'servo-panel')!.rect.w / 4 - 24);
    expect([text('2.0.now'), text('2.0.min'), text('2.0.max')]).toEqual(['120', '0', '600']);
    // The least and most are written as the value now is: one decimal each, not 0 and 14 beside 12.1.
    expect([text('2.2.now'), text('2.2.min'), text('2.2.max')]).toEqual(['12.1', '0.0', '14.0']);
    // The unit is said once, over the columns, where every row is in the same one; these are not.
    expect([text('2.heading.now'), text('2.heading.min'), text('2.heading.max')]).toEqual(['now', 'least', 'most']);
    // Only finite coordinates, and every key one of a kind.
    const items = [...scene.rects, ...scene.texts];
    expect(new Set(items.map((item) => item.key)).size).toBe(items.length);
    expect(items.every((item) => Number.isFinite(item.x) && Number.isFinite(item.y))).toBe(true);
  });

  it('sets readouts side by side at one size, and their names at one size: the ones the readout with least room needs', () => {
    // Catches readouts in one row of one panel set each to its own size: a long value small beside a short one large,
    // a long name small beside a short one.
    const health: ComponentInput = {
      kind: 'health',
      title: 'Health',
      parts: row([
        component('readout', undefined, {}, { signal: 'a', label: 'Temperature of the processor', unit: '°C' }),
        component('readout', undefined, {}, { signal: 'b', label: 'Clock' }),
        component('readout', undefined, {}, { signal: 'c', label: 'Fan' }),
      ]),
      signals: [
        [{ id: 'row.a', label: 'Temperature of the processor', unit: '°C', value: 45.2, min: 40, max: 50, named: true }],
        [{ id: 'row.b', label: 'Clock', value: 1_500_000, min: 0, max: 2_000_000, named: true }],
        [{ id: 'row.c', label: 'Fan', value: 2, min: 0, max: 4, named: true }],
      ],
    };
    const tree = row([component('bench', undefined, { weight: 3 }), component('health', undefined, { weight: 1 })]);
    const scene = sceneOf({ ...base, lanes: [], components: [health], layout: tree });
    const at = 'component.bench-a.health:';
    const values = [0, 1, 2].map((index) => scene.texts.find((item) => item.key === `${at}.${index}.value`)!);
    expect(values.map((value) => value.text)).toEqual(['45.2 °C', '1.50M', '2']);
    // One size for the three, the one the longest needs; on its own the fan's 2 would be set far larger.
    expect(new Set(values.map((value) => value.size)).size).toBe(1);
    expect(values[0]!.size * values[0]!.text.length * 0.62).toBeLessThanOrEqual(scene.regions.placed.find((placed) => placed.component.kind === 'health')!.rect.w / 3);
    // The names too: the long one is set smaller than the most a name is, and the short ones with it.
    const names = [0, 1, 2].map((index) => scene.texts.find((item) => item.key === `${at}.${index}.name`)!);
    expect(names.map((name) => name.text).slice(1)).toEqual(['Clock', 'Fan']);
    expect(names[0]!.size).toBeLessThan(14);
    expect(new Set(names.map((name) => name.size)).size).toBe(1);
  });

  it('keeps a long title and a readout value inside a narrow panel', () => {
    const narrow: ComponentInput = {
      kind: 'servo-panel',
      key: 'bus:A|0',
      title: 'Servos of the left arm, and everything else about them',
      parts: component('readout', undefined, {}, { signal: 'q#buses[A|0].motors[2].temperature' }),
      signals: [[servo(2, 'temperature', 47)]],
    };
    const into: Parameters<typeof drawComponent>[3] = { rects: [], texts: [] };
    drawComponent(narrow, { x: 0, y: 0, w: 160, h: 130 }, DEFAULT_THEME, into, 'bench-a');
    const title = into.texts.find((item) => item.key.endsWith('.title'))!;
    const value = into.texts.find((item) => item.key.endsWith('.0.value'))!;
    expect(title.text.endsWith('…')).toBe(true);
    expect(title.x + title.text.length * title.size * 0.56).toBeLessThanOrEqual(148);
    expect(value.text).toBe('47 °C');
    expect(value.x + value.text.length * value.size * 0.62).toBeLessThanOrEqual(148);
  });

  it('draws only the rows that keep a readable height, says so where nothing is there to show, and nothing where there is no room', () => {
    // Catches rows drawn thinner than they can be read, a part left blank without a word, and a title the only thing left of a crowded panel.
    // A short panel: the least its kind asks for, given it by the tree (in the scene it is the library that knows the least).
    const short = column([component('servo-panel', 'bus:A|0', { min: 120 }), component('timeline', undefined, { min: 760 })]);
    const rectOf = (scene: ReturnType<typeof buildScene>): Rect => scene.regions.placed.find((placed) => placed.component.kind === 'servo-panel')!.rect;
    const own = (scene: ReturnType<typeof buildScene>): string[] => scene.texts.filter((item) => item.key.startsWith(key)).map((item) => item.key);
    const empty = sceneOf({ ...base, lanes: [], components: [{ ...panel, signals: [[], [], []] }], layout: short });
    expect(rectOf(empty).h).toBe(128);
    // Every part says there is nothing to show yet.
    expect(own(empty)).toEqual([`${key}.title`, `${key}.0.empty`, `${key}.1.empty`, `${key}.2.empty`]);
    // Rows that would be thinner than their pitch are left out: three of five temperatures fit under the title of a 128-pixel panel.
    const five = [servo(1, 'temperature', 30), servo(2, 'temperature', 31), servo(3, 'temperature', 32), servo(4, 'temperature', 33), servo(5, 'temperature', 34)];
    const bars = sceneOf({ ...base, lanes: [], components: [{ ...panel, parts: component('bars', undefined, {}, {}), signals: [five] }], layout: short });
    expect(bars.texts.filter((item) => /^component\.bench-a\.servo-panel:bus:A\|0\.0\.\d+\.name$/.test(item.key)).map((item) => item.text)).toEqual(['1', '2', '3']);
    expect(own(bars).filter((suffix) => suffix.endsWith('.name'))).toHaveLength(3);
    // A part with no room to draw in draws nothing at all, rather than something unreadable: four parts in a 128-pixel panel.
    const crowd = sceneOf({
      ...base,
      lanes: [],
      components: [{ ...panel, parts: column(['a', 'b', 'c', 'd'].map(() => component('readout', undefined, {}, { signal: 'x' }))), signals: [[servo(1, 'temperature', 30)], [], [], []] }],
      layout: short,
    });
    expect(own(crowd)).toEqual([`${key}.title`]);
    // A wide-enough table says the unit over its columns, where every row is in the same one.
    const degrees = sceneOf({ ...base, lanes: [], components: [{ ...panel, parts: component('table', undefined, {}, {}), signals: [[servo(1, 'temperature', 30), servo(2, 'temperature', 31)]] }], layout: component('servo-panel', 'bus:A|0') });
    expect(degrees.texts.find((item) => item.key === `${key}.0.heading.now`)!.text).toBe('now (°C)');
  });

  it('is drawn where the tree puts it, and only there; two of a kind are two panels', () => {
    const two: ComponentInput[] = [panel, { ...panel, key: 'bus:A|1', title: 'Servos of the right arm', signals: [[], [], []] }];
    const scene = sceneOf({ ...base, lanes: [], components: two, layout: row([component('servo-panel', 'bus:A|0'), component('servo-panel', 'bus:A|1')]) });
    const titles = scene.texts.filter((item) => item.key.endsWith('.title')).map((item) => [item.key, item.text]);
    expect(titles).toEqual([
      ['component.bench-a.servo-panel:bus:A|0.title', 'Servos of the left arm'],
      ['component.bench-a.servo-panel:bus:A|1.title', 'Servos of the right arm'],
    ]);
    expect(scene.regions.placed.map((placed) => placed.rect.w)).toEqual([766, 766]);
    // Not in the tree: not on the screen.
    const none = sceneOf({ ...base, lanes: [], components: [panel], layout: component('bench') });
    expect(none.texts.some((item) => item.key.startsWith(key))).toBe(false);
    expect(none.grid?.covered).toEqual([]);
  });
});

describe('themes', () => {
  const cockpit = DIRECTIONS.find((theme) => theme.id === 'cockpit')!;
  const daylight = DIRECTIONS.find((theme) => theme.id === 'daylight')!;
  const view = { width: 1600, height: 1000, status, robots: [], cameras: [], timeline: timeline() };
  // The status block is drawn only where a tree places one.
  const withStatus = column([component('status', undefined, { min: 300 }), component('signals'), component('timeline', undefined, { min: 190 })]);

  it('sets every text in the direction’s fonts, with the weight and tracking it asks for', () => {
    // Catches a label that keeps the previous direction's font or spacing after a change.
    for (const theme of DIRECTIONS) {
      const scene = sceneOf({ ...view, theme, lanes: [lane('a')], timeline: timeline({ cursorMs: 55_000 }) , layout: withStatus });
      const stacks = [theme.fonts.display, theme.fonts.mono];
      for (const text of scene.texts) {
        expect(stacks).toContain(text.font);
      }
      expect(scene.texts.find((text) => text.key === 'status.bench-a.readout.fps.label')!.tracking).toBe(theme.text.labelTracking);
      expect(scene.texts.find((text) => text.key === 'status.bench-a.word')!.weight).toBe(theme.text.word);
    }
  });

  it('keeps the grid to one description of its own, behind everything', () => {
    // Catches a grid of hundreds of separate objects, each redrawn with every scene; and the grid put back among
    // the lines or the dots, which are drawn over the panels: it ran across the robot's tile and the status panel.
    const dotted = sceneOf({ ...view, theme: cockpit, lanes: [lane('a')] });
    const regions = dotted.regions;
    expect(dotted.grid).toEqual({
      style: 'dots',
      step: cockpit.grid.step,
      dot: cockpit.grid.dot,
      origin: 28,
      color: cockpit.colors.grid,
      alpha: cockpit.grid.alpha,
      // Every panel the HUD draws: the grid shows through none of them. The traces' rectangle whole, the lane's inside it, the timeline.
      covered: [regions.placed[0]!.rect, regions.sites[0]!.lanes[0]!, regions.sites[0]!.timeline!],
    });
    expect(dotted.dots).toHaveLength(0);
    expect(dotted.lines.some((line) => line.key.startsWith('grid.'))).toBe(false);

    const lined = sceneOf({ ...view, theme: daylight, lanes: [] });
    expect(lined.grid).toMatchObject({ style: 'lines', step: daylight.grid.step, color: daylight.colors.grid });
    expect(lined.lines.some((line) => line.key.startsWith('grid.'))).toBe(false);

    // A direction with no grid has none.
    const bare = { ...daylight, grid: { ...daylight.grid, style: 'none' as const } };
    expect(sceneOf({ ...view, theme: bare, lanes: [] }).grid).toBeNull();
  });

  it('gives the DOM the same colours and fonts as the canvas', () => {
    // Catches the panel and the canvas drifting apart, which is what one theme object exists to prevent.
    const css = themeCss(daylight);
    expect(css).toContain(`--live:#${daylight.colors.live.toString(16).padStart(6, '0')}`);
    expect(css).toContain(`--font:${daylight.fonts.display}`);
    expect(css).toContain('color-scheme:light');
    expect(themeCss(DEFAULT_THEME)).toContain('color-scheme:dark');
  });
});

describe('several sites', () => {
  const LAB = 'bench-b';
  /** A site with the same lane and the same camera key as its neighbour: a key is unique within a station only. */
  const siteOf = (id: string, sight: Partial<SiteSight> = {}): SiteInput => ({
    id,
    label: id.toUpperCase(),
    status,
    clockOffsetMs: 0,
    lanes: [lane('cpu')],
    traces: new Float32Array(8 * TRACE_SAMPLES),
    robots: [],
    cameras: [],
    thermals: [],
    timeline: timeline(),
    ...sight,
  });
  const consoleOf = (sites: SiteInput[], more: Partial<Pick<SceneInput, 'layout' | 'viewCameras'>> = {}): SceneInput => ({
    width: 1600,
    height: 1000,
    theme: DEFAULT_THEME,
    sites,
    traces: new Float32Array(8 * TRACE_SAMPLES * sites.length),
    ...more,
  });
  const text = (scene: ReturnType<typeof buildScene>, key: string) => scene.texts.find((item) => item.key === key);

  it('give each site a column of its own by default, its traces over its own timeline', () => {
    const { regions } = buildScene(consoleOf([siteOf(SITE), siteOf(LAB)]));
    expect(regions.sites.map((own) => own.site)).toEqual([SITE, LAB]);
    const [benchA, lab] = regions.sites;
    expect(benchA!.timeline!.x).toBeLessThan(lab!.timeline!.x);
    expect(lab!.timeline!.w).toBeCloseTo(benchA!.timeline!.w, 6);
    expect(lab!.timeline!.y).toBe(benchA!.timeline!.y);
    // Each site's traces are in the traces' rectangle the tree gives that site, and its lanes are its own.
    expect(benchA!.lanes).toHaveLength(1);
    expect(lab!.lanes).toHaveLength(1);
    expect(benchA!.lanes[0]!.x).toBeLessThan(lab!.lanes[0]!.x);
    expect(regions.sites.every((own) => own.bench === null && own.signals !== null && own.overview !== null)).toBe(true);
  });

  it('say each thing by its site, so that the same key in two sites is two things', () => {
    const shared = 'camera:/d/usbvideo/1';
    const camera = (key: string): CameraInput => ({ key, label: key });
    const scene = buildScene(consoleOf([siteOf(SITE, { cameras: [camera(shared)] }), siteOf(LAB, { cameras: [camera(shared)] })]));
    expect(scene.cameras.map((placed) => [placed.site, placed.key])).toEqual([
      [SITE, q(shared)],
      [LAB, `${LAB}:${shared}`],
    ]);
    expect(text(scene, `lane.${SITE}.cpu.label`)).toBeDefined();
    expect(text(scene, `lane.${LAB}.cpu.label`)).toBeDefined();
    expect(text(scene, `camera.${q(shared)}.label`)).toBeDefined();
    expect(text(scene, `camera.${LAB}:${shared}.label`)).toBeDefined();
    // Each site's timeline is drawn with keys of its own, and every key is one thing's.
    expect(text(scene, `timeline.${SITE}.mode`)).toBeDefined();
    expect(text(scene, `timeline.${LAB}.mode`)).toBeDefined();
    const keys = [...scene.rects, ...scene.lines, ...scene.texts, ...scene.rings].map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('give each site its own bench, with its own robots and its own orbit', () => {
    const arm = (x: number, z: number): RobotInput => ({ id: 'bus:A|0', label: 'Arm', pose: [0.5], place: placeOf({ at: { x, y: 0, z } }) });
    const tree = row([component('bench', undefined, { weight: 1 }, { orbit: { points: ['front'] } }, SITE), component('bench', undefined, { weight: 1 }, { orbit: { points: ['behind'] } }, LAB), column([component('timeline', undefined, {}, undefined, SITE), component('timeline', undefined, {}, undefined, LAB)])]);
    const scene = buildScene(consoleOf([siteOf(SITE, { robots: [arm(0, 0)] }), siteOf(LAB, { robots: [arm(0.4, 0.2)] })], { layout: tree }));
    // The orbit is told as the tree gave it: a named viewpoint by its name.
    expect(scene.benches.map((bench) => [bench.site, bench.robots.map((robot) => robot.id), bench.robots[0]!.place, JSON.stringify(bench.orbit.points).includes('"name":"front"'), JSON.stringify(bench.orbit.points).includes('"name":"behind"')])).toEqual([
      [SITE, [q('bus:A|0')], placeOf({ at: { x: 0, y: 0, z: 0 } }), true, false],
      [LAB, [`${LAB}:bus:A|0`], placeOf({ at: { x: 0.4, y: 0, z: 0.2 } }), false, true],
    ]);
    expect(scene.benches[0]!.rect.x).toBeLessThan(scene.benches[1]!.rect.x);
    // No robot in a tile of its own: both are on their benches.
    expect(scene.robots).toEqual([]);
    expect(scene.regions.sites.map((own) => own.bench !== null)).toEqual([true, true]);
  });

  it('draw one bench per view of a site, each through its named camera, with robot targets made the scene\'s own', () => {
    const arm = (): RobotInput => ({ id: 'bus:A|0', label: 'Arm', pose: [0.5], place: placeOf({}) });
    const tree = row([
      component('bench', undefined, {}, { camera: 'main', frustums: 'all' }),
      component('bench', 'close', {}, { camera: 'close' }),
    ]);
    const viewCameras = new Map([
      [
        SITE,
        new Map([
          ['main', { name: 'main', orbit: parseOrbit('overhead') }],
          ['close', { name: 'close', orbit: { points: [{ azimuth: 30, elevation: 20, distance: 0.5, target: { robot: 'bus:A|0' } }], dwell: 0, travel: 0, loop: false, repeat: 'once' as const } }],
        ]),
      ],
    ]);
    const scene = buildScene(consoleOf([siteOf(SITE, { robots: [arm()] })], { layout: tree, viewCameras }));
    expect(scene.benches.map((bench) => [bench.id, bench.site, bench.view, bench.camera, bench.frustums])).toEqual([
      [`${SITE}:default`, SITE, 'default', 'main', 'all'],
      [`${SITE}:close`, SITE, 'close', 'close', null],
    ]);
    // What "all" comes to is worked out here, for the renderer to draw as it is: the other view of the site, by its id.
    expect(scene.benches.map((bench) => bench.draws)).toEqual([[{ view: `${SITE}:close`, label: 'close', eyeKept: true }], []]);
    // The camera's orbit comes from the site's registry, not the tree, and a robot target is qualified as the scene keys robots.
    expect(scene.benches[0]!.orbit.points[0]).toMatchObject({ name: 'overhead', elevation: 78 });
    expect(scene.benches[1]!.orbit.points[0]!.target).toEqual({ robot: q('bus:A|0') });
    expect(scene.regions.sites[0]!.benches).toHaveLength(2);
  });

  it('stand a view at a station camera its camera looks through, where that camera is on the bench, with what it takes in', () => {
    // Catches a view sent to stand at a camera the bench does not draw: it would have nowhere to stand, and should walk its orbit.
    const arm: RobotInput = { id: 'bus:A|0', label: 'Arm', pose: [0.5], place: placeOf({}) };
    const top: CameraInput = { key: 'camera:top', label: 'Top', place: placeOf({ at: { x: 0, y: 0.8, z: 0.3 }, front: { x: 0, y: -1, z: -0.3 } }), field: fieldOf({ width: 1280, height: 720 }) };
    const loose: CameraInput = { key: 'camera:loose', label: 'Loose' };
    const tree = row([component('bench', undefined, {}, { camera: 'main' }), component('bench', 'close', {}, { camera: 'close' })]);
    const viewCameras = new Map([
      [
        SITE,
        new Map([
          ['main', { name: 'main', orbit: parseOrbit('overhead'), through: 'camera:top' }],
          ['close', { name: 'close', orbit: parseOrbit('overhead'), through: 'camera:loose' }],
        ]),
      ],
    ]);
    const scene = buildScene(consoleOf([siteOf(SITE, { robots: [arm], cameras: [top, loose] })], { layout: tree, viewCameras }));
    expect(scene.benches.map((bench) => [bench.view, bench.through])).toEqual([
      ['default', q('camera:top')],
      ['close', null],
    ]);
    // What the camera takes in goes with it: its frames' shape, and the angle across assumed.
    expect(scene.benches[0]!.cameras.map((camera) => [camera.key, camera.field])).toEqual([[q('camera:top'), { across: 60, down: expect.closeTo(35.98, 2), aspect: 1280 / 720, assumed: true, frames: { width: 1280, height: 720 } }]]);
  });

  it('draw nothing of a component in a site the console does not show', () => {
    const scene = buildScene(consoleOf([siteOf(SITE)], { layout: row([component('bench', undefined, {}, undefined, SITE), component('bench', undefined, {}, undefined, LAB)]) }));
    expect(scene.benches.map((bench) => bench.site)).toEqual([SITE]);
    expect(scene.regions.sites[0]!.bench).not.toBeNull();
  });
});

describe('the recordings of several sites on one band', () => {
  const LAB = 'bench-b';
  const siteOf = (id: string, sight: Partial<SiteSight> = {}): SiteInput => ({
    id,
    label: id.toUpperCase(),
    status,
    clockOffsetMs: 0,
    lanes: [lane('cpu')],
    traces: new Float32Array(8 * TRACE_SAMPLES),
    robots: [],
    cameras: [],
    thermals: [],
    timeline: timeline(),
    ...sight,
  });
  const consoleOf = (sites: SiteInput[], tree: LayoutNode): SceneInput => ({ width: 1600, height: 1000, theme: DEFAULT_THEME, sites, traces: new Float32Array(8 * TRACE_SAMPLES * sites.length), layout: tree });
  /** A recording from `startMs` to `endMs` on its station's clock, whose timeline shows its last ten seconds. */
  const recording = (startMs: number, endMs: number, said: Partial<TimelineInput> = {}): TimelineInput => ({ ...timeline(), axis: { startMs, endMs }, window: { startMs: endMs - 10_000, endMs }, ...said });
  const text = (scene: ReturnType<typeof buildScene>, key: string) => scene.texts.find((item) => item.key === key);

  it('draw a row a site on the console\'s clock, each its stretch, its window and its cursor, over one axis with a timeline\'s ticks', () => {
    // Bench A's recording runs 0–70 s and is paused at 30 s; the lab's, on a station clock a second ahead, runs 59–119 s on the console's clock.
    const benchA = siteOf(SITE, { timeline: recording(0, 70_000, { follow: false, cursorMs: 30_000 }) });
    const lab = siteOf(LAB, { clockOffsetMs: 1000, timeline: recording(60_000, 120_000) });
    const scene = buildScene(consoleOf([benchA, lab], row([component('recordings', undefined, { weight: 2 }), component('timeline', undefined, {}, undefined, SITE)])));
    const band = scene.regions.recordings!;
    expect(band.w).toBeGreaterThan(320);
    const rect = (key: string) => scene.rects.find((item) => item.key === key)!;
    const line = (key: string) => scene.lines.find((item) => item.key === key);
    // The band's track begins after the names, and the axis runs from 0 to 119 s.
    const toX = (timeMs: number): number => band.x + 160 + (timeMs / 119_000) * (band.w - 160 - 16);
    expect(text(scene, 'recordings.title')!.text).toBe('RECORDINGS');
    expect([text(scene, `recordings.${SITE}.label`)!.text, text(scene, `recordings.${LAB}.label`)!.text]).toEqual(['BENCH-A', 'BENCH-B']);
    // Bench A's recording starts at the track's left; the lab's starts where its start stands on the console's clock, a second before its station says.
    expect(rect(`recordings.${SITE}.track`).x).toBeCloseTo(toX(0), 6);
    expect(rect(`recordings.${LAB}.track`).x).toBeCloseTo(toX(59_000), 6);
    expect(rect(`recordings.${LAB}.track`).x + rect(`recordings.${LAB}.track`).w).toBeCloseTo(toX(119_000), 6);
    // A row a site, the first site uppermost, within the band.
    expect(rect(`recordings.${SITE}.track`).y).toBeLessThan(rect(`recordings.${LAB}.track`).y);
    expect(rect(`recordings.${LAB}.track`).y + rect(`recordings.${LAB}.track`).h).toBeLessThan(band.y + band.h - 28 + 0.001);
    // Where each recorded something, as runs of one colour and strength.
    expect(scene.rects.filter((item) => item.key.startsWith(`recordings.${SITE}.heat.`)).length).toBeGreaterThan(0);
    // The window each timeline shows: outlined live where the site follows, in the warn colour where it is paused; and the paused site's cursor.
    expect(rect(`recordings.${SITE}.window`).stroke).toBe(COLORS.warn);
    expect(rect(`recordings.${LAB}.window`).stroke).toBe(COLORS.live);
    expect(rect(`recordings.${SITE}.window`).x).toBeCloseTo(toX(60_000), 6);
    expect(rect(`recordings.${LAB}.window`).x).toBeCloseTo(toX(109_000), 6);
    // The line's points are 32-bit on the GPU's side.
    expect(line(`recordings.${SITE}.cursor`)!.points[0]).toBeCloseTo(toX(30_000), 3);
    expect(line(`recordings.${LAB}.cursor`)).toBeUndefined();
    // Ticks along the band, each with its label, where a timeline's own would fall.
    const ticks = windowTicks({ startMs: 0, endMs: 119_000 }, Math.floor((band.w - 176) / 130)).map((tick) => tick.timeMs);
    expect(ticks.length).toBeGreaterThan(2);
    expect(scene.lines.filter((item) => item.key.startsWith('recordings.tick.')).map((item) => Number(item.key.slice('recordings.tick.'.length)))).toEqual(ticks);
    expect(text(scene, `recordings.ticklabel.${ticks[1]}`)).toBeDefined();
    // Every key is one thing's.
    const keys = [...scene.rects, ...scene.lines, ...scene.texts].map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('show the sites the band names, or every site; and say what a row cannot show', () => {
    const stillSampling = { activity: new Uint8Array(0), families: new Uint8Array(0), loading: true };
    const every = buildScene(consoleOf([siteOf(SITE), siteOf(LAB, { clockOffsetMs: null }), siteOf('field', { timeline: recording(0, 60_000, stillSampling) })], row([component('recordings')])));
    expect(every.texts.filter((item) => /^recordings\.[a-z0-9-]+\.label$/.test(item.key)).map((item) => item.key)).toEqual([`recordings.${SITE}.label`, `recordings.${LAB}.label`, 'recordings.field.label']);
    // A site whose clock the console has not read stands on its raw time, and says so; one still being sampled shows nothing and says so.
    expect(text(every, `recordings.${LAB}.note`)!.text).toBe('clock not read yet');
    expect(every.rects.some((item) => item.key === `recordings.${LAB}.track`)).toBe(true);
    expect(text(every, 'recordings.field.note')!.text).toBe('sampling…');
    expect(every.rects.some((item) => item.key === 'recordings.field.track')).toBe(false);
    // Named sites alone.
    const named = buildScene(consoleOf([siteOf(SITE), siteOf(LAB)], row([component('recordings', undefined, {}, { sites: [LAB] })])));
    expect(text(named, `recordings.${LAB}.label`)).toBeDefined();
    expect(text(named, `recordings.${SITE}.label`)).toBeUndefined();
    expect(named.regions.recordings).not.toBeNull();
  });

  it('label a band months wide with days, inside the track, and never one label over another', () => {
    const day = 86_400_000;
    const scene = buildScene(consoleOf([siteOf(SITE, { timeline: recording(0, 90 * day) })], row([component('recordings')])));
    const band = scene.regions.recordings!;
    const track = { x: band.x + 160, w: band.w - 176 };
    const labels = scene.texts.filter((item) => item.key.startsWith('recordings.ticklabel.'));
    expect(labels.length).toBeGreaterThan(2);
    expect(labels.length).toBeLessThanOrEqual(Math.floor(track.w / 130));
    // A tick a fortnight apart is a day, and the day alone.
    expect(labels.every((label) => /^\d+ [A-Z][a-z]{2}$/.test(label.text))).toBe(true);
    const boxes = labels.map((label) => {
      const half = label.text.length * 15 * 0.33;
      return label.align === 'center' ? [label.x - half, label.x + half] : label.align === 'left' ? [label.x, label.x + 2 * half] : [label.x - 2 * half, label.x];
    });
    for (const [left, right] of boxes) {
      expect(left).toBeGreaterThanOrEqual(track.x - 0.01);
      expect(right).toBeLessThanOrEqual(track.x + track.w + 0.01);
    }
    const sorted = [...boxes].sort((a, b) => a[0]! - b[0]!);
    for (let index = 1; index < sorted.length; index += 1) {
      expect(sorted[index]![0]).toBeGreaterThanOrEqual(sorted[index - 1]![1]!);
    }
  });

  it('reads a pointer against the track the ticks are drawn on, not against the band, which holds the names too', () => {
    const band = { x: 16, y: 0, w: 1400, h: 120 };
    const track = recordingsTrack(band);
    expect(track).toEqual({ x: 16 + 160, y: 0, w: 1400 - 160 - 16, h: 120 });
    const moments = { startMs: 1_000, endMs: 61_000 };
    expect(recordingsMoment(band, moments, track.x)).toBe(1_000);
    expect(recordingsMoment(band, moments, track.x + track.w / 2)).toBe(31_000);
    expect(recordingsMoment(band, moments, track.x + track.w)).toBe(61_000);
    // A pointer on the sites' names, or past the right edge, is the start or the end.
    expect(recordingsMoment(band, moments, 40)).toBe(1_000);
    expect(recordingsMoment(band, moments, 5_000)).toBe(61_000);
    // The ticks of a band the scene draws are on that same track: the first at its left, none past it.
    const scene = buildScene(consoleOf([siteOf(SITE, { timeline: recording(0, 60_000) })], row([component('recordings')])));
    const drawn = scene.regions.recordings!;
    const at = recordingsTrack(drawn);
    const ticks = scene.lines.filter((item) => item.key.startsWith('recordings.tick.')).map((item) => item.points[0]!);
    expect(Math.min(...ticks)).toBeCloseTo(at.x, 6);
    expect(Math.max(...ticks)).toBeLessThanOrEqual(at.x + at.w + 0.01);
  });

  it('give a band a minute long ending now where no site has recorded anything yet', () => {
    const none = siteOf(SITE, { timeline: null });
    const scene = buildScene(consoleOf([none, siteOf(LAB, { timeline: null })], row([component('recordings')])));
    expect(scene.regions.recordings).not.toBeNull();
    expect(scene.texts.filter((item) => item.key.startsWith('recordings.ticklabel.')).length).toBeGreaterThan(1);
    expect(scene.texts.filter((item) => item.key.endsWith('.note')).map((item) => item.text)).toEqual(['sampling…', 'sampling…']);
  });
});
