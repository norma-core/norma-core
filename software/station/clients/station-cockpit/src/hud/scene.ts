import type { ThermalPalette } from '@normacore/station-client';
import { TRACE_SAMPLES } from '../console/trace.ts';
import { charactersIn, clipText, fitText, formatClock, formatDuration, formatStamp, shortPath } from '../lib/format.ts';
import { windowTicks, type TimeWindow } from '../timeline/model.ts';
import { defaultTree } from '../layout/default.ts';
import { kindOf } from '../layout/kinds.ts';
import { parseOrbit, type Orbit } from '../layout/orbit.ts';
import { DEFAULT_VIEW, cameraNameFor, type ViewCamera } from '../layout/views.ts';
import { frustumsOf, type FrustumView } from '../layout/frustums.ts';
import { isComponent, resolveTree, sketchTree, type ComponentRef, type LayoutNode, type Placed } from '../layout/tree.ts';
import { drawComponent } from './components.ts';
import { steady } from './steady.ts';
import type { ThermalPicture } from './protocol.ts';
import { qualified } from '../console/sites.ts';
import { mergeRecordings } from '../timeline/merge.ts';
import { isRobotKey, placeOf, type Place } from '../bench/place.ts';
import { materialsOf, type Materials, type MaterialsSaid } from '../bench/materials.ts';
import { fieldOf, type FieldOfView } from '../bench/field.ts';
import type { ThemeColourName } from '../../shared/materials.ts';
import type { RobotBody } from '../robot/dogzilla.ts';
import type { BenchLook, BenchRingStyle } from './bench.ts';
import type { HudTheme, RobotStyle } from './theme.ts';

/**
 * The HUD is described as plain data and drawn elsewhere (by PixiJS, in a
 * worker). Everything here is in CSS pixels and structured-cloneable, and it
 * all comes from the scene's input and its theme: the renderer decides nothing
 * about how anything looks.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneRect extends Rect {
  key: string;
  fill: number;
  alpha: number;
  radius?: number;
  stroke?: number;
  strokeAlpha?: number;
  strokeWidth?: number;
}

export interface SceneLine {
  key: string;
  /** x0, y0, x1, y1, ... in CSS pixels. */
  points: Float32Array;
  color: number;
  width: number;
  alpha: number;
}

/** Many dots of one colour and size, drawn as one shape. */
export interface SceneDots {
  key: string;
  /** x, y, ... in CSS pixels. */
  points: Float32Array;
  radius: number;
  color: number;
  alpha: number;
}

export interface SceneText {
  key: string;
  text: string;
  x: number;
  y: number;
  size: number;
  color: number;
  /** A CSS font stack. */
  font: string;
  weight: number;
  align: 'left' | 'right' | 'center';
  alpha: number;
  /** Extra space between letters, in pixels. */
  tracking: number;
  /** A glow of the text's own colour behind it; omitted for none. */
  glow?: { blur: number; alpha: number };
}

export interface SceneRing {
  key: string;
  x: number;
  y: number;
  radius: number;
  thickness: number;
  /** 0..1 of the arc that is drawn. */
  progress: number;
  color: number;
  alpha: number;
}

export type Tone = 'live' | 'idle' | 'connecting' | 'paused' | 'warn' | 'danger';

export interface StatusInput {
  word: string;
  tone: Tone;
  fps: number | null;
  rttMs: number | null;
  frames: number;
  label: string;
}

export interface LaneInput {
  key: string;
  label: string;
  color: number;
  /** The value to show; already formatted. */
  valueText: string;
  rangeText: string;
  /** Whether the lane's row of `SceneInput.traces` holds any sample. */
  hasTrace: boolean;
}

export interface TimelineInput {
  axis: { startMs: number; endMs: number };
  activity: Uint8Array;
  families: Uint8Array;
  /** Where each station run started, in milliseconds. */
  startups: number[];
  window: TimeWindow;
  follow: boolean;
  cursorMs: number | null;
  loading: boolean;
}

/** A lane's trace: where it is drawn and how it looks. Its values are the lane's row of the scene's traces. */
export interface SceneTrace {
  /**
   * The lane's row of the scene's traces: its site's first row there, and its own place among the site's lanes,
   * whether the lanes before it have samples or not.
   */
  row: number;
  rect: Rect;
  color: number;
  /** The line's width, in CSS pixels. */
  width: number;
  /** A soft light around the line: its strength at the line, and how far it reaches, in pixels. */
  haloAlpha: number;
  haloSpread: number;
}

/** A robot to draw in 3D: which one, and where its servos are. */
export interface RobotInput {
  /** The queue or bus its joints come from, which is its name in its site, as a tree names it. */
  id: string;
  label: string;
  /** Where it is on the bench, and which way it is turned: given by what was said about it, or by default. */
  place?: Place;
  /** What its parts are made of, as said; left out, the theme's. */
  materials?: MaterialsSaid;
  /** How far the console has got drawing it, in words; shown where the tile is wide enough for it. */
  note?: string;
  /** Its description could not be read. */
  failed?: boolean;
  /** One value per servo, 0 at its joint's lower limit and 1 at its upper; null until a frame has arrived. */
  pose: readonly number[] | null;
  /** Body lift above the floor and IMU roll/pitch in the robot's own frame; omitted for base-mounted robots. */
  body?: RobotBody;
  /**
   * Whether the pose is the station's newest reading, as it comes: the joints are then drawn going smoothly from one
   * reading to the next (`robot/follow.ts`). Left out while the site's timeline is held at a moment, when the pose is
   * that moment's and is drawn at once.
   */
  live?: boolean;
}

/** A camera to show live: which one, by the key its stream is known by in its site, and where it is on the bench. */
export interface CameraInput {
  key: string;
  label: string;
  /** What its stream is doing, in words; shown where the tile is wide enough for it. */
  note?: string;
  /** Where it is, on the bench or on a robot, and which way it looks; null where nothing places it. */
  place?: Place | null;
  /** What it is made of, as said: its body's colour is its own, in place of the theme's camera colour. */
  materials?: MaterialsSaid;
  /** What it takes in, as its frustum is drawn and a view through it sees; assumed where not said. */
  field?: FieldOfView;
}

/** A thermal camera as the scene needs it: what to call it, where it is on the bench, what its stream is doing, the colours it is drawn in, and what its picture measures. */
export interface ThermalInput {
  key: string;
  label: string;
  /** What its stream is doing, in words, where it is not simply live: still connecting, or drawing raw values for want of a calibration; and, while the picture is held at a frame as it was recorded, that it is, and when that was. Null while it is live and calibrated. */
  note: string | null;
  place?: Place | null;
  materials?: MaterialsSaid;
  /** The false colours the picture is drawn in, as the tree says of it. */
  palette: ThermalPalette;
  /** True while the picture is held at a frame as it was recorded, with the timeline paused: the tile is marked as not live from before that frame arrives. */
  held: boolean;
  /** The picture as last drawn: null until one is. */
  picture: ThermalPicture | null;
  /** What it takes in, as its frustum is drawn and a view through it sees; assumed where not said. */
  field?: FieldOfView;
}

/** A signal as a part of a component shows it: what it is called, its value now, and the least and most it has shown. */
export interface SignalShown {
  id: string;
  label: string;
  unit?: string;
  value: number | null;
  min: number | null;
  max: number | null;
  /** A servo's register, where it is one: the rows of a part then name it by its motor. */
  servo?: { bus: string; motor: number; field: string };
  /** True where the part named it (its `label` option): the label is shown as it is, and not by motor and register, nor shortened as a path. */
  named?: boolean;
}

/** A component defined on the way, as the console holds it: what it is made of, and what each of its parts shows. */
export interface ComponentInput {
  kind: string;
  key?: string;
  /** What its title says on the screen, as its kind says it for this one. */
  title: string;
  /** What it is made of, as its kind says; its leaves in reading order are what `signals` is in step with. */
  parts: LayoutNode;
  /** For each leaf of `parts`, in reading order: the signals it shows. */
  signals: SignalShown[][];
}

/**
 * What one site shows, as a scene needs it: its status, its lanes with their
 * traces, its robots, its cameras and its timeline. A site is a station with
 * its own bench and its own recording. Every key here is the one the site's
 * station knows the thing by, which is what a tree names; the scene qualifies
 * each with the site's id, since a key is unique within one station only.
 */
export interface SiteSight {
  status: StatusInput;
  /** The site's station wall clock minus the console's, in milliseconds; null until the console has read it. What puts this site's recording beside another's. */
  clockOffsetMs: number | null;
  /** Every lane is composed; the scene shows as many as keep a readable height in the traces' rectangle. */
  lanes: LaneInput[];
  /**
   * Every lane's values across the window, one row of `TRACE_SAMPLES` per
   * lane, in lane order: a number from 0 at the bottom of the lane's range to
   * 1 at the top, or NaN for a gap. The GPU draws the line from these; no
   * geometry is built for a trace.
   */
  traces: Float32Array;
  robots: RobotInput[];
  cameras: CameraInput[];
  /** The thermal cameras, by the key their stream is known by; what each measures is in its tile. */
  thermals: ThermalInput[];
  timeline: TimelineInput | null;
}

export interface SiteInput extends SiteSight {
  /** The site's id, which qualifies every key of what is in it. */
  id: string;
  label: string;
  /** The components defined on the way that the tree places in this site. */
  components?: ComponentInput[];
}

export interface SceneInput {
  width: number;
  height: number;
  theme: HudTheme;
  /** The sites the console shows, in its order; the first is the site a component that names none belongs to. */
  sites: SiteInput[];
  /**
   * Every lane's values across the window, of every site: the sites' own grids one after another,
   * each a row of `TRACE_SAMPLES` per lane (`SiteSight.traces`).
   */
  traces: Float32Array;
  /** The tree of station: how the screen is divided. Where none is given, one is made from what the sites have. */
  layout?: LayoutNode;
  /** The named view cameras of each site, by site id and camera name: what the tree's bench views look through. */
  viewCameras?: ReadonlyMap<string, ReadonlyMap<string, ViewCamera>>;
  /**
   * The arrangement to show while the screen goes from one to another, and
   * the one it is going to. Where none is given, the tree is shown settled.
   */
  placement?: { shown: Placed[]; settled: Placed[] };
}

/** Where one site's own parts go: the first of each the tree places in it. */
export interface SiteRegions {
  /** The site's id, as the scene's input lists it. */
  site: string;
  /** The bench in 3D, where the tree places it: the first, for what still asks for one. */
  bench: Rect | null;
  /** Every bench view the tree places in the site, in the tree's order. */
  benches: Rect[];
  /** The status block, where the tree places one; the bar across the top says it otherwise. */
  status: Rect | null;
  /** The traces' rectangle, where the tree places them. */
  signals: Rect | null;
  /** A panel per signal trace, inside the space the tree gives the traces. */
  lanes: Rect[];
  timeline: Rect | null;
  overview: Rect | null;
}

export interface Regions {
  /** The recordings of several sites on one band, where the tree places it: a drag on it puts every site it shows at one moment. */
  recordings: Rect | null;
  /** One per site, in the scene's input order. */
  sites: SiteRegions[];
  /** A tile per robot the tree places on its own, in the tree's order. */
  robots: Rect[];
  /** A tile per camera the tree places, in the tree's order. */
  cameras: Rect[];
  /** A tile per thermal camera the tree places, in the tree's order. */
  thermals: Rect[];
  /** What the tree gave every component, in the tree's order. */
  placed: Placed[];
}

/** How a robot's name is written over it on the bench. */
export interface BenchLabelStyle {
  font: string;
  size: number;
  color: number;
  weight: number;
  tracking: number;
}

/** The bench of one site in 3D, as one view sees it, with every robot of that site on it. */
export interface SceneBench {
  /** The view's own id: its site and its key, or `default`. */
  id: string;
  /** The site whose bench it is. */
  site: string;
  /** The view's name: its key in the tree, or `default` for the unkeyed one. */
  view: string;
  /** The named camera the view looks through. */
  camera: string;
  /** The frustums it is asked to draw, as the tree says them: "all", a list of view or camera names, or nothing. */
  frustums: unknown;
  /** The frustums it draws, which is what `frustums` comes to on its site as it stands (`layout/frustums.ts`). */
  draws: SceneFrustum[];
  rect: Rect;
  /** Its corners, as round as a panel's. */
  radius: number;
  look: BenchLook;
  label: BenchLabelStyle;
  /** The orbit its camera walks: the named camera's, or what the tree says in the bench's options. */
  orbit: Orbit;
  /** The station camera on this bench its camera stands at and looks through, by its key in `cameras`; null where it walks its orbit. */
  through: string | null;
  robots: SceneBenchRobot[];
  /** The cameras on the bench: each drawn where it is, fixed to a robot or standing on the bench, in the colour that is its own. */
  cameras: SceneBenchCamera[];
  /** The ring drawn round a camera on the bench, at its lens. */
  ring: BenchRingStyle;
}

/**
 * A frustum a bench view draws: another view's of its site, by that view's id and its name, with whether this view
 * keeps that view's eye in frame; or a station camera's on its bench, by its key in `cameras`.
 */
export type SceneFrustum = { view: string; label: string; eyeKept: boolean } | { camera: string };

/** A camera on the bench, as the scene says of it: on the bench, on a robot, or on one of a robot's links. */
export interface SceneBenchCamera {
  /** The camera's key as the console uses it across sites. */
  key: string;
  label: string;
  /** Where it is and which way it looks; a robot it is on is named by its id as the console uses it across sites. */
  place: Place;
  /** The colour that is this camera's own, as the dot before its name on its picture is. */
  color: number;
  /** What it takes in: its frustum is drawn with it, and a view that looks through it sees with it. */
  field: FieldOfView;
}

/** A robot on the bench: its pose, and where it stands. */
export interface SceneBenchRobot {
  /** The robot's id as the console uses it across sites. */
  id: string;
  label: string;
  /** Why its description could not be read, where it could not; a robot still arriving says nothing, as the scene grows it in place. */
  failed?: boolean;
  note?: string;
  /** One value per servo; null until a frame has arrived. */
  pose: readonly number[] | null;
  /** Body lift above the floor and IMU roll/pitch in the robot's own frame; omitted for base-mounted robots. */
  body?: RobotBody;
  /** Whether the pose is the newest reading, followed as it comes (`RobotInput.live`). */
  live?: boolean;
  /** Where it is and which way it is turned; a robot it is on is named by its id as the console uses it across sites. */
  place: Place;
  /** What its parts are drawn in, the theme's colours by name made the theme's; what it leaves out is the theme's. */
  materials: Materials;
}

/** What the scene says of one site's thing: the site it is in, and its key as the console uses it across sites. */
export interface InSite {
  site: string;
}

/** Where a camera's picture goes: inside its tile, under its label. */
export interface SceneCamera extends CameraInput, InSite {
  rect: Rect;
}

/** A thermal camera's picture as the scene draws it: in its tile, its key qualified with its site's. */
export interface SceneThermal extends ThermalInput, InSite {
  rect: Rect;
}

export interface SceneRobot extends Omit<RobotInput, 'materials'>, InSite {
  /** Where the robot itself is drawn: inside its tile, under its label. */
  rect: Rect;
  style: RobotStyle;
  /** What its parts are drawn in, over the style's own colours. */
  materials: Materials;
}

/**
 * The field's grid. It is the scene's own and not a line or a dot: those are
 * drawn over the panels, and the grid belongs under everything.
 */
export interface SceneGrid {
  style: 'lines' | 'dots';
  /** How far apart the lines are, or the dots. */
  step: number;
  /** A dot's diameter; a line has no use for it. */
  dot: number;
  /** Where the first line or dot falls, in from the edge the count starts at. */
  origin: number;
  color: number;
  alpha: number;
  /**
   * Where the panels sit, the DOM's with them. The panels are glass: the grid
   * stops at their edges instead of showing through them.
   */
  covered: Rect[];
}

export interface Scene {
  /** The background grid, or null for a direction that has none. */
  grid: SceneGrid | null;
  rects: SceneRect[];
  robots: SceneRobot[];
  /** A bench in 3D for each site the layout gives one, in the sites' order; the robots stand in it rather than in tiles. */
  benches: SceneBench[];
  /** The cameras' live pictures, each drawn by a stream of its own where it is drawn. */
  cameras: SceneCamera[];
  /** The thermal cameras' pictures, in false colour, each drawn by a stream of its own where it is drawn. */
  thermals: SceneThermal[];
  /** The traces of all lanes, of every site, drawn by one shader from one grid of values. */
  traces: { count: number; values: Float32Array; lanes: SceneTrace[] } | null;
  lines: SceneLine[];
  dots: SceneDots[];
  texts: SceneText[];
  rings: SceneRing[];
  regions: Regions;
  /** The tree the regions came from. */
  tree: LayoutNode;
}

const PAD = 28;
const GAP = 14;
const LANE_MIN_HEIGHT = 64;
/** The least a lane takes across: its name over its value, and a trace beside them. */
const LANE_MIN_WIDTH = 200;
const OVERVIEW_HEIGHT = 26;
/** The bar across the top of the window, which says how the station is doing and holds the controls. */
export const TOP_BAR = 44;
/** How far apart the lines of the bench's floor are, in metres. */
export const BENCH_GRID_METRES = 0.25;

/** The size of a tile's name, and how wide a character of the display face is beside it. */
const NAME_SIZE = 15;
const NAME_CHARACTER = 0.56;
/** A tile's name, cut where it would run past the edge of the tile, or into what stands at its far end. */
function named(said: string, room: number): string {
  return clipText(said, charactersIn(Math.max(0, room), NAME_SIZE, NAME_CHARACTER));
}

/** The size of a readout's value by how many characters it has: five fit a column at thirty, and more are set smaller to stay inside it. */
function readoutSize(length: number): number {
  return length > 8 ? 21 : length > 5 ? 25 : 30;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/**
 * Where the parts of the HUD go for a given viewport. The status block sits
 * top-left, lanes stack under it and share the height that is left, and the
 * timeline takes the bottom.
 */
/**
 * Where the tree settles in a window: every component's rectangle, inside the
 * window and under the bar, as `layout` gives them when nothing is moving.
 */
/** Where a tree is placed inside a window: inside it, under the bar. */
function treeArea(width: number, height: number): Rect {
  return { x: PAD, y: TOP_BAR + PAD, w: Math.max(0, width - PAD * 2), h: Math.max(0, height - TOP_BAR - PAD * 2) };
}

export function placeTree(width: number, height: number, tree: LayoutNode): Placed[] {
  return resolveTree(withMinimums(tree), treeArea(width, height));
}

/** The tree as a line drawing with the size each component is given in a window, for a person or an agent to read and talk about. */
export function sketchLayout(width: number, height: number, tree: LayoutNode): string[] {
  return sketchTree(withMinimums(tree), treeArea(width, height));
}

/**
 * Gives every component in the tree its rectangle: inside the window, under
 * the bar. A component is given the least its kind takes, whatever its
 * weight; one the tree names twice in a site gets the first of its
 * rectangles; one of a kind that is not in the library gets none. A
 * component's own parts (its bench, its traces, its timeline) go to the site
 * it names, or the first where it names none.
 *
 * `shown` is the arrangement to draw, where the screen is on its way from
 * one to another (`layout/motion.ts`), and `settled` the one it is going to:
 * rectangles come from the first, and how much a component holds (how many
 * traces fit its height) from the second, so that nothing is dropped and
 * taken back while it travels.
 */
export function layout(width: number, height: number, tree: LayoutNode, sites: readonly SiteLanes[], shown?: readonly Placed[], settled?: readonly Placed[]): Regions {
  const laid = shown ?? placeTree(width, height, tree);
  const regions: Regions = {
    recordings: null,
    sites: sites.map((site) => ({ site: site.id, bench: null, benches: [], status: null, signals: null, lanes: [], timeline: null, overview: null })),
    robots: [],
    cameras: [],
    thermals: [],
    placed: [...laid],
  };
  const first = sites[0]?.id;
  // The site a component belongs to, by its place among the sites; -1 where the console shows none such.
  const siteOf = (component: ComponentRef): number => sites.findIndex((site) => site.id === (component.site ?? first));
  // How many traces there is room for, and in how many columns, is decided where the traces are going, not where they are on the way.
  for (const { component, rect } of laid) {
    const index = siteOf(component);
    if (index < 0) {
      continue;
    }
    const at = regions.sites[index]!;
    // The first of a kind in a site is the one shown: a tree that names a kind twice there has said one thing too many.
    switch (component.kind) {
      case 'bench':
        at.benches.push(rect);
        at.bench ??= rect;
        break;
      case 'camera':
        regions.cameras.push(rect);
        break;
      case 'thermal':
        regions.thermals.push(rect);
        break;
      case 'robot':
        regions.robots.push(rect);
        break;
      case 'signals':
        if (at.signals === null) {
          // How many lanes there is room for, and in how many columns, is decided by where the traces are going: while the
          // rectangle is on its way, they are all kept, in the columns they will have, whatever the rectangle's size now.
          const goingTo = settled?.find((candidate) => candidate.component.kind === 'signals' && siteOf(candidate.component) === index)?.rect;
          const wanted = sites[index]!.lanes;
          at.signals = rect;
          at.lanes = goingTo === undefined ? laneRects(rect, wanted) : lanesGoingTo(rect, laneCapacityIn(goingTo.w, goingTo.h, wanted), laneColumnsIn(goingTo.w, goingTo.h, wanted));
        }
        break;
      case 'timeline':
        at.timeline ??= rect;
        if (at.timeline === rect) {
          at.overview = { x: rect.x, y: rect.y + 34, w: rect.w, h: OVERVIEW_HEIGHT };
        }
        break;
      case 'status':
        at.status ??= rect;
        break;
      case 'recordings':
        regions.recordings ??= rect;
        break;
      default:
    }
  }
  return regions;
}

/** What the recordings band is titled on the screen: the one built-in panel with a title that is not the name of a thing. */
export const RECORDINGS_TITLE = 'RECORDINGS';

/** The recordings band's own measures: the sites' names at its left, the ticks along its foot, a margin at its right. */
export const RECORDINGS_TRACK = { names: 160, margin: 16 } as const;

/** Where the recordings band's axis is drawn: clear of the sites' names at the left and of the band's edge at the right. */
export function recordingsTrack(rect: Rect): Rect {
  return { x: rect.x + RECORDINGS_TRACK.names, y: rect.y, w: Math.max(0, rect.w - RECORDINGS_TRACK.names - RECORDINGS_TRACK.margin), h: rect.h };
}

/**
 * The moment on the console's clock under an x on the recordings band. The
 * axis is drawn over the band's track, not over the band: a pointer is read
 * against the same rectangle the ticks are, and one in the sites' names or
 * past the right edge is the start or the end.
 */
export function recordingsMoment(rect: Rect, axis: { startMs: number; endMs: number }, x: number): number {
  const track = recordingsTrack(rect);
  const fraction = track.w <= 0 ? 0 : clamp((x - track.x) / track.w, 0, 1);
  return axis.startMs + fraction * (axis.endMs - axis.startMs);
}

/** A site as `layout` places its own parts: by its id, with how many lanes of it there are to place. */
export interface SiteLanes {
  id: string;
  lanes: number;
}

/** The tree with every component given at least what its kind takes, along the way its parent divides. */
function withMinimums(node: LayoutNode, axis?: 'row' | 'column'): LayoutNode {
  if (isComponent(node)) {
    const kind = kindOf(node.component.kind);
    const least = kind && axis ? (axis === 'row' ? kind.min.w : kind.min.h) : 0;
    return least > (node.min ?? 0) ? { ...node, min: least } : node;
  }
  return { ...node, children: node.children.map((child) => withMinimums(child, node.axis)) };
}

/**
 * How many lanes go beside each other in a rectangle: one while they all keep a readable height stacked, and as many
 * columns beyond that as there is room for across. A wide panel with little height shows four in two columns where
 * one column would have shown two.
 */
export function laneColumnsIn(width: number, height: number, wanted: number): number {
  const rows = Math.floor((height + GAP) / (LANE_MIN_HEIGHT + GAP));
  const room = Math.floor((width + GAP) / (LANE_MIN_WIDTH + GAP));
  return Math.max(1, Math.min(Math.ceil(wanted / Math.max(1, rows)), room));
}

/**
 * Splits the traces' rectangle among as many of `count` lanes as keep a readable height and width, in as many columns
 * as it takes for them all to go in and the width allows; reading down a column before the next.
 */
function laneRects(rect: Rect, count: number): Rect[] {
  if (count <= 0) {
    return [];
  }
  const columns = laneColumnsIn(rect.w, rect.h, count);
  const rows = Math.min(Math.ceil(count / columns), Math.floor((rect.h + GAP) / (LANE_MIN_HEIGHT + GAP)));
  return lanesIn(rect, Math.min(count, rows * columns), columns, rows);
}

/** `count` lanes in a rectangle on its way to its size, in the columns they will have there: all of them, however short it is now. */
function lanesGoingTo(rect: Rect, count: number, columns: number): Rect[] {
  const rows = Math.ceil(count / columns);
  return lanesIn(rect, count, columns, rows);
}

function lanesIn(rect: Rect, count: number, columns: number, rows: number): Rect[] {
  const width = (rect.w - GAP * (columns - 1)) / columns;
  const height = (rect.h - GAP * (rows - 1)) / rows;
  return Array.from({ length: Math.max(0, count) }, (_, index) => ({ x: rect.x + Math.floor(index / rows) * (width + GAP), y: rect.y + (index % rows) * (height + GAP), w: width, h: height }));
}

/** How many lanes keep a readable height and width in a rectangle; at least one always goes in. */
export function laneCapacityIn(width: number, height: number, wanted: number): number {
  const rows = Math.floor((height + GAP) / (LANE_MIN_HEIGHT + GAP));
  return wanted <= 0 ? 0 : Math.max(1, Math.min(wanted, rows * laneColumnsIn(width, height, wanted)));
}

/** The least height in which `wanted` lanes all keep a readable height, at a width: in as many columns as the width has room for. */
export function laneHeightFor(width: number, wanted: number): number {
  const room = Math.max(1, Math.floor((width + GAP) / (LANE_MIN_WIDTH + GAP)));
  return wanted <= 0 ? 0 : Math.ceil(wanted / room) * (LANE_MIN_HEIGHT + GAP) - GAP;
}

function verticalLine(key: string, x: number, y0: number, y1: number, color: number, alpha: number, width = 1): SceneLine {
  return { key, points: new Float32Array([x, y0, x, y1]), color, width, alpha };
}

/**
 * An orbit whose robot targets name the robots as the scene keys them: on its
 * bench a site's robot is `${site}:${key}`. A target that already names the
 * site's robot, or names no robot of it, is left as it is. The camera's own
 * orbit is copied, never changed: two views through one camera qualify it
 * alike.
 */
/** A place as the bench views of the whole console know it: a robot it is on named by its id across sites. */
function onSite(site: string, place: Place): Place {
  return isRobotKey(place.on) ? { ...place, on: qualified(site, place.on) } : place;
}

function orbitOnBench(orbit: Orbit, site: string, robotKeys: readonly string[]): Orbit {
  return {
    ...orbit,
    points: orbit.points.map((point) => {
      const robot = point.target?.robot;
      if (robot === undefined) {
        return { ...point };
      }
      const key = robotKeys.includes(robot) ? qualified(site, robot) : robot;
      return { ...point, target: { ...point.target, robot: key } };
    }),
  };
}

export function buildScene(input: SceneInput): Scene {
  const { colors, fonts, text, shape, panelAlpha, trace, wordGlow, grid } = input.theme;
  /** A colour a material names by the theme: the theme's own, so that it changes with the theme. */
  const themeColour = (name: ThemeColourName): number => colors[name];
  const rects: SceneRect[] = [];
  const lines: SceneLine[] = [];
  const dots: SceneDots[] = [];
  const texts: SceneText[] = [];
  const rings: SceneRing[] = [];
  const robots: SceneRobot[] = [];
  const cameras: SceneCamera[] = [];
  const thermals: SceneThermal[] = [];
  const traces: SceneTrace[] = [];
  const sites = input.sites;
  /** The first site: the one a component that names none belongs to. */
  const first = sites[0]?.id;
  /** The site a component is in: its own, or the first site's; undefined where the console shows none such. */
  const siteOf = (found: ComponentRef): SiteInput | undefined => sites.find((site) => site.id === (found.site ?? first));
  const tree: LayoutNode =
    input.layout ??
    defaultTree(sites.map((site) => ({ id: site.id, cameras: site.cameras.map((camera) => camera.key), thermals: site.thermals.map((thermal) => thermal.key), robots: site.robots.map((robot) => robot.id) })));
  const regions = layout(input.width, input.height, tree, sites.map((site) => ({ id: site.id, lanes: site.lanes.length })), input.placement?.shown, input.placement?.settled);

  const say = (
    key: string,
    body: string,
    x: number,
    y: number,
    size: number,
    color: number,
    kind: 'display' | 'mono',
    weight: number,
    align: SceneText['align'],
    tracking = 0,
  ): SceneText => ({ key, text: body, x, y, size, color, font: fonts[kind], weight, align, alpha: 1, tracking });

  const toneColor = (tone: Tone): number => {
    switch (tone) {
      case 'live':
        return colors.live;
      case 'idle':
        return colors.idle;
      case 'connecting':
        return colors.pulse;
      case 'paused':
      case 'warn':
        return colors.warn;
      case 'danger':
        return colors.danger;
    }
  };

  // A grid gives the field depth without competing with the data. It is described, not laid out: the renderer
  // draws it once, as one shape, until the direction, the size or the panels change.
  const panels: Rect[] = [];
  // The traces' whole rectangle is a panel, with traces in it or without.
  for (const { component, rect } of regions.placed) {
    if (component.kind === 'signals') {
      panels.push(rect);
    }
  }

  // Status block: one word, then the numbers an operator glances at. Only where the tree puts one: the bar says it otherwise.
  for (const [statusIndex, site] of sites.entries()) {
  const status = regions.sites[statusIndex]?.status;
  if (!status) {
    continue;
  }
  const statusKey = `status.${site.id}`;
  const said = site.status;
  const tone = toneColor(said.tone);
  const wordSize = clamp(status.w / 7.4, 48, 96);
  rects.push(
    {
      key: `${statusKey}.panel`,
      ...status,
      fill: colors.panel,
      alpha: panelAlpha,
      radius: shape.panel,
      stroke: colors.panelEdge,
      strokeAlpha: 0.7,
      strokeWidth: shape.strokeWidth,
    },
  );
  panels.push(status);
  const word = fitText(said.word.toUpperCase(), Math.max(0, status.w - 48), wordSize, 24, 0.62);
  texts.push({
    ...say(`${statusKey}.word`, word.text, status.x + 24, status.y + 12, word.size, tone, 'display', text.word, 'left', text.wordTracking),
    glow: { blur: wordGlow.blur, alpha: wordGlow.alpha },
  });
  const statusLabel = fitText(said.label, Math.max(0, status.w - 52), 21, 12, 0.56);
  texts.push(say(`${statusKey}.label`, statusLabel.text, status.x + 26, status.y + 20 + word.size, statusLabel.size, colors.inkMuted, 'display', 500, 'left'));
  // A unit goes in the label: in the value it made a long round trip run over the next readout.
  const readouts: Array<{ key: string; label: string; value: string }> = [
    { key: 'fps', label: 'FRAMES / S', value: said.fps === null ? '—' : said.fps.toFixed(1) },
    { key: 'rtt', label: 'ROUND TRIP, MS', value: said.rttMs === null ? '—' : said.rttMs.toFixed(1) },
    { key: 'frames', label: 'FRAMES SEEN', value: said.frames.toLocaleString('en-US') },
  ];
  const readoutWidth = (status.w - 48 - 96) / readouts.length;
  readouts.forEach((readout, column) => {
    const x = status.x + 24 + column * readoutWidth;
    const room = Math.max(0, readoutWidth - 8);
    // Set as the readout has been over the last minute: a round trip that crosses 100 ms does not shrink it for a moment.
    const valueKey = `${statusKey}.readout.${readout.key}.value`;
    const value = { text: readout.value, size: steady.size(valueKey, readout.value, room, readoutSize(steady.length(valueKey, readout.value))) };
    const label = fitText(readout.label, room, 12, 9, 0.56);
    // Smaller type sits a little lower, so that the readouts share a line.
    const y = status.y + status.h - 54 + (30 - value.size) * 0.8;
    texts.push(say(`${statusKey}.readout.${readout.key}.value`, value.text, x, y, value.size, colors.ink, 'mono', text.readout, 'left'));
    texts.push(say(`${statusKey}.readout.${readout.key}.label`, label.text, x, status.y + status.h - 54 + 36, label.size, colors.inkMuted, 'display', text.label, 'left', text.labelTracking));
  });
  const ring = { x: status.x + status.w - 56, y: status.y + 60, radius: 44, color: tone, progress: said.fps === null ? 0 : clamp(said.fps / 60, 0, 1) };
  rings.push({ key: `${statusKey}.ring`, ...ring, thickness: 6, alpha: 1 });
  if (wordGlow.alpha > 0) {
    rings.push({ key: `${statusKey}.ring.halo`, ...ring, thickness: 18, alpha: wordGlow.alpha * 0.2 });
  }
  }

  // Lanes: one panel per pinned signal, placed automatically.
  // One site's traces are in the traces' rectangle the tree gives that site.
  // Its grid follows the grids of the sites before it in the scene's, a row to a lane in the lanes' order: a lane's row
  // there is where its site's grid starts, and its own place.
  let gridRows = 0;
  for (const [siteIndex, site] of sites.entries()) {
  const firstRow = gridRows;
  gridRows += site.traces.length / TRACE_SAMPLES;
  site.lanes.forEach((lane, index) => {
    const rect = regions.sites[siteIndex]!.lanes[index];
    if (!rect) {
      return;
    }
    const key = `lane.${site.id}.${lane.key}`;
    panels.push(rect);
    rects.push({
      key: `${key}.panel`,
      ...rect,
      fill: colors.panel,
      alpha: Math.min(1, panelAlpha + 0.05),
      radius: shape.lane,
      stroke: colors.panelEdge,
      strokeAlpha: 0.6,
      strokeWidth: shape.strokeWidth,
    });
    rects.push({ key: `${key}.accent`, x: rect.x, y: rect.y + 12, w: 4, h: rect.h - 24, fill: lane.color, alpha: 1, radius: 2 });
    // A title row across the lane; under it, the big value on the left and the trace on the right, clear of the value.
    // The name is shortened to the lane's width: in a column of a wide panel there is less of it.
    const textWidth = Math.max(108, Math.min(300, rect.w * 0.3));
    const plotRect = {
      x: rect.x + textWidth + 24,
      y: rect.y + 36,
      w: Math.max(0, rect.w - textWidth - 48),
      h: Math.max(0, rect.h - 52),
    };
    // In a lane of a wide panel's second column the name is set smaller, so that less of it is cut out of its middle.
    const nameSize = rect.w < 280 ? 14 : 17;
    const label = fitText(shortPath(lane.label, Math.max(1, charactersIn(rect.w - 44, nameSize, 0.56))), Math.max(0, rect.w - 44), nameSize, 10, 0.56);
    // Set as the lane's value has been over the last minute, not to fit what it says just now.
    const value = { text: lane.valueText, size: steady.size(`${key}.value`, lane.valueText, Math.min(Math.max(0, textWidth - 6), Math.max(0, rect.w - 34)), clamp(rect.h * 0.42, 26, 48)) };
    texts.push(say(`${key}.label`, label.text, rect.x + 22, rect.y + 12 + (17 - nameSize), label.size, colors.inkMuted, 'display', text.label, 'left'));
    texts.push(say(`${key}.value`, value.text, rect.x + 22, rect.y + 36, value.size, colors.ink, 'mono', text.value, 'left'));
    // In a narrow lane the range would run into the name; it is left out there.
    if (rect.w >= 620) {
      texts.push(say(`${key}.range`, lane.rangeText, rect.x + rect.w - 20, rect.y + 12, 15, colors.inkMuted, 'mono', 500, 'right'));
    }
    if (lane.hasTrace) {
      traces.push({
        row: firstRow + index,
        rect: plotRect,
        color: lane.color,
        width: trace.width,
        // The theme's halo layers as one soft light: their strengths add, and it reaches as far as the widest.
        haloAlpha: trace.halo.reduce((sum, halo) => sum + halo.alpha, 0),
        haloSpread: trace.halo.reduce((reach, halo) => Math.max(reach, halo.width / 2), 0),
      });
    } else {
      // Said within the trace's own width: the words ran past the panel and over the bench beside it. Where not
      // even "waiting…" fits, nothing is said: a word cut to two letters is no better than silence.
      const room = charactersIn(plotRect.w, 17, 0.56);
      if (room >= 8) {
        texts.push(say(`${key}.empty`, clipText('waiting for samples', room), plotRect.x, plotRect.y + plotRect.h / 2 - 11, 17, colors.inkFaint, 'display', 500, 'left'));
      }
    }
  });
  }

  // Robots: a tile each, labelled; the robot itself is drawn on a 3D view over the tile.
  for (const { component, rect: tile } of regions.placed) {
    if (component.kind !== 'robot') {
      continue;
    }
    // The tree names the robot by its key in its site.
    const site = siteOf(component);
    const robot = site?.robots.find((candidate) => candidate.id === component.key);
    if (!site || !robot) {
      continue;
    }
    const id = qualified(site.id, robot.id);
    panels.push(tile);
    // Two tiles share the column: on one of those there is room for the name and nothing else.
    const wide = tile.w >= 300;
    rects.push({
      key: `robot.${id}.panel`,
      ...tile,
      fill: colors.panel,
      alpha: Math.min(1, panelAlpha + 0.05),
      radius: shape.lane,
      // A tile whose robot could not be read is outlined in the danger colour, where its name is all that fits.
      stroke: robot.failed ? colors.danger : colors.panelEdge,
      strokeAlpha: robot.failed ? 1 : 0.6,
      strokeWidth: shape.strokeWidth,
    });
    // A wash of the grid colour behind the robot, so that a light one reads on paper and a dark one at night.
    rects.push({
      key: `robot.${id}.field`,
      x: tile.x + 8,
      y: tile.y + 36,
      w: tile.w - 16,
      h: tile.h - 46,
      fill: colors.grid,
      alpha: 0.45,
      radius: Math.max(2, shape.lane - 6),
    });
    texts.push(
      say(
        `robot.${id}.label`,
        named(wide && robot.note ? `${robot.label}: ${robot.note}` : robot.label, tile.w - 32),
        tile.x + 16,
        tile.y + 12,
        NAME_SIZE,
        colors.inkMuted,
        'display',
        text.label,
        'left',
        text.labelTracking,
      ),
    );
    const { materials, ...shown } = robot;
    robots.push({ ...shown, id, site: site.id, rect: { x: tile.x, y: tile.y + 36, w: tile.w, h: tile.h - 46 }, style: input.theme.robot, materials: materialsOf(materials ?? {}, themeColour) });
  }

  // Cameras: a tile each, labelled, in the tree's order; the live picture is a stream of its own over the tile.
  // Each camera has a colour of its own, in its site's order, a thermal camera among them. Where it is on the bench is drawn in it, under its name;
  // the same colour is the dot before its name on its picture, so a picture and the camera it comes from are told for each other
  // without a line drawn across the bench.
  // A camera said to be made of a colour is drawn in that colour, here and on the bench.
  const colorOf = (site: SiteInput, key: string): number => {
    const all = [...site.cameras, ...site.thermals];
    const index = Math.max(0, all.findIndex((camera) => camera.key === key));
    return materialsOf(all[index]?.materials ?? {}, themeColour).body?.baseColor ?? input.theme.cameraColors[index % input.theme.cameraColors.length]!;
  };
  const onBench = (camera: { place?: Place | null }): boolean => Boolean(camera.place);
  /** Where a camera's dot sits, and how far its name starts after the panel's edge, beside the dot. */
  const MARK = { x: 21, y: 20, radius: 5, name: 32 } as const;
  for (const { component, rect: tile } of regions.placed) {
    // The tree names the camera by its key in its site; the console goes on to know it by that key qualified with the site's id.
    const site = component.kind === 'camera' ? siteOf(component) : undefined;
    const camera = site?.cameras.find((candidate) => candidate.key === component.key);
    if (!site || !camera) {
      continue;
    }
    const key = qualified(site.id, camera.key);
    if (onBench(camera)) {
      dots.push({ key: `camera.${key}.mark`, points: new Float32Array([tile.x + MARK.x, tile.y + MARK.y]), radius: MARK.radius, color: colorOf(site, camera.key), alpha: 1 });
    }
    panels.push(tile);
    rects.push({
      key: `camera.${key}.panel`,
      ...tile,
      fill: colors.panel,
      alpha: Math.min(1, panelAlpha + 0.05),
      radius: shape.lane,
      stroke: colors.panelEdge,
      strokeAlpha: 0.6,
      strokeWidth: shape.strokeWidth,
    });
    const wide = tile.w >= 300;
    const name = tile.x + (onBench(camera) ? MARK.name : 16);
    texts.push(
      say(
        `camera.${key}.label`,
        named(wide && camera.note ? `${camera.label}: ${camera.note}` : camera.label, tile.x + tile.w - 16 - name),
        name,
        tile.y + 12,
        NAME_SIZE,
        colors.inkMuted,
        'display',
        text.label,
        'left',
        text.labelTracking,
      ),
    );
    cameras.push({ ...camera, key, site: site.id, rect: { x: tile.x, y: tile.y + 36, w: tile.w, h: tile.h - 46 } });
  }

  // Thermal cameras: a tile each, labelled with what its stream is doing and, where the camera is calibrated, the range of the picture;
  // the picture itself is a stream of its own over the tile, as a camera's is.
  // A character of the readings, as wide as one of the console's mono face at their size.
  const READING_SIZE = 15;
  const READING_CHARACTER = READING_SIZE * 0.62;
  for (const { component, rect: tile } of regions.placed) {
    const site = component.kind === 'thermal' ? siteOf(component) : undefined;
    const thermal = site?.thermals.find((candidate) => candidate.key === component.key);
    if (!site || !thermal) {
      continue;
    }
    const key = qualified(site.id, thermal.key);
    if (onBench(thermal)) {
      dots.push({ key: `thermal.${key}.mark`, points: new Float32Array([tile.x + MARK.x, tile.y + MARK.y]), radius: MARK.radius, color: colorOf(site, thermal.key), alpha: 1 });
    }
    panels.push(tile);
    rects.push({
      key: `thermal.${key}.panel`,
      ...tile,
      fill: colors.panel,
      alpha: Math.min(1, panelAlpha + 0.05),
      radius: shape.lane,
      // A picture held at a frame as it was recorded is outlined as the paused timeline is: it is not what the camera sees now.
      stroke: thermal.held ? colors.warn : colors.panelEdge,
      strokeAlpha: thermal.held ? 1 : 0.6,
      strokeWidth: shape.strokeWidth,
    });
    const wide = tile.w >= 300;
    const rect = { x: tile.x, y: tile.y + 36, w: tile.w, h: tile.h - 46 };
    const { picture } = thermal;
    // The readings go in the corner across from the name, where the camera is calibrated: what the colours run between, and the centre's own
    // before it. Each is left out where it would leave the name less than ten characters: the name is what the tile is for.
    // Each is held as wide as it has been over the last minute, padded on the left: it is set from the corner, so a reading
    // that loses a digit does not let the name in and out, nor move the one beside it.
    const held = (part: string, words: string): string => words.padStart(steady.length(`thermal.${key}.${part}`, words));
    const measured = picture && picture.min !== null && picture.max !== null ? held('range', `${picture.min.toFixed(1)} … ${picture.max.toFixed(1)} °C`) : null;
    const spot = measured && picture?.center != null ? held('center', `centre ${picture.center.toFixed(1)} °C`) : null;
    const name = tile.x + (onBench(thermal) ? MARK.name : 16);
    /** The room the name keeps under readings in the corner: a gap before them and between them, and the tile's margin beyond. */
    const roomUnder = (...readings: string[]): number => tile.x + tile.w - 16 - name - (readings.length === 0 ? 0 : 12 + readings.reduce((sum, reading) => sum + reading.length * READING_CHARACTER, 0) + 14 * (readings.length - 1));
    const NAME_ROOM = 10 * NAME_SIZE * NAME_CHARACTER;
    const inTheCorner = (reading: { key: string; text: string }[]): boolean => roomUnder(...reading.map((one) => one.text)) >= NAME_ROOM;
    const readings =
      spot && measured && inTheCorner([{ key: 'center', text: spot }, { key: 'range', text: measured }])
        ? [{ key: 'center', text: spot }, { key: 'range', text: measured }]
        : measured && inTheCorner([{ key: 'range', text: measured }])
          ? [{ key: 'range', text: measured }]
          : [];
    texts.push(
      say(
        `thermal.${key}.label`,
        named(wide && thermal.note ? `${thermal.label}: ${thermal.note}` : thermal.label, roomUnder(...readings.map((reading) => reading.text))),
        name,
        tile.y + 12,
        NAME_SIZE,
        colors.inkMuted,
        'display',
        text.label,
        'left',
        text.labelTracking,
      ),
    );
    // Right-aligned from the corner, the last of them at the edge and each before it: the range at the edge, the centre's reading before it.
    let edge = tile.x + tile.w - 16;
    for (const reading of readings.toReversed()) {
      texts.push(say(`thermal.${key}.${reading.key}`, reading.text, edge, tile.y + 12, READING_SIZE, colors.ink, 'mono', 500, 'right'));
      edge -= reading.text.length * READING_CHARACTER + 14;
    }
    if (picture) {
      // The centre of the picture is the point its centre reading is of: a small cross marks it, dark under light, so that it reads over any colour.
      const fit = Math.min(rect.w / picture.width, rect.h / picture.height);
      const cx = rect.x + (rect.w - picture.width * fit) / 2 + (picture.width * fit) / 2;
      const cy = rect.y + (picture.height * fit) / 2;
      const ARM = 7;
      const cross = [
        [cx, cy - ARM, cx, cy + ARM],
        [cx - ARM, cy, cx + ARM, cy],
      ];
      cross.forEach((arm, index) => lines.push({ key: `thermal.${key}.spot.shadow.${index}`, points: new Float32Array(arm), color: 0x000000, width: 3.5, alpha: 0.55 }));
      cross.forEach((arm, index) => lines.push({ key: `thermal.${key}.spot.${index}`, points: new Float32Array(arm), color: colors.ink, width: 1.25, alpha: 0.95 }));
    }
    thermals.push({ ...thermal, key, site: site.id, rect });
  }

  // Timeline: the whole recording on one line, and the window that is showing.
  for (const [timelineIndex, site] of sites.entries()) {
    const timeline = site.timeline;
    const band = regions.sites[timelineIndex]?.timeline;
    const overview = regions.sites[timelineIndex]?.overview;
    if (!timeline || !band || !overview) {
      continue;
    }
    const timelineKey = `timeline.${site.id}`;
    panels.push(band);
    rects.push({
      key: `${timelineKey}.panel`,
      ...band,
      fill: colors.panel,
      alpha: Math.min(1, panelAlpha + 0.15),
      radius: shape.lane,
      stroke: colors.panelEdge,
      strokeAlpha: 0.6,
      strokeWidth: shape.strokeWidth,
    });
    rects.push({ key: `${timelineKey}.overview.track`, ...overview, fill: colors.inkFaint, alpha: 0.35, radius: shape.small });

    const total = timeline.axis.endMs - timeline.axis.startMs;
    const toX = (timeMs: number): number =>
      total > 0 ? overview.x + clamp((timeMs - timeline.axis.startMs) / total, 0, 1) * overview.w : overview.x;

    // Activity, merged into runs of equal colour and intensity to keep the object count low.
    const runs = (
      y: number,
      h: number,
      pick: (bits: number) => number,
      levelOf: (bucket: number) => number,
      prefix: string,
    ): void => {
      let run: { family: number; level: number; start: number } | null = null;
      const flush = (endBucket: number): void => {
        if (run) {
          const x0 = overview.x + (run.start / timeline.activity.length) * overview.w;
          const x1 = overview.x + (endBucket / timeline.activity.length) * overview.w;
          if (x1 - x0 >= 0.5) {
            rects.push({
              key: `${prefix}.${rects.length}`,
              x: x0,
              y,
              w: x1 - x0,
              h,
              fill: run.family,
              alpha: 0.12 + 0.88 * run.level,
              radius: 2,
            });
          }
        }
        run = null;
      };
      for (let bucket = 0; bucket < timeline.activity.length; bucket += 1) {
        const family = pick(timeline.families[bucket] ?? 0);
        const level = levelOf(bucket);
        if (!run || run.family !== family || run.level !== level) {
          flush(bucket);
          run = { family, level, start: bucket };
        }
      }
      flush(timeline.activity.length);
    };
    const intensityOf = (bucket: number): number => {
      const intensity = timeline.activity[bucket] ?? 0;
      return intensity === 0 ? 0 : Math.ceil((intensity / 255) * 4) / 4;
    };
    runs(
      overview.y,
      overview.h,
      (bits) => input.theme.families.find((entry) => (bits & entry.bit) !== 0)?.color ?? colors.idle,
      intensityOf,
      `${timelineKey}.heat`,
    );

    // Each station run is a tick above the strip.
    timeline.startups.forEach((timeMs, startup) => {
      if (timeMs >= timeline.axis.startMs && timeMs <= timeline.axis.endMs) {
        lines.push(verticalLine(`${timelineKey}.startup.${startup}`, toX(timeMs), overview.y - 8, overview.y + overview.h, colors.warn, 0.9, 2));
      }
    });

    // The window inside the recording.
    const windowX = toX(timeline.window.startMs);
    const windowWidth = Math.max(3, toX(timeline.window.endMs) - windowX);
    rects.push({
      key: `${timelineKey}.window`,
      x: windowX,
      y: overview.y - 4,
      w: windowWidth,
      h: overview.h + 8,
      fill: colors.pulse,
      alpha: 0,
      radius: 8,
      stroke: timeline.follow ? colors.live : colors.warn,
      strokeAlpha: 1,
    });

    // One row per part of the station, labelled above it so the rows keep the
    // same time axis as the strip above: when its queues produced new data.
    // A label above each row's track; the rows take what is left of the band, up to a comfortable pitch.
    const rowsTop = overview.y + overview.h + 34;
    const available = Math.max(0, band.y + band.h - 10 - rowsTop);
    const pitch = Math.min(30, available / input.theme.families.length);
    const rowHeight = Math.max(4, pitch - 17);
    const present = input.theme.families.filter((family) => timeline.families.some((bits) => (bits & family.bit) !== 0));
    present.forEach((family, index) => {
      const y = rowsTop + index * pitch;
      const name = `${timelineKey}.row.${family.label}`;
      texts.push(say(`${name}.label`, family.label, band.x + 24, y, 12, colors.inkMuted, 'display', text.label, 'left', text.labelTracking));
      rects.push({ key: `${name}.track`, x: overview.x, y: y + 14, w: overview.w, h: rowHeight, fill: colors.inkFaint, alpha: 0.25, radius: shape.small });
      runs(
        y + 14,
        rowHeight,
        (bits) => ((bits & family.bit) !== 0 ? family.color : colors.inkFaint),
        (bucket) => ((timeline.families[bucket] ?? 0) & family.bit ? intensityOf(bucket) : 0),
        name,
      );
    });

    // The window itself, stretched across the band, with its ticks.
    const content = { x: band.x + 24, y: overview.y + overview.h + 26, w: band.w - 48, h: 0 };
    const localX = (timeMs: number): number =>
      content.x + clamp((timeMs - timeline.window.startMs) / Math.max(1, timeline.window.endMs - timeline.window.startMs), 0, 1) * content.w;
    // A tick that would fall on the rows' names, at the left, is left out: a name is not written over, nor drawn through.
    const namesRight = band.x + 24 + Math.max(0, ...present.map((family) => family.label.length * 12 * 0.7)) + 10;
    for (const tick of windowTicks(timeline.window, Math.floor(content.w / 130))) {
      const x = localX(tick.timeMs);
      const half = tick.label.length * 15 * 0.33;
      // A label that would run into the rows' names at the left, or past the band at the right, is left out with its line.
      if (x - half < namesRight || x + half > band.x + band.w - 24) {
        continue;
      }
      lines.push(verticalLine(`${timelineKey}.tick.${tick.timeMs}`, x, content.y - 6, band.y + band.h - 22, colors.inkFaint, 0.9));
      texts.push(say(`${timelineKey}.ticklabel.${tick.timeMs}`, tick.label, x, content.y, 15, colors.inkMuted, 'mono', 500, 'center'));
    }
    const startText = formatStamp(timeline.window.startMs);
    // A narrow band says the loading word short, so that it is not written over the start.
    const modeText = timeline.loading ? (band.w < 560 ? 'LOADING…' : 'SAMPLING HISTORY…') : timeline.follow ? '● LIVE' : '❚❚ PAUSED';
    texts.push(say(`${timelineKey}.start`, startText, band.x + 24, band.y + 10, 17, colors.inkMuted, 'mono', 500, 'left'));
    // The header's middle is the window's length, or where the cursor is while paused: the foot of the band is the rows',
    // and a time drawn there was written over the last of them. It is drawn only where it has room between the two.
    const middle = timeline.cursorMs === null ? formatDuration(timeline.window.endMs - timeline.window.startMs) : formatClock(timeline.cursorMs);
    const MIDDLE = 17;
    const middleX = band.x + band.w / 2;
    const startRight = band.x + 24 + startText.length * MIDDLE * 0.6;
    const modeLeft = band.x + band.w - 24 - modeText.length * MIDDLE * 0.6;
    if (middleX - middle.length * MIDDLE * 0.33 >= startRight + 12 && middleX + middle.length * MIDDLE * 0.33 <= modeLeft - 12) {
      texts.push(say(`${timelineKey}.span`, middle, middleX, band.y + 10, MIDDLE, timeline.cursorMs === null ? colors.ink : colors.warn, 'mono', 700, 'center'));
    }
    texts.push(say(`${timelineKey}.mode`, modeText, band.x + band.w - 24, band.y + 10, MIDDLE, timeline.follow ? colors.live : colors.warn, 'mono', 700, 'right'));

    if (timeline.cursorMs !== null) {
      const x = localX(timeline.cursorMs);
      lines.push(verticalLine(`${timelineKey}.cursor`, x, content.y - 10, band.y + band.h - 18, colors.warn, 1, 2));
    }
  }

  // Recordings: the recordings of several sites on one band, a row each, on the console's clock. The page takes the drags on it.
  const recordingsAt = regions.recordings;
  if (recordingsAt) {
    // The sites the band shows: those its options name, or every site.
    const said = regions.placed.find((placed) => placed.component.kind === 'recordings')?.component.options?.sites;
    const listed = Array.isArray(said) ? said.filter((id): id is string => typeof id === 'string') : [];
    const shown = sites.filter((site) => listed.length === 0 || listed.includes(site.id));
    const merged = mergeRecordings(shown.map((site) => ({ id: site.id, label: site.label, timeline: site.timeline, clockOffsetMs: site.clockOffsetMs })));
    const { startMs, endMs } = merged;
    panels.push(recordingsAt);
    rects.push({
      key: 'recordings.panel',
      ...recordingsAt,
      fill: colors.panel,
      alpha: Math.min(1, panelAlpha + 0.15),
      radius: shape.lane,
      stroke: colors.panelEdge,
      strokeAlpha: 0.6,
      strokeWidth: shape.strokeWidth,
    });
    // A title row, a row a site under it, and the ticks along the bottom; the sites' names at the left.
    const TOP = 32;
    const BOTTOM = 28;
    const NAME = RECORDINGS_TRACK.names;
    const track = recordingsTrack(recordingsAt);
    const toX = (timeMs: number): number => track.x + clamp((timeMs - startMs) / Math.max(1, endMs - startMs), 0, 1) * track.w;
    const rowHeight = shown.length === 0 ? 0 : Math.max(16, (recordingsAt.h - TOP - BOTTOM) / shown.length);
    texts.push(say('recordings.title', RECORDINGS_TITLE, recordingsAt.x + 16, recordingsAt.y + 10, 12, colors.inkMuted, 'display', text.label, 'left', text.labelTracking));
    merged.rows.forEach((row, index) => {
      const id = row.site.id;
      const top = recordingsAt.y + TOP + index * rowHeight;
      const barHeight = Math.max(6, rowHeight * 0.5);
      const barY = top + (rowHeight - barHeight) / 2;
      const middle = top + (rowHeight - 15) / 2;
      texts.push(say(`recordings.${id}.label`, named(row.site.label, NAME - 32), recordingsAt.x + 16, middle, 15, colors.inkMuted, 'display', text.label, 'left', text.labelTracking));
      if (row.startMs !== null && row.endMs !== null) {
        const timeline = row.site.timeline!;
        // Where the recording is, faint; and on it what each moment recorded, as runs of one colour and strength.
        rects.push({ key: `recordings.${id}.track`, x: toX(row.startMs), y: barY, w: Math.max(1, toX(row.endMs) - toX(row.startMs)), h: barHeight, fill: colors.inkFaint, alpha: 0.25, radius: 2 });
        const buckets = timeline.activity.length;
        let run: { color: number; level: number; from: number } | null = null;
        const flush = (toBucket: number): void => {
          if (run) {
            const x0 = toX(row.startMs! + (run.from / buckets) * (row.endMs! - row.startMs!));
            const x1 = toX(row.startMs! + (toBucket / buckets) * (row.endMs! - row.startMs!));
            if (x1 - x0 >= 0.5) {
              rects.push({ key: `recordings.${id}.heat.${rects.length}`, x: x0, y: barY, w: x1 - x0, h: barHeight, fill: run.color, alpha: 0.2 + 0.8 * run.level, radius: 2 });
            }
          }
          run = null;
        };
        for (let bucket = 0; bucket < buckets; bucket += 1) {
          const intensity = timeline.activity[bucket] ?? 0;
          const bits = timeline.families[bucket] ?? 0;
          const level = intensity === 0 ? 0 : Math.ceil((intensity / 255) * 4) / 4;
          const color = level === 0 ? colors.idle : (input.theme.families.find((family) => (bits & family.bit) !== 0)?.color ?? colors.live);
          if (!run || run.color !== color || run.level !== level) {
            flush(bucket);
            run = level === 0 ? null : { color, level, from: bucket };
          }
        }
        flush(buckets);
        // The window the site's timeline shows, and where its cursor is.
        if (row.window) {
          rects.push({
            key: `recordings.${id}.window`,
            x: toX(row.window.startMs),
            y: barY - 3,
            w: Math.max(2, toX(row.window.endMs) - toX(row.window.startMs)),
            h: barHeight + 6,
            fill: colors.pulse,
            alpha: 0,
            radius: 4,
            stroke: row.follow ? colors.live : colors.warn,
            strokeAlpha: 1,
          });
        }
        if (row.cursorMs !== null) {
          lines.push(verticalLine(`recordings.${id}.cursor`, toX(row.cursorMs), barY - 6, barY + barHeight + 6, colors.warn, 1, 2));
        }
        // A site whose clock the console has not read stands on its raw time: said, since its row may be a few seconds out.
        if (!row.clockRead) {
          texts.push(say(`recordings.${id}.note`, 'clock not read yet', track.x + 8, middle, 15, colors.inkFaint, 'mono', 500, 'left'));
        }
      } else {
        texts.push(say(`recordings.${id}.note`, row.sampling ? 'sampling…' : 'nothing recorded', track.x + 8, middle, 15, colors.inkFaint, 'mono', 500, 'left'));
      }
    });
    // The ticks are a timeline's own, so that a moment reads the same here as on any site's band.
    // A tick's line is drawn wherever it falls; its label is kept inside the track, and left out where it would be written over the label before.
    let labelledTo = -Infinity;
    for (const tick of windowTicks({ startMs, endMs }, Math.floor(track.w / 130))) {
      const x = toX(tick.timeMs);
      lines.push(verticalLine(`recordings.tick.${tick.timeMs}`, x, recordingsAt.y + TOP - 4, recordingsAt.y + recordingsAt.h - BOTTOM + 4, colors.inkFaint, 0.9));
      const half = tick.label.length * 15 * 0.33;
      let at = x;
      let align: 'left' | 'center' | 'right' = 'center';
      if (at - half < track.x) {
        at = track.x;
        align = 'left';
      }
      if (at + half > track.x + track.w) {
        at = track.x + track.w;
        align = 'right';
      }
      const left = align === 'center' ? at - half : align === 'left' ? at : at - 2 * half;
      const right = align === 'center' ? at + half : align === 'left' ? at + 2 * half : at;
      if (left < labelledTo + 6) {
        continue;
      }
      labelledTo = right;
      texts.push(say(`recordings.ticklabel.${tick.timeMs}`, tick.label, at, recordingsAt.y + recordingsAt.h - BOTTOM + 6, 15, colors.inkMuted, 'mono', 500, align));
    }
  }

  // The bench: one 3D scene for each bench view the tree gives, with every robot of that site on it, at the place each was
  // given, its own camera on the orbit that camera walks. Two views of one site are two scenes of the same robots.
  const benches: SceneBench[] = [];
  // Each site's views as the screen has them, for what a view's frustums come to: the other views are the ones drawn beside it.
  const viewsOn = new Map<string, FrustumView[]>();
  for (const { component } of regions.placed) {
    const site = component.kind === 'bench' ? siteOf(component) : undefined;
    if (site) {
      const view = component.key ?? DEFAULT_VIEW;
      viewsOn.set(site.id, [...(viewsOn.get(site.id) ?? []), { view, camera: cameraNameFor(view, component.options), frustums: component.options?.frustums ?? null }]);
    }
  }
  for (const { component, rect } of regions.placed) {
    if (component.kind !== 'bench') {
      continue;
    }
    const site = siteOf(component);
    if (!site) {
      continue;
    }
    const view = component.key ?? DEFAULT_VIEW;
    const cameraName = cameraNameFor(view, component.options);
    const viewCamera = input.viewCameras?.get(site.id)?.get(cameraName);
    const orbit = orbitOnBench(viewCamera?.orbit ?? parseOrbit(component.options?.orbit), site.id, site.robots.map((robot) => robot.id));
    // A camera that stands at a station camera does so only where that camera is on the bench: placed, and shown.
    const onThisBench: SceneBenchCamera[] = [...site.cameras, ...site.thermals].flatMap((camera) =>
      onBench(camera)
        ? [{ key: qualified(site.id, camera.key), label: camera.label, place: onSite(site.id, camera.place!), color: colorOf(site, camera.key), field: camera.field ?? fieldOf(null) }]
        : [],
    );
    const through = viewCamera?.through === undefined ? null : qualified(site.id, viewCamera.through);
    // What its frustums come to here: the views beside it, and the station cameras this bench draws.
    const { drawn } = frustumsOf(view, {
      id: site.id,
      views: viewsOn.get(site.id) ?? [],
      cameras: [...(input.viewCameras?.get(site.id)?.values() ?? [])],
      stations: [...site.cameras, ...site.thermals].filter(onBench).map((camera) => ({ key: camera.key, label: camera.label, undrawn: null })),
    });
    benches.push({
      id: `${site.id}:${view}`,
      site: site.id,
      view,
      camera: cameraName,
      frustums: component.options?.frustums ?? null,
      draws: drawn.map((one) => ('view' in one ? { view: `${site.id}:${one.view}`, label: one.view, eyeKept: one.eyeKept } : { camera: qualified(site.id, one.station) })),
      rect,
      radius: shape.lane,
      look: { style: input.theme.robot, field: colors.field, floor: input.theme.robot.floor, line: input.theme.robot.floorLine, step: BENCH_GRID_METRES },
      label: { font: fonts.display, size: 15, color: colors.inkMuted, weight: text.label, tracking: text.labelTracking },
      orbit,
      through: through !== null && onThisBench.some((camera) => camera.key === through) ? through : null,
      robots: site.robots.map((robot) => ({
        id: qualified(site.id, robot.id),
        label: robot.label,
        failed: robot.failed,
        note: robot.note,
        pose: robot.pose,
        ...(robot.body ? { body: robot.body } : {}),
        ...(robot.live ? { live: true } : {}),
        place: onSite(site.id, robot.place ?? placeOf({})),
        materials: materialsOf(robot.materials ?? {}, themeColour),
      })),
      // A camera nothing places is nowhere on the bench: it is shown live, and that is all. A thermal camera is one of them, where it is placed.
      cameras: onThisBench,
      ring: { radius: 9, width: 1, alpha: 0.7 },
    });
  }

  // Components defined on the way: each a panel with its title, and its parts in it. They come in the tree's order, each in the site the tree puts it in.
  for (const { component, rect } of regions.placed) {
    const site = siteOf(component);
    const drawn = site?.components?.find((candidate) => candidate.kind === component.kind && candidate.key === component.key);
    if (!site || !drawn) {
      continue;
    }
    drawComponent(drawn, rect, input.theme, { rects, texts }, site.id);
    panels.push(rect);
  }

  // A direction with no grid has none.
  const field: SceneGrid | null =
    grid.style === 'lines' || grid.style === 'dots'
      ? { style: grid.style, step: grid.step, dot: grid.dot, origin: PAD, color: colors.grid, alpha: grid.alpha, covered: panels }
      : null;

  return {
    grid: field,
    rects,
    robots,
    benches,
    cameras,
    thermals,
    traces: { count: TRACE_SAMPLES, values: input.traces, lanes: traces },
    lines,
    dots,
    texts,
    rings,
    regions,
    tree,
  };
}
