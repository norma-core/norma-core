/**
 * The parts a component defined on the way is made of. A part shows one or
 * more signals in one way: as a number, as bars, as a table. A component
 * defined on the way is a tree of them, written with the same rows and
 * columns as the tree of station, and a part is the tree's leaf: its kind is
 * the part's name, and its options say which signals it shows.
 *
 * A signal is named either by its id, or as a servo's reading: the bus, the
 * motor and the register. A component placed once for each robot of a kind
 * says `$key` for the bus, and the console finds the readings of whichever
 * robot it was placed for.
 *
 * Nothing here draws: it reads what a part is to show, and finds it.
 */

import { component, parseWith, readShare, type LayoutNode, type Leaf } from './tree.ts';
import type { SignalInfo } from '../session/catalogue.ts';
import { SERVO_FIELDS, type ServoField } from '../session/readings.ts';

/** What a part asks of the catalogue: a signal by its id, and the signals that pass a test. */
export interface Signals {
  get(id: string): SignalInfo | undefined;
  find(test: (signal: SignalInfo) => boolean): SignalInfo[];
}

export const PARTS = ['readout', 'bars', 'table'] as const;

export type Part = (typeof PARTS)[number];

/** What each part shows, in a sentence. */
export const PARTS_SAID: Readonly<Record<Part, string>> = {
  readout: 'one signal, as a number',
  bars: 'signals as bars, each across the range given or the least and most it has shown',
  table: 'signals as rows: the value now, and the least and most seen. A row is 24 px; where there is room for one more row, a 24 px heading goes above them, and the ranges are shown where the part is at least 280 px wide',
};

/** What every part takes, besides what it shows, in a sentence: how it names its signals, and their unit. */
export const NAMING_SAID =
  'every part also takes "label", what its signal is called on the screen ("Gripper temperature"), or a list of names, one to a row in the order the rows are shown; and "unit", the unit its values are shown in ("°C"). A signal not named goes by its motor and register, or its path';

/** What a part says it shows, as a tree's leaf. */
export const EXPECTS_PART = 'a part is { "<part>": { ... } } or a split ({ "row": [...] } or { "column": [...] })';

/** Which signals a part shows. */
export interface Selector {
  /** One signal, by its id. */
  signal?: string;
  /** The servos of one bus, by its key; `$key` is the key of the component the part is in. */
  bus?: string;
  /** One motor of the bus, by its id; every motor where not said. */
  motor?: number;
  field?: ServoField;
  fields?: ServoField[];
}

const FIELDS = ['signal', 'bus', 'motor', 'field', 'fields'] as const;
/** What every part takes besides what it shows: what its signals are called on the screen, and in what unit. */
const NAMING = ['label', 'unit'] as const;
const isField = (value: unknown): value is ServoField => typeof value === 'string' && (SERVO_FIELDS as readonly string[]).includes(value);

/** The part a leaf is, where its object names one; null where it names none. */
function partOf(record: Record<string, unknown>): Part | null {
  return PARTS.find((part) => Object.hasOwn(record, part)) ?? null;
}

/** The part's options, as the leaf's: what it shows, and for bars the range of them. */
function readPart(record: Record<string, unknown>, problems: string[]): Leaf | null | false {
  const part = partOf(record);
  if (part === null) {
    return null;
  }
  const named = PARTS.filter((other) => Object.hasOwn(record, other));
  if (named.length > 1) {
    problems.push(`a part is one of ${PARTS.join(', ')}; not ${named.map((name) => `"${name}"`).join(' and ')} in one`);
  }
  const unknown = Object.keys(record).filter((field) => ![...PARTS, 'weight', 'min'].includes(field));
  if (unknown.length > 0) {
    problems.push(`a part has its name, a weight and a min; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  const shown = record[part];
  if (typeof shown !== 'object' || shown === null || Array.isArray(shown)) {
    problems.push(`"${part}" takes an object saying which signals it shows`);
    return false;
  }
  return component(part, undefined, readShare(record, problems), shown as Record<string, unknown>);
}

/** Reads a component's parts from JSON: a tree whose leaves are parts. */
export function parseParts(value: unknown, problems: string[] = []): LayoutNode | null {
  return parseWith(value, readPart, EXPECTS_PART, problems).node;
}

/** What a part's options say it shows. */
export function selectorOf(leaf: Leaf): Selector {
  const shown = (leaf.component.options ?? {}) as Record<string, unknown>;
  const selector: Selector = {};
  if (typeof shown.signal === 'string' && shown.signal.trim() !== '') {
    selector.signal = shown.signal.trim();
  }
  if (typeof shown.bus === 'string' && shown.bus.trim() !== '') {
    selector.bus = shown.bus.trim();
  }
  if (typeof shown.motor === 'number' && Number.isInteger(shown.motor)) {
    selector.motor = shown.motor;
  }
  if (isField(shown.field)) {
    selector.field = shown.field;
  }
  if (Array.isArray(shown.fields)) {
    selector.fields = shown.fields.filter(isField);
  }
  return selector;
}

/**
 * The signals a part shows, called as the part says: a `label` names them in
 * the order they are shown (one name, for the first), and a `unit` is the
 * unit of every one. A signal it names is shown by that name as it is,
 * no longer by its motor and register, nor shortened as a path is.
 */
export function namedAs<Shown extends { label: string; unit?: string; named?: boolean }>(leaf: Leaf, signals: Shown[]): Shown[] {
  const options = (leaf.component.options ?? {}) as Record<string, unknown>;
  const given = typeof options.label === 'string' ? [options.label] : Array.isArray(options.label) ? options.label : [];
  const labels = given.map((label) => (typeof label === 'string' ? label.trim() : '')).filter((label) => label !== '');
  const unit = typeof options.unit === 'string' && options.unit.trim() !== '' ? options.unit.trim() : undefined;
  if (labels.length === 0 && unit === undefined) {
    return signals;
  }
  return signals.map((signal, index) => {
    const label = labels[index];
    const named = label === undefined ? signal : { ...signal, label, named: true };
    return unit === undefined ? named : { ...named, unit };
  });
}

/** Says what is wrong with the options of one part; nothing where they are right. */
function checkOptions(part: Part, shown: Record<string, unknown>, problems: string[], where: string): void {
  const allowed = part === 'bars' ? [...FIELDS, ...NAMING, 'min', 'max'] : [...FIELDS, ...NAMING];
  const unknown = Object.keys(shown).filter((field) => !(allowed as readonly string[]).includes(field));
  if (unknown.length > 0) {
    problems.push(`${where}: "${part}" takes ${allowed.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  if (shown.signal !== undefined && (typeof shown.signal !== 'string' || shown.signal.trim() === '')) {
    problems.push(`${where}: "signal" is the id of a signal`);
  }
  if (shown.bus !== undefined && (typeof shown.bus !== 'string' || shown.bus.trim() === '')) {
    problems.push(`${where}: "bus" is the key of a robot on the bench, or "$key"`);
  }
  if (shown.motor !== undefined && !(typeof shown.motor === 'number' && Number.isInteger(shown.motor) && shown.motor >= 0)) {
    problems.push(`${where}: "motor" is the id of a motor on the bus, a whole number`);
  }
  for (const name of ['field', 'fields'] as const) {
    const given = shown[name];
    if (given === undefined) {
      continue;
    }
    const list = Array.isArray(given) ? given : [given];
    const wrong = list.filter((field) => !isField(field));
    if (list.length === 0 || wrong.length > 0) {
      problems.push(`${where}: "${name}" is one of ${SERVO_FIELDS.join(', ')}${wrong.length > 0 ? `; not ${wrong.map((field) => JSON.stringify(field)).join(', ')}` : ''}`);
    }
  }
  if (shown.signal === undefined && shown.bus === undefined) {
    problems.push(`${where}: "${part}" shows a signal ("signal") or the servos of a bus ("bus")`);
  }
  if (shown.label !== undefined) {
    const labels = Array.isArray(shown.label) ? shown.label : [shown.label];
    if (labels.length === 0 || labels.some((label) => typeof label !== 'string' || label.trim() === '')) {
      problems.push(`${where}: "label" is what its signal is called on the screen, or a list of names, one to a row in the order the rows are shown`);
    } else if (part === 'readout' && labels.length > 1) {
      problems.push(`${where}: "readout" shows one signal, so its "label" is one name`);
    }
  }
  if (shown.unit !== undefined && (typeof shown.unit !== 'string' || shown.unit.trim() === '')) {
    problems.push(`${where}: "unit" is the unit its values are shown in, as words: "°C", "V", "ms"`);
  }
  if (shown.field !== undefined && shown.fields !== undefined) {
    problems.push(`${where}: say "field" or "fields", not both`);
  }
  if (part === 'readout') {
    const one = shown.signal !== undefined || (shown.bus !== undefined && shown.motor !== undefined && shown.field !== undefined);
    if (!one) {
      problems.push(`${where}: "readout" shows one signal: "signal", or "bus", "motor" and "field"`);
    }
  }
  if (part === 'bars') {
    for (const name of ['min', 'max'] as const) {
      if (shown[name] !== undefined && !(typeof shown[name] === 'number' && Number.isFinite(shown[name]))) {
        problems.push(`${where}: "${name}" is a number`);
      }
    }
    if (typeof shown.min === 'number' && typeof shown.max === 'number' && shown.min >= shown.max) {
      problems.push(`${where}: "min" is less than "max"`);
    }
  }
}

/**
 * Says what is wrong in a tree of parts: a leaf that is not a part, a part
 * showing nothing or more than it can, a field that is not read off a servo.
 */
export function checkParts(parts: LayoutNode, problems: string[] = []): string[] {
  // Each leaf is named by its place among the parts, in reading order, as an agent counts them.
  partsOf(parts).forEach((leaf, index) => {
    const part = leaf.component.kind as Part;
    const where = `part ${index + 1}`;
    if (!PARTS.includes(part)) {
      problems.push(`${where}: "${part}" is not a part; the parts are ${PARTS.join(', ')}`);
      return;
    }
    checkOptions(part, leaf.component.options ?? {}, problems, where);
  });
  return problems;
}

/** Every part of a tree of parts, in reading order. */
export function partsOf(parts: LayoutNode): Leaf[] {
  return 'component' in parts ? [parts] : parts.children.flatMap(partsOf);
}

/** The bus a selector names, with `$key` read as the key of the component it is in. */
function busOf(selector: Selector, key: string | undefined): string | undefined {
  if (selector.bus === undefined) {
    return undefined;
  }
  if (selector.bus !== '$key') {
    return selector.bus;
  }
  return key === undefined ? undefined : key.replace(/^bus:/, '');
}

/**
 * The signals a selector names on this station: one by its id, or a bus's
 * readings in the order of their motors and then of the fields asked for.
 * A reading that is not there is not listed: a motor that has not answered.
 */
export function signalsOf(selector: Selector, key: string | undefined, catalogue: Signals): SignalInfo[] {
  if (selector.signal !== undefined) {
    const one = catalogue.get(selector.signal);
    return one ? [one] : [];
  }
  const bus = busOf(selector, key);
  if (bus === undefined) {
    return [];
  }
  const fields = selector.fields ?? (selector.field === undefined ? [...SERVO_FIELDS] : [selector.field]);
  const found = catalogue.find((signal) => signal.servo?.bus === bus && (selector.motor === undefined || signal.servo.motor === selector.motor) && fields.includes(signal.servo.field as ServoField));
  return found.sort(
    (a, b) => a.servo!.motor - b.servo!.motor || fields.indexOf(a.servo!.field as ServoField) - fields.indexOf(b.servo!.field as ServoField),
  );
}
