import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { wifi_lamp, yahboom_dogzilla_lite } from '@normacore/station-client';
import { deviceOf, lampAddressOf, nanosOf, queueNames, queuesSaid, readFacts, streamOf, structureOf, undecodableSaid, type FrameLike, type StationFacts } from './facts.ts';

/** One frame from a real station with five servo buses, as the client decoded it. */
const recorded = JSON.parse(readFileSync(new URL('./fixtures/five-buses.json', import.meta.url), 'utf8')) as {
  frameId: string;
  entries: Array<{ queue: string; type: string; skipped: boolean; error: string | null; data: unknown }>;
};
const frame: FrameLike = {
  id: recorded.frameId,
  localStampNs: '1795977431749430149',
  entries: recorded.entries.map((entry) => ({ queueId: entry.queue, queueType: entry.type, skipped: entry.skipped, error: entry.error, data: entry.data })),
};
const facts = readFacts(frame);
const busAt = (port: string) => facts.servoDevices[0]!.buses.find((bus) => bus.port === port)!;

/** A frame with the entries given, and nothing else. */
function frameWith(entries: FrameLike['entries']): FrameLike {
  return { id: 1n, entries };
}

describe('a station\'s facts from one real frame', () => {
  it('finds the servo device and its five buses, each known by its adapter and port', () => {
    expect(facts.frameId).toBe(recorded.frameId);
    expect(facts.timeMs).toBe(1795977431749);
    expect(facts.servoDevices).toHaveLength(1);
    expect(facts.servoDevices[0]!.id).toBe('<device>');
    expect(facts.servoDevices[0]!.buses.map((bus) => bus.key)).toEqual([
      'ADAPTER-A|/dev/ttyACM4',
      'ADAPTER-B|/dev/ttyACM2',
      'ADAPTER-C|/dev/ttyACM0',
      'ADAPTER-D|/dev/ttyACM3',
      'ADAPTER-E|/dev/ttyACM1',
    ]);
  });

  it('keeps a bus\'s motors by id, and how many there are, whichever order the station found them in', () => {
    const first = busAt('/dev/ttyACM4');
    expect(first.listed).toEqual([4, 8, 5, 3, 7, 2, 1, 6]);
    expect(first.motors.map((motor) => motor.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(first).toMatchObject({ adapter: 'ADAPTER-A', vid: 6790, pid: 21971, baud: 1000000, product: 'USB Single Serial' });
    expect(facts.servoDevices[0]!.buses.map((bus) => bus.motors.length)).toEqual([8, 8, 6, 6, 5]);
  });

  it('reads each bus\'s voltage, which is what tells a leader from a follower', () => {
    expect(Object.fromEntries(facts.servoDevices[0]!.buses.map((bus) => [bus.port, bus.voltageDecivolts]))).toEqual({
      '/dev/ttyACM4': 122,
      '/dev/ttyACM2': 51,
      '/dev/ttyACM0': 122,
      '/dev/ttyACM3': 52,
      '/dev/ttyACM1': 123,
    });
  });

  it('sees that no servo on the station has been given a range', () => {
    const motors = facts.servoDevices[0]!.buses.flatMap((bus) => bus.motors);
    expect(motors).toHaveLength(33);
    expect(motors.every((motor) => !motor.range.calibrated)).toBe(true);
    expect(motors.every((motor) => motor.live !== null && motor.error === null)).toBe(true);
  });

  it('says how old each servo\'s reading was when the bus reported it', () => {
    for (const bus of facts.servoDevices[0]!.buses) {
      for (const motor of bus.motors) {
        expect(motor.ageMs).not.toBeNull();
        expect(motor.ageMs).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(motor.ageMs)).toBe(true);
      }
    }
  });

  it('says what became of every queue, and why the raw serial traffic is not read', () => {
    expect(facts.queues.map((queue) => [queue.type, queue.state])).toEqual([
      ['QDT_SYSTEM', 'read'],
      ['QDT_MOTOR_MIRRORING_RX', 'read'],
      ['QDT_ST3215_SERIAL_RX', 'undecodable'],
      ['QDT_ST3215_INFERENCE', 'read'],
    ]);
    expect(facts.queues[2]!.error).toContain('no decoder');
    // Nothing drives anything yet: the station's mirroring is empty.
    expect(facts.mirroring).toEqual([]);
    expect(facts.cameras).toEqual([]);
    expect(facts.jointQueues).toEqual([]);
  });
});

describe('facts from a frame put together', () => {
  it('lists a camera by its queue, and leaves its frames alone', () => {
    const camera = frameWith([{ queueId: '/dev/usbvideo/e416', queueType: 'QDT_USB_VIDEO_FRAMES', skipped: true, data: null }]);
    expect(readFacts(camera).cameras).toEqual([{ id: '/dev/usbvideo/e416', device: 'dev', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }]);
    // The index's pointer to the newest frame: it moves with every frame the camera records.
    const recording = frameWith([{ queueId: '/dev/usbvideo/e416', queueType: 'QDT_USB_VIDEO_FRAMES', skipped: true, ptr: Uint8Array.of(0x1b, 0x03) }]);
    expect(readFacts(recording).cameras[0]!.pointer).toBe('1b03');
    expect(readFacts(camera).queues[0]!.state).toBe('skipped');
  });

  it('reads the mirroring the station is configured for, and names each bus as the station does', () => {
    const configured = frameWith([
      {
        queueId: '/dev/inference/mirroring',
        queueType: 'QDT_MOTOR_MIRRORING_RX',
        data: { state: { modes: [{ bus: { uniqueId: '/dev/ttyACM3', type: 2 }, mode: 1 }, { bus: { uniqueId: '/dev/ttyACM0', type: 2 }, mode: 2 }], mirroring: [] } },
      },
    ]);
    expect(readFacts(configured).mirroring).toEqual([
      { uniqueId: '/dev/ttyACM3', mode: 'leader', busType: 2 },
      { uniqueId: '/dev/ttyACM0', mode: 'follower', busType: 2 },
    ]);
  });

  it('counts the servos of an arm that is described joint by joint', () => {
    // The shape the sample station speaks: a queue named inference/normvla, with the joints in its payload.
    const described = frameWith([{ queueId: '/dev/inference/normvla', queueType: 'QDT_NORMVLA_RX', data: { joints: [{}, {}, {}, {}, {}, {}] } }]);
    expect(readFacts(described).jointQueues).toEqual([{ id: '/dev/inference/normvla', servos: 6 }]);
    expect(readFacts(described).servoDevices).toEqual([]);
  });

  it('names the device a queue belongs to', () => {
    expect(deviceOf('/395b6cd1/st3215/inference')).toBe('395b6cd1');
    expect(deviceOf('st3215')).toBe('');
  });

  it('reads a count of nanoseconds however it is kept', () => {
    expect(nanosOf(12n)).toBe(12n);
    expect(nanosOf(12.7)).toBe(12n);
    expect(nanosOf('-40')).toBe(-40n);
    expect(nanosOf({ toBigInt: () => 7n })).toBe(7n);
    expect(nanosOf('soon')).toBeNull();
    expect(nanosOf(null)).toBeNull();
  });
});

describe('what of the facts takes work to change', () => {
  it('is the same from one frame to the next while the buses are the same', () => {
    expect(structureOf(readFacts(frame))).toBe(structureOf(facts));
  });

  it('changes with a bus, a motor, the voltage a role is read from, the mirroring or a camera', () => {
    const base = structureOf(facts);
    const withoutALamp: StationFacts = { ...facts, servoDevices: [{ id: '<device>', buses: facts.servoDevices[0]!.buses.slice(0, 4) }] };
    expect(structureOf(withoutALamp)).not.toBe(base);
    const lamp = facts.servoDevices[0]!.buses[4]!;
    const lampMissingAMotor: StationFacts = {
      ...facts,
      servoDevices: [{ id: '<device>', buses: [...facts.servoDevices[0]!.buses.slice(0, 4), { ...lamp, listed: [3, 4, 1, 2], motors: lamp.motors.slice(0, 4) }] }],
    };
    expect(structureOf(lampMissingAMotor)).not.toBe(base);
    const leaderOnTwelveVolts: StationFacts = {
      ...facts,
      servoDevices: [{ id: '<device>', buses: facts.servoDevices[0]!.buses.map((bus) => (bus.port === '/dev/ttyACM3' ? { ...bus, voltageDecivolts: 120 } : bus)) }],
    };
    expect(structureOf(leaderOnTwelveVolts)).not.toBe(base);
    expect(structureOf({ ...facts, mirroring: [{ uniqueId: 'x', mode: 'leader', busType: null }] })).not.toBe(base);
    expect(structureOf({ ...facts, cameras: [{ id: '/d/usbvideo/e416', device: 'd', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }] })).not.toBe(base);
  });

  it('does not change with a reading: a servo\'s place is not its bus\'s make-up', () => {
    const moved: StationFacts = {
      ...facts,
      servoDevices: [
        {
          id: '<device>',
          buses: facts.servoDevices[0]!.buses.map((bus, index) => (index === 0 ? { ...bus, motors: bus.motors.map((motor) => ({ ...motor, live: motor.live && { ...motor.live, position: 1 } })) } : bus)),
        },
      ],
    };
    expect(structureOf(moved)).toBe(structureOf(facts));
  });
});

describe('what a camera records', () => {
  it('is told by the queue it records to: heat, light as the usbvideo driver writes them, or a stream no component shows', () => {
    expect(streamOf({ type: 'QDT_HIKMICRO_THERMAL' })).toBe('thermal');
    expect(streamOf({ type: 'QDT_USB_VIDEO_FRAMES' })).toBe('video');
    // A video stream as the FFmpeg driver once wrote it: no station writes it any more, and the console has no component that shows it.
    expect(streamOf({ type: 'QDT_FFMPEG_VIDEO_STREAM_RX' })).toBeNull();
    expect(streamOf({ type: 'QDT_SOMETHING_ELSE' })).toBeNull();
  });

  it('counts a queue of any stream type a camera, so that it is on the bench whatever shows it', () => {
    const read = readFacts(frameWith([{ queueId: '/d/ffmpeg-video/9', queueType: 'QDT_FFMPEG_VIDEO_STREAM_RX', ptr: Uint8Array.of(1, 0, 0, 0, 0, 0, 0, 0) }]));
    expect(read.cameras).toEqual([{ id: '/d/ffmpeg-video/9', device: 'd', type: 'QDT_FFMPEG_VIDEO_STREAM_RX', pointer: '0100000000000000' }]);
    expect(streamOf(read.cameras[0]!)).toBeNull();
  });
});

describe('how a station\'s queues are named and said', () => {
  const DEVICE = '/0123456789abcdef';

  it('names a queue by its address without the device the station puts first', () => {
    const name = queueNames([`${DEVICE}/system/rx`, `${DEVICE}/usbvideo/EA0000001`, 'st3215/inference']);
    expect(name(`${DEVICE}/system/rx`)).toBe('system/rx');
    expect(name(`${DEVICE}/usbvideo/EA0000001`)).toBe('usbvideo/EA0000001');
    // An address with no device before it is the name already, and one that is a device and no more stays whole.
    expect(name('st3215/inference')).toBe('st3215/inference');
    expect(name('/alone')).toBe('/alone');
  });

  it('names by the whole address the queues of two devices that would be named alike, and no other', () => {
    const name = queueNames(['/a/system/rx', '/b/system/rx', '/a/st3215/inference', '/a/system/rx']);
    expect(name('/a/system/rx')).toBe('/a/system/rx');
    expect(name('/b/system/rx')).toBe('/b/system/rx');
    expect(name('/a/st3215/inference')).toBe('st3215/inference');
  });

  it('says one queue or several, each with its type', () => {
    const among = [`${DEVICE}/desk-fan/rx`, `${DEVICE}/desk-fan/tx`, `${DEVICE}/st3215/rx`];
    const fan = { id: `${DEVICE}/desk-fan/rx`, type: 'type 99' };
    const back = { id: `${DEVICE}/desk-fan/tx`, type: 'type 98' };
    const serial = { id: `${DEVICE}/st3215/rx`, type: 'QDT_ST3215_SERIAL_RX' };
    expect(queuesSaid([fan], among)).toBe('queue desk-fan/rx (type 99)');
    expect(queuesSaid([fan, back], among)).toBe('queues desk-fan/rx (type 99) and desk-fan/tx (type 98)');
    expect(queuesSaid([fan, back, serial], among)).toBe('queues desk-fan/rx (type 99), desk-fan/tx (type 98) and st3215/rx (QDT_ST3215_SERIAL_RX)');
  });

  it('says which queues the console cannot decode, not how many', () => {
    // Catches the notice that only counted them: "1 queue is of a kind this console cannot decode" named nothing to look for.
    const among = [`${DEVICE}/desk-fan/rx`, `${DEVICE}/desk-fan/tx`];
    const fan = { id: `${DEVICE}/desk-fan/rx`, type: 'type 99' };
    const back = { id: `${DEVICE}/desk-fan/tx`, type: 'type 98' };
    expect(undecodableSaid([fan], among)).toBe('queue desk-fan/rx (type 99) is of a kind this console cannot decode: what it carries is not shown');
    expect(undecodableSaid([fan, back], among)).toBe('queues desk-fan/rx (type 99) and desk-fan/tx (type 98) are of a kind this console cannot decode: what they carry is not shown');
  });
});

describe('a station\'s Wi-Fi lamps', () => {
  const QUEUE = '/7f3a/wifi-lamp/192.0.2.10/rx';
  const light = { ok: true, mode: 'solid', color: '#FFAA00', bri: 40, modes: ['off', 'solid', 'breathe'] };
  /** An entry of a lamp's queue as the client decodes it: a message, with its enum a number and its command's id bytes. */
  const decoded = (entry: Record<string, unknown>): unknown => wifi_lamp.RxEnvelope.decode(wifi_lamp.RxEnvelope.encode(wifi_lamp.RxEnvelope.fromObject(entry)).finish());
  const lampOf = (data: unknown, queueId = QUEUE) => readFacts(frameWith([{ queueId, queueType: 'QDT_WIFI_LAMP_RX', data }])).lamps;

  it('reads a lamp from the newest entry of its queue: its address, that it is reached, and its light', () => {
    const [lamp] = lampOf(decoded({ signalType: 'WIFI_LAMP_STATE', address: '192.0.2.10', online: true, state: { light } }));
    expect(lamp).toEqual({
      id: QUEUE,
      device: '7f3a',
      address: '192.0.2.10',
      online: true,
      signal: 'state',
      command: null,
      error: null,
      // A colour is told in lower case, however the lamp wrote it: what is asked is compared with it.
      light: { ok: true, mode: 'solid', color: '#ffaa00', brightness: 40, modes: ['off', 'solid', 'breathe'] },
    });
  });

  it('says which command an entry is about, and what became of it', () => {
    const command = { commandId: Uint8Array.from([0, 1, 0xab, 0xff]), target: '192.0.2.10' };
    const [took] = lampOf(decoded({ signalType: 'WIFI_LAMP_COMMAND_SUCCESS', address: '192.0.2.10', online: true, state: { light }, command }));
    expect(took).toMatchObject({ signal: 'success', command: '0001abff', error: null });
    const [failed] = lampOf(decoded({ signalType: 'WIFI_LAMP_COMMAND_FAILED', address: '192.0.2.10', online: false, state: { light }, command, error: 'timed out' }));
    expect(failed).toMatchObject({ signal: 'failed', command: '0001abff', error: 'timed out', online: false });
  });

  it('reads the same entry kept as plain JSON, its enum by name and its bytes in base64', () => {
    // A frame kept in a fixture, or sent across the bridge, is JSON: the facts are the same of it.
    const [lamp] = lampOf({ signalType: 'WIFI_LAMP_COMMAND_REJECTED', address: '192.0.2.10', online: true, state: { light }, command: { commandId: 'AAGr/w==' }, error: 'invalid light mode' });
    expect(lamp).toMatchObject({ signal: 'rejected', command: '0001abff', error: 'invalid light mode' });
  });

  it('has a lamp the station never reached without a light, by the address its queue is named for', () => {
    // An entry before the first good reading carries no state, and may carry no address.
    const [lamp] = lampOf(decoded({ signalType: 'WIFI_LAMP_UNREACHABLE', online: false, error: 'connection refused' }));
    expect(lamp).toMatchObject({ address: '192.0.2.10', online: false, signal: 'unreachable', light: null, error: 'connection refused' });
    expect(lampAddressOf('wifi-lamp/lamp.local:8080/rx')).toBe('lamp.local:8080');
    expect(lampAddressOf('/7f3a/wifi-lamp/tx')).toBeNull();
  });

  it('lists the lamps by address, and none for a station that has none', () => {
    const both = readFacts(
      frameWith([
        { queueId: '/7f3a/wifi-lamp/192.0.2.11/rx', queueType: 'QDT_WIFI_LAMP_RX', data: decoded({ signalType: 'WIFI_LAMP_STATE', address: '192.0.2.11', online: true, state: { light } }) },
        { queueId: QUEUE, queueType: 'QDT_WIFI_LAMP_RX', data: decoded({ signalType: 'WIFI_LAMP_STATE', address: '192.0.2.10', online: true, state: { light } }) },
        // What the station recorded of the commands it took is another queue, and no lamp.
        { queueId: '/7f3a/wifi-lamp/tx', queueType: 'QDT_WIFI_LAMP_TX', data: { target: '192.0.2.10' } },
      ]),
    );
    expect(both.lamps.map((lamp) => lamp.address)).toEqual(['192.0.2.10', '192.0.2.11']);
    expect(facts.lamps).toEqual([]);
  });
});

describe('a station\'s DOGZILLA robots', () => {
  const QUEUE = '/7f3a/yahboom-dogzilla-lite/inference';
  const device = (portName: string, serialNumber: string, model: yahboom_dogzilla_lite.YahboomDogzillaLiteModel, batteryLevel: number) => ({
    device: { portName, serialNumber, firmwareVersion: 'L3.1.9', model },
    status: {
      batteryLevel,
      servoPositions: Array.from({ length: 15 }, (_, i) => 100 + i),
      servoAngles: Array.from({ length: 15 }, (_, i) => i - 5),
      orientation: { roll: 1.2, pitch: -2.3, yaw: 45 },
    },
    monotonicStampNs: '1000000000',
    systemStampNs: '1700000000000000000',
    isConnected: true,
  });

  it('keys devices by port_name and stays stable when the driver reorders devices', () => {
    const a = device('/dev/ttyAMA0', 'pi-a', yahboom_dogzilla_lite.YahboomDogzillaLiteModel.YAHBOOM_DOGZILLA_LITE, 80);
    const b = device('/dev/ttyUSB1', 'pi-b', yahboom_dogzilla_lite.YahboomDogzillaLiteModel.YAHBOOM_DOGZILLA_LITE_MINI, 60);
    const first = readFacts({ id: 1n, monotonicStampNs: 1_050_000_000n, entries: [{ queueId: QUEUE, queueType: 'QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE', skipped: false, error: null, data: { devices: [b, a] } }] });
    const second = readFacts({ id: 2n, monotonicStampNs: 1_050_000_000n, entries: [{ queueId: QUEUE, queueType: 'QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE', skipped: false, error: null, data: { devices: [a, b] } }] });
    expect(first.dogzillas.map((d) => [d.port, d.model, d.battery])).toEqual([
      ['/dev/ttyAMA0', 'dogzilla-lite', 80],
      ['/dev/ttyUSB1', 'dogzilla-mini', 60],
    ]);
    expect(first.dogzillas[0]!.ageMs).toBeCloseTo(50, 3);
    expect(second.dogzillas).toEqual(first.dogzillas);
    expect(structureOf(first)).toBe(structureOf(second));
    expect(structureOf(first)).toContain('/dev/ttyAMA0');
  });
});
