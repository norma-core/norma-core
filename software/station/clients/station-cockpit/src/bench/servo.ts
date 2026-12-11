/**
 * One ST3215 servo as the station reports it. A motor's state is the servo's
 * own register table, read from address 0: one byte per register. The
 * registers read here are the ones the web viewer reads, and the units are the
 * servo's.
 */

/** A whole register table, from address 0 to the last register read. */
export const SERVO_TABLE_BYTES = 0x47;
const TORQUE_ENABLE = 0x28;
const MOVING = 0x42;
const GOAL_POSITION = 0x2a;
const PRESENT_POSITION = 0x38;
const PRESENT_VELOCITY = 0x3a;
const PRESENT_VOLTAGE = 0x3e;
const PRESENT_TEMPERATURE = 0x3f;
const STATUS = 0x41;
const PRESENT_CURRENT = 0x45;
// The voltage the servo is configured for, in its EEPROM: the servo's own
// low and high limits, in tenths of a volt. A zero is a limit never set.
const MAX_VOLTAGE = 0x0e;
const MIN_VOLTAGE = 0x0f;

/** One turn of a servo, in its own ticks. */
export const FULL_RANGE = { min: 0, max: 4095 } as const;
/**
 * The ticks a servo counts in one turn: 4,096. Every bus the console reads is
 * of ST3215 servos and no reading says a servo's model, so one number stands
 * for them all; a station that came to report models would have one a model.
 */
export const TICKS_A_TURN = FULL_RANGE.max - FULL_RANGE.min + 1;
/**
 * A range narrower than this is no range: a servo that was never calibrated
 * reports its own position as both its limits, a tick or two apart as it is
 * read. The viewer looks for the two being equal; a real range is thousands of
 * ticks wide, so anything this narrow is taken the same way.
 */
export const SMALLEST_REAL_RANGE = 32;

export interface ServoState {
  /** Where the servo is around its turn, in ticks. */
  position: number;
  /** How fast it turns, in the servo's units; negative one way. */
  velocity: number;
  /** The current it draws, in the servo's units. */
  current: number;
  /** The voltage on the bus, in tenths of a volt. */
  voltageDecivolts: number;
  /** The lowest voltage the servo is configured for, in tenths of a volt; null where it was never set. */
  voltageMinDecivolts: number | null;
  /** The highest voltage the servo is configured for, in tenths of a volt; null where it was never set. */
  voltageMaxDecivolts: number | null;
  temperatureC: number;
  /** Whether the servo holds its place. Off, a hand can move it, and its position still reads. */
  torque: boolean;
  moving: boolean;
  /** The servo's status byte. */
  status: number;
  /** Where the servo was last told to go, in ticks. */
  goal: number;
}

/** Reads a servo's register table. Null for a table too short to hold what is read. */
export function decodeServo(table: Uint8Array): ServoState | null {
  if (table.length < PRESENT_CURRENT + 2) {
    return null;
  }
  const word = (address: number): number => table[address]! | (table[address + 1]! << 8);
  const read = word(PRESENT_POSITION);
  // Twelve bits of position. The top bit set means the count runs backwards from a full turn.
  const position = read & 0x8000 ? (4096 - (read & 0xfff)) & 0xfff : read & 0xfff;
  const turning = word(PRESENT_VELOCITY);
  return {
    position,
    velocity: turning > 0x7fff ? turning - 0x10000 : turning,
    current: word(PRESENT_CURRENT),
    voltageDecivolts: table[PRESENT_VOLTAGE]!,
    voltageMinDecivolts: table[MIN_VOLTAGE] === 0 ? null : table[MIN_VOLTAGE]!,
    voltageMaxDecivolts: table[MAX_VOLTAGE] === 0 ? null : table[MAX_VOLTAGE]!,
    temperatureC: table[PRESENT_TEMPERATURE]!,
    torque: table[TORQUE_ENABLE] !== 0,
    moving: table[MOVING] !== 0,
    status: table[STATUS]!,
    goal: word(GOAL_POSITION) & 0xfff,
  };
}

export interface ServoRange {
  min: number;
  max: number;
  /** False where the servo's own limits are no use and the whole turn is taken as its range. */
  calibrated: boolean;
}

/** The range a servo runs over: its own, where it has one, or the whole turn. */
export function servoRange(rangeMin: number | null | undefined, rangeMax: number | null | undefined): ServoRange {
  const min = rangeMin ?? 0;
  const max = rangeMax ?? 0;
  return max - min < SMALLEST_REAL_RANGE ? { ...FULL_RANGE, calibrated: false } : { min, max, calibrated: true };
}

/** A servo's place as a number from 0, at the bottom of its range, to 1 at the top. */
export function servoNorm(position: number, range: ServoRange): number {
  const span = range.max - range.min;
  return span <= 0 ? 0 : Math.min(1, Math.max(0, (position - range.min) / span));
}
