/**
 * What a site's views draw by way of frustums, as a call is told it. What
 * they come to is worked out in one place (`layout/frustums.ts`), from the
 * site as it stands; here it is read off a site as a call sees one, and said:
 * in a change's receipt, whichever call made the change, and in a read.
 *
 * A receipt says it because a frustum may be asked for by any call that
 * writes a tree, and may come or go by a call that names no frustum at all:
 * a second view placed, a station camera put on the bench or hidden, a
 * camera stood at a station camera. An agent once asked a site's only view
 * for every frustum, was told the option was set, and saw nothing drawn.
 */

import { fieldSaid } from '../bench/field.ts';
import type { Changed } from '../console/changes.ts';
import { asksFrustums, drawnSaid, frustumsOf, type FrustumSite, type Frustums } from '../layout/frustums.ts';
import type { CameraForAgent } from './bench.ts';
import type { SiteWorld, World } from './methods.ts';

/**
 * Why the bench does not draw a station camera, where it does not: placed
 * nowhere, hidden, or of a stream no component shows. A frustum is drawn
 * from where it is drawn, and a view stands where it is, so neither can be
 * of one the bench does not draw.
 */
export function undrawn(camera: Pick<CameraForAgent, 'place' | 'hidden' | 'stream'>): string | null {
  if (!camera.place) {
    return 'it is placed nowhere, so the bench does not draw it (bench.place places it)';
  }
  if (camera.hidden) {
    return 'it is hidden, so the bench does not draw it (bench.set with "hidden": false shows it)';
  }
  if (camera.stream === null) {
    return 'its stream is of a kind no component shows, so the bench does not draw it';
  }
  return null;
}

/** A site as its views' frustums are worked out from it, as it stands. */
export function frustumSite(at: SiteWorld): FrustumSite {
  const views = at.views();
  return {
    id: at.id,
    views: views.views(),
    cameras: views.cameras(),
    stations: at.bench().describe().cameras.map((camera) => ({ key: camera.key, label: camera.label, undrawn: undrawn(camera) })),
  };
}

/** One view's frustums as they stand: what it is asked for, and what that comes to. */
export interface ViewFrustums {
  site: string;
  view: string;
  asked: unknown;
  made: Frustums;
}

/** What each view that asks for frustums draws, across the console, by its site and its name. A site none of whose views asks is not read. */
export function frustumsNow(world: World): Map<string, ViewFrustums> {
  const now = new Map<string, ViewFrustums>();
  for (const at of world.sites()) {
    const asking = at.views().views().filter((view) => asksFrustums(view.frustums));
    if (asking.length === 0) {
      continue;
    }
    const site = frustumSite(at);
    for (const view of asking) {
      now.set(`${at.id}\n${view.view}`, { site: at.id, view: view.view, asked: view.frustums, made: frustumsOf(view.view, site) });
    }
  }
  return now;
}

/**
 * What a view draws, as a change says it: the views whose frustums it draws
 * in one sentence, each station camera's in one of its own, with what the
 * camera takes in and what was assumed of it, and each thing asked for that
 * draws nothing, with why.
 */
function linesOf(now: ViewFrustums, at: SiteWorld): Changed[] {
  const about = { site: now.site, view: now.view };
  const views = now.made.drawn.filter((one) => 'view' in one);
  return [
    ...(views.length === 0 ? [] : [{ ...about, said: `draws the frustum${views.length === 1 ? '' : 's'} of ${drawnSaid(views)}` }]),
    ...now.made.drawn.flatMap((one) => ('station' in one ? [{ ...about, said: `draws station camera ${one.label}'s frustum ${fieldSaid(at.views().fieldOf(one.station))}` }] : [])),
    ...now.made.undrawn.map((one) => ({ ...about, said: `draws no frustum for ${JSON.stringify(one.asked)}: ${one.why}` })),
  ];
}

/**
 * What a change did to the frustums the views draw: for each view whose
 * frustums, as asked or as drawn, are not as they were before it, what it
 * draws now. A view that asks for none any more is said by the tree's own
 * change, and has nothing to add.
 */
export function frustumChanges(before: ReadonlyMap<string, ViewFrustums>, world: World): Changed[] {
  const said: Changed[] = [];
  for (const [id, now] of frustumsNow(world)) {
    const was = before.get(id);
    if (was && JSON.stringify([was.asked, was.made]) === JSON.stringify([now.asked, now.made])) {
      continue;
    }
    const at = world.site(now.site);
    if (at) {
      said.push(...linesOf(now, at));
    }
  }
  return said;
}
