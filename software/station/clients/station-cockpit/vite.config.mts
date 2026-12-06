import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// The client core is consumed from source: it lives in the same repository and
// has no build step of its own that the app would need to repeat.
const stationClient = fileURLToPath(new URL('../station-client', import.meta.url));
const workspaceRoot = fileURLToPath(new URL('../../../..', import.meta.url));

/** The workspace version from Cargo.toml, which the whole repository shares. */
function workspaceVersion(): string {
  try {
    const lines = readFileSync(path.join(workspaceRoot, 'Cargo.toml'), 'utf8').split(/\r?\n/);
    let inWorkspacePackage = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        continue;
      }
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        inWorkspacePackage = trimmed === '[workspace.package]';
        continue;
      }
      if (inWorkspacePackage) {
        const match = trimmed.match(/^version\s*=\s*"([^"]+)"/);
        if (match) {
          return match[1]!;
        }
      }
    }
  } catch {
    // Reported below as unknown.
  }
  return 'unknown';
}

function gitHash(): string {
  try {
    return execSync('git rev-parse --short=7 HEAD', { cwd: workspaceRoot, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'unknown';
  }
}

export default defineConfig({
  // The app is loaded from file://, so asset URLs must be relative.
  base: './',
  worker: { format: 'es' },
  define: {
    __COCKPIT_VERSION__: JSON.stringify(`${workspaceVersion()} (${gitHash()})`),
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
