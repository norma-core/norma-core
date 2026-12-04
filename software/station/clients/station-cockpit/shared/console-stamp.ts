/**
 * When an answer of the agent link is, and what state it shows: said with
 * every answer the console gives, so that an agent never has to guess whether
 * what it reads, or the picture it takes, is from before a change or after.
 * Here because both ends say it: the renderer makes it, and the main process
 * puts it in the words an MCP client reads and under each picture.
 */

export interface ConsoleStamp {
  /** The console's clock as the answer was made, in milliseconds since the epoch. Every moment the link says is on this clock. */
  nowMs: number;
  /** The number of the latest change made to what the console shows; 0 where none has been since it started. */
  change: number;
  /**
   * The number of the latest change a frame drawn shows: the drawing side
   * says which change the newest scene it has drawn was built at. Behind
   * `change` until that change's scene is drawn, and for as long as the
   * window draws nothing.
   */
  drawn: number;
  /**
   * How many changes are held for a later moment (a call said `atMs`), the
   * one being made now among them; there only where any is. `console.changes`
   * lists them.
   */
  waiting?: number;
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** A moment on the console's clock as a person reads it off the wall: `14:02:11`, in the machine's own time zone. */
export function clockOf(ms: number): string {
  const date = new Date(ms);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** What to say where the screen is behind the latest change; null where it shows it. */
export function behindSaid(stamp: ConsoleStamp): string | null {
  return stamp.drawn < stamp.change ? `The screen shows change ${stamp.drawn}: change ${stamp.change} is not drawn yet.` : null;
}
