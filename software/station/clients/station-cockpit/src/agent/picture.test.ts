import { describe, expect, it } from 'vitest';
import { panelAsked, type Screen } from './picture.ts';
import type { Panel } from '../console/panels.ts';
import type { FrameImage } from '../hud/frame.ts';
import type { Celsius } from '../../shared/agent-methods.ts';

const panel = (name: string, has: Partial<Panel> = {}): Panel => {
  const [kind, key] = name.split(' ') as [string, string | undefined];
  return { site: 'bench-a', kind, ...(key === undefined ? {} : { key }), name, rect: { x: 10, y: 20, w: 300, h: 200 }, empty: null, ...has };
};

/** A screen with these panels, whose cameras show the frames given by their site and key; one with no frame says why. */
function screenOf(panels: Panel[], sites = ['bench-a'], frames: Record<string, Omit<FrameImage, 'bytes' | 'mimeType' | 'width' | 'height'> | string> = {}, measured: Record<string, Celsius> = {}) {
  const asked: { site: string; key: string; scale: number; format: string }[] = [];
  const screen: Screen = {
    sites: () => sites,
    panels: () => panels,
    frame: async (site, key, scale, format) => {
      asked.push({ site, key, scale, format });
      const found = frames[`${site}:${key}`];
      if (found === undefined || typeof found === 'string') {
        throw new Error(found ?? 'no camera of that key is followed where the screen is drawn');
      }
      return { ...found, bytes: Uint8Array.from([1, 2, 3, 250]).buffer, mimeType: format === 'jpeg' ? 'image/jpeg' : 'image/png', width: Math.round(found.frameWidth * scale), height: Math.round(found.frameHeight * scale) };
    },
    celsius: (site, key) => measured[`${site}:${key}`] ?? null,
  };
  return { screen, asked };
}

describe('the page asked for the panel a picture is of', () => {
  const { screen, asked } = screenOf(
    [
      panel('bench', { rect: { x: 0, y: 0, w: 800.4, h: 600 } }),
      panel('bench close', { rect: null }),
      panel('camera camera:top', { title: 'Top camera' }),
      panel('camera camera:wrist', { title: 'Wrist', empty: 'the site shows no camera camera:wrist' }),
      panel('camera camera:side', { title: 'Side' }),
      panel('thermal camera:heat', { title: 'Heat' }),
      panel('signals', { rect: { x: 0, y: 600, w: 0.4, h: 120 } }),
      panel('servo-panel bus:5A00000001', { title: 'Lamp' }),
      panel('timeline', { site: 'bench-b' }),
      panel('thermal camera:cold', { site: 'bench-b', title: 'Cold' }),
    ],
    ['bench-a', 'bench-b'],
    {
      'bench-a:camera:top': { frameWidth: 1280, frameHeight: 720, atMs: 1_767_621_763_120.5, recorded: false },
      'bench-a:camera:heat': { frameWidth: 256, frameHeight: 192, atMs: null, recorded: true },
      'bench-a:camera:side': 'the camera has shown no frame yet; its stream is connecting',
      'bench-b:camera:cold': { frameWidth: 256, frameHeight: 192, atMs: null, recorded: false },
    },
    { 'bench-a:camera:heat': { least: 16.8, most: 58.9, centre: 19.5 } },
  );

  it('answers which panel was named and where the screen has it', async () => {
    // Its kind and key apart and as one name, its site, and its rectangle as the scene gave it. A panel that shows no camera is asked no frame.
    expect(await panelAsked({ panel: 'bench' }, screen)).toEqual({ ok: true, result: { site: 'bench-a', panel: 'bench', kind: 'bench', rect: { x: 0, y: 0, w: 800.4, h: 600 } } });
    // A kind made on the way that is placed by a robot's key is a panel like any other: its title, and no frame.
    expect(await panelAsked({ panel: 'lamp', scale: 2, format: 'jpeg' }, screen)).toEqual({
      ok: true,
      result: { site: 'bench-a', panel: 'servo-panel bus:5A00000001', kind: 'servo-panel', key: 'bus:5A00000001', title: 'Lamp', rect: { x: 10, y: 20, w: 300, h: 200 } },
    });
    // In the site named, where one is; the first where none is.
    expect(await panelAsked({ panel: 'timeline' }, screen, 'bench-b')).toMatchObject({ ok: true, result: { site: 'bench-b', panel: 'timeline' } });
    expect(await panelAsked({ panel: 'timeline' }, screen)).toEqual({
      ok: false,
      error: {
        message:
          'there is no panel "timeline" on site bench-a; its panels are bench, bench close, camera camera:top (Top camera), camera camera:wrist (Wrist), camera camera:side (Side), thermal camera:heat (Heat), signals, servo-panel bus:5A00000001 (Lamp); site bench-b has one called that: name the site, as "site"',
      },
    });
    expect(asked).toEqual([]);
  });

  it('answers a station camera\'s panel with the frame it is showing, in the size and the format asked for', async () => {
    // The frame at its own size and as a PNG where nothing is said: its bytes as base64, its own size, when it is from, and that it is live.
    expect(await panelAsked({ panel: 'Top camera' }, screen)).toEqual({
      ok: true,
      result: {
        site: 'bench-a',
        panel: 'camera camera:top',
        kind: 'camera',
        key: 'camera:top',
        title: 'Top camera',
        rect: { x: 10, y: 20, w: 300, h: 200 },
        frame: { data: Buffer.from([1, 2, 3, 250]).toString('base64'), mimeType: 'image/png', width: 1280, height: 720, frameWidth: 1280, frameHeight: 720, stream: 'video', atMs: 1_767_621_763_120.5, recorded: false },
      },
    });
    // A thermal camera's, at half its size as a JPEG: the frame recorded at the moment the timeline is paused on, with no moment of its own.
    expect(await panelAsked({ panel: 'thermal', scale: 0.5, format: 'jpeg' }, screen)).toMatchObject({
      ok: true,
      result: { panel: 'thermal camera:heat', frame: { mimeType: 'image/jpeg', width: 128, height: 96, frameWidth: 256, frameHeight: 192, stream: 'thermal', atMs: null, recorded: true } },
    });
    // A thermal frame says what it measures, as the console's summary says it: null where the camera is not calibrated. A video frame says nothing of it.
    expect(await panelAsked({ panel: 'Heat' }, screen)).toMatchObject({ ok: true, result: { frame: { celsius: { least: 16.8, most: 58.9, centre: 19.5 } } } });
    expect(await panelAsked({ panel: 'Cold' }, screen, 'bench-b')).toMatchObject({ ok: true, result: { frame: { stream: 'thermal', celsius: null } } });
    // The camera is asked for by its site and its key, as the panel has them.
    expect(asked).toEqual([
      { site: 'bench-a', key: 'camera:top', scale: 1, format: 'png' },
      { site: 'bench-a', key: 'camera:heat', scale: 0.5, format: 'jpeg' },
      { site: 'bench-a', key: 'camera:heat', scale: 1, format: 'png' },
      { site: 'bench-b', key: 'camera:cold', scale: 1, format: 'png' },
    ]);
    // A camera that has shown no frame has no picture: said with why, and not answered with its empty rectangle.
    expect(await panelAsked({ panel: 'Side' }, screen)).toEqual({
      ok: false,
      error: { message: 'the panel camera camera:side (Side) of bench-a has no frame to picture: the camera has shown no frame yet; its stream is connecting' },
    });
  });

  it('refuses a panel there is nothing of to picture, and says why', async () => {
    const before = asked.length;
    const refusal = async (said: unknown, site?: string): Promise<string> => {
      const answer = await panelAsked(said, screen, site);
      return answer.ok ? 'answered' : answer.error.message;
    };
    // No scene has placed it yet.
    expect(await refusal({ panel: 'bench close' })).toBe('the panel bench close of bench-a has no rectangle on the screen yet: no scene has placed it; wait for the console to draw it');
    // The scene draws nothing in it: a camera the site does not show is asked no frame.
    expect(await refusal({ panel: 'Wrist' })).toBe('the panel camera camera:wrist (Wrist) of bench-a shows nothing: the site shows no camera camera:wrist');
    // It is placed, with no room: on its way in.
    expect(await refusal({ panel: 'signals' })).toBe('the panel signals of bench-a has no room on the screen yet (0 × 120 pixels): it is on its way to its place; wait for the console to draw it');
    // What names no panel is refused as the lookup refuses it.
    expect(await refusal({ panel: 'camera' })).toBe('site bench-a has 3 panels of kind "camera"; name one by its kind and key: camera camera:top, camera camera:wrist, camera camera:side');
    expect(await refusal({ panel: 'bench' }, 'bench-c')).toBe('there is no site "bench-c"; the console shows several: bench-a, bench-b');
    for (const said of [null, undefined, {}, { panel: 3 }, 'bench']) {
      // oxlint-disable-next-line no-await-in-loop
      expect(await refusal(said), JSON.stringify(said)).toContain('is no panel: a panel is called');
    }
    expect(await panelAsked({ panel: 'bench' }, screenOf([], []).screen)).toEqual({ ok: false, error: { message: 'the console shows no site, and so no panel' } });
    expect(asked).toHaveLength(before);
  });
});
