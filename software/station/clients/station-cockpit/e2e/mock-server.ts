import { appendSyntheticFrame, MockStation } from '@normacore/station-client/testing';

/**
 * A station on a real WebSocket, for the end-to-end test. It has a minute of
 * history at 20 frames a second and keeps recording while it runs. Prints the
 * URL it listens on, so the test can choose a free port.
 *
 * `MOCK_PROFILE=rich` serves a fuller station instead, for design boards: see
 * `rich-station.ts`.
 */
if (process.env.MOCK_PROFILE === 'rich') {
  const { serveRichStation } = await import('./rich-station.js');
  const stop = await serveRichStation(Number(process.argv[2] ?? 0));
  process.once('SIGTERM', () => void stop().finally(() => process.exit(0)));
  process.once('SIGINT', () => void stop().finally(() => process.exit(0)));
} else {
  const framesPerSecond = 20;
  const historyFrames = framesPerSecond * 60;

  const station = new MockStation();
  station.serverVersion = Number(process.env.MOCK_STATION_VERSION ?? 1);
  for (let n = 0; n < historyFrames; n += 1) {
    appendSyntheticFrame(station, n);
  }

  const server = await station.listen(Number(process.argv[2] ?? 0));
  console.log(`MOCK_STATION_URL=${server.url}`);

  let frame = historyFrames;
  const recorder = setInterval(() => {
    appendSyntheticFrame(station, frame);
    frame += 1;
  }, 1000 / framesPerSecond);

  const stop = (): void => {
    clearInterval(recorder);
    void server.close().finally(() => process.exit(0));
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
