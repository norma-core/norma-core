/**
 * What the tree of station was, so that a change can be gone back on: an
 * agent trying an arrangement in dialogue can take it back, and the one
 * before put again, without either of them remembering it.
 */

/** Whether two trees say the same thing: they are data, so by what they say. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export class History<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(private present: T) {}

  get current(): T {
    return this.present;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Shows something else. What was shown can be gone back to; what could be gone forward to no longer. */
  set(next: T): void {
    if (same(this.present, next)) {
      return;
    }
    this.past.push(this.present);
    if (this.past.length > MOST) {
      this.past.shift();
    }
    this.future = [];
    this.present = next;
  }

  /** Shows what was shown before; false where there is nothing to go back to. */
  undo(): boolean {
    const was = this.past.pop();
    if (was === undefined) {
      return false;
    }
    this.future.unshift(this.present);
    this.present = was;
    return true;
  }

  /** Shows again what was gone back from; false where there is nothing to go forward to. */
  redo(): boolean {
    const next = this.future.shift();
    if (next === undefined) {
      return false;
    }
    this.past.push(this.present);
    this.present = next;
    return true;
  }
}

/** How far back a change can be gone: a dialogue's worth, and no more is kept. */
const MOST = 100;
