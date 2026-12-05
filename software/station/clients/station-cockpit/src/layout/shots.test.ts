import { describe, expect, it } from 'vitest';
import { orbitOfShot, parseShot, shotToJson } from './shots.ts';

describe('a cinematic shot is expanded into an orbit', () => {
  it('takes the whole bench as its subject where none is named', () => {
    const read = parseShot('establishing');
    expect(read).not.toBeNull();
    expect(read!.orbit.points).toHaveLength(3);
    expect(read!.orbit.points.map((point) => point.azimuth)).toEqual([-5, 30, 65]);
    expect(read!.orbit.points[0]!.target).toBeUndefined();
    expect(read!.orbit).toMatchObject({ dwell: 9, travel: 2.4, loop: true, repeat: 'forever' });
    expect(read!.shot).toEqual({ shot: 'establishing' });
  });

  it('goes round an arc by the way it is told, a robot its subject', () => {
    const read = parseShot({ shot: 'arc', subject: 'bus:A|0', arc: 180, framing: 'wide' }, []);
    expect(read!.orbit.points.map((point) => point.azimuth)).toEqual([30, 120, 210]);
    expect(read!.orbit.points.every((point) => point.target?.robot === 'bus:A|0')).toBe(true);
    expect(read!.orbit).toMatchObject({ loop: false, repeat: 'once' });
    expect(read!.orbit.points[0]).toMatchObject({ elevation: 30, distance: 1.3 });
    const back = parseShot({ shot: 'arc', subject: 'bus:A|0', arc: 180, direction: 'ccw' }, []);
    expect(back!.orbit.points.map((point) => point.azimuth)).toEqual([30, -60, -150]);
  });

  it('goes right round only when the arc is a whole turn', () => {
    const read = parseShot({ shot: 'orbit' }, []);
    expect(read!.orbit.points.map((point) => point.azimuth)).toEqual([30, 120, 210, 300]);
    expect(read!.orbit).toMatchObject({ loop: true, repeat: 'forever' });
  });

  it('holds a close-up, a plan and a profile still, on the lens it is given', () => {
    const close = parseShot({ shot: 'close-up', subject: 'bus:A|0' }, []);
    expect(close!.orbit.points).toHaveLength(1);
    expect(close!.orbit.points[0]).toMatchObject({ elevation: 22, distance: 0.5, lens: 45, target: { robot: 'bus:A|0' } });
    expect(close!.orbit).toMatchObject({ dwell: 0, travel: 0, loop: false, repeat: 'once' });
    expect(parseShot({ shot: 'top-down' }, [])!.orbit.points[0]).toMatchObject({ azimuth: 0, elevation: 78, distance: 1.3 });
    expect(parseShot({ shot: 'profile' }, [])!.orbit.points[0]).toMatchObject({ azimuth: 80, elevation: 28, distance: 1 });
    const long = parseShot({ shot: 'close-up', lens: 60 }, []);
    expect(long!.orbit.points[0]!.lens).toBe(60);
  });

  it('moves in, out and up over two viewpoints', () => {
    const inShot = parseShot({ shot: 'dolly-in' }, [])!;
    expect(inShot.orbit.points.map((point) => point.distance)).toEqual([1.3, 0.5]);
    expect(inShot.orbit).toMatchObject({ loop: false, repeat: 'once' });
    expect(parseShot({ shot: 'dolly-out' }, [])!.orbit.points.map((point) => point.distance)).toEqual([0.5, 1.3]);
    expect(parseShot({ shot: 'crane' }, [])!.orbit.points.map((point) => point.elevation)).toEqual([14, 62]);
    expect(parseShot({ shot: 'crane', elevation: 50 }, [])!.orbit.points.map((point) => point.elevation)).toEqual([14, 50]);
  });

  it('says what it cannot read and keeps the shot it can', () => {
    const said: string[] = [];
    const read = parseShot({ shot: 'hero', framing: 'huge', speed: 3 }, said);
    expect(read!.shot).toEqual({ shot: 'hero' });
    expect(said).toEqual(['a shot has shot, subject, arc, elevation, lens, framing, dwell, travel, direction; not "speed"', '"framing" is "wide", "medium" or "close"']);
    expect(parseShot('nope', said)).toBeNull();
    expect(said.at(-1)).toContain('is not a shot');
    expect(parseShot({ shot: 'arc', arc: 3 }, said)).not.toBeNull();
    expect(said.at(-1)).toContain('"arc" runs from 10 to 360');
  });

  it('keeps a camera\'s shot as the fields it was given', () => {
    expect(shotToJson({ shot: 'arc', subject: 'bus:A|0', framing: 'wide' })).toEqual({ shot: 'arc', subject: 'bus:A|0', framing: 'wide' });
    expect(orbitOfShot({ shot: 'top-down' }).points[0]!.elevation).toBe(78);
  });
});
