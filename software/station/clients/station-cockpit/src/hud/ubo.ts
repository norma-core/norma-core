import {
  GlUboSystem,
  GlUniformGroupSystem,
  GpuUboSystem,
  uniformParsers,
  type UboElement,
  type UniformData as Structure,
  type UniformGroup,
} from 'pixi.js';

/** One way PixiJS knows of uploading a uniform, as `uniformParsers` lists them. */
type UniformParser = (typeof uniformParsers)[number];

type Sync = (uniforms: Record<string, unknown>, data: Float32Array, dataInt32: Int32Array | null, offset: number) => void;
type Generate = (elements: UboElement[]) => Sync;
type Copier = (uniforms: Record<string, unknown>, data: Float32Array, dataInt32: Int32Array | null, offset: number) => void;

/** Where WebGL keeps a uniform that is not in a buffer: its address, and what was last sent there. */
type Locations = Record<string, { location: WebGLUniformLocation; value: unknown }>;
type SyncUniforms = (locations: Locations, uniforms: Record<string, unknown>, renderer: { gl: WebGL2RenderingContext }) => void;
type GenerateUniforms = (group: UniformGroup, locations: Locations) => SyncUniforms;
type GlCopier = (locations: Locations, uniforms: Record<string, unknown>, gl: WebGL2RenderingContext) => void;

/**
 * The uniform parsers PixiJS itself defines, taken when this module is first
 * evaluated. Its stand-in for `eval` has a copy function for each of these and
 * no other, yet walks the same list: a parser added after this point, as the
 * ones `@pixi/3d` adds are, would be matched and given no function.
 *
 * So this module has to be evaluated before anything adds uniform parsers. It
 * is imported ahead of every module that could, and `completeUniformUpload`
 * checks that the ones it measured are still the first in the list.
 */
const standInParsers: readonly UniformParser[] = uniformParsers.slice();

/** What the stand-in can copy: the float types PixiJS's own shaders use. */
const FLOAT = /^(?:f32|vec[234]<f32>|mat[234]x[234]<f32>)$/;
/**
 * Arrays of four integers: how the 3D package uploads its tiled light masks.
 * Four integers take 16 bytes and sit 16 bytes apart, in a WebGPU and in a
 * WebGL buffer alike, so a whole array is one run of the buffer.
 */
const INTEGER_VECTOR = /^vec4<(?:i32|u32)>$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * How to copy a uniform the stand-in has no function for, told by what its
 * value looks like: the four kinds the 3D package adds, and its integer
 * vectors. Null for anything else, which cannot be uploaded without `eval`.
 *
 * The kind is told from the value the layout was made from, but what is
 * copied is read from the uniforms the copier is called with, by name, every
 * time. PixiJS keeps one copier per layout (`_syncFunctionHash`, by the
 * group's signature) and calls it for every group of that layout: a copier
 * that kept the value it was made from copied the first group's into all of
 * them. Every bench view's camera is such a group, so every view on WebGPU
 * was drawn through the first view's camera, while its names, placed on the
 * CPU from its own camera, stood where its robots would have been.
 */
function copierFor(element: UboElement): Copier | null {
  const { data } = element;
  const at = element.offset / 4;
  const value: unknown = data.value;
  const name = data.name;
  if (name === undefined) {
    return null;
  }
  if (INTEGER_VECTOR.test(data.type)) {
    return (uniforms, _data, dataInt32, offset) => {
      if (!dataInt32) {
        throw new Error('The uniform buffer was not opened for integers, which its integer vectors need.');
      }
      const now = uniforms[name];
      if (typeof now === 'number') {
        dataInt32[offset + at] = now;
      } else {
        dataInt32.set(now as ArrayLike<number>, offset + at);
      }
    };
  }
  const single = data.size === 1;
  const fields = isRecord(value) ? (value.elements as ArrayLike<number> | undefined) : undefined;
  /** The uniform's elements as the group being copied holds them now. */
  const elementsOf = (uniforms: Record<string, unknown>): ArrayLike<number> => (uniforms[name] as { elements: ArrayLike<number> }).elements;
  // A 4 by 4 matrix as sixteen floats, column by column: 64 bytes, in either layout.
  if (single && data.type === 'mat4x4<f32>' && fields?.length === 16) {
    return (uniforms, buffer, _dataInt32, offset) => {
      const now = elementsOf(uniforms);
      for (let i = 0; i < 16; i += 1) {
        buffer[offset + at + i] = now[i]!;
      }
    };
  }
  // A 3 by 3 matrix as nine floats: each column padded to 16 bytes, in either layout.
  if (single && data.type === 'mat3x3<f32>' && fields?.length === 9) {
    return (uniforms, buffer, _dataInt32, offset) => {
      const now = elementsOf(uniforms);
      for (let column = 0; column < 3; column += 1) {
        for (let row = 0; row < 3; row += 1) {
          buffer[offset + at + column * 4 + row] = now[column * 3 + row]!;
        }
      }
    };
  }
  if (single && data.type === 'vec3<f32>' && isRecord(value) && typeof value.x === 'number') {
    return (uniforms, buffer, _dataInt32, offset) => {
      const { x, y, z } = uniforms[name] as { x: number; y: number; z: number };
      buffer[offset + at] = x;
      buffer[offset + at + 1] = y;
      buffer[offset + at + 2] = z;
    };
  }
  if (single && data.type === 'vec3<f32>' && isRecord(value) && typeof value.r === 'number') {
    return (uniforms, buffer, _dataInt32, offset) => {
      const { r, g, b } = uniforms[name] as { r: number; g: number; b: number };
      buffer[offset + at] = r;
      buffer[offset + at + 1] = g;
      buffer[offset + at + 2] = b;
    };
  }
  return null;
}

/**
 * The same for WebGL, which has no uniform buffer here: every uniform is a
 * call of its own. The stand-in for that has the same hole, and this gives
 * the same four kinds their calls.
 */
function glCopierFor(name: string, structure: Structure): GlCopier | null {
  const value: unknown = structure.value;
  if (structure.size !== 1 || !isRecord(value)) {
    return null;
  }
  const fields = value.elements as Float32List | undefined;
  const matrix =
    structure.type === 'mat4x4<f32>' && fields?.length === 16
      ? 'uniformMatrix4fv'
      : structure.type === 'mat3x3<f32>' && fields?.length === 9
        ? 'uniformMatrix3fv'
        : null;
  if (matrix) {
    return (locations, uniforms, gl) => {
      gl[matrix](locations[name]!.location, false, (uniforms[name] as { elements: Float32List }).elements);
    };
  }
  const axes = typeof value.x === 'number' ? (['x', 'y', 'z'] as const) : typeof value.r === 'number' ? (['r', 'g', 'b'] as const) : null;
  if (axes && structure.type === 'vec3<f32>') {
    const [first, second, third] = axes;
    return (locations, uniforms, gl) => {
      const vector = uniforms[name] as Record<(typeof axes)[number], number>;
      gl.uniform3f(locations[name]!.location, vector[first], vector[second], vector[third]);
    };
  }
  return null;
}

/**
 * Completes PixiJS's stand-in for `eval` where the 3D package needs it.
 *
 * The app's content security policy forbids `unsafe-eval`, which makes PixiJS
 * copy each uniform by looking its type up in a table of the types its own
 * shaders use. `@pixi/3d` uploads more than those: camera matrices held as
 * element arrays, colour vectors, and arrays of integer vectors. Without a
 * function for these its first frame throws. The stand-in installs itself by
 * overriding the generator on the two UBO systems, and that override is the
 * hook this uses: a generator that leaves to the stand-in every uniform it has
 * a function for, and copies the rest itself. Nothing is evaluated.
 *
 * WebGL's plain uniforms have a stand-in of their own, completed the same way.
 */
export function completeUniformUpload(): void {
  if (uniformParsers.slice(0, standInParsers.length).some((parser, index) => parser !== standInParsers[index])) {
    throw new Error('Uniform parsers were added before the stand-in for eval could be measured; import ubo.ts ahead of whatever adds them.');
  }
  for (const system of [GpuUboSystem.prototype, GlUboSystem.prototype]) {
    // The name is PixiJS's: the method its stand-in for eval overrides, and so the one to override in turn.
    const target = system as unknown as { _generateUboSync: Generate };
    // oxlint-disable-next-line no-underscore-dangle
    const standIn = target._generateUboSync;
    Object.assign(system, {
      _generateUboSync: (elements: UboElement[]): Sync => {
        const own: Copier[] = [];
        const delegated: UboElement[] = [];
        for (const element of elements) {
          // Integer vectors have no parser at all: the stand-in would look their type up and find nothing.
          const integer = INTEGER_VECTOR.test(element.data.type);
          const parser = integer ? undefined : uniformParsers.find((candidate) => candidate.type === element.data.type && candidate.test(element.data));
          if (integer || (parser && !standInParsers.includes(parser))) {
            const copier = copierFor(element);
            if (!copier) {
              throw new Error(`A ${element.data.type} uniform of this kind cannot be uploaded without eval, which this app forbids.`);
            }
            own.push(copier);
          } else if (!FLOAT.test(element.data.type)) {
            throw new Error(`A uniform of type ${element.data.type} cannot be uploaded without eval, which this app forbids.`);
          } else {
            delegated.push(element);
          }
        }
        const copyDelegated = standIn(delegated);
        if (own.length === 0) {
          return copyDelegated;
        }
        return (uniforms, data, dataInt32, offset) => {
          copyDelegated(uniforms, data, dataInt32, offset);
          for (const copy of own) {
            copy(uniforms, data, dataInt32, offset);
          }
        };
      },
    });
  }
  // The name is PixiJS's, again: the one its stand-in for eval overrides on WebGL's plain uniforms.
  const groups = GlUniformGroupSystem.prototype as unknown as { _generateUniformsSync: GenerateUniforms };
  // oxlint-disable-next-line no-underscore-dangle
  const groupStandIn = groups._generateUniformsSync;
  Object.assign(GlUniformGroupSystem.prototype, {
    _generateUniformsSync: (group: UniformGroup, locations: Locations): SyncUniforms => {
      const own: GlCopier[] = [];
      // What the stand-in can upload itself: it walks this list, so it is given only these.
      const delegated = {} as UniformGroup['uniformStructures'];
      for (const [name, structure] of Object.entries(group.uniformStructures as Record<string, Structure>)) {
        // A uniform the compiler dropped from the program has no address, and nothing to upload.
        if (!locations[name]) {
          continue;
        }
        const parser = uniformParsers.find((candidate) => candidate.type === structure.type && candidate.test(structure));
        if (parser && !standInParsers.includes(parser)) {
          const copier = glCopierFor(name, structure);
          if (!copier) {
            throw new Error(`A ${structure.type} uniform of this kind cannot be uploaded without eval, which this app forbids.`);
          }
          own.push(copier);
        } else {
          delegated[name] = structure;
        }
      }
      const copyDelegated = groupStandIn({ uniformStructures: delegated } as UniformGroup, locations);
      if (own.length === 0) {
        return copyDelegated;
      }
      return (found, uniforms, renderer) => {
        copyDelegated(found, uniforms, renderer);
        const { gl } = renderer;
        for (const copy of own) {
          copy(found, uniforms, gl);
        }
      };
    },
  });
}
