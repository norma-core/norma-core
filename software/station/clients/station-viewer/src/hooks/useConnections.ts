import { useEffect, useState, useSyncExternalStore } from 'react';
import { readConnectionLog, type ConnectionLogPage } from '@/api/connections';
import { timeSyncManager } from '@/api/time-sync';
import webSocketManager from '@/api/websocket';

interface LogPage extends ConnectionLogPage {
  updated: number;
}

export function useConnections(history: boolean) {
  const feed = webSocketManager.connections;
  const { live, recent, error: liveError } = useSyncExternalStore(feed.subscribeList, feed.getState);
  const [now, setNow] = useState(() => timeSyncManager.stationMonotonicMs());
  const [log, setLog] = useState<LogPage>();
  const [logError, setLogError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [request, setRequest] = useState<{ before?: bigint }>({});

  useEffect(() => {
    if (history) return;
    const timer = setInterval(() => setNow(timeSyncManager.stationMonotonicMs()), 1000);
    return () => clearInterval(timer);
  }, [history]);

  useEffect(() => {
    if (!history) {
      setLog(undefined);
      if (request.before !== undefined) setRequest({});
      return;
    }
    let closed = false;
    const { before } = request;
    setLoading(true);
    setLogError(false);
    void readConnectionLog(webSocketManager.normFs, before).then(page => {
      if (closed) return;
      setLog(previous => before === undefined || !previous
        ? { ...page, updated: Date.now() }
        : {
          ...page, updated: previous.updated,
          rows: previous.rows.concat(page.rows),
          unreadable: previous.unreadable + page.unreadable,
        });
    }).catch(() => {
      if (!closed) setLogError(true);
    }).finally(() => {
      if (!closed) setLoading(false);
    });
    return () => { closed = true; };
  }, [history, request]);

  return {
    live, liveError, recent, log, logError, more: log?.before !== undefined, loading, now,
    refresh: () => setRequest({}),
    older: () => setRequest({ before: log?.before }),
  };
}
