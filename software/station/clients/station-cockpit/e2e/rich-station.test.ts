import { FakeSocket } from '@normacore/station-client/testing';
import { StationClient, extractSignals, normvla, st3215 } from '@normacore/station-client';
import { describe, expect, it } from 'vitest';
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
});
