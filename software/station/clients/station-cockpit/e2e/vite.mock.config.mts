import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

// Builds the mock station into one plain JavaScript file, so the end-to-end
// test can run it as a separate process without a TypeScript loader.
const here = path.dirname(fileURLToPath(import.meta.url));
const stationClient = fileURLToPath(new URL('../../station-client', import.meta.url));

export default defineConfig({
  // The package root, so that `index.html` is not mistaken for an entry.
  root: path.resolve(here, '..'),
  resolve: {
    alias: [
      { find: /^@normacore\/station-client\/testing$/, replacement: path.join(stationClient, 'test', 'index.ts') },
      { find: /^@normacore\/station-client$/, replacement: path.join(stationClient, 'src', 'index.ts') },
    ],
  },
  ssr: {
    // Everything is bundled except the WebSocket library, which is installed beside the output.
    noExternal: true,
  },
  build: {
    outDir: path.resolve(here, '..', 'test-support'),
    emptyOutDir: true,
    minify: false,
    target: 'node22',
    ssr: path.resolve(here, 'mock-server.ts'),
    rolldownOptions: {
      external: ['ws'],
    },
  },
});
