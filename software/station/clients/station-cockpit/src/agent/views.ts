/**
 * What an agent may ask of a site's view cameras: what the views are, which
 * camera each looks through, a named camera's orbit, and switching a view to
 * another camera. The cameras are the console's, not the station's, and a
 * camera used by two views moves both. A call that names no camera means the
 * one the site's first bench view looks through: there is one way to give a
 * camera its orbit, and the plainest call of it moves the view a person
 * looks at first.
 */

import { applyEdit } from '../layout/edits.ts';
import { orbitToJson, parseOrbit } from '../layout/orbit.ts';
import { parseShot, shotToJson } from '../layout/shots.ts';
import { DEFAULT_CAMERA, type ViewCamera } from '../layout/views.ts';
import { asAgent, receiptAnswer, type AgentAnswer, type SiteWorld, type World } from './methods.ts';
import { stationCameraNamed, targetsNamed } from './names.ts';

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string, problems?: string[]): AgentAnswer => ({ ok: false, error: problems && problems.length > 0 ? { message, problems } : { message } });

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** The words for a site a call names and the console does not show. */
function noSite(world: World, site?: string): string {
  const sites = world.sites().map((entry) => entry.id);
  return site === undefined
    ? 'the console has no site attached; attach a station first'
    : `there is no site ${JSON.stringify(site)}; the console shows ${sites.join(', ') || 'none'}`;
}

/** A camera as an agent is told of it. */
function cameraForAgent(camera: ViewCamera): Record<string, unknown> {
  return { name: camera.name, orbit: orbitToJson(camera.orbit), ...(camera.shot === undefined ? {} : { shot: camera.shot }) };
}

/** A site's views and cameras as an agent is told of them. */
function siteForAgent(at: SiteWorld): Record<string, unknown> {
  const views = at.views();
  return {
    site: at.id,
    label: at.label,
    views: views.views(),
    cameras: views.cameras().map(cameraForAgent),
  };
}

/** Every site's views and cameras, or one site's. */
function list(world: World, site?: string): AgentAnswer {
  const sites = site === undefined ? world.sites() : [world.site(site)].filter((entry): entry is SiteWorld => entry !== null);
  if (sites.length === 0) {
    return fail(noSite(world, site));
  }
  const said = sites.map((at) => {
    const views = at.views().views();
    const cameras = at.views().cameras();
    return (
      `site ${at.id} (${at.label}): ${views.length} view${views.length === 1 ? '' : 's'}` +
      (views.length === 0 ? '' : ` — ${views.map((view) => `${view.view} through ${view.camera}`).join(', ')}`) +
      `; cameras ${cameras.map((camera) => camera.name).join(', ') || 'none'}`
    );
  });
  return ok({ words: said.join('\n'), sites: sites.map(siteForAgent) });
}

/**
 * A name a call asks for, or why what it wrote is none. The two are told
 * apart by what they are, never by their type: a refusal is words too, and
 * one returned as a bare string was once taken for the name.
 */
type Named = { name: string } | { problem: string };

/** The camera name a call asks for, `main` where it names none; or what is wrong with it. */
function cameraNamed(value: unknown): Named {
  if (value === undefined || value === null) {
    return { name: DEFAULT_CAMERA };
  }
  if (typeof value !== 'string' || !NAME.test(value.trim())) {
    return { problem: '"camera" is a name: letters, digits, dots, dashes and underscores, starting with a letter or digit' };
  }
  return { name: value.trim() };
}

/** The view name a call asks for, or what is wrong with it. */
function viewNamed(value: unknown): Named {
  if (typeof value !== 'string' || !NAME.test(value.trim())) {
    return { problem: '"view" is the name of a view: the key of a bench component, or "default" for the unkeyed one' };
  }
  return { name: value.trim() };
}

/** `views.camera`: a named camera's orbit. */
function setCamera(world: World, params: unknown, site?: string): AgentAnswer {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return fail('views.camera takes { "camera"?: "main", "orbit": ... } or { "camera"?: "main", "shot": ... }');
  }
  const asked = params as Record<string, unknown>;
  // Where none is named, the camera of the site's first bench view: `main`, unless that view was pointed at another, and where no view is on the screen.
  const cameraAsked = asked.camera === undefined || asked.camera === null ? { name: at.views().views()[0]?.camera ?? DEFAULT_CAMERA } : cameraNamed(asked.camera);
  if ('problem' in cameraAsked) {
    return fail(cameraAsked.problem);
  }
  const { name } = cameraAsked;
  if (asked.shot !== undefined) {
    if (asked.orbit !== undefined) {
      return fail('a camera takes a cinematic shot or an orbit, not both');
    }
    const unknown = Object.keys(asked).filter((field) => field !== 'camera' && field !== 'shot');
    if (unknown.length > 0) {
      return fail(`with a shot, views.camera takes "camera" and "shot"; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
    }
    const problems: string[] = [];
    const read = parseShot(asked.shot, problems);
    if (!read) {
      return fail('the camera\'s shot could not be read', problems);
    }
    // The shot's subject is a robot by its label or its key, as an orbit's target is.
    const named = targetsNamed(read.orbit, at.station().robots, at.servos().robots(), at.id);
    problems.push(...named.problems);
    const camera: ViewCamera = { name, orbit: named.orbit, shot: shotToJson(read.shot) };
    // The camera as the console took it, and the views that look through it, are read with `views.list`.
    return receiptAnswer(asAgent(world, () => at.views().setCamera(camera)).receipt, { problems });
  }
  const orbitAsked =
    asked.orbit !== undefined
      ? asked.orbit
      : Object.fromEntries(Object.entries(asked).filter(([field]) => field !== 'camera' && field !== 'shot'));
  if (asked.orbit === undefined && Object.keys(orbitAsked as Record<string, unknown>).length === 0) {
    return fail('"orbit" is the orbit the camera walks: a preset name, { "preset": ... }, or points with dwell and travel');
  }
  const problems: string[] = [];
  // What its points look at is found on the bench: a robot by its label or its key, a link of it by its name.
  const { orbit, problems: off } = targetsNamed(parseOrbit(orbitAsked, problems), at.station().robots, at.servos().robots(), at.id);
  problems.push(...off);
  return receiptAnswer(asAgent(world, () => at.views().setCamera({ name, orbit })).receipt, { problems });
}

/**
 * What is wrong with a name a view is asked to draw the frustum of: nothing
 * where it is a view of the site or a view camera, which are what the bench
 * draws frustums of. A station camera is said so, with how the bench shows
 * it: as a small camera with an arrow along where it looks, where it is
 * placed, and with no frustum; any other name, with what there is to name.
 */
function frustumWrong(name: string, at: SiteWorld): string | null {
  const views = at.views().views();
  const cameras = at.views().cameras();
  if (views.some((entry) => entry.view === name) || cameras.some((entry) => entry.name === name)) {
    return null;
  }
  const there = `a frustum is of one of the site's views (${views.map((entry) => entry.view).join(', ') || 'none'}) or of a camera they may look through (${cameras.map((entry) => entry.name).join(', ') || 'none'})`;
  const station = stationCameraNamed(name, at.bench().describe().cameras, at.id);
  if ('camera' in station) {
    const shown = station.camera.place
      ? 'the bench draws it where it is placed, in every view of the site, as a small camera body with a lens and an arrow along where it looks'
      : 'it is placed nowhere, so the bench does not draw it (bench.place places it; there it is a small camera body with a lens and an arrow along where it looks)';
    return `${JSON.stringify(name)} is a station camera, and the bench draws no frustum for one: ${shown}; ${there}`;
  }
  return `site ${at.id} has no view or view camera ${JSON.stringify(name)}; ${there}`;
}

/** `views.view`: which camera a view looks through, and whose frustums it draws. */
function setView(world: World, params: unknown, site?: string): AgentAnswer {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return fail('views.view takes { "view": "close", "camera"?: "main", "frustums"?: "all" | ["view", ...] }');
  }
  const asked = params as Record<string, unknown>;
  const viewAsked = viewNamed(asked.view);
  if ('problem' in viewAsked) {
    return fail(viewAsked.problem);
  }
  const view = viewAsked.name;
  const views = at.views().views();
  if (!views.some((entry) => entry.view === view)) {
    return fail(`there is no view ${JSON.stringify(view)} on site ${at.id}; the views are ${views.map((entry) => entry.view).join(', ') || 'none'}`);
  }
  let camera: string | undefined;
  if (asked.camera !== undefined) {
    const named = cameraNamed(asked.camera);
    if ('problem' in named) {
      return fail(named.problem);
    }
    if (!at.views().cameras().some((entry) => entry.name === named.name)) {
      return fail(`there is no camera ${JSON.stringify(named.name)} on site ${at.id}; views.camera makes one`);
    }
    camera = named.name;
  }
  let frustums: unknown;
  if (asked.frustums !== undefined) {
    if (asked.frustums === null || asked.frustums === 'all') {
      frustums = asked.frustums;
    } else if (Array.isArray(asked.frustums) && asked.frustums.every((entry) => typeof entry === 'string' && entry.trim() !== '')) {
      const names = asked.frustums.map((entry) => (entry as string).trim());
      // A name that is no view and no view camera of the site would draw nothing, in silence.
      const wrong = names.flatMap((name) => frustumWrong(name, at) ?? []);
      if (wrong.length > 0) {
        return fail(wrong.length === 1 ? wrong[0]! : `"frustums" names ${wrong.length} things that are no view or view camera of site ${at.id}`, wrong.length === 1 ? undefined : wrong);
      }
      frustums = names;
    } else {
      return fail('"frustums" is "all", a list of view or camera names, or null');
    }
  }
  if (camera === undefined && asked.frustums === undefined) {
    return fail('views.view changes a view: name a "camera", "frustums", or both');
  }
  const state = world.layout();
  const tree = state.tree ?? state.defaultTree();
  const options = {
    ...(camera === undefined ? {} : { camera }),
    ...(asked.frustums === undefined ? {} : { frustums }),
  };
  const problems: string[] = [];
  const after = applyEdit(
    tree,
    // The unkeyed view is named so: a key left out would be any view of the site, the first in the tree's order.
    { op: 'options', kind: 'bench', key: view === 'default' ? null : view, site: at.id, options, merge: true },
    problems,
    world.sites()[0]?.id,
  );
  if (after === tree) {
    return fail('the view was not changed', problems);
  }
  return receiptAnswer(asAgent(world, () => state.set(after)).receipt, { problems });
}

/** `views.remove`: take a named camera out of a site, when no view uses it. */
function removeCamera(world: World, params: unknown, site?: string): AgentAnswer {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const asked = typeof params === 'object' && params !== null && !Array.isArray(params) ? (params as Record<string, unknown>) : {};
  const named = cameraNamed(asked.camera);
  if ('problem' in named) {
    return fail(named.problem);
  }
  const { name } = named;
  if (name === DEFAULT_CAMERA) {
    return fail('the main camera stays: a view can be switched to another');
  }
  const used = at.views().views().filter((entry) => entry.camera === name);
  if (used.length > 0) {
    return fail(`the camera ${JSON.stringify(name)} is used by ${used.map((entry) => entry.view).join(', ')}; switch those views first`);
  }
  const { made: removed, receipt } = asAgent(world, () => at.views().removeCamera(name));
  return removed ? receiptAnswer(receipt) : fail(`there is no camera ${JSON.stringify(name)} on site ${at.id}`);
}

/** `views.visibility`: what a view has in frame over its orbit. */
async function visibility(world: World, params: unknown, site?: string): Promise<AgentAnswer> {
  const at = world.site(site);
  if (!at) {
    return fail(noSite(world, site));
  }
  const asked = typeof params === 'object' && params !== null && !Array.isArray(params) ? (params as Record<string, unknown>) : {};
  const viewAsked = viewNamed(asked.view);
  if ('problem' in viewAsked) {
    return fail(viewAsked.problem);
  }
  const view = viewAsked.name;
  const samples = asked.samples === undefined ? 16 : asked.samples;
  if (typeof samples !== 'number' || !Number.isInteger(samples) || samples < 1 || samples > 64) {
    return fail('"samples" is a whole number from 1 to 64');
  }
  if (!at.views().views().some((entry) => entry.view === view)) {
    return fail(`there is no view ${JSON.stringify(view)} on site ${at.id}; the views are ${at.views().views().map((entry) => entry.view).join(', ') || 'none'}`);
  }
  try {
    return ok({ ...(await at.views().visibility(view, samples)), site: at.id });
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

/** The methods that read and set view cameras and views. The link sends these here. */
export async function viewsCall(method: string, params: unknown, world: World, site?: string): Promise<AgentAnswer> {
  switch (method) {
    case 'views.list':
      return list(world, site);
    case 'views.camera':
      return setCamera(world, params, site);
    case 'views.view':
      return setView(world, params, site);
    case 'views.remove':
      return removeCamera(world, params, site);
    case 'views.visibility':
      return visibility(world, params, site);
    default:
      return fail(`there is no method ${JSON.stringify(method)}`);
  }
}
