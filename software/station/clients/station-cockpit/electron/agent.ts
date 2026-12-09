/**
 * The agent link: a way for an agent outside the console to ask things of the
 * one inside. It is an HTTP endpoint on this machine only, answering two
 * kinds of caller with the same methods:
 *
 *   - `POST /rpc` with `{ method, params }`, answered with JSON, and
 *     `GET /events`, which streams what changes: `scripts/agent.mjs` uses
 *     these. Beside the parameters a call may name the site it is for
 *     (`site`) and say when its change is to be made (`atMs`);
 *   - `POST /mcp`: the methods as tools of the Model Context Protocol, over
 *     its Streamable HTTP transport (`mcp.ts`), for any MCP client;
 *   - `GET /mcp.md`: a Markdown guide to the console, with its API, its MCP
 *     entry and what to read first, for a coding agent on this machine. It
 *     holds no key, and says where the key is kept;
 *   - `GET /agent/<token>`: the same guide with the token in it, for an agent
 *     that cannot read that file, on another machine through a forwarded port.
 *
 * It is on unless the app is started with `COCKPIT_AGENT=0`.
 *
 * Whoever holds the token may call. The token is random, made once and kept
 * in a file only its user may read (`agent.token`), and never written to the
 * console's log: a client's configuration quotes it, and has to keep working
 * from one run to the next, as does the port. The console's own Agent card
 * shows the guide URL that carries the token to the person at the screen to
 * copy; that is the one place the console shows it. The address, the token,
 * both guide URLs and a ready-made MCP entry are written to `agent.json` in
 * the user data. An agent finds them there, as it finds a door where the key
 * was left: `/mcp.md` tells it which door.
 *
 * The link itself decides nothing about what a call does: it carries the call
 * to the console's renderer, which answers it, and carries the answer back.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import type { AgentAnswer } from '../shared/bridge';
import { ANSWER_MS, answerMsOf, METHODS, PANEL_ASK } from '../shared/agent-methods';
import { agentGuide } from './agent-guide';
import { answerAll, callOf, parseError, PROTOCOL_VERSIONS, type Capture, type RpcResponse } from './mcp';
import type { AgentCaller } from '../shared/callers';
import { Callers, nameOf, productOf, Sessions } from './callers';

/** The most a call's body may hold: a layout is a few kilobytes. */
const MOST_BYTES = 1 << 20;
/** The port the link stands on where it is free: the same from one run to the next, so that a client's configuration stays true. */
export const DEFAULT_PORT = 47632;
/** How long to wait for that port where it is taken as the link starts: most often the last console, or a test's, is still closing. */
export const PORT_WAIT_MS = 5_000;
const PORT_TRY_EVERY_MS = 250;
/** Where the token is kept, for whoever configures a client: `agent.json` is written afresh at every start, this stays. */
export const tokenFile = (userData: string): string => join(userData, 'agent.token');

/**
 * How long the console has to answer an MCP message, or a batch of them: as long as the longest of the tools it
 * calls may take (`answerMsOf`, which for a wait follows the time it was asked to last), and the usual time where
 * it calls none.
 */
export function mcpAnswerMs(body: unknown): number {
  const messages = Array.isArray(body) ? body : [body];
  let most = ANSWER_MS;
  for (const message of messages) {
    const asked = message as { method?: unknown; params?: { name?: unknown; arguments?: unknown } | null } | null;
    if (asked?.method === 'tools/call' && typeof asked.params?.name === 'string') {
      const made = callOf(asked.params.name, asked.params.arguments);
      most = Math.max(most, made ? answerMsOf(made.method, made.params) : ANSWER_MS);
    }
  }
  return most;
}

export interface AgentLink {
  url: string;
  token: string;
  port: number;
  /** The MCP endpoint, for a client's configuration. */
  mcp: { type: 'http'; url: string; headers: { Authorization: string } };
  /** The guide URL that carries the token, for an agent that cannot read `agent.json`. */
  guide: string;
  /** The guide URL that holds no key, for a coding agent on this machine: `/mcp.md`. */
  start: string;
  /** Tells whoever waits on events. */
  event(name: string, detail: unknown): void;
  /** Who called lately, and what each is calling now. */
  callers(): AgentCaller[];
  close(): void;
}

export interface AgentLinkOptions {
  /** Where the console keeps its settings: the token is written in a file there. */
  userData: string;
  /**
   * Asks the console and resolves with its answer: `site` is the site a call about one is for, where the call named one,
   * and `atMs` when its change is to be made, where the call said. A rejection is the agent's to see, as words.
   */
  call: (method: string, params: unknown, site?: string, atMs?: unknown) => Promise<AgentAnswer>;
  /** The port to stand on; where it is taken it is waited for a moment (a client's configuration names it), then any free one is, and `agent.json` says which. */
  port?: number;
  /** How long to wait for that port where it is taken; `PORT_WAIT_MS` where not said. */
  portWaitMs?: number;
  /** What the console calls itself, as the MCP server tells a client. */
  server?: { name: string; version: string };
  /** How the console takes a picture of its window, for the `screenshot` tool and `cockpit://screen`; without it both say there is none. */
  capture?: Capture;
  /** Told whenever who calls, or what they call, changes. */
  onCallers?: (callers: AgentCaller[]) => void;
}

/** Where the token is kept, for `scripts/agent.mjs` and any other agent to find. */
export const agentFile = (userData: string): string => join(userData, 'agent.json');

/** A path as a person writes it, `~` for the home folder: a page anything on this machine may read names no user. */
export function asWritten(file: string, home: string = homedir()): string {
  if (home === '' || !file.startsWith(home + sep)) {
    return file;
  }
  return `~/${file.slice(home.length + 1).split(sep).join('/')}`;
}

/**
 * The token, made the first time the link starts and kept after: random, in
 * a file only its user may read.
 */
function tokenOf(userData: string): string {
  const file = tokenFile(userData);
  if (existsSync(file)) {
    const kept = readFileSync(file, 'utf8').trim();
    if (/^[0-9a-f]{48}$/.test(kept)) {
      return kept;
    }
  }
  const token = randomBytes(24).toString('hex');
  mkdirSync(userData, { recursive: true });
  writeFileSync(file, `${token}\n`, { mode: 0o600 });
  return token;
}

function readText(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.byteLength;
      // More than a call ever is: the connection is cut rather than read.
      if (size > MOST_BYTES) {
        reject(new Error('the call is larger than a megabyte'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    request.on('error', reject);
  });
}

/** The JSON of a body; rejected where it is not JSON, with why. */
async function readJson(request: IncomingMessage): Promise<unknown> {
  const text = await readText(request);
  try {
    return JSON.parse(text || 'null');
  } catch {
    throw new Error('the body is not JSON');
  }
}

/** The messages in a body sent as Server-Sent Events, as a client may send them: each event's data is one message. */
async function readEvents(request: IncomingMessage): Promise<unknown> {
  const text = await readText(request);
  const messages: string[] = [];
  for (const event of text.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (data.trim() !== '') {
      messages.push(data);
    }
  }
  if (messages.length === 0) {
    throw new Error('the body holds no event');
  }
  return messages.length === 1 ? JSON.parse(messages[0]!) : messages.map((message) => JSON.parse(message));
}

function send(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = JSON.stringify(body);
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text), 'cache-control': 'no-store', ...headers });
  response.end(text);
}

/** The guide as Markdown: text, never a page that runs anything, and never kept. */
function sendGuide(response: ServerResponse, text: string): void {
  response.writeHead(200, {
    'content-type': 'text/markdown; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  response.end(text);
}

/** Reads one POST's body as MCP messages, as its content type says they are written. */
async function readMcp(request: IncomingMessage): Promise<unknown> {
  const type = request.headers['content-type'] ?? '';
  if (type.includes('text/event-stream')) {
    return readEvents(request);
  }
  if (type.includes('application/json')) {
    return readJson(request);
  }
  // A page in a browser can post a body it could not give a content type: this is refused before the token is even read.
  throw new Error('an MCP message is sent as application/json');
}

/** The protocol version a client says it is speaking after `initialize`, where it says; undefined where it does not. */
const versionOf = (request: IncomingMessage): string | undefined => {
  const said = request.headers['mcp-protocol-version'];
  return typeof said === 'string' && said !== '' ? said : undefined;
};

/** What an MCP body says of its caller: the name it gives in `initialize` (empty where none), and the tools it calls, in order. */
export function mcpSaid(body: unknown): { introduced: string; tools: string[] } {
  let introduced = '';
  const tools: string[] = [];
  for (const message of Array.isArray(body) ? body : [body]) {
    const asked = message as { method?: unknown; params?: { name?: unknown; clientInfo?: { name?: unknown } | null } | null } | null;
    if (asked?.method === 'initialize') {
      introduced = introduced || nameOf(asked.params?.clientInfo?.name);
    } else if (asked?.method === 'tools/call') {
      const tool = nameOf(asked.params?.name);
      if (tool !== '') {
        tools.push(tool);
      }
    }
  }
  return { introduced, tools };
}

export function startAgentLink(options: AgentLinkOptions): Promise<AgentLink> {
  const token = tokenOf(options.userData);
  /** The guide as it is served, with the token and without: made once the port is known. */
  let guideText = '';
  let keylessText = '';
  const sessions = new Sessions();
  const callers = new Callers(() => options.onCallers?.(callers.recent()));
  /** The names this link is reached by, `host:port`: a request that names another came by a name some page made point here. */
  let ownHosts: string[] = [];
  const streams = new Set<ServerResponse>();
  const server: Server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (path === '/mcp.md') {
      // No token is asked: the page holds none. A page in a browser is refused all the same, and so is a request by a name
      // that is not this machine's, as a page that made its own name point here would send: the page says where the key is.
      if (request.headers.origin !== undefined || !ownHosts.includes(request.headers.host ?? '')) {
        send(response, 403, { ok: false, error: { message: 'the link is not for a page in a browser' } });
        return;
      }
      if (request.method !== 'GET') {
        response.writeHead(405, { allow: 'GET', 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        response.end(JSON.stringify({ ok: false, error: { message: 'the guide is read with GET' } }));
        return;
      }
      sendGuide(response, keylessText);
      return;
    }
    if (path === '/agent' || path.startsWith('/agent/')) {
      // The guide carries the token, so a page in a browser that somehow named it is refused as the rest of the link is.
      if (request.headers.origin !== undefined) {
        send(response, 403, { ok: false, error: { message: 'the link is not for a page in a browser' } });
        return;
      }
      // The token may be in the path, where the URL a person pastes carries it, or in the header, as the other routes take it.
      const inPath = path.startsWith('/agent/') ? path.slice('/agent/'.length) : '';
      if (!sameToken(inPath !== '' ? inPath : bearerOf(request))) {
        send(response, 404, { ok: false, error: { message: 'not found' } });
        return;
      }
      if (request.method !== 'GET') {
        response.writeHead(405, { allow: 'GET', 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        response.end(JSON.stringify({ ok: false, error: { message: 'the guide is read with GET' } }));
        return;
      }
      sendGuide(response, guideText);
      return;
    }
    if (!allowed(request)) {
      // Nothing is said of what is here to whoever does not hold the token.
      send(response, 404, { ok: false, error: { message: 'not found' } });
      return;
    }
    if (request.headers.origin !== undefined) {
      // The link is for programs on this machine, not for pages in a browser: a page that reached it, by its name, would be a rebinding attack.
      send(response, 403, { ok: false, error: { message: 'the link is not for a page in a browser' } });
      return;
    }
    if (request.method === 'GET' && path === '/events') {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      response.write(': connected\n\n');
      streams.add(response);
      request.on('close', () => {
        streams.delete(response);
      });
      return;
    }
    if (path === '/mcp') {
      if (request.method !== 'POST') {
        // The server opens no stream of its own and keeps no session: a client that asks for either is told so, and goes on.
        response.writeHead(request.method === 'GET' || request.method === 'DELETE' ? 405 : 404, { allow: 'POST', 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        response.end(JSON.stringify({ ok: false, error: { message: 'MCP is spoken here with POST' } }));
        return;
      }
      void mcpCall(request, response);
      return;
    }
    if (request.method !== 'POST' || path !== '/rpc') {
      send(response, 404, { ok: false, error: { message: 'not found: POST /rpc with { "method", "params" }' } });
      return;
    }
    void rpcCall(request, response);
  });

  /** The token a request carries in its header, or nothing. */
  const bearerOf = (request: IncomingMessage): string => {
    const said = request.headers.authorization ?? '';
    return said.startsWith('Bearer ') ? said.slice(7) : '';
  };
  // Compared in constant time, and only where both are as long as each other: the length is no secret either.
  const sameToken = (given: string): boolean => {
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const allowed = (request: IncomingMessage): boolean => sameToken(bearerOf(request));

  /** `POST /rpc`: one call, one answer. */
  async function rpcCall(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let call: { method: unknown; params: unknown; site?: string; atMs?: unknown };
    try {
      const body = (await readJson(request)) as { method?: unknown; params?: unknown; site?: unknown; atMs?: unknown } | null;
      call = { method: body?.method, params: body?.params };
      // The site a call about one is for travels beside the parameters; where the body names none, the console takes the first site's.
      if (body?.site !== undefined && body?.site !== null) {
        call.site = typeof body.site === 'string' ? body.site : JSON.stringify(body.site);
      }
      // So does the moment a change is to be made at, as it was written: the console says what is wrong with it. Where the body says none, the change is made now.
      if (body?.atMs !== undefined && body?.atMs !== null) {
        call.atMs = body.atMs;
      }
      if (typeof call.method !== 'string') {
        send(response, 400, { ok: false, error: { message: 'a call is { "method": "...", "params": ..., "site"?: "...", "atMs"?: a moment on the console\'s clock }' } });
        return;
      }
    } catch (error) {
      send(response, 400, { ok: false, error: { message: error instanceof Error ? error.message : String(error) } });
      return;
    }
    // What the main process asks the page for itself before a picture of one panel is no method of the link's, and is not
    // carried from here: named on the link, it is refused in the words any name that is no method is.
    if (call.method === PANEL_ASK) {
      send(response, 200, { ok: false, error: { message: `there is no method ${JSON.stringify(call.method)}; the methods are ${Object.keys(METHODS).join(', ')}` } });
      return;
    }
    const waitMs = answerMsOf(call.method, call.params);
    // Named as it names itself, for the tray: `X-Cockpit-Caller`, or its user agent.
    const ended = callers.begin(nameOf(request.headers['x-cockpit-caller']) || productOf(request.headers['user-agent']) || 'RPC client', call.method);
    // A call the console could not carry is answered too, in its words: left to reject, the request was never answered.
    const asked = options.call(call.method, call.params, call.site, call.atMs).catch((error: unknown): AgentAnswer => ({ ok: false, error: { message: error instanceof Error ? error.message : String(error) } }));
    const answered = await Promise.race([asked, late({ ok: false, error: { message: `the console did not answer in ${waitMs / 1000} seconds` } } as AgentAnswer, waitMs)]);
    ended();
    send(response, 200, answered);
  }

  /** `POST /mcp`: the MCP Streamable HTTP transport over the same calls (`mcp.ts`). */
  async function mcpCall(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // After `initialize` a client says which version it took; one this server does not speak is not answered.
    const version = versionOf(request);
    if (version !== undefined && !(PROTOCOL_VERSIONS as readonly string[]).includes(version)) {
      send(response, 400, { jsonrpc: '2.0', id: null, error: { code: -32602, message: `this server speaks MCP ${PROTOCOL_VERSIONS.join(', ')}; not ${version}` } });
      return;
    }
    let body: unknown;
    try {
      body = await readMcp(request);
    } catch (error) {
      send(response, 400, parseError(error instanceof Error ? error.message : String(error)));
      return;
    }
    const batch = Array.isArray(body);
    // Who is calling, for the tray: the name a client gave in `initialize`, carried to its later requests by the session id
    // given in that answer, else its user agent. The id only names; one the link does not know is answered all the same.
    const { introduced, tools } = mcpSaid(body);
    const name = introduced || sessions.nameOf(request.headers['mcp-session-id']) || productOf(request.headers['user-agent']) || 'MCP client';
    const named: Record<string, string> = introduced === '' ? {} : { 'mcp-session-id': sessions.open(name) };
    const ended = tools.length > 0 ? callers.begin(name, tools.join(', ')) : (callers.saw(name), () => {});
    // A console that has not answered in time says so to an agent; an MCP client is told the same, as the protocol's own error.
    const LATE = Symbol('late');
    const waitMs = mcpAnswerMs(body);
    const answered: RpcResponse[] | null | typeof LATE | Error = await Promise.race([
      answerAll(body, options.call, { ...(options.server ?? { name: 'station-cockpit', version: '' }), capture: options.capture }, METHODS).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error)))),
      late(LATE, waitMs),
    ]);
    ended();
    if (answered === LATE || answered instanceof Error) {
      send(response, 500, { jsonrpc: '2.0', id: null, error: { code: -32603, message: answered === LATE ? `the console did not answer in ${waitMs / 1000} seconds` : answered.message } });
      return;
    }
    const answers = answered;
    if (answers === null) {
      // Nothing but notifications came: there is nothing to write back.
      response.writeHead(202, { 'cache-control': 'no-store' });
      response.end();
      return;
    }
    send(response, 200, batch ? answers : (answers[0] as RpcResponse), named);
  }

  /** Resolves with what an agent is told when the console has not answered in `ms` (`what`); the timer must not keep the app alive for it. */
  function late<T>(what: T, ms: number): Promise<T> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve(what);
      }, ms);
      timer.unref?.();
    });
  }

  const listen = (port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      // This machine only: nothing outside it can reach the link, token or no token.
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', reject);
        const at = server.address();
        if (at === null || typeof at === 'string') {
          reject(new Error('the agent link was not given a port'));
          return;
        }
        resolve(at.port);
      });
    });

  return (async () => {
    // The port it stands on is the same from one run to the next where it can be: a client's configuration names it. Where it is
    // taken as this starts, it is most often the last console, or a test's, still closing, and is waited for; held for good, any free one serves.
    const wanted = options.port ?? DEFAULT_PORT;
    /** Stands on `wanted`, trying again until `until` where it is taken, and on any free port after that; any other failure is the caller's. */
    const stand = async (until: number): Promise<number> => {
      try {
        return await listen(wanted);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') {
          throw error;
        }
        if (Date.now() >= until) {
          return listen(0);
        }
        await new Promise((done) => setTimeout(done, PORT_TRY_EVERY_MS));
        return stand(until);
      }
    };
    const port = await stand(Date.now() + (options.portWaitMs ?? PORT_WAIT_MS));
    const url = `http://127.0.0.1:${port}`;
    const guide = `${url}/agent/${token}`;
    const start = `${url}/mcp.md`;
    const mcp = { type: 'http' as const, url: `${url}/mcp`, headers: { Authorization: `Bearer ${token}` } };
    const file = agentFile(options.userData);
    ownHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    // The guide says the same methods the server answers: made once the address is known, and served as it is.
    const said = options.server ?? { name: 'station-cockpit', version: '' };
    guideText = agentGuide({ url, key: { token }, server: said });
    keylessText = agentGuide({ url, key: { file: asWritten(file) }, server: said });
    mkdirSync(options.userData, { recursive: true });
    writeFileSync(file, JSON.stringify({ url, token, guide, start, mcp }), { mode: 0o600 });
    return {
      url,
      token,
      port,
      mcp,
      guide,
      start,
      callers: () => callers.recent(),
      event: (name: string, detail: unknown) => {
        const line = `event: ${name}\ndata: ${JSON.stringify(detail)}\n\n`;
        for (const stream of streams) {
          stream.write(line);
        }
      },
      close: () => {
        for (const stream of streams) {
          stream.end();
        }
        streams.clear();
        server.close();
        // Written afresh at every start: what is left behind opens nothing while nothing listens.
        if (existsSync(file)) {
          unlinkSync(file);
        }
      },
    } satisfies AgentLink;
  })();
}
