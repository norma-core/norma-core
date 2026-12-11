import { describe, expect, it } from 'vitest';
import { BULK_QUEUE_TYPES } from './frame.js';
import { decodeQueueData } from './decoders.js';
import { drivers, normvla, st3215, sysinfo, usbvideo, wifi_lamp, yahboom_dogzilla_lite } from './proto/proto.js';
import { extractSignals } from './signals.js';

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

  it("reads the Wi-Fi lamp's state and the commands sent to it, and the numbers in them become signals", () => {
    // Catches a client without these decoders: a station with the lamp then had a queue in every frame that the console
    // called "of a kind this console cannot decode", and nothing of the lamp was shown.
    const rx = Uint8Array.from(
      wifi_lamp.RxEnvelope.encode(
        wifi_lamp.RxEnvelope.fromObject({
          signalType: wifi_lamp.WifiLampSignalType.WIFI_LAMP_STATE,
          address: '192.0.2.10',
          online: true,
          state: { torque: true, joints: [{ name: 'yaw', id: 1, ok: true, deg: 12.5, temp: 31 }], light: { ok: true, bri: 128 }, chipTemp: 41.5 },
        }),
      ).finish(),
    );
    const read = decodeQueueData('/7f3a/wifi-lamp/192.0.2.10/rx', drivers.QueueDataType.QDT_WIFI_LAMP_RX, rx);
    expect(read).toMatchObject({ address: '192.0.2.10', online: true, state: { torque: true, joints: [{ name: 'yaw', deg: 12.5 }], light: { bri: 128 } } });
    const signals = new Map(extractSignals(read).map((signal) => [signal.path, signal.value]));
    expect(signals.get('state.joints[0].deg')).toBe(12.5);
    expect(signals.get('state.chipTemp')).toBe(41.5);

    const tx = Uint8Array.from(wifi_lamp.TxEnvelope.encode(wifi_lamp.TxEnvelope.fromObject({ target: '192.0.2.10' })).finish());
    expect(decodeQueueData('/7f3a/wifi-lamp/tx', drivers.QueueDataType.QDT_WIFI_LAMP_TX, tx)).toMatchObject({ target: '192.0.2.10' });
  });

  it("reads usbvideo/rx control and command-result entries", () => {
    const rx = Uint8Array.from(
      usbvideo.RxEnvelope.encode(
        usbvideo.RxEnvelope.fromObject({
          type: usbvideo.RxEnvelopeType.ET_COMMAND_SUCCESS,
          queueId: '/7f3a/usbvideo/0123456789abcdef0123456789abcdef',
          camera: { uniqueId: 'cam-1', product: 'WebCam' },
          command: { commandId: Uint8Array.of(0xab, 0xcd), targetCameraUniqueId: 'cam-1' },
        }),
      ).finish(),
    );
    expect(decodeQueueData('/7f3a/usbvideo/rx', drivers.QueueDataType.QDT_USB_VIDEO_RX, rx)).toMatchObject({
      type: usbvideo.RxEnvelopeType.ET_COMMAND_SUCCESS,
      queueId: '/7f3a/usbvideo/0123456789abcdef0123456789abcdef',
      camera: { uniqueId: 'cam-1', product: 'WebCam' },
    });
  });

  it("reads a servo bus's raw receive traffic when it is asked for, and leaves it alone otherwise", () => {
    // Catches a client that reports the traffic as unreadable on every frame of every station with a servo bus.
    const payload = Uint8Array.from(st3215.RxEnvelope.encode(st3215.RxEnvelope.fromObject({ data: Uint8Array.of(0xff, 0x01, 0x02) })).finish());
    expect(decodeQueueData('/7f3a/st3215/rx', drivers.QueueDataType.QDT_ST3215_SERIAL_RX, payload)).toMatchObject({ data: Uint8Array.of(0xff, 0x01, 0x02) });
    expect(BULK_QUEUE_TYPES.has(drivers.QueueDataType.QDT_ST3215_SERIAL_RX)).toBe(true);
    // The arms' inference, which the signals and the poses are read from, is never left alone.
    expect(BULK_QUEUE_TYPES.has(drivers.QueueDataType.QDT_ST3215_INFERENCE)).toBe(false);
  });

  it("reads the DOGZILLA's rx and tx entries when asked for, and leaves both unread during frame polling", () => {
    const rx = Uint8Array.from(
      yahboom_dogzilla_lite.RxEnvelope.encode(
        yahboom_dogzilla_lite.RxEnvelope.fromObject({
          signalType: yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_SUCCESS,
          device: { portName: '/dev/ttyAMA0', serialNumber: 'pi-01' },
          command: { commandId: Uint8Array.of(1, 2, 3, 4), targetDeviceSerial: 'pi-01' },
        }),
      ).finish(),
    );
    expect(decodeQueueData('/7f3a/yahboom-dogzilla-lite/rx', drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_RX, rx)).toMatchObject({
      signalType: yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_SUCCESS,
      device: { portName: '/dev/ttyAMA0', serialNumber: 'pi-01' },
    });
    const tx = Uint8Array.from(
      yahboom_dogzilla_lite.TxEnvelope.encode(
        yahboom_dogzilla_lite.TxEnvelope.fromObject({
          commandId: Uint8Array.of(1, 2, 3, 4),
          targetDeviceSerial: 'pi-01',
          command: { action: { action: yahboom_dogzilla_lite.ActionType.ACTION_STAND_UP } },
        }),
      ).finish(),
    );
    expect(decodeQueueData('/7f3a/yahboom-dogzilla-lite/tx', drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_TX, tx)).toMatchObject({
      targetDeviceSerial: 'pi-01',
      command: { action: { action: yahboom_dogzilla_lite.ActionType.ACTION_STAND_UP } },
    });
    expect(BULK_QUEUE_TYPES.has(drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_RX)).toBe(true);
    expect(BULK_QUEUE_TYPES.has(drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_TX)).toBe(true);
    expect(BULK_QUEUE_TYPES.has(drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE)).toBe(false);
  });
});
