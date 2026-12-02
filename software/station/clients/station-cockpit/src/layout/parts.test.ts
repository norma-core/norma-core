import { describe, expect, it } from 'vitest';
import { checkParts, namedAs, parseParts, partsOf, selectorOf, signalsOf, type Selector } from './parts.ts';
import { column, component } from './tree.ts';
import type { SignalInfo } from '../session/catalogue.ts';

/** A servo's reading as the catalogue holds it. */
function servo(bus: string, motor: number, field: string, last = 1): SignalInfo {
  return {
    id: `q#buses[${bus}].motors[${motor}].${field}`,
    queueId: 'q',
    path: `buses[${bus}].motors[${motor}].${field}`,
    queueType: 7,
    last,
    min: 0,
    max: 2,
    updatedAt: null,
    samples: 3,
    activity: 0.1,
    label: `ttyACM0 · ${motor} · ${field}`,
    servo: { bus, motor, field },
  };
}

/** A catalogue of servo readings: found by a test as the real one finds them, in the order of their ids. */
function catalogueOf(signals: SignalInfo[]): { get(id: string): SignalInfo | undefined; find(test: (signal: SignalInfo) => boolean): SignalInfo[] } {
  const sorted = () => [...signals].sort((a, b) => (a.id < b.id ? -1 : 1));
  return {
    get: (id) => signals.find((signal) => signal.id === id),
    find: (test) => sorted().filter(test),
  };
}

const readings = [servo('A|0', 10, 'current'), servo('A|0', 2, 'temperature'), servo('A|0', 10, 'temperature'), servo('B|1', 1, 'temperature'), servo('A|0', 2, 'current')];

describe('the parts a component is made of', () => {
  it('are read as a tree whose leaves are parts, with what each shows in their options', () => {
    const problems: string[] = [];
    const parts = parseParts(
      {
        column: [
          { readout: { bus: '$key', motor: 2, field: 'temperature' }, weight: 2 },
          { row: [{ bars: { bus: '$key', fields: ['current', 'voltage'], min: 0, max: 80 } }, { table: { signal: 'system#data.cpu[0].usage' }, min: 120 }] },
        ],
      },
      problems,
    )!;
    expect(problems).toEqual([]);
    expect(checkParts(parts)).toEqual([]);
    expect(partsOf(parts).map((leaf) => [leaf.component.kind, leaf.component.options, leaf.weight ?? null, leaf.min ?? null])).toEqual([
      ['readout', { bus: '$key', motor: 2, field: 'temperature' }, 2, null],
      ['bars', { bus: '$key', fields: ['current', 'voltage'], min: 0, max: 80 }, null, null],
      ['table', { signal: 'system#data.cpu[0].usage' }, null, 120],
    ]);
    // It is laid out as any tree is: the leaves divide the room by weight.
    expect(partsOf(parts).map((leaf) => leaf.component.kind)).toEqual(['readout', 'bars', 'table']);
  });

  it('say what is not a part, and what a part cannot show', () => {
    const problems: string[] = [];
    const parts = parseParts(
      { column: [{ gauge: { bus: '$key' } }, { bars: { bus: '$key' }, table: {} }, { readout: { bus: '$key', fields: ['current'] } }, { bars: { bus: '$key', field: 'warmth', colour: 1 } }, { table: {} }, { bars: { signal: 'x', bus: 'y' }, extra: true }] },
      problems,
    )!;
    expect(problems).toEqual([
      'a part is { "<part>": { ... } } or a split ({ "row": [...] } or { "column": [...] }); {"gauge":{"bus":"$key"}} is neither',
      'a part is one of readout, bars, table; not "bars" and "table" in one',
      'a part has its name, a weight and a min; not "extra"',
    ]);
    expect(checkParts(parts)).toEqual([
      // Counted as read, the first leaf with both names being a "bars".
      'part 2: "readout" shows one signal: "signal", or "bus", "motor" and "field"',
      'part 3: "bars" takes signal, bus, motor, field, fields, label, unit, min, max; not "colour"',
      'part 3: "field" is one of position, place, goal, speed, current, voltage, temperature; not "warmth"',
      'part 4: "table" shows a signal ("signal") or the servos of a bus ("bus")',
    ]);
    // A leaf that is no part at all is said to be none, once read.
    expect(checkParts(column([component('sparkline', undefined, {}, { bus: '$key' })]))).toEqual(['part 1: "sparkline" is not a part; the parts are readout, bars, table']);
    expect(parseParts({ readout: 'nothing' }, problems)).toBeNull();
    expect(problems.at(-1)).toBe('"readout" takes an object saying which signals it shows');
  });

  it('show the servos of the bus the component was placed for, in the order of their motors, whatever order they are found in', () => {
    const catalogue = catalogueOf(readings);
    const of: Selector = { bus: '$key', field: 'temperature' };
    // `$key` is the component's key; the bus is named without the bench's prefix.
    expect(signalsOf(of, 'bus:A|0', catalogue).map((signal) => signal.path)).toEqual(['buses[A|0].motors[2].temperature', 'buses[A|0].motors[10].temperature']);
    expect(signalsOf({ bus: 'B|1', field: 'temperature' }, undefined, catalogue).map((signal) => signal.path)).toEqual(['buses[B|1].motors[1].temperature']);
    // With no field named, every reading of the bus, a motor at a time.
    expect(signalsOf({ bus: '$key' }, 'bus:A|0', catalogue).map((signal) => signal.path)).toEqual([
      'buses[A|0].motors[2].current',
      'buses[A|0].motors[2].temperature',
      'buses[A|0].motors[10].current',
      'buses[A|0].motors[10].temperature',
    ]);
    // Every field asked for, in the order asked for, a motor at a time; and one motor alone.
    expect(signalsOf({ bus: '$key', fields: ['current', 'temperature'] }, 'bus:A|0', catalogue).map((signal) => signal.servo!.field)).toEqual(['current', 'temperature', 'current', 'temperature']);
    expect(signalsOf({ bus: '$key', fields: ['current', 'temperature'] }, 'bus:A|0', catalogue).map((signal) => signal.servo!.motor)).toEqual([2, 2, 10, 10]);
    expect(signalsOf({ bus: '$key', motor: 10, fields: ['temperature', 'current'] }, 'bus:A|0', catalogue).map((signal) => signal.path)).toEqual([
      'buses[A|0].motors[10].temperature',
      'buses[A|0].motors[10].current',
    ]);
    // With no component key there is no bus to find, and a bus nothing reports has nothing.
    expect(signalsOf(of, undefined, catalogue)).toEqual([]);
    expect(signalsOf({ bus: 'nowhere|x', field: 'current' }, undefined, catalogue)).toEqual([]);
    // A signal by its id, and nothing for one the station does not have.
    expect(signalsOf({ signal: 'q#buses[A|0].motors[2].current' }, undefined, catalogue).map((signal) => signal.path)).toEqual(['buses[A|0].motors[2].current']);
    expect(signalsOf({ signal: 'nope' }, undefined, catalogue)).toEqual([]);
    expect(selectorOf(partsOf(parseParts({ bars: { bus: ' $key ', motor: 3, fields: ['current', 'bogus', 'voltage'] } })!)![0])).toEqual({ bus: '$key', motor: 3, fields: ['current', 'voltage'] });
  });

  it('name their signals as a part says, and give them its unit', () => {
    const leaf = (part: Record<string, unknown>) => partsOf(parseParts(part)!)[0]!;
    const shown = (label: string): { label: string; unit?: string; servo: { bus: string; motor: number; field: string } } => ({ label, servo: { bus: 'A|0', motor: 2, field: 'temperature' } });
    expect(namedAs(leaf({ readout: { signal: 'x', label: ' Gripper temperature ', unit: '°C' } }), [shown('q#raw.path')])).toEqual([
      { label: 'Gripper temperature', servo: { bus: 'A|0', motor: 2, field: 'temperature' }, named: true, unit: '°C' },
    ]);
    // A list names rows in the order they are shown; a row beyond it keeps its own name, and takes the unit all the same.
    const rows = namedAs(leaf({ table: { bus: '$key', label: ['Shoulder', 'Elbow'], unit: 'V' } }), [shown('a'), shown('b'), shown('c')]);
    expect(rows.map((row) => [row.label, 'named' in row, row.unit])).toEqual([
      ['Shoulder', true, 'V'],
      ['Elbow', true, 'V'],
      ['c', false, 'V'],
    ]);
    // A part that names nothing hands its signals on as they were.
    const plain = [shown('a')];
    expect(namedAs(leaf({ bars: { bus: '$key' } }), plain)).toBe(plain);
  });

  it('say what is wrong with a label or a unit', () => {
    expect(checkParts(parseParts({ readout: { signal: 'x', label: 'Grip', unit: '°C' } })!)).toEqual([]);
    expect(checkParts(parseParts({ table: { bus: '$key', label: ['A', 'B'] } })!)).toEqual([]);
    expect(checkParts(parseParts({ readout: { signal: 'x', label: ['A', 'B'] } })!)).toEqual(['part 1: "readout" shows one signal, so its "label" is one name']);
    expect(checkParts(parseParts({ bars: { bus: '$key', label: ['A', ''] } })!)).toEqual([
      'part 1: "label" is what its signal is called on the screen, or a list of names, one to a row in the order the rows are shown',
    ]);
    expect(checkParts(parseParts({ bars: { bus: '$key', unit: 3 } })!)).toEqual(['part 1: "unit" is the unit its values are shown in, as words: "°C", "V", "ms"']);
  });
});
