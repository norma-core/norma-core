import { describe, expect, it } from 'vitest';
import { drivers, inference } from '@normacore/station-client';
import { signalLabel } from '../agent/names.ts';
import { SignalCatalogue, lanesByThemselves } from './catalogue.ts';
import { SERVO_FIELDS, pickReading, readingsOf, unitInName } from './readings.ts';

const SERVO = drivers.QueueDataType.QDT_ST3215_INFERENCE;
/** Where a servo keeps what is read off it. */
const REGISTER = { goal: 0x2a, position: 0x38, velocity: 0x3a, voltage: 0x3e, temperature: 0x3f, current: 0x45 } as const;

/** One servo's register table as a station reads it off the servo. */
function table(words: Record<number, number>, bytes: Record<number, number> = {}): Uint8Array {
  const data = new Uint8Array(0x47);
  for (const [address, value] of Object.entries(words)) {
    data[Number(address)] = value & 0xff;
    data[Number(address) + 1] = (value >> 8) & 0xff;
  }
  for (const [address, value] of Object.entries(bytes)) {
    data[Number(address)] = value;
  }
  return data;
}

/** A queue's address as a station writes it: the device is its second part. */
const QUEUE = '/device/st3215/inference';
const busA = { portName: '/dev/ttyACM0', serialNumber: 'ADAPTER-A' };
const busB = { portName: '/dev/ttyUSB9', serialNumber: null };
const motor1 = { id: 1, rangeMin: 1000, rangeMax: 3000, state: table({ [REGISTER.goal]: 2500, [REGISTER.position]: 2000, [REGISTER.velocity]: 0xfff0, [REGISTER.current]: 321 }, { [REGISTER.voltage]: 121, [REGISTER.temperature]: 47 }) };
const motor2 = { id: 2, rangeMin: 0, rangeMax: 4095, state: table({ [REGISTER.goal]: 100, [REGISTER.position]: 4095, [REGISTER.velocity]: 77, [REGISTER.current]: 0 }, { [REGISTER.voltage]: 120, [REGISTER.temperature]: 31 }) };

describe('a servo bus read as signals', () => {
  it('names each reading by its bus, its motor and the register, whatever order the station lists them in', () => {
    // Catches a reading named by its place in the list: the station lists buses and motors in no fixed order,
    // and every change of order made the same servo a different signal.
    const one = { buses: [{ bus: busA, motors: [motor1, motor2] }, { bus: busB, motors: [{ ...motor1, id: 7 }] }] };
    const other = { buses: [{ bus: busB, motors: [{ ...motor1, id: 7 }] }, { bus: busA, motors: [motor2, motor1] }] };
    const first = readingsOf(QUEUE, SERVO, one);
    expect(first.map((reading) => reading.path).toSorted()).toEqual(readingsOf(QUEUE, SERVO, other).map((reading) => reading.path).toSorted());
    expect(first).toHaveLength(3 * SERVO_FIELDS.length);
    // By the adapter and the port where there is an adapter, by the device and the port where there is none.
    expect(first.map((reading) => reading.path)).toContain('buses[ADAPTER-A|/dev/ttyACM0].motors[1].temperature');
    expect(first.map((reading) => reading.path)).toContain('buses[device|/dev/ttyUSB9].motors[7].current');
    // A name a person reads: the port, the motor, the register.
    expect(first.find((reading) => reading.path === 'buses[ADAPTER-A|/dev/ttyACM0].motors[1].temperature')).toMatchObject({
      value: 47,
      label: 'ttyACM0 · 1 · temperature',
      unit: '°C',
      servo: { bus: 'ADAPTER-A|/dev/ttyACM0', motor: 1, field: 'temperature' },
    });
  });

  it('reads each register in the unit an operator reads it in', () => {
    const ofMotor = Object.fromEntries(readingsOf(QUEUE, SERVO, { buses: [{ bus: busA, motors: [motor1, motor2] }] }).map((reading) => [reading.path, reading]));
    // Position in the servo's ticks, and across its own calibrated range from 0 to 1.
    expect(ofMotor['buses[ADAPTER-A|/dev/ttyACM0].motors[1].position'].value).toBe(2000);
    expect(ofMotor['buses[ADAPTER-A|/dev/ttyACM0].motors[1].place'].value).toBeCloseTo(0.5, 10);
    expect(ofMotor['buses[ADAPTER-A|/dev/ttyACM0].motors[2].place'].value).toBeCloseTo(1, 10);
    expect(ofMotor['buses[ADAPTER-A|/dev/ttyACM0].motors[1].goal'].value).toBe(2500);
    // Speed signed, the current as the servo counts it, the voltage in volts and the temperature in degrees.
    expect(ofMotor['buses[ADAPTER-A|/dev/ttyACM0].motors[1].speed'].value).toBe(-16);
    expect(ofMotor['buses[ADAPTER-A|/dev/ttyACM0].motors[1].current'].value).toBe(321);
    expect(ofMotor['buses[ADAPTER-A|/dev/ttyACM0].motors[1].voltage']).toMatchObject({ value: 12.1, unit: 'V' });
    expect(ofMotor['buses[ADAPTER-A|/dev/ttyACM0].motors[2].temperature'].value).toBe(31);
    expect(ofMotor['buses[ADAPTER-A|/dev/ttyACM0].motors[1].position'].unit).toBe('ticks');
  });

  it('reads nothing off a motor whose table did not arrive, or that is not there', () => {
    const broken = { buses: [{ bus: busA, motors: [{ ...motor1, state: new Uint8Array(8) }, { ...motor1, state: null }, { ...motor1, id: null }] }, { bus: busA, motors: 'nothing' }, 'nothing'] };
    expect(readingsOf(QUEUE, SERVO, broken)).toEqual([]);
    expect(readingsOf(QUEUE, SERVO, null)).toEqual([]);
  });

  it('finds a reading again in a payload by its path, and nothing where the bus, the motor or the table is not', () => {
    const data = { buses: [{ bus: busB, motors: [motor2] }, { bus: busA, motors: [motor2, motor1] }] };
    expect(pickReading(QUEUE, SERVO, data, 'buses[ADAPTER-A|/dev/ttyACM0].motors[1].temperature')).toBe(47);
    expect(pickReading(QUEUE, SERVO, data, 'buses[device|/dev/ttyUSB9].motors[2].place')).toBeCloseTo(1, 10);
    expect(pickReading(QUEUE, SERVO, data, 'buses[ADAPTER-A|/dev/ttyACM0].motors[9].temperature')).toBeNull();
    expect(pickReading(QUEUE, SERVO, data, 'buses[elsewhere|/dev/x].motors[1].temperature')).toBeNull();
    expect(pickReading(QUEUE, SERVO, data, 'buses[ADAPTER-A|/dev/ttyACM0].motors[1].wear')).toBeNull();
    expect(pickReading(QUEUE, SERVO, data, 'data.cpu[0].usage')).toBeNull();
    // The port goes by its whole name: `ttyACM0` is not a bus.
    expect(pickReading(QUEUE, SERVO, data, 'buses[ttyACM0].motors[1].temperature')).toBeNull();
  });

  it('leaves every other queue to be read leaf by leaf', () => {
    expect(readingsOf('system', drivers.QueueDataType.QDT_SYSTEM, { data: { cpu: [{ usage: 12.5 }], up: true } })).toEqual([
      { path: 'data.cpu[0].usage', value: 12.5 },
      { path: 'data.up', value: 1 },
    ]);
    expect(pickReading('system', drivers.QueueDataType.QDT_SYSTEM, { data: { cpu: [{ usage: 12.5 }] } }, 'data.cpu[0].usage')).toBe(12.5);
  });

  it('keeps one signal per servo reading as the order of the buses changes, and finds a bus again by its name', () => {
    const catalogue = new SignalCatalogue();
    const frame = (id: bigint, buses: unknown[]) => ({
      id,
      localStampNs: BigInt(id) * 1_000_000n,
      monotonicStampNs: null,
      appStartId: 1n,
      index: inference.InferenceRx.create({}),
      entries: [{ queueId: QUEUE, queueType: SERVO, ptr: new Uint8Array([Number(id)]), data: { buses }, skipped: false, error: null }],
    });
    expect(catalogue.ingest(frame(0n, [{ bus: busA, motors: [motor1, motor2] }]))).toBe(14);
    expect(catalogue.ingest(frame(1n, [{ bus: busA, motors: [motor2, motor1] }]))).toBe(14);
    expect(catalogue.size).toBe(14);
    const temperature = catalogue.get(`${QUEUE}#buses[ADAPTER-A|/dev/ttyACM0].motors[1].temperature`)!;
    expect(temperature).toMatchObject({ samples: 2, last: 47, min: 47, max: 47, label: 'ttyACM0 · 1 · temperature', unit: '°C', servo: { bus: 'ADAPTER-A|/dev/ttyACM0', motor: 1, field: 'temperature' } });
    expect(catalogue.target(temperature.id)).toEqual({ queueId: QUEUE, path: temperature.path, queueType: SERVO });
    // The bus's readings, a motor's, in order.
    const bus = catalogue.find((signal) => signal.servo?.bus === 'ADAPTER-A|/dev/ttyACM0');
    expect(bus.map((signal) => `${signal.servo!.motor}.${signal.servo!.field}`)).toEqual([
      '1.current',
      '1.goal',
      '1.place',
      '1.position',
      '1.speed',
      '1.temperature',
      '1.voltage',
      '2.current',
      '2.goal',
      '2.place',
      '2.position',
      '2.speed',
      '2.temperature',
      '2.voltage',
    ]);
    // Nothing is left named by its place in a list, as the leaf-by-leaf reading would have it.
    expect(catalogue.find((signal) => /^buses\[\d\]/.test(signal.path))).toEqual([]);
  });

  it('is not picked for a lane by itself, though it is the thing that moves most', () => {
    const servo = { id: 'q#buses[a|p].motors[1].current', queueId: 'q', path: 'buses[a|p].motors[1].current', queueType: SERVO, last: 1, min: 0, max: 2, updatedAt: null, samples: 2, activity: 9, servo: { bus: 'a|p', motor: 1, field: 'current' } };
    const cpu = { id: 's#data.cpu[0].usage', queueId: 's', path: 'data.cpu[0].usage', queueType: 0, last: 1, min: 0, max: 2, updatedAt: null, samples: 2, activity: 0.5 };
    const memory = { ...cpu, id: 's#data.memory.usedBytes', path: 'data.memory.usedBytes', activity: 0.2 };
    const idle = { ...cpu, id: 's#data.memory.totalBytes', path: 'data.memory.totalBytes', activity: 0 };
    expect(lanesByThemselves([servo, cpu, memory, idle], 2).map((signal) => signal.id)).toEqual([cpu.id, memory.id]);
    // Where too few move, the ones that stand still are taken before a servo's reading.
    expect(lanesByThemselves([servo, cpu, idle], 2).map((signal) => signal.id)).toEqual([cpu.id, idle.id]);
    expect(lanesByThemselves([servo], 1)).toEqual([]);
  });
});

describe('the unit a field\'s name says', () => {
  // The station sends a CPU's clock as `scalingCurFreqKhz` and says no unit for it: read as a bare number, 1.5 million kHz was shown as 1.50M.
  it('is read from the last word of the name, or the first where more follow', () => {
    expect(unitInName('data.throttling.cpufreqPolicies[0].scalingCurFreqKhz')).toBe('kHz');
    expect(unitInName('data.cpuKHz')).toBe('kHz');
    expect(unitInName('data.cpu[0].frequencyMhz')).toBe('MHz');
    expect(unitInName('data.memory.usedBytes')).toBe('B');
    expect(unitInName('data.networks[2].bytesReceived')).toBe('B');
    expect(unitInName('data.time.utcOffsetSeconds')).toBe('s');
    expect(unitInName('data.processes[3].accumulatedCpuTimeMs')).toBe('ms');
    expect(unitInName('data.modem.signalQualityPercent')).toBe('%');
    expect(unitInName('data.power.currentMa')).toBe('mA');
  });

  it('is none where the name says none', () => {
    expect(unitInName('data.cpu[0].usage')).toBeUndefined();
    expect(unitInName('data.temperatures[1].value')).toBeUndefined();
    expect(unitInName('data.packetsReceived')).toBeUndefined();
    expect(unitInName('data.bytes')).toBe('B');
  });

  it('is given to the signal read from that field', () => {
    const [clock] = readingsOf('q', 'system', { data: { scalingCurFreqKhz: 1_500_000 } });
    expect(clock).toMatchObject({ path: 'data.scalingCurFreqKhz', unit: 'kHz' });
  });
});

describe('DOGZILLA readings as port-keyed signals', () => {
  const DOG_TYPE = drivers.QueueDataType.QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE;
  const DOG_QUEUE = '/st/yahboom-dogzilla-lite/inference';
  const payload = {
    devices: [
      {
        device: { portName: '/dev/ttyAMA0', serialNumber: 'dog-1' },
        status: {
          batteryLevel: 77,
          orientation: { roll: 2.5, pitch: -1.5, yaw: 30 },
          servoPositions: [100, 120, 128, 100, 120, 128, 100, 120, 128, 100, 120, 128, 210, 128, 128],
          servoAngles: [-35, 20, 0, -35, 20, 0, -35, 20, 0, -35, 20, 0, 0, 12, -8],
        },
      },
    ],
  };

  it('extracts port-keyed servo angles/positions, gripper, battery, and attitude and picks them regardless of device order', () => {
    const signals = readingsOf(DOG_QUEUE, DOG_TYPE, payload);
    const flThigh = signals.find((s) => s.path === 'devices[/dev/ttyAMA0].servos[12].angle');
    const gripper = signals.find((s) => s.path === 'devices[/dev/ttyAMA0].gripper');
    const battery = signals.find((s) => s.path === 'devices[/dev/ttyAMA0].battery');
    expect(flThigh).toMatchObject({ value: 20, unit: '°', dogzilla: { port: '/dev/ttyAMA0', field: 'angle', servo: 12 } });
    expect(gripper).toMatchObject({ value: 210, dogzilla: { port: '/dev/ttyAMA0', field: 'gripper' } });
    expect(battery).toMatchObject({ value: 77, unit: '%', dogzilla: { port: '/dev/ttyAMA0', field: 'battery' } });

    // Reordering devices in the payload still picks the same device by portName.
    const reordered = {
      devices: [
        { device: { portName: '/dev/ttyUSB9' }, status: { batteryLevel: 12, servoAngles: Array(15).fill(99) } },
        payload.devices[0]!,
      ],
    };
    expect(pickReading(DOG_QUEUE, DOG_TYPE, reordered, 'devices[/dev/ttyAMA0].servos[12].angle')).toBe(20);
    expect(pickReading(DOG_QUEUE, DOG_TYPE, reordered, 'devices[/dev/ttyAMA0].battery')).toBe(77);
    expect(pickReading(DOG_QUEUE, DOG_TYPE, reordered, 'devices[/dev/ttyAMA0].gripper')).toBe(210);

    // Names follow the robot's bench label.
    const robots = [{ key: 'dogzilla:/dev/ttyAMA0', label: 'Spot', jointMotors: [] }];
    expect(signalLabel({ id: 'a', dogzilla: flThigh!.dogzilla }, robots)).toBe('Spot FL thigh · angle');
    expect(signalLabel({ id: 'b', dogzilla: battery!.dogzilla }, robots)).toBe('Spot · battery');
    expect(signalLabel({ id: 'c', dogzilla: gripper!.dogzilla }, robots)).toBe('Spot · gripper');
  });
});
