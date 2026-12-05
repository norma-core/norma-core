/**
 * Test doubles for clients of this package: a station that speaks the real
 * NormFS protocol in memory or over loopback, a fake socket, and telemetry
 * fixtures. Import from `@normacore/station-client/testing`.
 */
export { FakeSocket } from './fake-socket.js';
export { MockStation } from './mock-station.js';
export {
  appendSyntheticFrame,
  indexFrame,
  START_NS,
  STEP_NS,
  sysinfoSample,
  SYSTEM_QUEUE,
  type SyntheticFrame,
} from './fixtures.js';
