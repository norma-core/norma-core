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
import { fallbackRows, isPicture, templateOf } from './tray-menu';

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
  ) {
    this.tray = new Tray(squareIcon());
    this.tray.on('click', onClick);
  }

  /**
   * Whether the tray is still there. Electron destroys a tray itself as the app goes, and a picture the page sent
   * just before can arrive after: a tray it destroyed threw ("Tray is destroyed") in a dialog over the quitting app.
   */
  private get gone(): boolean {
    return this.tray.isDestroyed();
  }

  /** Shows what the page painted. */
  show(picture: unknown): void {
    if (this.gone) {
      return;
    }
    if (!isPicture(picture)) {
      console.warn('[tray] the page sent no picture it could show');
      return;
    }
    const shown = picture as TrayPicture;
    this.painted = true;
    this.frames = [imageOf(shown.icon), ...(shown.pulse === undefined ? [] : [imageOf(shown.pulse)])];
    this.shown = 0;
    this.tray.setImage(this.frames[0]!);
    this.pulse(this.frames.length > 1);
    this.tray.setToolTip(shown.tooltip);
    this.tray.setContextMenu(Menu.buildFromTemplate(templateOf(shown.menu, imageOf, this.act)));
  }

  /** Shows the app's own icon and the plainest menu: before the page has painted, and (`pageGone`) after the page went. */
  plain(start: string | undefined, pageGone = false): void {
    if (this.gone || (this.painted && !pageGone)) {
      return;
    }
    this.painted = false;
    this.frames = [];
    this.pulse(false);
    this.tray.setImage(squareIcon());
    this.tray.setToolTip('NormaCore Cockpit');
    this.tray.setContextMenu(Menu.buildFromTemplate(templateOf(fallbackRows(start), imageOf, this.act)));
  }

  destroy(): void {
    this.pulse(false);
    if (!this.gone) {
      this.tray.destroy();
    }
  }

  /** Turns from one frame to the other while something pulses. */
  private pulse(on: boolean): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (on) {
      this.timer = setInterval(() => {
        if (this.gone) {
          this.pulse(false);
          return;
        }
        this.shown = (this.shown + 1) % this.frames.length;
        this.tray.setImage(this.frames[this.shown]!);
      }, PULSE_MS);
      this.timer.unref();
    }
  }
}
