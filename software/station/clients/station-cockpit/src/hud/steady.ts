/**
 * Numbers on the screen that hold still. A value that changed its shape with
 * every reading — 58.38, then 58.4, then 58.41 — and a readout that was set
 * to fit whatever it said just now made the screen twitch: digits came and
 * went, and the type grew and shrank with them. Here each label keeps a
 * minute of what it has shown, and both how a number is written and how
 * large it is set follow that minute, not the one reading.
 *
 * - How a number is written: its prefix (k, M, G) and how many decimals it
 *   has are chosen from the largest value of the minute, and kept, trailing
 *   zeros and all. A label that has shown only whole numbers shows no
 *   decimals.
 * - How large it is set: to fit the longest text of the minute. A longer
 *   text is fitted at once, since it has to fit; the type grows back only
 *   once the longer one has been out of the minute.
 */

/** How far back a label remembers what it has shown. */
export const STEADY_WINDOW_MS = 60_000;
/** How long one slot of the memory is: a minute is kept as this many slots, each the least, most and longest of its span. */
const SLOT_MS = 1000;
/** How many significant digits the largest value of the minute is written with. */
const DIGITS = 3;

const LARGE = ['', 'k', 'M', 'G', 'T'] as const;
const SMALL = ['', 'm', 'µ', 'n', 'p'] as const;

/** How the numbers of one label are written: divided by `factor`, with `suffix` after them and `decimals` places. */
export interface NumberShape {
  factor: number;
  suffix: string;
  decimals: number;
}

/** The shape that writes `largest` with three significant digits, and every smaller value with as many places. */
export function shapeFor(largest: number, whole: boolean): NumberShape {
  const magnitude = Math.abs(largest);
  if (!Number.isFinite(magnitude) || magnitude === 0) {
    return { factor: 1, suffix: '', decimals: whole ? 0 : DIGITS - 1 };
  }
  let factor = 1;
  let suffix = '';
  if (magnitude >= 1000) {
    let step = 0;
    while (magnitude / factor >= 1000 && step < LARGE.length - 1) {
      factor *= 1000;
      step += 1;
    }
    suffix = LARGE[step]!;
  } else if (magnitude < 0.01) {
    let step = 0;
    while (magnitude / factor < 1 && step < SMALL.length - 1) {
      factor /= 1000;
      step += 1;
    }
    suffix = SMALL[step]!;
  }
  // Whole numbers that need no prefix are written whole: a servo's 25 °C is not 25.0.
  if (whole && factor === 1) {
    return { factor, suffix, decimals: 0 };
  }
  const integerDigits = Math.max(1, Math.floor(Math.log10(magnitude / factor)) + 1);
  return { factor, suffix, decimals: Math.max(0, Math.min(3, DIGITS - integerDigits)) };
}

/** A value written in a shape: its decimals kept, so that it is as wide as the others of its label. */
export function writeIn(value: number | null | undefined, shape: NumberShape): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  const text = (value / shape.factor).toFixed(shape.decimals);
  // A small negative value written as zero is zero.
  const zero = /^-0(?:\.0*)?$/.test(text) ? text.slice(1) : text;
  return `${zero}${shape.suffix}`;
}

/** One slot of a label's memory: what it showed over one span of time. */
interface Slot {
  at: number;
  largest: number;
  whole: boolean;
  longest: number;
}

/** What one label has shown over the minute. */
class Remembered {
  slots: Slot[] = [];
  seenAt = 0;

  private slot(now: number): Slot {
    const at = Math.floor(now / SLOT_MS);
    let last = this.slots.at(-1);
    if (!last || last.at !== at) {
      last = { at, largest: 0, whole: true, longest: 0 };
      this.slots.push(last);
      const oldest = at - Math.ceil(STEADY_WINDOW_MS / SLOT_MS);
      while (this.slots.length > 0 && this.slots[0]!.at <= oldest) {
        this.slots.shift();
      }
    }
    this.seenAt = now;
    return last;
  }

  noteValue(value: number, now: number): void {
    const slot = this.slot(now);
    slot.largest = Math.max(slot.largest, Math.abs(value));
    slot.whole &&= Number.isInteger(value);
  }

  noteLength(length: number, now: number): void {
    const slot = this.slot(now);
    slot.longest = Math.max(slot.longest, length);
  }

  get largest(): number {
    return this.slots.reduce((most, slot) => Math.max(most, slot.largest), 0);
  }

  get whole(): boolean {
    return this.slots.every((slot) => slot.whole);
  }

  get longest(): number {
    return this.slots.reduce((most, slot) => Math.max(most, slot.longest), 0);
  }
}

/** Every label's minute, by the label's key. */
export class SteadyLabels {
  private readonly labels = new Map<string, Remembered>();
  private notes = 0;

  constructor(private readonly now: () => number = () => performance.now()) {}

  private label(key: string): Remembered {
    let found = this.labels.get(key);
    if (!found) {
      found = new Remembered();
      this.labels.set(key, found);
    }
    // Now and then, the labels no longer on the screen are forgotten.
    this.notes += 1;
    if (this.notes % 4096 === 0) {
      const now = this.now();
      for (const [other, remembered] of this.labels) {
        if (now - remembered.seenAt > STEADY_WINDOW_MS) {
          this.labels.delete(other);
        }
      }
    }
    return found;
  }

  /**
   * The values a label shows, written alike: each is remembered, and all are
   * written in the shape the label's minute calls for. The first is the one
   * that matters; the rest (a range's least and most, say) are written as it is.
   */
  numbers(key: string, ...values: Array<number | null | undefined>): string[] {
    const label = this.label(key);
    const now = this.now();
    for (const value of values) {
      if (value !== null && value !== undefined && Number.isFinite(value)) {
        label.noteValue(value, now);
      }
    }
    const shape = shapeFor(label.largest, label.whole);
    return values.map((value) => writeIn(value, shape));
  }

  /** One value, written as its label's minute calls for. */
  number(key: string, value: number | null | undefined): string {
    return this.numbers(key, value)[0]!;
  }

  /** How many characters wide a label is held: the longest it has said over the minute, this text among them. */
  length(key: string, text: string): number {
    const label = this.label(key);
    label.noteLength(text.length, this.now());
    return Math.max(text.length, label.longest);
  }

  /**
   * The size to set a label's text at: no larger than `size`, and small
   * enough that the longest text of the minute fits `width`. Whole pixels,
   * so that a width that moves by a hair does not move the type.
   */
  size(key: string, text: string, width: number, size: number, perCharacter = 0.62): number {
    if (!(width > 0) || text.length === 0) {
      return 1;
    }
    const fitted = Math.min(size, width / (this.length(key, text) * perCharacter));
    return fitted >= 2 ? Math.floor(fitted) : Math.max(0.1, fitted);
  }
}

/** The labels of the screen: one memory, kept for as long as the page is open. */
export const steady = new SteadyLabels();
