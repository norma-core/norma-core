import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The Node addon and its JS loader must come from the same ncmesh revision.
const revision = 'd2f1b0e813a2e76e001275e5a25c5cabeddd8965db91195f546ee653067e77e0';
const source = process.env.NCMESH_SOURCE || 'https://github.com/norma-core/ncmesh.git';
const directory = mkdtempSync(path.join(tmpdir(), 'cockpit-mesh-'));
const out = path.resolve('mesh-plugin');
const run = (tool, args) => execFileSync(tool, args, { cwd: directory, stdio: 'inherit' });
try {
  run('git', ['clone', '--no-checkout', '--no-tags', source, '.']);
  run('git', ['checkout', '--detach', revision]);
  run('cargo', ['build', '--locked', '--release', '--target-dir', 'target', '-p', 'mesh-napi']);
  const library = process.platform === 'win32' ? 'mesh_napi.dll' : process.platform === 'darwin' ? 'libmesh_napi.dylib' : 'libmesh_napi.so';
  mkdirSync(out, { recursive: true });
  copyFileSync(path.join(directory, 'target', 'release', library), path.join(out, 'mesh_napi.node'));
  copyFileSync(path.join(directory, 'src', 'bindings', 'node', 'index.cjs'), path.join(out, 'index.cjs'));
  copyFileSync(path.join(directory, 'LICENSE'), path.join(out, 'LICENSE'));
} finally {
  rmSync(directory, { recursive: true, force: true });
}
