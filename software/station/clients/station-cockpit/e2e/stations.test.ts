import { describe, expect, it } from 'vitest';
import { stationsIn } from '../electron/stations';

describe('the stations the app is started on', () => {
  it('never sends a private Mesh invite to the window URL', () => {
    const link = 'ncmesh://' + 'b'.repeat(4196);
    const id = 'ncmesh://' + 'a'.repeat(64);
    expect(stationsIn(['cockpit', '--station', link, '--station', id], {})).toEqual([id]);
    expect(stationsIn([], { COCKPIT_STATION: link })).toEqual([]);
  });

  it('are every --station on the command line, in order, in either form', () => {
    expect(stationsIn(['cockpit', '.'], {})).toEqual([]);
    expect(stationsIn(['cockpit', '.', '--station', 'a.local'], {})).toEqual(['a.local']);
    expect(stationsIn(['cockpit', '.', '--station', 'a.local', '--station=b.local:9000', '--station', ' c.local '], {})).toEqual(['a.local', 'b.local:9000', 'c.local']);
    // A flag with nothing after it, or another flag where an address would be, names nothing; and what is not an address is left for the page to say.
    expect(stationsIn(['cockpit', '.', '--station'], {})).toEqual([]);
    expect(stationsIn(['cockpit', '.', '--station', '--allow-file-access-from-files', 'b.local'], {})).toEqual([]);
    expect(stationsIn(['cockpit', '.', '--station', 'not a station'], {})).toEqual(['not a station']);
  });

  it("are the environment's, which may name several, where the command line names none", () => {
    expect(stationsIn(['cockpit', '.'], { COCKPIT_STATION: 'a.local, b.local,, ' })).toEqual(['a.local', 'b.local']);
    // The command line wins where it names any.
    expect(stationsIn(['cockpit', '.', '--station', 'x.local'], { COCKPIT_STATION: 'a.local' })).toEqual(['x.local']);
    expect(stationsIn(['cockpit', '.'], {})).toEqual([]);
  });
});
