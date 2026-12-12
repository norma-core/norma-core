/** What the Electron preload exposes. Keep in step with shared/bridge.ts. */
interface AgentCall {
  id: number;
  method: string;
  params: unknown;
  /** The site a call about one is for, by its id; absent where the call named none, which is the first site's. */
  site?: string;
  /** When the change a call asks for is to be made, as the caller wrote it; absent where the call said none. */
  atMs?: unknown;
}

type AgentAnswer = { ok: true; result: unknown } | { ok: false; error: { message: string; problems?: string[] } };

interface CockpitAgent {
  onCall(handler: (call: AgentCall) => void): () => void;
  reply(id: number, answer: AgentAnswer): void;
  event(name: string, detail: unknown): void;
  /** Whether the window can be seen (shown, and not minimised), at once and when it changes. */
  onSeen(handler: (seen: boolean) => void): () => void;
  /** Who has called the link lately, at once and when it changes. */
  onCallers(handler: (callers: import('../shared/callers.ts').AgentCaller[]) => void): () => void;
}

interface CockpitTray {
  publish(picture: import('../shared/tray.ts').TrayPicture): void;
  onAction(handler: (action: import('../shared/tray.ts').TrayAction) => void): () => void;
}

/**
 * Where the agent link is, as the page shows it. `guide` and `mcp` carry the
 * token: the guide URL is what a person pastes into a coding agent's chat.
 */
interface AgentLinkInfo {
  state: 'starting' | 'on' | 'off' | 'failed';
  url?: string;
  start?: string;
  guide?: string;
  mcp?: { type: 'http'; url: string; headers: { Authorization: string } };
  problem?: string;
}

interface MeshStationTunnel {
  wsUrl: string;
  webUrl: string;
  label: string;
  cleanUri: string;
  nodeId: string;
}

interface CockpitBridge {
  version: 7;
  platform: string;
  chrome: string;
  electron: string;
  /** Tells the page of stations to open as sites, where the app is launched again with any; returns what stops listening. */
  openSites?(handler: (addresses: string[]) => void): () => void;
  /** Tells the page where the agent link is, and when it changes; returns what stops listening. */
  onAgentLink?(handler: (info: AgentLinkInfo) => void): () => void;
  /** Tells the page whether the window is full screen, at once and when it changes; returns what stops listening. */
  onFullScreen?(handler: (full: boolean) => void): () => void;
  /** Opens or reuses an encrypted local loopback tunnel to a `mesh://` station. */
  openMeshStation?(uri: string): Promise<MeshStationTunnel>;
  /** Releases a `mesh://` station tunnel when its site disconnects. */
  closeMeshStation?(nodeIdOrUri: string): void;
  /** Present only where the agent link is on: always, unless the app is started with `COCKPIT_AGENT=0`. */
  agent?: CockpitAgent;
  /** Present with the agent link: the tray comes with it. */
  tray?: CockpitTray;
}

interface Window {
  cockpit?: CockpitBridge;
}
