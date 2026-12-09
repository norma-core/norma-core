import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  indexFrame,
  appendSyntheticFrame,
  START_NS,
  STEP_NS,
  SYSTEM_QUEUE,
} from '../test/fixtures.js';
import { MockStation } from '../test/mock-station.js';
import type { Frame } from './frame.js';
import { LiveFeed } from './live.js';
import { NormFsClient, NormFsError, type ReadEntry } from './normfs.js';
import { drivers, normfs } from './proto/proto.js';

/** A NormFS client wired to a station in process, remembering which queues it read. */
function pipe(station: MockStation) {
  const reads: string[] = [];
  const client = new NormFsClient((bytes) => {
    const request = normfs.ClientRequest.decode(bytes);
    if (request.read) {
      reads.push(request.read.queueId ?? '');
    }
    for (const response of station.handle(bytes)) {
      queueMicrotask(() => client.handle(response));
    }
    return true;
  });
  return { client, reads };
}

/** Runs a feed and collects everything it emits. */
function run(feed: LiveFeed) {
  const events = { frame: [] as Frame[], waiting: 0, errors: [] as NormFsError[] };
  feed.on('frame', (frame) => {
    events.frame.push(frame);
  });
  feed.on('waiting', () => {
    events.waiting += 1;
  });
  feed.on('error', (error) => {
    events.errors.push(error);
  });
  return events;
}

async function flush(): Promise<void> {
  // Every socket reply is one microtask hop; give a poll a few rounds to finish.
  for (let i = 0; i < 12; i += 1) {
    // oxlint-disable-next-line no-await-in-loop
    await Promise.resolve();
  }
}

async function advance(ms: number): Promise<void> {
  await flush();
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}

const systemPointer = { queueId: SYSTEM_QUEUE, queueType: drivers.QueueDataType.QDT_SYSTEM };
const FAST = { minPollGapMs: 0, retryDelayMs: 5 };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('LiveFeed', () => {
  it('publishes each new frame once and does not re-read a payload whose pointer did not change', async () => {
    const station = new MockStation();
    const { client, reads } = pipe(station);
    await client.open();
    const feed = new LiveFeed(client, FAST);
    const events = run(feed);

    feed.start();
    await advance(5);
    expect(events.frame).toEqual([]);

    const ptr = station.append(SYSTEM_QUEUE, new Uint8Array());
    station.append('inference-states', indexFrame([{ ...systemPointer, ptr }], START_NS));
    await advance(5);
    expect(events.frame.map((frame) => frame.id)).toEqual([0n]);

    station.append('inference-states', indexFrame([{ ...systemPointer, ptr }], START_NS + STEP_NS));
    await advance(20);
    // Polled many times, but only one new frame, and its payload came from the previous frame.
    expect(events.frame.map((frame) => frame.id)).toEqual([0n, 1n]);
    expect(reads.filter((queue) => queue === SYSTEM_QUEUE)).toHaveLength(1);
    // The same object, so consumers can cheaply tell that nothing changed for this queue.
    expect(events.frame[1]!.entries[0]).toBe(events.frame[0]!.entries[0]);
    expect(events.frame[1]!.localStampNs).toBe(START_NS + STEP_NS);
    expect(events.errors).toEqual([]);
    feed.stop();
  });

  it('leaves video and thermal payloads unread', async () => {
    const station = new MockStation();
    const { client, reads } = pipe(station);
    await client.open();
    const videoPtr = station.append('video/cam', new Uint8Array(64 * 1024));
    station.append(
      'inference-states',
      indexFrame(
        [
          { queueId: 'video/cam', queueType: drivers.QueueDataType.QDT_USB_VIDEO_FRAMES, ptr: videoPtr },
          { ...systemPointer, ptr: 0n },
        ],
        START_NS,
      ),
    );
    const feed = new LiveFeed(client, FAST);
    const events = run(feed);

    feed.start();
    await advance(5);
    feed.stop();

    expect(events.frame).toHaveLength(1);
    const video = events.frame[0]!.entries.find((entry) => entry.queueId === 'video/cam');
    expect(video).toMatchObject({ skipped: true, error: null, data: null });
    expect(reads).not.toContain('video/cam');
  });

  it('republishes the newest frame after a restart', async () => {
    const station = new MockStation();
    appendSyntheticFrame(station, 0);
    const { client } = pipe(station);
    await client.open();
    const feed = new LiveFeed(client, FAST);
    const events = run(feed);

    feed.start();
    await advance(5);
    feed.stop();
    feed.start();
    await advance(5);
    feed.stop();

    expect(events.frame.map((frame) => frame.id)).toEqual([0n, 0n]);
  });

  it('keeps polling a station that has recorded nothing yet, without calling it an error', async () => {
    const station = new MockStation();
    station.ensureQueue('inference-states');
    const { client } = pipe(station);
    await client.open();
    const feed = new LiveFeed(client, FAST);
    const events = run(feed);

    feed.start();
    await advance(12);
    expect(events.frame).toEqual([]);
    expect(events.errors).toEqual([]);
    expect(events.waiting).toBeGreaterThan(0);

    appendSyntheticFrame(station, 0);
    await advance(10);
    feed.stop();
    expect(events.frame.map((frame) => frame.id)).toEqual([0n]);
  });

  it('does not publish a frame that was still being read when it stopped', async () => {
    const station = new MockStation();
    appendSyntheticFrame(station, 0);
    const { client } = pipe(station);
    await client.open();
    // The index is read normally, but the payload read blocks until the test releases it.
    let release!: (entry: ReadEntry) => void;
    const reader = {
      readLast: (queue: string) => client.readLast(queue),
      readEntry: () =>
        new Promise<ReadEntry>((resolve) => {
          release = resolve;
        }),
    };
    const feed = new LiveFeed(reader, FAST);
    const events = run(feed);

    feed.start();
    await advance(5);
    feed.stop();
    release({ id: 0n, data: new Uint8Array() });
    await advance(5);

    expect(events.frame).toEqual([]);
  });

  it('stops by itself when the connection closes, so a replaced connection is never polled', async () => {
    let polls = 0;
    const reader = {
      readLast: () => {
        polls += 1;
        return Promise.reject(new NormFsError('closed'));
      },
      readEntry: () => Promise.reject(new Error('must not read')),
    };
    const feed = new LiveFeed(reader, FAST);
    const events = run(feed);

    feed.start();
    await advance(50);

    expect(polls).toBe(1);
    expect(events.errors).toEqual([]);
  });

  it('reports a poll that fails for another reason and then continues', async () => {
    let polls = 0;
    const reader = {
      readLast: () => {
        polls += 1;
        return Promise.reject(
          new NormFsError(polls === 1 ? 'server-error' : 'queue-not-found'),
        );
      },
      readEntry: () => Promise.reject(new Error('must not read')),
    };
    const feed = new LiveFeed(reader, FAST);
    const events = run(feed);

    feed.start();
    await advance(20);

    expect(events.errors.map((error) => error.code)).toEqual(['server-error']);
    expect(polls).toBeGreaterThan(1);
    feed.stop();
  });
});
