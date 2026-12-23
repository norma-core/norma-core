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

export function cloudStationAddress(): string | undefined {
  const match = viewerBase.exec(cloudViewerBase() || '');
  return match ? 'ncmesh://' + match[1] : undefined;
}
