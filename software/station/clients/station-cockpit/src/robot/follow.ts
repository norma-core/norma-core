/**
 * How a robot's drawn joints follow its readings. The console's live feed
 * takes the newest of a station's frames at each poll, a few a second from a
 * station far away, however often the station writes them; and an arm drawn
 * at each reading as it comes
 * steps from one to the next, as a film shown at two or three frames a
 * second does, though the arm itself moves smoothly. Followed live, each
 * reading is a mark the drawn joints go to in a straight line, over about as
 * long as the readings come apart: the arm goes on steadily between them and
 * reaches the newest as the next comes in. At rest, what is drawn is the
 * reading, exactly.
 *
 * How far apart the readings come is measured as they come, so that
 * readings that come thirty times a second are drawn with no more lag than
 * a thirtieth of a second, and ones that come twice a second with half a
 * second. A reading that is not followed is drawn at once: the first, and
 * one the paused timeline is held at, which is a moment of the recording,
 * not a step of a motion.
 */

/** How long a step from one reading to the next is drawn over, in milliseconds: the least, before any gap is measured, and the most. */
export const FOLLOW_MS = { least: 30, usual: 400, most: 600 } as const;

/** How much of a newly measured gap between readings goes into the estimate; the rest is the estimate before. */
const WEIGHT = 0.3;

/**
 * A step is drawn over a little longer than the readings come apart: a
 * reading a little late finds the joints still on their way to the one
 * before, rather than stopped there, waiting.
 */
const STRETCH = 1.2;

const samePose = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((value, index) => value === b[index]);

/** A robot's joints as drawn, following its readings. */
export class Follow {
  /** Where the joints were drawn when the newest reading came; null where they are drawn at it. */
  private from: number[] | null = null;
  /** The newest reading; null until one has come. */
  private to: number[] | null = null;
  /** When the newest reading came, and how long the step to it is drawn over. */
  private since = 0;
  private over = 0;
  /** When the reading before changed, to measure how far apart readings come. */
  private changed: number | null = null;
  /** How far apart readings come, as measured. */
  private apart: number = FOLLOW_MS.usual;

  /** How far apart readings are taken to come, in milliseconds, as measured so far. */
  get apartMs(): number {
    return this.apart;
  }

  /**
   * Takes the newest reading, one value per servo. `live` says to follow it
   * from where the joints are drawn now; otherwise it is drawn at once. The
   * same reading again changes nothing. Says whether it was new.
   */
  aim(pose: readonly number[], now: number, live: boolean): boolean {
    if (this.to && samePose(this.to, pose)) {
      return false;
    }
    // A gap longer than the most is the robot at rest, not the station's pace: it is not measured.
    const gap = this.changed === null ? null : now - this.changed;
    this.changed = now;
    if (gap !== null && gap >= FOLLOW_MS.least && gap <= FOLLOW_MS.most) {
      this.apart += (gap - this.apart) * WEIGHT;
    }
    const drawn = this.at(now);
    this.to = [...pose];
    this.since = now;
    if (!live || drawn === null || drawn.length !== pose.length) {
      this.from = null;
      this.over = 0;
      return true;
    }
    this.from = drawn;
    this.over = Math.min(FOLLOW_MS.most, Math.max(FOLLOW_MS.least, this.apart * STRETCH));
    return true;
  }

  /** Where the joints are drawn at `now`: on the straight line from where they were to the newest reading. Null until a reading has come. */
  at(now: number): number[] | null {
    if (!this.to) {
      return null;
    }
    const from = this.from;
    const along = this.over > 0 ? (now - this.since) / this.over : 1;
    if (!from || along >= 1) {
      return [...this.to];
    }
    const t = Math.max(0, along);
    return this.to.map((to, index) => from[index]! + (to - from[index]!) * t);
  }

  /** Whether the drawn joints are still on their way to the newest reading at `now`. */
  moving(now: number): boolean {
    return this.from !== null && this.over > 0 && now - this.since < this.over;
  }
}
