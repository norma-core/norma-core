import { describe, expect, it } from 'vitest';
import { clipText, fitText, fitValue, formatBytes, formatClock, formatDay, formatDuration, formatStamp, formatValue, rangeWithUnit, shortPath, withUnit } from './format.ts';
import {
  MIN_WINDOW_MS,
  TimeAxis,
  clampWindow,
  panWindow,
  windowAt,
  windowTicks,
  zoomWindow,
} from '../timeline/model.ts';

describe('formatValue', () => {
  it('keeps three significant digits and picks a unit', () => {
    expect(formatValue(0)).toBe('0');
    expect(formatValue(73.4567)).toBe('73.5');
    expect(formatValue(1234.5)).toBe('1.23k');
    expect(formatValue(2_500_000)).toBe('2.5M');
    expect(formatValue(-45.678)).toBe('-45.7');
    expect(formatValue(0.5)).toBe('0.5');
    expect(formatValue(0.00001234)).toBe('12.3µ');
    expect(formatValue(999)).toBe('999');
    expect(formatValue(1000)).toBe('1k');
    expect(formatValue(null)).toBe('—');
    expect(formatValue(Number.NaN)).toBe('—');
  });

  it('formats sizes, durations and clocks', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(153 * 1024 * 1024)).toBe('153 MB');
    expect(formatDuration(250)).toBe('250ms');
    expect(formatDuration(2500)).toBe('2.5s');
    expect(formatDuration(65_000)).toBe('1m 5s');
    expect(formatDuration(3_720_000)).toBe('1h 2m');
    const time = new Date(2026, 10, 29, 14, 3, 7, 482).getTime();
    expect(formatClock(time)).toBe('14:03:07.482');
    expect(formatStamp(time)).toBe('29 Nov, 14:03:07');
    expect(shortPath('data.memory.usedBytes')).toBe('memory.usedBytes');
    expect(shortPath('data.veryLongName.array[12].nested.field.value', 20)).toBe('veryLongN…eld.value');
  });
});

/** A recording of 100 frames at 20 ms, so 2 seconds long. */
const axis = new TimeAxis(
  Array.from({ length: 101 }, (_, id) => ({ id: BigInt(id), timeMs: 10_000 + id * 20 })),
);

describe('TimeAxis', () => {
  it('maps frame ids to times and back, between the samples too', () => {
    expect(axis.startMs).toBe(10_000);
    expect(axis.endMs).toBe(12_000);
    expect(axis.idToTime(50n)).toBe(11_000);
    expect(axis.timeToId(11_000)).toBe(50n);
    expect(axis.timeToId(11_010)).toBe(51n);
    // Beyond either end it clamps.
    expect(axis.timeToId(0)).toBe(0n);
    expect(axis.timeToId(99_999)).toBe(100n);
    expect(axis.idToTime(999n)).toBe(12_000);
  });

  it('orders and de-duplicates whatever it is given', () => {
    const shuffled = new TimeAxis([
      { id: 2n, timeMs: 30 },
      { id: 0n, timeMs: 10 },
      { id: 2n, timeMs: 30 },
      { id: 1n, timeMs: 20 },
    ]);
    expect(shuffled.marks.map((mark) => mark.id)).toEqual([0n, 1n, 2n]);
    expect(new TimeAxis([]).isEmpty).toBe(true);
    expect(new TimeAxis([]).idToTime(1n)).toBeNaN();
  });
});

describe('time windows', () => {
  const whole = windowAt(axis, axis.endMs, 60_000);

  it('shows a recording shorter than the window whole', () => {
    expect(whole).toEqual({ startMs: 10_000, endMs: 12_000 });
  });

  it('zooms around the pivot, so the point under the pointer stays there', () => {
    const wide = new TimeAxis(Array.from({ length: 601 }, (_, id) => ({ id: BigInt(id), timeMs: id * 1000 })));
    const window = windowAt(wide, 600_000, 600_000);
    // Pivot at 150 s, a quarter into the window; zoom in by 2×.
    const zoomed = zoomWindow(window, wide, 150_000, 0.5);
    const span = zoomed.endMs - zoomed.startMs;
    expect(span).toBe(300_000);
    expect((150_000 - zoomed.startMs) / span).toBeCloseTo(0.25, 6);
    // Zooming never goes below the minimum, nor beyond the recording.
    let tiny = window;
    for (let i = 0; i < 20; i += 1) {
      tiny = zoomWindow(tiny, wide, 300_000, 0.5);
    }
    expect(tiny.endMs - tiny.startMs).toBe(MIN_WINDOW_MS);
    const huge = zoomWindow(window, wide, 300_000, 100);
    expect(huge).toEqual({ startMs: 0, endMs: 600_000 });
  });

  it('pans without leaving the recording', () => {
    const minute = new TimeAxis(Array.from({ length: 61 }, (_, id) => ({ id: BigInt(id), timeMs: id * 1000 })));
    const window = windowAt(minute, 30_000, 10_000);
    expect(window).toEqual({ startMs: 20_000, endMs: 30_000 });
    expect(panWindow(window, minute, -50_000)).toEqual({ startMs: 0, endMs: 10_000 });
    expect(panWindow(window, minute, 50_000)).toEqual({ startMs: 50_000, endMs: 60_000 });
    // A window that makes no sense becomes the whole recording.
    expect(clampWindow({ startMs: -5, endMs: Number.NaN }, minute)).toEqual({ startMs: 0, endMs: 60_000 });
    expect(clampWindow({ startMs: Number.NaN, endMs: Number.NaN }, new TimeAxis([]))).toEqual({ startMs: 0, endMs: 0 });
    // A window never gets shorter than the minimum.
    expect(windowAt(minute, 30_000, 100)).toEqual({ startMs: 28_000, endMs: 30_000 });
  });

  it('labels a window with round ticks that do not crowd it', () => {
    const hour = { startMs: 0, endMs: 3_600_000 };
    const ticks = windowTicks(hour, 6);
    expect(ticks.map((tick) => tick.timeMs)).toEqual([0, 900_000, 1_800_000, 2_700_000, 3_600_000]);
    expect(ticks[0]!.label).toMatch(/^\d\d:\d\d:\d\d$/);

    // Under a second, ticks are milliseconds and the label says so.
    const seconds = windowTicks({ startMs: 1000, endMs: 1800 }, 8);
    expect(seconds.map((tick) => tick.timeMs)).toEqual([1000, 1200, 1400, 1600, 1800]);
    expect(seconds.every((tick) => tick.label.includes('.'))).toBe(true);

    // Days add the date, and ticks stay round: 15 minutes each here.
    const day = windowTicks({ startMs: 0, endMs: 86_400_000 }, 8);
    expect(day.length).toBeLessThanOrEqual(8);
    expect(day[1]!.timeMs).toBe(day[0]!.timeMs + 3_600_000 * 4);
    expect(day[0]!.label).toMatch(/^\d+ [A-Z][a-z]{2} \d\d:\d\d:\d\d$/);

    expect(windowTicks({ startMs: 5, endMs: 5 }, 5)).toEqual([]);
    expect(windowTicks({ startMs: 0, endMs: 1000 }, 0)).toEqual([]);
  });

  it('does not draw a label a day across a recording months wide: the steps go on to weeks, months and years', () => {
    const day = 86_400_000;
    // Ninety days, as an overview of a station that has recorded for a season: no more than eight ticks, and they are days.
    const season = windowTicks({ startMs: 0, endMs: 90 * day }, 8);
    expect(season.length).toBeLessThanOrEqual(8);
    expect(season.length).toBeGreaterThanOrEqual(3);
    const step = season[1]!.timeMs - season[0]!.timeMs;
    expect(step).toBeGreaterThanOrEqual(14 * day);
    expect(season.every((tick) => /^\d+ [A-Z][a-z]{2}$/.test(tick.label))).toBe(true);
    // Years across more than a year: no more than asked for, and each says its year.
    const years = windowTicks({ startMs: 0, endMs: 3 * 365 * day }, 6);
    expect(years.length).toBeLessThanOrEqual(6);
    expect(years.every((tick) => /^\d+ [A-Z][a-z]{2} \d{4}$/.test(tick.label))).toBe(true);
    // A label a day or more apart is the day alone; under a day it keeps its clock, as it always did.
    expect(formatDay(Date.UTC(2026, 10, 30, 12), false)).toBe('30 Nov');
    expect(formatDay(Date.UTC(2026, 10, 30, 12), true)).toBe('30 Nov 2026');
  });
});

describe('fitValue', () => {
  it('keeps a value whole, at whatever size fits its width, rather than cutting it', () => {
    expect(fitValue('1.23', 200, 48)).toEqual({ text: '1.23', size: 48 });
    const narrow = fitValue('41.6G', 33, 48);
    expect(narrow.text).toBe('41.6G');
    expect(narrow.size).toBeLessThan(18);
    expect(narrow.text).not.toContain('…');
    expect(narrow.text.length * narrow.size * 0.62).toBeLessThanOrEqual(33);
    // Nothing is said where there is no room at all.
    expect(fitValue('1.23', 0, 48)).toEqual({ text: '', size: 1 });
  });
});

describe('clipText', () => {
  it('cuts text past so many characters, with an ellipsis in place of the rest, and leaves shorter text as it is', () => {
    expect(clipText('Thermal 1', 9)).toBe('Thermal 1');
    expect(clipText('Thermal 1: the picture is of raw values', 12)).toBe('Thermal 1:…');
    // At least one character stays, whatever the room.
    expect(clipText('anything', 1)).toBe('a…');
  });
});

describe('fitText', () => {
  it('sets short text at its size, shrinks what is too wide, and cuts what will not fit even then', () => {
    expect(fitText('1.23', 200, 48, 18)).toEqual({ text: '1.23', size: 48 });
    const shrunk = fitText('1.59G', 86, 48, 18);
    expect(shrunk.text).toBe('1.59G');
    expect(shrunk.size).toBeLessThan(48);
    expect(shrunk.text.length * shrunk.size * 0.62).toBeLessThanOrEqual(86);
    const cut = fitText('1234567890', 40, 20, 12);
    expect(cut.size).toBe(12);
    expect(cut.text.endsWith('…')).toBe(true);
    expect(cut.text.length * cut.size * 0.62).toBeLessThanOrEqual(40);
    // Nothing is said where there is no room for a character and an ellipsis.
    expect(fitText('1.23', 0, 48, 12)).toEqual({ text: '', size: 12 });
  });
});

describe('a number with its unit', () => {
  // A CPU's clock is read in kHz and written 1.50M: shown without its unit it read as 1.50M, and with it as 1.50MkHz.
  it('takes the number\'s prefix and the unit\'s together', () => {
    expect(withUnit('1.50M', 'kHz')).toBe('1.50 GHz');
    expect(withUnit('906M', 'B')).toBe('906 MB');
    expect(withUnit('1.20k', 'mA')).toBe('1.20 A');
    expect(withUnit('12.0µ', 'ms')).toBe('12.0 ns');
    expect(withUnit('-3', 'mA')).toBe('-3 mA');
    expect(withUnit('600', 'kHz')).toBe('600 kHz');
  });

  it('puts a unit it cannot scale after the number as it is', () => {
    expect(withUnit('25', '°C')).toBe('25 °C');
    expect(withUnit('4.10k', 'ticks')).toBe('4.10k ticks');
    expect(withUnit('2.5', undefined)).toBe('2.5');
    expect(withUnit('—', 'kHz')).toBe('—');
  });

  it('says a range\'s unit once, after its most', () => {
    expect(rangeWithUnit('1.50M', '2.40M', 'kHz')).toBe('1.50 … 2.40 GHz');
    expect(rangeWithUnit('24', '37', '°C')).toBe('24 … 37 °C');
    expect(rangeWithUnit('1.2k', '3.4k', undefined)).toBe('1.2k … 3.4k');
    expect(rangeWithUnit('1.2k', '3.4k', 'ticks')).toBe('1.2k … 3.4k ticks');
  });
});
