import { describe, expect, it } from 'vitest';
import { shapeFor, SteadyLabels, STEADY_WINDOW_MS, writeIn } from './steady.ts';

/** Labels on a clock the test moves. */
function labels(): { steady: SteadyLabels; pass: (ms: number) => void } {
  let now = 0;
  return { steady: new SteadyLabels(() => now), pass: (ms) => (now += ms) };
}

describe('how a label writes its numbers', () => {
  it('gives the largest of the minute three significant digits, and every value as many places', () => {
    expect(writeIn(58.38, shapeFor(58.38, false))).toBe('58.4');
    expect(writeIn(5, shapeFor(58.38, false))).toBe('5.0');
    expect(writeIn(0.123, shapeFor(0.5, false))).toBe('0.12');
    expect(writeIn(906_000_000, shapeFor(1_380_000_000, true))).toBe('0.91G');
    expect(writeIn(1_500_000, shapeFor(1_700_000, true))).toBe('1.50M');
    expect(writeIn(0.004, shapeFor(0.004, false))).toBe('4.00m');
    expect(writeIn(-0.01, shapeFor(30, false))).toBe('0.0');
    expect(writeIn(null, shapeFor(30, false))).toBe('—');
  });

  it('writes whole numbers whole where no prefix is needed', () => {
    expect(writeIn(25, shapeFor(36, true))).toBe('25');
    expect(writeIn(0, shapeFor(0, true))).toBe('0');
    expect(writeIn(12_000, shapeFor(12_000, true))).toBe('12.0k');
  });

  it('keeps its shape while values come and go within the minute, and lets it go once they are out of it', () => {
    const { steady, pass } = labels();
    expect(steady.number('t', 58.38)).toBe('58.4');
    pass(1000);
    // A reading that would have been written 58 or 58.41 is written as the others are.
    expect(steady.number('t', 58)).toBe('58.0');
    pass(1000);
    expect(steady.number('t', 101.2)).toBe('101');
    pass(30_000);
    expect(steady.number('t', 58.38)).toBe('58');
    // Once the 101 has been out of the minute, the decimal comes back.
    pass(STEADY_WINDOW_MS);
    expect(steady.number('t', 58.38)).toBe('58.4');
  });

  it('writes a range as its value is written, and keeps each label to itself', () => {
    const { steady } = labels();
    expect(steady.numbers('a', 25, 24, 36)).toEqual(['25', '24', '36']);
    expect(steady.numbers('b', 25.5, null, 36)).toEqual(['25.5', '—', '36.0']);
    expect(steady.number('a', 26)).toBe('26');
  });
});

describe('how large a label is set', () => {
  it('fits the longest text of the minute, shrinking at once and growing back only after it', () => {
    const { steady, pass } = labels();
    // 10 px a character at 0.5 a size: a width of 40 fits 4 characters at 20 px, 8 at 10 px.
    expect(steady.size('v', '9.9', 40, 20, 0.5)).toBe(20);
    pass(1000);
    expect(steady.size('v', '10.0 ms', 40, 20, 0.5)).toBe(11);
    pass(1000);
    // Short again, and still set as the long one was.
    expect(steady.size('v', '9.9', 40, 20, 0.5)).toBe(11);
    pass(STEADY_WINDOW_MS);
    expect(steady.size('v', '9.9', 40, 20, 0.5)).toBe(20);
  });

  it('holds a label as wide as the longest it said', () => {
    const { steady, pass } = labels();
    expect(steady.length('r', '9.9 °C')).toBe(6);
    pass(500);
    expect(steady.length('r', '10.1 °C')).toBe(7);
    pass(500);
    expect(steady.length('r', '9.8 °C')).toBe(7);
  });
});
