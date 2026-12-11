import { describe, expect, it } from 'vitest';
import { captureCommandPack, captureFormatOf, captureFormatSaid, readCaptureCommand, readCaptureEntry, sameCaptureFormat, type CaptureFormat } from './capture.js';
import { commands, drivers, frame, usbvideo } from './proto/proto.js';

const MJPG = 0x4d4a5047;
const format = (more: Partial<CaptureFormat> = {}): CaptureFormat => ({ fourcc: MJPG, index: 1, width: 1280, height: 720, framesPerSecond: 30, guid: Uint8Array.of(1, 2, 3), frameIndex: 4, ...more });

describe('a capture format', () => {
  it('is another format to the station when any field it matches on differs, and the same within its rate tolerance', () => {
    expect(sameCaptureFormat(format(), format({ framesPerSecond: 30.04 }))).toBe(true);
    for (const other of [{ fourcc: 0x59555956 }, { index: 2 }, { width: 640 }, { height: 480 }, { framesPerSecond: 29.9 }, { guid: Uint8Array.of(1, 2, 4) }, { frameIndex: 5 }]) {
      expect(sameCaptureFormat(format(), format(other)), JSON.stringify(other)).toBe(false);
    }
    expect(captureFormatSaid(format({ framesPerSecond: 29.97002983093262 }))).toBe('MJPG 1280x720 29.97 fps');
  });
});

describe('a format command', () => {
  const sent = (pack: Uint8Array) => {
    const command = commands.StationCommandsPack.decode(pack).commands[0]!;
    return { command, body: usbvideo.Command.decode(command.body!) };
  };

  it('goes as the usbvideo driver takes one, a manual format with every field it was offered with and optional frameSkip/resizeTarget', () => {
    const { command, body } = sent(captureCommandPack('cam-1', { mode: 'manual', format: format(), frameSkip: 2, resizeTarget: 480 }, Uint8Array.of(9, 8)));
    expect(command.type).toBe(drivers.StationCommandType.STC_USB_VIDEO_COMMAND);
    expect([...command.commandId!]).toEqual([9, 8]);
    expect(body.targetCameraUniqueId).toBe('cam-1');
    expect(body.setFormat!.mode).toBe(usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL);
    expect(body.setFormat!.frameSkip).toBe(2);
    expect(body.setFormat!.resizeTarget).toBe(480);
    expect(sameCaptureFormat(captureFormatOf(body.setFormat!.format!), format())).toBe(true);
  });

  it('carries no format for the station\'s own choice or for none', () => {
    expect(sent(captureCommandPack('cam-1', { mode: 'automatic' }, Uint8Array.of(1))).body.setFormat).toMatchObject({ mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_AUTO, format: null });
    expect(sent(captureCommandPack('cam-1', { mode: 'none' }, Uint8Array.of(1))).body.setFormat).toMatchObject({ mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE, format: null });
  });

  it('is read back from the driver\'s copy with its id, its camera and its run', () => {
    const copy = usbvideo.TxEnvelope.encode(usbvideo.TxEnvelope.fromObject({
      appStartId: 77,
      commandId: Uint8Array.of(0xab, 0x01),
      targetCameraUniqueId: 'cam-1',
      command: { targetCameraUniqueId: 'cam-1', setFormat: { mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE } },
    })).finish();
    expect(readCaptureCommand(copy)).toEqual({ commandId: 'ab01', camera: 'cam-1', mode: 'none', format: null, frameSkip: null, resizeTarget: null, appStartId: 77n });

    const manualCopy = usbvideo.TxEnvelope.encode(usbvideo.TxEnvelope.fromObject({
      appStartId: 77,
      commandId: Uint8Array.of(0xab, 0x02),
      targetCameraUniqueId: 'cam-1',
      command: { targetCameraUniqueId: 'cam-1', setFormat: { mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL, format: format(), frameSkip: 1, resizeTarget: 224 } },
    })).finish();
    expect(readCaptureCommand(manualCopy)).toMatchObject({ commandId: 'ab02', camera: 'cam-1', mode: 'manual', frameSkip: 1, resizeTarget: 224, appStartId: 77n });
  });
});

describe('an entry of a camera\'s queue', () => {
  it('is read without its pictures: a frame by its size and the session it names', () => {
    const data = usbvideo.RxEnvelope.encode(usbvideo.RxEnvelope.fromObject({
      type: usbvideo.RxEnvelopeType.ET_FRAMES,
      camera: { uniqueId: 'cam-1', product: 'Sample camera' },
      sessionPtr: Uint8Array.of(0x05, 0x01),
      frames: { format: { width: 640, height: 480, kind: frame.FrameFormatKind.FF_VP8 }, framesData: [new Uint8Array(4096)], stamps: [{ appStartId: 77 }] },
    })).finish();
    expect(readCaptureEntry(data)).toEqual({
      kind: 'frames',
      uniqueId: 'cam-1',
      product: 'Sample camera',
      queueId: null,
      formats: [],
      frame: { width: 640, height: 480 },
      sessionId: 261n,
      appStartId: 77n,
      command: null,
      error: '',
    });
  });

  it('says what a capture started in, and a camera gone with what it offered', () => {
    const offered = [format(), format({ width: 640, height: 480 })];
    const entry = (type: usbvideo.RxEnvelopeType, formats: CaptureFormat[]): Uint8Array => usbvideo.RxEnvelope.encode(usbvideo.RxEnvelope.fromObject({ type, camera: { uniqueId: 'cam-1' }, formats, stamp: { appStartId: 3 } })).finish();
    expect(readCaptureEntry(entry(usbvideo.RxEnvelopeType.ET_DEVICE_RECORDING_START, [offered[1]!]))).toMatchObject({ kind: 'started', formats: [offered[1]], appStartId: 3n });
    expect(readCaptureEntry(entry(usbvideo.RxEnvelopeType.ET_DEVICE_DISCONNECTED, offered))).toMatchObject({ kind: 'disconnected', formats: offered });
  });

  it('reads usbvideo/rx disabled and command-result entries with queueId and command details', () => {
    const offered = [format()];
    const disabled = usbvideo.RxEnvelope.encode(usbvideo.RxEnvelope.fromObject({
      type: usbvideo.RxEnvelopeType.ET_DEVICE_DISABLED,
      queueId: '/7f3a/usbvideo/0123456789abcdef0123456789abcdef',
      camera: { uniqueId: 'cam-1', product: 'WebCam' },
      formats: offered,
      stamp: { appStartId: 9 },
    })).finish();
    expect(readCaptureEntry(disabled)).toMatchObject({
      kind: 'disabled',
      queueId: '/7f3a/usbvideo/0123456789abcdef0123456789abcdef',
      uniqueId: 'cam-1',
      product: 'WebCam',
      formats: offered,
      appStartId: 9n,
      command: null,
    });

    const rejected = usbvideo.RxEnvelope.encode(usbvideo.RxEnvelope.fromObject({
      type: usbvideo.RxEnvelopeType.ET_COMMAND_REJECTED,
      queueId: '/7f3a/usbvideo/0123456789abcdef0123456789abcdef',
      camera: { uniqueId: 'cam-1' },
      error: 'requested format is not available for this camera',
      command: {
        appStartId: 9,
        commandId: Uint8Array.of(0xde, 0xad),
        targetCameraUniqueId: 'cam-1',
        command: { targetCameraUniqueId: 'cam-1', setFormat: { mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL, format: format() } },
      },
      stamp: { appStartId: 9 },
    })).finish();
    expect(readCaptureEntry(rejected)).toMatchObject({
      kind: 'command_rejected',
      error: 'requested format is not available for this camera',
      command: { commandId: 'dead', camera: 'cam-1', mode: 'manual', appStartId: 9n },
    });
  });
});
