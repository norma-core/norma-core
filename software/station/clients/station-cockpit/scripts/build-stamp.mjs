#!/usr/bin/env node
/**
 * Writes what this console is being built from to `dist-electron/build.json`: the package's version, the commit,
 * whether the checkout held changes not committed, and when. The main process reads the file as it starts, and the
 * page's build takes it in (`vite.config.mts` runs this again first), so a running console can always say which
 * commit it is. `shared/build.ts` says it in words.
 *
 * Outside a git checkout (a source archive), or without git, the commit is null and the version stands alone.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Where it is written: `dist-electron/build.json`, or the path given (the tests'). */
const OUT = path.resolve(process.argv[2] ?? path.join(PACKAGE, 'dist-electron', 'build.json'));

const git = (...args) => execFileSync('git', args, { cwd: PACKAGE, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();

const { version } = JSON.parse(readFileSync(path.join(PACKAGE, 'package.json'), 'utf8'));
let commit = null;
let dirty = false;
try {
  commit = git('rev-parse', 'HEAD');
  // Anywhere in the repository, untracked files included: what is built is the checkout, not one folder of it.
  dirty = git('status', '--porcelain').length > 0;
} catch {
  // Not a checkout: said as no commit.
}
const stamp = { version, commit, dirty, builtAt: new Date().toISOString() };
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(stamp, null, 2)}\n`);
