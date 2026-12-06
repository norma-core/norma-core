import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

const stationClient = fileURLToPath(new URL('../station-client', import.meta.url));

export default defineConfig({
  // For the modules written with Svelte's runes (`.svelte.ts`): their state is compiled as the app compiles it.
  plugins: [svelte()],
  resolve: {
    alias: [
      { find: /^@normacore\/station-client\/testing$/, replacement: path.join(stationClient, 'test', 'index.ts') },
      { find: /^@normacore\/station-client$/, replacement: path.join(stationClient, 'src', 'index.ts') },
    ],
  },
  test: {
    environment: 'node',
    // The sample station behind the design boards is tested where it lives, under e2e/.
    include: ['src/**/*.test.ts', 'e2e/**/*.test.ts'],
    restoreMocks: true,
    unstubGlobals: true,
  },
});
