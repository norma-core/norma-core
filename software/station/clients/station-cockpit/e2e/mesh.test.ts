import { describe, expect, it } from 'vitest';
import { frames } from '../electron/mesh';

async function* parts(...chunks: Buffer[]) {
  yield* chunks;
}

async function unpack(...chunks: Buffer[]) {
  const received = [];
  for await (const packet of frames(parts(...chunks))) received.push(Array.from(packet));
  return received;
}

describe('Mesh NormFS framing', () => {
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
