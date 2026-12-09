import { defineConfig } from '@playwright/test';

// Electron itself is the browser here, so no Playwright browser download is needed.
export default defineConfig({
  testDir: './e2e',
  // Only `*.spec.ts` files drive the app. A `*.test.ts` beside them is the sample station's own test, run by Vitest.
  testMatch: '**/*.spec.ts',
  outputDir: './test-results',
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
});
