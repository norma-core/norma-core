import { expect, test, _electron as electron } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import electronPath from 'electron';

// A loopback relay can tie direct UDP. Give Cockpit a slower relay path so
// the loss/RTT selector has a reason to migrate before the outage.
async function delayedRelay(target: string) {
  const socket = createSocket('udp4');
  const port = Number(target.split(':')[1]);
  let client: number | undefined;
  let closed = false;
  socket.on('message', (message, from) => {
    if (from.port !== port) client = from.port;
    const destination = from.port === port ? client : port;
    if (destination) {
      setTimeout(() => {
        if (!closed) socket.send(message, destination, '127.0.0.1');
      }, 20);
    }
  });
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  return {
    listenAddr: '127.0.0.1:' + socket.address().port,
    stop() {
      closed = true;
      socket.close();
    },
  };
}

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
  const delayed = await delayedRelay(relay.listenAddr);
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [...flags, path.resolve(__dirname, '../dist-electron/electron/main.js')],
    env: { ...process.env, COCKPIT_USER_DATA: root, COCKPIT_MESH_RELAY: delayed.listenAddr, COCKPIT_AGENT: '0', COCKPIT_STATION: '' },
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
      '--web', '127.0.0.1:0', '--mesh', '127.0.0.1:0', '--mesh-relay', relay.listenAddr, '--mesh-allow-peer=' + id,
    ], { env: { ...process.env, RUST_LOG: 'info' } });
    try {
      let log = '';
      child.stderr.on('data', (chunk) => { log += chunk; });
      const address = /Station Mesh address (ncmesh:\/\/[A-Za-z0-9_-]{64})\s/;
      await expect.poll(() => log).toMatch(address);
      // Forget an attached WebSocket address, then add the same Station by Mesh.
      const web = /WebSocket server listening on (127\.0\.0\.1:\d+)/;
      await expect.poll(() => log).toMatch(web);
      await page.getByLabel('Station address').fill('ws://' + log.match(web)![1]! + '/api');
      await page.getByLabel('Station address').press('Enter');
      await expect(page.locator('.state')).toHaveText(/waiting|live/);
      await page.getByRole('button', { name: '+' }).press('Enter');
      await page.getByRole('button', { name: /^Disconnect and forget / }).press('Enter');
      await expect(page.getByLabel('Station address')).toBeVisible();
      await expect(page.locator('.recent')).toHaveCount(0);
      await page.getByLabel('Station address').fill(log.match(address)![1]!);
      await page.getByLabel('Station address').press('Enter');
      await expect(page.locator('.state')).toHaveText(/waiting|live/, { timeout: 25_000 });
      // A new NormFS stream must open over the direct path with the relay gone.
      await expect.poll(() => log, { timeout: 35_000 }).toMatch(/mesh peer .* (connected|migrated route) \(Direct\(/);
      await relay.stop();
      await page.reload();
      await expect(page.locator('.sites .site')).toHaveCount(1);
      await expect(page.locator('.sites .site')).toHaveAttribute('title', log.match(address)![1]!);
      await expect(page.locator('.state')).toHaveText(/waiting|live/, { timeout: 25_000 });
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'exit');
        child.kill('SIGTERM');
        await exit;
      }
    }
  } finally {
    delayed.stop();
    await app.close();
    await relay.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
