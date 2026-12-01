import { describe, expect, it } from 'vitest';
import { REVEAL_MS, rise } from './reveal.ts';

describe('a robot rising into its place', () => {
  it('starts next to nothing, under the floor, and arrives whole', () => {
    const first = rise(0);
    expect(first.scale).toBeLessThan(0.05);
    expect(first.below).toBeGreaterThan(0.04);
    expect(first.done).toBe(false);
    expect(rise(REVEAL_MS)).toEqual({ scale: 1, below: 0, done: true });
    expect(rise(REVEAL_MS * 10)).toEqual(rise(REVEAL_MS));
    // A time before it began reads as its start, not as a robot of negative size.
    expect(rise(-20)).toEqual(first);
  });

  it('grows and comes up without going back, quickest at first', () => {
    let previous = rise(0);
    const steps: number[] = [];
    for (let ms = 16; ms < REVEAL_MS; ms += 16) {
      const at = rise(ms);
      expect(at.scale).toBeGreaterThanOrEqual(previous.scale);
      expect(at.below).toBeLessThanOrEqual(previous.below);
      steps.push(at.scale - previous.scale);
      previous = at;
    }
    // More than half of it is up within the first third of the time: nothing lingers half-shown.
    expect(rise(REVEAL_MS / 3).scale).toBeGreaterThan(0.7);
    expect(steps[0]!).toBeGreaterThan(steps.at(-1)! + 0.01);
  });
});
