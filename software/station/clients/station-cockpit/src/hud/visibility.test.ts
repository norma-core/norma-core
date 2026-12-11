import { describe, expect, it } from 'vitest';
import type { Sight } from './fit.ts';
import { sees, visibilityReport, type VisibilityPose } from './visibility.ts';

const box = (centre: [number, number, number], half = 0.5): Sight => ({ centre, half: [half, half, half] });

/** A camera ten metres up the z axis, looking back at the origin. */
const pose: VisibilityPose = { position: [0, 0, 10], direction: [0, 0, 1], lens: 30, aspect: 1, near: 0.01, far: 100 };

describe('whether a box is in a camera\'s frame', () => {
  it('sees what the camera looks at, and not what is behind it', () => {
    expect(sees(pose, box([0, 0, 0]))).toBe(true);
    // Behind the eye, off the side, and too far away.
    expect(sees(pose, box([0, 0, 20]))).toBe(false);
    expect(sees(pose, box([20, 0, 0]))).toBe(false);
    expect(sees({ ...pose, far: 5 }, box([0, 0, 0]))).toBe(false);
  });

  it('counts a box whose corner is in frame, though its centre is not', () => {
    // The camera looks at the origin from ten metres; at that depth the frame is 5.4 m wide, so a box centred
    // at x = 3 is outside it while its near corner, at 2.5, is inside.
    expect(sees(pose, box([3, 0, 0]))).toBe(true);
    expect(sees(pose, box([4, 0, 0], 0.4))).toBe(false);
  });

  it('reports each object over the samples, as a count and a fraction', () => {
    const near = pose;
    // The same box, seen by the camera at the origin but not by one looking the other way.
    const away: VisibilityPose = { ...pose, direction: [0, 0, 1], position: [0, 0, -10] };
    const report = visibilityReport('default', [{ id: 'bench-a:bus:A|0', label: 'Arm', sight: box([0, 0, 0]) }], [near, away]);
    expect(report).toMatchObject({ view: 'default', samples: 2, overall: 0.5, min: 0, max: 1 });
    expect(report.objects).toEqual([{ id: 'bench-a:bus:A|0', label: 'Arm', seen: 1, visible: 0.5 }]);
    expect(visibilityReport('default', [], [near])).toMatchObject({ objects: [], overall: 0, min: 0, max: 0 });
  });

  it('says of each frustum the view draws whether its eye is in frame, apart from the objects', () => {
    // Catches a frustum drawn with its eye out of frame, which shows as a tint over the floor and nothing told it from
    // one not drawn. The eyes are no part of the fractions: those stay the robots'.
    const away: VisibilityPose = { ...pose, direction: [0, 0, 1], position: [0, 0, -10] };
    const arm = { id: 'bench-a:bus:A|0', label: 'Arm', sight: box([0, 0, 0]) };
    const eye = (id: string, centre: [number, number, number]) => ({ id, label: id, sight: { centre, half: [0, 0, 0] as [number, number, number] } });
    const report = visibilityReport('top', [arm], [pose, away], [eye('default', [1, 0, 0]), eye('close', [4, 0, 0])]);
    expect(report.frustums).toEqual([
      { id: 'default', label: 'default', seen: 1, visible: 0.5 },
      { id: 'close', label: 'close', seen: 0, visible: 0 },
    ]);
    expect(report).toMatchObject({ overall: 0.5, min: 0, max: 1 });
    // A view that draws none says nothing of frustums.
    expect(visibilityReport('top', [arm], [pose])).not.toHaveProperty('frustums');
  });
});
