import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    restoreMocks: true,
    unstubGlobals: true,
    // `globalThis.gc()` for the test that sees what a frame keeps reachable.
    execArgv: ['--expose-gc'],
  },
});
