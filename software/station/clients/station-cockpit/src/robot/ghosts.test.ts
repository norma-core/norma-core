import { describe, expect, it } from 'vitest';
import { ghostModelOf, ghostOf, GHOST_MODELS } from './ghosts.ts';

/**
 * The ghosts the console reads: a low-poly copy of each mesh a known model's
 * description names, keyed by where the station serves the description and by
 * the file as the description names it. A ghost is data only; the pose and the
 * placement stay the station's and the bench's.
 */

describe('the ghosts of the known models', () => {
  it('finds a ghost by the model’s place on the station and the file’s name there', () => {
    for (const model of GHOST_MODELS) {
      expect(ghostModelOf(`/devices/${model}/`)).toBe(model);
    }
    expect(ghostModelOf('/devices/so101/')).toBe('so101');
    expect(ghostModelOf(undefined)).toBe('');
  });

  it('has a shape for a mesh of each model: finite vertices, indices in range, triangles counted', () => {
    const said = [
      ghostOf('/devices/so101/', 'assets/base_so101_v2.stl'),
      ghostOf('/devices/elrobot/', 'assets/base_link.stl'),
      ghostOf('/devices/lamp/', 'meshes/base_cup.stl'),
      ghostOf('/devices/yahboom-dogzilla-lite/', 'meshes/body.stl'),
    ];
    for (const ghost of said) {
      expect(ghost).not.toBeNull();
      expect(ghost!.positions.length % 3).toBe(0);
      expect(ghost!.indices.length % 3).toBe(0);
      expect(ghost!.triangles).toBe(ghost!.indices.length / 3);
      expect(ghost!.triangles).toBeGreaterThan(0);
      expect([...ghost!.positions].every((value) => Number.isFinite(value))).toBe(true);
      expect(Math.max(...ghost!.indices)).toBeLessThan(ghost!.positions.length / 3);
    }
    // A model, or a file, the console has no ghost of: nothing, and it is drawn as its bones.
    expect(ghostOf('/devices/dogzilla/', 'assets/base.stl')).toBeNull();
    expect(ghostOf('/devices/so101/', 'assets/nowhere.stl')).toBeNull();
    // The same answer is the same copy, not read again.
    expect(ghostOf('so101', 'assets/base_so101_v2.stl')).toBe(ghostOf('/devices/so101/', 'assets/base_so101_v2.stl'));
  });

  it('keeps a ghost far smaller than the mesh the station serves', () => {
    // The SO-101’s base is 9430 triangles at the station and 591 here; a ghost is read at a glance.
    const base = ghostOf('so101', 'assets/base_so101_v2.stl')!;
    expect(base.triangles).toBeLessThan(1_000);
    // And a known model’s every ghost is a shape, not an empty file.
    for (const model of GHOST_MODELS) {
      for (const file of ['assets/base_so101_v2.stl', 'assets/base_link.stl', 'meshes/base_cup.stl', 'meshes/body.stl']) {
        const ghost = ghostOf(`/devices/${model}/`, file);
        if (ghost) {
          expect(ghost.triangles, `${model}/${file}`).toBeGreaterThan(0);
        }
      }
    }
    const dogzillaBody = ghostOf('yahboom-dogzilla-lite', 'meshes/body.stl')!;
    expect(dogzillaBody.triangles).toBeGreaterThan(0);
    expect(dogzillaBody.triangles).toBeLessThan(1_500);
  });
});
