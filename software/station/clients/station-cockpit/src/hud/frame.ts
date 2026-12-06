/**
 * A camera's frame handed back as an image, when asked: a picture of a
 * camera's panel is the frame the panel shows at the frame's own size, where
 * a picture of the screen has it scaled into a small rectangle.
 *
 * The frames are decoded where they are drawn and stay there: nothing is
 * decoded a second time and no frame crosses a thread as it is shown. A view
 * keeps what it shows (the bitmap its texture holds, or the pixels drawn into
 * it), and only when a picture is asked for is that copied into a canvas of
 * its own and encoded. The copy is made at once, before anything is waited
 * for, so the view may close or redraw its frame while the image is encoded.
 * It asks nothing of the renderer, so it is the same with WebGPU and WebGL,
 * in the worker and on the main thread.
 */

/** How good a JPEG of a frame is, from 0 to 1: as the window's picture is (`JPEG_QUALITY` in `electron/main.ts`). */
const JPEG_QUALITY = 0.85;

/**
 * The frame a view shows, as it is to be copied: its own size, the station's
 * moment of it, whether it is one as it was recorded, and the picture, as
 * the bitmap a video frame decoded to or as the pixels a thermal frame was
 * drawn into in its palette.
 */
export type FrameShown = {
  width: number;
  height: number;
  /** Station wall-clock time of the frame, in milliseconds; null where its entry carries none. */
  atMs: number | null;
  /** A frame as it was recorded; false for the newest the stream handed over. */
  recorded: boolean;
} & ({ bitmap: ImageBitmap } | { rgba: Uint8ClampedArray });

/** A frame as it is handed back: an encoded image, with what the frame is. */
export interface FrameImage {
  /** The image, encoded as its type says. */
  bytes: ArrayBuffer;
  mimeType: 'image/png' | 'image/jpeg';
  /** The image's size in pixels: the frame's own times the scale asked for. */
  width: number;
  height: number;
  /** The frame's own size in pixels, as the camera recorded it. */
  frameWidth: number;
  frameHeight: number;
  atMs: number | null;
  recorded: boolean;
}

/** Why there is no frame to hand back, in words. */
export type NoFrame = { problem: string };

const offscreen = (width: number, height: number): OffscreenCanvas => new OffscreenCanvas(width, height);

/**
 * Copies the frame a view shows and encodes the copy: at the frame's own
 * size times `scale`, as a PNG or a JPEG. The copy is drawn before the first
 * wait. `canvasOf` makes the canvases, for a test that has none.
 */
export async function encodeFrame(shown: FrameShown, scale: number, format: 'png' | 'jpeg', canvasOf: (width: number, height: number) => OffscreenCanvas = offscreen): Promise<FrameImage> {
  const width = Math.max(1, Math.round(shown.width * scale));
  const height = Math.max(1, Math.round(shown.height * scale));
  const contextOf = (canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D => {
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('there is no 2D canvas here to copy it into');
    }
    return context;
  };
  const canvas = canvasOf(width, height);
  const context = contextOf(canvas);
  context.imageSmoothingQuality = 'high';
  if ('bitmap' in shown) {
    context.drawImage(shown.bitmap, 0, 0, width, height);
  } else {
    // Pixels go into a canvas at their own size only; at another size they are drawn from one of their own.
    const own = width === shown.width && height === shown.height ? canvas : canvasOf(shown.width, shown.height);
    const ownContext = own === canvas ? context : contextOf(own);
    const pixels = ownContext.createImageData(shown.width, shown.height);
    pixels.data.set(shown.rgba);
    ownContext.putImageData(pixels, 0, 0);
    if (own !== canvas) {
      context.drawImage(own, 0, 0, width, height);
    }
  }
  const blob = await canvas.convertToBlob(format === 'jpeg' ? { type: 'image/jpeg', quality: JPEG_QUALITY } : { type: 'image/png' });
  return {
    bytes: await blob.arrayBuffer(),
    mimeType: format === 'jpeg' ? 'image/jpeg' : 'image/png',
    width,
    height,
    frameWidth: shown.width,
    frameHeight: shown.height,
    atMs: shown.atMs,
    recorded: shown.recorded,
  };
}

/**
 * The frame a camera's view shows, encoded; or why there is none. A view is
 * null where no camera of that key is followed, and its frame null until it
 * has shown one.
 */
export async function frameOf(view: { frame: FrameShown | null } | null, scale: number, format: 'png' | 'jpeg', canvasOf?: (width: number, height: number) => OffscreenCanvas): Promise<FrameImage | NoFrame> {
  if (!view) {
    return { problem: 'no camera of that key is followed where the screen is drawn' };
  }
  const shown = view.frame;
  if (!shown) {
    return { problem: 'the camera has shown no frame yet' };
  }
  try {
    return await encodeFrame(shown, scale, format, canvasOf);
  } catch (error) {
    return { problem: `its frame could not be copied: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Bytes as base64, a stretch at a time: every byte as an argument of one call is more than a call takes. */
export function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}
