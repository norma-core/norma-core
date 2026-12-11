import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeServo, FULL_RANGE, servoNorm, servoRange, SMALLEST_REAL_RANGE } from './servo.ts';

/** One frame from a real station with five servo buses, as the client decoded it. */
const frame = JSON.parse(readFileSync(new URL('./fixtures/five-buses.json', import.meta.url), 'utf8')) as {
  entries: Array<{ type: string; data: { buses?: Array<{ bus: { portName: string }; motors: Array<{ id: number; state: string }> }> } | null }>;
};
const inference = frame.entries.find((entry) => entry.type === 'QDT_ST3215_INFERENCE')!.data!;
const motorsOf = (port: string) => inference.buses!.find((bus) => bus.bus.portName === port)!.motors;

/** A register table of the servo's size, with a 16-bit value written at an address. */
function table(words: Record<number, number> = {}, bytes: Record<number, number> = {}): Uint8Array {
  const data = new Uint8Array(0x47);
  for (const [address, value] of Object.entries(words)) {
    const at = Number(address);
    data[at] = value & 0xff;
    data[at + 1] = (value >> 8) & 0xff;
  }
  for (const [address, value] of Object.entries(bytes)) {
    data[Number(address)] = value;
  }
  return data;
}

describe('a servo\'s register table', () => {
  it('reads a real servo: where it is, how warm, and on what voltage', () => {
    // The adapter's first bus: eight motors on 12.1 V, warm from sitting on the bench.
    const motor = motorsOf('/dev/ttyACM4').find((entry) => entry.id === 4)!;
    expect(decodeServo(Buffer.from(motor.state, 'base64'))).toEqual({
      position: 3117,
      velocity: 0,
      current: 0,
      voltageDecivolts: 121,
      voltageMinDecivolts: 40,
      voltageMaxDecivolts: 140,
      temperatureC: 29,
      torque: false,
      moving: false,
      status: 0,
      goal: 0,
    });
  });

  it('carries the voltage that tells a leader from a follower', () => {
    const volts = (port: string) => motorsOf(port).map((motor) => decodeServo(Buffer.from(motor.state, 'base64'))!.voltageDecivolts);
    // A leader's servos run from 5 V and a follower's from 12 V; a loaded servo reads a tenth or two lower.
    expect(Math.max(...volts('/dev/ttyACM2'))).toBe(51);
    expect(Math.min(...volts('/dev/ttyACM0'))).toBe(120);
  });

  it('reads a position that runs backwards from a full turn, and a velocity that is negative', () => {
    const backwards = decodeServo(table({ [0x38]: 0x8000 | 100, [0x3a]: 0xfff0, [0x45]: 37, [0x2a]: 2048 }, { [0x28]: 1, [0x42]: 1 }))!;
    expect(backwards.position).toBe(3996);
    expect(backwards.velocity).toBe(-16);
    expect(backwards.current).toBe(37);
    expect(backwards.goal).toBe(2048);
    expect(backwards.torque).toBe(true);
    expect(backwards.moving).toBe(true);
  });

  it('does not read the goal-speed byte for moving, nor the byte before status for the status', () => {
    // 0x2E is goal speed's first byte; 0x42 is Moving.
    expect(decodeServo(table({}, { [0x2e]: 1, [0x42]: 0 }))!.moving).toBe(false);
    expect(decodeServo(table({}, { [0x42]: 1 }))!.moving).toBe(true);
    // 0x40 is not Status; 0x41 is.
    expect(decodeServo(table({}, { [0x40]: 9, [0x41]: 0 }))!.status).toBe(0);
    expect(decodeServo(table({}, { [0x41]: 9 }))!.status).toBe(9);
  });

  it('is nothing for a table too short to hold the last register read', () => {
    expect(decodeServo(new Uint8Array(0x46))).toBeNull();
    expect(decodeServo(new Uint8Array(0))).toBeNull();
  });
});

describe('a servo\'s range', () => {
  it('is the whole turn for a servo that reports its position as its limits', () => {
    expect(servoRange(2855, 2855)).toEqual({ ...FULL_RANGE, calibrated: false });
    // Read twice, an uncalibrated servo's two limits are a tick or two apart.
    expect(servoRange(3036, 3037)).toEqual({ ...FULL_RANGE, calibrated: false });
    expect(servoRange(undefined, undefined)).toEqual({ ...FULL_RANGE, calibrated: false });
  });

  it('is its own where it is a real range', () => {
    expect(servoRange(100, 3900)).toEqual({ min: 100, max: 3900, calibrated: true });
    expect(servoRange(0, SMALLEST_REAL_RANGE).calibrated).toBe(true);
  });

  it('places a position from 0 at the bottom of the range to 1 at the top', () => {
    expect(servoNorm(3117, servoRange(2855, 2855))).toBeCloseTo(3117 / 4095, 6);
    expect(servoNorm(2000, servoRange(1000, 3000))).toBe(0.5);
    // Past either end it stays at the end.
    expect(servoNorm(50, servoRange(1000, 3000))).toBe(0);
    expect(servoNorm(9999, servoRange(1000, 3000))).toBe(1);
  });
});
