import Long from 'long';

const UINT64_MAX = 0xffff_ffff_ffff_ffffn;

/**
 * Queue entry ids are unsigned 64-bit integers. A station sends them as the
 * shortest little-endian byte string ("UintN"), so zero has no bytes at all.
 * Requests carry eight little-endian bytes, as the web viewer sends them.
 */
export function idToBytes(id: bigint | number): Uint8Array {
  const value = typeof id === 'bigint' ? id : BigInt(Math.trunc(id));
  if (value < 0n || value > UINT64_MAX) {
    throw new RangeError(`entry id out of range: ${id}`);
  }
  return Uint8Array.from(Long.fromBigInt(value, true).toBytesLE());
}

/** The form a station sends: no leading zero bytes. */
export function idToUintN(id: bigint | number): Uint8Array {
  let value = typeof id === 'bigint' ? id : BigInt(Math.trunc(id));
  const bytes: number[] = [];
  while (value > 0n) {
    bytes.push(Number(value & 0xffn));
    value >>= 8n;
  }
  return Uint8Array.from(bytes);
}

export function bytesToId(
  bytes: Uint8Array | readonly number[] | string | null | undefined,
): bigint {
  if (bytes == null || bytes.length === 0) {
    return 0n;
  }
  let value = 0n;
  for (let i = bytes.length - 1; i >= 0; i -= 1) {
    const byte = typeof bytes === 'string' ? bytes.charCodeAt(i) : bytes[i];
    value = (value << 8n) | BigInt(byte);
  }
  return value;
}

/** A 64-bit protobuf field (number or Long) as a bigint; null when the field is absent. */
export function longToBigint(value: number | Long | string | null | undefined): bigint | null {
  if (value === null || value === undefined) {
    return null;
  }
  return BigInt(Long.fromValue(value, true).toString());
}

export function idToNumber(id: bigint): number {
  if (id > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`entry id exceeds the safe integer range: ${id}`);
  }
  return Number(id);
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}
