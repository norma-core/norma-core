import { describe, expect, it } from 'vitest';
import { GAP, halfOf, toHalf } from './half.ts';

/**
 * The engine converts halves itself (the data view's `setFloat16`), so the
 * converter is checked against it rather than against hand-picked patterns:
 * a converter that rounds the other way is wrong by one unit in the last
 * place, which no example short of a tie would show.
 */
const native = new DataView(new ArrayBuffer(2));

/** The engine's own conversion, which the standard library this package compiles against does not describe. */
type WithHalves = DataView<ArrayBuffer> & { setFloat16(byteOffset: number, value: number, littleEndian?: boolean): void };

function reference(value: number): number {
  (native as WithHalves).setFloat16(0, value, true);
  return native.getUint16(0, true);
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

  it('agrees with the engine around every exponent', () => {
    const fractions = [0, 1, 0x0fff, 0x1000, 0x1001, 0x17ff, 0x1800, 0x1fff, 0x2000, 0x3fffff, 0x7fffff];
    for (let exponent = 0; exponent < 256; exponent += 1) {
      for (const fraction of fractions) {
        for (const sign of [0, 0x80000000]) {
          check(floatOf(sign | (exponent << 23) | fraction));
        }
      }
    }
  });

  it('agrees with the engine on a million floats of random bits', () => {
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
