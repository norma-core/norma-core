import { describe, expect, it } from 'vitest';
import { BULK_QUEUE_TYPES } from './frame.js';
import { decodeQueueData } from './decoders.js';
import { drivers, normvla, st3215, sysinfo } from './proto/proto.js';

describe('decodeQueueData', () => {
  it("reads the arm's inference frames under the queue name the station gives them, with or without a prefix", () => {
    // Catches a decoder that only knows the prefixed form: on a station with the
    // default name, every frame of the arm would read as "could not be read".
    const payload = Uint8Array.from(normvla.Frame.encode(normvla.Frame.fromObject({ joints: [{ positionNorm: 0.5, currentMa: 120 }] })).finish());
    for (const queueId of ['inference/normvla', '/7f3a/inference/normvla']) {
      expect(decodeQueueData(queueId, drivers.QueueDataType.QDT_INFERENCE_FRAMES, payload)).toMatchObject({
        joints: [{ positionNorm: 0.5, currentMa: 120 }],
      });
    }
    // A queue of that type with another name is still refused, not decoded into something it is not.
    expect(() => decodeQueueData('inference/other', drivers.QueueDataType.QDT_INFERENCE_FRAMES, payload)).toThrow(/no decoder/);
  });

  it("reads a servo bus's meta entries: a station with servo buses points at one in every frame", () => {
    // Catches a client without this decoder: on a real station every frame then held an entry that could not be read.
    const payload = Uint8Array.from(
      st3215.MetaEnvelope.encode(
        st3215.MetaEnvelope.fromObject({ type: st3215.MetaEnvelopeType.MET_FREEZE_CALIBRATION, busSerial: '5A00000001', arcs: [{ motorId: 1, minAngle: 0, maxAngle: 4095 }] }),
      ).finish(),
    );
    expect(decodeQueueData('/7f3a/st3215/meta', drivers.QueueDataType.QDT_ST3215_META, payload)).toMatchObject({
      type: st3215.MetaEnvelopeType.MET_FREEZE_CALIBRATION,
      busSerial: '5A00000001',
      arcs: [{ motorId: 1 }],
    });
  });

  it('leaves the system entry\'s lists of processes and users out of the decoding unless they are asked for', () => {
    // On a real station the two lists are most of every entry, in every frame: the console that read them allocated two
    // megabytes a second, and seven threads collected garbage for it, for numbers it never showed.
    const payload = Uint8Array.from(
      sysinfo.Envelope.encode(
        sysinfo.Envelope.fromObject({
          localStampNs: 5,
          data: { hostname: 'pi', memory: { totalBytes: '8', usedBytes: '4' }, users: [{ name: 'pi', groups: ['pi'] }], processes: [{ pid: 1, name: 'systemd', cmd: ['/sbin/init'] }] },
        }),
      ).finish(),
    );
    const brief = decodeQueueData('/7f3a/system/rx', drivers.QueueDataType.QDT_SYSTEM, payload) as sysinfo.Envelope;
    expect(brief.data?.memory?.usedBytes?.toString()).toBe('4');
    expect(brief.data?.processes ?? []).toEqual([]);
    const whole = decodeQueueData('/7f3a/system/rx', drivers.QueueDataType.QDT_SYSTEM, payload, { systemLists: true }) as sysinfo.Envelope;
    expect(whole.data?.processes?.map((process) => process.name)).toEqual(['systemd']);
  });

  it("reads a servo bus's raw receive traffic when it is asked for, and leaves it alone otherwise", () => {
    // Catches a client that reports the traffic as unreadable on every frame of every station with a servo bus.
    const payload = Uint8Array.from(st3215.RxEnvelope.encode(st3215.RxEnvelope.fromObject({ data: Uint8Array.of(0xff, 0x01, 0x02) })).finish());
    expect(decodeQueueData('/7f3a/st3215/rx', drivers.QueueDataType.QDT_ST3215_SERIAL_RX, payload)).toMatchObject({ data: Uint8Array.of(0xff, 0x01, 0x02) });
    expect(BULK_QUEUE_TYPES.has(drivers.QueueDataType.QDT_ST3215_SERIAL_RX)).toBe(true);
    // The arms' inference, which the signals and the poses are read from, is never left alone.
    expect(BULK_QUEUE_TYPES.has(drivers.QueueDataType.QDT_ST3215_INFERENCE)).toBe(false);
  });
});
