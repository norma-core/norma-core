/**
 * A named view camera of one site: what one or more bench views look through.
 * Cameras are the console's, not the station's: they say where a 3D view
 * stands and what it walks, and a camera used by two views moves both. The
 * scene's camera fit, lens and orbit still do the actual work; this is only
 * the name and the orbit a view refers to.
 */

import { defaultOrbit, type Orbit } from './orbit.ts';

/** The view a bench is shown in where the tree names none: the site's first, unkeyed bench. */
export const DEFAULT_VIEW = 'default';
/** The camera a view looks through where it names none: the one every site starts with. */
export const DEFAULT_CAMERA = 'main';

/** A named camera of one site. */
export interface ViewCamera {
  name: string;
  /** The orbit it walks. */
  orbit: Orbit;
  /** The cinematic shot it was made from, where it was; `orbit` is that shot's expansion. */
  shot?: Record<string, unknown>;
  /**
   * A station camera of the site, by its key, that this camera stands at: it
   * looks the way that camera looks, with its field of view, and goes where
   * an arm carries it. Its orbit is not walked meanwhile; an orbit or a shot
   * said of it again takes it back to walking.
   */
  through?: string;
}

/** The camera every site starts with: the still view that holds the bench. */
export function defaultViewCamera(): ViewCamera {
  return { name: DEFAULT_CAMERA, orbit: defaultOrbit() };
}

/** The camera a view uses where its options name none: the default for the default view, else a camera named after the view. */
export function cameraNameFor(view: string, options: Record<string, unknown> | undefined): string {
  const named = options?.camera;
  if (typeof named === 'string' && named.trim() !== '') {
    return named.trim();
  }
  return view === DEFAULT_VIEW ? DEFAULT_CAMERA : view;
}
