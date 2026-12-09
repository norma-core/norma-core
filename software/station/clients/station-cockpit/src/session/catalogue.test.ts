import { History, NormFsClient, inference, type Frame } from '@normacore/station-client';
import { describe, expect, it } from 'vitest';
import { MockStation, appendSyntheticFrame, START_NS, STEP_NS } from '@normacore/station-client/testing';
import { SignalCatalogue, stampToMs } from './catalogue.ts';
import { SeriesBuffer } from './live-buffer.ts';

/** The first `count` synthetic frames of a station, read back as the live feed delivers them. */
async function readFrames(count: number): Promise<Frame[]> {
  const station = new MockStation();
  for (let n = 0; n < count; n += 1) {
    appendSyntheticFrame(station, n);
  }
  const client = new NormFsClient((bytes) => {
    for (const response of station.handle(bytes)) {
      queueMicrotask(() => client.handle(response));
    }
    return true;
  });
  await client.open();
  const history = new History(client);
  return history.readFrames(Array.from({ length: count }, (_, n) => BigInt(n)));
}

const cpuUsage = (n: number): number => 50 + 40 * Math.sin(n / 7);

describe('SignalCatalogue', () => {
  it('discovers numeric signals as they first appear and ranks the moving ones first', async () => {
    const frames = await readFrames(40);
    const catalogue = new SignalCatalogue();

    expect(catalogue.ingest(frames[0]!)).toBe(4);
    // Nothing has moved yet, so the order is by name. The run identifier is not a signal.
    expect(catalogue.list().map((signal) => signal.path)).toEqual([
      'data.cpu[0].usage',
      'data.cpu[1].usage',
      'data.memory.totalBytes',
      'data.memory.usedBytes',
    ]);

    catalogue.ingest(frames[1]!);
    catalogue.ingest(frames[39]!);

    const cpu = catalogue.get('system#data.cpu[0].usage')!;
    const seen = [0, 1, 39].map(cpuUsage);
    expect(cpu.samples).toBe(3);
    expect(cpu.min).toBeCloseTo(Math.min(...seen), 5);
    expect(cpu.max).toBeCloseTo(Math.max(...seen), 5);
    expect(cpu.last).toBeCloseTo(cpuUsage(39), 5);
    expect(cpu.activity).toBeGreaterThan(0);
    expect(cpu.updatedAt).toBe(stampToMs(START_NS + 39n * STEP_NS));
    expect(cpu.queueType).toBe(0);

    // A constant never moves, so it sinks to the end.
    const total = catalogue.get('system#data.memory.totalBytes')!;
    expect(total.activity).toBe(0);
    expect(catalogue.list().at(-1)!.path).toBe('data.memory.totalBytes');
    expect(catalogue.version).toBe(3);

    expect(catalogue.target('system#data.cpu[0].usage')).toEqual({
      queueId: 'system',
      path: 'data.cpu[0].usage',
      queueType: 0,
    });
    expect(catalogue.target('missing')).toBeNull();
  });

  it('ignores payloads that were skipped or never read', () => {
    const catalogue = new SignalCatalogue();
    const changed = catalogue.ingest({
      id: 0n,
      localStampNs: 1n,
      monotonicStampNs: null,
      appStartId: 1n,
      index: inference.InferenceRx.create({}),
      entries: [
        { queueId: 'video', queueType: 21, ptr: new Uint8Array([1]), data: null, skipped: true, error: null },
        { queueId: 'x', queueType: 0, ptr: new Uint8Array([1]), data: null, skipped: false, error: null },
      ],
    });
    expect(changed).toBe(0);
    expect(catalogue.list()).toEqual([]);
  });

  it('stops discovering at its budget, so a listing cannot grow without bound', () => {
    const catalogue = new SignalCatalogue(2);
    catalogue.ingest({
      id: 0n,
      localStampNs: 1n,
      monotonicStampNs: null,
      appStartId: 1n,
      index: inference.InferenceRx.create({}),
      entries: [
        {
          queueId: 'q',
          queueType: 0,
          ptr: new Uint8Array([1]),
          data: { a: 1, b: 2, c: 3, d: 4 },
          skipped: false,
          error: null,
        },
      ],
    });
    expect(catalogue.size).toBe(2);
    expect(catalogue.get('q#c')).toBeUndefined();
  });
});

describe('SeriesBuffer', () => {
  it('keeps the newest samples and reads them back in time order', () => {
    const buffer = new SeriesBuffer(3);
    buffer.push(10, 1);
    buffer.push(20, 2);
    buffer.push(30, 3);
    buffer.push(40, 4);

    expect(buffer.size).toBe(3);
    expect(Array.from(buffer.slice(0).times)).toEqual([20, 30, 40]);
    expect(Array.from(buffer.slice(0).values)).toEqual([2, 3, 4]);
    expect(Array.from(buffer.slice(30).values)).toEqual([3, 4]);
    expect(buffer.slice(100).size).toBe(0);
    expect(buffer.latest).toEqual({ timeMs: 40, value: 4 });

    buffer.clear();
    expect(buffer.latest).toBeNull();
  });

  it('answers the value at a time, but only within a tolerance', () => {
    const buffer = new SeriesBuffer(8);
    for (let i = 0; i < 8; i += 1) {
      buffer.push(i * 10, i * 10);
    }
    // The sample at or just before the time asked for.
    expect(buffer.valueAt(25, 10)).toBe(20);
    expect(buffer.valueAt(25, 4)).toBeNull();
    expect(buffer.valueAt(5, 10)).toBe(0);
    expect(buffer.valueAt(5, 2)).toBeNull();
    // Before the first sample there is nothing.
    expect(buffer.valueAt(1000, 5)).toBeNull();
    expect(buffer.valueAt(1000, 1000)).toBe(70);
  });
});
