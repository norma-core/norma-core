import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hud } from './client.ts';
import type { HudCommand, HudEvent } from './protocol.ts';
import { HUD_BUSY, settle, type Screen } from './settle.ts';

/** A worker whose next frame takes a known time, without a graphics device or a real wait. */
class DrawingWorker {
  static frameMs = 2500;
  static failing: string[] = [];
  onmessage: ((event: MessageEvent<HudEvent>) => void) | null = null;

  postMessage(command: HudCommand): void {
    if (command.type === 'init') {
      this.answer({ type: 'ready', backend: 'webgl' });
    } else if (command.type === 'settle') {
      setTimeout(() => this.answer({ type: 'settle', requestId: command.requestId, still: [], failing: DrawingWorker.failing }), DrawingWorker.frameMs);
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

  it('reports a slow frame that failed instead of calling it settled', async () => {
    DrawingWorker.failing = ['the graphics device rejected a command'];
    const report = settle(await screenDrawing(), 10_000);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await report).toEqual({ settled: false, waitedMs: 2500, still: [], failing: DrawingWorker.failing });
  });
});
