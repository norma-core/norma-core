import Long from 'long';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drivers, hikmicro, inference, normfs, sysinfo, vesc_trampa, pwm_output, victron_smartsolar_mppt, arduino_nicla_sense_me } from '@/api/proto.js';

type WebSocketManager = (typeof import('@/api/websocket'))['default'];
type MessageHandler = (event: MessageEvent<ArrayBuffer>) => void | Promise<void>;

interface QueuedReadResponse {
  entryId: number;
  data: Uint8Array;
  result?: normfs.ReadResponse.Result;
  onlyLatestAvailable?: boolean;
}

const sockets: FakeWebSocket[] = [];

class FakeWebSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;

  reads: string[] = [];
  readyState = 0;
  binaryType: BinaryType = 'arraybuffer';
  onopen: (() => void) | null = null;
  onmessage: MessageHandler | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  private queuedReadResponses = new Map<string, QueuedReadResponse[]>();

  constructor() {
    sockets.push(this);
  }

  close() {}

  send(data: ArrayBuffer | Uint8Array) {
    const request = normfs.ClientRequest.decode(
      data instanceof Uint8Array ? data : new Uint8Array(data),
    );
    const read = request.read;
    const queueId = read?.queueId;
    const readIdValue = read?.readId;
    if (!queueId || readIdValue == null) {
      return;
    }

    this.reads.push(queueId);
    const responses = this.queuedReadResponses.get(queueId);
    if (!responses || responses.length === 0) {
      return;
    }
    const response = responses.shift();
    if (!response) {
      return;
    }
    if (responses.length === 0) {
      this.queuedReadResponses.delete(queueId);
    }

    const readId = Long.fromValue(readIdValue).toNumber();
    // NormFS offsets are zero-based: offset 1 misses if only the tail remains.
    const missedTail = response.onlyLatestAvailable
      && read.offset?.type === normfs.OffsetType.OT_SHIFT_FROM_TAIL
      && Long.fromBytesLE(Array.from(read.offset.id?.raw ?? [])).greaterThan(0);
    queueMicrotask(() => {
      void this.receive(createReadResponse(readId, response.entryId, response.data, missedTail ? normfs.ReadResponse.Result.RR_NOT_FOUND : response.result));
    });
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  disconnect() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }

  queueReadResponse(queueId: string, response: QueuedReadResponse) {
    const responses = this.queuedReadResponses.get(queueId) ?? [];
    responses.push(response);
    this.queuedReadResponses.set(queueId, responses);
  }

  async receive(data: Uint8Array) {
    if (!this.onmessage) {
      throw new Error('WebSocket message handler is not registered');
    }
    await this.onmessage({ data: Uint8Array.from(data).buffer } as MessageEvent<ArrayBuffer>);
  }
}

function getSocket(): FakeWebSocket {
  const socket = sockets.at(-1);
  if (!socket) {
    throw new Error('WebSocketManager did not create a WebSocket');
  }
  return socket;
}

function createReadResponse(readId: number, entryId: number, data: Uint8Array, result = normfs.ReadResponse.Result.RR_ENTRY): Uint8Array {
  return normfs.ServerResponse.encode({
    read: {
      readId: Long.fromNumber(readId),
      result,
      id: { raw: Uint8Array.of(entryId) },
      data,
    },
  }).finish();
}

function createFrameData(entries: inference.InferenceRx.IEntry[] = []): Uint8Array {
  return inference.InferenceRx.encode({ entries }).finish();
}

function createSysinfoData(hostname: string): Uint8Array {
  return sysinfo.Envelope.encode({ data: { hostname } }).finish();
}

function waitForNextLiveSnapshot(webSocketManager: WebSocketManager) {
  return new Promise<ReturnType<WebSocketManager['getLiveSnapshot']>>((resolve) => {
    const unsubscribe = webSocketManager.subscribeLive(() => {
      const snapshot = webSocketManager.getLiveSnapshot();
      unsubscribe();
      resolve(snapshot);
    });
  });
}

function queueFrame(
  socket: FakeWebSocket,
  frameId: number,
  entries: inference.InferenceRx.IEntry[] = [],
) {
  socket.queueReadResponse('inference-states', {
    entryId: frameId,
    data: createFrameData(entries),
  });
}

describe('WebSocketManager state', () => {
  beforeEach(() => {
    vi.resetModules();
    sockets.length = 0;
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal('window', {
      location: { host: 'station.test' },
      stationDesktop: undefined,
      setInterval,
      clearInterval,
      setTimeout,
      clearTimeout,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('resolves connection events at the saved History offset without extra live reads', async () => {
    vi.useFakeTimers();
    const { default: manager } = await import('@/api/websocket');
    const socket = getSocket();
    const queue = '/abc/normfs/connections';
    const entry = { queue, type: drivers.QueueDataType.QDT_NORMFS_CONNECTIONS, ptr: Uint8Array.of(7) };
    const { Event, Kind, Service } = normfs.connections;
    const event = Event.encode({
      kind: Kind.CK_DISCONNECTED, service: Service.CS_WEBSOCKET,
      startupOffset: Uint8Array.of(0), connectionId: new Uint8Array(16).fill(41),
      activeCount: 2,
    }).finish();
    queueFrame(socket, 10, [entry]);
    socket.queueReadResponse(queue, { entryId: 7, data: event });
    socket.open();
    await vi.advanceTimersByTimeAsync(10);
    expect(socket.reads).toEqual(['inference-states']);
    const release = manager.acquireHistoryMode();
    queueFrame(socket, 10, [entry]);
    const frame = await manager.getFrame(Uint8Array.of(10));
    expect(frame.connections?.data).toMatchObject({
      change: 'Disconnected', activeCount: 2, service: 'WebSocket', entry: 7n,
    });
    queueFrame(socket, 11, [entry]);
    const next = await manager.getFrame(Uint8Array.of(11), frame);
    expect(next.connections?.data).toBe(frame.connections?.data);
    expect(socket.reads.filter(id => id === queue)).toHaveLength(1);
    queueFrame(socket, 9);
    expect((await manager.getFrame(Uint8Array.of(9), next)).connections).toBeUndefined();
    socket.disconnect();
    release();
  });

  it('opens rover mode without reading diagnostics or unselected camera/IMU queues, but history can still read them', async () => {
    vi.useFakeTimers();
    const { default: manager } = await import('@/api/websocket');
    const socket = getSocket();
    const Q = drivers.QueueDataType;
    const entries = [
      ['vesc', Q.QDT_VESC_TRAMPA_INFERENCE], ['pwm', Q.QDT_PWM_OUTPUT_RX],
      ['camera-a', Q.QDT_USB_VIDEO_FRAMES], ['camera-b', Q.QDT_USB_VIDEO_FRAMES],
      ['imu-a', Q.QDT_ARDUINO_NICLA_SENSE_ME_RX], ['imu-b', Q.QDT_ARDUINO_NICLA_SENSE_ME_RX],
      ['sysinfo', Q.QDT_SYSTEM], ['tx', Q.QDT_PWM_OUTPUT_TX],
      ['power', Q.QDT_VICTRON_SMARTSOLAR_MPPT_RX], ['power-unused', Q.QDT_VICTRON_SMARTSOLAR_MPPT_RX], ['thermal', Q.QDT_HIKMICRO_THERMAL],
    ].map(([queue, type]) => ({ queue: queue as string, type: type as drivers.QueueDataType, ptr: Uint8Array.of(1) }));
    queueFrame(socket, 1, entries);
    for (const queue of ['vesc','camera-a','imu-a','power']) socket.queueReadResponse(queue, { entryId: 1, data: new Uint8Array() });
    socket.open();
    await vi.advanceTimersByTimeAsync(10);
    expect(manager.getLiveSnapshot().latestEntryId).toBe(1);
    expect(socket.reads).toEqual(['inference-states','vesc','camera-a','imu-a','power']);
    const release = manager.acquireHistoryMode();
    queueFrame(socket, 2, [
      { queue: 'sysinfo', type: Q.QDT_SYSTEM, ptr: Uint8Array.of(2) },
      { queue: 'pwm', type: Q.QDT_PWM_OUTPUT_RX, ptr: Uint8Array.of(2) },
    ]);
    socket.queueReadResponse('sysinfo', { entryId: 2, data: createSysinfoData('diagnostics') });
    socket.queueReadResponse('pwm', { entryId: 2, data: pwm_output.RxEnvelope.encode({ device: { id: 'cameras' } }).finish() });
    const history = await manager.getFrame(Uint8Array.of(2));
    expect(history.sysinfo?.data.data?.hostname).toBe('diagnostics');
    expect(history.pwmOutputRx?.data.device?.id).toBe('cameras');
    socket.disconnect(); release();
  });

  it('coalesces rover IMU reads before download without marking skipped pointers as fetched', async () => {
    vi.useFakeTimers();
    Object.assign(window, { setInterval, clearInterval, setTimeout, clearTimeout });
    const { default: manager } = await import('@/api/websocket');
    const socket = getSocket();
    const Q = drivers.QueueDataType;
    for (let i = 1; i <= 6; i++) queueFrame(socket, i, [
      { queue: 'vesc', type: Q.QDT_VESC_TRAMPA_INFERENCE, ptr: Uint8Array.of(1) },
      { queue: 'pwm', type: Q.QDT_PWM_OUTPUT_RX, ptr: Uint8Array.of(1) },
      { queue: 'imu', type: Q.QDT_ARDUINO_NICLA_SENSE_ME_RX, ptr: Uint8Array.of(i) },
    ]);
    socket.queueReadResponse('vesc', { entryId: 1, data: vesc_trampa.InferenceState.encode({}).finish() });
    for (const i of [1,6]) socket.queueReadResponse('imu', { entryId: i, data: arduino_nicla_sense_me.RxEnvelope.encode({ data: Uint8Array.of(i) }).finish() });
    socket.open();
    await vi.advanceTimersByTimeAsync(85);
    expect(manager.getLiveSnapshot().frame?.arduinoNiclaSenseMe?.[0]?.ptr).toEqual(Uint8Array.of(1));
    expect(socket.reads.filter(q => q === 'imu')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(manager.getLiveSnapshot().frame?.arduinoNiclaSenseMe?.[0]?.data.data).toEqual(Uint8Array.of(6));
    expect(socket.reads.filter(q => q === 'imu')).toHaveLength(2);
    socket.disconnect();
  });

  it('reads the Victron power queue at most once per second and preserves skipped pointers', async () => {
    vi.useFakeTimers();
    Object.assign(window, { setInterval, clearInterval, setTimeout, clearTimeout });
    const { default: manager } = await import('@/api/websocket');
    const socket = getSocket();
    const Q = drivers.QueueDataType;
    for (let i = 1; i <= 56; i++) queueFrame(socket, i, [
      { queue: 'vesc', type: Q.QDT_VESC_TRAMPA_INFERENCE, ptr: Uint8Array.of(1) },
      { queue: 'pwm', type: Q.QDT_PWM_OUTPUT_RX, ptr: Uint8Array.of(1) },
      { queue: 'power', type: Q.QDT_VICTRON_SMARTSOLAR_MPPT_RX, ptr: Uint8Array.of(i) },
    ]);
    socket.queueReadResponse('vesc', { entryId: 1, data: vesc_trampa.InferenceState.encode({}).finish() });
    for (const i of [1,51]) socket.queueReadResponse('power', { entryId: i,
      data: victron_smartsolar_mppt.RxEnvelope.encode({ data: Uint8Array.of(i) }).finish() });
    socket.open();
    await vi.advanceTimersByTimeAsync(950);
    expect(socket.reads.filter(q => q === 'power')).toHaveLength(1);
    expect(manager.getLiveSnapshot().frame?.victronSmartSolar?.[0]?.ptr).toEqual(Uint8Array.of(1));
    await vi.advanceTimersByTimeAsync(100);
    expect(socket.reads.filter(q => q === 'power')).toHaveLength(2);
    expect(manager.getLiveSnapshot().frame?.victronSmartSolar?.[0]?.data.data).toEqual(Uint8Array.of(51));
    socket.disconnect();
  });

  it('publishes thermal discovery without waiting for an unresponsive camera queue', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { default: manager } = await import('@/api/websocket');
    const socket = getSocket();
    const queue = 'hikmicro-thermal/EA2976465';
    queueFrame(socket, 40, [{ queue, ptr: Uint8Array.of(9), type: drivers.QueueDataType.QDT_HIKMICRO_THERMAL }]);
    // No thermal response: unrelated live state must still publish.
    socket.open();
    await vi.advanceTimersByTimeAsync(10);
    expect(manager.getLiveSnapshot().frame?.hikmicroThermal?.[0]?.queueId).toBe(queue);
    socket.disconnect();
  });

  it('does not substitute a different thermal entry when reading history', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { default: manager } = await import('@/api/websocket');
    manager.acquireHistoryMode();
    const socket = getSocket();
    socket.open();
    const queue = 'hikmicro-thermal/EA2976465';
    queueFrame(socket, 40, [{ queue, ptr: Uint8Array.of(9), type: drivers.QueueDataType.QDT_HIKMICRO_THERMAL }]);
    socket.queueReadResponse(queue, { entryId: 9, data: new Uint8Array(), result: normfs.ReadResponse.Result.RR_NOT_FOUND });
    socket.queueReadResponse(queue, { entryId: 10, data: hikmicro.RxEnvelope.encode({ frames: { sequence: 123 } }).finish() });
    const frame = await manager.getFrame(Uint8Array.of(40));
    expect(frame.hikmicroThermal).toEqual([]);
    socket.disconnect();
  });

  it('reports a malformed packet as one atomic statistics update', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { default: webSocketManager } = await import('@/api/websocket');
    const publishedSnapshots: ReturnType<typeof webSocketManager.getConnectionStats>[] = [];
    const unsubscribe = webSocketManager.subscribeConnectionStats(() => {
      publishedSnapshots.push(webSocketManager.getConnectionStats());
    });
    const before = webSocketManager.getConnectionStats();

    await getSocket().receive(Uint8Array.of(0x80));

    const after = webSocketManager.getConnectionStats();
    unsubscribe();

    expect(publishedSnapshots).toHaveLength(1);
    expect(publishedSnapshots[0]).toBe(after);
    expect(after).not.toBe(before);
    expect(after.packetsReceived).toBe(before.packetsReceived + 1);
    expect(after.bytesReceived).toBe(before.bytesReceived + 1);
  });

  it('does not resume live acquisition while another history lease is active', async () => {
    const { default: webSocketManager } = await import('@/api/websocket');
    const publishedModes: string[] = [];
    const unsubscribe = webSocketManager.subscribeConnectionStats(() => {
      publishedModes.push(webSocketManager.getConnectionStats().acquisitionMode);
    });

    const releaseFirstLease = webSocketManager.acquireHistoryMode();
    const releaseSecondLease = webSocketManager.acquireHistoryMode();

    expect(webSocketManager.getConnectionStats().acquisitionMode).toBe('history');
    expect(publishedModes).toEqual(['history']);

    releaseFirstLease();
    releaseFirstLease();
    expect(webSocketManager.getConnectionStats().acquisitionMode).toBe('history');
    expect(publishedModes).toEqual(['history']);

    releaseSecondLease();
    expect(webSocketManager.getConnectionStats().acquisitionMode).toBe('live');
    expect(publishedModes).toEqual(['history', 'live']);

    unsubscribe();
  });

  it('does not publish an in-flight frame after the connection closes', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { default: webSocketManager } = await import('@/api/websocket');
    const publishedEntryIds: Array<number | null> = [];
    const unsubscribe = webSocketManager.subscribeLive(() => {
      publishedEntryIds.push(webSocketManager.getLiveSnapshot().latestEntryId);
    });

    const firstSocket = getSocket();
    firstSocket.open();
    const staleResponseDelivery = firstSocket.receive(
      createReadResponse(1, 7, createFrameData()),
    );
    firstSocket.disconnect();
    await staleResponseDelivery;

    await vi.advanceTimersByTimeAsync(100);
    const secondSocket = getSocket();
    queueFrame(secondSocket, 8);
    const nextSnapshot = waitForNextLiveSnapshot(webSocketManager);
    secondSocket.open();
    await nextSnapshot;
    unsubscribe();

    expect(publishedEntryIds).toEqual([8]);
  });

  it('publishes the current frame after reconnect when its entry ID is unchanged', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { default: webSocketManager } = await import('@/api/websocket');
    const publishedSnapshots: ReturnType<typeof webSocketManager.getLiveSnapshot>[] = [];
    const unsubscribe = webSocketManager.subscribeLive(() => {
      publishedSnapshots.push(webSocketManager.getLiveSnapshot());
    });

    const firstSocket = getSocket();
    queueFrame(firstSocket, 7);
    const firstSnapshot = waitForNextLiveSnapshot(webSocketManager);
    firstSocket.open();
    await firstSnapshot;
    firstSocket.disconnect();

    await vi.advanceTimersByTimeAsync(100);
    const secondSocket = getSocket();
    queueFrame(secondSocket, 7);
    const secondSnapshot = waitForNextLiveSnapshot(webSocketManager);
    secondSocket.open();
    await secondSnapshot;
    unsubscribe();

    expect(secondSocket).not.toBe(firstSocket);
    expect(publishedSnapshots.map(({ latestEntryId }) => latestEntryId)).toEqual([7, 7]);
    expect(publishedSnapshots[1]).not.toBe(publishedSnapshots[0]);
  });

  it('does not reuse decoded queue data across connections', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { default: webSocketManager } = await import('@/api/websocket');
    const sysinfoEntry: inference.InferenceRx.IEntry = {
      queue: 'system',
      ptr: Uint8Array.of(3),
      type: drivers.QueueDataType.QDT_SYSTEM,
    };

    const firstSocket = getSocket();
    queueFrame(firstSocket, 7, [sysinfoEntry]);
    firstSocket.queueReadResponse('system', {
      entryId: 3,
      data: createSysinfoData('old-backend'),
    });
    const firstSnapshot = waitForNextLiveSnapshot(webSocketManager);
    firstSocket.open();
    expect((await firstSnapshot).frame?.sysinfo?.data.data?.hostname).toBe('old-backend');
    firstSocket.disconnect();

    await vi.advanceTimersByTimeAsync(100);
    const secondSocket = getSocket();
    queueFrame(secondSocket, 7, [sysinfoEntry]);
    secondSocket.queueReadResponse('system', {
      entryId: 3,
      data: createSysinfoData('new-backend'),
    });
    const secondSnapshot = waitForNextLiveSnapshot(webSocketManager);
    secondSocket.open();

    expect((await secondSnapshot).frame?.sysinfo?.data.data?.hostname).toBe('new-backend');
  });
});
