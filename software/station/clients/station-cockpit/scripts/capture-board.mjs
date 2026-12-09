#!/usr/bin/env node
// Captures design board 1, the visual directions, to design/out/directions:
// each direction at a laptop window and a desk window, paused on one moment,
// detail crops at full device resolution, and one sheet that lays all of it
// out with notes. `npm run board` shows the same board live.
//
//   npm run board:capture
//
// One page is captured, in order: an await inside a loop here is a step after the last one.
// oxlint-disable no-await-in-loop
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '@playwright/test';
// The package's main export is the path of the binary; its type only describes the Electron module.
import electronModule from 'electron';
import { boardUrl, devicesOrigin, packageRoot, requireBuilt, robotsBoardUrl, startRenderer, startStation } from './board-support.mjs';

const electronPath = electronModule;
const mainJs = path.join(packageRoot, 'dist-electron', 'electron', 'main.js');
const out = path.join(packageRoot, 'design', 'out', 'directions');
const robotsOut = path.join(packageRoot, 'design', 'out', 'robots');
/** The robots board: one row of tiles as wide as the registered robots are many, three poses across each servo's range. */
const ROBOTS = { tile: { width: 380, height: 330 }, gap: 24, margin: 28, poses: [0.5, 0, 1] };
/** Room above a crop when it is scrolled into view, so its edge is not the window's edge. */
const MARGIN = 72;
const CROP_PADDING = 12;

const SETS = [
  { name: 'laptop', width: 1440, height: 900, title: 'Laptop window, 1440 × 900, live' },
  { name: 'desk', width: 1920, height: 1200, title: 'Desk window, 1920 × 1200, live' },
  { name: 'laptop-paused', width: 1440, height: 900, title: 'Laptop window, paused on one moment', params: { state: 'paused' } },
];

requireBuilt('dist-electron/electron/main.js', 'Run `npm run build:electron` first.');

// `BOARD_SETS=laptop,laptop-paused` captures some of the direction sets only; `BOARD_SETS=none` none.
const only = process.env.BOARD_SETS ? new Set(process.env.BOARD_SETS.split(',')) : null;
const sets = SETS.filter((set) => !only || only.has(set.name));
// Only what this script wrote before; nothing else lives here.
const directions = sets.length > 0 ? out : null;
if (directions) {
  fs.rmSync(directions, { recursive: true, force: true });
  fs.mkdirSync(directions, { recursive: true });
}

const station = startStation();
const renderer = await startRenderer(5177);
let summary = null;

try {
  const stationUrl = await station.url;
  for (const set of sets) {
    summary = (await captureSet(set, renderer.url, stationUrl)) ?? summary;
  }
  if (directions) {
    await captureSheet(renderer.url);
    console.log(`\n  ${path.relative(packageRoot, directions)}/`);
    for (const name of fs.readdirSync(directions).sort()) {
      console.log(`    ${name}`);
    }
  }
  const robots = await captureRobots(renderer.url, stationUrl);
  console.log(`  ${path.relative(packageRoot, robotsOut)}/`);
  for (const name of robots) {
    console.log(`    ${name}`);
  }
} finally {
  await renderer.close();
  station.stop();
}

/** One launch of the app on the board, at one window size and in one state. */
async function captureSet(set, rendererUrl, stationUrl) {
  // The frame, the board's own margins, a scrollbar, and room for a crop to sit clear of the window's edge.
  const size = { width: set.width + 240, height: set.height + 240 };
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-board-'));
  const app = await electron.launch({
    executablePath: electronPath,
    args: [mainJs],
    env: { ...process.env, COCKPIT_USER_DATA: userData, COCKPIT_DEV_URL: boardUrl(rendererUrl, stationUrl, { size: set.name.replace('-paused', ''), ...set.params }) },
  });
  try {
    const page = await app.firstWindow();
    page.on('pageerror', (error) => console.error('  page error:', error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') {
        console.error('  console:', message.text());
      }
    });
    await app.evaluate(({ BrowserWindow }, content) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(content.width, content.height);
    }, size);
    console.log(`\n  ${set.name}: waiting for the board …`);
    await page.waitForSelector('[data-board][data-ready="true"]', { timeout: 120_000 });
    await page.evaluate(() => document.fonts.ready);
    await settle(page);
    const scale = await page.evaluate(() => window.devicePixelRatio);
    const notes = JSON.parse(await page.getAttribute('[data-board]', 'data-notes'));
    console.log(`  ${set.name}: ready, captured at ${scale}×`);

    for (const { id } of notes) {
      const selector = `[data-direction="${id}"]`;
      const frame = page.locator(`${selector} .frame`);
      await frame.scrollIntoViewIfNeeded();
      await settle(page);
      await frame.screenshot({ path: path.join(out, `${set.name}-${id}.png`), scale: 'device' });

      // The board shows one site: its own parts are the first site's in what the console tells of the screen.
      const regions = JSON.parse(await page.getAttribute(`${selector} .console`, 'data-regions')).sites[0];
      const first = regions.lanes[0];
      const last = regions.lanes[Math.min(2, regions.lanes.length - 1)];
      const crops = {
        status: regions.status,
        lanes: first ? { x: first.x, y: first.y, w: first.w, h: last.y + last.h - first.y } : null,
        timeline: regions.timeline,
      };
      for (const [name, rect] of Object.entries(crops)) {
        if (!rect) {
          continue;
        }
        // Each crop is brought to the top of the window first, so it is always inside the viewport whatever the screen allows.
        await page.evaluate(
          ([target, top, margin]) => {
            const board = document.querySelector('[data-board]');
            const element = document.querySelector(target);
            board.scrollTop = element.offsetTop + top - margin;
          },
          [`${selector} .frame`, rect.y, MARGIN],
        );
        await settle(page);
        const box = await frame.boundingBox();
        await page.screenshot({
          path: path.join(out, `${set.name}-${id}-${name}.png`),
          clip: {
            x: box.x + rect.x - CROP_PADDING,
            y: box.y + rect.y - CROP_PADDING,
            width: rect.w + CROP_PADDING * 2,
            height: rect.h + CROP_PADDING * 2,
          },
          scale: 'device',
        });
      }
    }
    return notes;
  } finally {
    await app.close();
    fs.rmSync(userData, { recursive: true, force: true });
  }
}

/** Lets the interface draw what was just asked of it. A console that was outside the window only draws once it is in it. */
async function settle(page) {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.waitForTimeout(2000);
}

/** The sheet: every capture and the notes, on one page. Served by the development server and captured whole. */
async function captureSheet(rendererUrl) {
  const html = path.join(out, 'sheet.html');
  fs.writeFileSync(html, sheet());
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-board-'));
  const app = await electron.launch({ executablePath: electronPath, args: [mainJs], env: { ...process.env, COCKPIT_USER_DATA: userData } });
  try {
    await app.firstWindow();
    const url = `${rendererUrl}${path.relative(packageRoot, html)}`;
    // A window of its own: the app's window does not navigate anywhere, by design.
    const [sheetPage] = await Promise.all([
      app.waitForEvent('window'),
      app.evaluate(async ({ BrowserWindow }, address) => {
        const window = new BrowserWindow({
          width: 2128,
          height: 1400,
          show: false,
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
        });
        await window.loadURL(address);
      }, url),
    ]);
    await sheetPage.waitForLoadState('networkidle');
    await sheetPage.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((image) => image.decode()));
      // How tall the sheet is, for the log.
      return document.documentElement.scrollHeight;
    });
    await sheetPage.screenshot({ path: path.join(out, 'sheet.png'), fullPage: true, scale: 'css' });
    console.log('\n  sheet: captured');
  } finally {
    await app.close();
    fs.rmSync(userData, { recursive: true, force: true });
  }
}

/**
 * The robots board, captured once per pose: every robot the console knows,
 * drawn from its own files in the same pose, so that one of them drawn
 * wrongly shows against the others. The app's window does not navigate, so
 * each pose is a launch of its own.
 */
async function captureRobots(rendererUrl, stationUrl) {
  // Only what this script wrote before; nothing else lives here.
  fs.rmSync(robotsOut, { recursive: true, force: true });
  fs.mkdirSync(robotsOut, { recursive: true });
  const names = [];
  const { tile, gap, margin, poses } = ROBOTS;
  const content = { width: margin * 2 + 4 * tile.width + 3 * gap, height: margin * 2 + tile.height };
  for (const pose of poses) {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-robots-'));
    const app = await electron.launch({
      executablePath: electronPath,
      args: [mainJs],
      env: { ...process.env, COCKPIT_USER_DATA: userData, COCKPIT_DEV_URL: robotsBoardUrl(rendererUrl, devicesOrigin(stationUrl), { pose }) },
    });
    try {
      const page = await app.firstWindow();
      page.on('pageerror', (error) => console.error('  page error:', error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') {
          console.error('  console:', message.text());
        }
      });
      await app.evaluate(({ BrowserWindow }, size) => {
        BrowserWindow.getAllWindows()[0]?.setContentSize(size.width + 16, size.height + 16);
      }, content);
      console.log(`\n  robots, servos at ${pose}: waiting …`);
      await page.waitForSelector('[data-board="robots"][data-ready="true"]', { timeout: 60_000 });
      await settle(page);
      const name = `robots-${pose}.png`;
      await page.locator('[data-board="robots"]').screenshot({ path: path.join(robotsOut, name), scale: 'device' });
      names.push(name);
    } finally {
      await app.close();
      fs.rmSync(userData, { recursive: true, force: true });
    }
  }
  return names;
}

function sheet() {
  const escape = (text) => String(text).replace(/[&<>"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);
  const letter = (index) => String.fromCharCode(65 + index);
  const frame = (set, direction) => `<img src="${set}-${direction.id}.png" alt="${escape(set)}: ${escape(direction.name)}" loading="eager">`;
  const column = (index, body) => `<div class="column">${body(letter(index), summary[index])}</div>`;

  /** A row of the sheet, left out when any capture it would show is missing. */
  const row = (title, images, body) => {
    if (!images.every((name) => fs.existsSync(path.join(out, name)))) {
      return '';
    }
    return `
    <section>
      <h2>${escape(title)}</h2>
      <div class="row">${summary.map((_, index) => column(index, body)).join('')}</div>
    </section>`;
  };

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>NormaCore Cockpit — design board 1: visual directions</title>
<style>
${['Inter', 'JetBrains Mono', 'IBM Plex Sans', 'IBM Plex Mono', 'Barlow Semi Condensed'].map((family) => fonts(family)).join('\n')}
body { margin: 0; background: #1d2024; color: #e8eaed; font: 15px/1.5 system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
.sheet { width: 2000px; padding: 64px; display: grid; gap: 64px; }
header { display: grid; gap: 10px; max-width: 110ch; }
.kicker { color: #9aa3ad; font-size: 14px; letter-spacing: 0.08em; text-transform: uppercase; }
h1 { margin: 0; font-size: 40px; line-height: 1.1; letter-spacing: -0.01em; font-weight: 650; }
h2 { margin: 0 0 18px; font-size: 22px; font-weight: 650; }
h3 { margin: 0; font-size: 20px; font-weight: 650; line-height: 1.1; }
section { display: grid; gap: 0; }
.row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 40px; }
.column { display: grid; gap: 10px; align-content: start; }
.heading { display: grid; grid-template-columns: 40px 1fr; column-gap: 14px; align-items: baseline; }
.letter { grid-row: span 2; font-size: 36px; font-weight: 200; line-height: 1; color: #9aa3ad; }
.note { color: #b4bbc3; }
img { width: 100%; display: block; box-shadow: 0 0 0 1px rgb(255 255 255 / 0.1); }
.stack { display: grid; gap: 14px; }
.caption { color: #9aa3ad; font-size: 14px; }
.swatches { display: flex; flex-wrap: wrap; gap: 6px; }
.swatch { display: grid; gap: 4px; font: 12px/1.2 'JetBrains Mono', monospace; color: #b4bbc3; }
.swatch i { display: block; width: 44px; height: 28px; box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.14); }
.trades { display: grid; grid-template-columns: 1fr; gap: 8px; }
.trades p { margin: 0; }
.trades b { font-weight: 650; color: #9aa3ad; display: block; font-size: 13px; letter-spacing: 0.04em; text-transform: uppercase; }
</style>
</head>
<body>
<div class="sheet">
  <header>
    <p class="kicker">NormaCore Cockpit · design board 1</p>
    <h1>Three visual directions on one screen</h1>
    <p class="note">The same station at the same moment, drawn three times from one connection, through the real renderer. Only the theme differs: colours, type, shape and light. Each picture is the interface as it runs, not a drawing of it.</p>
  </header>

  ${row(SETS[0].title, ['laptop'], (l, direction) => `
    <div class="heading"><p class="letter">${l}</p><h3>${escape(direction.name)}</h3><p class="note">${escape(direction.notes.intent)}</p></div>
    ${frame('laptop', direction)}`)}

  ${row('Detail at full resolution: the status block, three lanes, the timeline', ['laptop'], (l, direction) => `
    <div class="heading"><p class="letter">${l}</p><h3>${escape(direction.name)}</h3></div>
    <div class="stack">
      <img src="laptop-${direction.id}-status.png" alt="">
      <img src="laptop-${direction.id}-lanes.png" alt="">
      <img src="laptop-${direction.id}-timeline.png" alt="">
    </div>`)}

  ${row(SETS[2].title, ['laptop-paused'], (l, direction) => `
    <div class="heading"><p class="letter">${l}</p><h3>${escape(direction.name)}</h3><p class="note">Paused, with the cursor a little past the middle of the window: the word changes, the lanes read the value under the cursor.</p></div>
    ${frame('laptop-paused', direction)}`)}

  ${row(SETS[1].title, ['desk'], (l, direction) => `
    <div class="heading"><p class="letter">${l}</p><h3>${escape(direction.name)}</h3><p class="note">Three more lanes fit at this height.</p></div>
    ${frame('desk', direction)}`)}

  ${row('Palette and type', [], (l, direction) => `
    <div class="heading"><p class="letter">${l}</p><h3>${escape(direction.name)}</h3></div>
    <p class="caption">Lane colours, in pin order</p>
    <div class="swatches">${direction.laneColors.map((color) => `<span class="swatch"><i style="background:${color}"></i>${color}</span>`).join('')}</div>
    <p class="caption">State colours</p>
    <div class="swatches">${['live', 'pulse', 'warn', 'danger', 'idle'].map((name) => `<span class="swatch"><i style="background:${direction.colors[name]}"></i>${name}</span>`).join('')}</div>
    <p class="caption">Field, panel and ink</p>
    <div class="swatches">${['field', 'panel', 'ink', 'inkMuted'].map((name) => `<span class="swatch"><i style="background:${direction.colors[name]}"></i>${name}</span>`).join('')}</div>
    <div style="margin-top:18px;display:grid;gap:6px;padding:24px;background:${direction.colors.field};color:${direction.colors.ink}">
      <div style="font:800 64px/1 '${direction.display}'">${direction.name.toUpperCase()}</div>
      <div style="font:600 17px/1.3 '${direction.display}';color:${direction.colors.inkMuted}">The station is ${direction.name.toLowerCase()}. Drag the timeline to scrub.</div>
      <div style="font:700 30px/1.2 '${direction.mono}';color:${direction.colors.live}">50.0&nbsp;&nbsp;12.5 ms&nbsp;&nbsp;1,204&nbsp;&nbsp;42.7°</div>
      <div style="font:500 15px/1.2 '${direction.mono}';color:${direction.colors.inkMuted}">joints[3].currentMa&nbsp;&nbsp;0.62&nbsp;&nbsp;-1.4e-3</div>
    </div>
    <p class="caption">${escape(direction.display)} and ${escape(direction.mono)}</p>`)}

  ${row('What each direction trades', [], (l, direction) => `
    <div class="heading"><p class="letter">${l}</p><h3>${escape(direction.name)}</h3></div>
    <div class="trades">
      <p><b>For it</b>${escape(direction.notes.forIt)}</p>
      <p><b>Against it</b>${escape(direction.notes.against)}</p>
    </div>`)}
</div>
</body>
</html>`;
}

/** The bundled fonts are served by the development server straight from the source tree. */
function fonts(family) {
  const files = {
    Inter: ['inter-latin.woff2', '100 900'],
    'JetBrains Mono': ['jetbrains-mono-latin.woff2', '100 800'],
    'IBM Plex Sans': ['ibm-plex-sans-latin.woff2', '100 700'],
    'IBM Plex Mono': ['ibm-plex-mono-latin-600.woff2', '600'],
    'Barlow Semi Condensed': ['barlow-semi-condensed-latin-600.woff2', '600'],
  };
  const [file, weight] = files[family];
  return `@font-face { font-family: '${family}'; font-weight: ${weight}; src: url('/src/assets/fonts/${file}') format('woff2'); }`;
}
