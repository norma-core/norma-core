import { Emitter } from './emitter.js';

const OPEN = 1;

/** The part of the browser WebSocket this client uses; tests supply a fake. */
export interface SocketLike {
  binaryType: BinaryType;
  readonly readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  close(): void;
  send(data: Uint8Array<ArrayBuffer>): void;
}

export type SocketFactory = (url: string) => SocketLike;

export function browserSocketFactory(url: string): SocketLike {
  const socket = new WebSocket(url);
  socket.binaryType = 'arraybuffer';
  // A real WebSocket fits SocketLike except for its `this`-typed handlers.
  return socket as unknown as SocketLike;
}

export type TransportStatus = 'disconnected' | 'connecting' | 'connected';

export interface TransportEvents {
  open: undefined;
  message: ArrayBuffer;
  close: { code: number; reason: string };
  error: undefined;
}

function toArrayBuffer(data: unknown): ArrayBuffer {
  if (data instanceof ArrayBuffer) {
    return data;
  }
  if (ArrayBuffer.isView(data)) {
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  }
  return new TextEncoder().encode(String(data)).buffer as ArrayBuffer;
}

/**
 * One WebSocket connection to a station. It does not reconnect by itself;
 * the owner decides when and how to retry.
 */
export class Transport extends Emitter<TransportEvents> {
  private socket: SocketLike | null = null;
  private state: TransportStatus = 'disconnected';

  constructor(
    readonly url: string,
    private readonly factory: SocketFactory = browserSocketFactory,
  ) {
    super();
  }

  get status(): TransportStatus {
    return this.state;
  }

  get isConnected(): boolean {
    return this.socket !== null && this.socket.readyState === OPEN;
  }

  open(): void {
    if (this.socket) {
      return;
    }
    this.state = 'connecting';
    let socket: SocketLike;
    try {
      socket = this.factory(this.url);
    } catch (error) {
      this.state = 'disconnected';
      throw error;
    }
    this.socket = socket;
    // Every handler checks that the socket is still the current one, so a
    // closed connection can never deliver a stale frame into a new one.
    socket.onopen = () => {
      if (this.socket !== socket) {
        return;
      }
      this.state = 'connected';
      this.emit('open', undefined);
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) {
        return;
      }
      this.emit('message', toArrayBuffer(event.data));
    };
    socket.onerror = () => {
      if (this.socket === socket) {
        this.emit('error', undefined);
      }
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) {
        return;
      }
      this.socket = null;
      this.state = 'disconnected';
      this.emit('close', { code: event.code, reason: event.reason });
    };
  }

  close(): void {
    const socket = this.socket;
    if (!socket) {
      return;
    }
    this.socket = null;
    this.state = 'disconnected';
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
    try {
      socket.close();
    } catch {
      // Already closed.
    }
  }

  send(bytes: Uint8Array<ArrayBuffer>): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== OPEN) {
      return false;
    }
    socket.send(bytes);
    return true;
  }
}
