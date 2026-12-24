import { afterEach, expect, it, vi } from 'vitest';
import { normfs } from './proto.js';
import { frameRequest, ResponseFrames } from './normfs-frames';
import { openStationChannel } from './station-channel';
import { permanentInvite } from './connections';

// The legacy NormFsClient module imports the live UI singleton.
vi.mock('./websocket.js', () => ({ default: {} }));

const id = 'aB_Z-2Qj'.repeat(8);
const baseURI = 'https://cloud.example.test/stations/' + id + '/viewer/' + 'b'.repeat(64) + '/';
const endpoint = 'ncmesh://' + id;
const first = Uint8Array.of(10, 2, 8, 1);
const second = new Uint8Array(280).fill(69);

afterEach(() => {
  vi.unstubAllGlobals();
});

it('frames requests as native little-endian lengths and reconstructs every split', () => {
  expect([...frameRequest(first)]).toEqual([4, 0, 0, 0, 0, 0, 0, 0, 10, 2, 8, 1]);
  const combined = Uint8Array.of(...frameRequest(first), ...frameRequest(second), ...frameRequest(first));
  for (let split = 0; split <= combined.length; split++) {
    const packets: Uint8Array[] = [];
    const reader = new ResponseFrames();
    reader.push(combined.subarray(0, split), data => packets.push(data));
    reader.push(combined.subarray(split), data => packets.push(data));
    reader.finish();
    expect(packets).toEqual([first, second, first]);
  }
});

it('rejects a partial header, a partial payload and oversized lengths before decoding', () => {
  for (const n of [1, 7, 8, 10]) {
    const reader = new ResponseFrames();
    reader.push(frameRequest(first).slice(0, n), () => { throw new Error('partial frame'); });
    expect(() => reader.finish()).toThrow('Truncated');
  }
  for (const n of [16_777_217n, 1n << 32n, (1n << 64n) - 1n]) {
    const header = new Uint8Array(8);
    new DataView(header.buffer).setBigUint64(0, n, true);
    expect(() => new ResponseFrames().push(header, vi.fn())).toThrow('too large');
  }
});

function stream() {
  let input!: ReadableStreamDefaultController<Uint8Array>;
  const write = vi.fn();
  const readable = new ReadableStream<Uint8Array>({ start(controller) { input = controller; } });
  const writable = new WritableStream<BufferSource>({ write });
  const close = vi.fn();
  return { readable, writable, close, input, write };
}

function sandbox() {
  const invite = vi.fn(async () => 'ncmesh://' + 'X'.repeat(4196));
  const openStream = vi.fn<() => Promise<StationBrowserStream>>();
  const WebSocket = vi.fn(() => { throw new Error('Unexpected WebSocket fallback'); });
  vi.stubGlobal('document', { baseURI });
  vi.stubGlobal('window', { stationMesh: { openStream, invite } });
  vi.stubGlobal('WebSocket', WebSocket);
  return { openStream, WebSocket, invite };
}

function handlers() {
  return { opened: vi.fn(), closed: vi.fn(), message: vi.fn() };
}

it('shares a peer across independent main and camera streams and keeps the permanent invite explicit', async () => {
  const cloud = sandbox();
  const main = stream(), camera = stream();
  cloud.openStream.mockResolvedValueOnce(main).mockResolvedValueOnce(camera);
  const events = handlers(), video = handlers();
  const api = openStationChannel(endpoint, events);
  const preview = openStationChannel(endpoint, video);
  await vi.waitFor(() => expect(api.open && preview.open).toBe(true));
  expect(cloud.invite).not.toHaveBeenCalled();
  preview.close();
  expect(camera.close).toHaveBeenCalledOnce();
  const request = normfs.ClientRequest.encode({ setup: {} }).finish();
  api.send(request);
  main.input.enqueue(frameRequest(first));
  await vi.waitFor(() => expect(events.message).toHaveBeenCalledWith(first));
  expect(main.write.mock.calls[0][0]).toEqual(frameRequest(request));
  expect(api.open).toBe(true);
  const client = { requestMeshInvite: vi.fn() };
  expect(await permanentInvite(client, endpoint)).toHaveLength(4205);
  expect(client.requestMeshInvite).not.toHaveBeenCalled();
  expect(cloud.invite).toHaveBeenCalledOnce();
  main.input.close();
  await vi.waitFor(() => expect(events.closed).toHaveBeenCalledOnce());
  expect(cloud.WebSocket).not.toHaveBeenCalled();
});

it('closes a cancelled pending stream and never replays requests on a reconnect', async () => {
  const cloud = sandbox();
  const pending = stream();
  cloud.openStream.mockResolvedValueOnce(pending);
  const events = handlers();
  const channel = openStationChannel(endpoint, events);
  channel.close();
  await vi.waitFor(() => expect(pending.close).toHaveBeenCalledOnce());
  expect(events.opened).not.toHaveBeenCalled();
  expect(events.closed).not.toHaveBeenCalled();
  expect(() => channel.send(first)).toThrow();
  cloud.openStream.mockRejectedValueOnce(new DOMException('expired', 'NotAllowedError'));
  openStationChannel(endpoint, events);
  await vi.waitFor(() => expect(events.closed).toHaveBeenCalledWith(expect.objectContaining({ retry: false })));
  expect(cloud.WebSocket).not.toHaveBeenCalled();
});
