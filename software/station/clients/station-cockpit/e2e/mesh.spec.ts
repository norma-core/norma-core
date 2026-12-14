import { expect, test, _electron as electron } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import electronPath from 'electron';

const station = process.env.COCKPIT_TEST_STATION;
test('the Station Mesh ID works through discovery and after the relay stops', async () => {
  test.skip(!station, 'Set COCKPIT_TEST_STATION to a built Station binary and run npm run build:mesh');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-mesh-e2e-'));
  const config = path.join(root, 'station.yaml');
  fs.writeFileSync(config, 'drivers: { system-info: false }\ninference: []\n');
  const flags = process.env.CI === 'true' ? ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
  const { startLocalRelay } = require('../mesh-plugin/index.cjs') as {
    startLocalRelay(): Promise<{ listenAddr: string; stop(): Promise<void> }>;
  };
  const relay = await startLocalRelay();
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [...flags, path.resolve(__dirname, '../dist-electron/electron/main.js')],
    env: { ...process.env, COCKPIT_USER_DATA: root, COCKPIT_MESH_RELAY: relay.listenAddr, COCKPIT_AGENT: '0', COCKPIT_STATION: '' },
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      window.webContents.setBackgroundThrottling(false);
      window.setSize(1600, 1000);
    });
    await page.getByText('Show my Mesh ID').press('Enter');
    await expect(page.locator('.mesh-id code')).toHaveText(/^[A-Za-z0-9_-]{64}$/);
    const id = await page.locator('.mesh-id code').innerText();
    const child = spawn(station!, [
      '--config', config, '--normfs-base-folder', path.join(root, 'data'), '--normfs-persistence-mode', 'memory-only',
      '--mesh', '127.0.0.1:0', '--mesh-relay', relay.listenAddr, '--mesh-allow-peer=' + id,
    ], { env: { ...process.env, RUST_LOG: 'info' } });
    try {
      let log = '';
      child.stderr.on('data', (chunk) => { log += chunk; });
      const address = /Station Mesh address (ncmesh:\/\/[A-Za-z0-9_-]{64})\s/;
      await expect.poll(() => log).toMatch(address);
      await page.getByLabel('Station address').fill(log.match(address)![1]!);
      await page.getByLabel('Station address').press('Enter');
      await expect(page.locator('.state')).toHaveText(/waiting|live/, { timeout: 25_000 });
      // A new NormFS stream must open over the direct path with the relay gone.
      await expect.poll(() => log.includes('migrated route (Direct('), { timeout: 20_000 }).toBe(true);
      await relay.stop();
      await page.reload();
      await expect(page.locator('.state')).toHaveText(/waiting|live/, { timeout: 25_000 });
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'exit');
        child.kill('SIGTERM');
        await exit;
      }
    }
  } finally {
    await app.close();
    await relay.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
