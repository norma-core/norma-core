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
import type { ConsoleStamp } from './console-stamp.ts';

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
  /**
   * When the change a call asks for is to be made, as the caller wrote it: a
   * moment on the console's clock, in milliseconds since the epoch. Absent
   * where the call said none, and the change is made now. It travels beside
   * the parameters, never in them; the renderer says what is wrong with it.
   */
  atMs?: unknown;
}

/**
 * What a call is answered: a result, or what was wrong in words. `console`
 * says when the answer is and what state it shows; it is there with every
 * answer the console itself gave, a refusal too, and absent only where the
 * main process answered for a console that could not (no window, no answer
 * in time).
 */
export type AgentAnswer = ({ ok: true; result: unknown } | { ok: false; error: { message: string; problems?: string[] } }) & { console?: ConsoleStamp };

export interface CockpitAgent {
  /** A call from an agent, for the renderer to answer with `reply`. Returns what stops listening. */
  onCall(handler: (call: AgentCall) => void): () => void;
  reply(id: number, answer: AgentAnswer): void;
  /** Tells whoever waits on the link's events that something happened. */
  event(name: string, detail: unknown): void;
}

/**
 * Where the agent link is, as the page shows it. `start` is the guide that
 * holds no key, what a person gives a coding agent on this machine; `guide`
 * and `mcp` carry the token: the guide URL for an agent that cannot read the
 * key's file, and the MCP entry a client's configuration has.
 */
export interface AgentLinkInfo {
  state: 'starting' | 'on' | 'off' | 'failed';
  /** The link's address, without a path. */
  url?: string;
  /** The guide that holds no key and says where it is kept (`/mcp.md`), for a coding agent on this machine. */
  start?: string;
  /** The guide that carries the token, for an agent that cannot read the key's file. */
  guide?: string;
  /** The MCP endpoint and the header a client needs; it carries the token. */
  mcp?: { type: 'http'; url: string; headers: { Authorization: string } };
  /** Why the link is off or could not start. */
  problem?: string;
}

export interface CockpitBridge {
  /** Changes when a field is added, removed or changes meaning. */
  version: 6;
  /** `darwin`, `win32` or `linux`. */
  platform: string;
  /** Chromium version the renderer runs on. */
  chrome: string;
  electron: string;
  /** Tells the page of stations to open as sites, where the app is launched again with any; returns what stops listening. */
  openSites?(handler: (addresses: string[]) => void): () => void;
  /** Tells the page where the agent link is, and when it changes; returns what stops listening. */
  onAgentLink?(handler: (info: AgentLinkInfo) => void): () => void;
  /** Tells the page whether the window is full screen, at once and when it changes; returns what stops listening. */
  onFullScreen?(handler: (full: boolean) => void): () => void;
  /** Present only where the link was started. */
  agent?: CockpitAgent;
}
