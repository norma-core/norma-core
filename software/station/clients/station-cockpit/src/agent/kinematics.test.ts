import { describe, expect, it } from 'vitest';
import { commands, kinematics } from '@normacore/station-client';
import { NO_FACTS, type StationFacts } from '../bench/facts.ts';
import { kinematicsCall } from './kinematics.ts';
import type { ServoWorld, SiteWorld, World } from './methods.ts';
import type { NamedRobot } from './names.ts';

const QUICK = { pollMs: 1, replyMs: 30 };
const RAD = Math.PI / 180;

const joint = (name: string, lowerDeg: number, upperDeg: number): kinematics.IJoint => ({ name, kind: kinematics.JointKind.JK_REVOLUTE, lower: lowerDeg * RAD, upper: upperDeg * RAD });
const added = (model: kinematics.IModel): Uint8Array => kinematics.ModelEvent.encode({ type: kinematics.ModelEventType.MET_ADD, model }).finish();

/** The station's models: a lamp it has no shapes for, and an arm it checks. */
const MODELS = [
  added({ id: 'lamp', name: 'Lamp', baseLink: 'base', tipLink: 'head', collisionChecked: false, joints: [joint('shoulder', 0, 100)] }),
  added({ id: 'arm', name: 'Arm', baseLink: 'base', tipLink: 'hand', collisionChecked: true, joints: [joint('yaw', -90, 90), joint('lift', -45, 45)] }),
];

/** The Lamp of the bench: one joint, the shoulder, from 0° to 100° over its servo's 1000 to 3000, read at 2000, which is 50°. */
const LAMP: NamedRobot = {
  key: 'bus:SER|/dev/ttyACM0',
  label: 'Lamp',
  jointMotors: [1],
  device: { motors: [[{ name: 'shoulder' }]], links: ['base', 'head'] },
  bus: { motors: [{ id: 1, range: { min: 1000, max: 3000, calibrated: true } }] },
  joints: [{ name: 'shoulder', type: 'revolute', parent: 'base', child: 'head', origin: { xyz: [0, 0, 0], rpy: [0, 0, 0] }, axis: [0, -1, 0], lower: 0, upper: 100 * RAD }],
};

const FACTS: StationFacts = {
  ...NO_FACTS,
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
};

/** A site's station whose solver answers each command with `answer`; with none, a station that has no solver. */
function stationOf(answer?: (command: kinematics.Command) => kinematics.IResult, prefix = ''): ServoWorld & { sent: kinematics.Command[]; wrote: string[] } {
  const under = prefix === '' ? '' : `${prefix}/`;
  const queues = new Map<string, Uint8Array[]>(answer ? [[`${under}kinematics/models`, [...MODELS]], [`${under}kinematics/results`, []]] : []);
  const sent: kinematics.Command[] = [];
  const wrote: string[] = [];
  return {
    sent,
    wrote,
    allowed: () => false,
    station: () => 'connected',
    frameAgeMs: () => 120,
    fresh: () => true,
    facts: () => FACTS,
    robots: () => [LAMP],
    enqueue: async (queue, packets) => {
      wrote.push(queue);
      const command = commands.StationCommandsPack.decode(packets[0]!).commands[0]!;
      const asked = kinematics.Command.decode(command.body!);
      sent.push(asked);
      queues.get(`${under}kinematics/results`)!.push(kinematics.Result.encode({ commandId: command.commandId, modelId: asked.modelId, ...answer!(asked) }).finish());
      return [];
    },
    entriesAfter: async (queue, after) => {
      const all = (queues.get(queue) ?? []).map((data, index) => ({ id: BigInt(index), data }));
      return after === null ? all.slice(-1) : all.filter((one) => one.id > after);
    },
    tail: async () => [],
    entry: async () => Promise.reject(new Error('not in this test')),
    note: () => undefined,
  };
}

function worldOf(servos: ServoWorld, queues: string[] = []): World {
  // Only what a kinematics call reads of a site and of the console.
  const site = {
    id: 'bench-a',
    label: 'bench-a.lan',
    station: () => ({ queues: queues.map((id) => ({ id, type: 'QDT_KINEMATICS_RESULTS', state: 'read' })) }),
    servos: () => servos,
  } as unknown as SiteWorld;
  return { sites: () => [site], site: (id?: string) => (id === undefined || id === site.id ? site : null) } as unknown as World;
}

const result = (answer: Awaited<ReturnType<typeof kinematicsCall>>): Record<string, any> => {
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  return (answer as { result: Record<string, any> }).result;
};
const refusal = (answer: Awaited<ReturnType<typeof kinematicsCall>>): string => {
  expect(answer.ok, JSON.stringify(answer)).toBe(false);
  return (answer as { error: { message: string } }).error.message;
};

const converged = (joints: number[]) => (): kinematics.IResult => ({ status: kinematics.Status.S_CONVERGED, joints, positionErrorM: 0.0004 });

describe('kinematics.models', () => {
  it('lists the station\'s models with their joints in degrees, and none for a station without the solver', async () => {
    const said = result(await kinematicsCall('kinematics.models', null, worldOf(stationOf(converged([])))));
    expect(said.models.map((model: { model: string }) => model.model)).toEqual(['lamp', 'arm']);
    expect(said.models[1].joints[0]).toEqual({ name: 'yaw', kind: 'revolute', lowerDeg: -90, upperDeg: 90 });
    expect(said.words).toContain('lamp (Lamp): 1 joints, its tip the link head; the station has no shapes for it');
    expect(result(await kinematicsCall('kinematics.models', null, worldOf(stationOf()))).words).toBe('site bench-a (bench-a.lan): its station solves no inverse kinematics');
  });
});

describe('kinematics.pose', () => {
  const posed = (): kinematics.IResult => ({ status: kinematics.Status.S_POSE, positionM: [0.12345, -0.2, 0.3], quaternionXyzw: [0, 0, 0.6, 0.8] });

  it('asks where a robot stands by its joints as read, and says the place and the turn in the base link frame', async () => {
    const station = stationOf(posed);
    const said = result(await kinematicsCall('kinematics.pose', { model: 'lamp', robot: 'Lamp' }, worldOf(station), undefined, QUICK));
    expect(station.sent[0]).toMatchObject({ modelId: 'lamp', positionM: [], quaternionXyzw: [], seed: [], start: [], toolOffsetM: [] });
    expect(station.sent[0]!.joints[0]).toBeCloseTo(50 * RAD, 9);
    expect(station.wrote).toEqual(['commands']);
    expect(said).toMatchObject({ site: 'bench-a', model: 'lamp', status: 'pose', robot: 'Lamp', position: { x: 0.12345, y: -0.2, z: 0.3 }, quaternion: [0, 0, 0.6, 0.8], baseLink: 'base', tipLink: 'head' });
    expect(said.joints).toMatchObject([{ name: 'shoulder', kind: 'revolute', deg: 50 }]);
    expect(said.words).toBe(
      "as Lamp stands, lamp's point (on head) is at x 0.1235, y -0.2000, z 0.3000, in metres in the frame of base, the model's base link, and head is turned [0.0000, 0.0000, 0.6000, 0.8000] (x, y, z, w). Joints: shoulder 50.0°. This is the description worked forward by the station; nothing was solved, checked for collision, or moved.",
    );
  });

  it('takes a pose said by joint names, a tool point, and a joint a little past its range', async () => {
    const station = stationOf(posed);
    const said = result(await kinematicsCall('kinematics.pose', { model: 'arm', atDeg: { yaw: 93, lift: 0 }, toolX: 0, toolY: 0.1, toolZ: 0 }, worldOf(station), undefined, QUICK));
    expect(station.sent[0]!.joints[0]).toBeCloseTo(93 * RAD, 9);
    expect(station.sent[0]).toMatchObject({ modelId: 'arm', toolOffsetM: [0, 0.1, 0] });
    expect(said.words).toContain("at the pose given, arm's tool point is at");
    expect(said.robot).toBeUndefined();
  });

  it('refuses before anything is sent what it can judge itself, and says what the station refused', async () => {
    const station = stationOf(posed);
    const world = worldOf(station);
    const ask = async (params: unknown): Promise<string> => refusal(await kinematicsCall('kinematics.pose', params, world, undefined, QUICK));
    expect(await ask(null)).toBe('kinematics.pose takes { "model", "robot" or "atDeg", "toolX"?, "toolY"?, "toolZ"? }');
    expect(await ask({ model: 'crane', robot: 'Lamp' })).toBe('"model" is one of the models the station solves for, as kinematics.models gives them: lamp, arm');
    expect(await ask({ model: 'lamp' })).toBe('the pose asked about is said once: "robot", as it stands now, or "atDeg"');
    expect(await ask({ model: 'lamp', robot: 'Lamp', atDeg: { shoulder: 10 } })).toBe('the pose asked about is said once: "robot", as it stands now, or "atDeg"');
    expect(await ask({ model: 'arm', atDeg: { yaw: 0 } })).toBe('"atDeg" is a pose of arm: every joint by its name to its angle in degrees (metres for one that slides): "yaw", "lift"; it leaves out "lift"');
    expect(await ask({ model: 'arm', atDeg: { yaw: 120, lift: 0 } })).toBe('the pose given is outside the range of yaw (120.0°, of -90.0° to 90.0°)');
    expect(await ask({ model: 'arm', robot: 'Lamp' })).toContain('Lamp has no joint "yaw" of arm');
    expect(await ask({ model: 'lamp', robot: 'Lamp', x: 1 })).toContain('not "x"');
    expect(station.sent).toEqual([]);

    const rejected = stationOf(() => ({ status: kinematics.Status.S_REJECTED, error: 'joints must have 1 values' }));
    expect(refusal(await kinematicsCall('kinematics.pose', { model: 'lamp', robot: 'Lamp' }, worldOf(rejected), undefined, QUICK))).toBe('the station rejected the command: joints must have 1 values');
    // A station from before the question answers it as a solve it cannot make.
    const older = stationOf(() => ({ status: kinematics.Status.S_CONVERGED, joints: [0.1] }));
    expect(refusal(await kinematicsCall('kinematics.pose', { model: 'lamp', robot: 'Lamp' }, worldOf(older), undefined, QUICK))).toBe('the station answered no pose (converged); it may be older than this question');
  });
});

describe('kinematics.solve', () => {
  it('answers the joints by name in degrees, as servos.plan takes a pose, with Motion off', async () => {
    const station = stationOf(converged([30 * RAD, -10 * RAD]));
    const said = result(await kinematicsCall('kinematics.solve', { model: 'arm', x: 0.1, y: 0.2, z: 0.05 }, worldOf(station), undefined, QUICK));
    expect(said).toMatchObject({ status: 'converged', toDeg: { yaw: 30, lift: -10 }, positionErrorM: 0.0004 });
    expect(said.words).toContain('yaw 30.0°, lift -10.0°');
    expect(station.sent[0]).toMatchObject({ modelId: 'arm', positionM: [0.1, 0.2, 0.05], quaternionXyzw: [], seed: [], start: [], avoid: kinematics.Avoid.A_DEFAULT });
    expect(station.wrote).toEqual(['commands']);
  });

  it('sends a pose as where a checked motion starts for a model with shapes, and as where the search starts for one without', async () => {
    const arm = stationOf(() => ({ status: kinematics.Status.S_CONVERGED, joints: [0, 0], collisionChecked: true, pathChecked: true }));
    const checked = result(await kinematicsCall('kinematics.solve', { model: 'arm', x: 0, y: 0, z: 0, fromDeg: { yaw: 45, lift: 0 } }, worldOf(arm), undefined, QUICK));
    expect(arm.sent[0]!.start).toEqual([45 * RAD, 0]);
    expect(arm.sent[0]!.seed).toEqual([]);
    expect(checked.words).toContain('checked the whole motion from the pose given');

    // The Lamp stands at 50° by the description; the station has no shapes for its model.
    const lamp = stationOf(converged([0.5]));
    result(await kinematicsCall('kinematics.solve', { model: 'lamp', x: 0, y: 0, z: 0.3, robot: 'Lamp' }, worldOf(lamp), undefined, QUICK));
    expect(lamp.sent[0]!.start).toEqual([]);
    expect(lamp.sent[0]!.seed[0]).toBeCloseTo(50 * RAD, 9);
  });

  it('writes to the commands queue beside the results queue the station shows', async () => {
    const station = stationOf(converged([0, 0]), '/7f3a');
    result(await kinematicsCall('kinematics.solve', { model: 'arm', x: 0, y: 0, z: 0 }, worldOf(station, ['/7f3a/kinematics/results']), undefined, QUICK));
    expect(station.wrote).toEqual(['/7f3a/commands']);
  });

  it('answers a collision and a place not found as answers, and a rejection as a refusal', async () => {
    const blocked = stationOf(() => ({ status: kinematics.Status.S_COLLISION, collision: ['jaw', 'table'], collisionAt: 0.4, collisionChecked: true }));
    const said = result(await kinematicsCall('kinematics.solve', { model: 'arm', x: 0, y: 0, z: 0 }, worldOf(blocked), undefined, QUICK));
    expect(said).toMatchObject({ status: 'collision', collision: ['jaw', 'table'], collisionAt: 0.4 });
    expect(said.toDeg).toBeUndefined();
    const none = stationOf(() => ({ status: kinematics.Status.S_NO_CONVERGENCE }));
    expect(result(await kinematicsCall('kinematics.solve', { model: 'arm', x: 9, y: 0, z: 0 }, worldOf(none), undefined, QUICK)).status).toBe('no-convergence');
    const rejected = stationOf(() => ({ status: kinematics.Status.S_REJECTED, error: 'position_m is out of range' }));
    expect(refusal(await kinematicsCall('kinematics.solve', { model: 'arm', x: 0, y: 0, z: 0 }, worldOf(rejected), undefined, QUICK))).toBe('the station rejected the command: position_m is out of range');
  });

  it('refuses what it can judge before anything is sent', async () => {
    const station = stationOf(converged([0, 0]));
    const world = worldOf(station);
    const ask = async (params: unknown): Promise<string> => refusal(await kinematicsCall('kinematics.solve', params, world, undefined, QUICK));
    expect(await ask({ model: 'crane', x: 0, y: 0, z: 0 })).toBe('"model" is one of the models the station solves for, as kinematics.models gives them: lamp, arm');
    expect(await ask({ model: 'arm', x: 0, y: 0 })).toBe('where the tip goes is "x", "y", "z", three numbers in metres');
    expect(await ask({ model: 'lamp', x: 0, y: 0, z: 0, avoid: 'self' })).toContain('the station has no shapes for lamp');
    expect(await ask({ model: 'arm', x: 0, y: 0, z: 0, fromDeg: { yaw: 10 } })).toContain('it leaves out "lift"');
    expect(await ask({ model: 'arm', x: 0, y: 0, z: 0, fromDeg: { yaw: 120, lift: 0 } })).toContain('outside the range of yaw (120.0°, of -90.0° to 90.0°)');
    expect(await ask({ model: 'arm', x: 0, y: 0, z: 0, robot: 'Lamp' })).toContain('Lamp has no joint "yaw" of arm');
    expect(await ask({ model: 'arm', x: 0, y: 0, z: 0, site: 'bench-a' })).toContain('the site travels beside the parameters');
    expect(station.sent).toEqual([]);
    expect(refusal(await kinematicsCall('kinematics.solve', { model: 'arm', x: 0, y: 0, z: 0 }, worldOf(stationOf()), undefined, QUICK))).toBe('site bench-a: its station solves no inverse kinematics');
  });
});
