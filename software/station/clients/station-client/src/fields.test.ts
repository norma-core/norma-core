import { describe, expect, it } from 'vitest';
import { decodeQueueData } from './decoders.js';
import { leaveOut } from './fields.js';
import { drivers, sysinfo } from './proto/proto.js';

const envelope = (): Uint8Array =>
  Uint8Array.from(
    sysinfo.Envelope.encode(
      sysinfo.Envelope.fromObject({
        localStampNs: '1700000000123456789',
        appStartId: 7,
        data: {
          hostname: 'bench-a.lan',
          physicalCoreCount: 4,
          users: [{ name: 'vbmart', groups: ['vbmart', 'sudo'] }, { name: 'pipewire', groups: ['pipewire'] }],
          cpu: [{ name: 'cpu0', vendorId: 'ARM', brand: 'Cortex-A76', frequencyMhz: '2300', usage: 35.5 }],
          processes: [
            { pid: 1, name: 'systemd', cmd: ['/sbin/init'], status: 'Sleep', userName: 'root', startTimeEpochSeconds: '1795974818', memoryBytes: '16949248' },
            { pid: 22, name: 'station', cmd: ['/usr/bin/station'], status: 'Running', userName: 'vbmart', startTimeEpochSeconds: '1795974820', memoryBytes: '720352768' },
          ],
          temperatures: [{ id: 'temp_0', name: 'cpu_thermal temp1', value: 54, max: 68.3 }],
        },
      }),
    ).finish(),
  );

describe('leaveOut', () => {
  // What two decoded messages hold, as plain JSON: the way the generated code writes 64-bit fields and absent lists.
  const plain = (message: unknown): unknown => JSON.parse(JSON.stringify(message));

  it('takes fields out of a message, and of the message under a field, copying the rest through as it is', () => {
    const data = envelope();
    const full = sysinfo.Envelope.decode(data);
    expect(full.data?.processes).toHaveLength(2);
    expect(full.data?.users).toHaveLength(2);

    const kept = leaveOut(data, new Map([[10, new Map([[10, null], [15, null]])]]));
    expect(kept).not.toBe(data);
    expect(kept.byteLength).toBeLessThan(data.byteLength / 2);
    const brief = sysinfo.Envelope.decode(kept);
    // Everything but the two lists is as it was, the stamp's low digits included.
    const expected = sysinfo.Envelope.decode(
      sysinfo.Envelope.encode({ ...full, data: sysinfo.EnvelopeData.fromObject({ ...full.data, users: [], processes: [] }) }).finish(),
    );
    expect(plain(brief)).toEqual(plain(expected));
    expect(brief.localStampNs?.toString()).toBe('1700000000123456789');

    // The field itself, where it is the one left out.
    const withoutData = leaveOut(data, new Map([[10, null]]));
    expect(sysinfo.Envelope.decode(withoutData).data).toBeNull();
    // A field that is not there changes nothing, and the same bytes come back: a payload with nothing to leave out is not copied.
    expect(leaveOut(data, new Map([[99, null]]))).toBe(data);
    expect(leaveOut(data, new Map())).toBe(data);
    expect(leaveOut(data, new Map([[10, new Map([[99, null]])]]))).toBe(data);
    // Several fields left out with untouched ones between them are copied in order.
    const stampsOnly = sysinfo.Envelope.decode(leaveOut(data, new Map([[2, null], [10, null]])));
    expect(stampsOnly.appStartId?.toString()).toBe('7');
    expect(stampsOnly.data ?? null).toBeNull();
    expect(stampsOnly.localStampNs?.toString() ?? '0').toBe('0');
    // A rule that would read into something that is not a message is refused, not guessed at.
    expect(() => leaveOut(data, new Map([[2, new Map([[1, null]])]]))).toThrow(/not a message/);
  });

  it("leaves the system entry's lists out unless asked for", () => {
    // Pins the field numbers the rule names to what the generated code writes: were the .proto to move them, this fails.
    const brief = decodeQueueData('/7f3a/system/rx', drivers.QueueDataType.QDT_SYSTEM, envelope()) as sysinfo.Envelope;
    expect(brief.data?.processes).toEqual([]);
    expect(brief.data?.users).toEqual([]);
    expect(brief.data?.hostname).toBe('bench-a.lan');
    expect(brief.data?.cpu?.[0]?.usage).toBeCloseTo(35.5, 5);
    expect(brief.data?.temperatures?.[0]?.value).toBeCloseTo(54, 5);
    const whole = decodeQueueData('/7f3a/system/rx', drivers.QueueDataType.QDT_SYSTEM, envelope(), { systemLists: true }) as sysinfo.Envelope;
    expect(whole.data?.processes?.map((process) => process.name)).toEqual(['systemd', 'station']);
    expect(whole.data?.users?.map((user) => user.name)).toEqual(['vbmart', 'pipewire']);
  });
});
