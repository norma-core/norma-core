import { DOMAdapter, type Adapter } from 'pixi.js';
import type { CameraInfo, CameraStatus, ThermalStatus } from '@normacore/station-client';
import type { HudCommand, HudEvent, ThermalHeld, ThermalPicture } from './protocol.ts';
import { loadFonts } from './fonts.ts';
import { HudRenderer } from './renderer.ts';

/**
 * What PixiJS may ask of its surroundings in the worker. Its own adapter for
 * workers is this and an XML parser, which weighs 57 kB and is there for
 * textures the HUD never loads; importing that adapter brings the parser.
 */
const WORKER_ADAPTER: Adapter = {
  createCanvas: (width, height) => new OffscreenCanvas(width ?? 0, height ?? 0),
  createImage: () => new Image(),
  getCanvasRenderingContext2D: () => OffscreenCanvasRenderingContext2D,
  getWebGLRenderingContext: () => WebGLRenderingContext,
  getNavigator: () => navigator,
  getBaseUrl: () => self.location.href,
  getFontFaceSet: () => (self as unknown as { fonts: FontFaceSet }).fonts,
  fetch: (url, options) => fetch(url, options),
  parseXML: () => {
    throw new Error('The HUD reads no XML.');
  },
};

/** The worker has no DOM; this is the whole of `self` that is used. */
interface WorkerScope {
  postMessage(message: HudEvent, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<HudCommand>) => void) | null;
}

const scope = self as unknown as WorkerScope;
DOMAdapter.set(WORKER_ADAPTER);

let renderer: HudRenderer | null = null;
/** Commands that arrived while the renderer was starting; it gets them before anything else. */
const early: HudCommand[] = [];
type Handler<K extends HudCommand['type']> = (command: Extract<HudCommand, { type: K }>) => void | Promise<void>;
const handled: { [K in HudCommand['type']]: Handler<K> } = {
  init: async (command) => {
    // Text is measured as it is created, so the fonts have to be in place first.
    await loadFonts();
    renderer = await HudRenderer.create(command);
    renderer.onThermalReads = reportReads;
    renderer.onTrouble = (trouble, total) => scope.postMessage({ type: 'failed', kind: trouble.kind, message: trouble.message, total });
    renderer.onDrawn = (change, atMs) => scope.postMessage({ type: 'drawn', change, atMs });
    scope.postMessage({ type: 'ready', backend: renderer.backend });
    for (const waiting of early.splice(0)) {
      // In the order it came: a mesh before the robot it belongs to would be dropped.
      // oxlint-disable-next-line no-await-in-loop
      await (handled[waiting.type] as (command: HudCommand) => void | Promise<void>)(waiting);
    }
  },
  resize: (command) => renderer?.resize(command.width, command.height, command.dpr),
  pace: (command) => renderer?.pace(command.restMs),
  scene: (command) => renderer?.update(command.scene, command.change),
  robot: (command) => renderer?.describeRobot(command.spec),
  'robot.mesh': (command) => renderer?.robotMesh(command.id, command.file, command.buffer),
  'robot.settled': (command) => renderer?.robotSettled(command.id),
  'robot.forget': (command) => renderer?.forgetRobot(command.id),
  'site.forget': (command) => renderer?.forgetSite(command.site),
  camera: (command) => renderer?.camera(command.id, command.queue, command.url, reportCamera(command.id)),
  'camera.stop': (command) => renderer?.cameraStop(command.id),
  thermal: (command) => renderer?.thermal(command.id, command.queue, command.url, reportThermal(command.id)),
  'thermal.at': (command) => renderer?.thermalAt(command.id, command.entry),
  'thermal.live': (command) => renderer?.thermalLive(command.id),
  'thermal.stop': (command) => renderer?.thermalStop(command.id),
  settle: (command) => {
    renderer?.afterNextTick((still, failing, frameAtMs) => scope.postMessage({ type: 'settle', requestId: command.requestId, still, failing, frameAtMs }));
  },
  'view.visibility': (command) => {
    const report = renderer?.viewVisibility(command.view, command.samples) ?? null;
    scope.postMessage({ type: 'view.visibility', requestId: command.requestId, report, ...(report ? {} : { problem: `there is no view ${JSON.stringify(command.view)} on the screen` }) });
  },
  frame: async (command) => {
    const found = (await renderer?.shownFrame(command.id, command.scale, command.format)) ?? { problem: 'the screen is not drawing' };
    if ('problem' in found) {
      scope.postMessage({ type: 'frame', requestId: command.requestId, frame: null, problem: found.problem });
    } else {
      // The image's bytes are handed over, not copied.
      scope.postMessage({ type: 'frame', requestId: command.requestId, frame: found }, [found.bytes]);
    }
  },
};

/** What was last said of each thermal camera, and when: its numbers four times a second, its state at once, and a hold at once. */
const thermalSaid = new Map<string, { at: number; state: string }>();

function reportThermal(id: string): (status: ThermalStatus, held: ThermalHeld | null) => void {
  return (status, held) => {
    const now = performance.now();
    const state = `${status.state}:${status.reason ?? ''}:${status.calibrated ?? ''}:${held?.state ?? ''}:${held?.state === 'failed' ? held.error : ''}`;
    const last = thermalSaid.get(id);
    if (last && last.state === state && now - last.at < CAMERA_EVERY_MS) {
      return;
    }
    thermalSaid.set(id, { at: now, state });
    scope.postMessage({ type: 'thermal.status', id, status, held });
  };
}

/** What was last said of each thermal camera's picture, and when: with every picture that changes what it measures, four times a second at most; a picture held at a recorded frame at once. */
const readsSaid = new Map<string, { at: number; said: string }>();

function reportReads(id: string, picture: ThermalPicture | null): void {
  const now = performance.now();
  // A tenth of a degree is as fine as the words say. A recorded picture is told by its moment too, and at once: it changes only as the timeline is scrubbed.
  const tenths = (value: number | null): string => (value === null ? '' : String(Math.round(value * 10)));
  const said = picture
    ? `${picture.recorded ? `at ${picture.atMs === null ? '' : Math.round(picture.atMs)}` : 'live'}:${picture.width}x${picture.height}:${tenths(picture.min)}:${tenths(picture.max)}:${tenths(picture.center)}:${tenths(picture.average)}`
    : '';
  const last = readsSaid.get(id);
  if (last && last.said === said && now - last.at < (picture?.recorded ? 0 : CAMERA_EVERY_MS)) {
    return;
  }
  readsSaid.set(id, { at: now, said });
  scope.postMessage({ type: 'thermal.reads', id, picture });
}

/** What was last said of each camera, and when: its numbers four times a second, its state at once. */
const said = new Map<string, { at: number; state: string }>();
const CAMERA_EVERY_MS = 250;

function reportCamera(id: string): (status: CameraStatus, info: CameraInfo) => void {
  return (status, info) => {
    const now = performance.now();
    const state = `${status.state}:${status.reason ?? ''}`;
    const last = said.get(id);
    if (last && last.state === state && now - last.at < CAMERA_EVERY_MS) {
      return;
    }
    said.set(id, { at: now, state });
    scope.postMessage({ type: 'camera.status', id, status, info });
  };
}

scope.onmessage = async (event) => {
  const command = event.data;
  try {
    if (command.type !== 'init' && !renderer) {
      early.push(command);
      return;
    }
    await (handled[command.type] as (command: HudCommand) => void | Promise<void>)(command);
  } catch (error) {
    scope.postMessage({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
};

// Said as soon as the script has run, before the fonts and the graphics device: a worker alive but slow to start its
// renderer is waited for, where one that never ran is given up on.
scope.postMessage({ type: 'started' });
