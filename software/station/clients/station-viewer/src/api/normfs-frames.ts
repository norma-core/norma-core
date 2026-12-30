// Native NormFS streams are length-prefixed. Keep the same 16 MiB per-message
// budget as Station's browser WebSocket, including on an untrusted header.
const HEADER = 8;
const MAX_PAYLOAD = 16 * 1024 * 1024;

export function frameRequest(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.length > MAX_PAYLOAD) throw new RangeError('NormFS request too large');
  const frame = new Uint8Array(HEADER + bytes.length);
  new DataView(frame.buffer).setUint32(0, bytes.length, true);
  frame.set(bytes, HEADER);
  return frame;
}

// Transport reads may split a header or contain several complete responses.
// Fill the destination directly so long video frames take linear work.
export class ResponseFrames {
  private readonly header = new Uint8Array(HEADER);
  private buffer = this.header;
  private used = 0;

  push(bytes: Uint8Array, receive: (message: Uint8Array) => void): void {
    let offset = 0;
    while (offset < bytes.length) {
      const n = Math.min(bytes.length - offset, this.buffer.length - this.used);
      this.buffer.set(bytes.subarray(offset, offset + n), this.used);
      offset += n;
      this.used += n;
      if (this.used !== this.buffer.length) continue;
      this.used = 0;
      if (this.buffer === this.header) {
        const view = new DataView(this.header.buffer);
        const size = view.getUint32(0, true);
        if (view.getUint32(4, true) || size > MAX_PAYLOAD) throw new RangeError('NormFS response too large');
        this.buffer = new Uint8Array(size);
        if (size > 0) continue;
      }
      const message = this.buffer;
      this.buffer = this.header;
      receive(message);
    }
  }

  finish(): void {
    if (this.used || this.buffer !== this.header) throw new Error('Truncated NormFS response');
  }
}
