/**
 * What an agent may ask of a site's Wi-Fi lamps: read each one's light, or
 * set it. A Wi-Fi lamp is a lamp with a controller of its own, which the
 * station reads and drives over the network; it is no robot of the bench,
 * whatever a robot there is called. It is named as its station names it, by
 * its address.
 *
 * Setting a light is a command to a station, and stands behind the same
 * leave as a move does: it is refused unless a person has allowed motion for
 * the site. Only the light is set: the station's queue also takes a gesture,
 * a pose and torque for a lamp, which move it, and no method here sends them.
 *
 * The station's facts and its command queue come through the site's
 * `ServoWorld`, as a move's do; the command and its answer are the bench's
 * (`bench/lamp.ts`). One command is on its way to a lamp at a time.
 */

import type { LampFacts } from '../bench/facts.ts';
import { lampNamed, lightBecame, lightProblem, lightSaid, setLight, type LampTiming, type LightAsked } from '../bench/lamp.ts';
import { besideSaid } from '../../shared/agent-methods.ts';
import type { AgentAnswer, SiteWorld, World } from './methods.ts';
import { narrowed, wrongSaid } from './problems.ts';
import { readingsSaid, scopeAsked, wrongOn } from './reads.ts';
import { noSite, notAllowed } from './servos.ts';

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string): AgentAnswer => ({ ok: false, error: { message } });

/** The lamps with a command on its way, each by its site and its address: one at a time, so two answers are never taken for each other's. */
const busy = new Set<string>();

/** How a call names a lamp. */
const LAMP_FORM = '"lamp" is a Wi-Fi lamp\'s address, as lamps.list gives it';

/** The fields lamps.light takes. */
const LIGHT_FIELDS = ['lamp', 'mode', 'color', 'brightness'] as const;

const lampsCount = (count: number): string => (count === 0 ? 'no Wi-Fi lamp' : `${count} Wi-Fi lamp${count === 1 ? '' : 's'}`);

/** A lamp's lines in a list: whether its station reaches it and what its light is, then the modes a call may ask of it. */
function lampLines(lamp: LampFacts): string[] {
  const reads = lamp.light ? lightSaid(lamp.light) : null;
  const modes = lamp.light && lamp.light.modes.length > 0 ? [`    its modes: ${lamp.light.modes.join(', ')}`] : [];
  if (!lamp.online) {
    return [`  lamp ${lamp.address}: the station cannot reach it${lamp.error ? ` (${lamp.error})` : ''}${reads ? `; its light last read ${reads}` : ''}`, ...modes];
  }
  return [`  lamp ${lamp.address}: light ${reads ?? 'not read yet'}`, ...modes];
}

/** A lamp as a list gives it beside its words. */
function lampGiven(lamp: LampFacts): Record<string, unknown> {
  return { lamp: lamp.address, queue: lamp.id, online: lamp.online, ...(lamp.error ? { error: lamp.error } : {}), light: lamp.light };
}

/**
 * The Wi-Fi lamps of a site, or of every site: each by its address, whether
 * its station reaches it, and its light. With a lamp named, that lamp alone.
 */
function listLamps(world: World, params: unknown, site?: string): AgentAnswer {
  const scope = scopeAsked('lamps.list', params, world, site, ['site'], ['lamp']);
  if ('refused' in scope) {
    return fail(scope.refused);
  }
  const asked = typeof params === 'object' && params !== null ? (params as Record<string, unknown>) : {};
  if (asked.lamp !== undefined && (typeof asked.lamp !== 'string' || asked.lamp.trim() === '')) {
    return fail(LAMP_FORM);
  }
  // A lamp named is one of the site named, or of the first where none is.
  const named = asked.lamp === undefined ? null : (asked.lamp as string).trim();
  const sites = named !== null ? [scope.at ?? world.sites()[0]].filter((at): at is SiteWorld => at !== undefined) : scope.at ? [scope.at] : world.sites();
  if (sites.length === 0) {
    return fail(noSite(world, site));
  }
  if (named !== null) {
    const found = lampNamed(sites[0]!.servos().facts(), named);
    if ('problem' in found) {
      return fail(`site ${sites[0]!.id}: ${found.problem}`);
    }
  }
  const one = named !== null || scope.at !== null ? sites[0]! : null;
  const all = wrongOn(world);
  const wrong = narrowed(all, one ? { site: one.id } : {}, ['lamp']).filter((problem) => named === null || problem.lamp === undefined || problem.lamp === named);
  const where = named !== null ? `with lamp ${named} on site ${one!.id}` : `with the Wi-Fi lamps on ${one ? `site ${one.id}` : 'the console'}`;
  const troubles = wrongSaid(wrong, where, one === null && world.sites().length > 1, all.length - wrong.length);
  if (scope.detail === 'problems') {
    return ok({ words: troubles, wrong });
  }
  const said: string[] = [];
  const listed = sites.map((at) => {
    const servos = at.servos();
    const lamps = servos.facts().lamps.filter((lamp) => named === null || lamp.address === named);
    said.push(
      [`site ${at.id} (${at.label}): ${servos.allowed() ? 'motion allowed' : 'motion off'}`, `station ${servos.station()}`, readingsSaid(servos), ...(named === null ? [lampsCount(lamps.length)] : [])].join('; '),
      ...lamps.flatMap(lampLines),
    );
    return {
      id: at.id,
      label: at.label,
      motion: servos.allowed() ? ('allowed' as const) : ('off' as const),
      station: servos.station(),
      readings: { fresh: servos.fresh(), ageMs: servos.frameAgeMs() },
      lamps: lamps.map(lampGiven),
    };
  });
  if (scope.detail === 'full') {
    return ok({ words: said.join('\n'), sites: listed });
  }
  return ok({ words: [...said, troubles].join('\n'), wrong });
}

/** What a call asks a light to be, from its parameters; or what is wrong with them, in words. */
function lightAsked(params: unknown): LightAsked | string {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return 'lamps.light takes { "lamp"?, "mode"?, "color"?, "brightness"? }: what the light is to be, one of the three at least';
  }
  const asked = params as Record<string, unknown>;
  const unknown = Object.keys(asked).filter((field) => !(LIGHT_FIELDS as readonly string[]).includes(field));
  if (unknown.length > 0) {
    // What an agent most often writes in place of a mode.
    const onOff = unknown.some((field) => field === 'on' || field === 'off' || field === 'state' || field === 'power') ? '; a light is turned off with "mode": "off", and on with another of its modes ("solid" is a steady light)' : '';
    return `lamps.light takes ${LIGHT_FIELDS.map((field) => `"${field}"`).join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}${besideSaid(unknown)}${onOff}`;
  }
  if (asked.lamp !== undefined && (typeof asked.lamp !== 'string' || asked.lamp.trim() === '')) {
    return LAMP_FORM;
  }
  return {
    ...(asked.lamp === undefined ? {} : { lamp: (asked.lamp as string).trim() }),
    ...(asked.mode === undefined ? {} : { mode: asked.mode as string }),
    ...(asked.color === undefined ? {} : { color: asked.color as string }),
    ...(asked.brightness === undefined ? {} : { brightness: asked.brightness as number }),
  };
}

/**
 * Sets a lamp's light, on a site whose motion a person has allowed. What
 * the call names and asks is judged before that is asked: a lamp that is not
 * there, or a mode it has not, is said so whether or not motion is allowed,
 * since judging reads the station's facts and sends nothing.
 */
async function setLampLight(world: World, params: unknown, site?: string, timing?: LampTiming): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const asked = lightAsked(params);
  if (typeof asked === 'string') {
    return fail(asked);
  }
  const servos = at.servos();
  const found = lampNamed(servos.facts(), asked.lamp);
  if ('problem' in found) {
    return fail(`site ${at.id}: ${found.problem}`);
  }
  const lamp = found.lamp;
  const wrong = lightProblem(lamp, asked);
  if (wrong !== null) {
    return fail(wrong);
  }
  if (!servos.allowed()) {
    return fail(`a lamp's light is a command to its station, made by a person's leave as a move is: ${notAllowed(at)}`);
  }
  const key = `${at.id}\n${lamp.address}`;
  if (busy.has(key)) {
    return fail(`a command for lamp ${lamp.address} is on its way already; wait for its answer`);
  }
  busy.add(key);
  const startedMs = world.changes().now();
  try {
    const outcome = await setLight(
      {
        facts: () => servos.facts(),
        live: () => servos.fresh(),
        allowed: () => servos.allowed(),
        enqueue: (queueId, packets) => servos.enqueue(queueId, packets),
        entriesAfter: (queueId, after) => servos.entriesAfter(queueId, after),
      },
      { ...asked, lamp: lamp.address },
      timing,
    );
    if (!outcome.ok) {
      servos.note(`agent light, lamp ${lamp.address}: ${outcome.problem}`);
      return fail(`${outcome.problem}${outcome.sent ? '' : '; nothing was sent to the station'}`);
    }
    const set = outcome.result;
    // A light that reads as it did is no change: it has no receipt, and its words say it was so already.
    const changes = world.changes();
    const receipt = set.changed ? changes.record({ site: at.id, lamp: set.lamp, said: `its light is ${lightBecame(set.was, set.light)}` }, { by: 'agent', atMs: startedMs, doneAtMs: changes.now() }) : null;
    servos.note(`agent set the light of lamp ${set.lamp}: ${lightSaid(set.light)}`);
    return ok({ site: at.id, lamp: set.lamp, light: set.light, was: set.was, words: `${set.said}.`, ...(receipt ? { receipt } : {}) });
  } finally {
    busy.delete(key);
  }
}

/**
 * The methods that read a site's Wi-Fi lamps or set a light. The link sends
 * these here, as it does the servos': a light command waits for its answer.
 * `timing` is how long it waits: its own, unless a test hurries a station of
 * its own.
 */
export async function lampCall(method: string, params: unknown, world: World, site?: string, timing?: LampTiming): Promise<AgentAnswer> {
  switch (method) {
    case 'lamps.list':
      return listLamps(world, params, site);
    case 'lamps.light':
      return setLampLight(world, params, site, timing);
    default:
      return fail(`there is no method ${JSON.stringify(method)}`);
  }
}
