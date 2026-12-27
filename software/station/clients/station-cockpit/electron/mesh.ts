import type { MessagePortMain } from 'electron';
import { existsSync } from 'node:fs';
import type { Socket } from 'node:net';
import path from 'node:path';

interface NativeClient {
  readonly nodeId: string;
  openStationTunnel(uri: string, options: { openNormfs: true; waitConnected: true }): Promise<{ tunnelId: number; normfsListenAddr: string | null }>;
  closeTunnel(id: number): Promise<unknown>;
  close(): Promise<unknown>;
}

interface Plugin {
  connectTunnel(listenAddr: string | null): Socket;
  parseAddress(uri: string): { nodeId: string; hasKeys: boolean; cleanUri: string };
  deriveAddressFromSeedDir(config: { stateDir: string }): { nodeId: string };
  MeshClient: {
    start(config: {
      stateDir: string;
      listen: string;
      relays: string[];
      tcpRelays: string[];
      communityRelays: boolean;
    }): Promise<NativeClient>;
  };
}

// Bound both incoming allocations and outstanding writes on the local connection.
const MAX_FRAME = 64 * 1024 * 1024;

// A separate 8-byte write can leave the payload waiting for a delayed ACK
// on loopback. Batch both buffers without copying large queue entries.
export function writeFrame(socket: Pick<Socket, 'cork' | 'write' | 'uncork'>, data: Uint8Array): void {
  const header = Buffer.alloc(8);
  header.writeBigUInt64LE(BigInt(data.byteLength));
  socket.cork();
  try {
    socket.write(header);
    socket.write(data);
  } finally {
    socket.uncork();
  }
}

export async function* frames(source: AsyncIterable<Buffer>): AsyncGenerator<Uint8Array> {
  const header = Buffer.alloc(8);
  let frame: Uint8Array | null = null;
  let filled = 0;
  for await (const chunk of source) {
    for (let at = 0; at < chunk.length;) {
      const into = frame ?? header;
      const n = Math.min(chunk.length - at, into.length - filled);
      into.set(chunk.subarray(at, at + n), filled);
      at += n;
      filled += n;
      if (filled < into.length) continue;
      filled = 0;
      if (!frame) {
        const length = header.readBigUInt64LE();
        if (length > MAX_FRAME) throw new Error('Mesh response too large');
        frame = new Uint8Array(Number(length));
        if (frame.length) continue;
      }
      yield frame;
      frame = null;
    }
  }
  if (frame || filled) throw new Error('Truncated Mesh response');
}

interface Tunnel {
  opening: ReturnType<NativeClient['openStationTunnel']>;
  users: number;
}

export class MeshPlugin {
  private readonly loader: string;
  private running?: Promise<NativeClient>;
  private readonly tunnels = new Map<string, Tunnel>();
  private readonly streams = new Set<() => void>();

  constructor(directory: string, private readonly stateDir: string) {
    this.loader = path.join(directory, 'index.cjs');
  }

  get available(): boolean {
    return existsSync(this.loader) && existsSync(path.join(path.dirname(this.loader), 'mesh_napi.node'));
  }

  private plugin(): Plugin {
    return require(this.loader) as Plugin;
  }

  private client(): Promise<NativeClient> {
    const relay = process.env.COCKPIT_MESH_RELAY?.trim() || 'mesh.normacore.dev:443';
    return this.running ??= this.plugin().MeshClient.start({
      stateDir: this.stateDir,
      listen: '0.0.0.0:0',
      relays: [relay],
      tcpRelays: [relay],
      communityRelays: true,
    }).catch((error) => {
      this.running = undefined;
      throw error;
    });
  }

  async nodeId(): Promise<string> {
    // Showing the local Mesh ID should not register Cockpit with a relay.
    if (this.running) return (await this.running).nodeId;
    return this.plugin().deriveAddressFromSeedDir({ stateDir: this.stateDir }).nodeId;
  }

  // Keep the private URI out of the renderer's site model, recents and stream
  // messages. ncmesh retains the authenticated contact in its own state.
  async pair(uri: string): Promise<string> {
    if (typeof uri !== 'string' || !/^ncmesh:\/\/[A-Za-z0-9_-]{4196}$/.test(uri)) {
      throw new Error('Expected a permanent Mesh invite without routing hints.');
    }
    const peer = this.plugin().parseAddress(uri);
    if (!peer.hasKeys || peer.cleanUri !== 'ncmesh://' + peer.nodeId) throw new Error('Invalid Mesh invite.');
    await this.withTunnel(peer.nodeId, uri, async () => {});
    return peer.cleanUri;
  }

  // A station, its cameras and its thermal feeds can share a single peer tunnel.
  private async withTunnel(id: string, uri: string, use: (addr: string | null) => Promise<void>): Promise<void> {
    const client = await this.client();
    const tunnel = this.tunnels.get(id) ?? {
      opening: client.openStationTunnel(uri, { openNormfs: true, waitConnected: true }),
      users: 0,
    };
    this.tunnels.set(id, tunnel);
    tunnel.users++;
    try {
      await use((await tunnel.opening).normfsListenAddr);
    } finally {
      if (--tunnel.users === 0) {
        this.tunnels.delete(id);
        const opened = await tunnel.opening.catch(() => null);
        if (opened) await client.closeTunnel(opened.tunnelId);
      }
    }
  }

  async attach(port: MessagePortMain, uri: string): Promise<void> {
    let socket: Socket | undefined;
    let closed = false;
    const finish = (): void => {
      if (closed) return;
      closed = true;
      this.streams.delete(finish);
      socket?.destroy();
      port.postMessage('close');
      port.close();
    };
    this.streams.add(finish);
    port.on('close', finish);
    port.on('message', ({ data }) => {
      if (!socket || !(data instanceof Uint8Array) || socket.writableLength + data.length > MAX_FRAME) {
        finish();
        return;
      }
      writeFrame(socket, data);
    });
    port.start();
    try {
      if (this.streams.size > 64 || typeof uri !== 'string' || !/^ncmesh:\/\/(?:[A-Za-z0-9_-]{64}|[0-9a-fA-F]{96})$/.test(uri)) return;
      const plugin = this.plugin();
      const peer = plugin.parseAddress(uri);
      if (peer.hasKeys) return;
      await this.withTunnel(peer.nodeId, uri, async (normfsListenAddr) => {
        if (closed) return;
        socket = plugin.connectTunnel(normfsListenAddr);
        socket.once('connect', () => { if (!closed) port.postMessage('open'); });
        for await (const frame of frames(socket)) {
          if (closed) break;
          port.postMessage(frame);
        }
      });
    } catch (error) {
      if (!closed) console.warn('Mesh connection failed:', error instanceof Error ? error.message : 'unavailable');
    } finally {
      finish();
    }
  }

  async close(): Promise<void> {
    for (const stop of this.streams) stop();
    const client = await this.running;
    await client?.close();
  }
}
