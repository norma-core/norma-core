import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The Node addon and its JS loader must come from the same ncmesh revision.
const revision = 'b5db0d747091259a2f3a22c2fed9972d1a3635da01a9fbe3edb0f39c5ac6d7c0';
const source = process.env.NCMESH_SOURCE || 'https://github.com/norma-core/ncmesh.git';
const directory = mkdtempSync(path.join(tmpdir(), 'cockpit-mesh-'));
const out = path.resolve('mesh-plugin');
const run = (tool, args) => execFileSync(tool, args, { cwd: directory, stdio: 'inherit' });

function buildAddon() {
  const args = ['--locked', '--release', '--target-dir', 'target', '-p', 'mesh-napi'];
  if (process.platform === 'win32') {
    // Match Electron's /MT for Rust and its C dependencies. An explicit
    // target keeps this setting off build scripts and proc macros.
    const target = execFileSync('rustc', ['--print', 'host-tuple'], {
      cwd: directory, encoding: 'utf8',
    }).trim();
    run('cargo', [
      'rustc', ...args, '--lib', '--crate-type', 'staticlib', '--target', target,
      '--config', `target.${target}.rustflags=["-Ctarget-feature=+crt-static"]`,
    ]);
    // Electron exports Node-API from the executable. Link its node.lib
    // and delay-load hook with the archive built for this exact target.
    const require = createRequire(import.meta.url);
    const electron = require('electron/package.json').version;
    copyFileSync(new URL('./mesh-windows.gyp', import.meta.url), path.join(directory, 'binding.gyp'));
    run(process.execPath, [
      require.resolve('node-gyp/bin/node-gyp.js'), 'rebuild', '--release',
      `--target=${electron}`, '--dist-url=https://electronjs.org/headers',
      '--', `-Dmesh_target=${target}`,
    ]);
    return path.join(directory, 'build', 'Release', 'mesh_napi.node');
  }
  run('cargo', ['build', ...args]);
  return path.join(directory, 'target', 'release', process.platform === 'darwin' ? 'libmesh_napi.dylib' : 'libmesh_napi.so');
}

try {
  run('git', ['clone', '--no-checkout', '--no-tags', source, '.']);
  run('git', ['checkout', '--detach', revision]);
  const library = buildAddon();
  mkdirSync(out, { recursive: true });
  copyFileSync(library, path.join(out, 'mesh_napi.node'));
  copyFileSync(path.join(directory, 'src', 'bindings', 'node', 'index.cjs'), path.join(out, 'index.cjs'));
  copyFileSync(path.join(directory, 'LICENSE'), path.join(out, 'LICENSE'));
} finally {
  rmSync(directory, { recursive: true, force: true });
}
