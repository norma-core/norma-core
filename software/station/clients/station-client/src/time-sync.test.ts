import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Long from 'long';
import { normfs } from './proto/proto.js';
import { TimeSync } from './time-sync.js';

/**
 * The station's clock against the client's, read from the pings it answers:
 * the quicker the round trip, the less of it the station spent on either side
 * of its stamp, so the quickest of the last answers stands.
 */

const T0 = 1_700_000_000_000;
const MS = 1_000_000n;

/**
 * The clock as a station would answer the ping sent: its stamps are what its clock read halfway through a round trip of `tripMs`,
 * and its clock is `aheadMs` from the client's (behind it where that is negative). Stamped unsigned, as a station's wire form is.
 */
function answered(sync: TimeSync, request: normfs.IPingRequest, tripMs: number, aheadMs: number): void {
  vi.setSystemTime(T0 + tripMs);
  const processed = Long.fromNumber(T0).multiply(1_000_000).add(Long.fromNumber(tripMs).multiply(1_000_000).divide(2));
  const stamp = processed.add(Long.fromNumber(aheadMs).multiply(1_000_000)).toUnsigned();
  sync.handle({ request, localStampNs: stamp, monotonicStampNs: stamp });
}

beforeEach(() => {
  // The client's clock is set by hand: a round trip is exactly as long as it is made.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

it('reads the station\'s wall clock against the client\'s, from the quickest of its last pings', () => {
  const sync = new TimeSync();
  let request: normfs.IPingRequest | null = null;
  sync.start((ping) => {
    request = ping;
  });
  // Nothing until the first answer.
  expect(sync.wallOffset()).toBeNull();
  expect(sync.toClientWallNs(1_000_000_000_000_000_000n)).toBeNull();
  // A station whose clock is five seconds ahead, answering in two milliseconds.
  answered(sync, request!, 2, 5_000);
  expect(sync.wallOffset()).toBe(5_000n * MS);
  // What the station stamped five seconds on is five seconds earlier by the client's clock.
  expect(sync.toClientWallNs(1_700_005_000n * MS)).toBe(1_700_000_000n * MS);
  expect(sync.current.wallOffsetNs).toBe(5_000_000_000);
  // A slow answer says less: its offset does not take over the quick one's, however many come.
  answered(sync, request!, 40, 5_300);
  answered(sync, request!, 30, 4_700);
  expect(sync.wallOffset()).toBe(5_000n * MS);
  expect(sync.current.pingMs).toBe(30);
  // The station's clock steps. Answers as quick as the one that stands do not displace it; it stands while it is among
  // the last sixteen (it is the first of three so far, so for thirteen more), and then the quickest of those left does.
  for (let ping = 0; ping < 13; ping += 1) {
    answered(sync, request!, 2, 6_000);
  }
  expect(sync.wallOffset()).toBe(5_000n * MS);
  answered(sync, request!, 2, 6_000);
  expect(sync.wallOffset()).toBe(6_000n * MS);
  // A quicker answer takes over at once, whatever its age.
  answered(sync, request!, 1, 6_100);
  expect(sync.wallOffset()).toBe(6_100n * MS);
  expect(sync.current.syncCount).toBe(18);
  // The monotonic clock is read from the latest answer, as it always was.
  expect(sync.current.adjustmentNs).toBe(6_100_000_000);
  sync.stop();
});

it('reads a station whose clock stands behind the client\'s as behind, not as 2^64 nanoseconds less', () => {
  const sync = new TimeSync();
  let request: normfs.IPingRequest | null = null;
  sync.start((ping) => {
    request = ping;
  });
  // A Raspberry Pi without a clock source, four minutes behind, answering in three milliseconds.
  answered(sync, request!, 3, -241_443);
  expect(sync.wallOffset()).toBe(-241_443n * MS);
  expect(sync.current.wallOffsetNs).toBe(-241_443_000_000);
  expect(sync.toClientWallNs((1_700_000_000n - 241_443n) * MS)).toBe(1_700_000_000n * MS);
  // The monotonic reading is negative by the same rule: it was 2^64 nanoseconds short of the wall clock on every station.
  expect(sync.current.adjustmentNs).toBe(-241_443_000_000);
  // One behind and one ahead keep their signs, and the quickest stands.
  answered(sync, request!, 9, 30_000);
  expect(sync.wallOffset()).toBe(-241_443n * MS);
  answered(sync, request!, 1, 30_000);
  expect(sync.wallOffset()).toBe(30_000n * MS);
  answered(sync, request!, 2, -500);
  expect(sync.wallOffset()).toBe(30_000n * MS);
  sync.stop();
});

it('forgets the clock it had read when it stops', () => {
  const sync = new TimeSync();
  let request: normfs.IPingRequest | null = null;
  sync.start((ping) => {
    request = ping;
  });
  answered(sync, request!, 1, 250);
  expect(sync.wallOffset()).toBe(250n * MS);
  sync.stop();
  expect(sync.wallOffset()).toBeNull();
  expect(sync.current.wallOffsetNs).toBeNull();
});
