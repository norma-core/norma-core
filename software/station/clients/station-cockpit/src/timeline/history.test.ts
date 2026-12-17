import {
  History,
  INFERENCE_STATES_QUEUE,
  NormFsClient,
  drivers,
  idToBytes,
  normfs,
  startups,
} from '@normacore/station-client';
import { MockStation, appendSyntheticFrame, indexFrame, START_NS, STEP_NS } from '@normacore/station-client/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stampToMs } from '../session/catalogue.ts';
import { FAMILY_BITS, loadOverview, loadWindow } from './history.ts';

afterEach(() => {
  vi.useRealTimers();
});

/** A History reader connected to a station in process, counting the reads per queue. */
async function connect(station: MockStation) {
  const reads = new Map<string, number>();
  const client = new NormFsClient((bytes) => {
    const read = normfs.ClientRequest.decode(bytes).read;
    if (read?.queueId) {
      reads.set(read.queueId, (reads.get(read.queueId) ?? 0) + 1);
    }
    for (const response of station.handle(bytes)) {
      queueMicrotask(() => client.handle(response));
    }
    return true;
  });
  await client.open();
  return { history: new History(client), reads };
}

const ms = (frame: number): number | null => stampToMs(START_NS + BigInt(frame) * STEP_NS);

describe('loadOverview', () => {
  it('reduces the whole recording to a time axis, activity and station starts', async () => {
    const station = new MockStation();
    for (let n = 0; n < 200; n += 1) {
      appendSyntheticFrame(station, n);
    }
    for (const frame of [40n, 150n]) {
      station.append(
        'startups',
        Uint8Array.from(
          startups.StationStartup.encode({
            inferenceQueuePtr: idToBytes(frame),
            version: '0.1.0-beta.11',
            gitHash: 'abc1234',
          }).finish(),
        ),
      );
    }
    const { history } = await connect(station);

    const overview = await loadOverview(history, 50);

    expect(overview.first).toBe(0n);
    expect(overview.last).toBe(199n);
    expect(overview.axis.startMs).toBe(ms(0));
    expect(overview.axis.endMs).toBe(ms(199));
    // The axis is sampled twice as finely as the activity, for a smoother scrub.
    // 100 samples, plus the newest frame itself, which the sampling stops short of.
    expect(overview.axis.marks.length).toBe(101);
    expect(overview.activity).toHaveLength(50);
    // Every bucket saw the system queue change; nothing else was recording.
    expect([...overview.activity].every((value) => value > 0)).toBe(true);
    expect([...overview.families].every((bits) => bits === FAMILY_BITS.system)).toBe(true);
    expect(overview.startups.map((startup) => startup.frame)).toEqual([40n, 150n]);
  });

  it('counts connection events as system activity without reading their payloads', async () => {
    const station = new MockStation();
    const connections = { queueId: '/7f3a/normfs/connections', queueType: drivers.QueueDataType.QDT_NORMFS_CONNECTIONS };
    station.append(INFERENCE_STATES_QUEUE, indexFrame([{ ...connections, ptr: 0n }], START_NS));
    station.append(INFERENCE_STATES_QUEUE, indexFrame([{ ...connections, ptr: 1n }], START_NS + STEP_NS));
    const { history, reads } = await connect(station);

    const overview = await loadOverview(history, 1);

    expect([...overview.families]).toEqual([FAMILY_BITS.system]);
    expect(reads.has(connections.queueId)).toBe(false);
  });

  it('reports a recording with a single frame and one with none at all', async () => {
    const single = new MockStation();
    appendSyntheticFrame(single, 0);
    const one = await loadOverview((await connect(single)).history, 50);
    expect(one.activity.every((value) => value === 0)).toBe(true);
    expect(one.axis.marks).toHaveLength(1);

    const none = new MockStation();
    await expect(loadOverview((await connect(none)).history, 50)).rejects.toMatchObject({ code: 'entry-not-found' });
  });
});

describe('loadWindow', () => {
  const targets = new Map([
    ['cpu', { queueId: 'system', path: 'data.cpu[0].usage', queueType: drivers.QueueDataType.QDT_SYSTEM }],
    ['memory', { queueId: 'system', path: 'data.memory.usedBytes', queueType: drivers.QueueDataType.QDT_SYSTEM }],
  ]);
  const cpuUsage = (n: number): number => 50 + 40 * Math.sin(n / 7);
  const usedBytes = (n: number): number => 400_000_000 + 100_000_000 * Math.cos(n / 11);

  it('samples the window once and reads a shared queue once, however many lanes come from it', async () => {
    const station = new MockStation();
    for (let n = 0; n < 30; n += 1) {
      appendSyntheticFrame(station, n);
    }
    const { history, reads } = await connect(station);

    const data = await loadWindow(history, targets, 10n, 19n, 10);

    expect(data.first).toBe(10n);
    expect(data.last).toBe(19n);
    expect([...data.series.keys()].sort()).toEqual(['cpu', 'memory']);
    const cpu = data.series.get('cpu')!;
    const memory = data.series.get('memory')!;
    expect(cpu.values).toHaveLength(10);
    expect(cpu.values[0]).toBeCloseTo(cpuUsage(10), 4);
    // Values travel as 32-bit floats, so allow for that precision.
    expect(Math.abs(memory.values[9]! - usedBytes(19)) / usedBytes(19)).toBeLessThan(1e-6);
    expect(cpu.times[3]).toBe(ms(13));
    // The frame of each sample beside its moment: an agent narrowing on a change reads its frames again, which a moment only approximates.
    expect(data.frames).toEqual([10n, 11n, 12n, 13n, 14n, 15n, 16n, 17n, 18n, 19n]);
    // Ten samples, so ten payload reads in total for both lanes.
    expect(reads.get('system')).toBe(10);
  });

  it('leaves a gap where a pointer can no longer be read, and no series for a queue the index never names', async () => {
    const station = new MockStation();
    for (let n = 0; n < 10; n += 1) {
      appendSyntheticFrame(station, n);
    }
    station.trimStart('system', 4);
    const { history } = await connect(station);
    const withGhost = new Map([
      ...targets,
      ['ghost', { queueId: 'ghost', path: 'value', queueType: drivers.QueueDataType.QDT_SYSTEM }],
    ]);

    const data = await loadWindow(history, withGhost, 0n, 9n, 10);

    expect(data.series.has('ghost')).toBe(false);
    const cpu = data.series.get('cpu')!;
    expect([...cpu.values.slice(0, 4)].every(Number.isNaN)).toBe(true);
    expect([...cpu.values.slice(4)].every((value) => Number.isFinite(value))).toBe(true);
  });

  it('asks for nothing when the range is empty or no lane is pinned', async () => {
    const station = new MockStation();
    appendSyntheticFrame(station, 0);
    const { history, reads } = await connect(station);

    const backwards = await loadWindow(history, targets, 5n, 1n, 10);
    expect(backwards).toEqual({ first: 5n, last: 1n, frames: [], series: new Map() });
    const unpinned = await loadWindow(history, new Map(), 0n, 1n, 10);
    expect(unpinned.series.size).toBe(0);
    expect(reads.has('inference-states')).toBe(false);
  });
});
