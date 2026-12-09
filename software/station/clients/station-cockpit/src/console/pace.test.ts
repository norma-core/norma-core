import { describe, expect, it } from 'vitest';
import { Pace, WAKE_MS } from './pace.ts';

describe('how often the console draws', () => {
  it('draws at full rate while it is seen, as it always did', () => {
    let now = 0;
    const pace = new Pace(() => now);
    expect(pace.full()).toBe(true);
    now = 60_000;
    expect(pace.full()).toBe(true);
  });

  it('draws a few times a second unseen, and at full rate again while an agent calls and a while after', () => {
    let now = 1_000;
    const pace = new Pace(() => now);
    pace.see(false);
    expect(pace.full()).toBe(false);
    const answered = pace.call();
    now += 30_000;
    // A long call (a move, a wait) keeps it awake however long it takes.
    expect(pace.full()).toBe(true);
    answered();
    now += WAKE_MS - 1;
    expect(pace.full()).toBe(true);
    now += 1;
    expect(pace.full()).toBe(false);
  });

  it('stays awake while any call runs, and counts an answer once', () => {
    let now = 0;
    const pace = new Pace(() => now);
    pace.see(false);
    const first = pace.call();
    const second = pace.call();
    first();
    first();
    now += WAKE_MS * 2;
    expect(pace.full()).toBe(true);
    second();
    now += WAKE_MS;
    expect(pace.full()).toBe(false);
  });

  it('goes back to full rate the moment it is seen', () => {
    const pace = new Pace(() => 0);
    pace.see(false);
    pace.see(true);
    expect(pace.full()).toBe(true);
  });

  it('says so the moment it wakes, and only then: a call or a look at a resting console', () => {
    let now = 0;
    const pace = new Pace(() => now);
    let woken = 0;
    const stop = pace.onWake(() => (woken += 1));
    // Seen, it is awake already.
    pace.call()();
    expect(woken).toBe(0);
    pace.see(false);
    // Hidden within the wake of that call: still awake.
    expect(woken).toBe(0);
    now += WAKE_MS;
    const answered = pace.call();
    expect(woken).toBe(1);
    // A second call while one runs wakes nothing that was asleep.
    pace.call()();
    answered();
    expect(woken).toBe(1);
    now += WAKE_MS;
    pace.see(true);
    expect(woken).toBe(2);
    stop();
    pace.see(false);
    now += WAKE_MS;
    pace.see(true);
    expect(woken).toBe(2);
  });
});
