import { expect, test, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
// The official MCP client, to be sure the console's hand-written server is spoken to as the protocol says.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { execFileSync, spawn } from 'node:child_process';
// The package's main export is the path of the binary; its type only describes the Electron module.
import electronModule from 'electron';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const packageRoot = path.resolve(__dirname, '..');
const mainJs = path.join(packageRoot, 'dist-electron', 'electron', 'main.js');
const mockServer = path.join(packageRoot, 'test-support', 'mock-server.mjs');
const electronPath = electronModule as unknown as string;
const shots = path.join(packageRoot, 'test-results');

/**
 * A read asked for whole. Where no detail is said a read answers its
 * summary, a few lines of words that end with what is wrong, and beside
 * them only what a next call names: a test that reads a read's fields asks
 * for all of them.
 */
const FULL = { detail: 'full' };

/**
 * A station listening on a real WebSocket, as a separate process. The rich
 * profile has an arm, a servo bus and a camera; the plain one four signals.
 * `MOCK_ARM_SOURCE=bus` has the rich one report its arm through its servo bus
 * alone, every motor with its registers, as a real station reports one.
 */
async function startStation(version = 1, profile: 'plain' | 'rich' = 'plain', env: NodeJS.ProcessEnv = {}): Promise<{ url: string; stop: () => void }> {
  const child = spawn(process.execPath, [mockServer, '0'], {
    env: { ...process.env, MOCK_STATION_VERSION: String(version), MOCK_PROFILE: profile, ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const url = await new Promise<string>((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(
      () => reject(new Error(`The mock station did not announce its address:\n${output}`)),
      15_000,
    );
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString();
      const match = output.match(/MOCK_STATION_URL=(\S+)/);
      if (match) {
        clearTimeout(timeout);
        resolve(match[1]!);
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`The mock station exited with code ${code}`));
    });
  });
  return { url, stop: () => child.kill() };
}

/**
 * What Electron is started with on a CI machine, wherever a test starts it:
 * there is no display sandbox to hand the renderer over to, and no GPU, so
 * software WebGL draws the HUD instead. Without the first, Electron does not
 * start at all.
 */
const ciFlags = process.env.CI === 'true' ? ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];

/**
 * How long the screen is given to draw what it was sent, in seconds, where a test waits on it to settle or on a
 * picture to change. A GPU draws a frame in milliseconds; software on a CI machine takes seconds a frame, and on a
 * slower runner, with two bench views on the screen, more than ten.
 */
const drawS = process.env.CI === 'true' ? 30 : 10;

/** How long a screenshot may take, in milliseconds: the picture waits for the device to finish what the HUD sent it. */
const pictureMs = 2 * drawS * 1000;

/** A test that draws much is given three times as long where software draws it, as its waits are. */
const drawsMuch = (): void => test.slow(process.env.CI === 'true', 'software draws the HUD here, seconds a frame');

/** The built app, with a profile of its own so the test leaves the developer's settings alone. `args` follow the app's main script, as a station to open on does. */
async function launch(withEnv: NodeJS.ProcessEnv = {}, args: string[] = []): Promise<{ app: ElectronApplication; page: Page; userData: string }> {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-e2e-'));
  const app = await electron.launch({
    executablePath: electronPath,
    args: [...ciFlags, mainJs, ...args],
    env: { ...process.env, ...withEnv, COCKPIT_USER_DATA: userData },
  });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000);
  });
  return { app, page, userData };
}

/** Runs a function in an app's main process, with Electron's module and one argument that JSON carries, as Playwright's `app.evaluate` does. */
type InMain = <Result, Argument = undefined>(run: (electron: typeof import('electron'), argument: Argument) => Result | Promise<Result>, argument?: Argument) => Promise<Result>;

/**
 * The built app as an agent finds it: started on a station, with nothing of
 * Playwright's on its page. Playwright emulates focus on every page it
 * drives, and Chromium keeps a page so emulated drawing as if it were seen:
 * launched through `launch`, a console whose window is hidden, minimised or
 * covered draws on, and what an agent meets behind such a window cannot be
 * seen to fail. So Electron is started here by hand and only its main process
 * is reached, over Node's inspector (`main`); the page is left alone, and the
 * console is asked what an agent asks it, through its link.
 */
async function launchUnwatched(station: string): Promise<{ userData: string; main: InMain; close: () => Promise<void> }> {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-e2e-'));
  const child = spawn(electronPath, [...ciFlags, '--inspect=0', mainJs, '--station', station], {
    env: { ...process.env, COCKPIT_USER_DATA: userData },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const gone = new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
  });
  try {
    const address = await new Promise<string>((resolve, reject) => {
      let output = '';
      const timeout = setTimeout(() => reject(new Error(`Electron did not say where its inspector listens:\n${output}`)), 15_000);
      // Read to the end, also once the address is found: a pipe nobody reads fills, and the app waits on it.
      child.stderr.on('data', (chunk: Buffer) => {
        output += chunk.toString();
        const match = output.match(/Debugger listening on (ws:\/\/\S+)/);
        if (match) {
          clearTimeout(timeout);
          resolve(match[1]!);
        }
      });
      child.once('exit', (code) => {
        clearTimeout(timeout);
        reject(new Error(`Electron exited with code ${code}:\n${output}`));
      });
    });
    const socket = new WebSocket(address);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener('error', () => reject(new Error(`the inspector at ${address} could not be reached`)), { once: true });
    });
    type Answered = { id: number; error?: { message: string }; result?: { result: { value?: unknown }; exceptionDetails?: { text: string; exception?: { description?: string } } } };
    const waiting = new Map<number, (answer: Answered) => void>();
    socket.addEventListener('message', (event) => {
      const answer = JSON.parse(String(event.data)) as Answered;
      waiting.get(answer.id)?.(answer);
      waiting.delete(answer.id);
    });
    let asked = 0;
    const main: InMain = async <Result, Argument>(run: (electron: typeof import('electron'), argument: Argument) => Result | Promise<Result>, argument?: Argument): Promise<Result> => {
      asked += 1;
      const id = asked;
      const answer = await new Promise<Answered>((resolve) => {
        waiting.set(id, resolve);
        // The command line API is what gives the expression `require`; the function is sent as its source, so it reads nothing around it.
        const expression = `(${run.toString()})(require('electron'), ${JSON.stringify(argument ?? null)})`;
        socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, includeCommandLineAPI: true, awaitPromise: true, returnByValue: true } }));
      });
      const thrown = answer.result?.exceptionDetails;
      if (answer.error || thrown) {
        throw new Error(`the main process could not run it: ${answer.error?.message ?? thrown?.exception?.description ?? thrown?.text}`);
      }
      return answer.result?.result.value as Result;
    };
    const close = async (): Promise<void> => {
      // Asked to quit as its menu asks, so that it closes its link behind it; and left by the inspector's client, which Node waits for before it goes.
      socket.send(JSON.stringify({ id: 0, method: 'Runtime.evaluate', params: { expression: `require('electron').app.quit()`, includeCommandLineAPI: true } }));
      socket.close();
      const patience = setTimeout(() => child.kill('SIGKILL'), 10_000);
      await gone;
      clearTimeout(patience);
    };
    return { userData, main, close };
  } catch (error) {
    child.kill('SIGKILL');
    await gone;
    throw error;
  }
}

/**
 * What an answer of the MCP server says after its words: the JSON that
 * follows them on a line of its own, or the whole text where it is nothing
 * else. The words may hold a brace of their own (what a change altered is
 * said with its values), and an answer made while the screen is behind
 * starts with a sentence saying so.
 */
function jsonIn(text: string): Record<string, any> {
  return JSON.parse(text.slice(text.indexOf('\n{') + 1));
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(shots, name), timeout: pictureMs });
}

/** The console has drawn its first regions: what the tests read from `data-regions` is there before they read it. */
async function regionsDrawn(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.querySelector('.console')?.hasAttribute('data-regions') ?? false), { timeout: 10_000 }).toBe(true);
}

/** What a picture holds: its size, the mean of each channel, how far its pixels spread about it (nothing, for a blank one), the share of it that was never drawn, and the mean of each channel over its bottom. */
type PictureRead = { width: number; height: number; mean: number[]; spread: number; undrawn: number; bottom: number[] };

/** Reads a picture where Electron reads images, in an app's main process: run there by `pictureOf`, or by `main` of an app Playwright did not launch. */
function readPicture({ nativeImage }: typeof import('electron'), encoded: string): PictureRead {
  const image = nativeImage.createFromBuffer(Buffer.from(encoded, 'base64'));
  const { width, height } = image.getSize();
  const bitmap = image.toBitmap();
  const mean = [0, 0, 0];
  const bottom = [0, 0, 0];
  let squares = 0;
  let undrawn = 0;
  let bottomPixels = 0;
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const at = pixel * 4;
    if (bitmap[at + 3] === 0) {
      undrawn += 1;
      continue;
    }
    const luminance = (bitmap[at] + bitmap[at + 1] + bitmap[at + 2]) / 3;
    squares += luminance * luminance;
    const row = Math.floor(pixel / width);
    const into = row >= height * 0.85 ? bottom : mean;
    for (let channel = 0; channel < 3; channel += 1) {
      into[channel] += bitmap[at + channel];
    }
    if (row >= height * 0.85) {
      bottomPixels += 1;
    }
  }
  const drawn = width * height - undrawn;
  const share = (sums: number[], count: number): number[] => sums.map((sum) => sum / Math.max(1, count));
  return {
    width,
    height,
    mean: share(mean, drawn),
    spread: Math.sqrt(Math.max(0, squares / Math.max(1, drawn) - (mean.reduce((a, b) => a + b, 0) / Math.max(1, drawn) / 3) ** 2)),
    undrawn: undrawn / Math.max(1, width * height),
    bottom: share(bottom, bottomPixels),
  };
}

/** What a picture holds, as an app Playwright launched reads it. */
function pictureOf(app: ElectronApplication, data: string): Promise<PictureRead> {
  return app.evaluate(readPicture, data);
}

test('connects to a remote station over the network and shows it live', async () => {
  const station = await startStation();
  const { app, page } = await launch();
  try {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Connect to a station');
    await shot(page, '01-connect.png');

    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();

    // Connected, and recording: the console follows the station.
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });

    // The signal list drops from the bar.
    await page.getByRole('button', { name: 'Signals' }).click();
    // The preload reached the renderer: it knows which build and engine it runs on.
    await expect(page.getByTestId('about')).toHaveText(/^0\.1\.0-beta\.\d+ · [0-9a-f]{7}( with uncommitted changes)? · Chromium \d+/);

    // Signals were discovered from what the station reports, and lanes were chosen by themselves.
    await expect(page.locator('[data-signal-id="system#data.cpu[0].usage"]')).toHaveAttribute('data-pinned', 'true', {
      timeout: 15_000,
    });
    await expect(page.locator('[data-pinned="true"]')).toHaveCount(4);
    await expect(page.locator('.signals li')).toHaveCount(4);

    // The list reads as a table. The station's values differ in width (436, 35.9, 1.07) and so do
    // their units (MB, GB, none), and every column still has one left edge and one right edge across the rows.
    const columns = await page.evaluate(() =>
      ['.value', '.unit', '.min', '.max'].flatMap((cell) => {
        const edges = new Set(
          [...document.querySelectorAll<HTMLElement>(`.signal ${cell}`)].map((element) => {
            const { left, right } = element.getBoundingClientRect();
            return `${Math.round(left)}:${Math.round(right)}`;
          }),
        );
        return [cell, edges.size];
      }),
    );
    expect(columns).toEqual(['.value', 1, '.unit', 1, '.min', 1, '.max', 1]);

    // Let the traces fill before taking the picture.
    await page.waitForTimeout(3000);
    await shot(page, '02-live.png');

    // Dragging the timeline scrubs through the recorded history and pauses the follow.
    const band = page.getByRole('slider', { name: /Timeline/ });
    const box = await band.boundingBox();
    if (!box) {
      throw new Error('the timeline has no area on screen');
    }
    const y = box.y + box.height * 0.5;
    await page.mouse.move(box.x + box.width * 0.3, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, y, { steps: 10 });
    await page.mouse.up();
    await expect(page.locator('.state')).toHaveText('paused');
    await expect(band).toHaveAttribute('aria-valuetext', /frame \d+/, { timeout: 15_000 });
    await page.waitForTimeout(2000);
    await shot(page, '03-paused.png');

    // The wheel zooms the window in around the pointer.
    const spanBefore =
      Number(await band.getAttribute('aria-valuemax')) - Number(await band.getAttribute('aria-valuemin'));
    await page.mouse.move(box.x + box.width * 0.5, y);
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(500);
    const spanAfter =
      Number(await band.getAttribute('aria-valuemax')) - Number(await band.getAttribute('aria-valuemin'));
    expect(spanAfter).toBeLessThan(spanBefore);

    // Space returns to live.
    await page.keyboard.press('Space');
    await expect(page.locator('.state')).toHaveText('live');

    // Clicking a pinned signal removes its lane; clicking it again puts it back.
    const constant = page.locator('[data-signal-id="system#data.memory.totalBytes"]');
    await constant.click();
    await expect(page.locator('[data-pinned="true"]')).toHaveCount(3);
    await constant.click();
    await expect(page.locator('[data-pinned="true"]')).toHaveCount(4);

    // Leaving the station returns to the start, which remembers where we were.
    await page.getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Connect to a station');
    await expect(page.getByRole('button', { name: new URL(station.url).host, exact: true })).toBeVisible();
  } finally {
    await app.close();
    station.stop();
  }
});

test('guesses the addresses in parallel and says in the trace which one worked', async () => {
  const station = await startStation();
  const { app, page } = await launch();
  const trace: string[] = [];
  page.on('console', (message) => {
    if (message.text().startsWith('[station]')) {
      trace.push(message.text());
    }
  });
  try {
    // The form no longer asks the person to know the default port or the scheme.
    await expect(page.getByText('The default port is 8889. Use wss:// for a station behind TLS.')).toHaveCount(0);
    const at = new URL(station.url);
    await page.getByLabel('Station address').fill(`${at.host}${at.pathname}`);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });

    await expect.poll(() => trace.includes(`[station] trying ws://${at.host}/api`)).toBe(true);
    await expect.poll(() => trace.includes(`[station] trying wss://${at.host}/api`)).toBe(true);
    await expect.poll(() => trace.includes(`[station] using ws://${at.host}/api`)).toBe(true);
  } finally {
    await app.close();
    station.stop();
  }
});

test('says plainly when the station speaks another protocol version', async () => {
  const station = await startStation(7);
  const { app, page } = await launch();
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();

    await expect(page.locator('.state')).toHaveText('error', { timeout: 20_000 });
    await expect(page.locator('.problem.fatal')).toContainText('version 7');
    await shot(page, '04-version-mismatch.png');
  } finally {
    await app.close();
    station.stop();
  }
});

test('draws on the main thread when the background renderer is not used', async () => {
  const station = await startStation();
  const { app, page } = await launch();
  try {
    await page.addInitScript(() => {
      localStorage.setItem('normacore-cockpit.hud', 'main');
    });
    await page.reload();
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();

    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    await expect(page.locator('[data-pinned="true"]')).toHaveCount(4, { timeout: 15_000 });
    await expect(page.getByText('Drawing on the main thread')).toBeVisible();
    await page.waitForTimeout(2500);
    await shot(page, '06-main-thread.png');
  } finally {
    await app.close();
    station.stop();
  }
});

test('refuses an address that cannot be a station before touching the network', async () => {
  const { app, page } = await launch();
  try {
    await page.getByLabel('Station address').fill('robot local');
    await page.getByRole('button', { name: 'Connect' }).click();

    await expect(page.getByRole('alert')).toHaveText('The station address contains a space.');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Connect to a station');
  } finally {
    await app.close();
  }
});

test('keeps trying, and says so, while the station is unreachable', async () => {
  // A loopback port with nothing listening: reserved, then released.
  const probe = net.createServer();
  const port = await new Promise<number>((resolve) => {
    probe.listen(0, '127.0.0.1', () => resolve((probe.address() as net.AddressInfo).port));
  });
  await new Promise<void>((resolve) => {
    probe.close(() => resolve());
  });

  const { app, page } = await launch();
  try {
    await page.getByLabel('Station address').fill(`ws://127.0.0.1:${port}/api`);
    await page.getByRole('button', { name: 'Connect' }).click();

    await expect(page.locator('.state')).toHaveText('reconnecting', { timeout: 20_000 });
    await shot(page, '05-reconnecting.png');
  } finally {
    await app.close();
  }
});

test('an agent rearranges the screen through the link, and the screen goes there rather than jumping', async () => {
  // The rich station, with an arm reported through its servo bus and its files served, and a camera: there is a bench to arrange.
  const station = await startStation(1, 'rich', { MOCK_ARM_SOURCE: 'bus', MOCK_DEVICES_DIR: path.join(packageRoot, '..', 'station-viewer', 'public') });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  try {
    // Install before the app starts its timers so animation frames can be advanced deterministically.
    await page.clock.install();
    await page.reload();
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });

    // The link is on, and says where it is and its token in a file only its user may read.
    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    expect(fs.statSync(file).mode & 0o077).toBe(0);
    const { url, token } = JSON.parse(fs.readFileSync(file, 'utf8')) as { url: string; token: string };
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    // Whoever does not hold the token is told there is nothing here at all.
    const stranger = await fetch(`${url}/rpc`, { method: 'POST', body: JSON.stringify({ method: 'agent.describe', params: null }) });
    expect(stranger.status).toBe(404);
    const call = (method: string, params: unknown = null): Promise<{ ok: boolean; result?: Record<string, any>; error?: { message: string }; console?: { nowMs: number; change: number; drawn: number } }> =>
      fetch(`${url}/rpc`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) }).then((response) => response.json());

    // It is told the console, and what it may place: each site's robots and cameras as soon as the station has shown them.
    const siteSaid = async (): Promise<Record<string, any>> => {
      const said = await call('console.describe', FULL);
      expect(said.ok, JSON.stringify(said)).toBe(true);
      expect(said.result!.sites).toHaveLength(1);
      return said.result!.sites[0];
    };
    const devicesKnown = async (): Promise<number> => {
      const said = await siteSaid();
      return (said.robots.length ?? 0) + (said.cameras.length ?? 0);
    };
    await expect.poll(devicesKnown, { timeout: 30_000 }).toBeGreaterThan(1);
    const shown = await siteSaid();
    expect(shown.robots.length).toBeGreaterThan(0);
    expect(shown.cameras.length).toBeGreaterThan(0);
    expect(shown.id).toMatch(/^[a-z0-9-]+$/);
    expect(shown.label).toMatch(/^127\.0\.0\.1/);
    expect((await call('console.describe', FULL)).result!.layout.default).toBe(true);
    expect((await call('library.list', FULL)).result!.kinds.map((kind: { kind: string }) => kind.kind)).toContain('bench');
    expect((await call('station.fly')).ok).toBe(false);

    // The tree is what the screen shows, and the screen is on its way to wherever the tree is put.
    const timelineHeight = async (): Promise<number> => page.evaluate(() => JSON.parse(document.querySelector('.console')?.getAttribute('data-regions') ?? 'null').sites[0].timeline.h);
    // The screen is waited for before it is measured: it was on its way as the station's devices arrived.
    const still = async (): Promise<number> => {
      const waited = await call('console.wait', { timeout: 30 });
      expect(waited.ok, JSON.stringify(waited)).toBe(true);
      expect(waited.result, JSON.stringify(waited)).toMatchObject({ done: true });
      // Every answer says when it is and which change the screen shows; done, the screen has drawn the change waited for.
      expect(waited.console, JSON.stringify(waited)).toMatchObject({ nowMs: expect.any(Number), change: expect.any(Number), drawn: expect.any(Number) });
      expect(waited.console!.drawn).toBeGreaterThanOrEqual(waited.result!.change);
      return timelineHeight();
    };
    await regionsDrawn(page);
    const before = await still();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
    // Sample the layout from before the edit through every frame of the controlled animation.
    const travelling = await page.evaluateHandle(() => {
      const heights: number[] = [];
      let frame = 0;
      const sample = (): void => {
        const regions = JSON.parse(document.querySelector('.console')?.getAttribute('data-regions') ?? 'null');
        if (regions?.sites[0]?.timeline) {
          heights.push(regions.sites[0].timeline.h);
        }
      };
      const loop = (): void => {
        sample();
        frame = requestAnimationFrame(loop);
      };
      loop();
      return {
        finish: () => {
          cancelAnimationFrame(frame);
          sample();
          return heights;
        },
      };
    });
    const taller = await call('layout.resize', { panel: 'timeline', weight: 0.6 });
    expect(taller.ok).toBe(true);
    // The answer is the change's receipt, and nothing of the tree after: who made it, and when the panels have arrived.
    expect(Object.keys(taller.result!).sort(), JSON.stringify(taller)).toEqual(['receipt', 'words']);
    // It names the panel by its site and name, and says the share it was given with the one it had.
    expect(taller.result!.receipt, JSON.stringify(taller)).toMatchObject({ change: expect.any(Number), by: 'agent', changed: [{ site: shown.id, panel: 'timeline', said: 'its share is now 0.6 (was 0.15)' }] });
    expect(taller.result!.receipt.doneAtMs).toBeGreaterThan(taller.result!.receipt.atMs);
    expect(taller.console!.change).toBeGreaterThanOrEqual(taller.result!.receipt.change);
    // Deliver every frame past the maximum 750 ms transition, independent of the renderer's frame rate.
    await page.clock.runFor(1000);
    await page.clock.resume();
    const after = await timelineHeight();
    const heights = [...new Set(await travelling.evaluate((recording) => recording.finish()))];
    await travelling.dispose();
    expect(after).toBeGreaterThan(before + 40);
    // Intermediate layouts were shown, not a jump between the two endpoints.
    expect(heights.length).toBeGreaterThan(3);
    expect(heights.some((height) => height > before + 0.5 && height < after - 0.5)).toBe(true);
    expect(Math.max(...heights)).toBeCloseTo(after, 0);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(before - 0.5);
    expect(Math.min(...heights)).toBeCloseTo(before, 0);
    await shot(page, '06-agent-timeline-taller.png');

    // What was changed is taken back by putting the screen as it stood after the change before it: a change of its own, whose
    // receipt says what it put back and whose change that was. The tree is read back, and the screen goes there.
    const resized = taller.result!.receipt.change as number;
    const back = await call('console.restore', { to: resized - 1 });
    expect(back.ok, JSON.stringify(back)).toBe(true);
    expect(Object.keys(back.result!).sort(), JSON.stringify(back)).toEqual(['receipt', 'words']);
    expect(back.result!.receipt, JSON.stringify(back)).toMatchObject({
      by: 'agent',
      changed: [{ said: `the panels are back ${resized === 1 ? 'as found' : `as after change ${resized - 1}`}; altered since by change ${resized} (the agent)` }],
    });
    expect(back.result!.receipt.change).toBeGreaterThan(resized);
    expect((await call('layout.get')).result!.default).toBe(true);
    await expect.poll(timelineHeight, { timeout: 3000 }).toBeCloseTo(before, 0);
    // There is no redo: the restore is a change, and going to the number before it puts back what it undid.
    const forth = await call('console.restore', { to: back.result!.receipt.change - 1 });
    expect(forth.ok, JSON.stringify(forth)).toBe(true);
    expect(forth.result!.receipt.changed, JSON.stringify(forth)).toEqual([{ said: expect.stringContaining('the panels are back as after change ') }]);
    expect((await call('layout.get')).result!.default).toBe(false);
    await expect.poll(timelineHeight, { timeout: 3000 }).toBeCloseTo(after, 0);
    // Where the screen stands so already, nothing changed; and a change not made yet is refused, as console.wait refuses it.
    const latest = forth.result!.receipt.change as number;
    const nothing = await call('console.restore', { to: latest });
    expect(nothing.result, JSON.stringify(nothing)).not.toHaveProperty('receipt');
    expect(nothing.result!.words, JSON.stringify(nothing)).toMatch(/^Nothing changed: the console was already as asked\./);
    const ahead = await call('console.restore', { to: latest + 1000 });
    expect(ahead.ok).toBe(false);
    expect(ahead.error!.message).toMatch(new RegExp(`^there is no change ${latest + 1000} yet: the latest is \\d+$`));
    // The calls that took a tree's last change back are no methods any more.
    expect((await call('layout.undo')).error!.message).toContain('there is no method "layout.undo"');
    // Nor is the call that took edits as data: it is refused with the verbs that took its place.
    expect((await call('layout.apply', { op: 'resize', kind: 'timeline', weight: 0.6 })).error!.message).toBe(
      'there is no method "layout.apply" any more: the tree is changed a verb a call, with layout.place, layout.move, layout.swap, layout.remove, layout.resize, layout.options and layout.replace, and whole with layout.set',
    );
    const refused = await call('layout.place', { kind: 'camera', key: 'camera:none', side: 'left' });
    expect(refused.ok).toBe(false);
    expect(refused.error!.message).toContain('cannot be placed');
    // A verb takes what it names and nothing else: an edit written as data is told the fields the verb has.
    const asData = await call('layout.resize', { op: 'resize', kind: 'timeline', weight: 0.6 });
    expect(asData.error!.message, JSON.stringify(asData)).toBe('"layout.resize" takes "panel", "weight", "min"; not "op", "kind"');
    // A panel moved among the others is said moved, by what it now stands beside, in one entry with the least size it
    // left behind; the bench and the picture it went beside did not move. Then the screen is put back as it was.
    const sideways = await call('layout.move', { panel: 'signals', beside: 'bench', side: 'left' });
    expect(sideways.ok, JSON.stringify(sideways)).toBe(true);
    expect(sideways.result!.receipt.changed, JSON.stringify(sideways)).toEqual([
      { site: shown.id, panel: 'signals', said: expect.stringMatching(/^moved left of view default, its least size is now none \(was \d+ px\)$/) },
    ]);
    expect(sideways.result!.words, JSON.stringify(sideways)).toMatch(new RegExp(`^Change \\d+: ${shown.id}, panel signals: moved left of view default, `));
    const unmoved = await call('console.restore', { to: (sideways.result!.receipt.change as number) - 1 });
    expect(unmoved.ok, JSON.stringify(unmoved)).toBe(true);
    await expect.poll(timelineHeight, { timeout: 3000 }).toBeCloseTo(after, 0);

    // The bench's camera is given an orbit: it is a named camera of the site, and the first view looks through it. A call
    // that names no camera means that one.
    const orbited = await call('views.camera', { orbit: { points: ['overhead', 'front'], dwell: 4 } });
    expect(orbited.ok).toBe(true);
    // The receipt names the view it went to and the camera that view looks through; the orbit itself is read below.
    expect(orbited.result!.receipt.changed, JSON.stringify(orbited)).toEqual([
      { site: shown.id, view: 'default', camera: 'main', said: expect.stringContaining('looks through main, which walks 2 viewpoints (overhead, front)') },
    ]);
    expect(orbited.result!.problems).toEqual([]);
    // The console's view registry has it, which is what the bench's camera walks.
    const orbitOnScreen = async (): Promise<unknown> => {
      const said = await call('views.list');
      const sites = (said.result as { sites?: Array<{ cameras?: Array<{ name: string; orbit: unknown }> }> } | undefined)?.sites;
      return sites?.[0]?.cameras?.find((camera) => camera.name === 'main')?.orbit;
    };
    await expect.poll(orbitOnScreen, { timeout: 3000 }).toMatchObject({ points: [{ name: 'overhead' }, { name: 'front' }], dwell: 4 });

    // A second named camera with a cinematic shot, and a second view of the same bench that draws every view's frustums.
    const cinematic = await call('views.camera', { camera: 'inspect', shot: { shot: 'arc', subject: 'bench', arc: 180, framing: 'wide' } });
    expect(cinematic.ok, JSON.stringify(cinematic)).toBe(true);
    // No view looks through it yet: the receipt names the camera made, and `views.list` says what it was made as.
    expect(cinematic.result!.receipt.changed, JSON.stringify(cinematic)).toEqual([{ site: shown.id, camera: 'inspect', said: expect.stringContaining('made: it walks 3 viewpoints') }]);
    const inspect = ((await call('views.list')).result!.sites[0].cameras as Array<Record<string, any>>).find((camera) => camera.name === 'inspect')!;
    expect(inspect).toMatchObject({ name: 'inspect', shot: { shot: 'arc', subject: 'bench', arc: 180, framing: 'wide' } });
    expect(inspect.orbit.points).toHaveLength(3);
    const placedView = await call('layout.place', { kind: 'bench', key: 'inspect', options: { camera: 'inspect', frustums: 'all' }, side: 'right', weight: 1 });
    expect(placedView.ok, JSON.stringify(placedView)).toBe(true);
    // The tree's own verb says what the option comes to, as `views.view` would: an agent once set it this way, was told
    // only that a panel was placed, and saw no frustum.
    expect(placedView.result!.receipt.changed, JSON.stringify(placedView)).toContainEqual({ site: shown.id, view: 'inspect', said: 'draws the frustum of view default (through camera main)' });
    const viewsOnScreen = async (): Promise<Array<Record<string, any>>> => {
      const said = await call('views.list');
      return (said.result as { sites?: Array<{ views: Array<Record<string, any>> }> } | undefined)?.sites?.[0]?.views ?? [];
    };
    await expect.poll(viewsOnScreen, { timeout: 5000 }).toEqual([
      expect.objectContaining({ view: 'default', camera: 'main' }),
      expect.objectContaining({ view: 'inspect', camera: 'inspect', frustums: 'all' }),
    ]);
    // Two views and their frustums are drawn without a word from the graphics device: the wait's answer would say what
    // is failing, and the page would count it. A view that blanked the canvas was once answered as settled.
    const drawn = await call('console.wait', { timeout: 5 });
    expect(drawn.ok, JSON.stringify(drawn)).toBe(true);
    expect(drawn.result!.failing, JSON.stringify(drawn)).toBeUndefined();
    await expect(page.locator('.console')).toHaveAttribute('data-backend', /^(webgpu|webgl)$/);
    await expect(page.locator('.console')).not.toHaveAttribute('data-hud-errors');
    // The frustum is there to be seen: the view that draws it keeps the other view's eye in frame at every moment of its
    // own walk, and both reads say so. A frustum drawn from an eye out of frame was a tint over the floor, and no read
    // told it from one drawn in full.
    expect((await viewsOnScreen())[1]).toMatchObject({ draws: [{ view: 'default', camera: 'main', eyeKept: true }] });
    const eyes = await call('views.visibility', { view: 'inspect', samples: 8 });
    expect(eyes.ok, JSON.stringify(eyes)).toBe(true);
    expect(eyes.result!.frustums, JSON.stringify(eyes)).toEqual([{ id: 'default', label: 'default', seen: eyes.result!.samples, visible: 1 }]);
    // The same camera can be used by both: switching the first view moves it, and the camera keeps one orbit for both.
    expect((await call('views.view', { view: 'default', camera: 'inspect' })).ok).toBe(true);
    await expect.poll(viewsOnScreen, { timeout: 3000 }).toEqual([
      expect.objectContaining({ view: 'default', camera: 'inspect' }),
      expect.objectContaining({ view: 'inspect', camera: 'inspect', frustums: 'all' }),
    ]);
    // A call that names no camera acts on the first view's, now `inspect`: not on `main`, which no view looks through any more.
    const shortcut = await call('views.camera', { orbit: { preset: 'close' } });
    expect(shortcut.ok, JSON.stringify(shortcut)).toBe(true);
    // Its receipt names every view that looks through that camera: both of them now.
    expect((shortcut.result!.receipt.changed as Array<{ view: string; camera: string }>).map((one) => `${one.view} through ${one.camera}`).sort(), JSON.stringify(shortcut)).toEqual([
      'default through inspect',
      'inspect through inspect',
    ]);
    await expect.poll(async () => {
      const said = await call('views.list');
      const cameras = (said.result as { sites?: Array<{ cameras: Array<{ name: string; orbit: { points: Array<{ distance?: number }> } }> }> } | undefined)?.sites?.[0]?.cameras ?? [];
      return cameras.find((camera) => camera.name === 'inspect')?.orbit.points[0]?.distance;
    }, { timeout: 3000 }).toBe(0.7);
    // What the views keep in frame: the second is a view of the same bench, so it has robots to report on.
    const visibilityOf = async (): Promise<{ ok: boolean; result?: Record<string, any> }> => call('views.visibility', { view: 'default', samples: 8 }) as Promise<{ ok: boolean; result?: Record<string, any> }>;
    await expect.poll(async () => (await visibilityOf()).result?.objects?.length ?? -1, { timeout: 10_000 }).toBeGreaterThan(0);
    // The close orbit has three points; once the view walks it, the eight samples are eight moments.
    await expect.poll(async () => (await visibilityOf()).result?.samples, { timeout: 5000 }).toBe(8);
    const seen = await visibilityOf();
    expect(seen.ok, JSON.stringify(seen)).toBe(true);
    expect(seen.result).toMatchObject({ view: 'default', samples: 8 });
    const objects = seen.result!.objects as Array<{ id: string; seen: number; visible: number }>;
    expect(objects[0]!.seen).toBeGreaterThan(0);
    expect(objects[0]!.seen).toBeLessThanOrEqual(8);
    expect(objects[0]!.visible).toBeGreaterThan(0);
    expect(objects[0]!.visible).toBeLessThanOrEqual(1);
    expect(seen.result!.overall).toBeGreaterThan(0);
    expect(seen.result!.overall).toBeLessThanOrEqual(1);
    // An orbit with a long travel glides to its first point for ten seconds, and its receipt says when the camera
    // arrives. A wait for it shorter than that answers in its own time, not done, with what is on its way and until when.
    const travel = 10;
    const long = await call('views.camera', { orbit: { points: ['front', 'overhead'], dwell: 2, travel } });
    expect(long.ok, JSON.stringify(long)).toBe(true);
    expect(long.result!.problems).toEqual([]);
    const glide = long.result!.receipt as { change: number; atMs: number; doneAtMs: number };
    expect(glide.doneAtMs - glide.atMs).toBe(travel * 1000);
    const began = Date.now();
    const gliding = await call('console.wait', { change: glide.change, timeout: 2 });
    expect(gliding.result, JSON.stringify(gliding)).toMatchObject({ done: false, change: glide.change, doneAtMs: glide.doneAtMs });
    expect((gliding.result!.still as string[]).join('; '), JSON.stringify(gliding)).toContain(`change ${glide.change} is on its way until`);
    expect(Date.now() - began).toBeLessThan(travel * 1000);
    // A short glide is waited out: the answer comes once the camera has arrived and the screen has drawn the change.
    const short = await call('views.camera', { orbit: { points: ['overhead', 'front'], dwell: 2, travel: 1 } });
    expect(short.ok, JSON.stringify(short)).toBe(true);
    const arrive = short.result!.receipt as { change: number; atMs: number; doneAtMs: number };
    expect(arrive.doneAtMs - arrive.atMs).toBe(1000);
    const arrived = await call('console.wait', { change: arrive.change, timeout: 20 });
    expect(arrived.result, JSON.stringify(arrived)).toMatchObject({ done: true, change: arrive.change, still: [] });
    expect(arrived.console!.nowMs).toBeGreaterThanOrEqual(arrive.doneAtMs);
    expect(arrived.console!.drawn).toBeGreaterThanOrEqual(arrive.change);
    // The list of changes has both, in order, as the agent's, a line each; and a change not made yet is not waited for.
    const listed = await call('console.changes', { since: glide.change - 1 });
    const mine = (listed.result!.changes as Array<{ change: number; by: string }>).filter((one) => one.by === 'agent').map((one) => one.change);
    expect(mine, JSON.stringify(listed)).toEqual([glide.change, arrive.change]);
    expect((listed.result!.words as string).split('\n')).toHaveLength(listed.result!.changes.length);
    expect((await call('console.wait', { change: arrive.change + 1000 })).ok).toBe(false);
    // A target that is no robot of the site is said by its point, with the robots there are; the orbit is set all the same.
    const off = await call('views.camera', { orbit: { points: [{ azimuth: 0, elevation: 20, target: 'bus:nothing' }] } });
    expect(off.result!.problems, JSON.stringify(off)).toEqual([
      expect.stringContaining(`point 1 looks at the middle of the bench: there is no robot "bus:nothing" on site ${shown.id}; its robots are `),
    ]);
    // The call that was a second way to say it is no method any more.
    expect((await call('bench.orbit', { preset: 'close' })).error!.message).toBe(
      'there is no method "bench.orbit" any more: a camera is given its orbit with views.camera, which takes the camera of the site\'s first bench view where it names none',
    );

    // The bench is the agent's to say: what a thing is called and where it stands, a verb a call, and back.
    const bench = await call('bench.describe', FULL);
    expect(bench.ok).toBe(true);
    expect(bench.result!.robots.length).toBeGreaterThan(0);
    expect(bench.result!.origins ?? bench.result!.robots[0].origins).toBeDefined();
    const arm = bench.result!.robots[0];
    const armKey = arm.key as string;
    expect(bench.result!.words).toContain(',');
    // On the wall behind the bench, its top towards the operator, facing down.
    const onWall = { at: { x: 0.7, y: 0.3, z: -0.6 }, up: { x: 0, y: 0, z: 1 }, front: { x: 0, y: -1, z: 0 } };
    const named = await call('bench.set', { thing: armKey, label: 'The arm by the window' });
    expect(named.ok, JSON.stringify(named)).toBe(true);
    // The receipt names the robot it altered as a call takes it, by the label the bench has for it now; what the bench is now is read.
    expect(named.result!.receipt.changed, JSON.stringify(named)).toEqual([
      { site: shown.id, robot: 'The arm by the window', said: 'label is now "The arm by the window"' },
    ]);
    expect(named.result).not.toHaveProperty('robots');
    // Where it stands is another verb, and another change: the robot is named by the label it was just given.
    const stoodOnWall = await call('bench.place', { thing: 'The arm by the window', ...onWall });
    expect(stoodOnWall.ok, JSON.stringify(stoodOnWall)).toBe(true);
    expect(stoodOnWall.result!.receipt.change).toBeGreaterThan(named.result!.receipt.change);
    expect(stoodOnWall.result!.receipt.changed, JSON.stringify(stoodOnWall)).toEqual([
      { site: shown.id, robot: 'The arm by the window', said: expect.stringContaining('place is now ') },
    ]);
    expect(Object.keys(stoodOnWall.result!).sort(), JSON.stringify(stoodOnWall)).toEqual(['receipt', 'words']);
    const benchNow = async (): Promise<Record<string, any>> => (await call('bench.describe', FULL)).result!.robots[0];
    expect(await benchNow()).toMatchObject({ key: armKey, label: 'The arm by the window', place: { on: 'bench', link: null, ...onWall }, origins: { label: 'config', place: 'config' } });
    expect((await siteSaid()).robots[0]).toMatchObject({ key: armKey, label: 'The arm by the window' });
    // What the bench cannot take is refused whole, in the bench's words; and the call that took operations as data is no method any more.
    const refusedBench = await call('bench.set', { thing: armKey, model: 'spaceship' });
    expect(refusedBench.ok).toBe(false);
    expect(refusedBench.error, JSON.stringify(refusedBench)).toEqual({ message: 'nothing on the bench was changed', problems: ['"spaceship" is not a robot the console knows'] });
    expect((await call('bench.apply', { op: 'set', key: armKey, change: { label: 'x' } })).error!.message).toBe(
      'there is no method "bench.apply" any more: a bench is changed a verb a call, with bench.place, bench.set, bench.paint, bench.remove, bench.link, bench.unlink and bench.reset',
    );
    // Taken back as any change is: the screen as it stood after the change before. What was said of that site's bench is put
    // back whole, and the receipt says so by the site's id, with whose change it was; the bench is read back.
    const namedAs = named.result!.receipt.change as number;
    const benchBack = await call('console.restore', { to: namedAs - 1 });
    expect(benchBack.ok, JSON.stringify(benchBack)).toBe(true);
    // Two changes altered it since: the naming and the placing.
    expect(benchBack.result!.receipt.changed, JSON.stringify(benchBack)).toEqual([
      { site: shown.id, said: `what is said of its bench is back as after change ${namedAs - 1}; altered since by change ${namedAs} (the agent) and change ${stoodOnWall.result!.receipt.change} (the agent)` },
    ]);
    expect(await benchNow()).toMatchObject({ key: armKey, label: arm.label, origins: { label: arm.origins.label, place: arm.origins.place } });
    // And the restore taken back the same way, by the number before it.
    const benchForth = await call('console.restore', { to: benchBack.result!.receipt.change - 1 });
    expect(benchForth.result!.receipt.changed, JSON.stringify(benchForth)).toEqual([{ site: shown.id, said: expect.stringContaining('what is said of its bench is back as after change ') }]);
    expect(await benchNow()).toMatchObject({ key: armKey, label: 'The arm by the window', place: { on: 'bench', link: null, ...onWall } });
    expect((await call('bench.undo')).error!.message).toContain('there is no method "bench.undo"');
    await expect.poll(timelineHeight, { timeout: 3000 }).toBeGreaterThan(0);

    // Whoever waits on the link is told of each change.
    const events = await fetch(`${url}/events`, { headers: { authorization: `Bearer ${token}` } });
    expect(events.headers.get('content-type')).toContain('text/event-stream');
    const reader = events.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain('connected');
    void reader.cancel().catch(() => {});
  } finally {
    await app.close();
    station.stop();
  }
});

// On WebGPU, a bench view kept hidden past PixiJS's collector lost its camera's uniform buffer while its recorded draws
// still pointed at it, and once shown again the device dropped every frame: nothing under the top bar, and
// the wait for the screen answered that it had settled. CI draws with WebGL, where it never bit: this guards it on a machine with WebGPU,
// and the WebGL path, which parks views the same way, everywhere.
for (const backend of ['webgpu', 'webgl'] as const) {
  test(`a bench view taken off the screen and shown again after the collector has run is drawn, and nothing fails (${backend})`, async () => {
    drawsMuch();
    const station = await startStation(1, 'rich', { MOCK_ARM_SOURCE: 'bus', MOCK_DEVICES_DIR: path.join(packageRoot, '..', 'station-viewer', 'public') });
    const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
    const faults: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && /HUD|graphics device|frame/.test(message.text())) {
        faults.push(message.text());
      }
    });
    // How long the screen is given to settle, in seconds: and so how long any one frame may take.
    const settleS = drawS;
    // The collector frees what was not drawn for as long, and looks every second: in place of a minute and half a
    // minute. PixiJS marks what a frame uses with the time the frame began, and looks once it has ended, so a frame
    // slower than the time unused has what it just drew freed under it. Where software draws, as on CI, a frame takes
    // up to seconds: at half a second the HUD stopped answering there, and on WebGPU the views' recorded draws pointed
    // at freed buffers. A frame slower than this fails the settling anyway.
    const collector = { unusedMs: settleS * 1000, everyMs: 1000 };
    try {
      await page.addInitScript(([asked, gc]) => {
        localStorage.setItem('normacore-cockpit.gc', gc);
        localStorage.setItem('normacore-cockpit.backend', asked);
      }, [backend, `${collector.unusedMs} ${collector.everyMs}`] as const);
      await page.reload();
      await page.getByLabel('Station address').fill(station.url);
      await page.getByRole('button', { name: 'Connect' }).click();
      await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
      const file = path.join(userData, 'agent.json');
      await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
      const { url, token } = JSON.parse(fs.readFileSync(file, 'utf8')) as { url: string; token: string };
      const call = (method: string, params: unknown = null): Promise<{ ok: boolean; result?: Record<string, any>; error?: { message: string } }> =>
        fetch(`${url}/rpc`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) }).then((response) => response.json());
      await expect.poll(async () => (await call('console.describe', FULL)).result?.sites?.[0]?.robots?.length ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
      // WebGL is drawn with wherever it is asked for; WebGPU only where the machine has it.
      if (backend === 'webgl') {
        await expect(page.locator('.console')).toHaveAttribute('data-backend', 'webgl');
      }

      // A second view of the bench beside the first, drawing the first's frustum: two views, each with its own camera.
      const placed = await call('layout.place', { kind: 'bench', key: 'beside', options: { frustums: 'all' }, side: 'right', weight: 1 });
      expect(placed.ok, JSON.stringify(placed)).toBe(true);
      const drawnCleanly = async (when: string): Promise<void> => {
        const answer = await call('console.wait', { timeout: settleS });
        expect(answer.ok, `${when}: ${JSON.stringify(answer)}`).toBe(true);
        expect(answer.result!.failing, `${when}: ${JSON.stringify(answer)}`).toBeUndefined();
        expect(answer.result!.done, `${when}: ${JSON.stringify(answer)}`).toBe(true);
      };
      await drawnCleanly('two views placed');
      const tree = (await call('layout.get', FULL)).result!.tree as unknown;

      // Both views off the screen until what they left is past the time unused and the collector has looked twice since;
      // the timeline is still drawn meanwhile.
      const without = await call('layout.set', { kind: 'timeline' });
      expect(without.ok, JSON.stringify(without)).toBe(true);
      await drawnCleanly('benches off the screen');
      await page.waitForTimeout(collector.unusedMs + 2 * collector.everyMs);

      // Back as they were: both drawn, and nothing the device refused.
      const back = await call('layout.set', tree);
      expect(back.ok, JSON.stringify(back)).toBe(true);
      await drawnCleanly('benches shown again');
      // A frame the device drops is dropped whole: give it some frames to do so, then look again.
      await page.waitForTimeout(1000);
      await drawnCleanly('a second after');
      await expect(page.locator('.console')).not.toHaveAttribute('data-hud-errors');
      expect(faults).toEqual([]);
      const regions = JSON.parse((await page.locator('.console').getAttribute('data-regions'))!) as { sites: Array<{ benches: Array<{ x: number; y: number; w: number; h: number }> }> };
      expect(regions.sites[0]!.benches).toHaveLength(2);
      // At the page's own scale: the rectangles are in its pixels, and a display at twice its density gives twice as many.
      const screen = (await page.screenshot({ scale: 'css', timeout: pictureMs })).toString('base64');
      await shot(page, `05-bench-shown-again-${backend}.png`);
      for (const bench of regions.sites[0]!.benches) {
        // oxlint-disable-next-line no-await-in-loop
        const drawn = await regionOf(app, screen, { x: bench.x + 8, y: bench.y + 40, w: bench.w - 16, h: bench.h - 56 });
        expect(drawn.spread, JSON.stringify(bench)).toBeGreaterThan(3);
      }
    } finally {
      await app.close();
      station.stop();
    }
  });
}

// Where a robot stood, on its bench or in a tile of its own, was decided once, as it was described, from the layout of
// that moment: a robot described with its bench on the screen had an empty tile, and one described without stayed out
// of the bench added later.
test('a robot stands wherever the tree places it now: in a tile after the bench, and on a bench added after it was described', async () => {
  drawsMuch();
  const station = await startStation(1, 'rich', { MOCK_ARM_SOURCE: 'bus', MOCK_DEVICES_DIR: path.join(packageRoot, '..', 'station-viewer', 'public') });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { url, token } = JSON.parse(fs.readFileSync(file, 'utf8')) as { url: string; token: string };
    const call = (method: string, params: unknown = null): Promise<{ ok: boolean; result?: Record<string, any>; error?: { message: string } }> =>
      fetch(`${url}/rpc`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) }).then((response) => response.json());
    const site = async (): Promise<Record<string, any>> => (await call('console.describe', FULL)).result!.sites[0];
    await expect.poll(async () => (await site()).robots.length, { timeout: 30_000 }).toBeGreaterThan(0);
    const { id: siteId, robots } = await site();
    const key = robots[0].key as string;
    const settled = async (when: string): Promise<void> => {
      const answer = await call('console.wait', { timeout: drawS });
      expect(answer.result, `${when}: ${JSON.stringify(answer)}`).toMatchObject({ done: true, still: [] });
    };
    // Described with the default tree's bench on the screen, it stands there; then the tree puts it in a tile alone.
    await settled('on the bench');
    const tiled = await call('layout.set', { column: [{ kind: 'robot', key }, { kind: 'timeline' }] });
    expect(tiled.ok, JSON.stringify(tiled)).toBe(true);
    await settled('in a tile');
    const regions = JSON.parse((await page.locator('.console').getAttribute('data-regions'))!) as { robots: Array<{ x: number; y: number; w: number; h: number }> };
    expect(regions.robots).toHaveLength(1);
    const tile = regions.robots[0]!;
    // The robot is drawn in the middle of its tile; an empty tile there is the dark floor alone.
    const middle = await regionOf(app, (await page.screenshot({ scale: 'css', timeout: pictureMs })).toString('base64'), { x: tile.x + tile.w * 0.4, y: tile.y + tile.h * 0.15, w: tile.w * 0.2, h: tile.h * 0.7 });
    expect(middle.spread, 'the tile shows its robot').toBeGreaterThan(3);

    // Hidden on the bench and shown again, it is forgotten and described afresh, now with no bench on the screen.
    expect((await call('bench.set', { thing: key, hidden: true })).ok).toBe(true);
    await expect.poll(async () => (await site()).robots[0].hidden, { timeout: 10_000 }).toBe(true);
    await settled('hidden');
    // Its tile is still in the tree, and shows nothing now. The tree's drawing says so on the panel's own line, with why,
    // and it is among what is wrong on the screen, by the panel's name: a picture of an empty tile says neither.
    const emptied = await call('layout.get');
    expect(emptied.ok, JSON.stringify(emptied)).toBe(true);
    const tileLine = (emptied.result!.words as string).split('\n').find((line) => line.trimStart().startsWith(`robot ${key}`));
    expect(tileLine, emptied.result!.words).toMatch(/\[\d+ × \d+\] {2}shows nothing: the site shows no robot /);
    expect(tileLine, emptied.result!.words).toContain(`shows nothing: the site shows no robot ${key}`);
    expect(emptied.result!.words).toContain(`\n- panel robot ${key} shows nothing: the site shows no robot ${key}`);
    expect(emptied.result!.wrong, JSON.stringify(emptied)).toContainEqual({ site: siteId, panel: `robot ${key}`, said: `panel robot ${key} shows nothing: the site shows no robot ${key}` });
    // The summary keeps whether the tree is the one made from what is connected, and leaves the tree itself to the full answer.
    expect(emptied.result!.default).toBe(false);
    expect(emptied.result).not.toHaveProperty('tree');
    expect((await call('bench.set', { thing: key, hidden: false })).ok).toBe(true);
    await expect.poll(async () => (await site()).robots[0].hidden, { timeout: 10_000 }).toBe(false);
    await settled('described again, in its tile');
    // A bench put on the screen after it: the robot is on it.
    const benched = await call('layout.set', { column: [{ kind: 'bench' }, { kind: 'timeline' }] });
    expect(benched.ok, JSON.stringify(benched)).toBe(true);
    await settled('on a bench added later');
    const seen = await call('views.visibility', { view: 'default', samples: 4 });
    expect(seen.ok, JSON.stringify(seen)).toBe(true);
    expect((seen.result!.objects as Array<{ id: string }>).map((object) => object.id), JSON.stringify(seen)).toContain(`${siteId}:${key}`);
    // The view's camera is told to look at a link of the robot, each by its name: the robot as the screen names it, the link
    // as its description does. Both are found on the bench, and the screen comes to rest there without a fault.
    const closeUp = await call('views.camera', { orbit: { points: [{ azimuth: 30, elevation: 20, target: { robot: robots[0].label, link: 'gripperframe' } }] } });
    expect(closeUp.ok, JSON.stringify(closeUp)).toBe(true);
    expect(closeUp.result!.problems, JSON.stringify(closeUp)).toEqual([]);
    await settled('looking at a link');
    await expect(page.locator('.console')).not.toHaveAttribute('data-hud-errors');

    // A station camera on the arm's gripper: its frustum is drawn from where it is, with the field of view it was drawn
    // with said, and what was assumed of it; and the view stands at it and looks through it, as the arm carries it. The
    // screen settles with neither, and without a word from the graphics device.
    // First on a stand at the bench's front right corner, looking down at the arm, its top up: the cone is plain from the
    // bench's own view, and the picture through it level. (A place that says only its front is turned from facing +z the
    // shortest way, which rolls a camera looking down a diagonal; the view through it shows that roll, as the camera would.)
    const camera = (await call('bench.describe', FULL)).result!.cameras[0] as { key: string; label: string };
    const stood = await call('bench.place', { thing: camera.label, at: { x: 0.45, y: 0.4, z: 0.45 }, front: { x: -0.45, y: -0.25, z: -0.45 }, up: { x: -0.24, y: 0.87, z: -0.24 } });
    expect(stood.ok, JSON.stringify(stood)).toBe(true);
    await settled('a camera on a stand');
    const coned = await call('views.view', { view: 'default', frustums: [camera.label] });
    expect(coned.ok, JSON.stringify(coned)).toBe(true);
    expect(coned.result!.receipt.changed, JSON.stringify(coned)).toContainEqual({
      site: siteId,
      view: 'default',
      said: expect.stringMatching(new RegExp(`^draws station camera ${camera.label}'s frustum 60° across and [\\d.]+° down \\((the shape of its \\d+ × \\d+ frames|4:3, as it has shown no frame yet)\\); the 60° across is assumed: `)),
    });
    await settled('the camera\'s frustum drawn');
    await call('views.camera', { orbit: 'overview' });
    await settled('the bench taken in whole');
    await shot(page, '10-a-station-camera-frustum.png');
    const through = await call('views.camera', { through: camera.label });
    expect(through.ok, JSON.stringify(through)).toBe(true);
    expect(through.result!.receipt, JSON.stringify(through)).toMatchObject({
      doneAtMs: through.result!.receipt.atMs,
      // The view was drawing that camera's frustum, and now stands at it: it draws none of it, and the call that brought
      // that about says so, though it named no frustum. A frustum that stopped being drawn without a word was once the
      // way a view came to show nothing of what it was asked for.
      changed: [
        { site: siteId, view: 'default', camera: 'main', said: expect.stringContaining(`looks through main, which stands at station camera ${camera.label} and looks the way it looks, seeing 60° across and `) },
        {
          site: siteId,
          view: 'default',
          said: `draws no frustum for ${JSON.stringify(camera.label)}: default looks through station camera ${camera.label}: a view never draws its own frustum, which is the whole of what it shows`,
        },
      ],
    });
    expect((await call('console.describe')).result!.wrong, 'a frustum asked for and not drawn is among what is wrong').toContainEqual(
      expect.objectContaining({ site: siteId, said: expect.stringContaining(`view default draws no frustum for ${JSON.stringify(camera.label)}: default looks through station camera ${camera.label}`) }),
    );
    await settled('looking through the camera');
    // What the view has in frame is from the camera's lens, once, and it says so: a view whose camera's robot was not drawn
    // would walk its orbit, and say nothing of the station camera.
    const sees = await call('views.visibility', { view: 'default', samples: 8 });
    expect(sees.result, JSON.stringify(sees)).toMatchObject({ samples: 1, through: camera.key });
    await shot(page, '10-through-a-station-camera.png');
    // On the gripper, it goes where the arm takes it, and the view with it.
    const mounted = await call('bench.place', { thing: camera.label, on: robots[0].label, link: 'gripperframe', front: { x: 0, y: -1, z: 0 } });
    expect(mounted.ok, JSON.stringify(mounted)).toBe(true);
    await settled('looking through the camera on the gripper');
    expect((await call('views.visibility', { view: 'default' })).result, 'through the gripper').toMatchObject({ samples: 1, through: camera.key });
    await shot(page, '10-through-the-gripper.png');
    await expect(page.locator('.console')).not.toHaveAttribute('data-hud-errors');
  } finally {
    await app.close();
    station.stop();
  }
});

test('a camera is fixed to a link of an arm through the link, and the arm is read off its servo bus as a real one is', async () => {
  // The arm comes from its bus, with every servo's registers: the bench reads it for what it is, poses it from its servos,
  // and knows its links, so a mount naming another is refused. The HUD draws the camera on the bench without a fault.
  const station = await startStation(1, 'rich', { MOCK_ARM_SOURCE: 'bus' });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  const faults: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /HUD/.test(message.text())) {
      faults.push(message.text());
    }
  });
  page.on('pageerror', (error) => faults.push(`pageerror: ${String(error)}`));
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    // The window changes size as the console starts, while its HUD is still being made: a window manager restoring its size does the same.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1500, 950));
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    // The HUD's canvas is the window's size at the window's scale. While it was starting there was nothing to tell of the
    // resize, and it kept the size the window had had: the screen was laid out for the window and drawn stretched into it.
    const canvasFits = async (): Promise<boolean> =>
      page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('canvas.hud');
        return canvas !== null && canvas.width === Math.round(innerWidth * devicePixelRatio) && canvas.height === Math.round(innerHeight * devicePixelRatio);
      });
    await expect.poll(canvasFits, { timeout: 10_000 }).toBe(true);
    await shot(page, '07-camera-on-an-arm.png');
    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { url, token } = JSON.parse(fs.readFileSync(file, 'utf8')) as { url: string; token: string };
    const call = (method: string, params: unknown = null): Promise<{ ok: boolean; result?: Record<string, any>; error?: { message: string; problems?: string[] } }> =>
      fetch(`${url}/rpc`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) }).then((response) => response.json());

    // The arm on its bus is a follower (12 V), with the links of its description.
    const armKnown = async (): Promise<string[] | undefined> => (await call('bench.describe', FULL)).result?.robots[0]?.links;
    await expect.poll(armKnown, { timeout: 20_000 }).toContain('gripperframe');
    const said = (await call('bench.describe', FULL)).result!;
    const arm = said.robots[0];
    expect(arm).toMatchObject({ model: 'so101', role: 'follower' });
    expect(said.cameras).toHaveLength(1);
    expect(said.cameras[0]).toMatchObject({ place: null });
    expect(said.notes.map((note: { text: string }) => note.text)).toContainEqual(expect.stringContaining('nothing says where Camera 1 is'));

    const camera = said.cameras[0].key;
    const refused = await call('bench.place', { thing: camera, on: arm.key, link: 'wristy' });
    expect(refused.ok).toBe(false);
    expect(refused.error!.message, JSON.stringify(refused)).toContain(`has no link "wristy"; its links are base, baseframe, shoulder, upper_arm, lower_arm, wrist, gripper, gripperframe, moving_jaw_so101_v1`);
    // The camera and the arm are named as the screen names them, by their labels; the bench keeps each by its key.
    // What the camera is called is one verb, and where it is another: a station camera is a thing of the bench as a robot is.
    const renamed = await call('bench.set', { thing: said.cameras[0].label, label: 'Wrist' });
    expect(renamed.ok, JSON.stringify(renamed)).toBe(true);
    // The receipt names the camera it altered, by the label it has now; where the camera is now is read off the bench.
    expect(renamed.result!.receipt, JSON.stringify(renamed)).toMatchObject({ by: 'agent', changed: [{ camera: 'Wrist', said: 'label is now "Wrist"' }] });
    const mounted = await call('bench.place', { thing: 'Wrist', on: arm.label, link: 'gripperframe', front: { x: 0, y: -1, z: 0 } });
    expect(mounted.ok, JSON.stringify(mounted)).toBe(true);
    expect(mounted.result!.receipt, JSON.stringify(mounted)).toMatchObject({ by: 'agent', changed: [{ camera: 'Wrist', said: expect.stringContaining('place is now ') }] });
    const cameraNow = async (): Promise<Record<string, any>> => (await call('bench.describe', FULL)).result!.cameras[0];
    expect(await cameraNow()).toMatchObject({
      label: 'Wrist',
      place: { on: arm.key, link: 'gripperframe', at: { x: 0, y: 0, z: 0 }, front: { x: 0, y: -1, z: 0 } },
      origins: { label: 'config', place: 'config' },
    });
    // The bench is on the screen for the camera to be drawn in, with the camera's tile beside it.
    await page.waitForTimeout(1500);
    const regionsOn = async (): Promise<{ bench: unknown; cameras: unknown[] }> => {
      const regions = JSON.parse((await page.locator('.console').getAttribute('data-regions')) ?? 'null');
      return { bench: regions?.sites[0]?.bench, cameras: regions?.cameras };
    };
    const shown = await regionsOn();
    expect(shown.bench).not.toBeNull();
    expect(shown.cameras).toHaveLength(1);

    const stood = await call('bench.place', { thing: camera, at: { x: 1.1, y: 0.5, z: 0.7 }, front: { x: -1.1, y: -0.5, z: -0.7 } });
    expect(stood.ok, JSON.stringify(stood)).toBe(true);
    expect(await cameraNow()).toMatchObject({ place: { on: 'bench', link: null, at: { x: 1.1, y: 0.5, z: 0.7 } }, origins: { place: 'config' } });
    await page.waitForTimeout(1500);
    expect((await regionsOn()).bench).not.toBeNull();
    // All taken back, each by going to the number before it: off the bench and onto the arm again, and then to a camera nowhere and called as it was.
    const onArmAgain = await call('console.restore', { to: stood.result!.receipt.change - 1 });
    expect(onArmAgain.ok, JSON.stringify(onArmAgain)).toBe(true);
    expect(await cameraNow()).toMatchObject({ label: 'Wrist', place: { on: arm.key, link: 'gripperframe' } });
    const undone = await call('console.restore', { to: renamed.result!.receipt.change - 1 });
    // What was said of the site's bench is back, and the receipt names every change that altered it since: the naming, the two placings, and the restore between.
    expect(undone.result!.receipt.changed, JSON.stringify(undone)).toEqual([
      {
        site: expect.any(String),
        said: expect.stringMatching(/^what is said of its bench is back (as found|as after change \d+); altered since by change \d+ \(the agent\), change \d+ \(the agent\), change \d+ \(the agent\) and change \d+ \(the agent\)$/),
      },
    ]);
    expect(undone.result!.receipt.changed[0].said).toContain(
      `change ${renamed.result!.receipt.change} (the agent), change ${mounted.result!.receipt.change} (the agent), change ${stood.result!.receipt.change} (the agent) and change ${onArmAgain.result!.receipt.change} (the agent)`,
    );
    expect(await cameraNow()).toMatchObject({ label: 'Camera 1', place: null, origins: { label: 'default', place: 'default' } });
    await page.waitForTimeout(1000);
    // The HUD said nothing of a command it could not carry while the camera went on the bench and came off it.
    expect(faults).toEqual([]);
  } finally {
    await app.close();
    station.stop();
  }
});

test('a servo\'s readings are signals, and an agent makes a component of them and places it', async () => {
  // The arm comes from its bus with every servo's registers. They are read off as signals with names of their own, a motor's
  // registers are told to an agent a bus at a time, and a component made on the way from parts that show them is placed like
  // any kind. The HUD draws it without a fault.
  const station = await startStation(1, 'rich', { MOCK_ARM_SOURCE: 'bus' });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  const faults: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /HUD/.test(message.text())) {
      faults.push(message.text());
    }
  });
  page.on('pageerror', (error) => faults.push(`pageerror: ${String(error)}`));
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    // Nothing in the frames is left unread, the bus's meta entry among them: a real station points at one in every frame.
    // The notice comes with a frame, so some frames are waited for first.
    const framesSeen = (): Promise<number> =>
      page.locator('header .number:has(small:text-is("frames"))').innerText().then((text) => Number(text.replaceAll(/\D/g, '')));
    await expect.poll(framesSeen, { timeout: 15_000 }).toBeGreaterThanOrEqual(20);
    expect(await page.evaluate(() => document.querySelector('.notices')?.textContent ?? '')).not.toContain('could not be read');

    // In the signal list, in the bench's words: by its robot, its joint and its register. The SO-101's joints are numbered in its
    // description. And it can be pinned like any other.
    await page.getByRole('button', { name: 'Signals' }).click();
    const temperature = page.locator('[data-signal-id$=".motors[1].temperature"]');
    await expect(temperature).toHaveCount(1, { timeout: 15_000 });
    await expect(temperature).toContainText('SO-101 follower joint 1 · temperature');
    await expect(page.locator('[data-signal-id$=".motors[1].voltage"]')).toContainText('SO-101 follower joint 1 · voltage');
    // Named by what they are, not by their place in a list: one row for one reading, however the station orders its motors.
    await expect(page.locator('[data-signal-id*="motors["][data-signal-id$=".temperature"]')).toHaveCount(6);
    await temperature.click();
    await expect(temperature).toHaveAttribute('data-pinned', 'true');
    await page.getByRole('button', { name: 'Signals' }).click();

    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { url, token } = JSON.parse(fs.readFileSync(file, 'utf8')) as { url: string; token: string };
    const call = (method: string, params: unknown = null): Promise<{ ok: boolean; result?: Record<string, any>; error?: { message: string; problems?: string[] } }> =>
      fetch(`${url}/rpc`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) }).then((response) => response.json());

    // Told of a bus at a time, apart from the station's own signals.
    const siteSaid = async (): Promise<Record<string, any>> => {
      const said = await call('console.describe', FULL);
      return said.result!.sites[0];
    };
    const servosKnown = async (): Promise<number | undefined> => (await siteSaid()).servos?.[0]?.motors?.length;
    await expect.poll(servosKnown, { timeout: 10_000 }).toBe(6);
    const said = await siteSaid();
    expect(said.signals.some((signal: { id: string }) => signal.id.includes('buses['))).toBe(false);
    expect(said.servos).toHaveLength(1);
    expect(said.servos[0].robot).toBe(said.robots[0].key);
    expect(said.servos[0].motors.map((motor: { id: number }) => motor.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(said.servos[0].motors[0].fields).toEqual(['position', 'place', 'goal', 'speed', 'current', 'voltage', 'temperature']);
    // The lane the person pinned is told by its signal's id, which a call takes, and by what the lane shows.
    expect(said.lanes, JSON.stringify(said.lanes)).toContainEqual(
      expect.objectContaining({ id: expect.stringMatching(/\.motors\[1\]\.temperature$/), label: `${said.robots[0].label} joint 1 · temperature` }),
    );

    // Made on the way, and placed under the bench: it has the room its kind asks for.
    const defined = await call('component.define', {
      name: 'servo-panel',
      what: "One arm's servos: how warm each is",
      of: 'robot',
      min: { w: 240, h: 220 },
      parts: { row: [{ bars: { bus: '$key', field: 'temperature', min: 20, max: 80 } }, { table: { bus: '$key', fields: ['current', 'voltage'] } }] },
    });
    expect(defined.ok, JSON.stringify(defined)).toBe(true);
    const arm = said.robots[0].key;
    const placed = await call('layout.place', { kind: 'servo-panel', key: arm, beside: 'bench', side: 'below' });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    const panel = async (): Promise<{ w: number; h: number } | null> =>
      page.evaluate(
        (key) =>
          JSON.parse(document.querySelector('.console')?.getAttribute('data-regions') ?? 'null')
            ?.placed?.find((at: { component: { kind: string; key?: string } }) => at.component.kind === 'servo-panel' && at.component.key === key)
            ?.rect ?? null,
        arm,
      );
    // It grows into its place from its middle, as every component does: measured once it has arrived.
    await expect
      .poll(
        async () => Math.round((await panel())?.h ?? 0),
        { timeout: 5000 },
      )
      .toBeGreaterThanOrEqual(220);
    await page.waitForTimeout(1000);
    await shot(page, '08-servo-panel.png');
    expect(faults).toEqual([]);

    // Not while it is on the screen; then away, and nothing half-made left to place.
    expect((await call('component.remove', { name: 'servo-panel' })).ok).toBe(false);
    expect((await call('layout.reset')).ok).toBe(true);
    const gone = await call('component.remove', { name: 'servo-panel' });
    expect(gone.ok).toBe(true);
    expect((await call('library.list', FULL)).result!.kinds.map((kind: { kind: string }) => kind.kind)).toEqual(['bench', 'robot', 'camera', 'thermal', 'recordings', 'signals', 'timeline']);
  } finally {
    await app.close();
    station.stop();
  }
});

test('opens straight onto the station it is started on, and says so where that is not an address', async () => {
  // `COCKPIT_STATION` at start (or `--station <address>`) is how the console is launched on a station: no form in between.
  const station = await startStation();
  const { app, page } = await launch({ COCKPIT_STATION: station.url });
  try {
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    expect(await page.getByRole('heading', { level: 1 }).count()).toBe(0);
  } finally {
    await app.close();
    station.stop();
  }
  // Not an address: the form is shown with it filled in, and says what is wrong.
  const { app: second, page: form } = await launch({ COCKPIT_STATION: 'not a station' });
  try {
    await expect(form.getByRole('heading', { level: 1 })).toHaveText('Connect to a station');
    await expect(form.getByLabel('Station address')).toHaveValue('not a station');
  } finally {
    await second.close();
  }
});

test('the agent link is on by default, and off where the app is started with COCKPIT_AGENT=0', async () => {
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '0' });
  try {
    // The page knows of no link: the preload exposed none. And nothing listens for an agent.
    expect(await page.evaluate(() => 'agent' in ((window as unknown as { cockpit?: object }).cockpit ?? {}))).toBe(false);
    // The card is still on the first screen, and says the link is off.
    await expect(page.getByText('The agent link is off.')).toBeVisible();
    await expect.poll(() => fs.existsSync(path.join(userData, 'agent.json')), { timeout: 1500 }).toBe(false);
    await expect.poll(() => fs.existsSync(path.join(userData, 'agent.token')), { timeout: 1500 }).toBe(false);
    // With no agent to work while nobody looks, the page rests where its window cannot be seen, as any page does: only with the link does it draw on.
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.backgroundThrottling)).toBe(true);
    // No tray: nothing to keep the console for, so closing the window closes it, as it always did.
    expect(await page.evaluate(() => 'tray' in ((window as unknown as { cockpit?: object }).cockpit ?? {}))).toBe(false);
    if (process.platform === 'darwin') {
      // macOS keeps the app after its last window, as any app there does; elsewhere it quits, and there is nothing left to ask.
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
      await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(0);
    }
  } finally {
    await app.close();
  }
});

test('closing the window keeps the console for its agents, in the tray, and quitting ends it', async () => {
  const station = await startStation();
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' }, ['--station', station.url]);
  // Playwright may dispose its Electron handle as soon as the Linux window closes.
  const child = app.process();
  try {
    // The tray's pictures as the main process gets them from the page.
    await app.evaluate(({ ipcMain }) => {
      const kept: unknown[] = [];
      (globalThis as unknown as { trayPictures: unknown[] }).trayPictures = kept;
      ipcMain.on('cockpit:tray', (_event, picture: unknown) => kept.push(picture));
    });
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { start, token, mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { start: string; token: string; mcp: { url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-tray', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    type Answer = { isError?: boolean; content: Array<{ type: string; text?: string }> };
    expect(((await client.callTool({ name: 'console_describe', arguments: {} })) as Answer).isError).toBeFalsy();

    // The tray says what the console is doing: its station connected, the agent that just called by the name it gave, and Motion off.
    // Read in the main process, where the pictures are: their bytes counted there.
    const lastPicture = (): Promise<{ shape: string; tooltip: string; labels: string[]; bytes: number[] } | null> =>
      app.evaluate(() => {
        type Row = { kind: 'item'; label: string } | { kind: 'separator' };
        const last = (globalThis as unknown as { trayPictures: Array<{ shape: string; tooltip: string; menu: Row[]; icon: { x1: Uint8Array; x2: Uint8Array } }> }).trayPictures.at(-1);
        return last === undefined
          ? null
          : { shape: last.shape, tooltip: last.tooltip, labels: last.menu.flatMap((row) => (row.kind === 'item' ? [row.label] : [])), bytes: [last.icon.x1.length, last.icon.x2.length] };
      });
    await expect.poll(async () => (await lastPicture())?.tooltip, { timeout: 10_000 }).toBe('NormaCore Cockpit · 1 station · 1 agent · motion off');
    const picture = (await lastPicture())!;
    expect(picture.shape).toBe(process.platform === 'darwin' ? 'bar' : 'square');
    // A picture at the screen's scale and one at twice it, the second the larger.
    expect(picture.bytes[0]).toBeGreaterThan(0);
    expect(picture.bytes[1]).toBeGreaterThan(picture.bytes[0]!);
    const labels = picture.labels;
    expect(labels[0]).toBe(`Copy agent URL — ${start}`);
    expect(labels).toContain('Stations, all connected');
    expect(labels.some((label) => label.startsWith('cockpit-e2e-tray · '))).toBe(true);
    expect(labels).toContain('Motion: off');
    expect(labels.slice(-2)).toEqual(['Show console', 'Quit NormaCore Cockpit']);

    // What the menu chooses that only the page can do is handed to it: here, the Agent drawer opens.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.send('cockpit:tray-action', { do: 'open', drawer: 'agent' }));
    await expect(page.getByLabel('Agent URL', { exact: true })).toHaveValue(start);

    if (process.platform === 'linux') {
      // On Linux, where an app cannot tell whether its tray is shown, closing the window quits, as it always did.
      const gone = new Promise<void>((resolve) => child.once('exit', () => resolve()));
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
      await gone;
      // Its server went with the app.
      await client.close().catch(() => {});
      return;
    }
    // Closed, the window hides: the console goes on, and its link answers, with a picture of the screen and with its guide.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => ({ visible: window.isVisible(), destroyed: window.isDestroyed() })))).toEqual([{ visible: false, destroyed: false }]);
    const pictured = (await client.callTool({ name: 'screenshot', arguments: { scale: 0.25 } })) as Answer;
    expect(pictured.isError, pictured.content[0]?.text).toBeFalsy();
    expect(pictured.content.some((part) => part.type === 'image')).toBe(true);
    const guide = await fetch(start);
    expect(guide.status).toBe(200);
    expect(await guide.text()).not.toContain(token);
    await client.close();
  } finally {
    // Playwright quits the app as its menu does: a hidden window is closed then, not hidden again, and the app ends. An app that ended already is not asked.
    if (child.exitCode === null && child.signalCode === null) {
      await app.close();
    }
    station.stop();
  }
});

test('the first screen gives a coding agent the URL, and an agent attaches and removes a station', async () => {
  const station = await startStation();
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  try {
    // The first screen has the agent card before any station is attached, with the same URL the link wrote.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Connect to a station');
    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { guide, start, token, mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { guide: string; start: string; token: string; mcp: { url: string; headers: Record<string, string> } };
    await expect(page.getByLabel('Agent URL', { exact: true })).toHaveValue(start);
    // The agent card is only the URL that holds no key; what the agent can do, the MCP details and the URL with the key wait.
    await expect(page.getByText('Your agent can')).toHaveCount(0);
    await expect(page.getByLabel('MCP endpoint')).toHaveCount(0);
    await expect(page.getByLabel('Agent link URL with the key')).toHaveCount(0);
    await shot(page, '15-agent-first-screen.png');
    await page.getByRole('button', { name: 'Show MCP info' }).click();
    await expect(page.getByLabel('MCP endpoint')).toHaveValue(mcp.url);
    await expect(page.getByLabel('Agent link URL with the key')).toHaveValue(guide);

    // The URL returns the API description and how to connect, with no header, and holds no key; the other is the key.
    const instruction = await fetch(start);
    expect(instruction.status).toBe(200);
    const text = await instruction.text();
    expect(text).toContain('sites_add');
    expect(text).toContain(mcp.url);
    expect(text).not.toContain(token);
    expect(text).not.toContain('<!doctype html>');
    expect(await (await fetch(guide)).text()).toContain(token);

    // An MCP client uses the entry the page tells, and attaches a station from the empty console.
    const client = new Client({ name: 'cockpit-e2e-first-screen', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    const added = (await client.callTool({ name: 'sites_add', arguments: { address: station.url } })) as { content: { type: string; text?: string }[]; isError?: boolean };
    expect(added.isError).toBeUndefined();
    // The change in a sentence, then its receipt as JSON: the site attached is named in it, by the id it is known by.
    const addedText = added.content[0]!.text!;
    const attached = (jsonIn(addedText).receipt.changed as Array<{ site: string; said: string }>).find((one) => one.said.startsWith('attached, at'))!;
    expect(attached.said, addedText).toBe(`attached, at ${station.url}`);
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });

    // The bar keeps the card, with the same URL.
    await page.getByRole('button', { name: 'Agent' }).click();
    await expect(page.getByLabel('Agent URL', { exact: true })).toHaveValue(start);
    await shot(page, '16-agent-console.png');

    // Taking the site out returns the console to the first screen; the link is still there.
    const described = (await client.callTool({ name: 'console_describe' })) as { content: { text?: string }[] };
    const site = jsonIn(described.content[0]!.text!).sites[0] as { id: string };
    expect(site.id).toBe(attached.site);
    const removed = (await client.callTool({ name: 'sites_remove', arguments: { site: site.id } })) as { isError?: boolean };
    expect(removed.isError).toBeUndefined();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Connect to a station', { timeout: 20_000 });
  } finally {
    await app.close();
    station.stop();
  }
});

test('a person allows agent motion for a site, and the agent lists its servos and is refused until then', async () => {
  // The arm is reported through its servo bus, with every motor's registers, as a real station reports one, and its
  // description is served with the station's files: an angle is said by it. The sample station's arm does not obey a
  // command, so nothing here moves a joint: what is checked of names and degrees is what is said and what is refused.
  const station = await startStation(1, 'rich', { MOCK_ARM_SOURCE: 'bus', MOCK_DEVICES_DIR: path.join(packageRoot, '..', 'station-viewer', 'public') });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });

    // The agent's entry is on, and its tools are the console's.
    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { mcp: { url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-motion', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    type Answer = { isError?: boolean; content: { type: string; text?: string }[] };
    const call = async (name: string, args?: Record<string, unknown>): Promise<Answer> => (await client.callTool({ name, arguments: args })) as Answer;
    const says = (answer: Answer): string => answer.content[0]?.text ?? '';
    // A tool whose result has words puts them before the JSON; read the JSON from its first brace.
    const jsonOf = (answer: Answer): Record<string, any> => jsonIn(says(answer));
    const described = await call('console_describe');
    const site = jsonOf(described).sites[0] as { id: string };

    // Motion is off, but every bus and motor is listed: the six servos of the arm on its adapter.
    const listed = await call('servos_list', FULL);
    const state = jsonOf(listed) as { sites: { motion: string; buses: { serial: string; motors: { id: number; position: number }[] }[] }[] };
    expect(state.sites[0]!.motion).toBe('off');
    expect(state.sites[0]!.buses[0]!.serial).toBe('usb-serial-A');
    expect(state.sites[0]!.buses[0]!.motors.map((motor) => motor.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(typeof state.sites[0]!.buses[0]!.motors[0]!.position).toBe('number');

    // The list says the arm in the bench's words beside its motors: the bus by the robot's label, and each motor by its
    // joint's name, which way more ticks move it on the bench, and its angle by the description once the console has read
    // that off the station's files to draw the arm.
    type Listed = { label: string; motors: { id: number; joint: number; name: string; turns: string; byDescription: { angleDeg?: number; bottomDeg?: number; topDeg?: number; why?: string } }[] };
    const armListed = async (): Promise<Listed> => jsonOf(await call('servos_list', FULL)).sites[0].buses[0];
    await expect.poll(async () => typeof (await armListed()).motors[0]?.byDescription?.angleDeg, { timeout: 20_000 }).toBe('number');
    await expect.poll(async () => (await armListed()).motors[0]?.turns, { timeout: 20_000 }).toMatch(/^more ticks /);
    const inWords = await call('servos_list', FULL);
    const arm = jsonOf(inWords).sites[0].buses[0] as Listed;
    expect(arm.label).toBe(jsonOf(await call('console_describe', FULL)).sites[0].robots[0].label);
    // The SO-101's joints are numbered in its description, so each is named by its number, written as text.
    expect(arm.motors.map((motor) => [motor.id, motor.joint, motor.name])).toEqual([1, 2, 3, 4, 5, 6].map((id) => [id, id, String(id)]));
    // Which way is said in the robot's own directions, from the pose it stands in now: what more ticks do on the bench.
    for (const motor of arm.motors) {
      expect(motor.turns, JSON.stringify(motor)).toMatch(/^more ticks (and degrees|\(fewer degrees\)) (turn|tip) the \S+ .+, from where it stands now$/);
      expect(typeof motor.byDescription.angleDeg, JSON.stringify(motor)).toBe('number');
    }
    // The first joint turns the arm about the robot's up, which way whatever the arm's pose; it goes 110° either way by
    // the description, and its servo's range is laid over that.
    const first = arm.motors[0]!;
    expect(first.turns).toBe("more ticks and degrees turn the shoulder and all it carries to the robot's right (clockwise seen from above), from where it stands now");
    expect(first.byDescription).toMatchObject({ bottomDeg: -110, topDeg: 110 });
    expect(Math.abs(first.byDescription.angleDeg!)).toBeLessThanOrEqual(110.01);
    expect(says(inWords)).toContain(`\n  ${arm.label}, on bus usb-serial-A:\n`);
    expect(says(inWords)).toMatch(
      /\n {4}joint 1: \d+ ticks, -?\d+\.\d° by the description; (holding|free); more ticks and degrees turn the shoulder and all it carries to the robot's right \(clockwise seen from above\), from where it stands now; it goes from -110\.0° to 110\.0° by the description\n/,
    );

    // Every read is narrowed the same way, and answers a summary where no detail is asked. The servos of one robot: its
    // site, the robot with its bus, and a line a joint, as an agent reads them over MCP; then what is wrong with it, or
    // that nothing is, and beside the words only what that is about.
    const ofArm = says(await call('servos_list', { site: site.id, robot: arm.label }));
    const armLines = ofArm.split('\n');
    expect(armLines[0], ofArm).toMatch(new RegExp(`^site ${site.id} \\(.+\\): motion off; station connected; readings \\d+ ms old`));
    // Where every joint holds, or every one is free, the robot's header says it once and the lines do not.
    expect(armLines[1], ofArm).toMatch(new RegExp(`^  ${arm.label}, bus usb-serial-A, 6 servos(, all (holding|free))?; angles by the description, ways the robot's as it stands now:$`));
    const alike = /, all (holding|free);/.test(armLines[1]!);
    expect(armLines.slice(2, 8), ofArm).toEqual(
      [1, 2, 3, 4, 5, 6].map((joint) => expect.stringMatching(new RegExp(`^ {4}joint ${joint}: \\d+ ticks, -?\\d+\\.\\d°${alike ? '' : '; (holding|free)'}; more ticks (turn|tip|roll) \\S.*$`))),
    );
    // The first joint's line says its turning in a few words.
    expect(armLines[2], ofArm).toMatch(/; more ticks turn it right$/);
    expect(armLines[8], ofArm).toContain(` with ${arm.label} on site ${site.id}`);
    expect(Object.keys(jsonIn(ofArm)).sort(), ofArm).toEqual(['console', 'wrong']);
    expect(ofArm.length, ofArm).toBeLessThan(2000);
    // One joint of it: that joint's line under its robot's header, which has no other joint to say a torque once for, and none of its neighbours'.
    const ofJoint = says(await call('servos_list', { site: site.id, robot: arm.label, joint: first.name }));
    expect(ofJoint.split('\n').slice(1, 3), ofJoint).toEqual([
      `  ${arm.label}, bus usb-serial-A, 6 servos; angles by the description, ways the robot's as it stands now:`,
      expect.stringMatching(/^ {4}joint 1: \d+ ticks, -?\d+\.\d°; (holding|free); more ticks turn it right$/),
    ]);
    expect(ofJoint).not.toContain('joint 2:');
    expect(ofJoint).toContain(` with ${arm.label}'s joint 1 on site ${site.id}`);
    expect(ofJoint.length).toBeLessThan(ofArm.length);
    // A robot or a joint that is not there is refused with what there is, as a move refuses it; and a scope a read cannot use, as an argument it does not take.
    const noRobot = await call('servos_list', { site: site.id, robot: 'Crane' });
    expect(noRobot.isError).toBe(true);
    expect(says(noRobot)).toContain(arm.label);
    const noScope = await call('library_list', { robot: arm.label });
    expect(noScope.isError).toBe(true);
    expect(says(noScope)).toContain('"library.list" takes "detail"; not "robot"');

    // The console at its three levels. The summary is a few lines that end with what is wrong: on this bench, that
    // nothing says where the station's camera is. The problems are that list alone, each with what it is about, which is
    // what a next read names. In full it is everything, many times the summary.
    const summary = says(await call('console_describe'));
    expect(summary, summary).toMatch(new RegExp(`^site ${site.id} \\(.+\\): station connected; `));
    expect(summary).toContain(`\n  robots: ${arm.label}`);
    expect(summary).toContain('\n  cameras: Camera 1');
    expect(summary).toContain('\nscreen: ');
    expect(summary).toContain('\nWhat is wrong on the console:\n');
    expect(summary).toContain('\n- nothing says where Camera 1 is: it is shown live, and is not on the bench');
    expect(Object.keys(jsonIn(summary)).sort(), summary).toEqual(['console', 'sites', 'wrong']);
    expect(summary.length, summary).toBeLessThan(2000);
    const problems = says(await call('console_describe', { detail: 'problems' }));
    expect(problems, problems).toMatch(/^What is wrong on the console:\n- /);
    expect(problems).toContain('\n- nothing says where Camera 1 is: it is shown live, and is not on the bench');
    // Each problem's sentence is said once, in the words; beside them it keeps what it is about.
    expect(jsonIn(problems).wrong, problems).toContainEqual({ site: site.id, camera: 'Camera 1' });
    expect(Object.keys(jsonIn(problems)).sort(), problems).toEqual(['console', 'wrong']);
    expect(problems.length, problems).toBeLessThan(summary.length);
    // Narrowed to the arm, the camera's problem is not the arm's: it is said to be elsewhere, with the read that lists it.
    const armProblems = says(await call('console_describe', { site: site.id, robot: arm.label, detail: 'problems' }));
    expect(armProblems, armProblems).not.toContain('nothing says where Camera 1 is');
    expect(armProblems, armProblems).toMatch(/\d+ more things? (is|are) wrong elsewhere: console\.describe with "detail": "problems" lists (it|them)\./);
    const whole = says(await call('console_describe', FULL));
    expect(jsonIn(whole).sites[0].robots[0].label).toBe(arm.label);
    expect(whole.length).toBeGreaterThan(2 * summary.length);

    // The bench in full says where each link of the arm is and which way its axes point, on the bench, at the pose the
    // arm is drawn in: unit vectors, and the same in words. The arm stands upright, so its base link's own up, which is
    // its z, is the bench's y.
    type Direction = { x: number; y: number; z: number };
    type LinkSaid = { link: string; at: Direction; x: Direction; y: Direction; z: Direction; said: string };
    const benchWhole = await call('bench_describe', { site: site.id, robot: arm.label, detail: 'full' });
    expect(benchWhole.isError, says(benchWhole)).toBeFalsy();
    const drawnArm = jsonOf(benchWhole).robots[0] as { label: string; frames: { links?: LinkSaid[]; why?: string } };
    expect(drawnArm.label).toBe(arm.label);
    expect(drawnArm.frames.why, says(benchWhole)).toBeUndefined();
    const links = drawnArm.frames.links!;
    expect(links.map((link) => link.link)).toEqual(['base', 'baseframe', 'shoulder', 'upper_arm', 'lower_arm', 'wrist', 'gripper', 'gripperframe', 'moving_jaw_so101_v1']);
    for (const link of links) {
      for (const axis of [link.x, link.y, link.z]) {
        expect(Math.hypot(axis.x, axis.y, axis.z), JSON.stringify(link)).toBeCloseTo(1, 3);
      }
      // A frame's axes are at right angles to each other.
      expect(link.x.x * link.y.x + link.x.y * link.y.y + link.x.z * link.y.z, JSON.stringify(link)).toBeCloseTo(0, 3);
      expect(link.said, JSON.stringify(link)).toMatch(/^x points [a-z, ]+, y points [a-z, ]+, z points [a-z, ]+$/);
    }
    const base = links[0]!;
    expect(base.z.x).toBeCloseTo(0, 3);
    expect(base.z.y).toBeCloseTo(1, 3);
    expect(base.z.z).toBeCloseTo(0, 3);
    expect(base.said).toContain('z points up');
    expect(links.find((link) => link.link === 'shoulder')!.at.y).toBeGreaterThan(base.at.y);
    expect(says(benchWhole)).toContain(`\n    base: origin at x ${base.at.x.toFixed(3)} m, y ${base.at.y.toFixed(3)} m, z ${base.at.z.toFixed(3)} m; ${base.said}`);

    // What a joint did lately is asked by how long ago, with no clock kept from an earlier answer: the stretch ends now.
    // The summary is its sentence with its first, last, least and most value beside it, and no samples; in full the samples too.
    const lately = (detail?: string): Promise<Answer> => call('signals_history', { site: site.id, robot: arm.label, joint: first.name, ago: 20, ...(detail === undefined ? {} : { detail }) });
    // The shape of the recording is sampled as the console starts: until it is, no moment can be found in it.
    await expect.poll(async () => (await lately()).isError === true, { timeout: 30_000 }).toBe(false);
    const recent = await lately();
    const history = jsonOf(recent);
    expect(says(recent).split('\n')[0], says(recent)).toMatch(new RegExp(`^site ${site.id}: \\d+ samples from \\d+ to \\d+, `));
    // A joint's position is given in degrees by the description beside its ticks.
    expect(says(recent).split('\n')[1]!.startsWith(`${arm.label} joint 1 (angles by the description): `), says(recent)).toBe(true);
    expect(history.signals).toHaveLength(1);
    expect(history.signals[0], says(recent)).toMatchObject({
      label: `${arm.label} joint 1`,
      unit: 'ticks',
      first: { value: expect.any(Number), valueDeg: expect.any(Number) },
      last: { value: expect.any(Number), valueDeg: expect.any(Number) },
    });
    expect(history.signals[0]).not.toHaveProperty('samples');
    // Twenty seconds back from when the answer is, and not the whole recording, which is far longer; found by the timeline's own measure, which is close and not exact.
    expect(history.console.nowMs - history.fromMs, says(recent)).toBeGreaterThan(0);
    expect(history.console.nowMs - history.fromMs, says(recent)).toBeLessThan(60_000);
    expect(history.toMs, says(recent)).toBeGreaterThan(history.console.nowMs - 10_000);
    const sampled = jsonOf(await lately('full'));
    expect(sampled.signals[0].samples).toHaveLength(sampled.samples);

    // A move is refused in words while the person has not allowed it.
    const refused = await call('servos_move', { site: site.id, bus: 'usb-serial-A', motor: 1, by: 10 });
    expect(refused.isError).toBe(true);
    expect(says(refused)).toContain('motion is not allowed');
    // So is one that names the joint in the bench's words and its step in degrees: the robot and the joint were found, and
    // what refuses it is Motion.
    const byName = await call('servos_move', { site: site.id, robot: arm.label, joint: first.name, byDeg: 2 });
    expect(byName.isError).toBe(true);
    expect(says(byName)).toContain('motion is not allowed');
    // What a call names is found before Motion is asked for, since finding it writes nothing: a joint the arm has not is
    // said with the joints it has, and an angle outside the joint's range with the range, by the description.
    const noJoint = await call('servos_move', { site: site.id, robot: arm.label, joint: 'knee', byDeg: 2 });
    expect(noJoint.isError).toBe(true);
    expect(says(noJoint)).toContain(`${arm.label}'s description has no joint "knee"; its joints are 1, 2, 3, 4, 5, 6`);
    const tooFar = await call('servos_move', { site: site.id, robot: arm.label, joint: first.name, toDeg: 720 });
    expect(tooFar.isError).toBe(true);
    expect(says(tooFar)).toContain(`${arm.label}'s joint 1 goes from -110.0° to 110.0° by the description; 720.0° is outside that`);

    // Allowing it is two steps, so a stray click cannot arm anything.
    await page.getByRole('button', { name: 'Motion' }).click();
    await expect(page.getByRole('heading', { name: 'Allow agents to move servos' })).toBeVisible();
    await page.locator(`[data-site="${site.id}"]`).getByRole('button', { name: 'Allow motion' }).click();
    await page.locator(`[data-site="${site.id}"]`).getByRole('button', { name: 'Confirm allow motion' }).click();
    await expect(page.locator(`[data-site="${site.id}"]`).getByRole('button', { name: 'Motion allowed, turn off' })).toBeVisible();

    // The agent passes the permission gate now: a motor that is not on the bus is said so, and nothing is written.
    const reached = await call('servos_move', { site: site.id, bus: 'usb-serial-A', motor: 99, by: 10 });
    expect(reached.isError).toBe(true);
    expect(says(reached)).toContain('has no motor 99');

    // Turning it off refuses the next move again.
    await page.locator(`[data-site="${site.id}"]`).getByRole('button', { name: 'Motion allowed, turn off' }).click();
    const offAgain = await call('servos_move', { site: site.id, bus: 'usb-serial-A', motor: 1, by: 10 });
    expect(offAgain.isError).toBe(true);
    expect(says(offAgain)).toContain('motion is not allowed');
    await shot(page, '17-agent-motion.png');
  } finally {
    await app.close();
    station.stop();
  }
});

test('an agent reads a Wi-Fi lamp, and sets its light once a person allows motion for the site', async () => {
  // The sample station has a Wi-Fi lamp, whose driver answers a light command as a station's does: an entry that the
  // command was taken, then the lamp's answer. Nothing here asks a servo to move.
  const station = await startStation(1, 'rich', { MOCK_LAMP: '1' });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });

    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { mcp: { url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-lamp', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    type Answer = { isError?: boolean; content: { type: string; text?: string }[] };
    const call = async (name: string, args?: Record<string, unknown>): Promise<Answer> => (await client.callTool({ name, arguments: args })) as Answer;
    const says = (answer: Answer): string => answer.content[0]?.text ?? '';
    const jsonOf = (answer: Answer): Record<string, any> => jsonIn(says(answer));
    const LAMP = '192.0.2.10';
    type Listed = { sites: { id: string; motion: string; lamps: { lamp: string; online: boolean; light: { mode: string; color: string; brightness: number; modes: string[] } | null }[] }[] };

    // The lamp is read while Motion is off, as every reading is: its address, its light, and the modes it may be asked for.
    // Its queue is read once its first entry has come, which the first live frame brings.
    await expect.poll(async () => (jsonOf(await call('lamps_list', FULL)) as Listed).sites[0]?.lamps.length, { timeout: 10_000 }).toBe(1);
    const listed = await call('lamps_list', FULL);
    expect(listed.isError, says(listed)).toBeFalsy();
    expect(says(listed)).toContain(`lamp ${LAMP}: light solid, #ffaa00, brightness 40 of 255`);
    expect(says(listed)).toContain('its modes: off, solid, breathe, rainbow');
    const before = (jsonOf(listed) as Listed).sites[0]!;
    expect(before.motion).toBe('off');
    expect(before.lamps).toMatchObject([{ lamp: LAMP, online: true, light: { mode: 'solid', color: '#ffaa00', brightness: 40, modes: ['off', 'solid', 'breathe', 'rainbow'] } }]);
    const site = before.id;
    // The console's own description says the lamp too, and finds nothing wrong with it.
    expect(says(await call('console_describe'))).toContain(`Wi-Fi lamps: ${LAMP} (light solid, #ffaa00, brightness 40 of 255)`);
    expect(jsonOf(await call('lamps_list', { detail: 'problems' })).wrong).toEqual([]);

    // A light is a command to the station: it is refused in words while the person has not allowed motion.
    const refused = await call('lamps_light', { site, mode: 'off' });
    expect(refused.isError).toBe(true);
    expect(says(refused)).toContain('motion is not allowed');
    // What a call asks is judged before Motion is asked for, since judging sends nothing: a mode the lamp has not is
    // said with the modes it has, and a way to say "off" that is no field of the call with the way that is.
    const noMode = await call('lamps_light', { site, mode: 'disco' });
    expect(noMode.isError).toBe(true);
    expect(says(noMode)).toContain(`lamp ${LAMP} has no mode "disco"; it has off, solid, breathe, rainbow`);
    const noLamp = await call('lamps_light', { site, lamp: '192.0.2.99', mode: 'off' });
    expect(noLamp.isError).toBe(true);
    expect(says(noLamp)).toContain(`there is no Wi-Fi lamp "192.0.2.99"`);
    // Nothing was sent: the light reads as it did.
    expect((jsonOf(await call('lamps_list', FULL)) as Listed).sites[0]!.lamps[0]!.light).toMatchObject({ mode: 'solid', brightness: 40 });

    // The person allows it, in two steps, where they are told what the switch lets an agent do.
    await page.getByRole('button', { name: 'Motion' }).click();
    await expect(page.getByText("allowing motion also lets an agent set that lamp's light", { exact: false })).toBeVisible();
    await page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Allow motion' }).click();
    await page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Confirm allow motion' }).click();
    await expect(page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Motion allowed, turn off' })).toBeVisible();

    // The light goes off: the answer is the lamp's own, with what the light was, and the change has a receipt.
    const off = await call('lamps_light', { site, mode: 'off' });
    expect(off.isError, says(off)).toBeFalsy();
    expect(says(off)).toContain(`the light of lamp ${LAMP} is off`);
    expect(says(off)).toContain('it was solid, #ffaa00, brightness 40 of 255');
    const wentOff = jsonOf(off);
    expect(wentOff).toMatchObject({ site, lamp: LAMP, light: { mode: 'off', color: '#ffaa00', brightness: 40 }, was: { mode: 'solid' } });
    expect(typeof wentOff.receipt?.change).toBe('number');
    // What the station reads of the lamp after is what the answer said.
    await expect.poll(async () => (jsonOf(await call('lamps_list', FULL)) as Listed).sites[0]!.lamps[0]!.light?.mode, { timeout: 10_000 }).toBe('off');

    // On again, another colour and dimmer, in one call; what is left out stays, and a light asked to be what it is makes no change.
    const on = await call('lamps_light', { site, lamp: LAMP, mode: 'solid', color: '#00AAFF', brightness: 12 });
    expect(on.isError, says(on)).toBeFalsy();
    expect(jsonOf(on)).toMatchObject({ light: { mode: 'solid', color: '#00aaff', brightness: 12 } });
    const same = await call('lamps_light', { site, brightness: 12 });
    expect(same.isError, says(same)).toBeFalsy();
    expect(says(same)).toContain(`the light of lamp ${LAMP} was already solid, #00aaff, brightness 12 of 255`);
    expect(jsonOf(same)).not.toHaveProperty('receipt');

    // The log has the two changes, as the agent's, each naming the lamp.
    const loggedAnswer = await call('console_changes', { since: (wentOff.receipt.change as number) - 1 });
    const logged = jsonOf(loggedAnswer);
    const lit = (logged.changes as { by: string; changed: { lamp?: string; said: string }[] }[]).filter((one) => one.changed.some((thing) => thing.lamp === LAMP));
    expect(lit.map((one) => one.by), says(loggedAnswer)).toEqual(['agent', 'agent']);
    expect(lit[0]!.changed[0]!.said).toContain('its light is off');

    // It is made at once or not at all, and turning Motion off refuses the next one.
    const later = await call('lamps_light', { site, mode: 'off', atMs: (logged.console.nowMs as number) + 60_000 });
    expect(later.isError).toBe(true);
    expect(says(later)).toContain('lamps.light takes no "atMs": a command to a station is made at once');
    await page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Motion allowed, turn off' }).click();
    const offAgain = await call('lamps_light', { site, mode: 'off' });
    expect(offAgain.isError).toBe(true);
    expect(says(offAgain)).toContain('motion is not allowed');
    expect((jsonOf(await call('lamps_list', FULL)) as Listed).sites[0]!.lamps[0]!.light).toMatchObject({ mode: 'solid', color: '#00aaff', brightness: 12 });
    await shot(page, '17b-agent-lamp.png');
  } finally {
    await app.close();
    station.stop();
  }
});

test('an agent reads a USB camera\'s formats, and sets, stops and starts its capture once a person allows motion', async () => {
  // The sample station has a USB camera whose driver takes a format command as a station's was read to: it copies the
  // command, writes no answer, and the camera's queue is closed and, for a format, written again from a new capture.
  const station = await startStation(1, 'rich', { MOCK_USB_CAMERA: '1' });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });

    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { mcp: { url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-camera', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    type Answer = { isError?: boolean; content: { type: string; text?: string }[] };
    const call = async (name: string, args?: Record<string, unknown>): Promise<Answer> => (await client.callTool({ name, arguments: args })) as Answer;
    const says = (answer: Answer): string => answer.content[0]?.text ?? '';
    const jsonOf = (answer: Answer): Record<string, any> => jsonIn(says(answer));
    const CAMERA = 'usb-0c45:6366-SN0001';
    type Camera = { camera: string; uniqueId: string | null; settable: boolean; recorded: boolean; state: string; disabled: boolean; activeFormat: string | null; frame: { width: number; height: number } | null; lastCommand: { mode: string; format: string | null; frameSkip: number | null; resizeTarget: number | null; outcome: string; error: string | null } | null; formats: { name: string }[] };
    type Listed = { sites: { id: string; motion: string; cameras: Camera[] }[] };
    const cameraNow = async (): Promise<Camera | undefined> => (jsonOf(await call('cameras_list', FULL)) as Listed).sites[0]?.cameras.find((one) => one.uniqueId === CAMERA);

    // The camera is read while Motion is off, as every reading is: what it captures, and the formats it may be asked for.
    await expect.poll(async () => (await cameraNow())?.state, { timeout: 10_000 }).toBe('capturing');
    const listed = await call('cameras_list', FULL);
    const before = (jsonOf(listed) as Listed).sites[0]!;
    const site = before.id;
    expect(before.cameras.find((one) => one.uniqueId === CAMERA)).toMatchObject({ settable: true, recorded: true, frame: { width: 1280, height: 720 }, activeFormat: 'MJPG 1280x720 30 fps', lastCommand: null, disabled: false });
    expect(before.cameras.find((one) => one.uniqueId === CAMERA)!.formats.map((one) => one.name)).toEqual(['MJPG 1280x720 30 fps', 'MJPG 640x480 30 fps', 'YUYV 640x480 30 fps']);
    // The sample station's other camera is no USB camera's queue, and has no format to set.
    expect(before.cameras.filter((one) => !one.settable).length).toBe(1);

    // A format is a command to the station: refused in words while the person has not allowed motion; and one the
    // camera does not offer is refused before that is asked, since judging sends nothing.
    const refused = await call('cameras_format', { site, camera: CAMERA, format: 'MJPG 640x480 30 fps' });
    expect(refused.isError).toBe(true);
    expect(says(refused)).toContain('motion is not allowed');
    const noFormat = await call('cameras_format', { site, camera: CAMERA, format: 'MJPG 1920x1080 30 fps' });
    expect(noFormat.isError).toBe(true);
    expect(says(noFormat)).toContain('offers no format "MJPG 1920x1080 30 fps"; it offers MJPG 1280x720 30 fps, MJPG 640x480 30 fps, YUYV 640x480 30 fps');
    expect((await cameraNow())!).toMatchObject({ state: 'capturing', frame: { width: 1280, height: 720 }, lastCommand: null });

    await page.getByRole('button', { name: 'Motion' }).click();
    await expect(page.getByText('It also lets an agent set the format a USB camera of the station captures with', { exact: false })).toBeVisible();
    await page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Allow motion' }).click();
    await page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Confirm allow motion' }).click();
    await expect(page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Motion allowed, turn off' })).toBeVisible();

    // Another format: the station answers on usbvideo/rx with the format it started in.
    const smaller = await call('cameras_format', { site, camera: CAMERA, format: 'MJPG 640x480 30 fps' });
    expect(smaller.isError, says(smaller)).toBeFalsy();
    expect(jsonOf(smaller)).toMatchObject({ site, uniqueId: CAMERA, asked: 'MJPG 640x480 30 fps', capturing: true, format: 'MJPG 640x480 30 fps', asAsked: true, frame: { width: 640, height: 480 } });
    expect(says(smaller)).toContain('captures with MJPG 640x480 30 fps');
    expect(typeof jsonOf(smaller).receipt?.change).toBe('number');
    await expect.poll(async () => (await cameraNow())?.frame?.width, { timeout: 10_000 }).toBe(640);
    expect((await cameraNow())!.lastCommand).toEqual({ mode: 'manual', format: 'MJPG 640x480 30 fps', frameSkip: 0, resizeTarget: 0, outcome: 'success', error: null });

    // None: the camera leaves the station's frames, and usbvideo/rx reports it as disabled.
    const off = await call('cameras_format', { site, camera: CAMERA, format: 'none' });
    expect(off.isError, says(off)).toBeFalsy();
    expect(jsonOf(off)).toMatchObject({ asked: 'none', capturing: false });
    await expect.poll(async () => (await cameraNow())?.disabled, { timeout: 10_000 }).toBe(true);
    expect((await cameraNow())!).toMatchObject({ recorded: false, state: 'stopped', lastCommand: { mode: 'none', outcome: 'success' } });
    expect(says(await call('cameras_list', { site, camera: CAMERA }))).toContain('disabled by a format command');
    const offTwice = await call('cameras_format', { site, camera: CAMERA, format: 'none' });
    expect(offTwice.isError).toBe(true);
    expect(says(offTwice)).toContain('is disabled already');

    // The station's own choice starts it again, named by its unique id: the bench no longer has it to name.
    const on = await call('cameras_format', { site, camera: CAMERA, format: 'automatic' });
    expect(on.isError, says(on)).toBeFalsy();
    expect(jsonOf(on)).toMatchObject({ asked: 'automatic', capturing: true, frame: { width: 1280, height: 720 } });
    await expect.poll(async () => (await cameraNow())?.state, { timeout: 10_000 }).toBe('capturing');

    // It is made at once or not at all, and turning Motion off refuses the next one.
    const later = await call('cameras_format', { site, camera: CAMERA, format: 'none', atMs: Date.now() + 60_000 });
    expect(later.isError).toBe(true);
    expect(says(later)).toContain('cameras.format takes no "atMs": a command to a station is made at once');
    await page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Motion allowed, turn off' }).click();
    const offAgain = await call('cameras_format', { site, camera: CAMERA, format: 'none' });
    expect(offAgain.isError).toBe(true);
    expect(says(offAgain)).toContain('motion is not allowed');
    expect((await cameraNow())!.state).toBe('capturing');
  } finally {
    await app.close();
    station.stop();
  }
});

test('an agent reads a DOGZILLA Lite, sees it drawn, runs a built-in action to rest behind Motion, and sends stop', async () => {
  drawsMuch();
  const devicesDir = path.resolve(packageRoot, '..', 'station-viewer', 'public');
  const station = await startStation(1, 'rich', { MOCK_DOGZILLA: '1', MOCK_ARM_SOURCE: 'bus', MOCK_DEVICES_DIR: devicesDir });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  try {
    // Keep a full frame within the capture deadline under software rendering.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1024, 640));
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });

    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { mcp: { url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-dogzilla', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    type Answer = { isError?: boolean; content: { type: string; text?: string; data?: string; mimeType?: string }[] };
    const call = async (name: string, args?: Record<string, unknown>): Promise<Answer> => (await client.callTool({ name, arguments: args })) as Answer;
    const says = (answer: Answer): string => answer.content[0]?.text ?? '';
    const jsonOf = (answer: Answer): Record<string, any> => jsonIn(says(answer));

    // The MCP tools list includes dogzilla_list, dogzilla_action and dogzilla_stop.
    const tools = (await client.listTools()).tools.map((tool) => tool.name);
    expect(tools).toContain('dogzilla_list');
    expect(tools).toContain('dogzilla_action');
    expect(tools).toContain('dogzilla_stop');

    // DOGZILLA Lite is read while Motion is off, and appears in console_describe and bench_describe.
    await expect.poll(async () => jsonOf(await call('dogzilla_list', FULL)).sites?.[0]?.dogzillas?.length, { timeout: 10_000 }).toBe(1);
    const listed = await call('dogzilla_list', FULL);
    expect(listed.isError, says(listed)).toBeFalsy();
    expect(says(listed)).toContain('DOGZILLA Lite');
    const site = jsonOf(listed).sites[0].id as string;
    expect(says(await call('console_describe'))).toContain('DOGZILLA Lite');
    expect(says(await call('bench_describe', { site }))).toContain('DOGZILLA Lite');

    // Wait for meshes to finish loading and take a screenshot showing the robot on the bench.
    await expect.poll(
      async () => says(await call('console_describe', { detail: 'problems' })).includes('DOGZILLA Lite is not drawn'),
      { timeout: pictureMs },
    ).toBe(false);
    const ready = await call('console_wait', { timeout: drawS });
    expect(ready.isError, says(ready)).toBeFalsy();
    expect(jsonOf(ready), says(ready)).toMatchObject({ done: true });
    const pictured = await call('screenshot');
    expect(pictured.isError, says(pictured)).toBeFalsy();
    const image = pictured.content.find((item) => item.type === 'image');
    expect(image?.data?.length ?? 0).toBeGreaterThan(5_000);
    await shot(page, '17c-agent-dogzilla.png');

    // Refused while Motion is off, and unknown action is refused with the list before Motion is checked.
    const denied = await call('dogzilla_action', { site, action: 'stand_up' });
    expect(denied.isError).toBe(true);
    expect(says(denied)).toContain('motion is not allowed');
    const unknown = await call('dogzilla_action', { site, action: 'backflip' });
    expect(unknown.isError).toBe(true);
    expect(says(unknown)).toContain('stand_up');

    // Enable Motion in the Motion panel (two-step confirmation) and check the DOGZILLA warning text.
    await page.getByRole('button', { name: 'Motion' }).click();
    await expect(page.getByText('allowing motion also lets an agent run its built-in actions', { exact: false })).toBeVisible();
    await page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Allow motion' }).click();
    await page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Confirm allow motion' }).click();
    await expect(page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Motion allowed, turn off' })).toBeVisible();

    // Run a built-in action: confirmed on rx and followed through scripted servo motion to rest.
    const acted = await call('dogzilla_action', { site, action: 'wave' });
    expect(acted.isError, says(acted)).toBeFalsy();
    const actedData = jsonOf(acted);
    expect(actedData).toMatchObject({ site, action: 'wave', motion: 'rest' });
    expect(actedData.maxChangeDeg).toBeGreaterThan(1);
    expect(typeof actedData.receipt?.change).toBe('number');

    // Send neutral stop: confirmed on tx and followed to rest.
    const stopped = await call('dogzilla_stop', { site });
    expect(stopped.isError, says(stopped)).toBeFalsy();
    expect(says(stopped)).toContain('cannot be confirmed');
    expect(jsonOf(stopped)).toMatchObject({ site, motion: 'rest' });

    // Recorded as agent changes in console_changes.
    const logged = jsonOf(await call('console_changes', { since: (actedData.receipt.change as number) - 1 }));
    const dogChanges = (logged.changes as Array<{ by: string; changed: Array<{ robot?: string; said: string }> }>).filter((one) =>
      one.changed.some((thing) => thing.robot === 'DOGZILLA Lite'),
    );
    expect(dogChanges.map((one) => one.by)).toEqual(['agent', 'agent']);
  } finally {
    await app.close();
    station.stop();
  }
});

test('a DOGZILLA action the robot never answers times out in words', async () => {
  const station = await startStation(1, 'rich', { MOCK_DOGZILLA: '1', MOCK_DOGZILLA_SILENT: '1' });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });

    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { mcp: { url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-dogzilla-timeout', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    type Answer = { isError?: boolean; content: { type: string; text?: string }[] };
    const call = async (name: string, args?: Record<string, unknown>): Promise<Answer> => (await client.callTool({ name, arguments: args })) as Answer;
    const says = (answer: Answer): string => answer.content[0]?.text ?? '';
    const jsonOf = (answer: Answer): Record<string, any> => jsonIn(says(answer));

    await expect.poll(async () => jsonOf(await call('dogzilla_list', FULL)).sites?.[0]?.dogzillas?.length, { timeout: 10_000 }).toBe(1);
    const site = jsonOf(await call('dogzilla_list', FULL)).sites[0].id as string;

    await page.getByRole('button', { name: 'Motion' }).click();
    await page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Allow motion' }).click();
    await page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Confirm allow motion' }).click();
    await expect(page.locator(`[data-site="${site}"]`).getByRole('button', { name: 'Motion allowed, turn off' })).toBeVisible();

    const timedOut = await call('dogzilla_action', { site, action: 'stand_up' });
    expect(timedOut.isError).toBe(true);
    expect(says(timedOut)).toContain("reached the station's queue");
    expect(says(timedOut)).toContain('the driver took it');
    expect(says(timedOut)).toContain('within 8 s');
  } finally {
    await app.close();
    station.stop();
  }
});

test('the console is an MCP server: the official client connects, lists the tools, reads the layout, changes the screen and takes it back', async () => {
  // The server is written by hand against the specification; this is the proof that a real client is answered as it expects.
  const station = await startStation(1, 'rich');
  const { app, page, userData } = await launch();
  const said: string[] = [];
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    // On by default: the link is there without being asked for.
    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { mcp: { type: string; url: string; headers: Record<string, string> } };
    expect(mcp.type).toBe('http');
    expect(mcp.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);

    // Whoever does not hold the token finds nothing.
    const stranger = new Client({ name: 'cockpit-e2e-stranger', version: '0' }, { capabilities: {} });
    await expect(stranger.connect(new StreamableHTTPClientTransport(new URL(mcp.url)))).rejects.toThrow(/404|Failed to open SSE stream|Error POSTing/);

    const client = new Client({ name: 'cockpit-e2e', version: '0' }, { capabilities: {} });
    const transport = new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } });
    await client.connect(transport);
    // The console's own version, as the package has it (run from source, Electron would answer with its own), and the
    // commit it was built from, as the build wrote it beside the main process's code.
    const packageVersion = (JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8')) as { version: string }).version;
    const stamp = JSON.parse(fs.readFileSync(path.join(packageRoot, 'dist-electron', 'build.json'), 'utf8')) as { commit: string; dirty: boolean };
    expect(client.getServerVersion()).toEqual({ name: 'station-cockpit', version: `${packageVersion}+${stamp.commit.slice(0, 7)}${stamp.dirty ? '.dirty' : ''}` });
    expect(packageVersion).not.toBe(process.versions.electron);
    said.push(`protocol ${transport.protocolVersion}`);
    // A tool's answer as the client gives it: what it says, and whether it is an error.
    type Answer = { isError?: boolean; content: { type: string; text?: string }[] };
    const call = async (name: string, args?: Record<string, unknown>): Promise<Answer> => (await client.callTool({ name, arguments: args })) as Answer;
    const says = (answer: Answer): string => answer.content[0]!.text ?? '';

    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      'console_describe',
      'console_wait',
      'console_changes',
      'console_restore',
      'library_list',
      'component_define',
      'component_remove',
      'layout_get',
      'layout_set',
      'layout_place',
      'layout_move',
      'layout_swap',
      'layout_remove',
      'layout_resize',
      'layout_options',
      'layout_replace',
      'sites_add',
      'sites_remove',
      'sites_seek',
      'sites_live',
      'signals_pin',
      'signals_unpin',
      'signals_history',
      'layout_reset',
      'bench_describe',
      'bench_place',
      'bench_set',
      'bench_paint',
      'bench_remove',
      'bench_link',
      'bench_unlink',
      'bench_reset',
      'servos_list',
      'servos_move',
      'servos_pose',
      'servos_plan',
      'servos_release',
      'lamps_list',
      'lamps_light',
      'cameras_list',
      'cameras_format',
      'kinematics_models',
      'kinematics_solve',
      'kinematics_pose',
      'dogzilla_list',
      'dogzilla_action',
      'dogzilla_stop',
      'views_list',
      'views_camera',
      'views_view',
      'views_remove',
      'views_visibility',
      'screenshot',
    ]);
    // Fifty-one methods, and one way back among them: it takes the number of a change and nothing else. One picture too: a view's is `screenshot` with the view's panel.
    // Each is one verb: the tree and the bench are changed a verb a call, and no tool takes edits or operations as data.
    expect(tools).toHaveLength(53);
    for (const verb of tools.filter((tool) => /^(layout|bench)_/.test(tool.name) && tool.name !== 'layout_set')) {
      expect(verb.inputSchema.additionalProperties, verb.name).toBe(false);
      expect(Object.keys(verb.inputSchema.properties ?? {}), verb.name).not.toEqual(expect.arrayContaining(['op']));
    }
    expect(tools.find((tool) => tool.name === 'layout_resize')!.inputSchema).toMatchObject({ properties: { site: { type: 'string' }, panel: { type: 'string' }, weight: { type: 'number' }, min: { type: 'number' } }, required: ['panel'] });
    expect(tools.find((tool) => tool.name === 'bench_set')!.inputSchema).toMatchObject({ properties: { site: { type: 'string' }, thing: { type: 'string' }, label: { type: 'string' } }, required: ['thing'] });
    // A part is painted a call, its material by its fields: no argument is a material, in one shape or another.
    expect(tools.find((tool) => tool.name === 'bench_paint')!.inputSchema).toMatchObject({
      properties: { thing: { type: 'string' }, link: { type: 'string' }, part: { type: 'string', enum: ['body', 'servos', 'plate'] }, baseColor: { type: 'string' }, metallic: { type: 'number', minimum: 0, maximum: 1 } },
      required: ['thing', 'part'],
    });
    expect(tools.find((tool) => tool.name === 'console_restore')!.inputSchema).toMatchObject({ properties: { to: { type: 'integer', minimum: 0 } }, required: ['to'], additionalProperties: false });
    expect(tools.every((tool) => tool.inputSchema.type === 'object' && tool.description)).toBe(true);
    said.push(`${tools.length} tools: ${tools.map((tool) => tool.name).join(', ')}`);

    // What to read first.
    const { resources } = await client.listResources();
    expect(resources.map((resource) => resource.uri)).toEqual(['cockpit://screen', 'cockpit://layout', 'cockpit://library', 'cockpit://bench', 'cockpit://console']);
    // What a resource says: its text, where it has text and not a blob.
    const read = async (uri: string): Promise<string> => {
      const { contents } = await client.readResource({ uri });
      const first = contents[0]!;
      return 'text' in first ? first.text : '';
    };
    said.push('cockpit://layout:\n' + (await read('cockpit://layout')));
    expect(await read('cockpit://layout')).toContain('bench');
    expect(await read('cockpit://screen')).toBe('');
    expect(await read('cockpit://library')).toContain('still');
    expect(await read('cockpit://bench')).toContain('The station has');

    // What a read answers where no detail is asked is its summary: a few lines of words, and beside them each site by its id.
    const consoleSaid = await call('console_describe');
    expect(consoleSaid.isError).toBeFalsy();
    said.push('console_describe:\n' + says(consoleSaid));
    expect(jsonIn(says(consoleSaid)).sites).toHaveLength(1);
    // Asked for in full, it is every site with all the console knows of it.
    expect(jsonIn(says(await call('console_describe', FULL))).sites[0].robots.length).toBeGreaterThan(0);

    // The height of the timeline on the screen, as the page is given it.
    const timelineHeight = (): Promise<number> => page.evaluate(() => JSON.parse(document.querySelector('.console')?.getAttribute('data-regions') ?? 'null').sites[0].timeline.h);
    // An answer is its words or its drawing first, and the rest as JSON after: read from the first line that opens it.
    const rest = jsonIn;
    const still = async (): Promise<number> => {
      const waited = await call('console_wait', { timeout: 30 });
      expect(waited.isError, says(waited)).toBeFalsy();
      expect(rest(says(waited)), says(waited)).toMatchObject({ done: true });
      return timelineHeight();
    };
    await regionsDrawn(page);
    const before = await still();
    /**
     * The arrangement as the reads an agent has say it, once the screen is at rest: the tree and its line drawing, the
     * kinds in the library, and of the site what its robots and cameras are called, its view cameras, whether its lanes
     * are the console's choice and whether its timeline follows the station.
     */
    const arranged = async (): Promise<Record<string, any>> => {
      await still();
      const layoutSaid = says(await call('layout_get', FULL));
      const layout = rest(layoutSaid);
      const [site] = rest(says(await call('console_describe', FULL))).sites as Array<Record<string, any>>;
      const views = rest(says(await call('views_list'))).sites[0] as { cameras: Array<{ name: string }> };
      return {
        tree: layout.tree,
        default: layout.default,
        // The drawing comes first, up to the first empty line.
        drawing: layoutSaid.slice(0, layoutSaid.indexOf('\n\n')),
        kinds: (rest(says(await call('library_list', FULL))).kinds as Array<{ kind: string }>).map((kind) => kind.kind),
        site: site!.id,
        robots: (site!.robots as Array<{ key: string; label: string }>).map((robot) => ({ key: robot.key, label: robot.label })),
        cameras: (site!.cameras as Array<{ key: string; label: string }>).map((camera) => ({ key: camera.key, label: camera.label })),
        viewCameras: views.cameras.map((camera) => camera.name),
        lanesAutomatic: site!.lanesAutomatic,
        follow: site!.recording.follow,
      };
    };
    // The screen as this test finds it, and the number of the latest change then: every answer says it, beside its result.
    const start = await arranged();
    const startAt = rest(says(await call('layout_get'))).console.change as number;
    expect(start).toMatchObject({ default: true, lanesAutomatic: true, follow: true });
    const applied = await call('layout_resize', { panel: 'timeline', weight: 0.6 });
    expect(applied.isError).toBeFalsy();
    said.push('layout_resize:\n' + says(applied));
    // A change answers with its receipt, in a sentence and as JSON, and with when the answer is; the tree after is read.
    expect(says(applied)).toMatch(new RegExp(`^Change \\d+: ${start.site}, panel timeline: its share is now 0\\.6 \\(was 0\\.15\\)\\.`));
    expect(rest(says(applied)), says(applied)).toMatchObject({
      receipt: { change: expect.any(Number), by: 'agent', changed: [{ site: start.site, panel: 'timeline', said: 'its share is now 0.6 (was 0.15)' }] },
      console: { nowMs: expect.any(Number), change: expect.any(Number), drawn: expect.any(Number) },
    });
    expect(rest(says(applied))).not.toHaveProperty('tree');
    // The tree after is read, in full with its panels, and says nothing of whether a change can be taken back: any can.
    expect(Object.keys(rest(says(await call('layout_get', FULL)))).sort()).toEqual(['console', 'default', 'panels', 'tree']);
    expect(rest(says(await call('layout_get'))).default).toBe(false);
    await expect.poll(timelineHeight, { timeout: 5000 }).toBeGreaterThan(before + 40);

    // What cannot be done comes back as the tool's error, in words.
    const refused = await call('layout_place', { kind: 'camera', key: 'camera:none', side: 'left' });
    expect(refused.isError).toBe(true);
    said.push('refused: ' + says(refused));
    expect(says(refused)).toContain('the station has no camera camera:none');

    // Taken back: the screen as it stood after the change before, by the number the receipt gave. The restore's own receipt
    // says what it put back and whose change that was; the tree is read back, and the screen goes there.
    const resized = rest(says(applied)).receipt.change as number;
    const undone = await call('console_restore', { to: resized - 1 });
    expect(undone.isError, says(undone)).toBeFalsy();
    said.push('console_restore:\n' + says(undone));
    expect(says(undone)).toMatch(/^Change \d+: the panels are back as after change \d+; altered since by change \d+ \(the agent\)\./);
    expect(rest(says(undone)).receipt, says(undone)).toMatchObject({
      by: 'agent',
      changed: [{ said: `the panels are back as after change ${resized - 1}; altered since by change ${resized} (the agent)` }],
    });
    expect(rest(says(await call('layout_get'))).default).toBe(true);
    await expect.poll(timelineHeight, { timeout: 5000 }).toBeCloseTo(before, 0);
    // The tool that took the tree's last change back is no tool any more, and the client is told so.
    const noTool = await client.callTool({ name: 'layout_undo', arguments: {} }).then(
      (answer) => (answer as Answer).isError === true,
      () => true,
    );
    expect(noTool).toBe(true);
    // Nor are the tools that took edits and operations as data, and the second way to give a camera its orbit: each is
    // refused with the verbs that took its place, so a client written for the old ones is told what to call.
    const toldInstead = (name: string, args: Record<string, unknown>): Promise<string> =>
      client.callTool({ name, arguments: args }).then(
        (answer) => ((answer as Answer).isError === true ? says(answer as Answer) : `answered: ${says(answer as Answer)}`),
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );
    expect(await toldInstead('layout_apply', { op: 'resize', kind: 'timeline', weight: 0.6 })).toContain('there is no tool "layout_apply" any more: the tree is changed a verb a call, with layout_place, layout_move');
    expect(await toldInstead('bench_apply', { operations: [{ op: 'reset' }] })).toContain('there is no tool "bench_apply" any more: a bench is changed a verb a call, with bench_place, bench_set');
    expect(await toldInstead('bench_orbit', { preset: 'close' })).toContain('there is no tool "bench_orbit" any more: a camera is given its orbit with views_camera');

    // A kind made on the way through MCP, and taken away again.
    const panel = { name: 'servo-panel', what: "One arm's servos", of: 'robot', parts: { bars: { bus: '$key', field: 'temperature' } } };
    const defined = await call('component_define', panel);
    expect(defined.isError, says(defined)).toBeFalsy();
    const library = await call('library_list', FULL);
    expect(jsonIn(says(library)).kinds.map((kind: { kind: string }) => kind.kind)).toContain('servo-panel');
    // The bench in its summary: where each thing is, a line each, in words.
    const bench = await call('bench_describe');
    expect(says(bench)).toMatch(/^The bench of site \S+, in its own frame /);
    said.push('bench_describe: ' + says(bench).split('\n\n')[0]);
    expect((await call('component_remove', { name: 'servo-panel' })).isError).toBeFalsy();

    // Put it all back. Changes to several parts of the screen first: the panels, the library, what a robot is called, and a
    // camera of the site.
    expect((await call('layout_resize', { panel: 'timeline', weight: 0.6 })).isError).toBeFalsy();
    expect((await call('component_define', { ...panel, name: 'servo-gauge' })).isError).toBeFalsy();
    const renamed = await call('bench_set', { thing: start.robots[0].key, label: 'Named over MCP' });
    expect(renamed.isError, says(renamed)).toBeFalsy();
    const filmed = await call('views_camera', { camera: 'top', orbit: { preset: 'overhead' } });
    expect(filmed.isError, says(filmed)).toBeFalsy();
    const changed = await arranged();
    expect(changed.default).toBe(false);
    // The arm is the first of the station's robots.
    expect(changed.robots[0]).toMatchObject({ label: 'Named over MCP' });
    expect(changed.kinds).toContain('servo-gauge');
    expect(changed.viewCameras).toContain('top');
    // The console as it was found is from before this station was attached, through the form. Going back to 0 puts back the
    // panels and the library; the site was not there then, so it is left as it is, and that is said by its id.
    const toFound = await call('console_restore', { to: 0 });
    expect(toFound.isError, says(toFound)).toBeFalsy();
    said.push('console_restore to 0:\n' + says(toFound));
    const left = `site ${JSON.stringify(start.site)} was attached after the console was found: it is left as it is; going back to a change made after it was attached puts it back too`;
    expect(rest(says(toFound)).warnings, says(toFound)).toEqual([left]);
    expect(says(toFound)).toContain(`Not put back: ${left}.`);
    expect(rest(says(toFound)).receipt.changed, says(toFound)).toEqual([
      { said: expect.stringMatching(/^the panels are back as found; altered since by change \d+ \(the agent\), change \d+ \(the agent\) and change \d+ \(the agent\)$/) },
      { kind: 'servo-gauge', said: expect.stringMatching(/^out of the library again, as found; altered since by change \d+ \(the agent\)$/) },
    ]);
    // The layout and the library read as at the start; what was said of the site is as it was left.
    const found = await arranged();
    expect({ tree: found.tree, default: found.default, drawing: found.drawing, kinds: found.kinds }).toEqual({ tree: start.tree, default: start.default, drawing: start.drawing, kinds: start.kinds });
    expect(rest(says(await call('console_describe', FULL))).layout).toMatchObject({ tree: start.tree, default: true });
    expect(found.robots[0].label).toBe('Named over MCP');
    expect(found.viewCameras).toContain('top');
    // The screen as this test found it is the change it first read: going back to that one puts back the site's bench and
    // its cameras too, and everything reads as at the start.
    const toStart = await call('console_restore', { to: startAt });
    expect(toStart.isError, says(toStart)).toBeFalsy();
    said.push(`console_restore to ${startAt}:\n` + says(toStart));
    expect(rest(says(toStart))).not.toHaveProperty('warnings');
    expect(rest(says(toStart)).receipt.changed, says(toStart)).toEqual([
      { site: start.site, camera: 'top', said: expect.stringMatching(/^taken out again, as after change \d+; altered since by change \d+ \(the agent\)$/) },
      { site: start.site, said: expect.stringMatching(/^what is said of its bench is back as after change \d+; altered since by change \d+ \(the agent\)$/) },
    ]);
    expect(await arranged()).toEqual(start);
    // Where the screen stands so already, nothing changed.
    expect(says(await call('console_restore', { to: startAt }))).toMatch(/^Nothing changed: the console was already as asked\./);
    await client.close();
    fs.writeFileSync(path.join(shots, '09-mcp-dialogue.txt'), said.join('\n\n') + '\n');
    await shot(page, '09-mcp.png');
  } finally {
    await app.close();
    station.stop();
  }
});

test('an agent lands changes on a beat: asked ahead a second apart, each is made at its moment, in order, and the log says how late', async () => {
  // An agent is slow between calls, so it asks for each change ahead of time and says when. Here the timer that makes them is the page's own.
  const station = await startStation(1, 'rich');
  const { app, page, userData } = await launch();
  const said: string[] = [];
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { mcp: { url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-ahead', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    type Answer = { isError?: boolean; content: { type: string; text?: string }[] };
    const call = async (name: string, args?: Record<string, unknown>): Promise<Answer> => {
      const answer = (await client.callTool({ name, arguments: args })) as Answer;
      // The dialogue is kept beside the picture; the console told whole is too long for it.
      if (name !== 'console_describe') {
        said.push(`${name} ${JSON.stringify(args ?? {})}:\n${answer.content[0]?.text ?? ''}`);
      }
      return answer;
    };
    const says = (answer: Answer): string => answer.content[0]?.text ?? '';
    // An answer is its words first, and the rest as JSON after them.
    const jsonOf = (answer: Answer): Record<string, any> => jsonIn(says(answer));
    /** A tool's answer that is no error, as JSON. */
    const good = async (name: string, args?: Record<string, unknown>): Promise<Record<string, any>> => {
      const answer = await call(name, args);
      expect(answer.isError, `${name}: ${says(answer)}`).toBeFalsy();
      return jsonOf(answer);
    };
    const timelineHeight = (): Promise<number> => page.evaluate(() => JSON.parse(document.querySelector('.console')?.getAttribute('data-regions') ?? 'null').sites[0].timeline.h);
    await regionsDrawn(page);
    expect(await good('console_wait', { timeout: 30 })).toMatchObject({ done: true });
    const before = await timelineHeight();

    // Every tool that changes the screen may say when, the way back among them; the servo tools, the reads and the pictures may not.
    const { tools } = await client.listTools();
    const takesAtMs = (name: string): boolean => 'atMs' in ((tools.find((tool) => tool.name === name)!.inputSchema.properties ?? {}) as Record<string, unknown>);
    // Every verb of the tree and of the bench is among them: each is one change, so each may be asked ahead.
    const verbs = ['layout_place', 'layout_move', 'layout_swap', 'layout_remove', 'layout_resize', 'layout_options', 'layout_replace', 'bench_place', 'bench_set', 'bench_paint', 'bench_remove', 'bench_link', 'bench_unlink', 'bench_reset'];
    expect(['views_camera', ...verbs, 'layout_set', 'layout_reset', 'console_restore', 'sites_seek'].filter((name) => !takesAtMs(name))).toEqual([]);
    expect(['servos_move', 'servos_pose', 'servos_release', 'console_wait', 'console_changes', 'layout_get', 'bench_describe', 'screenshot'].filter(takesAtMs)).toEqual([]);

    // The console's clock and the number of its latest change, as every answer says them; nothing is held.
    const found = (await good('layout_get')).console as { nowMs: number; change: number; waiting?: number };
    expect(found).not.toHaveProperty('waiting');
    const startAt = found.change;

    // Three changes a second apart, the first five seconds from now: time for the calls to arrive ahead of their moments.
    const asked: Array<[tool: string, args: Record<string, unknown>, method: string]> = [
      ['views_camera', { camera: 'beat', orbit: { preset: 'overhead' } }, 'views.camera'],
      ['layout_resize', { panel: 'timeline', weight: 0.6 }, 'layout.resize'],
      // With no camera named it is the one the first bench view looks through.
      ['views_camera', { orbit: { preset: 'overview' } }, 'views.camera'],
    ];
    const moments = asked.map((_, index) => found.nowMs + 5000 + index * 1000);
    for (const [index, [tool, args, method]] of asked.entries()) {
      // oxlint-disable-next-line no-await-in-loop
      const answer = await call(tool, { ...args, atMs: moments[index] });
      expect(answer.isError, says(answer)).toBeFalsy();
      // Answered at once with what is waiting, and with no receipt: the change has no number until it is made.
      expect(says(answer)).toMatch(new RegExp(`^Held: ${method.replace('.', '\\.')} will be made at \\d\\d:\\d\\d:\\d\\d, in \\d+\\.\\d s\\.`));
      const held = jsonOf(answer);
      expect(held.waiting, says(answer)).toEqual({ atMs: moments[index], method });
      expect(held).not.toHaveProperty('receipt');
      // Every answer counts what is held.
      expect(held.console, says(answer)).toMatchObject({ waiting: index + 1 });
      expect(held.console.nowMs, 'the call arrived after the moment it asked for').toBeLessThan(moments[index]!);
    }
    // What is held is listed in the order of the moments, and none of it is made yet.
    const listed = await good('console_changes', { since: startAt });
    expect(listed.console.nowMs, 'the calls took longer than the five seconds left for them').toBeLessThan(moments[0]!);
    expect(listed.waiting).toEqual(asked.map(([, , method], index) => ({ atMs: moments[index], method })));
    expect((listed.changes as Array<{ forMs?: number }>).filter((one) => one.forMs !== undefined)).toEqual([]);

    // With no change named, the wait is for all of them: done once nothing is held and the last one made is drawn and at rest.
    const waitedFor = await call('console_wait', { timeout: 30 });
    expect(waitedFor.isError, says(waitedFor)).toBeFalsy();
    const waited = jsonOf(waitedFor);
    expect(waited, says(waitedFor)).toMatchObject({ done: true, still: [] });
    expect(says(waitedFor)).toContain('Nothing is held any more');
    expect(waited.console).not.toHaveProperty('waiting');
    expect(waited.console.nowMs).toBeGreaterThanOrEqual(moments[2]!);

    // The log says what became of each: made in the order asked, as the agent's, each within a quarter of a second of its moment.
    const loggedAnswer = await call('console_changes', { since: startAt });
    const logged = jsonOf(loggedAnswer);
    const made = (logged.changes as Array<{ change: number; by: string; atMs: number; forMs?: number; changed: unknown[] }>).filter((one) => one.forMs !== undefined);
    expect(made.map((one) => one.forMs), says(loggedAnswer)).toEqual(moments);
    expect(made.map((one) => one.change)).toEqual([...made.map((one) => one.change)].sort((a, b) => a - b));
    for (const one of made) {
      expect(one.by, JSON.stringify(one)).toBe('agent');
      // It altered something: it was made, not refused at its moment.
      expect(one.changed.length, JSON.stringify(one)).toBeGreaterThan(0);
      expect(one.atMs - one.forMs!, JSON.stringify(one)).toBeGreaterThanOrEqual(0);
      expect(one.atMs - one.forMs!, JSON.stringify(one)).toBeLessThan(250);
    }
    expect(logged.waiting).toEqual([]);
    // Each one's line says the moment asked for and how late it was made.
    const lines = says(loggedAnswer).split('\n').filter((line) => line.includes('asked for'));
    expect(lines, says(loggedAnswer)).toHaveLength(3);
    for (const line of lines) {
      expect(line).toMatch(/asked for \d\d:\d\d:\d\d, (on the moment|\d+ ms late)\)$/);
    }
    // They were made on the screen: the timeline is taller, and the camera asked for is there.
    await expect.poll(timelineHeight, { timeout: 5000 }).toBeGreaterThan(before + 40);
    const camerasNow = async (): Promise<string[]> => ((await good('views_list')).sites[0].cameras as Array<{ name: string }>).map((camera) => camera.name);
    expect(await camerasNow()).toContain('beat');
    await shot(page, '18-asked-ahead.png');

    // A moment already past is made at once, as if none were said, and the answer warns how long ago it was.
    const pastAnswer = await call('layout_resize', { panel: 'timeline', weight: 0.9, atMs: logged.console.nowMs - 5000 });
    expect(pastAnswer.isError, says(pastAnswer)).toBeFalsy();
    const past = jsonOf(pastAnswer);
    expect(past.receipt, says(pastAnswer)).toMatchObject({ change: expect.any(Number), by: 'agent' });
    expect(past.receipt).not.toHaveProperty('forMs');
    expect(past).not.toHaveProperty('waiting');
    expect(past.warnings, says(pastAnswer)).toEqual([expect.stringMatching(/^the moment asked for, \d\d:\d\d:\d\d, was \d+\.\d s ago: this was made at once$/)]);
    expect(says(pastAnswer)).toMatch(/^Change \d+: [a-z0-9-]+, panel timeline: its share is now 0\.9 \(was 0\.6\)\./);
    expect(says(pastAnswer)).toContain('this was made at once.');

    // Motion is never set for a later moment, and a read has nothing to make at one: both are refused in words.
    const moved = await call('servos_move', { bus: 'usb-serial-A', motor: 1, by: 10, atMs: past.console.nowMs + 5000 });
    expect(moved.isError).toBe(true);
    expect(says(moved)).toContain('servos.move takes no "atMs": motion is made at once, and is never set for a later moment');
    const readAhead = await call('console_changes', { atMs: past.console.nowMs + 5000 });
    expect(readAhead.isError).toBe(true);
    expect(says(readAhead)).toContain('console.changes takes no "atMs"');
    expect((await good('console_changes', { since: past.receipt.change })).waiting).toEqual([]);

    // Going back drops what is held, unmade, and says it: in the receipt, in its words and as a list.
    const never = ((await good('layout_get')).console.nowMs as number) + 4000;
    expect((await good('views_camera', { camera: 'never', orbit: { preset: 'close' }, atMs: never })).waiting).toEqual({ atMs: never, method: 'views.camera' });
    const backAnswer = await call('console_restore', { to: startAt });
    expect(backAnswer.isError, says(backAnswer)).toBeFalsy();
    const back = jsonOf(backAnswer);
    expect(back.console.nowMs, 'the restore arrived after the moment of the change it was to drop').toBeLessThan(never);
    expect(back.dropped, says(backAnswer)).toEqual([{ atMs: never, method: 'views.camera' }]);
    expect((back.receipt.changed as Array<{ said: string }>).at(-1)!.said).toMatch(/^the change held for a later moment is dropped, unmade: views\.camera at \d\d:\d\d:\d\d$/);
    expect(says(backAnswer)).toContain('the change held for a later moment is dropped, unmade: views.camera at ');
    expect(back.console).not.toHaveProperty('waiting');
    // Its moment passes and it is not made: nothing in the log was asked for a moment, and there is no such camera.
    await page.waitForTimeout(5000);
    const later = await good('console_changes', { since: back.receipt.change });
    expect(later.console.nowMs).toBeGreaterThan(never);
    expect((later.changes as Array<{ forMs?: number }>).filter((one) => one.forMs !== undefined)).toEqual([]);
    expect(later.waiting).toEqual([]);
    // The restore put back what the three made and the one made at once: the default tree, and no camera but the first.
    const cameras = await camerasNow();
    expect(cameras).not.toContain('never');
    expect(cameras).not.toContain('beat');
    expect((await good('layout_get')).default).toBe(true);

    // A seek says the moment to show as seconds ago, counted when it is made: the cursor stands two seconds before the seek.
    const recordingOf = async (): Promise<{ follow: boolean; cursorMs: number | null; clockOffsetMs: number | null }> => (await good('console_describe', FULL)).sites[0].recording;
    await expect.poll(async () => typeof (await recordingOf()).clockOffsetMs, { timeout: 15_000 }).toBe('number');
    const sought = await good('sites_seek', { ago: 2 });
    const recording = await recordingOf();
    expect(recording.follow).toBe(false);
    expect(Math.abs(recording.cursorMs! - recording.clockOffsetMs! - ((sought.receipt.atMs as number) - 2000)), JSON.stringify({ recording, sought })).toBeLessThan(250);
    // Said with neither moment, the refusal tells the moment to show from the moment a change is made at.
    const neither = await call('sites_seek', {});
    expect(neither.isError).toBe(true);
    expect(says(neither)).toContain('"atMs" is not it');
    expect((await good('sites_live')).receipt).toMatchObject({ by: 'agent' });
    await client.close();
    fs.writeFileSync(path.join(shots, '18-asked-ahead.txt'), said.join('\n\n') + '\n');
  } finally {
    await app.close();
    station.stop();
  }
});

test('the MCP server gives a picture of the screen: the whole window as it is, without changing it, and showing what the link changed', async () => {
  drawsMuch();
  const station = await startStation(1, 'rich');
  const { app, page, userData } = await launch();
  const said: string[] = [];
  try {
    // Odd dimensions exercise rounding on both axes at half scale, regardless of window decorations.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1025, 641));
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([1025, 641]);
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { mcp: { type: string; url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-screen', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    type Picture = { isError?: boolean; content: Array<{ type: string; text?: string; data?: string; mimeType?: string }> };
    const waitForFrame = async (change?: number): Promise<void> => {
      const waited = (await client.callTool({ name: 'console_wait', arguments: { change, timeout: drawS } })) as Picture;
      const text = waited.content[0]?.text ?? '';
      expect(waited.isError, text).toBeFalsy();
      expect(jsonIn(text), text).toMatchObject({ done: true });
    };
    await waitForFrame();
    const { tools } = await client.listTools();
    expect(tools.find((tool) => tool.name === 'screenshot')).toMatchObject({ annotations: { readOnlyHint: true }, inputSchema: { additionalProperties: false, properties: { scale: { type: 'number' }, format: { enum: ['png', 'jpeg'] } } } });
    const { resources } = await client.listResources();
    expect(resources[0]).toMatchObject({ uri: 'cockpit://screen', mimeType: 'image/png' });

    // The window as the page has it, and whether taking its picture changes any of that.
    const windowAsPageHasIt = (): Promise<{ width: number; height: number; ratio: number; resizes: number }> =>
      page.evaluate(() => ({ width: innerWidth, height: innerHeight, ratio: devicePixelRatio, resizes: (window as unknown as { resizes: number }).resizes }));
    await page.evaluate(() => {
      const noted = window as unknown as { resizes: number };
      noted.resizes = 0;
      window.addEventListener('resize', () => {
        noted.resizes += 1;
      });
    });
    const before = await windowAsPageHasIt();
    const content = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentSize());
    expect(content).toEqual([before.width, before.height]);

    const take = async (args?: Record<string, unknown>): Promise<{ answer: Picture; data: string; mimeType: string; bytes: number; picture: Awaited<ReturnType<typeof pictureOf>> }> => {
      const answer = (await client.callTool({ name: 'screenshot', arguments: args })) as Picture;
      const image = answer.content.find((part) => part.type === 'image');
      if (answer.isError || !image?.data) {
        throw new Error(`no picture: ${answer.content.map((part) => part.text ?? '').join('\n')}`);
      }
      return { answer, data: image.data, mimeType: image.mimeType ?? '', bytes: Buffer.from(image.data, 'base64').length, picture: await pictureOf(app, image.data) };
    };

    // The window's own size, a png, and a picture of the window: not blank, and of about the colours the window has (as Playwright, looking at the same window, sees them).
    const own = await take();
    // The caption says the picture's size, which change it shows and when its frame was drawn.
    expect(own.answer.content[0]!.type).toBe('text');
    expect(own.answer.content[0]!.text).toMatch(new RegExp(`^The console's window as it is now, ${before.width} × ${before.height} pixels: its own size\\. It shows change \\d+, frame drawn at \\d\\d:\\d\\d:\\d\\d`));
    expect(own.mimeType).toBe('image/png');
    expect([own.picture.width, own.picture.height]).toEqual([before.width, before.height]);
    expect(own.picture.undrawn).toBe(0);
    expect(own.picture.spread).toBeGreaterThan(8);
    const seen = await pictureOf(app, (await page.screenshot()).toString('base64'));
    // Catches a picture of something else, or of a frame half drawn: the two are taken moments apart, so they are not the same, only close.
    expect(own.picture.mean.map((channel, at) => Math.abs(channel - seen.mean[at]!)).every((difference) => difference < 8)).toBe(true);
    said.push(`own size: ${own.picture.width} × ${own.picture.height}, ${own.bytes} bytes; mean ${own.picture.mean.map(Math.round).join('/')}, spread ${own.picture.spread.toFixed(1)}; Playwright's mean ${seen.mean.map(Math.round).join('/')}, spread ${seen.spread.toFixed(1)}`);
    fs.writeFileSync(path.join(shots, '10-screen.png'), Buffer.from(own.data, 'base64'));

    // Smaller, and softer: each side half as long, and a fraction of the bytes.
    const small = await take({ scale: 0.5, format: 'jpeg' });
    expect(small.mimeType).toBe('image/jpeg');
    expect([small.picture.width, small.picture.height]).toEqual([Math.round(before.width / 2), Math.round(before.height / 2)]);
    expect(small.bytes).toBeLessThan(own.bytes / 2);
    fs.writeFileSync(path.join(shots, '10-screen-half.jpg'), Buffer.from(small.data, 'base64'));
    const large = await take({ scale: 2 });
    expect([large.picture.width, large.picture.height]).toEqual([before.width * 2, before.height * 2]);
    // The screen as a thing to read: the same picture, at the window's own size.
    const { contents } = await client.readResource({ uri: 'cockpit://screen' });
    expect(contents[0]).toMatchObject({ uri: 'cockpit://screen', mimeType: 'image/png' });
    const read = await pictureOf(app, 'blob' in contents[0]! ? contents[0].blob : '');
    expect([read.width, read.height]).toEqual([before.width, before.height]);
    // Nothing of this moved the window, scaled the page, or told it it was shown or hidden.
    expect(await windowAsPageHasIt()).toEqual(before);

    // The picture is of the screen as the link leaves it: the timeline grows to take the bottom of the window, and the bottom of the picture is another colour.
    const grew = await client.callTool({ name: 'layout_resize', arguments: { panel: 'timeline', weight: 3 } });
    expect((grew as Picture).isError).toBeFalsy();
    // The answer is the change's receipt, its number first.
    const grewChange = Number(/^Change (\d+):/.exec((grew as Picture).content[0]!.text ?? '')?.[1]);
    expect(grewChange, (grew as Picture).content[0]!.text).toBeGreaterThan(0);
    await waitForFrame(grewChange);
    const timelineHeight = await page.evaluate(() => JSON.parse(document.querySelector('.console')?.getAttribute('data-regions') ?? 'null').sites[0].timeline.h);
    expect(timelineHeight).toBeGreaterThan(before.height * 0.4);
    const after = await take();
    // The caption says which change the picture shows: the one that grew the timeline is drawn in it, and it is not behind.
    const shows = Number(/It shows change (\d+), frame drawn at/.exec(after.answer.content[0]!.text ?? '')?.[1]);
    expect(shows, after.answer.content[0]!.text).toBeGreaterThanOrEqual(grewChange);
    expect(after.answer.content[0]!.text).not.toContain('behind the latest change');
    const change = (a: number[], b: number[]): number => Math.max(...a.map((channel, at) => Math.abs(channel - b[at]!)));
    said.push(`after the timeline grew: bottom ${own.picture.bottom.map(Math.round).join('/')} → ${after.picture.bottom.map(Math.round).join('/')} (change ${change(own.picture.bottom, after.picture.bottom).toFixed(1)}); whole ${change(own.picture.mean, after.picture.mean).toFixed(1)}`);
    expect(change(own.picture.bottom, after.picture.bottom)).toBeGreaterThan(4);
    fs.writeFileSync(path.join(shots, '10-screen-timeline.png'), Buffer.from(after.data, 'base64'));

    // One view's picture is the picture of its panel: cropped to the view's rectangle, at the view's own size or half of it, labels and all.
    // The unkeyed view's panel is `bench`, as the line drawing and a receipt name it.
    type Answered = { isError?: boolean; content: Array<{ type: string; text?: string; data?: string; mimeType?: string }> };
    const viewsAnswer = (await client.callTool({ name: 'views_list', arguments: {} })) as Answered;
    const viewsText = viewsAnswer.content[0]!.text ?? '';
    const listedViews = (jsonIn(viewsText) as { sites: Array<{ site: string; views: Array<{ view: string; rect: { x: number; y: number; w: number; h: number } | null }> }> }).sites[0]!;
    const views = listedViews.views;
    const defaultRect = views.find((view) => view.view === 'default')!.rect!;
    const viewShot = (await client.callTool({ name: 'screenshot', arguments: { panel: 'bench', scale: 0.5 } })) as Answered;
    expect(viewShot.isError, viewShot.content[0]!.text).toBeFalsy();
    expect(viewShot.content[0]!.text).toContain(`The panel bench of ${listedViews.site} as it is now, cropped from the console's window`);
    expect(viewShot.content[0]!.text).toMatch(/smaller than its own size\. It shows change \d+, frame drawn at \d\d:\d\d:\d\d/);
    const viewImage = viewShot.content.find((part) => part.type === 'image')!;
    const viewPicture = await pictureOf(app, viewImage.data!);
    expect(Math.abs(viewPicture.width - defaultRect.w * 0.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(viewPicture.height - defaultRect.h * 0.5)).toBeLessThanOrEqual(2);
    expect(viewPicture.undrawn).toBe(0);
    fs.writeFileSync(path.join(shots, '10-view.png'), Buffer.from(viewImage.data!, 'base64'));
    said.push(`the bench view's panel: ${viewPicture.width} × ${viewPicture.height} for a ${defaultRect.w} × ${defaultRect.h} view at half size`);
    // The tool there was for it is gone, with no other name for it.
    await expect(client.callTool({ name: 'view_snapshot', arguments: { view: 'default' } })).rejects.toThrow(/there is no tool "view_snapshot"/);

    // Any panel can be pictured, by what it is called. The timeline shows no title, so it goes by its kind, which its site has one of:
    // the picture is the timeline's rectangle of the window, at its own size, and says so.
    const timelineRect = (await page.evaluate(() => JSON.parse(document.querySelector('.console')?.getAttribute('data-regions') ?? 'null').sites[0].timeline)) as { x: number; y: number; w: number; h: number };
    const timelineShot = (await client.callTool({ name: 'screenshot', arguments: { site: listedViews.site, panel: 'timeline' } })) as Answered;
    expect(timelineShot.isError, timelineShot.content[0]!.text).toBeFalsy();
    expect(timelineShot.content[0]!.text).toMatch(new RegExp(`^The panel timeline of ${listedViews.site} as it is now, cropped from the console's window, \\d+ × \\d+ pixels: its own size\\. It shows change \\d+, frame drawn at \\d\\d:\\d\\d:\\d\\d`));
    const timelinePicture = await pictureOf(app, timelineShot.content.find((part) => part.type === 'image')!.data!);
    expect(Math.abs(timelinePicture.width - timelineRect.w)).toBeLessThanOrEqual(1);
    expect(Math.abs(timelinePicture.height - timelineRect.h)).toBeLessThanOrEqual(1);
    // It is the grown timeline, well under the window's size, and drawn: not a blank rectangle.
    expect(timelinePicture.height).toBeLessThan(before.height);
    expect(timelinePicture.undrawn).toBe(0);
    expect(timelinePicture.spread).toBeGreaterThan(1);
    fs.writeFileSync(path.join(shots, '10-panel-timeline.png'), Buffer.from(timelineShot.content.find((part) => part.type === 'image')!.data!, 'base64'));
    said.push(`the timeline's panel: ${timelinePicture.width} × ${timelinePicture.height} for a rectangle of ${timelineRect.w} × ${timelineRect.h}; spread ${timelinePicture.spread.toFixed(1)}`);

    // A name that fits no panel is the tool's error, with no picture, and says what the site's panels are called: each as the
    // line drawing names it, with the title it shows where it shows one.
    const noPanel = (await client.callTool({ name: 'screenshot', arguments: { panel: 'nope' } })) as Answered;
    expect(noPanel.isError).toBe(true);
    expect(noPanel.content.map((part) => part.type)).toEqual(['text']);
    expect(noPanel.content[0]!.text).toMatch(new RegExp(`^there is no panel "nope" on site ${listedViews.site}; its panels are bench, `));
    expect(noPanel.content[0]!.text).toContain('(Camera 1)');
    expect(noPanel.content[0]!.text).toContain('signals, timeline');
    said.push(`no such panel: ${noPanel.content[0]!.text}`);
    // A site the console does not show is said so, with the ones it shows.
    const noSite = (await client.callTool({ name: 'screenshot', arguments: { site: 'nowhere', panel: 'bench' } })) as Answered;
    expect(noSite.isError).toBe(true);
    expect(noSite.content[0]!.text).toContain(`there is no site "nowhere"; the console shows one: ${listedViews.site}`);
    // A site goes with a panel; and a panel is a name, not a rectangle.
    await expect(client.callTool({ name: 'screenshot', arguments: { site: listedViews.site } })).rejects.toThrow(/"site" is the site of the panel a picture is of, and goes with "panel"/);
    await expect(client.callTool({ name: 'screenshot', arguments: { panel: { x: 0, y: 0, w: 10, h: 10 } } })).rejects.toThrow(/"panel" is the one panel to picture/);

    // What is asked for wrongly comes back as the protocol's error, with why.
    await expect(client.callTool({ name: 'screenshot', arguments: { scale: 3 } })).rejects.toThrow(/"scale" is a number from 0.25 to 2/);
    await client.close();
    fs.writeFileSync(path.join(shots, '10-screenshot.txt'), said.join('\n') + '\n');
  } finally {
    await app.close();
    station.stop();
  }
});

test('an agent works where nobody sees the window: behind another window, or hidden, the console draws on, settles and gives a picture of what the link changed', async () => {
  // An agent is the one user who works while nobody looks at the window. A page that cannot be seen is otherwise given no frames and one timer
  // a second: a change made through the link was never sent to be drawn, the wait for it answered that it was not, and each picture was of the screen as it had been.
  const station = await startStation(1, 'rich');
  const unseen = await launchUnwatched(station.url);
  try {
    const file = path.join(unseen.userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(file, 'utf8')) as { mcp: { url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-unseen', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    type Answer = { isError?: boolean; content: Array<{ type: string; text?: string; data?: string }> };
    const call = async (name: string, args?: Record<string, unknown>): Promise<Answer> => (await client.callTool({ name, arguments: args })) as Answer;
    const says = (answer: Answer): string => answer.content[0]!.text ?? '';
    /** A picture through the link: what was said beside it, and what it holds. */
    const take = async (args?: Record<string, unknown>): Promise<{ said: string; picture: PictureRead }> => {
      const answer = await call('screenshot', args);
      const image = answer.content.find((part) => part.type === 'image');
      if (answer.isError || !image?.data) {
        throw new Error(`no picture: ${says(answer)}`);
      }
      return { said: says(answer), picture: await unseen.main(readPicture, image.data) };
    };
    /** What an answer says after its words: the result, and when it is and which change the screen shows. */
    const jsonOf = (answer: Answer): Record<string, any> => jsonIn(says(answer));
    /** Waits for a change, the latest where none is named: a change that is not drawn in twelve seconds says what is still on its way. */
    const wait = async (change?: number): Promise<Record<string, any>> => jsonOf(await call('console_wait', { ...(change === undefined ? {} : { change }), timeout: 12 }));

    // Nothing drives the page here: the console is on its station once it tells an agent of the station's arm, and has
    // started once the screen is at rest, which where software draws may take more than one asking.
    await expect.poll(async () => (jsonOf(await call('console_describe', FULL)) as { sites: Array<{ robots: unknown[] }> }).sites[0]?.robots.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
    // The console pins the lanes itself once it has seen enough of the station's frames, and that is a change too, the
    // station's. It is waited for here: made while a change below was waited for, it put the console a change ahead of it.
    type Logged = { by: string; changed: Array<{ lanes?: unknown[] }> };
    await expect
      .poll(async () => ((jsonOf(await call('console_changes')).changes ?? []) as Logged[]).some((one) => one.by === 'station' && one.changed.some((what) => (what.lanes?.length ?? 0) > 0)), { timeout: 30_000 })
      .toBe(true);
    await expect.poll(async () => (await wait()).done, { timeout: 40_000 }).toBe(true);
    const seen = await take();

    /**
     * With the window out of sight, the next change through the link is drawn, done and in the picture: the
     * timeline grows to take the bottom of the window, then gives it back, and each time the picture says it shows
     * that change, and its bottom is another colour than in the picture before. The timers keep time too.
     */
    // The second change takes the first back: the screen as it stood after the change before the first, whose number its receipt gave.
    let grew = 0;
    const changes: Array<[tool: string, args: () => Record<string, unknown>]> = [
      ['layout_resize', () => ({ panel: 'timeline', weight: 3 })],
      ['console_restore', () => ({ to: grew - 1 })],
      ['layout_resize', () => ({ panel: 'timeline', weight: 3 })],
    ];
    const change = (a: number[], b: number[]): number => Math.max(...a.map((channel, at) => Math.abs(channel - b[at]!)));
    let last = seen.picture;
    const worksUnseen = async (how: string): Promise<void> => {
      const [tool, args] = changes.shift()!;
      const made = await call(tool, args());
      expect(made.isError, says(made)).toBeFalsy();
      // The change's own number, from its receipt: what is waited for, and what each picture is to say it shows.
      const number = jsonOf(made).receipt.change as number;
      if (tool === 'layout_resize') {
        grew = number;
      }
      // The tree is read back: the one the verb made, or once that is taken back the default there was before it.
      expect(jsonOf(await call('layout_get')).default, `${how}: the tree after ${tool}`).toBe(tool === 'console_restore');
      const waited = await wait(number);
      expect(waited, `${how}: ${JSON.stringify(waited)}`).toMatchObject({ done: true, change: number, still: [] });
      expect(waited.console, how).toMatchObject({ change: number, drawn: number });
      // Taken at once: the frame is there already, not drawn by the taking of this picture and seen in the next.
      const now = await take({ settle: false });
      expect(now.said, how).toContain(`It shows change ${number}, taken at `);
      expect(change(last.bottom, now.picture.bottom), `${how}: the bottom of the picture after ${tool}`).toBeGreaterThan(4);
      last = now.picture;
      // A picture that waits for the screen first says the change it shows and the frame's moment, and nothing of what did not arrive.
      expect((await take()).said, how).toMatch(new RegExp(`^The console's window as it is now, \\d+ × \\d+ pixels: its own size\\. It shows change ${number}, frame drawn at \\d\\d:\\d\\d:\\d\\d\\.$`));
      // Twenty timers of 50 ms, one after another, take about a second. A hidden page's are let go once a second: a wait's
      // deadline, and a picture's, then came a second late, and these would take twenty.
      const tookMs = (await unseen.main(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(
          `new Promise((resolve) => { const began = performance.now(); let left = 20; const next = () => { left -= 1; if (left === 0) { resolve(performance.now() - began); } else { setTimeout(next, 50); } }; setTimeout(next, 50); })`,
        ),
      )) as number;
      expect(tookMs, `${how}: twenty timers of 50 ms`).toBeLessThan(5000);
    };

    // Behind another window, which is where an agent's console most often is: only on macOS, where it was met and where
    // this cover was tried. A window of the app's own counts as cover where it holds a page, and not where it holds
    // none. It is no BrowserWindow, so the console's stays the one the link asks. The page is told about a second
    // later, and nothing tells the test when: on a console that draws on, nothing changes. This comes before the
    // hiding because a window shown again may come up over a cover made in the same moment.
    if (process.platform === 'darwin') {
      await unseen.main(({ BaseWindow, BrowserWindow, WebContentsView }) => {
        const cover = new BaseWindow({ ...BrowserWindow.getAllWindows()[0]!.getBounds(), title: 'cover' });
        cover.setContentView(new WebContentsView());
        // Kept, so that it is not collected and closed while the test goes on.
        (globalThis as unknown as { cover: Electron.BaseWindow }).cover = cover;
      });
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await worksUnseen('covered');
      await unseen.main(() => (globalThis as unknown as { cover: Electron.BaseWindow }).cover.destroy());
    }

    // Hidden, as it is when the app is: the page is told at once.
    await unseen.main(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide());
    await expect.poll(() => unseen.main(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible())).toBe(false);
    await worksUnseen('hidden');

    // Closed to the tray (on Linux, where closing quits, left hidden) and left alone past the wake of the last call, it
    // draws a few times a second; the next call wakes it, and the change is drawn, waited for and pictured as before.
    if (process.platform !== 'linux') {
      await unseen.main(({ BrowserWindow }) => {
        const shown = BrowserWindow.getAllWindows()[0]!;
        shown.show();
        shown.close();
      });
    }
    await expect.poll(() => unseen.main(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => window.isVisible()))).toEqual([false]);
    await new Promise((resolve) => setTimeout(resolve, 7000));
    await worksUnseen('hidden, after resting');
    await client.close();
  } finally {
    await unseen.close();
    station.stop();
  }
});

/** What one rectangle of a picture holds, read where Electron reads images: the mean of each channel, how far the pixels spread, how far the channels are from each other (which is what false colour is), and a hash of its pixels, which changes with any one of them. */
function regionOf(app: ElectronApplication, data: string, region: { x: number; y: number; w: number; h: number }): Promise<{ mean: number[]; spread: number; colour: number; fingerprint: number }> {
  return app.evaluate(async ({ nativeImage }, { encoded, area }) => {
    const bitmap = nativeImage.createFromBuffer(Buffer.from(encoded, 'base64')).crop(area).toBitmap();
    const mean = [0, 0, 0];
    let squares = 0;
    let colour = 0;
    let fingerprint = 2166136261;
    const pixels = area.width * area.height;
    for (let pixel = 0; pixel < pixels; pixel += 1) {
      const at = pixel * 4;
      const blue = bitmap[at]!;
      const green = bitmap[at + 1]!;
      const red = bitmap[at + 2]!;
      mean[0] += red;
      mean[1] += green;
      mean[2] += blue;
      const luminance = (red + green + blue) / 3;
      squares += luminance * luminance;
      colour += Math.abs(red - blue);
      // FNV over the three channels: two pictures agree in it only where every pixel of them is the same.
      for (const channel of [red, green, blue]) {
        fingerprint = Math.imul(fingerprint ^ channel, 16777619) >>> 0;
      }
    }
    const shared = [mean.map((sum) => sum / pixels), colour / pixels];
    return {
      mean: shared[0] as number[],
      spread: Math.sqrt(Math.max(0, squares / pixels - (shared[0] as number[]).reduce((sum, value) => sum + value, 0) ** 2 / 9)),
      colour: shared[1] as number,
      fingerprint,
    };
  }, { encoded: data, area: { x: Math.round(region.x), y: Math.round(region.y), width: Math.round(region.w), height: Math.round(region.h) } });
}

test('a thermal camera is a component of its own: followed, drawn in a palette an agent sets, held at a recorded frame while paused, and told to an agent as a camera that records heat', async () => {
  drawsMuch();
  // The sample station writes a HikMicro thermal queue as the driver does, with a device record that holds no calibration.
  const station = await startStation(1, 'rich', { MOCK_ARM_SOURCE: 'bus', MOCK_THERMAL: '1' });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  const faults: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /HUD/.test(message.text())) {
      faults.push(message.text());
    }
  });
  page.on('pageerror', (error) => faults.push(`pageerror: ${String(error)}`));
  try {
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    await expect.poll(() => fs.existsSync(path.join(userData, 'agent.json')), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(path.join(userData, 'agent.json'), 'utf8')) as { mcp: { url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-thermal', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    const call = async (name: string, args?: Record<string, unknown>) => (await client.callTool(args === undefined ? { name } : { name, arguments: args })) as { isError?: boolean; content: { type: string; text?: string; data?: string; mimeType?: string }[] };
    // A drawing first, where there is one, and the JSON after it.
    const json = (answer: Awaited<ReturnType<typeof call>>): any => {
      // Words or a drawing come first, and a sentence where the screen is behind the latest change: the JSON is read from the line that opens it.
      const text = answer.content[0]!.text!;
      return jsonIn(text);
    };

    // The station has two cameras, and the agent is told which records light and which heat; the library has a kind for the second.
    // The thermal camera is known once a live frame points at one of its entries, a few frames in.
    await expect.poll(async () => json(await call('console_describe', FULL)).sites[0].cameras.length, { timeout: 10_000 }).toBe(2);
    // And followed: its stream live, a few frames in more.
    await expect.poll(async () => json(await call('console_describe', FULL)).sites[0].cameras[1]?.state, { timeout: 10_000 }).toBe('live');
    const said = json(await call('console_describe', FULL)).sites[0];
    expect(said.cameras.map((camera: { stream: string; label: string }) => [camera.label, camera.stream])).toEqual([
      ['Camera 1', 'video'],
      ['Thermal 1', 'thermal'],
    ]);
    const key = said.cameras[1].key as string;
    // Every queue the station showed in its latest frame is told, with what became of its payload there: the cameras', the servo bus's, the station's own, and the rest.
    const queueIds = said.queues.map((queue: { id: string }) => queue.id);
    expect(queueIds).toEqual(expect.arrayContaining([key.replace(/^camera:/, ''), 'video/ov5647', 'st3215/inference', 'system-info', 'st3215/meta']));
    expect(said.queues.filter((queue: { state: string }) => !['read', 'skipped', 'undecodable', 'failed'].includes(queue.state))).toEqual([]);
    expect(said.cameras[1].showing).toBe('live');
    expect(json(await call('library_list', FULL)).kinds.map((kind: { kind: string }) => kind.kind)).toContain('thermal');
    // The library says what a thermal takes by way of options, and a call that gives its panel what it does not take is refused in words.
    const kinds = json(await call('library_list', FULL)).kinds as Array<{ kind: string; options?: Record<string, { default: string; oneOf?: string[] }> }>;
    expect(kinds.find((kind) => kind.kind === 'thermal')?.options?.palette).toMatchObject({ default: 'iron', oneOf: ['arctic', 'iron', 'silver', 'terminator'] });
    const wrong = await call('layout_options', { panel: `thermal ${key}`, options: { palette: 'lava' } });
    expect(wrong.isError).toBe(true);
    expect(wrong.content[0]!.text).toContain('"palette" is one of arctic, iron, silver, terminator; "lava" is not');
    const untold = await call('layout_options', { panel: `thermal ${key}`, options: { scale: 2 } });
    expect(untold.isError).toBe(true);
    expect(untold.content[0]!.text).toContain('a thermal takes "palette" by way of options; not "scale"');
    // The default arrangement places each as its kind, the thermal camera in the pictures' column beside the bench, the traces under both.
    const tree = json(await call('layout_get', FULL)).tree as { column: Array<{ column?: Array<{ kind?: string; row?: Array<{ column?: Array<{ kind: string }> }> }> }> };
    expect(tree.column[0]!.column![0]!.row![1]!.column!.map((node) => node.kind)).toEqual(['camera', 'thermal']);
    expect(tree.column[0]!.column![1]!.kind).toBe('signals');
    // And a call that puts the thermal camera in its own panel's place as a camera is refused, in words that say what to do.
    const refused = await call('layout_replace', { panel: `thermal ${key}`, withKind: 'camera', withKey: key });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toContain('records heat, not light: it is placed as a thermal');

    // Its tile is on the screen, with a picture: false colour, which is channels that differ.
    const thermalRect = (): Promise<{ x: number; y: number; w: number; h: number } | undefined> =>
      page.evaluate(() => JSON.parse(document.querySelector('.console')?.getAttribute('data-regions') ?? 'null')?.thermals?.[0]);
    await expect.poll(thermalRect, { timeout: 10_000 }).toBeTruthy();
    await page.waitForTimeout(4000);
    const tile = (await thermalRect())!;
    expect(tile.w).toBeGreaterThan(200);
    // Once, as a thermal: the thermal camera is not placed as a camera too, which showed a second, empty tile.
    const regions = await page.evaluate(() => JSON.parse(document.querySelector('.console')?.getAttribute('data-regions') ?? 'null'));
    expect([regions.cameras.length, regions.thermals.length]).toEqual([1, 1]);
    expect(regions.placed.filter((at: { component: { kind: string } }) => at.component.kind === 'camera' || at.component.kind === 'thermal').map((at: { component: { kind: string; key: string } }) => `${at.component.kind}:${at.component.key}`)).toEqual(['camera:camera:video/ov5647', `thermal:${key}`]);
    // The picture, where it is inside the tile, under its label, as the console's own screenshot tool sees it.
    const area = { x: tile.x + 20, y: tile.y + 46, w: tile.w - 40, h: tile.h - 56 };
    const pictureNow = async (name?: string): Promise<{ mean: number[]; spread: number; colour: number; fingerprint: number }> => {
      const taken = await call('screenshot');
      const data = taken.content.find((part) => part.type === 'image')!.data!;
      if (name) {
        fs.writeFileSync(path.join(shots, name), Buffer.from(data, 'base64'));
      }
      return regionOf(app, data, area);
    };
    const iron = await pictureNow('11-thermal.png');
    expect(iron.spread).toBeGreaterThan(12);
    expect(iron.colour).toBeGreaterThan(6);
    // Iron is black through red to white: almost no blue. Arctic is blue through green to yellow.
    expect(iron.mean[2]).toBeLessThan(70);

    // The thermal camera's panel, pictured: not its rectangle of the screen but the frame it is showing, at the frame's own size
    // (the sensor's, 256 × 192), in the palette the panel draws it in; and the words say what the picture is and when its frame is from.
    const framed = async (args: Record<string, unknown>) => {
      const taken = await call('screenshot', args);
      const image = taken.content.find((part) => part.type === 'image');
      return { taken, text: taken.content[0]!.text ?? '', mimeType: image?.mimeType, picture: image?.data ? await pictureOf(app, image.data) : null, whole: image?.data ? await regionOf(app, image.data, { x: 0, y: 0, w: 256, h: 192 }) : null };
    };
    // By the title it shows, without regard to case.
    const frame = await framed({ panel: 'thermal 1' });
    expect(frame.taken.isError, frame.text).toBeFalsy();
    expect(frame.text.startsWith(`The panel thermal ${key} (Thermal 1) of ${said.id}: the thermal camera's own frame as the panel draws it, in its palette, and not the screen, 256 × 192 pixels: the frame's own size. `), frame.text).toBe(true);
    // The mock's thermal camera holds no calibration, and the caption says what its picture measures: nothing in degrees.
    expect(frame.text).toMatch(/It is live: the newest frame the camera's stream gave, from \d\d:\d\d:\d\d by the station's clock \(\d+ ms\)\. It measures no temperatures: not calibrated\. It shows change \d+, taken at \d\d:\d\d:\d\d/);
    expect(frame.mimeType).toBe('image/png');
    expect([frame.picture!.width, frame.picture!.height]).toEqual([256, 192]);
    // The panel on the screen is another size: a picture of its rectangle would have been that.
    expect([Math.round(tile.w), Math.round(tile.h)]).not.toEqual([256, 192]);
    expect(frame.picture!.undrawn).toBe(0);
    expect(frame.picture!.spread).toBeGreaterThan(8);
    // In iron, as the panel is: almost no blue. Read as a region is read, with the channels in their order.
    expect(frame.whole!.mean[2]).toBeLessThan(70);
    fs.writeFileSync(path.join(shots, '11-thermal-frame.png'), Buffer.from((await call('screenshot', { panel: 'Thermal 1' })).content.find((part) => part.type === 'image')!.data!, 'base64'));
    // By its kind, which the site has one of; twice the frame's size, as a JPEG.
    const twice = await framed({ site: said.id, panel: 'thermal', scale: 2, format: 'jpeg' });
    expect(twice.taken.isError, twice.text).toBeFalsy();
    expect(twice.mimeType).toBe('image/jpeg');
    expect([twice.picture!.width, twice.picture!.height]).toEqual([512, 384]);
    expect(twice.text).toContain("512 × 384 pixels: larger than the frame's own 256 × 192.");
    // The other camera records light, and the sample station's frames of it hold no picture: its panel has no frame to show,
    // and that is said, with no picture of an empty tile in its place.
    const lightless = await call('screenshot', { panel: 'Camera 1' });
    expect(lightless.isError).toBe(true);
    expect(lightless.content.map((part) => part.type)).toEqual(['text']);
    expect(lightless.content[0]!.text).toContain(`the panel camera ${said.cameras[0].key} (Camera 1) of ${said.id} has no frame to picture: the camera has shown no frame yet`);

    // A palette set through the link is drawn at once: the picture on screen is drawn again in it, as it was.
    // The panel by the title it shows, as its picture was asked for.
    expect((await call('layout_options', { panel: 'Thermal 1', options: { palette: 'arctic' } })).isError, 'the palette set').toBeFalsy();
    await expect.poll(async () => (await pictureNow()).mean[2], { timeout: drawS * 1000 }).toBeGreaterThan(iron.mean[2] + 30);
    // And the frame handed back is the frame as it is drawn: in the palette just set.
    await expect.poll(async () => (await framed({ panel: 'Thermal 1' })).whole!.mean[2], { timeout: drawS * 1000 }).toBeGreaterThan(frame.whole!.mean[2] + 30);
    const arctic = await pictureNow('11-thermal-arctic.png');
    expect(json(await call('layout_get', FULL)).tree).toMatchObject({ column: [{ column: [{ row: [{}, { column: [{}, { kind: 'thermal', key, options: { palette: 'arctic' } }] }] }, { kind: 'signals' }] }, {}] });
    // And back again by a call that gives the panel no options at all: without "merge" they are all it has.
    expect((await call('layout_options', { panel: 'thermal', options: {} })).isError, 'the options taken back').toBeFalsy();
    await expect.poll(async () => (await pictureNow()).mean[2], { timeout: drawS * 1000 }).toBeLessThan(arctic.mean[2] - 30);

    // Pausing the timeline holds the picture at the frame recorded at the moment shown: a click on the band, a moment
    // the camera had recorded by. The tile says it is a recorded frame, an agent is told so, and the picture stands still.
    const band = page.getByRole('slider', { name: /Timeline/ });
    const box = (await band.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.97, box.y + box.height * 0.5);
    await expect(page.locator('.state')).toHaveText('paused');
    const showing = async (): Promise<string> => json(await call('console_describe', FULL)).sites[0].cameras[1]!.showing as string;
    await expect.poll(showing, { timeout: 10_000 }).toBe('recorded');
    const held = await pictureNow('11-thermal-recorded.png');
    await page.waitForTimeout(1500);
    const still = await pictureNow();
    // Held, it is the same to the pixel while the camera goes on recording: a moment earlier it changed with every frame.
    expect(still.fingerprint).toBe(held.fingerprint);
    expect(held.spread).toBeGreaterThan(12);
    // The panel's picture is that recorded frame, and says so, with the moment the frame is from; and it stands still too.
    await expect.poll(async () => (await framed({ panel: 'Thermal 1' })).text, { timeout: drawS * 1000 }).toMatch(/It is the frame recorded at the moment the timeline is paused on, from \d\d:\d\d:\d\d by the station's clock \(\d+ ms\)\./);
    const heldFrame = await framed({ panel: 'Thermal 1' });
    expect([heldFrame.picture!.width, heldFrame.picture!.height]).toEqual([256, 192]);
    await page.waitForTimeout(700);
    expect((await framed({ panel: 'Thermal 1' })).whole!.fingerprint).toBe(heldFrame.whole!.fingerprint);

    // Space returns to live, and the picture moves again: the next frame the camera records is drawn.
    await page.keyboard.press('Space');
    await expect(page.locator('.state')).toHaveText('live');
    await expect.poll(showing, { timeout: 5000 }).toBe('live');
    await expect.poll(async () => (await pictureNow()).fingerprint, { timeout: drawS * 1000 }).not.toBe(held.fingerprint);
    // The panel's picture is live again, and of another frame than the one it was held at.
    await expect.poll(async () => (await framed({ panel: 'Thermal 1' })).text, { timeout: drawS * 1000 }).toContain("It is live: the newest frame the camera's stream gave");
    await expect.poll(async () => (await framed({ panel: 'Thermal 1' })).whole!.fingerprint, { timeout: drawS * 1000 }).not.toBe(heldFrame.whole!.fingerprint);
    await client.close();
    // Nothing was left unread, and the HUD said nothing of a fault.
    expect(faults).toEqual([]);
    expect(await page.evaluate(() => document.querySelector('.notices')?.textContent ?? '')).not.toContain('could not be read');
  } finally {
    await app.close();
    station.stop();
  }
});

test('a camera\'s panel is pictured as the frame it shows where the HUD draws on the main thread too', async () => {
  // A camera's frames are decoded where they are drawn: in the worker, or on the main thread where the worker is not used.
  // The frame a picture of the panel is made of is handed back from either, the same way.
  const station = await startStation(1, 'rich', { MOCK_ARM_SOURCE: 'bus', MOCK_THERMAL: '1' });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' });
  try {
    await page.addInitScript(() => {
      localStorage.setItem('normacore-cockpit.hud', 'main');
    });
    await page.reload();
    await page.getByLabel('Station address').fill(station.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    await expect(page.getByText('Drawing on the main thread')).toBeVisible();
    await expect.poll(() => fs.existsSync(path.join(userData, 'agent.json')), { timeout: 10_000 }).toBe(true);
    const { mcp } = JSON.parse(fs.readFileSync(path.join(userData, 'agent.json'), 'utf8')) as { mcp: { url: string; headers: Record<string, string> } };
    const client = new Client({ name: 'cockpit-e2e-frame-main', version: '0' }, { capabilities: {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcp.url), { requestInit: { headers: mcp.headers } }));
    const framed = async () => (await client.callTool({ name: 'screenshot', arguments: { panel: 'thermal' } })) as { isError?: boolean; content: { type: string; text?: string; data?: string; mimeType?: string }[] };
    // Until the thermal camera is known there is no such panel, and until its first frame is drawn no frame: each is said, and then there is a picture.
    await expect.poll(async () => ((await framed()).isError ? 'refused' : 'pictured'), { timeout: 20_000 }).toBe('pictured');
    const taken = await framed();
    expect(taken.content[0]!.text).toContain("the thermal camera's own frame as the panel draws it, in its palette, and not the screen, 256 × 192 pixels: the frame's own size.");
    const picture = await pictureOf(app, taken.content.find((part) => part.type === 'image')!.data!);
    expect([picture.width, picture.height]).toEqual([256, 192]);
    expect(picture.undrawn).toBe(0);
    expect(picture.spread).toBeGreaterThan(8);
    await client.close();
  } finally {
    await app.close();
    station.stop();
  }
});

test('two stations are two sites of one console: each with its own bench and its own timeline, arranged by one tree and told to an agent', async () => {
  // Two sample stations with instance ids, so that their queues and their adapters differ as two stations' do:
  // an SO-101 arm on the first, an ElRobot arm and a thermal camera on the second.
  const benchA = await startStation(1, 'rich', { MOCK_ARM_SOURCE: 'bus', MOCK_STATION_ID: 'bench-a' });
  const lab = await startStation(1, 'rich', { MOCK_ARM: 'elrobot', MOCK_ARM_SOURCE: 'bus', MOCK_THERMAL: '1', MOCK_STATION_ID: 'bench-b' });
  const { app, page, userData } = await launch({ COCKPIT_AGENT: '1' }, ['--station', benchA.url]);
  // A third station, started further down: stopped with the other two as the test ends, where it was started at all.
  let third: { stop: () => void } | null = null;
  const faults: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /HUD/.test(message.text())) {
      faults.push(message.text());
    }
  });
  page.on('pageerror', (error) => faults.push(`pageerror: ${String(error)}`));
  try {
    // Opened on the first by the command line, with no stop at the form; the second is attached from the bar.
    await expect(page.locator('.state')).toHaveText('live', { timeout: 20_000 });
    await expect(page.locator('h1')).toHaveCount(0);
    await page.getByRole('button', { name: '+' }).click();
    await page.getByLabel('Address of another station').fill(lab.url);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.locator('.add-site')).toHaveCount(0);

    // The newly attached site is selected and visible even in a crowded bar.
    const sites = page.locator('.sites .site:not(.add)');
    const label = (url: string): string => new URL(url).host;
    await expect(sites).toHaveText([`${label(benchA.url)}live`, `${label(lab.url)}live`], { timeout: 20_000 });
    await expect(sites.nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(sites.nth(1)).toBeInViewport();
    await sites.nth(0).click();
    // Each site's timeline is its own band, named for its site.
    await expect(page.getByRole('slider', { name: /^Timeline of 127\.0\.0\.1:\d+\. / })).toHaveCount(2);

    const file = path.join(userData, 'agent.json');
    await expect.poll(() => fs.existsSync(file), { timeout: 10_000 }).toBe(true);
    const { url, token } = JSON.parse(fs.readFileSync(file, 'utf8')) as { url: string; token: string };
    const call = (method: string, params: unknown = null, site?: string): Promise<{ ok: boolean; result?: Record<string, any>; error?: { message: string } }> =>
      fetch(`${url}/rpc`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ method, params, ...(site === undefined ? {} : { site }) }),
      }).then((response) => response.json());
    const describe = async (): Promise<Array<Record<string, any>>> => {
      const said = await call('console.describe', FULL);
      expect(said.ok, JSON.stringify(said)).toBe(true);
      return said.result!.sites;
    };

    // An agent is told both sites, in the console's order, each with what its own station has: the arms differ, and only the second has a thermal camera.
    const [first, second] = await describe();
    expect(first.id).toMatch(/^127-0-0-1-\d+$/);
    expect([first.label, second.label]).toEqual([label(benchA.url), label(lab.url)]);
    expect(first.queues.every((queue: { id: string }) => queue.id.startsWith('/bench-a/'))).toBe(true);
    expect(second.queues.every((queue: { id: string }) => queue.id.startsWith('/bench-b/'))).toBe(true);
    await expect.poll(async () => describe().then((all) => all.map((site) => [site.robots[0]?.model, site.cameras.length])), { timeout: 10_000 }).toEqual([
      ['so101', 1],
      ['elrobot', 2],
    ]);
    // The same arm key means nothing across sites: a robot's key is its own site's.
    expect(second.cameras.map((camera: { stream: string }) => camera.stream)).toEqual(expect.arrayContaining(['video', 'thermal']));
    // What is wrong on the console is one list, a line a problem with its site before it. This bench's own: a servo of the
    // second arm that was never calibrated, and three cameras nothing places. Narrowed to a site it is that site's part
    // of the same list, with how many more there are elsewhere.
    const wrongSaid = await call('console.describe', { detail: 'problems' });
    expect(wrongSaid.ok, JSON.stringify(wrongSaid)).toBe(true);
    const wrongLines = (wrongSaid.result!.words as string).split('\n');
    expect(wrongLines[0]).toBe('What is wrong on the console:');
    expect(wrongLines).toContain(`- [${first.id}] nothing says where Camera 1 is: it is shown live, and is not on the bench`);
    expect(wrongLines).toContain(`- [${second.id}] nothing says where Thermal 1 is: it is shown live, and is not on the bench`);
    expect(wrongLines.some((line) => line.startsWith(`- [${second.id}] `) && line.includes('motor 7 has no calibrated range')), wrongSaid.result!.words).toBe(true);
    expect(wrongSaid.result!.wrong, JSON.stringify(wrongSaid)).toContainEqual({ site: second.id, camera: 'Thermal 1', said: 'nothing says where Thermal 1 is: it is shown live, and is not on the bench' });
    const firstWrong = await call('console.describe', { detail: 'problems' }, first.id);
    expect(firstWrong.result!.words, JSON.stringify(firstWrong)).toMatch(new RegExp(`^What is wrong on site ${first.id}:\\n- `));
    expect(firstWrong.result!.words).not.toContain('Thermal 1');
    // The list ends the answer, unless the screen has not drawn the latest change yet, which a slower machine says on
    // the line after it.
    expect(firstWrong.result!.words).toMatch(/\n\d+ more things are wrong elsewhere: console\.describe with "detail": "problems" lists them\.(\nThe screen shows change \d+: change \d+ is not drawn yet\.)?$/);

    // The screen is divided by one tree: a bench for each site, over its own timeline.
    const regions = async (): Promise<{ recordings: { x: number; y: number; w: number; h: number } | null; sites: Array<{ site: string; bench: { x: number; y: number; w: number; h: number } | null; timeline: { x: number; y: number; w: number; h: number } | null }>; benches: unknown }> =>
      page.evaluate(() => JSON.parse(document.querySelector('.console')?.getAttribute('data-regions') ?? 'null'));
    await regionsDrawn(page);
    await expect.poll(async () => (await regions()).sites.map((own) => own.bench !== null && own.timeline !== null), { timeout: 10_000 }).toEqual([true, true]);
    // Wait for the new scene and its animation before measuring or interacting with it.
    const still = async (): Promise<void> => {
      const waited = await call('console.wait', { timeout: 30 });
      expect(waited.ok, JSON.stringify(waited)).toBe(true);
      expect(waited.result, JSON.stringify(waited)).toMatchObject({ done: true });
    };
    await still();
    const laid = await regions();
    expect(Math.abs(laid.sites[0]!.bench!.w - laid.sites[1]!.bench!.w)).toBeLessThan(1);
    expect(laid.sites[0]!.bench!.x).toBeLessThan(laid.sites[1]!.bench!.x);
    expect(laid.sites[0]!.timeline!.x).toBeLessThan(laid.sites[1]!.timeline!.x);
    expect(laid.sites.map((own) => own.site)).toEqual([first.id, second.id]);
    await page.waitForTimeout(3000);
    await shot(page, '12-two-sites.png');
    // Both benches are drawn, in 3D: each has its floor under where its robots would stand.
    const screen = (await page.screenshot()).toString('base64');
    for (const own of laid.sites) {
      // oxlint-disable-next-line no-await-in-loop
      const bench = await regionOf(app, screen, { x: own.bench!.x + 8, y: own.bench!.y + 40, w: own.bench!.w - 16, h: own.bench!.h - 56 });
      expect(bench.spread, own.site).toBeGreaterThan(3);
    }

    // A call about a bench names its site: the second's arm is said what it is, and the first's is left alone.
    const unnamed = (await describe())[1]!.robots[0] as { key: string; label: string };
    const arm = unnamed.key;
    const named = await call('bench.set', { thing: arm, label: 'The arm by the door' }, second.id);
    expect(named.ok, JSON.stringify(named)).toBe(true);
    // The receipt says whose bench it was: the site named, and the robot by what that bench calls it now.
    expect(named.result!.receipt.changed, JSON.stringify(named)).toEqual([{ site: second.id, robot: 'The arm by the door', said: 'label is now "The arm by the door"' }]);
    const [afterFirst, afterSecond] = await describe();
    expect(afterSecond.robots[0].label).toBe('The arm by the door');
    expect(afterFirst.robots[0].label).not.toBe('The arm by the door');
    // A site the console does not show is refused in words, and a call that names none is the first site's.
    const noSuch = await call('bench.describe', null, 'field');
    expect(noSuch).toMatchObject({ ok: false, error: { message: `there is no site "field"; the console shows several: ${first.id}, ${second.id}` } });
    // A refusal says when it is and which change the screen shows, as every answer does.
    expect((noSuch as { console?: unknown }).console, JSON.stringify(noSuch)).toMatchObject({ nowMs: expect.any(Number), change: expect.any(Number), drawn: expect.any(Number) });
    expect((await call('bench.describe')).result!.site).toBe(first.id);
    // Taken back: the screen as it stood before the arm was named. It is the second site's bench that is put back, said by
    // that site's id with whose change it was; the first site's is not touched. The benches are read back.
    const namedAs = named.result!.receipt.change as number;
    const undone = await call('console.restore', { to: namedAs - 1 });
    expect(undone.ok, JSON.stringify(undone)).toBe(true);
    expect(undone.result!.receipt.changed, JSON.stringify(undone)).toEqual([
      { site: second.id, said: `what is said of its bench is back as after change ${namedAs - 1}; altered since by change ${namedAs} (the agent)` },
    ]);
    expect(undone.result!.warnings).toBeUndefined();
    const [backFirst, backSecond] = await describe();
    expect(backSecond.robots[0].label).toBe(unnamed.label);
    expect(backFirst.robots[0].label).toBe(afterFirst.robots[0].label);

    // An agent places a component in a site by its id, which travels beside the call: the first site's bench gets a robot tile
    // of its own arm. The panel it goes beside is looked for in that site too, each site having a bench.
    const placed = await call('layout.place', { kind: 'robot', key: afterFirst.robots[0].key, beside: 'bench', side: 'right' }, first.id);
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    // The receipt names the panel placed, in its site; the tree after is read.
    expect(placed.result!.receipt.changed, JSON.stringify(placed)).toEqual([{ site: first.id, panel: `robot ${afterFirst.robots[0].key}`, said: 'placed on the screen' }]);
    // A row of the two sites' columns, each still its main area over its own timeline; the first's now holds the tile beside its bench.
    const tree = (await call('layout.get', FULL)).result!.tree;
    expect(tree.row).toHaveLength(2);
    expect(tree.row[0].column[1].kind).toBe('timeline');
    // Its row holds the bench, the new tile right beside it as asked, and its camera, with the traces under them; every component says its site.
    expect(tree.row[0].column[0].column[0].row.flatMap((node: { kind?: string; site?: string; column?: { kind: string; site: string }[] }) => (node.kind ? [[node.kind, node.site]] : (node.column ?? []).map((inner) => [inner.kind, inner.site])))).toEqual([
      ['bench', first.id],
      ['robot', first.id],
      ['camera', first.id],
    ]);
    expect(tree.row[0].column[0].column[1]).toMatchObject({ kind: 'signals', site: first.id });
    // The second site's column is as it was: its bench and cameras over its own timeline, every component in its site.
    expect(tree.row[1].column[1].kind).toBe('timeline');
    expect(tree.row[1].column[0].column[0].row[0]).toMatchObject({ kind: 'bench', site: second.id });
    // A tree that forgets a site is warned of it.
    const forgot = await call('layout.set', { row: [{ kind: 'bench', site: first.id }] });
    expect(forgot.ok, JSON.stringify(forgot)).toBe(true);
    expect(forgot.result!.warnings).toEqual([`site "${second.id}" is placed nowhere: its components are placed with {"site":"${second.id}"}`]);
    await call('layout.reset');
    // The screen travels back to the default arrangement; a click meanwhile lands on whatever is passing under it.
    await still();

    // The timelines are independent: scrubbing the first site's leaves the second following live.
    const bands = page.getByRole('slider', { name: /Timeline of/ });
    const box = (await bands.nth(0).boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect(bands.nth(0)).toHaveAttribute('aria-valuetext', /frame \d+/, { timeout: 15_000 });
    await expect(bands.nth(1)).toHaveAttribute('aria-valuetext', 'following live');
    await expect(page.locator('.state')).toHaveText('paused');
    // The bar acts on the site that is current: making the second current, the bar follows it.
    await sites.nth(1).click();
    await expect(page.locator('.state')).toHaveText('live');
    await expect(bands.nth(0)).toHaveAttribute('aria-valuetext', /frame \d+/);
    await page.waitForTimeout(1500);
    await shot(page, '13-two-sites-scrubbed.png');

    // An agent places the recordings band above both sites: every site's recording on one clock, the console's.
    const bandPlaced = await call('layout.place', { kind: 'recordings', side: 'above', weight: 0.2 });
    expect(bandPlaced.ok, JSON.stringify(bandPlaced)).toBe(true);
    const merged = page.getByRole('slider', { name: /^Recordings of the sites on one clock/ });
    await expect(merged).toBeVisible();
    // The band grows into its place as the sites' columns make room; waited for, as before any other gesture.
    await still();
    const bandBox = (await merged.boundingBox())!;
    expect(bandBox.height).toBeGreaterThan(90);
    expect(bandBox.y + bandBox.height).toBeLessThanOrEqual((await regions()).sites[0]!.timeline!.y);
    expect((await regions()).recordings).toMatchObject({ x: expect.any(Number), w: expect.any(Number) });
    // A site's recording as the console tells it: the first paused from the scrub above, the second following live; each clock read.
    expect((await describe()).map((site) => [site.recording.follow, typeof site.recording.clockOffsetMs])).toEqual([[false, 'number'], [true, 'number']]);

    // One drag on the band puts both sites at one moment, each by its own station's clock. The sample stations share this machine's clock,
    // so the two cursors, read on the console's clock, stand within a ping's noise of each other.
    const onConsole = (recording: { cursorMs: number | null; clockOffsetMs: number | null }): number => recording.cursorMs! - recording.clockOffsetMs!;
    const drag = async (from: number, to: number): Promise<void> => {
      await page.mouse.move(bandBox.x + bandBox.width * from, bandBox.y + bandBox.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(bandBox.x + bandBox.width * to, bandBox.y + bandBox.height * 0.5, { steps: 6 });
      await page.mouse.up();
    };
    await drag(0.4, 0.45);
    await expect(bands.nth(0)).toHaveAttribute('aria-valuetext', /frame \d+/, { timeout: 15_000 });
    await expect(bands.nth(1)).toHaveAttribute('aria-valuetext', /frame \d+/, { timeout: 15_000 });
    const [heldArc, heldLab] = (await describe()).map((site) => site.recording);
    expect([heldArc.follow, heldLab.follow]).toEqual([false, false]);
    expect(Math.abs(onConsole(heldArc) - onConsole(heldLab))).toBeLessThan(50);
    expect(await merged.getAttribute('aria-valuetext')).toBe('2 of 2 sites paused');
    await page.waitForTimeout(1500);
    await shot(page, '14-two-sites-recordings.png');

    // An agent seeks both to one moment ten seconds before, and each cursor stands within 50 ms of it; then Space on the band returns both to live.
    const moment = onConsole(heldArc) - 10_000;
    const sought = await call('sites.seek', { toMs: moment });
    expect(sought.ok, JSON.stringify(sought)).toBe(true);
    // The receipt names each site whose timeline it moved; where each cursor stands is read.
    expect((sought.result!.receipt.changed as Array<{ site: string }>).map((one) => one.site), JSON.stringify(sought)).toEqual([first.id, second.id]);
    expect(sought.result!.warnings).toBeUndefined();
    for (const site of await describe()) {
      expect(Math.abs(onConsole(site.recording) - moment)).toBeLessThan(50);
    }
    expect((await call('sites.seek', { toMs: moment, sites: ['nowhere'] })).ok).toBe(false);
    await merged.focus();
    await page.keyboard.press('Space');
    await expect(bands.nth(0)).toHaveAttribute('aria-valuetext', 'following live');
    await expect(bands.nth(1)).toHaveAttribute('aria-valuetext', 'following live');
    expect((await describe()).map((site) => site.recording.follow)).toEqual([true, true]);

    // The first site is paused again by its own band, as the rest of this test expects of it; an agent returning one site to live leaves the other.
    await drag(0.5, 0.55);
    await expect(bands.nth(1)).toHaveAttribute('aria-valuetext', /frame \d+/, { timeout: 15_000 });
    const oneLive = await call('sites.live', { sites: [second.id] });
    expect((oneLive.result!.receipt.changed as Array<{ site: string; said: string }>).map((one) => [one.site, one.said.includes('follows the station live')]), JSON.stringify(oneLive)).toEqual([[second.id, true]]);
    await expect(bands.nth(1)).toHaveAttribute('aria-valuetext', 'following live');
    await expect(bands.nth(0)).toHaveAttribute('aria-valuetext', /frame \d+/);

    // Launched again with a station, the running console takes it as a third site instead of opening another window.
    const extra = await startStation(1, 'plain');
    third = extra;
    // What it says on its way out is kept, so that a launch that fails says why.
    execFileSync(electronPath, [...ciFlags, mainJs, `--station=${extra.url}`], { env: { ...process.env, COCKPIT_USER_DATA: userData }, stdio: ['ignore', 'ignore', 'pipe'] });
    await expect(sites).toHaveText([`${label(benchA.url)}paused`, `${label(lab.url)}live`, `${label(extra.url)}live`], { timeout: 20_000 });
    expect((await describe()).map((site) => site.label)).toEqual([label(benchA.url), label(lab.url), label(extra.url)]);

    // Taking the current site out leaves the others: the second is still the one the bar acts on, so it goes.
    await expect(page.locator('.state')).toHaveText('live');
    await page.getByRole('button', { name: 'Remove site' }).click();
    await expect(sites).toHaveCount(2);
    expect((await describe()).map((site) => site.label)).toEqual([label(benchA.url), label(extra.url)]);
    // Its bench, robots and thermal camera are taken out of the HUD with it, and the drawing goes on without a word.
    const after = await call('console.wait', { timeout: 5 });
    expect(after.result?.failing, JSON.stringify(after)).toBeUndefined();
    await expect(page.locator('.console')).not.toHaveAttribute('data-hud-errors');
    expect(faults).toEqual([]);
  } finally {
    await app.close();
    benchA.stop();
    lab.stop();
    third?.stop();
  }
});
