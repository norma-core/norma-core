import { commands, yahboom_dogzilla_lite } from '@normacore/station-client';
import { describe, expect, it } from 'vitest';
import { EMPTY_BENCH, resolveBench } from '../bench/document.ts';
import { NO_FACTS, type DogzillaFacts, type StationFacts } from '../bench/facts.ts';
import { fieldOf } from '../bench/field.ts';
import { DEFAULT_SERVO_ANGLES, DEFAULT_SERVO_POSITIONS } from '../robot/devices.mjs';
import { ChangeLog } from '../console/changes.ts';
import { component } from '../layout/tree.ts';
import { benchForAgent } from './bench.ts';
import { dogzillaCall, dogzillaRunning, onDogzillaRunning } from './dogzilla.ts';
import { Holding } from './held.ts';
import { callAgent, type SiteWorld, type World } from './methods.ts';
import { servoCall } from './servos.ts';
import { dogzillaRxQueue, dogzillaTxQueue } from '../bench/dogzilla.ts';
import type { QueueEntry } from '../bench/lamp.ts';

function sampleDogzilla(overrides: Partial<DogzillaFacts> = {}): DogzillaFacts {
  return {
    id: '/st/yahboom-dogzilla-lite/inference',
    device: 'st',
    port: '/dev/ttyAMA0',
    serial: 'dog-01',
    model: 'dogzilla-lite',
    firmware: 'L3.1.9',
    connected: true,
    battery: 85,
    roll: 1.5,
    pitch: -0.8,
    yaw: 10,
    positions: [...DEFAULT_SERVO_POSITIONS],
    angles: [...DEFAULT_SERVO_ANGLES],
    stampMs: 1000,
    ageMs: 25,
    ...overrides,
  };
}

function encodeInference(dog: DogzillaFacts, angles: number[], stampMs: number): Uint8Array {
  const ns = String(Math.round(stampMs) * 1_000_000);
  return Uint8Array.from(
    yahboom_dogzilla_lite.InferenceState.encode(
      yahboom_dogzilla_lite.InferenceState.fromObject({
        devices: [
          {
            device: { portName: dog.port, serialNumber: dog.serial, firmwareVersion: dog.firmware, model: yahboom_dogzilla_lite.YahboomDogzillaLiteModel.YAHBOOM_DOGZILLA_LITE },
            status: { batteryLevel: dog.battery ?? 85, servoPositions: dog.positions, servoAngles: angles, orientation: { roll: dog.roll ?? 0, pitch: dog.pitch ?? 0, yaw: dog.yaw ?? 0 } },
            monotonicStampNs: ns,
            systemStampNs: ns,
            isConnected: dog.connected,
          },
        ],
      }),
    ).finish(),
  );
}

function fakeWorld(
  dogzillas: DogzillaFacts[],
  options: {
    allowed?: boolean;
    onEnqueue?: (cmd: commands.StationCommandsPack['commands'][number], append: (q: string, d: Uint8Array) => void) => void;
  } = {},
) {
  const facts: StationFacts = { ...NO_FACTS, dogzillas };
  const resolved = resolveBench(facts, EMPTY_BENCH);
  const queues = new Map<string, QueueEntry[]>();
  const append = (queueId: string, data: Uint8Array): void => {
    const list = queues.get(queueId) ?? [];
    list.push({ id: BigInt(list.length), data });
    queues.set(queueId, list);
  };
  for (const dog of dogzillas) {
    append(dog.id, encodeInference(dog, dog.angles, 1000));
  }
  const notes: string[] = [];
  const changes = new ChangeLog(() => 5000);
  const held = new Holding(changes);
  const site: SiteWorld = {
    id: 'bench-a',
    label: 'Bench A',
    station: () => ({
      endpoint: 'ws://bench-a',
      queues: [],
      robots: resolved.robots.map((r) => ({ key: r.key, label: r.label, model: r.model, role: r.role, place: r.place, hidden: r.hidden })),
      cameras: [],
      lamps: [],
      signals: [],
      servos: [],
      lanes: [],
      lanesAutomatic: true,
      notes: resolved.notes.map((n) => ({ level: n.level, text: n.text })),
      recording: { follow: true, window: { startMs: 0, endMs: 1000 }, cursorMs: null, extent: null, extentKnown: false, shapeSampling: false, clockOffsetMs: 0 },
    }),
    servos: () => ({
      allowed: () => options.allowed ?? false,
      station: () => 'connected',
      frameAgeMs: () => 20,
      fresh: () => true,
      facts: () => facts,
      robots: () => resolved.robots.map((r) => ({ ...r, joints: null })),
      enqueue: async (_queueId, packets) => {
        for (const packet of packets) {
          for (const cmd of commands.StationCommandsPack.decode(packet).commands) {
            options.onEnqueue?.(cmd, append);
          }
        }
        return [];
      },
      entriesAfter: async (queueId, after) => {
        const list = queues.get(queueId);
        if (!list || list.length === 0) {
          throw new Error(`queue-not-found: ${queueId}`);
        }
        return after === null ? [list[list.length - 1]!] : list.filter((entry) => entry.id > after);
      },
      tail: async (queueId, most) => (queues.get(queueId) ?? []).slice(-most),
      entry: async (queueId, id) => {
        const found = (queues.get(queueId) ?? []).find((entry) => entry.id === id);
        if (!found) {
          throw new Error(`entry-not-found: ${queueId}#${id}`);
        }
        return found;
      },
      note: (text) => notes.push(text),
    }),
    views: () => ({
      views: () => [],
      cameras: () => [],
      setCamera: () => {},
      removeCamera: () => false,
      fieldOf: () => fieldOf(null),
      visibility: async () => ({ view: 'default', samples: 1, objects: [], overall: 1, min: 1, max: 1 }),
    }),
    signals: () => ({
      find: () => [],
      lanes: () => [],
      room: 8,
      automatic: () => true,
      pin: () => false,
      unpin: () => false,
      leaveToConsole: () => false,
      extent: () => null,
      read: async () => ({ first: 0n, last: 0n, frames: [], series: new Map() }),
    }),
    bench: () => ({
      describe: () => benchForAgent(resolved, '', [], null),
      materials: () => ({}),
      drawn: () => ({
        robots: resolved.robots.map((r) => ({ key: r.key, label: r.label, place: r.place, hidden: r.hidden, device: r.device, joints: null, pose: [], waiting: null })),
        streams: [],
      }),
      apply: () => ({ problems: [], changed: false }),
      reset: () => {},
    }),
  };

  const world: World = {
    sites: () => [site],
    site: (id) => (id === undefined || id === site.id ? site : null),
    addSite: () => ({ problem: 'unused' }),
    removeSite: () => null,
    window: () => ({ w: 1200, h: 800 }),
    seek: () => undefined,
    live: () => undefined,
    settle: async () => ({ settled: true, waitedMs: 0, still: [] }),
    panels: () => [],
    layout: () => ({ tree: null, defaultTree: () => component('bench'), set: () => {} }),
    changes: () => changes,
    held: () => held,
    stamp: () => ({ nowMs: 5000, change: changes.latest, drawn: changes.latest }),
    restore: () => ({ problem: 'unused' }),
    library: () => ({ define: () => null, remove: () => false }),
  };

  return { world, changes, notes, append };
}

const FAST = { pollMs: 5, replyMs: 60, restMs: 100, noMoveMs: 60, followMs: 120 };

describe('agent DOGZILLA methods', () => {
  it('lists DOGZILLA in summary, problems, and full (with raw positions and non-Lite note)', async () => {
    const lite = sampleDogzilla();
    const mini = sampleDogzilla({ port: '/dev/ttyUSB1', serial: 'dog-02', model: 'dogzilla-mini', firmware: 'M1.0' });
    const { world } = fakeWorld([lite, mini]);

    const summary = await dogzillaCall('dogzilla.list', {}, world);
    expect(summary.ok).toBe(true);
    if (summary.ok) {
      const result = summary.result as { words: string; wrong: unknown[] };
      expect(result.words).toContain('DOGZILLA Lite');
      expect(result.words).toContain('DOGZILLA Mini');
      expect(result.words).toContain('no description');
      expect(result.words.length).toBeLessThan(2000);
      expect(result.wrong.length).toBeGreaterThan(0);
    }

    const full = await dogzillaCall('dogzilla.list', { dogzilla: 'DOGZILLA Lite', detail: 'full' }, world);
    expect(full.ok).toBe(true);
    if (full.ok) {
      const result = full.result as { actions: string[]; sites: Array<{ dogzillas: Array<{ joints: Array<{ position?: number }> }> }> };
      expect(result.actions).toContain('stand_up');
      expect(result.sites[0]!.dogzillas).toHaveLength(1);
      expect(result.sites[0]!.dogzillas[0]!.joints[0]!.position).toBe(DEFAULT_SERVO_POSITIONS[0]);
    }
  });

  it('refuses DOGZILLA in servos.list, servos.move, servos.pose, servos.release, and servos.plan', async () => {
    const { world } = fakeWorld([sampleDogzilla()], { allowed: true });
    for (const [method, params] of [
      ['servos.list', { robot: 'DOGZILLA Lite' }],
      ['servos.move', { robot: 'DOGZILLA Lite', joint: 1, by: 10 }],
      ['servos.pose', { robot: 'DOGZILLA Lite', poses: [{ '1': 2000 }] }],
      ['servos.release', { robot: 'DOGZILLA Lite' }],
      ['servos.plan', { robot: 'DOGZILLA Lite', toDeg: { shoulder: 10 } }],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop
      const answer = await servoCall(method, params, world);
      expect(answer.ok).toBe(false);
      if (!answer.ok) {
        expect(answer.error.message).toContain('dogzilla.list');
      }
    }
  });

  it('refuses dogzilla.action without Motion and records an agent change + running state with Motion', async () => {
    const dog = sampleDogzilla();
    const denied = fakeWorld([dog], { allowed: false });
    const noMotion = await dogzillaCall('dogzilla.action', { action: 'stand_up' }, denied.world, undefined, FAST);
    expect(noMotion.ok).toBe(false);
    if (!noMotion.ok) {
      expect(noMotion.error.message).toContain('motion is not allowed');
    }

    const unknown = await dogzillaCall('dogzilla.action', { action: 'fly' }, denied.world, undefined, FAST);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.error.message).toContain('stand_up');
    }

    const moved = [...DEFAULT_SERVO_ANGLES];
    moved[1] = 35;
    let sawRunning = false;
    const stopWatch = onDogzillaRunning(() => {
      if (dogzillaRunning().has('bench-a')) {
        sawRunning = true;
      }
    });
    const allowed = fakeWorld([dog], {
      allowed: true,
      onEnqueue: (cmd, append) => {
        const id = cmd.commandId!;
        append(dogzillaTxQueue(dog), Uint8Array.from(yahboom_dogzilla_lite.TxEnvelope.encode({ commandId: id, targetDeviceSerial: dog.serial }).finish()));
        append(
          dogzillaRxQueue(dog),
          Uint8Array.from(
            yahboom_dogzilla_lite.RxEnvelope.encode({
              signalType: yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_SUCCESS,
              command: { commandId: id },
            }).finish(),
          ),
        );
        append(dog.id, encodeInference(dog, moved, 1100));
        append(dog.id, encodeInference(dog, moved, 1250));
      },
    });
    try {
      const done = await dogzillaCall('dogzilla.action', { action: 'stand_up' }, allowed.world, undefined, FAST);
      expect(done.ok).toBe(true);
      expect(sawRunning).toBe(true);
      expect(dogzillaRunning().size).toBe(0);
      expect(allowed.changes.latest).toBe(1);
      expect(allowed.changes.get(1)?.by).toBe('agent');
      expect(allowed.changes.get(1)?.changed[0]?.said).toContain('console.restore moves nothing');
      expect(allowed.notes.some((note) => note.includes('stand_up'))).toBe(true);
    } finally {
      stopWatch();
    }
  });

  it('refuses model/role/jointMotors in bench.set and refuses bench.link for DOGZILLA', () => {
    const lite = sampleDogzilla();
    const mini = sampleDogzilla({ port: '/dev/ttyUSB1', serial: 'dog-02', model: 'dogzilla-mini', firmware: 'M1.0' });
    const { world } = fakeWorld([lite, mini]);
    const setModel = callAgent('bench.set', { thing: 'DOGZILLA Lite', model: 'so101' }, world);
    expect(setModel.ok).toBe(false);
    if (!setModel.ok) {
      expect(setModel.error.message).toContain('DOGZILLA');
    }
    const link = callAgent('bench.link', { from: 'DOGZILLA Lite', to: 'DOGZILLA Mini' }, world);
    expect(link.ok).toBe(false);
    if (!link.ok) {
      expect(link.error.message).toContain('DOGZILLA');
    }
  });

  it('lets dogzilla.stop skip the action lock while still refusing a second overlapping action', async () => {
    const dog = sampleDogzilla();
    let releaseAction!: () => void;
    const actionReady = new Promise<void>((resolve) => {
      releaseAction = resolve;
    });
    const moved = [...DEFAULT_SERVO_ANGLES];
    moved[1] = DEFAULT_SERVO_ANGLES[1]! + 15;
    let actionCommandId: Uint8Array | null = null;
    const { world, append } = fakeWorld([dog], {
      allowed: true,
      onEnqueue: (cmd, write) => {
        const body = yahboom_dogzilla_lite.Command.decode(cmd.body!);
        const id = cmd.commandId!;
        write(dogzillaTxQueue(dog), Uint8Array.from(yahboom_dogzilla_lite.TxEnvelope.encode({ commandId: id, targetDeviceSerial: dog.serial }).finish()));
        if (body.action) {
          actionCommandId = id;
          releaseAction();
        } else if (body.movement) {
          // Stop arrives while action is still waiting for rx/rest; write still entries so stop finishes immediately.
          write(dog.id, encodeInference(dog, [...DEFAULT_SERVO_ANGLES], 1100));
          write(dog.id, encodeInference(dog, [...DEFAULT_SERVO_ANGLES], 1250));
        }
      },
    });

    const slowAction = dogzillaCall('dogzilla.action', { action: 'wave' }, world, undefined, { ...FAST, replyMs: 400 });
    await actionReady;

    // A second action is refused while the first is in flight.
    const secondAction = await dogzillaCall('dogzilla.action', { action: 'stand_up' }, world, undefined, FAST);
    expect(secondAction.ok).toBe(false);
    if (!secondAction.ok) {
      expect(secondAction.error.message).toContain('already running');
    }

    // dogzilla.stop is NOT blocked by the in-flight action.
    const stopped = await dogzillaCall('dogzilla.stop', {}, world, undefined, FAST);
    expect(stopped.ok).toBe(true);
    expect(dogzillaRunning().has('bench-a')).toBe(true);

    // Finish the first action and verify running state clears cleanly.
    append(
      dogzillaRxQueue(dog),
      Uint8Array.from(
        yahboom_dogzilla_lite.RxEnvelope.encode({
          signalType: yahboom_dogzilla_lite.YahboomDogzillaLiteSignalType.YAHBOOM_DOGZILLA_LITE_COMMAND_SUCCESS,
          command: { commandId: actionCommandId! },
        }).finish(),
      ),
    );
    append(dog.id, encodeInference(dog, moved, 1400));
    append(dog.id, encodeInference(dog, moved, 1550));
    const finished = await slowAction;
    expect(finished.ok).toBe(true);
    expect(dogzillaRunning().size).toBe(0);
  });
});
