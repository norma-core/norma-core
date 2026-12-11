import { describe, expect, it } from 'vitest';
import { colourOf, lightnessOf, linearOf, luminanceOf, mixed } from './colour.ts';

/**
 * Colour as the eye has it: what the defaults of a style are worked out with.
 * A mistake here is a line that does not show on a dark part, or a colour
 * that comes back another.
 */
describe('colour as the eye has it', () => {
  it('reads a colour as light and writes it back the same', () => {
    // Catches a curve applied one way only: every colour drawn lighter or darker than it was said.
    for (const colour of [0x000000, 0xffffff, 0xf26b1d, 0x2f6fed, 0x1b1b1b, 0x808080]) {
      expect(colourOf(linearOf(colour))).toBe(colour);
    }
    // Light past what a colour can say is cut to it, not wrapped round into another colour.
    expect(colourOf([2, -1, 0.5])).toBe(0xff00bc);
  });

  it('says how light a colour looks, not how it is written', () => {
    expect(lightnessOf(0x000000)).toBeCloseTo(0, 5);
    expect(lightnessOf(0xffffff)).toBeCloseTo(1, 3);
    // A blue and a yellow written equally bright are not seen so; nor is a mid grey half as light as white.
    expect(lightnessOf(0xffff00)).toBeGreaterThan(lightnessOf(0x0000ff) + 0.4);
    expect(lightnessOf(0x808080)).toBeCloseTo(0.6, 1);
    expect(luminanceOf(linearOf(0x00ff00))).toBeGreaterThan(luminanceOf(linearOf(0xff0000)) * 3);
  });

  it('mixes two colours as light mixes', () => {
    // Catches a mix of the written numbers: half-way from black to white is then a grey darker than half the light.
    expect(mixed(0x000000, 0xffffff, 0.5)).toBe(0xbcbcbc);
    expect(mixed(0xf26b1d, 0x2f6fed, 0)).toBe(0xf26b1d);
    expect(mixed(0xf26b1d, 0x2f6fed, 1)).toBe(0x2f6fed);
  });
});
