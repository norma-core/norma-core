import { column, component, inSite, row, type LayoutNode, type Share } from './tree.ts';

/**
 * The tree a console gets before anyone says otherwise: made from what is
 * connected, by a few rules.
 *
 * - **A picture is given room to be as wide as its height allows.** A camera
 *   or a thermal camera keeps its proportions, and whatever of its tile it
 *   does not fill is empty panel. So the pictures beside the bench have that
 *   column to themselves, and where there is no bench they stand side by
 *   side, their row as tall as they are at the site's width
 *   (`picturesShare`): stacked in a wide column, each was a small picture
 *   between two empty margins.
 * - **The traces lie under the main area, across its width**, where their
 *   lanes take as many columns as fit (`laneColumnsIn`): in the column beside
 *   the bench they were a few lanes with their names cut short.
 * - **The timeline lies along the bottom**, at a height that keeps its rows.
 * - **A station with no robots has no bench to show**, so its pictures and
 *   its traces take the main area.
 *
 * Where the console shows several sites, each is a column of its own, side by
 * side: its main area over its own timeline, every component saying its site.
 * A site with a bench is given twice the width of one without, since the
 * bench is a picture of a whole room and wants it. A tree for one site says
 * nothing of sites, as it always did.
 */

/** What a site has that a tree can place. */
export interface Devices {
  /** The keys of its cameras that record light, in the bench's order. */
  cameras: readonly string[];
  /** The keys of its thermal cameras, in the bench's order; none where not said. */
  thermals?: readonly string[];
  /** The keys of its robots. */
  robots: readonly string[];
}

/** A site's devices with the site's id: what a tree for several sites names each component by. */
export interface SiteDevices extends Devices {
  id: string;
}

/** The timeline keeps at least this height, in pixels. */
export const TIMELINE_HEIGHT = 230;
/** The bench's share against the pictures' column beside it. */
export const BENCH_WEIGHT = 3;
const BESIDE_WEIGHT = 1;
/** The bench and its pictures against the traces under them. */
const ABOVE_TRACES_WEIGHT = 3;
/** A site with a bench against one without, side by side. */
const SITE_WITH_BENCH_WEIGHT = 2;
/** The least the traces under the bench or the pictures are given: two rows of lanes (`LANE_MIN_HEIGHT` and `GAP` in `hud/scene.ts`). Given less, they were one row of narrow lanes, every name cut. */
const TRACES_LEAST = 2 * 64 + 14;
/**
 * How much wider than high a site's main area is where the site has the
 * window to itself. A tree knows no window, so the pictures' share is worked
 * out for one of the usual shape: 1361 × 1051 gives 1.8, 1100 × 800 2.3.
 */
const MAIN_AREA_ASPECT = 1.8;
/** How much wider than high a picture is: 4:3, as the stations' USB cameras and thermal cameras send. */
const PICTURE_ASPECT = 4 / 3;
/** A picture's name over it and the margin under it, as a share of a main area's height. */
const PICTURE_TITLE = 0.06;

/**
 * The share of a main area's height that a row of `count` pictures takes
 * over the traces, where the site is `width` of the window wide: as tall as
 * the pictures are at that width, and from a quarter to three quarters. With
 * one share for every site, pictures alone in a wide window were small ones
 * in a short row, and in a narrow column small ones in tall tiles.
 */
export function picturesShare(count: number, width: number): number {
  const tall = (width * MAIN_AREA_ASPECT) / Math.max(1, count) / PICTURE_ASPECT + PICTURE_TITLE;
  return Math.round(Math.min(0.75, Math.max(0.25, tall)) * 100) / 100;
}

/** A node with a share set on it. */
function sharing(node: LayoutNode, share: Share): LayoutNode {
  return { ...node, ...share };
}

/** One node as it is, or several in a split of the way given. */
const together = (nodes: LayoutNode[], split: typeof row): LayoutNode => (nodes.length === 1 ? nodes[0]! : split(nodes));

/** A site's timeline: the whole recording, keeping its height against whatever the main area weighs. */
const timeline = (): LayoutNode => component('timeline', undefined, { min: TIMELINE_HEIGHT, weight: 0.15 });

/**
 * What one site shows above its timeline: the bench with its pictures beside
 * it and the traces under both; the pictures over the traces; or the traces
 * alone. `width` is the share of the window the site is given across.
 */
export function mainArea(devices: Devices, width = 1): LayoutNode {
  const thermals = devices.thermals ?? [];
  const pictures: LayoutNode[] = [...devices.cameras.map((key) => component('camera', key)), ...thermals.map((key) => component('thermal', key))];
  const under = (share: Share): LayoutNode => component('signals', undefined, { ...share, min: TRACES_LEAST });

  if (devices.robots.length > 0) {
    const bench = component('bench', undefined, { weight: BENCH_WEIGHT });
    const above = pictures.length === 0 ? bench : row([bench, sharing(together(pictures, column), { weight: BESIDE_WEIGHT })]);
    return column([sharing(above, { weight: ABOVE_TRACES_WEIGHT }), under({})]);
  }
  if (pictures.length > 0) {
    const share = picturesShare(pictures.length, width);
    return column([sharing(together(pictures, row), { weight: share }), under({ weight: Math.round((1 - share) * 100) / 100 })]);
  }
  return component('signals');
}

/**
 * The tree for the sites given, in the console's order: one site's devices
 * on their own, or several. One site is the tree as it always was, nothing
 * said of sites; several are a row of columns, each its main area over its
 * own timeline, a site with a bench twice as wide as one without.
 */
export function defaultTree(sites: Devices | readonly SiteDevices[]): LayoutNode {
  const all: readonly Devices[] = Array.isArray(sites) ? sites : [sites];
  if (all.length <= 1) {
    return column([mainArea(all[0] ?? { cameras: [], robots: [] }), timeline()]);
  }
  const weights = all.map((site) => (site.robots.length > 0 ? SITE_WITH_BENCH_WEIGHT : 1));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return row(
    (all as readonly SiteDevices[]).map((site, index) => {
      const own = inSite(column([mainArea(site, weights[index]! / total), timeline()]), site.id);
      return weights[index] === 1 ? own : sharing(own, { weight: weights[index]! });
    }),
  );
}
