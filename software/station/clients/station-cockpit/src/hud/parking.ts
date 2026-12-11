/**
 * Which bench views a scene parks, and which it wakes. A bench view is made
 * once for its key and kept: a view the tree no longer places is hidden, and a
 * hidden view is not drawn. PixiJS's collector then freed its camera's uniform
 * buffer (a minute unused) while the draws the view had recorded still pointed
 * at it, and once it was shown again the graphics device dropped every frame:
 * nothing under the top bar, until a restart. The 3D library frees a view's
 * GPU state on `View3D.unload`, and the next frame that draws it builds it
 * again; hiding alone frees nothing. So a view is parked on the edge from shown
 * to hidden, and is not ticked while it is.
 */

export interface ViewChanges {
  /** Shown before, and not by this scene: to be parked. */
  park: string[];
  /** Parked, and shown by this scene. */
  wake: string[];
}

/** What a scene that shows the views in `shown` makes of the views there are. */
export function viewChanges(views: Iterable<readonly [string, { parked: boolean }]>, shown: ReadonlySet<string>): ViewChanges {
  const park: string[] = [];
  const wake: string[] = [];
  for (const [id, view] of views) {
    if (shown.has(id)) {
      if (view.parked) {
        wake.push(id);
      }
    } else if (!view.parked) {
      park.push(id);
    }
  }
  return { park, wake };
}
