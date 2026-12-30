import { useState } from 'react';
import { ChevronDown, Server } from 'lucide-react';
import type { ConnectionRow } from '@/api/connections';
import type { FrameEntry } from '@/api/frame-parser';
import ConnectionDetails, { shortAddress } from '@/components/connections/ConnectionDetails';
import { ConnectionChange, ConnectionPath } from '@/components/connections/ConnectionList';
import { formatPtrBytes } from '@/utils/format-bytes';

interface HistoryConnectionProps {
  entry: FrameEntry<ConnectionRow>;
  index: number;
}

export default function HistoryConnection({ entry, index }: HistoryConnectionProps) {
  const [expanded, setExpanded] = useState(false);
  const { data: row } = entry;
  const stamp = new Date(row.time);
  return (
    <section
      className="mb-2 rounded bg-surface-secondary"
      data-queue-type="connections"
      data-queue-id={entry.queueId}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-2 text-[13px]">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs">
          <span className="text-accent-info">#{index + 1}</span>
          <span className="text-sm text-accent-warning">normfs/connections</span>
          <span className="text-text-label">→</span>
          <span className="break-all text-accent-success">{formatPtrBytes(entry.ptr)}</span>
        </div>
        {row.started ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5"><Server size={15} />Station started</span>
            <span className="break-all text-text-secondary">App start ID {row.appStartId}</span>
          </div>
        ) : (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-2 font-medium">
              {row.service}{row.port != null && ` :${row.port}`}
              <ConnectionChange value={row.change} />
            </span>
            <span className="break-all font-mono" title={row.peer}>
              {row.peer ? shortAddress(row.peer) : row.remote || 'Socket client'}
            </span>
            <ConnectionPath row={row} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary sm:ml-auto">
          <span title="Open connections immediately after this event">{row.activeCount} active</span>
          <time className="font-mono tabular-nums" dateTime={stamp.toISOString()} title={stamp.toLocaleString()}>
            {stamp.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{' '}
            {stamp.toLocaleTimeString(undefined, { hour12: false })}
          </time>
          {!row.started && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
              className="inline-flex min-h-8 items-center gap-1 rounded px-2 text-accent-data hover:bg-surface-primary"
            >
              Details <ChevronDown size={14} className={expanded ? 'rotate-180' : ''} />
            </button>
          )}
        </div>
      </div>
      {expanded && <ConnectionDetails row={row} live={false} />}
    </section>
  );
}
