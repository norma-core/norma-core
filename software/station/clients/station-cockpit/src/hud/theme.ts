/** Colours the canvas draws, as `0xRRGGBB`. The DOM gets the same values as CSS variables. */
export interface ThemeColors {
  readonly field: number;
  readonly panel: number;
  readonly panelEdge: number;
  readonly ink: number;
  readonly inkMuted: number;
  readonly inkFaint: number;
  readonly grid: number;
  readonly live: number;
  readonly pulse: number;
  readonly warn: number;
  readonly danger: number;
  readonly idle: number;
}

/** How a robot is drawn in 3D, from its description. */
export interface RobotStyle {
  /**
   * `solid`: lit plastic and metal. `toon`: one step of shade and a hard
   * outline, as a technical illustration. `hologram`: a thing made of light,
   * glowing on every side, with a halo.
   */
  style: 'solid' | 'toon' | 'hologram';
  /** The printed parts, and the servos that move them, where nothing else is said of them. */
  body: number;
  servos: number;
  /**
   * How bright a face turned squarely to the light is drawn, as a multiple of
   * its own colour: at 1 a part is the colour it is said to be. And the share
   * of that which reaches every face, turned to the light or not; the light
   * from above gives the rest (`lightingOf` in `robot.ts`).
   */
  light: number;
  fill: number;
  /** What the metal reflects: sky from above, ground from below. The sky is part of the fill. */
  sky: number;
  ground: number;
  /** The bench's floor under the robots, and the lines of the grid drawn on it. */
  floor: number;
  floorLine: number;
  /** The outline of the toon style. */
  outline: number;
  /**
   * The hologram style: the theme's own light, which a part too dark to be
   * seen as light is made up with, and the share of its colour a part gives
   * off from every face (the light on it adds the rest where it is lit).
   */
  wire: number;
  glow: number;
}

/**
 * Whether two robot styles say the same thing. Scenes reach a renderer as
 * copies, so a style is never the same object twice: compared by identity it
 * changed with every scene, and the lights were built again with each.
 */
export function sameRobotStyle(a: RobotStyle, b: RobotStyle): boolean {
  return (
    a.style === b.style &&
    a.body === b.body &&
    a.servos === b.servos &&
    a.light === b.light &&
    a.fill === b.fill &&
    a.sky === b.sky &&
    a.ground === b.ground &&
    a.floor === b.floor &&
    a.floorLine === b.floorLine &&
    a.outline === b.outline &&
    a.wire === b.wire &&
    a.glow === b.glow
  );
}

/**
 * Everything that decides how the interface looks, in one object. The scene
 * reads it and describes what to draw; PixiJS draws exactly that; the DOM
 * around the canvas gets the same values as CSS variables (`themeCss`). A
 * worker never has to read a stylesheet, and a direction can be changed,
 * compared or tested as data.
 */
export interface HudTheme {
  readonly id: string;
  readonly name: string;
  /** Drives native controls and scrollbars in the DOM. */
  readonly scheme: 'dark' | 'light';
  readonly colors: ThemeColors;
  /** Lane colours follow pin order, so a signal keeps its colour while it stays in place. */
  readonly laneColors: readonly number[];
  /**
   * The colours cameras are told apart by, in the station's order: the dot
   * before a camera's name on its picture, and the camera drawn where it is
   * on the bench with its name over it. The first is the accent colour, except
   * in a hologram, which is the accent colour's own light: there a camera
   * would vanish into the robots, and the first is the warm one instead.
   */
  readonly cameraColors: readonly number[];
  /** The parts of a station, each with the colour its activity is drawn in. */
  readonly families: ReadonlyArray<{ readonly bit: number; readonly color: number; readonly label: string }>;
  /** Font stacks, as CSS writes them. */
  readonly fonts: Readonly<{ display: string; mono: string }>;
  /** Weights, and tracking in pixels, for the kinds of text the HUD sets. */
  readonly text: Readonly<{
    word: number;
    wordTracking: number;
    label: number;
    labelTracking: number;
    value: number;
    readout: number;
  }>;
  /** Corner radii and the width of a panel's outline, in CSS pixels. */
  readonly shape: Readonly<{ panel: number; lane: number; small: number; strokeWidth: number }>;
  /** How solid the status block's panel is; lanes and the timeline are a little more solid. */
  readonly panelAlpha: number;
  /** Signal traces: the line, and the soft lines under it that make it glow. Empty for none. */
  readonly trace: Readonly<{ width: number; halo: ReadonlyArray<{ width: number; alpha: number }> }>;
  /** A glow behind the status word: blur radius and alpha. Alpha zero for none. */
  readonly wordGlow: Readonly<{ blur: number; alpha: number }>;
  readonly grid: Readonly<{ style: 'lines' | 'dots' | 'none'; step: number; alpha: number; dot: number }>;
  readonly robot: RobotStyle;
  /**
   * What only the DOM needs. Colours are CSS strings; the panel and its edge
   * are the canvas colours with these alphas.
   */
  readonly dom: Readonly<{
    panelAlpha: number;
    edgeAlpha: number;
    /** Background of buttons and inputs. */
    control: string;
    /** Tint behind a hovered row in the signal list. */
    wash: string;
    /** Tint behind a pinned row. */
    washStrong: string;
    /** Text on a button filled with the live colour. */
    onAccent: string;
    warnWash: string;
    dangerWash: string;
    /** A `background-image` for the page under the canvas; `none` for flat. */
    fieldImage: string;
  }>;
}

function hex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

function rgb(color: number, alpha: number): string {
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  return `rgb(${r} ${g} ${b} / ${alpha})`;
}

/** The theme as inline CSS variables, to set on the element that contains the DOM around a canvas. */
export function themeCss(theme: HudTheme): string {
  const c = theme.colors;
  const rules: Array<[string, string]> = [
    ['color-scheme', theme.scheme],
    ['--field', hex(c.field)],
    ['--panel', rgb(c.panel, theme.dom.panelAlpha)],
    ['--panel-edge', rgb(c.panelEdge, theme.dom.edgeAlpha)],
    ['--ink', hex(c.ink)],
    ['--ink-muted', hex(c.inkMuted)],
    ['--ink-faint', hex(c.inkFaint)],
    ['--live', hex(c.live)],
    ['--pulse', hex(c.pulse)],
    ['--warn', hex(c.warn)],
    ['--danger', hex(c.danger)],
    ['--idle', hex(c.idle)],
    ['--font', theme.fonts.display],
    ['--mono', theme.fonts.mono],
    ['--radius-panel', `${theme.shape.panel}px`],
    ['--radius-lane', `${theme.shape.lane}px`],
    ['--radius-small', `${theme.shape.small}px`],
    ['--control-bg', theme.dom.control],
    ['--wash', theme.dom.wash],
    ['--wash-strong', theme.dom.washStrong],
    ['--on-accent', theme.dom.onAccent],
    ['--warn-wash', theme.dom.warnWash],
    ['--danger-wash', theme.dom.dangerWash],
    ['--field-image', theme.dom.fieldImage],
  ];
  return rules.map(([name, value]) => `${name}:${value}`).join(';');
}
