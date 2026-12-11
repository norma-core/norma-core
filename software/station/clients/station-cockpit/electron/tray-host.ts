/**
 * Whether the desktop shows tray icons, on Linux. Electron's tray there is a
 * StatusNotifierItem: it is drawn only where something on the session bus
 * hosts such items, and Electron cannot tell. A desktop's panel says so
 * itself, to `org.kde.StatusNotifierWatcher`: KDE's does out of the box,
 * GNOME's only with the AppIndicator extension.
 *
 * The main process has no dependencies, so the bus is asked through `gdbus`,
 * which ships with GLib and so with any desktop Electron runs on. No answer,
 * for whatever reason, is no host: a window is hidden only behind a tray
 * known to be shown.
 */
import { execFile } from 'node:child_process';

const ASK = [
  'call',
  '--session',
  '--timeout',
  '2',
  '--dest',
  'org.kde.StatusNotifierWatcher',
  '--object-path',
  '/StatusNotifierWatcher',
  '--method',
  'org.freedesktop.DBus.Properties.Get',
  'org.kde.StatusNotifierWatcher',
  'IsStatusNotifierHostRegistered',
];

/** What `gdbus` printed for the watcher's `IsStatusNotifierHostRegistered`: `(<true>,)` where a panel hosts tray icons. */
export function hostSaid(printed: string): boolean {
  return /^\(<true>,\)\s*$/.test(printed);
}

/** Whether a panel hosts tray icons now. Never rejects. */
export function trayHosted(run: typeof execFile = execFile): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      run('gdbus', ASK, { timeout: 3000 }, (error, stdout) => resolve(error === null && hostSaid(String(stdout))));
    } catch {
      resolve(false);
    }
  });
}
