import { createHash } from 'crypto';
import { readFile, readdir, writeFile } from 'fs/promises';
import { join, relative, sep } from 'path';

async function computeHash(filePath) {
  const content = await readFile(filePath);
  return createHash('md5').update(content).digest('hex').substring(0, 8);
}

async function findFiles(dir, extensions) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      return findFiles(fullPath, extensions);
    } else if (extensions.some(ext => entry.name.endsWith(ext))) {
      return [fullPath];
    }
    return [];
  }));

  return files.flat();
}

async function main() {
  const publicDir = join(process.cwd(), 'public');
  const extensions = ['.urdf', '.stl'];
  
  const files = await findFiles(publicDir, extensions);
  const entries = await Promise.all(files.map(async (file) => {
    // Keys are URL paths: '/'-separated on every OS, Windows included.
    const relativePath = relative(publicDir, file).split(sep).join('/');
    const hash = await computeHash(file);
    console.log(`Hashed: ${relativePath} -> ${hash}`);
    return [relativePath, hash];
  }));
  // readdir order differs by OS (Windows ignores case), so sort by code
  // unit to get the same file everywhere.
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const manifest = Object.fromEntries(entries);
  
  const manifestPath = join(process.cwd(), 'src', 'assets-manifest.json');
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`\nWrote manifest to ${manifestPath}`);
}

main().catch(console.error);
