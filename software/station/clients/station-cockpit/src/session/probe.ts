/**
 * Where a station is, guessed from the address a person typed. A bare
 * `robot.local` may be a plain station on its default port, the same station
 * behind TLS, or one behind a proxy on a standard port; all of them are tried
 * at once, and the first that opens its NormFS endpoint is the one used.
 *
 * Every attempt and its outcome is said through `log` (the console's own by
 * default), so the trace shows what was tried and what answered.
 */
import {
  NormFsClient,
  Transport,
  browserSocketFactory,
  normFsErrorCode,
  parseStationAddress,
  type SocketFactory,
  type StationEndpoint,
} from '@normacore/station-client';

const DEFAULT_PORT = 8889;
const HTTP_PORT = 80;
const HTTPS_PORT = 443;
const ALTERNATE_HTTPS_PORT = 8443;
/** How long one candidate has to open and answer the NormFS handshake. */
export const PROBE_TIMEOUT_MS = 3000;

/** Whether the person typed a port, even one the URL would drop as its scheme's default. */
function hasTypedPort(input: string): boolean {
  const withoutScheme = input.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const authority = withoutScheme.split(/[/?#]/, 1)[0] ?? '';
  return /:\d+$/.test(authority);
}

/**
 * The addresses worth trying, the one as typed first. An address with no port
 * is tried on the station's default, both plain and secure, and on the ports a
 * proxy usually stands on; an address with a port is tried both ways on that
 * port alone. The label is the one the person would name the site by, not the
 * port a guess happened to use.
 */
export function stationCandidates(input: string): StationEndpoint[] {
  const parsed = parseStationAddress(input);
  if (parsed.url.startsWith('ncmesh://')) {
    return [parsed];
  }
  const base = new URL(parsed.url);
  const host = base.hostname;
  const path = `${base.pathname}${base.search}`;
  const make = (secure: boolean, port: number): StationEndpoint => {
    const url = `${secure ? 'wss' : 'ws'}://${host}:${port}${path}`;
    return { ...parseStationAddress(url), label: parsed.label, url };
  };

  const primary = make(parsed.secure, parsed.port);
  const candidates: StationEndpoint[] = [primary];
  const add = (secure: boolean, port: number): void => {
    const made = make(secure, port);
    if (!candidates.some((candidate) => candidate.url === made.url)) {
      candidates.push(made);
    }
  };

  if (hasTypedPort(input)) {
    add(!primary.secure, primary.port);
    return candidates;
  }

  // The station's own port, both ways; then the ports a proxy usually stands on.
  add(!primary.secure, primary.port);
  add(false, DEFAULT_PORT);
  add(true, DEFAULT_PORT);
  add(true, HTTPS_PORT);
  add(false, HTTP_PORT);
  add(true, ALTERNATE_HTTPS_PORT);
  return candidates;
}

/** How one candidate ended: a NormFS station, one of another version, nothing, or stopped because another won. */
type Outcome = 'ok' | 'station' | 'no' | 'stopped';

interface Probe {
  endpoint: StationEndpoint;
  done: Promise<Outcome>;
  stop(): void;
}

export interface ProbeOptions {
  /** How long each candidate has; `PROBE_TIMEOUT_MS` where not said. */
  timeoutMs?: number;
  socketFactory?: SocketFactory;
  /** Where each attempt and its outcome is said; the console's log where not said. */
  log?: (line: string) => void;
}

export interface ProbeRun {
  /** The first address that answered, or null where none did. */
  result: Promise<StationEndpoint | null>;
  /** Stops every attempt still open. */
  stop(): void;
}

/** Opens one candidate and asks it to set up a NormFS connection. */
function probeOne(endpoint: StationEndpoint, timeoutMs: number, factory: SocketFactory, log: (line: string) => void): Probe {
  log(`trying ${endpoint.url}`);
  const transport = new Transport(endpoint.url, factory);
  const normfs = new NormFsClient((bytes) => transport.send(bytes));
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settle!: (outcome: Outcome) => void;
  const done = new Promise<Outcome>((resolve) => {
    settle = (outcome) => {
      if (finished) {
        return;
      }
      finished = true;
      clearTimeout(timer);
      transport.close();
      normfs.close();
      log(
        outcome === 'ok'
          ? `answered ${endpoint.url}`
          : outcome === 'station'
            ? `${endpoint.url} answered, but not as this client speaks`
            : outcome === 'stopped'
              ? `stopped ${endpoint.url}`
              : `no answer at ${endpoint.url}`,
      );
      resolve(outcome);
    };
  });

  timer = setTimeout(() => settle('no'), timeoutMs);
  transport.on('message', (message) => {
    try {
      normfs.handle(new Uint8Array(message));
    } catch {
      // Something on this port speaks another protocol, not NormFS.
      settle('no');
    }
  });
  transport.on('open', () => {
    void normfs.open().then(
      () => settle('ok'),
      // A station of another protocol version is still a station: the client that connects to it says so in its own words.
      (error: unknown) => settle(normFsErrorCode(error) === 'version-mismatch' ? 'station' : 'no'),
    );
  });
  transport.on('close', () => settle('no'));
  try {
    transport.open();
  } catch {
    settle('no');
  }
  return { endpoint, done, stop: () => settle('stopped') };
}

/**
 * Tries every candidate at once and resolves with the first that answers. A
 * station of another version is kept as a fallback, to be connected to only
 * if no candidate speaks this client's version.
 */
export function probeStation(candidates: readonly StationEndpoint[], options: ProbeOptions = {}): ProbeRun {
  const log = options.log ?? ((line: string) => console.info(`[station] ${line}`));
  const probes = candidates.map((endpoint) => probeOne(endpoint, options.timeoutMs ?? PROBE_TIMEOUT_MS, options.socketFactory ?? browserSocketFactory, log));
  let settled = false;
  let resolveResult!: (winner: StationEndpoint | null) => void;
  const result = new Promise<StationEndpoint | null>((resolve) => {
    resolveResult = resolve;
  });
  const finish = (winner: StationEndpoint | null, said?: string): void => {
    if (settled) {
      return;
    }
    settled = true;
    for (const probe of probes) {
      probe.stop();
    }
    if (said !== undefined) {
      log(said);
    } else if (winner) {
      log(`using ${winner.url}`);
    } else {
      log(`none of the ${probes.length} address${probes.length === 1 ? '' : 'es'} answered`);
    }
    resolveResult(winner);
  };

  if (probes.length === 0) {
    finish(null);
    return { result, stop: () => undefined };
  }

  let remaining = probes.length;
  let firstStation: StationEndpoint | null = null;
  for (const probe of probes) {
    void probe.done.then((outcome) => {
      if (settled) {
        return;
      }
      if (outcome === 'ok') {
        finish(probe.endpoint);
        return;
      }
      if (outcome === 'station' && firstStation === null) {
        firstStation = probe.endpoint;
      }
      remaining -= 1;
      if (remaining === 0) {
        finish(firstStation);
      }
    });
  }
  return { result, stop: () => finish(null, 'stopped looking') };
}
