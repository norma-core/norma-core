import type { CameraInfo, CameraStatus, ThermalStatus } from '@normacore/station-client';
import type { FrameImage } from './frame.ts';
import type { RobotSpec } from './robot.ts';
import type { Scene } from './scene.ts';
import type { TroubleKind } from './trouble.ts';
import type { ViewVisibilityReport } from './visibility.ts';

/**
 * Main thread to worker. The canvas travels once, at start-up; so does each
 * mesh of a robot, the first time it is sent.
 */
/**
 * Scenes per second at most; the ticker keeps animating between them. The console
 * builds no scene more often than this, since the HUD would drop it; and the HUD,
 * in turn, shows a camera's frame with the next scene's draw rather than in one
 * of its own.
 */
export const SCENE_INTERVAL_MS = 1000 / 30;

export type HudCommand =
  | { type: 'init'; canvas: OffscreenCanvas; width: number; height: number; dpr: number; backend: 'webgpu' | 'webgl'; collector?: Collector }
  | { type: 'resize'; width: number; height: number; dpr: number }
  /** Draw with the display (`restMs` null), or rest where nobody sees the screen: a tick every `restMs`. */
  | { type: 'pace'; restMs: number | null }
  /** A scene to draw, and the number of the latest change it was built at: what the frame drawn of it shows. */
  | { type: 'scene'; scene: Scene; change: number }
  /** A robot to draw, from its description; it appears with the next scene that names it: on its site's bench views, with the others in one scene, and in a tile of its own, filling it, wherever a scene places it. */
  | { type: 'robot'; spec: RobotSpec }
  | { type: 'robot.mesh'; id: string; file: string; buffer: ArrayBuffer }
  | { type: 'robot.settled'; id: string }
  | { type: 'robot.forget'; id: string }
  /** A site taken out of the console: its bench views, robots and camera streams go with it. */
  | { type: 'site.forget'; site: string }
  /** A camera to follow where it is drawn; its picture appears with the next scene that places it. The frames never leave the worker. */
  | { type: 'camera'; id: string; queue: string; url: string }
  | { type: 'camera.stop'; id: string }
  /** A thermal camera to follow where it is drawn, as a camera is; what its frames measure goes with the scene. */
  | { type: 'thermal'; id: string; queue: string; url: string }
  /** A thermal camera held at an entry of its queue as it was recorded, in place of its live frames, until it is shown live again. */
  | { type: 'thermal.at'; id: string; entry: bigint }
  /** A thermal camera back to its live frames. */
  | { type: 'thermal.live'; id: string }
  | { type: 'thermal.stop'; id: string }
  /** Asks a bench view what its camera has in frame over its orbit; the answer is a `view.visibility` event. */
  | { type: 'view.visibility'; requestId: number; view: string; samples: number }
  /** Asks what is still moving on the screen, to be answered after the next tick. */
  | { type: 'settle'; requestId: number }
  /**
   * Asks for the frame a camera or a thermal camera is showing, as an image at the frame's own size times `scale`;
   * the answer is a `frame` event. The one time a frame leaves the worker, and as an encoded copy: for a picture of it.
   */
  | { type: 'frame'; requestId: number; id: string; scale: number; format: 'png' | 'jpeg' };

/**
 * What a thermal camera shows in place of its live frames: a frame as it was
 * recorded, at a moment the timeline is paused on. It is read on the stream's
 * connection, so it takes a moment to arrive.
 */
export type ThermalHeld = { state: 'reading' } | { state: 'shown'; atMs: number | null } | { state: 'failed'; error: string };

/** A thermal camera's picture as last drawn: what it measures, and where its frame is from. */
export interface ThermalPicture {
  /** The sensor's size in pixels. */
  width: number;
  height: number;
  /** Station wall-clock time of the frame, in milliseconds; null where its entry carries none. */
  atMs: number | null;
  /** A frame as it was recorded; false for the newest the stream handed over. */
  recorded: boolean;
  /** What the picture measures in degrees Celsius, where the camera is calibrated; nulls where it is of raw values. */
  min: number | null;
  max: number | null;
  center: number | null;
  average: number | null;
}

/**
 * When PixiJS's collector frees what was not drawn, and how often it looks, in milliseconds. `unusedMs` must be
 * above the slowest frame: PixiJS marks what a frame uses with the time the frame began and looks once it has
 * ended, so a slower frame has what it just drew freed under it.
 */
export interface Collector {
  unusedMs: number;
  everyMs: number;
}

/** Worker to main thread. */
export type HudEvent =
  /** The worker's script has run: the worker is alive, and its renderer is starting. */
  | { type: 'started' }
  | { type: 'ready'; backend: string }
  /**
   * Something went wrong: a command that threw (`kind` absent; before `ready`, the HUD's start), or the drawing
   * (`kind` says how, `total` how many times since the start). The drawing's are said at once the first time, then
   * at most once a second.
   */
  | { type: 'failed'; message: string; kind?: TroubleKind; total?: number }
  | { type: 'camera.status'; id: string; status: CameraStatus; info: CameraInfo }
  /** What a thermal camera's stream says of itself, and whether its picture is held at a frame as it was recorded. */
  | { type: 'thermal.status'; id: string; status: ThermalStatus; held: ThermalHeld | null }
  /** A thermal camera's picture as last drawn, with every picture that changes what it measures; null where none is. */
  | { type: 'thermal.reads'; id: string; picture: ThermalPicture | null }
  /** What a bench view has in frame over its orbit; null where the view is not on the screen. */
  | { type: 'view.visibility'; requestId: number; report: ViewVisibilityReport | null; problem?: string }
  /** What is still moving on the screen, in words: empty once everything the last scene said has arrived; and what is going wrong with the drawing, empty where nothing is. */
  | { type: 'settle'; requestId: number; still: string[]; failing: string[]; frameAtMs: number | null }
  /** A frame was drawn of a scene built at a later change than any drawn before: the screen shows that change from `atMs`, on the page's clock. */
  | { type: 'drawn'; change: number; atMs: number }
  /** The frame a camera is showing, encoded; null, with why, where there is none to hand back. */
  | { type: 'frame'; requestId: number; frame: FrameImage | null; problem?: string };
