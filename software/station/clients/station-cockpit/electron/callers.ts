/**
 * Who calls the agent link: names, kept in memory for a few minutes, for the
 * tray to show. Nothing here decides who may call; the token does that.
 *
 * The MCP server keeps no sessions, so a client is named the one way it names
 * itself, `clientInfo.name` in `initialize`, carried to its later requests by
 * an `Mcp-Session-Id` the link gives in that answer. The id only names: a
 * request without one, or with one the link no longer knows (the console was
 * started again), is answered as before and named by its user agent.
 */
import { randomBytes } from 'node:crypto';
import { CALLERS_RECENT_MS, type AgentCaller } from '../shared/callers';

/** The most names kept by session id: a client opens one a connection, and a few run at once. */
const MOST_SESSIONS = 64;
/** The longest name kept: it is shown in a menu. */
const MOST_NAME = 40;

/** A name as a menu may show it: printable, trimmed, not too long; empty where nothing is left. */
export function nameOf(said: unknown): string {
  if (typeof said !== 'string') {
    return '';
  }
  // oxlint-disable-next-line no-control-regex -- control characters are what is taken out.
  const plain = said.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return plain.length > MOST_NAME ? `${plain.slice(0, MOST_NAME - 1)}…` : plain;
}

/** The product a user agent names first (`claude-code/2.1 (…)` is `claude-code`); empty where it names none. */
export function productOf(userAgent: unknown): string {
  return nameOf(typeof userAgent === 'string' ? (userAgent.trim().split(/[\s/]/)[0] ?? '') : '');
}

/** Names by session id, the latest kept. */
export class Sessions {
  private readonly names = new Map<string, string>();

  /** A new id for a client that called itself `name`. */
  open(name: string): string {
    const id = randomBytes(16).toString('hex');
    this.names.set(id, name);
    while (this.names.size > MOST_SESSIONS) {
      const oldest = this.names.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.names.delete(oldest);
    }
    return id;
  }

  nameOf(id: unknown): string | undefined {
    return typeof id === 'string' ? this.names.get(id) : undefined;
  }
}

/** The callers seen lately and what each is calling, on a clock given to it. */
export class Callers {
  private readonly seen = new Map<string, { lastMs: number; calling: Map<number, string> }>();
  private nextCall = 0;

  constructor(
    private readonly onChange: () => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  /** Notes that `name` was seen, with no call of its own (an MCP client's `initialize` or `tools/list`). */
  saw(name: string): void {
    this.entry(name).lastMs = this.now();
    this.onChange();
  }

  /** Notes that `name` began calling `what`; returns what notes the end. */
  begin(name: string, what: string): () => void {
    const entry = this.entry(name);
    this.nextCall += 1;
    const call = this.nextCall;
    entry.calling.set(call, what);
    entry.lastMs = this.now();
    this.onChange();
    let ended = false;
    return () => {
      if (ended) {
        return;
      }
      ended = true;
      entry.calling.delete(call);
      entry.lastMs = this.now();
      this.onChange();
    };
  }

  /** The callers calling now or seen in the last `CALLERS_RECENT_MS`, those calling first, then the latest seen. */
  recent(): AgentCaller[] {
    const since = this.now() - CALLERS_RECENT_MS;
    const out: AgentCaller[] = [];
    for (const [name, entry] of this.seen) {
      if (entry.calling.size === 0 && entry.lastMs < since) {
        this.seen.delete(name);
        continue;
      }
      out.push({ name, lastMs: entry.lastMs, calling: [...entry.calling.values()] });
    }
    return out.sort((a, b) => Number(b.calling.length > 0) - Number(a.calling.length > 0) || b.lastMs - a.lastMs);
  }

  private entry(name: string): { lastMs: number; calling: Map<number, string> } {
    let entry = this.seen.get(name);
    if (entry === undefined) {
      entry = { lastMs: this.now(), calling: new Map() };
      this.seen.set(name, entry);
    }
    return entry;
  }
}
