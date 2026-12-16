// The app's content security policy forbids `unsafe-eval`; this gives PixiJS a way to work without it.
// oxlint-disable-next-line import/no-unassigned-import
import 'pixi.js/unsafe-eval';
import { Application, BitmapFontManager, BitmapText, Container, Graphics, Point, Text, TextStyle, type TextStyleFontWeight } from 'pixi.js';
import type { CameraInfo, CameraStatus, ThermalStatus } from '@normacore/station-client';
import { parseStl } from '../robot/stl.ts';
import type { BenchLabelStyle, Rect, Scene, SceneBench, SceneDots, SceneGrid, SceneLine, SceneRect, SceneRing, SceneText } from './scene.ts';
import { unqualified } from '../console/sites.ts';
import type { RobotStyle } from './theme.ts';
// Ahead of robot.ts on purpose: ubo.ts has to be evaluated before the 3D package adds its uniform parsers.
import { completeUniformUpload } from './ubo.ts';
// It brings the 3D package in, so it stays after ubo.ts: see above.
import { releaseReplacedGeometry } from './atlas.ts';
import { RobotView, type RobotSpec, MeshGeometries } from './robot.ts';
import { gridDots, gridLines } from './grid.ts';
import { BenchView, type ViewFrustum } from './bench.ts';
import type { ViewVisibilityReport } from './visibility.ts';
import { CameraView } from './camera.ts';
import { ThermalView } from './thermal.ts';
import { frameOf, type FrameImage, type NoFrame } from './frame.ts';
import { SCENE_INTERVAL_MS, type Collector, type ThermalHeld, type ThermalPicture } from './protocol.ts';
import { Traces } from './traces.ts';
import { namesOnBench, type NameSpot } from './labels.ts';
import { faded, stillHidden } from './behind.ts';
import { TroubleLog, type Trouble, type TroubleKind } from './trouble.ts';
import { viewChanges } from './parking.ts';
import { standingFor } from './standing.ts';

type Item = SceneRect | SceneLine | SceneRing | SceneDots | SceneGridDrawn;
/** A drawn shape: kept from scene to scene and redrawn only when what it shows changed. */
type Drawing = { kind: 'rect' | 'line' | 'ring' | 'dots' | 'grid'; object: Graphics; item?: Item; generation: number };
/** Everything about a label except where it is and what it says, as fields to compare: no key is built per scene. */
type Look = { font: string; size: number; weight: number; color: number; align: SceneText['align']; tracking: number; glow: string | null };
type Label = { kind: 'text'; object: Text | BitmapText; look: Look | null; text: string; generation: number };
type Node = Drawing | Label;
/**
 * A camera on the bench, on the screen: its name over it and the ring at its
 * lens, in the colour that is the camera's own. Both follow the camera as
 * the arm carries it.
 */
type CameraTag = {
  /** Its key in the renderer's own map: the bench view and the camera. */
  key: string;
  /** The camera's key as the console uses it across sites. */
  cameraKey: string;
  /** The bench view whose panel the camera is on. */
  benchId: string;
  /** The site whose bench the camera is on. */
  site: string;
  object: BitmapText;
  style: string;
  said: string;
  ring: Graphics;
  /** How the ring is drawn, as the scene last said: its colour, and its size and strength. */
  ringLook: { color: number; radius: number; width: number; alpha: number };
  /** Where the ring was last drawn, and how: it is drawn again only when that changes. */
  drawn: string;
  /** Whether the scene has this camera on the bench now; its name and ring follow it only while it has. */
  onBench: boolean;
  /** Whether its name is behind a robot nearer the camera, and how far its fade out or back has gone, as a robot's name's. */
  hidden: boolean;
  seen: number;
};

/**
 * One site's bench on the screen: its 3D view; the shape it is seen through,
 * its panel's rounded rectangle, drawn again only when the panel moves; and
 * where that panel is, as the cameras on the bench are seen through it.
 */
type BenchOnScreen = {
  /** The view's id: its site and its view key. */
  id: string;
  /** The site whose bench it is. */
  site: string;
  /** The view's name, the camera it looks through, and whose frustums it draws. */
  name: string;
  camera: string;
  frustums: unknown;
  view: BenchView;
  mask: Graphics;
  maskRect: (SceneRect & { radius: number }) | undefined;
  panel: Rect | null;
  /** Hidden, its GPU state freed until a scene shows it again (`hud/parking.ts`); not ticked meanwhile. */
  parked: boolean;
  /** The bench's corner, saying which viewpoint its camera is at: it moves without a scene saying so. */
  corner: { object: BitmapText; style: string; said: string } | null;
};

export interface RendererOptions {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  width: number;
  height: number;
  dpr: number;
  /** What to draw with: WebGPU, or WebGL where a machine has no WebGPU, or it is forced to be seen. */
  backend: 'webgpu' | 'webgl';
  /** How soon PixiJS's collector frees what is not drawn, where a test says so; a minute, looked at every half minute, otherwise. */
  collector?: Collector;
}

const DEFAULT_STROKE_WIDTH = 1.5;
/** How often what goes wrong in the drawing is told, after the first time: a device that rejects every frame says so sixty times a second. */
const TROUBLE_TOLD_EVERY_MS = 1000;

/**
 * A robot's name over one bench view: how it is written and what it says; whether the scene has it on the bench; how
 * plainly it is written there (`base`: faint while the robot is still coming); and whether it is behind a robot nearer
 * the camera, with how far its fade out or back has gone (`hud/behind.ts`).
 */
interface BenchName {
  object: BitmapText;
  style: string;
  said: string;
  benchId: string;
  robotId: string;
  site: string;
  on: boolean;
  base: number;
  hidden: boolean;
  seen: number;
}
/**
 * The name at the eye of a frustum a bench view draws of another view: whose frustum it is, in the frustum's colour.
 * A station camera's frustum has its camera's name already (`CameraTag`).
 */
interface EyeTag {
  object: BitmapText;
  style: string;
  said: string;
  /** The view that draws the frustum, and the view the frustum is of, by their ids. */
  benchId: string;
  eyeId: string;
  on: boolean;
  hidden: boolean;
  seen: number;
}
/** What a robot is drawn with until a scene brings its direction's style. */
/** How plainly a robot's name is written over its place while the robot is still coming. */
const NAME_COMING = 0.45;
/** How far a camera's name hangs above the camera, in metres in the scene. */
const CAMERA_NAME_GAP = 0.035;
/** The colours of the frustums a view draws of the others: one each, round again where there are more. */
const FRUSTUM_COLORS = [0x4cc9f0, 0xf72585, 0xffd166, 0x80ed99, 0xb18cff] as const;
const DEFAULT_ROBOT_STYLE: RobotStyle = { style: 'solid', body: 0x888888, servos: 0x222222, light: 1, fill: 0.6, sky: 0x9fb4c8, ground: 0x141a21, floor: 0x1a2232, floorLine: 0x4a6688, outline: 0, wire: 0, glow: 0 };

function drawRect(graphics: Graphics, rect: SceneRect): void {
  graphics.clear();
  if (rect.w <= 0 || rect.h <= 0) {
    return;
  }
  if (rect.alpha > 0) {
    graphics.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius ?? 0).fill({ color: rect.fill, alpha: rect.alpha });
  }
  if (rect.stroke !== undefined && (rect.strokeAlpha ?? 1) > 0) {
    graphics
      .roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius ?? 0)
      .stroke({ color: rect.stroke, alpha: rect.strokeAlpha ?? 1, width: rect.strokeWidth ?? DEFAULT_STROKE_WIDTH });
  }
}

/** Whether a line is a cursor, which breathes while its timeline is paused: a timeline's (`timeline.<site>.cursor`) or the recordings band's (`recordings.<site>.cursor`). */
function isCursor(key: string): boolean {
  return (key.startsWith('timeline.') || key.startsWith('recordings.')) && key.endsWith('.cursor');
}

function drawLine(graphics: Graphics, line: SceneLine): void {
  graphics.clear();
  const points = line.points;
  if (points.length < 4) {
    return;
  }
  graphics.moveTo(points[0]!, points[1]!);
  for (let index = 2; index < points.length; index += 2) {
    graphics.lineTo(points[index]!, points[index + 1]!);
  }
  graphics.stroke({ color: line.color, alpha: line.alpha, width: line.width });
}

/** Every dot is part of one path, so a grid of hundreds costs one shape. */
function drawDots(graphics: Graphics, dots: SceneDots): void {
  graphics.clear();
  const { points } = dots;
  if (points.length === 0 || dots.alpha <= 0) {
    return;
  }
  for (let index = 0; index < points.length; index += 2) {
    graphics.circle(points[index]!, points[index + 1]!, dots.radius);
  }
  graphics.fill({ color: dots.color, alpha: dots.alpha });
}

/** The grid as it was last drawn: what the scene says of it, and over what size. */
type SceneGridDrawn = SceneGrid & { width: number; height: number };

/**
 * The whole grid is one shape, whichever kind it is: drawn once, until the
 * direction, the size or the panels change. It stops at the panels' edges
 * (`grid.ts`), which are glass.
 */
function drawGrid(graphics: Graphics, grid: SceneGrid, width: number, height: number): void {
  graphics.clear();
  if (grid.alpha <= 0 || grid.step <= 0) {
    return;
  }
  if (grid.style === 'lines') {
    const lines = gridLines(grid, width, height);
    for (let index = 0; index < lines.length; index += 4) {
      graphics.moveTo(lines[index]!, lines[index + 1]!).lineTo(lines[index + 2]!, lines[index + 3]!);
    }
    graphics.stroke({ color: grid.color, alpha: grid.alpha, width: 1 });
    return;
  }
  const dots = gridDots(grid, width, height);
  for (let index = 0; index < dots.length; index += 2) {
    graphics.circle(dots[index]!, dots[index + 1]!, grid.dot / 2);
  }
  graphics.fill({ color: grid.color, alpha: grid.alpha });
}

function samePanels(a: readonly Rect[], b: readonly Rect[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index += 1) {
    const first = a[index]!;
    const second = b[index]!;
    if (first.x !== second.x || first.y !== second.y || first.w !== second.w || first.h !== second.h) {
      return false;
    }
  }
  return true;
}

function sameGrid(a: SceneGridDrawn | undefined, b: SceneGrid, width: number, height: number): boolean {
  return (
    a !== undefined &&
    a.style === b.style &&
    a.step === b.step &&
    a.dot === b.dot &&
    a.origin === b.origin &&
    a.color === b.color &&
    a.alpha === b.alpha &&
    a.width === width &&
    a.height === height &&
    samePanels(a.covered, b.covered)
  );
}

function drawRing(graphics: Graphics, ring: SceneRing): void {
  graphics.clear();
  graphics
    .circle(ring.x, ring.y, ring.radius)
    .stroke({ color: ring.color, alpha: 0.18 * ring.alpha, width: ring.thickness });
  if (ring.progress > 0) {
    // Like Canvas, an arc is joined to the path's current point, which on a
    // fresh path is the local origin. Start the path on the ring first.
    graphics.moveTo(ring.x, ring.y - ring.radius);
    const end = -Math.PI / 2 + ring.progress * Math.PI * 2;
    graphics
      .arc(ring.x, ring.y, ring.radius, -Math.PI / 2, end)
      .stroke({ color: ring.color, alpha: ring.alpha, width: ring.thickness });
  }
  // The ticker spins it around its own centre.
  graphics.pivot.set(ring.x, ring.y);
  graphics.position.set(ring.x, ring.y);
}

function textStyle(item: SceneText): TextStyle {
  return new TextStyle({
    fontFamily: item.font,
    fontSize: item.size,
    fontWeight: String(item.weight) as TextStyleFontWeight,
    fill: item.color,
    align: item.align,
    letterSpacing: item.tracking,
    // A glow is the one thing bitmap glyphs cannot do; the texts that have one stay canvas text.
    ...(item.glow && item.glow.alpha > 0 ? { dropShadow: { color: item.color, alpha: item.glow.alpha, blur: item.glow.blur, distance: 0 } } : {}),
  });
}

/** Everything about a label except where it is and what it says. */
function lookOf(item: SceneText, into: Look): Look {
  into.font = item.font;
  into.size = item.size;
  into.weight = item.weight;
  into.color = item.color;
  into.align = item.align;
  into.tracking = item.tracking;
  into.glow = item.glow && item.glow.alpha > 0 ? `${item.glow.blur}/${item.glow.alpha}` : null;
  return into;
}

function sameLook(a: Look | null, b: Look): boolean {
  return a !== null && a.font === b.font && a.size === b.size && a.weight === b.weight && a.color === b.color && a.align === b.align && a.tracking === b.tracking && a.glow === b.glow;
}

const scratchLook: Look = { font: '', size: 0, weight: 0, color: 0, align: 'left', tracking: 0, glow: null };

function samePoints(a: Float32Array, b: Float32Array): boolean {
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

function sameBox(a: { x: number; y: number; w: number; h: number }, b: typeof a): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

function sameRect(a: SceneRect | undefined, b: SceneRect): boolean {
  return (
    a !== undefined &&
    sameBox(a, b) &&
    a.fill === b.fill &&
    a.alpha === b.alpha &&
    a.radius === b.radius &&
    a.stroke === b.stroke &&
    a.strokeAlpha === b.strokeAlpha &&
    a.strokeWidth === b.strokeWidth
  );
}

function sameLine(a: SceneLine | undefined, b: SceneLine): boolean {
  return a !== undefined && a.color === b.color && a.width === b.width && a.alpha === b.alpha && samePoints(a.points, b.points);
}

function sameDots(a: SceneDots | undefined, b: SceneDots): boolean {
  return a !== undefined && a.radius === b.radius && a.color === b.color && a.alpha === b.alpha && samePoints(a.points, b.points);
}

function sameRing(a: SceneRing | undefined, b: SceneRing): boolean {
  return (
    a !== undefined && a.x === b.x && a.y === b.y && a.radius === b.radius && a.thickness === b.thickness && a.progress === b.progress && a.color === b.color && a.alpha === b.alpha
  );
}

/**
 * Draws a `Scene` with PixiJS. It keeps one object per scene key, so a label
 * that did not change is not rasterised again, and a shape that did not change
 * is not redrawn; graphics are redrawn in place. Rings and the cursor keep
 * animating on the ticker between scenes.
 */
export class HudRenderer {
  private readonly app: Application;
  private readonly layers = {
    /** The field's grid: the back of everything, under the panels as under the data. */
    field: new Container(),
    rects: new Container(),
    /** The bench in 3D, over the panel under it; its corners are cut to the panel's by a mask. */
    bench: new Container(),
    /** The cameras' live pictures; over the panels under them, under everything drawn over them. */
    pictures: new Container(),
    /** 3D views of robots; between the panels under them and everything drawn over them. */
    robots: new Container(),
    dots: new Container(),
    /** Every signal trace, in one shader; above the panels, under the lines and the text. */
    traces: new Container(),
    lines: new Container(),
    texts: new Container(),
    rings: new Container(),
  };
  private readonly nodes = new Map<string, Node>();
  private readonly robots = new Map<string, RobotView>();
  private readonly cameras = new Map<string, CameraView>();
  private readonly thermals = new Map<string, ThermalView>();
  /** The geometries of every robot's meshes, one per model and file. */
  private readonly geometries = new MeshGeometries();
  /** One 3D bench view per bench leaf the tree places, by the view's id (`site:view`); made the first time a scene gives it one. */
  private readonly benches = new Map<string, BenchOnScreen>();
  /** The views of each site, by site id: every one a robot of that site is added to. */
  private readonly benchesBySite = new Map<string, Set<string>>();
  /**
   * Every robot described, by qualified id. Each is on every bench view of its site, a view made later too, and has
   * a view of its own in a tile once a scene places it in one (`hud/standing.ts`).
   */
  private readonly robotSpecs = new Map<string, RobotSpec>();
  /** The meshes that have arrived for each robot, by qualified id and file, to replay into a view made later. */
  private readonly robotMeshes = new Map<string, Map<string, ArrayBuffer>>();
  /** Robots of which nothing more will arrive. */
  private readonly robotsSettled = new Set<string>();
  /** The robots the last scene placed, on a bench or in a tile, with nothing of them here to draw yet. */
  private robotsMissing: string[] = [];
  /** The labels over robots on a bench, by the view's id and the robot's; a robot on two views has two. */
  private readonly benchLabels = new Map<string, BenchName>();
  /** When the names were last placed: a name's fade goes on by the time since. */
  private namesAt = 0;
  private readonly cameraTags = new Map<string, CameraTag>();
  /** The names at the eyes of the frustums the bench views draw of other views, by the drawing view's id and the other's. */
  private readonly eyeTags = new Map<string, EyeTag>();
  /** Where each robot was last stood, as it was said: a robot is stood again only when that changes. */
  private readonly lastPlaces = new Map<string, string>();
  /** What each robot was last said to be made of, as written: a robot is painted again only when that changes. */
  private readonly lastMaterials = new Map<string, string>();
  private readonly anchor = new Point();
  private readonly lens = new Point();
  private readonly traces = new Traces();
  /** Raised with every scene; a node not stamped with the current one is gone from the scene. */
  private generation = 0;
  private width = 1;
  private height = 1;
  /** `WebGPU` or `WebGL`, as PixiJS reports it. */
  readonly backend: string;
  private pulse = 0;
  /** Whether anything is on the scene, or moved on it, that is not drawn yet. */
  private frameWanted = true;
  /** Who asked what is still moving, to be told after the next tick: once whatever scene came before the asking has been drawn. */
  private settleWaiters: Array<(still: string[], failing: string[], frameAtMs: number | null) => void> = [];
  /** What went wrong in the drawing: commands the graphics device refused, the device lost, frames that threw. */
  readonly trouble = new TroubleLog();
  /** Told what went wrong in the drawing, and how many times since the start: the first at once, then at most once a second. */
  onTrouble: ((trouble: Trouble, total: number) => void) | null = null;
  /** The latest trouble not yet told, and when one last was. */
  private troubleUntold: Trouble | null = null;
  private troubleToldAt = -Infinity;
  private destroyed = false;
  /** A thermal camera's picture, each time a new one is drawn: the words are made on the page, the picture here. */
  onThermalReads: ((id: string, picture: ThermalPicture | null) => void) | null = null;
  /** When the last frame was drawn: the rings turn by the time since, not by the ticker's step, when frames are few. */
  private drawnAt = -Infinity;
  /** A camera's frame is waiting to be shown; it is, with the next draw a scene's interval allows. */
  private pictured = false;
  /** How many frames were drawn, and when the last scene came: for a test or a measurement to read. */
  private drawn = 0;
  /** The latest change a scene taken was built at, and the latest a frame drawn shows: the second is behind the first until that scene is drawn. */
  private sceneChange = 0;
  private drawnChange = 0;
  /** When the last frame was drawn, on the clock every moment of the console is told on; null before the first. */
  private frameAtMs: number | null = null;
  /** Told each time a frame is drawn of a scene built at a later change than any before it: which change, and when. */
  onDrawn: ((change: number, atMs: number) => void) | null = null;

  /** How many frames have been drawn, and how many scenes have come: the two together say how much was drawn for nothing. */
  get counts(): { drawn: number; scenes: number } {
    return { drawn: this.drawn, scenes: this.generation };
  }

  /**
   * How often a frame is drawn for a decoration's sake alone: rings turn and
   * a cursor breathes with nothing else moving. The display's own rate would
   * be spent on them for as long as the console stood still.
   */
  private static readonly DECORATION_MS = 1000 / 30;

  private constructor(app: Application, width: number, height: number) {
    this.app = app;
    this.backend = app.renderer.name;
    // The size is the canvas's from the first scene on: a canvas that never changes size is never resized.
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    // The robots are drawn as a group of their own, so that they land between the panels and everything drawn over them.
    this.layers.robots.isRenderGroup = true;
    this.layers.traces.addChild(this.traces.view);
    app.stage.addChild(
      this.layers.field,
      this.layers.rects,
      this.layers.bench,
      this.layers.pictures,
      this.layers.robots,
      this.layers.dots,
      this.layers.traces,
      this.layers.lines,
      this.layers.texts,
      this.layers.rings,
    );
    app.ticker.maxFPS = 60;
    // The ticker goes on ticking, but a frame is drawn only when there is one to draw (see `tick`).
    app.ticker.remove(app.render, app);
    app.ticker.add(this.ticked);
  }

  /** Each turn of the ticker, or of the timer while the HUD rests (`pace`). */
  private readonly ticked = (): void => {
    // PixiJS asks for the next frame only once this one returns: a frame that threw stopped the drawing for good, in silence.
    try {
      this.tick();
    } catch (error) {
      // The frame that failed is still wanted.
      this.frameWanted = true;
      this.noteTrouble('frame', error instanceof Error ? error.message : String(error));
    }
    this.tellTrouble(performance.now());
    this.tellSettled();
  };
  static async create(options: RendererOptions): Promise<HudRenderer> {
    // Before the first renderer: it changes how every one after uploads uniforms.
    completeUniformUpload();
    const app = new Application();
    await app.init({
      canvas: options.canvas,
      width: options.width,
      height: options.height,
      resolution: options.dpr,
      autoDensity: true,
      antialias: true,
      backgroundAlpha: 0,
      preference: options.backend,
      powerPreference: 'high-performance',
      ...(options.collector ? { gcMaxUnusedTime: options.collector.unusedMs, gcFrequency: options.collector.everyMs } : {}),
    });
    // Text is drawn from bitmap glyphs: a number that changes thirty times a second is then only
    // a different set of quads, where canvas text was a picture drawn again each time. The glyphs
    // are rasterised once, at the screen's own density.
    BitmapFontManager.defaultOptions.resolution = Math.min(options.dpr, 2);
    const renderer = new HudRenderer(app, options.width, options.height);
    renderer.watchDevice(options.canvas);
    return renderer;
  }

  /**
   * Listens to what the graphics device says only to whoever listens: the
   * commands it rejects (each drops the frame it was in) and its loss. Without
   * this the only sign of either was a picture that was gone. PixiJS makes a
   * lost device again where it can, and says so through `contextChange`; the
   * new device is listened to in its turn.
   */
  private watchDevice(canvas: OffscreenCanvas | HTMLCanvasElement): void {
    const watch = (): void => {
      const device = (this.app.renderer as unknown as { gpu?: { device?: GPUDevice } }).gpu?.device;
      if (!device) {
        return;
      }
      device.addEventListener('uncapturederror', (event: GPUUncapturedErrorEvent) => this.noteTrouble('rejected', event.error.message.slice(0, 600)));
      void device.lost.then((info) => {
        // Destroyed is the renderer's own doing, at its end.
        if (info.reason !== 'destroyed' && !this.destroyed) {
          this.noteTrouble('lost', `${info.reason}: ${info.message}`.slice(0, 600));
        }
      });
    };
    watch();
    // WebGL loses its context on the canvas; PixiJS asks for it back.
    canvas.addEventListener('webglcontextlost', () => {
      if (!this.destroyed) {
        this.noteTrouble('lost', 'the WebGL context was lost');
      }
    });
    this.app.renderer.runners.contextChange.add({
      contextChange: () => {
        this.trouble.madeAgain(performance.now());
        watch();
        this.frameWanted = true;
      },
    });
  }

  /** Notes something that went wrong in the drawing, and tells of it: the first at once, a lost device at once, others at most once a second. */
  private noteTrouble(kind: TroubleKind, message: string): void {
    const now = performance.now();
    this.troubleUntold = this.trouble.note(kind, message, now);
    this.tellTrouble(now, kind === 'lost');
  }

  private tellTrouble(now: number, atOnce = false): void {
    const trouble = this.troubleUntold;
    if (!trouble || (!atOnce && now - this.troubleToldAt < TROUBLE_TOLD_EVERY_MS)) {
      return;
    }
    this.troubleUntold = null;
    this.troubleToldAt = now;
    this.onTrouble?.(trouble, this.trouble.total);
  }

  /** The timer the HUD ticks on while it rests. */
  private resting: ReturnType<typeof setInterval> | null = null;

  /**
   * With the display (`restMs` null), or resting where nobody sees the screen (`console/pace.ts`): the ticker
   * stopped, and a tick every `restMs`. A ticker kept running and told to draw less still woke with the display,
   * 120 times a second on a display that refreshes so.
   */
  pace(restMs: number | null): void {
    if (this.resting !== null) {
      clearInterval(this.resting);
      this.resting = null;
    }
    if (restMs === null) {
      this.app.ticker.start();
      return;
    }
    this.app.ticker.stop();
    this.resting = setInterval(this.ticked, restMs);
  }

  resize(width: number, height: number, dpr: number): void {
    if (this.app.renderer.resolution !== dpr) {
      this.app.renderer.resolution = dpr;
    }
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.app.renderer.resize(width, height);
    // A canvas made another size is blank until drawn into.
    this.frameWanted = true;
  }

  update(scene: Scene, change = 0): void {
    const generation = ++this.generation;
    this.frameWanted = true;
    this.sceneChange = Math.max(this.sceneChange, change);
    this.traces.draw(scene.traces, this.width, this.height);

    if (scene.grid) {
      const node = this.node('grid', 'grid') as Drawing;
      node.generation = generation;
      // The grid is the size of the HUD itself; it is drawn again only when that or the direction changes.
      if (!sameGrid(node.item as SceneGridDrawn | undefined, scene.grid, this.width, this.height)) {
        drawGrid(node.object, scene.grid, this.width, this.height);
        node.item = { ...scene.grid, width: this.width, height: this.height };
      }
    }

    for (const rect of scene.rects) {
      const node = this.node(rect.key, 'rect') as Drawing;
      node.generation = generation;
      if (!sameRect(node.item as SceneRect | undefined, rect)) {
        drawRect(node.object, rect);
        node.item = rect;
      }
    }
    // Where each robot stands is the scene's to say, every time: on its site's bench views, which have every robot
    // described, and in a tile of its own, whose view is made the first time a scene places it there.
    const standing = standingFor(scene, this.robotSpecs);
    this.robotsMissing = standing.missing;
    for (const id of standing.tiles) {
      this.tileFor(id);
    }
    for (const robot of scene.robots) {
      const view = this.robots.get(robot.id);
      if (!view) {
        continue;
      }
      // A tile shows its robot once it can be shown whole.
      view.view.visible = view.arrived;
      view.setRect(robot.rect);
      view.setStyle(robot.style, robot.materials);
      if (robot.pose) {
        view.setPose(robot.pose, robot.live === true);
      }
      view.setBody(robot.body, robot.live === true);
    }
    for (const camera of scene.cameras) {
      const view = this.cameras.get(camera.key);
      if (!view) {
        continue;
      }
      view.setRect(camera.rect);
    }
    for (const thermal of scene.thermals) {
      const view = this.thermals.get(thermal.key);
      if (!view) {
        continue;
      }
      view.setRect(thermal.rect);
      view.setPalette(thermal.palette);
    }
    // A bench view for each bench leaf the tree places: its robots where they stand, its cameras where they are, and its corner.
    // The cameras that are on a bench are kept apart, to take the others off it afterwards.
    const onBench = new Set<string>();
    const labelsOn = new Set<string>();
    const eyesOn = new Set<string>();
    const benched = new Set<string>();
    for (const bench of scene.benches) {
      benched.add(bench.id);
      const at = this.benchFor(bench);
      const { rect, radius } = bench;
      at.view.setRect(rect);
      at.view.setOrbit(bench.orbit);
      if (!sameRect(at.maskRect, { ...rect, fill: 0, alpha: 0, key: '', radius })) {
        at.mask.clear().roundRect(rect.x, rect.y, rect.w, rect.h, radius).fill(0xffffff);
        at.maskRect = { key: '', ...rect, fill: 0, alpha: 0, radius };
      }
      at.view.setLook(bench.look);
      at.panel = rect;
      at.name = bench.view;
      at.camera = bench.camera;
      at.frustums = bench.frustums;
      // The frustums it draws, as the scene worked them out: another view's from where that view's camera now is, in a colour
      // of its own; a station camera's is added below, once the cameras are where they are.
      const peers: ViewFrustum[] = [];
      let colour = 0;
      for (const drawn of bench.draws) {
        if (!('view' in drawn)) {
          continue;
        }
        const color = FRUSTUM_COLORS[colour++ % FRUSTUM_COLORS.length]!;
        const peer = this.benches.get(drawn.view)?.view;
        const pose = peer?.cameraPose();
        if (!peer || !pose) {
          continue;
        }
        // The eye is kept in frame where the scene says so (`layout/frustums.ts`): not that of a view which keeps eyes itself.
        const hold = drawn.eyeKept ? peer.eyeReach() : null;
        peers.push({ id: drawn.view, label: drawn.label, pose, color, ...(hold ? { hold } : {}) });
        // Whose frustum it is, at its eye, in its colour: a frustum without a name is anyone's.
        const tagKey = `${bench.id}>${drawn.view}`;
        eyesOn.add(tagKey);
        const tag = this.eyeTag(tagKey, bench.id, drawn.view, { ...bench.label, color });
        if (tag.said !== drawn.label) {
          tag.said = drawn.label;
          tag.object.text = drawn.label;
        }
        tag.on = true;
      }
      for (const robot of bench.robots) {
        labelsOn.add(`${bench.id}:${robot.id}`);
        const model = at.view.robot(robot.id);
        if (!model) {
          continue;
        }
        const place = JSON.stringify(robot.place);
        const placeKey = `${bench.id}:${robot.id}`;
        if (this.lastPlaces.get(placeKey) !== place) {
          this.lastPlaces.set(placeKey, place);
          at.view.place(robot.id, robot.place);
        }
        const materials = JSON.stringify(robot.materials);
        if (this.lastMaterials.get(placeKey) !== materials) {
          this.lastMaterials.set(placeKey, materials);
          at.view.paint(robot.id, robot.materials);
        }
        if (robot.pose) {
          model.setPose(robot.pose, robot.live === true);
        }
        model.setBody(robot.body, robot.live === true);
        // The bench says a robot's name, and why it is not there where it could not be read: that it is still
        // arriving is plain from the parts of it that are, and the words would run into its neighbours'.
        const text = robot.failed && robot.note ? `${robot.label}: ${robot.note}` : robot.label;
        const label = this.benchLabel(bench.id, robot.id, bench.label, bench.site);
        if (label.said !== text) {
          label.said = text;
          label.object.text = text;
        }
        // Its name is plain over a robot that is there, and faint over the place of one that is still coming.
        label.on = true;
        label.object.visible = true;
        label.base = at.view.revealed(robot.id) ? 1 : NAME_COMING;
        label.object.alpha = label.base * label.seen;
      }
      // Each camera on the bench is drawn where it is, in the colour that is its own, with its name over it in the same; the name follows it as the arm carries it.
      at.view.setCameras(bench.cameras);
      // A view may stand at a station camera and look through it; and draw a station camera's frustum, named, in that camera's own colour,
      // from where the camera is drawn. Not the one it looks through: that frustum is the whole of the view.
      at.view.setThrough(bench.through);
      for (const drawn of bench.draws) {
        const camera = 'camera' in drawn ? bench.cameras.find((one) => one.key === drawn.camera) : undefined;
        const frustum = camera ? at.view.stationFrustum(camera.key) : null;
        if (camera && frustum) {
          peers.push({ id: camera.key, label: camera.label, pose: frustum.pose, up: frustum.up, color: camera.color });
        }
      }
      at.view.setFrustums(peers);
      for (const camera of bench.cameras) {
        const tagKey = `${bench.id}:${camera.key}`;
        onBench.add(tagKey);
        const tag = this.cameraTag(tagKey, bench.id, camera.key, { ...bench.label, color: camera.color }, bench.site);
        if (tag.said !== camera.label) {
          tag.said = camera.label;
          tag.object.text = camera.label;
        }
        tag.ringLook = { color: camera.color, ...bench.ring };
        tag.onBench = true;
      }
      // The corner says which way the camera looks at the bench, for whoever wants to ask for that view by name.
      const corner = this.benchCornerOf(bench.label, at);
      corner.object.position.set(rect.x + 18, rect.y + rect.h - 18);
      corner.object.visible = true;
    }
    // A bench view the tree gives no more is off the screen, with the cameras that were on it; and parked, so that it
    // comes back drawn rather than with what PixiJS's collector freed meanwhile.
    this.layers.bench.visible = scene.benches.length > 0;
    const { park, wake } = viewChanges(this.benches, benched);
    for (const id of wake) {
      this.benches.get(id)!.parked = false;
    }
    for (const id of park) {
      const at = this.benches.get(id)!;
      at.parked = true;
      at.view.park();
    }
    for (const [id, at] of this.benches) {
      const shown = benched.has(id);
      at.view.view.visible = shown;
      at.mask.visible = shown;
      if (!shown) {
        at.panel = null;
        if (at.corner) {
          at.corner.object.visible = false;
        }
      }
    }
    for (const [key, tag] of this.cameraTags) {
      if (!onBench.has(key)) {
        tag.onBench = false;
        tag.object.visible = false;
        tag.ring.visible = false;
      }
    }
    for (const [key, label] of this.benchLabels) {
      if (!labelsOn.has(key)) {
        label.on = false;
        label.object.visible = false;
      }
    }
    for (const [key, tag] of this.eyeTags) {
      if (!eyesOn.has(key)) {
        tag.on = false;
        tag.object.visible = false;
      }
    }

    for (const dots of scene.dots) {
      const node = this.node(dots.key, 'dots') as Drawing;
      node.generation = generation;
      if (!sameDots(node.item as SceneDots | undefined, dots)) {
        drawDots(node.object, dots);
        node.item = dots;
      }
    }
    for (const line of scene.lines) {
      const node = this.node(line.key, 'line') as Drawing;
      node.generation = generation;
      if (!sameLine(node.item as SceneLine | undefined, line)) {
        drawLine(node.object, line);
        node.item = line;
      }
    }
    for (const ring of scene.rings) {
      const node = this.node(ring.key, 'ring') as Drawing;
      node.generation = generation;
      // The ticker turns these by their transform, which is no reason to draw them again.
      if (!sameRing(node.item as SceneRing | undefined, ring)) {
        drawRing(node.object, ring);
        node.item = ring;
      }
    }
    for (const item of scene.texts) {
      const node = this.node(item.key, 'text') as Label;
      node.generation = generation;
      if (!sameLook(node.look, lookOf(item, scratchLook))) {
        // Only a glowing label is drawn on a canvas; every other is bitmap glyphs.
        const glowing = scratchLook.glow !== null;
        if ((node.object instanceof BitmapText) === glowing) {
          node.object.destroy();
          node.object = glowing ? new Text({ text: '', style: textStyle(item) }) : new BitmapText({ text: '', style: textStyle(item) });
          this.layers.texts.addChild(node.object);
          node.text = '';
        } else {
          node.object.style = textStyle(item);
        }
        node.look = { ...scratchLook };
      }
      // A label's text is laid out again only when what it says changed.
      if (node.text !== item.text) {
        node.text = item.text;
        node.object.text = item.text;
      }
      node.object.anchor.set(item.align === 'center' ? 0.5 : item.align === 'right' ? 1 : 0, 0);
      node.object.position.set(item.x, item.y);
      node.object.alpha = item.alpha;
    }

    // A tile's view the scene places no more is hidden, and parked as a bench view is (`hud/parking.ts`).
    const tiled = new Set(scene.robots.map((robot) => robot.id));
    const tiles = viewChanges(this.robots, tiled);
    for (const id of tiles.wake) {
      this.robots.get(id)!.parked = false;
    }
    for (const id of tiles.park) {
      this.robots.get(id)!.park();
    }
    for (const [id, view] of this.robots) {
      if (!tiled.has(id)) {
        view.view.visible = false;
      }
    }
    for (const [id, view] of this.cameras) {
      if (!scene.cameras.some((camera) => camera.key === id)) {
        view.sprite.visible = false;
      }
    }
    for (const [id, view] of this.thermals) {
      if (!scene.thermals.some((thermal) => thermal.key === id)) {
        view.sprite.visible = false;
      }
    }

    for (const [key, node] of this.nodes) {
      if (node.generation !== generation) {
        node.object.destroy();
        this.nodes.delete(key);
      }
    }
  }

  /** What a bench view has in frame over its orbit, or null where no such view is on the screen. */
  /**
   * What on the screen is still on its way to where the last scene put it, in
   * words, each named by the bench view it is in: empty once all of it has
   * arrived. A camera walking its orbit, a picture streaming, a cursor
   * breathing go on for good, and are not counted.
   */
  unsettled(): string[] {
    const still: string[] = [];
    for (const at of this.benches.values()) {
      if (at.parked) {
        continue;
      }
      for (const what of at.view.unsettled()) {
        still.push(`${at.site} view ${at.name}: ${what}`);
      }
    }
    for (const [id, view] of this.robots) {
      if (view.moving && !view.parked) {
        still.push(`robot ${id} rising in its tile`);
      }
    }
    for (const id of this.robotsMissing) {
      still.push(`robot ${id} has no model here yet`);
    }
    return still;
  }

  /**
   * Says what is still moving, after the next tick: by then every command
   * that came before this one, the latest scene among them, has been taken,
   * and drawn where it changed anything. And what is going wrong with the
   * drawing: a frame the device dropped shows nothing of what it was sent.
   */
  afterNextTick(tell: (still: string[], failing: string[], frameAtMs: number | null) => void): void {
    this.settleWaiters.push(tell);
  }

  private tellSettled(): void {
    if (this.settleWaiters.length === 0) {
      return;
    }
    const waiting = this.settleWaiters;
    this.settleWaiters = [];
    const still = this.unsettled();
    const failing = this.trouble.words(performance.now());
    for (const tell of waiting) {
      tell(still, failing, this.frameAtMs);
    }
  }

  viewVisibility(view: string, samples: number): ViewVisibilityReport | null {
    const at = this.benches.get(view);
    if (!at) {
      return null;
    }
    // The report names the view as the tree does, not the console's site-qualified key, and each robot by the name
    // the bench gives it, falling back to its key without the site.
    const report = at.view.visibility(at.name, samples);
    for (const object of report.objects) {
      const named = this.benchLabels.get(`${at.id}:${object.id}`)?.said;
      object.label = named !== undefined && named !== '' ? named : (unqualified(object.id)?.key ?? object.id);
    }
    return report;
  }

  /**
   * A robot to draw: on every bench view of its site, now and made later, and in a tile of its own wherever a scene
   * places it in one. It stays out of sight until a scene gives it its place.
   */
  describeRobot(spec: RobotSpec): void {
    this.forgetRobot(spec.id);
    this.robotSpecs.set(spec.id, spec);
    // The robot's id says its site: the site's id, and its key in that site.
    for (const at of this.viewsOf(unqualified(spec.id)?.site ?? '')) {
      at.view.addRobot(spec.id, spec);
    }
  }

  robotMesh(id: string, file: string, buffer: ArrayBuffer): void {
    if (!this.robotSpecs.has(id)) {
      return;
    }
    // Kept for a view made after the mesh arrived, and given to every view now.
    const meshes = this.robotMeshes.get(id) ?? new Map<string, ArrayBuffer>();
    meshes.set(file, buffer);
    this.robotMeshes.set(id, meshes);
    const now = performance.now();
    for (const at of this.viewsOf(unqualified(id)?.site ?? '')) {
      const model = at.view.robot(id);
      if (model) {
        model.addMesh(file, () => parseStl(buffer));
        // The robot has grown under where it stands: it is stood on the floor again, and shown when it is whole.
        at.view.settled(id, now);
      }
    }
    this.robots.get(id)?.addMesh(file, () => parseStl(buffer), now);
  }

  /** Nothing more of a robot will arrive: what has is all there is, and it is shown. */
  robotSettled(id: string): void {
    if (!this.robotSpecs.has(id)) {
      return;
    }
    this.robotsSettled.add(id);
    const now = performance.now();
    for (const at of this.viewsOf(unqualified(id)?.site ?? '')) {
      at.view.complete(id, now);
    }
    this.robots.get(id)?.settle(now);
  }

  /** The view of a robot in a tile of its own, made the first time a scene places it in one, with what of it has arrived. */
  private tileFor(id: string): RobotView | null {
    const made = this.robots.get(id);
    if (made) {
      return made;
    }
    const spec = this.robotSpecs.get(id);
    if (!spec) {
      return null;
    }
    const view = new RobotView(spec, DEFAULT_ROBOT_STYLE, this.geometries);
    view.view.visible = false;
    this.layers.robots.addChild(view.view);
    this.robots.set(id, view);
    const now = performance.now();
    for (const [file, buffer] of this.robotMeshes.get(id) ?? []) {
      view.addMesh(file, () => parseStl(buffer), now);
    }
    if (this.robotsSettled.has(id)) {
      view.settle(now);
    }
    return view;
  }

  /** The views of one site, by its id: every bench view a robot of the site is added to. */
  private viewsOf(site: string): BenchOnScreen[] {
    const ids = this.benchesBySite.get(site);
    if (!ids) {
      return [];
    }
    return [...ids].flatMap((id) => {
      const at = this.benches.get(id);
      return at ? [at] : [];
    });
  }

  /** Gives a bench view just made the robots its site already has, their meshes, and whether they are whole. */
  private replayBenchRobots(at: BenchOnScreen): void {
    for (const [id, spec] of this.robotSpecs) {
      if (unqualified(id)?.site !== at.site) {
        continue;
      }
      at.view.addRobot(id, spec);
      for (const [file, buffer] of this.robotMeshes.get(id) ?? []) {
        at.view.robot(id)?.addMesh(file, () => parseStl(buffer));
      }
      if (this.robotsSettled.has(id)) {
        at.view.complete(id, performance.now());
      } else {
        at.view.settled(id, performance.now());
      }
    }
  }

  /** The bench view of a bench leaf on the screen, made the first time it is wanted: its view, seen through the shape of its panel. */
  private benchFor(bench: SceneBench): BenchOnScreen {
    let at = this.benches.get(bench.id);
    if (!at) {
      const view = new BenchView(this.geometries);
      const mask = new Graphics();
      view.view.mask = mask;
      this.layers.bench.addChild(view.view, mask);
      at = { id: bench.id, site: bench.site, name: bench.view, camera: bench.camera, frustums: bench.frustums, view, mask, maskRect: undefined, panel: null, parked: false, corner: null };
      this.benches.set(bench.id, at);
      const views = this.benchesBySite.get(bench.site) ?? new Set<string>();
      views.add(bench.id);
      this.benchesBySite.set(bench.site, views);
      this.replayBenchRobots(at);
    }
    return at;
  }

  /** A camera to show. Its stream runs here, and it stays invisible until a scene gives it its place. */
  camera(id: string, queue: string, url: string, report: (status: CameraStatus, info: CameraInfo) => void): void {
    this.cameraStop(id);
    const view = new CameraView(report);
    view.sprite.visible = false;
    this.layers.pictures.addChild(view.sprite);
    this.cameras.set(id, view);
    view.follow(queue, url);
  }

  cameraStop(id: string): void {
    const view = this.cameras.get(id);
    if (view) {
      view.destroy();
      this.cameras.delete(id);
      this.frameWanted = true;
    }
  }

  /**
   * The frame a camera or a thermal camera is showing, encoded as an image at
   * the frame's own size times `scale`; or why there is none. It is copied
   * here, where the frames are, and only when asked (`frame.ts`).
   */
  shownFrame(id: string, scale: number, format: 'png' | 'jpeg'): Promise<FrameImage | NoFrame> {
    return frameOf(this.cameras.get(id) ?? this.thermals.get(id) ?? null, scale, format);
  }

  /** A thermal camera to show. Its stream runs here, as a camera's does, and it stays invisible until a scene gives it its place. */
  thermal(id: string, queue: string, url: string, report: (status: ThermalStatus, held: ThermalHeld | null) => void): void {
    this.thermalStop(id);
    const view = new ThermalView(report);
    view.sprite.visible = false;
    this.layers.pictures.addChild(view.sprite);
    this.thermals.set(id, view);
    view.follow(queue, url);
  }

  /** A thermal camera held at an entry of its queue as it was recorded, in place of its live frames. */
  thermalAt(id: string, entry: bigint): void {
    this.thermals.get(id)?.at(entry);
  }

  /** A thermal camera back to its live frames. */
  thermalLive(id: string): void {
    this.thermals.get(id)?.live();
  }

  thermalStop(id: string): void {
    const view = this.thermals.get(id);
    if (view) {
      view.destroy();
      this.thermals.delete(id);
      this.frameWanted = true;
    }
  }

  forgetRobot(id: string): void {
    const site = unqualified(id)?.site ?? '';
    for (const at of this.viewsOf(site)) {
      at.view.removeRobot(id);
    }
    for (const key of [...this.lastPlaces.keys()]) {
      if (key.endsWith(`:${id}`)) {
        this.lastPlaces.delete(key);
        this.lastMaterials.delete(key);
      }
    }
    for (const [key, label] of [...this.benchLabels]) {
      if (label.robotId === id) {
        label.object.destroy();
        this.benchLabels.delete(key);
      }
    }
    this.robotSpecs.delete(id);
    this.robotMeshes.delete(id);
    this.robotsSettled.delete(id);
    const view = this.robots.get(id);
    if (view) {
      view.destroy();
      this.robots.delete(id);
    }
  }

  /**
   * Takes a site out: its bench views, its robots and its cameras' streams.
   * A site taken out of the console told the HUD nothing, and all of it
   * stayed: the streams read for nothing, the rest kept for good.
   */
  forgetSite(site: string): void {
    const ofSite = (id: string): boolean => unqualified(id)?.site === site;
    for (const id of new Set([...this.robotSpecs.keys(), ...this.robots.keys()])) {
      if (ofSite(id)) {
        this.forgetRobot(id);
      }
    }
    for (const id of this.benchesBySite.get(site) ?? []) {
      const at = this.benches.get(id);
      if (!at) {
        continue;
      }
      for (const [key, label] of [...this.benchLabels]) {
        if (label.benchId === id) {
          label.object.destroy();
          this.benchLabels.delete(key);
        }
      }
      for (const [key, tag] of [...this.cameraTags]) {
        if (tag.benchId === id) {
          tag.object.destroy();
          tag.ring.destroy();
          this.cameraTags.delete(key);
        }
      }
      for (const [key, tag] of [...this.eyeTags]) {
        if (tag.benchId === id || tag.eyeId === id) {
          tag.object.destroy();
          this.eyeTags.delete(key);
        }
      }
      for (const key of [...this.lastPlaces.keys()]) {
        if (key.startsWith(`${id}:`)) {
          this.lastPlaces.delete(key);
          this.lastMaterials.delete(key);
        }
      }
      at.view.destroy();
      at.mask.destroy();
      at.corner?.object.destroy();
      this.benches.delete(id);
    }
    this.benchesBySite.delete(site);
    for (const id of [...this.cameras.keys()]) {
      if (ofSite(id)) {
        this.cameraStop(id);
      }
    }
    for (const id of [...this.thermals.keys()]) {
      if (ofSite(id)) {
        this.thermalStop(id);
      }
    }
    this.frameWanted = true;
  }

  private node(key: string, kind: Node['kind']): Node {
    let node = this.nodes.get(key);
    if (!node) {
      node =
        kind === 'text'
          ? { kind, object: new BitmapText({ text: '', style: new TextStyle() }), look: null, text: '', generation: 0 }
          : { kind, object: new Graphics(), generation: 0 };
      const layer = this.layerOf(kind);
      layer.addChild(node.object);
      this.nodes.set(key, node);
    }
    return node;
  }

  /** The order of the layers is the order things are drawn: the grid, panels, robots, dots, traces, lines, text, rings. */
  private layerOf(kind: Node['kind']): Container {
    switch (kind) {
      case 'grid':
        return this.layers.field;
      case 'rect':
        return this.layers.rects;
      case 'dots':
        return this.layers.dots;
      case 'text':
        return this.layers.texts;
      case 'ring':
        return this.layers.rings;
      default:
        return this.layers.lines;
    }
  }

  /** The label over a robot on one bench view; made the first time it is wanted, and set again when how it is written changes. */
  private benchLabel(benchId: string, robotId: string, style: BenchLabelStyle, site: string): BenchName {
    const look = `${style.font}/${style.size}/${style.weight}/${style.color}/${style.tracking}`;
    const key = `${benchId}:${robotId}`;
    let label = this.benchLabels.get(key);
    if (!label) {
      const object = new BitmapText({ text: '', style: new TextStyle() });
      // The name hangs from the top of the robot's reach.
      object.anchor.set(0.5, 1);
      this.layers.texts.addChild(object);
      label = { object, style: '', said: '', benchId, robotId, site, on: false, base: 1, hidden: false, seen: 1 };
      this.benchLabels.set(key, label);
    }
    if (label.style !== look) {
      label.object.style = new TextStyle({ fontFamily: style.font, fontSize: style.size, fontWeight: String(style.weight) as TextStyleFontWeight, fill: style.color, letterSpacing: style.tracking });
      label.style = look;
    }
    return label;
  }

  /** The name at the eye of a frustum one bench view draws of another; made the first time it is wanted, and set again when how it is written changes. */
  private eyeTag(key: string, benchId: string, eyeId: string, style: BenchLabelStyle): EyeTag {
    const look = `${style.font}/${style.size}/${style.weight}/${style.color}/${style.tracking}`;
    let tag = this.eyeTags.get(key);
    if (!tag) {
      const object = new BitmapText({ text: '', style: new TextStyle() });
      // The name hangs from above the eye.
      object.anchor.set(0.5, 1);
      this.layers.texts.addChild(object);
      tag = { object, style: '', said: '', benchId, eyeId, on: false, hidden: false, seen: 1 };
      this.eyeTags.set(key, tag);
    }
    if (tag.style !== look) {
      tag.object.style = new TextStyle({ fontFamily: style.font, fontSize: style.size, fontWeight: String(style.weight) as TextStyleFontWeight, fill: style.color, letterSpacing: style.tracking });
      tag.style = look;
    }
    return tag;
  }

  /** A camera's name over it on one bench view, and the ring at its lens; made the first time they are wanted. */
  private cameraTag(key: string, benchId: string, cameraKey: string, style: BenchLabelStyle, site: string): CameraTag {
    const look = `${style.font}/${style.size}/${style.weight}/${style.color}/${style.tracking}`;
    let tag = this.cameraTags.get(key);
    if (!tag) {
      const object = new BitmapText({ text: '', style: new TextStyle() });
      // The name hangs from above the camera.
      object.anchor.set(0.5, 1);
      this.layers.texts.addChild(object);
      const ring = new Graphics();
      this.layers.lines.addChild(ring);
      tag = { key, cameraKey, benchId, site, object, style: '', said: '', ring, ringLook: { color: 0, radius: 0, width: 0, alpha: 0 }, drawn: '', onBench: false, hidden: false, seen: 1 };
      this.cameraTags.set(key, tag);
    }
    if (tag.style !== look) {
      tag.object.style = new TextStyle({ fontFamily: style.font, fontSize: style.size, fontWeight: String(style.weight) as TextStyleFontWeight, fill: style.color, letterSpacing: style.tracking });
      tag.style = look;
    }
    return tag;
  }

  /**
   * Draws the ring at a camera's lens, from where the camera is now, and
   * says where its name hangs: the names are placed together, the robots'
   * and the cameras', so that none is written over another. The ring is
   * drawn again only when it has moved.
   */
  private follow(tag: CameraTag): Point | null {
    const bench = this.benches.get(tag.benchId);
    const lens = bench ? bench.view.cameraPoint(tag.cameraKey, this.lens) : null;
    // The bench is seen through its panel: a camera carried out of it is not on the screen, and nor is its name.
    const panel = bench?.panel ?? null;
    const shown = lens !== null && panel !== null && lens.x >= panel.x && lens.x <= panel.x + panel.w && lens.y >= panel.y && lens.y <= panel.y + panel.h;
    tag.ring.visible = shown;
    if (!shown || !lens) {
      tag.drawn = '';
      return null;
    }
    const { color, radius, width, alpha } = tag.ringLook;
    const said = `${color} ${radius} ${width} ${alpha} ${lens.x.toFixed(1)} ${lens.y.toFixed(1)}`;
    if (tag.drawn !== said) {
      tag.drawn = said;
      tag.ring.clear().circle(lens.x, lens.y, radius).stroke({ color, alpha, width });
    }
    return bench!.view.cameraPoint(tag.cameraKey, this.anchor, CAMERA_NAME_GAP);
  }

  /** How much of a name written at `spot` is behind a robot nearer the camera than what it names (`hud/behind.ts`). */
  private behind(view: BenchView, name: BenchName | CameraTag | EyeTag, spot: NameSpot): number {
    // An eye stands back from the bench, with nothing of a robot between it and the camera that shows it: its name is never behind one.
    return 'robotId' in name ? view.nameHidden(name.robotId, spot) : 'cameraKey' in name ? view.cameraNameHidden(name.cameraKey, spot, CAMERA_NAME_GAP) : 0;
  }

  /** A bench's corner, in the corner's own hand; set again only when how it is written changes. */
  private benchCornerOf(style: BenchLabelStyle, at: BenchOnScreen): { object: BitmapText; style: string; said: string } {
    const key = `${style.font}/${style.size}/${style.weight}/${style.color}/${style.tracking}`;
    if (!at.corner) {
      const object = new BitmapText({ text: '', style: new TextStyle() });
      object.anchor.set(0, 1);
      this.layers.texts.addChild(object);
      at.corner = { object, style: '', said: '' };
    }
    const corner = at.corner;
    if (corner.style !== key) {
      corner.object.style = new TextStyle({ fontFamily: style.font, fontSize: style.size - 2, fontWeight: String(style.weight) as TextStyleFontWeight, fill: style.color, letterSpacing: style.tracking + 1.2 });
      corner.style = key;
    }
    return corner;
  }

  /**
   * Before each draw: the bench's camera goes on along its orbit, robots rise
   * into their places, and each camera's newest frame becomes its picture.
   * Then a frame is drawn if anything came of it, or if a scene did since the
   * last one. The ticker runs at the display's rate, twice or four times the
   * rate anything arrives: a frame drawn for each of them was twice or four
   * times the work of the drawing, on the processor and on the device, for
   * pictures that were the same.
   */
  private tick(): void {
    // What the geometry stores replaced in the frames before is read by nothing now.
    releaseReplacedGeometry();
    const now = performance.now();
    let moved = false;
    for (const at of this.benches.values()) {
      if (!at.parked) {
        moved = at.view.tick(now) || moved;
      }
    }
    for (const view of this.robots.values()) {
      if (!view.parked) {
        moved = view.tick(now) || moved;
      }
    }
    let pictured = false;
    for (const view of this.cameras.values()) {
      pictured = view.tick() || pictured;
    }
    for (const [id, view] of this.thermals) {
      if (view.tick()) {
        pictured = true;
        // The picture as drawn: what it measures where the camera's calibration gave degrees, and where its frame is from.
        this.onThermalReads?.(id, view.picture);
      }
    }
    this.pictured ||= pictured;
    // Each bench's corner says the viewpoint its camera is at or leaving.
    for (const at of this.benches.values()) {
      if (at.corner?.object.visible) {
        const said = (at.view.viewpoint ?? '').toUpperCase();
        if (at.corner.said !== said) {
          at.corner.said = said;
          at.corner.object.text = said;
        }
      }
    }
    // A robot's name goes over the top of its reach, and a camera's over its lens, wherever on the bench that is from
    // here; one that would be written over another is lifted just above it, and one not over its bench's panel is left
    // out (a name that leaked out of the panel landed in another site's timeline). The robots' names and the cameras'
    // are placed together: a camera's name was written over the robot's that carried it.
    // A name behind a robot nearer the camera fades out where it hangs, as that robot would hide it, and makes no other
    // name move for it; it fades back once it is clear (`hud/behind.ts`). Written on the picture, a name hung across
    // the lamp in front of its robot.
    const sinceNames = this.namesAt === 0 ? 0 : Math.min(100, now - this.namesAt);
    this.namesAt = now;
    const hung: Array<{ name: BenchName | CameraTag | EyeTag; x: number; y: number }> = [];
    for (const label of this.benchLabels.values()) {
      const anchor = label.on ? (this.benches.get(label.benchId)?.view.anchorOf(label.robotId, this.anchor) ?? null) : null;
      if (anchor) {
        hung.push({ name: label, x: anchor.x, y: anchor.y });
      } else if (label.on) {
        label.object.visible = false;
      }
    }
    // A camera's ring goes where the camera has been carried, and its name with it.
    for (const tag of this.cameraTags.values()) {
      const anchor = tag.onBench ? this.follow(tag) : null;
      if (anchor) {
        hung.push({ name: tag, x: anchor.x, y: anchor.y });
      } else {
        tag.object.visible = false;
      }
    }
    // The name of a frustum's eye goes where the eye has walked to.
    for (const tag of this.eyeTags.values()) {
      const anchor = tag.on ? (this.benches.get(tag.benchId)?.view.frustumPoint(tag.eyeId, this.anchor, CAMERA_NAME_GAP) ?? null) : null;
      if (anchor) {
        hung.push({ name: tag, x: anchor.x, y: anchor.y });
      } else {
        tag.object.visible = false;
      }
    }
    const namesByView = new Map<string, Array<{ name: BenchName | CameraTag | EyeTag; spot: NameSpot }>>();
    const shown: Array<BenchName | CameraTag | EyeTag> = [];
    for (const { name, x, y } of hung) {
      const at = this.benches.get(name.benchId);
      const panel = at?.panel ?? null;
      if (!at || !panel || x < panel.x || x > panel.x + panel.w || y < panel.y || y > panel.y + panel.h) {
        name.object.visible = false;
        continue;
      }
      const spot = { x, y, width: name.object.width, height: name.object.height };
      name.hidden = stillHidden(name.hidden, this.behind(at.view, name, spot));
      if (name.hidden) {
        name.object.position.set(Math.min(Math.max(spot.x, panel.x + spot.width / 2), panel.x + panel.w - spot.width / 2), spot.y);
        shown.push(name);
        continue;
      }
      const names = namesByView.get(name.benchId) ?? [];
      names.push({ name, spot });
      namesByView.set(name.benchId, names);
    }
    for (const [benchId, names] of namesByView) {
      const at = this.benches.get(benchId);
      const panel = at?.panel;
      if (!at || !panel) {
        continue;
      }
      const places = namesOnBench(names.map((one) => one.spot), panel);
      names.forEach(({ name, spot }, index) => {
        const place = places[index] ?? null;
        if (!place) {
          name.object.visible = false;
          return;
        }
        name.object.position.set(place.x, place.y);
        // Lifted over another name, or moved in from the panel's edge, it may now be over a nearer robot.
        if (place.x !== spot.x || place.y !== spot.y) {
          name.hidden = stillHidden(false, this.behind(at.view, name, { ...spot, x: place.x, y: place.y }));
        }
        shown.push(name);
      });
    }
    let fading = false;
    for (const name of shown) {
      name.seen = faded(name.seen, name.hidden, sinceNames);
      name.object.alpha = ('base' in name ? name.base : 1) * name.seen;
      name.object.visible = name.seen > 0;
      fading ||= name.seen > 0 && name.seen < 1;
    }
    moved ||= fading;
    // A camera's frame is shown with the next draw a scene's interval allows, not in one of its own: scenes come
    // thirty times a second, and a draw for the camera alone between them was one more draw for a picture a
    // moment sooner. Rings turning and a cursor breathing, with nothing else moving, get a draw at a rate of their own.
    const sinceDrawn = now - this.drawnAt;
    if (!this.frameWanted && !moved) {
      if (this.pictured && sinceDrawn >= SCENE_INTERVAL_MS) {
        this.pictured = false;
      } else {
        let decorating = false;
        for (const [key, node] of this.nodes) {
          // A timeline's cursor breathes; a console shows one timeline to a site.
          if ((node.kind === 'ring' || (node.kind === 'line' && isCursor(key))) && node.object.visible) {
            decorating = true;
            break;
          }
        }
        if (!decorating || sinceDrawn < HudRenderer.DECORATION_MS) {
          return;
        }
      }
    }
    this.frameWanted = false;
    this.pictured = false;
    this.pulse += sinceDrawn * 0.001;
    this.drawnAt = now;
    const breath = 0.7 + 0.3 * Math.sin(this.pulse * Math.PI);
    for (const [key, node] of this.nodes) {
      if (node.kind === 'ring') {
        node.object.rotation = this.pulse * 0.9;
      } else if (node.kind === 'line' && isCursor(key)) {
        node.object.alpha = breath;
      }
    }
    this.app.render();
    this.drawn += 1;
    // What the screen shows is the scene this frame was drawn of, and so the changes that scene was built at.
    this.frameAtMs = Date.now();
    if (this.sceneChange > this.drawnChange) {
      this.drawnChange = this.sceneChange;
      this.onDrawn?.(this.drawnChange, this.frameAtMs);
    }
  }

  destroy(): void {
    this.destroyed = true;
    if (this.resting !== null) {
      clearInterval(this.resting);
      this.resting = null;
    }
    for (const view of this.robots.values()) {
      view.destroy();
    }
    this.robots.clear();
    for (const view of this.cameras.values()) {
      view.destroy();
    }
    this.cameras.clear();
    for (const view of this.thermals.values()) {
      view.destroy();
    }
    this.thermals.clear();
    for (const at of this.benches.values()) {
      at.view.destroy();
      at.mask.destroy();
      at.corner?.object.destroy();
    }
    this.benches.clear();
    for (const tag of this.cameraTags.values()) {
      tag.object.destroy();
      tag.ring.destroy();
    }
    this.cameraTags.clear();
    for (const tag of this.eyeTags.values()) {
      tag.object.destroy();
    }
    this.eyeTags.clear();
    this.traces.destroy();
    this.app.destroy(true);
  }
}
