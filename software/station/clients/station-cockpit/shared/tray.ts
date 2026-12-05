/**
 * The tray, as the page paints it and the main process shows it. The page
 * holds what the tray tells (the sites, Motion, the moves running) and paints
 * its pictures; the main process holds the tray and its menu, and takes the
 * actions that are its own (copying, showing the window, quitting). The rest
 * it hands back to the page.
 */

/** A picture at the screen's two densities, as PNG bytes. */
export interface TrayPng {
  x1: Uint8Array;
  x2: Uint8Array;
}

/** What the page does when a person chooses it in the tray's menu. */
export type TrayAction =
  /** Withdraws Motion from one site, or from every site where none is named: a person's change, as in the Motion panel. */
  | { do: 'motion-off'; site?: string }
  /** Opens one of the console's drawers. */
  | { do: 'open'; drawer: 'agent' | 'motion' }
  /** Shows a site. */
  | { do: 'site'; site: string };

/** What the main process does itself. */
export type TrayOwnAction = { do: 'copy'; text: string } | { do: 'show' } | { do: 'quit' };

export interface TrayItem {
  kind: 'item';
  label: string;
  /** A small picture before the label: a section's chip, a dot. */
  icon?: TrayPng;
  /** False for a line that only says something (a bus, a note): the system greys it, and it cannot be chosen. */
  enabled?: boolean;
  /** What choosing it does; an item without one does nothing. */
  action?: TrayAction | TrayOwnAction;
  /** The key shown beside it (Electron's accelerator words); shown only, never bound. */
  accelerator?: string;
  submenu?: TrayRow[];
}

export type TrayRow = TrayItem | { kind: 'separator' };

export interface TrayPicture {
  /** The tray's icon. */
  icon: TrayPng;
  /** Its other frame, shown in turn with it while something moves; absent where nothing pulses. */
  pulse?: TrayPng;
  /** Whether the icon is the menu bar's segmented bar (macOS) or a square icon (Windows, Linux). */
  shape: 'bar' | 'square';
  tooltip: string;
  menu: TrayRow[];
}

/** Whether an action is the main process's own. */
export const ownAction = (action: TrayAction | TrayOwnAction): action is TrayOwnAction => action.do === 'copy' || action.do === 'show' || action.do === 'quit';
