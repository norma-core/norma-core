import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hud } from './client.ts';
import type { HudCommand, HudEvent } from './protocol.ts';
import { HUD_BUSY, settle, type Screen } from './settle.ts';

/** A worker whose next frame takes a known time, without a graphics device or a real wait. */
class DrawingWorker {
  static frameMs = 2500;
  static failing: string[] = [];
  static frameAtMs: number | null = null;
  /** The change each scene sent was built at, and whether the worker draws what it is sent. */
  static scenes: number[] = [];
  static draws = true;
  onmessage: ((event: MessageEvent<HudEvent>) => void) | null = null;

  postMessage(command: HudCommand): void {
    if (command.type === 'init') {
      this.answer({ type: 'ready', backend: 'webgl' });
    } else if (command.type === 'settle') {
      setTimeout(() => this.answer({ type: 'settle', requestId: command.requestId, still: [], failing: DrawingWorker.failing, frameAtMs: DrawingWorker.frameAtMs }), DrawingWorker.frameMs);
    } else if (command.type === 'scene') {
      DrawingWorker.scenes.push(command.change);
      // A worker that draws says which change its frame shows; one that does not draw says nothing.
      if (DrawingWorker.draws) {
        this.answer({ type: 'drawn', change: command.change, atMs: 1_760_000_000_000 + command.change });
      }
    }
  }

  private answer(data: HudEvent): void {
    this.onmessage?.({ data } as MessageEvent<HudEvent>);
  }

  terminate(): void {}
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
});

afterEach(() => {
  hud?.destroy();
  hud = undefined;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
