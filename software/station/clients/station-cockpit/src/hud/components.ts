/**
 * A component defined on the way, drawn: a panel with its title, and each of
 * its parts in the rectangle its tree of parts gives it. A part shows what it
 * was told to as rects and texts like any others in the scene, so the
 * renderer draws it with nothing of its own. It draws only what fits: rows
 * that would be too thin to read are left out, as a lane's are.
 *
 * Nothing here decides what a part is made of. That is the definition's
 * (`layout/custom.ts`), and the signals are found for it by the console
 * (`layout/parts.ts`); this says where each goes and what it says.
 */

import type { Part } from '../layout/parts.ts';
import { resolveTree } from '../layout/tree.ts';
import { charactersIn, fitText, formatValue as laneValue, shortPath } from '../lib/format.ts';
import { steady } from './steady.ts';
import type { ComponentInput, Rect, SceneRect, SceneText, SignalShown } from './scene.ts';
import type { HudTheme } from './theme.ts';

/** The title row of a component's panel, the room left under the parts, and the room at the sides. */
const TITLE = 36;
const UNDER = 10;
const SIDE = 12;
/** One bar's height, and a row's pitch. */
const BAR = 6;
const BAR_PITCH = 26;
const ROW_PITCH = 24;
/** The share of a part's width a row's name may take, and the room its value takes at the right. */
const NAME_SHARE = 0.34;
const NAME_MOST = 150;
const VALUE_ROOM = 72;
/** The room a readout's name takes beside its number. */
const NAME_ROOM = 150;
/** Below this a part draws nothing: there is nothing readable to draw. */
const LEAST_WIDTH = 48;
const LEAST_HEIGHT = 20;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** A number as a part shows it: a whole one where a person reads it whole (ticks, milliamps, degrees), and as a lane does beyond a hundred thousand. */
function formatValue(value: number | null): string {
  if (value === null) {
    return '—';
  }
  return Math.abs(value) < 100_000 ? String(Number(value.toPrecision(4))) : laneValue(value);
}

/** The port a bus is on, by its name as the bench knows it: `ADAPTER-A|/dev/ttyACM0` is `ttyACM0`. */
function portOf(bus: string): string {
  const port = bus.slice(bus.lastIndexOf('|') + 1);
  return port.slice(port.lastIndexOf('/') + 1);
}

/** A servo's reading, named by its motor and its register; the port too where it is not of the bus the component is for. */
function servoLabel(servo: NonNullable<SignalShown['servo']>, ownBus: string | undefined): string {
  return `${servo.bus === ownBus ? '' : `${portOf(servo.bus)} · `}${servo.motor} · ${servo.field}`;
}

/** How a row names its signal: a servo's by its motor where every row is the same register of one bus, and by the register too where the rows differ in it. */
function rowLabel(signal: SignalShown, rows: readonly SignalShown[], ownBus: string | undefined): string {
  const servo = signal.servo;
  if (signal.named) {
    return signal.label;
  }
  if (!servo) {
    return shortPath(signal.label, 26);
  }
  const fields = new Set(rows.map((row) => row.servo?.field));
  const oneField = fields.size === 1 && rows.every((row) => row.servo?.bus === servo.bus);
  return oneField ? servoLabel({ ...servo, field: '' }, ownBus).replace(/ · $/, '') : servoLabel(servo, ownBus);
}

/**
 * A value with its unit, as a row or a readout shows it. A value scaled by a
 * prefix takes its unit straight after it, as the prefix is the unit's:
 * 906M and B are 906MB, not 906M B.
 */
export function said(signal: Pick<SignalShown, 'value' | 'unit'>): string {
  return withUnit(formatValue(signal.value), signal.unit);
}

/** A value already written, with its unit: straight after a prefix, after a space otherwise, and none after a dash. */
export function withUnit(value: string, unit: string | undefined): string {
  if (!unit || value === '—') {
    return value;
  }
  return /[^\d.]$/.test(value) ? `${value}${unit}` : `${value} ${unit}`;
}

/** A signal's value now, with its unit, written as the label `key` has written it over the last minute (`steady.ts`). */
function saidSteadily(key: string, signal: SignalShown): string {
  return withUnit(steady.number(key, signal.value), signal.unit);
}

/** Draws a component in the rectangle the tree gave it, in the site the tree put it in: the same kind and key may be placed in another site too. */
export function drawComponent(component: ComponentInput, rect: Rect, theme: HudTheme, into: { rects: SceneRect[]; texts: SceneText[] }, site: string): void {
  const { colors, fonts, text, shape, panelAlpha } = theme;
  const id = `component.${site}.${component.kind}:${component.key ?? ''}`;
  const title = fitText(component.title, Math.max(0, rect.w - 32), 15, 10, 0.56);
  into.rects.push({
    key: `${id}.panel`,
    ...rect,
    fill: colors.panel,
    alpha: Math.min(1, panelAlpha + 0.05),
    radius: shape.lane,
    stroke: colors.panelEdge,
    strokeAlpha: 0.6,
    strokeWidth: shape.strokeWidth,
  });
  into.texts.push({
    key: `${id}.title`,
    text: title.text,
    x: rect.x + 16,
    y: rect.y + 12,
    size: title.size,
    color: colors.inkMuted,
    font: fonts.display,
    weight: text.label,
    align: 'left',
    alpha: 1,
    tracking: text.labelTracking,
  });
  // The parts divide what is under the title, each as its tree of parts says.
  // The bus the component is for, where its key names a robot: its rows are named by motor alone.
  const ownBus = component.key?.startsWith('bus:') ? component.key.slice(4) : undefined;
  const leaves = resolveTree(component.parts, { x: rect.x + SIDE, y: rect.y + TITLE, w: Math.max(0, rect.w - SIDE * 2), h: Math.max(0, rect.h - TITLE - UNDER) });
  // Readouts side by side are set at one size, and their names at one size: the smallest any of them needs. Sized
  // each on its own, a value of seven characters stood small beside one of five, and a long name small beside a
  // short one, in one row of one panel. A row is the readouts that share a top and a height.
  const rowOf = (at: Rect): string => `${Math.round(at.y)}:${Math.round(at.h)}`;
  const shared = new Map<string, RowSizes>();
  leaves.forEach((leaf, index) => {
    const signal = component.signals[index]?.[0];
    if ((leaf.component.kind as Part) !== 'readout' || !signal || leaf.rect.w < LEAST_WIDTH || leaf.rect.h < LEAST_HEIGHT) {
      return;
    }
    const row = rowOf(leaf.rect);
    const sizes = shared.get(row) ?? { value: Number.POSITIVE_INFINITY, name: Number.POSITIVE_INFINITY };
    sizes.value = Math.min(sizes.value, readoutValue(leaf.rect, signal, `${id}.${index}`).size);
    const name = readoutName(leaf.rect, signal, ownBus);
    if (name) {
      sizes.name = Math.min(sizes.name, name.size);
    }
    shared.set(row, sizes);
  });
  leaves.forEach((leaf, index) => {
    const at = leaf.rect;
    if (at.w < LEAST_WIDTH || at.h < LEAST_HEIGHT) {
      return;
    }
    const key = `${id}.${index}`;
    const signals = component.signals[index] ?? [];
    const options = leaf.component.options ?? {};
    switch (leaf.component.kind as Part) {
      case 'readout':
        drawReadout(at, signals[0], ownBus, key, theme, into, shared.get(rowOf(at)));
        break;
      case 'bars':
        drawBars(at, signals, options, ownBus, key, theme, into);
        break;
      case 'table':
        drawTable(at, signals, ownBus, key, theme, into);
        break;
      default:
    }
  });
}

/** One signal as a number, as large as the room allows, with its name over it where there is room for both. */
/**
 * One signal as a number. Its name goes over it where the part is tall
 * enough for both, beside it where the part is wide and short, and nowhere
 * where there is room for neither. The number is as large as the room
 * allows, and no larger than its digits fit the width.
 */
function drawReadout(
  rect: Rect,
  signal: SignalShown | undefined,
  ownBus: string | undefined,
  key: string,
  theme: HudTheme,
  into: { rects: SceneRect[]; texts: SceneText[] },
  row?: RowSizes,
): void {
  const { colors, fonts, text } = theme;
  const over = rect.h >= 64;
  const beside = !over && rect.w >= 200;
  if (!signal) {
    nothingToShow(rect, key, theme, into);
    return;
  }
  const own = readoutValue(rect, signal, key);
  // No larger than the row's: every readout in it is set at the size the one with least room needs.
  const value = { text: own.text, size: Math.min(own.size, row?.value ?? own.size) };
  const name = readoutName(rect, signal, ownBus);
  if (name) {
    // At the row's size for names, where that is smaller than its own: the longest name sets them all.
    const fittedName = fitText(name.words, name.room, Math.min(name.size, row?.name ?? name.size), READOUT_NAME_LEAST, NAME_CHARACTER);
    into.texts.push({
      key: `${key}.name`,
      text: fittedName.text,
      x: rect.x + SIDE,
      y: rect.y + (over ? 10 : Math.max(2, (rect.h - 18) / 2)),
      size: fittedName.size,
      color: colors.inkMuted,
      font: fonts.display,
      weight: text.label,
      align: 'left',
      alpha: 1,
      tracking: 0,
    });
  }
  into.texts.push({
    key: `${key}.value`,
    text: value.text,
    x: beside ? rect.x + rect.w - SIDE : rect.x + SIDE,
    y: rect.y + (over ? 34 : Math.max(2, (rect.h - value.size * 1.2) / 2)),
    size: value.size,
    color: colors.ink,
    font: fonts.mono,
    weight: text.value,
    align: beside ? 'right' : 'left',
    alpha: 1,
    tracking: 0,
  });
}

/** The sizes the readouts of one row are set at: the least any of them needs, for the values and for the names. */
interface RowSizes {
  value: number;
  name: number;
}

/** How large a readout's name is set at most and at least, and how wide a character of it is to its size. */
const READOUT_NAME_MOST = 14;
const READOUT_NAME_LEAST = 10;
const NAME_CHARACTER = 0.56;

/**
 * A readout's name as it is said, the room it has, and the size it would be
 * set at on its own; null where the part has room for no name: too short to
 * have it over the value, and too narrow to have it beside.
 */
function readoutName(rect: Rect, signal: SignalShown, ownBus: string | undefined): { words: string; room: number; size: number } | null {
  const over = rect.h >= 64;
  const beside = !over && rect.w >= 200;
  if (!over && !beside) {
    return null;
  }
  const name = signal.named ? signal.label : signal.servo ? servoLabel(signal.servo, ownBus) : signal.label;
  const room = Math.max(0, over ? rect.w - SIDE * 2 : NAME_ROOM);
  const words = signal.named ? name : shortPath(name, Math.max(1, charactersIn(room, READOUT_NAME_MOST, NAME_CHARACTER)));
  return { words, room, size: fitText(words, room, READOUT_NAME_MOST, READOUT_NAME_LEAST, NAME_CHARACTER).size };
}

/**
 * A readout's value and the size it would be set at on its own: written, and
 * set, as the readout has been over the last minute, so its size follows the
 * longest it said, not this. It is asked twice in a scene, for the row's size
 * and to be drawn; the same text noted twice changes nothing it remembers.
 */
function readoutValue(rect: Rect, signal: SignalShown, key: string): { text: string; size: number } {
  const over = rect.h >= 64;
  const beside = !over && rect.w >= 200;
  const words = saidSteadily(`${key}.value`, signal);
  const width = Math.max(0, rect.w - SIDE * 2 - (beside ? NAME_ROOM : 0));
  const size = clamp(Math.min(rect.h * (over ? 0.4 : 0.7), (width / steady.length(`${key}.value`, words)) * 1.5), 12, 56);
  return { text: words, size: steady.size(`${key}.value`, words, width, size) };
}

/** Signals as bars: each across the range given, or from the least to the most it has shown. */
function drawBars(rect: Rect, signals: readonly SignalShown[], options: Record<string, unknown>, ownBus: string | undefined, key: string, theme: HudTheme, into: { rects: SceneRect[]; texts: SceneText[] }): void {
  if (signals.length === 0) {
    nothingToShow(rect, key, theme, into);
    return;
  }
  const { colors, fonts, text } = theme;
  const fit = Math.min(signals.length, Math.floor(rect.h / BAR_PITCH));
  const nameW = Math.min(NAME_MOST, rect.w * NAME_SHARE);
  const least = typeof options.min === 'number' ? options.min : null;
  const most = typeof options.max === 'number' ? options.max : null;
  for (let index = 0; index < fit; index += 1) {
    const signal = signals[index]!;
    const y = rect.y + index * BAR_PITCH;
    const row = `${key}.${index}`;
    const label = fitText(rowLabel(signal, signals, ownBus), Math.max(0, nameW - 8), 14, 11, 0.56);
    const words = saidSteadily(`${row}.value`, signal);
    const reading = { text: words, size: steady.size(`${row}.value`, words, Math.max(0, VALUE_ROOM - 8), 14) };
    into.texts.push({ key: `${row}.name`, text: label.text, x: rect.x + SIDE, y: y + 4, size: label.size, color: colors.inkMuted, font: fonts.display, weight: text.label, align: 'left', alpha: 1, tracking: 0 });
    into.texts.push({ key: `${row}.value`, text: reading.text, x: rect.x + rect.w - SIDE, y: y + 4, size: reading.size, color: colors.ink, font: fonts.mono, weight: text.readout, align: 'right', alpha: 1, tracking: 0 });
    const x = rect.x + SIDE + nameW + 8;
    const w = rect.x + rect.w - SIDE - VALUE_ROOM - 8 - x;
    if (w < 8) {
      continue;
    }
    const low = least ?? signal.min ?? 0;
    const high = most ?? signal.max ?? 0;
    const span = high - low;
    const share = signal.value === null || span <= 0 ? 0 : clamp((signal.value - low) / span, 0, 1);
    const bar = { y: y + (BAR_PITCH - BAR) / 2, h: BAR };
    into.rects.push({ key: `${row}.track`, x, ...bar, w, fill: colors.inkFaint, alpha: 0.35, radius: 3 });
    if (share > 0) {
      into.rects.push({ key: `${row}.fill`, x, ...bar, w: Math.max(BAR, w * share), fill: colors.pulse, alpha: 1, radius: 3 });
    }
  }
}

/** Signals as rows: the value now, and the least and the most seen, where the part is wide enough for them. */
function drawTable(rect: Rect, signals: readonly SignalShown[], ownBus: string | undefined, key: string, theme: HudTheme, into: { rects: SceneRect[]; texts: SceneText[] }): void {
  if (signals.length === 0) {
    nothingToShow(rect, key, theme, into);
    return;
  }
  const { colors, fonts, text } = theme;
  const roomForRange = rect.w >= 280;
  const heading = rect.h >= (signals.length + 1) * ROW_PITCH;
  const fit = Math.min(signals.length, Math.floor((rect.h - (heading ? ROW_PITCH : 0)) / ROW_PITCH));
  const inner = rect.w - SIDE * 2;
  // Where each column ends, from the right edge in.
  const now = rect.x + SIDE + inner * (roomForRange ? 0.62 : 1);
  const least = rect.x + SIDE + inner * 0.81;
  const most = rect.x + rect.w - SIDE;
  const column = (name: string, words: string, x: number, y: number, size: number, color: number, weight: number): void => {
    into.texts.push({ key: `${key}.${name}`, text: words, x, y, size, color, font: fonts.mono, weight, align: 'right', alpha: 1, tracking: 0 });
  };
  if (heading) {
    const y = rect.y + 4;
    // The unit goes over the columns where every row is in the same one.
    const units = new Set(signals.map((signal) => signal.unit ?? ''));
    const unit = units.size === 1 ? [...units][0] : undefined;
    const over = unit ? ` (${unit})` : '';
    // Where there is no room for the ranges the column is only the value now, and its heading is the unit alone.
    column('heading.now', roomForRange ? `now${over}` : (unit ?? ''), now, y, 12, colors.inkFaint, text.label);
    if (roomForRange) {
      column('heading.min', 'least', least, y, 12, colors.inkFaint, text.label);
      column('heading.max', 'most', most, y, 12, colors.inkFaint, text.label);
    }
  }
  for (let index = 0; index < fit; index += 1) {
    const signal = signals[index]!;
    const y = rect.y + (heading ? ROW_PITCH : 0) + index * ROW_PITCH + 2;
    const row = `${key}.${index}`;
    const name = fitText(rowLabel(signal, signals, ownBus), Math.max(0, now - rect.x - SIDE - 8), 14, 11, 0.56);
    into.texts.push({ key: `${row}.name`, text: name.text, x: rect.x + SIDE, y, size: name.size, color: colors.inkMuted, font: fonts.display, weight: text.label, align: 'left', alpha: 1, tracking: 0 });
    // The value now and the least and most seen are written alike, as the row has been over the last minute.
    const [nowText, leastText, mostText] = steady.numbers(row, signal.value, signal.min, signal.max);
    column(`${index}.now`, nowText!, now, y, 14, colors.ink, text.readout);
    if (roomForRange) {
      column(`${index}.min`, leastText!, least, y, 14, colors.inkFaint, text.readout);
      column(`${index}.max`, mostText!, most, y, 14, colors.inkFaint, text.readout);
    }
  }
}

function nothingToShow(rect: Rect, key: string, theme: HudTheme, into: { texts: SceneText[] }): void {
  const note = fitText('nothing to show yet', Math.max(0, rect.w - SIDE * 2), 14, 10, 0.56);
  into.texts.push({ key: `${key}.empty`, text: note.text, x: rect.x + SIDE, y: rect.y + 8, size: note.size, color: theme.colors.inkFaint, font: theme.fonts.display, weight: theme.text.label, align: 'left', alpha: 1, tracking: 0 });
}
