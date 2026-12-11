/**
 * The stations a console showed together, so that it opens on them again.
 * Kept in local storage, which survives restarts and is private to this app.
 * A site is a station with its own bench and its own recording.
 */

const KEY = 'normacore-cockpit.sites';

/** The addresses of the console's sites, in their order; none where it kept none. */
export function loadSites(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
  } catch {
    return [];
  }
}

export function saveSites(addresses: readonly string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(addresses));
  } catch {
    // Storage can be unavailable (quota, privacy mode); reopening on the same sites is a convenience.
  }
}
