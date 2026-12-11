import { describe, expect, it } from 'vitest';
import { agoSaid, trayView, type SiteFacts, type ViewInput, type ViewItem, type ViewRow } from './view.ts';
import { turningOf } from './facts.ts';
import type { StationFacts } from '../bench/facts.ts';
import type { AgentCaller } from '../../shared/callers.ts';

const NOW = 1_760_000_000_000;
const START = 'http://127.0.0.1:47632/mcp.md';
const benchA: SiteFacts = { id: 'bench-a', label: 'bench-a', connected: true, word: 'live', buses: [6, 5], allowed: false, moving: null };
const benchB: SiteFacts = { id: 'bench-b', label: 'bench-b', connected: true, word: 'live', buses: [5], allowed: false, moving: null };
const seen = (name: string, agoMs: number, ...calling: string[]): AgentCaller => ({ name, lastMs: NOW - agoMs, calling });
const input = (sites: SiteFacts[], callers: AgentCaller[] = []): ViewInput => ({ sites, callers, link: { state: 'on', start: START }, nowMs: NOW });

/** A menu as lines of words: a chip's letters or a dot's kind before each, `---` for a separator, `(grey)` for a line not chosen. */
function lines(rows: ViewRow[]): string[] {
  return rows.map((row) => {
    if (row.kind === 'separator') {
      return '---';
    }
    const icon = row.icon === undefined ? '' : 'chip' in row.icon ? `[${row.icon.chip.text}${row.icon.chip.hue === null ? '' : ` ${row.icon.chip.hue}`}${row.icon.chip.pulse ? ' pulse' : ''}] ` : 'dot' in row.icon ? `(${row.icon.dot}) ` : 'link' in row.icon ? '(link) ' : '';
    return `${icon}${row.label}${row.enabled ? '' : ' (grey)'}${row.submenu === undefined ? '' : ' ›'}`;
  });
}

const segments = (view: ReturnType<typeof trayView>): string[] => view.bar.segments.map((segment) => `${segment.text}${segment.hue === null ? '' : ` ${segment.hue}`}${segment.pulse ? ' pulse' : ''}`);
const submenuOf = (view: ReturnType<typeof trayView>, label: string): ViewRow[] => (view.menu.find((row) => row.kind === 'item' && row.label.startsWith(label)) as ViewItem).submenu!;

describe('the tray, as the boards have it', () => {
  it('with nothing attached: a grey mark and M, and neither S nor A', () => {
    const view = trayView(input([]));
    expect(view.bar).toEqual({ lit: false, segments: [{ text: 'M', hue: null, pulse: false }], ring: false });
    expect(lines(view.menu)).toEqual([
      `(link) Copy agent URL — ${START}`,
      '---',
      'No station attached (grey)',
      '---',
      'No agent in the last 5 minutes (grey)',
      '---',
      '[M] Motion: off',
      '---',
      'Show console',
      'Quit NormaCore Cockpit',
    ]);
    expect(view.tooltip).toBe('NormaCore Cockpit · no station · no agent · motion off');
  });

  it('with stations up and an agent seen: S green, A grey', () => {
    const view = trayView(input([benchA, benchB], [seen('claude-code', 2 * 60_000 + 5_000)]));
    expect(view.bar.lit).toBe(true);
    expect(segments(view)).toEqual(['S2 green', 'A1', 'M']);
    expect(lines(view.menu)).toEqual([
      `(link) Copy agent URL — ${START}`,
      '---',
      '[S2 green] Stations, all connected',
      '(ok) bench-a · 2 buses, 11 servos ›',
      '(ok) bench-b · 1 bus, 5 servos ›',
      '---',
      '[A1] Agents, last 5 minutes',
      '(idle) claude-code · 2 min ago',
      '---',
      '[M] Motion: off',
      'Allow motion in the console…',
      '---',
      'Show console',
      'Quit NormaCore Cockpit',
    ]);
  });

  it('with agents calling: A blue, and what each calls', () => {
    const view = trayView(input([benchA, benchB], [seen('claude-code', 0, 'layout_set'), seen('claude-desktop', 0, 'screenshot')]));
    expect(segments(view)).toEqual(['S2 green', 'A2 blue', 'M']);
    expect(lines(view.menu).slice(6, 9)).toEqual(['[A2 blue] Agents, 2 calling', '(call) claude-code · calling layout_set', '(call) claude-desktop · calling screenshot']);
  });

  it('with Motion allowed: M yellow, the way to turn it off everywhere, and the site\'s own', () => {
    const view = trayView(input([{ ...benchA, allowed: true }, benchB], [seen('claude-code', 40_000)]));
    expect(segments(view)).toEqual(['S2 green', 'A1', 'M yellow']);
    expect(lines(view.menu).slice(9, 11)).toEqual(['[M yellow] Motion: allowed on bench-a', 'Turn motion off everywhere']);
    expect(view.menu.find((row) => row.kind === 'item' && row.label === 'Turn motion off everywhere')).toMatchObject({ action: { do: 'motion-off' }, accelerator: 'CommandOrControl+.' });
    const own = submenuOf(view, 'bench-a');
    expect(lines(own)).toEqual(['Bus 1 · 6 servos (grey)', 'Bus 2 · 5 servos (grey)', '---', '[M yellow] Motion: allowed', 'Turn motion off here', '---', 'Show in console']);
    expect(own.find((row) => row.kind === 'item' && row.label === 'Turn motion off here')).toMatchObject({ action: { do: 'motion-off', site: 'bench-a' } });
    expect(own.at(-1)).toMatchObject({ action: { do: 'site', site: 'bench-a' } });
  });

  it('while servos move: M red and pulsing, a ring round the bar, and who moves them', () => {
    const view = trayView(input([{ ...benchA, allowed: true, moving: 'console' }, benchB], [seen('claude-code', 0, 'servos_pose')]));
    expect(segments(view)).toEqual(['S2 green', 'A1 blue', 'M red pulse']);
    expect(view.bar.ring).toBe(true);
    expect(lines(view.menu).slice(9, 13)).toEqual(['[M red pulse] Motion: moving on bench-a', 'servos_pose from claude-code (grey)', 'Turn motion off everywhere', '---']);
    expect(lines(submenuOf(view, 'bench-a')).slice(3)).toEqual(['[M red pulse] Motion: moving', 'servos_pose from claude-code (grey)', 'Turn motion off here', '---', 'Show in console']);
    expect(view.square).toEqual({ lit: true, dot: 'red', pulse: true });
  });

  it('with a station lost: S orange, connected of attached, and the lost one\'s own menu', () => {
    const lost: SiteFacts = { ...benchB, connected: false, word: 'reconnecting' };
    const view = trayView(input([benchA, lost], [seen('claude-code', 60_000)]));
    expect(segments(view)).toEqual(['S1/2 orange', 'A1', 'M']);
    expect(lines(view.menu).slice(2, 5)).toEqual(['[S1/2 orange] Stations, 1 lost', '(ok) bench-a · 2 buses, 11 servos ›', '(lost) bench-b · lost, reconnecting ›']);
    expect(lines(submenuOf(view, 'bench-b'))).toEqual(['(lost) Lost, reconnecting (grey)', 'Bus 1 · 5 servos (grey)', '---', '[M] Motion: off while it is lost', '---', 'Show in console']);
    expect(view.square).toEqual({ lit: true, dot: 'orange', pulse: false });
  });
});

describe('the tray, beside the boards', () => {
  it('says servos turning that the console is not moving, and lights M for them', () => {
    const view = trayView(input([{ ...benchA, moving: 'station' }]));
    expect(segments(view)).toEqual(['S1 green', 'M red pulse']);
    expect(lines(view.menu)).toContain('[M red pulse] Servos turning on bench-a');
    expect(lines(view.menu)).toContain('servos turning, not moved by the console (grey)');
    expect(lines(submenuOf(view, 'bench-a'))).toContain('[M red pulse] Servos turning');
    // Motion is off: there is nothing to turn off, and the person is sent to the switches.
    expect(lines(view.menu)).toContain('Allow motion in the console…');
  });

  it('forgets an agent five minutes after its last call, unless it is calling', () => {
    expect(trayView(input([], [seen('old', 5 * 60_000 + 1)])).bar.segments.map((one) => one.text)).toEqual(['M']);
    expect(trayView(input([], [seen('slow', 9 * 60_000, 'servos_pose')])).bar.segments.map((one) => one.text)).toEqual(['A1', 'M']);
  });

  it('copies nothing while the link starts or after it failed, and says so', () => {
    expect(lines(trayView({ ...input([]), link: { state: 'starting' } }).menu)[0]).toBe('The agent link is starting… (grey)');
    expect(lines(trayView({ ...input([]), link: { state: 'failed' } }).menu)[0]).toBe('The agent link could not start (grey)');
  });

  it('says how long ago coarsely, so the menu changes once a minute at most', () => {
    expect(agoSaid(0)).toBe('just now');
    expect(agoSaid(59_999)).toBe('just now');
    expect(agoSaid(60_000)).toBe('1 min ago');
    expect(agoSaid(4 * 60_000 + 59_000)).toBe('4 min ago');
  });
});

describe('servos turning', () => {
  const facts = (torque: boolean, moving: boolean, velocity = 0): StationFacts =>
    ({ servoDevices: [{ buses: [{ motors: [{ live: { torque, moving, velocity } }] }] }] }) as unknown as StationFacts;

  it('are turning under their own torque; one moved by hand, with its torque off, is not', () => {
    expect(turningOf(facts(true, true))).toBe(true);
    expect(turningOf(facts(true, false, 40))).toBe(true);
    expect(turningOf(facts(true, false, 4))).toBe(false);
    expect(turningOf(facts(false, true, 400))).toBe(false);
  });
});

describe('DOGZILLA in the tray', () => {
  it('lists each DOGZILLA under its site and pulses M red during dogzilla_action', () => {
    const withDog: SiteFacts = { ...benchA, buses: [], dogzillas: ['DOGZILLA Lite'], allowed: true, moving: 'console' };
    const view = trayView(input([withDog], [seen('claude-code', 0, 'dogzilla_action')]));
    expect(segments(view)).toEqual(['S1 green', 'A1 blue', 'M red pulse']);
    expect(lines(view.menu)).toContain('(ok) bench-a · DOGZILLA Lite ›');
    expect(lines(view.menu)).toContain('dogzilla_action from claude-code (grey)');
    expect(lines(submenuOf(view, 'bench-a'))).toContain('DOGZILLA Lite (grey)');
    expect(lines(submenuOf(view, 'bench-a'))).toContain('dogzilla_action from claude-code (grey)');
  });
});
