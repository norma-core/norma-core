import { BufferImageSource, Sprite, Texture } from 'pixi.js';
import { cockpitSocket } from '../session/mesh.ts';
import { renderThermalFrame, ThermalStream, type ThermalFrameEvent, type ThermalPalette, type ThermalRenderResult, type ThermalStatus } from '@normacore/station-client';
import type { FrameShown } from './frame.ts';
import type { Rect } from './scene.ts';
import type { ThermalHeld, ThermalPicture } from './protocol.ts';

/** A frame on its way to the screen, and whether it is one as it was recorded. */
type Coming = { frame: ThermalFrameEvent; recorded: boolean };

/** How a hold stands: the entry held at, and what has come of it. */
type Hold = { entry: bigint; said: ThermalHeld };

/** What a camera with no stream says of itself: the view is asked of one before it is given a stream to follow only where it is being replaced. */
const NO_STREAM: ThermalStatus = { state: 'connecting', reason: null, framesPerSecond: null, device: null, calibrated: null };

/**
 * One thermal camera's picture on the HUD. Its stream runs where it is drawn,
 * in the worker, so that no frame crosses a thread: each frame the stream
 * hands over is drawn into a texture in place, in false colour, when the next
 * frame is drawn to the screen. The newest frame is the one drawn; frames
 * that arrive between two are never drawn at all.
 *
 * While the timeline is paused the picture is held at a frame as it was
 * recorded (`at`): read on the stream's own connection, and kept in place of
 * the live frames, which go by unseen until the camera is shown live again.
 */
export class ThermalView {
  readonly sprite = new Sprite(Texture.EMPTY);
  private stream: ThermalStream | null = null;
  private source: BufferImageSource | null = null;
  /** The frame waiting to be drawn; the newest live one, or the recorded one read. */
  private waiting: Coming | null = null;
  /** The frame drawn last, as it came: where only the palette changes, it is drawn again. */
  private last: Coming | null = null;
  /** The hold asked for; null while the stream's newest frames are shown. */
  private hold: Hold | null = null;
  private palette: ThermalPalette;
  /** The picture drawn, as last drawn: null until one is. */
  private drawn: ThermalPicture | null = null;
  /** What the picture drawn measures, and its size; null until one is. */
  private shown: ThermalRenderResult | null = null;
  private rect: Rect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(
    /** What the camera says of itself, every time it says anything new: its stream's state, and whether its picture is held at a recorded frame. */
    private readonly report: (status: ThermalStatus, held: ThermalHeld | null) => void,
    palette: ThermalPalette = 'iron',
  ) {
    this.palette = palette;
  }

  /** Follows the camera that records into `queue` on the station at the given WebSocket or Mesh address. */
  follow(queue: string, url: string): void {
    this.stop();
    const stream = new ThermalStream(queue, { socketFactory: cockpitSocket });
    stream.on('frame', (frame) => {
      // While a frame as it was recorded is held, the live ones go by unseen.
      if (this.hold) {
        return;
      }
      this.waiting = { frame, recorded: false };
    });
    stream.on('status', (status) => this.report(status, this.hold?.said ?? null));
    this.stream = stream;
    stream.start(url);
  }

  /** The stream's state, in words, for whoever shows it. */
  get status(): ThermalStatus | null {
    return this.stream?.status ?? null;
  }

  /** The picture as last drawn; null until one is. */
  get picture(): ThermalPicture | null {
    return this.drawn;
  }

  /**
   * The frame the picture is of, for a picture of it at its own size
   * (`frame.ts`): the pixels drawn into the texture, in the palette, at the
   * sensor's size, with the moment of the frame and whether it is one as it
   * was recorded. Null until a picture is drawn.
   */
  get frame(): FrameShown | null {
    const { shown, drawn } = this;
    return shown && drawn ? { rgba: shown.rgba, width: shown.width, height: shown.height, atMs: drawn.atMs, recorded: drawn.recorded } : null;
  }

  /** The false colours to draw the picture in. The one on screen is drawn again in them, as it was. */
  setPalette(palette: ThermalPalette): void {
    if (palette === this.palette) {
      return;
    }
    this.palette = palette;
    if (this.last && !this.waiting) {
      this.waiting = this.last;
    }
  }

  /**
   * Holds the picture at `entry` of the camera's queue, as it was recorded,
   * until `live`: the live frames after that go by unseen. The entry is read
   * on the stream's connection, so it takes a moment; asked for the entry
   * held already, nothing is read again.
   */
  at(entry: bigint): void {
    if (this.hold?.entry === entry) {
      return;
    }
    const hold: Hold = { entry, said: { state: 'reading' } };
    this.hold = hold;
    // A live frame waiting is not drawn over the hold: the recorded one takes its place.
    this.waiting = null;
    const stream = this.stream;
    if (!stream) {
      this.settled(hold, { state: 'failed', error: 'the camera is not being followed' });
      return;
    }
    void stream.at(entry).then(
      (frame) => {
        // Let go, or held elsewhere, while this was being read: it goes by unseen.
        if (this.hold !== hold) {
          return;
        }
        this.waiting = { frame, recorded: true };
        this.settled(hold, { state: 'shown', atMs: frame.localStampMs });
      },
      (error: unknown) => {
        if (this.hold === hold) {
          this.settled(hold, { state: 'failed', error: error instanceof Error ? error.message : String(error) });
        }
      },
    );
  }

  /** Back to the stream's newest frames; the picture stays as it is until the next of them is drawn. */
  live(): void {
    if (!this.hold) {
      return;
    }
    this.hold = null;
    this.report(this.status ?? NO_STREAM, null);
  }

  /** Where the picture goes on the HUD; it keeps the sensor's shape inside, with room left at the sides or above and below. */
  setRect(rect: Rect): void {
    this.rect = rect;
    this.place();
  }

  /** Before a render: the waiting frame becomes the picture, drawn in the palette. Says whether one did, since then the picture is not as it was last drawn. */
  tick(): boolean {
    const coming = this.waiting;
    if (!coming) {
      return false;
    }
    this.waiting = null;
    const { frame } = coming;
    const render = renderThermalFrame(frame.envelope, frame.frame, this.palette);
    if (!this.shown || this.shown.width !== render.width || this.shown.height !== render.height) {
      // A texture is copied over in place, at its own size: a sensor of another size needs one of its own.
      this.source?.destroy();
      this.source = new BufferImageSource({ resource: render.rgba, format: 'rgba8unorm', width: render.width, height: render.height, scaleMode: 'linear', antialias: false });
      this.sprite.texture = new Texture({ source: this.source });
      this.place();
    } else {
      this.source!.resource = render.rgba;
      this.source!.update();
    }
    this.last = coming;
    this.shown = render;
    const degrees = render.usedCalibration;
    this.drawn = {
      width: render.width,
      height: render.height,
      atMs: frame.localStampMs,
      recorded: coming.recorded,
      min: degrees ? render.minC : null,
      max: degrees ? render.maxC : null,
      center: degrees ? render.centerC : null,
      average: degrees ? render.avgC : null,
    };
    return true;
  }

  stop(): void {
    this.stream?.close();
    this.stream = null;
    this.waiting = null;
    this.hold = null;
  }

  destroy(): void {
    this.stop();
    this.shown = null;
    this.last = null;
    this.source?.destroy();
    this.source = null;
    this.sprite.destroy();
  }

  /** What came of a hold, told at once, with the stream's state as it is. */
  private settled(hold: Hold, said: ThermalHeld): void {
    hold.said = said;
    this.report(this.status ?? NO_STREAM, said);
  }

  private place(): void {
    const { x, y, w, h } = this.rect;
    const size = this.shown;
    if (!size || w <= 0 || h <= 0) {
      this.sprite.visible = false;
      return;
    }
    // As large as fits, with the sensor's own proportions.
    const scale = Math.min(w / size.width, h / size.height);
    const width = size.width * scale;
    const height = size.height * scale;
    this.sprite.visible = true;
    // Right under the tile's name, across its middle: what the tile has to spare is below the picture, not around it.
    this.sprite.position.set(x + (w - width) / 2, y);
    this.sprite.setSize(width, height);
  }
}
