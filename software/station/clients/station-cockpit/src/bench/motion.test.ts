import { describe, expect, it } from 'vitest';
import { commands, st3215 } from '@normacore/station-client';
import type { MotorFacts, StationFacts } from './facts.ts';
import {
  MOTION,
  moveMotor,
  releaseMotors,
  type MotionStation,
  type MotionTiming,
} from './motion.ts';

/** Fast enough to test with; the real times are a person's. */
const FAST: MotionTiming = { pollMs: 1, armMs: 50, writeMs: 1, settleMs: 500, holdMs: 50, releaseMs: 50, nudgeLimit: 3, travelScale: 0 };

/** For a station that reports as a real one does: a step is waited out as a servo's would be. */
const PACED: MotionTiming = { ...FAST, armMs: 500, settleMs: 3000, holdMs: 200, travelScale: 1 };

interface SimMotor {
  id: number;
  position: number;
  goal: number;
  torque: boolean;
  torqueLimit: number;
  speed: number;
  acceleration: number;
  rangeMin: number;
  rangeMax: number;
  calibrated: boolean;
  shortfall: number;
  status: number;
  temperatureC: number;
  voltageDecivolts: number;
  voltageMinDecivolts: number | null;
  voltageMaxDecivolts: number | null;
  current: number;
  moving: boolean;
}

function motor(overrides: Partial<SimMotor> = {}): SimMotor {
  return {
    id: 1,
    position: 2000,
    goal: 2000,
    torque: false,
    torqueLimit: 1000,
    speed: 0,
    acceleration: 0,
    rangeMin: 1000,
    rangeMax: 3000,
    calibrated: true,
    shortfall: 6,
    status: 0,
    temperatureC: 34,
    voltageDecivolts: 120,
    voltageMinDecivolts: null,
    voltageMaxDecivolts: null,
    current: 50,
    moving: false,
    ...overrides,
  };
}

/** A station with one bus and the motors given; it applies the writes it is sent as a servo would, and records them. */
class FakeStation implements MotionStation {
  readonly writes: { motor: number; address: number; value: Uint8Array }[] = [];
  readonly motors: Map<number, SimMotor>;
  motion = true;
  connected = true;
  /** A motor that moves this far when another is driven, to test the report of free joints. */
  companionDrift: { motor: number; ticks: number } | null = null;
  private drifted = false;
  /** Jump this far when the arming goal is written, as a servo that cannot hold the pose at the limit would. */
  jumpOnArm = 0;
  /**
   * Where set, the station reports as a real one does: a new frame every `frameMs`, the same frame read until then,
   * and a servo that begins to move `startMs` after its goal is written and goes `ticksPerFrame` a frame. Unset, every
   * read is a new frame and a servo is where its goal sends it at once.
   */
  paced: { frameMs: number; startMs: number; ticksPerFrame: number } | null = null;
  private frame = 0;
  /** After the first goal past the arming one, the driven motor reads these values for this many frames, as a bus that misreads a register does. */
  glitch: { temperatureC?: number; voltageDecivolts?: number; frames: number } | null = null;
  private glitchLeft = 0;
  private glitchMotor: number | null = null;
  private glitchArmed = false;
  /** After the first goal past the arming one, the station's frames are late by `ageMs` for this many reads. */
  late: { ageMs: number; reads: number } | null = null;
  private lateLeft = 0;
  private lateNow = false;
  private lateArmed = false;
  private shown: { facts: StationFacts; at: number } | null = null;
  private readonly starts = new Map<number, number>();

  constructor(motors: SimMotor[]) {
    this.motors = new Map(motors.map((entry) => [entry.id, entry]));
  }

  facts(): StationFacts {
    if (!this.paced) {
      this.frame += 1;
      return this.report();
    }
    const now = Date.now();
    if (!this.shown || now - this.shown.at >= this.paced.frameMs) {
      this.travel(now);
      this.frame += 1;
      this.shown = { facts: this.report(), at: now };
    }
    return this.shown.facts;
  }

  /** A paced servo's way to its goal, one frame of it: short of the goal by its shortfall, as a P-control leaves it. */
  private travel(now: number): void {
    for (const entry of this.motors.values()) {
      entry.moving = false;
      const start = this.starts.get(entry.id);
      if (start === undefined || now < start) {
        continue;
      }
      const direction = Math.sign(entry.goal - entry.position);
      const aim = direction > 0 ? entry.goal - entry.shortfall : entry.goal + entry.shortfall;
      const left = (aim - entry.position) * direction;
      if (direction === 0 || left <= 0) {
        this.starts.delete(entry.id);
        continue;
      }
      entry.position += direction * Math.min(left, this.paced!.ticksPerFrame);
      entry.moving = true;
    }
  }

  private report(): StationFacts {
    const misread = this.glitchLeft > 0 ? this.glitchMotor : null;
    if (misread !== null) {
      this.glitchLeft -= 1;
    }
    const motors: MotorFacts[] = [...this.motors.values()].map((entry) => ({
      id: entry.id,
      range: { min: entry.rangeMin, max: entry.rangeMax, calibrated: entry.calibrated },
      live: {
        position: entry.position,
        velocity: 0,
        current: entry.current,
        voltageDecivolts: entry.id === misread ? (this.glitch?.voltageDecivolts ?? entry.voltageDecivolts) : entry.voltageDecivolts,
        voltageMinDecivolts: entry.voltageMinDecivolts,
        voltageMaxDecivolts: entry.voltageMaxDecivolts,
        temperatureC: entry.id === misread ? (this.glitch?.temperatureC ?? entry.temperatureC) : entry.temperatureC,
        torque: entry.torque,
        moving: entry.moving,
        status: entry.status,
        goal: entry.goal,
      },
      ageMs: 0,
      error: null,
    }));
    return {
      frameId: String(this.frame),
      timeMs: Date.now(),
      servoDevices: [
        {
          id: 'st3215',
          buses: [
            {
              key: 'SER|/dev/ttyACM0',
              device: 'st3215',
              port: '/dev/ttyACM0',
              adapter: 'SER',
              vid: null,
              pid: null,
              baud: null,
              product: null,
              motors,
              listed: motors.map((entry) => entry.id),
              voltageDecivolts: 120,
            },
          ],
        },
      ],
      jointQueues: [],
      mirroring: [],
      cameras: [],
      queues: [{ id: '/ns/st3215/inference', type: 'QDT_ST3215_INFERENCE', state: 'read', error: null }],
    };
  }

  live(): boolean {
    this.lateNow = this.lateLeft > 0;
    if (this.lateNow) {
      this.lateLeft -= 1;
      return false;
    }
    return this.connected;
  }

  frameAgeMs(): number | null {
    return this.lateNow && this.late ? this.late.ageMs : 0;
  }

  allowed(): boolean {
    return this.motion;
  }

  async enqueue(_queueId: string, packets: readonly Uint8Array[]): Promise<Uint8Array[]> {
    for (const packet of packets) {
      const pack = commands.StationCommandsPack.decode(packet);
      for (const command of pack.commands) {
        if (!(command.body instanceof Uint8Array)) {
          continue;
        }
        const body = st3215.Command.decode(command.body);
        const write = body.write;
        if (!write || write.motorId === null || write.motorId === undefined || write.address === null || write.address === undefined || !(write.value instanceof Uint8Array)) {
          continue;
        }
        this.apply(write.motorId, write.address, write.value);
      }
    }
    return [Uint8Array.from([1])];
  }

  private apply(id: number, address: number, value: Uint8Array): void {
    const target = this.motors.get(id);
    if (!target) {
      return;
    }
    const word = value.length >= 2 ? value[0]! | (value[1]! << 8) : value[0]!;
    this.writes.push({ motor: id, address, value });
    switch (address) {
      case 0x2e:
        target.speed = word;
        break;
      case 0x29:
        target.acceleration = value[0]!;
        break;
      case 0x30:
        target.torqueLimit = word;
        break;
      case 0x28:
        target.torque = word !== 0;
        break;
      case 0x2a: {
        const goal = word & 0xfff;
        const arming = !target.torque;
        target.goal = goal;
        target.torque = true;
        if (!arming && this.glitch && !this.glitchArmed) {
          this.glitchArmed = true;
          this.glitchLeft = this.glitch.frames;
          this.glitchMotor = id;
        }
        if (!arming && this.late && !this.lateArmed) {
          this.lateArmed = true;
          this.lateLeft = this.late.reads;
        }
        if (arming && this.jumpOnArm !== 0) {
          target.position = Math.max(0, Math.min(4095, target.position + this.jumpOnArm));
          this.jumpOnArm = 0;
        } else if (this.paced) {
          this.starts.set(id, Date.now() + this.paced.startMs);
        } else if (goal !== target.position) {
          const direction = Math.sign(goal - target.position);
          target.position = direction > 0
            ? Math.max(target.position, goal - target.shortfall)
            : Math.min(target.position, goal + target.shortfall);
        }
        if (this.companionDrift && this.companionDrift.motor !== id && !this.drifted) {
          const companion = this.motors.get(this.companionDrift.motor);
          if (companion) {
            companion.position = Math.max(0, Math.min(4095, companion.position + this.companionDrift.ticks));
            this.drifted = true;
          }
        }
        break;
      }
      default:
        break;
    }
  }
}

const at = (words: Uint8Array[]): number[] => words.map((value) => value[0]! | ((value[1] ?? 0) << 8));
const goals = (station: FakeStation): number[] => at(station.writes.filter((write) => write.address === 0x2a).map((write) => write.value));

describe('moving one servo', () => {
  it('moves a little, nudges the shortfall, and leaves the joint holding at the pose it reached', async () => {
    const station = new FakeStation([motor()]);
    const outcome = await moveMotor(station, { bus: 'SER', motor: 1, by: 10, speed: 80, acceleration: 6, torque: 300 }, FAST);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) {
      return;
    }
    expect(outcome.result).toMatchObject({ from: 2000, to: 2010, settled: 2010, holding: true, nudges: 1, range: [1000, 3000] });
    expect(outcome.result.said).toContain('holding with torque on');
    // Speed, acceleration and torque limit first, then the measured pose as the goal,
    // then the target, then the residual beyond it, then the pose it reached.
    expect(at(station.writes.filter((write) => write.address === 0x2a).map((write) => write.value))).toEqual([2000, 2010, 2016, 2010]);
    expect(at(station.writes.filter((write) => write.address === 0x2e).map((write) => write.value))).toEqual([80]);
    expect(at(station.writes.filter((write) => write.address === 0x30).map((write) => write.value))).toEqual([300]);
    expect(station.motors.get(1)!.torque).toBe(true);
  });

  it('does not take a joint that has yet to start for one that stopped, on a station that reports a few times a second', async () => {
    // A frame every 20 ms, read on every 1 ms poll; the servo begins 60 ms after its goal (three frames that still
    // read where it was) and goes 2 ticks a frame. 16 ticks at 150 steps a second and an acceleration of 20 may take
    // up to 257 ms (travelMs). Taken for stopped on the same frame read again, or on frames before the step could
    // have been travelled, the joint was nudged a whole step past its mark.
    const station = new FakeStation([motor({ shortfall: 0 })]);
    station.paced = { frameMs: 20, startMs: 60, ticksPerFrame: 2 };
    const outcome = await moveMotor(station, { bus: 'SER', motor: 1, by: 16, speed: 150, acceleration: 20, torque: 300 }, PACED);

    expect(outcome.ok, JSON.stringify(outcome)).toBe(true);
    if (!outcome.ok) {
      return;
    }
    expect(outcome.result).toMatchObject({ from: 2000, to: 2016, settled: 2016, nudges: 0 });
    expect(goals(station)).toEqual([2000, 2016, 2016]);
  });

  it('nudges a slow servo out of its shortfall without asking past the guard', async () => {
    const station = new FakeStation([motor()]);
    station.paced = { frameMs: 20, startMs: 60, ticksPerFrame: 2 };
    const outcome = await moveMotor(station, { bus: 'SER', motor: 1, by: 16, speed: 150, acceleration: 20, torque: 300 }, PACED);

    expect(outcome.ok, JSON.stringify(outcome)).toBe(true);
    if (!outcome.ok) {
      return;
    }
    expect(outcome.result).toMatchObject({ settled: 2016, nudges: 1 });
    expect(goals(station)).toEqual([2000, 2016, 2022, 2016]);
    expect(Math.max(...goals(station))).toBeLessThanOrEqual(2016 + MOTION.passTicks);
  });

  it('closes a shortfall larger than one nudge a few ticks at a time', async () => {
    // A joint that stops 12 short under its load: each nudge asks at most 6 beyond the goal before it.
    const station = new FakeStation([motor({ shortfall: 12 })]);
    const outcome = await moveMotor(station, { bus: 'SER', motor: 1, by: 20 }, FAST);

    expect(outcome).toMatchObject({ ok: true, result: { settled: 2020, nudges: 2 } });
    expect(goals(station)).toEqual([2000, 2020, 2026, 2032, 2020]);
  });

  it('goes on through a temperature or a voltage misread on one frame', async () => {
    // A lamp servo at 34 C read 62 C for one frame, and the move was stopped for it.
    const hot = new FakeStation([motor()]);
    hot.glitch = { temperatureC: 62, frames: 1 };
    expect(await moveMotor(hot, { bus: 'SER', motor: 1, by: 10 }, FAST)).toMatchObject({ ok: true, result: { settled: 2010 } });

    const sagging = new FakeStation([motor()]);
    sagging.glitch = { voltageDecivolts: 80, frames: 1 };
    expect(await moveMotor(sagging, { bus: 'SER', motor: 1, by: 10 }, FAST)).toMatchObject({ ok: true, result: { settled: 2010 } });
  });

  it('stops for a temperature past the guard on two frames in a row, and holds where it is', async () => {
    const station = new FakeStation([motor()]);
    station.glitch = { temperatureC: 62, frames: 50 };
    const outcome = await moveMotor(station, { bus: 'SER', motor: 1, by: 10 }, FAST);
    expect(outcome).toMatchObject({ ok: false, problem: expect.stringContaining('62 C, on 2 frames in a row'), holding: { motor: 1 } });
  });

  it('waits for a station a moment late, and stops for one gone quiet', async () => {
    const late = new FakeStation([motor()]);
    late.late = { ageMs: 2000, reads: 5 };
    expect(await moveMotor(late, { bus: 'SER', motor: 1, by: 10 }, FAST)).toMatchObject({ ok: true, result: { settled: 2010 } });

    const quiet = new FakeStation([motor()]);
    quiet.late = { ageMs: MOTION.quietMs + 1000, reads: 1000 };
    expect(await moveMotor(quiet, { bus: 'SER', motor: 1, by: 10 }, FAST)).toMatchObject({ ok: false, problem: expect.stringContaining('stopped answering: no frame for 4000 ms') });
  });

  it('refuses a step beyond the bound, and one outside the calibrated range', async () => {
    const station = new FakeStation([motor()]);
    const tooFar = await moveMotor(station, { bus: 'SER', motor: 1, by: MOTION.mostTicks + 1 }, FAST);
    expect(tooFar, JSON.stringify(tooFar)).toMatchObject({ ok: false, problem: expect.stringContaining('64') });

    const atEdge = new FakeStation([motor({ position: 2990, goal: 2990 })]);
    const outside = await moveMotor(atEdge, { bus: 'SER', motor: 1, to: 2995 }, FAST);
    expect(outside).toMatchObject({ ok: false, problem: expect.stringContaining('calibrated range') });

    const both = await moveMotor(station, { bus: 'SER', motor: 1, to: 2000, by: 1 }, FAST);
    expect(both).toMatchObject({ ok: false, problem: expect.stringContaining('cannot both') });

    const neither = await moveMotor(station, { bus: 'SER', motor: 1 }, FAST);
    expect(neither).toMatchObject({ ok: false, problem: expect.stringContaining('"to"') });
    expect(station.writes).toEqual([]);
  });

  it('refuses an uncalibrated joint, a fault, a cold bus and a hot motor before writing anything', async () => {
    const cases = [
      motor({ calibrated: false }),
      motor({ status: 4 }),
      motor({ voltageDecivolts: 105 }),
      motor({ temperatureC: 60 }),
    ];
    for (const entry of cases) {
      const station = new FakeStation([entry]);
      // oxlint-disable-next-line no-await-in-loop
      const outcome = await moveMotor(station, { bus: 'SER', motor: 1, by: 10 }, FAST);
      expect(outcome.ok, JSON.stringify(entry)).toBe(false);
      expect(station.writes).toEqual([]);
    }
  });

  it('lets a 5 V leader bus move at its own floor, and refuses a sagging 12 V one', async () => {
    // A leader reads 5.1 V and is configured for no more than 12 V: 4.5 V is its floor.
    const leader = new FakeStation([motor({ voltageDecivolts: 51, voltageMinDecivolts: 40, voltageMaxDecivolts: 120 })]);
    const there = await moveMotor(leader, { bus: 'SER', motor: 1, to: 2000 }, FAST);
    expect(there.ok, JSON.stringify(there)).toBe(true);

    // A 12 V servo configured for 14 V is not a leader because its bus has sagged below 9 V.
    const sagging = new FakeStation([motor({ voltageDecivolts: 80, voltageMinDecivolts: 40, voltageMaxDecivolts: 140 })]);
    const refused = await moveMotor(sagging, { bus: 'SER', motor: 1, by: 10 }, FAST);
    expect(refused).toMatchObject({ ok: false, problem: expect.stringContaining('below its floor of 11.0 V') });
    expect(sagging.writes).toEqual([]);

    // A servo configured for a higher minimum than its class floor keeps its own.
    const fussy = new FakeStation([motor({ voltageDecivolts: 51, voltageMinDecivolts: 60, voltageMaxDecivolts: 120 })]);
    expect(await moveMotor(fussy, { bus: 'SER', motor: 1, by: 10 }, FAST)).toMatchObject({
      ok: false,
      problem: expect.stringContaining('below its floor of 6.0 V'),
    });
  });

  it('walks a joint outside its range toward the range, and refuses to walk it further out', async () => {
    const station = new FakeStation([motor({ position: 2313, goal: 2313, rangeMin: 1422, rangeMax: 2219, shortfall: 0 })]);
    const toward = await moveMotor(station, { bus: 'SER', motor: 1, by: -64 }, FAST);
    expect(toward.ok, JSON.stringify(toward)).toBe(true);
    if (toward.ok) {
      expect(toward.result).toMatchObject({ from: 2313, settled: 2249, outside: true });
    }

    const awayStation = new FakeStation([motor({ position: 2313, goal: 2313, rangeMin: 1422, rangeMax: 2219 })]);
    const away = await moveMotor(awayStation, { bus: 'SER', motor: 1, by: 10 }, FAST);
    expect(away).toMatchObject({ ok: false, problem: expect.stringContaining('toward the range') });
    expect(awayStation.writes).toEqual([]);
  });

  it('stops and holds when the joint jumps as torque comes on', async () => {
    const station = new FakeStation([motor()]);
    station.jumpOnArm = 10;
    const outcome = await moveMotor(station, { bus: 'SER', motor: 1, by: 10 }, FAST);
    expect(outcome).toMatchObject({ ok: false, problem: expect.stringContaining('when torque came on'), holding: { motor: 1, position: 2010 } });
    // The last goal write is the pose it stopped in, not the target.
    expect(at(station.writes.filter((write) => write.address === 0x2a).map((write) => write.value)).at(-1)).toBe(2010);
  });

  it('names another motor that moved while this one was driven', async () => {
    const station = new FakeStation([motor(), motor({ id: 2, position: 2100, goal: 2100 })]);
    station.companionDrift = { motor: 2, ticks: 30 };
    const outcome = await moveMotor(station, { bus: 'SER', motor: 1, by: 10 }, FAST);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.otherMoved).toEqual([{ id: 2, from: 2100, to: 2130 }]);
      expect(outcome.result.said).toContain('also moved');
    }
  });

  it('refuses when motion is off or the station is not live', async () => {
    const off = new FakeStation([motor()]);
    off.motion = false;
    expect(await moveMotor(off, { bus: 'SER', motor: 1, by: 10 }, FAST)).toMatchObject({ ok: false, problem: expect.stringContaining('motion is not allowed') });

    const down = new FakeStation([motor()]);
    down.connected = false;
    expect(await moveMotor(down, { bus: 'SER', motor: 1, by: 10 }, FAST)).toMatchObject({ ok: false, problem: expect.stringContaining('not connected') });
    expect(off.writes).toEqual([]);
    expect(down.writes).toEqual([]);
  });

  it('is already there when the target is the pose it holds, and writes nothing', async () => {
    const station = new FakeStation([motor({ torque: true })]);
    const outcome = await moveMotor(station, { bus: 'SER', motor: 1, to: 2000 }, FAST);
    expect(outcome).toMatchObject({ ok: true, result: { settled: 2000, holding: true, nudges: 0 } });
    expect(station.writes).toEqual([]);
  });
});

describe('letting go', () => {
  it('releases a held motor at the pose it holds, and leaves a free motor alone', async () => {
    const station = new FakeStation([motor({ position: 2048, goal: 2048, torque: true }), motor({ id: 2, position: 2100, goal: 2100 })]);
    const outcome = await releaseMotors(station, { bus: 'SER' }, FAST);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.motors).toEqual([
        expect.objectContaining({ id: 1, from: 2048, after: 2048, torque: false, moved: 0 }),
        expect.objectContaining({ id: 2, from: 2100, after: 2100, torque: false, moved: 0 }),
      ]);
    }
    expect(station.motors.get(1)!.torque).toBe(false);
    // The held motor got a goal at its pose and torque off; the free one got nothing, since a goal write would arm it.
    expect(station.writes.map((write) => [write.motor, write.address])).toEqual([
      [1, 0x2a],
      [1, 0x28],
    ]);
  });

  it('refuses when motion is off', async () => {
    const station = new FakeStation([motor({ torque: true })]);
    station.motion = false;
    expect(await releaseMotors(station, { bus: 'SER' }, FAST)).toMatchObject({ ok: false, problem: expect.stringContaining('motion is not allowed') });
    expect(station.writes).toEqual([]);
  });
});
