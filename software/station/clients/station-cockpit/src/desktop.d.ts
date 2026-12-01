/** What the Electron preload exposes. Keep in step with shared/bridge.ts. */
interface AgentCall {
  id: number;
  method: string;
  params: unknown;
  /** The site a call about one is for, by its id; absent where the call named none, which is the first site's. */
  site?: string;
}

type AgentAnswer = { ok: true; result: unknown } | { ok: false; error: { message: string; problems?: string[] } };

interface CockpitAgent {
  onCall(handler: (call: AgentCall) => void): () => void;
  reply(id: number, answer: AgentAnswer): void;
  event(name: string, detail: unknown): void;
}

interface CockpitBridge {
  version: 3;
  platform: string;
  chrome: string;
  electron: string;
  /** Tells the page of stations to open as sites, where the app is launched again with any; returns what stops listening. */
  openSites?(handler: (addresses: string[]) => void): () => void;
  /** Present only where the agent link is on: always, unless the app is started with `COCKPIT_AGENT=0`. */
  agent?: CockpitAgent;
}

interface Window {
  cockpit?: CockpitBridge;
}
