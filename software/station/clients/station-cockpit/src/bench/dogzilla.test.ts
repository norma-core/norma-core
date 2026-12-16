import { commands, drivers, yahboom_dogzilla_lite } from '@normacore/station-client';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SERVO_ANGLES, DEFAULT_SERVO_POSITIONS } from '../robot/devices.mjs';
import {
  DOGZILLA_ACTIONS,
  DOGZILLA_MOTION,
  dogzillaActionCode,
  dogzillaActionPack,
  dogzillaCommandsQueue,
  dogzillaRxQueue,
  dogzillaStopPack,
  dogzillaTxQueue,
  runDogzillaAction,
  sharedSerialProblem,
  stopDogzilla,
  type DogzillaStation,
} from './dogzilla.ts';
import { NO_FACTS, type DogzillaFacts, type StationFacts } from './facts.ts';
import type { QueueEntry } from './lamp.ts';
import { MOTION } from './motion.ts';

function dogzillaFacts(overrides: Partial<DogzillaFacts> = {}): DogzillaFacts {
  return {
    id: '/st/yahboom-dogzilla-lite/inference',
    device: 'st',
    port: '/dev/ttyAMA0',
    serial: 'dog-01',
    model: 'dogzilla-lite',
    firmware: 'L3.1.9',
    connected: true,
    battery: 82,
    roll: 0.2,
    pitch: -0.4,
    yaw: 15,
    positions: [...DEFAULT_SERVO_POSITIONS],
    angles: [...DEFAULT_SERVO_ANGLES],
    stampMs: 1000,
    ageMs: 20,
    ...overrides,
  };
}

function encodeInference(port: string, serial: string, angles: number[], stampMs: number, connected = true): Uint8Array {
  const ns = String(Math.round(stampMs) * 1_000_000);
  return Uint8Array.from(
    yahboom_dogzilla_lite.InferenceState.encode(
      yahboom_dogzilla_lite.InferenceState.fromObject({
        devices: [
          {
            device: { portName: port, serialNumber: serial, firmwareVersion: 'L3.1.9', model: yahboom_dogzilla_lite.YahboomDogzillaLiteModel.YAHBOOM_DOGZILLA_LITE },
            status: { batteryLevel: 82, servoPositions: DEFAULT_SERVO_POSITIONS, servoAngles: angles, orientation: { roll: 0, pitch: 0, yaw: 0 } },
            monotonicStampNs: ns,
            systemStampNs: ns,
            isConnected: connected,
          },
        ],
      }),
    ).finish(),
  );
}

function encodeTx(commandId: Uint8Array, serial: string): Uint8Array {
  return Uint8Array.from(
    yahboom_dogzilla_lite.TxEnvelope.encode({ commandId, targetDeviceSerial: serial }).finish(),
  );
}

function encodeRx(
  signalType: yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType,
  commandId: Uint8Array,
  errorMessage = '',
): Uint8Array {
  return Uint8Array.from(
    yahboom_dogzilla_lite.RxEnvelope.encode({
      signalType,
      command: { commandId },
      errorMessage,
    }).finish(),
  );
}

interface FakeDriver {
  station: DogzillaStation;
  queues: Map<string, QueueEntry[]>;
  enqueued: Array<{ queueId: string; packets: readonly Uint8Array[] }>;
  append(queueId: string, data: Uint8Array): bigint;
}

function fakeStation(
  target: DogzillaFacts,
  options: {
    all?: DogzillaFacts[];
    live?: boolean;
    allowed?: boolean;
    onEnqueue?: (cmd: commands.StationCommandsPack['commands'][number], decoded: yahboom_dogzilla_lite.Command, driver: FakeDriver) => void;
  } = {},
): FakeDriver {
  const queues = new Map<string, QueueEntry[]>();
  const enqueued: Array<{ queueId: string; packets: readonly Uint8Array[] }> = [];
  const append = (queueId: string, data: Uint8Array): bigint => {
    const list = queues.get(queueId) ?? [];
    const id = BigInt(list.length);
    list.push({ id, data });
    queues.set(queueId, list);
    return id;
  };
  append(target.id, encodeInference(target.port, target.serial, target.angles, 1000, target.connected));

  const facts: StationFacts = { ...NO_FACTS, dogzillas: options.all ?? [target] };
  const driver: FakeDriver = {
    queues,
    enqueued,
    append,
    station: {
      facts: () => facts,
      live: () => options.live ?? true,
      allowed: () => options.allowed ?? true,
      enqueue: async (queueId, packets) => {
        enqueued.push({ queueId, packets });
        for (const packet of packets) {
          for (const cmd of commands.StationCommandsPack.decode(packet).commands) {
            if (cmd.body) {
              options.onEnqueue?.(cmd, yahboom_dogzilla_lite.Command.decode(cmd.body), driver);
            }
          }
        }
        return [];
      },
      entriesAfter: async (queueId, after) => {
        const list = queues.get(queueId);
        if (!list || list.length === 0) {
          throw new Error(`queue-not-found: ${queueId}`);
        }
        if (after === null) {
          return [list[list.length - 1]!];
        }
        return list.filter((entry) => entry.id > after);
      },
    },
  };
  return driver;
}

const FAST = { pollMs: 5, replyMs: 60, restMs: 200, noMoveMs: 60, followMs: 120 };

describe('DOGZILLA actions, packs and guards', () => {
  it('derives the action list from the protobuf enum without unspecified', () => {
    expect(DOGZILLA_ACTIONS).toContain('stand_up');
    expect(DOGZILLA_ACTIONS).toContain('lie_down');
    expect(DOGZILLA_ACTIONS).toContain('wave');
    expect(DOGZILLA_ACTIONS).toContain('restore_default');
    expect(DOGZILLA_ACTIONS).not.toContain('unspecified');
    expect(dogzillaActionCode('STAND_UP')).toEqual({ name: 'stand_up', code: yahboom_dogzilla_lite.ActionType.ACTION_STAND_UP });
    expect(dogzillaActionCode('backflip')).toBeNull();
  });

  it('derives sibling commands, rx and tx queues with or without a station prefix', () => {
    expect(dogzillaCommandsQueue({ id: '/st/yahboom-dogzilla-lite/inference' })).toBe('/st/commands');
    expect(dogzillaRxQueue({ id: '/st/yahboom-dogzilla-lite/inference' })).toBe('/st/yahboom-dogzilla-lite/rx');
    expect(dogzillaTxQueue({ id: '/st/yahboom-dogzilla-lite/inference' })).toBe('/st/yahboom-dogzilla-lite/tx');
    expect(dogzillaCommandsQueue({ id: 'yahboom-dogzilla-lite/inference' })).toBe('commands');
    expect(dogzillaRxQueue({ id: 'yahboom-dogzilla-lite/inference' })).toBe('yahboom-dogzilla-lite/rx');
    expect(dogzillaTxQueue({ id: 'yahboom-dogzilla-lite/inference' })).toBe('yahboom-dogzilla-lite/tx');
  });

  it('encodes action and neutral-only stop packs', () => {
    const id = new Uint8Array([1, 2, 3, 4]);
    const actionPack = commands.StationCommandsPack.decode(dogzillaActionPack('dog-01', yahboom_dogzilla_lite.ActionType.ACTION_WAVE, id));
    expect(actionPack.commands).toHaveLength(1);
    expect(actionPack.commands[0]!.type).toBe(drivers.StationCommandType.STC_YAHBOOM_DOGZILLA_LITE_COMMAND);
    const actionBody = yahboom_dogzilla_lite.Command.decode(actionPack.commands[0]!.body!);
    expect(actionBody.targetDeviceSerial).toBe('dog-01');
    expect(actionBody.action?.action).toBe(yahboom_dogzilla_lite.ActionType.ACTION_WAVE);

    const stopPack = commands.StationCommandsPack.decode(dogzillaStopPack('dog-01', id));
    const stopBody = yahboom_dogzilla_lite.Command.decode(stopPack.commands[0]!.body!);
    expect(stopBody.targetDeviceSerial).toBe('dog-01');
    expect(stopBody.movement).toMatchObject({
      moveX: DOGZILLA_MOTION.neutralMovement,
      moveY: DOGZILLA_MOTION.neutralMovement,
      moveYaw: DOGZILLA_MOTION.neutralMovement,
    });
  });

  it('refuses targeting when another DOGZILLA would also receive the command', () => {
    const oneEmpty = dogzillaFacts({ port: '/dev/ttyAMA0', serial: '' });
    expect(sharedSerialProblem(oneEmpty, [oneEmpty])).toBeNull();

    const secondEmpty = dogzillaFacts({ port: '/dev/ttyUSB1', serial: '' });
    expect(sharedSerialProblem(oneEmpty, [oneEmpty, secondEmpty])).toContain('empty');

    const sameA = dogzillaFacts({ port: '/dev/ttyAMA0', serial: 'pi-123' });
    const sameB = dogzillaFacts({ port: '/dev/ttyUSB1', serial: 'pi-123' });
    expect(sharedSerialProblem(sameA, [sameA, sameB])).toContain('shares serial');

    const distinct = dogzillaFacts({ port: '/dev/ttyUSB1', serial: 'pi-456' });
    expect(sharedSerialProblem(sameA, [sameA, distinct])).toBeNull();
  });
});

describe('runDogzillaAction and stopDogzilla', () => {
  it('refuses unknown action, stale station, no Motion, disconnected device, and shared serial without sending', async () => {
    const target = dogzillaFacts();
    const driver = fakeStation(target);
    const unknown = await runDogzillaAction(driver.station, target, 'dance', FAST);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.sent).toBe(false);
      expect(unknown.problem).toContain('stand_up');
    }

    const notLive = await runDogzillaAction(fakeStation(target, { live: false }).station, target, 'stand_up', FAST);
    expect(notLive.ok).toBe(false);

    const noMotion = await runDogzillaAction(fakeStation(target, { allowed: false }).station, target, 'stand_up', FAST);
    expect(noMotion.ok).toBe(false);

    const disconnected = dogzillaFacts({ connected: false });
    const disc = await runDogzillaAction(fakeStation(disconnected).station, disconnected, 'stand_up', FAST);
    expect(disc.ok).toBe(false);
    if (!disc.ok) {
      expect(disc.problem).toContain('disconnected');
    }

    const twin = dogzillaFacts({ port: '/dev/ttyUSB1', serial: target.serial });
    const shared = await runDogzillaAction(fakeStation(target, { all: [target, twin] }).station, target, 'stand_up', FAST);
    expect(shared.ok).toBe(false);
    if (!shared.ok) {
      expect(shared.sent).toBe(false);
      expect(shared.problem).toContain('shares serial');
    }

    // Stale or missing DOGZILLA reading is refused even while the station itself is live and connected.
    const stale = dogzillaFacts({ ageMs: MOTION.oldestReadingMs + 500 });
    const staleRes = await runDogzillaAction(fakeStation(stale).station, stale, 'stand_up', FAST);
    expect(staleRes.ok).toBe(false);
    if (!staleRes.ok) {
      expect(staleRes.sent).toBe(false);
      expect(staleRes.problem).toContain('too stale');
    }

    const unstamped = dogzillaFacts({ ageMs: null });
    const unstampedRes = await runDogzillaAction(fakeStation(unstamped).station, unstamped, 'stand_up', FAST);
    expect(unstampedRes.ok).toBe(false);
    if (!unstampedRes.ok) {
      expect(unstampedRes.sent).toBe(false);
      expect(unstampedRes.problem).toContain('no timestamp');
    }

    const noServos = dogzillaFacts({ angles: [] });
    const noServosRes = await runDogzillaAction(fakeStation(noServos).station, noServos, 'stand_up', FAST);
    expect(noServosRes.ok).toBe(false);
    if (!noServosRes.ok) {
      expect(noServosRes.sent).toBe(false);
      expect(noServosRes.problem).toContain('no servo reading');
    }

    const missing = await runDogzillaAction(fakeStation(target, { all: [] }).station, target, 'stand_up', FAST);
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.sent).toBe(false);
      expect(missing.problem).toContain('no reading');
    }
    expect(driver.enqueued).toHaveLength(0);
  });

  it('confirms an action on rx and follows servos through motion to rest', async () => {
    const target = dogzillaFacts();
    const moved = [...DEFAULT_SERVO_ANGLES];
    moved[1] = DEFAULT_SERVO_ANGLES[1]! + 18; // +18° on FL thigh
    const driver = fakeStation(target, {
      onEnqueue: (cmd, _body, d) => {
        const id = cmd.commandId!;
        d.append(dogzillaTxQueue(target), encodeTx(id, target.serial));
        d.append(dogzillaRxQueue(target), encodeRx(yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_SUCCESS, id));
        // Motion then 250 ms of still entries (>= FAST.restMs = 200 ms).
        d.append(target.id, encodeInference(target.port, target.serial, moved, 1100));
        d.append(target.id, encodeInference(target.port, target.serial, moved, 1200));
        d.append(target.id, encodeInference(target.port, target.serial, moved, 1350));
      },
    });
    const outcome = await runDogzillaAction(driver.station, target, 'stand_up', FAST);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.action).toBe('stand_up');
      expect(outcome.result.motion).toBe('rest');
      expect(outcome.result.maxChangeDeg).toBe(18);
      expect(outcome.result.said).toContain('followed to rest');
    }
  });

  it('reports when a confirmed action moves nothing within noMoveMs', async () => {
    const target = dogzillaFacts();
    const driver = fakeStation(target, {
      onEnqueue: (cmd, _body, d) => {
        const id = cmd.commandId!;
        d.append(dogzillaTxQueue(target), encodeTx(id, target.serial));
        d.append(dogzillaRxQueue(target), encodeRx(yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_SUCCESS, id));
        d.append(target.id, encodeInference(target.port, target.serial, [...DEFAULT_SERVO_ANGLES], 1100));
      },
    });
    const outcome = await runDogzillaAction(driver.station, target, 'stand_up', FAST);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.motion).toBe('none');
      expect(outcome.result.said).toContain('moved nothing');
    }
  });

  it('reports still moving when servos keep changing past followMs', async () => {
    const target = dogzillaFacts();
    let timer: ReturnType<typeof setInterval> | null = null;
    let step = 0;
    const driver = fakeStation(target, {
      onEnqueue: (cmd, _body, d) => {
        const id = cmd.commandId!;
        d.append(dogzillaTxQueue(target), encodeTx(id, target.serial));
        d.append(dogzillaRxQueue(target), encodeRx(yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_SUCCESS, id));
        timer = setInterval(() => {
          step += 1;
          const angles = [...DEFAULT_SERVO_ANGLES];
          angles[1] = 20 + (step % 2 === 0 ? 10 : -10);
          d.append(target.id, encodeInference(target.port, target.serial, angles, 1000 + step * 10));
        }, 5);
      },
    });
    try {
      const outcome = await runDogzillaAction(driver.station, target, 'wave', FAST);
      expect(outcome.ok).toBe(true);
      if (outcome.ok) {
        expect(outcome.result.motion).toBe('still-moving');
        expect(outcome.result.said).toContain('still moving');
      }
    } finally {
      if (timer) {
        clearInterval(timer);
      }
    }
  });

  it('refuses with the driver error message on COMMAND_FAILED', async () => {
    const target = dogzillaFacts();
    const driver = fakeStation(target, {
      onEnqueue: (cmd, _body, d) => {
        const id = cmd.commandId!;
        d.append(dogzillaTxQueue(target), encodeTx(id, target.serial));
        d.append(
          dogzillaRxQueue(target),
          encodeRx(yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_FAILED, id, 'serial write timed out'),
        );
      },
    });
    const outcome = await runDogzillaAction(driver.station, target, 'lie_down', FAST);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.sent).toBe(true);
      expect(outcome.problem).toContain('serial write timed out');
    }
  });

  it('times out saying whether the command reached the queue and whether the driver took it on tx', async () => {
    const target = dogzillaFacts();
    const takenDriver = fakeStation(target, {
      onEnqueue: (cmd, _body, d) => {
        d.append(dogzillaTxQueue(target), encodeTx(cmd.commandId!, target.serial));
      },
    });
    const takenTimeout = await runDogzillaAction(takenDriver.station, target, 'stand_up', FAST);
    expect(takenTimeout.ok).toBe(false);
    if (!takenTimeout.ok) {
      expect(takenTimeout.sent).toBe(true);
      expect(takenTimeout.taken).toBe(true);
      expect(takenTimeout.problem).toContain('reached the station\'s queue');
      expect(takenTimeout.problem).toContain('driver took it');
    }

    const ignoredDriver = fakeStation(target);
    const ignoredTimeout = await runDogzillaAction(ignoredDriver.station, target, 'stand_up', FAST);
    expect(ignoredTimeout.ok).toBe(false);
    if (!ignoredTimeout.ok) {
      expect(ignoredTimeout.sent).toBe(true);
      expect(ignoredTimeout.taken).toBe(false);
      expect(ignoredTimeout.problem).toContain('did not record taking it');
    }
  });

  it('confirms dogzilla.stop on tx and follows servos to rest', async () => {
    const target = dogzillaFacts();
    const driver = fakeStation(target, {
      onEnqueue: (cmd, body, d) => {
        expect(body.movement).toMatchObject({ moveX: 128, moveY: 128, moveYaw: 128 });
        d.append(dogzillaTxQueue(target), encodeTx(cmd.commandId!, target.serial));
        d.append(target.id, encodeInference(target.port, target.serial, [...DEFAULT_SERVO_ANGLES], 1100));
        d.append(target.id, encodeInference(target.port, target.serial, [...DEFAULT_SERVO_ANGLES], 1350));
      },
    });
    const outcome = await stopDogzilla(driver.station, target, FAST);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.action).toBeNull();
      expect(outcome.result.motion).toBe('rest');
      expect(outcome.result.said).toContain('cannot be confirmed');
      expect(outcome.result.said).toContain('at rest');
    }
  });
});
