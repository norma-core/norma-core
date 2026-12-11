import { beforeEach, describe, expect, it } from 'vitest';
import { commands, st3215 } from '@normacore/station-client';
import type { StationFacts } from '../bench/facts.ts';
import type { RobotDrawn } from './bench.ts';
import { fieldOf } from '../bench/field.ts';
import { placeOf } from '../bench/place.ts';
import type { MotionTiming } from '../bench/motion.ts';
import type { BenchWorld, SiteWorld, StationForAgent, ServoWorld, World } from './methods.ts';
import type { NamedRobot } from './names.ts';
import { movesRunning, onMovesRunning, servoCall } from './servos.ts';
import { forgetPlans } from './plan.ts';
import { ChangeLog } from '../console/changes.ts';
import { Holding } from './held.ts';

const facts: StationFacts = {
  frameId: '1',
  run: null,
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
  dogzillas: [],
  mirroring: [],
  cameras: [],
  lamps: [],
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
    entriesAfter: async () => [],
    tail: async () => [],
    entry: async () => Promise.reject(new Error('not in this test')),
    note: (text) => {
      notes.push(text);
    },
  };
}

function worldWith(servos: ServoWorld, changes = new ChangeLog(), drawn: readonly RobotDrawn[] = [LAMP_DRAWN]): World {
  const site: SiteWorld = {
    id: 'bench-a',
    label: 'bench-a.lan',
    station: () => ({}) as StationForAgent,
    // A bench with nothing placed on it, which draws the Lamp: what is wrong here is the servos' own.
    bench: () => ({ describe: () => ({ robots: [], cameras: [], links: [], notes: [], problems: [] }), drawn: () => ({ robots: drawn, streams: [] }) }) as unknown as BenchWorld,
    servos: () => servos,
    views: () => ({ views: () => [], cameras: () => [], setCamera: () => undefined, removeCamera: () => false, fieldOf: () => fieldOf(null), visibility: async () => ({ view: '', samples: 0, objects: [], overall: 0, min: 0, max: 0 }) }),
    signals: () => ({ find: () => [], lanes: () => [], room: 8, automatic: () => true, pin: () => false, unpin: () => undefined, leaveToConsole: () => false, extent: () => null, read: async (_ids, from, to) => ({ first: from, last: to, frames: [], series: new Map() }) }),
  };
  return {
    sites: () => [site],
    site: (id) => (id === undefined || id === 'bench-a' ? site : null),
    addSite: () => ({ problem: 'not in this test' }),
    removeSite: () => null,
    window: () => ({ w: 100, h: 100 }),
    seek: () => undefined,
    live: () => undefined,
    settle: async () => ({ settled: true, waitedMs: 0, still: [] }),
    changes: () => changes,
    held: () => new Holding(changes),
    stamp: () => ({ nowMs: changes.now(), change: changes.latest, drawn: changes.latest }),
    restore: () => ({ problem: 'not in this test' }),
    library: () => ({ define: () => null, remove: () => false }),
    panels: () => [],
    layout: () => ({
      tree: null,
      defaultTree: () => ({ component: { kind: 'bench' } }),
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
    const said = result(await servoCall('servos.list', { detail: 'full' }, worldWith(servosFor(true))));
    expect(said.words).toContain('motion allowed');
    expect(said.words).toContain('1 servo');
    expect(said.sites).toEqual([
      expect.objectContaining({
        id: 'bench-a',
        label: 'bench-a.lan',
        motion: 'allowed',
        station: 'connected',
        readings: { fresh: true, ageMs: 0 },
        buses: [
          expect.objectContaining({
            serial: 'SER',
            port: '/dev/ttyACM0',
            key: 'SER|/dev/ttyACM0',
            // The robot the bus is, as the bench calls it.
            label: 'Lamp',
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

  it('gives each joint its name, its angle by the description and which way more ticks move it on the bench', async () => {
    // Catches a list that told a joint by its motor and ticks alone: an agent could not say which was the shoulder, or which way was up.
    // And one that said "toward its upper limit", which an agent had to turn into a way on the bench by itself.
    const said = result(await servoCall('servos.list', { detail: 'full' }, worldWith(obeying())));
    const motor = said.sites[0].buses[0].motors[0];
    // What it had stays: the robot's key and the joint's number.
    expect(motor).toMatchObject({ id: 1, robot: 'bus:SER|/dev/ttyACM0', joint: 1, position: 2000 });
    // The angles at the ends of its servo's range are beside its range in ticks.
    expect(motor).toMatchObject({
      name: 'shoulder',
      range: { min: 1000, max: 3000 },
      byDescription: { angleDeg: 50, bottomDeg: 0, topDeg: 100 },
      turns: 'more ticks and degrees tip the head down and back, from where it stands now',
    });
    expect(said.words.split('\n').slice(1)).toEqual([
      '  Lamp, on bus SER:',
      '    shoulder: 2000 ticks, 50.0° by the description; free; more ticks and degrees tip the head down and back, from where it stands now; it goes from 0.0° to 100.0° by the description',
    ]);
    // A robot the bench does not draw has no way on the bench, and says why.
    const undrawn = worldWith(obeying());
    const site = undrawn.site()!;
    const bare = { ...site, bench: () => ({ ...site.bench(), drawn: () => ({ robots: [], streams: [] }) }) };
    const away = result(await servoCall('servos.list', { detail: 'full' }, { ...undrawn, site: () => bare, sites: () => [bare] }));
    expect(away.sites[0].buses[0].motors[0].turns).toBe('which way more ticks move it on the bench is not known: the bench does not draw Lamp');
    // A servo with no calibrated range has no angle, and the answer says why in its place.
    const loose = obeying();
    const uncalibrated: ServoWorld = { ...loose, robots: () => [{ ...LAMP, bus: { motors: [{ id: 1, range: { min: 0, max: 4095, calibrated: false } }] } }] };
    expect(result(await servoCall('servos.list', { detail: 'full' }, worldWith(uncalibrated))).sites[0].buses[0].motors[0].byDescription).toEqual({
      why: "Lamp's shoulder has no angle by the description: its servo has no calibrated range",
    });
  });

  it('says once of a robot the console has no description of that its joints have no names', async () => {
    const said = result(await servoCall('servos.list', { detail: 'full' }, worldWith(servosFor(true))));
    const motor = said.sites[0].buses[0].motors[0];
    expect(motor).not.toHaveProperty('name');
    expect(motor).not.toHaveProperty('byDescription');
    expect(motor).not.toHaveProperty('turns');
    expect(said.words.split('\n')[1]).toBe('  Lamp, on bus SER: the console has no description of it, so its joints have no names, angles or directions; they are told by motor, in ticks');
  });

  it('says a site the console does not show', async () => {
    const answer = await servoCall('servos.list', { detail: 'full' }, worldWith(servosFor(false)), 'nope');
    expect(answer).toMatchObject({ ok: false, error: { message: expect.stringContaining('there is no site "nope"') } });
  });
});

describe('servos.list, narrowed', () => {
  /** Two robots on two buses: the lamp, described, and an arm of two servos the console has no description of, its second servo faulted. */
  const two = (): ServoWorld => {
    const reading = structuredClone(facts);
    const lamp = reading.servoDevices[0]!.buses[0]!;
    const motor = lamp.motors[0]!;
    reading.servoDevices[0]!.buses.push({
      ...lamp,
      key: 'SER2|/dev/ttyACM1',
      port: '/dev/ttyACM1',
      adapter: 'SER2',
      motors: [
        { ...motor, id: 1 },
        { ...motor, id: 2, live: { ...motor.live!, status: 8 } },
      ],
      listed: [1, 2],
    });
    return { ...servosFor(true), facts: () => reading, robots: () => [LAMP, { key: 'bus:SER2|/dev/ttyACM1', label: 'Arm', jointMotors: [1, 2] }] };
  };
  const refused = async (params: unknown, site?: string): Promise<string> => {
    const answer = await servoCall('servos.list', params, worldWith(two()), site);
    expect(answer.ok, JSON.stringify(answer)).toBe(false);
    return (answer as { error: { message: string } }).error.message;
  };

  const list = async (params: unknown, site?: string): Promise<Record<string, any>> => result(await servoCall('servos.list', params, worldWith(two()), site));
  const site = 'site bench-a (bench-a.lan): motion allowed; station connected; readings 0 ms old';

  it('is a line a joint under a header a bus where no detail is said, and ends with what is wrong with the servos', async () => {
    // Catches the summary carrying every register of every servo (23,100 characters a read on five robots), and one with no reading of a robot the console has no description of.
    const said = await list(null);
    expect(said.words.split('\n')).toEqual([
      site,
      "  Lamp, bus SER, 1 servo; angles by the description, ways the robot's as it stands now:",
      '    shoulder: 2000 ticks, 50.0°; free; more ticks tip the head down and back',
      '  Arm, bus SER2, 2 servos; the console has no description of it, so its joints have no names, angles or directions:',
      '    joint 1 (motor 1): 2000 ticks; free',
      '    joint 2 (motor 2): 2000 ticks; free',
      'What is wrong with the servos on the console:',
      "- Arm's motor 2: motor 2 has status 8; clear the fault before moving it",
    ]);
    // Beside the words, only what is wrong, each with the robot and the joint a next read names.
    expect(said).toEqual({ words: said.words, wrong: [{ site: 'bench-a', robot: 'Arm', joint: 2, said: "Arm's motor 2: motor 2 has status 8; clear the fault before moving it" }] });
  });

  it('is only what is wrong with the servos for "problems"', async () => {
    // Catches "problems" answered with the list as well: the read an agent makes before a move must be a line when all is well.
    const said = await list({ detail: 'problems' });
    expect(said).toEqual({
      words: "What is wrong with the servos on the console:\n- Arm's motor 2: motor 2 has status 8; clear the fault before moving it",
      wrong: [{ site: 'bench-a', robot: 'Arm', joint: 2, said: "Arm's motor 2: motor 2 has status 8; clear the fault before moving it" }],
    });
    const well = result(await servoCall('servos.list', { detail: 'problems' }, worldWith(servosFor(true))));
    expect(well).toEqual({ words: 'Nothing is wrong with the servos on the console.', wrong: [] });
    expect(JSON.stringify(well).length).toBeLessThan(200);
  });

  it('is of one robot\'s bus, or of one joint\'s servo, where a robot or a joint is named, and says how much more is wrong elsewhere', async () => {
    // Catches a read of one joint that lists the bench: the agent watching one servo settle paid for every servo each time.
    const lamp = await list({ robot: 'Lamp' });
    expect(lamp.words.split('\n')).toEqual([
      site,
      "  Lamp, bus SER, 1 servo; angles by the description, ways the robot's as it stands now:",
      '    shoulder: 2000 ticks, 50.0°; free; more ticks tip the head down and back',
      'Nothing is wrong with Lamp on site bench-a. 1 more thing is wrong elsewhere: console.describe with "detail": "problems" lists it.',
    ]);
    expect(lamp.wrong).toEqual([]);
    const joint = await list({ robot: 'arm', joint: 2 });
    expect(joint.words.split('\n').slice(1)).toEqual([
      '  Arm, bus SER2, 2 servos; the console has no description of it, so its joints have no names, angles or directions:',
      '    joint 2 (motor 2): 2000 ticks; free',
      "What is wrong with Arm's motor 2 on site bench-a:",
      "- Arm's motor 2: motor 2 has status 8; clear the fault before moving it",
    ]);
    // Its neighbour's fault is not this joint's.
    expect((await list({ robot: 'Arm', joint: 1, detail: 'problems' })).words).toBe(
      'Nothing is wrong with Arm\'s motor 1 on site bench-a. 1 more thing is wrong elsewhere: console.describe with "detail": "problems" lists it.',
    );
    // In full, the answer as it always was, of that servo alone.
    const full = await list({ robot: 'Arm', joint: 2, detail: 'full' });
    expect(full.sites[0].buses.map((bus: { key: string; motors: { id: number; status: number }[] }) => [bus.key, bus.motors.map((motor) => [motor.id, motor.status])])).toEqual([['SER2|/dev/ttyACM1', [[2, 8]]]]);
    expect(Object.keys(full)).toEqual(['words', 'sites']);
  });

  it('refuses a robot or a joint that is not there with what there is, a joint with no robot, and a field it does not take', async () => {
    // Catches a mistyped joint answered with the whole list, which reads as if the joint were among it.
    expect(await refused({ robot: 'Hand' })).toBe('there is no robot "Hand" on site bench-a; its robots are Lamp, Arm');
    expect(await refused({ robot: 'Arm', joint: 3 })).toBe('Arm (bus:SER2|/dev/ttyACM1) has 2 joints, counted from 1 at the base');
    expect(await refused({ robot: 'Lamp', joint: 'elbow' })).toBe('Lamp\'s description has no joint "elbow"; its joints are shoulder');
    expect(await refused({ joint: 2 })).toBe('"joint" is a joint of a robot: name the robot too, as "robot"');
    expect(await refused({ bus: 'SER' })).toBe('"servos.list" takes "site", "robot", "joint", "detail", "towardX", "towardY", "towardZ"; not "bus"');
    expect(await refused({ detail: 'all' })).toContain('"detail" is how much to answer: "problems"');
    expect(await refused(null, 'nope')).toBe('there is no site "nope"; the console shows one: bench-a');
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
    expect(said).toMatchObject({ site: 'bench-a', bus: 'SER', motor: 1, from: 2000, settled: 2000, holding: false, nudges: 0 });
    expect(said.words).toContain('already at 2000');
    expect(servos.notes).toEqual(['agent moved bus SER motor 1: 2000 -> 2000; torque off']);
    // The robot by its label; its joint by its number, and no degrees, where the console has no description of it.
    expect(said).toMatchObject({ robot: 'Lamp', joint: 1, stepDeg: null, byDescription: { why: "Lamp's motor 1 has no angle by the description: the console has no description of Lamp's joint 1" } });
    expect(said.words).toBe('motor 1 is already at 2000, with torque off');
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
    expect(said).toMatchObject({ site: 'bench-a', bus: 'SER', motors: [{ id: 1, torque: false }], receipt: { change: 1, by: 'agent' } });
    expect(changes.since().changes).toEqual([
      { change: 1, by: 'agent', atMs: 5000, doneAtMs: clock.now, changed: [{ site: 'bench-a', robot: 'Lamp', said: 'motor 1 released at 2000' }] },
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

  it('says which sites have a move running while it runs, for the tray, and tells whoever watches as it begins and ends', async () => {
    const seen: string[][] = [];
    const stop = onMovesRunning(() => seen.push([...movesRunning()]));
    let during: string[] = [];
    const servos: ServoWorld = {
      ...servosFor(true),
      enqueue: async () => {
        during = [...movesRunning()];
        return [];
      },
    };
    await servoCall('servos.release', { bus: 'SER', motor: 1 }, worldWith({ ...servos, facts: () => heldFacts() }));
    stop();
    expect(during).toEqual(['bench-a']);
    expect(seen).toEqual([['bench-a'], []]);
    expect(movesRunning().size).toBe(0);
  });
});

/** The sample facts with motor 1 holding, so that letting it go writes to it. */
function heldFacts(): StationFacts {
  const held = structuredClone(facts);
  held.servoDevices[0]!.buses[0]!.motors[0]!.live!.torque = true;
  return held;
}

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
  device: { motors: [[{ name: 'shoulder' }]], links: ['base', 'arm', 'head'] },
  bus: { motors: [{ id: 1, range: { min: 1000, max: 3000, calibrated: true } }] },
  // Its shoulder hinges about the description's -y, the robot's right, and carries an arm with a head 30 cm along it, upright at 0°.
  joints: [
    { name: 'shoulder', type: 'revolute', parent: 'base', child: 'arm', origin: { xyz: [0, 0, 0], rpy: [0, 0, 0] }, axis: [0, -1, 0], lower: 0, upper: (100 * Math.PI) / 180 },
    { name: 'neck', type: 'fixed', parent: 'arm', child: 'head', origin: { xyz: [0, 0, 0.3], rpy: [0, 0, 0] }, axis: [1, 0, 0], lower: null, upper: null },
  ],
};

/**
 * The Lamp as the bench draws it, its servo at 2000 ticks, the middle of its
 * range: stood the robotics way, z up and facing its +x. At 50° its head
 * leans back, and a few more ticks take it on, down and back.
 */
const LAMP_DRAWN: RobotDrawn = {
  key: LAMP.key,
  label: LAMP.label,
  place: placeOf({}),
  device: { motors: LAMP.device!.motors, links: LAMP.device!.links, stand: { at: [0, 0, 0], up: [0, 0, 1], front: [1, 0, 0] } },
  joints: LAMP.joints!,
  pose: [0.5],
  hidden: false,
  waiting: null,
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
    // A step in degrees is the servo's own: 5.3° of a turn of 4096 ticks is 60.
    const stepped = result(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', byDeg: 5.3 }, world, undefined, FAST));
    expect(stepped).toMatchObject({ site: 'bench-a', bus: 'SER', motor: 1, from: 2000, to: 2060, settled: 2060, holding: true });
    expect(servos.position()).toBe(2060);
    // The answer says it back in the same words: the robot and the joint by name, the step in the servo's degrees, the angles by the description.
    expect(stepped).toMatchObject({ robot: 'Lamp', joint: 'shoulder', stepDeg: 5.273, byDescription: { fromDeg: 50, toDeg: 53, settledDeg: 53 } });
    expect(stepped.words).toBe(
      "Lamp's shoulder went 60 ticks, a step of 5.3°: from 50.0° to 53.0° by the description. motor 1 on bus SER: 2000 -> 2060 (asked 2060); holding with torque on; peak 10 mA, 34 C, 12.0 V",
    );
    // And so does its receipt, the robot named as a call takes it.
    expect(stepped.receipt.changed).toEqual([
      { site: 'bench-a', robot: 'Lamp', said: 'shoulder went 60 ticks, a step of 5.3°: from 50.0° to 53.0° by the description; motor 1 on bus SER: 2000 -> 2060 (asked 2060); holding with torque on; peak 10 mA, 34 C, 12.0 V' },
    ]);
    // A place in degrees is the description's: 52° of its 0° to 100° over 1000 to 3000 is 2040. The robot's key and the joint's number name them too.
    const placed = result(await servoCall('servos.move', { robot: 'bus:SER|/dev/ttyACM0', joint: 1, toDeg: 52 }, world, undefined, FAST));
    expect(placed).toMatchObject({ from: 2060, to: 2040, settled: 2040, stepDeg: -1.758, byDescription: { fromDeg: 53, toDeg: 52, settledDeg: 52 } });
    // As the station has it, a bus and a motor, degrees are still the joint's that motor drives, and the answer names it.
    const back = result(await servoCall('servos.move', { bus: 'SER', motor: 1, toDeg: 50 }, world, undefined, FAST));
    expect(back).toMatchObject({ robot: 'Lamp', joint: 'shoulder', from: 2040, to: 2000, settled: 2000 });
  });

  it('names a robot by its key in an answer where another on the site has its label', async () => {
    // Catches an answer naming a robot by a label a call could not take back: two called Lamp are told apart by their keys.
    const servos: ServoWorld = { ...obeying(), robots: () => [LAMP, { ...LAMP, key: 'bus:OTHER|/dev/ttyACM1' }] };
    const moved = result(await servoCall('servos.move', { bus: 'SER', motor: 1, by: 10 }, worldWith(servos), undefined, FAST));
    expect(moved).toMatchObject({ robot: 'bus:SER|/dev/ttyACM0', joint: 'shoulder' });
    expect(moved.receipt.changed[0].robot).toBe('bus:SER|/dev/ttyACM0');
  });

  it('is posed by its joint\'s name, and let go by its robot and joint', async () => {
    const servos = obeying();
    const world = worldWith(servos);
    const posed = result(await servoCall('servos.pose', { robot: 'lamp', poses: [{ shoulder: 2030 }, { 1: 2050 }] }, world, undefined, FAST));
    // Each joint is answered by its name, as a pose takes it: where it began, was asked to, settled, and its angle by the description.
    expect(posed).toMatchObject({ robot: 'Lamp', bus: 'SER', poses: 2, from: { shoulder: 2000 }, asked: { shoulder: 2050 }, settled: { shoulder: 2050 }, settledDeg: { shoulder: 52.5 }, wentFurther: {}, holding: true });
    // The servo's registers are a read's, not a move's.
    expect(posed).not.toHaveProperty('joints');
    const lines = posed.words.split('\n');
    expect(lines[0]).toMatch(/^Lamp went through 2 poses in \d+\.\d s, and holds there with torque on; peak \d+ mA, hottest \d+ C\.$/);
    expect(lines[1]).toBe('By the description: shoulder 50.0° to 52.5° (2050 ticks).');
    expect(posed.receipt.changed[0]).toEqual({ site: 'bench-a', robot: 'Lamp', said: 'shoulder 50.0° to 52.5° (2050 ticks)' });
    const released = result(await servoCall('servos.release', { robot: 'Lamp', joint: 'shoulder' }, world, undefined, FAST));
    expect(released).toMatchObject({ bus: 'SER', motors: [{ id: 1, torque: false }] });
    expect(released).toMatchObject({ robot: 'Lamp', motors: [{ joint: 'shoulder', byDescription: { fromDeg: 52.5, afterDeg: 52.5 } }] });
    expect(released.words).toBe('Lamp: shoulder is at 2050 ticks, 52.5° by the description. motor 1 released at 2050');
    expect(released.receipt.changed).toEqual([{ site: 'bench-a', robot: 'Lamp', said: 'shoulder is at 2050 ticks, 52.5° by the description; motor 1 released at 2050' }]);
    // No joint named is the whole robot, as no motor named is the whole bus.
    expect(result(await servoCall('servos.release', { robot: 'Lamp' }, world, undefined, FAST)).words).toContain('was already free');
  });

  it('is found before motion is asked for, so a name that is not there is said whether or not motion is allowed', async () => {
    // Catches the refusal for motion hiding a misspelt joint: an agent turned to a person for permission to move a joint that is not there.
    const servos = obeying(false);
    const world = worldWith(servos);
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'elbow', byDeg: 5 }, world))).toBe('Lamp\'s description has no joint "elbow"; its joints are shoulder');
    expect(refused(await servoCall('servos.move', { robot: 'Arm', joint: 'shoulder', byDeg: 5 }, world))).toBe('there is no robot "Arm" on site bench-a; its robots are Lamp');
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', toDeg: 120 }, world))).toBe('Lamp\'s shoulder goes from 0.0° to 100.0° by the description; 120.0° is outside that');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', poses: [{ elbow: 2010 }] }, world))).toBe('pose 1: Lamp\'s description has no joint "elbow"; its joints are shoulder');
    expect(refused(await servoCall('servos.release', { robot: 'Lamp', joint: 2 }, world))).toBe('Lamp (bus:SER|/dev/ttyACM0) has 1 joint, counted from 1 at the base: shoulder');
    // What is named well is refused for motion alone.
    expect(refused(await servoCall('servos.move', { robot: 'Lamp', joint: 'shoulder', byDeg: 5 }, world))).toContain('motion is not allowed for site bench-a');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', poses: [{ shoulder: 2010 }] }, world))).toContain('motion is not allowed for site bench-a');
    expect(refused(await servoCall('servos.release', { robot: 'Lamp', joint: 'shoulder' }, world))).toContain('motion is not allowed for site bench-a');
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
  it('says how far each joint went on the way, not only where it began and settled', async () => {
    // Catches a chain answered by its ends alone: a base that went 15° and back was said to have stayed at 2048 ticks.
    const servos = obeying();
    const world = worldWith(servos);
    const there = result(await servoCall('servos.pose', { robot: 'Lamp', poses: [{ shoulder: 2040 }, { shoulder: 2000 }] }, world, undefined, FAST));
    expect(there).toMatchObject({ from: { shoulder: 2000 }, settled: { shoulder: 2000 }, wentFurther: { shoulder: { least: 2000, most: 2040 } } });
    const back = 'shoulder came back to 50.0° (2000 ticks), read from 50.0° to 52.0° on the way';
    expect(there.words.split('\n')[1]).toBe(`By the description: ${back}.`);
    expect(there.receipt.changed[0].said).toBe(back);
    // Never read anywhere else: it stayed.
    const still = result(await servoCall('servos.pose', { robot: 'Lamp', poses: [{ shoulder: 2000 }] }, world, undefined, FAST));
    expect(still.words.split('\n')[1]).toBe('By the description: shoulder stayed at 50.0° (2000 ticks).');
    expect(still.wentFurther).toEqual({});
  });

  it('takes its poses in degrees by the description, made ticks before the motion sees them', async () => {
    // Catches a chain that could be said only in ticks, while a single move took degrees: the agent worked each pose out by hand.
    const servos = obeying();
    const world = worldWith(servos);
    // 51° and 52.5° of the shoulder's 0° to 100° over 1000 to 3000 are 2020 and 2050.
    const posed = result(await servoCall('servos.pose', { robot: 'Lamp', posesDeg: [{ shoulder: 51 }, { Shoulder: 52.5 }] }, world, undefined, FAST));
    expect(posed).toMatchObject({ poses: 2, from: { shoulder: 2000 }, asked: { shoulder: 2050 }, settled: { shoulder: 2050 }, settledDeg: { shoulder: 52.5 } });
    expect(servos.position()).toBe(2050);
    // Said once: in ticks or in degrees, a robot's joints by name, each angle inside its joint's range, as "toDeg" is.
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', poses: [{ shoulder: 2060 }], posesDeg: [{ shoulder: 53 }] }, world))).toContain('a chain\'s poses are said once: "poses" in ticks');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp' }, world))).toContain('"posesDeg" in degrees by the description');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', posesDeg: [{ shoulder: 53 }, { shoulder: 120 }] }, world))).toBe(
      "pose 2: Lamp's shoulder goes from 0.0° to 100.0° by the description; 120.0° is outside that",
    );
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', posesDeg: [{ elbow: 10 }] }, world))).toBe('pose 1: Lamp\'s description has no joint "elbow"; its joints are shoulder');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', posesDeg: [{ shoulder: '53' }] }, world))).toBe('pose 1 asks "shoulder" for "53"; an angle is a number of degrees by the description');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', posesDeg: { shoulder: 53 } }, world))).toContain('"posesDeg" is a list of poses');
    const bare: ServoWorld = { ...servos, robots: () => [] };
    expect(refused(await servoCall('servos.pose', { bus: 'SER', posesDeg: [{ shoulder: 53 }] }, worldWith(bare)))).toBe(
      'the bench has no robot on bus SER whose joints have names, so degrees say nothing of its motors; say the poses in ticks, as "poses"',
    );
    // The motion's bounds are its own, in ticks: a refusal says what the degrees came to.
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', posesDeg: [{ shoulder: 60 }] }, world, undefined, FAST))).toBe(
      'pose 1 asks motor 1 to go 150 ticks from where it is, 2050; a pose may be at most 64 ticks from the last (the poses in degrees came to [{"shoulder":2200}] in ticks).',
    );
    expect(servos.position()).toBe(2050);
  });

  it('takes its poses as steps in degrees from where each joint stands, made ticks before the motion sees them', async () => {
    // Catches a gesture worked from degrees into ticks by hand: every agent on the real bench did, at 11.4 ticks a degree, and spaced the chain itself.
    const servos = obeying();
    const world = worldWith(servos);
    // Each step is from where the joint stood as the call began, not from the pose before: out 2°, out 4°, and back.
    const posed = result(await servoCall('servos.pose', { robot: 'Lamp', stepsDeg: [{ shoulder: 2 }, { Shoulder: 4 }, { shoulder: 0 }] }, world, undefined, FAST));
    expect(posed).toMatchObject({ poses: 3, from: { shoulder: 2000 }, asked: { shoulder: 2000 }, settled: { shoulder: 2000 }, wentFurther: { shoulder: { least: 2000, most: 2046 } } });
    expect(servos.position()).toBe(2000);
    // A step is signed as "byDeg" is: more degrees toward the joint's upper limit.
    expect(result(await servoCall('servos.pose', { robot: 'Lamp', stepsDeg: [{ shoulder: -2 }] }, world, undefined, FAST))).toMatchObject({ settled: { shoulder: 1977 } });
    // The console spaces nothing: a pose too far from the one before is refused with the pose, the joint and its step in degrees, against the motion's bound in ticks.
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', stepsDeg: [{ shoulder: 3 }, { shoulder: -3 }] }, world, undefined, FAST))).toBe(
      "pose 2 steps shoulder -3.0° (-34 ticks) from where it stood, which is 68 ticks from where pose 1 left it, 2011; a pose may be at most 64 ticks from the last",
    );
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', stepsDeg: [{ shoulder: 6 }] }, world, undefined, FAST))).toBe(
      'pose 1 steps shoulder 6.0° (68 ticks) from where it stood, which is 68 ticks from where it stands, 1977; a pose may be at most 64 ticks from the last',
    );
    expect(servos.position()).toBe(1977);
    // Said once, of a robot's joints by name, each a number.
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', poses: [{ shoulder: 2000 }], stepsDeg: [{ shoulder: 1 }] }, world))).toContain('; not "poses" and "stepsDeg"');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', stepsDeg: [{ shoulder: '1' }] }, world))).toBe('pose 1 asks "shoulder" for "1"; a step is a number of degrees from where the joint stands');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', stepsDeg: [{ elbow: 1 }] }, world))).toBe('pose 1: Lamp\'s description has no joint "elbow"; its joints are shoulder');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', stepsDeg: { shoulder: 1 } }, world))).toContain('"stepsDeg" is a list of poses');
    const bare: ServoWorld = { ...servos, robots: () => [] };
    expect(refused(await servoCall('servos.pose', { bus: 'SER', stepsDeg: [{ shoulder: 1 }] }, worldWith(bare)))).toContain('the bench has no robot on bus SER whose joints have names');
    expect(servos.position()).toBe(1977);
  });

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

/**
 * The Lamp drawn with a point: its head, whose +z runs on along the arm, out
 * from the shoulder. At 50° the head is 30 cm out at 50° back from upright,
 * x 0, y 0.193 (30 cos 50°), z -0.230 (30 sin 50°, away from the operator),
 * and the axis points on out the same way, so it points through the shoulder.
 */
const LAMP_POINTED: RobotDrawn = {
  ...LAMP_DRAWN,
  device: { ...LAMP_DRAWN.device!, point: { link: 'head', axis: [0, 0, 1], word: 'tip', axisSaid: '+z' } },
};

describe('a robot\'s point', () => {
  beforeEach(() => forgetPlans());

  it('is said in servos.list, where it is and where it points, and how far a place is from its axis', async () => {
    // Catches a goal an agent could check only by working the frames by hand: where the head is, and whether it points at a place.
    const world = worldWith(obeying(), new ChangeLog(), [LAMP_POINTED]);
    const read = result(await servoCall('servos.list', { robot: 'Lamp' }, world));
    expect(read.words).toContain("Lamp's point, its head: at x 0.000, y 0.193, z -0.230 m on the bench, 0.193 m over its floor; its tip (the head's +z) points");
    // 10 cm on along the axis, at 50° back: x 0, y 0.193 + 0.064, z -0.230 - 0.077.
    const toward = result(await servoCall('servos.list', { robot: 'Lamp', towardX: 0, towardY: 0.2571, towardZ: -0.3064 }, world));
    expect(toward.words).toContain('Toward x 0.000, y 0.257, z -0.306: 0.100 m away, its tip 0.0° off it');
    const full = result(await servoCall('servos.list', { robot: 'Lamp', detail: 'full', towardX: 0, towardY: 0.2571, towardZ: -0.3064 }, world));
    expect(full.sites[0].buses[0].point).toMatchObject({ link: 'head', axis: '+z', word: 'tip', at: { x: 0, y: 0.1928, z: -0.2298 }, toward: { distanceM: 0.1, offDeg: 0 } });
    expect(refused(await servoCall('servos.list', { robot: 'Lamp', towardX: 0 }, world))).toContain('"towardX", "towardY" and "towardZ"');
  });

  it('is not said of a robot whose description names none', async () => {
    const read = result(await servoCall('servos.list', { robot: 'Lamp' }, worldWith(obeying())));
    expect(read.words).not.toContain('point');
  });
});

describe('servos.plan', () => {
  beforeEach(() => forgetPlans());

  it('works out a chain of poses to a pose in degrees, moves nothing, and needs no motion allowed', async () => {
    // Catches a plan that moves, or that a person must allow: it is a read.
    const servos = obeying(false);
    const world = worldWith(servos, new ChangeLog(), [LAMP_POINTED]);
    const planned = result(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { shoulder: 60 } }, world));
    expect(servos.position()).toBe(2000);
    expect(servos.notes).toEqual([]);
    // 10° is 200 ticks: four poses of 50 ticks, under the motion's 64.
    expect(planned).toMatchObject({
      plan: 1,
      robot: 'Lamp',
      madeAtChange: 0,
      poses: 4,
      chains: 1,
      reached: true,
      fromTicks: { shoulder: 2000 },
      from: { shoulder: 50 },
      to: { shoulder: 60 },
      steps: { shoulder: { totalDeg: 10, firstDeg: 2.5, largestDeg: 2.5 } },
      posesDeg: [{ shoulder: 52.5 }, { shoulder: 55 }, { shoulder: 57.5 }, { shoulder: 60 }],
      posesTicks: [{ shoulder: 2050 }, { shoulder: 2100 }, { shoulder: 2150 }, { shoulder: 2200 }],
    });
    expect(planned.receipt).toBeUndefined();
    expect(planned.words.startsWith('Plan 1 for Lamp, from where it stands at change 0; nothing moved. 4 poses to the pose asked: servos_pose moves it by its number ("plan": 1).'), planned.words).toBe(true);
    expect(planned.words).toContain('The servos settle up to about 4 ticks from where they are sent');
    expect(planned.words).toContain('There: Lamp\'s point, its head: at');
  });

  it('is sent as it is to servos.pose, and takes the robot back to where it was first read', async () => {
    const servos = obeying();
    const world = worldWith(servos, new ChangeLog(), [LAMP_POINTED]);
    const planned = result(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { shoulder: 60 } }, world));
    const moved = result(await servoCall('servos.pose', { robot: 'Lamp', posesDeg: planned.posesDeg }, world, undefined, FAST));
    expect(servos.position()).toBe(2200);
    // Back to as it was first read, and to as it stood after the move, by its change's number.
    const home = result(await servoCall('servos.plan', { robot: 'Lamp', asAt: 0 }, world));
    expect(home).toMatchObject({ plan: 2, from: { shoulder: 60 }, to: { shoulder: 50 } });
    expect(home.words).toContain('to the pose it was first read in');
    result(await servoCall('servos.pose', { robot: 'Lamp', posesDeg: home.posesDeg }, world, undefined, FAST));
    expect(servos.position()).toBe(2000);
    const again = result(await servoCall('servos.plan', { robot: 'Lamp', asAt: moved.receipt.change }, world));
    expect(again).toMatchObject({ plan: 3, to: { shoulder: 60 } });
  });

  it('turns the point\'s axis onto a place', async () => {
    // The head's axis runs out through the shoulder, so a place a metre out at 40° back is pointed at with the shoulder at 40°.
    const world = worldWith(obeying(), new ChangeLog(), [LAMP_POINTED]);
    const rad = (40 * Math.PI) / 180;
    const planned = result(await servoCall('servos.plan', { robot: 'Lamp', lookX: 0, lookY: Math.cos(rad), lookZ: -Math.sin(rad) }, world));
    expect(planned.reached).toBe(true);
    expect(planned.aimOffDeg).toBeLessThan(1);
    expect(planned.to.shoulder).toBeCloseTo(40, 0);
    expect(planned.point.toward.offDeg).toBeLessThan(1);
  });

  it('refuses what it cannot plan, with why', async () => {
    const world = worldWith(obeying(), new ChangeLog(), [LAMP_POINTED]);
    expect(refused(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { shoulder: 60 }, speed: 80 }, world))).toContain('"servos.plan" takes "robot", "x"');
    expect(refused(await servoCall('servos.plan', { robot: 'Lamp' }, world))).toContain('say one goal');
    expect(refused(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { shoulder: 60 }, byX: 0.01 }, world))).toContain('one goal a plan');
    expect(refused(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { shoulder: 120 } }, world))).toContain('120.0° is outside that; nothing is planned');
    expect(refused(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { elbow: 10 } }, world))).toContain('"toDeg" is a pose: joints by name ("shoulder")');
    expect(refused(await servoCall('servos.plan', { robot: 'Lamp', asAt: 7 }, world))).toBe('there is no change 7 yet: the latest is 0');
    expect(refused(await servoCall('servos.plan', { robot: 'Lamp', x: 0, y: 0.2 }, world))).toContain('"x", "y" and "z"');
    expect(refused(await servoCall('servos.plan', { robot: 'Lamp', fixed: ['elbow'], toDeg: { shoulder: 60 } }, world))).toContain('"fixed" lists joints');
    // Without a point it plans joints alone.
    const plain = worldWith(obeying());
    expect(refused(await servoCall('servos.plan', { robot: 'Lamp', byX: 0.01 }, plain))).toBe("the console's description of Lamp names no point of it, so it plans for its joints alone (\"toDeg\", \"asAt\")");
    expect(result(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { shoulder: 55 } }, plain))).toMatchObject({ poses: 2, posesTicks: [{ shoulder: 2050 }, { shoulder: 2100 }] });
  });
});

describe('servos.pose with a plan', () => {
  beforeEach(() => forgetPlans());

  it('moves a plan by its number, its robot the plan\'s, and says how far the point went from the plan\'s way and where it ended', async () => {
    // Catches a plan's chain copied back by hand: two agents on the real lamp typed some 35 numbers a move, and read the servos after each.
    const servos = obeying();
    const world = worldWith(servos, new ChangeLog(), [LAMP_POINTED]);
    const planned = result(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { shoulder: 60 } }, world));
    const moved = result(await servoCall('servos.pose', { plan: planned.plan }, world, undefined, FAST));
    expect(servos.position()).toBe(2200);
    expect(moved).toMatchObject({ robot: 'Lamp', plan: 1, chains: 1, poses: 4, from: { shoulder: 2000 }, settled: { shoulder: 2200 } });
    // This servo is where it is sent on every frame, so the point never leaves the plan's way, and ends at its end.
    expect(moved.way).toEqual({ offM: 0, end: { offM: 0, pastM: 0, sideM: 0 }, readings: moved.way.readings });
    expect(moved.way.readings).toBeGreaterThan(0);
    expect(moved.point).toMatchObject({ link: 'head' });
    const lines = moved.words.split('\n');
    expect(lines[2]).toBe(`Plan 1, as ${moved.way.readings} frames on the way read it: the head went less than 0.1 mm off the plan's way, and ended at the plan's end.`);
    expect(lines[3]!.startsWith("Lamp's point, its head: at x 0.000, y 0.150, z -0.260 m on the bench")).toBe(true);
    expect(moved.receipt.changed[0].said).toBe("shoulder 50.0° to 60.0° (2200 ticks); plan 1: less than 0.1 mm off its way, ended at the plan's end");
  });

  it('is refused once the robot has moved since the plan was made, with when, and moves nothing', async () => {
    const servos = obeying();
    const world = worldWith(servos, new ChangeLog(), [LAMP_POINTED]);
    const planned = result(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { shoulder: 60 } }, world));
    const other = result(await servoCall('servos.pose', { robot: 'Lamp', posesDeg: [{ shoulder: 52.5 }] }, world, undefined, FAST));
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', plan: planned.plan }, world, undefined, FAST))).toBe(
      `plan 1 was made at change 0 for Lamp as it stood then, and change ${other.receipt.change} moved it since: shoulder is at 2050 ticks, not 2000. Plan again from where it stands`,
    );
    expect(servos.position()).toBe(2050);
  });

  it('goes in chains of 12, standing still between two, and says so', async () => {
    // 36° of the shoulder is 720 ticks: thirteen poses of at most 56.
    const servos = obeying();
    const world = worldWith(servos, new ChangeLog(), [LAMP_POINTED]);
    const planned = result(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { shoulder: 86 } }, world));
    expect(planned).toMatchObject({ poses: 13, chains: 2 });
    expect(planned.words).toContain('servos_pose moves it by its number ("plan": 1), in 2 chains of at most 12 poses (the robot stands still a moment between two)');
    const moved = result(await servoCall('servos.pose', { robot: 'Lamp', plan: 1 }, world, undefined, FAST));
    expect(servos.position()).toBe(2720);
    expect(moved).toMatchObject({ chains: 2, poses: 13, from: { shoulder: 2000 }, settled: { shoulder: 2720 }, wentFurther: {} });
    expect(moved.words.split('\n')[0]).toMatch(/^Lamp went through 13 poses in \d+\.\d s, in 2 chains of at most 12, standing still once between them, and holds there with torque on;/);
  });

  it('refuses a plan with poses beside it, a plan not kept, and a plan of nothing', async () => {
    const world = worldWith(obeying(), new ChangeLog(), [LAMP_POINTED]);
    expect(refused(await servoCall('servos.pose', { plan: 1 }, world))).toBe('there is no plan 1: no plan has been made since the console started');
    result(await servoCall('servos.plan', { robot: 'Lamp', toDeg: { shoulder: 55 } }, world));
    expect(refused(await servoCall('servos.pose', { plan: 9 }, world))).toBe('there is no plan 9: the latest is plan 1');
    expect(refused(await servoCall('servos.pose', { plan: 'one' }, world))).toBe('"plan" is a plan\'s number, as servos.plan gave it');
    expect(refused(await servoCall('servos.pose', { robot: 'Lamp', plan: 1, posesDeg: [{ shoulder: 52 }] }, world))).toContain('not "posesDeg" and "plan"');
  });
});
