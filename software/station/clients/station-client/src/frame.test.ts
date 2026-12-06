import { describe, expect, it } from 'vitest';
import { decodeQueueData } from './decoders.js';
import { parseFrame, type Frame } from './frame.js';
import { inference, normvla, drivers } from './proto/proto.js';

/** A frame's index pointing at one entry of a queue this client has no decoder for: read fine, and not to be decoded. */
const UNDECODABLE = {
  queueId: '/7f3a/inference/other',
  queueType: drivers.QueueDataType.QDT_INFERENCE_FRAMES,
  payload: Uint8Array.from(normvla.Frame.encode(normvla.Frame.fromObject({ joints: [{ positionNorm: 0.5 }] })).finish()),
};

const indexPointingAt = (queueId: string, queueType: drivers.QueueDataType) =>
  inference.InferenceRx.encode(inference.InferenceRx.fromObject({ localStampNs: 1, entries: [{ queue: queueId, type: queueType, ptr: Uint8Array.of(1, 2, 3) }] })).finish();

describe('parseFrame', () => {
  it('gives an entry that could not be read an error without a stack, which holds nothing of the frames before', async () => {
    // Before this, the error was made in the closure that reads the entry, and its stack kept that closure, its scope,
    // and the frame the scope held: the one before, with its own error and the frame before that.
    const reader = { readEntry: async () => ({ id: 1n, data: UNDECODABLE.payload }) };
    let frame: Frame | null = null;
    for (let n = 0; n < 50; n += 1) {
      // oxlint-disable-next-line no-await-in-loop
      frame = await parseFrame(inference.InferenceRx.decode(indexPointingAt(UNDECODABLE.queueId, UNDECODABLE.queueType)), BigInt(n), reader, { previous: frame });
    }
    const error = frame!.entries[0]!.error!;
    expect(error).toMatchObject({ code: 'invalid-response', message: expect.stringContaining('has no decoder for data type') });
    expect(error.stack ?? '').not.toContain(' at ');
    expect(() => decodeQueueData(UNDECODABLE.queueId, UNDECODABLE.queueType, UNDECODABLE.payload)).toThrow(/no decoder/);
    // An error of the client's own is passed on as it is.
    const failing = { readEntry: async () => Promise.reject(new Error('the station answered 500')) };
    // oxlint-disable-next-line no-await-in-loop
    const wrapped = await parseFrame(inference.InferenceRx.decode(indexPointingAt(UNDECODABLE.queueId, UNDECODABLE.queueType)), 1n, failing);
    expect(wrapped.entries[0]!.error).toMatchObject({ code: 'invalid-response', message: 'queue /7f3a/inference/other: Error: the station answered 500' });
    expect(wrapped.entries[0]!.error!.stack ?? '').not.toContain(' at ');
    // What was in force before is in force after.
    expect(Error.stackTraceLimit).toBeGreaterThan(0);
    expect(new Error('made elsewhere').stack).toContain(' at ');
  });

  it('leaves what the frames before the newest held to be collected, while a queue keeps failing', async () => {
    const gc = (globalThis as { gc?: () => void }).gc;
    // Not a test at all without the collector: the configuration of the runner exposes it.
    expect(gc).toBeTypeOf('function');
    // The frames are made in a function of their own, and a moment passes, so that nothing of the stack they were made
    // on is left to hold them when the collector runs: only the newest frame is held, as the live feed holds it.
    const make = async (reader: { readEntry: () => Promise<unknown> }): Promise<{ held: WeakRef<Uint8Array>[]; newest: Frame }> => {
      let latest: Frame | null = null;
      const held: WeakRef<Uint8Array>[] = [];
      for (let n = 0; n < 200; n += 1) {
        // oxlint-disable-next-line no-await-in-loop
        latest = await parseFrame(inference.InferenceRx.decode(indexPointingAt(UNDECODABLE.queueId, UNDECODABLE.queueType)), BigInt(n), reader as never, { previous: latest });
        // Each frame's pointer bytes are its own: what is left of a frame is seen by them.
        held.push(new WeakRef(latest.entries[0]!.ptr));
      }
      return { held, newest: latest! };
    };
    for (const reader of [
      // Read fine and not to be decoded: the error is this module's.
      { readEntry: async () => ({ id: 1n, data: UNDECODABLE.payload }) },
      // Not read at all, and what went wrong is not the client's own error: it is wrapped.
      { readEntry: () => Promise.reject(new Error('the station answered 500')) },
    ]) {
      // oxlint-disable-next-line no-await-in-loop
      const { held, newest } = await make(reader as { readEntry: () => Promise<unknown> });
      expect(newest.entries[0]!.error).not.toBeNull();
      for (let n = 0; n < 3; n += 1) {
        // oxlint-disable-next-line no-await-in-loop
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
        gc!();
      }
      // The newest frame's pointer bytes are held; every earlier frame's have gone.
      expect(held.at(-1)!.deref()).toBe(newest.entries[0]!.ptr);
      expect(held.slice(0, -1).filter((ref) => ref.deref() !== undefined)).toEqual([]);
    }
  });
});
