/**
 * What an agent may ask of a station's kinematics: which models it solves
 * for, the joints that put a model's tip at a place, and the place joints
 * put it at.
 *
 * The station solves, in C that is partly proved; nothing here does, and
 * `servos.plan` stays the console's own arithmetic. The two meet in degrees
 * by the description: a solve answers its joints as `toDeg`, which
 * `servos.plan` takes as a pose and checks its own way.
 *
 * A solve is a question. It writes one command to the station's queue, which
 * the station's solver answers and no driver acts on, so it does not stand
 * behind Motion: nothing moves, and nothing on the screen changes. The
 * command and its result are the client's (`solveKinematics`).
 *
 * A place is said in the frame of the model's base link, as the robot's
 * description has it: the solver knows nothing of the bench, or of where a
 * robot stands on it.
 */

import {
  kinematicsQueues,
  poseKinematics,
  readKinematicsModels,
  solveKinematics,
  type KinematicsAsked,
  type KinematicsAvoid,
  type KinematicsModel,
  type KinematicsPoseAsked,
  type KinematicsQueues,
  type KinematicsResult,
  type KinematicsTiming,
} from '@normacore/station-client';
import { besideSaid } from '../../shared/agent-methods.ts';
import type { AgentAnswer, SiteWorld, World } from './methods.ts';
import { angleOf, degreesSaid, jointsOf, robotNamed } from './names.ts';
import { ticksOf } from './plan.ts';
import { noSite } from './servos.ts';

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string): AgentAnswer => ({ ok: false, error: { message } });
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Every field kinematics.solve takes. */
const SOLVE_FIELDS = ['model', 'x', 'y', 'z', 'quaternion', 'robot', 'fromDeg', 'avoid', 'toolX', 'toolY', 'toolZ'] as const;
/** Every field kinematics.pose takes. */
const POSE_FIELDS = ['model', 'robot', 'atDeg', 'toolX', 'toolY', 'toolZ'] as const;
const AVOIDS: readonly KinematicsAvoid[] = ['none', 'self', 'self-and-table'];
/** How far a pose read off a robot may lie past a joint's range and still be where a motion starts: the station takes 0.1 rad. */
const PAST_RAD = 0.1;

const DEG = 180 / Math.PI;
const fmt = (value: number, places = 3): string => (Math.round(value * 10 ** places) / 10 ** places + 0).toFixed(places);
const quoted = (names: readonly string[]): string => names.map((name) => `"${name}"`).join(', ');

/** The station's solver queues: under the prefix its results queue shows in the latest frame, or under none. */
function queuesOf(at: SiteWorld): KinematicsQueues {
  const results = at.station().queues.find((queue) => queue.id === 'kinematics/results' || queue.id.endsWith('/kinematics/results'));
  return kinematicsQueues(results ? results.id.slice(0, Math.max(0, results.id.length - '/kinematics/results'.length)) : '');
}

/** A joint's value as it is said: degrees for one that turns, metres for one that slides. */
const valueSaid = (kind: 'revolute' | 'prismatic', value: number): string => (kind === 'revolute' ? degreesSaid(value * DEG) : `${fmt(value, 4)} m`);

function modelLines(model: KinematicsModel): string[] {
  return [
    `  ${model.id} (${model.name}): ${model.joints.length} joints, its tip the link ${model.tipLink}; ${model.collisionChecked ? 'the station checks it against itself and its table' : 'the station has no shapes for it, and checks no collision'}`,
    `    ${model.joints.map((joint) => `${joint.name} ${valueSaid(joint.kind, joint.lower)} to ${valueSaid(joint.kind, joint.upper)}`).join(', ')}`,
    ...(model.comment === '' ? [] : [`    ${model.comment}`]),
  ];
}

function modelGiven(model: KinematicsModel): Record<string, unknown> {
  return {
    model: model.id,
    name: model.name,
    baseLink: model.baseLink,
    tipLink: model.tipLink,
    tipPoint: { x: model.tipPoint[0], y: model.tipPoint[1], z: model.tipPoint[2] },
    comment: model.comment,
    webPath: model.webPath,
    collisionWebPath: model.collisionWebPath,
    collisionChecked: model.collisionChecked,
    joints: model.joints.map((joint) => ({
      name: joint.name,
      kind: joint.kind,
      ...(joint.kind === 'revolute' ? { lowerDeg: Number(fmt(joint.lower * DEG, 2)), upperDeg: Number(fmt(joint.upper * DEG, 2)) } : { lowerM: joint.lower, upperM: joint.upper }),
    })),
  };
}

const modelsSaid = (models: readonly KinematicsModel[]): string => (models.length === 0 ? 'none' : models.map((model) => model.id).join(', '));

async function modelsOf(at: SiteWorld): Promise<KinematicsModel[] | { problem: string }> {
  try {
    return await readKinematicsModels(at.servos(), queuesOf(at));
  } catch (error) {
    return { problem: `site ${at.id}: the station's kinematics models could not be read: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** The models the site's station solves for. */
async function listModels(world: World, params: unknown, site?: string): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  if (isRecord(params) && Object.keys(params).length > 0) {
    return fail(`kinematics.models takes nothing; not ${quoted(Object.keys(params))}${besideSaid(Object.keys(params))}`);
  }
  const models = await modelsOf(at);
  if ('problem' in models) {
    return fail(models.problem);
  }
  const words =
    models.length === 0
      ? `site ${at.id} (${at.label}): its station solves no inverse kinematics`
      : [`site ${at.id} (${at.label}): its station solves inverse kinematics for ${models.length} model${models.length === 1 ? '' : 's'}`, ...models.flatMap(modelLines)].join('\n');
  return ok({ site: at.id, words, models: models.map(modelGiven) });
}

/** Three numbers a call says by three names, all or none; or what is wrong with them. */
function three(asked: Record<string, unknown>, names: readonly [string, string, string], what: string, needed: boolean): [number, number, number] | null | { problem: string } {
  const said = names.filter((name) => asked[name] !== undefined);
  if (said.length === 0 && !needed) {
    return null;
  }
  if (said.length !== 3 || !names.every((name) => finite(asked[name]))) {
    return { problem: `${what} is ${quoted(names)}, three numbers in metres` };
  }
  return [asked[names[0]] as number, asked[names[1]] as number, asked[names[2]] as number];
}

/** A pose for a model, a value a joint in its order, from angles said by joint name; or why it is none. */
function poseSaid(model: KinematicsModel, said: unknown, field: 'fromDeg' | 'atDeg' = 'fromDeg'): number[] | { problem: string } {
  const form = `"${field}" is a pose of ${model.id}: every joint by its name to its angle in degrees (metres for one that slides): ${quoted(model.joints.map((joint) => joint.name))}`;
  if (!isRecord(said)) {
    return { problem: form };
  }
  const unknown = Object.keys(said).filter((name) => !model.joints.some((joint) => joint.name === name));
  const missing = model.joints.filter((joint) => !finite(said[joint.name])).map((joint) => joint.name);
  if (unknown.length > 0 || missing.length > 0) {
    return { problem: `${form}${unknown.length > 0 ? `; not ${quoted(unknown)}` : ''}${missing.length > 0 ? `; it leaves out ${quoted(missing)}` : ''}` };
  }
  return model.joints.map((joint) => (joint.kind === 'revolute' ? (said[joint.name] as number) / DEG : (said[joint.name] as number)));
}

/** A pose for a model as a robot of the bench stands now, its joints taken by their names; or why it has none. */
function poseOfRobot(at: SiteWorld, model: KinematicsModel, said: unknown): { pose: number[]; robot: string } | { problem: string } {
  const found = robotNamed(said, at.servos().robots(), at.id);
  if ('problem' in found) {
    return found;
  }
  const robot = found.robot;
  const reading = ticksOf(at, robot);
  const joints = jointsOf(robot);
  const pose: number[] = [];
  for (const wanted of model.joints) {
    const joint = joints.find((one) => one.name === wanted.name);
    if (!joint) {
      return {
        problem: `${robot.label} has no joint ${JSON.stringify(wanted.name)} of ${model.id}; its joints are ${joints.map((one) => one.name ?? one.number).join(', ') || 'none'}. Say the pose as "fromDeg", or name the model that is this robot`,
      };
    }
    const position = reading?.get(joint.motor);
    if (position === undefined) {
      return { problem: `${robot.label}'s ${wanted.name} is not read, so where it stands is not known` };
    }
    const angle = angleOf(position, joint);
    if ('problem' in angle) {
      return angle;
    }
    pose.push(angle.degrees / DEG);
  }
  return { pose, robot: robot.label };
}

interface Asked {
  command: KinematicsAsked;
  model: KinematicsModel;
  /** The robot whose pose the solve starts from, by its label; null where none was named. */
  robot: string | null;
  /** How the pose given is used: as where a checked motion starts, or as where the search starts; null where none was given. */
  pose: 'start' | 'seed' | null;
}

/** What a call asks to be solved, judged against the station's models before anything is sent; or what is wrong with it, in words. */
function solveAsked(at: SiteWorld, models: readonly KinematicsModel[], params: unknown): Asked | string {
  if (!isRecord(params)) {
    return 'kinematics.solve takes { "model", "x", "y", "z", "quaternion"?, "robot"? or "fromDeg"?, "avoid"?, "toolX"?, "toolY"?, "toolZ"? }';
  }
  const unknown = Object.keys(params).filter((field) => !(SOLVE_FIELDS as readonly string[]).includes(field));
  if (unknown.length > 0) {
    return `kinematics.solve takes ${quoted(SOLVE_FIELDS)}; not ${quoted(unknown)}${besideSaid(unknown)}`;
  }
  const model = models.find((one) => one.id === params.model);
  if (!model) {
    return `"model" is one of the models the station solves for, as kinematics.models gives them: ${modelsSaid(models)}`;
  }
  const position = three(params, ['x', 'y', 'z'], 'where the tip goes', true);
  if (position === null || 'problem' in position) {
    return position === null ? 'where the tip goes is "x", "y", "z"' : position.problem;
  }
  const tool = three(params, ['toolX', 'toolY', 'toolZ'], "a point in the tip link's frame", false);
  if (tool !== null && 'problem' in tool) {
    return tool.problem;
  }
  let quaternion: [number, number, number, number] | null = null;
  if (params.quaternion !== undefined) {
    const q = params.quaternion;
    const norm = Array.isArray(q) && q.length === 4 && q.every(finite) ? Math.hypot(...(q as number[])) : 0;
    if (norm < 1e-9) {
      return '"quaternion" is where the tip link turns to, as [x, y, z, w]; it is left out to solve for the place alone';
    }
    quaternion = (q as number[]).map((part) => part / norm) as [number, number, number, number];
  }
  if (params.avoid !== undefined && !(AVOIDS as readonly unknown[]).includes(params.avoid)) {
    return `"avoid" is one of ${quoted(AVOIDS)}; left out, everything the station has shapes for`;
  }
  const avoid = params.avoid as KinematicsAvoid | undefined;
  if (!model.collisionChecked && avoid !== undefined && avoid !== 'none') {
    return `the station has no shapes for ${model.id}, so it can avoid nothing for it: leave "avoid" out, or say "none"`;
  }
  if (params.robot !== undefined && params.fromDeg !== undefined) {
    return 'the pose a solve starts from is said once: "robot", as it stands now, or "fromDeg"';
  }
  const from = params.robot !== undefined ? poseOfRobot(at, model, params.robot) : params.fromDeg !== undefined ? poseSaid(model, params.fromDeg) : null;
  if (from !== null && 'problem' in from) {
    return from.problem;
  }
  const pose = from === null ? null : Array.isArray(from) ? from : from.pose;
  // A motion is checked only where there are shapes to check it against; elsewhere the pose is where the search starts.
  const checked = model.collisionChecked && avoid !== 'none';
  if (pose !== null) {
    const past = checked ? PAST_RAD : 0;
    const outside = model.joints.filter((joint, index) => pose[index]! < joint.lower - past || pose[index]! > joint.upper + past);
    if (outside.length > 0 && (checked || params.fromDeg !== undefined)) {
      return `the pose given is outside the range of ${outside.map((joint) => `${joint.name} (${valueSaid(joint.kind, pose[model.joints.indexOf(joint)]!)}, of ${valueSaid(joint.kind, joint.lower)} to ${valueSaid(joint.kind, joint.upper)})`).join(', ')}`;
    }
  }
  // A pose read off a robot may lie a little past a range: a search starts at the nearest place inside it.
  const seed = pose === null || checked ? null : pose.map((value, index) => Math.min(model.joints[index]!.upper, Math.max(model.joints[index]!.lower, value)));
  return {
    model,
    robot: from !== null && !Array.isArray(from) ? from.robot : null,
    pose: pose === null ? null : checked ? 'start' : 'seed',
    command: {
      model: model.id,
      position,
      ...(quaternion ? { quaternion } : {}),
      ...(pose !== null && checked ? { start: pose } : {}),
      ...(seed ? { seed } : {}),
      ...(avoid ? { avoid } : {}),
      ...(tool ? { toolOffset: tool } : {}),
    },
  };
}

interface PoseAsked {
  command: KinematicsPoseAsked;
  model: KinematicsModel;
  /** The robot whose pose is asked about, by its label; null where the pose was said. */
  robot: string | null;
}

/** What a call asks the place of, judged against the station's models before anything is sent; or what is wrong with it, in words. */
function poseAsked(at: SiteWorld, models: readonly KinematicsModel[], params: unknown): PoseAsked | string {
  if (!isRecord(params)) {
    return 'kinematics.pose takes { "model", "robot" or "atDeg", "toolX"?, "toolY"?, "toolZ"? }';
  }
  const unknown = Object.keys(params).filter((field) => !(POSE_FIELDS as readonly string[]).includes(field));
  if (unknown.length > 0) {
    return `kinematics.pose takes ${quoted(POSE_FIELDS)}; not ${quoted(unknown)}${besideSaid(unknown)}`;
  }
  const model = models.find((one) => one.id === params.model);
  if (!model) {
    return `"model" is one of the models the station solves for, as kinematics.models gives them: ${modelsSaid(models)}`;
  }
  const tool = three(params, ['toolX', 'toolY', 'toolZ'], "a point in the tip link's frame", false);
  if (tool !== null && 'problem' in tool) {
    return tool.problem;
  }
  if ((params.robot !== undefined) === (params.atDeg !== undefined)) {
    return 'the pose asked about is said once: "robot", as it stands now, or "atDeg"';
  }
  const from = params.robot !== undefined ? poseOfRobot(at, model, params.robot) : poseSaid(model, params.atDeg, 'atDeg');
  if ('problem' in from) {
    return from.problem;
  }
  const pose = Array.isArray(from) ? from : from.pose;
  // The station takes a joint a little past its range, as a servo reads there, and no further.
  const outside = model.joints.filter((joint, index) => pose[index]! < joint.lower - PAST_RAD || pose[index]! > joint.upper + PAST_RAD);
  if (outside.length > 0) {
    return `the pose given is outside the range of ${outside.map((joint) => `${joint.name} (${valueSaid(joint.kind, pose[model.joints.indexOf(joint)]!)}, of ${valueSaid(joint.kind, joint.lower)} to ${valueSaid(joint.kind, joint.upper)})`).join(', ')}`;
  }
  return { model, robot: Array.isArray(from) ? null : from.robot, command: { model: model.id, joints: pose, ...(tool ? { toolOffset: tool } : {}) } };
}

/** Where joints put a model's point, in words and as data. */
function placeOf(at: SiteWorld, asked: PoseAsked, result: KinematicsResult): AgentAnswer {
  const { model, command } = asked;
  if (result.status === 'rejected') {
    return fail(`the station rejected the command: ${result.error || 'it did not say why'}`);
  }
  if (result.status === 'busy') {
    return fail('the station has too many commands waiting; wait a moment and ask again');
  }
  if (result.status !== 'pose' || result.positionM === null || result.quaternionXyzw === null) {
    return fail(`the station answered no pose (${result.status}); it may be older than this question`);
  }
  const [x, y, z] = result.positionM;
  const whose = `${model.id}'s ${command.toolOffset ? 'tool point' : `point (on ${model.tipLink})`}`;
  const stands = asked.robot ? `as ${asked.robot} stands` : 'at the pose given';
  const words = [
    `${stands}, ${whose} is at x ${fmt(x, 4)}, y ${fmt(y, 4)}, z ${fmt(z, 4)}, in metres in the frame of ${model.baseLink}, the model's base link,`,
    `and ${model.tipLink} is turned [${result.quaternionXyzw.map((part) => fmt(part, 4)).join(', ')}] (x, y, z, w).`,
    `Joints: ${model.joints.map((joint, index) => `${joint.name} ${valueSaid(joint.kind, command.joints[index]!)}`).join(', ')}.`,
    'This is the description worked forward by the station; nothing was solved, checked for collision, or moved.',
  ].join(' ');
  return ok({
    site: at.id,
    model: model.id,
    status: result.status,
    words,
    position: { x, y, z },
    quaternion: result.quaternionXyzw,
    baseLink: model.baseLink,
    tipLink: model.tipLink,
    joints: model.joints.map((joint, index) => ({
      name: joint.name,
      kind: joint.kind,
      value: command.joints[index]!,
      ...(joint.kind === 'revolute' ? { deg: Number(fmt(command.joints[index]! * DEG, 2)) } : {}),
    })),
    ...(asked.robot ? { robot: asked.robot } : {}),
  });
}

/** Asks where joints put a model's point, on a site whose station has a solver. What the call asks is judged before anything is sent. */
async function poseAt(world: World, params: unknown, site?: string, timing?: KinematicsTiming): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const models = await modelsOf(at);
  if ('problem' in models) {
    return fail(models.problem);
  }
  if (models.length === 0) {
    return fail(`site ${at.id}: its station solves no inverse kinematics`);
  }
  const asked = poseAsked(at, models, params);
  if (typeof asked === 'string') {
    return fail(asked);
  }
  const outcome = await poseKinematics(at.servos(), asked.command, { queues: queuesOf(at), ...(timing ? { timing } : {}) });
  if (!outcome.ok) {
    return fail(`${outcome.problem}${outcome.sent ? '' : '; nothing was sent to the station'}`);
  }
  return placeOf(at, asked, outcome.result);
}

/** What a result says was checked, in words. */
function checkedSaid(result: KinematicsResult): string {
  if (result.pathChecked) {
    return 'the station checked the whole motion from the pose given, all joints moving in proportion, against the robot itself and its table';
  }
  return result.collisionChecked ? 'the station checked these joints against the robot itself and its table, and not the way to them' : 'no collision was checked';
}

/** A result in words and as data: an answer whatever it found, but for a command the station rejected or had no room for. */
function answerOf(at: SiteWorld, asked: Asked, result: KinematicsResult): AgentAnswer {
  const { model, command } = asked;
  const place = `x ${fmt(command.position[0])}, y ${fmt(command.position[1])}, z ${fmt(command.position[2])}`;
  const whose = `${model.id}'s ${command.toolOffset ? 'tool point' : `point (on ${model.tipLink})`}`;
  if (result.status === 'rejected') {
    return fail(`the station rejected the command: ${result.error || 'it did not say why'}`);
  }
  if (result.status === 'busy') {
    return fail('the station has too many solves waiting; wait a moment and ask again');
  }
  const base = { site: at.id, model: model.id, status: result.status, collisionChecked: result.collisionChecked, pathChecked: result.pathChecked, iterations: result.iterations };
  if (result.status === 'converged' && result.joints.length === model.joints.length) {
    const turning = model.joints.every((joint) => joint.kind === 'revolute');
    const toDeg = Object.fromEntries(model.joints.map((joint, index) => [joint.name, Number(fmt(result.joints[index]! * DEG, 2))]));
    const near = [
      result.positionErrorM === null ? null : `${fmt(result.positionErrorM * 1000, 2)} mm`,
      result.angleErrorRad === null || !command.quaternion ? null : `${fmt(result.angleErrorRad * DEG, 2)}° of turn`,
    ].filter((part) => part !== null);
    const words = [
      `joints that put ${whose} at ${place}${near.length > 0 ? `, within ${near.join(' and ')}` : ''}: ${model.joints.map((joint, index) => `${joint.name} ${valueSaid(joint.kind, result.joints[index]!)}`).join(', ')}.`,
      `${checkedSaid(result)}. It knows nothing else on the bench, or anything held.`,
      turning ? 'Nothing moved. servos.plan takes these as "toDeg", and checks the way by the console\'s own arithmetic.' : 'Nothing moved.',
    ].join(' ');
    return ok({
      ...base,
      words,
      joints: model.joints.map((joint, index) => ({ name: joint.name, kind: joint.kind, value: result.joints[index]!, ...(joint.kind === 'revolute' ? { deg: toDeg[joint.name] } : {}) })),
      ...(turning ? { toDeg } : {}),
      positionErrorM: result.positionErrorM,
      angleErrorRad: result.angleErrorRad,
      ...(asked.robot ? { robot: asked.robot } : {}),
    });
  }
  if (result.status === 'collision') {
    const parts = result.collision.length === 2 ? `${result.collision[0]} against ${result.collision[1]}` : 'the station did not say what';
    const where = result.collisionAt === null ? '' : `, ${fmt(result.collisionAt * 100, 0)}% of the way from the pose given`;
    return ok({
      ...base,
      words: `there are joints that put ${whose} at ${place}, and none the station found clear: the best would touch ${parts}${where}. Ask for another place, another turn of the tip, or a way there in two moves; the same call answers the same.`,
      collision: result.collision,
      collisionAt: result.collisionAt,
    });
  }
  if (result.status === 'no-convergence') {
    return ok({
      ...base,
      words: `the station found no joints that put ${whose} at ${place}${command.quaternion ? ' turned as asked' : ''}. That does not show the place is out of reach: ${command.quaternion ? 'try the place alone, without "quaternion", or ' : 'try '}a pose nearer it to start from.`,
    });
  }
  return ok({ ...base, words: `the station's solver could not work out ${whose} at ${place} (${result.status}); asking again will not help.` });
}

/** Solves, on a site whose station has a solver. What the call asks is judged before anything is sent. */
async function solve(world: World, params: unknown, site?: string, timing?: KinematicsTiming): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const models = await modelsOf(at);
  if ('problem' in models) {
    return fail(models.problem);
  }
  if (models.length === 0) {
    return fail(`site ${at.id}: its station solves no inverse kinematics`);
  }
  const asked = solveAsked(at, models, params);
  if (typeof asked === 'string') {
    return fail(asked);
  }
  const outcome = await solveKinematics(at.servos(), asked.command, { queues: queuesOf(at), ...(timing ? { timing } : {}) });
  if (!outcome.ok) {
    return fail(`${outcome.problem}${outcome.sent ? '' : '; nothing was sent to the station'}`);
  }
  return answerOf(at, asked, outcome.result);
}

/** The methods that ask a station's kinematics. `timing` is how long a solve waits, unless a test hurries it. */
export async function kinematicsCall(method: string, params: unknown, world: World, site?: string, timing?: KinematicsTiming): Promise<AgentAnswer> {
  switch (method) {
    case 'kinematics.models':
      return listModels(world, params, site);
    case 'kinematics.solve':
      return solve(world, params, site, timing);
    case 'kinematics.pose':
      return poseAt(world, params, site, timing);
    default:
      return fail(`there is no method ${JSON.stringify(method)}`);
  }
}
