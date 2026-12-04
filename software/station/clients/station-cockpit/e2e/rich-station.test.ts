import { FakeSocket } from '@normacore/station-client/testing';
import { StationClient, commands, drivers, extractSignals, normfs, normvla, st3215, wifi_lamp } from '@normacore/station-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFacts } from '../src/bench/facts.ts';
import { lampCommandsQueue, lightPack } from '../src/bench/lamp.ts';
import { decodeServo, servoNorm, servoRange } from '../src/bench/servo.ts';
import { RichStation } from './rich-station.js';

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

/** The rich sample station is what the design boards are judged on: it has to read through the real client without a fault, and its arm has to be a real one. */
describe('the rich sample station', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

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
    const servos = async (): Promise<Array<NonNullable<ReturnType<typeof decodeServo>>>> => {
      const frame = await firstFrameOf(rich);
      const bus = (frame.entries.find((entry) => entry.queueId === 'st3215/inference')!.data as st3215.InferenceState).buses![0]!;
      return bus.motors!.map((motor) => decodeServo(motor.state as Uint8Array)!);
    };
    /** Register writes to motor 5, as the console packs them for the station's commands queue. */
    const write = (...writes: Array<[address: number, ...value: number[]]>): void => {
      const pack = commands.StationCommandsPack.encode({
        commands: writes.map(([address, ...value]) => ({
          type: drivers.StationCommandType.STC_ST3215_COMMAND,
          body: st3215.Command.encode({ targetBusSerial: 'usb-serial-A', write: { motorId: 5, address, value: Uint8Array.from(value) } }).finish(),
        })),
      }).finish();
      rich.command(Uint8Array.from(normfs.ClientRequest.encode(normfs.ClientRequest.fromObject({ write: { writeId: 1, queueId: 'commands', packets: [Uint8Array.from(pack)] } })).finish()));
    };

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
