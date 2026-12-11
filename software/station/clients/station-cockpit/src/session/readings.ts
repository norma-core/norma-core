import { drivers, extractSignals, pickSignal, type Signal } from '@normacore/station-client';
import { deviceOf } from '../bench/facts.ts';
import { decodeServo, servoNorm, servoRange, type ServoRange, type ServoState } from '../bench/servo.ts';
import { DOGZILLA_SERVOS, GRIPPER_SERVO_INDEX } from '../robot/devices.mjs';

/**
 * How the payloads of the station's queues are turned into signals. Most are
 * read leaf by leaf, wherever a number is (`extractSignals`, in the client).
 * A servo bus is read by what it holds: its motors, each with its register
 * table. The station lists a bus's motors in the order it found them, which
 * is no order, and its buses in an order that changes from one frame to the
 * next, so a servo's reading is named by its bus, its id and the register
 * read, and keeps that name whatever the order.
 */

/** The queue a station reports its ST3215 servo buses on. */
const SERVO_QUEUE: number = drivers.QueueDataType.QDT_ST3215_INFERENCE;
/** The queue a station reports its Yahboom DOGZILLA devices on. */
const DOGZILLA_QUEUE: number = drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE;

/** What is read off a DOGZILLA device, by name. */
export type DogzillaField = 'angle' | 'position' | 'gripper' | 'battery' | 'roll' | 'pitch' | 'yaw';

/** What is read off a servo, by name. */
export const SERVO_FIELDS = ['position', 'place', 'goal', 'speed', 'current', 'voltage', 'temperature'] as const;

export type ServoField = (typeof SERVO_FIELDS)[number];

/** The unit each is read in; nothing where the servo's own count is the unit. */
export const SERVO_UNITS: Readonly<Record<ServoField, string>> = {
  /** Where the servo is around its turn, in its own ticks. */
  position: 'ticks',
  /** The same, from 0 at the bottom of its range to 1 at the top. */
  place: '',
  /** Where it was last told to go, in ticks. */
  goal: 'ticks',
  /** How fast it is turning, in the servo's own units; negative one way. */
  speed: '',
  /** The current it draws. */
  current: 'mA',
  /** The voltage on its bus. */
  voltage: 'V',
  temperature: '°C',
};

/** A number the station reports, and where to find it again in the payload it came from. */
export interface Reading extends Signal {
  /** A name to show it by where its path is not one a person reads; a servo's, say. */
  label?: string;
  /** The unit it is in, where it has one. */
  unit?: string;
  /** A servo's register, read off its bus: such a signal is one device's detail, and is not picked for a lane by itself. */
  servo?: { bus: string; motor: number; field: ServoField };
  /** A DOGZILLA reading, keyed by port so device list order never matters. */
  dogzilla?: { port: string; field: DogzillaField; servo?: number };
}

type Record_ = Record<string, unknown>;

function record(value: unknown): Record_ {
  return typeof value === 'object' && value !== null ? (value as Record_) : {};
}

/** What a bus goes by, as the bench knows it: its adapter and its port. */
function busKey(info: Record_, device: string): string {
  const adapter = typeof info.serialNumber === 'string' && info.serialNumber !== '' ? info.serialNumber : null;
  const port = typeof info.portName === 'string' ? info.portName : '';
  return `${adapter ?? device}|${port}`;
}

/** The port's own name, without the directory it stands in: `/dev/ttyACM0` is `ttyACM0`. */
function portName(port: string): string {
  return port.slice(port.lastIndexOf('/') + 1);
}

/** One field of a servo's state, in the unit it is read in. */
function valueOf(state: ServoState, range: ServoRange, field: ServoField): number {
  switch (field) {
    case 'position':
      return state.position;
    case 'place':
      return servoNorm(state.position, range);
    case 'goal':
      return state.goal;
    case 'speed':
      return state.velocity;
    case 'current':
      return state.current;
    case 'voltage':
      return state.voltageDecivolts / 10;
    case 'temperature':
      return state.temperatureC;
  }
}

/** Every reading on a servo bus's queue: each motor's registers, each under its own name. */
function servoReadings(queueId: string, data: unknown): Reading[] {
  const device = deviceOf(queueId);
  const readings: Reading[] = [];
  for (const raw of Array.isArray(record(data).buses) ? (record(data).buses as unknown[]) : []) {
    const bus = record(raw);
    const key = busKey(record(bus.bus), device);
    const port = typeof record(bus.bus).portName === 'string' ? portName(record(bus.bus).portName as string) : device;
    for (const rawMotor of Array.isArray(bus.motors) ? (bus.motors as unknown[]) : []) {
      const motor = record(rawMotor);
      const id = typeof motor.id === 'number' ? motor.id : Number.NaN;
      const state = motor.state instanceof Uint8Array ? decodeServo(motor.state) : null;
      // Nothing is read off a motor that is not there, or whose table did not arrive whole.
      if (!state || !Number.isInteger(id)) {
        continue;
      }
      const range = servoRange(typeof motor.rangeMin === 'number' ? motor.rangeMin : null, typeof motor.rangeMax === 'number' ? motor.rangeMax : null);
      for (const field of SERVO_FIELDS) {
        readings.push({
          path: `buses[${key}].motors[${id}].${field}`,
          value: valueOf(state, range, field),
          label: `${port} · ${id} · ${field}`,
          unit: SERVO_UNITS[field] || undefined,
          servo: { bus: key, motor: id, field },
        });
      }
    }
  }
  return readings;
}

/** The value of one servo reading in a payload, by its path; null where the bus, the motor or the table is not there. */
function pickServo(data: unknown, queueId: string, path: string): number | null {
  const found = /^buses\[(.+)\]\.motors\[(\d+)\]\.(\w+)$/.exec(path);
  if (!found) {
    return null;
  }
  const field = found[3] as ServoField;
  if (!SERVO_FIELDS.includes(field)) {
    return null;
  }
  const device = deviceOf(queueId);
  for (const raw of Array.isArray(record(data).buses) ? (record(data).buses as unknown[]) : []) {
    const bus = record(raw);
    if (busKey(record(bus.bus), device) !== found[1]) {
      continue;
    }
    for (const rawMotor of Array.isArray(bus.motors) ? (bus.motors as unknown[]) : []) {
      const motor = record(rawMotor);
      if (motor.id !== Number(found[2])) {
        continue;
      }
      const state = motor.state instanceof Uint8Array ? decodeServo(motor.state) : null;
      if (!state) {
        return null;
      }
      const range = servoRange(typeof motor.rangeMin === 'number' ? motor.rangeMin : null, typeof motor.rangeMax === 'number' ? motor.rangeMax : null);
      return valueOf(state, range, field);
    }
  }
  return null;
}

/** Every reading on a DOGZILLA inference queue: each device keyed by port, with joint angles/positions, gripper, battery and attitude. */
function dogzillaReadings(data: unknown): Reading[] {
  const readings: Reading[] = [];
  for (const raw of Array.isArray(record(data).devices) ? (record(data).devices as unknown[]) : []) {
    const entry = record(raw);
    const info = record(entry.device);
    const status = record(entry.status);
    const port = typeof info.portName === 'string' && info.portName !== '' ? info.portName : null;
    if (port === null || !entry.status) {
      continue;
    }
    const short = portName(port);
    const angles = Array.isArray(status.servoAngles) ? (status.servoAngles as unknown[]) : [];
    const positions = Array.isArray(status.servoPositions) ? (status.servoPositions as unknown[]) : [];
    for (const servo of DOGZILLA_SERVOS) {
      const pos = positions[servo.index];
      if (servo.index === GRIPPER_SERVO_INDEX) {
        if (typeof pos === 'number' && Number.isFinite(pos)) {
          readings.push({
            path: `devices[${port}].gripper`,
            value: pos,
            label: `${short} · gripper`,
            dogzilla: { port, field: 'gripper', servo: servo.id },
          });
        }
        continue;
      }
      const angle = angles[servo.index];
      if (typeof angle === 'number' && Number.isFinite(angle)) {
        readings.push({
          path: `devices[${port}].servos[${servo.id}].angle`,
          value: angle,
          label: `${short} ${servo.label} · angle`,
          unit: '°',
          dogzilla: { port, field: 'angle', servo: servo.id },
        });
      }
      if (typeof pos === 'number' && Number.isFinite(pos)) {
        readings.push({
          path: `devices[${port}].servos[${servo.id}].position`,
          value: pos,
          label: `${short} ${servo.label} · position`,
          dogzilla: { port, field: 'position', servo: servo.id },
        });
      }
    }
    if (typeof status.batteryLevel === 'number' && Number.isFinite(status.batteryLevel)) {
      readings.push({
        path: `devices[${port}].battery`,
        value: status.batteryLevel,
        label: `${short} · battery`,
        unit: '%',
        dogzilla: { port, field: 'battery' },
      });
    }
    const orientation = record(status.orientation);
    if (status.orientation) {
      for (const axis of ['roll', 'pitch', 'yaw'] as const) {
        const val = orientation[axis];
        if (typeof val === 'number' && Number.isFinite(val)) {
          readings.push({
            path: `devices[${port}].${axis}`,
            value: val,
            label: `${short} · ${axis}`,
            unit: '°',
            dogzilla: { port, field: axis },
          });
        }
      }
    }
  }
  return readings;
}

/** The value of one DOGZILLA reading in a payload, by its port-keyed path; null where absent. */
function pickDogzilla(data: unknown, path: string): number | null {
  const found = /^devices\[(.+)\]\.(?:servos\[(\d+)\]\.(angle|position)|(gripper|battery|roll|pitch|yaw))$/.exec(path);
  if (!found) {
    return null;
  }
  const port = found[1]!;
  for (const raw of Array.isArray(record(data).devices) ? (record(data).devices as unknown[]) : []) {
    const entry = record(raw);
    const info = record(entry.device);
    if (info.portName !== port || !entry.status) {
      continue;
    }
    const status = record(entry.status);
    if (found[2] !== undefined && found[3] !== undefined) {
      const servoId = Number(found[2]);
      const servo = DOGZILLA_SERVOS.find((item) => item.id === servoId);
      if (!servo || servo.index === GRIPPER_SERVO_INDEX) {
        return null;
      }
      const list = found[3] === 'angle' ? status.servoAngles : status.servoPositions;
      const value = Array.isArray(list) ? list[servo.index] : undefined;
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    }
    const scalar = found[4];
    if (scalar === 'gripper') {
      const list = status.servoPositions;
      const value = Array.isArray(list) ? list[GRIPPER_SERVO_INDEX] : undefined;
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    }
    if (scalar === 'battery') {
      return typeof status.batteryLevel === 'number' && Number.isFinite(status.batteryLevel) ? status.batteryLevel : null;
    }
    if (scalar === 'roll' || scalar === 'pitch' || scalar === 'yaw') {
      if (!status.orientation) {
        return null;
      }
      const value = record(status.orientation)[scalar];
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    }
  }
  return null;
}

/** Every number a queue's payload holds, as signals: a servo bus's by what each motor is, a DOGZILLA's by port and joint, any other queue's leaf by leaf. */
export function readingsOf(queueId: string, queueType: number | string, data: unknown): Reading[] {
  if (queueType === SERVO_QUEUE || queueType === 'QDT_ST3215_INFERENCE') {
    return servoReadings(queueId, data);
  }
  if (queueType === DOGZILLA_QUEUE || queueType === 'QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE') {
    return dogzillaReadings(data);
  }
  return extractSignals(data).map((signal) => {
    const unit = unitInName(signal.path);
    return unit === undefined ? signal : { ...signal, unit };
  });
}

/** The units a field's name may say, by the word that says it: those the station's messages end their names in (`protobufs/`). */
const UNIT_WORDS: Readonly<Record<string, string>> = { hz: 'Hz', khz: 'kHz', mhz: 'MHz', ghz: 'GHz', bytes: 'B', seconds: 's', ms: 'ms', ma: 'mA', percent: '%' };

/**
 * The unit a leaf's own name says it is in, where it says one: its last word
 * (`scalingCurFreqKhz`, `usedBytes`, `utcOffsetSeconds`), or its first where
 * more follow (`bytesReceived`). Only what the name says: a frequency or a
 * temperature whose name says no unit is given none, since the station's
 * protocol does not say one either.
 */
export function unitInName(path: string): string | undefined {
  const name = path.slice(path.lastIndexOf('.') + 1).replace(/\[[^\]]*\]/g, '');
  // Its words, split where a small letter meets a capital: `cpuKHz` is cpu and KHz.
  const words = name.split(/(?<=[a-z\d])(?=[A-Z])/).map((word) => word.toLowerCase());
  return UNIT_WORDS[words.at(-1)!] ?? (words.length > 1 ? UNIT_WORDS[words[0]!] : undefined);
}

/** The value at a signal's path in a queue's payload; null where there is none there. */
export function pickReading(queueId: string, queueType: number | string, data: unknown, path: string): number | null {
  if (queueType === SERVO_QUEUE || queueType === 'QDT_ST3215_INFERENCE') {
    return pickServo(data, queueId, path);
  }
  if (queueType === DOGZILLA_QUEUE || queueType === 'QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE') {
    return pickDogzilla(data, path);
  }
  return pickSignal(data, path);
}
