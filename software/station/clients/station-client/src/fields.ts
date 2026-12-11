import { Reader, Writer } from 'protobufjs/minimal';

/**
 * What is left out of a message before it is decoded, by field number: the
 * field itself (`null`), or, for a field that holds a message, what is left
 * out of that message.
 */
export type LeftOut = ReadonlyMap<number, LeftOut | null>;

/**
 * A message's bytes without some of its fields. The rest is copied through as
 * it is, field by field, so what is not decoded is not allocated either: a
 * decoder given the result sees every other field exactly as it would have.
 *
 * The same bytes come back where there was nothing to leave out, so that a
 * payload without the fields is not copied at all.
 */
export function leaveOut(data: Uint8Array, leftOut: LeftOut): Uint8Array {
  if (leftOut.size === 0) {
    return data;
  }
  const reader = Reader.create(data);
  const parts: Uint8Array[] = [];
  let size = 0;
  // Bytes up to here are one run to be copied through untouched.
  let copiedUntil = 0;
  while (reader.pos < reader.len) {
    const start = reader.pos;
    const tag = reader.uint32();
    const field = tag >>> 3;
    const wireType = tag & 7;
    const rule = leftOut.get(field);
    if (rule === undefined) {
      reader.skipType(wireType);
      continue;
    }
    // Whether the field is gone or changed, and what stands in for it where something does.
    let changed = false;
    let instead: Uint8Array | null = null;
    if (rule === null) {
      reader.skipType(wireType);
      changed = true;
    } else {
      if (wireType !== 2) {
        throw new Error(`field ${field} was to be read into, but it is not a message`);
      }
      const length = reader.uint32();
      const innerFrom = reader.pos;
      const inner = data.subarray(innerFrom, innerFrom + length);
      reader.pos = innerFrom + length;
      // The message under the field, with its own fields left out; its length is written again around it.
      const filtered = leaveOut(inner, rule);
      if (filtered !== inner) {
        changed = true;
        instead = Writer.create()
          .uint32(tag)
          .bytes(filtered)
          .finish();
      }
    }
    if (!changed) {
      continue;
    }
    if (start > copiedUntil) {
      parts.push(data.subarray(copiedUntil, start));
      size += start - copiedUntil;
    }
    if (instead !== null) {
      parts.push(instead);
      size += instead.length;
    }
    copiedUntil = reader.pos;
  }
  if (parts.length === 0) {
    return data;
  }
  if (copiedUntil < data.length) {
    parts.push(data.subarray(copiedUntil));
    size += data.length - copiedUntil;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
