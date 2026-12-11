import { describe, expect, it } from 'vitest';
import { ASSUMED_ACROSS, downOf, fieldOf, fieldSaid } from './field.ts';

describe('what a station camera takes in', () => {
  it('is 60° across where nothing says its own, as high as its frames are, and says what was assumed', () => {
    // Catches a frustum drawn square, or as wide as the view that draws it: a camera's picture has a shape of its own.
    const wide = fieldOf({ width: 1280, height: 720 });
    expect(wide).toEqual({ across: ASSUMED_ACROSS, down: expect.closeTo(35.98, 2), aspect: 1280 / 720, assumed: true, frames: { width: 1280, height: 720 } });
    expect(fieldSaid(wide)).toBe("60° across and 36° down (the shape of its 1280 × 720 frames); the 60° across is assumed: nothing the console reads says this camera's own");
    // A thermal camera's picture is its frame: 256 × 192 is 4:3.
    expect(fieldOf({ width: 256, height: 192 }).down).toBeCloseTo(46.83, 2);
  });

  it('is 4:3 before the camera has shown a frame, and says so', () => {
    for (const frames of [null, { width: null, height: null }, { width: 0, height: 480 }]) {
      const field = fieldOf(frames);
      expect(field.frames).toBeNull();
      expect(field.aspect).toBeCloseTo(4 / 3, 10);
      expect(fieldSaid(field)).toBe("60° across and 46.8° down (4:3, as it has shown no frame yet); the 60° across is assumed: nothing the console reads says this camera's own");
    }
  });

  it('turns an angle across into the angle down by the picture\'s shape, not by a share of degrees', () => {
    // A square picture is as high as it is wide; one twice as wide is less than half as high in degrees at a wide angle.
    expect(downOf(60, 1)).toBeCloseTo(60, 10);
    expect(downOf(90, 2)).toBeCloseTo(53.13, 2);
  });
});
