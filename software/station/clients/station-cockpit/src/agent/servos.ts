/**
 * What an agent may ask of a site's servos: read every bus, move one joint a
 * little, move several of one bus together through a short chain of small
 * poses, or let go. The station facts and the command queue come through the
 * site's `ServoWorld`; the guards and the move itself are the bench's
 * (`bench/motion.ts`). A move is refused unless a person has allowed motion
 * for the site, and only one move or release runs on a site at a time.
 */

import {
  busNamed,
  busesOf,
  moveMotor,
  movePoses,
  releaseMotors,
  voltageFloorDecivolts,
  type MotionStation,
  type MoveAsked,
  type PosesAsked,
  type ReleaseAsked,
} from '../bench/motion.ts';
import { robotKey } from '../bench/document.ts';
import type { Change } from '../console/changes.ts';
import type { AgentAnswer, SiteWorld, World } from './methods.ts';

/** Sites with a move or a release in flight: one at a time, so two agents cannot interleave writes on one bus. */
const busy = new Set<string>();

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string): AgentAnswer => ({ ok: false, error: { message } });

/** The words for a site a call names and the console does not show. */
function noSite(world: World, site?: string): string {
  const sites = world.sites().map((entry) => entry.id);
  return site === undefined
    ? 'the console has no site attached; attach a station first'
    : `there is no site ${JSON.stringify(site)}; the console shows ${sites.join(', ') || 'none'}`;
}

/**
 * Notes a servo's motion in the console's log of changes, as the agent's:
 * made when the call began, and at rest the moment the move ended, which is
 * now. The robot is the one of the bus asked for, where the bench has it.
 */
function noteMotion(world: World, at: SiteWorld, bus: string, startedMs: number, said: string): Change | null {
  const found = busNamed(at.servos().facts(), bus);
  const changes = world.changes();
  return changes.record({ site: at.id, ...('bus' in found ? { robot: robotKey(found.bus) } : {}), said }, { by: 'agent', atMs: startedMs, doneAtMs: changes.now() });
}

/** The facts and the command queue a motion needs, from the site's world. */
function stationOf(servos: ReturnType<SiteWorld['servos']>): MotionStation {
  return {
    facts: () => servos.facts(),
    live: () => servos.fresh(),
    frameAgeMs: () => servos.frameAgeMs(),
    allowed: () => servos.allowed(),
    enqueue: (queueId, packets) => servos.enqueue(queueId, packets),
  };
}

/** The parameters of `servos.move`, checked; or what is wrong with them, in words. */
function moveAsked(params: unknown): MoveAsked | string {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return 'servos.move takes { "bus", "motor", "to" } or { "bus", "motor", "by" }, and optionally "speed", "acceleration" and "torque"';
  }
  const asked = params as Record<string, unknown>;
  const known = ['bus', 'motor', 'to', 'by', 'speed', 'acceleration', 'torque'];
  const unknown = Object.keys(asked).filter((field) => !known.includes(field));
  if (unknown.length > 0) {
    return `servos.move takes ${known.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`;
  }
  if (typeof asked.bus !== 'string' || asked.bus.trim() === '') {
    return '"bus" is the adapter serial (or the bus key or port) that servos.list shows';
  }
  if (typeof asked.motor !== 'number' || !Number.isInteger(asked.motor) || asked.motor <= 0) {
    return '"motor" is a positive whole servo id on that bus';
  }
  for (const field of ['to', 'by', 'speed', 'acceleration', 'torque']) {
    if (asked[field] !== undefined && (typeof asked[field] !== 'number' || !Number.isFinite(asked[field]))) {
      return `"${field}" is a number`;
    }
  }
  return {
    bus: asked.bus,
    motor: asked.motor,
    ...(asked.to === undefined ? {} : { to: asked.to as number }),
    ...(asked.by === undefined ? {} : { by: asked.by as number }),
    ...(asked.speed === undefined ? {} : { speed: asked.speed as number }),
    ...(asked.acceleration === undefined ? {} : { acceleration: asked.acceleration as number }),
    ...(asked.torque === undefined ? {} : { torque: asked.torque as number }),
  };
}

/** The parameters of `servos.pose`, checked for their shape; or what is wrong with them, in words. What each pose asks is the move's to judge. */
function posesAsked(params: unknown): PosesAsked | string {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return 'servos.pose takes { "bus", "poses": [{ "<motor id>": <target>, ... }, ...] }, and optionally "speed", "acceleration" and "torque"';
  }
  const asked = params as Record<string, unknown>;
  const known = ['bus', 'poses', 'speed', 'acceleration', 'torque'];
  const unknown = Object.keys(asked).filter((field) => !known.includes(field));
  if (unknown.length > 0) {
    return `servos.pose takes ${known.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`;
  }
  if (typeof asked.bus !== 'string' || asked.bus.trim() === '') {
    return '"bus" is the adapter serial (or the bus key or port) that servos.list shows';
  }
  if (!Array.isArray(asked.poses)) {
    return '"poses" is a list of poses, each { "<motor id>": <target in ticks>, ... }';
  }
  for (const field of ['speed', 'acceleration', 'torque']) {
    if (asked[field] !== undefined && (typeof asked[field] !== 'number' || !Number.isFinite(asked[field]))) {
      return `"${field}" is a number`;
    }
  }
  return {
    bus: asked.bus,
    poses: asked.poses as Record<string, number>[],
    ...(asked.speed === undefined ? {} : { speed: asked.speed as number }),
    ...(asked.acceleration === undefined ? {} : { acceleration: asked.acceleration as number }),
    ...(asked.torque === undefined ? {} : { torque: asked.torque as number }),
  };
}

/** The parameters of `servos.release`, checked; or what is wrong with them, in words. */
function releaseAsked(params: unknown): ReleaseAsked | string {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return 'servos.release takes { "bus", "motor"? }';
  }
  const asked = params as Record<string, unknown>;
  const known = ['bus', 'motor'];
  const unknown = Object.keys(asked).filter((field) => !known.includes(field));
  if (unknown.length > 0) {
    return `servos.release takes ${known.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`;
  }
  if (typeof asked.bus !== 'string' || asked.bus.trim() === '') {
    return '"bus" is the adapter serial (or the bus key or port) that servos.list shows';
  }
  if (asked.motor !== undefined && (typeof asked.motor !== 'number' || !Number.isInteger(asked.motor) || asked.motor <= 0)) {
    return '"motor" is a positive whole servo id on that bus, where one is named';
  }
  return { bus: asked.bus, ...(asked.motor === undefined ? {} : { motor: asked.motor as number }) };
}

/** Every site's servo buses, or one site's, with what may be moved and what is where. */
function listServos(world: World, site?: string): AgentAnswer {
  const sites = site === undefined ? world.sites() : [world.site(site)].filter((entry): entry is SiteWorld => entry !== null);
  if (sites.length === 0) {
    return fail(noSite(world, site));
  }
  const said: string[] = [];
  const listed = sites.map((at) => {
    const servos = at.servos();
    const facts = servos.facts();
    const robots = servos.robots();
    const buses = busesOf(facts);
    const motion = servos.allowed() ? 'motion allowed' : 'motion off';
    const station = servos.station();
    const ageMs = servos.frameAgeMs();
    const fresh = servos.fresh();
    // The station's connection and the age of its readings are told apart: a connected station can be quiet a moment,
    // and a reading that is old is not a station that is away.
    const readings =
      ageMs === null
        ? 'no frame yet'
        : `readings ${Math.round(ageMs)} ms old${fresh ? '' : ', not fresh enough to move from'}`;
    said.push(
      `site ${at.id} (${at.label}): ${motion}; station ${station}; ${readings}; ` +
        (buses.length === 0
          ? 'no servo bus'
          : buses.map((bus) => `bus ${bus.adapter ?? bus.port} on ${bus.port}: ${bus.motors.length} servo${bus.motors.length === 1 ? '' : 's'}`).join('; ')),
    );
    return {
      id: at.id,
      label: at.label,
      motion: servos.allowed() ? ('allowed' as const) : ('off' as const),
      station,
      readings: { fresh, ageMs },
      buses: buses.map((bus) => {
        const robot = robots.find((entry) => entry.key === `bus:${bus.key}`);
        return {
          serial: bus.adapter,
          port: bus.port,
          key: bus.key,
          voltageV: bus.voltageDecivolts === null ? null : bus.voltageDecivolts / 10,
          motors: bus.motors.map((motor) => {
            const live = motor.live;
            const joint = robot ? robot.jointMotors.indexOf(motor.id) : -1;
            const floor = live ? voltageFloorDecivolts(live) : null;
            return {
              id: motor.id,
              ...(robot && joint >= 0 ? { robot: robot.key, joint: joint + 1 } : {}),
              position: live?.position ?? null,
              // With torque off a goal register is stale: the servo is not holding what it last said.
              goal: live && live.torque ? live.goal : null,
              goalHeld: live?.torque ?? null,
              range: { min: motor.range.min, max: motor.range.max, calibrated: motor.range.calibrated },
              torque: live?.torque ?? null,
              moving: live?.moving ?? null,
              status: live?.status ?? null,
              currentMa: live?.current ?? null,
              voltageV: live ? live.voltageDecivolts / 10 : null,
              voltageFloorV: floor === null ? null : floor / 10,
              temperatureC: live?.temperatureC ?? null,
              ageMs: motor.ageMs,
              error: motor.error,
            };
          }),
        };
      }),
    };
  });
  return ok({ words: said.join('\n'), sites: listed });
}

/** Moves one servo a little, on a site whose motion a person has allowed. */
async function move(world: World, params: unknown, site?: string): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const servos = at.servos();
  if (!servos.allowed()) {
    return fail(`motion is not allowed for site ${at.id}; a person must turn it on in the console's Motion panel`);
  }
  const asked = moveAsked(params);
  if (typeof asked === 'string') {
    return fail(asked);
  }
  if (busy.has(at.id)) {
    return fail(`a servo move is already running on site ${at.id}; wait for it to finish or turn motion off`);
  }
  busy.add(at.id);
  const startedMs = world.changes().now();
  try {
    const outcome = await moveMotor(stationOf(servos), asked);
    if (!outcome.ok) {
      servos.note(`agent move: ${outcome.problem}`);
      const holding = outcome.holding
        ? ` Motor ${outcome.holding.motor} is holding at ${outcome.holding.position} with torque on; call servos.release to let it go.`
        : '';
      if (outcome.holding) {
        // A move that stopped part way left the joint somewhere else, held: that is a change, though the call is refused.
        noteMotion(world, at, asked.bus, startedMs, `a move stopped: motor ${outcome.holding.motor} is holding at ${outcome.holding.position} with torque on`);
      }
      return fail(`${outcome.problem}.${holding}`);
    }
    const moved = outcome.result;
    // A move to where the joint already is writes nothing to the servo, and is no change: it has no receipt, and its words say the joint was there.
    const receipt = moved.to !== moved.from || moved.settled !== moved.from ? noteMotion(world, at, asked.bus, startedMs, moved.said) : null;
    servos.note(`agent moved bus ${moved.bus} motor ${moved.motor}: ${moved.from} -> ${moved.settled}; ${moved.holding ? 'holding' : 'torque off'}`);
    return ok({ ...moved, site: at.id, words: moved.said, ...(receipt ? { receipt } : {}) });
  } finally {
    busy.delete(at.id);
  }
}

/** Moves several servos of one bus together through a short chain of poses, on a site whose motion a person has allowed. */
async function pose(world: World, params: unknown, site?: string): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const servos = at.servos();
  if (!servos.allowed()) {
    return fail(`motion is not allowed for site ${at.id}; a person must turn it on in the console's Motion panel`);
  }
  const asked = posesAsked(params);
  if (typeof asked === 'string') {
    return fail(asked);
  }
  if (busy.has(at.id)) {
    return fail(`a servo move is already running on site ${at.id}; wait for it to finish or turn motion off`);
  }
  busy.add(at.id);
  const startedMs = world.changes().now();
  try {
    const outcome = await movePoses(stationOf(servos), asked);
    if (!outcome.ok) {
      servos.note(`agent poses: ${outcome.problem}`);
      const held = outcome.holding && outcome.holding.length > 0 ? outcome.holding.map((entry) => `motor ${entry.motor} at ${entry.position}`).join(', ') : '';
      const holding = held === '' ? '' : ` Holding with torque on: ${held}; call servos.release to let them go.`;
      if (held !== '') {
        noteMotion(world, at, asked.bus, startedMs, `a chain of poses stopped: holding with torque on, ${held}`);
      }
      return fail(`${outcome.problem}.${holding}`);
    }
    const moved = outcome.result;
    const receipt = noteMotion(world, at, asked.bus, startedMs, moved.said);
    servos.note(`agent moved bus ${moved.bus} through ${moved.poses} pose${moved.poses === 1 ? '' : 's'}: ${moved.joints.map((joint) => `motor ${joint.motor} ${joint.from} -> ${joint.settled}`).join(', ')}; holding`);
    return ok({ ...moved, site: at.id, words: moved.said, ...(receipt ? { receipt } : {}) });
  } finally {
    busy.delete(at.id);
  }
}

/** Lets go of one servo or every servo on a bus, on a site whose motion a person has allowed. */
async function release(world: World, params: unknown, site?: string): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const servos = at.servos();
  if (!servos.allowed()) {
    return fail(`motion is not allowed for site ${at.id}; a person must turn it on in the console's Motion panel`);
  }
  const asked = releaseAsked(params);
  if (typeof asked === 'string') {
    return fail(asked);
  }
  if (busy.has(at.id)) {
    return fail(`a servo move is already running on site ${at.id}; wait for it to finish or turn motion off`);
  }
  busy.add(at.id);
  const startedMs = world.changes().now();
  try {
    const outcome = await releaseMotors(stationOf(servos), asked);
    if (!outcome.ok) {
      servos.note(`agent release: ${outcome.problem}`);
      return fail(outcome.problem);
    }
    const released = outcome.result;
    // A motor that was free already, or gives no reading, is left alone: only one written to is a change.
    const receipt = released.motors.some((motor) => motor.torque || motor.said.includes('released at')) ? noteMotion(world, at, asked.bus, startedMs, released.said) : null;
    servos.note(`agent released bus ${released.bus}: ${released.said}`);
    return ok({ ...released, site: at.id, words: released.said, ...(receipt ? { receipt } : {}) });
  } finally {
    busy.delete(at.id);
  }
}

/** The methods that read or move servos. The link sends these here instead of the synchronous `callAgent`. */
export async function servoCall(method: string, params: unknown, world: World, site?: string): Promise<AgentAnswer> {
  switch (method) {
    case 'servos.list':
      return listServos(world, site);
    case 'servos.move':
      return move(world, params, site);
    case 'servos.pose':
      return pose(world, params, site);
    case 'servos.release':
      return release(world, params, site);
    default:
      return fail(`there is no method ${JSON.stringify(method)}`);
  }
}
