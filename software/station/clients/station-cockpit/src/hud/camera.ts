import { ImageSource, Sprite, Texture, type TextureSource } from 'pixi.js';
import { CameraStream, webCodecsVp8, type CameraInfo, type CameraStatus } from '@normacore/station-client';
import type { Rect } from './scene.ts';

/**
 * One camera's live picture on the HUD. Its stream runs where it is drawn,
 * in the worker, so that no frame crosses a thread: the bitmap a frame
 * decodes to is copied straight into the texture. The newest frame is the one
 * shown; frames that arrive between two renders are closed unseen.
 */
export class CameraView {
  readonly sprite = new Sprite(Texture.EMPTY);
  private stream: CameraStream | null = null;
  private source: TextureSource | null = null;
  /** The bitmap the texture holds; closed when another has replaced it. */
  private shown: ImageBitmap | null = null;
  private waiting: ImageBitmap | null = null;
  private rect: Rect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(
    /** What the stream says of itself, every time it says anything new: its state at once, its numbers with every frame. */
    private readonly report: (status: CameraStatus, info: CameraInfo) => void,
  ) {}

  /** Follows the camera that records into `queue` on the station at `url`, a WebSocket address. */
  follow(queue: string, url: string): void {
    this.stop();
    const stream = new CameraStream(queue, { decoder: webCodecsVp8 });
    stream.on('frame', (frame) => {
      // A frame that arrived since the last render was never shown: it is closed for the newer one.
      this.waiting?.close();
      this.waiting = frame.bitmap;
    });
    stream.on('status', (status) => this.tell(status));
    stream.on('info', () => this.tell(stream.status));
    this.stream = stream;
    stream.start(url);
  }

  /** The stream's state, in words, for whoever shows it. */
  get status(): CameraStatus | null {
    return this.stream?.status ?? null;
  }

  /** Where the picture goes on the HUD; it keeps the frame's shape inside, with room left at the sides or above and below. */
  setRect(rect: Rect): void {
    this.rect = rect;
    this.place();
  }

  /** Before a render: the newest frame becomes the picture. Says whether one did, since then the picture is not as it was last drawn. */
  tick(): boolean {
    const bitmap = this.waiting;
    if (!bitmap) {
      return false;
    }
    this.waiting = null;
    if (!this.shown || this.shown.width !== bitmap.width || this.shown.height !== bitmap.height) {
      // A texture is copied over in place, at its own size: a frame of another size needs one of its own.
      this.source?.destroy();
      this.source = new ImageSource({ resource: bitmap, autoGenerateMipmaps: false, scaleMode: 'linear', antialias: false });
      this.sprite.texture = new Texture({ source: this.source });
      this.place();
    } else {
      this.source!.resource = bitmap;
      this.source!.update();
    }
    this.shown?.close();
    this.shown = bitmap;
    return true;
  }

  stop(): void {
    this.stream?.close();
    this.stream = null;
    this.waiting?.close();
    this.waiting = null;
  }

  destroy(): void {
    this.stop();
    this.shown?.close();
    this.shown = null;
    this.source?.destroy();
    this.source = null;
    this.sprite.destroy();
  }

  private place(): void {
    const { x, y, w, h } = this.rect;
    const bitmap = this.shown ?? this.waiting;
    if (!bitmap || w <= 0 || h <= 0) {
      this.sprite.visible = false;
      return;
    }
    // As large as fits, with the frame's own proportions.
    const scale = Math.min(w / bitmap.width, h / bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    this.sprite.visible = true;
    // Right under the tile's name, across its middle: what the tile has to spare is below the picture, not around it.
    this.sprite.position.set(x + (w - width) / 2, y);
    this.sprite.setSize(width, height);
  }

  private tell(status: CameraStatus): void {
    this.report(status, this.stream!.info);
  }
}
