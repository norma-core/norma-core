import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { FakeSocket } from '@normacore/station-client/testing';
import { StationClient, captureCommandPack, commands, drivers, extractSignals, inference, normfs, normvla, st3215, wifi_lamp, type CaptureAsked } from '@normacore/station-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFacts } from '../src/bench/facts.ts';
import { besideCamera, isUsbCameraQueue, readStationCaptures, type CameraCapture, type CaptureStation } from '../src/bench/capture.ts';
import { lampCommandsQueue, lightPack } from '../src/bench/lamp.ts';
import lampUrdf from '../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import { Bench } from '../src/bench/bench.ts';
import { LAMP } from '../src/bench/models.ts';
import { decodeServo, servoNorm, servoRange } from '../src/bench/servo.ts';
import { forwardKinematics } from '../src/robot/pose.ts';
import { meshFiles, parseUrdf } from '../src/robot/urdf.ts';
import { RichStation, serveViewerFiles } from './rich-station.js';
import { ARMS, ArmMotion } from './robot-arm.js';

const MINUTE = 60;

/** The first frame a client reads from the station, through the real client and a socket of the test's. */
async function firstFrameOf(rich: RichStation): Promise<NonNullable<StationClient['latestFrame']>> {
  FakeSocket.reset();
  const client = new StationClient({ socketFactory: () => new FakeSocket(rich.station), minPollGapMs: 5, statsIntervalMs: 0 });
  client.connect('bench-arm-01');
  FakeSocket.latest().open();
  // Every socket reply is one microtask hop; give the handshake and the first poll a few rounds to finish.
  for (let round = 0; round < 12; round += 1) {
    // oxlint-disable-next-line no-await-in-loop
    await Promise.resolve();
  }
  return client.latestFrame!;
}

/** The station's one servo bus, in the first frame a client reads. */
async function busOf(rich: RichStation): Promise<NonNullable<st3215.InferenceState['buses']>[number]> {
  const frame = await firstFrameOf(rich);
  return (frame.entries.find((entry) => entry.queueId === 'st3215/inference')!.data as st3215.InferenceState).buses![0]!;
}

/** Every servo of that bus by its registers, as a client reads them now. */
async function servosOf(rich: RichStation): Promise<Array<NonNullable<ReturnType<typeof decodeServo>>>> {
  return (await busOf(rich)).motors!.map((motor) => decodeServo(motor.state as Uint8Array)!);
}

/** Register writes to one motor of that bus, as the console packs them for the station's commands queue. */
function writeTo(rich: RichStation, motor: number, ...writes: Array<[address: number, ...value: number[]]>): void {
  const pack = commands.StationCommandsPack.encode({
    commands: writes.map(([address, ...value]) => ({
      type: drivers.StationCommandType.STC_ST3215_COMMAND,
      body: st3215.Command.encode({ targetBusSerial: 'usb-serial-A', write: { motorId: motor, address, value: Uint8Array.from(value) } }).finish(),
    })),
  }).finish();
  rich.command(Uint8Array.from(normfs.ClientRequest.encode(normfs.ClientRequest.fromObject({ write: { writeId: 1, queueId: 'commands', packets: [Uint8Array.from(pack)] } })).finish()));
}

afterEach(() => {
  vi.useRealTimers();
});

/** The rich sample station is what the design boards are judged on: it has to read through the real client without a fault, and its arm has to be a real one. */
describe('the rich sample station', () => {
  it('records payloads the client reads without a single failed queue', async () => {
    // Catches a sample payload drifting from its decoder: every board would then say a queue "could not be read".
    const rich = new RichStation();
    rich.recordHistory(Date.now(), 30);
    rich.frame(17 * MINUTE, 1 / 10, { kind: 'take', since: 3 }, BigInt(Date.now()) * 1_000_000n);

    const frame = await firstFrameOf(rich);
    const faults = frame.entries.filter((entry) => entry.error).map((entry) => `${entry.queueId}: ${entry.error!.message}`);
    expect(faults).toEqual([]);
    // The camera's frames are bulk and are left unread on purpose.
    expect(frame.entries.filter((entry) => entry.skipped).map((entry) => entry.queueId)).toEqual(['video/ov5647']);

    const paths = new Set(frame.entries.flatMap((entry) => (entry.data ? extractSignals(entry.data).map((signal) => signal.path) : [])));
    expect([...paths]).toEqual(expect.arrayContaining(['joints[0].positionNorm', 'joints[3].currentMa', 'data.cpu[0].usage', 'data.temperatures[0].value']));

    // Every servo is where its calibration says it can be.
    const arm = frame.entries.find((entry) => entry.queueId === 'inference/normvla')!.data as normvla.Frame;
    for (const joint of arm.joints) {
      expect(joint.position!).toBeGreaterThanOrEqual(joint.rangeMin ?? 0);
      expect(joint.position!).toBeLessThanOrEqual(joint.rangeMax ?? 4095);
      expect(joint.positionNorm).toBeGreaterThanOrEqual(0);
      expect(joint.positionNorm).toBeLessThanOrEqual(1);
    }
  });

  it('reports its arm through its servo bus alone where it is asked to, every motor with the registers a station reads off a servo', async () => {
    // Catches a sample register table drifting from the servo's layout: the console would read the arm as nowhere,
    // or would not know it for a follower.
    const onBus = new RichStation(undefined, true);
    onBus.recordHistory(Date.now(), 5);
    onBus.frame(5 * MINUTE, 1 / 25, { kind: 'take', since: 60 }, BigInt(Date.now()) * 1_000_000n);
    const frame = await firstFrameOf(onBus);
    expect(frame.entries.some((entry) => entry.queueId === 'inference/normvla')).toBe(false);
    const bus = (frame.entries.find((entry) => entry.queueId === 'st3215/inference')!.data as st3215.InferenceState).buses![0]!;
    // A servo's id counts from one, as the arms' descriptions count their joints.
    const motors = bus.motors!;
    expect(motors.map((motor) => motor.id)).toEqual([1, 2, 3, 4, 5, 6]);
    for (const motor of motors) {
      const state = decodeServo(motor.state as Uint8Array)!;
      const range = servoRange(motor.rangeMin, motor.rangeMax);
      // On 12 V, as a follower's servos run, holding its place, and inside its own range.
      expect(state.voltageDecivolts).toBe(120);
      expect(state.torque).toBe(true);
      expect(state.position).toBeGreaterThanOrEqual(range.min);
      expect(state.position).toBeLessThanOrEqual(range.max);
      const norm = servoNorm(state.position, range);
      expect(norm).toBeGreaterThanOrEqual(0);
      expect(norm).toBeLessThanOrEqual(1);
      expect(state.goal).toBeGreaterThan(0);
      expect(state.goal & 0xfff).toBe(state.goal);
    }
  });

  it('has an arm that does what its servos are told, where it is asked to: free until a goal arms it, there at the speed given, free again when torque is written off', async () => {
    // Catches the sample arm no longer taking commands as a station's servo driver does: moving an arm from the
    // console could then be tried on a real arm only.
    vi.useFakeTimers();
    const rich = new RichStation(undefined, true, false, false, true);
    rich.recordHistory(Date.now(), 5);
    const stop = rich.follow();
    const servos = (): ReturnType<typeof servosOf> => servosOf(rich);
    /** Register writes to motor 5. */
    const write = (...writes: Array<[address: number, ...value: number[]]>): void => writeTo(rich, 5, ...writes);

    vi.advanceTimersByTime(200);
    const rest = await servos();
    expect(rest.map((servo) => servo.torque)).toEqual([false, false, false, false, false, false]);
    expect(rest.map((servo) => servo.moving)).toEqual([false, false, false, false, false, false]);
    const from = rest[4]!.position;

    // Speed and acceleration arm nothing; the goal does. A hundred ticks at a hundred a second take about a second.
    const goal = from + 100;
    write([0x2e, 100, 0], [0x29, 6]);
    vi.advanceTimersByTime(200);
    expect((await servos())[4]).toMatchObject({ torque: false, position: from });
    write([0x2a, goal & 0xff, goal >> 8]);
    vi.advanceTimersByTime(500);
    const under = (await servos())[4]!;
    expect(under).toMatchObject({ torque: true, moving: true, goal });
    expect(under.position).toBeGreaterThan(from + 20);
    expect(under.position).toBeLessThan(goal - 20);
    expect(under.velocity).toBeGreaterThan(80);
    vi.advanceTimersByTime(1500);
    const there = await servos();
    expect(there[4]).toMatchObject({ torque: true, moving: false, velocity: 0, position: goal });
    // No other servo was armed or moved.
    expect(there.filter((_, index) => index !== 4).map((servo) => [servo.torque, servo.position])).toEqual(rest.filter((_, index) => index !== 4).map((servo) => [false, servo.position]));

    write([0x28, 0]);
    vi.advanceTimersByTime(200);
    expect((await servos())[4]).toMatchObject({ torque: false, moving: false, position: goal });
    stop();
  });

  it("takes its arm from the robot's own description", () => {
    // Catches a sample arm drifting from the robot: a made-up joint or limit would put the numbers on a board outside the real ones.
    const arm = new RichStation().arm;
    expect(arm.motors.map((motor) => motor.joint)).toEqual(['1', '2', '3', '4', '5', '6']);
    const base = arm.motors[0]!;
    expect(base.lower).toBeCloseTo(-1.91986, 5);
    expect(base.upper).toBeCloseTo(1.91986, 5);
    // Ticks cover the servo's whole turn, so the joint's limits land inside them.
    expect(base.rangeMin).toBeGreaterThan(0);
    expect(base.rangeMax).toBeLessThan(4095);
    expect(base.rangeMin).toBeLessThan(base.rangeMax);
  });

  it('has a Wi-Fi lamp where it is asked to, which takes a light command as a station\'s driver does', async () => {
    // Catches the sample lamp drifting from what the console reads and writes: its queue, its command and its answer
    // are the ones a real station's are.
    const rich = new RichStation(undefined, false, false, true);
    const at = (n: number): bigint => BigInt(Date.now() + n * 40) * 1_000_000n;
    const queue = (): string => rich.station.queueIds().find((id) => id.includes('wifi-lamp'))!;
    /** The lamp as each entry of its queue after one tells of it, oldest first. */
    const writtenAfter = (after: bigint) => {
      const told = [];
      for (let id = after + 1n; id <= rich.station.lastId(queue())!; id += 1n) {
        told.push(readFacts({ entries: [{ queueId: queue(), queueType: 'QDT_WIFI_LAMP_RX', data: wifi_lamp.RxEnvelope.decode(rich.station.entry(queue(), id)!) }] }).lamps[0]!);
      }
      return told;
    };
    rich.frame(5 * MINUTE, 1 / 25, { kind: 'take', since: 60 }, at(0));
    const frame = await firstFrameOf(rich);
    expect(frame.entries.filter((entry) => entry.error).map((entry) => entry.queueId)).toEqual([]);
    const lamp = readFacts(frame).lamps[0]!;
    expect(lamp).toMatchObject({ address: '192.0.2.10', online: true, signal: 'state', light: { mode: 'solid', color: '#ffaa00', brightness: 40 } });
    expect(lamp.light!.modes).toContain('off');

    // The command as the console writes it, to the queue the console finds for it. By the next frame the queue holds
    // that it was taken, what became of it and a reading after, and the frame points at the reading: the answer is
    // the queue's to give.
    const id = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
    let before = rich.station.lastId(queue())!;
    rich.station.append(lampCommandsQueue(lamp), lightPack(lamp.address, { mode: 'off', brightness: 12 }, id));
    rich.frame(5 * MINUTE + 0.04, 1 / 25, { kind: 'take', since: 60 }, at(1));
    expect(writtenAfter(before)).toMatchObject([
      { signal: 'command', command: '0102030405060708', light: { mode: 'solid' } },
      { signal: 'success', command: '0102030405060708', light: { mode: 'off', color: '#ffaa00', brightness: 12 } },
      { signal: 'state', command: null, light: { mode: 'off', color: '#ffaa00', brightness: 12 } },
    ]);

    // A mode the lamp has not is the lamp's to refuse, and its light stays.
    before = rich.station.lastId(queue())!;
    rich.station.append(lampCommandsQueue(lamp), lightPack(lamp.address, { mode: 'disco' }, Uint8Array.from([9])));
    rich.frame(5 * MINUTE + 0.08, 1 / 25, { kind: 'take', since: 60 }, at(2));
    expect(writtenAfter(before)).toMatchObject([
      { signal: 'command', command: '09' },
      { signal: 'failed', command: '09', error: "the lamp answered 400: unknown mode 'disco'", light: { mode: 'off' } },
      { signal: 'state', command: null, light: { mode: 'off' } },
    ]);
  });
});

/** Where the Lamp stands at home, servo by servo from its base to its head, in ticks: straight up, by its description. */
const LAMP_HOME_TICKS = [2048, 3071, 2048, 2047, 2048];
/** Where the repository keeps the Lamp's description and meshes, and the web viewer the files a station serves. */
describe('the rich station\'s USB camera', () => {
  // Catches the sample camera drifting from what the console reads and writes: the test doubles for the usbvideo driver
  // in `agent/cameras.test.ts` and this one must tell the same story, read through the same code.
  const at = (n: number): bigint => BigInt(Date.now() + n * 40) * 1_000_000n;
  /** A sample station with the camera, a frame recorded, and the camera read as the console reads one: from its queue, with what an earlier read said of it. */
  const started = () => {
    const rich = new RichStation(undefined, false, false, false, false, false, false, true);
    let n = 0;
    let facts = readFacts({ entries: [] });
    const entries = (queue: string): { id: bigint; data: Uint8Array }[] => {
      const last = rich.station.lastId(queue);
      return last === null ? [] : Array.from({ length: Number(last) + 1 }, (_, id) => ({ id: BigInt(id), data: rich.station.entry(queue, BigInt(id))! }));
    };
    const world: Pick<CaptureStation, 'facts' | 'entriesAfter' | 'tail' | 'entry'> = {
      facts: () => facts,
      entriesAfter: async (queue, after) => (after === null ? entries(queue).slice(-1) : entries(queue).filter((one) => one.id > after)),
      tail: async (queue, most) => entries(queue).slice(-most),
      entry: async (queue, id) => ({ id, data: rich.station.entry(queue, id)! }),
    };
    const step = (frames = 1): void => {
      for (let done = 0; done < frames; done += 1) {
        rich.frame(5 * MINUTE + n / 25, 1 / 25, { kind: 'take', since: 60 }, at(n));
        n += 1;
      }
      const index = inference.InferenceRx.decode(rich.station.entry('inference-states', rich.station.lastId('inference-states')!)!);
      facts = readFacts({ appStartId: String(index.appStartId), entries: (index.entries ?? []).map((entry) => ({ queueId: entry.queue!, queueType: entry.type!, ptr: entry.ptr })) });
    };
    step();
    const queue = facts.cameras.find((camera) => isUsbCameraQueue(camera.id))!.id;
    const camera = async (): Promise<CameraCapture> => {
      const { cameras } = await readStationCaptures(world);
      return cameras.find((one) => one.queue === queue)!;
    };
    const send = (wanted: CaptureAsked, id: number): void => {
      rich.station.append(besideCamera(queue, 'commands'), captureCommandPack('usb-0c45:6366-SN0001', wanted, Uint8Array.of(id)));
    };
    return { rich, step, camera, send, recorded: (): boolean => facts.cameras.some((one) => one.id === queue) };
  };

  it('captures by the station\'s choice, restarts in a format it is sent, and reports disabled on usbvideo/rx for none', async () => {
    const { step, camera, send, recorded } = started();
    const first = await camera();
    expect(first).toMatchObject({ recorded: true, commandable: true, uniqueId: 'usb-0c45:6366-SN0001', state: 'capturing', frame: { width: 1280, height: 720 }, asked: null, disabled: false });
    expect(first.offered.map((one) => one.name)).toEqual(['MJPG 1280x720 30 fps', 'MJPG 640x480 30 fps', 'YUYV 640x480 30 fps']);

    // A format it offers: the camera is away a moment, and back in that format with command_success on usbvideo/rx.
    send({ mode: 'manual', format: first.offered[1]!.format, frameSkip: 2, resizeTarget: 480 }, 1);
    step();
    expect(recorded()).toBe(false);
    expect(await camera()).toMatchObject({ recorded: false, state: 'stopped', disabled: false });
    step(12);
    expect(await camera()).toMatchObject({
      recorded: true,
      state: 'capturing',
      frame: { width: 640, height: 480 },
      asked: { mode: 'manual', format: 'MJPG 640x480 30 fps', frameSkip: 2, resizeTarget: 480, outcome: 'success', error: null },
    });

    // Nothing: it leaves the frames and reports disabled + command_success on usbvideo/rx.
    send({ mode: 'none' }, 2);
    step(12);
    expect(await camera()).toMatchObject({
      recorded: false,
      state: 'stopped',
      disabled: true,
      asked: { mode: 'none', format: null, frameSkip: null, resizeTarget: null, outcome: 'success', error: null },
    });

    // The station's choice again starts it where it began.
    send({ mode: 'automatic' }, 3);
    step(12);
    expect(await camera()).toMatchObject({
      recorded: true,
      state: 'capturing',
      frame: { width: 1280, height: 720 },
      asked: { mode: 'automatic', format: null, frameSkip: null, resizeTarget: null, outcome: 'success', error: null },
      disabled: false,
    });
  });

  it('reports rejected commands on usbvideo/rx and recovers after an unmatched manual format', async () => {
    const { rich, step, camera, send } = started();
    const first = await camera();
    const copies = (): number => rich.station.count(besideCamera(first.queue, 'usbvideo/tx'));
    // A fourcc the driver does not capture is rejected immediately on usbvideo/rx.
    send({ mode: 'manual', format: { ...first.offered[0]!.format, fourcc: 0x48323634 } }, 4);
    step(12);
    expect(copies()).toBe(1);
    expect(await camera()).toMatchObject({ recorded: true, state: 'capturing', frame: { width: 1280, height: 720 }, asked: { outcome: 'rejected' } });

    // A size it does not offer stops its capture and reports rejected on usbvideo/rx until another command arrives.
    send({ mode: 'manual', format: { ...first.offered[0]!.format, width: 1920, height: 1080 } }, 5);
    step(12);
    expect(await camera()).toMatchObject({ recorded: false, state: 'stopped', asked: { outcome: 'rejected' } });
    send({ mode: 'automatic' }, 6);
    step(12);
    expect(copies()).toBe(3);
    expect(await camera()).toMatchObject({ recorded: true, state: 'capturing', frame: { width: 1280, height: 720 }, asked: { mode: 'automatic', outcome: 'success' } });
  });
});

const LAMP_FILES = new URL('../../../../../hardware/lamp/simulation/', import.meta.url);
const VIEWER_FILES = fileURLToPath(new URL('../../station-viewer/public', import.meta.url));

/** The sample station standing in for the Lamp: what a console is tried against where a robot's joints have names that are words. */
describe('the sample station as a Lamp', () => {
  /** A Lamp station with a few seconds of history, in which it stands. */
  const lampStation = (obeys = false): RichStation => {
    const lamp = new RichStation(ARMS.lamp, true, false, false, obeys);
    lamp.recordHistory(Date.now(), 5);
    return lamp;
  };

  it('reports five servos on one bus, numbered from its base to its head, each over the range its description gives its joint, and stands at home', async () => {
    // Catches a Lamp laid out off its description: a joint out of order or a range that is not the joint's would have a
    // console turn the wrong part of it, or turn it too far.
    const lamp = lampStation();
    const frame = await firstFrameOf(lamp);
    expect(frame.entries.filter((entry) => entry.error).map((entry) => `${entry.queueId}: ${entry.error!.message}`)).toEqual([]);
    expect(frame.entries.some((entry) => entry.queueId === 'inference/normvla')).toBe(false);

    expect(ARMS.lamp.motors.map((motor) => motor.joint)).toEqual(['base_yaw', 'shoulder', 'elbow', 'wrist', 'head_roll']);
    const motors = (await busOf(lamp)).motors!;
    expect(motors.map((motor) => motor.id)).toEqual([1, 2, 3, 4, 5]);
    // The description's limits on a turn of 4,095 ticks with zero in its middle: 90 degrees either way, 35 to 105,
    // -80 to 40, -30 to 100, and 80 either way.
    expect(motors.map((motor) => [motor.rangeMin, motor.rangeMax])).toEqual([
      [1024, 3071],
      [2446, 3242],
      [1138, 2503],
      [1706, 3185],
      [1138, 2957],
    ]);
    expect(motors.map((motor) => servoRange(motor.rangeMin, motor.rangeMax).calibrated)).toEqual([true, true, true, true, true]);
    const servos = motors.map((motor) => decodeServo(motor.state as Uint8Array)!);
    expect(servos.map((servo) => servo.position)).toEqual(LAMP_HOME_TICKS);
    // On 12 V, as the Lamp's servos run.
    expect(servos.map((servo) => servo.voltageDecivolts)).toEqual([120, 120, 120, 120, 120]);
  });

  it('is read off its bus by a console as a Lamp, sure of it, and drawn standing straight up', async () => {
    // Catches a bus a console takes for something else, or poses another way than the station means: the Lamp would
    // be drawn as an unknown arm, or leaning where it is said to stand.
    const bench = new Bench();
    bench.noteFrame(await firstFrameOf(lampStation()));
    expect(bench.resolved.robots).toHaveLength(1);
    const robot = bench.resolved.robots[0]!;
    expect(robot).toMatchObject({ model: 'lamp', role: 'standalone', confidence: 'high', label: 'Lamp', because: '5 servos on 12.0 V' });
    expect(robot.device).toBe(LAMP);
    expect(robot.device!.motors.map((joints) => joints[0]!.name)).toEqual(ARMS.lamp.motors.map((motor) => motor.joint));

    // Every link from the shoulder up is over the shoulder, to a millimetre, and higher than the one before it.
    const frames = forwardKinematics(parseUrdf(lampUrdf), LAMP.motors, bench.poseOf(robot));
    const [shoulder, ...above] = ['upper_arm', 'forearm', 'neck', 'head'].map((link) => frames.get(link)!.position);
    let below = shoulder!;
    for (const link of above) {
      expect(Math.abs(link[0] - shoulder![0])).toBeLessThan(0.001);
      expect(link[2]).toBeGreaterThan(below[2] + 0.07);
      below = link;
    }
    expect(below[2]).toBeCloseTo(0.4436, 3);
  });

  it('serves its description and its meshes where a console asks for them, from where the repository keeps them', async () => {
    // Catches a Lamp no console can draw: the viewer's files hold no Lamp, so a station that serves those alone
    // answers 404 for its description.
    const server = createServer(serveViewerFiles(VIEWER_FILES));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const station = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    try {
      const urdf = new URL(LAMP.urdf, station);
      const description = await fetch(urdf);
      expect(description.status).toBe(200);
      const text = await description.text();
      expect(text).toBe(lampUrdf);
      // A mesh is asked for by the name the description gives it, beside the description.
      const file = meshFiles(parseUrdf(text))[0]!;
      expect(file).toBe('meshes/base_cup.stl');
      const mesh = await fetch(new URL(file, urdf));
      expect(mesh.status).toBe(200);
      expect(Buffer.from(await mesh.arrayBuffer()).equals(await readFile(new URL(file, LAMP_FILES)))).toBe(true);
      // The arms' files are served as they were, and nothing beside the Lamp's folder is.
      expect((await fetch(new URL('devices/so101/so101_robot_follower.urdf', station))).status).toBe(200);
      expect((await fetch(`${station}devices/lamp/..%2fREADME.md`)).status).toBe(403);
      expect((await fetch(`${station}devices/lamp/missing.stl`)).status).toBe(404);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it('does what its servos are told, where it is asked to: free at home until a goal arms a joint, there at the speed given, free again when torque is written off', async () => {
    // Catches a Lamp that cannot be moved from a console, or that does not start from the pose it rests free in.
    vi.useFakeTimers();
    const lamp = lampStation(true);
    const stop = lamp.follow();
    const elbow = ARMS.lamp.motors.findIndex((motor) => motor.joint === 'elbow');

    vi.advanceTimersByTime(200);
    const rest = await servosOf(lamp);
    expect(rest.map((servo) => servo.torque)).toEqual([false, false, false, false, false]);
    expect(rest.map((servo) => servo.position)).toEqual(LAMP_HOME_TICKS);

    // A hundred ticks down, the way the elbow bends forward, at a hundred a second: about a second.
    const goal = LAMP_HOME_TICKS[elbow]! - 100;
    writeTo(lamp, elbow + 1, [0x2e, 100, 0], [0x29, 6], [0x2a, goal & 0xff, goal >> 8]);
    vi.advanceTimersByTime(500);
    const under = (await servosOf(lamp))[elbow]!;
    expect(under).toMatchObject({ torque: true, moving: true, goal });
    expect(under.position).toBeLessThan(LAMP_HOME_TICKS[elbow]! - 20);
    expect(under.position).toBeGreaterThan(goal + 20);
    expect(under.velocity).toBeLessThan(-80);
    vi.advanceTimersByTime(1500);
    const there = await servosOf(lamp);
    expect(there[elbow]).toMatchObject({ torque: true, moving: false, velocity: 0, position: goal });
    // No other joint was armed or moved.
    expect(there.filter((_, index) => index !== elbow).map((servo) => [servo.torque, servo.position])).toEqual(LAMP_HOME_TICKS.filter((_, index) => index !== elbow).map((position) => [false, position]));

    writeTo(lamp, elbow + 1, [0x28, 0]);
    vi.advanceTimersByTime(200);
    expect((await servosOf(lamp))[elbow]).toMatchObject({ torque: false, moving: false, position: goal });
    stop();
  });

  it('moves by itself gently and inside its limits, from home and back to it when its take is over', () => {
    // Catches a sway that leaves a joint's range, which a console draws stuck at the limit, and a Lamp left leaning
    // after a take: it then rests free somewhere a lamp does not stand.
    const motion = new ArmMotion(ARMS.lamp);
    const fps = 25;
    const positions = (since: number | null): number[] => motion.servos(since, 1 / fps, () => 0).map((servo) => servo.position);
    let before = positions(null);
    expect(before).toEqual(LAMP_HOME_TICKS);
    const furthest = LAMP_HOME_TICKS.map(() => 0);
    /** A frame on: no joint more than six ticks from where it was, which is under fourteen degrees a second. */
    const step = (since: number | null): void => {
      const now = positions(since);
      now.forEach((position, index) => {
        const motor = ARMS.lamp.motors[index]!;
        expect(position).toBeGreaterThan(motor.rangeMin + 100);
        expect(position).toBeLessThan(motor.rangeMax - 100);
        expect(Math.abs(position - before[index]!)).toBeLessThanOrEqual(6);
        furthest[index] = Math.max(furthest[index]!, Math.abs(position - LAMP_HOME_TICKS[index]!));
      });
      before = now;
    };

    // A take of 52 seconds begins at home and ends with the base at the end of its sway.
    for (let frame = 0; frame <= 52 * fps; frame += 1) {
      step(frame / fps);
    }
    // Every joint swayed: 24 degrees of the base, 5 of the shoulder, 10 of the elbow, 12 of the wrist, 14 of the head.
    expect(furthest).toEqual([273, 57, 114, 137, 160]);
    expect(Math.abs(before[0]! - LAMP_HOME_TICKS[0]!)).toBeGreaterThan(270);
    for (let frame = 0; frame < 4 * fps; frame += 1) {
      step(null);
    }
    expect(before).toEqual(LAMP_HOME_TICKS);
  });

  it('cannot be asked for as a queue of joints, and says what to set', () => {
    // Catches a Lamp station started without its bus: a console would show five servos of no robot it knows, and a
    // Lamp that never moves.
    expect(() => new RichStation(ARMS.lamp)).toThrow('set MOCK_ARM_SOURCE=bus with MOCK_ARM=lamp');
  });
});
