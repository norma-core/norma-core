import Long from 'long';
import { idToUintN } from '../src/ids.js';
import { drivers, inference, sysinfo } from '../src/proto/proto.js';
import type { MockStation } from './mock-station.js';

export const SYSTEM_QUEUE = 'system';
export const START_NS = 1_790_000_000_000_000_000n;
export const STEP_NS = 20_000_000n;

export function sysinfoSample(cpuUsage: number, usedBytes: number): Uint8Array {
  return Uint8Array.from(
    sysinfo.Envelope.encode({
      localStampNs: Long.fromBigInt(START_NS),
      appStartId: Long.fromNumber(1),
      data: {
        hostname: 'robot',
        cpu: [{ name: 'core0', usage: cpuUsage }, { name: 'core1', usage: cpuUsage / 2 }],
        memory: { totalBytes: Long.fromNumber(1 << 30), usedBytes: Long.fromNumber(usedBytes) },
      },
    }).finish(),
  );
}

export function indexFrame(
  pointers: ReadonlyArray<{ queueId: string; queueType: drivers.QueueDataType; ptr: bigint }>,
  stampNs: bigint,
): Uint8Array {
  return Uint8Array.from(
    inference.InferenceRx.encode({
      localStampNs: Long.fromBigInt(stampNs),
      monotonicStampNs: Long.fromBigInt(stampNs),
      appStartId: Long.fromNumber(1),
      entries: pointers.map((pointer) => ({
        queue: pointer.queueId,
        ptr: idToUintN(pointer.ptr),
        type: pointer.queueType,
      })),
    }).finish(),
  );
}

export interface SyntheticFrame {
  frameId: bigint;
  cpuUsage: number;
  usedBytes: number;
}

/** Appends one system sample and the index entry that points at it. */
export function appendSyntheticFrame(
  station: MockStation,
  n: number,
  extra: { queueId: string; queueType: drivers.QueueDataType }[] = [],
): SyntheticFrame {
  const cpuUsage = 50 + 40 * Math.sin(n / 7);
  const usedBytes = 400_000_000 + 100_000_000 * Math.cos(n / 11);
  const systemPtr = station.append(SYSTEM_QUEUE, sysinfoSample(cpuUsage, usedBytes));
  const pointers = [
    { queueId: SYSTEM_QUEUE, queueType: drivers.QueueDataType.QDT_SYSTEM, ptr: systemPtr },
    ...extra.map((entry) => ({ ...entry, ptr: station.append(entry.queueId, new Uint8Array([n])) })),
  ];
  const frameId = station.append('inference-states', indexFrame(pointers, START_NS + BigInt(n) * STEP_NS));
  return { frameId, cpuUsage, usedBytes };
}
