/** A fixed-capacity, preallocated time series; oldest samples are overwritten. */
export class SeriesBuffer {
  private readonly times: Float64Array;
  private readonly values: Float32Array;
  private head = 0;
  private count = 0;

  constructor(readonly capacity: number) {
    this.times = new Float64Array(capacity);
    this.values = new Float32Array(capacity);
  }

  get size(): number {
    return this.count;
  }

  push(timeMs: number, value: number): void {
    const index = this.head;
    this.times[index] = timeMs;
    this.values[index] = value;
    this.head = (index + 1) % this.capacity;
    this.count = Math.min(this.count + 1, this.capacity);
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  get latest(): { timeMs: number; value: number } | null {
    if (this.count === 0) {
      return null;
    }
    const index = (this.head - 1 + this.capacity) % this.capacity;
    return { timeMs: this.times[index]!, value: this.values[index]! };
  }

  /** The time of the oldest sample still held; null when empty. */
  get earliestMs(): number | null {
    if (this.count === 0) {
      return null;
    }
    return this.times[(this.head - this.count + this.capacity) % this.capacity]!;
  }

  /** The first index, as `time` and `value` count them, of a sample at or after `fromMs`; -1 when there is none. */
  indexFrom(fromMs: number): number {
    const start = this.start();
    let first = 0;
    while (first < this.count && this.times[(start + first) % this.capacity]! < fromMs) {
      first += 1;
    }
    return first < this.count ? first : -1;
  }

  /** The time of the sample at an index from 0, the oldest, to `size - 1`. */
  time(index: number): number {
    return this.times[(this.start() + index) % this.capacity]!;
  }

  /** The value of the sample at an index from 0, the oldest, to `size - 1`. */
  value(index: number): number {
    return this.values[(this.start() + index) % this.capacity]!;
  }

  private start(): number {
    return (this.head - this.count + this.capacity) % this.capacity;
  }

  /** The samples from `fromMs` on, in time order, as fresh arrays of exactly that length. */
  slice(fromMs: number): { times: Float64Array; values: Float32Array; size: number } {
    const start = this.start();
    let first = 0;
    while (first < this.count && this.times[(start + first) % this.capacity]! < fromMs) {
      first += 1;
    }
    const size = this.count - first;
    const times = new Float64Array(size);
    const values = new Float32Array(size);
    for (let i = 0; i < size; i += 1) {
      const index = (start + first + i) % this.capacity;
      times[i] = this.times[index]!;
      values[i] = this.values[index]!;
    }
    return { times, values, size };
  }

  /** The value at or just before `timeMs`, within `toleranceMs`; null when there is none. */
  valueAt(timeMs: number, toleranceMs: number): number | null {
    if (this.count === 0) {
      return null;
    }
    const start = (this.head - this.count + this.capacity) % this.capacity;
    let found: number | null = null;
    for (let i = this.count - 1; i >= 0; i -= 1) {
      const index = (start + i) % this.capacity;
      const time = this.times[index]!;
      if (time <= timeMs) {
        if (timeMs - time <= toleranceMs) {
          found = this.values[index]!;
        }
        break;
      }
    }
    return found;
  }
}
