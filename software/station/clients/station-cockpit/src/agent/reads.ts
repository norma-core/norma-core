/**
 * What every read of the console has in common: how it is narrowed, and
 * what it answers short of everything.
 *
 * A read takes the same narrowing whatever it reads: `site`, beside its
 * parameters as every call has it; `robot`, one of the site's by its label
 * or its key; `joint`, one of the robot's by its name or its number; where
 * a read has them, `link`, one of the robot's by its name, and `camera`, a
 * station camera of the site by its label or its key, in place of a robot;
 * and `detail`, how much to answer. `"full"` is everything the read has, as it
 * always answered. `"summary"`, which is what a read answers where nothing
 * is said, is what an agent needs to decide what to read next: a few lines
 * of words, ending with what is wrong in what was read, and beside them
 * only what a next call names (`wrong`, each problem with what it is
 * about). `"problems"` is only what is wrong, or that nothing is.
 *
 * What is wrong is one list (`problems.ts`), gathered here from the console
 * as a call sees it; every read answers that list narrowed to what it read,
 * and says how many more there are outside it.
 *
 * The summaries of the console, the layout, the library and a bench are
 * here; the servos' and a signal's history are beside what they read
 * (`servos.ts`, `signals.ts`) and take their narrowing from here.
 */

import { linkFrameOf, linkFrames, placedFacing, type Facing, type RobotFrames } from '../bench/frames.ts';
import { DOGZILLA_LABELS, MODELS, type BusRobotModel } from '../bench/models.ts';
import { busesOf } from '../bench/motion.ts';
import { placeWords, type Place, type Point } from '../bench/place.ts';
import { clockOf } from '../console/changes.ts';
import type { Panel } from '../console/panels.ts';
import { sketchLayout } from '../hud/scene.ts';
import { library } from '../layout/kinds.ts';
import { DEFAULT_ORBIT_PRESET, ORBIT_PRESETS, VIEWPOINTS } from '../layout/orbit.ts';
import { PARTS } from '../layout/parts.ts';
import { FRAMINGS, SHOT_NAMES } from '../layout/shots.ts';
import { componentsOf } from '../layout/tree.ts';
import { onConsoleClock } from '../timeline/merge.ts';
import type { BenchForAgent } from './bench.ts';
import { celsiusSaid, type Celsius } from '../../shared/agent-methods.ts';
import type { ServoWorld, SiteWorld, StationForAgent, World } from './methods.ts';
import { jointGiven, jointNamed, linkNamed, nameFor, ofRobot, robotNamed, stationCameraNamed, type NamedJoint, type NamedRobot } from './names.ts';
import { narrowed, problemsOf, wrongSaid, type Problem, type SiteSeen, type Subject } from './problems.ts';
import { lightSaid } from '../bench/lamp.ts';
import { undrawn } from './frustums.ts';

/** How much a read answers: only what is wrong, what is needed to decide what to read next, or everything. */
export const DETAILS = ['problems', 'summary', 'full'] as const;
export type Detail = (typeof DETAILS)[number];

/** What a call is told `detail` may be, where what it said is none of them. */
const DETAIL_FORM = '"detail" is how much to answer: "problems" (only what is wrong), "summary" (what is answered where it is left out) or "full" (everything)';

/** A station camera as a site's station says it. */
type StationCamera = StationForAgent['cameras'][number];

/** What a read was narrowed to. */
export interface Scope {
  detail: Detail;
  /** The site the read named, or the one of the robot or the camera it named; null where it named none, and is about every site or the first as the read has it. */
  at: SiteWorld | null;
  robot: NamedRobot | null;
  joint: NamedJoint | null;
  /** A link of the robot, as its description writes it. */
  link: string | null;
  /** A station camera of the site, in place of a robot. */
  camera: StationCamera | null;
}

/** What a read may be narrowed by, beside how much it answers. */
type Narrows = 'site' | 'robot' | 'joint' | 'link' | 'camera';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const quoted = (fields: readonly string[]): string => fields.map((field) => `"${field}"`).join(', ');

/** The sites the console shows, in words, for saying which there are. */
function sitesSaid(world: World): string {
  const known = world.sites().map((site) => site.id);
  return known.length === 0 ? 'no site' : known.length === 1 ? `one: ${known[0]}` : `several: ${known.join(', ')}`;
}

/** How much a call asked for, by its `detail`; the summary where it said nothing. */
export function detailAsked(asked: Record<string, unknown>): { detail: Detail } | { refused: string } {
  const detail = asked.detail ?? 'summary';
  return typeof detail === 'string' && (DETAILS as readonly string[]).includes(detail) ? { detail: detail as Detail } : { refused: DETAIL_FORM };
}

/**
 * What a read was narrowed to, from its parameters and the site beside
 * them. `takes` is which of the narrowing the read can use, and `own` the
 * fields it takes besides: a field that is neither is refused as one the
 * read does not take, with those it does. A site, a robot, a joint, a link
 * or a camera that is not there is refused with what there is. A robot or a
 * camera is one of the site named, or of the first where none is; a joint
 * and a link are the robot's named.
 */
export function scopeAsked(
  method: string,
  params: unknown,
  world: World,
  site: string | undefined,
  takes: readonly Narrows[],
  own: readonly string[] = [],
): Scope | { refused: string } {
  const asked = isRecord(params) ? params : {};
  const fields = [...takes, 'detail', ...own];
  const among = 'site' in asked;
  const unknown = [...Object.keys(asked).filter((field) => field !== 'site' && !fields.includes(field)), ...((site !== undefined || among) && !takes.includes('site') ? ['site'] : [])];
  if (unknown.length > 0) {
    return { refused: `"${method}" takes ${quoted(fields)}; not ${quoted(unknown)}` };
  }
  if (among) {
    return { refused: `a call's site is said beside its parameters, not among them: { "method": "${method}", "params": { … }, "site": ${JSON.stringify(asked.site)} }` };
  }
  const detail = detailAsked(asked);
  if ('refused' in detail) {
    return detail;
  }
  const named = site === undefined ? null : world.site(site);
  if (site !== undefined && !named) {
    return { refused: `there is no site ${JSON.stringify(site)}; the console shows ${sitesSaid(world)}` };
  }
  for (const part of ['joint', 'link'] as const) {
    if (asked[part] !== undefined && asked.robot === undefined) {
      return { refused: `"${part}" is a ${part} of a robot: name the robot too, as "robot"` };
    }
  }
  if (asked.camera !== undefined && asked.robot !== undefined) {
    return { refused: 'a read is of a robot or of a camera: name one of them' };
  }
  const none = { link: null, camera: null };
  if (asked.robot === undefined && asked.camera === undefined) {
    return { ...detail, ...none, at: named, robot: null, joint: null };
  }
  const at = named ?? world.sites()[0];
  if (!at) {
    return { refused: `the console has no site attached, and so no ${asked.robot === undefined ? 'camera' : 'robot'}; attach a station first` };
  }
  if (asked.robot === undefined) {
    const cameras = at.station().cameras;
    const camera = stationCameraNamed(asked.camera, cameras, at.id);
    if ('problem' in camera) {
      const elsewhere = named ? [] : world.sites().filter((other) => other !== at && 'camera' in stationCameraNamed(asked.camera, other.station().cameras, other.id));
      return { refused: `${camera.problem}${elsewhere.length === 0 ? '' : `; site ${elsewhere.map((other) => other.id).join(', ')} has one called that: name the site, as "site"`}` };
    }
    return { ...detail, ...none, at, robot: null, joint: null, camera: camera.camera };
  }
  const robot = robotNamed(asked.robot, at.servos().robots(), at.id);
  if ('problem' in robot) {
    // Named in no site and found in another: said, since the fix is to name the site.
    const elsewhere = named ? [] : world.sites().filter((other) => other !== at && 'robot' in robotNamed(asked.robot, other.servos().robots(), other.id));
    const there = elsewhere.length === 0 ? '' : `; site ${elsewhere.map((other) => other.id).join(', ')} has one called that: name the site, as "site"`;
    return { refused: `${robot.problem}${there}` };
  }
  if (asked.link !== undefined) {
    const link = linkNamed(asked.link, robot.robot);
    return 'problem' in link ? { refused: link.problem } : { ...detail, ...none, at, robot: robot.robot, joint: null, link: link.link };
  }
  if (asked.joint === undefined) {
    return { ...detail, ...none, at, robot: robot.robot, joint: null };
  }
  const joint = jointNamed(asked.joint, robot.robot);
  return 'problem' in joint ? { refused: joint.problem } : { ...detail, ...none, at, robot: robot.robot, joint: joint.joint };
}

/** A site as the judgements of what is wrong need it, from the site as a call sees it. */
function seenOf(at: SiteWorld): SiteSeen {
  const servos = at.servos();
  const facts = servos.facts();
  const bench = at.bench();
  const said = bench.describe();
  const drawn = bench.drawn();
  return {
    id: at.id,
    station: servos.station(),
    frameAgeMs: servos.frameAgeMs(),
    fresh: servos.fresh(),
    queues: facts.queues,
    buses: busesOf(facts),
    robots: servos.robots(),
    drawn: drawn.robots,
    cameras: said.cameras.map((camera) => {
      const stream = drawn.streams.find((one) => one.key === camera.key);
      return {
        key: camera.key,
        label: camera.label,
        placed: camera.place !== null,
        hidden: camera.hidden,
        showing: stream?.showing ?? 'nothing',
        stream: stream && stream.state !== null ? { state: stream.state, reason: stream.reason } : null,
        undrawn: undrawn(camera),
      };
    }),
    lamps: facts.lamps,
    dogzillas: facts.dogzillas,
    notes: said.notes,
    configProblems: said.problems,
    viewCameras: at.views().cameras(),
  };
}

/** Everything that is wrong on the console, as it stands now: the one list every read narrows. */
export function wrongOn(world: World): Problem[] {
  const state = world.layout();
  return problemsOf(world.sites().map(seenOf), world.panels(), state.tree ?? state.defaultTree());
}

/**
 * What is wrong in what a read read: the list narrowed to its scope and to
 * the kinds of thing it tells of, and the words an answer ends with.
 * `where` says what the list is of. Lines name their site where the read is
 * of several.
 */
export function wrongIn(world: World, scope: Pick<Scope, 'at' | 'robot' | 'joint'> & Partial<Pick<Scope, 'camera'>>, where: string, subjects?: readonly Subject[]): { wrong: Problem[]; said: string } {
  const all = wrongOn(world);
  const camera = scope.camera;
  const by = {
    ...(scope.at ? { site: scope.at.id } : {}),
    ...(scope.at && scope.robot ? { robot: nameFor(scope.robot.key, scope.at.servos().robots()) } : {}),
    ...(scope.joint ? { joint: jointGiven(scope.joint) } : {}),
    ...(scope.at && camera
      ? { camera: nameFor(camera.key, scope.at.station().cameras), panels: world.panels().filter((panel) => panel.site === scope.at!.id && panel.key === camera.key).map((panel) => panel.name) }
      : {}),
  };
  const wrong = narrowed(all, by, subjects);
  return { wrong, said: wrongSaid(wrong, where, scope.at === null && world.sites().length > 1, all.length - wrong.length) };
}

/** Where a read looked, as the words of what is wrong say it: with a joint, a robot or a camera, or `what` the read is about of the site or the console ("on", "with the servos on", "on the bench of"). */
export function whereSaid(scope: Pick<Scope, 'at' | 'robot' | 'joint'> & Partial<Pick<Scope, 'camera'>>, what: string): string {
  if (scope.at && scope.camera) {
    return `with ${scope.camera.label} on site ${scope.at.id}`;
  }
  if (scope.at && scope.joint) {
    return `with ${ofRobot(scope.joint)} on site ${scope.at.id}`;
  }
  if (scope.at && scope.robot) {
    return `with ${scope.robot.label} on site ${scope.at.id}`;
  }
  return `${what} ${scope.at ? `site ${scope.at.id}` : 'the console'}`;
}

/** How old a site's readings are, in words: the station's connection is told apart from it, since a connected station can be quiet a moment. */
export function readingsSaid(servos: Pick<ServoWorld, 'frameAgeMs' | 'fresh'>): string {
  const ageMs = servos.frameAgeMs();
  return ageMs === null ? 'no frame yet' : `readings ${Math.round(ageMs)} ms old${servos.fresh() ? '' : ', not fresh enough to move from'}`;
}

/** What a robot is, in a word or two: its model, and its role where it is one of a pair. */
function whatSaid(robot: { model: string; role: string | null }): string {
  if (robot.model in DOGZILLA_LABELS) {
    return DOGZILLA_LABELS[robot.model as keyof typeof DOGZILLA_LABELS];
  }
  const model = MODELS[robot.model as BusRobotModel] as (typeof MODELS)[BusRobotModel] | undefined;
  if (!model) {
    return robot.model === 'none' ? 'no robot' : 'unknown model';
  }
  return `${model.label}${robot.role === 'leader' || robot.role === 'follower' ? ` ${robot.role}` : ''}`;
}

/** A lane as a line names it: by what it shows on the screen, or by its signal's path, which is the signal's id after its queue. Either is what a call takes the signal by. */
const laneSaid = (lane: { id: string; label?: string }): string => lane.label ?? lane.id.slice(lane.id.indexOf('#') + 1);

/** A thing in a line of several: its name, and in brackets what it is where its name does not say so already, and that it is hidden. */
const thingSaid = (name: string, what: string, hidden: boolean): string => {
  const more = [...(what === name ? [] : [what]), ...(hidden ? ['hidden'] : [])];
  return more.length === 0 ? name : `${name} (${more.join(', ')})`;
};

/** What a thermal camera's picture measures, from what the station's camera says of it; null where it is of raw values. */
export const celsiusOf = (picture: StationCamera['picture']): Celsius | null =>
  picture === null || picture.minC === null || picture.maxC === null ? null : { least: picture.minC, most: picture.maxC, centre: picture.centerC };

/**
 * What a station camera shows, in a few words: its stream, whether its frame
 * is live or recorded, and for a thermal one what its picture measures, or
 * plainly no temperatures where it is not calibrated.
 */
function cameraShows(camera: StationCamera): string {
  if (camera.stream === null) {
    return 'a stream no component shows';
  }
  const showing = `${camera.stream}, ${camera.showing === 'live' ? 'live' : camera.showing === 'recorded' ? 'a recorded frame' : 'no frame'}`;
  if (camera.stream !== 'thermal') {
    return showing;
  }
  const celsius = celsiusOf(camera.picture);
  return celsius !== null || camera.picture !== null || camera.calibrated === false ? `${showing}; ${celsiusSaid(celsius)}` : showing;
}

/**
 * `console.describe` short of everything. The summary: for each site its
 * station (connected or not, and how old its readings are), whether motion
 * is allowed, where its timeline is, its robots by label with what each is,
 * its cameras with what each shows, and its lanes; then the screen in a
 * line, and what is wrong. With a robot named, the site's line and that
 * robot's; with a camera, the site's line and that camera's. Beside the
 * words, each site by its id and its label, and `wrong`.
 */
export function consoleSummary(world: World, scope: Scope): Record<string, unknown> {
  const { wrong, said } = wrongIn(world, scope, whereSaid(scope, 'on'));
  if (scope.detail === 'problems') {
    return { words: said, wrong };
  }
  const sites = scope.at ? [scope.at] : world.sites();
  const lines: string[] = [];
  for (const at of sites) {
    const station = at.station();
    const servos = at.servos();
    const recording = station.recording;
    const timeline = recording.follow ? 'live' : `paused${recording.cursorMs === null ? '' : ` at ${clockOf(onConsoleClock(recording.cursorMs, recording.clockOffsetMs ?? 0))}`}`;
    lines.push(`site ${at.id} (${at.label}): station ${servos.station()}; ${readingsSaid(servos)}; motion ${servos.allowed() ? 'allowed' : 'off'}; timeline ${timeline}`);
    const robots = scope.robot ? station.robots.filter((robot) => robot.key === scope.robot!.key) : station.robots;
    if (!scope.camera) {
      lines.push(`  robots: ${robots.map((robot) => thingSaid(nameFor(robot.key, station.robots), whatSaid(robot), robot.hidden)).join(', ') || 'none'}`);
    }
    if (scope.robot) {
      continue;
    }
    const cameras = station.cameras.filter((camera) => !scope.camera || camera.key === scope.camera.key).map((camera) => thingSaid(nameFor(camera.key, station.cameras), cameraShows(camera), camera.hidden));
    if (scope.camera) {
      lines.push(`  camera: ${cameras.join(', ')}`);
      continue;
    }
    lines.push(`  cameras: ${cameras.join(', ') || 'none'}`);
    // A station's Wi-Fi lamps, where it has any: most have none, and say nothing of them.
    const lamps = servos.facts().lamps;
    if (lamps.length > 0) {
      lines.push(`  Wi-Fi lamps: ${lamps.map((lamp) => `${lamp.address} (${lamp.online ? '' : 'not reached; last read '}${lamp.light ? `light ${lightSaid(lamp.light)}` : 'light not read yet'})`).join(', ')}`);
    }
    lines.push(`  lanes${station.lanesAutomatic ? ", the console's choice" : ''}: ${station.lanes.map(laneSaid).join(', ') || 'none'}`);
  }
  if (sites.length === 0) {
    lines.push('The console shows no site: sites.add attaches a station.');
  }
  if (!scope.robot && !scope.camera) {
    const { w, h } = world.window();
    const panels = world.panels().filter((panel) => !scope.at || panel.site === scope.at.id);
    lines.push(`screen: ${w} × ${h}, ${world.layout().tree === null ? 'the tree made from what is connected' : 'a tree that was set'}, ${panels.length} panel${panels.length === 1 ? '' : 's'}${scope.at ? ' of this site' : ''}`);
  }
  return { words: [...lines, said].join('\n'), sites: sites.map((at) => ({ id: at.id, label: at.label })), wrong };
}

/** The panel a component of the tree is, among the screen's. */
const panelOf = (panels: readonly Panel[], site: string | undefined, found: { kind: string; key?: string }): Panel | undefined =>
  panels.find((panel) => panel.site === site && panel.kind === found.kind && panel.key === found.key);

/**
 * The tree's line drawing with each panel told beside its line: the title
 * it shows, why it shows nothing where it shows nothing, and what it holds
 * and does not show. A component the
 * tree names a second time is said to be, since the first is the one shown.
 * With a site, only that site's panels and the splits they are in.
 */
function sketchSaid(world: World, panels: readonly Panel[], site: string | null): string[] {
  const state = world.layout();
  const { w, h } = world.window();
  const tree = state.tree ?? state.defaultTree();
  const sketch = sketchLayout(w, h, tree);
  const components = componentsOf(tree);
  const first = world.sites()[0]?.id;
  // A component's line ends with the size it was given; a split's line has none.
  const isPanel = (line: string): boolean => /\[\d+ × \d+\]$/.test(line);
  if (sketch.filter(isPanel).length !== components.length) {
    return sketch;
  }
  const told = new Set<Panel>();
  let next = 0;
  const lines = sketch.map((line) => {
    if (!isPanel(line)) {
      return { line, site: null as string | null | undefined };
    }
    const found = components[next]!;
    next += 1;
    const at = found.site ?? first;
    const panel = panelOf(panels, at, found);
    if (!panel) {
      return { line, site: at };
    }
    if (told.has(panel)) {
      return { line: `${line}  named twice: the first is the one shown`, site: at };
    }
    told.add(panel);
    const less = panel.short === undefined ? '' : `  shows less than it holds: ${panel.short}`;
    return { line: `${line}${panel.title === undefined ? '' : `  "${panel.title}"`}${panel.empty === null ? '' : `  shows nothing: ${panel.empty}`}${less}`, site: at };
  });
  if (site === null) {
    return lines.map((each) => each.line);
  }
  // A split is kept where a panel of the site comes under it: after it, and deeper, before any line as shallow.
  const depth = (line: string): number => line.length - line.trimStart().length;
  return lines
    .filter((each, index) => {
      if (each.site !== null) {
        return each.site === site;
      }
      for (let below = index + 1; below < lines.length && depth(lines[below]!.line) > depth(each.line); below += 1) {
        if (lines[below]!.site === site) {
          return true;
        }
      }
      return false;
    })
    .map((each) => each.line);
}

/**
 * `layout.get` short of everything. The summary: the tree's line drawing,
 * each panel by its name with the share it asked for, the size it was
 * given and the title it shows, and for a panel that shows nothing, why;
 * then what is wrong on the screen. Beside the words, whether the tree is
 * the one made from what is connected, and `wrong`.
 */
export function layoutSummary(world: World, scope: Scope): Record<string, unknown> {
  const { wrong, said } = wrongIn(world, scope, scope.at ? `on the screen for site ${scope.at.id}` : 'on the screen', ['panel']);
  if (scope.detail === 'problems') {
    return { words: said, wrong };
  }
  const { w, h } = world.window();
  const made = world.layout().tree === null;
  const head = `${made ? 'The tree made from what is connected' : 'The tree as it was set'}, in a window ${w} × ${h}${scope.at ? `; the panels of site ${scope.at.id}` : ''}:`;
  const lines = sketchSaid(world, world.panels(), scope.at?.id ?? null);
  return { words: [head, ...(lines.length > 0 ? lines : ['  none: the tree places no component of it']), said].join('\n'), default: made, wrong };
}

/** The first sentence of what a kind shows: enough to tell it from the others. */
const firstSentence = (text: string): string => {
  const end = text.indexOf('. ');
  return end < 0 ? text.replace(/\.$/, '') : text.slice(0, end);
};

/**
 * `library.list` short of everything. The summary: each kind by its name,
 * what its key names and what it shows in a sentence, a line each; then the
 * parts a kind made on the way is built of, the orbit's presets and
 * viewpoints, and the shots and framings, by name. The library is the
 * console's own and nothing in it is judged, so nothing is wrong in it.
 */
export function librarySummary(world: World, detail: Detail): Record<string, unknown> {
  // The library is no site's: no problem is its own, whatever is wrong elsewhere.
  const said = wrongSaid([], 'in the library', false, wrongOn(world).length);
  if (detail === 'problems') {
    return { words: said, wrong: [] };
  }
  const lines = [
    'Kinds a tree places, each by its name:',
    ...library().map((kind) => `  ${kind.name}${kind.keyed ? `, keyed by a ${kind.keyed}` : ''}${kind.parts ? ', made on the way' : ''}: ${firstSentence(kind.what)}`),
    `Parts a kind made on the way is built of (component.define): ${PARTS.join(', ')}`,
    `Orbit presets (views.camera): ${Object.keys(ORBIT_PRESETS).join(', ')}; "${DEFAULT_ORBIT_PRESET}" where none is said. Viewpoints: ${Object.keys(VIEWPOINTS).join(', ')}`,
    `Shots (views.camera): ${SHOT_NAMES.join(', ')}. Framings: ${Object.keys(FRAMINGS).join(', ')}`,
  ];
  return { words: [...lines, said].join('\n'), wrong: [] };
}

/** A thing's place in a line of the bench: where it is and which way it is turned, with a robot it is on by its label. */
function placeLine(bench: BenchForAgent, place: Place): string {
  return placeWords(place, (key) => bench.robots.find((robot) => robot.key === key)?.label ?? key);
}

/**
 * Which way a placed camera looks, in words after where it is: on the bench
 * and, for one on a robot, in that robot's own words as it stands now. A
 * camera on the bench facing along one of its axes has said so where it is,
 * and is not said twice.
 */
function facingWords(place: Place, facing: Facing): string {
  if ('why' in facing) {
    return `; which way it looks on the bench is not known: ${facing.why}`;
  }
  if (facing.robot === null) {
    const front = [place.front.x, place.front.y, place.front.z].map(Math.abs);
    return Math.max(...front) > 0.9998 ? '' : `; it looks ${facing.said}`;
  }
  return `; it looks ${facing.said} (to ${facing.robot.label}: ${facing.robot.said})`;
}

/**
 * The lines that say where each thing of a bench is: a robot or a camera a
 * line, a camera with which way it looks (`facing`, for the robots as they
 * are drawn now), and which robot drives which. A robot named has its own
 * line, and the cameras on it.
 */
function benchLines(bench: BenchForAgent, robot: NamedRobot | null, facing: (place: Place) => Facing): string[] {
  const robots = robot ? bench.robots.filter((one) => one.key === robot.key) : bench.robots;
  const cameras = robot ? bench.cameras.filter((camera) => camera.place?.on === robot.key) : bench.cameras;
  const nameOf = (key: string): string => nameFor(key, bench.robots);
  return [
    ...robots.map((one) => {
      const name = nameFor(one.key, bench.robots);
      return `  ${name}: ${whatSaid(one) === name ? '' : `${whatSaid(one)}; `}${placeLine(bench, one.place)}${one.hidden ? '; hidden' : ''}`;
    }),
    ...cameras.map(
      (camera) =>
        `  ${nameFor(camera.key, bench.cameras)}: ${camera.stream ?? 'a stream no component shows'}; ${camera.place ? `${placeLine(bench, camera.place)}${facingWords(camera.place, facing(camera.place))}` : 'nowhere anything says: shown live, and not on the bench'}${camera.hidden ? '; hidden' : ''}`,
    ),
    ...bench.links.filter((link) => !robot || link.from === robot.key || link.to === robot.key).map((link) => `  ${nameOf(link.from)} drives ${nameOf(link.to)}`),
  ];
}

/**
 * `bench.describe` short of everything. The summary: where each thing of
 * the site's bench is, in words, a line a robot and a line a camera, a
 * placed camera with which way it looks, and which robot drives which; then
 * what is wrong on the bench. With a robot named, that robot's line, the
 * cameras on it and the names of its links, from the base out. Beside the
 * words, the site and `wrong`.
 */
export function benchSummary(world: World, at: SiteWorld, scope: Scope): Record<string, unknown> {
  const { wrong, said } = wrongIn(world, { ...scope, at }, whereSaid({ ...scope, at }, 'on the bench of'), ['robot', 'camera']);
  if (scope.detail === 'problems') {
    return { words: said, site: at.id, wrong };
  }
  const bench = at.bench().describe();
  const links = scope.robot?.device?.links ?? [];
  const lines = [...benchLines(bench, scope.robot, placedFacing(at.bench().drawn().robots)), ...(links.length > 0 ? [`  links of ${scope.robot!.label}, from the base out: ${links.join(', ')}`] : [])];
  const head = `The bench of site ${at.id}, in its own frame (x to the operator's right, y up, z towards the operator):`;
  return { words: [head, ...(lines.length > 0 ? lines : ['  nothing is on it']), said].join('\n'), site: at.id, wrong };
}

const metres = (value: number): string => `${value.toFixed(3)} m`;
const vectorSaid = (point: Point): string => `(${point.x.toFixed(3)}, ${point.y.toFixed(3)}, ${point.z.toFixed(3)})`;

/**
 * `bench.describe` of one link of a robot: where its frame's origin is on
 * the bench and where its axes point, as unit vectors, in the bench's words
 * and in the robot's own, at the pose the robot is drawn in now; then what
 * is wrong with the robot. In full, the frame beside the words.
 */
export function linkSummary(world: World, at: SiteWorld, scope: Scope): Record<string, unknown> {
  const { wrong, said } = wrongIn(world, { ...scope, at }, whereSaid({ ...scope, at }, 'on the bench of'), ['robot']);
  if (scope.detail === 'problems') {
    return { words: said, site: at.id, wrong };
  }
  const robot = scope.robot!;
  const name = nameFor(robot.key, at.servos().robots());
  const frame = linkFrameOf(at.bench().drawn().robots, robot.key, scope.link!);
  if ('why' in frame) {
    return { words: [`${name}'s link ${scope.link}: where it is is not known: ${frame.why}`, said].join('\n'), site: at.id, wrong };
  }
  const words = [
    `${name}'s link ${frame.link}, as ${name} is drawn now, in the bench's frame (x to the operator's right, y up, z towards the operator):`,
    `  origin at x ${metres(frame.at.x)}, y ${metres(frame.at.y)}, z ${metres(frame.at.z)}`,
    `  axes: x ${vectorSaid(frame.x)}, y ${vectorSaid(frame.y)}, z ${vectorSaid(frame.z)}`,
    `  on the bench: ${frame.said}`,
    `  to ${name}: ${frame.robotSaid}`,
    said,
  ].join('\n');
  return { words, ...(scope.detail === 'full' ? { frame } : {}), site: at.id, wrong };
}

/** A robot's link frames in words: a line a link, from the base outwards; or why the console cannot say where they are. */
function framesLines(label: string, frames: RobotFrames): string[] {
  if ('why' in frames) {
    return [`  ${label}: no link frames: ${frames.why}`];
  }
  return [`  ${label}:`, ...frames.links.map((link) => `    ${link.link}: origin at x ${metres(link.at.x)}, y ${metres(link.at.y)}, z ${metres(link.at.z)}; ${link.said}`)];
}

/**
 * `bench.describe` in full: the bench as it always answered, and for each
 * robot where every link of it is and which way the link's axes point, in
 * the bench's own frame, at the pose the robot is drawn in now (`frames`
 * beside each robot, and a line a link in the words). A robot the console
 * cannot place is given why in their place. Each placed camera has which way
 * it looks beside where it is (`faces`, and a line a camera in the words),
 * on the bench and in the words of a robot it is on. With a robot named,
 * that robot alone, with what is on it and what it drives.
 */
export function benchFull(at: SiteWorld, scope: Scope): Record<string, unknown> {
  const bench = at.bench().describe();
  const drawn = at.bench().drawn().robots;
  const frames = linkFrames(drawn);
  const facing = placedFacing(drawn);
  const only = scope.robot;
  const robots = (only ? bench.robots.filter((robot) => robot.key === only.key) : bench.robots).map((robot) => ({
    ...robot,
    frames: frames.get(robot.key) ?? { why: `the console draws no robot ${robot.label}` },
  }));
  const cameras = (only ? bench.cameras.filter((camera) => camera.place?.on === only.key) : bench.cameras).map((camera) => (camera.place ? { ...camera, faces: facing(camera.place) } : camera));
  const framesSaid = [
    'Link frames, at the pose each robot is drawn in now; in the bench\'s frame, x to the operator\'s right, y up, z towards the operator:',
    ...robots.flatMap((robot) => framesLines(nameFor(robot.key, bench.robots), robot.frames)),
  ];
  const placed = cameras.flatMap((camera) => ('faces' in camera ? [{ name: nameFor(camera.key, bench.cameras), faces: camera.faces }] : []));
  const facesSaid =
    placed.length === 0
      ? []
      : [
          '',
          'Which way each placed camera looks, as the robots stand now:',
          ...placed.map(({ name, faces }) => `  ${name}: ${'why' in faces ? `not known: ${faces.why}` : `${faces.said}${faces.robot ? ` (to ${faces.robot.label}: ${faces.robot.said})` : ''}`}`),
        ];
  if (!only) {
    return { ...bench, words: robots.length > 0 ? `${bench.words}\n\n${[...framesSaid, ...facesSaid].join('\n')}` : [bench.words, ...facesSaid].join('\n'), robots, cameras, site: at.id };
  }
  return {
    ...bench,
    words: [`The bench of site ${at.id}, as far as it is about ${only.label}:`, ...benchLines(bench, only, facing), '', ...framesSaid, ...facesSaid].join('\n'),
    robots,
    cameras,
    links: bench.links.filter((link) => link.from === only.key || link.to === only.key),
    notes: bench.notes.filter((note) => note.about === only.key),
    site: at.id,
  };
}
