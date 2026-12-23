import { useEffect, useState } from 'react';
import { Check, Copy, Monitor, Network, Router, X } from 'lucide-react';
import { copyToClipboard } from '@/api/clipboard-utils';
import type { ConnectionRow } from '@/api/connections';

export function shortAddress(address: string) {
  const id = address.replace(/^ncmesh:\/\//, '');
  return `${id.slice(0, 10)}…${id.slice(-6)}`;
}

export function CopyValue({ value, label, compact = false }: { value: string; label: string; compact?: boolean }) {
  const [result, setResult] = useState<'copied' | 'failed'>();
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(undefined), 1800);
    return () => clearTimeout(timer);
  }, [result]);
  const Icon = result === 'copied' ? Check : result === 'failed' ? X : Copy;
  return (
    <span className="inline-flex max-w-full items-center gap-1">
      <code className="min-w-0 break-all text-[13px] leading-5 text-text-primary select-all" title={value}>
        {compact ? `ncmesh://${shortAddress(value)}` : value}
      </code>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        title={result === 'failed' ? 'Copy failed' : result === 'copied' ? 'Copied' : `Copy ${label}`}
        className="shrink-0 rounded p-2 text-text-label hover:bg-surface-tertiary hover:text-text-primary"
        onClick={() => void copyToClipboard(value).then(() => setResult('copied'), () => setResult('failed'))}
      >
        <Icon size={15} className={result === 'copied' ? 'text-accent-success' : result === 'failed' ? 'text-accent-critical' : ''} />
        <span className="sr-only" role="status">{result === 'copied' ? 'Copied' : result === 'failed' ? 'Copy failed' : ''}</span>
      </button>
    </span>
  );
}

export function elapsed(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 1) return `${ms} ms`;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function Route({ row }: { row: ConnectionRow }) {
  const relayed = row.path === 'Relayed';
  const hops = row.hops.map(({ id, link }, index) => ({
    label: `Relay ${index + 1}`, value: id, link,
    socket: index === row.hops.length - 1 ? row.remote : '',
    icon: Router,
  }));
  const nodes = [
    { label: row.peer ? 'Mesh peer' : 'Client', value: row.peer, link: '', socket: relayed ? '' : row.remote, icon: Monitor },
    ...hops,
    ...(relayed && !hops.length
      ? [{ label: 'Relay IDs unavailable', value: '', link: '', socket: row.remote, icon: Router }] : []),
    { label: 'Station', value: row.station, link: row.link, socket: row.local, icon: Network },
  ];
  return (
    <div className="min-w-0">
      <h3 className="mb-3 text-xs font-semibold tracking-wider text-text-label uppercase">{row.change === 'Disconnected' ? 'Last inbound path' : 'Inbound path'}</h3>
      <ol>
        {nodes.map(({ label, value, link, socket, icon: Icon }, index) => (
          <li key={label} className="relative flex min-w-0 gap-3 pb-3 last:pb-0">
            {index < nodes.length - 1 && <span className="absolute top-7 -bottom-1 left-3.5 border-l border-border-subtle" />}
            <span className="z-10 flex size-7 shrink-0 items-center justify-center rounded-full border border-border-default bg-surface-secondary text-accent-data">
              <Icon size={14} />
            </span>
            <div className="min-w-0">
              <div className="flex min-h-7 flex-wrap items-center gap-x-2 text-sm font-medium">
                {label}
                {link && <span className="font-mono text-xs font-normal text-text-label">via {link}</span>}
              </div>
              {value && <CopyValue label={label} value={value} />}
              {socket && (
                <div className="text-xs break-all text-text-secondary">
                  {label === 'Station' ? 'Listener ' : relayed ? 'Nearest relay ' : ''}
                  <code>{socket}</code>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {relayed && (
        <p className="mt-3 text-xs leading-5 text-text-label">
          Station verifies the peer ID. Relays report the hops, which can be inaccurate. The return path can differ.
        </p>
      )}
    </div>
  );
}

export default function ConnectionDetails({ row, live }: { row: ConnectionRow; live: boolean }) {
  const fields = [
    [live ? 'Opened' : 'Event time', new Date(row.time).toISOString().replace('T', ' ').replace('Z', ' UTC')],
    [live ? 'Uptime' : 'Duration', elapsed(row.duration)],
    ['App start ID', row.appStartId],
    ['Startup offset', row.startupEntry.toString()],
    ['Service', row.service],
    ['Reason', row.reason],
    ['Open after event', live ? undefined : row.activeCount],
    ['Virtual port', row.port],
    ['Stream ID', row.stream],
    ...(row.peer ? [[row.lastSample ? 'Last round trip' : 'Round trip', row.rtt ?? 'Unmeasured'], [row.lastSample ? 'Last probe loss' : 'Probe loss', row.loss ?? 'Unmeasured']] : []),
  ];
  return (
    <div className="grid gap-6 border-t border-border-default bg-surface-base/50 p-4 sm:p-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <Route row={row} />
      <dl className="min-w-0 space-y-2.5 text-sm">
        {fields.map(([name, value]) => value != null && (
          <div key={name} className="flex flex-wrap justify-between gap-x-3">
            <dt className="text-text-label">{name}</dt>
            <dd className="font-mono text-[13px] break-all">{value}</dd>
          </div>
        ))}
        <div className="border-t border-border-default pt-3">
          <dt className="text-text-label">Connection ID</dt>
          <dd><CopyValue value={row.id} label="connection ID" /></dd>
        </div>
      </dl>
    </div>
  );
}
