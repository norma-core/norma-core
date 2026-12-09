import { describe, expect, it } from 'vitest';
import { Follow, FOLLOW_MS } from './follow.ts';

const close = (a: readonly number[] | null, b: readonly number[]): void => {
  expect(a).not.toBeNull();
  a!.forEach((value, index) => expect(value).toBeCloseTo(b[index]!, 6));
};

/** A station reporting a joint every `everyMs`, moving it by `step` each time from `from`: the follow as it stands after `readings` of them. */
function reported(everyMs: number, readings: number, step = 0.01, from = 0.5): { follow: Follow; last: number; at: number } {
  const follow = new Follow();
  for (let reading = 0; reading < readings; reading += 1) {
    follow.aim([from + step * reading], reading * everyMs, reading > 0);
  }
  return { follow, last: from + step * (readings - 1), at: (readings - 1) * everyMs };
}

describe('a robot drawn following its readings', () => {
  it('draws nothing before a reading, and the first at once', () => {
    const follow = new Follow();
    expect(follow.at(0)).toBeNull();
    expect(follow.moving(0)).toBe(false);
    follow.aim([0.2, 0.7], 0, true);
    expect(follow.at(0)).toEqual([0.2, 0.7]);
    expect(follow.moving(0)).toBe(false);
  });

  it('goes from where it is drawn to the newest reading in a straight line, and ends on it exactly', () => {
    const follow = new Follow();
    follow.aim([0.2, 0.7], 0, true);
    follow.aim([0.4, 0.5], 1000, true);
    const over = FOLLOW_MS.usual * 1.2;
    close(follow.at(1000), [0.2, 0.7]);
    close(follow.at(1000 + over / 2), [0.3, 0.6]);
    expect(follow.moving(1000 + over / 2)).toBe(true);
    // At its end and after, the reading as it came: nothing overshoots.
    expect(follow.at(1000 + over)).toEqual([0.4, 0.5]);
    expect(follow.at(5000)).toEqual([0.4, 0.5]);
    expect(follow.moving(1000 + over)).toBe(false);
  });

  it('takes a new reading on its way from where it is drawn then, so nothing jumps', () => {
    const follow = new Follow();
    follow.aim([0], 0, true);
    follow.aim([1], 1000, true);
    const half = follow.at(1240)!;
    follow.aim([0], 1240, true);
    // Turned back half way: it starts back from where it was drawn, not from the reading it was going to.
    close(follow.at(1240), half);
    expect(half[0]).toBeGreaterThan(0.4);
    expect(half[0]).toBeLessThan(0.6);
  });

  it('draws a reading not followed at once: one the paused timeline is held at', () => {
    const follow = new Follow();
    follow.aim([0.2], 0, true);
    follow.aim([0.9], 1000, false);
    expect(follow.at(1000)).toEqual([0.9]);
    expect(follow.moving(1000)).toBe(false);
  });

  it('changes nothing for the same reading said again, as every scene says it', () => {
    const follow = new Follow();
    follow.aim([0], 0, true);
    follow.aim([1], 1000, true);
    expect(follow.aim([1], 1100, true)).toBe(false);
    // Still on its way, on the step it was on: the step did not start again.
    close(follow.at(1240), [0.5]);
  });

  it('measures how far apart the readings come, and draws each step over a little longer', () => {
    // Twice a second: a step drawn over 0.6 s.
    const slow = reported(500, 30);
    expect(slow.follow.apartMs).toBeCloseTo(500, 0);
    expect(slow.follow.moving(slow.at + 550)).toBe(true);
    expect(slow.follow.at(slow.at + 600)).toEqual([slow.last]);
    // Thirty times a second: hardly any lag.
    const fast = reported(33, 60);
    expect(fast.follow.apartMs).toBeCloseTo(33, 0);
    expect(fast.follow.moving(fast.at + 45)).toBe(false);
    expect(fast.follow.at(fast.at + 45)).toEqual([fast.last]);
  });

  it('moves on steadily while the readings come at the pace it measured, never standing still between them', () => {
    const { follow, at } = reported(400, 20, 0.01);
    // Between two readings at a steady pace, the joint moves on all the way: it is never caught waiting at a reading.
    let before = follow.at(at)![0]!;
    for (let t = at + 20; t < at + 400; t += 20) {
      const now = follow.at(t)![0]!;
      expect(now).toBeGreaterThan(before);
      before = now;
    }
  });

  it('takes a robot at rest for long as at rest, not as a station gone slow', () => {
    const { follow } = reported(400, 20);
    // Still for ten seconds, then moving again: the first step is drawn at the pace measured, not over ten seconds.
    follow.aim([0.9], 20 * 400 + 10_000, true);
    expect(follow.apartMs).toBeCloseTo(400, 0);
    expect(follow.moving(20 * 400 + 10_000 + 600)).toBe(false);
  });

  it('keeps each step within its bounds, however the readings come', () => {
    const follow = new Follow();
    follow.aim([0], 0, true);
    for (let reading = 1; reading <= 40; reading += 1) {
      follow.aim([reading % 2], reading * 5, true);
    }
    // Readings closer than the least are not measured: the pace stays what it was.
    expect(follow.apartMs).toBe(FOLLOW_MS.usual);
    follow.aim([0.5], 10_000, true);
    expect(follow.moving(10_000 + FOLLOW_MS.most)).toBe(false);
  });

  it('draws a reading with another number of servos at once', () => {
    const follow = new Follow();
    follow.aim([0.1, 0.2], 0, true);
    follow.aim([0.3, 0.4, 0.5], 400, true);
    expect(follow.at(400)).toEqual([0.3, 0.4, 0.5]);
  });
});
