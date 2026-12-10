/**
 * The tray: an icon in the menu bar (macOS) or the notification area
 * (Windows, Linux) that says what the console is doing while its window is
 * hidden, and a menu to reach it. The page paints what it shows
 * (`src/tray`); this shows it, and turns a choice into an action.
 *
 * It is there while the agent link is: it is how a console kept running for
 * agents is seen, and quit.
 */
import { Menu, nativeImage, Tray, type NativeImage } from 'electron';
import path from 'node:path';
import type { TrayAction, TrayOwnAction, TrayPicture, TrayPng } from '../shared/tray';
import { fallbackRows, isPicture, templateOf, withVersion, type TrayVersion } from './tray-menu';

/** How long each frame of a pulsing icon shows. */
const PULSE_MS = 500;

function imageOf(png: TrayPng): NativeImage {
  const image = nativeImage.createFromBuffer(Buffer.from(png.x1), { scaleFactor: 1 });
  image.addRepresentation({ scaleFactor: 2, buffer: Buffer.from(png.x2) });
  return image;
}

/** The app's icon, square, from the pictures the page is built with; where they are not built yet (development), from their source. */
function squareIcon(): NativeImage {
  for (const dir of [path.join(__dirname, '..', '..', 'dist', 'tray'), path.join(__dirname, '..', '..', 'public', 'tray')]) {
    const image = nativeImage.createFromPath(path.join(dir, 'icon-square@1x.png'));
    if (!image.isEmpty()) {
      const twice = nativeImage.createFromPath(path.join(dir, 'icon-square@2x.png'));
      if (!twice.isEmpty()) {
        image.addRepresentation({ scaleFactor: 2, buffer: twice.toPNG() });
      }
      return image;
    }
  }
  return nativeImage.createEmpty();
}

export class CockpitTray {
  private readonly tray: Tray;
  private frames: NativeImage[] = [];
  private shown = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Whether the page has painted the tray: the plain one does not cover the page's. */
  private painted = false;

  constructor(
    private readonly act: (action: TrayAction | TrayOwnAction) => void,
    /** What the main process does where the tray is clicked rather than its menu opened: Windows shows the window. */
    onClick: () => void,
    /** Which build this is, said in every menu the tray shows. */
    private readonly version: TrayVersion,
  ) {
    this.tray = new Tray(squareIcon());
    this.tray.on('click', onClick);
  }

  /**
   * Changes the tray, unless it is gone. The app destroys it as it quits (`before-quit`), and a quit asked over Node's
   * inspector, as Playwright and the e2e ask it, runs where it interrupts the JavaScript running: between two lines of
   * a paint. The paint then met a destroyed tray, and the quit ended in a dialog ("Tray is destroyed").
   */
  private change(make: (tray: Tray) => void): void {
    try {
      if (!this.tray.isDestroyed()) {
        make(this.tray);
      }
    } catch (error) {
      if (!this.tray.isDestroyed()) {
        throw error;
      }
    }
  }

  /** Shows what the page painted. */
  show(picture: unknown): void {
    if (!isPicture(picture)) {
      console.warn('[tray] the page sent no picture it could show');
      return;
    }
    const shown = picture as TrayPicture;
    this.change((tray) => {
      this.painted = true;
      this.frames = [imageOf(shown.icon), ...(shown.pulse === undefined ? [] : [imageOf(shown.pulse)])];
      this.shown = 0;
      tray.setImage(this.frames[0]!);
      this.pulse(this.frames.length > 1);
      tray.setToolTip(shown.tooltip);
      tray.setContextMenu(Menu.buildFromTemplate(templateOf(withVersion(shown.menu, this.version), imageOf, this.act)));
    });
  }

  /** Shows the app's own icon and the plainest menu: before the page has painted, and (`pageGone`) after the page went. */
  plain(start: string | undefined, pageGone = false): void {
    if (this.painted && !pageGone) {
      return;
    }
    this.change((tray) => {
      this.painted = false;
      this.frames = [];
      this.pulse(false);
      tray.setImage(squareIcon());
      tray.setToolTip('NormaCore Cockpit');
      tray.setContextMenu(Menu.buildFromTemplate(templateOf(withVersion(fallbackRows(start), this.version), imageOf, this.act)));
    });
  }

  destroy(): void {
    this.pulse(false);
    this.change((tray) => tray.destroy());
  }

  /** Turns from one frame to the other while something pulses. */
  private pulse(on: boolean): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (on) {
      this.timer = setInterval(() => {
        if (this.tray.isDestroyed()) {
          this.pulse(false);
          return;
        }
        this.shown = (this.shown + 1) % this.frames.length;
        this.change((tray) => tray.setImage(this.frames[this.shown]!));
      }, PULSE_MS);
      this.timer.unref();
    }
  }
}
