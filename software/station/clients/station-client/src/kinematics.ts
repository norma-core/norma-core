/**
 * A station's kinematics, asked over its queues.
 *
 * The station solves; nothing here does. A command goes on the station's
 * commands queue with an id, and the station writes exactly one result with
 * that id to `kinematics/results`: joint positions that put a model's tip at
 * a target, or why there are none; or, asked the other way, where joint
 * positions put the tip. The models a station can solve for are in
 * `kinematics/models`, as a log of additions and removals whose replay is the
 * list.
 *
 * A result is an answer and moves nothing. The collision check behind it
 * knows the robot and its table, and only for a model that says it is checked.
 */

import { normFsErrorCode, type ReadEntry } from './normfs.js';
import { commands, drivers, kinematics } from './proto/proto.js';

/** The queues a station's solver uses, under the station's prefix where it has one. */
export interface KinematicsQueues {
  commands: string;
  results: string;
  models: string;
}

export function kinematicsQueues(prefix = ''): KinematicsQueues {
  const under = prefix === '' ? '' : `${prefix}/`;
  return { commands: `${under}commands`, results: `${under}kinematics/results`, models: `${under}kinematics/models` };
}

/** The station as a solve needs it: its commands queue, and what its queues were written. */
export interface KinematicsStation {
  enqueue(queueId: string, packets: readonly Uint8Array[]): Promise<Uint8Array[]>;
  /** Every entry written after `after`, oldest first; with `after` null, the newest alone (`History.entriesAfter`). */
  entriesAfter(queueId: string, after: bigint | null): Promise<ReadEntry[]>;
}

export interface KinematicsJoint {
  name: string;
  kind: 'revolute' | 'prismatic';
  /** Radians for a revolute joint, metres for a prismatic one. */
  lower: number;
  upper: number;
}

export interface KinematicsModel {
  id: string;
  name: string;
  baseLink: string;
  /** The link a target places a point of. */
  tipLink: string;
  /** That point in the tip link's frame, in metres: its origin, or as a lamp's light, a point that matters more. */
  tipPoint: [number, number, number];
  /** What the point is and how the tip link's axes lie, in the station's words. */
  comment: string;
  /** Where the station's web interface serves the model's URDF, its meshes beside it: `/devices/lamp/nc_lamp.urdf`. Empty where it serves none. */
  webPath: string;
  /** Where it serves the shapes it checks: JSON with `shapes`, each a `part`, the `link` it is fixed to and hull `vertices` in that link's frame, in metres. Empty where it checks none. */
  collisionWebPath: string;
  /** Whether the station has collision shapes for it. Without them only "none" may be asked to be avoided. */
  collisionChecked: boolean;
  /** In the order every joint array of a command and a result uses. */
  joints: KinematicsJoint[];
}

export type KinematicsAvoid = 'none' | 'self' | 'self-and-table';

export interface KinematicsAsked {
  model: string;
  /** Where the model's point goes (`tipPoint`), in metres in the model's base link frame. */
  position: readonly [number, number, number];
  /** The tip's orientation as a unit quaternion x, y, z, w; left out, only the position is solved for. */
  quaternion?: readonly [number, number, number, number];
  /** Where the search starts, a value a joint. */
  seed?: readonly number[];
  /** Where the robot stands, a value a joint: the whole motion from here is checked, with all joints moving in proportion. */
  start?: readonly number[];
  /** Left out, the model's own default: everything it has shapes for. */
  avoid?: KinematicsAvoid;
  /** A point to place instead, in metres from the model's point in the tip link's frame. */
  toolOffset?: readonly [number, number, number];
}

/** The other way: where joint positions put a model's point. */
export interface KinematicsPoseAsked {
  model: string;
  /** A value a joint, in the model's order. Each may lie 0.1 past its range, as a servo reads there. */
  joints: readonly number[];
  /** A point to say instead, in metres from the model's point in the tip link's frame. */
  toolOffset?: readonly [number, number, number];
}

export type KinematicsStatus = 'pose' | 'converged' | 'collision' | 'no-convergence' | 'numeric-failure' | 'rejected' | 'busy' | 'unknown';

export interface KinematicsResult {
  status: KinematicsStatus;
  model: string;
  /** Why a command was rejected; empty otherwise. */
  error: string;
  /** A value a joint, in the model's order; empty unless the status is "converged" or "pose". */
  joints: number[];
  /** Where `joints` put the model's point, in metres in the base link frame; null where there are no joints. */
  positionM: [number, number, number] | null;
  /** How they turn the tip link, a unit quaternion x, y, z, w with w not negative; null where there are no joints. */
  quaternionXyzw: [number, number, number, number] | null;
  positionErrorM: number | null;
  angleErrorRad: number | null;
  iterations: number;
  /** Whether the returned joints were checked for collision. */
  collisionChecked: boolean;
  /** Whether the motion from `start` was checked. */
  pathChecked: boolean;
  /** The two parts that blocked the best solution; empty where none did. */
  collision: string[];
  /** Where along the motion it was blocked, 0 at the start to 1 at the solution. */
  collisionAt: number | null;
}

export type KinematicsOutcome =
  | { ok: true; result: KinematicsResult }
  | { ok: false; problem: string; /** Whether the command reached the station's queue. */ sent: boolean };

export interface KinematicsTiming {
  pollMs: number;
  /** How long to wait for the result. The station answers every command it takes, "busy" included. */
  replyMs: number;
}

const TIMING: KinematicsTiming = { pollMs: 50, replyMs: 10_000 };

const AVOID: Record<KinematicsAvoid, kinematics.Avoid> = {
  none: kinematics.Avoid.A_NONE,
  self: kinematics.Avoid.A_SELF,
  'self-and-table': kinematics.Avoid.A_SELF_AND_TABLE,
};

const STATUS: Partial<Record<kinematics.Status, KinematicsStatus>> = {
  [kinematics.Status.S_CONVERGED]: 'converged',
  [kinematics.Status.S_COLLISION]: 'collision',
  [kinematics.Status.S_NO_CONVERGENCE]: 'no-convergence',
  [kinematics.Status.S_NUMERIC_FAILURE]: 'numeric-failure',
  [kinematics.Status.S_REJECTED]: 'rejected',
  [kinematics.Status.S_BUSY]: 'busy',
  [kinematics.Status.S_POSE]: 'pose',
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const sameId = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, at) => byte === b[at]);

function modelOf(model: kinematics.IModel): KinematicsModel {
  return {
    id: model.id ?? '',
    name: model.name ?? '',
    baseLink: model.baseLink ?? '',
    tipLink: model.tipLink ?? '',
    tipPoint: [model.tipPointM?.[0] ?? 0, model.tipPointM?.[1] ?? 0, model.tipPointM?.[2] ?? 0],
    comment: model.comment ?? '',
    webPath: model.webPath ?? '',
    collisionWebPath: model.collisionWebPath ?? '',
    collisionChecked: model.collisionChecked ?? false,
    joints: (model.joints ?? []).map((joint) => ({
      name: joint.name ?? '',
      kind: joint.kind === kinematics.JointKind.JK_PRISMATIC ? 'prismatic' : 'revolute',
      lower: joint.lower ?? 0,
      upper: joint.upper ?? 0,
    })),
  };
}

/** The models a log of additions and removals comes to, in the order they were first added. */
export function kinematicsModels(entries: readonly Pick<ReadEntry, 'data'>[]): KinematicsModel[] {
  const models = new Map<string, KinematicsModel>();
  for (const entry of entries) {
    const event = kinematics.ModelEvent.decode(entry.data);
    const id = event.model?.id ?? '';
    if (event.type === kinematics.ModelEventType.MET_REMOVE) {
      models.delete(id);
    } else if (event.model) {
      models.set(id, modelOf(event.model));
    }
  }
  return [...models.values()];
}

/**
 * The models a station can solve for; none where it has no solver. The log
 * is short, an entry a model and a change: more than `entriesAfter` answers
 * at once would lose its oldest.
 */
export async function readKinematicsModels(station: KinematicsStation, queues: KinematicsQueues = kinematicsQueues()): Promise<KinematicsModel[]> {
  try {
    return kinematicsModels(await station.entriesAfter(queues.models, -1n));
  } catch (error) {
    const code = normFsErrorCode(error);
    if (code === 'queue-not-found' || code === 'entry-not-found') {
      return [];
    }
    throw error;
  }
}

/** One solve for one model, or one pose asked of it, as the station takes it off its commands queue. */
export function kinematicsPack(asked: KinematicsAsked | KinematicsPoseAsked, commandId: Uint8Array): Uint8Array {
  const command: kinematics.ICommand =
    'joints' in asked
      ? { modelId: asked.model, joints: [...asked.joints], ...(asked.toolOffset ? { toolOffsetM: [...asked.toolOffset] } : {}) }
      : {
          modelId: asked.model,
          positionM: [...asked.position],
          ...(asked.quaternion ? { quaternionXyzw: [...asked.quaternion] } : {}),
          ...(asked.seed ? { seed: [...asked.seed] } : {}),
          ...(asked.start ? { start: [...asked.start] } : {}),
          ...(asked.avoid ? { avoid: AVOID[asked.avoid] } : {}),
          ...(asked.toolOffset ? { toolOffsetM: [...asked.toolOffset] } : {}),
        };
  const pack = commands.StationCommandsPack.encode({
    commands: [{ commandId, type: drivers.StationCommandType.STC_KINEMATICS_COMMAND, body: kinematics.Command.encode(command).finish() }],
  }).finish();
  return Uint8Array.from(pack);
}

function resultOf(result: kinematics.Result): KinematicsResult {
  return {
    status: STATUS[result.status] ?? 'unknown',
    model: result.modelId,
    error: result.error,
    joints: [...result.joints],
    positionM: result.positionM.length === 3 ? [result.positionM[0]!, result.positionM[1]!, result.positionM[2]!] : null,
    quaternionXyzw: result.quaternionXyzw.length === 4 ? [result.quaternionXyzw[0]!, result.quaternionXyzw[1]!, result.quaternionXyzw[2]!, result.quaternionXyzw[3]!] : null,
    positionErrorM: result.positionErrorM ?? null,
    angleErrorRad: result.angleErrorRad ?? null,
    iterations: result.iterations,
    collisionChecked: result.collisionChecked,
    pathChecked: result.pathChecked,
    collision: [...result.collision],
    collisionAt: result.collisionAt ?? null,
  };
}

/** The last result before issuing a command, or -1 for an empty queue. */
async function lastResult(station: KinematicsStation, queues: KinematicsQueues, model: string): Promise<bigint> {
  try {
    return (await station.entriesAfter(queues.results, null)).at(-1)?.id ?? -1n;
  } catch (error) {
    const code = normFsErrorCode(error);
    if (code === 'entry-not-found') return -1n;
    // Without a bucket, a cloud-only restart can leave a results cursor
    // whose old entry is unavailable. Before sending the first command,
    // confirm that Station advertises the requested model.
    if (code === 'queue-not-found' && (await readKinematicsModels(station, queues)).some((item) => item.id === model)) {
      return -1n;
    }
    throw error;
  }
}

/**
 * Asks a station to solve, and waits for its result. A result of any status
 * is an answer (`ok`), a collision or a rejection included; it is not `ok`
 * only where the station could not be asked or wrote no result in time.
 */
export function solveKinematics(
  station: KinematicsStation,
  asked: KinematicsAsked,
  options: { queues?: KinematicsQueues; timing?: KinematicsTiming; commandId?: Uint8Array } = {},
): Promise<KinematicsOutcome> {
  return ask(station, asked, options);
}

/**
 * Asks a station where joint positions put a model's point and how they turn
 * its tip link, and waits for its result: of status "pose", or "rejected".
 * Nothing is solved, and no collision is checked.
 */
export function poseKinematics(
  station: KinematicsStation,
  asked: KinematicsPoseAsked,
  options: { queues?: KinematicsQueues; timing?: KinematicsTiming; commandId?: Uint8Array } = {},
): Promise<KinematicsOutcome> {
  return ask(station, asked, options);
}

async function ask(
  station: KinematicsStation,
  asked: KinematicsAsked | KinematicsPoseAsked,
  options: { queues?: KinematicsQueues; timing?: KinematicsTiming; commandId?: Uint8Array },
): Promise<KinematicsOutcome> {
  const queues = options.queues ?? kinematicsQueues();
  const timing = options.timing ?? TIMING;
  const commandId = options.commandId ?? crypto.getRandomValues(new Uint8Array(8));
  // Where the results stand before the command: its result is written after this.
  let after: bigint;
  try {
    after = await lastResult(station, queues, asked.model);
  } catch (error) {
    return {
      ok: false,
      sent: false,
      problem: normFsErrorCode(error) === 'queue-not-found' ? 'the station has no kinematics: it records no kinematics/results' : `the station's kinematics results could not be read: ${said(error)}`,
    };
  }
  try {
    await station.enqueue(queues.commands, [kinematicsPack(asked, commandId)]);
  } catch (error) {
    return { ok: false, sent: false, problem: `the station did not take the command: ${said(error)}` };
  }
  const until = Date.now() + timing.replyMs;
  let unread: string | null = null;
  for (;;) {
    try {
      // oxlint-disable-next-line no-await-in-loop
      const entries = await station.entriesAfter(queues.results, after);
      unread = null;
      for (const entry of entries) {
        after = entry.id;
        const result = kinematics.Result.decode(entry.data);
        if (sameId(result.commandId, commandId)) {
          return { ok: true, result: resultOf(result) };
        }
      }
    } catch (error) {
      unread = said(error);
    }
    if (Date.now() >= until) {
      break;
    }
    // oxlint-disable-next-line no-await-in-loop
    await sleep(timing.pollMs);
  }
  return {
    ok: false,
    sent: true,
    problem:
      unread !== null
        ? `the command was sent, and the station's kinematics results could not be read for its answer: ${unread}`
        : `the command was sent, and the station recorded no result for it in ${(timing.replyMs / 1000).toFixed(0)} s`,
  };
}
