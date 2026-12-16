import { drivers, isNormvlaQueue } from '@normacore/station-client';
import { decodeServo, servoRange, type ServoRange, type ServoState } from './servo.ts';

/**
 * What a station has, read from one frame and nothing else: its servo buses
 * and the motors on them, the mirroring it is configured for, its cameras,
 * its Wi-Fi lamps and what became of each queue. Plain data, so it can be
 * described to a person or an agent, kept, compared and tested without a
 * station.
 *
 * A bus is the station's own way of grouping servos: one serial port with the
 * motors it found on it. The station lists a bus's motors in the order it
 * found them, which is no order at all, so they are kept by id.
 */

/** What became of a queue's payload in a frame. */
export type QueueState = 'read' | 'skipped' | 'undecodable' | 'failed';

export interface QueueFacts {
  /** The queue's address on the station. */
  id: string;
  /** The queue's type, as the protocol names it. */
  type: string;
  state: QueueState;
  error: string | null;
}

export interface MotorFacts {
  id: number;
  range: ServoRange;
  /** The servo's registers as they were read; null where none came. */
  live: ServoState | null;
  /** How old the servo's reading was when the bus reported it, in milliseconds. */
  ageMs: number | null;
  error: string | null;
}

export interface BusFacts {
  /** What the bus goes by: its adapter and its port, which stay put while the station runs. The station's own order of its buses does not. */
  key: string;
  device: string;
  port: string;
  adapter: string | null;
  vid: number | null;
  pid: number | null;
  baud: number | null;
  product: string | null;
  /** The motors by id. */
  motors: MotorFacts[];
  /** The motor ids in the order the station listed them. */
  listed: number[];
  /** The highest voltage a motor on the bus reports, in tenths of a volt; null without a reading. */
  voltageDecivolts: number | null;
}

export interface ServoDevice {
  /** The device the buses belong to, as the station names it in their addresses. */
  id: string;
  buses: BusFacts[];
}

/** An arm described joint by joint, as some devices report one. */
export interface JointQueueFacts {
  id: string;
  servos: number;
}

export interface MirroringFacts {
  /** How the station names the bus in its mirroring configuration. */
  uniqueId: string;
  mode: 'leader' | 'follower' | 'unknown';
  busType: number | null;
}

/** What a camera records, told by the queue it records to: pictures of light, or heat. */
export type CameraStream = 'video' | 'thermal';

/**
 * What a camera records, told by the queue it records to: heat where its
 * type says so, light where its frames are as the usbvideo driver writes
 * them, and nothing where the stream is of a kind no component shows: the
 * console has none for it, and says so rather than placing one that would
 * show no picture.
 */
export function streamOf(camera: Pick<CameraFacts, 'type'>): CameraStream | null {
  return /THERMAL$/.test(camera.type) ? 'thermal' : /USB_VIDEO_FRAMES$/.test(camera.type) ? 'video' : null;
}

export interface CameraFacts {
  /** The queue the frames are recorded to. */
  id: string;
  device: string;
  type: string;
  /** The queue's newest entry as the index pointed at it, in hex; null when the frame does not say. It moves with every frame the camera records. */
  pointer: string | null;
}

/**
 * What the newest entry of a lamp's queue is: a reading of the lamp, a command
 * the station took for it, what became of a command, or a read that failed.
 */
export type LampSignal = 'state' | 'command' | 'success' | 'rejected' | 'failed' | 'unreachable' | 'unknown';

/** A lamp's light as the lamp says it. */
export interface LampLightFacts {
  /** Whether the lamp's ring answers its controller. */
  ok: boolean;
  /** The look it shows: "off", "solid", or another of the lamp's own modes. */
  mode: string;
  /** Its colour as "#rrggbb", in lower case; "" where the lamp says none. */
  color: string;
  /** From 0 to 255. */
  brightness: number;
  /** The modes the lamp knows, as it lists them; none where it lists none. */
  modes: string[];
}

/**
 * A lamp with a controller of its own, which the station reads and drives over
 * the network (the `wifi-lamp` driver). Every entry of its queue carries its
 * whole state, so the newest one is the lamp as the station last knew it.
 */
export interface LampFacts {
  /** The queue its readings and the answers to its commands are recorded to. */
  id: string;
  device: string;
  /** Its address as the station's configuration writes it: what the station names it by, and what a command for it says. */
  address: string;
  /** Whether the station reached it the last time it tried. */
  online: boolean;
  signal: LampSignal;
  /** The command the newest entry is about, by its id in hex; null for a reading. */
  command: string | null;
  /** What went wrong, as the station says it; null where nothing did. */
  error: string | null;
  /** Its light as last read; null until the station has read the lamp once. */
  light: LampLightFacts | null;
}

/** A DOGZILLA model as the driver reports it: only the Lite has a 3D description here. */
export type DogzillaModel = 'dogzilla-lite' | 'dogzilla-mini' | 'dogzilla-rider' | 'dogzilla-unknown';

/**
 * One Yahboom DOGZILLA robot as the driver's inference queue reports it.
 * Keyed by `port` (`port_name`), since `serial` is the host Raspberry Pi's CPU
 * serial and empty on any other machine.
 */
export interface DogzillaFacts {
  /** The inference queue its readings arrive on. */
  id: string;
  device: string;
  /** The serial port the driver uses to tell devices apart. */
  port: string;
  /** Host CPU serial reported by the driver; empty on non-Pi machines and simulation. */
  serial: string;
  model: DogzillaModel;
  firmware: string;
  connected: boolean;
  /** Battery level 0..100; null where not reported. */
  battery: number | null;
  /** IMU roll, pitch and yaw in degrees; null where not reported. */
  roll: number | null;
  pitch: number | null;
  yaw: number | null;
  /** Raw servo positions (0..255) in driver order (15 values). */
  positions: number[];
  /** Servo angles in degrees in driver order (15 values). */
  angles: number[];
  /** Station wall-clock time of the reading, in milliseconds; null where absent. */
  stampMs: number | null;
  /** Age of the reading relative to the frame, in milliseconds; null where not computable. */
  ageMs: number | null;
}

export interface StationFacts {
  frameId: string | null;
  /** Station wall-clock time of the frame, in milliseconds. */
  timeMs: number | null;
  /** The run of the station the frame is from (its app start id); null where the frame does not say. What a queue was written in another run says nothing of this one. */
  run: string | null;
  servoDevices: ServoDevice[];
  dogzillas: DogzillaFacts[];
  jointQueues: JointQueueFacts[];
  mirroring: MirroringFacts[];
  cameras: CameraFacts[];
  lamps: LampFacts[];
  queues: QueueFacts[];
}

/** A frame as this file reads it: the protocol client's, or the same as plain JSON. */
export interface FrameLike {
  id?: unknown;
  localStampNs?: unknown;
  appStartId?: unknown;
  monotonicStampNs?: unknown;
  entries: ReadonlyArray<{ queueId: string; queueType: number | string; skipped?: boolean; error?: unknown; data?: unknown; ptr?: unknown }>;
}

type Record_ = Record<string, unknown>;

export const NO_FACTS: StationFacts = { frameId: null, timeMs: null, run: null, servoDevices: [], dogzillas: [], jointQueues: [], mirroring: [], cameras: [], lamps: [], queues: [] };

function record(value: unknown): Record_ {
  return typeof value === 'object' && value !== null ? (value as Record_) : {};
}

function numberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** Bytes as a line of hex, for comparing and showing; null for none. */
function hexOf(value: unknown): string | null {
  const bytes = bytesOf(value);
  return bytes ? [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('') : null;
}

/** Bytes as the client holds them, or as JSON keeps them. */
export function bytesOf(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (typeof value !== 'string') {
    return null;
  }
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

/** A count of nanoseconds as the client holds it, or as JSON keeps it. */
export function nanosOf(value: unknown): bigint | null {
  if (typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return BigInt(Math.trunc(value));
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    return BigInt(value);
  }
  const converted = (value as { toBigInt?: () => bigint } | null | undefined)?.toBigInt;
  return typeof converted === 'function' ? converted.call(value) : null;
}

/** A queue's type as the station names it, `QDT_` and all. */
export function typeName(queueType: number | string): string {
  if (typeof queueType === 'string') {
    return queueType;
  }
  return (drivers.QueueDataType[queueType] as string | undefined) ?? `type ${queueType}`;
}

/** The device a queue belongs to: the station names it in the queue's address, `/device/rest`. */
export function deviceOf(queueId: string): string {
  return queueId.split('/')[1] ?? '';
}

const CAMERA_TYPES = /VIDEO_FRAMES|VIDEO_STREAM_RX|THERMAL$/;

/** What became of one entry's payload: read, skipped, of a type this console has no decoder for, or failed. The screen and the reads both judge an entry by this. */
export function queueState(entry: Pick<FrameLike['entries'][number], 'skipped' | 'error'>): QueueState {
  if (entry.skipped) {
    return 'skipped';
  }
  if (!entry.error) {
    return 'read';
  }
  return String((entry.error as { message?: unknown } | null)?.message ?? entry.error).includes('no decoder') ? 'undecodable' : 'failed';
}

/** A queue as it is said: by its address and its type. */
export type QueueSaid = Pick<QueueFacts, 'id' | 'type'>;

/**
 * How a station's queues are named to a person or an agent: a queue's address
 * without the device the station puts first (`/device/name`), which is long
 * and tells nothing; its whole address where two of the station's queues
 * would then be named alike. `among` is every queue of the station.
 */
export function queueNames(among: readonly string[]): (id: string) => string {
  const short = (id: string): string => (id.startsWith('/') ? id.split('/').slice(2).join('/') || id : id);
  const named = new Map<string, number>();
  for (const id of new Set(among)) {
    named.set(short(id), (named.get(short(id)) ?? 0) + 1);
  }
  return (id) => ((named.get(short(id)) ?? 0) > 1 ? id : short(id));
}

/** Queues in words, each by its name and its type: "queue a (T)", "queues a (T), b (U) and c (V)". */
export function queuesSaid(queues: readonly QueueSaid[], among: readonly string[]): string {
  const name = queueNames(among);
  const each = queues.map((queue) => `${name(queue.id)} (${queue.type})`);
  return `queue${each.length === 1 ? '' : 's'} ${each.length <= 1 ? each.join('') : `${each.slice(0, -1).join(', ')} and ${each.at(-1)}`}`;
}

/**
 * What is said of the queues of a kind no decoder here knows, on the screen
 * and in what is wrong alike: which they are, and that what they carry is not
 * shown. A notice that only counted them left a person to ask which.
 */
export function undecodableSaid(queues: readonly QueueSaid[], among: readonly string[]): string {
  const one = queues.length === 1;
  return `${queuesSaid(queues, among)} ${one ? 'is' : 'are'} of a kind this console cannot decode: what ${one ? 'it carries' : 'they carry'} is not shown`;
}

function readMotor(motor: Record_, busStampNs: bigint | null): MotorFacts {
  const stampNs = nanosOf(motor.monotonicStampNs);
  const table = bytesOf(motor.state);
  const failure = record(motor.error);
  return {
    id: numberOf(motor.id) ?? 0,
    range: servoRange(numberOf(motor.rangeMin), numberOf(motor.rangeMax)),
    live: table ? decodeServo(table) : null,
    ageMs: stampNs !== null && busStampNs !== null ? Number(busStampNs - stampNs) / 1e6 : null,
    error: textOf(failure.description) ?? (failure.kind !== undefined && failure.kind !== null ? `error ${String(failure.kind)}` : null),
  };
}

function readBus(bus: Record_, device: string): BusFacts {
  const info = record(bus.bus);
  const port = textOf(info.portName) ?? '';
  const adapter = textOf(info.serialNumber);
  const stampNs = nanosOf(bus.monotonicStampNs);
  const motors = (Array.isArray(bus.motors) ? bus.motors : []).map((motor: unknown) => readMotor(record(motor), stampNs));
  const voltages = motors.map((motor) => motor.live?.voltageDecivolts).filter((voltage): voltage is number => voltage !== undefined);
  return {
    key: `${adapter ?? device}|${port}`,
    device,
    port,
    adapter,
    vid: numberOf(info.vid),
    pid: numberOf(info.pid),
    baud: numberOf(info.portBaudRate),
    product: textOf(info.product),
    motors: motors.toSorted((first, second) => first.id - second.id),
    listed: motors.map((motor) => motor.id),
    voltageDecivolts: voltages.length > 0 ? Math.max(...voltages) : null,
  };
}

function readMirroring(data: Record_): MirroringFacts[] {
  const state = record(data.state);
  const out: MirroringFacts[] = [];
  for (const list of [state.modes, state.mirroring]) {
    for (const item of Array.isArray(list) ? list : []) {
      const entry = record(item);
      const bus = record(entry.bus);
      const mode = entry.mode ?? bus.type;
      out.push({
        uniqueId: textOf(bus.uniqueId) ?? textOf(entry.uniqueId) ?? '',
        mode: mode === 1 ? 'leader' : mode === 2 ? 'follower' : 'unknown',
        busType: numberOf(bus.type),
      });
    }
  }
  return out;
}

/** The names of a lamp's signals, as the protocol numbers them. */
const LAMP_SIGNALS: readonly LampSignal[] = ['unknown', 'state', 'command', 'success', 'rejected', 'failed', 'unreachable'];
const LAMP_SIGNAL_NAMES: Record<string, LampSignal> = {
  WIFI_LAMP_STATE: 'state',
  WIFI_LAMP_COMMAND: 'command',
  WIFI_LAMP_COMMAND_SUCCESS: 'success',
  WIFI_LAMP_COMMAND_REJECTED: 'rejected',
  WIFI_LAMP_COMMAND_FAILED: 'failed',
  WIFI_LAMP_UNREACHABLE: 'unreachable',
};

/** A lamp's address as its queue is named for it: `wifi-lamp/<address>/rx`; null for a queue named another way. */
export function lampAddressOf(queueId: string): string | null {
  return /(?:^|\/)wifi-lamp\/(.+)\/rx$/.exec(queueId)?.[1] ?? null;
}

/** A lamp as one entry of its queue tells of it, decoded: a frame's newest, or any other the station recorded. */
export function readLamp(queueId: string, data: Record_): LampFacts {
  const state = record(data.state);
  const light = record(state.light);
  const signal = typeof data.signalType === 'string' ? LAMP_SIGNAL_NAMES[data.signalType] : LAMP_SIGNALS[numberOf(data.signalType) ?? 0];
  return {
    id: queueId,
    device: deviceOf(queueId),
    address: textOf(data.address) ?? lampAddressOf(queueId) ?? queueId,
    online: data.online === true,
    signal: signal ?? 'unknown',
    // An entry that is about no command carries none, or an empty id.
    command: hexOf(record(data.command).commandId) || null,
    error: textOf(data.error),
    // A lamp the station has not read yet has no state, and so no light to tell of.
    light:
      data.state === undefined || data.state === null || state.light === undefined || state.light === null
        ? null
        : {
            ok: light.ok === true,
            mode: textOf(light.mode) ?? '',
            color: (textOf(light.color) ?? '').toLowerCase(),
            brightness: numberOf(light.bri) ?? 0,
            modes: (Array.isArray(light.modes) ? light.modes : []).filter((mode): mode is string => typeof mode === 'string' && mode !== ''),
          },
  };
}

/** The DOGZILLA model as the driver numbers or names it; Pro and anything else are unknown. */
function readDogzillaModel(raw: unknown): DogzillaModel {
  if (raw === 2 || raw === 'YAHBOOM_DOGZILLA_LITE') {
    return 'dogzilla-lite';
  }
  if (raw === 1 || raw === 'YAHBOOM_DOGZILLA_LITE_MINI') {
    return 'dogzilla-mini';
  }
  if (raw === 4 || raw === 'YAHBOOM_DOGZILLA_LITE_RIDER') {
    return 'dogzilla-rider';
  }
  return 'dogzilla-unknown';
}

function numbersOf(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((item) => (typeof item === 'number' && Number.isFinite(item) ? item : 0));
}

/**
 * Every DOGZILLA in one `yahboom-dogzilla-lite/inference` entry, keyed by
 * `port_name` and sorted by port so the driver's list order never matters.
 */
export function readDogzillaInference(queueId: string, data: Record_, frameMonotonicNs: bigint | null = null, frameLocalNs: bigint | null = null): DogzillaFacts[] {
  const byPort = new Map<string, DogzillaFacts>();
  const device = deviceOf(queueId);
  for (const item of Array.isArray(data.devices) ? data.devices : []) {
    const entry = record(item);
    const info = record(entry.device);
    const status = record(entry.status);
    const port = textOf(info.portName);
    if (port === null) {
      continue;
    }
    const orientation = record(status.orientation);
    const rawModel = info.model !== undefined && info.model !== null && info.model !== 0 && info.model !== 'YAHBOOM_DOGZILLA_LITE_MODEL_UNKNOWN' ? info.model : status.model;
    const monoNs = nanosOf(entry.monotonicStampNs);
    const sysNs = nanosOf(entry.systemStampNs);
    let ageMs: number | null = null;
    if (monoNs !== null && frameMonotonicNs !== null && monoNs > 0n) {
      ageMs = Math.max(0, Number(frameMonotonicNs - monoNs) / 1e6);
    } else if (sysNs !== null && frameLocalNs !== null && sysNs > 0n) {
      ageMs = Math.max(0, Number(frameLocalNs - sysNs) / 1e6);
    }
    byPort.set(port, {
      id: queueId,
      device,
      port,
      serial: typeof info.serialNumber === 'string' ? info.serialNumber : '',
      model: readDogzillaModel(rawModel),
      firmware: textOf(info.firmwareVersion) ?? textOf(status.firmwareVersion) ?? '',
      connected: entry.isConnected === true,
      battery: entry.status ? numberOf(status.batteryLevel) : null,
      roll: status.orientation ? numberOf(orientation.roll) : null,
      pitch: status.orientation ? numberOf(orientation.pitch) : null,
      yaw: status.orientation ? numberOf(orientation.yaw) : null,
      positions: entry.status ? numbersOf(status.servoPositions) : [],
      angles: entry.status ? numbersOf(status.servoAngles) : [],
      stampMs: sysNs !== null && sysNs > 0n ? Number(sysNs / 1_000_000n) : null,
      ageMs,
    });
  }
  return [...byPort.values()].toSorted((first, second) => (first.port < second.port ? -1 : first.port > second.port ? 1 : 0));
}

/** Everything a frame says about the station. */
export function readFacts(frame: FrameLike): StationFacts {
  const stampNs = nanosOf(frame.localStampNs);
  const monotonicNs = nanosOf(frame.monotonicStampNs);
  const servo = new Map<string, Record_[]>();
  const dogzillaByPort = new Map<string, DogzillaFacts>();
  const jointQueues: JointQueueFacts[] = [];
  const mirroring: MirroringFacts[] = [];
  const cameras: CameraFacts[] = [];
  const lamps: LampFacts[] = [];
  const queues: QueueFacts[] = [];

  for (const entry of frame.entries) {
    const type = typeName(entry.queueType);
    const error = entry.error ? String((entry.error as { message?: unknown } | null)?.message ?? entry.error) : null;
    queues.push({ id: entry.queueId, type, state: queueState(entry), error });
    const data = record(entry.data);
    if (type === 'QDT_ST3215_INFERENCE' && Array.isArray(data.buses)) {
      servo.set(entry.queueId, data.buses as Record_[]);
    } else if (type === 'QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE' && entry.data) {
      for (const dogzilla of readDogzillaInference(entry.queueId, data, monotonicNs, stampNs)) {
        dogzillaByPort.set(dogzilla.port, dogzilla);
      }
    } else if (type === 'QDT_MOTOR_MIRRORING_RX') {
      mirroring.push(...readMirroring(data));
    } else if (CAMERA_TYPES.test(type)) {
      cameras.push({ id: entry.queueId, device: deviceOf(entry.queueId), type, pointer: hexOf(entry.ptr) });
    } else if (type === 'QDT_WIFI_LAMP_RX' && entry.data) {
      lamps.push(readLamp(entry.queueId, data));
    } else if (entry.data && isNormvlaQueue(entry.queueId)) {
      jointQueues.push({ id: entry.queueId, servos: Array.isArray(data.joints) ? data.joints.length : 0 });
    }
  }

  const devices = new Map<string, BusFacts[]>();
  for (const [queueId, buses] of servo) {
    const device = deviceOf(queueId);
    devices.set(device, buses.map((bus) => readBus(bus, device)));
  }

  return {
    frameId: frame.id === undefined || frame.id === null ? null : String(frame.id),
    timeMs: stampNs !== null ? Number(stampNs / 1_000_000n) : null,
    run: frame.appStartId === undefined || frame.appStartId === null ? null : String(frame.appStartId),
    servoDevices: [...devices].map(([id, buses]) => ({ id, buses })).toSorted((first, second) => (first.id < second.id ? -1 : 1)),
    dogzillas: [...dogzillaByPort.values()].toSorted((first, second) => (first.port < second.port ? -1 : first.port > second.port ? 1 : 0)),
    jointQueues,
    mirroring,
    cameras,
    lamps: lamps.toSorted((first, second) => (first.address < second.address ? -1 : first.address > second.address ? 1 : 0)),
    queues,
  };
}

/** What of the facts takes work to change: the buses and their motors, the DOGZILLAs, the mirroring and the cameras. The readings are left out. */
export function structureOf(facts: StationFacts): string {
  const buses = facts.servoDevices.flatMap((device) => device.buses).map((bus) => `${bus.key}:${bus.listed.toSorted((a, b) => a - b).join(',')}|${bus.voltageDecivolts === null ? '-' : bus.voltageDecivolts < 90 ? 'l' : 'f'}`);
  return [
    `servo:${buses.join(';')}`,
    ...(facts.dogzillas.length > 0 ? [`dogzilla:${facts.dogzillas.map((dogzilla) => `${dogzilla.id}|${dogzilla.port}=${dogzilla.model}`).join(';')}`] : []),
    `joints:${facts.jointQueues.map((queue) => `${queue.id}=${queue.servos}`).join(';')}`,
    `mirroring:${facts.mirroring.map((entry) => `${entry.uniqueId}=${entry.mode}`).join(';')}`,
    `cameras:${facts.cameras.map((camera) => camera.id).join(';')}`,
  ].join(' ');
}
