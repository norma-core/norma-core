import { ErrEntryNotFound, ErrQueueNotFound, type NormFsClient, type StreamEntry } from '@/api/normfs';
import { normfs } from '@/api/proto.js';
import { cloudStationAddress } from '@/utils/platform';

export const CONNECTIONS_QUEUE = 'normfs/connections';
const LOG_PAGE_SIZE = 50;
const { Kind, Service, Transport, ClientTransport, Probe, CloseReason } = normfs.connections;
type Reader = Pick<NormFsClient, 'readRange'>;

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function address(bytes: Uint8Array): string | undefined {
  if (bytes.length !== 48) return undefined;
  const id = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
  return `ncmesh://${id}`;
}

export function meshAddressFromSetup(setup: normfs.ISetupResponse): string | undefined {
  return setup.meshStatus === normfs.MeshStatus.MS_ENABLED && setup.meshPeerId
    ? address(setup.meshPeerId) : undefined;
}

export async function permanentInvite(client: Pick<NormFsClient, 'requestMeshInvite'>, expected: string): Promise<string> {
  const cloud = cloudStationAddress();
  const reply = cloud ? undefined : await client.requestMeshInvite();
  const link = reply ? reply.meshInvite : await window.stationMesh?.invite();
  if ((reply ? meshAddressFromSetup(reply) : cloud) !== expected ||
      !link || !/^ncmesh:\/\/[A-Za-z0-9_-]{4196}$/.test(link)) {
    throw new Error('Station did not return a private Mesh invite.');
  }
  return link;
}

function relayHops(via: Uint8Array, mask: number, client: normfs.connections.ClientTransport) {
  const count = via.length / 8;
  if (!Number.isInteger(count) || count > 4 || mask >>> count) return [];
  const hops: { id: string; link: string }[] = [];
  for (let i = 0; i < count; i++) {
    const id = hex(via.subarray(i * 8, i * 8 + 8));
    if (id === '0000000000000000' || hops.some(h => h.id === id)) return [];
    const tcp = (mask & (1 << i)) !== 0;
    let link = tcp ? 'TCP' : 'UDP';
    if (i === 0) {
      // An older trace without a TCP flag could have arrived on a data channel.
      if (client === ClientTransport.CCT_UNKNOWN) link = tcp ? 'TCP' : '';
      else if ((client === ClientTransport.CCT_TCP) !== tcp) return [];
      else if (client === ClientTransport.CCT_WEBRTC) link = 'WebRTC';
      else if (client !== ClientTransport.CCT_UDP && !tcp) link = '';
    }
    hops.push({ id, link });
  }
  return hops;
}

function reasonFor(event: normfs.connections.Event): string | undefined {
  if (event.kind !== Kind.CK_DISCONNECTED) return undefined;
  switch (event.closeReason) {
    case CloseReason.CR_PEER_CLOSED: return `Peer closed · code ${event.peerCode}`;
    case CloseReason.CR_SERVER_STOPPED: return 'Server stopped';
    case CloseReason.CR_END_OF_STREAM: return 'End of stream';
    case CloseReason.CR_IO_ERROR: return 'I/O error';
    case CloseReason.CR_PROTOCOL_ERROR: return 'Protocol error';
    case CloseReason.CR_TIMED_OUT: return 'Timed out';
    case CloseReason.CR_WEBSOCKET_CLOSE: return 'WebSocket closed';
    default: return 'No reason reported';
  }
}

function entryId(bytes: Uint8Array): bigint {
  return bytes.reduceRight((n, byte) => (n << 8n) | BigInt(byte), 0n);
}

export function decodeConnection({ id, data }: StreamEntry) {
  const event = normfs.connections.Event.decode(data);
  const started = event.kind === Kind.CK_STARTED;
  const entry = entryId(id);
  const startupEntry = entryId(event.startupOffset);
  if (!event.startupOffset.length || event.connectionId.length !== (started ? 0 : 16)
    || startupEntry > entry || (started && startupEntry !== entry)) {
    throw new Error('Invalid connection record');
  }
  const { measurement, service, kind } = event;
  const route = normfs.connections.Path.create(event.path ?? {});
  const { transport } = route;
  const relayed = transport === Transport.CT_RELAY_UDP || transport === Transport.CT_RELAY_TCP;
  const path = relayed ? 'Relayed'
    : transport === Transport.CT_DIRECT_UDP ? 'Direct UDP'
    : transport === Transport.CT_TCP ? 'TCP' : 'Unknown';
  const link = transport === Transport.CT_RELAY_TCP || transport === Transport.CT_TCP ? 'TCP'
    : transport === Transport.CT_RELAY_UDP || transport === Transport.CT_DIRECT_UDP ? 'UDP' : undefined;
  const sampled = measurement?.probe === Probe.CP_REPLY || measurement?.probe === Probe.CP_TIMEOUT;
  return {
    entry,
    id: hex(event.connectionId),
    startupOffset: event.startupOffset,
    startupEntry,
    appStartId: event.appStartId.toString(),
    monotonicMs: event.monotonicStampNs.div(1_000_000).toNumber(),
    activeCount: event.activeCount,
    kind,
    started,
    service: ({
      [Service.CS_MESH_SESSION]: 'Mesh session',
      [Service.CS_NORMFS]: 'NormFS',
      [Service.CS_WEBSOCKET]: 'WebSocket',
      [Service.CS_HTTP]: 'HTTP',
      [Service.CS_UNSPECIFIED]: 'Unknown',
    })[service] ?? 'Unknown',
    session: service === Service.CS_MESH_SESSION,
    change: ({
      [Kind.CK_CONNECTED]: 'Connected',
      [Kind.CK_DISCONNECTED]: 'Disconnected',
      [Kind.CK_UPGRADED]: 'Upgraded',
      [Kind.CK_PATH_CHANGED]: 'Path changed',
      [Kind.CK_STATUS]: 'Status',
      [Kind.CK_STARTED]: 'Server started',
      [Kind.CK_UNSPECIFIED]: 'Unknown',
    })[kind] ?? 'Unknown',
    time: event.localStampNs.div(1_000_000).toNumber(),
    duration: event.durationNs.div(1_000_000).toNumber(),
    reason: reasonFor(event),
    peer: address(route.peerId),
    station: address(route.localId),
    remote: route.remote,
    local: route.local,
    path, link,
    hops: relayed ? relayHops(route.via, route.tcpMask, route.clientTransport) : [],
    port: event.virtualPort || undefined,
    stream: event.virtualPort ? event.streamId.toString() : undefined,
    rtt: measurement?.probe === Probe.CP_REPLY ? `${measurement.rttMs ?? 0} ms`
      : measurement?.probe === Probe.CP_TIMEOUT ? 'Timeout' : undefined,
    loss: sampled ? `${(measurement.lossBp ?? 0) / 100}%` : undefined,
  };
}

export type ConnectionRow = ReturnType<typeof decodeConnection> & { lastSample?: boolean };

export interface ConnectionLogPage {
  rows: ConnectionRow[];
  unreadable: number;
  before?: bigint;
}

// Use the oldest queue offset for paging, even if its payload is unreadable.
// The tail can move between requests and IDs may exceed Number precision.
export async function readConnectionLog(client: Reader, before?: bigint, size = LOG_PAGE_SIZE): Promise<ConnectionLogPage> {
  const latest = before === undefined;
  const limit = !latest && before < BigInt(size) ? Number(before) : size;
  if (limit <= 0) return { rows: [], unreadable: 0 };
  let offset = latest ? BigInt(limit - 1) : before - BigInt(limit);
  const bytes = new Uint8Array(offset <= 0xffffffffffffffffn ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number(offset & 255n);
    offset >>= 8n;
  }
  if (offset) throw new Error('Connection log offset is too large');
  let entries: StreamEntry[];
  try {
    entries = await client.readRange(CONNECTIONS_QUEUE, bytes, limit,
      latest ? normfs.OffsetType.OT_SHIFT_FROM_TAIL : normfs.OffsetType.OT_ABSOLUTE);
  } catch (error) {
    if (error !== ErrEntryNotFound && error !== ErrQueueNotFound) throw error;
    // Memory-only restarts preserve the next ID, but the preceding run is
    // gone. A page spanning startup can still contain this run's events.
    const [tail] = await client.readRange(CONNECTIONS_QUEUE, Uint8Array.of(0), 1, normfs.OffsetType.OT_SHIFT_FROM_TAIL);
    const { entry, startupOffset, startupEntry } = decodeConnection(tail);
    const available = (before ?? entry + 1n) - startupEntry;
    if (available <= 0n) return { rows: [], unreadable: 0 };
    if (available > BigInt(limit)) throw error;
    entries = await client.readRange(CONNECTIONS_QUEUE, startupOffset, Number(available));
  }
  // An older run may use a different event schema. History rows stand
  // alone, unlike live replay where a missing transition invalidates state.
  const rows: ConnectionRow[] = [];
  let unreadable = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    try {
      rows.push(decodeConnection(entries[i]));
    } catch {
      unreadable++;
    }
  }
  const oldest = entries.length === limit ? entryId(entries[0].id) : 0n;
  return { rows, unreadable, before: oldest > 0n ? oldest : undefined };
}

export function matchesConnection(row: ConnectionRow, query: string): boolean {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  return [row.peer, row.station, row.remote, row.local, row.path, row.id, row.service, row.change, row.reason,
    row.appStartId, row.stream, row.port?.toString(), ...row.hops.map(hop => hop.id)]
    .some(field => field?.toLowerCase().includes(term));
}
