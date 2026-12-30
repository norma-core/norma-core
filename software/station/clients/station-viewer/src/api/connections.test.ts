import Long from 'long';
import { describe, expect, it, vi } from 'vitest';
import { ErrEntryNotFound, ErrQueueNotFound, ErrServerSide } from './normfs';
import { decodeConnection, matchesConnection, meshAddressFromSetup, readConnectionLog } from './connections';
import { normfs } from './proto.js';

vi.mock('./websocket.js', () => ({ default: {} }));

const { Event, Kind, Service, Transport, ClientTransport, Probe, CloseReason } = normfs.connections;
const source = new Uint8Array(48).fill(255);

function entry(fields: normfs.connections.IEvent, id = 0n) {
  return {
    id: new Uint8Array(Long.fromString(String(id), true).toBytesLE()),
    data: Event.encode({
      kind: Kind.CK_CONNECTED,
      startupOffset: Uint8Array.of(0),
      connectionId: new Uint8Array(16).fill(30),
      service: Service.CS_NORMFS,
      ...fields,
      path: { peerId: source, ...fields.path },
    }).finish(),
  };
}

describe('Connections', () => {
  it('decodes the common timestamp and a multibyte startup offset without rounding IDs', () => {
    const packet = entry({
      monotonicStampNs: Long.fromString('7345678999'),
      localStampNs: Long.fromString('1797430200123456789'),
      appStartId: Long.fromString('9007199254740993'),
      startupOffset: Uint8Array.of(255, 1),
    }, 512n);
    const stamp = normfs.Stamp.decode(packet.data);
    const row = decodeConnection(packet);
    expect(stamp.monotonicStampNs.toString()).toBe('7345678999');
    expect(stamp.localStampNs.toString()).toBe('1797430200123456789');
    expect(stamp.appStartId.toString()).toBe('9007199254740993');
    expect(row).toMatchObject({
      time: 1797430200123, monotonicMs: 7345, appStartId: stamp.appStartId.toString(), startupEntry: 511n,
    });
    expect(matchesConnection(row, stamp.appStartId.toString())).toBe(true);
  });

  it('rejects a startup marker that points at a different server run', () => {
    const marker = entry({ kind: Kind.CK_STARTED, connectionId: new Uint8Array(), startupOffset: Uint8Array.of(4, 1) }, 261n);
    expect(() => decodeConnection(marker)).toThrow('Invalid connection record');
    const future = entry({ startupOffset: Uint8Array.of(1, 1) }, 256n);
    expect(() => decodeConnection(future)).toThrow('Invalid connection record');
  });

  it('only advertises a valid ID for an enabled listener', () => {
    const meshPeerId = source;
    const enabled = normfs.MeshStatus.MS_ENABLED;
    for (const meshStatus of [undefined, normfs.MeshStatus.MS_UNSPECIFIED, normfs.MeshStatus.MS_DISABLED, 92 as normfs.MeshStatus]) {
      expect(meshAddressFromSetup({ meshPeerId, meshStatus })).toBeUndefined();
    }
    expect(meshAddressFromSetup({ meshStatus: enabled, meshPeerId: source.subarray(1) })).toBeUndefined();
    expect(meshAddressFromSetup({ meshStatus: enabled, meshPeerId })).toBe('ncmesh://' + '_'.repeat(64));
  });

  it('keeps the authenticated source separate from an ordered mixed relay path', async () => {
    const { rows: [row] } = await readConnectionLog({ readRange: async () => [entry({
      path: {
        transport: Transport.CT_RELAY_UDP,
        remote: '[::1]:443',
        via: Uint8Array.from({ length: 24 }, (_, i) => i),
        tcpMask: 2,
        clientTransport: ClientTransport.CCT_UDP,
      },
      virtualPort: 1,
      streamId: Long.MAX_UNSIGNED_VALUE,
      measurement: { probe: Probe.CP_REPLY, rttMs: Long.UZERO, lossBp: 15 },
    })] });
    expect(row.peer).toBe('ncmesh://' + '_'.repeat(64));
    expect(row.hops).toEqual([
      { id: '0001020304050607', link: 'UDP' },
      { id: '08090a0b0c0d0e0f', link: 'TCP' },
      { id: '1011121314151617', link: 'UDP' },
    ]);
    expect(row.stream).toBe('18446744073709551615');
    expect([row.rtt, row.loss]).toEqual(['0 ms', '0.15%']);
    expect(matchesConnection(row, '08090A0B0C0D0E0F')).toBe(true);
    expect(matchesConnection(row, '[::1]:443')).toBe(true);
  });

  it('labels the sending WebRTC client on another peer’s session, stream and saved close', () => {
    for (const kind of [Kind.CK_CONNECTED, Kind.CK_PATH_CHANGED, Kind.CK_STATUS, Kind.CK_DISCONNECTED]) {
      for (const service of [Service.CS_MESH_SESSION, Service.CS_NORMFS, Service.CS_HTTP]) {
        const row = decodeConnection(entry({
          kind, service,
          path: {
            transport: Transport.CT_RELAY_UDP, clientTransport: ClientTransport.CCT_WEBRTC,
            via: Uint8Array.from({ length: 16 }, (_, i) => i), tcpMask: 2,
          },
        }));
        expect(row.hops.map(hop => hop.link)).toEqual(['WebRTC', 'TCP']);
        expect(row.link).toBe('UDP');
        expect(row.path).toBe('Relayed');
      }
    }
  });

  it('does not guess WebRTC from a relay, service or virtual port', () => {
    const via = source.slice(0, 8);
    const route = { transport: Transport.CT_RELAY_TCP, via };
    const read = (path: normfs.connections.IPath) => decodeConnection(entry({ service: Service.CS_HTTP, virtualPort: 2, path }));
    expect(read(route).hops[0].link).toBe('');
    expect(read({ ...route, tcpMask: 1 }).hops[0].link).toBe('TCP');
    expect(read({ ...route, tcpMask: 1, clientTransport: ClientTransport.CCT_TCP }).hops[0].link).toBe('TCP');
    expect(read({ ...route, clientTransport: ClientTransport.CCT_WEBRTC }).hops[0].link).toBe('WebRTC');
    expect(read({ ...route, clientTransport: ClientTransport.CCT_TCP }).hops).toEqual([]);
    expect(read({ ...route, tcpMask: 1, clientTransport: ClientTransport.CCT_UDP }).hops).toEqual([]);
    expect(read({ ...route, via: new Uint8Array(), clientTransport: ClientTransport.CCT_WEBRTC }).hops).toEqual([]);
    expect(read({ ...route, clientTransport: 99 as normfs.connections.ClientTransport }).hops[0].link).toBe('');
    expect(read({ ...route, tcpMask: 1, clientTransport: ClientTransport.CCT_WEBRTC }).hops).toEqual([]);
    expect(read({ transport: Transport.CT_DIRECT_UDP, via, clientTransport: ClientTransport.CCT_WEBRTC }).hops).toEqual([]);
  });

  it('does not present missing relay IDs as direct or missing probes as zero loss', async () => {
    const { rows } = await readConnectionLog({ readRange: async () => [
      entry({ path: { transport: Transport.CT_RELAY_TCP } }),
      entry({ path: { transport: Transport.CT_RELAY_UDP, via: source.slice(0, 9) } }),
      entry({ path: { transport: Transport.CT_RELAY_UDP, via: source.slice(0, 8), tcpMask: 2 } }),
      entry({ path: { transport: Transport.CT_RELAY_UDP, via: source.slice(0, 16) } }),
    ] });
    for (const row of rows) {
      expect(row.path).toBe('Relayed');
      expect(row.hops).toEqual([]);
      expect(row.rtt).toBeUndefined();
      expect(row.loss).toBeUndefined();
    }
  });

  it('keeps a peer-supplied zero close code distinct from a missing reason', async () => {
    const { rows: [closed, unknown] } = await readConnectionLog({ readRange: async () => [
      entry({ kind: Kind.CK_DISCONNECTED }),
      entry({ kind: Kind.CK_DISCONNECTED, closeReason: CloseReason.CR_PEER_CLOSED }),
    ] });
    expect(closed.reason).toBe('Peer closed · code 0');
    expect(matchesConnection(closed, 'code 0')).toBe(true);
    expect(unknown.reason).toBe('No reason reported');
  });

  it('keeps readable events and pages past unreadable records by queue offset', async () => {
    const bad = (id: bigint) => ({ id: entry({}, id).id, data: Uint8Array.of(0x80) });
    const data = [
      entry({}, 0n), bad(1n), entry({ startupOffset: new Uint8Array() }, 2n),
      bad(3n), entry({ kind: Kind.CK_STARTED, connectionId: new Uint8Array(), startupOffset: Uint8Array.of(4) }, 4n),
    ];
    const client = {
      async readRange(_: string, offset: Uint8Array, limit: number, type?: normfs.OffsetType) {
        const first = type === normfs.OffsetType.OT_SHIFT_FROM_TAIL ? data.length - limit : offset[0];
        return data.slice(first, first + limit);
      },
    };
    const recent = await readConnectionLog(client, undefined, 2);
    expect(recent.rows.map(row => row.entry)).toEqual([4n]);
    expect(recent.unreadable).toBe(1);
    const middle = await readConnectionLog(client, recent.before, 2);
    expect(middle).toMatchObject({ rows: [], unreadable: 2, before: 1n });
    const first = await readConnectionLog(client, middle.before, 2);
    expect(first.rows.map(row => row.entry)).toEqual([0n]);
    expect(first.before).toBeUndefined();
  });

  it('reads a short memory-only run even when queue IDs continued across restart', async () => {
    const startupOffset = Uint8Array.of(2, 1);
    const start = entry({ startupOffset, kind: Kind.CK_STARTED, connectionId: new Uint8Array() }, 258n);
    const tail = entry({ startupOffset, activeCount: 1 }, 259n);
    const readRange = vi.fn()
      .mockRejectedValueOnce(ErrQueueNotFound).mockResolvedValueOnce([tail]).mockResolvedValueOnce([start, tail])
      .mockRejectedValueOnce(ErrEntryNotFound).mockResolvedValueOnce([tail]).mockResolvedValueOnce([start])
      .mockRejectedValueOnce(ErrEntryNotFound).mockResolvedValueOnce([tail])
      .mockRejectedValueOnce(ErrServerSide);
    const { rows } = await readConnectionLog({ readRange });
    expect(rows.map(row => row.entry)).toEqual([259n, 258n]);
    const [queue, position, limit] = readRange.mock.calls[2];
    expect([queue, [...position], limit]).toEqual(['normfs/connections', [...startupOffset], 2]);
    expect((await readConnectionLog({ readRange }, 259n)).rows).toEqual(rows.slice(1));
    expect((await readConnectionLog({ readRange }, 258n)).rows).toEqual([]);
    await expect(readConnectionLog({ readRange })).rejects.toBe(ErrServerSide);
  });

  it('reads older events without skipping or repeating IDs when the queue grows past 53 bits', async () => {
    let tail = 9_007_199_254_740_997n;
    const client = {
      async readRange(_: string, offset: Uint8Array, limit: number, type?: normfs.OffsetType) {
        const n = BigInt(Long.fromBytesLE([...offset], true).toString());
        const first = type === normfs.OffsetType.OT_SHIFT_FROM_TAIL ? tail - n : n;
        return Array.from({ length: limit }, (__, i) => entry({
          kind: Kind.CK_PATH_CHANGED,
          measurement: { probe: Probe.CP_TIMEOUT, lossBp: 2500 },
        }, first + BigInt(i)));
      },
    };
    const { rows: recent, before } = await readConnectionLog(client, undefined, 2);
    tail += 3n;
    const { rows: previous } = await readConnectionLog(client, before, 2);
    expect([...recent, ...previous].map(row => row.entry)).toEqual([
      9_007_199_254_740_997n, 9_007_199_254_740_996n, 9_007_199_254_740_995n, 9_007_199_254_740_994n,
    ]);
    expect([recent[0].rtt, recent[0].loss]).toEqual(['Timeout', '25%']);
    expect((await readConnectionLog(client, 1n)).rows.map(row => row.entry)).toEqual([0n]);
    expect((await readConnectionLog(client, 0n)).rows).toEqual([]);
  });
});
