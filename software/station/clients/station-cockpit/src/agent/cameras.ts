/**
 * What an agent may ask of the format a station's USB cameras capture with:
 * read, for each, what it offers and what it does now, or set it: to one of
 * the formats it offers, to the station's own choice, or to none, which
 * stops its capture until it is set again.
 *
 * Setting one is a command to a station, and stands behind the same leave
 * as a move does: it is refused unless a person has allowed motion for the
 * site. The station writes no answer to it, so what became of it is watched
 * for on the camera's own queue (`bench/capture.ts`).
 *
 * A camera that captures nothing has left its station's frames, and with
 * them the bench: it is kept here, for as long as the page runs, from the
 * last time a read found it, so that it can be named and started again. One
 * disabled before that, or by another client, is not known here.
 */

import { besideSaid } from '../../shared/agent-methods.ts';
import {
  captureProblem,
  commandsTaken,
  formatNamed,
  formatsOfSize,
  isUsbCameraQueue,
  readCapture,
  setCapture,
  type CameraCapture,
  type CaptureKnown,
  type CaptureTiming,
  type CaptureWanted,
} from '../bench/capture.ts';
import { streamOf } from '../bench/facts.ts';
import type { AgentAnswer, SiteWorld, World } from './methods.ts';
import { stationCameraNamed } from './names.ts';
import { narrowed, wrongSaid } from './problems.ts';
import { readingsSaid, scopeAsked, wrongOn } from './reads.ts';
import { noSite, notAllowed } from './servos.ts';

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string): AgentAnswer => ({ ok: false, error: { message } });

/** A camera as a call names it and an answer names it back. */
interface Listed {
  key: string;
  label: string;
  capture: CameraCapture;
}

/** The cameras a read found, by site and then by queue: what names one the station no longer records. */
const remembered = new Map<string, Map<string, CaptureKnown & { label: string }>>();

/** The sites with a format command on its way: one at a time a site, since an older station restarts every camera for one and the console cannot tell which it talks to. */
const busy = new Set<string>();

/** Forgets every camera kept; for a test that starts from nothing. */
export function forgetCameras(): void {
  remembered.clear();
  busy.clear();
}

/** A site's memory is its station's: the same id on another address is another station. */
const memoryOf = (at: SiteWorld): Map<string, CaptureKnown & { label: string }> => {
  const key = `${at.id}\n${at.label}`;
  const kept = remembered.get(key) ?? new Map<string, CaptureKnown & { label: string }>();
  remembered.set(key, kept);
  return kept;
};

/** Every camera of a site whose frames are video, read from its queue, and those kept from earlier that the station records no longer. */
async function survey(at: SiteWorld): Promise<Listed[]> {
  const servos = at.servos();
  const kept = memoryOf(at);
  const labels = new Map(at.station().cameras.map((camera) => [camera.key, camera.label]));
  const recorded = servos.facts().cameras.filter((camera) => streamOf(camera) === 'video').map((camera) => camera.id);
  const queues = [...recorded, ...[...kept.keys()].filter((queue) => !recorded.includes(queue))];
  const driven = queues.find(isUsbCameraQueue);
  const taken = driven === undefined ? null : await commandsTaken(servos, driven);
  const captures = await Promise.all(queues.map((queue) => readCapture(servos, queue, taken, kept.get(queue) ?? null)));
  return captures.map((capture) => {
    const key = `camera:${capture.queue}`;
    const label = labels.get(key) ?? kept.get(capture.queue)?.label ?? capture.product ?? key;
    if (capture.commandable && capture.uniqueId !== null) {
      kept.set(capture.queue, { uniqueId: capture.uniqueId, product: capture.product, offered: capture.offered, label });
    }
    return { key, label, capture };
  });
}

/** What an answer names a camera by: its label where no other listed has it, else its key. */
const nameOf = (camera: Listed, all: readonly Listed[]): string => (all.filter((one) => one.label === camera.label).length === 1 ? camera.label : camera.key);

const CAMERA_FORM = '"camera" is a station camera by its label on the screen, its key ("camera:…") or its unique id, as cameras.list gives all three';

/** The camera a call names, by label or key as every call names one, or by the unique id its station knows it by; the only one where none is named. */
function cameraAsked(said: unknown, cameras: readonly Listed[], site: string): { camera: Listed } | { problem: string } {
  if (said === undefined) {
    if (cameras.length === 1) {
      return { camera: cameras[0]! };
    }
    return { problem: cameras.length === 0 ? `site ${site} has no camera whose frames are video` : `site ${site} has ${cameras.length} cameras: name one as "camera": ${cameras.map((one) => nameOf(one, cameras)).join(', ')}` };
  }
  if (typeof said !== 'string' || said.trim() === '') {
    return { problem: CAMERA_FORM };
  }
  const byId = cameras.filter((one) => one.capture.uniqueId === said.trim());
  if (byId.length === 1) {
    return { camera: byId[0]! };
  }
  const found = stationCameraNamed(said, cameras, site);
  return 'camera' in found ? found : { problem: `${found.problem}; ${CAMERA_FORM}` };
}

const sizeSaid = (frame: { width: number; height: number }): string => `${frame.width}x${frame.height}`;

/** What a camera does now, in words: what its frames are, or why it has none. */
function stateSaid(camera: CameraCapture): string {
  if (camera.problem !== null) {
    return `not read: ${camera.problem}`;
  }
  if (camera.state === 'capturing') {
    const frame = camera.frame;
    if (!frame) {
      return 'capturing';
    }
    const fits = formatsOfSize(camera.offered, frame).map((one) => one.name);
    return `capturing, its frames ${sizeSaid(frame)}${fits.length === 0 ? '' : fits.length === 1 ? `, which is its ${fits[0]}` : `, which ${fits.length} of its formats give (${fits.join(', ')}): the frames do not say which`}`;
  }
  if (camera.state === 'starting') {
    return 'starting: the station has found it, and its queue holds no frame after that yet';
  }
  if (camera.disabled) {
    return 'not captured, and read as disabled by a command: its queue ends with the camera gone, and the newest format command for it in the station\'s present run asked for no capture. This is inferred, since the station records nothing of a camera it has disabled, and an unplugged camera reads the same; cameras.format with "automatic" or one of its formats starts it again';
  }
  return camera.recorded
    ? 'not capturing: its queue ends with a capture over or the camera gone, as it does for a moment while the station restarts a camera'
    : 'not captured: the station records nothing of it now, and its queue ends with a capture over or the camera gone. It reads as unplugged, or as not found again after a restart';
}

/** The newest command a camera was sent, in words. */
function askedSaid(camera: CameraCapture): string {
  const asked = camera.asked;
  if (!asked) {
    return 'none among the newest the station kept a copy of: it chooses the format itself unless an older one said otherwise';
  }
  return asked.mode === 'manual' ? `${asked.format ?? 'a format'}` : asked.mode === 'automatic' ? 'automatic, the station\'s own choice' : 'none, which stops its capture';
}

function cameraLines(camera: Listed, all: readonly Listed[]): string[] {
  const capture = camera.capture;
  const head = `  ${nameOf(camera, all)}${capture.uniqueId ? ` (unique id ${capture.uniqueId})` : ''}: `;
  if (!capture.commandable) {
    return [`${head}${stateSaid(capture)}; it is no camera of the station's usbvideo driver, and its format is not set from here`];
  }
  return [
    `${head}${stateSaid(capture)}`,
    `    last format command in the station's present run: ${askedSaid(capture)}`,
    `    its formats: ${capture.offered.length === 0 ? 'not read' : capture.offered.map((one) => one.name).join(', ')}`,
  ];
}

/** A camera as a list gives it beside its words. */
function cameraGiven(camera: Listed, all: readonly Listed[]): Record<string, unknown> {
  const capture = camera.capture;
  return {
    camera: nameOf(camera, all),
    key: camera.key,
    label: camera.label,
    queue: capture.queue,
    uniqueId: capture.uniqueId,
    product: capture.product,
    settable: capture.commandable,
    recorded: capture.recorded,
    state: capture.state,
    disabledInferred: capture.disabled,
    frame: capture.frame,
    lastCommand: capture.asked,
    formats: capture.offered.map((one) => ({ name: one.name, width: one.format.width, height: one.format.height, framesPerSecond: one.format.framesPerSecond })),
    formatsOfFrameSize: capture.frame ? formatsOfSize(capture.offered, capture.frame).map((one) => one.name) : [],
    ...(capture.problem ? { problem: capture.problem } : {}),
  };
}

/** The cameras of a site, or of every site, with the format each captures with and those it offers. */
async function listCameras(world: World, params: unknown, site?: string): Promise<AgentAnswer> {
  const asked = typeof params === 'object' && params !== null ? (params as Record<string, unknown>) : {};
  // The camera is found here, among those read: a read's own narrowing knows only the cameras on the bench, and none by its unique id.
  const { camera: _camera, ...narrowing } = asked;
  const scope = scopeAsked('cameras.list', narrowing, world, site, ['site'], ['camera']);
  if ('refused' in scope) {
    return fail(scope.refused);
  }
  const named = asked.camera !== undefined;
  // A camera named is one of the site named, or of the first where none is.
  const sites = named ? [scope.at ?? world.sites()[0]].filter((at): at is SiteWorld => at !== undefined) : scope.at ? [scope.at] : world.sites();
  if (sites.length === 0) {
    return fail(noSite(world, site));
  }
  const surveyed = await Promise.all(sites.map(async (at) => ({ at, cameras: await survey(at) })));
  let only: Listed | null = null;
  if (named) {
    const found = cameraAsked(asked.camera, surveyed[0]!.cameras, sites[0]!.id);
    if ('problem' in found) {
      return fail(found.problem);
    }
    only = found.camera;
  }
  const one = named || scope.at !== null ? sites[0]! : null;
  const all = wrongOn(world);
  const wrong = narrowed(all, one ? { site: one.id } : {}, ['camera']).filter((problem) => only === null || problem.camera === undefined || problem.camera === only.label || problem.camera === only.key);
  const where = only !== null ? `with ${nameOf(only, surveyed[0]!.cameras)} on site ${one!.id}` : `with the cameras on ${one ? `site ${one.id}` : 'the console'}`;
  const troubles = wrongSaid(wrong, where, one === null && world.sites().length > 1, all.length - wrong.length);
  if (scope.detail === 'problems') {
    return ok({ words: troubles, wrong });
  }
  const said: string[] = [];
  const listed = surveyed.map(({ at, cameras }) => {
    const servos = at.servos();
    const shown = cameras.filter((camera) => only === null || camera === only);
    said.push(
      [`site ${at.id} (${at.label}): ${servos.allowed() ? 'motion allowed' : 'motion off'}`, `station ${servos.station()}`, readingsSaid(servos), ...(only === null ? [cameras.length === 0 ? 'no camera' : `${cameras.length} camera${cameras.length === 1 ? '' : 's'}`] : [])].join('; '),
      ...shown.flatMap((camera) => cameraLines(camera, cameras)),
    );
    return {
      id: at.id,
      label: at.label,
      motion: servos.allowed() ? ('allowed' as const) : ('off' as const),
      station: servos.station(),
      readings: { fresh: servos.fresh(), ageMs: servos.frameAgeMs() },
      cameras: shown.map((camera) => cameraGiven(camera, cameras)),
    };
  });
  if (scope.detail === 'full') {
    return ok({ words: said.join('\n'), sites: listed });
  }
  return ok({ words: [...said, troubles].join('\n'), wrong });
}

const FORMAT_FIELDS = ['camera', 'format'] as const;
const FORMAT_FORM = '"format" is "automatic" (the station\'s own choice), "none" (no capture), or one of the camera\'s formats by its name, as cameras.list gives them';

/** What a call asks, from its parameters; or what is wrong with them, in words. */
function formatAsked(params: unknown): { camera?: unknown; format: string } | string {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return `cameras.format takes { "camera"?, "format" }: ${FORMAT_FORM}`;
  }
  const asked = params as Record<string, unknown>;
  const unknown = Object.keys(asked).filter((field) => !(FORMAT_FIELDS as readonly string[]).includes(field));
  if (unknown.length > 0) {
    // What an agent most often writes in place of a format's name.
    const sized = unknown.some((field) => ['width', 'height', 'resolution', 'size', 'fps', 'framesPerSecond', 'mode', 'enabled', 'on', 'off'].includes(field)) ? `; ${FORMAT_FORM}` : '';
    return `cameras.format takes ${FORMAT_FIELDS.map((field) => `"${field}"`).join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}${besideSaid(unknown)}${sized}`;
  }
  if (typeof asked.format !== 'string' || asked.format.trim() === '') {
    return FORMAT_FORM;
  }
  return { camera: asked.camera, format: asked.format.trim() };
}

/** What a format's name asks of a camera: one of the two words, or one of the formats it offers, exactly or failing that without regard to case. */
function wantedOf(camera: Listed, name: string, called: string): CaptureWanted | string {
  if (name === 'automatic' || name === 'none') {
    return { mode: name };
  }
  const offered = camera.capture.offered;
  const lower = name.toLowerCase();
  const found = offered.find((one) => one.name === name) ?? offered.find((one) => one.name.toLowerCase() === lower);
  if (found) {
    return { mode: 'manual', format: found };
  }
  const hint = lower === 'auto' ? '; the station\'s own choice is "automatic"' : lower === 'off' || lower === 'disabled' ? '; no capture is "none"' : '';
  return offered.length === 0
    ? `the formats ${called} offers have not been read, so only "automatic" and "none" can be asked of it${hint}`
    : `${called} offers no format ${JSON.stringify(name)}${hint}; it offers ${offered.map((one) => one.name).join(', ')}, and takes "automatic" and "none"`;
}

/**
 * Sets the format a camera captures with, on a site whose motion a person
 * has allowed. What the call names and asks is judged before that is asked:
 * a camera that is not there, or a format it does not offer, is said so
 * whether or not motion is allowed, since judging reads the station and
 * sends nothing. A manual format the camera does not offer is never sent:
 * the camera cannot capture with it, and an older station stops trying a
 * camera whose manual format matches none until it restarts.
 */
async function setFormat(world: World, params: unknown, site?: string, timing?: CaptureTiming): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const asked = formatAsked(params);
  if (typeof asked === 'string') {
    return fail(asked);
  }
  const cameras = await survey(at);
  const found = cameraAsked(asked.camera, cameras, at.id);
  if ('problem' in found) {
    return fail(found.problem);
  }
  const camera = found.camera;
  const called = nameOf(camera, cameras);
  const wanted = wantedOf(camera, asked.format, called);
  if (typeof wanted === 'string') {
    return fail(wanted);
  }
  const wrong = captureProblem(camera.capture, wanted);
  if (wrong !== null) {
    return fail(`${wrong}; nothing was sent to the station`);
  }
  const servos = at.servos();
  if (!servos.allowed()) {
    return fail(`a camera's format is a command to its station, made by a person's leave as a move is: ${notAllowed(at)}`);
  }
  const key = `${at.id}\n${at.label}`;
  if (busy.has(key)) {
    return fail(`a format command for a camera of site ${at.id} is on its way already; wait for its answer`);
  }
  busy.add(key);
  const startedMs = world.changes().now();
  try {
    const outcome = await setCapture(
      {
        facts: () => servos.facts(),
        live: () => servos.fresh(),
        allowed: () => servos.allowed(),
        enqueue: (queueId, packets) => servos.enqueue(queueId, packets),
        entriesAfter: (queueId, after) => servos.entriesAfter(queueId, after),
        tail: (queueId, most) => servos.tail(queueId, most),
        entry: (queueId, id) => servos.entry(queueId, id),
      },
      camera.capture,
      wanted,
      timing,
    );
    if (!outcome.ok) {
      servos.note(`agent format, camera ${called}: ${outcome.problem}`);
      return fail(`${outcome.problem}${outcome.sent ? '' : '; nothing was sent to the station'}`);
    }
    const set = outcome.result;
    const format = set.format === null ? null : formatNamed(camera.capture.offered, set.format);
    const changes = world.changes();
    const receipt = changes.record({ site: at.id, camera: called, said: set.capturing ? `the station started its capture again${format ? ` with ${format}` : ''}` : 'the station stopped capturing it' }, { by: 'agent', atMs: startedMs, doneAtMs: changes.now() });
    servos.note(`agent set the format of camera ${called}: ${asked.format}`);
    const words = set.said.replace(`camera ${set.camera}`, called);
    return ok({
      site: at.id,
      camera: called,
      uniqueId: set.camera,
      asked: wanted.mode === 'manual' ? wanted.format.name : wanted.mode,
      taken: set.taken,
      capturing: set.capturing,
      frame: set.frame,
      asAsked: set.asAsked,
      waited: set.waited,
      words: `${words}. This is what the camera's queue showed after the command, not an answer to it: the station writes none.${set.capturing ? '' : ' It has left the station\'s frames and the bench, as an unplugged camera does; cameras.list keeps it, and cameras.format with "automatic" or one of its formats starts it again.'}`,
      ...(receipt ? { receipt } : {}),
    });
  } finally {
    busy.delete(key);
  }
}

/**
 * The methods that read a site's cameras' formats or set one. The link sends
 * these here, as it does the lamps': both read the station, and a format
 * command waits for the camera's queue to change. `timing` is how long it
 * waits: its own, unless a test hurries a station of its own.
 */
export async function cameraCall(method: string, params: unknown, world: World, site?: string, timing?: CaptureTiming): Promise<AgentAnswer> {
  switch (method) {
    case 'cameras.list':
      return listCameras(world, params, site);
    case 'cameras.format':
      return setFormat(world, params, site, timing);
    default:
      return fail(`there is no method ${JSON.stringify(method)}`);
  }
}
