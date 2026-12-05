import { Emitter } from './emitter.js';
import { parseFrame, type Frame, type ParseFrameOptions } from './frame.js';
import { NormFsError, normFsErrorCode, type NormFsClient } from './normfs.js';
import { inference } from './proto/proto.js';

export const INFERENCE_STATES_QUEUE = 'inference-states';

export interface LiveEvents {
  frame: Frame;
  /** The station is connected but has not recorded any state yet. */
  waiting: undefined;
  /** A poll failed for a reason other than the connection closing. */
  error: NormFsError;
}

export interface LiveOptions extends ParseFrameOptions {
  /** Minimum time between two polls, however fast the station answers. */
  minPollGapMs?: number;
  /** Wait after a failed poll before trying again. */
  retryDelayMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Follows the newest inference state of a station. Each poll reads the newest
 * index entry and then only the queue entries whose pointer changed since the
 * previous frame.
 */
export class LiveFeed extends Emitter<LiveEvents> {
  private running = false;
  private generation = 0;
  private lastId: bigint | null = null;
  private previous: Frame | null = null;

  constructor(
    private readonly normfs: Pick<NormFsClient, 'readEntry' | 'readLast'>,
    private readonly options: LiveOptions = {},
  ) {
    super();
  }

  /** The newest frame so far. */
  get latest(): Frame | null {
    return this.previous;
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    void this.run(++this.generation);
  }

  /** Stops polling. The next start republishes the newest frame even if its id did not change. */
  stop(): void {
    this.running = false;
    this.generation += 1;
    this.lastId = null;
    this.previous = null;
  }

  private async run(generation: number): Promise<void> {
    const gap = this.options.minPollGapMs ?? 20;
    const retryDelay = this.options.retryDelayMs ?? 250;

    while (this.running && generation === this.generation) {
      const startedAt = Date.now();
      let delay = gap;
      try {
        // oxlint-disable-next-line no-await-in-loop
        const entry = await this.normfs.readLast(INFERENCE_STATES_QUEUE);
        if (generation !== this.generation) {
          return;
        }
        if (entry.id !== this.lastId) {
          const index = inference.InferenceRx.decode(entry.data);
          // Polls are sequential by design: the next one starts when this frame is complete.
          // oxlint-disable-next-line no-await-in-loop
          const frame = await parseFrame(index, entry.id, this.normfs, {
            previous: this.previous,
            skipQueueTypes: this.options.skipQueueTypes,
          });
          if (generation !== this.generation) {
            return;
          }
          this.lastId = entry.id;
          this.previous = frame;
          this.emit('frame', frame);
        }
      } catch (error) {
        if (generation !== this.generation) {
          return;
        }
        const code = normFsErrorCode(error);
        // The connection is gone; its owner restarts the feed when it is back.
        if (code === 'closed' || code === 'not-connected') {
          break;
        }
        // A station that has recorded nothing yet answers "not found". That is
        // a state to show, not a failure to report.
        if (code === 'queue-not-found' || code === 'entry-not-found') {
          this.emit('waiting', undefined);
          // oxlint-disable-next-line no-await-in-loop
          await sleep(retryDelay);
          continue;
        }
        this.emit(
          'error',
          error instanceof NormFsError ? error : new NormFsError('invalid-response', String(error)),
        );
        delay = retryDelay;
      }
      // oxlint-disable-next-line no-await-in-loop
      await sleep(Math.max(0, delay - (Date.now() - startedAt)));
    }
  }
}
