import { column, component, inSite, row, type LayoutNode, type Share } from './tree.ts';

/**
 * The tree a console gets before anyone says otherwise: made from what is
 * connected. The bench takes the main area; where there are cameras, they
 * and the signal traces take a column beside it; the timeline lies along the
 * bottom. A station with no robots has no bench to show, so the cameras and
 * the traces take the main area.
 *
 * Where the console shows several sites, each is a column of its own, side by
 * side with equal weight: its main area over its own timeline, every component
 * saying its site. A tree for one site says nothing of sites, as it always did.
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
/** The bench's share against the column beside it. */
export const BENCH_WEIGHT = 3;
const BESIDE_WEIGHT = 1;
/** The traces below the cameras share the column with them. */
const SIGNALS_WEIGHT = 1.5;

/** A node with a share set on it. */
function sharing(node: LayoutNode, share: Share): LayoutNode {
  return { ...node, ...share };
}

/** A site's timeline: the whole recording, keeping its height against whatever the main area weighs. */
const timeline = (): LayoutNode => component('timeline', undefined, { min: TIMELINE_HEIGHT, weight: 0.15 });

/** What one site shows above its timeline: the bench with a column beside it, the column alone, or the traces alone. */
export function mainArea(devices: Devices): LayoutNode {
  const thermals = devices.thermals ?? [];
  const side: LayoutNode[] = [...devices.cameras.map((key) => component('camera', key)), ...thermals.map((key) => component('thermal', key))];
  if (devices.robots.length > 0 || devices.cameras.length > 0 || thermals.length > 0) {
    side.push(component('signals', undefined, { weight: SIGNALS_WEIGHT }));
  }
  const beside: LayoutNode | null = side.length === 0 ? null : side.length === 1 ? side[0]! : column(side);

  if (devices.robots.length > 0) {
    const bench = component('bench', undefined, { weight: BENCH_WEIGHT });
    return beside ? row([bench, sharing(beside, { weight: BESIDE_WEIGHT })]) : bench;
  }
  return beside ?? component('signals');
}

/**
 * The tree for the sites given, in the console's order: one site's devices
 * on their own, or several. One site is the tree as it always was, nothing
 * said of sites; several are a row of columns, each its main area over its
 * own timeline.
 */
export function defaultTree(sites: Devices | readonly SiteDevices[]): LayoutNode {
  const all: readonly Devices[] = Array.isArray(sites) ? sites : [sites];
  if (all.length <= 1) {
    return column([mainArea(all[0] ?? { cameras: [], robots: [] }), timeline()]);
  }
  return row((all as readonly SiteDevices[]).map((site) => inSite(column([mainArea(site), timeline()]), site.id)));
}
