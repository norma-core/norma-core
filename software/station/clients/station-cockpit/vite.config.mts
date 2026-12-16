import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// The client core is consumed from source: it lives in the same repository and
// has no build step of its own that the app would need to repeat.
const stationClient = fileURLToPath(new URL('../station-client', import.meta.url));
const here = fileURLToPath(new URL('.', import.meta.url));

/**
 * What this build is made from (`scripts/build-stamp.mjs`), written again now: the main process reads the same file
 * as it starts, so the page and the process say one commit. Kept as read where it cannot be written; said as not
 * known where there is none.
 */
function buildStamp(): unknown {
  try {
    execFileSync(process.execPath, [path.join(here, 'scripts', 'build-stamp.mjs')], { stdio: 'ignore' });
  } catch {
    // The file as it is, if there is one.
  }
  try {
    return JSON.parse(readFileSync(path.join(here, 'dist-electron', 'build.json'), 'utf8'));
  } catch {
    return null;
  }
}

export default defineConfig({
  // The app is loaded from file://, so asset URLs must be relative.
  base: './',
  worker: { format: 'es' },
  define: {
    __COCKPIT_BUILD__: JSON.stringify(buildStamp()),
  },
  resolve: {
    alias: [
      { find: /^@normacore\/station-client\/testing$/, replacement: path.join(stationClient, 'test', 'index.ts') },
      { find: /^@normacore\/station-client$/, replacement: path.join(stationClient, 'src', 'index.ts') },
    ],
  },
  // Electron 45 ships Chromium 156.
  build: {
    target: 'chrome156',
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5174,
    strictPort: false,
    // The web viewer's device configurations are imported from beside this
    // package; in development they have to be reachable.
    fs: {
      allow: [fileURLToPath(new URL('../..', import.meta.url))],
    },
  },
  clearScreen: false,
  plugins: [svelte()],
});
