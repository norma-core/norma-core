/**
 * Detect if the app is running inside Electron (file:// protocol)
 * vs. a regular web browser (http:// or https://).
 */
export function isElectron(): boolean {
  return window.location.protocol === 'file:';
}

const viewerBase = /^\/stations\/([A-Za-z0-9_-]{64})\/viewer\/([a-f0-9]{64})\//;

export function cloudViewerBase(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return viewerBase.exec(new URL(document.baseURI).pathname)?.[0];
}

export function cloudViewerSocket(): { path: string; protocols: string[] } | undefined {
  const match = viewerBase.exec(cloudViewerBase() || '');
  if (!match) return undefined;
  return { path: `/stations/${match[1]}/viewer/ws`, protocols: ['norm-station-viewer', match[2]] };
}

export function openStationSocket(url: string): WebSocket {
  const viewer = cloudViewerSocket();
  return viewer ? new WebSocket(url, viewer.protocols) : new WebSocket(url);
}
