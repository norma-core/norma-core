import { describe, expect, it } from 'vitest';
import { bytesToId, idToBytes, idToUintN, longToBigint, sameBytes } from './ids.js';
import Long from 'long';

describe('entry ids', () => {
  it('sends ids as eight little-endian bytes, as the web viewer does', () => {
    expect(Array.from(idToBytes(0n))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(Array.from(idToBytes(1n))).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
    expect(Array.from(idToBytes(256n))).toEqual([0, 1, 0, 0, 0, 0, 0, 0]);
    expect(Array.from(idToBytes(0xffff_ffff_ffff_ffffn))).toEqual([255, 255, 255, 255, 255, 255, 255, 255]);
  });

  it('recognises the shortest form a station sends, with no bytes for zero', () => {
    expect(Array.from(idToUintN(0n))).toEqual([]);
    expect(Array.from(idToUintN(1n))).toEqual([1]);
    expect(Array.from(idToUintN(256n))).toEqual([0, 1]);
    for (const id of [0n, 1n, 255n, 256n, 2n ** 40n, 0xffff_ffff_ffff_ffffn]) {
      expect(bytesToId(idToUintN(id))).toBe(id);
    }
  });

  it('round-trips every width, including a missing id', () => {
    for (const id of [0n, 1n, 127n, 128n, 65_535n, 2n ** 40n, 0xffff_ffff_ffff_ffffn]) {
      expect(bytesToId(idToBytes(id))).toBe(id);
    }
    expect(bytesToId(undefined)).toBe(0n);
    expect(bytesToId(null)).toBe(0n);
    expect(bytesToId(new Uint8Array())).toBe(0n);
    expect(() => idToBytes(-1n)).toThrow(RangeError);
  });

  it('compares pointers by content, not by identity', () => {
    expect(sameBytes(idToBytes(300n), idToBytes(300n))).toBe(true);
    expect(sameBytes(idToBytes(300n), idToBytes(301n))).toBe(false);
    expect(sameBytes(new Uint8Array(), new Uint8Array())).toBe(true);
  });

  it('reads 64-bit protobuf fields as bigint and leaves absent ones null', () => {
    expect(longToBigint(Long.fromNumber(5, true))).toBe(5n);
    expect(longToBigint(2 ** 50)).toBe(2n ** 50n);
    // Values above 2^63 arrive as negative signed Longs.
    expect(longToBigint(Long.fromString('-1'))).toBe(0xffff_ffff_ffff_ffffn);
    expect(longToBigint(null)).toBeNull();
    expect(longToBigint(undefined)).toBeNull();
  });
});
