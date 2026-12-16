/**
 * The ghosts of the robots the console knows: a low-poly copy of every mesh
 * its descriptions name, made from the meshes this repository holds by
 * `scripts/make-ghosts.mjs`. A robot is drawn in its own shape from the
 * moment its description is read, before the station's meshes have arrived,
 * and the ghost is put away when they are.
 *
 * A ghost is not a description. The station's URDF decides the links, the
 * meshes and the pose; this only says what the shape looks like for a moment.
 * A model whose description names files with no ghost here — a robot the
 * console does not know — is drawn as its bones instead.
 */
import so101 from './ghosts/so101.json';
import elrobot from './ghosts/elrobot.json';
import lamp from './ghosts/lamp.json';
import yahboomDogzillaLite from './ghosts/yahboom-dogzilla-lite.json';

export interface GhostMesh {
  /** Three vertices a triangle, x y z each, in the mesh's own units. */
  positions: Float32Array;
  indices: Uint32Array;
  triangles: number;
}

interface GhostFile {
  /** Base64 of little-endian Float32 positions. */
  positions: string;
  /** Base64 of little-endian Uint32 indices. */
  indices: string;
  triangles: number;
}

interface GhostModel {
  /** The grid the vertices were snapped to, in metres. */
  cell: number;
  files: Record<string, GhostFile>;
}

const MODELS: Record<string, GhostModel> = { so101, elrobot, lamp, 'yahboom-dogzilla-lite': yahboomDogzillaLite };
const READ = new Map<string, GhostMesh | null>();

/** The model a description belongs to, by where its station serves it: `/devices/so101/` is `so101`. */
export function ghostModelOf(model: string | undefined): string {
  const path = (model ?? '').replace(/\/+$/, '');
  return path.slice(path.lastIndexOf('/') + 1);
}

function bytesOf(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * The ghost of one mesh file of a model: the file as its description names it
 * (`assets/base.so101.stl`), the model by where the description is served.
 * Null where the console has no ghost of it.
 */
export function ghostOf(model: string | undefined, file: string): GhostMesh | null {
  const name = ghostModelOf(model);
  const key = `${name}\n${file}`;
  if (READ.has(key)) {
    return READ.get(key)!;
  }
  const said = MODELS[name]?.files[file];
  if (!said) {
    READ.set(key, null);
    return null;
  }
  const positions = new Float32Array(bytesOf(said.positions).buffer);
  const indices = new Uint32Array(bytesOf(said.indices).buffer);
  const ghost = { positions, indices, triangles: said.triangles };
  READ.set(key, ghost);
  return ghost;
}

/** The names of the models the console has a ghost of, for the tests and for what is said of them. */
export const GHOST_MODELS = Object.keys(MODELS);
