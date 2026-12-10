/**
 * The tray's menu as Electron builds it, from the rows the page painted.
 * Pure, and typed against Electron only: tested without it.
 */
import type { MenuItemConstructorOptions } from 'electron';
import type { TrayAction, TrayOwnAction, TrayPng, TrayRow } from '../shared/tray';

/**
 * The menu's template: each row's picture made by `image`, and each choice handed to `act`. A key beside a line is
 * shown, never bound: the tray's menu takes no keys while it is shut, and ⌘C or ⌘Q bound here would be taken from
 * every other menu.
 */
export function templateOf<Image>(rows: readonly TrayRow[], image: (png: TrayPng) => Image, act: (action: TrayAction | TrayOwnAction) => void): MenuItemConstructorOptions[] {
  return rows.map((row): MenuItemConstructorOptions => {
    if (row.kind === 'separator') {
      return { type: 'separator' };
    }
    const action = row.action;
    return {
      label: row.label,
      enabled: row.enabled !== false,
      ...(row.icon === undefined ? {} : { icon: image(row.icon) as MenuItemConstructorOptions['icon'] }),
      ...(row.accelerator === undefined ? {} : { accelerator: row.accelerator, registerAccelerator: false }),
      ...(row.submenu === undefined ? {} : { submenu: templateOf(row.submenu, image, act) }),
      ...(action === undefined ? {} : { click: () => act(action) }),
    };
  });
}

/** The menu before the page has painted one, or after it stopped: the way back to the window, and out. */
export function fallbackRows(start: string | undefined): TrayRow[] {
  return [
    ...(start === undefined ? [] : [{ kind: 'item' as const, label: `Copy agent URL — ${start}`, action: { do: 'copy' as const, text: start } }, { kind: 'separator' as const }]),
    { kind: 'item', label: 'Show console', action: { do: 'show' }, accelerator: 'CommandOrControl+O' },
    { kind: 'item', label: 'Quit NormaCore Cockpit', action: { do: 'quit' }, accelerator: 'CommandOrControl+Q' },
  ];
}

/** The console's version as the tray's menu says it, and what a click on it copies. */
export interface TrayVersion {
  label: string;
  text: string;
}

/**
 * The rows with the console's version before the way back to the window: which build is running is a glance at the
 * menu, and a click copies it. It takes the next row's picture, so that its words stand in line with theirs.
 */
export function withVersion(rows: readonly TrayRow[], version: TrayVersion): TrayRow[] {
  const found = rows.findIndex((row) => row.kind === 'item' && row.action?.do === 'show');
  const at = found === -1 ? rows.length : found;
  const next = rows[at];
  const icon = next?.kind === 'item' ? next.icon : undefined;
  const row: TrayRow = { kind: 'item', label: `Copy version — ${version.label}`, action: { do: 'copy', text: version.text }, ...(icon === undefined ? {} : { icon }) };
  return [...rows.slice(0, at), row, ...rows.slice(at)];
}

/** Whether what the page sent is a picture the tray can show: the page is trusted, but a broken one should not break the tray. */
export function isPicture(value: unknown): value is { icon: TrayPng; pulse?: TrayPng; tooltip: string; menu: TrayRow[]; shape: 'bar' | 'square' } {
  const picture = value as { icon?: Partial<TrayPng>; tooltip?: unknown; menu?: unknown } | null;
  return (
    typeof picture === 'object' &&
    picture !== null &&
    picture.icon?.x1 instanceof Uint8Array &&
    picture.icon.x2 instanceof Uint8Array &&
    typeof picture.tooltip === 'string' &&
    Array.isArray(picture.menu)
  );
}
