// @vitest-environment happy-dom

import Long from 'long';
import { afterEach, expect, it, vi } from 'vitest';
import type { normfs } from './proto.js';
import { timeSyncManager } from './time-sync';

afterEach(() => {
  timeSyncManager.stop();
  vi.useRealTimers();
});

it('uses monotonic time for connection age even when the clock jumps during a ping', () => {
  vi.useFakeTimers({ toFake: ['Date', 'performance', 'setInterval', 'clearInterval'] });
  const requests: normfs.IPingRequest[] = [];
  timeSyncManager.initialize(request => requests.push(request));
  expect(timeSyncManager.stationMonotonicMs()).toBeUndefined();
  vi.advanceTimersByTime(40);
  vi.setSystemTime(Date.now() + 60_000);
  const response = {
    request: requests[0],
    localStampNs: Long.fromString('1797430200123456789'),
    monotonicStampNs: Long.fromNumber(12_000_000_000),
  };
  timeSyncManager.processPingResponse(response);
  expect(timeSyncManager.getPingTimeMs()).toBe(40);
  expect(timeSyncManager.stationMonotonicMs()).toBe(12_020);
  vi.setSystemTime(Date.now() - 3_600_000);
  vi.advanceTimersByTime(250);
  expect(timeSyncManager.stationMonotonicMs()).toBe(12_270);
  timeSyncManager.stop();
  timeSyncManager.initialize(() => {});
  timeSyncManager.processPingResponse(response);
  expect(timeSyncManager.stationMonotonicMs()).toBeUndefined();
});

it('ignores a delayed older ping and does not apply the same time sample twice', () => {
  vi.useFakeTimers({ toFake: ['Date', 'performance', 'setInterval', 'clearInterval'] });
  const requests: normfs.IPingRequest[] = [];
  timeSyncManager.initialize(request => requests.push(request));
  vi.advanceTimersByTime(1_060);
  const recent = {
    request: requests[1],
    localStampNs: Long.fromString('1797430200123456789'),
    monotonicStampNs: Long.fromNumber(15_000_000_000),
  };
  timeSyncManager.processPingResponse(recent);
  expect(timeSyncManager.stationMonotonicMs()).toBe(15_030);
  vi.advanceTimersByTime(100);
  timeSyncManager.processPingResponse({ ...recent, request: requests[0], monotonicStampNs: Long.ONE });
  timeSyncManager.processPingResponse(recent);
  expect(timeSyncManager.getState()).toMatchObject({ syncCount: 1, pingTimeMs: 60 });
  expect(timeSyncManager.stationMonotonicMs()).toBe(15_130);
});
