#!/usr/bin/env node
// Opens the built cockpit against a real station, read-only, and saves what it shows:
// a picture and a short report per direction, or a picture at each of a series of moments
// (to see the bench's camera go round its orbit), or the same with a tree of station given.
//
//   npm run build
//   node scripts/look-station.mjs <station-url> <out-dir> [--theme carbon,cockpit] [--at 13,20,25] [--layout '<tree as JSON>'] [--name bench]
//   node scripts/look-station.mjs <station-url> <out-dir> --burst 25     # the bench panel as often as can be, from live
//
// Nothing is clicked and no command is sent. The first robots are in about twelve seconds after
// the station is live; a moment asked for before then shows fewer of them. A burst is for watching
// how they arrive: compare `stamps.json` with how each picture differs from the one before.
// One page is looked at, in order: an await inside a loop here is a step after the last one.
// oxlint-disable no-await-in-loop
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { _electron: electron } = require('@playwright/test');
const electronPath = require('electron');
const packageRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const mainJs = join(packageRoot, 'dist-electron', 'electron', 'main.js');
const dist = join(packageRoot, 'dist');

const [station, outDir, ...rest] = process.argv.slice(2);
if (!station || !outDir) {
  console.error('usage: look-station.mjs <station-url> <out-dir> [--theme carbon,cockpit] [--at 13,20,25] [--layout <tree as JSON>] [--name bench] [--burst <seconds>]');
  process.exit(2);
}
const options = { theme: 'carbon', at: null, layout: null, name: 'station', burst: null };
for (let index = 0; index < rest.length; index += 1) {
  const flag = rest[index];
  if (flag === '--theme' || flag === '--at' || flag === '--layout' || flag === '--name' || flag === '--burst') {
    options[flag.slice(2)] = rest[index + 1] ?? '';
    index += 1;
  } else {
    console.error(`unknown argument: ${flag}`);
    process.exit(2);
  }
}
if (!existsSync(mainJs) || !existsSync(join(dist, 'index.html'))) {
  console.error('build first: npm run build');
  process.exit(1);
}
const themes = options.theme.split(',').filter(Boolean);
const moments = options.at ? options.at.split(',').map(Number) : null;
const burst = options.burst ? Number(options.burst) : null;
if (burst !== null && !(burst > 0)) {
  console.error('--burst takes a number of seconds');
  process.exit(2);
}
if (moments?.some((seconds) => !Number.isFinite(seconds))) {
  console.error('--at takes seconds, as 13,20,25');
  process.exit(2);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.map': 'application/json', '.ico': 'image/x-icon' };
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://x').pathname;
  const file = extname(path) ? join(dist, path) : join(dist, 'index.html');
  if (!existsSync(file)) {
    response.writeHead(404).end('not found');
    return;
  }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  response.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
mkdirSync(outDir, { recursive: true });
const userData = mkdtempSync(join(tmpdir(), 'cockpit-look-'));
const errors = [];

/** The renderer's address for a direction, with the station and, where there is one, the tree. */
const address = (theme) => {
  const link = { theme, station };
  if (options.layout) {
    link.layout = options.layout;
  }
  return `${origin}/?${new URLSearchParams(link)}`;
};

/** Waits until the console is live and the first robots are in. */
async function settle(page, url) {
  await page.goto(url);
  await page.waitForSelector('.console[data-hud] .state[data-state="live"]', { timeout: 90_000 });
  await page.waitForTimeout(12_000);
}

const reportOf = (page) =>
  page.evaluate(() => {
    const root = document.querySelector('.console');
    return {
      hud: root?.getAttribute('data-hud'),
      backend: root?.getAttribute('data-backend'),
      regions: JSON.parse(root?.getAttribute('data-regions') ?? 'null'),
      status: document.querySelector('.state')?.textContent ?? null,
      endpoint: document.querySelector('.endpoint')?.textContent ?? null,
    };
  });

const writeReport = (file, report) =>
  writeFileSync(
    file,
    [
      `hud: ${report.hud}, backend: ${report.backend}`,
      `endpoint: ${report.endpoint}`,
      `status: ${report.status}`,
      `bench: ${report.regions?.sites?.[0]?.bench ? `${Math.round(report.regions.bench.w)} × ${Math.round(report.regions.bench.h)}` : 'none'}; robot tiles: ${report.regions?.robots?.length ?? 'n/a'}; cameras: ${report.regions?.cameras?.length ?? 'n/a'}; lanes: ${report.regions?.lanes?.length ?? 'n/a'}`,
    ].join('\n'),
  );

/** The whole window, as often as a picture can be taken from the first moment, at the display's own scale. */
async function burstOf(page, seconds) {
  // Not clipped and not scaled to CSS pixels: either makes the browser draw the page under a temporary
  // emulation for each picture, which flashes on the screen (the page shrunk into a corner, thirty times
  // a second) though nothing in the page can see it. Crop and reduce the pictures afterwards instead.
  const began = Date.now();
  const stamps = [];
  let index = 0;
  while (Date.now() - began < seconds * 1000) {
    const file = join(outDir, `${String(index).padStart(3, '0')}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 80 });
    stamps.push({ index, at: Date.now() - began });
    index += 1;
  }
  writeFileSync(join(outDir, 'stamps.json'), JSON.stringify(stamps));
  console.log(`${index} pictures over ${seconds}s`);
}

/** One direction, a picture at each moment asked for; or a picture and a report per direction. */
async function stills(page) {
  // The first robots are in by twelve seconds; pictures are taken from there.
  let at = 0;
  const waitUntil = async (seconds) => {
    if (seconds > at) {
      await page.waitForTimeout((seconds - at) * 1000);
      at = seconds;
    }
  };
  await waitUntil(12);
  if (moments) {
    for (const [index, seconds] of moments.entries()) {
      await waitUntil(seconds);
      const file = join(outDir, `${options.name}-${String(index + 1).padStart(2, '0')}.png`);
      await page.screenshot({ path: file });
      console.log(`${seconds}s: ${file}`);
    }
    writeReport(join(outDir, `report-${options.name}.txt`), await reportOf(page));
    return;
  }
  for (const theme of themes) {
    if (theme !== themes[0]) {
      await settle(page, address(theme));
      at = 12;
    }
    const file = join(outDir, `${theme}.png`);
    await page.screenshot({ path: file });
    writeReport(join(outDir, `report-${theme}.txt`), await reportOf(page));
    console.log(`${theme}: ${file}`);
  }
}

try {
  const app = await electron.launch({ executablePath: electronPath, args: [mainJs], env: { ...process.env, COCKPIT_USER_DATA: userData, COCKPIT_DEV_URL: address(themes[0]) } });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1616, 1016));
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') errors.push(`${message.type()}: ${message.text().slice(0, 300)}`);
    });
    page.on('pageerror', (error) => errors.push(`pageerror: ${String(error).slice(0, 300)}`));
    await page.waitForSelector('.console[data-hud] .state[data-state="live"]', { timeout: 90_000 });
    if (burst !== null) {
      await burstOf(page, burst);
    } else {
      await stills(page);
    }
  } finally {
    await app.close();
  }
} finally {
  server.close();
  rmSync(userData, { recursive: true, force: true });
}
const unique = [...new Set(errors)];
console.log(`console errors and warnings (unique): ${unique.length}`);
for (const line of unique.slice(0, 25)) console.log(`  ${line}`);
