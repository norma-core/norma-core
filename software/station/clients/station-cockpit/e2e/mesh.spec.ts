import { expect, test, _electron as electron } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import electronPath from 'electron';

// Both peers must advertise the delayed address. If either advertises the
// underlying loopback relay, the other can learn it and bypass the delay.
// Give the relay a separate source port for each peer, as a NAT would.
async function delayedRelay(target: string) {
  const socket = createSocket('udp4');
  const port = Number(target.split(':')[1]);
  const peers = new Map<number, ReturnType<typeof createSocket>>();
  let closed = false;
  socket.on('message', (message, from) => {
    let upstream = peers.get(from.port);
    if (!upstream) {
      upstream = createSocket('udp4');
      upstream.on('message', (reply, source) => {
        if (source.port !== port || source.address !== '127.0.0.1') return;
        setTimeout(() => {
          if (!closed) socket.send(reply, from.port, '127.0.0.1');
        }, 20);
      });
      peers.set(from.port, upstream);
    }
    upstream.send(message, port, '127.0.0.1');
  });
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  return {
    listenAddr: '127.0.0.1:' + socket.address().port,
    stop() {
      if (closed) return;
      closed = true;
      socket.close();
      for (const upstream of peers.values()) upstream.close();
    },
  };
}

const station = process.env.COCKPIT_TEST_STATION;
test('a permanent invite pairs once and the saved Mesh ID works after the relay stops', async () => {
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
      '--web', '127.0.0.1:0', '--mesh', '127.0.0.1:0', '--mesh-relay', delayed.listenAddr, '--mesh-allow-peer=' + id,
    ], { env: { ...process.env, RUST_LOG: 'info' } });
    try {
      let log = '';
      child.stderr.on('data', (chunk) => { log += chunk; });
      const address = /Station Mesh ID (ncmesh:\/\/[A-Za-z0-9_-]{64})\s/;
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
      // Get the invite through the real Station Viewer without touching the
      // host's clipboard. Only the public ID should survive the first dial.
      const nextWindow = app.waitForEvent('window');
      await app.evaluate(({ BrowserWindow }, host) => {
        const viewer = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
        void viewer.loadURL('http://' + host + '/');
      }, log.match(web)![1]!);
      const viewer = await nextWindow;
      await viewer.getByRole('button', { name: 'Invite', exact: true }).first().waitFor();
      await viewer.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
        document.execCommand = () => false;
      });
      await viewer.getByRole('button', { name: 'Invite', exact: true }).first().click();
      const dialog = viewer.getByRole('dialog', { name: 'Permanent Mesh invite' });
      await dialog.getByRole('button', { name: 'Copy permanent invite' }).click();
      const invite = await dialog.getByRole('textbox').inputValue();
      await viewer.close();
      expect(/^ncmesh:\/\/[A-Za-z0-9_-]{4196}$/.test(invite)).toBe(true);
      await page.getByLabel('Station address').fill(invite);
      await page.getByLabel('Station address').press('Enter');
      await expect(page.locator('.state')).toHaveText(/waiting|live/, { timeout: 25_000 });
      const saved = await page.evaluate(() => JSON.stringify(localStorage));
      expect(saved.includes(invite)).toBe(false);
      expect(saved.includes(log.match(address)![1]!)).toBe(true);
      expect(page.url().includes(invite) || log.includes(invite)).toBe(false);
      // A new NormFS stream must open over the direct path with the relay gone.
      await expect.poll(() => log, { timeout: 35_000 }).toMatch(/mesh peer .* (connected|migrated route) \(Direct\(/);
      delayed.stop();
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
