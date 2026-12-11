import type { SocketLike } from '../src/transport.js';
import type { MockStation } from './mock-station.js';

/**
 * A WebSocket that talks to a MockStation in process. Responses are delivered
 * in a microtask, like real network replies they arrive after `send` returns.
 */
export class FakeSocket implements SocketLike {
  static readonly all: FakeSocket[] = [];

  readonly sent: Uint8Array[] = [];
  binaryType: BinaryType = 'arraybuffer';
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;

  constructor(private readonly station: MockStation) {
    FakeSocket.all.push(this);
  }

  send(data: Uint8Array): void {
    const bytes = data;
    this.sent.push(bytes);
    for (const response of this.station.handle(
      bytes,
      (later) => queueMicrotask(() => this.deliver(later)),
      this,
    )) {
      queueMicrotask(() => this.deliver(response));
    }
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  close(): void {
    this.readyState = 3;
    this.station.disconnect(this);
  }

  /** The network drops without a closing handshake. */
  drop(code = 1006): void {
    this.readyState = 3;
    this.station.disconnect(this);
    this.onclose?.({ code, reason: '', wasClean: code === 1000 } as CloseEvent);
  }

  private deliver(bytes: Uint8Array): void {
    if (this.readyState !== 1 || !this.onmessage) {
      return;
    }
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    this.onmessage(new MessageEvent('message', { data }));
  }

  static latest(): FakeSocket {
    const socket = FakeSocket.all.at(-1);
    if (!socket) {
      throw new Error('no socket was created');
    }
    return socket;
  }

  static reset(): void {
    FakeSocket.all.length = 0;
  }
}
