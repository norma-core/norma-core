#!/usr/bin/env node
// Serves the design boards for looking at in a browser: the live direction
// board, and the app on each direction by itself.
//
//   npm run board            serve, and print the addresses
//   npm run board -- --open  the same, and open the live board in Electron
import { spawn } from 'node:child_process';
import electronPath from 'electron';
import {
  appUrl,
  boardUrl,
  devicesOrigin,
  packageRoot,
  requireBuilt,
  robotsBoardUrl,
  runUntilInterrupted,
  startRenderer,
  startStation,
} from './board-support.mjs';

const open = process.argv.includes('--open');
if (open) {
  requireBuilt('dist-electron/electron/main.js', 'Run `npm run build:electron` first.');
}

const station = startStation();
const stationUrl = await station.url;
const renderer = await startRenderer(5176);

const stop = async () => {
  await renderer.close();
  station.stop();
};

console.log(`\n  sample station: ${stationUrl}`);
console.log(`\n  live board, all three directions from one connection:`);
console.log(`    ${boardUrl(renderer.url, stationUrl)}`);
console.log(`  the same at a larger window (1920 × 1200):`);
console.log(`    ${boardUrl(renderer.url, stationUrl, { size: 'desk' })}`);
console.log(`  paused on one moment, so numbers and cursor can be compared:`);
console.log(`    ${boardUrl(renderer.url, stationUrl, { state: 'paused' })}`);
console.log(`  every robot the console knows, drawn from its own files, in one pose (0 to 1):`);
console.log(`    ${robotsBoardUrl(renderer.url, devicesOrigin(stationUrl), { pose: 0.5 })}`);
console.log(`\n  one direction on its own, in a browser tab:`);
for (const theme of ['carbon', 'daylight', 'cockpit']) {
  console.log(`    ${theme.padEnd(8)} ${appUrl(renderer.url, stationUrl, theme)}`);
}
console.log('');

if (!open) {
  runUntilInterrupted(stop);
} else {
  const child = spawn(electronPath, ['.'], {
    stdio: 'inherit',
    cwd: packageRoot,
    env: { ...process.env, COCKPIT_DEV_URL: boardUrl(renderer.url, stationUrl) },
  });
  child.on('error', (error) => {
    console.error('Could not start Electron:', error);
    void (async () => {
      await stop();
      process.exit(1);
    })();
  });
  runUntilInterrupted(async () => {
    child.kill();
    await stop();
  });
}
