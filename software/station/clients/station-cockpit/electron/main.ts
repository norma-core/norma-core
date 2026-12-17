import { app, BrowserWindow, clipboard, ipcMain, Menu, session, shell } from 'electron';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_PORT, startAgentLink, type AgentLink } from './agent';
import type { AgentAnswer, AgentLinkInfo } from '../shared/bridge';
import { buildLabel, buildVersion, commitOf, stampOf, type BuildStamp } from '../shared/build';
import type { AgentCaller } from '../shared/callers';
import { BUTTONS_AT, buttonsInPage } from '../shared/window-frame';
import type { Capture } from './mcp';
import { MeshPlugin } from './mesh';
import { stationsIn } from './stations';
import { CockpitTray } from './tray';
import { trayHosted } from './tray-host';
import type { TrayAction, TrayOwnAction } from '../shared/tray';
import { loadWindowState, saveWindowState, type WindowState } from './window-state';

const WEBSITE = 'https://normacore.dev/';
const DEV_URL = process.env.COCKPIT_DEV_URL;
const MIN_WIDTH = 960;
const MIN_HEIGHT = 600;
/** Where a station's web interface keeps the descriptions of its robots. */
const ROBOTS_PATH = '/devices/';
/** How long a window has to give its picture before the agent is told it did not. */
const CAPTURE_MS = 5_000;
/** What a picture is kept at where it is asked for as jpeg: small to carry, and soft enough to see by. */
const JPEG_QUALITY = 85;

// Lets tests and portable installs keep their settings apart from a normal install's.
const userDataOverride = process.env.COCKPIT_USER_DATA;
if (userDataOverride) {
  app.setPath('userData', path.resolve(userDataOverride));
}

const mesh = new MeshPlugin(
  path.join(app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '../..'), 'mesh-plugin'),
  path.join(app.getPath('userData'), 'mesh'),
);

ipcMain.on('cockpit:mesh', (event, uri: string) => {
  const port = event.ports[0];
  if (!port) return;
  if (!mesh.available || event.senderFrame !== event.sender.mainFrame || !BrowserWindow.fromWebContents(event.sender)) {
    port.close();
    return;
  }
  void mesh.attach(port, uri);
});

ipcMain.handle('cockpit:mesh-id', (event) => {
  if (!mesh.available || event.senderFrame !== event.sender.mainFrame || !BrowserWindow.fromWebContents(event.sender)) {
    throw new Error('Mesh unavailable');
  }
  return mesh.nodeId();
});

ipcMain.handle('cockpit:mesh-pair', async (event, uri: string) => {
  if (!mesh.available || event.senderFrame !== event.sender.mainFrame || !BrowserWindow.fromWebContents(event.sender)) {
    throw new Error('Mesh unavailable');
  }
  try {
    return await mesh.pair(uri);
  } catch {
    // Electron forwards thrown messages to the renderer and its diagnostics.
    throw new Error('Could not pair with Station.');
  }
});

const gotLock = app.requestSingleInstanceLock();

/**
 * The agent link, on unless the app is started with `COCKPIT_AGENT=0`: it is
 * how an MCP client on this machine reaches the console. Its calls reach the
 * console's renderer through these channels and no others: a call goes one
 * way, its answer the other, an event out.
 */
const AGENT_ENV = 'COCKPIT_AGENT';
const AGENT_PORT_ENV = 'COCKPIT_AGENT_PORT';
const agentWanted = process.env[AGENT_ENV] !== '0';
const agentPort = Number(process.env[AGENT_PORT_ENV]) || DEFAULT_PORT;
const pending = new Map<number, { window: BrowserWindow; answer: (answer: AgentAnswer) => void }>();
let nextCall = 0;
let agentLink: AgentLink | null = null;
/** Where the link is, as the page shows it: starting when it is wanted, off when it is not. */
let agentInfo: AgentLinkInfo = agentWanted ? { state: 'starting' } : { state: 'off', problem: 'the console was started with COCKPIT_AGENT=0' };

/**
 * Whether the console draws on while its window cannot be seen: hidden,
 * minimised, or wholly behind other windows. An agent is the one user who
 * works while nobody looks at the window. Chromium gives the page of such a
 * window no frames and lets its timers go once a second: a change made
 * through the link was then never drawn, a wait for it said so a second
 * after its time was up, and each picture showed the one frame that taking
 * the picture before it had let through. So the page is not throttled
 * while there is a link to call it through, or one starting, and draws unseen
 * at the cost of drawing seen; with no link it rests as any page does.
 *
 * A change an agent asked for a later moment depends on this too: it is
 * held in the page and made by the page's timer (`src/agent/held.ts`), which
 * lands on the moment only while the page's timers keep time unseen.
 */
const drawsUnseen = (): boolean => agentInfo.state === 'starting' || agentInfo.state === 'on';

/**
 * The tray, with the link: it says what the console does while its window is hidden, and is the way back to it and
 * out. While the link is on, closing the window hides it, and only quitting ends the console, so an agent keeps it;
 * on Linux that holds only while a panel is known to show tray icons (`tray-host.ts`), and closing quits otherwise.
 */
let tray: CockpitTray | null = null;
/** Whether the app is quitting: a window closed then is closed, not hidden. */
let quitting = false;
/** Whether the tray can be seen: taken for granted but on Linux, where it is asked of the desktop again and again. */
let trayShown = process.platform !== 'linux';
/** How often Linux is asked whether its panel still shows tray icons. */
const TRAY_HOST_MS = 5000;
const hidesOnClose = (): boolean => agentInfo.state === 'on' && trayShown;

/**
 * Keeps `trayShown` true to the desktop, on Linux. A panel may stop showing tray icons while the console runs (an
 * extension turned off, a panel restarted): a window hidden behind a tray that went is shown again, since nothing
 * else leads back to it.
 */
function watchTrayHost(): void {
  if (process.platform !== 'linux') {
    return;
  }
  let told = false;
  const ask = (): void => {
    void trayHosted().then((hosted) => {
      if (!hosted && !told) {
        told = true;
        // Only GNOME is told of its extension: on another desktop it is the panel or the bar that lacks a tray.
        const gnome = /gnome/i.test(process.env.XDG_CURRENT_DESKTOP ?? '');
        console.warn(`[tray] no panel shows tray icons, so closing the window quits; ${gnome ? 'on GNOME that takes the AppIndicator extension' : 'that takes a panel or a bar with a tray'} (see "The tray on Linux" in the README)`);
      }
      const went = trayShown && !hosted;
      trayShown = hosted;
      if (went && !quitting && BrowserWindow.getAllWindows().some((window) => !window.isDestroyed() && !window.isVisible())) {
        showWindow();
      }
    });
  };
  ask();
  setInterval(ask, TRAY_HOST_MS).unref();
}

/** The console's window, shown and in front: made again where there is none. */
function showWindow(): BrowserWindow {
  const window = BrowserWindow.getAllWindows().find((at) => !at.isDestroyed()) ?? createWindow(loadWindowState(MIN_WIDTH, MIN_HEIGHT));
  if (window.isMinimized()) {
    window.restore();
  }
  window.show();
  window.focus();
  if (process.platform === 'darwin') {
    // Chosen from the menu bar, the app is not the active one: the window would come up behind the one in front.
    app.focus({ steal: true });
  }
  return window;
}

/** What a choice in the tray does: copying, showing and quitting here, the rest in the page, which is shown first where it opens something. */
function trayAct(action: TrayAction | TrayOwnAction): void {
  switch (action.do) {
    case 'copy':
      // The link's own URL, whatever the page wrote: it is the one thing the tray copies.
      if (agentInfo.start !== undefined) {
        clipboard.writeText(agentInfo.start);
      }
      return;
    case 'show':
      showWindow();
      return;
    case 'quit':
      app.quit();
      return;
    case 'motion-off': {
      const window = BrowserWindow.getAllWindows().find((at) => !at.isDestroyed());
      window?.webContents.send('cockpit:tray-action', action);
      return;
    }
    default:
      showWindow().webContents.send('cockpit:tray-action', action);
  }
}

ipcMain.on('cockpit:tray', (_event, picture: unknown) => {
  // A picture painted as the app quits is for a tray that is going.
  if (!quitting) {
    tray?.show(picture);
  }
});

function askConsole(window: BrowserWindow, method: string, params: unknown, site?: string, atMs?: unknown): Promise<AgentAnswer> {
  return new Promise((resolve) => {
    nextCall += 1;
    pending.set(nextCall, { window, answer: resolve });
    window.webContents.send('cockpit:agent-call', { id: nextCall, method, params, ...(site === undefined ? {} : { site }), ...(atMs === undefined ? {} : { atMs }) });
  });
}

ipcMain.on('cockpit:agent-reply', (_event, reply: { id: number; answer: AgentAnswer }) => {
  const waiting = pending.get(reply.id);
  pending.delete(reply.id);
  waiting?.answer(reply.answer);
});

ipcMain.on('cockpit:agent-event', (_event, said: { name: string; detail: unknown }) => {
  agentLink?.event(said.name, said.detail);
});

/** A console that cannot answer, because its window is gone, says so rather than leaving an agent waiting. */
function forgetCallsOf(window: BrowserWindow): void {
  for (const [id, waiting] of pending) {
    if (waiting.window === window) {
      pending.delete(id);
      waiting.answer({ ok: false, error: { message: 'the console closed before it could answer' } });
    }
  }
}

/** Tells one window where the link is; each load asks again, so a reload has it too. */
function tellAgentLink(window: BrowserWindow): void {
  if (!window.isDestroyed()) {
    window.webContents.send('cockpit:agent-link', agentInfo);
  }
}

/** Tells the page whether the window is full screen, where macOS hides its buttons and the page takes back their room. */
function tellFullScreen(window: BrowserWindow): void {
  if (!window.isDestroyed()) {
    window.webContents.send('cockpit:full-screen', window.isFullScreen());
  }
}

/**
 * Tells the page whether its window can be seen: shown and not minimised. The page cannot tell for itself, since a page
 * that draws unseen is told it is visible; it draws less while unseen, and at once more when an agent calls.
 */
function tellSeen(window: BrowserWindow): void {
  if (!window.isDestroyed()) {
    window.webContents.send('cockpit:seen', window.isVisible() && !window.isMinimized());
  }
}

/** Tells the page who has called the link lately, for the tray. */
function tellCallers(window: BrowserWindow, callers: AgentCaller[] = agentLink?.callers() ?? []): void {
  if (!window.isDestroyed()) {
    window.webContents.send('cockpit:callers', callers);
  }
}

function tellEveryWindow(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    tellAgentLink(window);
  }
}

/**
 * The console's own version, as an MCP server tells of itself. Run from
 * source, Electron answers with its own version where the package's should
 * be; then the package's is read.
 */
function consoleVersion(): string {
  const version = app.getVersion();
  if (version !== process.versions.electron) {
    return version;
  }
  try {
    const read = (JSON.parse(readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8')) as { version?: unknown }).version;
    return typeof read === 'string' ? read : version;
  } catch {
    return version;
  }
}

/**
 * What this console was built from: `scripts/build-stamp.mjs` writes it beside this code at every build, and the page
 * was built with the same. It is what the console says it is wherever it says so: the first line it prints, the About
 * panel, the tray's menu, the MCP server and the agent guide. A build without the file says its commit is not known.
 */
const BUILD: BuildStamp = (() => {
  try {
    return stampOf(JSON.parse(readFileSync(path.join(__dirname, '..', 'build.json'), 'utf8')), consoleVersion());
  } catch {
    return stampOf(null, consoleVersion());
  }
})();

/**
 * A picture of the console's window for the agent link: the page as it
 * stands, whole, taken by the compositor at the screen's own density, and
 * only the copy is brought to the size asked for. Nothing about the window
 * changes for it, so the picture is what whoever sits before the screen sees.
 */
const captureScreen: Capture = async (asked) => {
  const window = BrowserWindow.getAllWindows().find((at) => !at.isDestroyed());
  if (!window) {
    throw new Error('the console has no window open');
  }
  // The content's size in the window's own pixels; the picture comes at the screen's density, and is brought to this times the scale asked for.
  const [width, height] = window.getContentSize();
  const rect =
    asked.rect === undefined
      ? undefined
      : {
          x: Math.round(asked.rect.x),
          y: Math.round(asked.rect.y),
          width: Math.max(1, Math.round(asked.rect.w)),
          height: Math.max(1, Math.round(asked.rect.h)),
        };
  const picture = await Promise.race([
    window.webContents.capturePage(rect),
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error('the window did not give a picture in time')), CAPTURE_MS).unref();
    }),
  ]);
  if (picture.isEmpty()) {
    throw new Error('the window gave an empty picture');
  }
  // Both sides are given: from the width alone the height is cut down, not rounded, so half of a window 973 high came out 486.
  const image = picture.resize({
    width: Math.max(1, Math.round((rect?.width ?? width) * asked.scale)),
    height: Math.max(1, Math.round((rect?.height ?? height) * asked.scale)),
  });
  const { width: made, height: madeHeight } = image.getSize();
  return asked.format === 'jpeg'
    ? { data: image.toJPEG(JPEG_QUALITY).toString('base64'), mimeType: 'image/jpeg', width: made, height: madeHeight }
    : { data: image.toPNG().toString('base64'), mimeType: 'image/png', width: made, height: madeHeight };
};

function startTheAgentLink(): void {
  const userData = app.getPath('userData');
  // Whoever's window is open answers: macOS keeps the app, and with it the link, after its last window is closed.
  const call = (method: string, params: unknown, site?: string, atMs?: unknown): Promise<AgentAnswer> => {
    const window = BrowserWindow.getAllWindows().find((at) => !at.isDestroyed());
    return window ? askConsole(window, method, params, site, atMs) : Promise.resolve({ ok: false, error: { message: 'the console has no window open' } });
  };
  const onCallers = (callers: AgentCaller[]): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      tellCallers(window, callers);
    }
  };
  startAgentLink({ userData, call, port: agentPort, server: { name: 'station-cockpit', version: buildVersion(BUILD) }, capture: captureScreen, onCallers })
    .then((link) => {
      agentLink = link;
      agentInfo = { state: 'on', url: link.url, guide: link.guide, start: link.start, mcp: link.mcp };
      tellEveryWindow();
      tray?.plain(link.start);
      // Neither the token nor the guide URL, which carries it, is printed: both are in the file, for whoever runs this app to give to a client or paste into an agent's chat (`scripts/agent.mjs mcp-config` writes the entry).
      console.info(`[agent] link on ${link.url}, MCP at ${link.mcp.url}; a client's entry and the agent guide URL are in ${path.join(userData, 'agent.json')}`);
    })
    .catch((error: unknown) => {
      agentInfo = { state: 'failed', problem: error instanceof Error ? error.message : String(error) };
      tellEveryWindow();
      // No agent reaches a console whose link did not start: its windows rest again while they cannot be seen.
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) {
          window.webContents.setBackgroundThrottling(!drawsUnseen());
        }
      }
      console.error('[agent] the link could not start:', error);
    });
}

function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

function openExternally(url: string): void {
  if (!isWebUrl(url)) {
    return;
  }
  void shell.openExternal(url).catch((error: unknown) => {
    console.error(`Could not open ${url}:`, error);
  });
}

function setApplicationMenu(): void {
  const website: Electron.MenuItemConstructorOptions = {
    label: 'NormaCore Website',
    click: () => openExternally(WEBSITE),
  };
  const macAppMenu: Electron.MenuItemConstructorOptions = {
    label: app.name,
    submenu: [
      { role: 'about' },
      website,
      { type: 'separator' },
      { role: 'services' },
      { type: 'separator' },
      { role: 'hide' },
      { role: 'hideOthers' },
      { role: 'unhide' },
      { type: 'separator' },
      { role: 'quit' },
    ],
  };
  const windowExtras: Electron.MenuItemConstructorOptions[] =
    process.platform === 'darwin' ? [{ type: 'separator' }, { role: 'front' }] : [];

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin' ? [macAppMenu] : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...windowExtras],
    },
    { role: 'help', submenu: [website] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/**
 * A station serves the descriptions of its robots with its web interface, and
 * sends no CORS headers: its own web viewer is always the same origin as the
 * station, and this console never is. Those files are public descriptions of
 * hardware, so they alone are let through to the renderer.
 */
function letRobotsDescriptionsThrough(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders: Record<string, string | string[]> = { ...details.responseHeaders };
    let isDescription = false;
    try {
      isDescription = new URL(details.url).pathname.startsWith(ROBOTS_PATH);
    } catch {
      // Not an address with a path: not a robot's description.
    }
    if (isDescription) {
      // Set, not added: a station that starts sending the header itself must not end up sending it twice.
      for (const name of Object.keys(responseHeaders)) {
        if (name.toLowerCase() === 'access-control-allow-origin') {
          delete responseHeaders[name];
        }
      }
      responseHeaders['Access-Control-Allow-Origin'] = ['*'];
    }
    callback({ responseHeaders });
  });
}

function captureState(window: BrowserWindow): WindowState {
  const bounds = window.getNormalBounds();
  return { ...bounds, maximized: window.isMaximized() };
}

/**
 * The stations to open on, where the app is started on any (`stationsIn`):
 * each is a site of the console. The page connects to them by itself; where
 * what was named is not an address, the page shows its form with it filled
 * in, and says what is wrong, as it does when it is typed there.
 */
function createWindow(initial: WindowState, stations: string[] = stationsIn(process.argv)): BrowserWindow {
  const window = new BrowserWindow({
    width: initial.width,
    height: initial.height,
    x: initial.x,
    y: initial.y,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    title: 'NormaCore Cockpit',
    // Alt shows it.
    autoHideMenuBar: true,
    backgroundColor: '#05080f',
    // On macOS the page runs to the top edge and the window's buttons stand in its bar (shared/window-frame.ts).
    ...(buttonsInPage(process.platform) ? { titleBarStyle: 'hidden' as const, trafficLightPosition: BUTTONS_AT } : {}),
    show: false,
    // The renderer needs nothing from Node: it is a client of remote stations.
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Tell the preload which optional bridges to expose.
      additionalArguments: [...(agentWanted ? ['--cockpit-agent'] : []), ...(mesh.available ? ['--cockpit-mesh'] : [])],
      // With a link the page keeps its frames and its timers whether or not the window can be seen. This alone does it: no Chromium switch is needed beside it.
      backgroundThrottling: !drawsUnseen(),
    },
  });

  if (initial.maximized) {
    window.maximize();
  }
  window.once('ready-to-show', () => {
    window.show();
  });
  window.on('close', (event) => {
    saveWindowState(captureState(window));
    if (!quitting && hidesOnClose()) {
      // Hidden, not closed: the page is what answers the link, and its sites, bench and Motion stay as they are.
      event.preventDefault();
      if (window.isFullScreen()) {
        // A full-screen window hidden on macOS leaves its space black: it leaves full screen first.
        window.once('leave-full-screen', () => window.hide());
        window.setFullScreen(false);
      } else {
        window.hide();
      }
    }
  });
  window.on('closed', () => {
    forgetCallsOf(window);
  });
  // A page that went paints no tray: it shows the plain one until a page paints again.
  window.webContents.on('render-process-gone', () => tray?.plain(agentInfo.start, true));

  // Where the link is, and whether the window is full screen, to the page; told again at every load, so that a reload knows it too.
  window.webContents.on('did-finish-load', () => {
    tellAgentLink(window);
    tellFullScreen(window);
    tellSeen(window);
    tellCallers(window);
  });
  window.on('show', () => tellSeen(window));
  window.on('hide', () => tellSeen(window));
  window.on('minimize', () => tellSeen(window));
  window.on('restore', () => tellSeen(window));
  window.on('enter-full-screen', () => tellFullScreen(window));
  window.on('leave-full-screen', () => tellFullScreen(window));

  // The app has no reason to navigate or open windows; links go to the browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternally(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    openExternally(url);
  });

  // The page opens on the stations the app was started on, where any were named: one `?station=` each.
  if (DEV_URL) {
    const url = new URL(DEV_URL);
    for (const station of stations) {
      url.searchParams.append('station', station);
    }
    void window.loadURL(url.href);
  } else if (stations.length <= 1) {
    void window.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'), stations.length === 0 ? undefined : { query: { station: stations[0] } });
  } else {
    // Several: the query names each once, which `loadFile`'s options cannot say.
    const url = pathToFileURL(path.join(__dirname, '..', '..', 'dist', 'index.html'));
    for (const station of stations) {
      url.searchParams.append('station', station);
    }
    void window.loadURL(url.href);
  }
  return window;
}

if (gotLock) {
  // Launched again, the stations it names are sites of the console that is open: one console, not one window a station.
  app.on('second-instance', (_event, argv: string[]) => {
    const stations = stationsIn(argv);
    const [window] = BrowserWindow.getAllWindows();
    if (window) {
      if (stations.length > 0) {
        window.webContents.send('cockpit:open-sites', stations);
      }
      // Hidden in the tray or minimised, launching it again brings it back.
      showWindow();
      return;
    }
    createWindow(loadWindowState(MIN_WIDTH, MIN_HEIGHT), stations);
  });

  app.whenReady().then(() => {
    console.info(`[cockpit] NormaCore Cockpit ${buildVersion(BUILD)}${BUILD.commit === null ? '' : `, commit ${BUILD.commit}`}${BUILD.builtAt === null ? '' : `, built ${BUILD.builtAt}`}`);
    app.setAboutPanelOptions({
      applicationName: 'NormaCore Cockpit',
      applicationVersion: BUILD.version,
      version: commitOf(BUILD) ?? 'commit unknown',
      ...(BUILD.commit === null ? {} : { credits: `Built from ${BUILD.commit}${BUILD.dirty ? ' with uncommitted changes' : ''}${BUILD.builtAt === null ? '' : `, ${BUILD.builtAt}`}` }),
    });
    // The console does not use the camera, microphone, geolocation or notifications.
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => {
      callback(false);
    });
    letRobotsDescriptionsThrough();

    setApplicationMenu();

    createWindow(loadWindowState(MIN_WIDTH, MIN_HEIGHT));
    if (agentWanted) {
      // Windows shows the window for a click on the tray, as its tray icons do, and so do the Linux panels that tell
      // of a click at all; on macOS a click opens the menu.
      tray = new CockpitTray(
        trayAct,
        () => {
          if (process.platform !== 'darwin') {
            showWindow();
          }
        },
        { label: buildLabel(BUILD), text: buildVersion(BUILD) },
      );
      tray.plain(undefined);
      watchTrayHost();
      startTheAgentLink();
    }

    // macOS keeps apps running without windows and reopens them from the Dock; a window hidden in the tray comes back the same way.
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow(loadWindowState(MIN_WIDTH, MIN_HEIGHT));
      } else {
        showWindow();
      }
    });
  });

  // The GPU process going is the likeliest end of a picture that a reload does not bring back: it is said where it can be read afterwards.
  app.on('child-process-gone', (_event, details) => {
    console.error(`[cockpit] the ${details.name ?? details.type} process went (${details.reason}, exit code ${details.exitCode})`);
  });

  app.on('window-all-closed', () => {
    // macOS keeps the app, and with it the link, after its last window: a new window finds it where it was.
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    quitting = true;
    void mesh.close().catch(() => undefined);
    tray?.destroy();
    tray = null;
    agentLink?.close();
    agentLink = null;
  });
} else {
  app.quit();
}
