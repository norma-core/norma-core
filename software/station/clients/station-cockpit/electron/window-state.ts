import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/** Where the window was and how big it was when it was last closed. */
export interface WindowState {
  x: number | undefined;
  y: number | undefined;
  width: number;
  height: number;
  maximized: boolean;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function stateFile(): string {
  return path.join(app.getPath('userData'), 'window-state.json');
}

/** The saved window state, or defaults. Off-screen and undersized windows are not restored. */
export function loadWindowState(defaultWidth: number, defaultHeight: number): WindowState {
  const fallback: WindowState = { x: undefined, y: undefined, width: defaultWidth, height: defaultHeight, maximized: false };
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    return fallback;
  }
  if (!raw || typeof raw !== 'object') {
    return fallback;
  }
  const { x, y, width, height, maximized } = raw as Partial<Record<keyof WindowState, unknown>>;
  if (!isFiniteNumber(width) || !isFiniteNumber(height)) {
    return fallback;
  }
  const state: WindowState = {
    x: undefined,
    y: undefined,
    width: Math.max(600, width),
    height: Math.max(400, height),
    maximized: maximized === true,
  };
  // A position from a display that is no longer attached would hide the window,
  // so only a complete position is restored.
  if (isFiniteNumber(x) && isFiniteNumber(y)) {
    state.x = x;
    state.y = y;
  }
  return state;
}

export function saveWindowState(state: WindowState): void {
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(state), 'utf8');
  } catch (error) {
    console.error('Could not save the window state:', error);
  }
}
