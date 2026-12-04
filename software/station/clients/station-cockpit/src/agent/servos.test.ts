import { describe, expect, it } from 'vitest';
import { commands, st3215 } from '@normacore/station-client';
import type { StationFacts } from '../bench/facts.ts';
import type { MotionTiming } from '../bench/motion.ts';
import type { BenchWorld, SiteWorld, StationForAgent, ServoWorld, World } from './methods.ts';
import type { NamedRobot } from './names.ts';
import { servoCall } from './servos.ts';
import { ChangeLog } from '../console/changes.ts';

const facts: StationFacts = {
  frameId: '1',
  timeMs: 0,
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
          motors: [
            {
              id: 1,
              range: { min: 1000, max: 3000, calibrated: true },
              live: { position: 2000, velocity: 0, current: 10, voltageDecivolts: 120, voltageMinDecivolts: 110, voltageMaxDecivolts: 140, temperatureC: 34, torque: false, moving: false, status: 0, goal: 2000 },
              ageMs: 0,
              error: null,
            },
          ],
          listed: [1],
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

/** A site's servos with a person's permission as given, and a note of what an agent did. */
function servosFor(allowed: boolean): ServoWorld & { notes: string[] } {
  const notes: string[] = [];
  return {
    notes,
    allowed: () => allowed,
    station: () => 'connected',
    frameAgeMs: () => 0,
    fresh: () => true,
    facts: () => facts,
    robots: () => [{ key: 'bus:SER|/dev/ttyACM0', label: 'Lamp', jointMotors: [1] }],
    enqueue: async () => [],
    note: (text) => {
      notes.push(text);
    },
  };
}

function worldWith(servos: ServoWorld, changes = new ChangeLog()): World {
  const site: SiteWorld = {
    id: 'arc',
    label: 'bench-a.lan',
    station: () => ({}) as StationForAgent,
    bench: () => ({}) as BenchWorld,
    servos: () => servos,
    views: () => ({ views: () => [], cameras: () => [], setCamera: () => undefined, removeCamera: () => false, visibility: async () => ({ view: '', samples: 0, objects: [], overall: 0, min: 0, max: 0 }) }),
    signals: () => ({ find: () => [], lanes: () => [], room: 8, automatic: () => true, pin: () => false, unpin: () => undefined, leaveToConsole: () => false, extent: () => null, read: async (_ids, from, to) => ({ first: from, last: to, frames: [], series: new Map() }) }),
  };
  return {
    sites: () => [site],
    site: (id) => (id === undefined || id === 'arc' ? site : null),
    addSite: () => ({ problem: 'not in this test' }),
    removeSite: () => null,
    window: () => ({ w: 100, h: 100 }),
    seek: () => undefined,
    live: () => undefined,
    settle: async () => ({ settled: true, waitedMs: 0, still: [] }),
    changes: () => changes,
    stamp: () => ({ nowMs: changes.now(), change: changes.latest, drawn: changes.latest }),
    restore: () => ({ problem: 'not in this test' }),
    library: () => ({ define: () => null, remove: () => false }),
    layout: () => ({
      tree: null,
      defaultTree: () => ({ kind: 'bench' }) as never,
      set: () => undefined,
    }),
  };
}

const result = (answer: Awaited<ReturnType<typeof servoCall>>): Record<string, any> => {
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  return (answer as { result: Record<string, any> }).result;
};

describe('servos.list', () => {
  it('tells each bus and motor, its state, and whether motion is allowed', async () => {
    const said = result(await servoCall('servos.list', null, worldWith(servosFor(true))));
    expect(said.words).toContain('motion allowed');
    expect(said.words).toContain('1 servo');
    expect(said.sites).toEqual([
      expect.objectContaining({
        id: 'arc',
        label: 'bench-a.lan',
        motion: 'allowed',
        station: 'connected',
        readings: { fresh: true, ageMs: 0 },
        buses: [
          expect.objectContaining({
            serial: 'SER',
            port: '/dev/ttyACM0',
            key: 'SER|/dev/ttyACM0',
            voltageV: 12,
            motors: [
              expect.objectContaining({
                id: 1,
                robot: 'bus:SER|/dev/ttyACM0',
                joint: 1,
                position: 2000,
                goal: null,
                goalHeld: false,
                range: { min: 1000, max: 3000, calibrated: true },
                torque: false,
                moving: false,
                status: 0,
                currentMa: 10,
                voltageV: 12,
                voltageFloorV: 11,
                temperatureC: 34,
                ageMs: 0,
                error: null,
              }),
            ],
          }),
        ],
      }),
    ]);
  });

  it('says a site the console does not show', async () => {
    const answer = await servoCall('servos.list', null, worldWith(servosFor(false)), 'nope');
    expect(answer).toMatchObject({ ok: false, error: { message: expect.stringContaining('there is no site "nope"') } });
  });
});

describe('servos.move and servos.release', () => {
  it('are refused when motion is off, without touching the station', async () => {
    const servos = servosFor(false);
    const move = await servoCall('servos.move', { bus: 'SER', motor: 1, by: 10 }, worldWith(servos));
    expect(move).toMatchObject({ ok: false, error: { message: expect.stringContaining('motion is not allowed') } });
    const release = await servoCall('servos.release', { bus: 'SER' }, worldWith(servos));
    expect(release).toMatchObject({ ok: false, error: { message: expect.stringContaining('motion is not allowed') } });
    expect(servos.notes).toEqual([]);
  });

  it('checks the move parameters before touching the station', async () => {
    const servos = servosFor(true);
    const world = worldWith(servos);
    expect(await servoCall('servos.move', { bus: 'SER', motor: 1, to: 2010, target: 1 }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('not "target"') },
    });
    expect(await servoCall('servos.move', { motor: 1, by: 10 }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"bus"') },
    });
    expect(await servoCall('servos.move', { bus: 'SER', motor: '1', by: 10 }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"motor"') },
    });
    expect(await servoCall('servos.move', { bus: 'SER', motor: 1, by: '10' }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"by"') },
    });
    expect(await servoCall('servos.release', { bus: 'SER', motor: 1, all: true }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('not "all"') },
    });
    expect(servos.notes).toEqual([]);
  });

  it('answers a move to the pose the joint already holds without writing anything', async () => {
    const servos = servosFor(true);
    const said = result(await servoCall('servos.move', { bus: 'SER', motor: 1, to: 2000 }, worldWith(servos)));
    expect(said).toMatchObject({ site: 'arc', bus: 'SER', motor: 1, from: 2000, settled: 2000, holding: false, nudges: 0 });
    expect(said.words).toContain('already at 2000');
    expect(servos.notes).toEqual(['agent moved bus SER motor 1: 2000 -> 2000; torque off']);
  });

  it('logs a servo written to as the agent\'s change, made when the call began and at rest when it ended; and nothing where none was written to', async () => {
    const clock = { now: 5000 };
    const changes = new ChangeLog(() => clock.now);
    // Motor 1 holds with torque on: letting it go writes to it, and the station answers a moment later.
    const held = structuredClone(facts);
    held.servoDevices[0]!.buses[0]!.motors[0]!.live!.torque = true;
    let reading = held;
    const servos: ServoWorld = {
      ...servosFor(true),
      facts: () => reading,
      enqueue: async () => {
        clock.now += 300;
        reading = facts;
        return [];
      },
    };
    const said = result(await servoCall('servos.release', { bus: 'SER', motor: 1 }, worldWith(servos, changes)));
    expect(said.words).toContain('motor 1 released at 2000');
    // The call keeps what it answered, and gains the change's receipt.
    expect(said).toMatchObject({ site: 'arc', bus: 'SER', motors: [{ id: 1, torque: false }], receipt: { change: 1, by: 'agent' } });
    expect(changes.since().changes).toEqual([
      { change: 1, by: 'agent', atMs: 5000, doneAtMs: clock.now, changed: [{ site: 'arc', robot: 'bus:SER|/dev/ttyACM0', said: 'motor 1 released at 2000' }] },
    ]);
    expect(clock.now).toBeGreaterThanOrEqual(5300);
    // Free already: nothing is written, and nothing is logged. Nor for a move to where the joint is.
    const free = result(await servoCall('servos.release', { bus: 'SER' }, worldWith(servosFor(true), changes)));
    const there = result(await servoCall('servos.move', { bus: 'SER', motor: 1, to: 2000 }, worldWith(servosFor(true), changes)));
    expect(changes.latest).toBe(1);
    // A call that changed nothing has no receipt, and its words say that nothing moved.
    expect(free).not.toHaveProperty('receipt');
    expect(free.words).toContain('was already free');
    expect(there).not.toHaveProperty('receipt');
    expect(there.words).toContain('already at 2000');
  });
});

/** Fast enough to test with, for a station that is where it is sent the moment it is written to. */
const FAST: MotionTiming = { pollMs: 1, armMs: 50, writeMs: 1, settleMs: 500, holdMs: 50, releaseMs: 50, nudgeLimit: 3, travelScale: 0 };

/**
 * The lamp as the link hands it once its description has been read: one
 * joint, the shoulder, which the description has from 0° to 100° over the
 * servo's 1000 to 3000, so a degree by the description is 20 ticks and 2000
 * is 50°.
 */
const LAMP: NamedRobot = {
  key: 'bus:SER|/dev/ttyACM0',
  label: 'Lamp',
  jointMotors: [1],
  device: { motors: [[{ name: 'shoulder' }]], links: ['base', 'arm'] },
  bus: { motors: [{ id: 1, range: { min: 1000, max: 3000, calibrated: true } }] },
  joints: [{ name: 'shoulder', type: 'revolute', parent: 'base', child: 'arm', origin: { xyz: [0, 0, 0], rpy: [0, 0, 0] }, axis: [0, 0, 1], lower: 0, upper: (100 * Math.PI) / 180 }],
};

/** A site's servos whose one servo obeys: a goal written is where it is at once, held; torque written off lets it go. Every read is a new frame. */
function obeying(allowed = true): ServoWorld & { notes: string[]; position: () => number } {
  const reading = structuredClone(facts);
  const live = reading.servoDevices[0]!.buses[0]!.motors[0]!.live!;
  let frame = 1;
  return {
    ...servosFor(allowed),
    position: () => live.position,
    facts: () => {
      frame += 1;
      return { ...structuredClone(reading), frameId: String(frame) };
    },
    robots: () => [LAMP],
    enqueue: async (_queueId, packets) => {
      for (const packet of packets) {
        for (const command of commands.StationCommandsPack.decode(packet).commands) {
          const write = command.body instanceof Uint8Array ? st3215.Command.decode(command.body).write : null;
          if (!write || !(write.value instanceof Uint8Array)) {
            continue;
          }
          const word = write.value[0]! | ((write.value[1] ?? 0) << 8);
          if (write.address === 0x2a) {
            live.goal = word;
            live.position = word;
            live.torque = true;
          } else if (write.address === 0x28) {
            live.torque = word !== 0;
          }
        }
      }
      return [];
    },
  };
}

const refused = (answer: Awaited<ReturnType<typeof servoCall>>): string => {
  expect(answer.ok, JSON.stringify(answer)).toBe(false);
  return (answer as { error: { message: string } }).error.message;
};

describe('a servo in the bench\'s words', () => {
  it('is moved by its robot and its joint, a step and a place said in degrees', async () => {
    // Catches a joint that could be moved only by an adapter's serial, a motor's id and ticks.
    const servos = obeying();
    const world = worldWith(servos);
    // A step in degrees is the servo's own: 5° of a turn of 4096 ticks is 57.
    const stepped = result(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', byDeg: 5 }, world, undefined, FAST));
    expect(stepped).toMatchObject({ site: 'arc', bus: 'SER', motor: 1, from: 2000, to: 2057, settled: 2057, holding: true });
    expect(servos.position()).toBe(2057);
    // A place in degrees is the description's: 52° of its 0° to 100° over 1000 to 3000 is 2040. The robot's key and the joint's number name them too.
    const placed = result(await servoCall('servos.move', { robot: 'bus:SER|/dev/ttyACM0', joint: 1, toDeg: 52 }, world, undefined, FAST));
    expect(placed).toMatchObject({ from: 2057, to: 2040, settled: 2040 });
    // As the station has it, a bus and a motor, degrees are still the joint's that motor drives.
    const back = result(await servoCall('servos.move', { bus: 'SER', motor: 1, toDeg: 50 }, world, undefined, FAST));
    expect(back).toMatchObject({ from: 2040, to: 2000, settled: 2000 });
  });

  it('is posed by its joint\'s name, and let go by its robot and joint', async () => {
    const servos = obeying();
    const world = worldWith(servos);
    const posed = result(await servoCall('servos.pose', { robot: 'lamp', poses: [{ shoulder: 2030 }, { 1: 2050 }] }, world, undefined, FAST));
    expect(posed).toMatchObject({ bus: 'SER', poses: 2, joints: [{ motor: 1, from: 2000, settled: 2050 }] });
    const released = result(await servoCall('servos.release', { robot: 'Lamp', joint: 'shoulder' }, world, undefined, FAST));
    expect(released).toMatchObject({ bus: 'SER', motors: [{ id: 1, torque: false }] });
    expect(released.words).toContain('motor 1 released at 2050');
    // No joint named is the whole robot, as no motor named is the whole bus.
    expect(result(await servoCall('servos.release', { robot: 'Lamp' }, world, undefined, FAST)).words).toContain('was already free');
  });

  it('is found before motion is asked for, so a name that is not there is said whether or not motion is allowed', async () => {
    // Catches the refusal for motion hiding a misspelt joint: an agent turned to a person for permission to move a joint that is not there.
    const servos = obeying(false);
    const world = worldWith(servos);
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'elbow', byDeg: 5 }, world))).toBe('Lamp\'s description has no joint "elbow"; its joints are shoulder');
    expect(refused(await servoCall('servos.move', { robot: 'Arm', joint: 'shoulder', byDeg: 5 }, world))).toBe('there is no robot "Arm" on site arc; its robots are Lamp');
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', toDeg: 120 }, world))).toBe('Lamp\'s shoulder goes from 0.0° to 100.0° by the description; 120.0° is outside that');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', poses: [{ elbow: 2010 }] }, world))).toBe('pose 1: Lamp\'s description has no joint "elbow"; its joints are shoulder');
    expect(refused(await servoCall('servos.release', { robot: 'Lamp', joint: 2 }, world))).toBe('Lamp (bus:SER|/dev/ttyACM0) has 1 joint, counted from 1 at the base: shoulder');
    // What is named well is refused for motion alone.
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', byDeg: 5 }, world))).toContain('motion is not allowed for site arc');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', poses: [{ shoulder: 2010 }] }, world))).toContain('motion is not allowed for site arc');
    expect(refused(await servoCall('servos.release', { robot: 'Lamp', joint: 'shoulder' }, world))).toContain('motion is not allowed for site arc');
    expect(servos.notes).toEqual([]);
    expect(servos.position()).toBe(2000);
  });

  it('says where a joint goes once: in ticks or in degrees, by its robot or by its bus', async () => {
    const servos = obeying();
    const world = worldWith(servos);
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', byDeg: 5, by: 10 }, world))).toBe(
      'where the joint goes is said once, as "to" or "by" in ticks or as "toDeg" or "byDeg" in degrees; not as "by" and "byDeg"',
    );
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', bus: 'SER', by: 10 }, world))).toBe('servos.move names a servo by "robot" and "joint", or by "bus" and "motor"; not both');
    expect(refused(await servoCall('servos.move', { joint: 'shoulder', by: 10 }, world))).toContain('name the robot as "robot"');
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', by: 10 }, world))).toBe('"joint" says which joint: Lamp (bus:SER|/dev/ttyACM0) has 1 joint, counted from 1 at the base: shoulder');
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', toDeg: '50' }, world))).toBe('"toDeg" is a number');
    // In ticks the motion says what is missing, as before.
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder' }, world))).toContain('"to"');
    expect(servos.notes).toEqual(['agent move: "to" (an absolute position in ticks) or "by" (a signed step in ticks) is needed']);
  });

  it('holds degrees to the caps the motion has in ticks, and refuses a step of nothing', async () => {
    const servos = obeying();
    const world = worldWith(servos);
    // 6° is 68 ticks, past the 64 a step may be: the motion's refusal, with what the degrees came to.
    const far = refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', byDeg: 6 }, world, undefined, FAST));
    expect(far).toContain('64');
    expect(far).toContain('(a step of 6.0° is 68 ticks)');
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', byDeg: 0.03 }, world))).toBe('"byDeg" 0.03 is under half a tick of the servo, a step of nothing: one tick is 0.088°');
    // A servo that drives no joint of a robot has no degrees.
    const bare: ServoWorld = { ...servos, robots: () => [] };
    expect(refused(await servoCall('servos.move', { bus: 'SER', motor: 1, byDeg: 5 }, worldWith(bare)))).toBe(
      'motor 1 on bus SER drives no joint of a robot on the bench, so degrees say nothing of it; say "to" or "by" in ticks',
    );
    expect(refused(await servoCall('servos.pose', { bus: 'SER', poses: [{ shoulder: 2010 }] }, worldWith(bare)))).toContain('the bench has no robot on bus SER whose joints have names');
    expect(servos.position()).toBe(2000);
  });
});

describe('servos.pose', () => {
  it('is refused when motion is off, without touching the station', async () => {
    const servos = servosFor(false);
    const answer = await servoCall('servos.pose', { bus: 'SER', poses: [{ 1: 2010 }] }, worldWith(servos));
    expect(answer).toMatchObject({ ok: false, error: { message: expect.stringContaining('motion is not allowed') } });
    expect(servos.notes).toEqual([]);
  });

  it('checks its parameters before touching the station', async () => {
    const servos = servosFor(true);
    const world = worldWith(servos);
    expect(await servoCall('servos.pose', { bus: 'SER', poses: [{ 1: 2010 }], motor: 1 }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('not "motor"') },
    });
    expect(await servoCall('servos.pose', { poses: [{ 1: 2010 }] }, world)).toMatchObject({ ok: false, error: { message: expect.stringContaining('"bus"') } });
    expect(await servoCall('servos.pose', { bus: 'SER', poses: { 1: 2010 } }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"poses" is a list') },
    });
    expect(await servoCall('servos.pose', { bus: 'SER', poses: [{ 1: 2010 }], speed: 'fast' }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"speed" is a number') },
    });
    expect(servos.notes).toEqual([]);
  });

  it('says in words a pose that asks too much of a joint, and notes it', async () => {
    const servos = servosFor(true);
    const answer = await servoCall('servos.pose', { bus: 'SER', poses: [{ 1: 2040 }, { 1: 2110 }] }, worldWith(servos));
    expect(answer).toMatchObject({
      ok: false,
      error: { message: 'pose 2 asks motor 1 to go 70 ticks from where pose 1 left it, 2040; a pose may be at most 64 ticks from the last.' },
    });
    expect(servos.notes).toEqual(['agent poses: pose 2 asks motor 1 to go 70 ticks from where pose 1 left it, 2040; a pose may be at most 64 ticks from the last']);
  });
});
