/**
 * The stations the app is asked to open on, as the sites of one console:
 * `--station <address>` or `--station=<address>` on the command line, as many
 * times as there are stations; where the command line names none,
 * `COCKPIT_STATION`, which may name several, separated by commas. Each is
 * what a person would type in the address form; the page says what is wrong
 * with one that is not an address.
 */

export const STATION_FLAG = '--station';
export const STATION_ENV = 'COCKPIT_STATION';

export function stationsIn(argv: readonly string[], env: Record<string, string | undefined> = process.env): string[] {
  const asked: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    // The address is what follows the flag, unless what follows is another flag: Electron puts its own on the command line.
    if (arg === STATION_FLAG) {
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith('--')) {
        asked.push(next);
      }
    } else if (arg.startsWith(`${STATION_FLAG}=`)) {
      asked.push(arg.slice(STATION_FLAG.length + 1));
    }
  }
  const named = asked.length > 0 ? asked : (env[STATION_ENV] ?? '').split(',');
  // Launch addresses become query parameters in the renderer. A permanent
  // invite belongs only in the pairing form, never in the window URL.
  return named.map((address) => address.trim()).filter((address) =>
    address !== '' && (!/^ncmesh:\/\//i.test(address) || /^ncmesh:\/\/(?:[A-Za-z0-9_-]{64}|[a-fA-F0-9]{96})$/.test(address)));
}
