/**
 * Sites: the stations a console shows at once. Each is a station with its own
 * bench and its own recording, and the console assumes nothing about what is
 * on it. A site goes by an id a person or an agent can write, made from what
 * its station is called; and whatever belongs to one site, a robot or a
 * camera, goes by a key that is unique within that site alone, so the console
 * qualifies every key with its site's id before it uses it across sites.
 */

/** A site's id from what its station is called: its host, as a word in lower case (`bench-b.lan` → `bench-b-lan`). */
export function siteIdOf(label: string): string {
  const slug = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'site' : slug;
}

/** The id a new site takes: its own; or, where the console already shows a site of that name, the same with the next number after. */
export function siteIdAmong(wanted: string, taken: readonly string[]): string {
  if (!taken.includes(wanted)) {
    return wanted;
  }
  for (let number = 2; ; number += 1) {
    const id = `${wanted}-${number}`;
    if (!taken.includes(id)) {
      return id;
    }
  }
}

/** A key as the console uses it across sites: the site's id, a colon, and the key as its own site knows it. */
export function qualified(site: string, key: string): string {
  return `${site}:${key}`;
}

/**
 * The sites something has been told of, to tell it of the ones that go. The
 * HUD was told nothing when a site left the console: its bench views, robots
 * and camera streams stayed, drawn or streamed for nothing.
 */
export class SitesTold {
  private readonly told = new Set<string>();

  /** The sites told before and not among `present`, which are told from now on in their place. */
  gone(present: readonly string[]): string[] {
    const now = new Set(present);
    const gone = [...this.told].filter((site) => !now.has(site));
    this.told.clear();
    for (const site of now) {
      this.told.add(site);
    }
    return gone;
  }
}

/**
 * The site and the key a qualified key was made of. Only for a key the console
 * qualified: a robot's own key has a colon in it too (`bus:…`), so one that
 * was never qualified would read as if it had been.
 */
export function unqualified(id: string): { site: string; key: string } | null {
  const at = id.indexOf(':');
  return at <= 0 ? null : { site: id.slice(0, at), key: id.slice(at + 1) };
}
