/**
 * What an agent may ask of the format a station's USB cameras capture with:
 * read, for each, what it offers and what it does now, or set it: to one of
 * the formats it offers, to the station's own choice, or to none, which
 * stops its capture until it is set again.
 *
 * Setting one is a command to a station, and stands behind the same leave
 * as a move does: it is refused unless a person has allowed motion for the
 * site. The driver publishes device lifecycle events (including disabled
 * state) and per-command outcomes (`command_success`, `command_rejected`,
 * `command_failed`) on `usbvideo/rx` (`bench/capture.ts`). Stations without
 * `usbvideo/rx` do not support live USB camera format control.
 */

import { besideSaid } from '../../shared/agent-methods.ts';
import {
  captureProblem,
  formatNamed,
  formatsOfSize,
  isUsbCameraQueue,
  readStationCaptures,
  setCapture,
  type CameraCapture,
  type CaptureTiming,
  type CaptureWanted,
} from '../bench/capture.ts';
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

/** The sites with a format command in flight: one at a time per site. */
const busy = new Set<string>();

/** Clears in-flight command state; for tests. */
export function forgetCameras(): void {
  busy.clear();
}

/** Every video camera of a site, including disabled USB cameras reported on `usbvideo/rx`. */
async function survey(at: SiteWorld): Promise<Listed[]> {
  const servos = at.servos();
  const labels = new Map(at.station().cameras.map((camera) => [camera.key, camera.label]));
  const { cameras } = await readStationCaptures(servos);
  return cameras.map((capture) => {
    const key = `camera:${capture.queue}`;
    const label = labels.get(key) ?? capture.product ?? capture.uniqueId ?? key;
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

/** What a camera does now, in words: what it captures with, or why it does not. */
function stateSaid(camera: CameraCapture): string {
  if (camera.problem !== null) {
    return `not read: ${camera.problem}`;
  }
  if (camera.state === 'capturing') {
    const active = camera.activeFormat ? formatNamed(camera.offered, camera.activeFormat) : null;
    const frame = camera.frame;
    if (active) {
      return frame ? `capturing with ${active} (frames ${sizeSaid(frame)})` : `capturing with ${active}`;
    }
    if (!frame) {
      return 'capturing';
    }
    const fits = formatsOfSize(camera.offered, frame).map((one) => one.name);
    return `capturing, its frames ${sizeSaid(frame)}${fits.length === 0 ? '' : fits.length === 1 ? `, which is its ${fits[0]}` : `, which ${fits.length} of its formats give (${fits.join(', ')})`}`;
  }
  if (camera.state === 'starting') {
    return 'starting: the station has found it and is starting capture';
  }
  if (camera.disabled) {
    return 'disabled by a format command; cameras.format with "automatic" or one of its formats starts it again';
  }
  return camera.recorded
    ? 'not capturing: its capture ended or is switching formats'
    : 'not capturing: connected on usbvideo/rx, waiting for a valid format command';
}

/** The newest answered format command for a camera, in words. */
function askedSaid(camera: CameraCapture): string {
  const asked = camera.asked;
  if (!asked) {
    return "none in the station's present run: it chooses the format itself";
  }
  const extras =
    asked.mode === 'manual'
      ? [
          ...(asked.frameSkip ? [`frameSkip ${asked.frameSkip}`] : []),
          ...(asked.resizeTarget ? [`resizeTarget ${asked.resizeTarget}`] : []),
        ]
      : [];
  const suffix = extras.length > 0 ? ` (${extras.join(', ')})` : '';
  const target = asked.mode === 'manual' ? `${asked.format ?? 'a format'}${suffix}` : asked.mode === 'automatic' ? "automatic, the station's own choice" : 'none, which stops its capture';
  if (asked.outcome === 'success') {
    return target;
  }
  return `${target} (${asked.outcome}${asked.error ? `: ${asked.error}` : ''})`;
}

function cameraLines(camera: Listed, all: readonly Listed[]): string[] {
  const capture = camera.capture;
  const head = `  ${nameOf(camera, all)}${capture.uniqueId ? ` (unique id ${capture.uniqueId})` : ''}: `;
  if (!capture.commandable) {
    const why = isUsbCameraQueue(capture.queue)
      ? 'this station has no usbvideo/rx queue, so live format control is not available'
      : "it is no camera of the station's usbvideo driver, and its format is not set from here";
    return [`${head}${stateSaid(capture)}; ${why}`];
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
    disabled: capture.disabled,
    activeFormat: capture.activeFormat ? formatNamed(capture.offered, capture.activeFormat) : null,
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

const FORMAT_FIELDS = ['camera', 'format', 'frameSkip', 'resizeTarget'] as const;
const FORMAT_FORM = '"format" is "automatic" (the station\'s own choice and config), "none" (no capture), or one of the camera\'s formats by its name, as cameras.list gives them';

function nonNegativeUint32(name: string, value: unknown): number | string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    return `"${name}" must be a non-negative integer`;
  }
  return value;
}

/** What a call asks, from its parameters; or what is wrong with them, in words. */
function formatAsked(params: unknown): { camera?: unknown; format: string; frameSkip?: number; resizeTarget?: number } | string {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return `cameras.format takes { "camera"?, "format", "frameSkip"?, "resizeTarget"? }: ${FORMAT_FORM}`;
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
  const frameSkip = nonNegativeUint32('frameSkip', asked.frameSkip);
  if (typeof frameSkip === 'string') {
    return frameSkip;
  }
  const resizeTarget = nonNegativeUint32('resizeTarget', asked.resizeTarget);
  if (typeof resizeTarget === 'string') {
    return resizeTarget;
  }
  const format = asked.format.trim();
  if ((format === 'automatic' || format === 'none') && (frameSkip !== undefined || resizeTarget !== undefined)) {
    return `"frameSkip" and "resizeTarget" apply only to a manual format; "${format}" ${format === 'automatic' ? 'restores the station\'s configured settings' : 'stops capture'}`;
  }
  return {
    camera: asked.camera,
    format,
    ...(frameSkip !== undefined ? { frameSkip } : {}),
    ...(resizeTarget !== undefined ? { resizeTarget } : {}),
  };
}

/** What a format's name asks of a camera: one of the two words, or one of the formats it offers, exactly or failing that without regard to case. */
function wantedOf(camera: Listed, name: string, called: string, frameSkip?: number, resizeTarget?: number): CaptureWanted | string {
  if (name === 'automatic' || name === 'none') {
    return { mode: name };
  }
  const offered = camera.capture.offered;
  const lower = name.toLowerCase();
  const found = offered.find((one) => one.name === name) ?? offered.find((one) => one.name.toLowerCase() === lower);
  if (found) {
    return {
      mode: 'manual',
      format: found,
      ...(frameSkip !== undefined ? { frameSkip } : {}),
      ...(resizeTarget !== undefined ? { resizeTarget } : {}),
    };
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
 * sends nothing.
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
  const wanted = wantedOf(camera, asked.format, called, asked.frameSkip, asked.resizeTarget);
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
      ...(wanted.mode === 'manual' ? { frameSkip: wanted.frameSkip ?? 0, resizeTarget: wanted.resizeTarget ?? 0 } : {}),
      capturing: set.capturing,
      format,
      frame: set.frame,
      asAsked: set.asAsked,
      waited: set.waited,
      words: `${words}.${set.capturing ? '' : ' cameras.list keeps it as disabled, and cameras.format with "automatic" or one of its formats starts it again.'}`,
      ...(receipt ? { receipt } : {}),
    });
  } finally {
    busy.delete(key);
  }
}

/**
 * The methods that read a site's cameras' formats or set one. The link sends
 * these here, as it does the lamps': both read the station, and a format
 * command waits for the driver's answer on `usbvideo/rx`. `timing` is how
 * long it waits: its own, unless a test hurries a station of its own.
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
