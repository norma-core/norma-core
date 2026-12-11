import { describe, expect, it } from 'vitest';
import { GAP, halfOf, toHalf } from './half.ts';

/**
 * The converter is checked against one that works another way, rather than
 * against hand-picked patterns: a converter that rounds the other way is
 * wrong by one unit in the last place, which no example short of a tie would
 * show. The other way is every half there is, in order, and the nearest of
 * them, ties to the even one. (The engine converts halves too, with the data
 * view's `setFloat16`, but only from Node 24, and the package runs on 22.)
 */
const halves = Float64Array.from({ length: 0x7c01 }, (_, half) => {
  const exponent = half >> 10;
  const mantissa = half & 0x3ff;
  // The infinity is where the next half would be: a float halfway to it is a tie, and goes up, to even.
  if (exponent === 31) return 65536;
  return exponent === 0 ? mantissa * 2 ** -24 : (0x400 + mantissa) * 2 ** (exponent - 25);
});

function reference(value: number): number {
  if (Number.isNaN(value)) return 0x7e00;
  const sign = value < 0 || Object.is(value, -0) ? 0x8000 : 0;
  const size = Math.abs(value);
  if (size >= halves[0x7c00]!) return sign | 0x7c00;
  // The last half at or below the float; the one after it is above.
  let below = 0;
  let above = 0x7c00;
  while (above - below > 1) {
    const middle = (below + above) >> 1;
    if (halves[middle]! <= size) below = middle;
    else above = middle;
  }
  const under = size - halves[below]!;
  const over = halves[above]! - size;
  return sign | (under < over || (under === over && (below & 1) === 0) ? below : above);
}

/** A NaN against a NaN: the payload does not matter, only that it stays one. */
function same(first: number, second: number): boolean {
  const notANumber = (half: number): boolean => (half & 0x7c00) === 0x7c00 && (half & 0x3ff) !== 0;
  return first === second || (notANumber(first) && notANumber(second));
}

/** The float with these bits. */
function floatOf(bits: number): number {
  return new Float32Array(new Int32Array([bits | 0]).buffer)[0]!;
}

const bitsOf = (value: number): number => new Int32Array(new Float32Array([value]).buffer)[0]!;

function check(value: number): void {
  const mine = halfOf(value);
  const theirs = reference(value);
  if (!same(mine, theirs)) {
    expect(`0x${(bitsOf(value) >>> 0).toString(16)}: 0x${mine.toString(16)}`).toBe(`0x${theirs.toString(16)}`);
  }
}

describe('half floats', () => {
  it('keeps a NaN a NaN, and an infinity an infinity', () => {
    expect(halfOf(NaN) & 0x7fff).toBe(0x7e00);
    expect(halfOf(Infinity)).toBe(0x7c00);
    expect(halfOf(-Infinity)).toBe(0xfc00);
    expect(halfOf(-0)).toBe(0x8000);
    expect(halfOf(0)).toBe(0);
  });

  it('rounds a tie to even', () => {
    // One, and the half of the half's step above it: a tie over an even mantissa, so down.
    expect(halfOf(1)).toBe(0x3c00);
    expect(halfOf(1 + 2 ** -11)).toBe(0x3c00);
    // A step and a half above one: a tie over an odd mantissa, so up.
    expect(halfOf(1 + 3 * 2 ** -11)).toBe(0x3c02);
    // Three steps above one is three steps, ties aside.
    expect(halfOf(1 + 3 * 2 ** -10)).toBe(0x3c03);
  });

  it('rounds into the denormals and out of them', () => {
    // The first denormal, the half of it (to even, so down), and a little more than the half.
    expect(halfOf(2 ** -24)).toBe(0x0001);
    expect(halfOf(2 ** -25)).toBe(0x0000);
    expect(halfOf(3 * 2 ** -26)).toBe(0x0001);
    expect(halfOf(3 * 2 ** -25)).toBe(0x0002);
    expect(halfOf(-3 * 2 ** -26)).toBe(0x8001);
    // Below the half of the first denormal, even rounded up: zero, signed.
    expect(halfOf(2 ** -26)).toBe(0x0000);
    expect(halfOf(-(2 ** -26))).toBe(0x8000);
    // The smallest normal half, and the denormal below it.
    expect(halfOf(2 ** -14)).toBe(0x0400);
    expect(halfOf(2 ** -15)).toBe(0x0200);
  });

  it('overflows to infinity only past the last half', () => {
    expect(halfOf(65504)).toBe(0x7bff);
    expect(halfOf(-65504)).toBe(0xfbff);
    // Halfway between the last half and twice its step: to even, which is up, and over.
    expect(halfOf(65520)).toBe(0x7c00);
    expect(halfOf(65519)).toBe(0x7bff);
  });

  it('takes the nearest half around every exponent', () => {
    const fractions = [0, 1, 0x0fff, 0x1000, 0x1001, 0x17ff, 0x1800, 0x1fff, 0x2000, 0x3fffff, 0x7fffff];
    for (let exponent = 0; exponent < 256; exponent += 1) {
      for (const fraction of fractions) {
        for (const sign of [0, 0x80000000]) {
          check(floatOf(sign | (exponent << 23) | fraction));
        }
      }
    }
  });

  it('takes the nearest half of a million floats of random bits', () => {
    let state = 0x9e3779b9;
    const next = (): number => {
      state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
      state ^= state >>> 12;
      state = Math.imul(state, 0x297a2d39) ^ (state >>> 15);
      return state >>> 0;
    };
    for (let i = 0; i < 1_000_000; i += 1) {
      check(floatOf(next()));
    }
  });

  it('fills the target from the values and leaves what lies beyond alone', () => {
    const target = new Uint16Array([9, 9, 9]);
    toHalf(target, new Float32Array([1, -2]));
    expect([...target]).toEqual([0x3c00, 0xc000, 9]);
  });

  it('takes a NaN, a gap in the grid, as a value below every sample', () => {
    // Catches a gap reaching the shader as a NaN: the shader compiler may decide it is not one, and draw it.
    expect(GAP).toBe(halfOf(-1));
    const target = new Uint16Array(3);
    toHalf(target, new Float32Array([0.5, Number.NaN, 0]));
    expect([...target]).toEqual([0x3800, GAP, 0]);
  });
});
