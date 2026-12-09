import { describe, expect, it } from 'vitest';
import { StationClient, renderThermalFrame, ThermalStream, type Frame, type ThermalFrameEvent, type ThermalStatus } from '../index.js';

/**
 * Against a real station with a thermal camera, read-only, when
 * `COCKPIT_LIVE_STATION` names one:
 *
 *   COCKPIT_LIVE_STATION=robot.local:8889 npm test -- thermal/live
 *
 * It follows the camera for a few frames and reads them as temperatures: the
 * calibration in the device's record is the camera's own, so this is the only
 * place where the conversion is seen to give numbers that could be degrees.
 * It then reads one of them back as it was recorded, over the stream's
 * connection, as a console does for a picture held at a moment of the past.
 */
const address = process.env.COCKPIT_LIVE_STATION;

describe.skipIf(!address)('a live thermal camera', () => {
  it(
    'is followed, and its frames are read as temperatures',
    async () => {
      const client = new StationClient({ reconnect: false });
      const endpoint = client.connect(address!);
      const frame = await new Promise<Frame>((resolve, reject) => {
        client.on('problem', (problem) => problem.fatal && reject(new Error(problem.message)));
        client.on('frame', (first) => resolve(first));
      });
      client.disconnect();
      const queueId = frame.entries.find((entry) => entry.queueId.includes('hikmicro-thermal/'))?.queueId;
      if (!queueId) {
        throw new Error('the station has no thermal camera');
      }
      const stream = new ThermalStream(queueId);
      const frames: ThermalFrameEvent[] = [];
      const statuses: ThermalStatus[] = [];
      stream.on('frame', (event) => frames.push(event));
      stream.on('status', (status) => statuses.push(status));
      stream.start(endpoint.url);
      let recorded: ThermalFrameEvent | undefined;
      let readInMs = Number.NaN;
      try {
        for (let waited = 0; frames.length < 10 && waited < 30_000; waited += 100) {
          // oxlint-disable-next-line no-await-in-loop
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        expect(frames.length).toBeGreaterThanOrEqual(10);
        // The newest frame handed over, read back by its entry: the same frame, to the nanosecond of its stamp.
        const newest = frames.at(-1)!;
        const began = performance.now();
        recorded = await stream.at(newest.id);
        readInMs = performance.now() - began;
        expect(recorded.id).toBe(newest.id);
        expect(recorded.stampNs).toBe(newest.stampNs);
        expect(recorded.localStampMs).toBe(newest.localStampMs);
        expect(recorded.envelope.deviceInfo).toBeDefined();
      } finally {
        stream.close();
      }
      expect(frames.length).toBeGreaterThanOrEqual(10);
      const rendered = renderThermalFrame(frames.at(-1)!.envelope, frames.at(-1)!.frame);
      const live = statuses.find((status) => status.state === 'live')!;
      console.log(
        `\n${queueId.split('/').slice(2).join('/')}: ${frames.length} frames in ${statuses.at(-1)?.state}; ${live.device?.product} #${live.device?.serialNumber}; ${live.framesPerSecond?.toFixed(1)} frames/s; ` +
          `${rendered.width} × ${rendered.height}; calibrated ${rendered.usedCalibration}${rendered.error ? ` (${rendered.error})` : ''}; ` +
          `the newest frame read back as recorded in ${readInMs.toFixed(0)} ms, at ${new Date(recorded!.localStampMs!).toISOString()}; ` +
          `min ${rendered.minC?.toFixed(1)} °C, max ${rendered.maxC?.toFixed(1)} °C, centre ${rendered.centerC?.toFixed(1)} °C, average ${rendered.avgC?.toFixed(1)} °C; raw ${rendered.minRaw}…${rendered.maxRaw}\n`,
      );
      expect(live.calibrated).toBe(true);
      expect(rendered.usedCalibration).toBe(true);
      // Degrees Celsius a room, a hand or a cup could be: what the camera's calibration gives for its own frame.
      for (const value of [rendered.minC, rendered.maxC, rendered.centerC, rendered.avgC]) {
        expect(value).not.toBeNull();
        expect(value!).toBeGreaterThan(-40);
        expect(value!).toBeLessThan(2000);
      }
      expect(rendered.maxC!).toBeGreaterThanOrEqual(rendered.minC!);
      expect(rendered.rgba).toHaveLength(rendered.width * rendered.height * 4);
    },
    60_000,
  );
});
