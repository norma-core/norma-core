/**
 * What a bench view draws by way of frustums, worked out in one place: the
 * scene draws exactly this, and every receipt, read and problem says it.
 *
 * A frustum is what a view or a station camera takes in, drawn in another
 * view. A view is asked for them by name, or for `"all"`: the site's other
 * views. A view is named by its own name or by the camera it looks through,
 * which names every other view that looks through it. A station camera is
 * named by its label or its key, and only ever by name: what it takes in is
 * assumed, and that is said of each one drawn. A view's own frustum is never
 * drawn: it is the whole of what the view shows.
 *
 * What is asked for and draws nothing is kept beside what is drawn, with
 * why: a tree may say a frustum before there is anything to draw it of, and
 * what it comes to changes as views and cameras come and go.
 *
 * Nothing here reads the console: each caller gives what it holds.
 */

import { componentsOf, type LayoutNode } from './tree.ts';
import { cameraNameFor, DEFAULT_VIEW } from './views.ts';

/** A bench view of a site, as far as its frustums need it. */
export interface FrustumView {
  view: string;
  /** The named camera it looks through. */
  camera: string;
  /** What it is asked to draw, as the tree says it: `"all"`, a list of names, or nothing. */
  frustums: unknown;
}

/** A station camera of a site, as far as a frustum of it needs. */
export interface FrustumStation {
  key: string;
  label: string;
  /** Why the bench does not draw it, in words; null where it does. A frustum is drawn from where its camera is drawn. */
  undrawn: string | null;
}

/** One site as its views' frustums are worked out from it. */
export interface FrustumSite {
  id: string;
  /** Its bench views, in the tree's order. */
  views: readonly FrustumView[];
  /** Its view cameras, each with the station camera it stands at where it stands at one. */
  cameras: readonly { name: string; through?: string }[];
  stations: readonly FrustumStation[];
}

/**
 * A frustum a view draws: another view's, or a station camera's by its key.
 * `eyeKept` says whether the view keeps that other view's eye in frame, to
 * show where its camera stands: it does, unless the other draws a view's
 * frustum itself. Two views cannot each stand back far enough to show where
 * the other stands, so the eye of a view that keeps eyes is kept by none.
 */
export type FrustumDrawn = { view: string; camera: string; eyeKept: boolean } | { station: string; label: string };

/**
 * Why something asked for draws nothing: `form` is not a way to ask at all,
 * `unknown` names nothing the site has, `ambiguous` a label two station
 * cameras share, and `off bench` a station camera the bench does not draw.
 * The rest name something that is there and has no frustum to draw now: the
 * view itself (`own`), a camera only it looks through or that no view does
 * (`unused`), the station camera it looks through (`through`), and `"all"`
 * on a site with no other view (`alone`).
 */
export type UndrawnKind = 'form' | 'unknown' | 'ambiguous' | 'off bench' | 'own' | 'unused' | 'through' | 'alone';

/** Something a view is asked to draw the frustum of that draws nothing, as it was asked for, with why. */
export interface FrustumUndrawn {
  asked: string;
  kind: UndrawnKind;
  why: string;
}

/** What a view's frustums come to: what it draws, and what it was asked for that draws nothing. */
export interface Frustums {
  drawn: FrustumDrawn[];
  undrawn: FrustumUndrawn[];
}

/** Why a view never draws its own frustum. */
const OWN = 'a view never draws its own frustum, which is the whole of what it shows';

/** The ways a view is asked for frustums. */
export const FRUSTUM_FORM = '"frustums" is "all", a list of view or camera names, or null';

/** The station cameras a name is of: by key, failing that by label exactly, failing that without regard to case. */
function stationsCalled(name: string, stations: readonly FrustumStation[]): FrustumStation[] {
  const byKey = stations.filter((station) => station.key === name);
  if (byKey.length > 0) {
    return byKey;
  }
  const exactly = stations.filter((station) => station.label === name);
  if (exactly.length > 0) {
    return exactly;
  }
  const folded = name.toLowerCase();
  return stations.filter((station) => station.label.toLowerCase() === folded);
}

/** Whether a view is asked for any frustum at all. */
export const asksFrustums = (frustums: unknown): boolean => frustums !== null && frustums !== undefined;

/**
 * What the frustums a view is asked for come to on its site, as the site
 * stands: nothing where it asks for none, or where the site has no such view.
 */
export function frustumsOf(view: string, site: FrustumSite): Frustums {
  const made = resolved(view, site);
  // An eye is kept in frame unless its own view draws a view's frustum, and so keeps eyes itself.
  const keeps = (other: string): boolean => resolved(other, site).drawn.some((one) => 'view' in one);
  return { drawn: made.drawn.map((one) => ('view' in one ? { ...one, eyeKept: !keeps(one.view) } : one)), undrawn: made.undrawn };
}

/** What a view's frustums come to, before whose eyes are kept in frame is said: that is of what the other views come to. */
function resolved(view: string, site: FrustumSite): Frustums {
  const own = site.views.find((entry) => entry.view === view);
  if (!own || !asksFrustums(own.frustums)) {
    return { drawn: [], undrawn: [] };
  }
  const others = site.views.filter((entry) => entry.view !== view);
  if (own.frustums === 'all') {
    return others.length > 0
      ? { drawn: others.map((entry) => ({ view: entry.view, camera: entry.camera, eyeKept: true })), undrawn: [] }
      : { drawn: [], undrawn: [{ asked: 'all', kind: 'alone', why: `"all" is the site's other views, and site ${site.id} has no view but ${view}: ${OWN}` }] };
  }
  if (!Array.isArray(own.frustums)) {
    return { drawn: [], undrawn: [{ asked: JSON.stringify(own.frustums), kind: 'form', why: FRUSTUM_FORM }] };
  }
  const through = site.cameras.find((camera) => camera.name === own.camera)?.through ?? null;
  const views = new Set<string>();
  const stations = new Map<string, string>();
  const undrawn: FrustumUndrawn[] = [];
  for (const entry of own.frustums as unknown[]) {
    if (typeof entry !== 'string' || entry.trim() === '') {
      undrawn.push({ asked: JSON.stringify(entry), kind: 'form', why: 'a frustum is asked for by the name of a view, a view camera or a station camera' });
      continue;
    }
    const name = entry.trim();
    // A view by its own name, and every view that looks through a camera of that name.
    const named = others.filter((other) => other.view === name || other.camera === name);
    if (named.length > 0) {
      named.forEach((other) => views.add(other.view));
      continue;
    }
    if (name === view) {
      undrawn.push({ asked: name, kind: 'own', why: `${name} is the view itself: ${OWN}` });
      continue;
    }
    if (name === own.camera) {
      undrawn.push({ asked: name, kind: 'unused', why: `no other view looks through camera ${name}: ${view} does, and ${OWN}` });
      continue;
    }
    if (site.cameras.some((camera) => camera.name === name)) {
      undrawn.push({ asked: name, kind: 'unused', why: `no view looks through camera ${name}: a view camera's frustum is that of a view that looks through it` });
      continue;
    }
    const found = stationsCalled(name, site.stations);
    if (found.length > 1) {
      undrawn.push({
        asked: name,
        kind: 'ambiguous',
        why: `more than one station camera on site ${site.id} is called ${JSON.stringify(name)}; name it by its key: ${found.map((station) => `${station.key} (${station.label})`).join(', ')}`,
      });
      continue;
    }
    const station = found[0];
    if (!station) {
      const there =
        `a frustum is of one of the site's views (${site.views.map((other) => other.view).join(', ') || 'none'}), ` +
        `of a camera they may look through (${site.cameras.map((camera) => camera.name).join(', ') || 'none'}), or of a station camera on the bench`;
      undrawn.push({ asked: name, kind: 'unknown', why: `site ${site.id} has no view or view camera ${JSON.stringify(name)}; ${there}` });
    } else if (station.undrawn !== null) {
      undrawn.push({ asked: name, kind: 'off bench', why: `the bench draws no frustum of station camera ${JSON.stringify(name)}: ${station.undrawn}` });
    } else if (station.key === through) {
      undrawn.push({ asked: name, kind: 'through', why: `${view} looks through station camera ${station.label}: ${OWN}` });
    } else {
      stations.set(station.key, station.label);
    }
  }
  return {
    // The views in the tree's order, each once, however often it was named.
    drawn: [
      ...others.filter((other) => views.has(other.view)).map((other) => ({ view: other.view, camera: other.camera, eyeKept: true })),
      ...[...stations].map(([station, label]) => ({ station, label })),
    ],
    undrawn,
  };
}

/** The bench views a tree gives a site, in its order: each with its camera and the frustums it asks for. */
export function benchViewsOf(tree: LayoutNode, site: string, first: string | undefined): FrustumView[] {
  return componentsOf(tree)
    .filter((component) => component.kind === 'bench' && (component.site ?? first) === site)
    .map((component) => {
      const view = component.key ?? DEFAULT_VIEW;
      return { view, camera: cameraNameFor(view, component.options), frustums: component.options?.frustums ?? null };
    });
}

/**
 * The words for what a view draws, as a sentence may end with them: its views
 * with their cameras, then its station cameras; and after them the views
 * whose eye it does not keep in frame, with why.
 */
export function drawnSaid(drawn: readonly FrustumDrawn[]): string {
  const and = (names: readonly string[]): string => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
  const views = drawn.flatMap((one) => ('view' in one ? [`${one.view} (through camera ${one.camera})`] : []));
  const stations = drawn.flatMap((one) => ('station' in one ? [one.label] : []));
  const unkept = drawn.flatMap((one) => ('view' in one && !one.eyeKept ? [one.view] : []));
  const said = [
    ...(views.length === 0 ? [] : [`view${views.length === 1 ? '' : 's'} ${and(views)}`]),
    ...(stations.length === 0 ? [] : [`station camera${stations.length === 1 ? '' : 's'} ${and(stations)}`]),
  ].join(', and of ');
  return unkept.length === 0 ? said : `${said}, without keeping the eye of ${and(unkept)} in frame: ${unkept.length === 1 ? 'it draws' : 'they draw'} frustums ${unkept.length === 1 ? 'itself' : 'themselves'}`;
}
