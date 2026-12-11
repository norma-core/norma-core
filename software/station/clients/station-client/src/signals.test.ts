import { describe, expect, it } from 'vitest';
import { sysinfoSample } from '../test/fixtures.js';
import { decodeQueueData } from './decoders.js';
import { drivers } from './proto/proto.js';
import { extractSignals, pickSignal } from './signals.js';

function sample() {
  return decodeQueueData('system', drivers.QueueDataType.QDT_SYSTEM, sysinfoSample(73.5, 450_000_000));
}

describe('signal extraction', () => {
  it('lists numeric leaves by path and leaves out text, bytes and timestamps', () => {
    const signals = extractSignals(sample());
    const byPath = Object.fromEntries(signals.map((signal) => [signal.path, signal.value]));

    expect(byPath['data.cpu[0].usage']).toBeCloseTo(73.5, 4);
    expect(byPath['data.cpu[1].usage']).toBeCloseTo(36.75, 4);
    expect(byPath['data.memory.usedBytes']).toBe(450_000_000);
    expect(byPath['data.memory.totalBytes']).toBe(1 << 30);

    expect(Object.keys(byPath).some((path) => path.includes('hostname'))).toBe(false);
    expect(Object.keys(byPath).some((path) => /stampns$/i.test(path))).toBe(false);
    expect(Object.keys(byPath).some((path) => /appstartid/i.test(path))).toBe(false);
  });

  it('turns booleans into states and skips listings and oversized arrays', () => {
    const signals = extractSignals(
      {
        ok: true,
        failed: false,
        processes: [{ cpu: 1 }],
        table: Array.from({ length: 70 }, (_, i) => ({ v: i })),
        blob: new Uint8Array([1, 2]),
        name: '42',
      },
      { maxArrayLength: 64 },
    );
    expect(signals).toEqual([
      { path: 'ok', value: 1 },
      { path: 'failed', value: 0 },
    ]);
  });

  it('stops at the signal budget', () => {
    const signals = extractSignals({ a: 1, b: 2, c: 3 }, { maxSignals: 2 });
    expect(signals).toHaveLength(2);
  });

  it('picks a listed path again and reports an absent one', () => {
    const payload = sample();
    expect(pickSignal(payload, 'data.cpu[1].usage')).toBeCloseTo(36.75, 4);
    expect(pickSignal(payload, 'data.cpu[9].usage')).toBeNull();
    expect(pickSignal(payload, 'data.memory.missing')).toBeNull();
    expect(pickSignal(payload, 'data.cpu.usage')).toBeNull();
    for (const { path, value } of extractSignals(payload)) {
      expect(pickSignal(payload, path)).toBe(value);
    }
  });

  it('refuses to decode a payload with the wrong queue type', () => {
    expect(() =>
      decodeQueueData('system', drivers.QueueDataType.QDT_INA226_RX, sysinfoSample(1, 2)),
    ).toThrow();
  });
});
