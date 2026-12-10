import { beforeEach, describe, expect, it } from 'vitest';
import { commands, frame, usbvideo, type CaptureFormat } from '@normacore/station-client';
import type { CaptureTiming } from '../bench/capture.ts';
import { NO_FACTS, type CameraFacts, type StationFacts } from '../bench/facts.ts';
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
const COPIES = '/7f3a/usbvideo/tx';
const UNIQUE = '0c45:6366:SN0001';
const RUN = 77;
const TYPE = usbvideo.RxEnvelopeType;
const QUICK: CaptureTiming = { pollMs: 1, replyMs: 40 };

/** How the station under test takes a command: obeys it, copies it and does nothing (as one it refuses), or is not there to take it. */
type Driver = 'obeys' | 'refuses' | 'away';

/**
 * A site's station with one USB camera, capturing with the first format it
 * offers. A command written to it is taken as the station's `usbvideo`
 * driver was read to take one: copied to `usbvideo/tx` with its id, and
 * then, with no answer, the camera's queue closed and, for a format, the
 * camera found again and a capture started. Told to capture nothing, the
 * camera leaves the station's frames. `startsIn` has the station start in
 * a format of its own choosing whatever was asked.
 */
function stationOf(offered: CaptureFormat[], allowed: boolean, driver: Driver = 'obeys', startsIn: CaptureFormat | null = null) {
  const camera: CameraFacts = { id: QUEUE, device: '7f3a', type: 'QDT_USB_VIDEO_FRAMES', pointer: null };
  const facts: StationFacts = { ...NO_FACTS, run: String(RUN), cameras: [camera] };
  const queues = new Map<string, Uint8Array[]>([[QUEUE, []], [COPIES, []]]);
  const write = (type: usbvideo.RxEnvelopeType, more: Record<string, unknown> = {}): void => {
    queues.get(QUEUE)!.push(usbvideo.RxEnvelope.encode(usbvideo.RxEnvelope.fromObject({ type, camera: { uniqueId: UNIQUE, product: 'Sample camera' }, stamp: { appStartId: RUN }, ...more })).finish());
  };
  const capture = (with_: CaptureFormat): void => {
    write(TYPE.ET_DEVICE_CONNECTED, { formats: offered });
    write(TYPE.ET_DEVICE_RECORDING_START, { formats: [with_] });
    write(TYPE.ET_CAPTURE_SESSION, { formats: offered });
    const session = queues.get(QUEUE)!.length - 1;
    write(TYPE.ET_FRAMES, { sessionPtr: Uint8Array.of(session), frames: { format: { width: with_.width, height: with_.height, kind: frame.FrameFormatKind.FF_VP8 }, framesData: [new Uint8Array(2000)], stamps: [{ appStartId: RUN }] } });
  };
  capture(offered[0]!);
  const notes: string[] = [];
  const sent: usbvideo.Command[] = [];
  const station = {
    notes,
    sent,
    facts,
    /** The camera pulled out: its queue closed, and the station's frames without it. */
    unplug: () => {
      write(TYPE.ET_DEVICE_DISCONNECTED, { formats: offered });
      facts.cameras = [];
    },
    allowed: () => allowed,
    station: () => 'connected' as const,
    frameAgeMs: () => 120,
    fresh: () => true,
    robots: () => [],
    enqueue: async (_queue: string, packets: readonly Uint8Array[]) => {
      const command = commands.StationCommandsPack.decode(packets[0]!).commands[0]!;
      const asked = usbvideo.Command.decode(command.body!);
      sent.push(asked);
      if (driver === 'away') {
        return [];
      }
      queues.get(COPIES)!.push(usbvideo.TxEnvelope.encode(usbvideo.TxEnvelope.fromObject({ appStartId: RUN, commandId: command.commandId, targetCameraUniqueId: asked.targetCameraUniqueId, command: asked.toJSON() })).finish());
      if (driver === 'refuses') {
        return [];
      }
      const mode = asked.setFormat!.mode;
      if (facts.cameras.length > 0) {
        write(TYPE.ET_DEVICE_DISCONNECTED, { formats: offered });
      }
      if (mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE) {
        facts.cameras = [];
      } else {
        facts.cameras = [camera];
        capture(startsIn ?? (mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL ? (asked.setFormat!.format as CaptureFormat) : offered[0]!));
      }
      return [];
    },
    entriesAfter: async (queue: string, after: bigint | null) => {
      const all = (queues.get(queue) ?? []).map((data, index) => ({ id: BigInt(index), data }));
      return after === null ? all.slice(-1) : all.filter((one) => one.id > after);
    },
    tail: async (queue: string, most: number) => (queues.get(queue) ?? []).map((data, index) => ({ id: BigInt(index), data })).slice(-most),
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
        `  Camera 1 (unique id ${UNIQUE}): capturing, its frames 1280x720, which is its MJPG 1280x720 30 fps`,
        "    last format command in the station's present run: none among the newest the station kept a copy of: it chooses the format itself unless an older one said otherwise",
        '    its formats: MJPG 1280x720 30 fps, MJPG 640x480 30 fps',
        'Nothing is wrong with the cameras on the console.',
      ].join('\n'),
    );
  });

  it('does not guess which of two formats of one size a camera captures with, and gives each camera beside the words in full', async () => {
    const world = worldOf([siteOf('bench-a', stationOf([VGA, RAW, HD], true))]);
    const said = result(await cameraCall('cameras.list', { camera: UNIQUE, detail: 'full' }, world));
    expect(said.words).toContain('its frames 640x480, which 2 of its formats give (MJPG 640x480 30 fps, YUYV 640x480 30 fps): the frames do not say which');
    expect(said.sites[0].cameras).toEqual([
      expect.objectContaining({
        camera: 'Camera 1',
        key: `camera:${QUEUE}`,
        uniqueId: UNIQUE,
        settable: true,
        recorded: true,
        state: 'capturing',
        disabledInferred: false,
        frame: { width: 640, height: 480 },
        lastCommand: null,
        formatsOfFrameSize: ['MJPG 640x480 30 fps', 'YUYV 640x480 30 fps'],
      }),
    ]);
    expect(said.sites[0].cameras[0].formats.map((one: { name: string }) => one.name)).toEqual(['MJPG 640x480 30 fps', 'YUYV 640x480 30 fps', 'MJPG 1280x720 30 fps']);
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
    expect(refusal(await cameraCall('cameras.format', { width: 640, height: 480 }, world, undefined, QUICK))).toContain('cameras.format takes "camera", "format"; not "width", "height"');
    expect(station.sent).toEqual([]);
  });

  it('sends the format with every field the camera offered it with, and reports the one the station started in', async () => {
    const station = stationOf([HD, VGA], true);
    const world = worldOf([siteOf('bench-a', station)]);
    const set = result(await cameraCall('cameras.format', { camera: 'Camera 1', format: 'mjpg 640x480 30 fps' }, world, undefined, QUICK));
    expect(station.sent).toHaveLength(1);
    expect(station.sent[0]!.targetCameraUniqueId).toBe(UNIQUE);
    expect(station.sent[0]!.setFormat!.mode).toBe(usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL);
    expect(station.sent[0]!.setFormat!.format).toMatchObject({ fourcc: MJPG, index: 1, width: 640, height: 480, framesPerSecond: 30, frameIndex: 1 });
    expect([...station.sent[0]!.setFormat!.format!.guid!]).toEqual([7, 7]);
    expect(set).toMatchObject({ site: 'bench-a', camera: 'Camera 1', uniqueId: UNIQUE, asked: 'MJPG 640x480 30 fps', taken: true, capturing: true, frame: { width: 640, height: 480 }, asAsked: true });
    expect(set.words).toBe(
      "Camera 1 captures with MJPG 640x480 30 fps: its capture was started again after the command. This is what the camera's queue showed after the command, not an answer to it: the station writes none.",
    );
    expect(set.receipt.changed).toEqual([{ site: 'bench-a', camera: 'Camera 1', said: 'the station started its capture again with MJPG 640x480 30 fps' }]);
    expect(set.waited.entries).toBeGreaterThan(0);
    expect(station.notes).toEqual(['agent set the format of camera Camera 1: mjpg 640x480 30 fps']);
  });

  it('says so where the station started in another format than the one asked', async () => {
    const world = worldOf([siteOf('bench-a', stationOf([HD, VGA], true, 'obeys', HD))]);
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

  it('disables a camera with "none", keeps it listed as disabled by inference, and starts it again by its unique id', async () => {
    const station = stationOf([HD, VGA], true);
    const world = worldOf([siteOf('bench-a', station)]);
    const off = result(await cameraCall('cameras.format', { format: 'none' }, world, undefined, QUICK));
    expect(station.sent[0]!.setFormat).toMatchObject({ mode: usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE });
    expect(off).toMatchObject({ asked: 'none', taken: true, capturing: false, frame: null });
    expect(off.words).toContain('Camera 1 is no longer captured: its queue was closed after the command');
    expect(off.words).toContain('cameras.format with "automatic" or one of its formats starts it again');
    expect(off.receipt.changed[0].said).toBe('the station stopped capturing it');

    // The station's frames no longer have the camera: it is listed from what was read of it before.
    expect(station.facts().cameras).toEqual([]);
    const listed = result(await cameraCall('cameras.list', { detail: 'full' }, world));
    expect(listed.sites[0].cameras[0]).toMatchObject({ uniqueId: UNIQUE, recorded: false, state: 'stopped', disabledInferred: true, lastCommand: { mode: 'none', format: null } });
    expect(listed.words).toContain('not captured, and read as disabled by a command');
    expect(listed.words).toContain('This is inferred');
    expect(listed.words).toContain('an unplugged camera reads the same');

    expect(refusal(await cameraCall('cameras.format', { format: 'none' }, world, undefined, QUICK))).toContain('reads as disabled already');
    expect(station.sent).toHaveLength(1);

    const on = result(await cameraCall('cameras.format', { camera: UNIQUE, format: 'MJPG 640x480 30 fps' }, world, undefined, QUICK));
    expect(on).toMatchObject({ capturing: true, asAsked: true, frame: { width: 640, height: 480 } });
    expect(result(await cameraCall('cameras.list', null, world)).words).toContain('capturing, its frames 640x480');
  });

  it('says a command the station took and did nothing about as that, and not as a rejection', async () => {
    const station = stationOf([HD, VGA], true, 'refuses');
    const world = worldOf([siteOf('bench-a', station)]);
    const said = refusal(await cameraCall('cameras.format', { format: 'MJPG 640x480 30 fps' }, world, undefined, QUICK));
    expect(said).toContain("the station took the command off its queue; the camera's queue showed no change in");
    expect(said).toContain('one it refused and one it is slow with read the same');
    expect(said).not.toContain('nothing was sent');
    expect(station.sent).toHaveLength(1);
  });

  it('says so where not even the station\'s copy of the command was read', async () => {
    const world = worldOf([siteOf('bench-a', stationOf([HD], true, 'away'))]);
    expect(refusal(await cameraCall('cameras.format', { format: 'automatic' }, world, undefined, QUICK))).toContain("the command was sent, and the driver's copy of it was not read on usbvideo/tx");
  });

  it('sends nothing to a camera that reads as unplugged', async () => {
    const station = stationOf([HD], true);
    const world = worldOf([siteOf('bench-a', station)]);
    result(await cameraCall('cameras.list', null, world));
    station.unplug();
    const listed = result(await cameraCall('cameras.list', null, world));
    expect(listed.words).toContain('not captured: the station records nothing of it now');
    expect(refusal(await cameraCall('cameras.format', { camera: UNIQUE, format: 'automatic' }, world, undefined, QUICK))).toContain('it reads as unplugged');
    expect(station.sent).toEqual([]);
  });

  it('has nothing to set on a camera the usbvideo driver does not record', async () => {
    const station = stationOf([HD], true);
    station.facts().cameras = [{ id: '/7f3a/video/ov5647', device: '7f3a', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }];
    const world = worldOf([siteOf('bench-a', station)]);
    expect(result(await cameraCall('cameras.list', null, world)).words).toContain("it is no camera of the station's usbvideo driver, and its format is not set from here");
    expect(refusal(await cameraCall('cameras.format', { format: 'automatic' }, world, undefined, QUICK))).toContain("is no queue of the station's usbvideo driver");
    expect(station.sent).toEqual([]);
  });
});
