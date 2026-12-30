import { browserSocketFactory, type SocketLike } from '@normacore/station-client';

// Transfer a port once per stream. The preload never copies the frame traffic.
export function cockpitSocket(url: string): SocketLike {
  if (!url.startsWith('ncmesh://')) {
    return browserSocketFactory(url);
  }
  const { port1: port, port2: remote } = new MessageChannel();
  const request = { type: 'cockpit:mesh', url };
  let state = 0;
  const socket: SocketLike = {
    binaryType: 'arraybuffer',
    get readyState() { return state; },
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send(bytes) {
      if (state === 1) {
        port.postMessage(bytes);
      }
    },
    close() {
      if (state === 3) return;
      state = 3;
      port.postMessage('close');
      port.close();
    },
  };
  function ended(): void {
    if (state === 3) return;
    state = 3;
    port.close();
    socket.onclose?.(new CloseEvent('close', { code: 1006, reason: 'Mesh stream closed' }));
  }
  port.onmessageerror = ended;
  port.addEventListener('close', ended);
  port.onmessage = ({ data }) => {
    if (state === 3) return;
    if (data === 'open') {
      state = 1;
      socket.onopen?.(new Event('open'));
    } else if (data instanceof Uint8Array) {
      socket.onmessage?.(new MessageEvent('message', { data }));
    } else {
      ended();
    }
  };
  if (typeof window === 'undefined') {
    // A worker can transfer to its parent, which has access to the sandboxed preload.
    (self as unknown as { postMessage(data: unknown, transfer: Transferable[]): void }).postMessage(request, [remote]);
  } else {
    window.postMessage(request, '*', [remote]);
  }
  return socket;
}
