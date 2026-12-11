/**
 * What a station camera takes in: the angle across its picture and the angle
 * down it. Nothing the console reads says a camera's own angle (a station
 * tells of a camera's frames, never of its lens), so the angle across is
 * the one assumed here, and said to be; the shape is that of the frames the
 * camera has shown, and assumed too until it has shown one. The bench draws
 * a camera's frustum with it, and a view that looks through the camera sees
 * with it, so both say the same and say what was assumed.
 */

/** The angle across a camera's picture where nothing says its own, in degrees: a common webcam's. */
export const ASSUMED_ACROSS = 60;
/** The shape of a camera's picture before it has shown a frame. */
export const ASSUMED_SHAPE = { width: 4, height: 3 } as const;

/** A camera's frames, in pixels, as its stream says them; either may be unknown. */
export interface Frames {
  width: number | null;
  height: number | null;
}

export interface FieldOfView {
  /** Degrees across the picture's width. */
  across: number;
  /** Degrees down its height. */
  down: number;
  /** The picture's width over its height. */
  aspect: number;
  /** True where the angle across is assumed, not the camera's own. */
  assumed: boolean;
  /** The frames the shape is the shape of, in pixels; null where no frame has been shown and the shape is assumed. */
  frames: { width: number; height: number } | null;
}

/** The angle down a picture, in degrees, of one `across` degrees across and `aspect` times as wide as high. */
export function downOf(across: number, aspect: number): number {
  return (2 * Math.atan(Math.tan((across * Math.PI) / 360) / aspect) * 180) / Math.PI;
}

/** What a camera takes in, by its frames where it has shown any. */
export function fieldOf(frames: Frames | null): FieldOfView {
  const shown = frames && frames.width !== null && frames.height !== null && frames.width > 0 && frames.height > 0 ? { width: frames.width, height: frames.height } : null;
  const aspect = shown ? shown.width / shown.height : ASSUMED_SHAPE.width / ASSUMED_SHAPE.height;
  return { across: ASSUMED_ACROSS, down: downOf(ASSUMED_ACROSS, aspect), aspect, assumed: true, frames: shown };
}

const degrees = (angle: number): string => `${Math.round(angle * 10) / 10}°`;

/** A field of view in words: its angles, where its shape is from, and what was assumed. */
export function fieldSaid(field: FieldOfView): string {
  const angles = `${degrees(field.across)} across and ${degrees(field.down)} down`;
  const shape = field.frames ? `the shape of its ${field.frames.width} × ${field.frames.height} frames` : `${ASSUMED_SHAPE.width}:${ASSUMED_SHAPE.height}, as it has shown no frame yet`;
  return `${angles} (${shape})${field.assumed ? `; the ${degrees(field.across)} across is assumed: nothing the console reads says this camera's own` : ''}`;
}
