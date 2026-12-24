import { cloudViewerBase } from '@/utils/platform';
import { frameRequest, ResponseFrames } from './normfs-frames';

export interface StationChannel {
  readonly open: boolean;
  send(bytes: Uint8Array): void;
  close(): void;
}

interface ChannelEvents {
  opened(): void;
  message(bytes: Uint8Array): void;
  closed(failure?: { message: string; retry: boolean }): void;
}

export function openStationChannel(url: string, events: ChannelEvents): StationChannel {
  if (cloudViewerBase()) return meshChannel(events);

  const socket = new WebSocket(url);
  socket.binaryType = 'arraybuffer';
  socket.onopen = () => events.opened();
  socket.onmessage = event => events.message(new Uint8Array(event.data));
  socket.onclose = () => events.closed();
  socket.onerror = () => socket.close();
  return {
    get open() { return socket.readyState === WebSocket.OPEN; },
    send(bytes) { socket.send(bytes as Uint8Array<ArrayBuffer>); },
    close() {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close();
    },
  };
}

function meshChannel(events: ChannelEvents): StationChannel {
  let stream: StationBrowserStream | undefined;
  let writer: WritableStreamDefaultWriter<BufferSource> | undefined;
  let pending = 0;
  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    stream?.close();
  }

  function disconnected(error?: unknown) {
    if (closed) return;
    close();
    // Never log low-level errors that might contain the grant URL or private address.
    events.closed(error instanceof DOMException && error.name === 'NotAllowedError'
      ? { message: 'Viewer access ended. Open Station again from Cloud.', retry: false }
      : { message: 'Station WebRTC connection interrupted. Retrying…', retry: true });
  }

  async function receive() {
    if (!window.stationMesh) throw new DOMException('Missing Viewer session', 'NotAllowedError');
    stream = await window.stationMesh.openStream();
    if (closed) {
      stream.close();
      return;
    }
    writer = stream.writable.getWriter();
    const frames = new ResponseFrames();
    events.opened();
    await stream.readable.pipeTo(new WritableStream<Uint8Array>({
      write(value) {
        frames.push(value, message => { if (!closed) events.message(message); });
      },
      close: () => frames.finish(),
    }));
  }

  void receive().then(() => disconnected(), disconnected);
  return {
    get open() { return Boolean(writer) && !closed; },
    send(bytes) {
      if (!writer || closed) throw new Error('Viewer disconnected');
      // WritableStream orders writes. Cap queued requests on slow paths and
      // fail the whole connection instead of replaying commands on a new one.
      const frame = frameRequest(bytes);
      if (pending + frame.length > 32 * 1024 * 1024) {
        disconnected();
        throw new Error('Viewer write queue full');
      }
      pending += frame.length;
      void writer.write(frame).then(() => { pending -= frame.length; }, disconnected);
    },
    close,
  };
}
