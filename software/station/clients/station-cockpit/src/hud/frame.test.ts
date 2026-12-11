import { describe, expect, it } from 'vitest';
import { base64Of, encodeFrame, frameOf, type FrameShown } from './frame.ts';

/** A canvas that draws nothing and notes what it was asked: the sizes made, what was drawn into each, and how it was encoded. */
function canvases() {
  const made: { width: number; height: number; drew: unknown[]; encoded: unknown[] }[] = [];
  const canvasOf = (width: number, height: number): OffscreenCanvas => {
    const noted = { width, height, drew: [] as unknown[], encoded: [] as unknown[] };
    made.push(noted);
    const canvas = {
      noted,
      getContext: () => ({
        imageSmoothingQuality: 'low',
        drawImage: (source: { noted?: unknown; closed?: boolean }, x: number, y: number, w: number, h: number) => noted.drew.push({ image: source.noted ?? (source.closed ? 'a closed bitmap' : 'the bitmap'), at: [x, y, w, h] }),
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
        putImageData: (pixels: { data: Uint8ClampedArray }, x: number, y: number) => noted.drew.push({ pixels: [...pixels.data], at: [x, y] }),
      }),
      convertToBlob: async (how: unknown) => {
        noted.encoded.push(how);
        return { arrayBuffer: async () => Uint8Array.from([9, 8, 7]).buffer };
      },
    };
    return canvas as unknown as OffscreenCanvas;
  };
  return { made, canvasOf };
}

const bitmap = (width: number, height: number) => ({ width, height, closed: false, close() { this.closed = true; } });

describe('a camera\'s frame handed back as an image', () => {
  it('copies a video frame at its own size and encodes the copy, with what the frame is', async () => {
    const { made, canvasOf } = canvases();
    const shown = bitmap(1280, 720);
    const frame: FrameShown = { bitmap: shown as unknown as ImageBitmap, width: 1280, height: 720, atMs: 1_767_621_763_120, recorded: false };
    const image = encodeFrame(frame, 1, 'png', canvasOf);
    // The copy is drawn before anything is waited for: the view may close its bitmap at the next frame.
    shown.close();
    expect(await image).toEqual({ bytes: Uint8Array.from([9, 8, 7]).buffer, mimeType: 'image/png', width: 1280, height: 720, frameWidth: 1280, frameHeight: 720, atMs: 1_767_621_763_120, recorded: false });
    expect(made).toEqual([{ width: 1280, height: 720, drew: [{ image: 'the bitmap', at: [0, 0, 1280, 720] }], encoded: [{ type: 'image/png' }] }]);
  });

  it('brings the copy to the scale asked for, and encodes a JPEG as the window\'s picture is', async () => {
    const { made, canvasOf } = canvases();
    const frame: FrameShown = { bitmap: bitmap(1280, 720) as unknown as ImageBitmap, width: 1280, height: 720, atMs: null, recorded: false };
    expect(await encodeFrame(frame, 0.25, 'jpeg', canvasOf)).toMatchObject({ mimeType: 'image/jpeg', width: 320, height: 180, frameWidth: 1280, frameHeight: 720, atMs: null });
    expect(made).toEqual([{ width: 320, height: 180, drew: [{ image: 'the bitmap', at: [0, 0, 320, 180] }], encoded: [{ type: 'image/jpeg', quality: 0.85 }] }]);
    // No picture is less than a pixel either way.
    expect(await encodeFrame({ ...frame, width: 1, height: 1 }, 0.25, 'png', canvasOf)).toMatchObject({ width: 1, height: 1 });
  });

  it('copies a thermal frame from the pixels drawn in its palette: in place at its own size, and through a canvas of its own at another', async () => {
    const rgba = Uint8ClampedArray.from([255, 0, 0, 255, 0, 255, 0, 255]);
    const frame: FrameShown = { rgba, width: 2, height: 1, atMs: 5, recorded: true };
    const own = canvases();
    expect(await encodeFrame(frame, 1, 'png', own.canvasOf)).toMatchObject({ width: 2, height: 1, frameWidth: 2, frameHeight: 1, atMs: 5, recorded: true });
    expect(own.made).toEqual([{ width: 2, height: 1, drew: [{ pixels: [...rgba], at: [0, 0] }], encoded: [{ type: 'image/png' }] }]);
    // At twice the size: the pixels into a canvas of the sensor's size, and that drawn into the picture's.
    const twice = canvases();
    expect(await encodeFrame(frame, 2, 'png', twice.canvasOf)).toMatchObject({ width: 4, height: 2, frameWidth: 2, frameHeight: 1 });
    expect(twice.made).toEqual([
      { width: 4, height: 2, drew: [{ image: twice.made[1], at: [0, 0, 4, 2] }], encoded: [{ type: 'image/png' }] },
      { width: 2, height: 1, drew: [{ pixels: [...rgba], at: [0, 0] }], encoded: [] },
    ]);
  });

  it('says why there is no frame to hand back', async () => {
    const { canvasOf } = canvases();
    expect(await frameOf(null, 1, 'png', canvasOf)).toEqual({ problem: 'no camera of that key is followed where the screen is drawn' });
    expect(await frameOf({ frame: null }, 1, 'png', canvasOf)).toEqual({ problem: 'the camera has shown no frame yet' });
    const frame: FrameShown = { bitmap: bitmap(4, 4) as unknown as ImageBitmap, width: 4, height: 4, atMs: null, recorded: false };
    expect(await frameOf({ frame }, 1, 'png', canvasOf)).toMatchObject({ width: 4, height: 4 });
    // A platform with no canvas to copy into, and an encoder that fails, are said and not thrown.
    const none = (() => ({ getContext: () => null })) as unknown as (width: number, height: number) => OffscreenCanvas;
    expect(await frameOf({ frame }, 1, 'png', none)).toEqual({ problem: 'its frame could not be copied: there is no 2D canvas here to copy it into' });
    const failing = (() => ({ getContext: () => ({ drawImage: () => {} }), convertToBlob: async () => Promise.reject(new Error('the encoder failed')) })) as unknown as (width: number, height: number) => OffscreenCanvas;
    expect(await frameOf({ frame }, 1, 'png', failing)).toEqual({ problem: 'its frame could not be copied: the encoder failed' });
  });

  it('writes bytes as base64, however many there are', () => {
    expect(base64Of(Uint8Array.from([]))).toBe('');
    expect(base64Of(Uint8Array.from([1, 2, 3, 250]))).toBe(Buffer.from([1, 2, 3, 250]).toString('base64'));
    // More than one call's worth of arguments.
    const many = Uint8Array.from({ length: 200_001 }, (_, index) => (index * 31) % 256);
    expect(base64Of(many)).toBe(Buffer.from(many).toString('base64'));
  });
});
