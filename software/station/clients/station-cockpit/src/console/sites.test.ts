import { describe, expect, it } from 'vitest';
import { qualified, siteIdAmong, siteIdOf, SitesTold, unqualified } from './sites.ts';

describe('sites', () => {
  it('take an id from what their station is called, as a word an agent can write', () => {
    expect(siteIdOf('bench-b.lan')).toBe('bench-b-lan');
    expect(siteIdOf('Bench-A.Lan')).toBe('bench-a-lan');
    expect(siteIdOf('10.0.0.5')).toBe('10-0-0-5');
    expect(siteIdOf('robot.local:9000')).toBe('robot-local-9000');
    expect(siteIdOf('Werkstatt – Nord')).toBe('werkstatt-nord');
    expect(siteIdOf('***')).toBe('site');
  });

  it('are told apart where two are called the same, by the next number after', () => {
    expect(siteIdAmong('bench-a', ['lab'])).toBe('bench-a');
    expect(siteIdAmong('bench-a', ['bench-a'])).toBe('bench-a-2');
    expect(siteIdAmong('bench-a', ['bench-a', 'bench-a-2'])).toBe('bench-a-3');
  });

  it('qualify what belongs to one site with its id, and give the site and the key back', () => {
    // Robot keys and queue ids are unique within a station only: two stations may each have a `/dev/ttyACM0`.
    expect(qualified('bench-a', 'bus:usb-serial-A|/dev/ttyACM0')).toBe('bench-a:bus:usb-serial-A|/dev/ttyACM0');
    expect(qualified('lab', 'camera:/lab/usbvideo/1')).toBe('lab:camera:/lab/usbvideo/1');
    expect(unqualified('lab:camera:/lab/usbvideo/1')).toEqual({ site: 'lab', key: 'camera:/lab/usbvideo/1' });
    expect(unqualified('bench-a:bus:A|0')).toEqual({ site: 'bench-a', key: 'bus:A|0' });
    expect(unqualified(':key')).toBeNull();
  });

  // The bug it guards: a site taken out of the console left its views, robots and streams in the HUD.
  it('say which have gone since they were last told, once each, and a site added again is told again', () => {
    const told = new SitesTold();
    expect(told.gone(['bench-a', 'lab'])).toEqual([]);
    expect(told.gone(['bench-a'])).toEqual(['lab']);
    expect(told.gone(['bench-a'])).toEqual([]);
    expect(told.gone(['bench-a', 'lab'])).toEqual([]);
    expect(told.gone([])).toEqual(['bench-a', 'lab']);
  });
});
