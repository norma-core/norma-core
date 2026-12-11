#!/usr/bin/env node
// Development loop: serves the renderer with hot reload and opens it in Electron.
// Run `npm run build:electron` first; the main process is not watched.
import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import electronPath from 'electron';

const server = await createServer({ server: { port: 5174 } });
await server.listen();
const url = server.resolvedUrls?.local?.[0];
if (!url) {
  await server.close();
  throw new Error('the renderer dev server did not report a local URL');
}
console.log(`\n  renderer: ${url}\n`);

const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, COCKPIT_DEV_URL: url },
});

let closing = false;
async function shutdown(code) {
  if (closing) {
    return;
  }
  closing = true;
  await server.close();
  process.exit(code);
}

child.on('exit', (code) => void shutdown(code ?? 0));
child.on('error', (error) => {
  console.error('Could not start Electron:', error);
  void shutdown(1);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    child.kill();
  });
}
