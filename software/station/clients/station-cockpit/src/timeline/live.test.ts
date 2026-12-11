import { StationClient, type StationProblem } from '@normacore/station-client';
import { describe, expect, it } from 'vitest';
import { loadOverview } from './history.ts';

/**
 * Against a real station, read-only, when `COCKPIT_LIVE_STATION` names one:
 *
 *   COCKPIT_LIVE_STATION=robot.local:8889 npm test -- timeline/live
 *
 * It reads the overview the timeline is made of, a read at a time, and says how long each took against the
 * station's request timeout: an overview that takes longer than that never arrives, and the timeline says so.
 */
const address = process.env.COCKPIT_LIVE_STATION;
/** The most a read may take, as the client waits for it (`normfs.ts`). */
const REQUEST_TIMEOUT_MS = 30_000;

describe.skipIf(!address)('a live station', () => {
  it(
    'gives the overview the timeline is made of, and says how long its reads took',
    async () => {
      const client = new StationClient({ reconnect: false });
      const problems: StationProblem[] = [];
      const up = new Promise<void>((resolve, reject) => {
        client.on('problem', (problem) => {
          problems.push(problem);
          if (problem.fatal) {
            reject(new Error(problem.message));
          }
        });
        client.on('status', (status) => {
          if (status === 'connected') {
            resolve();
          }
        });
      });
      client.connect(address!);
      await up;
      const history = client.history;
      // Each read on its own, so that the one that fails is named.
      const reads: Record<string, string> = {};
      const attempt = async <T>(name: string, read: () => Promise<T>): Promise<T | null> => {
        const at = performance.now();
        try {
          return await read();
        } catch (error) {
          reads[name] = `${Math.round(performance.now() - at)} ms, then ${error instanceof Error ? error.message : String(error)}`;
          return null;
        } finally {
          reads[name] ??= `${Math.round(performance.now() - at)} ms`;
        }
      };
      try {
        const first = await attempt('firstFrameId', () => history.firstFrameId());
        const last = first === null ? null : await attempt('lastFrameId', () => history.lastFrameId());
        const samples = first === null || last === null ? null : await attempt('sampleIndex', () => history.sampleIndex(first, last, 480));
        await attempt('startupMarkers', () => history.startupMarkers());
        const overview = await attempt('loadOverview', () => loadOverview(history, 240));
        const said = Object.entries(reads)
          .map(([name, took]) => `${name} ${took}`)
          .join(', ');
        console.log(
          `\n${address}: ${overview ? `${Number(overview.last - overview.first) + 1} frames recorded, the overview spans ${Math.round((overview.axis.endMs - overview.axis.startMs) / 1000)} s` : 'no overview'}; reads: ${said} (the client gives up after ${REQUEST_TIMEOUT_MS} ms)\n`,
        );
        // Every read answered, within the time the client waits: one that did not is said above, by name.
        expect(Object.entries(reads).filter(([, took]) => took.includes('then'))).toEqual([]);
        expect(overview?.buckets).toBe(240);
        expect(samples?.length).toBeGreaterThan(0);
        expect(problems.map((problem) => problem.message)).toEqual([]);
      } finally {
        client.disconnect();
      }
    },
    150_000,
  );
});
