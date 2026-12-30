import type { CameraInfo, CameraStatus, ThermalStatus } from '@normacore/station-client';
import { SCENE_INTERVAL_MS, type Collector, type HudCommand, type HudEvent, type ThermalHeld, type ThermalPicture } from './protocol.ts';
import type { FrameImage, NoFrame } from './frame.ts';
import type { RobotSpec } from './robot.ts';
import type { Scene } from './scene.ts';
import { HUD_BUSY, type FrameReport } from './settle.ts';
import type { TroubleKind } from './trouble.ts';
import type { ViewVisibilityReport } from './visibility.ts';

/**
 * How long the worker has to say it runs (`started`), and then to have its renderer ready. Its script is loaded and run
 * in the first; the second is the fonts and the graphics device, which take seconds where software draws, and once
 * took over two minutes at a launch here. The main thread waits on the same device, and then draws on the page's time
 * for as long as the console runs: a worker that runs is waited for, and only one stuck past
 * minutes is given up on.
 */
const START_TIMEOUT_MS = 10_000;
const READY_TIMEOUT_MS = 300_000;
/** A local-storage setting of `main` forces drawing on the main thread; used to exercise the fallback. */
const MODE_KEY = 'normacore-cockpit.hud';
/** A local-storage setting of `webgl` forces the older graphics interface; for the same reason. */
const BACKEND_KEY = 'normacore-cockpit.backend';
/**
 * A local-storage setting of two numbers, `unused every` in milliseconds, makes PixiJS's collector free what was not
 * drawn for `unused` and look every `every`, in place of a minute and half a minute: for a test that needs it to run.
 */
const COLLECTOR_KEY = 'normacore-cockpit.gc';

export interface HudOptions {
  width: number;
  height: number;
  dpr: number;
  /** What to draw with. WebGPU is preferred, and WebGL is what a machine without it gets. */
  backend: 'webgpu' | 'webgl';
  /** How soon PixiJS's collector frees what is not drawn, where a test says; its own times otherwise. */
  collector?: Collector;
}

function storedCollector(): Collector | undefined {
  const said = typeof localStorage !== 'undefined' ? localStorage.getItem(COLLECTOR_KEY) : null;
  const [unusedMs, everyMs] = (said ?? '').trim().split(/\s+/).map(Number);
  return unusedMs !== undefined && everyMs !== undefined && unusedMs > 0 && everyMs > 0 ? { unusedMs, everyMs } : undefined;
}

/** How the drawing's trouble is said in the console's log. */
const TROUBLE_SAID: Record<TroubleKind, string> = {
  rejected: 'The graphics device rejected a command, and the frame it was in was not drawn',
  lost: 'The graphics device was lost',
  frame: 'Drawing a frame failed',
};

function storedBackend(): 'webgpu' | 'webgl' {
  return typeof localStorage !== 'undefined' && localStorage.getItem(BACKEND_KEY) === 'webgl' ? 'webgl' : 'webgpu';
}
export { SCENE_INTERVAL_MS };

/**
 * The main-thread half of the HUD. The canvas is handed to a Web Worker that
 * draws it with PixiJS, so rendering never competes with input or the DOM.
 * If the worker cannot start, drawing moves to the main thread instead.
 */
export class Hud {
  readonly mode: 'worker' | 'main';
  readonly backend: string | null = null;
  /** Why the HUD draws on the main thread, in words that follow "Drawing on the main thread: "; null in the worker. */
  readonly why: string | null = null;
  /** What each camera's stream says of itself: its state at once, its frame rate and lag a few times a second. */
  onCamera: ((id: string, status: CameraStatus, info: CameraInfo) => void) | null = null;
  /** What each thermal camera's stream says of itself: its state at once, its frame rate and whether it is calibrated; and whether its picture is held at a frame as it was recorded. */
  onThermal: ((id: string, status: ThermalStatus, held: ThermalHeld | null) => void) | null = null;
  /** Each thermal camera's picture as last drawn, as often as what it measures changes: what it measures in degrees where the camera is calibrated, and where its frame is from. */
  onThermalReads: ((id: string, picture: ThermalPicture | null) => void) | null = null;
  /** How many things have gone wrong since the start, each time one does: commands the HUD could not carry out, and trouble in the drawing. */
  onFailures: ((count: number) => void) | null = null;

  private readonly worker: Worker | null = null;
  /**
   * The latest change a frame drawn shows, and when that frame was drawn: the
   * renderer says which change each scene it draws was built at. Change 0,
   * the console as found, until a later one is drawn.
   */
  drawn: { change: number; atMs: number | null } = { change: 0, atMs: null };
  /** Told each time the screen shows a later change than it did. */
  onDrawn: ((change: number, atMs: number) => void) | null = null;

  private inline: {
    update(scene: Scene, change: number): void;
    resize(w: number, h: number, dpr: number): void;
    pace(restMs: number | null): void;
    robot(spec: RobotSpec): void;
    robotMesh(id: string, file: string, buffer: ArrayBuffer): void;
    robotSettled(id: string): void;
    forgetRobot(id: string): void;
    forgetSite(site: string): void;
    camera(id: string, queue: string, url: string): void;
    cameraStop(id: string): void;
    thermal(id: string, queue: string, url: string): void;
    thermalAt(id: string, entry: bigint): void;
    thermalLive(id: string): void;
    thermalStop(id: string): void;
    viewVisibility(view: string, samples: number): ViewVisibilityReport | null;
    shownFrame(id: string, scale: number, format: 'png' | 'jpeg'): Promise<FrameImage | NoFrame>;
    afterNextTick(tell: (still: string[], failing: string[], frameAtMs: number | null) => void): void;
    destroy(): void;
  } | null = null;
  private pending: Scene | null = null;
  /** When the scene waiting to be sent was built, and when the last one sent was. */
  private pendingAt = 0;
  private pendingChange = 0;
  private sentBuiltAt = -Infinity;
  private nextSettle = 1;
  private readonly settleWaiters = new Map<number, { resolve: (frame: FrameReport) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastSceneAt = 0;
  private disposed = false;
  private nextVisibility = 1;
  private readonly visibilityWaiters = new Map<number, { resolve: (report: ViewVisibilityReport) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private nextFrame = 1;
  private readonly frameWaiters = new Map<number, { resolve: (frame: FrameImage) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  /** Commands the HUD could not carry out, and the drawing's trouble as the renderer last counted it. */
  private commandFailures = 0;
  private drawingTroubles = 0;

  private constructor(mode: 'worker' | 'main', worker: Worker | null, backend: string | null, why: string | null = null) {
    this.mode = mode;
    this.worker = worker;
    this.backend = backend;
    this.why = why;
  }

  /**
   * Takes ownership of the canvas. On the fallback path the original canvas
   * has already been transferred to the failed worker, so it is replaced by a
   * fresh element in the same place; the caller should drop its old reference.
   */
  static async create(
    canvas: HTMLCanvasElement,
    size: { width: number; height: number; dpr: number },
  ): Promise<{ hud: Hud; canvas: HTMLCanvasElement }> {
    const collector = storedCollector();
    const options: HudOptions = { ...size, backend: storedBackend(), ...(collector ? { collector } : {}) };
    const forcedInline = typeof localStorage !== 'undefined' && localStorage.getItem(MODE_KEY) === 'main';
    const inWorker = !forcedInline && typeof Worker !== 'undefined' && 'transferControlToOffscreen' in canvas;
    let why = forcedInline ? `local storage asks for it (${MODE_KEY})` : 'this window cannot hand its canvas to a worker';
    if (inWorker) {
      try {
        const hud = await Hud.inWorker(canvas, options);
        return { hud, canvas };
      } catch (error) {
        // Drawing goes on on the main thread, and says why: that is all there is to go on when it happens on one machine.
        why = error instanceof Error ? error.message : String(error);
        console.warn(`Drawing on the main thread: ${why}.`);
      }
    }
    const fresh = canvas.isConnected ? canvas.cloneNode(false) as HTMLCanvasElement : canvas;
    if (fresh !== canvas) {
      canvas.replaceWith(fresh);
    }
    const hud = await Hud.onMainThread(fresh, options, why);
    return { hud, canvas: fresh };
  }

  private static inWorker(canvas: HTMLCanvasElement, options: HudOptions): Promise<Hud> {
    return new Promise<Hud>((resolve, reject) => {
      const offscreen = canvas.transferControlToOffscreen();
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      // Forward a camera's port once. Image data then travels straight from Electron to the worker.
      if (typeof window !== 'undefined' && window.cockpit?.mesh) {
        worker.addEventListener('message', (event) => {
          if (event.data?.type === 'cockpit:mesh' && event.ports.length === 1) {
            window.postMessage(event.data, '*', [event.ports[0]!]);
          }
        });
      }
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const fail = (reason: string): void => {
        clearTimeout(timeout);
        worker.terminate();
        reject(new Error(reason));
      };
      timeout = setTimeout(() => fail(`the background renderer did not start in ${START_TIMEOUT_MS / 1000} s`), START_TIMEOUT_MS);
      // The HUD exists only once the worker is ready; a camera status that comes first is for the same console.
      let ready: Hud | null = null;
      const pendingHud: Hud | null = null;
      worker.onerror = (event) => fail(`the background renderer failed: ${event.message || 'an error it did not name'}`);
      worker.onmessageerror = () => fail('a message from the background renderer could not be read');
      worker.onmessage = (event: MessageEvent<HudEvent>) => {
        const message = event.data;
        if (message?.type === 'started') {
          clearTimeout(timeout);
          timeout = setTimeout(() => fail(`the background renderer started, but was not ready in ${READY_TIMEOUT_MS / 1000} s`), READY_TIMEOUT_MS);
          return;
        }
        if (message?.type === 'camera.status') {
          // Before the renderer is ready too: a stream's first words are that it is connecting.
          const hud = ready ?? pendingHud;
          hud?.onCamera?.(message.id, message.status, message.info);
          return;
        }
        if (message?.type === 'thermal.status') {
          (ready ?? pendingHud)?.onThermal?.(message.id, message.status, message.held);
          return;
        }
        if (message?.type === 'thermal.reads') {
          (ready ?? pendingHud)?.onThermalReads?.(message.id, message.picture);
          return;
        }
        if (message?.type === 'ready') {
          clearTimeout(timeout);
          worker.onerror = null;
          worker.onmessageerror = null;
          // After start-up a failure is one command's, or the drawing's, not the HUD's: it is reported and the HUD goes on.
          worker.onmessage = (later: MessageEvent<HudEvent>) => {
            if (later.data?.type === 'failed') {
              ready?.failed(later.data);
            } else if (later.data?.type === 'camera.status') {
              ready?.onCamera?.(later.data.id, later.data.status, later.data.info);
            } else if (later.data?.type === 'thermal.status') {
              ready?.onThermal?.(later.data.id, later.data.status, later.data.held);
            } else if (later.data?.type === 'thermal.reads') {
              ready?.onThermalReads?.(later.data.id, later.data.picture);
            } else if (later.data?.type === 'view.visibility') {
              ready?.settleVisibility(later.data);
            } else if (later.data?.type === 'frame') {
              ready?.settleFrame(later.data);
            } else if (later.data?.type === 'settle') {
              ready?.answerSettle(later.data);
            } else if (later.data?.type === 'drawn') {
              ready?.noteDrawn(later.data.change, later.data.atMs);
            }
          };
          worker.onerror = (failure) => console.error('The HUD worker failed:', failure.message);
          ready = new Hud('worker', worker, message.backend);
          resolve(ready);
        } else if (message?.type === 'failed' && message.kind) {
          console.error(`${TROUBLE_SAID[message.kind]}:`, message.message);
        } else if (message?.type === 'failed') {
          fail(`the background renderer failed: ${message.message}`);
        }
      };
      const init: HudCommand = {
        type: 'init',
        canvas: offscreen,
        width: options.width,
        height: options.height,
        dpr: options.dpr,
        backend: options.backend,
        ...(options.collector ? { collector: options.collector } : {}),
      };
      worker.postMessage(init, [offscreen]);
    });
  }

  private static async onMainThread(canvas: HTMLCanvasElement, options: HudOptions, why: string): Promise<Hud> {
    const { HudRenderer } = await import('./renderer.ts');
    const { loadFonts } = await import('./fonts.ts');
    await loadFonts();
    // The renderer reports cameras into the HUD, which exists once the renderer does.
    let hud: Hud;
    const renderer = await HudRenderer.create({ canvas, ...options });
    hud = new Hud('main', null, renderer.backend, why);
    renderer.onThermalReads = (id, temperatures) => hud.onThermalReads?.(id, temperatures);
    renderer.onTrouble = (trouble, total) => hud.failed({ type: 'failed', kind: trouble.kind, message: trouble.message, total });
    renderer.onDrawn = (change, atMs) => hud.noteDrawn(change, atMs);
    hud.inline = {
      update: (scene, change) => renderer.update(scene, change),
      resize: (width, height, dpr) => renderer.resize(width, height, dpr),
      pace: (restMs) => renderer.pace(restMs),
      robot: (spec) => renderer.describeRobot(spec),
      robotMesh: (id, file, buffer) => renderer.robotMesh(id, file, buffer),
      robotSettled: (id) => renderer.robotSettled(id),
      forgetRobot: (id) => renderer.forgetRobot(id),
      forgetSite: (site) => renderer.forgetSite(site),
      camera: (id, queue, url) => renderer.camera(id, queue, url, (status, info) => hud.onCamera?.(id, status, info)),
      cameraStop: (id) => renderer.cameraStop(id),
      thermal: (id, queue, url) => renderer.thermal(id, queue, url, (status, held) => hud.onThermal?.(id, status, held)),
      thermalAt: (id, entry) => renderer.thermalAt(id, entry),
      thermalLive: (id) => renderer.thermalLive(id),
      thermalStop: (id) => renderer.thermalStop(id),
      viewVisibility: (view, samples) => renderer.viewVisibility(view, samples),
      shownFrame: (id, scale, format) => renderer.shownFrame(id, scale, format),
      afterNextTick: (tell) => renderer.afterNextTick(tell),
      destroy: () => renderer.destroy(),
    };
    return hud;
  }

  resize(width: number, height: number, dpr: number): void {
    if (width <= 0 || height <= 0) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'resize', width, height, dpr } satisfies HudCommand);
    } else {
      this.inline?.resize(width, height, dpr);
    }
    if (this.pending) {
      // The layout depends on the size; show the last scene again under the new one.
      const scene = this.pending;
      this.pending = null;
      this.render(scene);
    }
  }

  /** Draws with the display (`restMs` null), or rests where nobody sees the screen: a tick every `restMs` (`console/pace.ts`). */
  pace(restMs: number | null): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'pace', restMs } satisfies HudCommand);
    } else {
      this.inline?.pace(restMs);
    }
  }

  /**
   * Shows a scene soon; calls that arrive before the previous one is sent
   * collapse into the last. The renderer animates on its own between scenes.
   */
  render(scene: Scene, change = this.pendingChange): void {
    if (this.disposed) {
      return;
    }
    this.pending = scene;
    this.pendingAt = performance.now();
    this.pendingChange = change;
    if (this.timer !== null) {
      return;
    }
    const wait = Math.max(0, SCENE_INTERVAL_MS - (performance.now() - this.lastSceneAt));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, wait);
  }

  private flush(): void {
    const scene = this.pending;
    if (!scene || this.disposed) {
      return;
    }
    this.pending = null;
    this.lastSceneAt = performance.now();
    this.sentBuiltAt = this.pendingAt;
    if (this.worker) {
      this.worker.postMessage({ type: 'scene', scene, change: this.pendingChange } satisfies HudCommand);
    } else {
      this.inline?.update(scene, this.pendingChange);
    }
  }

  /** The renderer drew a frame of a scene built at a later change than any before. */
  private noteDrawn(change: number, atMs: number): void {
    if (change > this.drawn.change) {
      this.drawn = { change, atMs };
      this.onDrawn?.(change, atMs);
    }
  }

  /** Describes a robot to draw. It is sent once, and appears with each scene that places it: on its site's bench, in a tile of its own, or both. */
  describeRobot(spec: RobotSpec): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'robot', spec } satisfies HudCommand);
    } else {
      this.inline?.robot(spec);
    }
  }

  /** One mesh of a robot, as the station serves it. The buffer is handed over, not copied. */
  robotMesh(id: string, file: string, buffer: ArrayBuffer): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'robot.mesh', id, file, buffer } satisfies HudCommand, [buffer]);
    } else {
      this.inline?.robotMesh(id, file, buffer);
    }
  }

  /** That nothing more of a robot will arrive: what has is all there is, and it can be shown whole. */
  robotSettled(id: string): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'robot.settled', id } satisfies HudCommand);
    } else {
      this.inline?.robotSettled(id);
    }
  }

  forgetRobot(id: string): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'robot.forget', id } satisfies HudCommand);
    } else {
      this.inline?.forgetRobot(id);
    }
  }

  /** A site taken out of the console: its bench views, robots and camera streams go with it. */
  forgetSite(site: string): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'site.forget', site } satisfies HudCommand);
    } else {
      this.inline?.forgetSite(site);
    }
  }

  /** Has a camera followed where it is drawn. Its picture appears with the next scene that places it. */
  camera(id: string, queue: string, url: string): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'camera', id, queue, url } satisfies HudCommand);
    } else {
      this.inline?.camera(id, queue, url);
    }
  }

  cameraStop(id: string): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'camera.stop', id } satisfies HudCommand);
    } else {
      this.inline?.cameraStop(id);
    }
  }
  /** A thermal camera to follow where it is drawn. Its picture appears with the next scene that places it; the frames never leave the worker. */
  thermal(id: string, queue: string, url: string): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'thermal', id, queue, url } satisfies HudCommand);
    } else {
      this.inline?.thermal(id, queue, url);
    }
  }
  /** Holds a thermal camera at an entry of its queue as it was recorded, in place of its live frames; `thermalLive` shows those again. */
  thermalAt(id: string, entry: bigint): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'thermal.at', id, entry } satisfies HudCommand);
    } else {
      this.inline?.thermalAt(id, entry);
    }
  }

  thermalLive(id: string): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'thermal.live', id } satisfies HudCommand);
    } else {
      this.inline?.thermalLive(id);
    }
  }

  /** Has a thermal camera followed no more: it is read for nothing while nothing shows it. */
  thermalStop(id: string): void {
    if (this.disposed) {
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ type: 'thermal.stop', id } satisfies HudCommand);
    } else {
      this.inline?.thermalStop(id);
    }
  }

  /**
   * What a bench view has in frame over its orbit: each robot's box, sampled
   * across the orbit, and the fraction of objects seen. It is computed where
   * the robots' boxes are, in the worker, and answered by an event.
   */
  visibility(view: string, samples = 16): Promise<ViewVisibilityReport> {
    if (this.disposed) {
      return Promise.reject(new Error('the HUD is gone'));
    }
    if (!this.worker) {
      const report = this.inline?.viewVisibility(view, samples) ?? null;
      return report ? Promise.resolve(report) : Promise.reject(new Error(`there is no view ${JSON.stringify(view)} on the screen`));
    }
    const requestId = this.nextVisibility++;
    return new Promise<ViewVisibilityReport>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.visibilityWaiters.delete(requestId);
        reject(new Error('the HUD did not answer in time'));
      }, 5000);
      this.visibilityWaiters.set(requestId, { resolve, reject, timer });
      this.worker!.postMessage({ type: 'view.visibility', requestId, view, samples } satisfies HudCommand);
    });
  }

  /**
   * The frame a camera or a thermal camera is showing, as an image at the
   * frame's own size times `scale`: copied and encoded where the frames are,
   * in the worker, and answered by an event with the image's bytes handed
   * over. Rejects, with why, where there is no frame to hand back.
   */
  frame(id: string, scale: number, format: 'png' | 'jpeg'): Promise<FrameImage> {
    if (this.disposed) {
      return Promise.reject(new Error('the HUD is gone'));
    }
    if (!this.worker) {
      const asked = this.inline?.shownFrame(id, scale, format) ?? Promise.resolve<NoFrame>({ problem: 'the screen is not drawing' });
      return asked.then((found) => ('problem' in found ? Promise.reject(new Error(found.problem)) : found));
    }
    const requestId = this.nextFrame++;
    return new Promise<FrameImage>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.frameWaiters.delete(requestId);
        reject(new Error('the HUD did not answer in time'));
      }, 5000);
      this.frameWaiters.set(requestId, { resolve, reject, timer });
      this.worker!.postMessage({ type: 'frame', requestId, id, scale, format } satisfies HudCommand);
    });
  }

  private settleFrame(event: Extract<HudEvent, { type: 'frame' }>): void {
    const waiter = this.frameWaiters.get(event.requestId);
    if (!waiter) {
      return;
    }
    clearTimeout(waiter.timer);
    this.frameWaiters.delete(event.requestId);
    if (event.frame) {
      waiter.resolve(event.frame);
    } else {
      waiter.reject(new Error(event.problem ?? 'the camera has no frame to hand back'));
    }
  }

  /** Whether a scene built at or after `at` has been sent to be drawn: one that holds whatever had changed by then. */
  sentSince(at: number): boolean {
    return this.sentBuiltAt >= at;
  }

  /**
   * What is still moving on the screen, and what is going wrong with the
   * drawing, in words, as the renderer says after its next tick: by then it
   * has taken every scene sent before this asking. The caller's remaining
   * time is the deadline: discarding each slow reply and asking again can
   * otherwise leave a screen that is drawing forever reported as busy.
   */
  afterNextFrame(timeoutMs: number): Promise<FrameReport> {
    if (this.disposed) {
      return Promise.reject(new Error('the HUD is gone'));
    }
    if (!this.worker && !this.inline) {
      return Promise.reject(new Error('the HUD is not drawing'));
    }
    const requestId = this.nextSettle++;
    return new Promise<FrameReport>((resolve, reject) => {
      // Keep this request alive for the remaining settle budget, even when one software-rendered frame takes seconds.
      const timer = setTimeout(() => {
        this.settleWaiters.delete(requestId);
        resolve({ still: [HUD_BUSY], failing: [] });
      }, timeoutMs);
      this.settleWaiters.set(requestId, { resolve, reject, timer });
      if (this.worker) {
        this.worker.postMessage({ type: 'settle', requestId } satisfies HudCommand);
      } else {
        this.inline!.afterNextTick((still, failing, frameAtMs) => this.answerSettle({ type: 'settle', requestId, still, failing, frameAtMs }));
      }
    });
  }

  private answerSettle(event: Extract<HudEvent, { type: 'settle' }>): void {
    const waiter = this.settleWaiters.get(event.requestId);
    if (!waiter) {
      return;
    }
    clearTimeout(waiter.timer);
    this.settleWaiters.delete(event.requestId);
    waiter.resolve({ still: event.still, failing: event.failing, frameAtMs: event.frameAtMs });
  }

  /** Something went wrong after the HUD started: a command it could not carry out, or the drawing. It is said, and counted. */
  private failed(event: Extract<HudEvent, { type: 'failed' }>): void {
    if (event.kind) {
      this.drawingTroubles = event.total ?? this.drawingTroubles + 1;
      console.error(`${TROUBLE_SAID[event.kind]} (${this.drawingTroubles} since the start):`, event.message);
    } else {
      this.commandFailures += 1;
      console.error('The HUD could not carry out a command:', event.message);
    }
    this.onFailures?.(this.commandFailures + this.drawingTroubles);
  }

  private settleVisibility(event: Extract<HudEvent, { type: 'view.visibility' }>): void {
    const waiter = this.visibilityWaiters.get(event.requestId);
    if (!waiter) {
      return;
    }
    clearTimeout(waiter.timer);
    this.visibilityWaiters.delete(event.requestId);
    if (event.report) {
      waiter.resolve(event.report);
    } else {
      waiter.reject(new Error(event.problem ?? 'the view has no visibility report'));
    }
  }

  destroy(): void {
    this.disposed = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    for (const waiter of this.visibilityWaiters.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('the HUD is gone'));
    }
    this.visibilityWaiters.clear();
    for (const waiter of this.frameWaiters.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('the HUD is gone'));
    }
    this.frameWaiters.clear();
    for (const waiter of this.settleWaiters.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('the HUD is gone'));
    }
    this.settleWaiters.clear();
    this.worker?.terminate();
    this.inline?.destroy();
  }
}
