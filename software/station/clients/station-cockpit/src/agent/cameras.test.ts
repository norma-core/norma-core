import { beforeEach, describe, expect, it } from 'vitest';
import { commands, frame, usbvideo, type CaptureFormat } from '@normacore/station-client';
import type { CaptureTiming } from '../bench/capture.ts';
import { NO_FACTS, type CameraFacts, type QueueFacts, type StationFacts } from '../bench/facts.ts';
import { fieldOf } from '../bench/field.ts';
import { ChangeLog } from '../console/changes.ts';
import { cameraCall, forgetCameras } from './cameras.ts';
import { Holding } from './held.ts';
import type { BenchWorld, ServoWorld, SiteWorld, StationForAgent, World } from './methods.ts';

const MJPG = 0x4d4a5047;
const YUYV = 0x59555956;
const format = (more: Partial<CaptureFormat> = {}): CaptureFormat => ({ fourcc: MJPG, index: 1, width: 1280, height: 720, framesPerSecond: 30, guid: Uint8Array.of(7, 7), frameIndex: 3, ...more });
const HD = format();
const VGA = format({ width: 640, height: 480, frameIndex: 1 });
const RAW = format({ fourcc: YUYV, index: 2, width: 640, height: 480, frameIndex: 1 });

const QUEUE = '/7f3a/usbvideo/0123456789abcdef0123456789abcdef';
const RX = '/7f3a/usbvideo/rx';
const UNIQUE = '0c45:6366:SN0001';
const RUN = 77;
const TYPE = usbvideo.RxEnvelopeType;
const QUICK: CaptureTiming = { pollMs: 1, replyMs: 40 };

/** How the station under test handles commands on `usbvideo/rx`. */
type Driver = 'obeys' | 'rejects' | 'fails' | 'silent' | 'no-rx';

interface StationOptions {
  driver?: Driver;
  startsIn?: CaptureFormat | null;
  initiallyDisabled?: boolean;
  onTail?: (queue: string, most: number) => void;
}

/**
 * A site's station with one USB camera, reporting device lifecycle and command
 * outcomes on `usbvideo/rx` as the `usbvideo` driver does.
 */
function stationOf(offered: CaptureFormat[], allowed: boolean, options: StationOptions = {}) {
  const { driver = 'obeys', startsIn = null, initiallyDisabled = false, onTail } = options;
  let motionAllowed = allowed;
  const camera: CameraFacts = { id: QUEUE, device: '7f3a', type: 'QDT_USB_VIDEO_FRAMES', pointer: null };
  const rxQueueFact: QueueFacts = { id: RX, type: 'QDT_USB_VIDEO_RX', state: 'read', error: null };
  const facts: StationFacts = {
    ...NO_FACTS,
    run: String(RUN),
    cameras: initiallyDisabled ? [] : [camera],
    queues: driver === 'no-rx' ? [] : [rxQueueFact],
  };
  const queues = new Map<string, Uint8Array[]>([[QUEUE, []]]);
  if (driver !== 'no-rx') {
    queues.set(RX, []);
  }
  const writeVideo = (type: usbvideo.RxEnvelopeType, more: Record<string, unknown> = {}): void => {
    queues.get(QUEUE)!.push(usbvideo.RxEnvelope.encode(usbvideo.RxEnvelope.fromObject({ type, camera: { uniqueId: UNIQUE, product: 'Sample camera' }, stamp: { appStartId: RUN }, ...more })).finish());
  };
  const writeRx = (type: usbvideo.RxEnvelopeType, more: Record<string, unknown> = {}): void => {
    const list = queues.get(RX);
    if (!list) {
      return;
    }
    list.push(
      usbvideo.RxEnvelope.encode(
        usbvideo.RxEnvelope.fromObject({ type, queueId: QUEUE, camera: { uniqueId: UNIQUE, product: 'Sample camera' }, stamp: { appStartId: RUN }, ...more }),
      ).finish(),
    );
  };
  const capture = (with_: CaptureFormat): void => {
    writeVideo(TYPE.ET_DEVICE_CONNECTED, { formats: offered });
    writeVideo(TYPE.ET_DEVICE_RECORDING_START, { formats: [with_] });
    writeRx(TYPE.ET_DEVICE_RECORDING_START, { formats: [with_] });
    writeVideo(TYPE.ET_CAPTURE_SESSION, { formats: offered });
    const session = queues.get(QUEUE)!.length - 1;
    writeVideo(TYPE.ET_FRAMES, { sessionPtr: Uint8Array.of(session), frames: { format: { width: with_.width, height: with_.height, kind: frame.FrameFormatKind.FF_VP8 }, framesData: [new Uint8Array(2000)], stamps: [{ appStartId: RUN }] } });
  };

  writeRx(TYPE.ET_DEVICE_CONNECTED, { formats: offered });
  if (initiallyDisabled) {
    writeRx(TYPE.ET_DEVICE_DISABLED, { formats: offered });
  } else {
    capture(offered[0]!);
  }

  const notes: string[] = [];
  const sent: usbvideo.Command[] = [];
  let videoReads = 0;
  const station = {
    notes,
    sent,
    facts,
    videoReads: () => videoReads,
    resetVideoReads: () => {
      videoReads = 0;
    },
    setAllowed: (value: boolean) => {
      motionAllowed = value;
    },
    injectRx: (type: usbvideo.RxEnvelopeType, more: Record<string, unknown> = {}) => {
      queues.get(RX)?.push(usbvideo.RxEnvelope.encode(usbvideo.RxEnvelope.fromObject({ type, stamp: { appStartId: RUN }, ...more })).finish());
    },
    /** The camera pulled out: disconnected on both queues, and gone from the station's frames. */
    unplug: () => {
      writeVideo(TYPE.ET_DEVICE_DISCONNECTED, { formats: offered });
      writeRx(TYPE.ET_DEVICE_DISCONNECTED, { formats: offered });
      facts.cameras = [];
    },
    allowed: () => motionAllowed,
    station: () => 'connected' as const,
    frameAgeMs: () => 120,
    fresh: () => true,
    robots: () => [],
    enqueue: async (_queue: string, packets: readonly Uint8Array[]) => {
      const command = commands.StationCommandsPack.decode(packets[0]!).commands[0]!;
      const asked = usbvideo.Command.decode(command.body!);
      sent.push(asked);
      const txObj = { appStartId: RUN, commandId: command.commandId, targetCameraUniqueId: asked.targetCameraUniqueId, command: asked.toJSON() };
      if (driver === 'silent' || driver === 'no-rx') {
        return [];
      }
      if (driver === 'rejects') {
        writeRx(TYPE.ET_COMMAND_REJECTED, { error: 'requested format is not available for this camera', command: txObj });
        return [];
      }
      if (driver === 'fails') {
        writeRx(TYPE.ET_COMMAND_FAILED, { error: 'capture ended without producing any frames', command: txObj });
        return [];
      }
      const mode = asked.setFormat!.mode;
      if (facts.cameras.length > 0) {
        writeVideo(TYPE.ET_DEVICE_DISCONNECTED, { formats: offered });
        writeRx(TYPE.ET_DEVICE_RECORDING_END, { formats: [offered[0]!] });
      }
      if (mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE) {
        facts.cameras = [];
        writeRx(TYPE.ET_DEVICE_DISABLED, { formats: offered });
        writeRx(TYPE.ET_COMMAND_SUCCESS, { formats: [], command: txObj });
      } else {
        facts.cameras = [camera];
        const chosen = startsIn ?? (mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL ? (asked.setFormat!.format as CaptureFormat) : offered[0]!);
        capture(chosen);
        writeRx(TYPE.ET_COMMAND_SUCCESS, { formats: [chosen], command: txObj });
      }
      return [];
    },
    entriesAfter: async (queue: string, after: bigint | null) => {
      if (queue === QUEUE) {
        videoReads += 1;
      }
      const raw = queues.get(queue);
      if (!raw) {
        throw new Error(`queue not found: ${queue}`);
      }
      const all = raw.map((data, index) => ({ id: BigInt(index), data }));
      return after === null ? all.slice(-1) : all.filter((one) => one.id > after);
    },
    tail: async (queue: string, most: number) => {
      onTail?.(queue, most);
      if (queue === QUEUE) {
        videoReads += 1;
      }
      const raw = queues.get(queue);
      if (!raw) {
        throw new Error(`queue not found: ${queue}`);
      }
      return raw.map((data, index) => ({ id: BigInt(index), data })).slice(-most);
    },
    entry: async (queue: string, id: bigint) => ({ id, data: queues.get(queue)![Number(id)]! }),
    note: (text: string) => {
      notes.push(text);
    },
  };
  return { ...station, facts: () => facts, unplug: station.unplug } satisfies ServoWorld & Record<string, unknown>;
}

function siteOf(id: string, servos: ServoWorld): SiteWorld {
  return {
    id,
    label: `${id}.lan`,
    station: () => ({ cameras: servos.facts().cameras.map((camera) => ({ key: `camera:${camera.id}`, label: 'Camera 1' })) }) as unknown as StationForAgent,
    bench: () => ({ describe: () => ({ robots: [], cameras: [], links: [], notes: [], problems: [] }), drawn: () => ({ robots: [], streams: [] }) }) as unknown as BenchWorld,
    servos: () => servos,
    views: () => ({ views: () => [], cameras: () => [], setCamera: () => undefined, removeCamera: () => false, fieldOf: () => fieldOf(null), visibility: async () => ({ view: '', samples: 0, objects: [], overall: 0, min: 0, max: 0 }) }),
    signals: () => ({ find: () => [], lanes: () => [], room: 8, automatic: () => true, pin: () => false, unpin: () => undefined, leaveToConsole: () => false, extent: () => null, read: async (_ids, from, to) => ({ first: from, last: to, frames: [], series: new Map() }) }),
  };
}

function worldOf(sites: SiteWorld[], changes = new ChangeLog()): World {
  return {
    sites: () => sites,
    site: (id) => (id === undefined ? (sites[0] ?? null) : (sites.find((site) => site.id === id) ?? null)),
    addSite: () => ({ problem: 'not in this test' }),
    removeSite: () => null,
    window: () => ({ w: 100, h: 100 }),
    seek: () => undefined,
    live: () => undefined,
    settle: async () => ({ settled: true, waitedMs: 0, still: [] }),
    changes: () => changes,
    held: () => new Holding(changes),
    stamp: () => ({ nowMs: changes.now(), change: changes.latest, drawn: changes.latest }),
    restore: () => ({ problem: 'not in this test' }),
    library: () => ({ define: () => null, remove: () => false }),
    panels: () => [],
    layout: () => ({ tree: null, defaultTree: () => ({ component: { kind: 'bench' } }), set: () => undefined }),
  };
}

const result = (answer: Awaited<ReturnType<typeof cameraCall>>): Record<string, any> => {
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  return (answer as { result: Record<string, any> }).result;
};
const refusal = (answer: Awaited<ReturnType<typeof cameraCall>>): string => {
  expect(answer.ok, JSON.stringify(answer)).toBe(false);
  return (answer as { error: { message: string } }).error.message;
};

beforeEach(forgetCameras);

describe('cameras.list', () => {
  it('says what a camera captures now, the last command it was sent and the formats a call may ask of it', async () => {
    const world = worldOf([siteOf('bench-a', stationOf([HD, VGA], false))]);
    const said = result(await cameraCall('cameras.list', null, world));
    expect(said.words).toBe(
      [
        'site bench-a (bench-a.lan): motion off; station connected; readings 120 ms old; 1 camera',
        `  Camera 1 (unique id ${UNIQUE}): capturing with MJPG 1280x720 30 fps (frames 1280x720)`,
        "    last format command in the station's present run: none in the station's present run: it chooses the format itself",
        '    its formats: MJPG 1280x720 30 fps, MJPG 640x480 30 fps',
        'Nothing is wrong with the cameras on the console.',
      ].join('\n'),
    );
  });

  it('reports the exact active format from usbvideo/rx even when two formats share a size, and gives full fields', async () => {
    const world = worldOf([siteOf('bench-a', stationOf([VGA, RAW, HD], true))]);
    const said = result(await cameraCall('cameras.list', { camera: UNIQUE, detail: 'full' }, world));
    expect(said.words).toContain('capturing with MJPG 640x480 30 fps (frames 640x480)');
    expect(said.sites[0].cameras).toEqual([
      expect.objectContaining({
        camera: 'Camera 1',
        key: `camera:${QUEUE}`,
        uniqueId: UNIQUE,
        settable: true,
        recorded: true,
        state: 'capturing',
        disabled: false,
        activeFormat: 'MJPG 640x480 30 fps',
        frame: { width: 640, height: 480 },
        lastCommand: null,
        formatsOfFrameSize: ['MJPG 640x480 30 fps', 'YUYV 640x480 30 fps'],
      }),
    ]);
    expect(said.sites[0].cameras[0].formats.map((one: { name: string }) => one.name)).toEqual(['MJPG 640x480 30 fps', 'YUYV 640x480 30 fps', 'MJPG 1280x720 30 fps']);
  });

  it('discovers a camera that was disabled before this console connected via usbvideo/rx', async () => {
    const station = stationOf([HD, VGA], true, { initiallyDisabled: true });
    const world = worldOf([siteOf('bench-a', station)]);
    const said = result(await cameraCall('cameras.list', { detail: 'full' }, world));
    expect(said.sites[0].cameras).toEqual([
      expect.objectContaining({
        uniqueId: UNIQUE,
        queue: QUEUE,
        settable: true,
        recorded: false,
        state: 'stopped',
        disabled: true,
      }),
    ]);
    expect(said.words).toContain('disabled by a format command');
  });

  it('does not create phantom cameras from rejections or failures for unknown IDs', async () => {
    const station = stationOf([HD, VGA], true);
    station.injectRx(TYPE.ET_COMMAND_REJECTED, {
      camera: null,
      queueId: '',
      error: 'camera phantom-cam is not connected',
      command: { appStartId: RUN, commandId: Uint8Array.of(1, 2), targetCameraUniqueId: 'phantom-cam', command: { targetCameraUniqueId: 'phantom-cam', setFormat: { mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_AUTO } } },
    });
    station.injectRx(TYPE.ET_COMMAND_FAILED, {
      camera: null,
      queueId: '',
      error: 'superseded by a newer command',
      command: { appStartId: RUN, commandId: Uint8Array.of(3, 4), targetCameraUniqueId: 'phantom-cam-2', command: { targetCameraUniqueId: 'phantom-cam-2', setFormat: { mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE } } },
    });
    const world = worldOf([siteOf('bench-a', station)]);
    const said = result(await cameraCall('cameras.list', { detail: 'full' }, world));
    expect(said.sites[0].cameras.map((cam: { uniqueId: string }) => cam.uniqueId)).toEqual([UNIQUE]);
  });

  it('refuses a camera that is not there with those there are', async () => {
    const world = worldOf([siteOf('bench-a', stationOf([HD], false))]);
    expect(refusal(await cameraCall('cameras.list', { camera: 'Camera 9' }, world))).toContain('there is no station camera "Camera 9" on site bench-a; its station cameras are Camera 1');
  });
});

describe('cameras.format', () => {
  it('is refused where a person has not allowed motion, as a lamp\'s light is, and sends nothing', async () => {
    const station = stationOf([HD, VGA], false);
    const world = worldOf([siteOf('bench-a', station)]);
    expect(refusal(await cameraCall('cameras.format', { format: 'MJPG 640x480 30 fps' }, world, undefined, QUICK))).toBe(
      "a camera's format is a command to its station, made by a person's leave as a move is: motion is not allowed for site bench-a; a person must turn it on in the console's Motion panel",
    );
    expect(station.sent).toEqual([]);
  });

  it.each([false, true])('refuses a format the camera does not offer before anything is sent, motion allowed or not (%s)', async (allowed) => {
    const station = stationOf([HD, VGA], allowed);
    const world = worldOf([siteOf('bench-a', station)]);
    expect(refusal(await cameraCall('cameras.format', { format: 'MJPG 1920x1080 30 fps' }, world, undefined, QUICK))).toBe(
      'Camera 1 offers no format "MJPG 1920x1080 30 fps"; it offers MJPG 1280x720 30 fps, MJPG 640x480 30 fps, and takes "automatic" and "none"',
    );
    expect(refusal(await cameraCall('cameras.format', { width: 640, height: 480 }, world, undefined, QUICK))).toContain('cameras.format takes "camera", "format", "frameSkip", "resizeTarget"; not "width", "height"');
    expect(station.sent).toEqual([]);
  });

  it('encodes manual frameSkip and resizeTarget on SetFormatCommand, defaults them to 0, and validates them', async () => {
    const station = stationOf([HD, VGA], true);
    const world = worldOf([siteOf('bench-a', station)]);
    expect(refusal(await cameraCall('cameras.format', { format: 'MJPG 640x480 30 fps', frameSkip: -1 }, world, undefined, QUICK))).toContain('"frameSkip" must be a non-negative integer');
    expect(refusal(await cameraCall('cameras.format', { format: 'MJPG 640x480 30 fps', resizeTarget: 1.5 }, world, undefined, QUICK))).toContain('"resizeTarget" must be a non-negative integer');
    expect(refusal(await cameraCall('cameras.format', { format: 'automatic', frameSkip: 1 }, world, undefined, QUICK))).toContain('"frameSkip" and "resizeTarget" apply only to a manual format');
    expect(refusal(await cameraCall('cameras.format', { format: 'none', resizeTarget: 480 }, world, undefined, QUICK))).toContain('"frameSkip" and "resizeTarget" apply only to a manual format');
    expect(station.sent).toEqual([]);

    const set = result(await cameraCall('cameras.format', { format: 'MJPG 640x480 30 fps', frameSkip: 2, resizeTarget: 480 }, world, undefined, QUICK));
    expect(station.sent[0]!.setFormat).toMatchObject({ mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL, frameSkip: 2, resizeTarget: 480 });
    expect(set).toMatchObject({ asked: 'MJPG 640x480 30 fps', frameSkip: 2, resizeTarget: 480, capturing: true });
    const listed = result(await cameraCall('cameras.list', { detail: 'full' }, world));
    expect(listed.sites[0].cameras[0].lastCommand).toEqual({
      mode: 'manual',
      format: 'MJPG 640x480 30 fps',
      frameSkip: 2,
      resizeTarget: 480,
      outcome: 'success',
      error: null,
    });
    expect(listed.words).toContain('MJPG 640x480 30 fps (frameSkip 2, resizeTarget 480)');
  });

  it('sends the format with every field offered, waits on usbvideo/rx without reading video frames, and reports the station\'s answer', async () => {
    const station = stationOf([HD, VGA], true);
    const world = worldOf([siteOf('bench-a', station)]);
    // Warm up list, then measure video reads during format change.
    result(await cameraCall('cameras.list', null, world));
    station.resetVideoReads();
    const set = result(await cameraCall('cameras.format', { camera: 'Camera 1', format: 'mjpg 640x480 30 fps' }, world, undefined, QUICK));
    expect(station.sent).toHaveLength(1);
    expect(station.sent[0]!.targetCameraUniqueId).toBe(UNIQUE);
    expect(station.sent[0]!.setFormat!.mode).toBe(usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL);
    expect(station.sent[0]!.setFormat!.format).toMatchObject({ fourcc: MJPG, index: 1, width: 640, height: 480, framesPerSecond: 30, frameIndex: 1 });
    expect([...station.sent[0]!.setFormat!.format!.guid!]).toEqual([7, 7]);
    expect(set).toMatchObject({ site: 'bench-a', camera: 'Camera 1', uniqueId: UNIQUE, asked: 'MJPG 640x480 30 fps', frameSkip: 0, resizeTarget: 0, capturing: true, format: 'MJPG 640x480 30 fps', frame: { width: 640, height: 480 }, asAsked: true });
    expect(set.words).toBe('Camera 1 captures with MJPG 640x480 30 fps.');
    expect(set.receipt.changed).toEqual([{ site: 'bench-a', camera: 'Camera 1', said: 'the station started its capture again with MJPG 640x480 30 fps' }]);
    expect(set.waited.entries).toBeGreaterThan(0);
    // Only the initial survey read the video head once; waiting read usbvideo/rx alone.
    expect(station.videoReads()).toBe(1);
    expect(station.notes).toEqual(['agent set the format of camera Camera 1: mjpg 640x480 30 fps']);
  });

  it('says so where the station started in another format than the one asked', async () => {
    const world = worldOf([siteOf('bench-a', stationOf([HD, VGA], true, { startsIn: HD }))]);
    const set = result(await cameraCall('cameras.format', { format: 'MJPG 640x480 30 fps' }, world, undefined, QUICK));
    expect(set).toMatchObject({ asAsked: false, frame: { width: 1280, height: 720 } });
    expect(set.words).toContain('Camera 1 captures with MJPG 1280x720 30 fps, not MJPG 640x480 30 fps as asked');
  });

  it('leaves the choice to the station with "automatic", and reports what it chose', async () => {
    const station = stationOf([HD, VGA], true);
    const world = worldOf([siteOf('bench-a', station)]);
    const set = result(await cameraCall('cameras.format', { format: 'automatic' }, world, undefined, QUICK));
    expect(station.sent[0]!.setFormat).toMatchObject({ mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_AUTO, format: null });
    expect(set).toMatchObject({ asked: 'automatic', capturing: true, asAsked: null });
    expect(set.words).toContain("Camera 1 captures with MJPG 1280x720 30 fps, the station's own choice");
    const listed = result(await cameraCall('cameras.list', null, world));
    expect(listed.words).toContain("last format command in the station's present run: automatic, the station's own choice");
  });

  it('disables a camera with "none", lists it as disabled from usbvideo/rx, and starts it again by its unique id', async () => {
    const station = stationOf([HD, VGA], true);
    const world = worldOf([siteOf('bench-a', station)]);
    const off = result(await cameraCall('cameras.format', { format: 'none' }, world, undefined, QUICK));
    expect(station.sent[0]!.setFormat).toMatchObject({ mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE });
    expect(off).toMatchObject({ asked: 'none', capturing: false, format: null, frame: null });
    expect(off.words).toContain('Camera 1 is now disabled: the station stopped its capture');
    expect(off.words).toContain('cameras.format with "automatic" or one of its formats starts it again');
    expect(off.receipt.changed[0].said).toBe('the station stopped capturing it');

    expect(station.facts().cameras).toEqual([]);
    const listed = result(await cameraCall('cameras.list', { detail: 'full' }, world));
    expect(listed.sites[0].cameras[0]).toMatchObject({
      uniqueId: UNIQUE,
      recorded: false,
      state: 'stopped',
      disabled: true,
      lastCommand: { mode: 'none', format: null, frameSkip: null, resizeTarget: null, outcome: 'success', error: null },
    });
    expect(listed.words).toContain('disabled by a format command');

    expect(refusal(await cameraCall('cameras.format', { format: 'none' }, world, undefined, QUICK))).toContain('is disabled already');
    expect(station.sent).toHaveLength(1);

    const on = result(await cameraCall('cameras.format', { camera: UNIQUE, format: 'MJPG 640x480 30 fps' }, world, undefined, QUICK));
    expect(on).toMatchObject({ capturing: true, asAsked: true, frame: { width: 640, height: 480 } });
    expect(result(await cameraCall('cameras.list', null, world)).words).toContain('capturing with MJPG 640x480 30 fps');
  });

  it('reports an explicit rejection from usbvideo/rx with its reason', async () => {
    const station = stationOf([HD, VGA], true, { driver: 'rejects' });
    const world = worldOf([siteOf('bench-a', station)]);
    const said = refusal(await cameraCall('cameras.format', { format: 'MJPG 640x480 30 fps' }, world, undefined, QUICK));
    expect(said).toBe('the station rejected the format command: requested format is not available for this camera');
    expect(station.sent).toHaveLength(1);
  });

  it('reports an explicit failure from usbvideo/rx with its reason', async () => {
    const station = stationOf([HD, VGA], true, { driver: 'fails' });
    const world = worldOf([siteOf('bench-a', station)]);
    const said = refusal(await cameraCall('cameras.format', { format: 'MJPG 640x480 30 fps' }, world, undefined, QUICK));
    expect(said).toBe('the station failed to apply the format command: capture ended without producing any frames');
    expect(station.sent).toHaveLength(1);
  });

  it('reports a timeout when no answer arrives on usbvideo/rx', async () => {
    const station = stationOf([HD], true, { driver: 'silent' });
    const world = worldOf([siteOf('bench-a', station)]);
    const said = refusal(await cameraCall('cameras.format', { format: 'automatic' }, world, undefined, QUICK));
    expect(said).toContain('the command was sent, and the station did not answer it on usbvideo/rx within');
    expect(station.sent).toHaveLength(1);
  });

  it('refuses with nothing sent when the station has no usbvideo/rx queue', async () => {
    const station = stationOf([HD, VGA], true, { driver: 'no-rx' });
    const world = worldOf([siteOf('bench-a', station)]);
    const listed = result(await cameraCall('cameras.list', { detail: 'full' }, world));
    expect(listed.sites[0].cameras[0]).toMatchObject({ settable: false, state: 'capturing' });
    expect(listed.words).toContain('this station has no usbvideo/rx queue');
    expect(refusal(await cameraCall('cameras.format', { format: 'automatic' }, world, undefined, QUICK))).toContain('this station has no usbvideo/rx queue');
    expect(station.sent).toEqual([]);
  });

  it('drops an unplugged camera from the list once usbvideo/rx reports disconnected', async () => {
    const station = stationOf([HD], true);
    const world = worldOf([siteOf('bench-a', station)]);
    result(await cameraCall('cameras.list', null, world));
    station.unplug();
    const listed = result(await cameraCall('cameras.list', { detail: 'full' }, world));
    expect(listed.sites[0].cameras).toEqual([]);
    expect(refusal(await cameraCall('cameras.format', { camera: UNIQUE, format: 'automatic' }, world, undefined, QUICK))).toContain('there is no station camera');
    expect(station.sent).toEqual([]);
  });

  it('refuses without enqueueing if Motion is turned off while reading usbvideo/rx', async () => {
    let station!: ReturnType<typeof stationOf>;
    station = stationOf([HD, VGA], true, {
      onTail: (queue, most) => {
        if (queue === RX && most === 1) {
          station.setAllowed(false);
        }
      },
    });
    const world = worldOf([siteOf('bench-a', station)]);
    expect(refusal(await cameraCall('cameras.format', { format: 'MJPG 640x480 30 fps' }, world, undefined, QUICK))).toContain('motion is not allowed');
    expect(station.sent).toEqual([]);
  });

  it('has nothing to set on a camera the usbvideo driver does not record', async () => {
    const station = stationOf([HD], true);
    station.facts().cameras = [{ id: '/7f3a/rtsp/cam0', device: '7f3a', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }];
    station.facts().queues = [];
    const world = worldOf([siteOf('bench-a', station)]);
    expect(result(await cameraCall('cameras.list', null, world)).words).toContain("it is no camera of the station's usbvideo driver, and its format is not set from here");
    expect(refusal(await cameraCall('cameras.format', { format: 'automatic' }, world, undefined, QUICK))).toContain("is no queue of the station's usbvideo driver");
    expect(station.sent).toEqual([]);
  });

  it('controls a Raspberry Pi OV5647 camera on video/ov5647 when it reports on usbvideo/rx', async () => {
    const I420 = 0x49343230;
    const OV_SMALL = format({ fourcc: I420, index: 0, width: 320, height: 240, framesPerSecond: 90, guid: new Uint8Array(), frameIndex: 0 });
    const OV_HD = format({ fourcc: I420, index: 1, width: 1280, height: 720, framesPerSecond: 42, guid: new Uint8Array(), frameIndex: 0 });
    const OV_QUEUE = '/7f3a/video/ov5647';
    const OV_UID = 'ov5647:/base/axi/pcie@120000/rp1/i2c@88000/ov5647@36';
    const facts: StationFacts = {
      ...NO_FACTS,
      run: String(RUN),
      cameras: [{ id: OV_QUEUE, device: '7f3a', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }],
      queues: [{ id: RX, type: 'QDT_USB_VIDEO_RX', state: 'read', error: null }],
    };
    const queues = new Map<string, Uint8Array[]>([
      [OV_QUEUE, []],
      [RX, []],
    ]);
    const writeRx = (type: usbvideo.RxEnvelopeType, more: Record<string, unknown> = {}): void => {
      queues.get(RX)!.push(
        usbvideo.RxEnvelope.encode(
          usbvideo.RxEnvelope.fromObject({ type, queueId: OV_QUEUE, camera: { uniqueId: OV_UID, product: 'OV5647' }, stamp: { appStartId: RUN }, ...more }),
        ).finish(),
      );
    };
    const writeVideo = (type: usbvideo.RxEnvelopeType, more: Record<string, unknown> = {}): void => {
      queues.get(OV_QUEUE)!.push(
        usbvideo.RxEnvelope.encode(
          usbvideo.RxEnvelope.fromObject({ type, camera: { uniqueId: OV_UID, product: 'OV5647' }, stamp: { appStartId: RUN }, ...more }),
        ).finish(),
      );
    };
    const startCap = (with_: CaptureFormat): void => {
      writeVideo(TYPE.ET_DEVICE_CONNECTED, { formats: [OV_SMALL, OV_HD] });
      writeVideo(TYPE.ET_DEVICE_RECORDING_START, { formats: [with_] });
      writeRx(TYPE.ET_DEVICE_RECORDING_START, { formats: [with_] });
      writeVideo(TYPE.ET_FRAMES, { formats: [OV_SMALL, OV_HD], frames: { format: { width: with_.width, height: with_.height, kind: frame.FrameFormatKind.FF_VP8 }, framesData: [new Uint8Array(100)], stamps: [{ appStartId: RUN }] } });
    };
    writeRx(TYPE.ET_DEVICE_CONNECTED, { formats: [OV_SMALL, OV_HD] });
    startCap(OV_SMALL);

    const sent: usbvideo.Command[] = [];
    const servos: ServoWorld = {
      facts: () => facts,
      allowed: () => true,
      station: () => 'connected' as const,
      frameAgeMs: () => 50,
      fresh: () => true,
      robots: () => [],
      enqueue: async (_queue: string, packets: readonly Uint8Array[]) => {
        const command = commands.StationCommandsPack.decode(packets[0]!).commands[0]!;
        const asked = usbvideo.Command.decode(command.body!);
        sent.push(asked);
        const txObj = { appStartId: RUN, commandId: command.commandId, targetCameraUniqueId: asked.targetCameraUniqueId, command: asked.toJSON() };
        const mode = asked.setFormat!.mode;
        if (mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE) {
          facts.cameras = [];
          writeRx(TYPE.ET_DEVICE_DISABLED, { formats: [OV_SMALL, OV_HD] });
          writeRx(TYPE.ET_COMMAND_SUCCESS, { formats: [], command: txObj });
        } else {
          facts.cameras = [{ id: OV_QUEUE, device: '7f3a', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }];
          const chosen = mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL ? (asked.setFormat!.format as CaptureFormat) : OV_SMALL;
          startCap(chosen);
          writeRx(TYPE.ET_COMMAND_SUCCESS, { formats: [chosen], command: txObj });
        }
        return [];
      },
      entriesAfter: async (queue: string, after: bigint | null) => {
        const all = (queues.get(queue) ?? []).map((data, index) => ({ id: BigInt(index), data }));
        return after === null ? all.slice(-1) : all.filter((one) => one.id > after);
      },
      tail: async (queue: string, most: number) => (queues.get(queue) ?? []).map((data, index) => ({ id: BigInt(index), data })).slice(-most),
      entry: async (queue: string, id: bigint) => ({ id, data: queues.get(queue)![Number(id)]! }),
      note: () => undefined,
    };
    const world = worldOf([siteOf('bench-a', servos)]);

    const listed = result(await cameraCall('cameras.list', { detail: 'full' }, world));
    expect(listed.sites[0].cameras[0]).toMatchObject({
      queue: OV_QUEUE,
      uniqueId: OV_UID,
      settable: true,
      state: 'capturing',
      activeFormat: 'I420 320x240 90 fps',
    });

    const manual = result(await cameraCall('cameras.format', { format: 'I420 1280x720 42 fps', frameSkip: 1, resizeTarget: 0 }, world, undefined, QUICK));
    expect(sent[0]!.targetCameraUniqueId).toBe(OV_UID);
    expect(sent[0]!.setFormat).toMatchObject({ mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL, frameSkip: 1, resizeTarget: 0 });
    expect(manual).toMatchObject({ capturing: true, format: 'I420 1280x720 42 fps', frameSkip: 1, resizeTarget: 0 });

    const off = result(await cameraCall('cameras.format', { format: 'none' }, world, undefined, QUICK));
    expect(off).toMatchObject({ capturing: false });
    expect(result(await cameraCall('cameras.list', { detail: 'full' }, world)).sites[0].cameras[0]).toMatchObject({
      queue: OV_QUEUE,
      uniqueId: OV_UID,
      settable: true,
      disabled: true,
    });

    const auto = result(await cameraCall('cameras.format', { camera: OV_UID, format: 'automatic' }, world, undefined, QUICK));
    expect(auto).toMatchObject({ capturing: true, format: 'I420 320x240 90 fps' });
  });
});
