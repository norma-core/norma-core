import { describe, expect, it } from 'vitest';
import { qualified, siteIdAmong, siteIdOf, unqualified } from './sites.ts';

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
    expect(siteIdAmong('arc', ['lab'])).toBe('arc');
    expect(siteIdAmong('arc', ['arc'])).toBe('arc-2');
    expect(siteIdAmong('arc', ['arc', 'arc-2'])).toBe('arc-3');
  });

  it('qualify what belongs to one site with its id, and give the site and the key back', () => {
    // Robot keys and queue ids are unique within a station only: two stations may each have a `/dev/ttyACM0`.
    expect(qualified('arc', 'bus:usb-serial-A|/dev/ttyACM0')).toBe('arc:bus:usb-serial-A|/dev/ttyACM0');
    expect(qualified('lab', 'camera:/lab/usbvideo/1')).toBe('lab:camera:/lab/usbvideo/1');
    expect(unqualified('lab:camera:/lab/usbvideo/1')).toEqual({ site: 'lab', key: 'camera:/lab/usbvideo/1' });
    expect(unqualified('arc:bus:A|0')).toEqual({ site: 'arc', key: 'bus:A|0' });
    expect(unqualified(':key')).toBeNull();
  });
});
