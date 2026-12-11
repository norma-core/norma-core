#!/usr/bin/env node
// Where the time goes in the console: the main thread's and the HUD worker's,
// down to the function, over a stretch of live following.
//
//   npm run profile            # ten seconds
//   npm run profile -- 20      # twenty seconds
//   npm run profile -- 10 main  # with the HUD drawn on the main thread, to see the drawing's own cost
//
// Starts the sample station and the renderer, opens the console on a station
// in Electron, lets it settle, then samples each thread's call stacks with the
// browser's own CPU profiler and prints what comes out on top. The threads are
// recorded one after the other: a profiler started on a second thread of the
// same process ends the first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '@playwright/test';
// The package's main export is the path of the binary; its type only describes the Electron module.
import electronModule from 'electron';
import { appUrl, packageRoot, requireBuilt, startRenderer, startStation } from './board-support.mjs';

const seconds = Number(process.argv[2] ?? 10);
/** The HUD on the main thread, where the profiler can see its drawing with everything else. */
const onMainThread = process.argv[3] === 'main';
const electronPath = electronModule;
const mainJs = path.join(packageRoot, 'dist-electron', 'electron', 'main.js');
requireBuilt('dist-electron/electron/main.js', 'Run `npm run build:electron` first.');

const station = startStation();
const renderer = await startRenderer(5179);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-profile-'));
const app = await electron.launch({
  executablePath: electronPath,
  args: [mainJs],
  env: { ...process.env, COCKPIT_USER_DATA: userData, COCKPIT_DEV_URL: appUrl(renderer.url, await station.url, 'carbon') },
});

/** What a thread spent its time on, by function: its own time in each, not what it called. */
function tally(profile) {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const self = new Map();
  let total = 0;
  profile.samples.forEach((id, index) => {
    const slice = profile.timeDeltas[index] ?? 0;
    total += slice;
    self.set(id, (self.get(id) ?? 0) + slice);
  });
  const rows = [...self]
    .map(([id, micros]) => {
      const { functionName, url, lineNumber } = byId.get(id).callFrame;
      return { fn: functionName || '(anonymous)', where: `${url.split('/').slice(-2).join('/')}:${lineNumber + 1}`, ms: micros / 1000 };
    })
    .sort((a, b) => b.ms - a.ms);
  return { total: total / 1000, rows };
}

function print(title, { total, rows }, count) {
  console.log(`\n  ${title}: ${(total / 1000).toFixed(2)} s sampled`);
  for (const row of rows.slice(0, count)) {
    console.log(`    ${row.ms.toFixed(0).padStart(6)} ms  ${(100 * row.ms / total).toFixed(1).padStart(5)} %  ${row.fn}  ${row.where}`);
  }
}

try {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1616, 1016));
  if (onMainThread) {
    // The setting is read when the HUD starts; it has to be in place before the page loads its app.
    await page.evaluate(() => localStorage.setItem('normacore-cockpit.hud', 'main'));
    await page.reload();
  }
  await page.waitForSelector(`.console[data-hud="${onMainThread ? 'main' : 'worker'}"] .state[data-state="live"]`, { timeout: 90_000 });
  await page.waitForTimeout(3000);

  // How often the page draws, and where it stalls: the gaps between frames.
  await page.evaluate(() => {
    window.profileGaps = [];
    window.profileLongTasks = [];
    let last = performance.now();
    const loop = (now) => {
      window.profileGaps.push(now - last);
      last = now;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    new PerformanceObserver((list) => window.profileLongTasks.push(...list.getEntries().map((entry) => entry.duration))).observe({
      entryTypes: ['longtask'],
    });
  });

  const session = await app.context().newCDPSession(page);
  await session.send('Profiler.enable');
  await session.send('Profiler.setSamplingInterval', { interval: 200 });
  await session.send('Performance.enable');

  // The profiler reaches the page only from here: a command sent to a worker's
  // session comes back as the page's own. So the HUD is profiled where it can be
  // seen, on the main thread, and the worker's cost is read as the difference.
  const started = Date.now();
  await session.send('Profiler.start', {});
  await page.waitForTimeout(seconds * 1000);
  const profiles = [{ title: onMainThread ? 'main thread, HUD included' : 'main thread, HUD in its worker', profile: (await session.send('Profiler.stop', {})).profile }];

  // As the browser counts script for the page. It is not the profiler's total for the main thread, and whether
  // it reaches the worker's is not known: compare it with itself, from one run to the next, not with the profile.
  const { metrics } = await session.send('Performance.getMetrics');
  const counter = (name) => metrics.find((entry) => entry.name === name)?.value ?? 0;
  const frames = await page.evaluate(() => ({ gaps: window.profileGaps.slice(5), long: window.profileLongTasks }));
  frames.gaps.sort((a, b) => a - b);
  const at = (share) => frames.gaps[Math.min(frames.gaps.length - 1, Math.floor(frames.gaps.length * share))] ?? 0;

  console.log(`\n  ${((Date.now() - started) / 1000).toFixed(0)} s of following, live, window 1616 × 1016, HUD ${onMainThread ? 'on the main thread' : 'in its worker'}`);
  console.log(
    `  frames: ${frames.gaps.length}, every ${at(0.5).toFixed(1)} ms at the median, ${at(0.95).toFixed(1)} ms at the 95th percentile, longest ${at(1).toFixed(0)} ms`,
  );
  console.log(
    `  long tasks (over 50 ms) on the main thread: ${frames.long.length}${frames.long.length ? `, ${frames.long.reduce((sum, value) => sum + value, 0).toFixed(0)} ms altogether` : ''}`,
  );
  console.log(`  script, as the browser counts it for the page: ${(counter('ScriptDuration') * 1000).toFixed(0)} ms; heap: ${(counter('JSHeapUsedSize') / 1048576).toFixed(1)} MB`);
  for (const { title, profile } of profiles) {
    print(title, tally(profile), 24);
  }
} finally {
  await app.close();
  await renderer.close();
  station.stop();
  fs.rmSync(userData, { recursive: true, force: true });
}
