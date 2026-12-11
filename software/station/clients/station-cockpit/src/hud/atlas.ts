// The library's stores keep these to themselves; reaching in is the one way to let go of what they replaced.
// oxlint-disable no-underscore-dangle
import { GeometryAtlasPool } from '@pixi/3d';

/** A geometry store of the 3D library, and the pool that keeps its stores: private there, reached here only to let go of what a store replaced. */
interface Replacing {
  _atlases: Record<string, { _retiredBuffers: Array<{ destroy(): void }>; _retiredGeometries: Array<{ destroy(destroyBuffers: boolean): void }> } | undefined>;
}

/**
 * Lets go of what the geometry stores replaced as they grew. A store doubles
 * as meshes arrive, and the library keeps every buffer it replaced until the
 * store is destroyed, since a draw recorded in the frame of the growth may
 * still read it (`GeometryAtlas`). Nothing reads it once that frame is drawn:
 * so at the start of each frame what was replaced is destroyed. Left alone,
 * loading five robots left a hundred megabytes behind, on the processor's side
 * and on the device's.
 *
 * Both stores are asked after, the one for WebGL and the one for WebGPU: one
 * of them is in use, and the other is empty.
 */
export function releaseReplacedGeometry(): void {
  for (const rebaseIndices of [false, true]) {
    const pool = GeometryAtlasPool.from({ rebaseIndices }) as unknown as Replacing;
    for (const atlas of Object.values(pool._atlases)) {
      if (!atlas) {
        continue;
      }
      // The geometries first: they are what hold the buffers.
      for (const geometry of atlas._retiredGeometries.splice(0)) {
        geometry.destroy(false);
      }
      for (const buffer of atlas._retiredBuffers.splice(0)) {
        buffer.destroy();
      }
    }
  }
}
