import { expect, test, _electron as electron } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import electronPath from 'electron';

const station = process.env.COCKPIT_TEST_STATION;
test('a Mesh-only Station admits the displayed Cockpit identity and survives a page reload', async () => {
  test.skip(!station, 'Set COCKPIT_TEST_STATION to a built Station binary and run npm run build:mesh');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-mesh-e2e-'));
  const config = path.join(root, 'station.yaml');
  fs.writeFileSync(config, 'drivers: { system-info: false }\ninference: []\n');
  const flags = process.env.CI === 'true' ? ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [...flags, path.resolve(__dirname, '../dist-electron/electron/main.js')],
    env: { ...process.env, COCKPIT_USER_DATA: root, COCKPIT_AGENT: '0', COCKPIT_STATION: '' },
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      window.webContents.setBackgroundThrottling(false);
      window.setSize(1600, 1000);
    });
    await page.getByText('Show my Mesh peer ID').press('Enter');
    await expect(page.locator('.mesh-id code')).toHaveText(/^[A-Za-z0-9_-]{64}$/);
    const id = await page.locator('.mesh-id code').innerText();
    const child = spawn(station!, [
      '--config', config, '--normfs-base-folder', path.join(root, 'data'), '--normfs-persistence-mode', 'memory-only',
      '--mesh-listen', '127.0.0.1:0', '--mesh-allow-peer=' + id,
    ], { env: { ...process.env, RUST_LOG: 'info' } });
    try {
      let log = '';
      child.stderr.on('data', (chunk) => { log += chunk; });
      const listening = /NormFS mesh node ([0-9a-f]{96}) listening on (127\.0\.0\.1:\d+)/;
      await expect.poll(() => log).toMatch(listening);
      const [, peer, address] = log.match(listening)!;
      await page.getByLabel('Station address').fill('ncmesh://' + peer + '?direct=' + address!.replace('127.0.0.1:', 'localhost:'));
      await page.getByLabel('Station address').press('Enter');
      await expect(page.locator('.state')).toHaveText(/waiting|live/, { timeout: 25_000 });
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
    fs.rmSync(root, { recursive: true, force: true });
  }
});
