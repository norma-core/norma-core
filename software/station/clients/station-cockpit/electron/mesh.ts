import { existsSync } from 'node:fs';
import path from 'node:path';
import type { MeshStationTunnel } from '../shared/bridge';

export const MESH_RELAY_FLAG = '--mesh-relay';
export const MESH_RELAYS_ENV = 'COCKPIT_MESH_RELAYS';
export const MESH_DEFAULT_RELAYS_ENV = 'COCKPIT_MESH_DEFAULT_RELAYS';

export interface NativeMeshAddon {
  startClientJson(configJson: string): Promise<string>;
  openTunnelJson(argsJson: string): Promise<string>;
  closeTunnelJson(argsJson: string): Promise<string>;
  closeClientJson(argsJson: string): Promise<string>;
}

interface StartedClientJson {
  clientId: number;
  nodeId: string;
  shortPrefix: string;
  shareableUri: string;
}

interface OpenedTunnelJson {
  tunnelId: number;
  nodeId: string;
  shortPrefix: string;
  label: string;
  cleanUri: string;
  webListenAddr: string;
  wsUrl: string;
  webUrl: string;
}

export function meshRelaysIn(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): string[] {
  const relays: string[] = [];
  const push = (value: string): void => {
    const trimmed = value.trim();
    if (trimmed !== '' && !relays.includes(trimmed)) {
      relays.push(trimmed);
    }
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === MESH_RELAY_FLAG) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        push(next);
      }
    } else if (arg.startsWith(`${MESH_RELAY_FLAG}=`)) {
      push(arg.slice(MESH_RELAY_FLAG.length + 1));
    }
  }
  for (const part of (env[MESH_RELAYS_ENV] ?? '').split(',')) {
    push(part);
  }
  return relays;
}

function candidateAddonNames(platform: NodeJS.Platform = process.platform): string[] {
  if (platform === 'darwin') {
    return ['mesh_napi.node', 'libmesh_napi.dylib'];
  }
  if (platform === 'win32') {
    return ['mesh_napi.node', 'mesh_napi.dll'];
  }
  return ['mesh_napi.node', 'libmesh_napi.so'];
}

export function loadDefaultNativeMeshAddon(): NativeMeshAddon {
  const explicit = process.env.MESH_NAPI_PATH;
  if (explicit) {
    const abs = path.resolve(explicit);
    if (!existsSync(abs)) {
      throw new Error(`MESH_NAPI_PATH points to a missing file: ${abs}`);
    }
    const mod = { exports: {} as NativeMeshAddon };
    process.dlopen(mod, abs);
    return mod.exports;
  }

  // From dist-electron/electron/mesh.js -> repo root is 5 levels up.
  const cockpitRoot = path.resolve(__dirname, '..', '..');
  const repoRoot = path.resolve(cockpitRoot, '..', '..', '..', '..');
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const dirs = [
    typeof resourcesPath === 'string' ? resourcesPath : null,
    path.join(repoRoot, 'software', 'mesh', 'bindings', 'node'),
    path.join(repoRoot, 'target', 'release'),
    path.join(repoRoot, 'target', 'debug'),
  ].filter((d): d is string => d !== null);

  for (const dir of dirs) {
    for (const name of candidateAddonNames()) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) {
        const mod = { exports: {} as NativeMeshAddon };
        process.dlopen(mod, candidate);
        return mod.exports;
      }
    }
  }

  throw new Error(
    "Native mesh-napi library not found; build it with 'cargo build --release -p mesh-napi' or set MESH_NAPI_PATH.",
  );
}

export class CockpitMeshManager {
  private readonly loadAddon: () => NativeMeshAddon;
  private readonly getStateDir: () => string;
  private readonly relays: string[];
  private readonly useDefaultRelays: boolean;
  private addon: NativeMeshAddon | null = null;
  private clientPromise: Promise<StartedClientJson> | null = null;
  private readonly refCounts = new Map<string, number>();
  private closing = false;

  constructor(options: {
    getStateDir: () => string;
    relays?: string[];
    useDefaultRelays?: boolean;
    loadAddon?: () => NativeMeshAddon;
  }) {
    this.getStateDir = options.getStateDir;
    this.relays = options.relays ?? [];
    this.useDefaultRelays = options.useDefaultRelays ?? false;
    this.loadAddon = options.loadAddon ?? loadDefaultNativeMeshAddon;
  }

  private ensureClient(): Promise<StartedClientJson> {
    if (this.closing) {
      return Promise.reject(new Error('Cockpit is shutting down'));
    }
    if (this.clientPromise) {
      return this.clientPromise;
    }
    try {
      this.addon = this.loadAddon();
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    const addon = this.addon;
    const configJson = JSON.stringify({
      stateDir: this.getStateDir(),
      name: 'cockpit',
      listen: '0.0.0.0:0',
      relays: this.relays,
      useDefaultRelays: this.useDefaultRelays,
    });
    this.clientPromise = addon
      .startClientJson(configJson)
      .then((raw) => JSON.parse(raw) as StartedClientJson)
      .catch((err) => {
        this.clientPromise = null;
        throw err;
      });
    return this.clientPromise;
  }

  async openStation(uri: string): Promise<MeshStationTunnel> {
    const client = await this.ensureClient();
    const addon = this.addon!;
    const raw = await addon.openTunnelJson(
      JSON.stringify({
        clientId: client.clientId,
        uri,
        openNormfs: false,
        waitConnected: false,
        maxConnections: 32,
      }),
    );
    const opened = JSON.parse(raw) as OpenedTunnelJson;
    this.refCounts.set(opened.nodeId, (this.refCounts.get(opened.nodeId) ?? 0) + 1);
    return {
      wsUrl: opened.wsUrl,
      webUrl: opened.webUrl,
      label: opened.label,
      cleanUri: opened.cleanUri,
      nodeId: opened.nodeId,
    };
  }

  async releaseStation(nodeIdOrUri: string): Promise<void> {
    if (this.closing || !this.clientPromise || !this.addon) {
      return;
    }
    const key = nodeIdOrUri.trim();
    if (!key) {
      return;
    }
    const count = this.refCounts.get(key) ?? 0;
    if (count > 1) {
      this.refCounts.set(key, count - 1);
      return;
    }
    this.refCounts.delete(key);
    try {
      const client = await this.clientPromise;
      await this.addon.closeTunnelJson(
        JSON.stringify({
          clientId: client.clientId,
          target: key,
        }),
      );
    } catch {
      // Ignore release errors during disconnect/teardown.
    }
  }

  async closeAll(): Promise<void> {
    this.closing = true;
    this.refCounts.clear();
    const pending = this.clientPromise;
    const addon = this.addon;
    this.clientPromise = null;
    this.addon = null;
    if (!pending || !addon) {
      return;
    }
    try {
      const client = await pending;
      await addon.closeClientJson(JSON.stringify({ clientId: client.clientId }));
    } catch {
      // Ignore shutdown errors.
    }
  }
}
