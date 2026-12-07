/**
 * Detect if the app is running inside Electron (file:// protocol)
 * vs. a regular web browser (http:// or https://).
 */
export function isElectron(): boolean {
  return window.location.protocol === 'file:';
}

export function cloudViewerBase(): string | undefined {
  return /^\/stations\/[a-f0-9]{64}\/viewer\/[a-f0-9]{64}\//.exec(window.location.pathname)?.[0];
}
