import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { History, NormFsClient, type Frame } from '@normacore/station-client';
import { MockStation, appendSyntheticFrame } from '@normacore/station-client/testing';
import { StationSession } from './station.svelte.ts';

/** One frame from a real station: five servo buses on one device. */
const recorded = JSON.parse(readFileSync(new URL('../bench/fixtures/five-buses.json', import.meta.url), 'utf8')) as {
  frameId: string;
  entries: Array<{ queue: string; type: string; skipped: boolean; error: string | null; data: unknown }>;
};

type Entry = { queueId: string; queueType: string; skipped: boolean; error: string | null; data: unknown };

/** A queue of six joints, as a model's inference writes one. */
const INFERRED: Entry = {
  queueId: '/dev/inference/normvla',
  queueType: 'QDT_NORMVLA_RX',
  skipped: false,
  error: null,
  data: { joints: Array.from({ length: 6 }, () => ({ positionNorm: 0.5, position: 2048, rangeMin: 0, rangeMax: 4095 })) },
};

/** A session that has had the recorded frame, as from its station, with `extra` among its entries. */
function sessionWithFrame(extra: Entry[] = []): StationSession {
  const session = new StationSession();
  const frame = {
    id: BigInt(recorded.frameId),
    localStampNs: 1795977431749430149n,
    entries: [...structuredClone(recorded.entries).map((entry) => ({ queueId: entry.queue, queueType: entry.type, skipped: entry.skipped, error: entry.error, data: entry.data })), ...extra],
  };
  // The frame arrives as the station's client hands it on.
  (session as unknown as { onFrame(frame: unknown): void }).onFrame(frame);
  return session;
}

describe('what a session says of a frame\'s queues', () => {
  it('names the queue it has no decoder for, and says nothing of a failure where none failed', () => {
    // The recorded frame carries the raw serial traffic, which nothing here decodes.
    const { frame } = sessionWithFrame();
    expect(frame!.undecodable).toBe('queue st3215/rx (QDT_ST3215_SERIAL_RX) is of a kind this console cannot decode: what it carries is not shown');
    expect(frame!.failed).toBeNull();
  });

  it('names a queue that could not be read, apart from one it cannot decode', () => {
    const session = new StationSession();
    const entry = (queueId: string, queueType: number, error: string | null) => ({ queueId, queueType, skipped: false, error, data: null });
    (session as unknown as { onFrame(frame: unknown): void }).onFrame({
      id: 1n,
      localStampNs: 1795977431749430149n,
      entries: [entry('/dev-a/usbvideo/EA0000001', 21, 'a frame of 3 bytes'), entry('/dev-a/desk-fan/rx', 99, 'queue /dev-a/desk-fan/rx has no decoder for data type 99')],
    });
    expect(session.frame!.failed).toBe('queue usbvideo/EA0000001 (QDT_USB_VIDEO_FRAMES) could not be read in the latest frame');
    expect(session.frame!.undecodable).toBe('queue desk-fan/rx (type 99) is of a kind this console cannot decode: what it carries is not shown');
  });
});

describe('the robots a session draws', () => {
  it('follow a change to the bench at once, not with the station next frame', () => {
    const session = sessionWithFrame();
    const drawn = [...session.robots.keys()];
    expect(drawn.length).toBeGreaterThan(0);
    const hidden = drawn[0]!;
    const unsaid = session.bench.config;
    session.bench.apply([{ op: 'set', key: hidden, change: { hidden: true } }]);
    // Still drawn until the session is told: the bench is otherwise followed frame by frame.
    expect(session.robots.has(hidden)).toBe(true);
    const version = session.benchVersion;
    session.benchEdited();
    expect(session.robots.has(hidden)).toBe(false);
    expect(session.benchVersion).toBe(version + 1);
    // And back, where the bench is put as it was before that was said.
    session.bench.put(unsaid);
    session.benchEdited();
    expect(session.robots.has(hidden)).toBe(true);
  });

  it('leave out a queue of joints beside servo buses that are read: it is what a model infers, not an arm', () => {
    const session = sessionWithFrame([INFERRED]);
    expect(session.robots.has(INFERRED.queueId)).toBe(false);
    // The arms on the buses are drawn all the same.
    expect([...session.robots.keys()]).toEqual([...sessionWithFrame().robots.keys()]);
    // A frame that happens to carry no reading does not bring it back.
    (session as unknown as { onFrame(frame: unknown): void }).onFrame({ id: 2n, localStampNs: 1795977431799430149n, entries: [INFERRED] });
    expect(session.robots.has(INFERRED.queueId)).toBe(false);
  });

  it('draw a queue of joints where no servo is read off a bus, as the sample station reports its arm', () => {
    // The sample station's bus gives each motor's calibrated range, and no registers.
    const ranges: Entry = {
      queueId: '/dev/st3215/inference',
      queueType: 'QDT_ST3215_INFERENCE',
      skipped: false,
      error: null,
      data: { buses: [{ bus: { portName: '/dev/ttyACM0', serialNumber: 'MOCK0001' }, motors: Array.from({ length: 6 }, (_, index) => ({ id: index + 1, rangeMin: 0, rangeMax: 4095 })) }] },
    };
    const session = new StationSession();
    (session as unknown as { onFrame(frame: unknown): void }).onFrame({ id: 1n, localStampNs: 1795977431749430149n, entries: [ranges, INFERRED] });
    expect(session.bench.facts.servoDevices).toHaveLength(1);
    expect(session.robots.has(INFERRED.queueId)).toBe(true);
    expect(session.robots.get(INFERRED.queueId)!.joints).toHaveLength(6);
  });
});

/** The first `count` synthetic frames of a mock station, read back as the live feed delivers them: four signals of the station's own, two of which move. */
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
  return new History(client).readFrames(Array.from({ length: count }, (_, n) => BigInt(n)));
}

describe('the lanes of a session', () => {
  const CPU = 'system#data.cpu[0].usage';
  const MEMORY = 'system#data.memory.usedBytes';
  /** A session given frames as from its station, with what it tells of its lanes. */
  const sessionOf = (frames: Frame[]) => {
    const session = new StationSession();
    const told: [string[], string][] = [];
    session.onLanes = (ids, how) => told.push([ids, how]);
    const feed = (from: number, to: number): void => {
      for (const frame of frames.slice(from, to)) {
        (session as unknown as { onFrame(frame: Frame): void }).onFrame(frame);
      }
    };
    return { session, told, feed };
  };

  it('are the console\'s own choice from the start: it pins the signals that moved the most once it has seen enough frames', async () => {
    const { session, told, feed } = sessionOf(await readFrames(40));
    expect(session.lanesAutomatic).toBe(true);
    feed(0, 29);
    expect(session.pinned).toEqual([]);
    feed(29, 40);
    expect(session.pinned).toHaveLength(4);
    // The one that never moves goes last.
    expect(session.pinned).toContain(CPU);
    expect(session.pinned.at(-1)).toBe('system#data.memory.totalBytes');
    expect(session.lanesAutomatic).toBe(true);
    expect(told).toEqual([[[...session.pinned], 'chosen']]);
  });

  it('are as said once a lane is pinned or unpinned, and the console chooses no more: not even where none is left before it has seen enough', async () => {
    const { session, feed } = sessionOf(await readFrames(40));
    feed(0, 5);
    expect(session.pin(CPU)).toBe(true);
    expect(session.lanesAutomatic).toBe(false);
    session.unpin(CPU);
    feed(5, 40);
    expect(session.pinned).toEqual([]);
    expect(session.lanesAutomatic).toBe(false);
    // An unpin of what is no lane says nothing about the lanes.
    const { session: untouched } = sessionOf([]);
    untouched.unpin(CPU);
    expect(untouched.lanesAutomatic).toBe(true);
  });

  it('go back to the console\'s choice where they are left to it: it chooses anew at once where it has seen enough', async () => {
    const { session, told, feed } = sessionOf(await readFrames(40));
    feed(0, 40);
    const chosen = [...session.pinned];
    session.unpin(chosen[0]!);
    session.unpin(chosen[1]!);
    expect(session.lanesAutomatic).toBe(false);
    told.length = 0;
    expect(session.lanesToConsole()).toBe(true);
    expect(session.lanesAutomatic).toBe(true);
    expect(session.pinned).toHaveLength(4);
    expect(told).toEqual([[[...session.pinned], 'automatic']]);
    // Lanes that are the console's choice already are left as they are.
    expect(session.lanesToConsole()).toBe(false);
    expect(told).toHaveLength(1);
  });

  it('are chosen once the console has seen enough, where they were left to it before it had', async () => {
    const { session, told, feed } = sessionOf(await readFrames(40));
    feed(0, 5);
    session.pin(CPU);
    expect(session.lanesToConsole()).toBe(true);
    // What was said goes at once; the console has not seen enough to choose yet.
    expect(session.pinned).toEqual([]);
    expect(told.at(-1)).toEqual([[], 'automatic']);
    feed(5, 40);
    expect(session.pinned).toHaveLength(4);
    expect(session.lanesAutomatic).toBe(true);
    expect(told.at(-1)).toEqual([[...session.pinned], 'chosen']);
  });

  it('are said whole, in their order, as they were said before: a signal the station has not shown is left out', async () => {
    const { session, told, feed } = sessionOf(await readFrames(40));
    feed(0, 40);
    told.length = 0;
    expect(session.setLanes([MEMORY, 'system#nothing', CPU, MEMORY])).toBe(true);
    expect(session.pinned).toEqual([MEMORY, CPU]);
    expect(session.lanesAutomatic).toBe(false);
    expect(told).toEqual([[[MEMORY, CPU], 'said']]);
    // The same again is no change; the same lanes, but the console's choice, are.
    expect(session.setLanes([MEMORY, CPU])).toBe(false);
    session.lanesToConsole();
    const chosen = [...session.pinned];
    expect(session.setLanes(chosen)).toBe(true);
    expect(session.pinned).toEqual(chosen);
    expect(session.lanesAutomatic).toBe(false);
  });
});
