import { describe, expect, it } from 'vitest';
import { TROUBLE_RECENT_MS, TroubleLog } from './trouble.ts';

describe('what went wrong in the drawing', () => {
  it('says nothing where nothing went wrong', () => {
    const log = new TroubleLog();
    expect(log.words(1000)).toEqual([]);
    expect(log.total).toBe(0);
  });

  // The bug it guards: a device refusing every frame while the console answered that it had settled.
  it('says how many commands the device refused lately, with the latest words', () => {
    const log = new TroubleLog();
    log.note('rejected', 'Buffer "camera" used in submit while destroyed.', 1000);
    log.note('rejected', 'Buffer "camera" used in submit while destroyed (again).', 1016);
    const words = log.words(1100);
    expect(words).toHaveLength(1);
    expect(words[0]).toContain('rejected 2 commands');
    expect(words[0]).toContain('(again)');
  });

  it('stops saying a refusal once it is past, but keeps counting it', () => {
    const log = new TroubleLog();
    log.note('rejected', 'once', 1000);
    expect(log.words(1000 + TROUBLE_RECENT_MS + 1)).toEqual([]);
    expect(log.totals.rejected).toBe(1);
    expect(log.total).toBe(1);
  });

  it('says a lost device for as long as it is lost', () => {
    const log = new TroubleLog();
    log.note('lost', 'unknown: the GPU process went away', 1000);
    expect(log.words(1000 + 60_000)).toEqual([expect.stringContaining('is lost (unknown: the GPU process went away)')]);
  });

  it('says a device made again a little while, then no more', () => {
    const log = new TroubleLog();
    log.madeAgain(500);
    expect(log.words(500)).toEqual([]);
    log.note('lost', 'unknown', 1000);
    log.madeAgain(1500);
    expect(log.words(1600)).toEqual([expect.stringContaining('was made again')]);
    expect(log.words(1500 + TROUBLE_RECENT_MS + 1)).toEqual([]);
    log.note('lost', 'unknown, again', 9000);
    expect(log.words(9001)).toEqual([expect.stringContaining('is lost (unknown, again)')]);
  });

  it('says a frame that threw, apart from a refusal', () => {
    const log = new TroubleLog();
    log.note('frame', 'Cannot read properties of null', 1000);
    log.note('rejected', 'refused', 1001);
    const words = log.words(1002);
    expect(words).toHaveLength(2);
    expect(words.some((line) => line.startsWith('drawing a frame failed 1 time '))).toBe(true);
  });

  it('counts only the last two seconds while a device refuses every frame', () => {
    const log = new TroubleLog();
    for (let at = 0; at < 10_000; at += 10) {
      log.note('rejected', 'every frame', at);
    }
    expect(log.totals.rejected).toBe(1000);
    expect(log.words(9990)[0]).toContain(`rejected ${TROUBLE_RECENT_MS / 10 + 1} commands`);
  });

  it('says "over" where more were refused than it keeps', () => {
    const log = new TroubleLog();
    for (let index = 0; index < 6000; index += 1) {
      log.note('rejected', 'many in one frame', 1000);
    }
    expect(log.totals.rejected).toBe(6000);
    expect(log.words(1000)[0]).toContain('rejected over 5000 commands');
  });
});
