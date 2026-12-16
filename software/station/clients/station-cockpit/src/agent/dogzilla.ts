/**
 * What an agent may ask of a site's DOGZILLA robots: list their live state,
 * run a built-in action, or send a neutral stop command.
 *
 * A DOGZILLA is a robot on the bench whose servos are not ST3215 servos on a
 * bus. Reading it (`dogzilla.list`) works at any time; `dogzilla.action` and
 * `dogzilla.stop` command the station and stand behind the site's Motion
 * switch, are made at once (never held for later via `atMs`), and confirm
 * against the driver's `rx`/`tx` queues before following servo motion on
 * `inference`.
 */

import {
  DOGZILLA_ACTIONS,
  dogzillaActionCode,
  dogzillaJointReadings,
  runDogzillaAction,
  stopDogzilla,
  type DogzillaTiming,
} from '../bench/dogzilla.ts';
import { dogzillaKey, isDogzillaKey } from '../bench/document.ts';
import type { DogzillaFacts } from '../bench/facts.ts';
import { DOGZILLA_LABELS } from '../bench/models.ts';
import { dogzillaPose } from '../robot/dogzilla.ts';
import { GRIPPER_SERVO_INDEX } from '../robot/devices.mjs';
import { besideSaid } from '../../shared/agent-methods.ts';
import type { AgentAnswer, SiteWorld, World } from './methods.ts';
import { nameFor, robotNamed, type NamedRobot } from './names.ts';
import { narrowed, wrongSaid } from './problems.ts';
import { readingsSaid, scopeAsked, wrongOn } from './reads.ts';
import { noSite, notAllowed } from './servos.ts';

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string): AgentAnswer => ({ ok: false, error: { message } });

/** Actions currently in flight, keyed by `${site}\n${port}`, plus active command count per site for the tray's red pulsing M. */
const busyActions = new Set<string>();
const runningBySite = new Map<string, number>();
const runningListeners = new Set<() => void>();

function markRunning(site: string, active: boolean): void {
  if (active) {
    runningBySite.set(site, (runningBySite.get(site) ?? 0) + 1);
  } else {
    const left = (runningBySite.get(site) ?? 1) - 1;
    if (left <= 0) {
      runningBySite.delete(site);
    } else {
      runningBySite.set(site, left);
    }
  }
  for (const listener of runningListeners) {
    listener();
  }
}

/** The sites with a DOGZILLA command awaiting its answer or rest now, by their ids. */
export function dogzillaRunning(): ReadonlySet<string> {
  return new Set(runningBySite.keys());
}

/** Told whenever a DOGZILLA command begins or ends on any site; returns what stops it. */
export function onDogzillaRunning(listener: () => void): () => void {
  runningListeners.add(listener);
  return () => {
    runningListeners.delete(listener);
  };
}

const DOGZILLA_FORM = '"dogzilla" is a DOGZILLA\'s label on the screen ("DOGZILLA Lite") or its key ("dogzilla:…")';
const ACTION_FIELDS = ['dogzilla', 'action'] as const;
const STOP_FIELDS = ['dogzilla'] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

interface ResolvedDogzilla {
  facts: DogzillaFacts;
  robot: NamedRobot;
}

/** Every DOGZILLA on one site, paired with its resolved bench robot (or a synthetic entry if not yet resolved). */
function dogzillasOf(at: SiteWorld): ResolvedDogzilla[] {
  const servos = at.servos();
  const robots = servos.robots();
  return servos.facts().dogzillas.map((facts) => {
    const key = dogzillaKey(facts);
    const robot = robots.find((one) => one.key === key) ?? {
      key,
      label: DOGZILLA_LABELS[facts.model],
      jointMotors: [],
      device: null,
      bus: null,
      joints: null,
    };
    return { facts, robot };
  });
}

/** Resolves a DOGZILLA by label, key, or port; may be omitted where the site has one. */
function resolveDogzilla(at: SiteWorld, asked: unknown): { found: ResolvedDogzilla } | { problem: string } {
  const list = dogzillasOf(at);
  if (asked === undefined) {
    if (list.length === 1) {
      return { found: list[0]! };
    }
    return {
      problem:
        list.length === 0
          ? `site ${at.id} has no DOGZILLA`
          : `site ${at.id} has ${list.length} DOGZILLAs: name one as "dogzilla" (${list.map((one) => `${one.robot.label} [${one.robot.key}]`).join(', ')})`,
    };
  }
  if (typeof asked !== 'string' || asked.trim() === '') {
    return { problem: DOGZILLA_FORM };
  }
  const named = robotNamed(asked, list.map((one) => one.robot), at.id);
  if ('problem' in named) {
    return { problem: named.problem };
  }
  const found = list.find((one) => one.robot.key === named.robot.key)!;
  return { found };
}

const dogzillaCount = (count: number): string => (count === 0 ? 'no DOGZILLA' : `${count} DOGZILLA${count === 1 ? '' : 's'}`);

/** Compact lines for one DOGZILLA in `dogzilla.list`. */
function dogzillaLines(entry: ResolvedDogzilla, allRobots: readonly NamedRobot[]): string[] {
  const { facts, robot } = entry;
  const display = nameFor(robot.key, allRobots);
  const age = facts.ageMs === null ? 'age unknown' : `${Math.round(facts.ageMs)} ms old`;
  const battery = facts.battery === null ? 'battery unknown' : `battery ${facts.battery}%`;
  const attitude =
    facts.roll !== null && facts.pitch !== null && facts.yaw !== null
      ? `roll ${facts.roll.toFixed(1)}°, pitch ${facts.pitch.toFixed(1)}°, yaw ${facts.yaw.toFixed(1)}°`
      : 'attitude unknown';
  const lines: string[] = [
    `  ${display} (${robot.key}): ${DOGZILLA_LABELS[facts.model]}, port ${facts.port}, serial ${facts.serial || 'none'}${facts.firmware ? `, firmware ${facts.firmware}` : ''}; ${facts.connected ? 'connected' : 'disconnected'}, reading ${age}; ${battery}; ${attitude}`,
  ];
  if (!robot.device) {
    lines.push(`    not drawn: the console has no description of ${DOGZILLA_LABELS[facts.model]}`);
  }
  if (facts.angles.length >= 15) {
    const leg = (name: string, base: number) =>
      `${name} ${facts.angles[base + 2]!.toFixed(1)}°/${facts.angles[base + 1]!.toFixed(1)}°/${facts.angles[base]!.toFixed(1)}°`;
    lines.push(`    legs (hip/thigh/shank): ${leg('FL', 0)}, ${leg('FR', 3)}, ${leg('RR', 6)}, ${leg('RL', 9)}`);
    const gripper = facts.positions[GRIPPER_SERVO_INDEX];
    lines.push(
      `    arm: main arm ${facts.angles[14]!.toFixed(1)}°, forearm ${facts.angles[13]!.toFixed(1)}°, gripper ${gripper === undefined ? 'unknown' : `${gripper}/255`}`,
    );
  } else {
    lines.push('    servos: no reading yet');
  }
  return lines;
}

/** Structured representation for `dogzilla.list` in `full`. */
function dogzillaGiven(entry: ResolvedDogzilla, allRobots: readonly NamedRobot[]): Record<string, unknown> {
  const { facts, robot } = entry;
  const pose = robot.joints && facts.angles.length > 0 ? dogzillaPose(facts.angles, robot.joints) : null;
  return {
    label: robot.label,
    name: nameFor(robot.key, allRobots),
    key: robot.key,
    queue: facts.id,
    port: facts.port,
    serial: facts.serial,
    model: facts.model,
    firmware: facts.firmware,
    connected: facts.connected,
    drawn: robot.device !== null,
    ...(robot.device === null ? { notDrawnReason: `the console has no description of ${DOGZILLA_LABELS[facts.model]}` } : {}),
    ageMs: facts.ageMs,
    battery: facts.battery,
    orientation: { roll: facts.roll, pitch: facts.pitch, yaw: facts.yaw },
    gripperPosition: facts.positions[GRIPPER_SERVO_INDEX] ?? null,
    joints: dogzillaJointReadings(facts, true),
    ...(pose && pose.outOfLimits.length > 0
      ? {
          outOfLimits: pose.outOfLimits.map((out) => ({
            joint: out.servo.joint ?? out.servo.label,
            angleDeg: Math.round(((out.jointRad * 180) / Math.PI) * 10) / 10,
            lowDeg: Math.round(((out.lowerRad * 180) / Math.PI) * 10) / 10,
            highDeg: Math.round(((out.upperRad * 180) / Math.PI) * 10) / 10,
          })),
        }
      : {}),
  };
}

/** Reads every DOGZILLA on a site or across every site, or one named DOGZILLA. */
function listDogzillas(world: World, params: unknown, site?: string): AgentAnswer {
  const scope = scopeAsked('dogzilla.list', params, world, site, ['site'], ['dogzilla']);
  if ('refused' in scope) {
    return fail(scope.refused);
  }
  const asked = isRecord(params) ? params : {};
  const hasNamed = asked.dogzilla !== undefined;
  const sites = hasNamed
    ? [scope.at ?? world.sites()[0]].filter((at): at is SiteWorld => at !== undefined)
    : scope.at
      ? [scope.at]
      : world.sites();
  if (sites.length === 0) {
    return fail(noSite(world, site));
  }
  let target: ResolvedDogzilla | null = null;
  if (hasNamed) {
    const resolved = resolveDogzilla(sites[0]!, asked.dogzilla);
    if ('problem' in resolved) {
      return fail(resolved.problem);
    }
    target = resolved.found;
  }

  const one = hasNamed || scope.at !== null ? sites[0]! : null;
  const all = wrongOn(world);
  const dogzillaNamesBySite = new Map(
    sites.map((at) => {
      const robots = at.servos().robots();
      const names = new Set(robots.filter((robot) => isDogzillaKey(robot.key)).map((robot) => nameFor(robot.key, robots)));
      return [at.id, names] as const;
    }),
  );
  const targetName = target && one ? nameFor(target.robot.key, one.servos().robots()) : undefined;
  const wrong = narrowed(
    all,
    { ...(one ? { site: one.id } : {}), ...(targetName ? { robot: targetName } : {}) },
    ['robot', 'joint'],
  ).filter((problem) => problem.robot === undefined || (dogzillaNamesBySite.get(problem.site)?.has(problem.robot) ?? false));
  const where = target && one ? `with ${target.robot.label} on site ${one.id}` : `with the DOGZILLAs on ${one ? `site ${one.id}` : 'the console'}`;
  const troubles = wrongSaid(wrong, where, one === null && world.sites().length > 1, all.length - wrong.length);
  if (scope.detail === 'problems') {
    return ok({ words: troubles, wrong });
  }

  const said: string[] = [];
  const listed = sites.map((at) => {
    const servos = at.servos();
    const allRobots = servos.robots();
    const list = dogzillasOf(at).filter((entry) => target === null || entry.robot.key === target.robot.key);
    said.push(
      [
        `site ${at.id} (${at.label}): ${servos.allowed() ? 'motion allowed' : 'motion off'}`,
        `station ${servos.station()}`,
        readingsSaid(servos),
        ...(target === null ? [dogzillaCount(list.length)] : []),
      ].join('; '),
      ...list.flatMap((entry) => dogzillaLines(entry, allRobots)),
    );
    return {
      id: at.id,
      label: at.label,
      motion: servos.allowed() ? ('allowed' as const) : ('off' as const),
      station: servos.station(),
      readings: { fresh: servos.fresh(), ageMs: servos.frameAgeMs() },
      dogzillas: list.map((entry) => dogzillaGiven(entry, allRobots)),
    };
  });

  if (scope.detail === 'full') {
    return ok({ words: said.join('\n'), actions: [...DOGZILLA_ACTIONS], sites: listed });
  }
  return ok({ words: [...said, troubles].join('\n'), wrong });
}

function stationOf(servos: ReturnType<SiteWorld['servos']>) {
  return {
    facts: () => servos.facts(),
    live: () => servos.fresh(),
    allowed: () => servos.allowed(),
    enqueue: (queueId: string, packets: readonly Uint8Array[]) => servos.enqueue(queueId, packets),
    entriesAfter: (queueId: string, after: bigint | null) => servos.entriesAfter(queueId, after),
  };
}

/** Runs a built-in action on a DOGZILLA, behind Motion, confirmed on `rx` and followed to rest on `inference`. */
async function performAction(world: World, params: unknown, site?: string, timing?: Partial<DogzillaTiming>): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  if (!isRecord(params)) {
    return fail('dogzilla.action takes { "dogzilla"?, "action": name }');
  }
  const unknown = Object.keys(params).filter((field) => !(ACTION_FIELDS as readonly string[]).includes(field));
  if (unknown.length > 0) {
    return fail(`dogzilla.action takes ${ACTION_FIELDS.map((f) => `"${f}"`).join(', ')}; not ${unknown.map((f) => `"${f}"`).join(', ')}${besideSaid(unknown)}`);
  }
  if (typeof params.action !== 'string' || params.action.trim() === '') {
    return fail(`"action" is a built-in DOGZILLA action name: ${DOGZILLA_ACTIONS.join(', ')}`);
  }
  const resolved = resolveDogzilla(at, params.dogzilla);
  if ('problem' in resolved) {
    return fail(resolved.problem);
  }
  const action = dogzillaActionCode(params.action);
  if (!action) {
    return fail(`there is no DOGZILLA action ${JSON.stringify(params.action)}; the actions are ${DOGZILLA_ACTIONS.join(', ')}`);
  }
  const { facts, robot } = resolved.found;
  const servos = at.servos();
  if (!servos.allowed()) {
    return fail(notAllowed(at));
  }
  const busyKey = `${at.id}\n${facts.port}`;
  if (busyActions.has(busyKey)) {
    return fail(`an action for ${robot.label} (${facts.port}) is already running; wait for it to finish`);
  }
  busyActions.add(busyKey);
  markRunning(at.id, true);
  const startedMs = world.changes().now();
  try {
    const outcome = await runDogzillaAction(stationOf(servos), facts, action.name, timing);
    if (!outcome.ok) {
      servos.note(`agent DOGZILLA ${robot.label} (${action.name}): ${outcome.problem}`);
      return fail(`${outcome.problem}${outcome.sent ? '' : '; nothing was sent to the station'}`);
    }
    const done = outcome.result;
    const robotName = nameFor(robot.key, servos.robots());
    const changes = world.changes();
    const receipt = changes.record(
      { site: at.id, robot: robotName, said: `ran DOGZILLA action "${done.action}" (${done.motion}); console.restore moves nothing` },
      { by: 'agent', atMs: startedMs, doneAtMs: changes.now() },
    );
    servos.note(`agent DOGZILLA ${robot.label}: action ${done.action} (${done.motion})`);
    return ok({
      site: at.id,
      dogzilla: robotName,
      key: robot.key,
      port: done.port,
      action: done.action,
      motion: done.motion,
      maxChangeDeg: done.maxChangeDeg,
      words: `${robotName}: ${done.said}.`,
      ...(receipt ? { receipt } : {}),
    });
  } finally {
    busyActions.delete(busyKey);
    markRunning(at.id, false);
  }
}

/** Sends a neutral movement command (128, 128, 128) to stop a walk on a DOGZILLA, behind Motion. Never blocked by an in-flight action. */
async function performStop(world: World, params: unknown, site?: string, timing?: Partial<DogzillaTiming>): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const asked = isRecord(params) ? params : params === undefined || params === null ? {} : null;
  if (asked === null) {
    return fail('dogzilla.stop takes { "dogzilla"? }');
  }
  const unknown = Object.keys(asked).filter((field) => !(STOP_FIELDS as readonly string[]).includes(field));
  if (unknown.length > 0) {
    return fail(`dogzilla.stop takes ${STOP_FIELDS.map((f) => `"${f}"`).join(', ')}; not ${unknown.map((f) => `"${f}"`).join(', ')}${besideSaid(unknown)}`);
  }
  const resolved = resolveDogzilla(at, asked.dogzilla);
  if ('problem' in resolved) {
    return fail(resolved.problem);
  }
  const { facts, robot } = resolved.found;
  const servos = at.servos();
  if (!servos.allowed()) {
    return fail(notAllowed(at));
  }
  markRunning(at.id, true);
  const startedMs = world.changes().now();
  try {
    const outcome = await stopDogzilla(stationOf(servos), facts, timing);
    if (!outcome.ok) {
      servos.note(`agent DOGZILLA ${robot.label} (stop): ${outcome.problem}`);
      return fail(`${outcome.problem}${outcome.sent ? '' : '; nothing was sent to the station'}`);
    }
    const done = outcome.result;
    const robotName = nameFor(robot.key, servos.robots());
    const changes = world.changes();
    const receipt = changes.record(
      { site: at.id, robot: robotName, said: `sent neutral DOGZILLA stop (${done.motion}); console.restore moves nothing` },
      { by: 'agent', atMs: startedMs, doneAtMs: changes.now() },
    );
    servos.note(`agent DOGZILLA ${robot.label}: stop (${done.motion})`);
    return ok({
      site: at.id,
      dogzilla: robotName,
      key: robot.key,
      port: done.port,
      motion: done.motion,
      maxChangeDeg: done.maxChangeDeg,
      words: `${robotName}: ${done.said}.`,
      ...(receipt ? { receipt } : {}),
    });
  } finally {
    markRunning(at.id, false);
  }
}

/** Dispatches `dogzilla.list`, `dogzilla.action`, and `dogzilla.stop`. */
export async function dogzillaCall(
  method: string,
  params: unknown,
  world: World,
  site?: string,
  timing?: Partial<DogzillaTiming>,
): Promise<AgentAnswer> {
  switch (method) {
    case 'dogzilla.list':
      return listDogzillas(world, params, site);
    case 'dogzilla.action':
      return performAction(world, params, site, timing);
    case 'dogzilla.stop':
      return performStop(world, params, site, timing);
    default:
      return fail(`there is no method ${JSON.stringify(method)}`);
  }
}
