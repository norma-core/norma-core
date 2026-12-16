import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildLabel, buildVersion, commitOf, stampOf } from '../shared/build.ts';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const COMMIT = 'a8cc5ae7f3c21b9d0e4f5a6b7c8d9e0f1a2b3c4d';

describe('what a console says it was built from', () => {
  it('says the version with the commit, and that the checkout held changes where it did', () => {
    // Catches a console that says only its version, or a commit without saying the build was not that commit alone:
    // two builds would then read alike, and which one is running could not be told.
    const clean = stampOf({ version: '0.1.0-beta.12', commit: COMMIT, dirty: false, builtAt: '2026-12-09T19:00:00.000Z' }, 'x');
    expect(buildVersion(clean)).toBe('0.1.0-beta.12+a8cc5ae');
    expect(buildLabel(clean)).toBe('0.1.0-beta.12 · a8cc5ae');
    expect(commitOf(clean)).toBe('a8cc5ae');
    const dirty = { ...clean, dirty: true };
    expect(buildVersion(dirty)).toBe('0.1.0-beta.12+a8cc5ae.dirty');
    expect(buildLabel(dirty)).toBe('0.1.0-beta.12 · a8cc5ae with uncommitted changes');
  });

  it('says a commit is not known, and never a broken one, where the stamp is missing or wrong', () => {
    // Catches a build outside a checkout, or a stamp file that went wrong, being shown as a commit.
    const none = stampOf(null, '0.1.0-beta.12');
    expect(none).toEqual({ version: '0.1.0-beta.12', commit: null, dirty: false, builtAt: null });
    expect(buildVersion(none)).toBe('0.1.0-beta.12');
    expect(buildLabel(none)).toBe('0.1.0-beta.12 · commit unknown');
    expect(stampOf({ version: '', commit: 'not a commit', dirty: 'yes' }, '1.2.3')).toEqual({ version: '1.2.3', commit: null, dirty: false, builtAt: null });
  });

  it('is written from the checkout it is built in', () => {
    // Catches the script stamping something other than HEAD, or calling a checkout with changes clean.
    const dir = mkdtempSync(path.join(tmpdir(), 'cockpit-stamp-'));
    try {
      const out = path.join(dir, 'build.json');
      execFileSync(process.execPath, [path.join(PACKAGE, 'scripts', 'build-stamp.mjs'), out]);
      const stamp = stampOf(JSON.parse(readFileSync(out, 'utf8')), 'x');
      const git = (...args: string[]): string => execFileSync('git', args, { cwd: PACKAGE }).toString().trim();
      expect(stamp.version).toBe((JSON.parse(readFileSync(path.join(PACKAGE, 'package.json'), 'utf8')) as { version: string }).version);
      expect(stamp.commit).toBe(git('rev-parse', 'HEAD'));
      expect(stamp.dirty).toBe(git('status', '--porcelain') !== '');
      expect(Date.now() - Date.parse(stamp.builtAt!)).toBeLessThan(60_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
