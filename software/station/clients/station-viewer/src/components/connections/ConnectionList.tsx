import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronRight, CircleDot, CornerDownRight, Network, Repeat2, Server, Waypoints } from 'lucide-react';
import type { ConnectionRow } from '@/api/connections';
import ConnectionDetails, { elapsed, shortAddress } from './ConnectionDetails';

export function ConnectionChange({ value }: { value: string }) {
  const Icon = value === 'Connected' ? ArrowDownLeft : value === 'Disconnected' ? ArrowUpRight : Repeat2;
  const color = value === 'Connected' ? 'text-accent-success'
    : value === 'Disconnected' ? 'text-accent-danger' : 'text-accent-data';
  return (
    <span className={`inline-flex items-center gap-1 text-[13px] ${color}`}>
      <Icon size={15} />{value}
    </span>
  );
}

export function ConnectionPath({ row }: { row: ConnectionRow }) {
  const relay = row.path === 'Relayed';
  const Icon = relay ? Waypoints : row.peer ? CircleDot : Server;
  const count = row.hops.length;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 whitespace-nowrap text-[13px] text-text-secondary">
      <Icon size={14} className={relay ? 'text-accent-info' : row.peer ? 'text-accent-success' : 'text-text-label'} />
      {row.hops[0]?.link === 'WebRTC' && <span className="font-medium text-accent-info">WebRTC ·</span>}
      {relay && count ? `${count} relay${count > 1 ? 's' : ''}` : row.path}
    </span>
  );
}

interface ListMode {
  history: boolean;
  recent?: boolean;
}

function Connection({ row, history, recent }: ListMode & { row: ConnectionRow }) {
  const [expanded, setExpanded] = useState(false);
  const title = row.peer ? shortAddress(row.peer) : row.remote || 'Socket client';
  const source = row.peer && row.remote
    ? row.path === 'Relayed' ? `via ${row.remote}` : row.remote
    : undefined;
  const stamp = new Date(row.time);
  if (row.started) {
    return (
      <li className="flex flex-wrap items-center justify-between gap-2 bg-surface-secondary/60 px-3 py-3 text-xs text-text-secondary sm:px-5">
        <span className="flex items-center gap-2 font-semibold"><Server size={15} />Station started</span>
        <span className="break-all">App start ID {row.appStartId} · Offset {row.startupEntry.toString()}</span>
        <time dateTime={stamp.toISOString()} className="font-mono">{stamp.toLocaleString()}</time>
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        aria-expanded={expanded}
        className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-x-2 gap-y-1 px-3 py-3 text-left text-sm hover:bg-surface-secondary aria-expanded:bg-surface-secondary sm:px-5 lg:grid-cols-[minmax(0,2fr)_1fr_1fr_1.45fr_1fr_16px] lg:gap-4"
        onClick={() => setExpanded(!expanded)}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          {row.session && <Network size={17} className="hidden shrink-0 text-accent-data sm:block" />}
          {!history && row.stream && <CornerDownRight size={17} className="hidden shrink-0 text-text-label sm:block" />}
          <span className="min-w-0">
            <span className="block truncate font-mono text-[13px] font-medium" title={row.peer || row.remote}>{title}</span>
            {source && <span className="mt-1 block truncate font-mono text-xs text-text-label">{source}</span>}
          </span>
        </span>
        <span className="text-right text-[13px] lg:text-left">
          {row.service}
          {row.port != null && <span className="ml-1 font-mono text-xs text-text-label" title="Virtual port">:{row.port}</span>}
        </span>
        <span className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1 lg:contents">
          <ConnectionPath row={row} />
          {recent ? <span className="text-xs text-text-secondary">{row.reason}</span> : history ? (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 lg:flex-col lg:items-start">
              <ConnectionChange value={row.change} />
              {row.reason && <span className="text-xs text-text-label">{row.reason}</span>}
            </span>
          ) : (
            <span
              className="font-mono text-xs text-text-secondary"
              title={row.lastSample ? 'Last measurement while Mesh refreshes this path' : undefined}
            >
              {row.rtt ?? '—'} <span className="text-text-muted">/</span> {row.loss ?? '—'}
            </span>
          )}
          <span className="ml-auto text-right font-mono text-xs text-text-secondary tabular-nums">
            {history ? (
              <time dateTime={stamp.toISOString()} title={stamp.toLocaleString()}>
                <span className="mr-1 lg:mr-0 lg:block lg:text-text-label">{stamp.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                {stamp.toLocaleTimeString(undefined, { hour12: false })}
              </time>
            ) : elapsed(row.duration)}
          </span>
        </span>
        <ChevronRight className={`col-start-3 row-span-2 row-start-1 text-text-label transition-transform lg:col-start-6 lg:row-span-1 ${expanded ? 'rotate-90' : ''}`} size={16} />
      </button>
      {expanded && <ConnectionDetails row={row} live={!history} />}
    </li>
  );
}

export default function ConnectionList({ rows, history, recent }: ListMode & { rows: ConnectionRow[] }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border-default bg-surface-primary">
      <div className="hidden grid-cols-[minmax(0,2fr)_1fr_1fr_1.45fr_1fr_16px] gap-4 border-b border-border-default bg-surface-secondary px-5 py-3 text-xs font-medium text-text-label lg:grid">
        <span>Source</span>
        <span>Service</span>
        <span>{recent ? 'Last path' : 'Path'}</span>
        <span>{recent ? 'Reason' : history ? 'Event' : 'RTT / probe loss'}</span>
        <span className="text-right">{history ? 'Local time' : 'Uptime'}</span>
      </div>
      <ul className="divide-y divide-border-default">
        {rows.map(row => (
          <Connection key={history ? row.entry.toString() : row.id} row={row} history={history} recent={recent} />
        ))}
      </ul>
    </div>
  );
}
