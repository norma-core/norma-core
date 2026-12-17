import type { NormFsClient } from './normfs';
import { normfs } from './proto.js';
import { CONNECTIONS_QUEUE, decodeConnection, type ConnectionRow } from './connections';

const { Kind } = normfs.connections;
type Client = Pick<NormFsClient, 'readLastEntry' | 'read'>;
type Listener = () => void;

interface FeedState {
  count?: number;
  live?: { rows: ConnectionRow[]; updated: number };
  recent?: ConnectionRow[];
  error?: boolean;
}

class ConnectionList {
  private start?: ConnectionRow;
  private active = new Map<string, ConnectionRow>();
  private peers: ConnectionRow[] = [];
  private sockets: ConnectionRow[] = [];

  apply(row: ConnectionRow) {
    if (row.started) {
      this.start = row;
      this.active.clear();
      this.peers = [];
      this.sockets = [];
      return;
    }
    // A restart in the same second can reuse app_start_id.
    if (this.start?.entry !== row.startupEntry || this.start.appStartId !== row.appStartId) {
      throw new Error('Connection event belongs to a different startup');
    }
    if (row.kind === Kind.CK_DISCONNECTED) {
      this.active.delete(row.id);
      if (row.session && row.peer) {
        this.peers = [row, ...this.peers.filter(item => item.peer !== row.peer)].slice(0, 8);
      } else if (!row.peer) {
        // A burst of HTTP requests must leave the last peer disconnect visible.
        this.sockets = [row, ...this.sockets].slice(0, 6);
      }
    } else {
      // Preserve the actual open time across a wall clock correction.
      const first = this.active.get(row.id);
      this.active.set(row.id, first ? { ...row, time: first.time } : row);
      if (row.session) this.peers = this.peers.filter(item => item.peer !== row.peer);
    }
  }

  state(count: number): FeedState {
    if (this.active.size !== count) return { count, error: true };
    const groups = new Map<string, ConnectionRow[]>();
    const sockets: ConnectionRow[] = [];
    for (const row of this.active.values()) {
      if (!row.peer) {
        sockets.push(row);
        continue;
      }
      const group = groups.get(row.peer) ?? [];
      if (row.session) group.unshift(row);
      else group.push(row);
      groups.set(row.peer, group);
    }
    const rows = [...groups.values()].flat().concat(sockets);
    const recent = this.peers.filter(row => !groups.has(row.peer!)).concat(this.sockets);
    return { count, live: { rows, updated: Date.now() }, recent };
  }
}

// NormFS follows a queue until the socket closes. Own a single follow per
// socket so revisiting Connections never creates duplicate subscriptions.
export class ConnectionFeed {
  private state: FeedState = {};
  private listeners = new Set<Listener>();
  private views = 0;
  private session?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private client: Client) {}

  getCount = () => this.state.count;
  getState = () => this.state;

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  subscribeList = (listener: Listener) => {
    const unsubscribe = this.subscribe(listener);
    this.views++;
    if (this.timer && this.session) {
      clearTimeout(this.timer);
      this.timer = undefined;
      void this.readTail(this.session.signal);
    }
    return () => {
      this.views--;
      unsubscribe();
    };
  };

  open() {
    this.close();
    this.session = new AbortController();
    void this.readTail(this.session.signal);
  }

  close() {
    this.session?.abort();
    this.session = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.publish({});
  }

  private publish(state: FeedState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private schedule(signal: AbortSignal) {
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!signal.aborted) void this.readTail(signal);
    }, 3_000);
  }

  private async readTail(signal: AbortSignal) {
    if (signal.aborted) return;
    if (document.hidden) {
      this.schedule(signal);
      return;
    }
    try {
      const entry = await this.client.readLastEntry(CONNECTIONS_QUEUE);
      if (signal.aborted) return;
      const tail = decodeConnection(entry);
      this.publish({ count: tail.activeCount });
      if (this.views) this.follow(signal, tail);
      else this.schedule(signal);
    } catch {
      if (signal.aborted) return;
      this.publish({ error: true });
      this.schedule(signal);
    }
  }

  private follow(signal: AbortSignal, tail: ConnectionRow) {
    const list = new ConnectionList();
    const stream = this.client.read(CONNECTIONS_QUEUE, tail.startupOffset, normfs.OffsetType.OT_ABSOLUTE, 0);
    const retry = () => {
      if (signal.aborted) return;
      this.publish({ error: true });
      this.schedule(signal);
    };
    stream.addEventListener('error', retry, { once: true, signal });
    stream.addEventListener('end', retry, { once: true, signal });
    stream.addEventListener('data', event => {
      if (signal.aborted) return;
      const response = (event as CustomEvent<normfs.IReadResponse>).detail;
      try {
        if (!response.id?.raw || !response.data) throw new Error('Empty connection entry');
        const row = decodeConnection({ id: response.id.raw, data: response.data });
        list.apply(row);
        // Earlier events reconstruct the list. Keep the counter at the latest
        // known value until replay catches up to the original tail.
        if (row.entry >= tail.entry) this.publish(list.state(row.activeCount));
      } catch {
        this.publish({ error: true });
      }
    }, { signal });
  }
}
