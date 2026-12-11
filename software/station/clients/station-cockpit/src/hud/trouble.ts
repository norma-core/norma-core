/**
 * What went wrong in the drawing, kept a little while for whoever asks. The
 * graphics device rejects a command, or is lost; a frame throws. Each drops
 * that frame, or every frame after it, and without this the only sign of it
 * was a picture that was gone: the console once answered that it had settled
 * while it drew nothing at all under its top bar. Nothing here needs a device.
 */

/** A command the graphics device refused (the frame it was in is not drawn), the device lost, or a frame that threw. */
export type TroubleKind = 'rejected' | 'lost' | 'frame';

export interface Trouble {
  kind: TroubleKind;
  message: string;
  /** When it happened, in milliseconds on the renderer's clock. */
  at: number;
}

/** How long a refused command or a frame that threw is still said, in milliseconds: long enough for a settle that asks after it. */
export const TROUBLE_RECENT_MS = 2000;
/** The most moments kept of one kind: a device refusing every command of every frame says so thousands of times a second. */
const KEPT = 5000;

/** How many of each kind there have been since the start, and the words for what is going wrong now. */
export class TroubleLog {
  readonly totals: Record<TroubleKind, number> = { rejected: 0, lost: 0, frame: 0 };
  /** When each kind happened within the last `TROUBLE_RECENT_MS`, oldest first. */
  private readonly moments: Record<TroubleKind, number[]> = { rejected: [], lost: [], frame: [] };
  private readonly latest = new Map<TroubleKind, Trouble>();
  /** When the device lost last was made again; null while it is still lost, or none was. */
  private madeAgainAt: number | null = null;

  note(kind: TroubleKind, message: string, at: number): Trouble {
    const trouble = { kind, message, at };
    this.totals[kind] += 1;
    const moments = this.moments[kind];
    moments.push(at);
    let old = 0;
    while (old < moments.length && at - moments[old]! > TROUBLE_RECENT_MS) {
      old += 1;
    }
    moments.splice(0, Math.max(old, moments.length - KEPT));
    this.latest.set(kind, trouble);
    if (kind === 'lost') {
      this.madeAgainAt = null;
    }
    return trouble;
  }

  /** The device lost has been made again: the frames after this are drawn with the new one. */
  madeAgain(at: number): void {
    if (this.latest.has('lost') && this.madeAgainAt === null) {
      this.madeAgainAt = at;
    }
  }

  /** Every trouble since the start. */
  get total(): number {
    return this.totals.rejected + this.totals.lost + this.totals.frame;
  }

  /**
   * What is going wrong now, in words, one line a kind: a lost device until it
   * is made again and for `TROUBLE_RECENT_MS` after, the others while they
   * happened within `TROUBLE_RECENT_MS` of `now`. Empty where the drawing is well.
   */
  words(now: number): string[] {
    const said: string[] = [];
    const seconds = TROUBLE_RECENT_MS / 1000;
    const lost = this.latest.get('lost');
    if (lost && this.madeAgainAt === null) {
      said.push(`the graphics device is lost (${lost.message}), so nothing is drawn until it is made again`);
    } else if (lost && this.madeAgainAt !== null && now - this.madeAgainAt <= TROUBLE_RECENT_MS) {
      said.push(`the graphics device was lost (${lost.message}) and was made again in the last ${seconds} s; what was drawn with the old one may be missing`);
    }
    const recent = (kind: TroubleKind): string | null => {
      const moments = this.moments[kind];
      const count = moments.filter((at) => at <= now && now - at <= TROUBLE_RECENT_MS).length;
      if (count === 0) {
        return null;
      }
      // Where as many were kept as can be, more went before them.
      return moments.length >= KEPT ? `over ${count}` : String(count);
    };
    const rejected = recent('rejected');
    if (rejected !== null) {
      said.push(
        `the graphics device rejected ${rejected} command${rejected === '1' ? '' : 's'} in the last ${seconds} s, so what they drew is not on the screen; the latest: ${this.latest.get('rejected')!.message}`,
      );
    }
    const frames = recent('frame');
    if (frames !== null) {
      said.push(`drawing a frame failed ${frames} time${frames === '1' ? '' : 's'} in the last ${seconds} s: ${this.latest.get('frame')!.message}`);
    }
    return said;
  }
}
