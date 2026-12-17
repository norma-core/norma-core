import { useEffect, useState } from 'react';
import { Cable, Database, Globe, Network, RefreshCw, Search, X } from 'lucide-react';
import { matchesConnection, type ConnectionRow } from '@/api/connections';
import webSocketManager from '@/api/websocket';
import MeshAddress from '@/components/MeshAddress';
import ConnectionList from '@/components/connections/ConnectionList';
import { useConnectionStats, useConnections } from '@/hooks';

function Summary({ rows }: { rows?: ConnectionRow[] }) {
  const items = [
    { label: 'Mesh peers', value: rows?.filter(row => row.session).length, icon: Network },
    { label: 'NormFS', value: rows?.filter(row => row.service === 'NormFS').length, icon: Database },
    { label: 'WebSockets', value: rows?.filter(row => row.service === 'WebSocket').length, icon: Cable },
    { label: 'HTTP', value: rows?.filter(row => row.service === 'HTTP').length, icon: Globe },
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border-default bg-border-default sm:grid-cols-4">
      {items.map(({ label, value, icon: Icon }) => (
        <div key={label} className="bg-surface-primary px-4 py-3 sm:px-5 sm:py-4">
          <dt className="flex items-center gap-2 text-xs font-medium text-text-label sm:text-sm">
            <Icon size={15} />{label}
          </dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums">{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function Connections({ address }: { address?: string }) {
  const [history, setHistory] = useState(false);
  const [query, setQuery] = useState('');
  const [path, setPath] = useState('');
  const { live, liveError, recent, now, log, logError, more, loading, refresh, older } = useConnections(history);
  const view = history ? log : live;
  const error = history ? logError : liveError;
  const skipped = history ? log?.unreadable ?? 0 : 0;
  const matches = (row: ConnectionRow) => (!path || row.path === path) && matchesConnection(row, query);
  const visible = view?.rows.filter(matches) ?? [];
  const rows = history ? visible : visible.map(row => ({
    ...row, duration: row.duration + (now === undefined ? 0 : Math.max(0, now - row.monotonicMs)),
  }));
  const offline = recent?.filter(matches) ?? [];
  const peers = offline.filter(row => row.session);
  const sockets = offline.filter(row => !row.session);

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight">
          Connections
          {live && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-success/10 px-2.5 py-1 text-xs font-medium tracking-normal text-accent-success">
              <span className="size-1.5 rounded-full bg-current" />Live
            </span>
          )}
        </h1>
        {address && <MeshAddress address={address} />}
      </header>
      {live && !address && (
        <p className="text-sm text-text-secondary">
          No Mesh address reported. To accept Mesh peers, start Station with <code>--mesh</code> or configure Mesh in station.yaml.
        </p>
      )}
      <Summary rows={live?.rows} />
      <section aria-label="Connections" className="space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-border-default">
          <div className="flex gap-4 sm:gap-6">
            {['Active', 'Event log'].map((name, index) => {
              const selected = history === Boolean(index);
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={selected}
                  className={`-mb-px border-b-2 py-3 text-sm font-medium ${selected
                    ? 'border-accent-data text-text-primary' : 'border-transparent text-text-label hover:text-text-primary'}`}
                  onClick={() => setHistory(Boolean(index))}
                >
                  {name}
                  {!index && live && <span className="ml-1.5 rounded bg-surface-secondary px-1.5 py-0.5 text-xs tabular-nums">{live.rows.length}</span>}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 text-xs text-text-label">
            {view && <span className="hidden sm:inline">{history ? 'Updated' : 'Last change'} {new Date(view.updated).toLocaleTimeString()}</span>}
            {history && (
              <button type="button" className="flex items-center gap-1 rounded px-2 py-2 hover:bg-surface-secondary" disabled={loading} onClick={refresh}>
                <RefreshCw className={loading ? 'animate-spin' : ''} size={14} />Refresh
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-w-0 flex-[1_1_170px] items-center gap-2 rounded-lg border border-border-default bg-surface-primary px-3 focus-within:border-accent-data">
            <Search size={16} className="shrink-0 text-text-label" />
            <input
              type="search"
              aria-label="Filter connections"
              className="h-10 w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-text-label"
              placeholder={history ? 'Search events' : 'ID or address'}
              value={query} onChange={event => setQuery(event.target.value)}
            />
          </label>
          <select
            className="h-[42px] rounded-lg border border-border-default bg-surface-primary px-3 text-sm"
            aria-label="Filter by path"
            value={path} onChange={event => setPath(event.target.value)}
          >
            <option value="">All paths</option>
            <option>Direct UDP</option>
            <option>Relayed</option>
            <option>TCP</option>
            <option>Unknown</option>
          </select>
          {(query || path) && (
            <button type="button" onClick={() => { setQuery(''); setPath(''); }} className="flex items-center gap-1 rounded p-2 text-sm text-text-secondary hover:bg-surface-secondary">
              <X size={14} />Clear
            </button>
          )}
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-accent-danger/50 p-4 text-sm">
            {history ? 'Could not load connection events. Refresh to try again.' : 'Could not read live connections. Retrying…'}
          </p>
        )}
        {skipped > 0 && (
          <p role="status" className="text-sm text-text-secondary">
            Viewer skipped {skipped} unreadable {skipped === 1 ? 'event' : 'events'}.
          </p>
        )}
        {rows.length ? <ConnectionList rows={rows} history={history} /> : !error && !(skipped && !view?.rows.length) && (
          <p role="status" className="rounded-xl border border-border-default bg-surface-primary px-3 py-12 text-center text-sm text-text-label">
            {!view ? 'Reading connections…' : (query || path) ? (history ? 'No matching events.' : 'No matching open connections.') : history ? 'No events recorded.' : 'No open connections.'}
          </p>
        )}
        {history && more && (
          <button type="button" disabled={loading} onClick={older} className="mx-auto block rounded-lg border border-border-default bg-surface-primary px-4 py-2 text-sm hover:bg-surface-secondary disabled:opacity-60">
            {loading ? 'Loading…' : 'Load older events'}
          </button>
        )}
      </section>
      {!history && peers.length > 0 && (
        <section aria-labelledby="recent-peers" className="space-y-3 pt-2">
          <h2 id="recent-peers" className="text-base font-semibold">Recently disconnected peers</h2>
          <ConnectionList rows={peers} history recent />
        </section>
      )}
      {!history && sockets.length > 0 && (
        <section aria-labelledby="recent-sockets" className="space-y-3 pt-2">
          <h2 id="recent-sockets" className="text-base font-semibold">Recently closed sockets</h2>
          <ConnectionList rows={sockets} history recent />
        </section>
      )}
    </>
  );
}

export default function ConnectionsPage() {
  const { status, connectedAt, meshAddress } = useConnectionStats();
  useEffect(() => webSocketManager.acquireHistoryMode(), []);
  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 px-3 py-5 sm:px-6 sm:py-8">
      {status === 'connected'
        ? <Connections key={connectedAt} address={meshAddress} />
        : <><h1 className="text-2xl font-semibold">Connections</h1><p role="status">Connecting to Station…</p></>}
    </main>
  );
}
