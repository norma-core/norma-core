#!/usr/bin/env node
// Makes the ghosts of the robots the console knows: a low-poly copy of every mesh the descriptions
// name, for a robot to be drawn in its own shape from the moment its description is read, before
// the station's meshes have arrived. The copies are made here, from the meshes this repository
// already holds, and committed under src/robot/ghosts; the app reads them as data.
//
//   node scripts/make-ghosts.mjs
//
// A ghost is not a description of a robot: the station's URDF decides the links, the meshes and the
// pose, and the ghost is thrown away the moment the station's own meshes are drawn. It is shaped to
// be read at a glance — its vertices snapped to a 12 mm grid in the robot's own size — not to be
// measured. A model whose descriptions are elsewhere has no ghost, and the bench draws its bones.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseStl } from '../src/robot/stl.ts';
import { simplifyStl } from '../src/robot/ghost-simplify.ts';

const here = dirname(fileURLToPath(import.meta.url));
const clients = join(here, '..', '..');
const repository = join(clients, '..', '..', '..');
/** A ghost's vertices are this far apart in the world, in metres: enough for an arm's shape, no more. */
const CELL_M = 0.012;

const MODELS = [
  {
    name: 'so101',
    root: join(clients, 'station-viewer', 'public', 'devices', 'so101'),
    urdfs: ['so101_robot_follower.urdf', 'so101_robot_leader.urdf'],
  },
  {
    name: 'elrobot',
    root: join(clients, 'station-viewer', 'public', 'devices', 'elrobot'),
    urdfs: ['elrobot_follower.urdf', 'elrobot_leader.urdf'],
  },
  {
    name: 'lamp',
    root: join(repository, 'hardware', 'lamp', 'simulation'),
    urdfs: ['nc_lamp.urdf'],
  },
  {
    name: 'yahboom-dogzilla-lite',
    root: join(clients, 'station-viewer', 'public', 'devices', 'yahboom-dogzilla-lite'),
    urdfs: ['lite3.urdf'],
    // Smaller parts than an arm (claws ~2 cm, shanks ~7 cm): snap to an 8.5 mm grid so every part keeps its shape without bloating the ghost data.
    cell: 0.0085,
  },
];

/** Every mesh a model's descriptions name, with the largest scale any of them is drawn at. */
function meshesOf(model) {
  const found = new Map();
  for (const urdf of model.urdfs) {
    const text = readFileSync(join(model.root, urdf), 'utf8');
    for (const match of text.matchAll(/<mesh\s+([^>]*?)\/?>/g)) {
      const file = match[1].match(/filename="([^"]+)"/)?.[1];
      if (!file) {
        continue;
      }
      const said = match[1].match(/scale="([^"]+)"/)?.[1];
      const scale = said ? Math.max(...said.trim().split(/\s+/).map(Number)) : 1;
      found.set(file, Math.max(found.get(file) ?? 0, Math.abs(scale)));
    }
  }
  return found;
}

const base64 = (typed) => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString('base64');

mkdirSync(join(here, '..', 'src', 'robot', 'ghosts'), { recursive: true });
let allBytes = 0;
for (const model of MODELS) {
  const meshes = meshesOf(model);
  const files = {};
  let sourceTriangles = 0;
  let ghostTriangles = 0;
  let bytes = 0;
  const cellM = model.cell ?? CELL_M;
  for (const [file, scale] of meshes) {
    const fileBytes = readFileSync(join(model.root, file));
    const source = parseStl(fileBytes.buffer.slice(fileBytes.byteOffset, fileBytes.byteOffset + fileBytes.byteLength)).positions;
    // A mesh in millimetres (drawn at 0.001) is snapped to the same distance in the world as one in metres.
    const cell = cellM / (scale === 0 ? 1 : scale);
    const ghost = simplifyStl(source, cell);
    if (ghost.triangles === 0) {
      throw new Error(`${model.name}/${file}: nothing of it left at ${cell}`);
    }
    files[file] = { positions: base64(ghost.positions), indices: base64(ghost.indices), triangles: ghost.triangles };
    sourceTriangles += source.length / 9;
    ghostTriangles += ghost.triangles;
    bytes += ghost.positions.byteLength + ghost.indices.byteLength;
  }
  const said = { cell: cellM, files };
  const path = join(here, '..', 'src', 'robot', 'ghosts', `${model.name}.json`);
  writeFileSync(path, JSON.stringify(said));
  allBytes += bytes;
  console.log(`${model.name}: ${meshes.size} mesh files, ${sourceTriangles} triangles → ${ghostTriangles} (${(bytes / 1024).toFixed(0)} kB binary, ${(JSON.stringify(said).length / 1024).toFixed(0)} kB as data)`);
}
console.log(`all: ${(allBytes / 1024).toFixed(0)} kB binary`);
