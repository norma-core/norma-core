/**
 * The panels of the screen as a call names one: every component the tree
 * places, with what it is called, where the screen has it, and whether the
 * scene draws anything in it; and the one function that finds a panel from
 * what a call said.
 *
 * A panel is called three ways. As a change's receipt and the line drawing
 * name it: its kind, and its key where it has one (`bench`, `bench close`,
 * `camera camera:top`). By the title it shows on the screen. By its kind
 * alone, where its site has one panel of that kind. A title is whatever the
 * scene writes at the head of the panel, taken from what the scene itself is
 * built from (`SiteInput`): a robot's, a camera's and a thermal camera's
 * label, a kind made on the way's own title, and the recordings band's. A
 * bench view, the traces, a timeline and a status block show none, and are
 * called by their kind.
 *
 * Nothing here reads the console: each function takes the tree, the
 * rectangles and the sites' sight as its caller holds them.
 */
import { RECORDINGS_TITLE, laneCapacityIn, laneHeightFor, placeTree, type Rect, type SiteInput } from '../hud/scene.ts';
import { kindOf, noSite } from '../layout/kinds.ts';
import { componentsOf, panelName, type ComponentRef, type LayoutNode, type Placed } from '../layout/tree.ts';

/** A panel of the screen: a component the tree places in a site the console shows. */
export interface Panel {
  /** The site it is in: the one its component names, or the first. */
  site: string;
  kind: string;
  key?: string;
  /** What it is called wherever a panel is named in words: its kind, and its key where it has one (`panelName`). */
  name: string;
  /** The title it shows on the screen; absent where it shows none, or no scene has been built to say. */
  title?: string;
  /** Where the screen has it, in the window's own pixels, as the scene last built gave it; null where no scene has given it a rectangle yet. */
  rect: Rect | null;
  /** Why the scene draws nothing in it, where it draws nothing; null where it draws, and where no scene has been built to say. */
  empty: string | null;
  /**
   * What it holds and does not show, where the screen's arrangement comes to
   * rest: smaller than the least its kind shows anything in, or a `signals`
   * panel with more lanes than it draws. Absent where it shows all it holds,
   * and where the console has not been given a size to judge it at.
   */
  short?: string;
}

/** What the panels are judged at: the window's size, and each site's lanes by the names they show, in their order. */
export interface Room {
  width: number;
  height: number;
  lanes(site: string): readonly string[];
}

/**
 * What a panel at a rectangle holds and does not show: its kind's least
 * size, which is what the layout gives it along the way its split divides
 * but not across, and which a split too small for its children's least
 * shares out evenly below; and for the traces, the lanes it does not draw,
 * which are the last of them, and the height that would draw them all at
 * its width. Undefined where it shows all it holds.
 */
function shortIn(kind: string, rect: Rect, lanes: readonly string[]): string | undefined {
  const said: string[] = [];
  const least = kindOf(kind)?.min;
  // Half a pixel is the layout's rounding, not a panel too small.
  if (least && (rect.w + 0.5 < least.w || rect.h + 0.5 < least.h)) {
    said.push(`it is ${Math.round(rect.w)} × ${Math.round(rect.h)} px, under the ${least.w} × ${least.h} a ${kind} panel needs`);
  }
  if (kind === 'signals' && lanes.length > 0) {
    const drawn = laneCapacityIn(rect.w, rect.h, lanes.length);
    if (drawn < lanes.length) {
      const hidden = lanes.slice(drawn).map((lane) => JSON.stringify(lane));
      said.push(
        `it draws ${drawn} of its ${lanes.length} lanes, so ${hidden.join(', ')} ${hidden.length === 1 ? 'is' : 'are'} not shown; all ${lanes.length} need ${laneHeightFor(rect.w, lanes.length)} px of height at its width, and it has ${Math.round(rect.h)}`,
      );
    }
  }
  return said.length === 0 ? undefined : said.join('; ');
}

/** The panel a call named, or why what it said names none. */
export type PanelFound = { panel: Panel } | { problem: string };

/** What a call is told a panel may be called, where what it said is no name at all. */
const PANEL_FORM =
  'a panel is called as a receipt and the line drawing name it, by its kind and its key ("bench", "camera camera:top"); or by the title it shows on the screen; or by its kind alone, where its site has one of that kind';

/**
 * What a panel shows at its head, and why it shows nothing where the scene
 * draws nothing in it: read off what the scene is built from, kind by kind,
 * as `buildScene` reads it. A robot's tile, a camera's and a thermal camera's
 * are drawn only where the site shows the thing their key names; a timeline
 * where the site has a recording; the traces where a signal is a lane; a
 * kind made on the way where the site has it to draw.
 */
function shownIn(found: ComponentRef, site: SiteInput): { title?: string; empty: string | null } {
  // A tile of one thing is headed by that thing's label, and is drawn only where the site shows the thing.
  const headedBy = (thing: { label: string } | undefined, what: string): { title?: string; empty: string | null } =>
    thing ? { title: thing.label, empty: null } : { empty: `the site shows no ${what} ${found.key ?? 'of that key'}` };
  switch (found.kind) {
    case 'robot':
      return headedBy(site.robots.find((robot) => robot.id === found.key), 'robot');
    case 'camera':
      return headedBy(site.cameras.find((camera) => camera.key === found.key), 'camera');
    case 'thermal':
      return headedBy(site.thermals.find((thermal) => thermal.key === found.key), 'thermal camera');
    case 'recordings':
      return { title: RECORDINGS_TITLE, empty: null };
    case 'timeline':
      return { empty: site.timeline ? null : 'the site has no recording to show yet' };
    case 'signals':
      return { empty: site.lanes.length > 0 ? null : 'no signal is shown as a lane' };
    case 'bench':
    case 'status':
      return { empty: null };
    default: {
      const drawn = site.components?.find((component) => component.kind === found.kind && component.key === found.key);
      return drawn ? { title: drawn.title, empty: null } : { empty: `the site has no ${panelName(found)} to draw` };
    }
  }
}

/**
 * The panels of the screen, in the tree's order: every component the tree
 * places in a site the console shows, the first where it names one twice.
 * `placed` is what the scene last built gave each component (`Regions.placed`)
 * and `shown` what each site showed in it; where there is no scene yet both
 * are empty, and a panel has no rectangle, no title and nothing said of what
 * it draws. `sites` are the console's sites by id, in its order: the first is
 * the site of a component that names none. With `room`, each panel that
 * draws is judged where the arrangement comes to rest in a window of that
 * size, which the screen may still be on its way to, and says what it holds
 * and does not show (`short`).
 */
export function panelsOf(tree: LayoutNode, placed: readonly Placed[], shown: readonly SiteInput[], sites: readonly string[], room?: Room): Panel[] {
  const first = sites[0];
  const settled = room && room.width > 0 && room.height > 0 ? placeTree(room.width, room.height, tree) : [];
  const siteOf = (found: ComponentRef): string | undefined => found.site ?? first;
  const same = (a: ComponentRef, b: ComponentRef): boolean => a.kind === b.kind && a.key === b.key && siteOf(a) === siteOf(b);
  const panels: Panel[] = [];
  for (const found of componentsOf(tree)) {
    const site = siteOf(found);
    if (site === undefined || !sites.includes(site) || panels.some((panel) => panel.site === site && panel.kind === found.kind && panel.key === found.key)) {
      continue;
    }
    const sight = shown.find((one) => one.id === site);
    const shows = sight ? shownIn(found, sight) : { empty: null };
    const resting = shows.empty === null && room ? settled.find((one) => same(one.component, found))?.rect : undefined;
    const short = resting ? shortIn(found.kind, resting, room!.lanes(site)) : undefined;
    panels.push({
      site,
      kind: found.kind,
      ...(found.key === undefined ? {} : { key: found.key }),
      name: panelName(found),
      rect: placed.find((one) => same(one.component, found))?.rect ?? null,
      ...shows,
      ...(short === undefined ? {} : { short }),
    });
  }
  return panels;
}

/** A panel in a sentence: what it is called, and the title it shows beside it where that says more. */
export const panelSaid = (panel: Pick<Panel, 'name' | 'title'>): string => (panel.title === undefined || panel.title === panel.name ? panel.name : `${panel.name} (${panel.title})`);

/** Panels in a list of them, each as it is said in a sentence. */
const listed = (panels: readonly Panel[]): string => panels.map(panelSaid).join(', ');

/** The panels a title names: those titled exactly that, or where none is, those titled that without regard to case. */
function titled(title: string, panels: readonly Panel[]): Panel[] {
  const exactly = panels.filter((panel) => panel.title === title);
  if (exactly.length > 0) {
    return exactly;
  }
  const folded = title.toLowerCase();
  return panels.filter((panel) => panel.title?.toLowerCase() === folded);
}

/**
 * Which of several panels of one site a title they share means. None: the
 * call is refused, and each is listed by its kind and key, which tells them
 * apart. Whether a shared title should resolve some other way (the first in
 * the tree's order, the largest on the screen, a robot's own tile before a
 * panel of its readings) is to be settled in a trial. This is where it
 * would: it is asked wherever a title fits more than one panel, with those
 * it fits in the tree's order.
 */
export function meantBySharedTitle(_sharing: readonly Panel[]): Panel | null {
  return null;
}

/**
 * The panel a call names, among the panels of one site: the site it named,
 * or the first where it named none, as every call about one site has it.
 * What was said is tried as the panel's kind and key, then as the title it
 * shows (exactly, and failing that without regard to case), then as its kind
 * alone. What fits two panels is refused with each listed by its kind and
 * key; what fits none, with what the site's panels are called.
 */
export function panelCalled(said: unknown, site: string | undefined, panels: readonly Panel[], sites: readonly string[]): PanelFound {
  const name = typeof said === 'string' && said.trim() !== '' ? said.trim() : null;
  if (name === null) {
    return { problem: `${JSON.stringify(said)} is no panel: ${PANEL_FORM}` };
  }
  const at = site ?? sites[0];
  if (at === undefined) {
    return { problem: 'the console shows no site, and so no panel' };
  }
  if (!sites.includes(at)) {
    return { problem: noSite(at, sites) };
  }
  const here = panels.filter((panel) => panel.site === at);
  const byName = here.find((panel) => panel.name === name);
  if (byName) {
    return { panel: byName };
  }
  const byTitle = titled(name, here);
  if (byTitle.length === 1) {
    return { panel: byTitle[0]! };
  }
  if (byTitle.length > 1) {
    const meant = meantBySharedTitle(byTitle);
    return meant ? { panel: meant } : { problem: `more than one panel on site ${at} is called ${JSON.stringify(name)}; name it by its kind and key: ${byTitle.map((panel) => panel.name).join(', ')}` };
  }
  const byKind = here.filter((panel) => panel.kind === name);
  if (byKind.length === 1) {
    return { panel: byKind[0]! };
  }
  if (byKind.length > 1) {
    return { problem: `site ${at} has ${byKind.length} panels of kind ${JSON.stringify(name)}; name one by its kind and key: ${byKind.map((panel) => panel.name).join(', ')}` };
  }
  // Named in no site and found in another: said, since the fix is to name the site.
  const elsewhere = site === undefined ? [...new Set(panels.filter((panel) => panel.site !== at && (panel.name === name || panel.kind === name || titled(name, [panel]).length > 0)).map((panel) => panel.site))] : [];
  const there = elsewhere.length === 0 ? '' : `; ${elsewhere.length === 1 ? `site ${elsewhere[0]} has` : `sites ${elsewhere.join(', ')} have`} one called that: name the site, as "site"`;
  return { problem: `there is no panel ${JSON.stringify(name)} on site ${at}; its panels are ${listed(here) || 'none'}${there}` };
}
