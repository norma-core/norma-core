/**
 * How a robot comes to be on the bench. It is never shown a part at a time:
 * its parts are held back as they arrive, and it rises into its place once
 * they are all in.
 */

/** How long a robot takes to rise into its place once it is shown, in milliseconds. */
export const REVEAL_MS = 520;
/** How far below its place a robot starts as it rises, in metres: under the floor, so that what is shown first is its top coming through. */
const RISE = 0.05;
/** The share of its size a robot starts at as it rises: next to nothing, so that nothing pops into view. */
const START = 0.02;

/**
 * Where a robot has got in its rise, `ms` after it began: its scale, how far
 * it still is below its place, and whether it has arrived. It comes up
 * through the floor and grows at once, quickly at first and settling at the
 * end, so that a robot shown whole seems to arrive rather than to pop.
 */
export function rise(ms: number): { scale: number; below: number; done: boolean } {
  if (ms >= REVEAL_MS) {
    return { scale: 1, below: 0, done: true };
  }
  const along = 1 - Math.pow(1 - Math.max(0, ms) / REVEAL_MS, 3);
  return { scale: START + (1 - START) * along, below: RISE * (1 - along), done: false };
}
