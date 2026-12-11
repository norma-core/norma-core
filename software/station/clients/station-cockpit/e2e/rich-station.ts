import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer, type RequestListener } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { commands, drivers, frame as video, hikmicro, idToUintN, ina226, normfs, normvla, st3215, startups, sysinfo, usbvideo, wifi_lamp, yahboom_dogzilla_lite } from '@normacore/station-client';
import { MockStation, indexFrame } from '@normacore/station-client/testing';
import { DEFAULT_SERVO_ANGLES, DEFAULT_SERVO_POSITIONS } from '../src/robot/devices.mjs';
import { ARMS, ArmMotion, ObedientArm, type Arm, type ArmId, type ServoState } from './robot-arm.js';

/** Encodes a message from plain values: 64-bit fields may be strings, bytes may be byte arrays. */
function pack<M extends { fromObject(object: Record<string, unknown>): T; encode(message: T): { finish(): Uint8Array } }, T>(
  message: M,
  object: Record<string, unknown>,
): Uint8Array {
  return Uint8Array.from(message.encode(message.fromObject(object)).finish());
}

/**
 * A station with enough going on to judge an interface by: six queues from
 * five parts of the station, forty minutes of history with two working
 * sessions and a restart in the middle, and a robot arm that keeps moving
 * while it is live. The arm is a real one, taken from its description (see
 * `robot-arm.ts`). The history is the same on every run, so two captures of it
 * can be compared.
 *
 * Selected with `MOCK_PROFILE=rich`, and `MOCK_ARM=so101` (the default),
 * `elrobot` or `lamp`. Queue ids and payload shapes are the ones the station
 * writes (see `protobufs/`); the values are invented.
 *
 * With `MOCK_ARM=lamp` the arm is the repository's Lamp: five servos on one
 * bus, standing straight up at home and, in a take, looking about. A console
 * knows a Lamp by its bus alone, so it needs `MOCK_ARM_SOURCE=bus`; and where
 * the station serves the viewer's files it serves the Lamp's description and
 * meshes beside the arms', from `hardware/lamp/simulation`.
 *
 * With `MOCK_THERMAL=1` a HikMicro thermal camera records too, as a real
 * station with one does: one raw frame, stored with its runtime block, every
 * few live frames, and a record of the device that holds no calibration.
 *
 * With `MOCK_LAMP=1` a Wi-Fi lamp records too, as a station with one does: a
 * reading of it every so many frames (every two seconds while live), and an
 * answer to each light command written to the station's commands queue, as
 * the `wifi-lamp` driver answers one. The answer and a reading after it are
 * written before the next frame, so no frame points at the answer: it is in
 * the lamp's queue, where a client must read it. A light is all it takes:
 * this lamp has no joints.
 *
 * With `MOCK_USB_CAMERA=1` a USB camera records too, and takes format
 * commands. It mirrors the `usbvideo` driver
 * (`software/drivers/usbvideo/src/pipeline.rs`): each command is copied to
 * `usbvideo/tx` and answered on `usbvideo/rx` (`ET_COMMAND_SUCCESS`,
 * `ET_COMMAND_REJECTED`, `ET_COMMAND_FAILED`) alongside camera lifecycle
 * events (`ET_DEVICE_CONNECTED`, `ET_DEVICE_RECORDING_START`,
 * `ET_DEVICE_RECORDING_END`, `ET_DEVICE_DISABLED`). Its frames carry no
 * picture.
 *
 * With `MOCK_STATION_ID=<name>` the station has an instance id, as a real one
 * does: its device queues are named `/<name>/…`, and its bus adapter and its
 * host are called by it too. Two sample stations started with different ids
 * differ as two stations do, which is what a console showing several sites
 * needs to be tried against.
 *
 * With `MOCK_ARM_SOURCE=bus` the arm is reported the way a real station
 * reports one: through its servo bus, every motor with its register table,
 * and not as a queue of joints. The console then reads it off the bench, and
 * poses it from its servos, as it does a real one's.
 *
 * With `MOCK_ARM_OBEYS=1` the arm stops moving by itself once the station is
 * live and does what its servos are told: it rests free where the history
 * left it, a goal written to the station's commands queue arms a servo and
 * turns it there, and torque written off frees it (see `ObedientArm`). This is
 * what moving an arm from the console is tried against, there being no gravity
 * and no load to go wrong.
 */
const Q = drivers.QueueDataType;

/**
 * `MOCK_STATION_ID=<name>` gives the sample station an instance id, as a real
 * station has: its device queues are then named `/<id>/…`, and its bus adapter
 * and its host are called by it too, so that two sample stations differ from
 * each other as two stations do (a robot's or a camera's key is unique within
 * one station only). Without it the queues keep the bare names.
 */
const STATION_ID = process.env.MOCK_STATION_ID ?? '';
const inStation = (id: string): string => (STATION_ID === '' ? id : `/${STATION_ID}/${id}`);

const SYSTEM = inStation('system-info');
const ARM = inStation('inference/normvla');
const BUS = inStation('st3215/inference');
const META = inStation('st3215/meta');
const LINK = inStation('st3215/tx');
const CAMERA = inStation('video/ov5647');
/** A HikMicro thermal camera, as the station names its queues: one queue of frame blocks, and the device's record. */
const THERMAL = inStation('hikmicro-thermal/EA0000001');
const THERMAL_RECORD = inStation('hikmicro-thermal/device-info/EA0000001');
/** The Mini2's sensor, and the runtime block each frame carries after its plane. */
const THERMAL_WIDTH = 256;
const THERMAL_HEIGHT = 192;
const THERMAL_RUNTIME_BYTES = 2048;
/** A live thermal frame goes in every so many live frames. */
const THERMAL_EVERY = 5;
const POWER = inStation('ina226');
/** A USB camera, as the `usbvideo` driver names its queue: by the MD5 of the camera's unique id. */
const USB_CAMERA_ID = 'usb-0c45:6366-SN0001';
const USB_CAMERA = inStation(`usbvideo/${createHash('md5').update(USB_CAMERA_ID).digest('hex')}`);
/** Where the `usbvideo` driver copies each command it takes. */
const USB_CAMERA_TX = inStation('usbvideo/tx');
/** Where the `usbvideo` driver publishes camera lifecycle and command results. */
const USB_CAMERA_RX = inStation('usbvideo/rx');
const MJPG = 0x4d4a5047;
const YUYV = 0x59555956;
/** What the sample camera offers, in the station's own order of preference: its first is its automatic choice. */
const USB_CAMERA_FORMATS = [
  { fourcc: MJPG, index: 1, width: 1280, height: 720, framesPerSecond: 30, guid: [1], frameIndex: 2 },
  { fourcc: MJPG, index: 1, width: 640, height: 480, framesPerSecond: 30, guid: [1], frameIndex: 1 },
  { fourcc: YUYV, index: 2, width: 640, height: 480, framesPerSecond: 30, guid: [2], frameIndex: 1 },
];
/** The fourccs the driver captures; a manual format in another is refused without a word. */
const USB_CAMERA_CAPTURED = [MJPG, YUYV];
/** How many frames a camera is away while the driver restarts it: the driver looks for cameras once a second. */
const USB_CAMERA_AWAY = 8;
/** The run every index entry of the sample station says it is of (`indexFrame`). */
const INDEX_RUN = '1';
/** A Wi-Fi lamp, as the station names its queue: by the address its configuration writes. The address is one kept for examples. */
const LAMP_ADDRESS = '192.0.2.10';
const LAMP = inStation(`wifi-lamp/${LAMP_ADDRESS}/rx`);
/** Where a station's drivers take commands from. */
const COMMANDS = inStation('commands');
/** The looks the sample lamp knows: a few of a real lamp's. */
const LAMP_MODES = ['off', 'solid', 'breathe', 'rainbow'];
/** A reading of the lamp goes in every so many frames: every two seconds while live. */
const LAMP_EVERY = 50;
/** A DOGZILLA Lite, as the `yahboom-dogzilla-lite` driver names its queues. */
const DOGZILLA_INFERENCE = inStation('yahboom-dogzilla-lite/inference');
const DOGZILLA_RX = inStation('yahboom-dogzilla-lite/rx');
const DOGZILLA_TX = inStation('yahboom-dogzilla-lite/tx');
const DOGZILLA_PORT = '/dev/ttyAMA0';
const DOGZILLA_SERIAL = process.env.MOCK_DOGZILLA_SERIAL ?? (STATION_ID === '' ? 'dogzilla-sim-01' : `dogzilla-sim-${STATION_ID}`);
const DOGZILLA_FIRMWARE = 'L3.1.9';
const INDEX = 'inference-states';
const STARTUPS = 'startups';

const MINUTE = 60;
const HISTORY_FPS = 10;
const LIVE_FPS = 25;
/** Four idle minutes, thirteen of takes, a restart, twelve more of takes, eleven idle. */
const HISTORY_SECONDS = 40 * MINUTE;
const RESTART_AT = 17 * MINUTE;
const RESTART_GAP = 40;

const STATION_UUID = '6c2e9f3a-1b47-4d5e-8a90-2f3c4d5e6a7b';
const VERSION = '0.1.0-beta.11';

/** The USB adapter the arm's servos hang off, as the bus state reports it. */
const BUS_INFO = { portName: '/dev/ttyUSB0', vid: 1027, pid: 24577, serialNumber: STATION_ID === '' ? 'usb-serial-A' : `usb-serial-${STATION_ID}`, manufacturer: 'FTDI', product: 'FT232R', portBaudRate: 1_000_000 };

type Phase = { kind: 'idle' } | { kind: 'take'; since: number } | { kind: 'down' };

/** The addresses a servo's registers are read from (`bench/servo.ts` in the console reads the same). */
const REGISTER = { torque: 0x28, goal: 0x2a, moving: 0x42, position: 0x38, velocity: 0x3a, voltage: 0x3e, temperature: 0x3f, status: 0x41, current: 0x45 } as const;
/** A whole register table, from address 0. */
const TABLE_BYTES = 0x47;

/** One servo's register table, as a station reads it off the servo: where it is, where it was told to go, and what it runs on. */
function registers(servo: ServoState & { torque?: boolean }): Uint8Array {
  const table = new Uint8Array(TABLE_BYTES);
  const word = (address: number, value: number): void => {
    table[address] = value & 0xff;
    table[address + 1] = (value >> 8) & 0xff;
  };
  table[REGISTER.torque] = servo.torque === false ? 0 : 1;
  table[REGISTER.moving] = servo.velocity === 0 ? 0 : 1;
  // A follower's servos run from 12 V; the console reads an arm's role from that.
  table[REGISTER.voltage] = 120;
  table[REGISTER.temperature] = 34 + Math.round(Math.min(10, servo.currentMa / 200));
  word(REGISTER.goal, servo.goal);
  word(REGISTER.position, servo.position);
  word(REGISTER.velocity, servo.velocity < 0 ? servo.velocity + 0x10000 : servo.velocity);
  word(REGISTER.current, servo.currentMa);
  return table;
}

function takeOrPause(seconds: number, take: number, pause: number): Phase {
  const inCycle = seconds % (take + pause);
  return inCycle < take ? { kind: 'take', since: inCycle } : { kind: 'idle' };
}

/** What the station is doing `seconds` into its recording. */
function phaseAt(seconds: number): Phase {
  if (seconds < 4 * MINUTE) {
    return { kind: 'idle' };
  }
  if (seconds < RESTART_AT) {
    return takeOrPause(seconds - 4 * MINUTE, 45, 15);
  }
  if (seconds < RESTART_AT + RESTART_GAP) {
    return { kind: 'down' };
  }
  if (seconds < 29 * MINUTE) {
    return takeOrPause(seconds - (RESTART_AT + RESTART_GAP), 42, 10);
  }
  return { kind: 'idle' };
}

/** Deterministic noise, so the history reads the same on every run. */
function seeded(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RichStation {
  readonly station = new MockStation();
  private readonly motion: ArmMotion;
  private readonly random = seeded(0x9f3a6c2e);
  /** Seconds of takes so far; the disk fills and the counters climb with them. */
  private worked = 0;
  private frames = 0;

  constructor(
    readonly arm: Arm = ARMS.so101,
    /** Whether the arm is reported through its servo bus alone, as a real station reports one. */
    readonly armOnBus = false,
    /** Whether a thermal camera records too, as a real station with a HikMicro one does: while live only, its frames being large. */
    readonly thermal = false,
    /** Whether a Wi-Fi lamp records too, and takes light commands. */
    readonly lamp = false,
    /** Whether the arm, once live, does what its servos are told and no longer moves by itself. */
    readonly obeys = false,
    /** Whether a DOGZILLA Lite records too, and answers built-in action and stop commands. */
    readonly dogzilla = false,
    /** When true, the mock DOGZILLA logs commands on `tx` and never writes `rx` (for timeout tests). */
    readonly dogzillaSilent = false,
    /** Whether a USB camera records too, and takes format commands. */
    readonly usbCamera = false,
  ) {
    // A queue of joints is told by how many servos report in it, and a console knows no robot of five that way.
    if (arm === ARMS.lamp && !armOnBus) {
      throw new Error('The Lamp is reported through its servo bus only: set MOCK_ARM_SOURCE=bus with MOCK_ARM=lamp. A queue of five joints is no robot a console knows.');
    }
    this.motion = new ArmMotion(arm);
    if (usbCamera) {
      // The driver makes both queues as it starts, before any command.
      this.station.ensureQueue(USB_CAMERA_TX);
      this.station.ensureQueue(USB_CAMERA_RX);
    }
  }

  /** The arm that does as it is told, from where the one that moves by itself now stands. */
  private obedient: ObedientArm | null = null;

  private obedientArm(): ObedientArm {
    this.obedient ??= new ObedientArm(
      this.arm,
      this.motion.servos(null, 1 / LIVE_FPS, () => 0).map((servo) => servo.position),
    );
    return this.obedient;
  }

  /**
   * Takes a client's message as the station's servo driver would: the register writes of a pack written to the
   * commands queue, for this station's bus, go to the arm. Anything else is left alone, as is every message where the
   * arm does not obey.
   */
  command(message: Uint8Array): void {
    if (!this.obeys) {
      return;
    }
    const write = normfs.ClientRequest.decode(message).write;
    // A client names the queue in full, or by its name within the station.
    if (!write || (write.queueId !== COMMANDS && write.queueId !== 'commands')) {
      return;
    }
    for (const packet of write.packets ?? []) {
      for (const command of commands.StationCommandsPack.decode(packet).commands ?? []) {
        if (command.type !== drivers.StationCommandType.STC_ST3215_COMMAND || !command.body) {
          continue;
        }
        const servo = st3215.Command.decode(command.body);
        if (servo.targetBusSerial === BUS_INFO.serialNumber && servo.write) {
          this.obedientArm().write(servo.write.motorId ?? 0, servo.write.address ?? 0, servo.write.value ?? new Uint8Array(0));
        }
      }
    }
  }

  /** Whether frames are being recorded live, as against the history recorded before. */
  private live = false;
  private thermalRecord: bigint | null = null;
  private thermalSequence = 0;
  /** The newest thermal block, which every live frame points at, as a station's index points at each queue's newest entry. */
  private thermalNewest: bigint | null = null;

  /**
   * A thermal camera's entry, as its driver writes one: a block of one frame,
   * stored raw with its runtime block, pointing at the device's record. The
   * record is written once and says there is no calibration, so a console
   * shows the frame as raw values. The picture is a warm disc wandering over
   * a cool field, so that a capture shows whether it arrived.
   */
  private thermalBlock(seconds: number, stamp: string): bigint {
    const station = this.station;
    if (this.thermalRecord === null) {
      this.thermalRecord = station.append(
        THERMAL_RECORD,
        pack(hikmicro.RxEnvelope, { deviceInfo: { usb: { product: 'Thermal camera', serialNumber: 'EA0000001' }, calibration: { attempted: true, ok: false, error: 'the station did not read it' } } }),
      );
    }
    const payload = new Uint8Array(THERMAL_WIDTH * THERMAL_HEIGHT * 2 + THERMAL_RUNTIME_BYTES);
    const plane = new DataView(payload.buffer);
    const centreX = THERMAL_WIDTH * (0.5 + 0.3 * Math.cos(seconds / 7));
    const centreY = THERMAL_HEIGHT * (0.5 + 0.3 * Math.sin(seconds / 5));
    for (let y = 0; y < THERMAL_HEIGHT; y += 1) {
      for (let x = 0; x < THERMAL_WIDTH; x += 1) {
        const distance = Math.hypot(x - centreX, y - centreY);
        const warm = Math.max(0, 1 - distance / 40);
        plane.setUint16((y * THERMAL_WIDTH + x) * 2, 6000 + Math.round(24000 * warm * warm) + ((x * 7 + y * 13) % 200), true);
      }
    }
    this.thermalSequence += 1;
    this.thermalNewest = station.append(
      THERMAL,
      pack(hikmicro.RxEnvelope, {
        frames: { sequence: this.thermalSequence, frameCount: 1, frames: [{ monotonicStampNs: stamp, localStampNs: stamp, payload }] },
        deviceInfoRef: { queue: THERMAL_RECORD, id: idToUintN(this.thermalRecord) },
      }),
    );
    return this.thermalNewest;
  }

  /** What the USB camera was last told to capture with: the station's choice, one format, or nothing. */
  private cameraAsked: 'automatic' | 'none' | (typeof USB_CAMERA_FORMATS)[number] = 'automatic';
  /** What the camera does: captures, is away for so many frames more while the driver restarts it, is disabled, or waits after an unmatched manual format for another command. */
  private cameraState: 'capturing' | 'disabled' | 'unmatched' | number = 0;
  private cameraNewest: bigint | null = null;
  private cameraSession: bigint | null = null;
  private cameraCopied: bigint | null = null;
  private cameraRxNewest: bigint | null = null;
  private cameraAnnounced = false;
  private cameraPendingCommand: Record<string, unknown> | null = null;
  /** The newest entry of the commands queue the camera's driver has taken. */
  private cameraTaken: bigint | null = null;

  private cameraEntry(stamp: string, type: usbvideo.RxEnvelopeType, more: Record<string, unknown> = {}): bigint {
    this.cameraNewest = this.station.append(
      USB_CAMERA,
      pack(usbvideo.RxEnvelope, { type, camera: { uniqueId: USB_CAMERA_ID, product: 'Sample USB camera', vendorId: 0x0c45, productId: 0x6366 }, stamp: { localStampNs: stamp, monotonicStampNs: stamp, appStartId: INDEX_RUN }, ...more }),
    );
    return this.cameraNewest;
  }

  private cameraRxEntry(stamp: string, type: usbvideo.RxEnvelopeType, more: Record<string, unknown> = {}): bigint {
    this.cameraRxNewest = this.station.append(
      USB_CAMERA_RX,
      pack(usbvideo.RxEnvelope, {
        type,
        queueId: USB_CAMERA,
        camera: { uniqueId: USB_CAMERA_ID, product: 'Sample USB camera', vendorId: 0x0c45, productId: 0x6366 },
        stamp: { localStampNs: stamp, monotonicStampNs: stamp, appStartId: INDEX_RUN },
        ...more,
      }),
    );
    return this.cameraRxNewest;
  }

  /**
   * The format commands written to the commands queue since the last frame,
   * taken as the `usbvideo` driver takes one: copied to `usbvideo/tx` and
   * answered on `usbvideo/rx`.
   */
  private takeCameraCommands(stamp: string): void {
    const station = this.station;
    const last = station.lastId(COMMANDS);
    if (last === null) {
      return;
    }
    for (let id = (this.cameraTaken ?? -1n) + 1n; id <= last; id += 1n) {
      const data = station.entry(COMMANDS, id);
      if (!data) {
        continue;
      }
      for (const command of commands.StationCommandsPack.decode(data).commands) {
        if (command.type !== drivers.StationCommandType.STC_USB_VIDEO_COMMAND || !command.body) {
          continue;
        }
        const asked = usbvideo.Command.decode(command.body);
        const txObject = { localStampNs: stamp, monotonicStampNs: stamp, appStartId: INDEX_RUN, commandId: command.commandId, targetCameraUniqueId: asked.targetCameraUniqueId, command: asked.toJSON() };
        this.cameraCopied = station.append(USB_CAMERA_TX, pack(usbvideo.TxEnvelope, txObject));
        const set = asked.setFormat;
        const manual = set?.mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_MANUAL;
        if (asked.targetCameraUniqueId.trim() !== USB_CAMERA_ID) {
          this.cameraRxEntry(stamp, usbvideo.RxEnvelopeType.ET_COMMAND_REJECTED, { camera: null, queueId: '', error: `camera ${asked.targetCameraUniqueId.trim()} is not connected`, command: txObject });
          continue;
        }
        if (!set || (manual && (!set.format || !USB_CAMERA_CAPTURED.includes(set.format.fourcc ?? 0)))) {
          this.cameraRxEntry(stamp, usbvideo.RxEnvelopeType.ET_COMMAND_REJECTED, { error: 'unsupported format command', command: txObject });
          continue;
        }
        if (this.cameraPendingCommand !== null) {
          this.cameraRxEntry(stamp, usbvideo.RxEnvelopeType.ET_COMMAND_FAILED, { error: 'superseded by a newer command', command: this.cameraPendingCommand });
        }
        this.cameraPendingCommand = txObject;
        if (manual) {
          const wanted = set.format!;
          const offered = USB_CAMERA_FORMATS.find(
            (one) =>
              one.fourcc === wanted.fourcc && one.index === wanted.index && one.width === wanted.width && one.height === wanted.height && Math.abs(one.framesPerSecond - (wanted.framesPerSecond ?? 0)) <= 0.05 && one.frameIndex === wanted.frameIndex && one.guid.join() === [...(wanted.guid ?? [])].join(),
          );
          this.cameraAsked = offered ?? { ...USB_CAMERA_FORMATS[0]!, width: 0 };
        } else {
          this.cameraAsked = set.mode === usbvideo.SetFormatMode.SET_FORMAT_MODE_NONE ? 'none' : 'automatic';
        }
        if (this.cameraState === 'capturing') {
          this.cameraEntry(stamp, usbvideo.RxEnvelopeType.ET_DEVICE_DISCONNECTED, { formats: USB_CAMERA_FORMATS });
          this.cameraRxEntry(stamp, usbvideo.RxEnvelopeType.ET_DEVICE_RECORDING_END, { formats: [this.cameraAsked === 'automatic' || this.cameraAsked === 'none' ? USB_CAMERA_FORMATS[0]! : this.cameraAsked] });
        }
        this.cameraState = USB_CAMERA_AWAY;
      }
    }
    this.cameraTaken = last;
  }

  /** The camera's entries for one frame; whether the station's frame points at its queue. */
  private recordCamera(stamp: string): boolean {
    if (!this.cameraAnnounced) {
      this.cameraRxEntry(stamp, usbvideo.RxEnvelopeType.ET_DEVICE_CONNECTED, { formats: USB_CAMERA_FORMATS });
      this.cameraAnnounced = true;
    }
    this.takeCameraCommands(stamp);
    if (typeof this.cameraState === 'number') {
      if (this.cameraState > 0) {
        this.cameraState -= 1;
        return false;
      }
      if (this.cameraAsked === 'none') {
        this.cameraState = 'disabled';
        this.cameraRxEntry(stamp, usbvideo.RxEnvelopeType.ET_DEVICE_DISABLED, { formats: USB_CAMERA_FORMATS });
        if (this.cameraPendingCommand !== null) {
          this.cameraRxEntry(stamp, usbvideo.RxEnvelopeType.ET_COMMAND_SUCCESS, { formats: [], command: this.cameraPendingCommand });
          this.cameraPendingCommand = null;
        }
        return false;
      }
      const format = this.cameraAsked === 'automatic' ? USB_CAMERA_FORMATS[0]! : this.cameraAsked;
      if (!USB_CAMERA_FORMATS.includes(format)) {
        this.cameraState = 'unmatched';
        if (this.cameraPendingCommand !== null) {
          this.cameraRxEntry(stamp, usbvideo.RxEnvelopeType.ET_COMMAND_REJECTED, { formats: USB_CAMERA_FORMATS, error: 'requested format is not available for this camera', command: this.cameraPendingCommand });
          this.cameraPendingCommand = null;
        }
        return false;
      }
      this.cameraEntry(stamp, usbvideo.RxEnvelopeType.ET_DEVICE_CONNECTED, { formats: USB_CAMERA_FORMATS });
      this.cameraEntry(stamp, usbvideo.RxEnvelopeType.ET_DEVICE_RECORDING_START, { formats: [format] });
      this.cameraRxEntry(stamp, usbvideo.RxEnvelopeType.ET_DEVICE_RECORDING_START, { formats: [format] });
      this.cameraSession = this.cameraEntry(stamp, usbvideo.RxEnvelopeType.ET_CAPTURE_SESSION, { formats: USB_CAMERA_FORMATS });
      this.cameraState = 'capturing';
    }
    if (this.cameraState !== 'capturing') {
      return false;
    }
    const format = this.cameraAsked === 'automatic' || this.cameraAsked === 'none' ? USB_CAMERA_FORMATS[0]! : this.cameraAsked;
    // No picture: a console's stream takes such a frame as a still it has nothing to show of.
    this.cameraEntry(stamp, usbvideo.RxEnvelopeType.ET_FRAMES, {
      sessionPtr: idToUintN(this.cameraSession!),
      frames: { format: { width: format.width, height: format.height, kind: video.FrameFormatKind.FF_JPEG }, stamps: [{ localStampNs: stamp, monotonicStampNs: stamp, appStartId: INDEX_RUN }] },
    });
    if (this.cameraPendingCommand !== null) {
      this.cameraRxEntry(stamp, usbvideo.RxEnvelopeType.ET_COMMAND_SUCCESS, { formats: [format], command: this.cameraPendingCommand });
      this.cameraPendingCommand = null;
    }
    return true;
  }

  /** The sample lamp's light, as the lamp would say it. */
  private readonly lampLight = { ok: true, mode: 'solid', color: '#ffaa00', bri: 40 };
  /** The newest entry of the lamp's queue, which every live frame points at. */
  private lampNewest: bigint | null = null;
  /** The newest entry of the commands queue this lamp has taken. */
  private lampTaken: bigint | null = null;
  /** What the lamp's driver writes before the next frame: that it took a command, and what became of it. */
  private readonly lampToWrite: Array<(stamp: string) => Record<string, unknown>> = [];

  /** An entry of the lamp's queue: every one carries the lamp's whole state. */
  private lampEntry(stamp: string, signalType: wifi_lamp.WifiLampSignalType, more: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      monotonicStampNs: stamp,
      localStampNs: stamp,
      appStartId: '2',
      signalType,
      address: LAMP_ADDRESS,
      online: true,
      state: { torque: false, light: { ...this.lampLight, modes: LAMP_MODES }, wifiRssi: -52, uptimeS: Math.round(this.frames / LIVE_FPS), appVersion: '1.0.0' },
      ...more,
    };
  }

  /**
   * The light commands written to the commands queue since the last frame,
   * answered as the `wifi-lamp` driver answers one: an entry that the command
   * was taken, then what became of it, each with the command's id. A mode the
   * lamp has not is refused by the lamp; a command that sets no light is
   * rejected, since this lamp takes nothing else.
   */
  private takeLampCommands(): void {
    const station = this.station;
    const last = station.lastId(COMMANDS);
    if (last === null) {
      return;
    }
    for (let id = (this.lampTaken ?? -1n) + 1n; id <= last; id += 1n) {
      const data = station.entry(COMMANDS, id);
      if (!data) {
        continue;
      }
      for (const command of commands.StationCommandsPack.decode(data).commands) {
        if (command.type !== drivers.StationCommandType.STC_WIFI_LAMP_COMMAND || !command.body) {
          continue;
        }
        const asked = wifi_lamp.Command.decode(command.body);
        if (asked.target !== '' && asked.target !== LAMP_ADDRESS) {
          continue;
        }
        const sent = { commandId: command.commandId, target: LAMP_ADDRESS, command: asked.toJSON() };
        this.lampToWrite.push((stamp) => this.lampEntry(stamp, wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND, { command: sent }));
        this.lampToWrite.push((stamp) => {
          const light = asked.light;
          if (!light) {
            return this.lampEntry(stamp, wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND_REJECTED, { command: sent, error: 'the sample lamp takes a light and nothing else' });
          }
          const mode = light.mode ?? '';
          if (mode !== '' && !LAMP_MODES.includes(mode)) {
            return this.lampEntry(stamp, wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND_FAILED, { command: sent, error: `the lamp answered 400: unknown mode '${mode}'` });
          }
          this.lampLight.mode = mode === '' ? this.lampLight.mode : mode;
          this.lampLight.color = (light.color ?? '') === '' ? this.lampLight.color : (light.color ?? '');
          this.lampLight.bri = light.setBri ? (light.bri ?? 0) : this.lampLight.bri;
          return this.lampEntry(stamp, wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND_SUCCESS, { command: sent });
        });
      }
    }
    this.lampTaken = last;
  }

  /** The newest entries of the DOGZILLA queues and the command cursor. */
  private dogzillaRxNewest: bigint | null = null;
  private dogzillaTxNewest: bigint | null = null;
  private dogzillaTaken: bigint | null = null;
  /** Active scripted motion for a DOGZILLA action: elapsed seconds, total duration, and peak deltas per servo. */
  private dogzillaScript: { elapsed: number; duration: number; from: number[]; peak: number[]; to: number[] } | null = null;
  /** Current resting servo angles for the mock DOGZILLA. */
  private dogzillaBaseAngles: number[] = [...DEFAULT_SERVO_ANGLES];

  private dogzillaDeviceInfo(): Record<string, unknown> {
    return {
      portName: DOGZILLA_PORT,
      baudRate: 115200,
      serialNumber: DOGZILLA_SERIAL,
      firmwareVersion: DOGZILLA_FIRMWARE,
      model: yahboom_dogzilla_lite.YahboomDogzillaLiteModel.YAHBOOM_DOGZILLA_LITE,
    };
  }

  private dogzillaAnglesNow(seconds: number, dt: number): { angles: number[]; positions: number[]; roll: number; pitch: number; yaw: number } {
    let angles: number[];
    let roll = 0.6 * Math.sin(seconds / 4);
    let pitch = 0.4 * Math.cos(seconds / 5);
    if (this.dogzillaScript) {
      this.dogzillaScript.elapsed += dt;
      const t = Math.min(1, this.dogzillaScript.elapsed / this.dogzillaScript.duration);
      const bump = Math.sin(Math.PI * t);
      angles = this.dogzillaScript.from.map((start, index) => {
        const end = this.dogzillaScript!.to[index]!;
        const peak = this.dogzillaScript!.peak[index]!;
        return start + (end - start) * t + peak * bump;
      });
      pitch += 2.5 * bump;
      if (t >= 1) {
        this.dogzillaBaseAngles = [...this.dogzillaScript.to];
        this.dogzillaScript = null;
      }
    } else {
      // Subtle weight shift that stays under the 1° motion threshold while still visibly alive.
      const shift = 0.5 * Math.sin(seconds / 3);
      angles = this.dogzillaBaseAngles.map((base, index) => (index < 12 && index % 3 === 1 ? base + shift : base));
    }
    const positions = angles.map((angle, index) => {
      if (index === 12) {
        return DEFAULT_SERVO_POSITIONS[12]!;
      }
      const delta = angle - DEFAULT_SERVO_ANGLES[index]!;
      return Math.max(0, Math.min(255, Math.round(DEFAULT_SERVO_POSITIONS[index]! + delta * 1.4)));
    });
    return { angles, positions, roll, pitch, yaw: 0 };
  }

  /** Reads DOGZILLA commands from `commands`, writes `tx` for every command, and `rx` + scripted motion for matching actions. */
  private takeDogzillaCommands(stamp: string): void {
    const station = this.station;
    const last = station.lastId(COMMANDS);
    if (last === null) {
      return;
    }
    for (let id = (this.dogzillaTaken ?? -1n) + 1n; id <= last; id += 1n) {
      const data = station.entry(COMMANDS, id);
      if (!data) {
        continue;
      }
      for (const command of commands.StationCommandsPack.decode(data).commands) {
        if (command.type !== drivers.StationCommandType.STC_YAHBOOM_DOGZILLA_LITE_COMMAND || !command.body) {
          continue;
        }
        const asked = yahboom_dogzilla_lite.Command.decode(command.body);
        const txPayload = {
          monotonicStampNs: stamp,
          localStampNs: stamp,
          appStartId: '2',
          commandId: command.commandId,
          targetDeviceSerial: asked.targetDeviceSerial,
          command: asked.toJSON(),
        };
        // The driver writes every command it takes to `tx`, whatever its target serial.
        this.dogzillaTxNewest = station.append(DOGZILLA_TX, pack(yahboom_dogzilla_lite.TxEnvelope, txPayload));
        const target = asked.targetDeviceSerial ?? '';
        if (target !== '' && target !== DOGZILLA_SERIAL) {
          continue;
        }
        if (this.dogzillaSilent) {
          continue;
        }
        if (asked.action) {
          this.dogzillaRxNewest = station.append(
            DOGZILLA_RX,
            pack(yahboom_dogzilla_lite.RxEnvelope, {
              monotonicStampNs: stamp,
              localStampNs: stamp,
              appStartId: '2',
              signalType: yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_SUCCESS,
              device: this.dogzillaDeviceInfo(),
              command: txPayload,
            }),
          );
          const from = [...this.dogzillaBaseAngles];
          const to = [...DEFAULT_SERVO_ANGLES];
          const peak = Array.from({ length: DEFAULT_SERVO_ANGLES.length }, () => 0);
          if (asked.action.action === yahboom_dogzilla_lite.ActionType.ACTION_LIE_DOWN) {
            for (const leg of [0, 3, 6, 9]) {
              to[leg] = -60;
              to[leg + 1] = 40;
            }
          } else {
            for (const leg of [0, 3, 6, 9]) {
              peak[leg] = -14;
              peak[leg + 1] = 16;
            }
            if (asked.action.action === yahboom_dogzilla_lite.ActionType.ACTION_WAVE || asked.action.action === yahboom_dogzilla_lite.ActionType.ACTION_ARM_DEMO) {
              peak[13] = 25;
              peak[14] = -20;
            }
          }
          this.dogzillaScript = { elapsed: 0, duration: 0.6, from, peak, to };
        } else if (asked.movement) {
          // Neutral stop gets no COMMAND_SUCCESS on `rx`, matching the real driver; stop any scripted motion.
          this.dogzillaScript = null;
        }
      }
    }
    this.dogzillaTaken = last;
  }

  private noise(): number {
    return this.random() * 2 - 1;
  }

  /** Appends one frame recorded `seconds` into the recording, `dt` after the previous one. */
  frame(seconds: number, dt: number, phase: Phase, stampNs: bigint): void {
    const station = this.station;
    const stamp = stampNs.toString();
    const pointers: Array<{ queueId: string; queueType: drivers.QueueDataType; ptr: bigint }> = [];
    const moving = phase.kind === 'take';
    if (moving) {
      this.worked += dt;
    }

    // System: four cores, memory, two temperature sensors, one disk, one interface.
    const usage = [0, 1, 2, 3].map((core) => 18 + 26 * (moving ? 1 : 0) + 5 * this.noise() + 6 * Math.sin(seconds / 7 + core));
    const system = station.append(
      SYSTEM,
      pack(sysinfo.Envelope, {
        localStampNs: stamp,
        monotonicStampNs: stamp,
        appStartId: seconds < RESTART_AT ? '1' : '2',
        data: {
          hostname: STATION_ID === '' ? 'bench-arm-01' : `${STATION_ID}-arm-01`,
          name: STATION_ID === '' ? 'bench-arm-01' : `${STATION_ID}-arm-01`,
          uniqueId: STATION_UUID,
          cpuArch: 'aarch64',
          physicalCoreCount: 4,
          cpu: usage.map((value, core) => ({ name: `core${core}`, usage: Math.max(1, Math.min(99, value)) })),
          memory: { totalBytes: '1073741824', usedBytes: String(Math.round(420_000_000 + 60_000_000 * ((seconds / 300) % 1))) },
          temperatures: [
            { id: 'cpu-thermal', name: 'cpu-thermal', value: 44 + 9 * (moving ? 1 : 0) + 1.5 * this.noise(), max: 85, critical: 95 },
            { id: 'pmic-thermal', name: 'pmic-thermal', value: 38 + 3 * Math.sin(seconds / 40), max: 85, critical: 95 },
          ],
          disks: [
            {
              kind: 'disk',
              name: 'mmcblk0',
              mountPoint: '/',
              totalSpaceBytes: '128000000000',
              availableSpaceBytes: String(Math.round(61_000_000_000 - 1_600_000 * this.worked)),
            },
          ],
          networks: [
            {
              iface: 'eth0',
              macAddress: 'b8:27:eb:6c:2e:9f',
              ips: [{ addr: '192.168.1.42' }],
              bytesReceived: String(Math.round(2_400_000 * seconds + 18_000_000 * this.worked)),
            },
          ],
        },
      }),
    );
    pointers.push({ queueId: SYSTEM, queueType: Q.QDT_SYSTEM, ptr: system });

    const servos: Array<ServoState & { torque?: boolean }> =
      this.obeys && this.live ? this.obedientArm().servos(dt, () => this.noise()) : this.motion.servos(moving ? phase.since : null, dt, () => this.noise());

    // The arm as a queue of joints: one servo per joint of its description, with position, goal, current and speed.
    if (!this.armOnBus) {
      const joints = servos.map((servo) => ({ ...servo, monotonicStampNs: stamp }));
      const frame = station.append(ARM, pack(normvla.Frame, { monotonicStampNs: stamp, joints }));
      pointers.push({ queueId: ARM, queueType: Q.QDT_INFERENCE_FRAMES, ptr: frame });
    }

    // The servo bus: each motor's calibrated range, and, where the arm is reported through it, its registers.
    const bus = station.append(
      BUS,
      pack(st3215.InferenceState, {
        buses: [
          {
            bus: BUS_INFO,
            motors: this.arm.motors.map((motor, index) => ({ id: index + 1, rangeMin: motor.rangeMin, rangeMax: motor.rangeMax, ...(this.armOnBus ? { state: registers(servos[index]!) } : {}) })),
          },
        ],
      }),
    );
    pointers.push({ queueId: BUS, queueType: Q.QDT_ST3215_INFERENCE, ptr: bus });

    // The bus's meta entry, as a real station with a servo bus points at one in every frame: calibration freezes and the like.
    // A client with no decoder for it read every frame as failing, and chained every frame to the one before it.
    const meta = station.append(
      META,
      pack(st3215.MetaEnvelope, {
        localStampNs: stamp,
        monotonicStampNs: stamp,
        type: st3215.MetaEnvelopeType.MET_FREEZE_CALIBRATION,
        busSerial: BUS_INFO.serialNumber,
        arcs: this.arm.motors.map((motor, index) => ({ motorId: index + 1, minAngle: motor.rangeMin, maxAngle: motor.rangeMax })),
      }),
    );
    pointers.push({ queueId: META, queueType: Q.QDT_ST3215_META, ptr: meta });

    if (moving) {
      const camera = station.append(CAMERA, new Uint8Array(96));
      pointers.push({ queueId: CAMERA, queueType: Q.QDT_USB_VIDEO_FRAMES, ptr: camera });
      if (this.frames % 6 === 0) {
        const link = station.append(
          LINK,
          pack(st3215.TxEnvelope, {
            localStampNs: stamp,
            monotonicStampNs: stamp,
            targetBusSerial: BUS_INFO.serialNumber,
            commandId: new Uint8Array([this.frames & 255]),
          }),
        );
        pointers.push({ queueId: LINK, queueType: Q.QDT_ST3215_SERIAL_TX, ptr: link });
      }
    }

    if (this.frames % 2 === 0) {
      const power = station.append(
        POWER,
        pack(ina226.RxEnvelope, {
          localStampNs: stamp,
          monotonicStampNs: stamp,
          signalType: 'INA226_REGISTERS_SNAPSHOT',
          device: { id: 'arm', i2cBus: 1, i2cAddress: 64 },
          data: new Uint8Array(20),
        }),
      );
      pointers.push({ queueId: POWER, queueType: Q.QDT_INA226_RX, ptr: power });
    }

    // A thermal camera records while the station is live, a frame every so many; its frames are too large to hold in the
    // history. Every live frame points at the newest block, as a station's index points at each queue's newest entry.
    if (this.thermal && this.live) {
      if (this.frames % THERMAL_EVERY === 0) {
        this.thermalBlock(seconds, stamp);
      }
      if (this.thermalNewest !== null) {
        pointers.push({ queueId: THERMAL, queueType: Q.QDT_HIKMICRO_THERMAL, ptr: this.thermalNewest });
      }
    }

    // A Wi-Fi lamp is read by its driver now and then, and answers a command in between. A command's entries and the
    // reading the driver takes after it are all written before this frame, which points at the newest: the reading.
    // A real station writes a frame for each, and a client's live feed takes the newest at each poll, which comes to
    // the same: the answer is in the queue, and need be in no frame a client was handed.
    if (this.lamp) {
      this.takeLampCommands();
      const answered = this.lampToWrite.splice(0);
      const reading = (at: string) => this.lampEntry(at, wifi_lamp.WifiLampSignalType.WIFI_LAMP_STATE);
      for (const write of [...answered, ...(answered.length > 0 || this.lampNewest === null || this.frames % LAMP_EVERY === 0 ? [reading] : [])]) {
        this.lampNewest = station.append(LAMP, pack(wifi_lamp.RxEnvelope, write(stamp)));
      }
      if (this.lampNewest !== null) {
        pointers.push({ queueId: LAMP, queueType: Q.QDT_WIFI_LAMP_RX, ptr: this.lampNewest });
      }
    }

    if (this.usbCamera) {
      if (this.recordCamera(stamp)) {
        pointers.push({ queueId: USB_CAMERA, queueType: Q.QDT_USB_VIDEO_FRAMES, ptr: this.cameraNewest! });
      }
      if (this.cameraCopied !== null) {
        pointers.push({ queueId: USB_CAMERA_TX, queueType: Q.QDT_USB_VIDEO_TX, ptr: this.cameraCopied });
      }
      if (this.cameraRxNewest !== null) {
        pointers.push({ queueId: USB_CAMERA_RX, queueType: Q.QDT_USB_VIDEO_RX, ptr: this.cameraRxNewest });
      }
    }

    if (this.dogzilla) {
      this.takeDogzillaCommands(stamp);
      const state = this.dogzillaAnglesNow(seconds, dt);
      const device = this.dogzillaDeviceInfo();
      const status = {
        batteryLevel: 84,
        model: yahboom_dogzilla_lite.YahboomDogzillaLiteModel.YAHBOOM_DOGZILLA_LITE,
        firmwareVersion: DOGZILLA_FIRMWARE,
        servoPositions: state.positions,
        servoAngles: state.angles,
        orientation: { roll: state.roll, pitch: state.pitch, yaw: state.yaw },
      };
      const inference = station.append(
        DOGZILLA_INFERENCE,
        pack(yahboom_dogzilla_lite.InferenceState, {
          devices: [
            {
              device,
              status,
              monotonicStampNs: stamp,
              systemStampNs: stamp,
              isConnected: true,
            },
          ],
        }),
      );
      pointers.push({ queueId: DOGZILLA_INFERENCE, queueType: Q.QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE, ptr: inference });
      if (this.dogzillaRxNewest === null || this.frames % 50 === 0) {
        this.dogzillaRxNewest = station.append(
          DOGZILLA_RX,
          pack(yahboom_dogzilla_lite.RxEnvelope, {
            monotonicStampNs: stamp,
            localStampNs: stamp,
            appStartId: '2',
            signalType: yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_STATUS_UPDATE,
            device,
            status,
          }),
        );
      }
      pointers.push({ queueId: DOGZILLA_RX, queueType: Q.QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_RX, ptr: this.dogzillaRxNewest });
      if (this.dogzillaTxNewest !== null) {
        pointers.push({ queueId: DOGZILLA_TX, queueType: Q.QDT_YAHBOOM_DOGZILLA_LITE_SERIAL_TX, ptr: this.dogzillaTxNewest });
      }
    }

    const index = station.append(INDEX, indexFrame(pointers, stampNs));
    this.frames += 1;

    // The station writes a startup marker with the first frame of each of its runs.
    if (this.frames === 1 || (seconds >= RESTART_AT + RESTART_GAP && seconds - dt < RESTART_GAP)) {
      station.append(
        STARTUPS,
        pack(startups.StationStartup, {
          localStampNs: stamp,
          monotonicStampNs: stamp,
          appStartId: seconds < RESTART_AT ? '1' : '2',
          stationUuid: new TextEncoder().encode(STATION_UUID),
          version: VERSION,
          gitHash: '79fd925',
          inferenceQueuePtr: idToUintN(index),
        }),
      );
    }
  }

  /** Records the last `seconds` of the schedule so that the recording ends at `nowMs`. The same on every run. */
  recordHistory(nowMs = Date.now(), seconds = HISTORY_SECONDS): void {
    const from = HISTORY_SECONDS - seconds;
    const start = nowMs - seconds * 1000;
    for (let n = 0; n < seconds * HISTORY_FPS; n += 1) {
      const at = from + n / HISTORY_FPS;
      const phase = phaseAt(at);
      if (phase.kind === 'down') {
        continue;
      }
      this.frame(at, 1 / HISTORY_FPS, phase, BigInt(Math.round(start + n * (1000 / HISTORY_FPS))) * 1_000_000n);
    }
  }

  /** Keeps recording: one long take, so a capture at any moment shows the arm moving, or, where the arm obeys, what it is told to do. Returns what stops it. */
  follow(nowMs = Date.now()): () => void {
    this.live = true;
    let before = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const seconds = HISTORY_SECONDS + (now - nowMs) / 1000;
      // An arm that obeys rests until it is told to move, and the station with it. Its servos turn by the clock, not
      // by the frame, so that a late frame does not make a move take longer than its speed says.
      const phase: Phase = this.obeys ? { kind: 'idle' } : { kind: 'take', since: seconds - HISTORY_SECONDS };
      const dt = this.obeys ? Math.min(0.5, Math.max(0.001, (now - before) / 1000)) : 1 / LIVE_FPS;
      before = now;
      this.frame(seconds, dt, phase, BigInt(now) * 1_000_000n);
    }, 1000 / LIVE_FPS);
    return () => {
      this.live = false;
      clearInterval(timer);
    };
  }
}

const FILE_TYPES: Record<string, string> = {
  '.urdf': 'application/xml',
  '.stl': 'application/octet-stream',
  '.dae': 'model/vnd.collada+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

/** Where a station serves the Lamp's description and meshes: beside the arms'. */
const LAMP_SERVED = '/devices/lamp';

/**
 * The folder the repository keeps the Lamp's description and meshes in, which
 * is not among the viewer's files; null where there is none. It is looked for
 * upwards from this file, because the bundle made of this file lies deeper in
 * the package than the file does.
 */
function lampFiles(): string | null {
  for (let folder = path.dirname(fileURLToPath(import.meta.url)); ; folder = path.dirname(folder)) {
    const files = path.join(folder, 'hardware', 'lamp', 'simulation');
    if (existsSync(path.join(files, 'nc_lamp.urdf'))) {
      return files;
    }
    if (path.dirname(folder) === folder) {
      return null;
    }
  }
}

/**
 * Serves the web viewer's files, as a station does: the robots' descriptions
 * and their meshes are among them, and the Lamp's are served with them from
 * their own folder. Only files under `root` and under that folder are
 * reachable.
 */
export function serveViewerFiles(root: string): RequestListener {
  const lamp = lampFiles();
  return async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://station').pathname);
      const [folder, within] = lamp !== null && pathname.startsWith(`${LAMP_SERVED}/`) ? [lamp, pathname.slice(LAMP_SERVED.length)] : [root, pathname];
      const file = path.resolve(folder, `.${within}`);
      if (file !== folder && !file.startsWith(`${folder}${path.sep}`)) {
        response.writeHead(403).end();
        return;
      }
      const body = await readFile(file);
      response
        .writeHead(200, {
          'content-type': FILE_TYPES[path.extname(file)] ?? 'application/octet-stream',
          'content-length': body.length,
          // So that the board can be looked at in a browser; the app lets these files through itself.
          'access-control-allow-origin': '*',
        })
        .end(body);
    } catch {
      response.writeHead(404).end('not found');
    }
  };
}

/**
 * The rich profile of the mock station: its history, a WebSocket, and the live
 * take; and, where `MOCK_DEVICES_DIR` names the web viewer's files, those
 * files on the same port, as a station serves them. Returns what stops it.
 */
export async function serveRichStation(port = 0): Promise<() => Promise<void>> {
  const requested = (process.env.MOCK_ARM ?? 'so101') as ArmId;
  if (!(requested in ARMS)) {
    throw new Error(`MOCK_ARM=${process.env.MOCK_ARM} is not a robot the sample station has; one of: ${Object.keys(ARMS).join(', ')}`);
  }
  const rich = new RichStation(
    ARMS[requested],
    process.env.MOCK_ARM_SOURCE === 'bus',
    process.env.MOCK_THERMAL === '1',
    process.env.MOCK_LAMP === '1',
    process.env.MOCK_ARM_OBEYS === '1',
    process.env.MOCK_DOGZILLA === '1',
    process.env.MOCK_DOGZILLA_SILENT === '1',
    process.env.MOCK_USB_CAMERA === '1',
  );
  rich.recordHistory();

  const files = process.env.MOCK_DEVICES_DIR ? createServer(serveViewerFiles(path.resolve(process.env.MOCK_DEVICES_DIR))) : undefined;
  const sockets = new WebSocketServer(files ? { server: files } : { port, host: '127.0.0.1' });
  sockets.on('connection', (socket) => {
    socket.binaryType = 'arraybuffer';
    socket.on('message', (data) => {
      // A follow is answered as its entries are written, to the connection that asked: as a station answers one.
      const message = new Uint8Array(data as ArrayBuffer);
      rich.command(message);
      for (const reply of rich.station.handle(message, (bytes) => socket.send(bytes), socket)) {
        socket.send(reply);
      }
    });
    socket.on('close', () => rich.station.disconnect(socket));
  });
  if (files) {
    files.listen(port, '127.0.0.1');
  }
  await once(files ?? sockets, 'listening');
  const bound = (files ?? sockets).address();
  console.log(`MOCK_STATION_URL=ws://127.0.0.1:${typeof bound === 'object' && bound ? bound.port : port}/api`);

  const stopFollowing = rich.follow();
  return async () => {
    stopFollowing();
    sockets.close();
    if (files) {
      await new Promise<void>((done) => files.close(() => done()));
    }
  };
}
