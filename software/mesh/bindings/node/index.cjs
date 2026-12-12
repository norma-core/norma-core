'use strict';

const fs = require('node:fs');
const path = require('node:path');

function candidateLibNames() {
  if (process.platform === 'darwin') {
    return ['mesh_napi.node', 'libmesh_napi.dylib'];
  }
  if (process.platform === 'win32') {
    return ['mesh_napi.node', 'mesh_napi.dll'];
  }
  return ['mesh_napi.node', 'libmesh_napi.so'];
}

function resolveNativeAddonPath(explicitPath) {
  if (explicitPath) {
    const abs = path.resolve(explicitPath);
    if (!fs.existsSync(abs)) {
      throw new Error(`mesh-napi native addon not found at ${abs}`);
    }
    return abs;
  }
  if (process.env.MESH_NAPI_PATH) {
    const abs = path.resolve(process.env.MESH_NAPI_PATH);
    if (fs.existsSync(abs)) {
      return abs;
    }
    throw new Error(`MESH_NAPI_PATH points to missing file: ${abs}`);
  }

  const names = candidateLibNames();
  const repoRoot = path.resolve(__dirname, '..', '..', '..', '..');
  const searchDirs = [
    __dirname,
    typeof process.resourcesPath === 'string' ? process.resourcesPath : null,
    path.join(repoRoot, 'target', 'release'),
    path.join(repoRoot, 'target', 'debug'),
  ].filter(Boolean);

  for (const dir of searchDirs) {
    for (const name of names) {
      const full = path.join(dir, name);
      if (fs.existsSync(full)) {
        return full;
      }
    }
  }

  throw new Error(
    `mesh-napi native addon not found (searched ${searchDirs.join(', ')}); build it with 'cargo build --release -p mesh-napi'`,
  );
}

let cachedNative = null;

function loadNativeAddon(explicitPath) {
  if (cachedNative && !explicitPath) {
    return cachedNative;
  }
  const addonPath = resolveNativeAddonPath(explicitPath);
  const mod = { exports: {} };
  process.dlopen(mod, addonPath);
  if (!explicitPath) {
    cachedNative = mod.exports;
  }
  return mod.exports;
}

function parseAddress(uri) {
  const native = loadNativeAddon();
  return JSON.parse(native.parseAddressJson(String(uri)));
}

function deriveAddressFromSeedDir(options) {
  const native = loadNativeAddon();
  return JSON.parse(native.deriveAddressFromSeedDirJson(JSON.stringify(options)));
}

function deriveAddressFromPublicKey(options) {
  const native = loadNativeAddon();
  return JSON.parse(native.deriveAddressFromPublicKeyJson(JSON.stringify(options)));
}

async function startLocalRelay(listenAddr = '127.0.0.1:0') {
  const native = loadNativeAddon();
  const started = JSON.parse(await native.startLocalRelayJson(String(listenAddr)));
  return {
    relayId: started.relayId,
    listenAddr: started.listenAddr,
    async stop() {
      return JSON.parse(await native.stopLocalRelayJson(String(started.relayId)));
    },
  };
}

class MeshClient {
  #native;
  #clientId;
  #info;
  #closed = false;

  constructor(native, started) {
    this.#native = native;
    this.#clientId = started.clientId;
    this.#info = {
      nodeId: started.nodeId,
      shortPrefix: started.shortPrefix,
      overlayIpv6: started.overlayIpv6,
      listenAddr: started.listenAddr,
      shareableUri: started.shareableUri,
    };
  }

  static async start(config, addonPath) {
    if (!config || typeof config.stateDir !== 'string' || config.stateDir.trim() === '') {
      throw new Error('MeshClient.start requires { stateDir: string }');
    }
    const native = loadNativeAddon(addonPath);
    const started = JSON.parse(await native.startClientJson(JSON.stringify(config)));
    return new MeshClient(native, started);
  }

  get info() {
    return { ...this.#info };
  }

  get nodeId() {
    return this.#info.nodeId;
  }

  get shareableUri() {
    return this.#info.shareableUri;
  }

  get isClosed() {
    return this.#closed;
  }

  async createInvite(options = {}) {
    return JSON.parse(
      await this.#native.createInviteJson(
        JSON.stringify({
          clientId: this.#clientId,
          ttlSecs: options.ttlSecs,
          singleUse: options.singleUse,
          includeRelays: options.includeRelays,
        }),
      ),
    );
  }

  async openStationTunnel(uri, options = {}) {
    return JSON.parse(
      await this.#native.openTunnelJson(
        JSON.stringify({
          clientId: this.#clientId,
          uri: String(uri),
          openNormfs: Boolean(options.openNormfs),
          waitConnected: Boolean(options.waitConnected),
          connectTimeoutMs: options.connectTimeoutMs,
          maxConnections: options.maxConnections,
        }),
      ),
    );
  }

  async closeTunnel(target) {
    return JSON.parse(
      await this.#native.closeTunnelJson(
        JSON.stringify({
          clientId: this.#clientId,
          target: String(target),
        }),
      ),
    );
  }

  async peerStatuses() {
    return JSON.parse(
      await this.#native.peerStatusesJson(JSON.stringify({ clientId: this.#clientId })),
    );
  }

  async startEchoListener(port) {
    return JSON.parse(
      await this.#native.startEchoListenerJson(
        JSON.stringify({
          clientId: this.#clientId,
          port: Number(port),
        }),
      ),
    );
  }

  async close() {
    if (this.#closed) {
      return { closed: false };
    }
    this.#closed = true;
    return JSON.parse(
      await this.#native.closeClientJson(JSON.stringify({ clientId: this.#clientId })),
    );
  }
}

module.exports = {
  MeshClient,
  parseAddress,
  deriveAddressFromSeedDir,
  deriveAddressFromPublicKey,
  startLocalRelay,
  resolveNativeAddonPath,
  loadNativeAddon,
};
