/**
 * The tray's pictures, painted in the page from its view (`view.ts`) at 1x
 * and 2x as PNG: the menu bar's segmented bar (macOS), the square icon
 * (Windows, Linux), and the small chips and dots before the menu's lines.
 * Colour can only be in a picture: the system draws a menu's words.
 *
 * Sizes are in points, as the boards had them: the bar 18 high with the mark
 * 37 wide and segments padded 5 either side, in 11 pt bold; a chip 16 high,
 * at least 26 wide, in 10.5 pt bold.
 */
import type { TrayPicture, TrayPng, TrayRow } from '../../shared/tray.ts';
import type { Chip, Dot, Hue, TrayView, ViewIcon, ViewRow } from './view.ts';

const INK = '#1C1917';
const FILL: Record<Hue, string> = { green: '#15803D', orange: '#F97316', blue: '#2563EB', yellow: '#FACC15', red: '#DC2626' };
const ON_FILL: Record<Hue, string> = { green: '#FFFFFF', orange: INK, blue: '#FFFFFF', yellow: INK, red: '#FFFFFF' };
/** How far a pulsing segment fades in its other frame. */
const PULSE_FADE = 0.35;
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** The bar: 18 high, in a picture 2 larger all round for the ring while servos move. */
const BAR_H = 18;
const MARGIN = 2;
const MARK_W = 37;
const SEGMENT_PAD = 5;
/** A menu line's picture: as wide as the widest chip, so every line's words start in one place. */
const ICON_W = 34;
const ICON_H = 16;
const CHIP_MIN_W = 26;
/** The chain before the line that copies the agent URL, as the boards drew it. */
const CHAIN = ['M6.4 9.6l3.2-3.2', 'M7.2 4.6l1.3-1.3a2.7 2.7 0 0 1 3.8 3.8l-1.3 1.3', 'M8.8 11.4l-1.3 1.3a2.7 2.7 0 0 1-3.8-3.8l1.3-1.3'];

/** The pictures the tray is cut from, as the page loaded them. */
export interface Marks {
  band: { x1: CanvasImageSource; x2: CanvasImageSource };
  square: { x1: CanvasImageSource; x2: CanvasImageSource };
}

/** The menu bar's look: its grey for a quiet segment, and the menu's ink for the chain. */
interface Look {
  quietBg: string;
  quietFg: string;
  menuInk: string;
  idleRing: string;
}

const lookOf = (dark: boolean): Look =>
  dark ? { quietBg: '#48484A', quietFg: '#F2F2F4', menuInk: '#EDEDEF', idleRing: '#9A9AA0' } : { quietBg: '#C7C7CC', quietFg: '#1D1D1F', menuInk: '#1D1D1F', idleRing: '#6E6E73' };

/** Loads the pictures from `public/tray/`, beside the page. */
export async function loadMarks(): Promise<Marks> {
  const load = async (name: string): Promise<HTMLImageElement> => {
    const image = new Image();
    image.src = new URL(`./tray/${name}`, document.baseURI).href;
    await image.decode();
    return image;
  };
  const [band1, band2, square1, square2] = await Promise.all(['mark-band@1x.png', 'mark-band@2x.png', 'icon-square@1x.png', 'icon-square@2x.png'].map(load));
  return { band: { x1: band1!, x2: band2! }, square: { x1: square1!, x2: square2! } };
}

async function pngOf(canvas: OffscreenCanvas): Promise<Uint8Array> {
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

/** A canvas `w` by `h` points at `scale`, drawn in points. */
function canvasOf(w: number, h: number, scale: number): { canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D } {
  const canvas = new OffscreenCanvas(Math.ceil(w * scale), Math.ceil(h * scale));
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('the tray has no canvas to paint on');
  }
  context.scale(scale, scale);
  return { canvas, context };
}

/** A chip's or a segment's colours: its hue's, or the quiet grey. */
const colours = (chip: Chip, look: Look): { bg: string; fg: string } => (chip.hue === null ? { bg: look.quietBg, fg: look.quietFg } : { bg: FILL[chip.hue], fg: ON_FILL[chip.hue] });

/** How wide the bar's segments are, at their font. */
function segmentWidths(segments: Chip[]): number[] {
  const { context } = canvasOf(1, 1, 1);
  context.font = `700 11px ${FONT}`;
  return segments.map((segment) => Math.ceil(context.measureText(segment.text).width) + 2 * SEGMENT_PAD);
}

/** The segmented bar, one frame of it: `faded` is the other frame of what pulses. */
async function paintBar(bar: TrayView['bar'], marks: Marks, look: Look, scale: 1 | 2, faded: boolean): Promise<Uint8Array> {
  const widths = segmentWidths(bar.segments);
  const barW = MARK_W + widths.reduce((sum, w) => sum + 1 + w, 0);
  const { canvas, context } = canvasOf(barW + 2 * MARGIN, BAR_H + 2 * MARGIN, scale);
  if (bar.ring) {
    // A red ring round the whole bar while servos move, glowing, faded with the segment in the other frame.
    context.save();
    context.globalAlpha = faded ? PULSE_FADE : 1;
    context.strokeStyle = FILL.red;
    context.lineWidth = 1.5;
    context.shadowColor = FILL.red;
    context.shadowBlur = 3 * scale;
    context.beginPath();
    context.roundRect(MARGIN - 0.75, MARGIN - 0.75, barW + 1.5, BAR_H + 1.5, 6);
    context.stroke();
    context.restore();
  }
  context.save();
  context.beginPath();
  context.roundRect(MARGIN, MARGIN, barW, BAR_H, 5);
  context.clip();
  // The mark, greyed while no station is connected.
  context.filter = bar.lit ? 'none' : 'grayscale(1) opacity(0.45)';
  context.drawImage(scale === 2 ? marks.band.x2 : marks.band.x1, MARGIN, MARGIN, MARK_W, BAR_H);
  context.filter = 'none';
  context.font = `700 11px ${FONT}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  let x = MARGIN + MARK_W;
  bar.segments.forEach((segment, at) => {
    const w = widths[at]!;
    x += 1;
    const { bg, fg } = colours(segment, look);
    context.globalAlpha = faded && segment.pulse ? PULSE_FADE : 1;
    context.fillStyle = bg;
    context.fillRect(x, MARGIN, w, BAR_H);
    context.fillStyle = fg;
    context.fillText(segment.text, x + w / 2, MARGIN + BAR_H / 2 + 0.5);
    x += w;
  });
  context.restore();
  return pngOf(canvas);
}

/** The square icon (Windows, Linux): the app's icon, and a dot in its corner where something wants a look. */
async function paintSquare(square: TrayView['square'], marks: Marks, scale: 1 | 2, faded: boolean): Promise<Uint8Array> {
  const size = 16;
  const { canvas, context } = canvasOf(size, size, scale);
  context.filter = square.lit ? 'none' : 'grayscale(1) opacity(0.6)';
  context.drawImage(scale === 2 ? marks.square.x2 : marks.square.x1, 0, 0, size, size);
  context.filter = 'none';
  if (square.dot !== null) {
    context.globalAlpha = faded && square.pulse ? PULSE_FADE : 1;
    context.beginPath();
    context.arc(size - 3.5, size - 3.5, 3.5, 0, Math.PI * 2);
    context.fillStyle = FILL[square.dot];
    context.fill();
    context.lineWidth = 1;
    context.strokeStyle = '#FFFFFF';
    context.stroke();
  }
  return pngOf(canvas);
}

/** A menu line's picture: a chip, a dot, the chain, or nothing, in a box as wide as every other line's. */
async function paintIcon(icon: ViewIcon, look: Look, scale: 1 | 2): Promise<Uint8Array> {
  const { canvas, context } = canvasOf(ICON_W, ICON_H, scale);
  if ('chip' in icon) {
    context.font = `700 10.5px ${FONT}`;
    const w = Math.min(ICON_W, Math.max(CHIP_MIN_W, Math.ceil(context.measureText(icon.chip.text).width) + 8));
    const { bg, fg } = colours(icon.chip, look);
    context.fillStyle = bg;
    context.beginPath();
    context.roundRect(0, 0, w, ICON_H, 4);
    context.fill();
    context.fillStyle = fg;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(icon.chip.text, w / 2, ICON_H / 2 + 0.5);
  } else if ('dot' in icon) {
    dot(context, icon.dot, look);
  } else if ('link' in icon) {
    context.translate(CHIP_MIN_W / 2 - 8, 0);
    context.strokeStyle = look.menuInk;
    context.lineWidth = 1.6;
    context.lineCap = 'round';
    for (const path of CHAIN) {
      context.stroke(new Path2D(path));
    }
  }
  return pngOf(canvas);
}

/** A dot 8 across in the middle of a chip's width: filled for a station connected or an agent calling, a ring otherwise. */
function dot(context: OffscreenCanvasRenderingContext2D, which: Dot, look: Look): void {
  context.beginPath();
  context.arc(CHIP_MIN_W / 2, ICON_H / 2, which === 'ok' || which === 'call' ? 4 : 3.25, 0, Math.PI * 2);
  if (which === 'ok' || which === 'call') {
    context.fillStyle = which === 'ok' ? FILL.green : FILL.blue;
    context.fill();
  } else {
    context.lineWidth = 1.5;
    context.strokeStyle = which === 'lost' ? FILL.orange : look.idleRing;
    context.stroke();
  }
}

/** Paints a view into the picture the main process shows; each picture is painted once for as long as it looks the same. */
export class TrayPainter {
  private readonly kept = new Map<string, Promise<TrayPng>>();

  constructor(private readonly marks: Marks) {}

  async paint(view: TrayView, shape: 'bar' | 'square', dark: boolean): Promise<TrayPicture> {
    const look = lookOf(dark);
    const pulses = shape === 'bar' ? view.bar.segments.some((segment) => segment.pulse) || view.bar.ring : view.square.pulse;
    const frame = (faded: boolean): Promise<TrayPng> =>
      this.once(`${shape}:${dark}:${faded}:${JSON.stringify(shape === 'bar' ? view.bar : view.square)}`, async () =>
        shape === 'bar'
          ? { x1: await paintBar(view.bar, this.marks, look, 1, faded), x2: await paintBar(view.bar, this.marks, look, 2, faded) }
          : { x1: await paintSquare(view.square, this.marks, 1, faded), x2: await paintSquare(view.square, this.marks, 2, faded) },
      );
    const rows = async (from: ViewRow[]): Promise<TrayRow[]> =>
      Promise.all(
        from.map(async (row): Promise<TrayRow> => {
          if (row.kind === 'separator') {
            return row;
          }
          const icon = row.icon;
          return {
            kind: 'item',
            label: row.label,
            ...(row.enabled ? {} : { enabled: false }),
            ...(icon === undefined
              ? {}
              : { icon: await this.once(`icon:${dark}:${JSON.stringify(icon)}`, async () => ({ x1: await paintIcon(icon, look, 1), x2: await paintIcon(icon, look, 2) })) }),
            ...(row.action === undefined ? {} : { action: row.action }),
            ...(row.accelerator === undefined ? {} : { accelerator: row.accelerator }),
            ...(row.submenu === undefined ? {} : { submenu: await rows(row.submenu) }),
          };
        }),
      );
    return {
      shape,
      icon: await frame(false),
      ...(pulses ? { pulse: await frame(true) } : {}),
      tooltip: view.tooltip,
      menu: await rows(view.menu),
    };
  }

  private once(key: string, make: () => Promise<TrayPng>): Promise<TrayPng> {
    let kept = this.kept.get(key);
    if (kept === undefined) {
      // Kept for the next view that looks the same; a few hundred small pictures at most over a run.
      if (this.kept.size > 400) {
        this.kept.clear();
      }
      kept = make();
      this.kept.set(key, kept);
    }
    return kept;
  }
}
