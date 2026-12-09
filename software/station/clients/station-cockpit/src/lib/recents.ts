/**
 * Stations connected to before. Kept in local storage, which survives restarts
 * and is private to this app.
 */
export interface RecentStation {
  address: string;
  label: string;
  at: number;
}

const KEY = 'normacore-cockpit.recent-stations';
const MAX_RECENTS = 8;

export function loadRecents(): RecentStation[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw
      .filter(
        (item): item is RecentStation =>
          !!item &&
          typeof item === 'object' &&
          typeof (item as RecentStation).address === 'string' &&
          typeof (item as RecentStation).label === 'string' &&
          typeof (item as RecentStation).at === 'number',
      )
      .slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

export function rememberStation(address: string, label: string): RecentStation[] {
  const next = [
    { address, label, at: Date.now() },
    ...loadRecents().filter((recent) => recent.address !== address),
  ].slice(0, MAX_RECENTS);
  save(next);
  return next;
}

export function forgetStation(address: string): RecentStation[] {
  const next = loadRecents().filter((recent) => recent.address !== address);
  save(next);
  return next;
}

function save(recents: RecentStation[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(recents));
  } catch {
    // Storage can be unavailable (quota, privacy mode); recents are a convenience.
  }
}
