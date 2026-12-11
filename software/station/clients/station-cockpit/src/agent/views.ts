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
import { DEFAULT_CAMERA, defaultViewCamera, type ViewCamera } from '../layout/views.ts';
import { FRUSTUM_FORM, asksFrustums, drawnSaid, frustumsOf, type Frustums, type UndrawnKind } from '../layout/frustums.ts';
import { asAgent, receiptAnswer, type AgentAnswer, type SiteWorld, type ViewForAgent, type World } from './methods.ts';
import { frustumSite, undrawn } from './frustums.ts';
import { stationCameraNamed, targetsNamed } from './names.ts';
import { unqualified } from '../console/sites.ts';

const ok = (result: unknown): AgentAnswer => ({ ok: true, result });
const fail = (message: string, problems?: string[]): AgentAnswer => ({ ok: false, error: problems && problems.length > 0 ? { message, problems } : { message } });

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * What `views.view` refuses a name for: nothing the site has, a label two
 * station cameras share, and a station camera the bench does not draw. What
 * is there and has no frustum to draw now (the view itself, a camera no
 * other view looks through) is kept as said, and the receipt says so.
 */
const REFUSED: readonly UndrawnKind[] = ['form', 'unknown', 'ambiguous', 'off bench'];

/** The words for a site a call names and the console does not show. */
function noSite(world: World, site?: string): string {
  const sites = world.sites().map((entry) => entry.id);
  return site === undefined
    ? 'the console has no site attached; attach a station first'
    : `there is no site ${JSON.stringify(site)}; the console shows ${sites.join(', ') || 'none'}`;
}

/** A camera as an agent is told of it: where it stands at a station camera, that one by its key, and its orbit is not walked. */
function cameraForAgent(camera: ViewCamera): Record<string, unknown> {
  return {
    name: camera.name,
    ...(camera.through === undefined ? {} : { through: camera.through }),
    orbit: orbitToJson(camera.orbit),
    ...(camera.shot === undefined ? {} : { shot: camera.shot }),
  };
}

/**
 * What a view draws by way of frustums, as a read gives it: each view with its camera and whether its eye is kept in
 * frame (`eyeKept`), each station camera by its label and its key.
 */
function drawsForAgent(made: Frustums): Record<string, unknown> {
  return {
    draws: made.drawn.map((one) => ('view' in one ? { view: one.view, camera: one.camera, eyeKept: one.eyeKept } : { stationCamera: one.label, key: one.station })),
    ...(made.undrawn.length === 0 ? {} : { undrawn: made.undrawn.map(({ asked, why }) => ({ asked, why })) }),
  };
}

/** A site's views, each with what it draws by way of frustums as the site stands; the bench is read only where a view asks for some. */
function viewsWithFrustums(at: SiteWorld): { view: ViewForAgent; made: Frustums }[] {
  const views = at.views().views();
  const site = views.some((view) => asksFrustums(view.frustums)) ? frustumSite(at) : null;
  return views.map((view) => ({ view, made: site ? frustumsOf(view.view, site) : { drawn: [], undrawn: [] } }));
}

/** A site's views and cameras as an agent is told of them. */
function siteForAgent(at: SiteWorld): Record<string, unknown> {
  return {
    site: at.id,
    label: at.label,
    views: viewsWithFrustums(at).map(({ view, made }) => ({ ...view, ...drawsForAgent(made) })),
    cameras: at.views().cameras().map(cameraForAgent),
  };
}

/** Every site's views and cameras, or one site's. */
function list(world: World, site?: string): AgentAnswer {
  const sites = site === undefined ? world.sites() : [world.site(site)].filter((entry): entry is SiteWorld => entry !== null);
  if (sites.length === 0) {
    return fail(noSite(world, site));
  }
  const said = sites.map((at) => {
    const views = viewsWithFrustums(at);
    const cameras = at.views().cameras();
    const stations = cameras.some((camera) => camera.through !== undefined) ? at.bench().describe().cameras : [];
    const standing = (camera: ViewCamera): string =>
      camera.through === undefined ? camera.name : `${camera.name} (at station camera ${stations.find((station) => station.key === camera.through)?.label ?? camera.through})`;
    // A view that asks for frustums is said with what that comes to: an option set is not a frustum drawn.
    const drawing = ({ view, made }: { view: ViewForAgent; made: Frustums }): string => {
      if (!asksFrustums(view.frustums)) {
        return '';
      }
      const drawn = made.drawn.length === 0 ? 'asked for frustums and drawing none' : `drawing the frustum${made.drawn.length === 1 ? '' : 's'} of ${drawnSaid(made.drawn)}`;
      return `, ${drawn}${made.undrawn.length === 0 ? '' : ` (${made.undrawn.map((one) => one.why).join('; ')})`}`;
    };
    return (
      `site ${at.id} (${at.label}): ${views.length} view${views.length === 1 ? '' : 's'}` +
      (views.length === 0 ? '' : ` — ${views.map((entry) => `${entry.view.view} through ${entry.view.camera}${drawing(entry)}`).join('; ')}`) +
      `; cameras ${cameras.map(standing).join(', ') || 'none'}`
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
    return fail('views.camera takes { "camera"?: "main", "orbit": ... }, { "camera"?: "main", "shot": ... } or { "camera"?: "main", "through": "Camera 1" }');
  }
  const asked = params as Record<string, unknown>;
  // Where none is named, the camera of the site's first bench view: `main`, unless that view was pointed at another, and where no view is on the screen.
  const cameraAsked = asked.camera === undefined || asked.camera === null ? { name: at.views().views()[0]?.camera ?? DEFAULT_CAMERA } : cameraNamed(asked.camera);
  if ('problem' in cameraAsked) {
    return fail(cameraAsked.problem);
  }
  const { name } = cameraAsked;
  if (asked.through !== undefined) {
    return standAt(world, at, name, asked);
  }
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
 * `views.camera` with `through`: the camera stands at a station camera on
 * the bench and looks the way it looks, with its field of view, going
 * where an arm carries it. Its orbit is kept, unwalked, for the next views.camera
 * that gives one; the receipt says the field of view and what was assumed.
 */
function standAt(world: World, at: SiteWorld, name: string, asked: Record<string, unknown>): AgentAnswer {
  const unknown = Object.keys(asked).filter((field) => field !== 'camera' && field !== 'through');
  if (unknown.length > 0) {
    return fail(`with "through", views.camera takes "camera" and "through"; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  const station = stationCameraNamed(asked.through, at.bench().describe().cameras, at.id);
  if ('problem' in station) {
    return fail(station.problem);
  }
  const why = undrawn(station.camera);
  if (why !== null) {
    return fail(`camera ${name} cannot stand at station camera ${station.camera.label}: ${why}`);
  }
  const was = at.views().cameras().find((camera) => camera.name === name) ?? { ...defaultViewCamera(), name };
  const camera: ViewCamera = { name, orbit: was.orbit, ...(was.shot === undefined ? {} : { shot: was.shot }), through: station.camera.key };
  return receiptAnswer(asAgent(world, () => at.views().setCamera(camera)).receipt);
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
      // What the names would come to, with the view looking through the camera this call gives it. A name of nothing
      // the site has would draw nothing whatever came after, and one the call can write rightly is to be: these are
      // refused. A name of something that has no frustum to draw now is kept, and the receipt says it draws none.
      const standing = frustumSite(at);
      const would = frustumsOf(view, {
        ...standing,
        views: standing.views.map((entry) => (entry.view === view ? { ...entry, camera: camera ?? entry.camera, frustums: names } : entry)),
      });
      const wrong = would.undrawn.filter((one) => REFUSED.includes(one.kind)).map((one) => one.why);
      if (wrong.length > 0) {
        return fail(wrong.length === 1 ? wrong[0]! : `"frustums" names ${wrong.length} things site ${at.id} has no frustum to draw of`, wrong.length === 1 ? undefined : wrong);
      }
      frustums = names;
    } else {
      return fail(FRUSTUM_FORM);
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
  // What the view draws now is said in the receipt, as every change that alters it says it (`frustumChanges`): each
  // view's frustum, each station camera's with what it takes in and what was assumed of it, and what draws none.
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
    // A view that stands at a station camera is said to: the station camera by its key in its site, as views.list gives it.
    const report = await at.views().visibility(view, samples);
    return ok({ ...report, ...(report.through === undefined ? {} : { through: unqualified(report.through)?.key ?? report.through }), site: at.id });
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
