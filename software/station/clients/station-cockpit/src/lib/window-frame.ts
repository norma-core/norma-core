import { BUTTONS_ROOM, buttonsInPage } from '../../shared/window-frame.ts';

/**
 * Leaves the window's buttons their room where they stand in the page (macOS;
 * `shared/window-frame.ts`): `data-frame="page"` on the root, and
 * `--window-buttons` the width they take of the bar's left, 0 in full screen,
 * where macOS hides them. Elsewhere, and in a browser, nothing is set and the
 * stylesheet's 0 stands.
 */
export function frameWindow(root: HTMLElement = document.documentElement): void {
  const bridge = window.cockpit;
  if (!bridge || !buttonsInPage(bridge.platform)) {
    return;
  }
  root.dataset.frame = 'page';
  const leaveRoom = (full: boolean): void => {
    root.style.setProperty('--window-buttons', full ? '0px' : `${BUTTONS_ROOM}px`);
  };
  leaveRoom(false);
  bridge.onFullScreen?.(leaveRoom);
}
