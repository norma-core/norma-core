/**
 * 32-bit floats as 16-bit: the form the trace texture takes.
 *
 * The trace shader reads its samples from a texture. WebGPU only lets a
 * shader read a 32-bit float texture as floats when the device has been asked
 * for a feature PixiJS does not ask for, and its shader language has no
 * spelling for such a texture without the feature that Chromium's compiler
 * takes. A 16-bit float texture is read as floats everywhere, and a trace
 * needs far less than what a half keeps: eleven significant bits place a
 * lane 250 pixels tall to within a fiftieth of a pixel.
 *
 * The grid marks a gap with a NaN, and the texture takes it as a value below
 * every sample instead: a shader must not be asked to tell a NaN. On this
 * device's compiler `x != x` is true at the top level of a shader and false
 * inside a loop, where the trace shader needs it.
 */

/** What a NaN in the grid becomes: -1 as a half, below every sample of 0 to 1. */
export const GAP = 0xbc00;

const scratch = new ArrayBuffer(4);
const wide = new Float32Array(scratch);
const word = new Uint32Array(scratch);

/** One float as the 16 bits of a half, rounded to the nearest, ties to even. */
export function halfOf(value: number): number {
  wide[0] = value;
  const x = word[0];
  const sign = (x >>> 16) & 0x8000;
  const exponent = (x >>> 23) & 0xff;
  const fraction = x & 0x7fffff;
  // Larger than any half: an infinity, or a NaN, which keeps being one.
  if (exponent > 142) {
    return sign | 0x7c00 | (exponent === 255 && fraction ? 0x200 : 0);
  }
  // Too small for even a denormal half, even rounded up: it is zero, signed.
  if (exponent < 102) {
    return sign;
  }
  // A float that is a denormal half, or rounds to its first one: the leading 1 is explicit, shifted into place.
  if (exponent < 113) {
    const mantissa = 0x800000 | fraction;
    const shift = 126 - exponent;
    return sign | rounded(mantissa, shift);
  }
  // A float that is a normal half: its fraction loses its last 13 bits, and its exponent moves down by 112.
  return sign | ((exponent - 112) << 10) + rounded(fraction, 13);
}

/**
 * The 10 bits of a half's mantissa from a longer one, by dropping its last
 * `shift` bits. What was dropped decides the last kept bit: more than a half
 * rounds up, exactly a half rounds to even.
 */
function rounded(mantissa: number, shift: number): number {
  const kept = mantissa >>> shift;
  const dropped = mantissa & ((1 << shift) - 1);
  const halfway = 1 << (shift - 1);
  return kept + (dropped > halfway || (dropped === halfway && kept & 1) ? 1 : 0);
}

/** `values` as halves, into `target`, a NaN as `GAP`. The target keeps its length. */
export function toHalf(target: Uint16Array, values: Float32Array): void {
  const count = Math.min(target.length, values.length);
  for (let i = 0; i < count; i += 1) {
    const value = values[i];
    // A NaN is the only value not equal to itself.
    target[i] = value === value ? halfOf(value) : GAP;
  }
}
