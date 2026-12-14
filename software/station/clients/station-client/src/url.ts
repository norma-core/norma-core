export interface StationEndpoint {
  /** NormFS address. ncmesh endpoints require a Mesh-capable SocketFactory. */
  url: string;
  host: string;
  port: number;
  secure: boolean;
  /** Short name for lists, such as `robot.local:8889`. */
  label: string;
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
 * full `ws://` / `wss://` URL. A public `ncmesh://` address keeps its peer ID and hints.
 */
export function parseStationAddress(input: string): StationEndpoint {
  const text = input.trim();
  if (!text) {
    throw new InvalidStationAddress('Enter the station address.');
  }
  if (/\s/.test(text)) {
    throw new InvalidStationAddress('The station address contains a space.');
  }

  if (text.startsWith('ncmesh://')) {
    // A base64url node ID is case-sensitive. Never normalize it as a DNS name.
    const match = /^ncmesh:\/\/([A-Za-z0-9_-]{64}|[0-9a-fA-F]{96})(?:@[^@/?#]+)?(?:\?([^#]*))?(?:#[^#]*)?$/.exec(text);
    if (!match || text.length > 4096) {
      throw new InvalidStationAddress('Expected ncmesh:// followed by a node ID in hex or base64url.');
    }
    // Sites are recorded in history. Pairing secrets must never enter it.
    for (const [key, value] of new URLSearchParams(match[2])) {
      if (!['direct', 'relay', 'tcp'].includes(key) || !value) {
        throw new InvalidStationAddress('Use a public Mesh address with direct, relay or tcp hints.');
      }
    }
    const host = match[1]!;
    return { url: text, host, port: 0, secure: true, label: 'mesh-' + host.slice(0, 12) };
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
  if (endpoint.url.startsWith('ncmesh://')) {
    throw new InvalidStationAddress('The Mesh endpoint serves queues only.');
  }
  const url = new URL(endpoint.url);
  url.protocol = endpoint.secure ? 'https:' : 'http:';
  url.pathname = '/';
  url.search = '';
  return url.toString();
}
