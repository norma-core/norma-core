import lampUrdf from '../../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import { lanesSaid } from '../console/changed.ts';
import { ChangeLog } from '../console/changes.ts';
import { describe, expect, it, vi } from 'vitest';
import type { StationFacts } from '../bench/facts.ts';
import { LAMP as LAMP_DEVICE } from '../bench/models.ts';
import { parseUrdf } from '../robot/urdf.ts';
import type { SignalInfo } from '../session/catalogue.ts';
import type { WindowData } from '../timeline/history.ts';
import type { AgentAnswer, BenchWorld, ServoWorld, SignalWorld, SiteWorld, StationForAgent, ViewWorld, World } from './methods.ts';
import { signalLabel } from './names.ts';
import { KEPT_READ_MS, oneAtATime, readPlan, seriesSaid, signalsCall } from './signals.ts';

/** The lamp's bus and an arm's: the lamp's motors are 11 to 15, so a joint's number is never its motor's. */
const LAMP = '5A01|/dev/ttyACM2';
const ARM = '5A02|/dev/ttyACM0';
const QUEUE = 'st3215/inference';

const reading = (bus: string, motor: number, field: string): SignalInfo => ({
  id: `${QUEUE}#buses[${bus}].motors[${motor}].${field}`,
  queueId: QUEUE,
  path: `buses[${bus}].motors[${motor}].${field}`,
  queueType: 0,
  last: 2048,
  min: 2048,
  max: 2048,
  updatedAt: null,
  samples: 1,
  activity: 0,
  label: `${bus.split('/').at(-1)} · ${motor} · ${field}`,
  unit: field === 'position' ? 'ticks' : field === 'current' ? 'mA' : undefined,
  servo: { bus, motor, field },
});

const CPU: SignalInfo = { id: 'system#cpu[0].usage', queueId: 'system', path: 'cpu[0].usage', queueType: 0, last: 0.2, min: 0, max: 1, updatedAt: null, samples: 1, activity: 1 };

const SEEN: SignalInfo[] = [
  CPU,
  ...[11, 12, 13, 14, 15].flatMap((motor) => [reading(LAMP, motor, 'position'), reading(LAMP, motor, 'current')]),
  ...[1, 2, 3, 4, 5, 6].map((motor) => reading(ARM, motor, 'position')),
];

/** Where the recording begins on the station's clock, and how far the station's clock is ahead of the console's. */
const START_MS = 1_760_000_000_000;
const OFFSET_MS = 1500;
/** Fifty frames a second, for ten minutes. */
const FRAME_MS = 20;
const FRAMES = 30_000n;
/** The frame at which the lamp's third joint moved: its position goes from 2048 to 2300 there. */
const MOVED_AT = 17_345n;

const facts = {
  frameId: null,
  run: null,
  timeMs: null,
  servoDevices: [
    {
      id: 'st3215',
      buses: [
        { key: LAMP, device: 'st3215', port: '/dev/ttyACM2', adapter: '5A01', motors: [], listed: [] },
        { key: ARM, device: 'st3215', port: '/dev/ttyACM0', adapter: '5A02', motors: [], listed: [] },
      ],
    },
  ],
  jointQueues: [],
  mirroring: [],
  cameras: [],
  lamps: [],
  queues: [],
} as unknown as StationFacts;

/** The frames `History.sampleIndex` reads from one frame to another, at most `samples` of them: a whole step of frames, stopping short where the span is not a multiple. */
function sampleFrames(from: bigint, to: bigint, samples: number): bigint[] {
  const span = to - from + 1n;
  const step = span / BigInt(samples) < 1n ? 1n : span / BigInt(samples);
  const count = Math.min(Number((span + step - 1n) / step), samples);
  return Array.from({ length: count }, (_, index) => from + BigInt(index) * step);
}

/** A read as the station answers it: the index sampled as `History.sampleIndex` does, frames not recorded yet skipped, each signal's value at those frames. */
function sampled(ids: readonly string[], from: bigint, to: bigint, samples: number): WindowData {
  const frames = sampleFrames(from, to, samples).filter((frame) => frame < FRAMES);
  const times = Float64Array.from(frames, (frame) => START_MS + Number(frame) * FRAME_MS);
  const series = new Map<string, { times: Float64Array; values: Float32Array }>();
  for (const id of ids) {
    // The lamp's third joint moves once; the CPU is not in the recording at all here.
    if (id === CPU.id) {
      continue;
    }
    const moves = id.includes(`[${LAMP}].motors[13].position`);
    series.set(id, { times, values: Float32Array.from(frames, (frame) => (moves && frame >= MOVED_AT ? 2300 : 2048)) });
  }
  return { first: frames[0]!, last: frames.at(-1)!, frames, series };
}

/** The lamp's servos as its station reads them: each calibrated over the range a lamp at its home has, from the base outwards. */
const LAMP_RANGES = [
  [1024, 3071],
  [2446, 3242],
  [1138, 2503],
  [1706, 3185],
  [1138, 2957],
] as const;
const LAMP_BUS = { motors: LAMP_RANGES.map(([min, max], index) => ({ id: 11 + index, range: { min, max, calibrated: true } })) };
const LAMP_JOINTS = parseUrdf(lampUrdf).joints;

/**
 * A site with the readings above, lanes kept as the session keeps them, and a
 * recording read as the station reads it. A lamp `described` has the
 * console's description and its station's, and its servos' ranges, so its
 * joints have names and angles; one described but `unread` has the console's
 * description alone, so its joints have names and no angle.
 */
function site(options: { extent?: boolean; read?: SignalWorld['read']; described?: boolean | 'unread'; connected?: boolean } = {}) {
  const lanes: string[] = [CPU.id];
  // Whether the lanes are the console's own choice: they are as said here from the start, a person having pinned the one there is.
  const state = { automatic: false };
  // The lamp with the console's description of it where a test names its joints, and as little as a call had of a robot before where not.
  const robots = [
    {
      key: `bus:${LAMP}`,
      label: 'Lamp',
      jointMotors: [11, 12, 13, 14, 15],
      ...(options.described ? { device: LAMP_DEVICE } : {}),
      ...(options.described === true ? { joints: LAMP_JOINTS, bus: LAMP_BUS } : {}),
    },
    { key: `bus:${ARM}`, label: 'SO-101 follower', jointMotors: [1, 2, 3, 4, 5, 6] },
  ];
  // The lanes note their changes in the console's log, as the session's do: by their ids, in a sentence that names them as the lanes show them.
  // The log keeps the console's clock, which every answer says and "ago" is counted back from.
  const changes = new ChangeLog(() => nowMs);
  const noted = (ids: string[], how: 'pinned' | 'unpinned' | 'automatic'): void => {
    changes.record({ site: 'bench-a', lanes: ids, said: lanesSaid(ids.map((id) => signalLabel(SEEN.find((signal) => signal.id === id)!, robots)), how) });
  };
  const reads: { ids: string[]; from: bigint; to: bigint; samples: number }[] = [];
  const signals: SignalWorld = {
    find: (test) => SEEN.filter(test).sort((a, b) => (a.id < b.id ? -1 : 1)),
    lanes: () => [...lanes],
    room: 8,
    automatic: () => state.automatic,
    pin: (id) => {
      if (lanes.includes(id) || lanes.length >= 8 || !SEEN.some((signal) => signal.id === id)) {
        return false;
      }
      lanes.push(id);
      state.automatic = false;
      noted([id], 'pinned');
      return true;
    },
    unpin: (id) => {
      if (lanes.includes(id)) {
        lanes.splice(lanes.indexOf(id), 1);
        state.automatic = false;
        noted([id], 'unpinned');
      }
    },
    // As the session does it: what was said goes, and the console chooses the signal that moves the most, the station's own.
    leaveToConsole: () => {
      if (state.automatic) {
        return false;
      }
      state.automatic = true;
      lanes.splice(0, lanes.length, CPU.id);
      noted([CPU.id], 'automatic');
      return true;
    },
    extent: () =>
      options.extent === false
        ? null
        : {
            startMs: START_MS,
            endMs: START_MS + Number(FRAMES - 1n) * FRAME_MS,
            frameAt: (timeMs) => BigInt(Math.min(Number(FRAMES - 1n), Math.max(0, Math.round((timeMs - START_MS) / FRAME_MS)))),
          },
    read:
      options.read ??
      (async (ids, from, to, samples) => {
        reads.push({ ids: [...ids], from, to, samples });
        return sampled(ids, from, to, samples);
      }),
  };
  // The station as heard a moment ago, or not connected where a test says so: what a read's words of what is wrong are made from.
  const servos = { facts: () => facts, robots: () => robots, station: () => (options.connected === false ? 'reconnecting' : 'connected'), frameAgeMs: () => 20, fresh: () => options.connected !== false } as unknown as ServoWorld;
  const recording = { clockOffsetMs: OFFSET_MS } as StationForAgent['recording'];
  const at: SiteWorld = {
    id: 'bench-a',
    label: 'bench-a.lan',
    station: () => ({ recording }) as StationForAgent,
    // A bench with nothing placed on it and nothing drawn.
    bench: () => ({ describe: () => ({ robots: [], cameras: [], links: [], notes: [], problems: [] }), drawn: () => ({ robots: [], streams: [] }) }) as unknown as BenchWorld,
    servos: () => servos,
    views: () => ({ views: () => [], cameras: () => [] }) as unknown as ViewWorld,
    signals: () => signals,
  };
  // The console's clock stands a second past the recording's end, as it does while its station is heard.
  const nowMs = START_MS + Number(FRAMES - 1n) * FRAME_MS - OFFSET_MS + 1000;
  const world = {
    sites: () => [at],
    site: (id?: string) => (id === undefined || id === 'bench-a' ? at : null),
    changes: () => changes,
    stamp: () => ({ nowMs, change: changes.latest, drawn: changes.latest }),
    layout: () => ({ tree: { component: { kind: 'bench', site: 'bench-a' } }, defaultTree: () => ({ component: { kind: 'bench', site: 'bench-a' } }) }),
    panels: () => [],
  } as unknown as World;
  return { world, lanes, reads, changes, nowMs, call: (method: string, params: unknown) => signalsCall(method, params, world) };
}

const result = (answer: AgentAnswer): Record<string, any> => {
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  return (answer as { result: Record<string, any> }).result;
};
const refusal = (answer: AgentAnswer): { message: string; problems?: string[] } => {
  expect(answer.ok, JSON.stringify(answer)).toBe(false);
  return (answer as { error: { message: string; problems?: string[] } }).error;
};

/** The console's clock, for a frame of the recording: what an agent is told and gives. */
const consoleMsOf = (frame: bigint): number => START_MS + Number(frame) * FRAME_MS - OFFSET_MS;

describe('an agent naming a signal', () => {
  it('names a servo\'s reading by its robot and joint as the joint\'s own motor, not the motor of that number', async () => {
    // The lamp's joint 3 is motor 13; read as motor 3 it would be nothing, or another bus's third servo.
    const { call, lanes } = site();
    // The receipt names the lane by the id of the signal it found: the reading of motor 13.
    const said = result(await call('signals.pin', { signal: { robot: `bus:${LAMP}`, joint: 3 } }));
    expect(said.receipt.changed).toEqual([{ site: 'bench-a', lanes: [`${QUEUE}#buses[${LAMP}].motors[13].position`], said: 'Lamp motor 13 is pinned as a lane' }]);
    // By the robot's name on the bench, a field said; and by the bus's serial as servos.list shows it, with the motor's id.
    result(await call('signals.pin', { signal: { robot: 'Lamp', joint: 3, field: 'current' } }));
    expect(lanes.at(-1)).toBe(`${QUEUE}#buses[${LAMP}].motors[13].current`);
    result(await call('signals.pin', { signal: { bus: '5A02', motor: 4 } }));
    expect(lanes.at(-1)).toBe(`${QUEUE}#buses[${ARM}].motors[4].position`);
    // A signal's id, or the name the Signals list shows it by.
    expect(result(await call('signals.unpin', { signals: [CPU.id, 'ttyACM0 · 4 · position'] })).receipt.changed.map((one: { lanes: string[] }) => one.lanes[0])).toEqual([CPU.id, `${QUEUE}#buses[${ARM}].motors[4].position`]);
    expect(lanes).toEqual([`${QUEUE}#buses[${LAMP}].motors[13].position`, `${QUEUE}#buses[${LAMP}].motors[13].current`]);
  });

  it('says in words what names no signal, and what it could have named', async () => {
    const { call } = site();
    expect(refusal(await call('signals.pin', { signal: { robot: 'Lamp', joint: 6 } })).problems).toEqual(['Lamp (bus:5A01|/dev/ttyACM2) has 5 joints, counted from 1 at the base']);
    expect(refusal(await call('signals.pin', { signal: { bus: '5A01', motor: 3 } })).problems).toEqual(['the console has seen no position of motor 3 on bus 5A01|/dev/ttyACM2; the motors it has seen there are 11, 12, 13, 14, 15']);
    expect(refusal(await call('signals.pin', { signal: { bus: '5A09', motor: 3 } })).problems).toEqual(['there is no servo bus "5A09"; the station has 5A01, 5A02']);
    expect(refusal(await call('signals.pin', { signal: { robot: 'Lamp', joint: 3, field: 'torque' } })).problems).toEqual(['"field" is what is read off the servo: position, place, goal, speed, current, voltage, temperature']);
    expect(refusal(await call('signals.pin', { signal: { bus: '5A01', motor: 13, robot: 'Lamp' } })).problems).toEqual(['a servo\'s reading is named by "bus" and "motor", or by "robot" and "joint"; not both']);
    expect(refusal(await call('signals.pin', { signal: 'cpu.temperature' })).problems).toEqual(['the console has seen no signal "cpu.temperature" on site bench-a; console.describe lists its signals, and its servos a bus at a time']);
    expect(refusal(await call('signals.pin', {})).message).toContain('signals.pin names its signals');
    expect(refusal(await call('signals.pin', { signal: CPU.id, lane: 2 })).message).toBe('signals.pin takes "signals", "signal", "robot", "joint", "field", "only"; not "lane"');
  });

  it('names one servo\'s reading by "robot", "joint" and "field" among the call\'s own fields, the joint by its name', async () => {
    // Catches a reading that could be named only by an object within "signal", and a joint only by its number.
    const { call, lanes, reads } = site({ described: true });
    const shoulder = `${QUEUE}#buses[${LAMP}].motors[12].position`;
    // The lane is the signal's id, which a call takes; the sentence beside it names it as the lane shows it.
    expect(result(await call('signals.pin', { robot: 'Lamp', joint: 'shoulder' })).words).toBe(`Change 1: bench-a, lane ${shoulder}: Lamp shoulder is pinned as a lane.`);
    expect(result(await call('signals.pin', { robot: 'lamp', joint: 'Shoulder', field: 'current' })).receipt.changed[0].said).toBe('Lamp shoulder · current is pinned as a lane');
    expect(lanes.slice(1)).toEqual([shoulder, `${QUEUE}#buses[${LAMP}].motors[12].current`]);
    // The same words read its history and take its lane off; within "signals" a joint has its name too.
    const said = result(await call('signals.history', { robot: 'Lamp', joint: 'shoulder', samples: 5, detail: 'full' }));
    expect(reads.at(-1)!.ids).toEqual([shoulder]);
    // What is read is told by the name its lane shows, in the answer and in its words.
    expect(said.signals[0]).toMatchObject({ id: shoulder, label: 'Lamp shoulder' });
    expect(said.words.split('\n')[1]).toMatch(/^Lamp shoulder \(angles by the description\): /);
    result(await call('signals.unpin', { robot: 'Lamp', joint: 'shoulder' }));
    result(await call('signals.unpin', { signals: [{ robot: 'Lamp', joint: 'shoulder', field: 'current' }] }));
    expect(lanes).toEqual([CPU.id]);
    // And by the name a lane shows the reading by, which is those words.
    result(await call('signals.pin', { signals: ['Lamp shoulder', 'Lamp elbow · current'] }));
    expect(lanes.slice(1)).toEqual([shoulder, `${QUEUE}#buses[${LAMP}].motors[13].current`]);
    result(await call('signals.unpin', { signals: ['Lamp shoulder', 'Lamp elbow · current'] }));
    // What names no reading says what there is to name.
    expect(refusal(await call('signals.pin', { robot: 'Lamp', joint: 'knee' })).problems).toEqual(['Lamp\'s description has no joint "knee"; its joints are base_yaw, shoulder, elbow, wrist, head_roll']);
    expect(refusal(await call('signals.pin', { robot: 'Lump', joint: 'shoulder' })).problems).toEqual(['there is no robot "Lump" on site bench-a; its robots are Lamp, SO-101 follower']);
    expect(refusal(await call('signals.pin', { joint: 'shoulder' })).message).toContain('a servo\'s reading is named by "robot"');
    expect(refusal(await call('signals.pin', { field: 'current' })).message).toContain('a servo\'s reading is named by "robot"');
    expect(refusal(await call('signals.pin', { robot: 'Lamp', joint: 'shoulder', signal: CPU.id })).message).toBe(
      'signals.pin names one servo\'s reading by "robot", "joint" and "field", or its signals as "signal" or "signals"; not both',
    );
    // A field alone does not make signals.unpin the call that names nothing, which hands the lanes back to the console.
    expect(refusal(await call('signals.unpin', { field: 'current' })).message).toContain('a servo\'s reading is named by "robot"');
    expect(lanes).toEqual([CPU.id]);
  });
});

describe('an agent pinning lanes', () => {
  it('adds lanes after the ones there are, and with "only" puts these in their place, in the order named', async () => {
    const { call, lanes, changes } = site();
    const lamp3 = `${QUEUE}#buses[${LAMP}].motors[13].position`;
    const arm1 = `${QUEUE}#buses[${ARM}].motors[1].position`;
    // The answer is the change's receipt, and not the lanes after: those are read with console.describe.
    expect(result(await call('signals.pin', { signals: [{ robot: 'Lamp', joint: 3 }] }))).toEqual({
      receipt: { change: 1, by: 'agent', atMs: expect.any(Number), doneAtMs: expect.any(Number), changed: [{ site: 'bench-a', lanes: [lamp3], said: 'Lamp motor 13 is pinned as a lane' }] },
      words: `Change 1: bench-a, lane ${lamp3}: Lamp motor 13 is pinned as a lane.`,
    });
    expect(lanes).toEqual([CPU.id, lamp3]);
    // The lanes taken away and the ones put in their place are one change, with each said.
    const only = result(await call('signals.pin', { signals: [{ bus: '5A02', motor: 1 }, { robot: 'Lamp', joint: 3 }], only: true }));
    expect(lanes).toEqual([arm1, lamp3]);
    expect(only.receipt).toMatchObject({ change: 2, by: 'agent' });
    expect(only.receipt.changed.map((one: { lanes: string[]; said: string }) => [one.lanes[0], one.said])).toEqual([
      [CPU.id, 'cpu[0].usage is no longer a lane'],
      [lamp3, 'Lamp motor 13 is no longer a lane'],
      [arm1, 'SO-101 follower motor 1 is pinned as a lane'],
      [lamp3, 'Lamp motor 13 is pinned as a lane'],
    ]);
    expect(changes.latest).toBe(2);
    // Asked again, nothing changes, and it is said so rather than taken for a change.
    expect(refusal(await call('signals.pin', { signals: [{ bus: '5A02', motor: 1 }, { robot: 'Lamp', joint: 3 }], only: true })).message).toBe('no lane was changed: the site shows these lanes already');
  });

  it('leaves the lanes as they are where "only" names nothing it can find, rather than taking them all away', async () => {
    // "only" with a misspelt signal once meant every lane gone and nothing in their place.
    const { call, lanes } = site();
    const answer = await call('signals.pin', { signals: ['cpu.temprature'], only: true });
    expect(refusal(answer).message).toBe('no lane was changed');
    expect(lanes).toEqual([CPU.id]);
  });

  it('pins what there is room for, and says which did not fit', async () => {
    // A site has eight lanes; the session refuses a ninth without a word, and the agent must hear of it.
    const { call, lanes } = site();
    const said = result(await call('signals.pin', { signals: [1, 2, 3, 4, 5, 6].map((motor) => ({ bus: '5A02', motor })).concat([{ bus: '5A01', motor: 11 }, { bus: '5A01', motor: 12 }]) }));
    expect(lanes).toHaveLength(8);
    expect(said.problems).toEqual(['there is no room for Lamp motor 12: a site shows 8 lanes at most; unpin one first']);
    expect(said.receipt.changed).toHaveLength(7);
    expect(said.words).toContain('Not everything asked for was done: there is no room for Lamp motor 12');
  });

  it('unpins only the lanes it names, and takes an empty list for naming nothing it meant to', async () => {
    const { call, lanes } = site();
    expect(refusal(await call('signals.unpin', { signals: [] })).message).toBe('"signals" is an empty list, which names no lane: name the lanes to take off, or leave it out for the lanes to be the console\'s choice again');
    expect(lanes).toEqual([CPU.id]);
    expect(refusal(await call('signals.unpin', { signal: { robot: 'Lamp', joint: 1 } })).problems).toEqual(['Lamp motor 11 is not a lane']);
    expect(result(await call('signals.unpin', { signal: CPU.id })).receipt.changed).toEqual([{ site: 'bench-a', lanes: [CPU.id], said: 'cpu[0].usage is no longer a lane' }]);
    expect(lanes).toEqual([]);
  });

  it('puts the lanes back to automatic where it names no signal, and answers the receipt', async () => {
    const { call, lanes, world } = site();
    const lamp = `${QUEUE}#buses[${LAMP}].motors[13].position`;
    await call('signals.pin', { signal: { robot: 'Lamp', joint: 3 }, only: true });
    expect(lanes).toEqual([lamp]);
    expect(world.site()!.signals().automatic()).toBe(false);
    // Nothing named, as no parameters at all or as an empty object: what was said goes, and the console chooses.
    const said = result(await call('signals.unpin', null));
    expect(said.receipt).toMatchObject({ change: 2, by: 'agent', changed: [{ site: 'bench-a', lanes: [CPU.id], said: "the lanes are the console's choice again: cpu[0].usage, which moved the most" }] });
    expect(said.words).toBe(`Change 2: bench-a, lane ${CPU.id}: the lanes are the console's choice again: cpu[0].usage, which moved the most.`);
    expect(lanes).toEqual([CPU.id]);
    expect(world.site()!.signals().automatic()).toBe(true);
    // Lanes that are the console's choice already: no change, as any call that alters nothing.
    const again = result(await call('signals.unpin', {}));
    expect(again.receipt).toBeUndefined();
    expect(again.words).toBe('Nothing changed: the console was already as asked.');
    // A lane named after that is as said again.
    result(await call('signals.unpin', { signal: CPU.id }));
    expect(world.site()!.signals().automatic()).toBe(false);
  });

  it('says plainly where the lanes the console chose stay beside the ones pinned', async () => {
    // Catches an agent that pinned one joint and read the console's own lanes beside it as its own: nothing said they stayed.
    const { call, lanes, world } = site();
    result(await call('signals.unpin', null));
    expect(world.site()!.signals().automatic()).toBe(true);
    const lamp = `${QUEUE}#buses[${LAMP}].motors[13].position`;
    const said = result(await call('signals.pin', { signal: lamp }));
    expect(said.receipt.changed.at(-1)).toEqual({ site: 'bench-a', said: 'the lane the console chose stays beside them, as said from now on: cpu[0].usage; "only": true shows the ones named alone' });
    expect(lanes).toEqual([CPU.id, lamp]);
    // Lanes as said already, or "only": nothing stays that was the console's choice, and nothing is said of it.
    expect(result(await call('signals.pin', { signal: `${QUEUE}#buses[${LAMP}].motors[12].position` })).receipt.changed).toHaveLength(1);
    result(await call('signals.unpin', null));
    expect(result(await call('signals.pin', { signal: lamp, only: true })).receipt.changed.map((one: { said: string }) => one.said)).not.toContainEqual(expect.stringContaining('the console chose'));
  });
});

describe('an agent reading a signal\'s history', () => {
  it('takes and gives moments on the console\'s clock, so that a moment it is told of can be sought', async () => {
    // Read on the station's clock and told on it, every moment was off by the clock's offset when passed to sites.seek.
    const { call, reads } = site();
    const said = result(await call('signals.history', { signal: { robot: 'Lamp', joint: 3 }, fromMs: consoleMsOf(10_000n), toMs: consoleMsOf(20_000n), samples: 11, detail: 'full' }));
    // Eleven samples a thousand frames apart, the eleventh on frame 20 000: `sampleIndex` steps by the span over the samples, so it is asked for eleven steps.
    expect(reads).toEqual([{ ids: [`${QUEUE}#buses[${LAMP}].motors[13].position`], from: 10_000n, to: 20_999n, samples: 11 }]);
    expect(said.clockOffsetMs).toBe(OFFSET_MS);
    expect(said.fromMs).toBe(consoleMsOf(10_000n));
    expect(said.signals[0].samples[0]).toEqual([consoleMsOf(10_000n), 2048]);
    expect(said.signals[0].servo).toMatchObject({ robot: `bus:${LAMP}`, joint: 3 });
  });

  it('reads the whole recording where no stretch is said, and finds the frame a joint moved at by reading the frames of its largest change again', async () => {
    // What the agent does to find "the moment lamp joint 3 moved": each read narrows to the two samples the step fell between.
    const { call } = site();
    let said = result(await call('signals.history', { signal: { robot: 'Lamp', joint: 3 }, detail: 'full' }));
    // The samples end on the newest frame; the oldest few frames, fewer than a step, are left unread.
    expect([said.fromMs, said.toMs, said.samples]).toEqual([consoleMsOf(1019n), consoleMsOf(FRAMES - 1n), 29]);
    const apart: number[] = [said.framesApart];
    while (said.framesApart > 1) {
      const step = said.signals[0].firstChange;
      expect(step).toMatchObject({ from: 2048, to: 2300 });
      // Each read is of the stretch the one before found.
      // oxlint-disable-next-line no-await-in-loop
      said = result(await call('signals.history', { signal: { robot: 'Lamp', joint: 3 }, fromFrame: step.fromFrame, toFrame: step.toFrame, detail: 'full' }));
      apart.push(said.framesApart);
    }
    // Ten minutes at fifty frames a second, found to the frame in four reads.
    expect(apart).toEqual([1035, 36, 2, 1]);
    const step = said.signals[0].firstChange;
    expect(step).toEqual({ fromMs: consoleMsOf(MOVED_AT - 1n), toMs: consoleMsOf(MOVED_AT), fromFrame: Number(MOVED_AT - 1n), toFrame: Number(MOVED_AT), from: 2048, to: 2300 });
    expect(said.signals[0].lastChange).toEqual(step);
    expect(said.words).toContain(
      `it first changed 2048 to 2300 ticks, between ${consoleMsOf(MOVED_AT - 1n)} and ${consoleMsOf(MOVED_AT)} (neighbouring frames 17344 and 17345); sites.seek to a change's second moment shows it just after`,
    );
  });

  it('lays a read to take in both frames of the stretch asked for, which sampleIndex alone stops short of', () => {
    // Read as asked, a step's stretch was sampled to a few frames short of its second frame, and a change there was not seen again.
    const recording = { first: 0n, last: 29_999n };
    for (const samples of [2, 3, 10, 119, 120, 240]) {
      for (const [first, last] of [[0n, 29_999n], [0n, 250n], [17_096n, 17_349n], [29_000n, 29_999n], [5n, 5n], [100n, 101n], [12_345n, 23_456n]] as const) {
        const plan = readPlan(first, last, samples, recording);
        const frames = sampleFrames(plan.from, plan.to, plan.samples);
        const where = `${first}..${last} in ${samples}`;
        expect(frames.length, where).toBe(plan.samples);
        expect(plan.samples, where).toBeLessThanOrEqual(samples);
        expect(frames[1] === undefined ? plan.step : frames[1] - frames[0]!, where).toBe(plan.step);
        expect(frames[0]! >= recording.first && frames.at(-1)! <= recording.last, where).toBe(true);
        // Both frames are taken in, but where the stretch is the whole recording: then its newest frame is, and fewer than a step of its oldest are not.
        expect(frames.includes(last) || frames.at(-1)! > last, where).toBe(true);
        expect(frames[0]! <= first || (first === recording.first && frames[0]! - first < plan.step), where).toBe(true);
      }
    }
  });

  it('says what a signal did in words, and that a signal that never changed may have changed between samples', async () => {
    const { call } = site();
    const said = result(await call('signals.history', { signals: [{ robot: 'Lamp', joint: 2 }, CPU.id], samples: 10, detail: 'full' }));
    expect(said.signals[0]).toMatchObject({ first: { value: 2048 }, last: { value: 2048 }, firstChange: null, lastChange: null, steps: [] });
    expect(said.words.split('\n')).toEqual([
      `site bench-a: 9 samples from ${consoleMsOf(3327n)} to ${consoleMsOf(FRAMES - 1n)}, 1m 7s (3334 frames) apart`,
      'Lamp motor 12: 2048 ticks in every sample; a change that came and went between two samples is not seen, so read a shorter stretch to look closer',
      'cpu[0].usage: none of the samples recorded it',
    ]);
    expect(said.signals[1].samples).toEqual([]);
  });

  it('says how few samples hold a signal the station kept for less time than its recording, not "in every sample"', async () => {
    // A real bench kept its servo buses for the last six minutes of a day's recording: a read of the day said
    // "2023 ticks in every sample" of the one sample in 119 that held it, and nothing of where the record began, so
    // the agent read on from that one sample, which was one frame.
    const keptFrom = (from: bigint) => async (ids: readonly string[], first: bigint, last: bigint, samples: number) => {
      const data = sampled(ids, first, last, samples);
      for (const slice of data.series.values()) {
        for (let index = 0; index < data.frames.length; index += 1) {
          if (data.frames[index]! < from) {
            slice.values[index] = Number.NaN;
          }
        }
      }
      return data;
    };
    const joint = { robot: 'Lamp', joint: 2 };
    const full = { signal: joint, detail: 'full' };
    // The whole recording, 29 samples 1035 frames apart from frame 1019: the last two are kept.
    const some = result(await site({ read: keptFrom(28_000n) }).call('signals.history', full));
    expect(some.signals[0].recorded).toEqual({
      samples: 2,
      fromMs: consoleMsOf(28_964n),
      toMs: consoleMsOf(29_999n),
      fromFrame: 28_964,
      toFrame: 29_999,
      beganAfter: { atMs: consoleMsOf(27_929n), frame: 27_929 },
    });
    expect(some.words.split('\n')[1]).toBe(
      `Lamp motor 12: recorded in 2 of 29 samples, from ${consoleMsOf(28_964n)} to ${consoleMsOf(29_999n)} (frames 28964 to 29999), none at or before ${consoleMsOf(27_929n)} (frame 27929): read from frame 27929 on to see where its record begins; 2048 ticks in each of them; a change that came and went between two samples is not seen, so read a shorter stretch to look closer`,
    );
    const one = result(await site({ read: keptFrom(29_500n) }).call('signals.history', full));
    expect(one.words.split('\n')[1]).toBe(
      `Lamp motor 12: recorded in 1 of 29 samples, at ${consoleMsOf(29_999n)} (frame 29999), none at or before ${consoleMsOf(28_964n)} (frame 28964): read from frame 28964 on to see where its record begins; 2048 ticks`,
    );
    // Read from there, the record's beginning is found as a change is: between two samples, the first that holds it.
    const closer = result(await site({ read: keptFrom(29_500n) }).call('signals.history', { ...full, fromFrame: one.signals[0].recorded.beganAfter.frame, toFrame: 29_999 }));
    expect(closer.signals[0].recorded.beganAfter.frame).toBeLessThan(29_500);
    expect(closer.signals[0].recorded.fromFrame - closer.signals[0].recorded.beganAfter.frame).toBe(closer.framesApart);
    const none = result(await site({ read: keptFrom(FRAMES) }).call('signals.history', full));
    expect(none.signals[0].recorded).toBeNull();
    expect(none.words.split('\n')[1]).toBe('Lamp motor 12: none of the 29 samples recorded it');
  });

  it('is refused while the recording\'s shape is unknown, past the recording, and for what it cannot read, in words', async () => {
    // With no shape every moment maps to frame 0, and a read would come back as one frame and say nothing of it.
    expect(refusal(await site({ extent: false }).call('signals.history', { signal: CPU.id })).message).toContain('still being sampled');
    const { call, reads } = site();
    expect(refusal(await call('signals.history', { signal: CPU.id, fromMs: consoleMsOf(0n) - 60_000, toMs: consoleMsOf(0n) - 1000 })).message).toBe(
      `nothing was recorded between those moments: site bench-a's recording runs from ${consoleMsOf(0n)} to ${consoleMsOf(FRAMES - 1n)} on the console's clock, frames 0 to 29999`,
    );
    expect(refusal(await call('signals.history', { signal: CPU.id, fromMs: consoleMsOf(200n), toMs: consoleMsOf(100n) })).message).toBe('"toMs" is a moment at or after "fromMs"');
    expect(refusal(await call('signals.history', { signal: CPU.id, fromMs: 2, toFrame: 1 })).message).toBe('a stretch is said by "ago", or by "fromMs" and "toMs", or by "fromFrame" and "toFrame"; not by two of them');
    expect(refusal(await call('signals.history', { signal: CPU.id, fromFrame: -1 })).message).toBe('"fromFrame" is a frame of the recording, a whole number, as a step of an earlier read gives it');
    expect(refusal(await call('signals.history', { signal: CPU.id, fromFrame: 40_000 })).message).toBe(
      `nothing was recorded in those frames: site bench-a's recording runs from ${consoleMsOf(0n)} to ${consoleMsOf(FRAMES - 1n)} on the console's clock, frames 0 to 29999`,
    );
    expect(refusal(await call('signals.history', { signal: CPU.id, samples: 1000 })).message).toBe('"samples" is how many moments to read, a whole number from 2 to 60');
    expect(refusal(await call('signals.history', { signals: Array.from({ length: 9 }, () => CPU.id) })).message).toBe('one read takes 8 signals at most; ask for the rest in another');
    expect(reads).toEqual([]);
    // A stretch that reaches past the recording is read where it was recorded, and that is said.
    const past = result(await call('signals.history', { signal: CPU.id, fromMs: consoleMsOf(FRAMES - 30n), toMs: consoleMsOf(FRAMES - 1n) + 60_000 }));
    expect(past.problems).toEqual([`the stretch asked for reaches past the recording, and only what was recorded is read: site bench-a's recording runs from ${consoleMsOf(0n)} to ${consoleMsOf(FRAMES - 1n)} on the console's clock, frames 0 to 29999`]);
    expect(reads.at(-1)).toMatchObject({ from: FRAMES - 30n, to: FRAMES - 1n });
  });

  it('answers the same call asked again from the read on its way, rather than reading it twice', async () => {
    // On a real bench a read took longer than an answer is waited for and went on; the agent asked again, and the
    // same read queued behind itself: twice the station's work, and the answer later still.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reads: bigint[] = [];
    const { call } = site({
      read: async (ids, from, to, samples) => {
        reads.push(from);
        await gate;
        return sampled(ids, from, to, samples);
      },
    });
    const asked = { signal: { robot: 'Lamp', joint: 3 }, fromFrame: 17_000, toFrame: 17_500 };
    const first = call('signals.history', asked);
    const again = call('signals.history', asked);
    release();
    const [one, other] = await Promise.all([first, again]);
    expect(reads).toHaveLength(1);
    expect(result(other)).toEqual(result(one));
    // Another call is read on its own.
    result(await call('signals.history', { ...asked, samples: 10 }));
    expect(reads).toHaveLength(2);
  });

  it('reads a call again once its read is a minute old, and where its read failed', async () => {
    // Kept for good, "the whole recording" would be the recording as it was when first asked; a failure kept would be
    // said again however often the station was asked.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      let failing = true;
      let reads = 0;
      const { call } = site({
        read: async (ids, from, to, samples) => {
          reads += 1;
          if (failing) {
            failing = false;
            throw new Error('the station did not answer in 30 s');
          }
          return sampled(ids, from, to, samples);
        },
      });
      const asked = { signal: { robot: 'Lamp', joint: 3 } };
      expect(refusal(await call('signals.history', asked)).message).toContain('could not be read');
      result(await call('signals.history', asked));
      expect(reads).toBe(2);
      result(await call('signals.history', asked));
      expect(reads).toBe(2);
      vi.setSystemTime(Date.now() + KEPT_READ_MS + 1);
      result(await call('signals.history', asked));
      expect(reads).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says why the station could not be read', async () => {
    const { call } = site({ read: async () => Promise.reject(new Error('the station did not answer in 30 s')) });
    expect(refusal(await call('signals.history', { signal: CPU.id })).message).toBe("site bench-a's history could not be read: the station did not answer in 30 s");
  });

  it('brackets a change between the two recorded samples around it, across a gap where nothing was recorded', () => {
    // Taken between neighbouring samples alone, a change across a gap was not seen at all.
    const times = Float64Array.from([0, 1000, 2000, 3000, 4000], (time) => START_MS + time);
    const said = seriesSaid({ times, values: Float32Array.from([1, 1, Number.NaN, 5, 5]) }, [10n, 20n, 30n, 40n, 50n], OFFSET_MS);
    expect(said.samples[2]).toEqual([START_MS + 2000 - OFFSET_MS, null]);
    expect(said.steps).toEqual([{ fromMs: START_MS + 1000 - OFFSET_MS, toMs: START_MS + 3000 - OFFSET_MS, fromFrame: 20, toFrame: 40, from: 1, to: 5 }]);
    expect(said.least).toEqual({ atMs: START_MS - OFFSET_MS, value: 1 });
    expect(said.most).toEqual({ atMs: START_MS + 3000 - OFFSET_MS, value: 5 });
  });

  it('keeps the largest changes, in the order they happened, and the first and last change apart from them', () => {
    // A servo's position jitters by a tick: the first five changes would all be jitter, and the move left out; and the
    // largest five need not hold the first, which is when it began to move.
    const values = [0, 0, 1, 11, 12, 4, 4, 30, 31, 12, 31, 2, 2, 3, 3];
    const said = seriesSaid({ times: Float64Array.from(values, (_, index) => START_MS + index * 1000), values: Float32Array.from(values) }, values.map((_, index) => BigInt(index)), 0);
    expect(said.steps.map((step) => [step.from, step.to])).toEqual([
      [1, 11],
      [4, 30],
      [31, 12],
      [12, 31],
      [31, 2],
    ]);
    expect(said.firstChange).toEqual({ fromMs: START_MS + 1000, toMs: START_MS + 2000, fromFrame: 1, toFrame: 2, from: 0, to: 1 });
    expect(said.lastChange).toMatchObject({ fromFrame: 12, toFrame: 13, from: 2, to: 3 });
  });
});

describe('a site\'s reads of history', () => {
  it('go one at a time: a read asked for while another is on its way waits for it', async () => {
    // An agent's tool calls made at once each started a ranged read, and the station walked them all at once.
    const started: string[] = [];
    const finish: Array<() => void> = [];
    const work = (name: string) => () =>
      new Promise<string>((resolve) => {
        started.push(name);
        finish.push(() => resolve(name));
      });
    const first = oneAtATime('bench-a', work('first'));
    const second = oneAtATime('bench-a', work('second'));
    const elsewhere = oneAtATime('lab', work('elsewhere'));
    await Promise.resolve();
    await Promise.resolve();
    expect(started).toEqual(['first', 'elsewhere']);
    finish[0]!();
    expect(await first).toBe('first');
    await Promise.resolve();
    expect(started).toEqual(['first', 'elsewhere', 'second']);
    finish[1]!();
    finish[2]!();
    expect(await Promise.all([second, elsewhere])).toEqual(['second', 'elsewhere']);
  });

  it('go on after one that failed', async () => {
    await expect(oneAtATime('bench-a', async () => Promise.reject(new Error('gone')))).rejects.toThrow('gone');
    expect(await oneAtATime('bench-a', async () => 'next')).toBe('next');
  });
});

describe('a signal\'s history, narrowed', () => {
  const elbow = `${QUEUE}#buses[${LAMP}].motors[13].position`;

  it('answers the sentence of each signal with its first, last, least, most and its changes, and no samples, where no detail is said', async () => {
    // Catches the summary carrying the samples (23,100 characters a read): what an agent decides from is the sentence and where the change is.
    // A joint's position is given in degrees by the description beside its ticks: the elbow goes from -80° to 40° over 1138 to 2503 ticks.
    const { call } = site({ described: true });
    const asked = { robot: 'Lamp', joint: 'elbow', samples: 12 };
    const said = result(await call('signals.history', asked));
    expect(said.words.split('\n')).toEqual([
      `site bench-a: 11 samples from ${consoleMsOf(2719n)} to ${consoleMsOf(FRAMES - 1n)}, 55s (2728 frames) apart`,
      `Lamp elbow (angles by the description): 2048 ticks (0.0°) at first and 2300 ticks (22.2°) at last, the least 2048 ticks (0.0°) at ${consoleMsOf(2719n)} and the most 2300 ticks (22.2°) at ${consoleMsOf(19_087n)}; ` +
        `it first changed 2048 to 2300 ticks (0.0° to 22.2°), between ${consoleMsOf(16_359n)} and ${consoleMsOf(19_087n)} (frames 16359 and 19087); read a change's frames again to find it closer`,
      "Nothing is wrong with Lamp's elbow on site bench-a.",
    ]);
    const change = { fromMs: consoleMsOf(16_359n), toMs: consoleMsOf(19_087n), fromFrame: 16_359, toFrame: 19_087, from: 2048, to: 2300, fromDeg: 0, toDeg: 22.154 };
    expect(said.signals).toEqual([
      {
        id: elbow,
        label: 'Lamp elbow',
        unit: 'ticks',
        first: { atMs: consoleMsOf(2719n), value: 2048, valueDeg: 0 },
        last: { atMs: consoleMsOf(FRAMES - 1n), value: 2300, valueDeg: 22.154 },
        least: { atMs: consoleMsOf(2719n), value: 2048, valueDeg: 0 },
        most: { atMs: consoleMsOf(19_087n), value: 2300, valueDeg: 22.154 },
        firstChange: change,
        lastChange: change,
      },
    ]);
    expect(said.wrong).toEqual([]);
    // In full, the same under the same names, with the samples, the largest changes and where it was recorded.
    const full = result(await call('signals.history', { ...asked, detail: 'full' }));
    expect(full.signals[0]).toMatchObject(said.signals[0]);
    expect(full.signals[0].samples).toHaveLength(11);
    // Each sample with its angle after its value.
    expect(full.signals[0].samples.at(-1)).toEqual([consoleMsOf(FRAMES - 1n), 2300, 22.154]);
    expect(Object.keys(full.signals[0])).toEqual(expect.arrayContaining(['samples', 'steps', 'recorded', 'servo']));
    expect(full).not.toHaveProperty('wrong');
    expect(full.words).toBe(said.words.split('\n').slice(0, 2).join('\n'));
    for (const field of ['site', 'fromMs', 'toMs', 'clockOffsetMs', 'frames', 'samples', 'stepMs', 'framesApart']) {
      expect(said[field], field).toEqual(full[field]);
    }
  });

  it('gives degrees only for a joint\'s position, and says why a joint has none where its robot is described and its angles are not known', async () => {
    // Catches degrees given beside a current, and a joint's angles left out with no word of why.
    const { call } = site({ described: 'unread' });
    const said = result(await call('signals.history', { signals: [{ robot: 'Lamp', joint: 'elbow' }, { robot: 'Lamp', joint: 'elbow', field: 'current' }, { bus: '5A02', motor: 1 }], samples: 4 }));
    const why = "no angle by the description: the console has not read where the description has it begin and end";
    expect(said.signals[0]).toMatchObject({ label: 'Lamp elbow', noAngle: why, first: { value: 2048 } });
    expect(said.signals[0].first).not.toHaveProperty('valueDeg');
    expect(said.words.split('\n')[1]).toMatch(new RegExp(`^Lamp elbow \\(${why}\\): 2048 ticks at first`));
    // A current is no angle, and a robot the console has no description of has none either: nothing is said of degrees.
    for (const signal of said.signals.slice(1)) {
      expect(signal).not.toHaveProperty('noAngle');
      expect(signal.first).not.toHaveProperty('valueDeg');
    }
    expect(said.words.split('\n')[2]).toMatch(/^Lamp elbow · current: /);
    expect(said.words.split('\n')[3]).toMatch(/^SO-101 follower motor 1: /);
  });

  it('answers only what is wrong where it would read for "problems", and reads nothing of the station for it', async () => {
    // Catches a look at what is wrong costing a read of the recording, which on a slow station is the longest call there is.
    const { call, reads } = site({ described: true });
    expect(result(await call('signals.history', { robot: 'Lamp', joint: 'elbow', detail: 'problems' }))).toEqual({ words: "Nothing is wrong with Lamp's elbow on site bench-a.", site: 'bench-a', wrong: [] });
    expect(result(await call('signals.history', { signal: CPU.id, detail: 'problems' }))).toEqual({ words: 'Nothing is wrong with the station of site bench-a.', site: 'bench-a', wrong: [] });
    expect(reads).toEqual([]);
    // What it would read of is refused where it names nothing, as the read refuses it.
    expect(refusal(await call('signals.history', { robot: 'Lamp', joint: 'knee', detail: 'problems' })).message).toBe('Lamp\'s description has no joint "knee"; its joints are base_yaw, shoulder, elbow, wrist, head_roll');
    expect(refusal(await call('signals.history', { robot: 'Hand', joint: 1, detail: 'problems' })).message).toBe('there is no robot "Hand" on site bench-a; its robots are Lamp, SO-101 follower');
    expect(refusal(await call('signals.history', { signal: CPU.id, detail: 'most' })).message).toContain('"detail" is how much to answer: "problems"');
  });

  it('says a station that is not connected under the history it read, whatever signal it read', async () => {
    // Catches a record that ends where the station was lost read as a signal that went quiet.
    const { call } = site({ connected: false });
    const away = 'the station is not connected (reconnecting): what is told of it is as the console last heard it';
    expect(result(await call('signals.history', { signal: CPU.id, detail: 'problems' }))).toEqual({ words: `What is wrong with the station of site bench-a:\n- ${away}`, site: 'bench-a', wrong: [{ site: 'bench-a', said: away }] });
    const said = result(await call('signals.history', { robot: 'Lamp', joint: 2, samples: 4 }));
    expect(said.words.split('\n').slice(-2)).toEqual(["What is wrong with Lamp's motor 12 on site bench-a:", `- ${away}`]);
    expect(said.wrong).toEqual([{ site: 'bench-a', said: away }]);
  });

  it('reads the last so many seconds until now for "ago", on the console\'s clock', async () => {
    // Catches an agent working out "the last twenty seconds" from a clock it read a call ago, and reading a stretch that ended before the move it made.
    const { call, reads, nowMs } = site({ described: true });
    const said = result(await call('signals.history', { robot: 'Lamp', joint: 'elbow', ago: 120, samples: 7 }));
    // The read begins two minutes before now, to within the few frames a read is laid over; the recording ends a second before now, and the read ends on its newest frame.
    expect(Math.abs(nowMs - said.fromMs - 120_000)).toBeLessThan(5 * FRAME_MS);
    expect(said.toMs).toBe(consoleMsOf(FRAMES - 1n));
    expect(said.samples).toBe(7);
    expect(reads).toHaveLength(1);
    expect(said.words.split('\n')[1]).toMatch(/^Lamp elbow \(angles by the description\): 2300 ticks \(22\.2°\) in every sample/);
  });

  it('reads "ago" anew once its read is in, since now has moved on; and the same call on its way is answered from one read', async () => {
    // Catches "the last 20 s" answered from a read a minute old, which is not the last 20 s; and the same read queued behind itself.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    const { call } = site({
      read: async (ids, from, to, samples) => {
        reads += 1;
        await gate;
        return sampled(ids, from, to, samples);
      },
    });
    const asked = { signal: { robot: 'Lamp', joint: 3 }, ago: 120 };
    const [one, other] = [call('signals.history', asked), call('signals.history', asked)];
    release();
    expect(result(await other)).toEqual(result(await one));
    expect(reads).toBe(1);
    result(await call('signals.history', asked));
    expect(reads).toBe(2);
  });

  it('refuses "ago" that is no stretch, one said beside another stretch, and one the recording does not reach', async () => {
    // Catches two stretches taken with one silently winning, and a stretch after the recording's end read as its last frame.
    const { call, reads } = site();
    expect(refusal(await call('signals.history', { signal: CPU.id, ago: 0 })).message).toBe('"ago" is how long before now the stretch begins, in seconds: more than 0; it is read from then until now');
    expect(refusal(await call('signals.history', { signal: CPU.id, ago: '20' })).message).toContain('"ago" is how long before now the stretch begins');
    expect(refusal(await call('signals.history', { signal: CPU.id, ago: 5, fromMs: 1 })).message).toBe('a stretch is said by "ago", or by "fromMs" and "toMs", or by "fromFrame" and "toFrame"; not by two of them');
    expect(refusal(await call('signals.history', { signal: CPU.id, ago: 5, toFrame: 9 })).message).toContain('not by two of them');
    // The recording ended a second before now: half a second back there is nothing.
    expect(refusal(await call('signals.history', { signal: CPU.id, ago: 0.5 })).message).toBe(
      `nothing was recorded in the last 0.5 s: site bench-a's recording runs from ${consoleMsOf(0n)} to ${consoleMsOf(FRAMES - 1n)} on the console's clock, frames 0 to 29999`,
    );
    expect(reads).toEqual([]);
  });
});
