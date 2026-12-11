/** Numbers as an operator reads them at a glance. */

const UNITS = ['', 'k', 'M', 'G', 'T'];

/** `1234.5` → `1.23k`, `0.0000123` → `12.3µ`, `12.3e-9` → `12.3n`. */
export function formatValue(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  if (value === 0) {
    return '0';
  }
  const magnitude = Math.abs(value);
  const small = ['', 'm', 'µ', 'n', 'p'];
  let scaled = magnitude;
  let suffix = '';
  if (magnitude >= 1000) {
    let unit = 0;
    while (scaled >= 1000 && unit < UNITS.length - 1) {
      scaled /= 1000;
      unit += 1;
    }
    suffix = UNITS[unit]!;
  } else if (magnitude < 0.01) {
    let unit = 0;
    while (scaled < 1 && unit < small.length - 1) {
      scaled *= 1000;
      unit += 1;
    }
    suffix = small[unit]!;
  }
  // `digits` significant digits, without a trail of zeros.
  const decimals = Math.max(0, Math.min(6, digits - (Math.floor(Math.log10(scaled)) + 1)));
  const text = scaled.toFixed(decimals).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return `${value < 0 ? '-' : ''}${text}${suffix}`;
}

/** The SI prefixes, by their power of a thousand. */
const PREFIX_POWERS: Readonly<Record<string, number>> = { p: -4, n: -3, µ: -2, m: -1, k: 1, M: 2, G: 3, T: 4 };
/** The units a prefix is put before and can be told apart from: kHz is k and Hz, mA is m and A, but min is not m and in. */
const PREFIXED_UNITS: readonly string[] = ['Hz', 'B', 's', 'A', 'V', 'W', 'Wh', 'g', 'm', 'Pa', 'bit'];

/** A unit as its prefix's power of a thousand and the unit it prefixes; null for one that takes no prefix (°C, %, ticks). */
function unitParts(unit: string): { power: number; base: string } | null {
  if (PREFIXED_UNITS.includes(unit)) {
    return { power: 0, base: unit };
  }
  const power = PREFIX_POWERS[unit.slice(0, 1)];
  const base = unit.slice(1);
  return power !== undefined && PREFIXED_UNITS.includes(base) ? { power, base } : null;
}

/**
 * A value already written and the unit it is in, as SI writes them: one
 * prefix, the number's and the unit's taken together. 1.50M of kHz is 1.50 of
 * GHz, 1.20k of mA is 1.20 of A, 906M of B is 906 of MB; 600 kHz stays 600 of
 * kHz. Where the unit takes no prefix (°C, ticks) the number is as it was
 * written, and where there is no unit, the unit is ''. Written apart, a CPU's
 * clock in kHz read 1.50MkHz, and a lane with no unit 1.50M.
 */
export function inUnit(value: string, unit: string | undefined): { number: string; unit: string } {
  const written = /^(-?[\d.]+)([pnµmkMGT]?)$/.exec(value);
  const parts = unit ? unitParts(unit) : null;
  if (!unit || !written || !parts) {
    return { number: value, unit: unit ?? '' };
  }
  const power = (PREFIX_POWERS[written[2]!] ?? 0) + parts.power;
  const prefix = power === 0 ? '' : Object.keys(PREFIX_POWERS).find((key) => PREFIX_POWERS[key] === power);
  return prefix === undefined ? { number: value, unit } : { number: written[1]!, unit: `${prefix}${parts.base}` };
}

/** A value already written, with its unit after a space (`inUnit`): `1.50 GHz`. Nothing follows a dash. */
export function withUnit(value: string, unit: string | undefined): string {
  const said = inUnit(value, unit);
  return said.unit === '' || value === '—' ? value : `${said.number} ${said.unit}`;
}

/** A range already written, least and most alike, with its unit once, after the most: `1.50 … 2.40 GHz`. Written in one shape, the two have one prefix, so one unit. */
export function rangeWithUnit(least: string, most: string, unit: string | undefined): string {
  return `${inUnit(least, unit).number} … ${withUnit(most, unit)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const units = ['kB', 'MB', 'GB', 'TB'];
  let scaled = bytes / 1024;
  let unit = 0;
  while (scaled >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  return `${scaled.toFixed(scaled < 10 ? 2 : scaled < 100 ? 1 : 0)} ${units[unit]}`;
}

/** `65000` → `1m 5s`, `2500` → `2.5s`, `3720000` → `1h 2m`. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms)) {
    return '—';
  }
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  const seconds = ms / 1000;
  if (seconds < 60) {
    return `${Number(seconds.toFixed(seconds < 10 ? 1 : 0))}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const restSeconds = Math.round(seconds - minutes * 60);
  if (minutes < 60) {
    return restSeconds > 0 ? `${minutes}m ${restSeconds}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes - hours * 60;
  return restMinutes > 0 ? `${hours}h ${restMinutes}m` : `${hours}h`;
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

/** Local time of day with milliseconds: `14:03:07.482`. */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms)) {
    return '—';
  }
  const date = new Date(ms);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

/** Date and time of day: `29 Nov, 14:03:07`. */
export function formatStamp(ms: number): string {
  if (!Number.isFinite(ms)) {
    return '—';
  }
  const date = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${date.getDate()} ${months[date.getMonth()]}, ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** A clock label for a tick, short enough to repeat along an axis. */
export function formatTick(ms: number, withDate: boolean, withMillis = false): string {
  const date = new Date(ms);
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  if (!withDate) {
    return withMillis ? `${clock}.${pad(date.getMilliseconds(), 3)}` : clock;
  }
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${date.getDate()} ${months[date.getMonth()]} ${clock}`;
}

/** A day on the axis, as a tick a day or more apart reads it: `30 Nov`, and the year where the stretch spans one. */
export function formatDay(ms: number, withYear = false): string {
  const date = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return withYear ? `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}` : `${date.getDate()} ${months[date.getMonth()]}`;
}

/** Text cut to so many characters, with an ellipsis where any was: a name that would run past the edge of its tile ends there instead. */
export function clipText(text: string, characters: number): string {
  return text.length > characters ? `${text.slice(0, Math.max(1, characters - 1)).trimEnd()}…` : text;
}

/** The most characters of a size of text that fit a width, in a font where a character is about `perCharacter` of the size wide (0.62 for the console's mono, 0.56 for its display face in lower case). */
export const charactersIn = (width: number, size: number, perCharacter = 0.62): number => Math.max(1, Math.floor(width / (size * perCharacter)));

/**
 * A line of text at the largest size that fits a width, cut with an ellipsis
 * where even the least size would run past it. `size` is the most it may be
 * set at, `least` the smallest; `perCharacter` is how much of its size a
 * character of the face takes, as `charactersIn` says.
 */
export function fitText(text: string, width: number, size: number, least: number, perCharacter = 0.62): { text: string; size: number } {
  if (!(width > 0) || text.length === 0) {
    return { text: '', size: least };
  }
  const fitted = Math.max(least, Math.min(size, width / (text.length * perCharacter)));
  const characters = charactersIn(width, fitted, perCharacter);
  if (text.length <= characters) {
    return { text, size: fitted };
  }
  // One character and an ellipsis take more room than one character; below that, nothing is said.
  return { text: characters < 2 ? '' : clipText(text, characters), size: fitted };
}

/**
 * A value kept whole, at the size at which it fits a width: a value is not
 * cut, because an ellipsis is not the number. It may be set smaller than the
 * text around it, down to whatever the width leaves; where there is no room
 * for a character, nothing is said.
 */
export function fitValue(text: string, width: number, size: number, perCharacter = 0.62): { text: string; size: number } {
  if (!(width > 0) || text.length === 0) {
    return { text: '', size: 1 };
  }
  return { text, size: Math.max(0.1, Math.min(size, width / (text.length * perCharacter))) };
}

/** `data.cpu[3].usage` → `cpu[3].usage`; long middles are shortened, the ends are kept. */
export function shortPath(path: string, maxLength = 30): string {
  const trimmed = path.replace(/^data\./, '');
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  const keep = Math.max(1, Math.floor((maxLength - 1) / 2));
  return `${trimmed.slice(0, keep)}…${trimmed.slice(-keep)}`;
}
