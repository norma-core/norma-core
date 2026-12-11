// Shared by the board scripts: the sample station, the renderer with hot
// reload, and the address of a board.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

export const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function requireBuilt(relative, how) {
  if (!fs.existsSync(path.join(packageRoot, relative))) {
    throw new Error(`${relative} is missing. ${how}`);
  }
}

/** The rich sample station as its own process. `url` resolves once it is listening. */
export function startStation() {
  requireBuilt('test-support/mock-server.mjs', 'Run `npm run build:e2e` first.');
  const child = spawn(process.execPath, [path.join(packageRoot, 'test-support', 'mock-server.mjs'), '0'], {
    // The web viewer's files, served by the sample station as a real one serves them.
    // `BOARD_ARM=elrobot` has the sample station report that arm instead of the SO-101.
    // `BOARD_DOGZILLA=1` adds a simulated DOGZILLA Lite to the sample station.
    env: {
      ...process.env,
      MOCK_PROFILE: 'rich',
      ...(process.env.BOARD_ARM ? { MOCK_ARM: process.env.BOARD_ARM } : {}),
      ...(process.env.BOARD_DOGZILLA === '1' ? { MOCK_DOGZILLA: '1' } : {}),
      MOCK_DEVICES_DIR: path.join(packageRoot, '..', 'station-viewer', 'public'),
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const url = new Promise((resolve, reject) => {
    let output = '';
    // It records forty minutes of history before it listens, which takes a moment.
    const timeout = setTimeout(() => reject(new Error(`The sample station did not announce its address:\n${output}`)), 30_000);
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      const match = output.match(/MOCK_STATION_URL=(\S+)/);
      if (match) {
        clearTimeout(timeout);
        resolve(match[1]);
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`The sample station exited with code ${code}`));
    });
    child.on('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
  return { url, stop: () => child.kill() };
}

/** The renderer as the development server serves it; `boards.html` is served beside `index.html`. */
export async function startRenderer(port) {
  // The board's own captures land under design/out; the watcher must not reload the page each time one does.
  const server = await createServer({ server: { port, watch: { ignored: ['**/design/out/**'] } }, logLevel: 'warn' });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0];
  if (!url) {
    await server.close();
    throw new Error('the renderer dev server did not report a local URL');
  }
  return { url, close: () => server.close() };
}

/** The address of a board with the given extra parameters. */
export function boardUrl(rendererUrl, stationUrl, params = {}) {
  const query = new URLSearchParams({ board: 'directions', station: stationUrl, ...params });
  return `${rendererUrl}boards.html?${query}`;
}

/** Where the sample station serves the web viewer's files: its WebSocket address, as a web one. */
export function devicesOrigin(stationUrl) {
  const url = new URL(stationUrl);
  url.protocol = 'http:';
  url.pathname = '/';
  return url.toString();
}

/** The address of the robots board: every registered robot, drawn from the files at `devices`, in one pose. */
export function robotsBoardUrl(rendererUrl, devices, params = {}) {
  const query = new URLSearchParams({ board: 'robots', devices, ...params });
  return `${rendererUrl}boards.html?${query}`;
}

/** The address of the app itself on one direction, for looking at it on its own. */
export function appUrl(rendererUrl, stationUrl, theme) {
  return `${rendererUrl}?${new URLSearchParams({ theme, station: stationUrl })}`;
}

/** Runs until interrupted, then cleans up in order. */
export function runUntilInterrupted(stop) {
  let closing = false;
  const shutdown = async (code) => {
    if (closing) {
      return;
    }
    closing = true;
    await stop();
    process.exit(code);
  };
  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));
}
