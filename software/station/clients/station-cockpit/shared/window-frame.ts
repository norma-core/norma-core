/**
 * How the window is framed. On macOS it has no title bar of its own: the
 * page runs to the window's top edge, in the page's colours, and the window's
 * three buttons stand in the console's bar. Elsewhere the system draws the
 * frame and the page leaves no room for it. Here because both ends need it:
 * the main process makes the window, and the page leaves the buttons room.
 */

/** Whether the window's buttons stand in the page on this platform (`process.platform`). */
export function buttonsInPage(platform: string): boolean {
  return platform === 'darwin';
}

/** Where the buttons stand from the window's top-left corner, in points: in the middle of the bar's 44. */
export const BUTTONS_AT = { x: 16, y: 14 } as const;

/** How much of the bar's left the buttons take, with the gap after them, in CSS pixels. */
export const BUTTONS_ROOM = 88;
