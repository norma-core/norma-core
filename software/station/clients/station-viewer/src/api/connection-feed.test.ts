// @vitest-environment happy-dom

import Long from 'long';
import { afterEach, expect, it, vi } from 'vitest';
import { ConnectionFeed, liveRowAt } from './connection-feed';
import { NormFsClient } from './normfs';
import { normfs } from './proto.js';

vi.mock('./websocket.js', () => ({ default: {} }));

const { Event, Kind, Service, Transport, CloseReason } = normfs.connections;
const { RR_START, RR_ENTRY, RR_END } = normfs.ReadResponse.Result;
const boot = Uint8Array.of(3, 1);
const peerId = new Uint8Array(48).fill(17);

class Socket extends NormFsClient {
  sent: normfs.IClientRequest[] = [];

  override send(request: normfs.IClientRequest) {
    this.sent.push(request);
  }

  reply(index: number, result: normfs.ReadResponse.Result, entry = 0, record?: normfs.connections.IEvent) {
    const readId = this.sent[index].read!.readId;
    this.processStreamFsResponse(normfs.ServerResponse.create({
      read: {
        readId, result, id: { raw: Uint8Array.of(entry & 255, entry >> 8) },
        data: record && Event.encode({ startupOffset: boot, ...record }).finish(),
      },
    }));
  }
}

function socket(id: number, activeCount: number): normfs.connections.IEvent {
  return {
    connectionId: new Uint8Array(16).fill(id),
    activeCount,
    kind: Kind.CK_CONNECTED,
    service: Service.CS_HTTP,
    path: { transport: Transport.CT_TCP, remote: '127.0.0.1:3456' },
  };
}

afterEach(() => vi.useRealTimers());

it('shows only the tail count during replay and follows a single stream across page visits and long idle periods', async () => {
  vi.useFakeTimers();
  const client = new Socket();
  const feed = new ConnectionFeed(client);
  feed.open();
  const tail = client.sent[0].read!;
  expect(tail.queueId).toBe('normfs/connections');
  expect(tail.offset?.type).toBe(normfs.OffsetType.OT_SHIFT_FROM_TAIL);
  expect(tail.offset?.id?.raw?.every(b => b === 0)).toBe(true);
  expect(tail.limit?.toString()).toBe('1');
  const session = {
    ...socket(2, 3), service: Service.CS_MESH_SESSION,
    path: { peerId, transport: Transport.CT_DIRECT_UDP },
  };
  client.reply(0, RR_ENTRY, 263, session);
  client.reply(0, RR_END);
  await vi.advanceTimersByTimeAsync(0);
  expect(feed.getState()).toEqual({ count: 3 });
  expect(client.sent).toHaveLength(1);

  const leave = feed.subscribeList(() => {});
  client.reply(1, RR_ENTRY, 263, session);
  client.reply(1, RR_END);
  await vi.advanceTimersByTimeAsync(0);
  const follow = client.sent[2].read!;
  expect([...(follow.offset?.id?.raw ?? [])]).toEqual([...boot]);
  expect(follow.offset?.type).toBe(normfs.OffsetType.OT_ABSOLUTE);
  expect(follow.limit?.toString()).toBe('0');
  client.reply(2, RR_START);
  client.reply(2, RR_ENTRY, 259, { kind: Kind.CK_STARTED });
  client.reply(2, RR_ENTRY, 260, socket(1, 1));
  client.reply(2, RR_ENTRY, 261, { ...socket(1, 1), kind: Kind.CK_UPGRADED, service: Service.CS_WEBSOCKET });
  const stream = { ...socket(3, 2), service: Service.CS_NORMFS, path: session.path, virtualPort: 1 };
  client.reply(2, RR_ENTRY, 262, stream);
  expect(feed.getState()).toEqual({ count: 3 });
  client.reply(2, RR_ENTRY, 263, session);
  expect(feed.getState().live?.rows.map(row => row.service)).toEqual(['Mesh session', 'NormFS', 'WebSocket']);
  leave();
  await vi.advanceTimersByTimeAsync(60_000);
  const leaveAgain = feed.subscribeList(() => {});
  expect(client.sent).toHaveLength(3);

  const path = { peerId, transport: Transport.CT_RELAY_TCP, via: new Uint8Array(8).fill(3), tcpMask: 1 };
  client.reply(2, RR_ENTRY, 264, { ...session, path, kind: Kind.CK_PATH_CHANGED });
  expect(feed.getState().live?.rows[0].hops).toEqual([{ id: '0303030303030303', link: 'TCP' }]);
  client.reply(2, RR_ENTRY, 265, { ...stream, kind: Kind.CK_DISCONNECTED, activeCount: 2 });
  expect(feed.getState().recent).toEqual([]);
  client.reply(2, RR_ENTRY, 266, {
    ...session, path, activeCount: 1, kind: Kind.CK_DISCONNECTED, closeReason: CloseReason.CR_PEER_CLOSED,
  });
  expect(feed.getCount()).toBe(1);
  expect(feed.getState().recent?.[0]).toMatchObject({ entry: 266n, path: 'Relayed', reason: 'Peer closed · code 0' });
  client.reply(2, RR_ENTRY, 267, { ...session, connectionId: new Uint8Array(16).fill(4), activeCount: 2 });
  expect(feed.getState().recent).toEqual([]);
  client.reply(2, RR_ENTRY, 268, { ...socket(1, 1), service: Service.CS_WEBSOCKET, kind: Kind.CK_DISCONNECTED });
  expect(feed.getState().recent?.[0].service).toBe('WebSocket');
  client.reply(2, RR_ENTRY, 269, { kind: Kind.CK_STARTED, startupOffset: Uint8Array.of(13, 1) });
  expect(feed.getState()).toMatchObject({ count: 0, live: { rows: [] }, recent: [] });
  leaveAgain();
  feed.close();
  client.onClose();
});

it('separates same-second restarts and retains the actual open time across a clock correction', async () => {
  vi.useFakeTimers();
  const client = new Socket();
  const feed = new ConnectionFeed(client);
  const leave = feed.subscribeList(() => {});
  feed.open();
  const appStartId = Long.fromNumber(1_797_430_200);
  const start = { kind: Kind.CK_STARTED, appStartId };
  const open = {
    ...socket(1, 1), appStartId,
    localStampNs: Long.fromNumber(20_000_000_000),
    monotonicStampNs: Long.fromNumber(1_000_000_000),
  };
  client.reply(0, RR_ENTRY, 260, open);
  client.reply(0, RR_END);
  await vi.advanceTimersByTimeAsync(0);
  client.reply(1, RR_START);
  client.reply(1, RR_ENTRY, 259, start);
  client.reply(1, RR_ENTRY, 260, open);
  client.reply(1, RR_ENTRY, 261, {
    ...open, kind: Kind.CK_UPGRADED, service: Service.CS_WEBSOCKET,
    localStampNs: Long.fromNumber(10_000_000_000),
    monotonicStampNs: Long.fromNumber(4_000_000_000),
    durationNs: Long.fromNumber(3_000_000_000),
  });
  expect(feed.getState().live?.rows[0]).toMatchObject({
    service: 'WebSocket', time: 20_000, monotonicMs: 4_000, duration: 3_000,
  });

  const startupOffset = Uint8Array.of(6, 1);
  client.reply(1, RR_ENTRY, 262, { ...start, startupOffset });
  expect(feed.getState()).toMatchObject({ count: 0, live: { rows: [] }, recent: [] });
  client.reply(1, RR_ENTRY, 263, open);
  expect(feed.getState()).toEqual({ error: true });
  client.reply(1, RR_ENTRY, 264, { ...open, startupOffset, appStartId: appStartId.add(1) });
  expect(feed.getState()).toEqual({ error: true });
  client.reply(1, RR_ENTRY, 265, { ...open, startupOffset, localStampNs: Long.fromNumber(11_000_000_000) });
  expect(feed.getState().live?.rows[0]).toMatchObject({ startupEntry: 262n, time: 11_000 });
  leave();
  feed.close();
  client.onClose();
});

it('ignores a pending tail from the previous Station after reconnecting', async () => {
  const client = new Socket();
  const feed = new ConnectionFeed(client);
  feed.open();
  client.reply(0, RR_ENTRY, 4, { ...socket(1, 4), startupOffset: Uint8Array.of(0) });
  feed.close();
  client.onClose();
  feed.open();
  client.reply(1, RR_ENTRY, 1, { ...socket(2, 1), startupOffset: Uint8Array.of(0) });
  client.reply(1, RR_END);
  await Promise.resolve();
  expect(feed.getCount()).toBe(1);
  feed.close();
  expect(feed.getCount()).toBeUndefined();
});

it('publishes the setup enum only after checking the version and clears a pending setup on disconnect', async () => {
  const client = new Socket();
  const pending = client.onOpen();
  client.onClose();
  await expect(pending).rejects.toThrow('closed');
  const next = client.onOpen();
  client.processStreamFsResponse(normfs.ServerResponse.create({
    setup: { version: Long.ONE, meshPeerId: peerId, meshStatus: normfs.MeshStatus.MS_ENABLED },
  }));
  expect((await next).meshStatus).toBe(normfs.MeshStatus.MS_ENABLED);
  const mismatch = client.onOpen();
  client.processStreamFsResponse(normfs.ServerResponse.create({ setup: { version: Long.fromNumber(2) } }));
  await expect(mismatch).rejects.toThrow('version');
});

it('holds the last live sample through a key refresh but never masks a changed path, timeout, or expired sample', async () => {
  const client = new Socket();
  const feed = new ConnectionFeed(client);
  const leave = feed.subscribeList(() => {});
  feed.open();
  const path = {
    peerId, remote: '192.0.2.1:443', transport: Transport.CT_RELAY_TCP,
    via: new Uint8Array(8).fill(1),
  };
  const initial = {
    ...socket(1, 1), service: Service.CS_MESH_SESSION, path,
    monotonicStampNs: Long.fromNumber(1_000_000_000),
    measurement: { probe: normfs.connections.Probe.CP_REPLY, rttMs: Long.fromNumber(65), lossBp: 0 },
  };
  client.reply(0, RR_ENTRY, 260, initial);
  client.reply(0, RR_END);
  await Promise.resolve();
  client.reply(1, RR_START);
  client.reply(1, RR_ENTRY, 259, { kind: Kind.CK_STARTED });
  client.reply(1, RR_ENTRY, 260, initial);
  const at = (now: number) => liveRowAt(feed.getState().live!.rows[0], now);
  const changed = {
    ...initial, kind: Kind.CK_PATH_CHANGED, measurement: undefined,
    monotonicStampNs: Long.fromNumber(121_000_000_000),
  };
  client.reply(1, RR_ENTRY, 261, { ...changed, path: { ...path, via: undefined } });
  expect(at(121_000)).toMatchObject({ rtt: '65 ms', loss: '0%', lastSample: true });
  client.reply(1, RR_ENTRY, 262, { ...changed, monotonicStampNs: Long.fromNumber(121_065_000_000) });
  expect(at(124_000)).toMatchObject({ rtt: '65 ms', loss: '0%', lastSample: true });
  expect(at(130_000).rtt).toBeUndefined();
  client.reply(1, RR_ENTRY, 263, { ...changed, path: { ...path, via: new Uint8Array(8).fill(2) } });
  expect(at(124_500).rtt).toBeUndefined();
  client.reply(1, RR_ENTRY, 264, { ...initial, kind: Kind.CK_STATUS });
  client.reply(1, RR_ENTRY, 265, { ...changed, path: { ...path, remote: '192.0.2.2:443' } });
  expect(at(124_700).loss).toBeUndefined();
  client.reply(1, RR_ENTRY, 266, { ...initial, kind: Kind.CK_STATUS });
  client.reply(1, RR_ENTRY, 267, { ...changed, measurement: { probe: normfs.connections.Probe.CP_TIMEOUT, lossBp: 625 } });
  expect(at(125_000)).toMatchObject({ rtt: 'Timeout', loss: '6.25%', lastSample: false });
  leave();
  feed.close();
  client.onClose();
});
