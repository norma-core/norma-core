import { describe, expect, it } from 'vitest';
import { said } from './components.ts';

describe('a value as a part says it', () => {
  it('puts its unit after a space, and straight after a prefix that scales it', () => {
    expect(said({ value: 44.1, unit: '°C' })).toBe('44.1 °C');
    expect(said({ value: 906_000_000, unit: 'B' })).toBe('906MB');
    expect(said({ value: 13_400_000_000, unit: 'B' })).toBe('13.4GB');
    expect(said({ value: -3, unit: 'mA' })).toBe('-3 mA');
  });

  it('says a value alone where it has no unit, and nothing with a unit where there is no value', () => {
    expect(said({ value: 2 })).toBe('2');
    expect(said({ value: null, unit: '°C' })).toBe('—');
  });
});
