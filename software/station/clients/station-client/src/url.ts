export interface StationEndpoint {
  /** WebSocket URL of the station's NormFS endpoint. */
  url: string;
  host: string;
  port: number;
  secure: boolean;
  /** Short name for lists, such as `robot.local:8889`. */
  label: string;
}

export interface MeshStationAddress {
  /** Canonical `mesh://...` URI (including `?invite=...` when supplied). */
  uri: string;
  /** Shareable `mesh://...` URI stripped of any `invite=` secret for safe persistence in storage or logs. */
  cleanUri: string;
  /** Canonical 64-character base64url `NodeId` (`SHA-384("mesh-user-id-v1" || pk)`). */
  nodeId: string;
  /** 6-character prefix of `nodeId`. */
  shortPrefix: string;
  /** Qualified display label (`dogzilla#Ab3x9Q` or `Ab3x9Q`). */
  label: string;
  /** Optional sanitized `#name` fragment. */
  name: string | null;
  relays: string[];
  tcpRelays: string[];
  directAddrs: string[];
  hasInvite: boolean;
}

export class InvalidStationAddress extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidStationAddress';
  }
}

const DEFAULT_PORT = 8889;
const API_PATH = '/api';
const SCHEMES = ['ws:', 'wss:', 'http:', 'https:'];

/**
 * The port typed in the address, where one was: a URL drops a port that is the
 * scheme's default (`ws://host:80`, `wss://host:443`), and the station default
 * is not the scheme's, so it has to be read from the text.
 */
function typedPortOf(text: string): number | null {
  const withoutScheme = text.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const authority = withoutScheme.split(/[/?#]/, 1)[0] ?? '';
  // The last colon before the end names a port; an IPv6 address without one ends in its own digits after a bracket.
  const match = /:(\d+)$/.exec(authority);
  return match ? Number(match[1]) : null;
}

/**
 * Accepts what people actually type for a station: `robot.local`,
 * `robot.local:9000`, `10.0.0.5`, the viewer's `http://robot.local:8889`, or a
 * full `ws://` / `wss://` URL.
 */
export function parseStationAddress(input: string): StationEndpoint {
  const text = input.trim();
  if (!text) {
    throw new InvalidStationAddress('Enter the station address.');
  }
  if (/\s/.test(text)) {
    throw new InvalidStationAddress('The station address contains a space.');
  }

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  const typedPort = typedPortOf(text);
  let url: URL;
  try {
    url = new URL(hasScheme ? text : `ws://${text}`);
  } catch {
    throw new InvalidStationAddress(`"${text}" is not a station address.`);
  }

  const secure = url.protocol === 'wss:' || url.protocol === 'https:';
  if (!SCHEMES.includes(url.protocol)) {
    throw new InvalidStationAddress(`"${url.protocol}//" is not supported; use ws:// or wss://.`);
  }
  if (!url.hostname) {
    throw new InvalidStationAddress(`"${text}" has no host.`);
  }
  if (url.username || url.password) {
    throw new InvalidStationAddress('Do not put credentials in the station address.');
  }

  url.protocol = secure ? 'wss:' : 'ws:';
  // A bare address means the station default, not the scheme's default; a port that was typed is kept even where the URL would drop it.
  if (!url.port && !secure && typedPort === null) {
    url.port = String(DEFAULT_PORT);
  }
  url.pathname = url.pathname === '' || url.pathname === '/' ? API_PATH : url.pathname.replace(/\/+$/, '');
  url.hash = '';

  const defaultPort = secure ? '443' : String(DEFAULT_PORT);
  const labelPort = typedPort ?? (url.port === '' ? null : Number(url.port));
  return {
    url: url.toString(),
    host: url.hostname,
    port: typedPort ?? Number(url.port || defaultPort),
    secure,
    label: labelPort !== null && labelPort !== Number(defaultPort) ? `${url.hostname}:${labelPort}` : url.hostname,
  };
}

/** The station's web interface, for opening in a browser. */
export function toWebUrl(endpoint: StationEndpoint): string {
  const url = new URL(endpoint.url);
  url.protocol = endpoint.secure ? 'https:' : 'http:';
  url.pathname = '/';
  url.search = '';
  return url.toString();
}

const B64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function b64UrlVal(ch: number): number {
  if (ch >= 65 && ch <= 90) return ch - 65;
  if (ch >= 97 && ch <= 122) return ch - 97 + 26;
  if (ch >= 48 && ch <= 57) return ch - 48 + 52;
  if (ch === 45) return 62; // '-'
  if (ch === 95) return 63; // '_'
  return -1;
}

function encodeB64Url(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i + 3 <= bytes.length) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += B64URL_ALPHABET[(n >> 18) & 63]!;
    out += B64URL_ALPHABET[(n >> 12) & 63]!;
    out += B64URL_ALPHABET[(n >> 6) & 63]!;
    out += B64URL_ALPHABET[n & 63]!;
    i += 3;
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = bytes[i]! << 16;
    out += B64URL_ALPHABET[(n >> 18) & 63]!;
    out += B64URL_ALPHABET[(n >> 12) & 63]!;
  } else if (rem === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += B64URL_ALPHABET[(n >> 18) & 63]!;
    out += B64URL_ALPHABET[(n >> 12) & 63]!;
    out += B64URL_ALPHABET[(n >> 6) & 63]!;
  }
  return out;
}

function decodeB64UrlStrict(rawInput: string): Uint8Array | null {
  const raw = rawInput.replace(/=+$/, '');
  if (raw.length % 4 === 1) {
    return null;
  }
  const fullQuads = Math.floor(raw.length / 4);
  const rem = raw.length % 4;
  const outLen = fullQuads * 3 + (rem === 2 ? 1 : rem === 3 ? 2 : 0);
  const out = new Uint8Array(outLen);
  let inIdx = 0;
  let outIdx = 0;
  for (let q = 0; q < fullQuads; q += 1) {
    const a = b64UrlVal(raw.charCodeAt(inIdx));
    const b = b64UrlVal(raw.charCodeAt(inIdx + 1));
    const c = b64UrlVal(raw.charCodeAt(inIdx + 2));
    const d = b64UrlVal(raw.charCodeAt(inIdx + 3));
    if (a < 0 || b < 0 || c < 0 || d < 0) return null;
    const v = (a << 18) | (b << 12) | (c << 6) | d;
    out[outIdx] = (v >> 16) & 0xff;
    out[outIdx + 1] = (v >> 8) & 0xff;
    out[outIdx + 2] = v & 0xff;
    inIdx += 4;
    outIdx += 3;
  }
  if (rem === 2) {
    const a = b64UrlVal(raw.charCodeAt(inIdx));
    const b = b64UrlVal(raw.charCodeAt(inIdx + 1));
    if (a < 0 || b < 0 || (b & 0x0f) !== 0) return null;
    out[outIdx] = ((a << 18) | (b << 12)) >> 16;
  } else if (rem === 3) {
    const a = b64UrlVal(raw.charCodeAt(inIdx));
    const b = b64UrlVal(raw.charCodeAt(inIdx + 1));
    const c = b64UrlVal(raw.charCodeAt(inIdx + 2));
    if (a < 0 || b < 0 || c < 0 || (c & 0x03) !== 0) return null;
    const v = (a << 18) | (b << 12) | (c << 6);
    out[outIdx] = (v >> 16) & 0xff;
    out[outIdx + 1] = (v >> 8) & 0xff;
  }
  return out;
}

function redactMeshUri(text: string): string {
  const hashIdx = text.indexOf('#');
  const beforeFrag = hashIdx >= 0 ? text.slice(0, hashIdx) : text;
  const frag = hashIdx >= 0 ? text.slice(hashIdx) : '';
  const qIdx = beforeFrag.indexOf('?');
  if (qIdx < 0) {
    return text;
  }
  return `${beforeFrag.slice(0, qIdx)}?<redacted>${frag}`;
}

function validateHostPort(endpoint: string, kind: string, rawForDiag: string): string {
  const trimmed = endpoint.trim();
  const match = /^(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+):(\d{1,5})$/.exec(trimmed);
  if (!match) {
    throw new InvalidStationAddress(`Invalid ${kind} endpoint in "${redactMeshUri(rawForDiag)}".`);
  }
  const port = Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new InvalidStationAddress(`Invalid ${kind} port in "${redactMeshUri(rawForDiag)}".`);
  }
  return `${match[1]}:${port}`;
}

function pushUnique(list: string[], item: string): void {
  if (!list.includes(item)) {
    list.push(item);
  }
}

function formatMeshUri(
  nodeId: string,
  relays: readonly string[],
  tcpRelays: readonly string[],
  directAddrs: readonly string[],
  invite: string | null,
  name: string | null,
): string {
  let out = `mesh://${nodeId}`;
  const params: string[] = [];
  if (relays.length === 1) {
    out += `@${relays[0]}`;
  } else {
    for (const r of relays) {
      params.push(`relay=${r}`);
    }
  }
  for (const tr of tcpRelays) {
    params.push(`tcp=${tr}`);
  }
  for (const d of directAddrs) {
    params.push(`direct=${d}`);
  }
  if (invite !== null) {
    params.push(`invite=${invite}`);
  }
  if (params.length > 0) {
    out += `?${params.join('&')}`;
  }
  if (name !== null) {
    out += `#${name}`;
  }
  return out;
}

/** Whether `input` is a `mesh://...` post-quantum station URI. */
export function isMeshStationAddress(input: string): boolean {
  return /^mesh:\/\//i.test(input.trim());
}

/**
 * Parses and validates a `mesh://<id>[@relay][?relay=...&tcp=...&direct=...&invite=...][#name]`
 * station address without leaking any pairing secret (`?invite=`) in diagnostics or `cleanUri`.
 */
export function parseMeshStationAddress(input: string): MeshStationAddress {
  const text = input.trim();
  if (!text) {
    throw new InvalidStationAddress('Enter the station address.');
  }
  if (/\s/.test(text)) {
    throw new InvalidStationAddress('The station address contains a space.');
  }
  if (!isMeshStationAddress(text)) {
    throw new InvalidStationAddress(`"${redactMeshUri(text)}" is not a mesh:// station address.`);
  }

  const body = text.slice('mesh://'.length);
  const hashAt = body.indexOf('#');
  const beforeFrag = hashAt >= 0 ? body.slice(0, hashAt) : body;
  const rawFrag = hashAt >= 0 ? body.slice(hashAt + 1) : null;

  const queryAt = beforeFrag.indexOf('?');
  const authority = (queryAt >= 0 ? beforeFrag.slice(0, queryAt) : beforeFrag).replace(/\/+$/, '');
  const rawQuery = queryAt >= 0 ? beforeFrag.slice(queryAt + 1) : null;

  const atIdx = authority.indexOf('@');
  const idPart = atIdx >= 0 ? authority.slice(0, atIdx) : authority;
  const atRelay = atIdx >= 0 ? authority.slice(atIdx + 1) : null;

  let idBytes: Uint8Array | null = null;
  if (/^[0-9a-fA-F]{96}$/.test(idPart)) {
    idBytes = new Uint8Array(48);
    for (let i = 0; i < 48; i += 1) {
      idBytes[i] = Number.parseInt(idPart.slice(i * 2, i * 2 + 2), 16);
    }
  } else {
    const decoded = decodeB64UrlStrict(idPart);
    if (decoded && decoded.length === 48) {
      idBytes = decoded;
    }
  }
  if (!idBytes || idBytes.every((b) => b === 0)) {
    throw new InvalidStationAddress(
      `Invalid 48-byte NodeId in "${redactMeshUri(text)}" (expected 64 base64url or 96 hex chars).`,
    );
  }

  const nodeId = encodeB64Url(idBytes);
  const shortPrefix = nodeId.slice(0, 6);

  const relays: string[] = [];
  const tcpRelays: string[] = [];
  const directAddrs: string[] = [];
  let inviteToken: string | null = null;

  if (atRelay !== null && atRelay !== '') {
    pushUnique(relays, validateHostPort(atRelay, 'relay', text));
  }

  if (rawQuery !== null && rawQuery !== '') {
    for (const part of rawQuery.split('&')) {
      if (!part) continue;
      const eq = part.indexOf('=');
      if (eq <= 0) {
        throw new InvalidStationAddress(`Malformed query parameter in "${redactMeshUri(text)}".`);
      }
      const key = part.slice(0, eq);
      const val = part.slice(eq + 1);
      if (key === 'relay' || key === 'r') {
        pushUnique(relays, validateHostPort(val, 'relay', text));
      } else if (key === 'tcp' || key === 't') {
        pushUnique(tcpRelays, validateHostPort(val, 'tcp relay', text));
      } else if (key === 'direct' || key === 'd') {
        pushUnique(directAddrs, validateHostPort(val, 'direct', text));
      } else if (key === 'invite' || key === 'i') {
        const invBytes = decodeB64UrlStrict(val);
        if (!invBytes || invBytes.length !== 32 || invBytes.every((b) => b === 0)) {
          throw new InvalidStationAddress(`Invalid 32-byte invite token in "${redactMeshUri(text)}".`);
        }
        inviteToken = encodeB64Url(invBytes);
      }
    }
  }

  let name: string | null = null;
  if (rawFrag !== null) {
    let cleaned = '';
    for (const ch of rawFrag.trim()) {
      if (/^[a-zA-Z0-9._-]$/.test(ch) && cleaned.length < 64) {
        cleaned += ch;
      }
    }
    if (cleaned.length > 0) {
      name = cleaned;
    }
  }

  const label = name ? `${name}#${shortPrefix}` : shortPrefix;
  return {
    uri: formatMeshUri(nodeId, relays, tcpRelays, directAddrs, inviteToken, name),
    cleanUri: formatMeshUri(nodeId, relays, tcpRelays, directAddrs, null, name),
    nodeId,
    shortPrefix,
    label,
    name,
    relays,
    tcpRelays,
    directAddrs,
    hasInvite: inviteToken !== null,
  };
}
