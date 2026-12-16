import Long from 'long';
import { describe, expect, it, vi } from 'vitest';
import { ErrEntryNotFound, ErrQueueNotFound, ErrServerSide } from './normfs';
import { matchesConnection, meshAddressFromSetup, readConnectionLog } from './connections';
import { normfs } from './proto.js';

vi.mock('./websocket.js', () => ({ default: {} }));

const { Event, Kind, Service, Transport, Probe, CloseReason } = normfs.connections;
const source = new Uint8Array(48).fill(255);

function entry(fields: normfs.connections.IEvent, id = 0n) {
  return {
    id: new Uint8Array(Long.fromString(String(id), true).toBytesLE()),
    data: Event.encode({
      kind: Kind.CK_CONNECTED,
      startupId: Uint8Array.of(0),
      connectionId: new Uint8Array(16).fill(30),
      service: Service.CS_NORMFS,
      ...fields,
      path: { peerId: source, ...fields.path },
    }).finish(),
  };
}

describe('Connections', () => {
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
    const [row] = await readConnectionLog({ readRange: async () => [entry({
      path: {
        transport: Transport.CT_RELAY_UDP,
        remote: '[::1]:443',
        via: Uint8Array.from({ length: 24 }, (_, i) => i),
        tcpMask: 2,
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

  it('does not present missing relay IDs as direct or missing probes as zero loss', async () => {
    const rows = await readConnectionLog({ readRange: async () => [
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
    const [closed, unknown] = await readConnectionLog({ readRange: async () => [
      entry({ kind: Kind.CK_DISCONNECTED }),
      entry({ kind: Kind.CK_DISCONNECTED, closeReason: CloseReason.CR_PEER_CLOSED }),
    ] });
    expect(closed.reason).toBe('Peer closed · code 0');
    expect(matchesConnection(closed, 'code 0')).toBe(true);
    expect(unknown.reason).toBe('No reason reported');
  });

  it('reads a short memory-only run even when queue IDs continued across restart', async () => {
    const startupId = Uint8Array.of(2, 1);
    const start = entry({ startupId, kind: Kind.CK_STARTED, connectionId: new Uint8Array() }, 258n);
    const tail = entry({ startupId, activeCount: 1 }, 259n);
    const readRange = vi.fn()
      .mockRejectedValueOnce(ErrQueueNotFound).mockResolvedValueOnce([tail]).mockResolvedValueOnce([start, tail])
      .mockRejectedValueOnce(ErrEntryNotFound).mockResolvedValueOnce([tail]).mockResolvedValueOnce([start])
      .mockRejectedValueOnce(ErrEntryNotFound).mockResolvedValueOnce([tail])
      .mockRejectedValueOnce(ErrServerSide);
    const rows = await readConnectionLog({ readRange });
    expect(rows.map(row => row.entry)).toEqual([259n, 258n]);
    const [queue, position, limit] = readRange.mock.calls[2];
    expect([queue, [...position], limit]).toEqual(['normfs/connections', [...startupId], 2]);
    expect(await readConnectionLog({ readRange }, 259n)).toEqual(rows.slice(1));
    expect(await readConnectionLog({ readRange }, 258n)).toEqual([]);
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
    const recent = await readConnectionLog(client, undefined, 2);
    tail += 3n;
    const previous = await readConnectionLog(client, recent[1].entry, 2);
    expect([...recent, ...previous].map(row => row.entry)).toEqual([
      9_007_199_254_740_997n, 9_007_199_254_740_996n, 9_007_199_254_740_995n, 9_007_199_254_740_994n,
    ]);
    expect([recent[0].rtt, recent[0].loss]).toEqual(['Timeout', '25%']);
    expect((await readConnectionLog(client, 1n)).map(row => row.entry)).toEqual([0n]);
    expect(await readConnectionLog(client, 0n)).toEqual([]);
  });
});
