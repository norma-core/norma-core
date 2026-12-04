import { describe, expect, it } from 'vitest';
import { panelAsked, type Screen } from './picture.ts';
import type { Panel } from '../console/panels.ts';

const panel = (name: string, has: Partial<Panel> = {}): Panel => {
  const [kind, key] = name.split(' ') as [string, string | undefined];
  return { site: 'bench-a', kind, ...(key === undefined ? {} : { key }), name, rect: { x: 10, y: 20, w: 300, h: 200 }, empty: null, ...has };
};
const screenOf = (panels: Panel[], sites = ['bench-a']): Screen => ({ sites: () => sites, panels: () => panels });

describe('the page asked for the panel a picture is of', () => {
  const screen = screenOf([
    panel('bench', { rect: { x: 0, y: 0, w: 800.4, h: 600 } }),
    panel('bench close', { rect: null }),
    panel('camera camera:top', { title: 'Top camera' }),
    panel('camera camera:wrist', { title: 'Wrist', empty: 'the site shows no camera camera:wrist' }),
    panel('signals', { rect: { x: 0, y: 600, w: 0.4, h: 120 } }),
    panel('timeline', { site: 'bench-b' }),
  ], ['bench-a', 'bench-b']);

  it('answers which panel was named and where the screen has it', () => {
    // Its kind and key apart and as one name, its title where it shows one, its site, and its rectangle as the scene gave it.
    expect(panelAsked({ panel: 'top camera' }, screen)).toEqual({
      ok: true,
      result: { site: 'bench-a', panel: 'camera camera:top', kind: 'camera', key: 'camera:top', title: 'Top camera', rect: { x: 10, y: 20, w: 300, h: 200 } },
    });
    expect(panelAsked({ panel: 'bench' }, screen)).toEqual({ ok: true, result: { site: 'bench-a', panel: 'bench', kind: 'bench', rect: { x: 0, y: 0, w: 800.4, h: 600 } } });
    // In the site named, where one is; the first where none is.
    expect(panelAsked({ panel: 'timeline' }, screen, 'bench-b')).toMatchObject({ ok: true, result: { site: 'bench-b', panel: 'timeline' } });
    expect(panelAsked({ panel: 'timeline' }, screen)).toEqual({
      ok: false,
      error: { message: 'there is no panel "timeline" on site bench-a; its panels are bench, bench close, camera camera:top (Top camera), camera camera:wrist (Wrist), signals; site bench-b has one called that: name the site, as "site"' },
    });
  });

  it('refuses a panel there is nothing of to picture, and says why', () => {
    const refusal = (said: unknown, site?: string): string => {
      const answer = panelAsked(said, screen, site);
      return answer.ok ? 'answered' : answer.error.message;
    };
    // No scene has placed it yet.
    expect(refusal({ panel: 'bench close' })).toBe('the panel bench close of bench-a has no rectangle on the screen yet: no scene has placed it; wait for the console to draw it');
    // The scene draws nothing in it.
    expect(refusal({ panel: 'Wrist' })).toBe('the panel camera camera:wrist (Wrist) of bench-a shows nothing: the site shows no camera camera:wrist');
    // It is placed, with no room: on its way in.
    expect(refusal({ panel: 'signals' })).toBe('the panel signals of bench-a has no room on the screen yet (0 × 120 pixels): it is on its way to its place; wait for the console to draw it');
    // What names no panel is refused as the lookup refuses it.
    expect(refusal({ panel: 'camera' })).toBe('site bench-a has 2 panels of kind "camera"; name one by its kind and key: camera camera:top, camera camera:wrist');
    expect(refusal({ panel: 'bench' }, 'bench-c')).toBe('there is no site "bench-c"; the console shows several: bench-a, bench-b');
    for (const said of [null, undefined, {}, { panel: 3 }, 'bench']) {
      expect(refusal(said), JSON.stringify(said)).toContain('is no panel: a panel is called');
    }
    expect(panelAsked({ panel: 'bench' }, screenOf([], []))).toEqual({ ok: false, error: { message: 'the console shows no site, and so no panel' } });
  });
});
