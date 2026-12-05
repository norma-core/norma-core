import type { HudTheme } from './theme.ts';

const FALLBACKS = { display: "'Segoe UI', system-ui, sans-serif", mono: "'SF Mono', ui-monospace, 'Cascadia Mono', 'Menlo', monospace" };

/** Motion, video, sensors, commands and system: the bits `queueFamily` assigns. */
const FAMILIES = (motion: number, video: number, sensors: number, commands: number, system: number): HudTheme['families'] => [
  { bit: 2, color: motion, label: 'MOTION' },
  { bit: 4, color: video, label: 'VIDEO' },
  { bit: 8, color: sensors, label: 'SENSORS' },
  { bit: 16, color: commands, label: 'COMMANDS' },
  { bit: 1, color: system, label: 'SYSTEM' },
];

/**
 * Carbon: the engineer's console. Neutral and flat, rounded panels, a faint
 * grid, Inter and JetBrains Mono. The look the console started with.
 */
const carbon: HudTheme = {
  id: 'carbon',
  name: 'Carbon',
  scheme: 'dark',
  colors: {
    field: 0x05080f,
    panel: 0x0a101c,
    panelEdge: 0x2c4660,
    ink: 0xe8f2ff,
    inkMuted: 0x8ba2bd,
    inkFaint: 0x33465b,
    grid: 0x122036,
    live: 0x4dffb8,
    pulse: 0x38d6ff,
    warn: 0xffb443,
    danger: 0xff5163,
    idle: 0x6f8197,
  },
  laneColors: [0x38d6ff, 0x4dffb8, 0xffb443, 0xb48cff, 0xff7ab8, 0x9dff5c, 0x5cc8ff, 0xffe07a],
  cameraColors: [0x38d6ff, 0xffb443, 0xff7ab8, 0xb48cff],
  families: FAMILIES(0x4dffb8, 0x38d6ff, 0xb48cff, 0xffb443, 0x8ba2bd),
  fonts: { display: `'Inter', 'SF Pro Display', ${FALLBACKS.display}`, mono: `'JetBrains Mono', ${FALLBACKS.mono}` },
  text: { word: 800, wordTracking: 0, label: 600, labelTracking: 0, value: 700, readout: 700 },
  shape: { panel: 18, lane: 16, small: 8, strokeWidth: 1.5 },
  panelAlpha: 0.55,
  trace: { width: 2.5, halo: [] },
  wordGlow: { blur: 0, alpha: 0 },
  grid: { style: 'lines', step: 96, alpha: 1, dot: 0 },
  robot: { style: 'solid', body: 0xdde2e8, servos: 0x272c33, light: 1, fill: 0.6, sky: 0x9fb4c8, ground: 0x141a21, floor: 0x2d3447, floorLine: 0x4a6688, outline: 0, wire: 0, glow: 0 },
  dom: {
    panelAlpha: 0.78,
    edgeAlpha: 0.18,
    control: 'rgb(255 255 255 / 0.05)',
    wash: 'rgb(56 214 255 / 0.10)',
    washStrong: 'rgb(56 214 255 / 0.14)',
    onAccent: '#04140c',
    warnWash: 'rgb(255 180 67 / 0.12)',
    dangerWash: 'rgb(255 81 99 / 0.14)',
    fieldImage: 'none',
  },
};

/**
 * Daylight: print on paper. Ink lines on an off-white field, a hairline graph
 * grid, square corners and no glow; IBM Plex Sans and Mono. For bright rooms,
 * photographs and printouts.
 */
const daylight: HudTheme = {
  id: 'daylight',
  name: 'Daylight',
  scheme: 'light',
  colors: {
    field: 0xf4f3ee,
    panel: 0xffffff,
    panelEdge: 0xcfccc2,
    ink: 0x16181d,
    inkMuted: 0x5b616c,
    inkFaint: 0xa6aab3,
    grid: 0xe6e3da,
    live: 0x0b7d45,
    pulse: 0x1d4ed8,
    warn: 0xa8500b,
    danger: 0xc01030,
    idle: 0x868b95,
  },
  laneColors: [0x1d4ed8, 0xd4302a, 0x0b7d45, 0xa8500b, 0x6b21c8, 0x0e7490, 0xbe185d, 0x3f4652],
  cameraColors: [0x1d4ed8, 0xa8500b, 0x0b7d45, 0x6b21c8],
  families: FAMILIES(0x1d4ed8, 0xd4302a, 0x0e7490, 0xa8500b, 0x868b95),
  fonts: { display: `'IBM Plex Sans', 'Inter', ${FALLBACKS.display}`, mono: `'IBM Plex Mono', 'JetBrains Mono', ${FALLBACKS.mono}` },
  text: { word: 700, wordTracking: -1, label: 600, labelTracking: 1.4, value: 600, readout: 600 },
  shape: { panel: 6, lane: 4, small: 3, strokeWidth: 1 },
  panelAlpha: 0.88,
  trace: { width: 2, halo: [] },
  wordGlow: { blur: 0, alpha: 0 },
  grid: { style: 'lines', step: 48, alpha: 1, dot: 0 },
  // The floor is lit as a lit surface is, by lights measured for toon parts, and comes out about three quarters
  // of what it is said to be: it is said lighter than it is to be seen.
  robot: { style: 'toon', body: 0xece9e1, servos: 0x262a31, light: 1, fill: 0.6, sky: 0xffffff, ground: 0xcfcac0, floor: 0xf6f3ec, floorLine: 0xc6c0b3, outline: 0x16181d, wire: 0, glow: 0 },
  dom: {
    panelAlpha: 0.94,
    edgeAlpha: 0.9,
    control: 'rgb(22 24 29 / 0.05)',
    wash: 'rgb(29 78 216 / 0.08)',
    washStrong: 'rgb(29 78 216 / 0.14)',
    onAccent: '#ffffff',
    warnWash: 'rgb(168 80 11 / 0.10)',
    dangerWash: 'rgb(192 16 48 / 0.10)',
    fieldImage: 'none',
  },
};

/**
 * Cockpit: night operations. Luminous traces over deep blue, condensed type,
 * a grid of dots and a soft glow; Barlow Semi Condensed and JetBrains Mono.
 * The closest of the three to a game interface.
 */
const cockpit: HudTheme = {
  id: 'cockpit',
  name: 'Cockpit',
  scheme: 'dark',
  colors: {
    field: 0x04080d,
    panel: 0x071420,
    panelEdge: 0x1a5f80,
    ink: 0xeafcff,
    inkMuted: 0x8fd0e2,
    inkFaint: 0x215268,
    grid: 0x0e3a50,
    live: 0x62ffaa,
    pulse: 0x2ee0ff,
    warn: 0xffb42e,
    danger: 0xff4058,
    idle: 0x6a94a8,
  },
  laneColors: [0x2ee0ff, 0x62ffaa, 0xffb42e, 0xc08cff, 0xff7cc4, 0xccff52, 0x6fc0ff, 0xffe670],
  cameraColors: [0xffb42e, 0xff7cc4, 0xc08cff, 0x62ffaa],
  families: FAMILIES(0x62ffaa, 0x2ee0ff, 0xc08cff, 0xffb42e, 0x8fd0e2),
  fonts: { display: `'Barlow Semi Condensed', 'Inter', ${FALLBACKS.display}`, mono: `'JetBrains Mono', ${FALLBACKS.mono}` },
  text: { word: 700, wordTracking: 1, label: 600, labelTracking: 1.2, value: 700, readout: 700 },
  shape: { panel: 14, lane: 12, small: 6, strokeWidth: 1 },
  panelAlpha: 0.5,
  trace: { width: 2.25, halo: [{ width: 9, alpha: 0.07 }, { width: 5, alpha: 0.12 }] },
  wordGlow: { blur: 18, alpha: 0.55 },
  grid: { style: 'dots', step: 48, alpha: 0.9, dot: 2 },
  robot: { style: 'hologram', body: 0x50d3e1, servos: 0x2e8296, light: 1, fill: 0.6, sky: 0x1c4c68, ground: 0x060c12, floor: 0x0b1c2b, floorLine: 0x2a86a8, outline: 0, wire: 0x5cf0ff, glow: 0.5 },
  dom: {
    panelAlpha: 0.55,
    edgeAlpha: 0.55,
    control: 'rgb(46 224 255 / 0.06)',
    wash: 'rgb(46 224 255 / 0.10)',
    washStrong: 'rgb(46 224 255 / 0.16)',
    onAccent: '#02120a',
    warnWash: 'rgb(255 180 46 / 0.12)',
    dangerWash: 'rgb(255 64 88 / 0.14)',
    fieldImage: 'radial-gradient(110% 80% at 25% 15%, rgb(16 52 72 / 0.45), transparent 70%)',
  },
};

export const DEFAULT_THEME: HudTheme = carbon;

/** The visual directions, in the order the board shows them. */
export const DIRECTIONS: readonly HudTheme[] = [carbon, daylight, cockpit];

/** The theme named in `?theme=`, or the default. An unknown name is the default. */
export function themeFromParams(params: URLSearchParams): HudTheme {
  const id = params.get('theme');
  return DIRECTIONS.find((theme) => theme.id === id) ?? DEFAULT_THEME;
}
