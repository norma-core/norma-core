import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hud } from './client.ts';
import type { FrameImage } from './frame.ts';
import type { HudCommand, HudEvent } from './protocol.ts';
import { HUD_BUSY, settle, type Screen } from './settle.ts';

// Drawing on the main thread, where the worker is given up on, without a graphics device or fonts to load.
vi.mock('./renderer.ts', () => ({ HudRenderer: { create: async () => ({ backend: 'WebGL', destroy: () => {} }) } }));
vi.mock('./fonts.ts', () => ({ loadFonts: async () => {} }));

/** A worker whose next frame takes a known time, without a graphics device or a real wait. */
class DrawingWorker {
  static frameMs = 2500;
  static failing: string[] = [];
  static frameAtMs: number | null = null;
  /** The change each scene sent was built at, and whether the worker draws what it is sent. */
  static scenes: number[] = [];
  static draws = true;
  /** The frame each camera is showing, by its key; a camera with none says why, and one named `slow` never answers. */
  static frames: Record<string, Omit<FrameImage, 'bytes' | 'mimeType' | 'width' | 'height'>> = {};
  static frameAsks: Extract<HudCommand, { type: 'frame' }>[] = [];
  /** How long the worker takes to say it runs, and then to have its renderer ready: at once where 0, never where null. */
  static startMs: number | null = 0;
  static readyMs: number | null = 0;
  static terminated = 0;
  onmessage: ((event: MessageEvent<HudEvent>) => void) | null = null;

  postMessage(command: HudCommand): void {
    if (command.type === 'init') {
      const after = (ms: number | null, then: () => void): void => {
        if (ms === 0) {
          then();
        } else if (ms !== null) {
          setTimeout(then, ms);
        }
      };
      after(DrawingWorker.startMs, () => {
        this.answer({ type: 'started' });
        after(DrawingWorker.readyMs, () => this.answer({ type: 'ready', backend: 'webgl' }));
      });
    } else if (command.type === 'settle') {
      setTimeout(() => this.answer({ type: 'settle', requestId: command.requestId, still: [], failing: DrawingWorker.failing, frameAtMs: DrawingWorker.frameAtMs }), DrawingWorker.frameMs);
    } else if (command.type === 'scene') {
      DrawingWorker.scenes.push(command.change);
      // A worker that draws says which change its frame shows; one that does not draw says nothing.
      if (DrawingWorker.draws) {
        this.answer({ type: 'drawn', change: command.change, atMs: 1_760_000_000_000 + command.change });
      }
    } else if (command.type === 'frame') {
      DrawingWorker.frameAsks.push(command);
      const shown = DrawingWorker.frames[command.id];
      if (command.id.endsWith('slow')) {
        return;
      }
      // Answered a moment later, as an encoder does; and out of the order asked, the later asked first.
      setTimeout(
        () =>
          this.answer(
            shown
              ? { type: 'frame', requestId: command.requestId, frame: { ...shown, bytes: Uint8Array.from([command.requestId]).buffer, mimeType: command.format === 'jpeg' ? 'image/jpeg' : 'image/png', width: shown.frameWidth * command.scale, height: shown.frameHeight * command.scale } }
              : { type: 'frame', requestId: command.requestId, frame: null, problem: 'the camera has shown no frame yet' },
          ),
        100 / command.requestId,
      );
    }
  }

  private answer(data: HudEvent): void {
    this.onmessage?.({ data } as MessageEvent<HudEvent>);
  }

  terminate(): void {
    DrawingWorker.terminated += 1;
  }
}

let hud: Hud | undefined;

async function screenDrawing(): Promise<Screen> {
  const canvas = { transferControlToOffscreen: () => ({}) } as unknown as HTMLCanvasElement;
  ({ hud } = await Hud.create(canvas, { width: 100, height: 100, dpr: 1 }));
  const drawing = hud;
  return {
    sentSince: () => true,
    assembling: () => false,
    afterNextFrame: (timeoutMs) => drawing.afterNextFrame(timeoutMs),
    now: () => performance.now(),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', DrawingWorker);
  DrawingWorker.frameMs = 2500;
  DrawingWorker.failing = [];
  DrawingWorker.frameAtMs = null;
  DrawingWorker.scenes = [];
  DrawingWorker.draws = true;
  DrawingWorker.frames = {};
  DrawingWorker.frameAsks = [];
  DrawingWorker.startMs = 0;
  DrawingWorker.readyMs = 0;
  DrawingWorker.terminated = 0;
});

afterEach(() => {
  hud?.destroy();
  hud = undefined;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('starting the HUD worker', () => {
  const canvas = (): HTMLCanvasElement => ({ transferControlToOffscreen: () => ({}) }) as unknown as HTMLCanvasElement;
  const size = { width: 100, height: 100, dpr: 1 };

  // The bug it guards: a worker that ran but took over ten seconds to start its renderer (the graphics device took two
  // minutes once) was given up on, and the main thread waited on the same device, then drew for the rest of the run.
  it('waits for a worker that runs, though its renderer is slow to be ready', async () => {
    DrawingWorker.startMs = 200;
    DrawingWorker.readyMs = 130_000;
    const created = Hud.create(canvas(), size);
    await vi.advanceTimersByTimeAsync(131_000);
    ({ hud } = await created);
    expect(hud.mode).toBe('worker');
    expect(hud.why).toBeNull();
    expect(DrawingWorker.terminated).toBe(0);
  });

  it('draws on the main thread, and says why, where the worker never runs', async () => {
    DrawingWorker.startMs = null;
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const created = Hud.create(canvas(), size);
    await vi.advanceTimersByTimeAsync(10_000);
    ({ hud } = await created);
    expect(hud.mode).toBe('main');
    expect(hud.why).toBe('the background renderer did not start in 10 s');
    expect(warned).toHaveBeenCalledWith('Drawing on the main thread: the background renderer did not start in 10 s.');
    expect(DrawingWorker.terminated).toBe(1);
  });

  it('gives a worker that runs five minutes to be ready, and no more', async () => {
    DrawingWorker.startMs = 200;
    DrawingWorker.readyMs = null;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let done = false;
    const created = Hud.create(canvas(), size).finally(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(299_000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    ({ hud } = await created);
    expect(hud.mode).toBe('main');
    expect(hud.why).toBe('the background renderer started, but was not ready in 300 s');
  });
});

describe('waiting for the HUD worker to draw', () => {
  // The bug it guards: every answer after two seconds was discarded, even with ten seconds left to settle.
  it('accepts a slow frame within the caller’s timeout', async () => {
    const report = settle(await screenDrawing(), 10_000);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await report).toEqual({ settled: true, waitedMs: 2500, still: [] });
  });

  it('stops at the caller’s deadline when the worker never answers', async () => {
    DrawingWorker.frameMs = 60_000;
    const screen = await screenDrawing();
    const start = screen.now();
    screen.sentSince = () => screen.now() >= start + 150;
    const report = settle(screen, 500);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await report).toEqual({ settled: false, waitedMs: 500, still: [HUD_BUSY] });
  });

  it('says when the newest frame was drawn, where the renderer says', async () => {
    DrawingWorker.frameAtMs = 1_760_000_000_500;
    const report = settle(await screenDrawing(), 10_000);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await report).toEqual({ settled: true, waitedMs: 2500, still: [], frameAtMs: 1_760_000_000_500 });
  });

  it('reports a slow frame that failed instead of calling it settled', async () => {
    DrawingWorker.failing = ['the graphics device rejected a command'];
    const report = settle(await screenDrawing(), 10_000);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await report).toEqual({ settled: false, waitedMs: 2500, still: [], failing: DrawingWorker.failing });
  });
});

describe('which change the screen shows', () => {
  const scene = {} as Parameters<Hud['render']>[0];

  it('sends each scene with the change it was built at, and knows the change drawn from what the renderer says', async () => {
    await screenDrawing();
    const told: number[] = [];
    hud!.onDrawn = (change) => told.push(change);
    expect(hud!.drawn).toEqual({ change: 0, atMs: null });
    hud!.render(scene, 3);
    await vi.advanceTimersByTimeAsync(100);
    expect(DrawingWorker.scenes).toEqual([3]);
    expect(hud!.drawn).toEqual({ change: 3, atMs: 1_760_000_000_003 });
    // The same change drawn again is nothing new.
    hud!.render(scene, 3);
    await vi.advanceTimersByTimeAsync(100);
    expect(told).toEqual([3]);
  });

  it('stays behind the latest change while the renderer draws nothing', async () => {
    await screenDrawing();
    hud!.render(scene, 2);
    await vi.advanceTimersByTimeAsync(100);
    // The window stops drawing: scenes of later changes are sent, and none is drawn.
    DrawingWorker.draws = false;
    hud!.render(scene, 5);
    await vi.advanceTimersByTimeAsync(100);
    expect(DrawingWorker.scenes).toEqual([2, 5]);
    expect(hud!.drawn.change).toBe(2);
    DrawingWorker.draws = true;
    hud!.render(scene, 6);
    await vi.advanceTimersByTimeAsync(100);
    expect(hud!.drawn.change).toBe(6);
  });
});

describe('the frame a camera is showing, asked of the worker', () => {
  it('asks by the camera\'s key with the size and the format, and gives each asking its own answer', async () => {
    await screenDrawing();
    DrawingWorker.frames = { 'bench-a:camera:top': { frameWidth: 1280, frameHeight: 720, atMs: 1_767_621_763_120, recorded: false }, 'bench-a:camera:heat': { frameWidth: 256, frameHeight: 192, atMs: null, recorded: true } };
    const top = hud!.frame('bench-a:camera:top', 1, 'png');
    const heat = hud!.frame('bench-a:camera:heat', 0.5, 'jpeg');
    await vi.advanceTimersByTimeAsync(200);
    expect(DrawingWorker.frameAsks).toEqual([
      { type: 'frame', requestId: 1, id: 'bench-a:camera:top', scale: 1, format: 'png' },
      { type: 'frame', requestId: 2, id: 'bench-a:camera:heat', scale: 0.5, format: 'jpeg' },
    ]);
    // The second was answered first: each answer goes to the asking it is for.
    expect(await top).toEqual({ bytes: Uint8Array.from([1]).buffer, mimeType: 'image/png', width: 1280, height: 720, frameWidth: 1280, frameHeight: 720, atMs: 1_767_621_763_120, recorded: false });
    expect(await heat).toEqual({ bytes: Uint8Array.from([2]).buffer, mimeType: 'image/jpeg', width: 128, height: 96, frameWidth: 256, frameHeight: 192, atMs: null, recorded: true });
  });

  it('says why a camera has no frame to hand back, and that the worker did not answer where it did not', async () => {
    await screenDrawing();
    const none = hud!.frame('bench-a:camera:side', 1, 'png');
    const told = expect(none).rejects.toThrow('the camera has shown no frame yet');
    await vi.advanceTimersByTimeAsync(200);
    await told;
    const slow = hud!.frame('bench-a:camera:slow', 1, 'png');
    const late = expect(slow).rejects.toThrow('the HUD did not answer in time');
    await vi.advanceTimersByTimeAsync(5000);
    await late;
    // A HUD that is gone answers so, and whoever was still waiting is told.
    const waiting = hud!.frame('bench-a:camera:slow', 1, 'png');
    const gone = expect(waiting).rejects.toThrow('the HUD is gone');
    hud!.destroy();
    await gone;
    await expect(hud!.frame('bench-a:camera:top', 1, 'png')).rejects.toThrow('the HUD is gone');
  });
});
