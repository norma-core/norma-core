import { describe, expect, it } from 'vitest';
import { Writable } from 'node:stream';
import { frames, writeFrame } from '../electron/mesh';

async function* parts(...chunks: Buffer[]) {
  yield* chunks;
}

async function unpack(...chunks: Buffer[]) {
  const received = [];
  for await (const packet of frames(parts(...chunks))) received.push(Array.from(packet));
  return received;
}

describe('Mesh NormFS framing', () => {
  it('flushes each length and payload together without waiting for another request', () => {
    const writes: Buffer[] = [];
    const socket = new Writable({
      write(chunk, _, done) {
        writes.push(chunk);
        done();
      },
      writev(chunks, done) {
        writes.push(Buffer.concat(chunks.map(({ chunk }) => chunk)));
        done();
      },
    });
    writeFrame(socket, Uint8Array.of(7, 8, 9));
    expect(writes).toEqual([Buffer.of(3, 0, 0, 0, 0, 0, 0, 0, 7, 8, 9)]);
  });

  it('handles a split header, a split payload and several messages in one read', async () => {
    const data = Buffer.from([3, 0, 0, 0, 0, 0, 0, 0, 7, 8, 9, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 4]);
    expect(await unpack(data.subarray(0, 4), data.subarray(4, 9), data.subarray(9))).toEqual([[7, 8, 9], [], [4]]);
  });

  it('rejects large and incomplete frames before forwarding', async () => {
    await expect(unpack(Buffer.alloc(8, 255))).rejects.toThrow('too large');
    await expect(unpack(Buffer.of(1, 0))).rejects.toThrow('Truncated');
    await expect(unpack(Buffer.of(2, 0, 0, 0, 0, 0, 0, 0, 1))).rejects.toThrow('Truncated');
  });
});
