import { useEffect, useState, useSyncExternalStore } from 'react';
import { LOG_PAGE_SIZE, readConnectionLog, type ConnectionRow } from '@/api/connections';
import { timeSyncManager } from '@/api/time-sync';
import webSocketManager from '@/api/websocket';

interface LogPage {
  rows: ConnectionRow[];
  updated: number;
}

export function useConnections(history: boolean) {
  const feed = webSocketManager.connections;
  const { live, recent, error: liveError } = useSyncExternalStore(feed.subscribeList, feed.getState);
  const [now, setNow] = useState(() => timeSyncManager.stationTimeMs());
  const [log, setLog] = useState<LogPage>();
  const [logError, setLogError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [request, setRequest] = useState<{ before?: bigint }>({});

  useEffect(() => {
    if (history) return;
    const timer = setInterval(() => setNow(timeSyncManager.stationTimeMs()), 1000);
    return () => clearInterval(timer);
  }, [history]);

  useEffect(() => {
    if (!history) {
      setLog(undefined);
      setMore(false);
      if (request.before !== undefined) setRequest({});
      return;
    }
    let closed = false;
    const { before } = request;
    setLoading(true);
    setLogError(false);
    void readConnectionLog(webSocketManager.normFs, before).then(rows => {
      if (closed) return;
      setLog(previous => before === undefined || !previous
        ? { rows, updated: Date.now() }
        : { ...previous, rows: previous.rows.concat(rows) });
      setMore(rows.length === LOG_PAGE_SIZE && rows[rows.length - 1].entry > 0n);
    }).catch(() => {
      if (!closed) setLogError(true);
    }).finally(() => {
      if (!closed) setLoading(false);
    });
    return () => { closed = true; };
  }, [history, request]);

  return {
    live, liveError, recent, log, logError, more, loading, now,
    refresh: () => setRequest({}),
    older: () => setRequest({ before: log?.rows[log.rows.length - 1]?.entry }),
  };
}
