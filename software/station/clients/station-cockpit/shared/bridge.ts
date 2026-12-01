/**
 * The one object the Electron main process exposes to the renderer. It is
 * read-only and, as a rule, carries no capabilities: the renderer talks to
 * stations by itself, over WebSocket.
 *
 * Where the agent link is on (always, unless the app is started with
 * `COCKPIT_AGENT=0`), it carries the renderer's
 * half of that too, and nothing more: a call arrives from the main process,
 * its answer goes back, and an event goes out to whoever is waiting for one.
 * The main process decides who may call; the renderer only answers.
 */
export interface AgentCall {
  id: number;
  method: string;
  params: unknown;
  /**
   * The site a call about one is for, by its id; absent where the call named
   * none, which is the first site's. A site is a station with its own bench
   * and recording. It travels beside the parameters, never in them.
   */
  site?: string;
}

export type AgentAnswer = { ok: true; result: unknown } | { ok: false; error: { message: string; problems?: string[] } };

export interface CockpitAgent {
  /** A call from an agent, for the renderer to answer with `reply`. Returns what stops listening. */
  onCall(handler: (call: AgentCall) => void): () => void;
  reply(id: number, answer: AgentAnswer): void;
  /** Tells whoever waits on the link's events that something happened. */
  event(name: string, detail: unknown): void;
}

export interface CockpitBridge {
  /** Changes when a field is added, removed or changes meaning. */
  version: 3;
  /** `darwin`, `win32` or `linux`. */
  platform: string;
  /** Chromium version the renderer runs on. */
  chrome: string;
  electron: string;
  /** Tells the page of stations to open as sites, where the app is launched again with any; returns what stops listening. */
  openSites?(handler: (addresses: string[]) => void): () => void;
  /** Present only where the link was started. */
  agent?: CockpitAgent;
}
