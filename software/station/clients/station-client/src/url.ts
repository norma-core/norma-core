export interface StationEndpoint {
  /** WebSocket URL of the station's NormFS endpoint. */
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
  // A bare port means the station default, not the scheme's default.
  if (!url.port && !secure) {
    url.port = String(DEFAULT_PORT);
  }
  url.pathname = url.pathname === '' || url.pathname === '/' ? API_PATH : url.pathname.replace(/\/+$/, '');
  url.hash = '';

  const defaultPort = secure ? '443' : String(DEFAULT_PORT);
  return {
    url: url.toString(),
    host: url.hostname,
    port: Number(url.port || defaultPort),
    secure,
    label: url.port && url.port !== defaultPort ? url.host : url.hostname,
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
