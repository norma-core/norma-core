import { describe, expect, it } from 'vitest';
import { MockStation } from '../test/mock-station.js';
import { History } from './history.js';
import { kinematicsModels, kinematicsQueues, poseKinematics, readKinematicsModels, solveKinematics, type KinematicsStation } from './kinematics.js';
import { NormFsClient } from './normfs.js';
import { commands, kinematics } from './proto/proto.js';

const QUEUES = kinematicsQueues();
const FAST = { pollMs: 1, replyMs: 200 };

/** A station in process whose solver answers each command with `answer`, after `others` results for other commands. */
async function stationWith(station: MockStation, answer?: (command: kinematics.Command) => kinematics.IResult, others = 0): Promise<KinematicsStation> {
  const client = new NormFsClient((bytes) => {
    const before = station.lastId(QUEUES.commands) ?? -1n;
    for (const response of station.handle(bytes)) {
      queueMicrotask(() => client.handle(response));
    }
    const written = station.lastId(QUEUES.commands) ?? -1n;
    if (answer && written > before) {
      const command = commands.StationCommandsPack.decode(station.entry(QUEUES.commands, written)!).commands[0]!;
      for (let n = 0; n < others; n += 1) {
        station.append(QUEUES.results, kinematics.Result.encode({ commandId: Uint8Array.of(n), status: kinematics.Status.S_BUSY }).finish());
      }
      station.append(QUEUES.results, kinematics.Result.encode({ commandId: command.commandId, ...answer(kinematics.Command.decode(command.body!)) }).finish());
    }
    return true;
  });
  await client.open();
  const history = new History(client);
  return { enqueue: (queueId, packets) => client.enqueue(queueId, packets), entriesAfter: (queueId, after) => history.entriesAfter(queueId, after) };
}

const event = (type: kinematics.ModelEventType, id: string, joints: string[] = []): { data: Uint8Array } => ({
  data: kinematics.ModelEvent.encode({ type, model: { id, tipLink: 'tip', joints: joints.map((name) => ({ name, kind: kinematics.JointKind.JK_REVOLUTE, lower: -1, upper: 1 })) } }).finish(),
});

describe('kinematics', () => {
  it('replays the models log: a removed model is gone, and one added again is as it was last added', () => {
    const { MET_ADD, MET_REMOVE } = kinematics.ModelEventType;
    const models = kinematicsModels([event(MET_ADD, 'a', ['one']), event(MET_ADD, 'b'), event(MET_REMOVE, 'b'), event(MET_REMOVE, 'a'), event(MET_ADD, 'a', ['one', 'two'])]);
    expect(models.map((model) => [model.id, model.joints.map((joint) => joint.name)])).toEqual([['a', ['one', 'two']]]);
  });

  it('reads the whole models log from its first entry, and none from a station without a solver', async () => {
    const station = new MockStation();
    expect(await readKinematicsModels(await stationWith(station))).toEqual([]);
    for (const id of ['a', 'b', 'c']) {
      station.append(QUEUES.models, event(kinematics.ModelEventType.MET_ADD, id).data);
    }
    expect((await readKinematicsModels(await stationWith(station))).map((model) => model.id)).toEqual(['a', 'b', 'c']);
  });

  it('replays a republished catalogue and reads the first result after a memory-only restart', async () => {
    const station = new MockStation();
    const { MET_ADD, MET_REMOVE } = kinematics.ModelEventType;
    for (const queue of [QUEUES.models, QUEUES.results]) {
      for (let i = 0; i < 300; i++) station.append(queue, new Uint8Array());
      station.trimStart(queue, 300);
    }
    const solver = await stationWith(station, () => ({ status: kinematics.Status.S_CONVERGED, modelId: 'arm' }));
    for (const model of [event(MET_ADD, 'arm'), event(MET_ADD, 'removed'), event(MET_REMOVE, 'removed'), event(MET_ADD, 'lamp')]) {
      station.append(QUEUES.models, model.data);
    }
    expect((await readKinematicsModels(solver)).map((model) => model.id)).toEqual(['arm', 'lamp']);
    await expect(solver.entriesAfter(QUEUES.models, 100n)).rejects.toMatchObject({ code: 'entry-not-found' });
    expect(await solveKinematics(solver, { model: 'arm', position: [0, 0, 0] }, { timing: FAST })).toMatchObject({ ok: true, result: { model: 'arm', status: 'converged' } });
  });

  it('takes the result with its own command id, on a results queue that was empty and among other results', async () => {
    const station = new MockStation();
    station.ensureQueue(QUEUES.results);
    let asked: kinematics.Command | null = null;
    const solver = await stationWith(
      station,
      (command) => {
        asked = command;
        return { status: kinematics.Status.S_CONVERGED, modelId: command.modelId, joints: [0.1, 0.2], positionErrorM: 0.001, pathChecked: true };
      },
      3,
    );
    const outcome = await solveKinematics(solver, { model: 'arm', position: [0.1, 0.2, 0.3], start: [0, 0], avoid: 'self', toolOffset: [0, 0.1, 0] }, { timing: FAST });
    expect(outcome).toMatchObject({ ok: true, result: { status: 'converged', joints: [0.1, 0.2], positionM: null, quaternionXyzw: null, positionErrorM: 0.001, angleErrorRad: null, pathChecked: true, collisionAt: null } });
    expect(asked).toMatchObject({ modelId: 'arm', positionM: [0.1, 0.2, 0.3], quaternionXyzw: [], start: [0, 0], avoid: kinematics.Avoid.A_SELF, toolOffsetM: [0, 0.1, 0], joints: [] });
  });

  it('asks for the pose at joints with nothing a solve takes, and reads the pose the station answers', async () => {
    const station = new MockStation();
    station.ensureQueue(QUEUES.results);
    let asked: kinematics.Command | null = null;
    const solver = await stationWith(station, (command) => {
      asked = command;
      return { status: kinematics.Status.S_POSE, modelId: command.modelId, joints: command.joints, positionM: [0.1, 0.2, 0.3], quaternionXyzw: [0, 0, 0, 1] };
    });
    const outcome = await poseKinematics(solver, { model: 'arm', joints: [0.1, 0.2], toolOffset: [0, 0.1, 0] }, { timing: FAST });
    expect(outcome).toMatchObject({ ok: true, result: { status: 'pose', joints: [0.1, 0.2], positionM: [0.1, 0.2, 0.3], quaternionXyzw: [0, 0, 0, 1], positionErrorM: null, collisionChecked: false } });
    expect(asked).toMatchObject({ modelId: 'arm', joints: [0.1, 0.2], positionM: [], quaternionXyzw: [], seed: [], start: [], avoid: kinematics.Avoid.A_DEFAULT, toolOffsetM: [0, 0.1, 0] });
  });

  it('asks for an advertised model when no result is readable after a cloud-only restart', async () => {
    const station = new MockStation();
    station.append(QUEUES.models, event(kinematics.ModelEventType.MET_ADD, 'arm').data);
    const solver = await stationWith(station, () => ({ status: kinematics.Status.S_CONVERGED, modelId: 'arm' }));
    expect(await solveKinematics(solver, { model: 'unknown', position: [0, 0, 0] }, { timing: FAST })).toMatchObject({ ok: false, sent: false });
    expect(station.count(QUEUES.commands)).toBe(0);
    expect(await solveKinematics(solver, { model: 'arm', position: [0, 0, 0] }, { timing: FAST })).toMatchObject({ ok: true, result: { model: 'arm' } });
  });

  it('sends nothing to a station without a solver', async () => {
    const station = new MockStation();
    const outcome = await solveKinematics(await stationWith(station), { model: 'arm', position: [0, 0, 0] }, { timing: FAST });
    expect(outcome).toMatchObject({ ok: false, sent: false });
    expect(station.count(QUEUES.commands)).toBe(0);
  });

  it('gives up where the station records no result', async () => {
    const station = new MockStation();
    station.ensureQueue(QUEUES.results);
    const outcome = await solveKinematics(await stationWith(station), { model: 'arm', position: [0, 0, 0] }, { timing: { pollMs: 1, replyMs: 20 } });
    expect(outcome).toMatchObject({ ok: false, sent: true });
  });
});
