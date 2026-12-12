export interface ParsedMeshAddress {
  uri: string;
  cleanUri: string;
  nodeId: string;
  shortPrefix: string;
  label: string;
  name: string | null;
  overlayIpv6: string;
  relays: string[];
  tcpRelays: string[];
  directAddrs: string[];
  hasInvite: boolean;
}

export interface DerivedMeshIdentity extends ParsedMeshAddress {
  publicKeyB64Url: string;
}

export interface DeriveFromSeedOptions {
  stateDir: string;
  seedDir?: string;
  name?: string;
  relays?: string[];
  tcpRelays?: string[];
  directAddrs?: string[];
}

export interface DeriveFromPublicKeyOptions {
  publicKeyB64Url: string;
  name?: string;
  relays?: string[];
  tcpRelays?: string[];
  directAddrs?: string[];
}

export interface MeshClientConfig {
  stateDir: string;
  seedDir?: string;
  name?: string;
  listen?: string;
  relays?: string[];
  tcpRelays?: string[];
  useDefaultRelays?: boolean;
  allowIds?: string[];
  openPeers?: boolean;
  maxPeers?: number;
  autoUpgradeDirect?: boolean;
}

export interface MeshClientInfo {
  nodeId: string;
  shortPrefix: string;
  overlayIpv6: string;
  listenAddr: string;
  shareableUri: string;
}

export interface CreateInviteOptions {
  ttlSecs?: number;
  singleUse?: boolean;
  includeRelays?: boolean;
}

export interface OpenStationTunnelOptions {
  openNormfs?: boolean;
  waitConnected?: boolean;
  connectTimeoutMs?: number;
  maxConnections?: number;
}

export interface MeshTunnelInfo {
  tunnelId: number;
  nodeId: string;
  shortPrefix: string;
  label: string;
  cleanUri: string;
  webListenAddr: string;
  wsUrl: string;
  webUrl: string;
  normfsListenAddr: string | null;
}

export interface MeshPeerStatus {
  peerId: string;
  shortPrefix: string;
  connected: boolean;
  isInitiator: boolean;
  floor: number;
  transport: string;
}

export interface LocalRelayHandle {
  relayId: number;
  listenAddr: string;
  stop(): Promise<{ stopped: boolean }>;
}

export declare function parseAddress(uri: string): ParsedMeshAddress;
export declare function deriveAddressFromSeedDir(options: DeriveFromSeedOptions): DerivedMeshIdentity;
export declare function deriveAddressFromPublicKey(options: DeriveFromPublicKeyOptions): ParsedMeshAddress;
export declare function startLocalRelay(listenAddr?: string): Promise<LocalRelayHandle>;
export declare function resolveNativeAddonPath(explicitPath?: string): string;

export declare class MeshClient {
  static start(config: MeshClientConfig, addonPath?: string): Promise<MeshClient>;
  readonly info: MeshClientInfo;
  readonly nodeId: string;
  readonly shareableUri: string;
  readonly isClosed: boolean;
  createInvite(options?: CreateInviteOptions): Promise<ParsedMeshAddress>;
  openStationTunnel(uri: string, options?: OpenStationTunnelOptions): Promise<MeshTunnelInfo>;
  closeTunnel(target: string | number): Promise<{ closed: boolean }>;
  peerStatuses(): Promise<MeshPeerStatus[]>;
  startEchoListener(port: number): Promise<{ listeningPort: number }>;
  close(): Promise<{ closed: boolean }>;
}
