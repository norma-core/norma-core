/**
 * What is wrong on the console, gathered in one place: one list, each
 * problem a sentence with what it is about named as a read names it (its
 * site, and its robot, joint, camera or panel), so that an agent which reads
 * the list can read exactly that thing next.
 *
 * Nothing is judged here that the console does not judge already. A station
 * that is not connected and readings gone stale are the session's own word
 * (`status`, `fresh`); a servo's troubles are what keeps a move from it
 * (`motorTroubles`: its fault flags, its voltage floor, heat, current, an
 * uncalibrated range, an old reading); the bench's are its notes that cannot
 * be right or probably are not, and what was wrong in the configuration kept
 * for it; a robot not drawn is told by how far the console got reading it; a
 * camera by what its stream says of itself and by whether anything places
 * it; a panel by whether the scene draws anything in it; a bench view by
 * what the frustums it is asked for come to; a site by whether the tree
 * places any of it. No threshold is kept here.
 *
 * Nothing here reads the console: each function takes plain data its caller
 * holds. Every read narrows the same list (`narrowed`), so `problems` on a
 * narrower read is that list narrowed and never another judgement.
 */

import { dogzillaKey } from '../bench/document.ts';
import { queueNames, undecodableSaid, type BusFacts, type DogzillaFacts, type LampFacts, type MotorFacts, type QueueFacts } from '../bench/facts.ts';
import { MOTION, motorTroubles, voltageFloorDecivolts, type MotorTroubleKind } from '../bench/motion.ts';
import { dogzillaPose } from '../robot/dogzilla.ts';
import { panelSaid, type Panel } from '../console/panels.ts';
import { asksFrustums, benchViewsOf, frustumsOf } from '../layout/frustums.ts';
import { componentsOf, panelName, type LayoutNode } from '../layout/tree.ts';
import { DEFAULT_VIEW } from '../layout/views.ts';
import { jointGiven, jointOfMotor, nameFor, ofRobot, robotOfBus, type Labelled, type NamedRobot } from './names.ts';

/** One thing that is wrong: what it is about, as a read names it, and the sentence. */
export interface Problem {
  /** The site it is on, by its id. */
  site: string;
  /** The robot it is about, by the name a call takes it by: its label, or its key where another has the same label. */
  robot?: string;
  /** The joint of that robot it is about: its name in the robot's description, or its number, counted from 1 at the base, where it has none. */
  joint?: string | number;
  /** The station camera it is about, by its label, or its key where another has the same label. */
  camera?: string;
  /** The Wi-Fi lamp it is about, by its address. */
  lamp?: string;
  /** The panel it is about, as the line drawing names it: its kind, and its key where it has one. */
  panel?: string;
  said: string;
}

/** What a problem is about beyond its site, the narrowest thing it names; a problem that names none is the site's own. */
export type Subject = 'robot' | 'joint' | 'camera' | 'lamp' | 'panel';

const subjectOf = (problem: Problem): Subject | null =>
  problem.joint !== undefined ? 'joint' : problem.robot !== undefined ? 'robot' : problem.camera !== undefined ? 'camera' : problem.lamp !== undefined ? 'lamp' : problem.panel !== undefined ? 'panel' : null;

/** A robot of a site as the console draws it, as far as judging it needs. */
export interface RobotSeen extends Labelled {
  hidden: boolean;
  /** Why the console does not draw it whole, in words; null where it is drawn, and where the console has no description to draw it from. */
  waiting: string | null;
}

/** A station camera of a site, as far as judging it needs. */
export interface CameraSeen extends Labelled {
  /** Whether anything says where it is on the bench. */
  placed: boolean;
  hidden: boolean;
  /** Whether its picture is of live frames, of a recorded one, or there is none. */
  showing: 'live' | 'recorded' | 'nothing';
  /** What its stream says of itself, and why where it gives a reason; null where no stream of it runs. */
  stream: { state: string; reason: string | null } | null;
  /** Why the bench does not draw it, in words, where it does not; a frustum is drawn from where its camera is drawn. Taken as drawn where not said. */
  undrawn?: string | null;
}

/** One site as its judgements need it: everything here is what the console already holds of it. */
export interface SiteSeen {
  id: string;
  /** The station's own connection, as the console sees it. */
  station: string;
  /** How long ago the station's newest frame arrived, in milliseconds; null before one has. */
  frameAgeMs: number | null;
  /** Whether its readings arrived recently enough to move a joint from, as the session judges it. */
  fresh: boolean;
  /** The queues of the station's latest frame, and what became of each one's payload. */
  queues: readonly QueueFacts[];
  /** The servo buses of the latest frame. */
  buses: readonly BusFacts[];
  /** The bench's robots as their joints are named. */
  robots: readonly NamedRobot[];
  /** How far the console has got drawing each of them. */
  drawn: readonly RobotSeen[];
  cameras: readonly CameraSeen[];
  /** The station's Wi-Fi lamps as the latest frame reads them; none where not said. */
  lamps?: readonly LampFacts[];
  /** The station's DOGZILLA robots as the latest frame reads them; none where not said. */
  dogzillas?: readonly DogzillaFacts[];
  /** What the bench says of itself (`ResolvedBench.notes`). */
  notes: readonly { level: string; about: string; text: string }[];
  /** What was wrong in the configuration kept for the bench. */
  configProblems: readonly string[];
  /** Its view cameras by name, each with the station camera it stands at where it stands at one; none where not said. */
  viewCameras?: readonly { name: string; through?: string }[];
}

/**
 * The troubles a whole bus shares, said once of its robot: a bus that sags
 * or a robot never calibrated is one problem, not one a servo. Each says the
 * trouble of all the motors together; a kind that is not here is a single
 * servo's, and is said of each.
 */
const SHARED: Partial<Record<MotorTroubleKind, (motors: readonly MotorFacts[]) => string>> = {
  'no reading': (motors) => `the station has no reading for any of its ${motors.length} servos`,
  'no range': (motors) => `none of its ${motors.length} servos has a calibrated range; the console will not guess where they may go`,
  voltage: (motors) => {
    const lowest = motors.reduce((least, motor) => (motor.live!.voltageDecivolts < least.live!.voltageDecivolts ? motor : least));
    return `all ${motors.length} of its servos read below their voltage floor: the lowest ${(lowest.live!.voltageDecivolts / 10).toFixed(1)} V, its floor ${(voltageFloorDecivolts(lowest.live!) / 10).toFixed(1)} V`;
  },
  'old reading': (motors) => `the readings of all ${motors.length} of its servos are old: the oldest ${Math.round(Math.max(...motors.map((motor) => motor.ageMs ?? 0)))} ms`,
};

/**
 * What is wrong with the servos of one bus: each servo's troubles as a move
 * judges them, in one sentence a joint, and what every servo of the bus
 * shares said once of its robot. A servo that draws current while it moves
 * is not judged for it: the guard is of a servo at rest, and says so.
 */
function servoProblems(site: string, bus: BusFacts, robots: readonly NamedRobot[]): Problem[] {
  const robot = robotOfBus(bus.key, robots);
  const about = robot ? { robot: nameFor(robot.key, robots) } : {};
  const judged = bus.motors.map((motor) => ({ motor, troubles: motorTroubles(motor).filter((trouble) => !(trouble.kind === 'current' && motor.live?.moving)) }));
  const problems: Problem[] = [];
  const shared = new Set<MotorTroubleKind>();
  if (judged.length > 1) {
    for (const [kind, words] of Object.entries(SHARED) as [MotorTroubleKind, (motors: readonly MotorFacts[]) => string][]) {
      if (judged.every((each) => each.troubles.some((trouble) => trouble.kind === kind))) {
        shared.add(kind);
        problems.push({ site, ...about, said: `${robot ? robot.label : `bus ${bus.key}`}: ${words(bus.motors)}` });
      }
    }
  }
  for (const { motor, troubles } of judged) {
    const own = troubles.filter((trouble) => !shared.has(trouble.kind));
    if (own.length === 0) {
      continue;
    }
    const joint = robot ? jointOfMotor(motor.id, robot) : null;
    const subject = joint ? ofRobot(joint) : robot ? `${robot.label}'s motor ${motor.id}` : `bus ${bus.key}, motor ${motor.id}`;
    problems.push({ site, ...about, ...(joint ? { joint: jointGiven(joint) } : {}), said: `${subject}: ${own.map((trouble) => trouble.said).join('; ')}` });
  }
  return problems;
}

/**
 * What is wrong with one DOGZILLA: its driver reports it disconnected, its
 * readings have gone stale, or an angle reads outside its description's
 * limits (and is drawn clamped). A model without a description is already a
 * warn note from `resolveBench`. Battery has no threshold here: the driver
 * judges none, so neither does the console.
 */
function dogzillaProblems(site: string, dogzilla: DogzillaFacts, robots: readonly NamedRobot[]): Problem[] {
  const key = dogzillaKey(dogzilla);
  const robot = robots.find((one) => one.key === key);
  const label = robot ? robot.label : key;
  const about = { site, robot: robot ? nameFor(robot.key, robots) : key };
  const problems: Problem[] = [];
  if (!dogzilla.connected) {
    problems.push({ ...about, said: `${label}: its driver reports it disconnected; what is told of it is as it was last read` });
  } else if (dogzilla.ageMs !== null && dogzilla.ageMs > MOTION.oldestReadingMs) {
    problems.push({ ...about, said: `${label}: its readings are ${Math.round(dogzilla.ageMs)} ms old, gone stale` });
  }
  if (robot?.joints && dogzilla.angles.length > 0) {
    const { outOfLimits } = dogzillaPose(dogzilla.angles, robot.joints);
    for (const out of outOfLimits) {
      const joint = out.servo.joint ?? out.servo.label;
      const valDeg = ((out.jointRad * 180) / Math.PI).toFixed(1);
      const lowDeg = ((out.lowerRad * 180) / Math.PI).toFixed(1);
      const highDeg = ((out.upperRad * 180) / Math.PI).toFixed(1);
      problems.push({
        ...about,
        joint,
        said: `${label}'s ${joint}: its angle (${valDeg}°) is outside the description's limits (${lowDeg}° to ${highDeg}°), and is drawn at the limit`,
      });
    }
  }
  return problems;
}

/**
 * What is wrong on one site, the gravest first: its station, its readings,
 * its queues, its bench, then each robot and its servos, its DOGZILLAs, its
 * cameras, and its Wi-Fi lamps.
 * `shows` says whether a panel of the screen shows a camera, by its key: a
 * camera no panel shows has no picture to miss.
 */
export function siteProblems(seen: SiteSeen, shows: (camera: string) => boolean = () => false): Problem[] {
  const site = seen.id;
  const problems: Problem[] = [];
  if (seen.station !== 'connected') {
    problems.push({ site, said: `the station is not connected (${seen.station}): what is told of it is as the console last heard it` });
  } else if (!seen.fresh) {
    problems.push({
      site,
      said: seen.frameAgeMs === null ? 'the station is connected and has sent no frame yet' : `the station's readings are ${Math.round(seen.frameAgeMs)} ms old: not fresh enough to move a joint from`,
    });
  }
  const queues = seen.queues.map((queue) => queue.id);
  const name = queueNames(queues);
  for (const queue of seen.queues) {
    if (queue.state === 'failed') {
      problems.push({ site, said: `the station's queue ${name(queue.id)} (${queue.type}) could not be read${queue.error ? `: ${queue.error}` : ''}` });
    }
  }
  // The screen says these too, in the same words: a station may send queues of a kind no decoder here knows, and what
  // they carry is not shown anywhere. One line for them all, each by its name and its type.
  const undecodable = seen.queues.filter((queue) => queue.state === 'undecodable');
  if (undecodable.length > 0) {
    problems.push({ site, said: `the station's ${undecodableSaid(undecodable, queues)}` });
  }
  for (const problem of seen.configProblems) {
    problems.push({ site, said: `the configuration kept for the bench: ${problem}` });
  }
  // What the bench says cannot be right, or probably is not; what it only assumed is no problem.
  for (const note of seen.notes) {
    if (note.level !== 'warn' && note.level !== 'error') {
      continue;
    }
    const robot = seen.robots.find((one) => one.key === note.about);
    const camera = seen.cameras.find((one) => one.key === note.about);
    const thing = robot ?? camera;
    // A note about a thing says it by its label where the bench knows it; one that does not is given what it is about.
    const said = note.about === 'bench' || (thing && note.text.includes(thing.label)) ? note.text : `${thing?.label ?? note.about}: ${note.text}`;
    problems.push({ site, ...(robot ? { robot: nameFor(robot.key, seen.robots) } : camera ? { camera: nameFor(camera.key, seen.cameras) } : {}), said });
  }
  for (const robot of seen.drawn) {
    if (!robot.hidden && robot.waiting !== null) {
      problems.push({ site, robot: nameFor(robot.key, seen.drawn), said: `${robot.label} is not drawn: ${robot.waiting}` });
    }
  }
  for (const bus of seen.buses) {
    problems.push(...servoProblems(site, bus, seen.robots));
  }
  for (const dogzilla of seen.dogzillas ?? []) {
    problems.push(...dogzillaProblems(site, dogzilla, seen.robots));
  }
  for (const camera of seen.cameras) {
    if (camera.hidden) {
      continue;
    }
    const about = { site, camera: nameFor(camera.key, seen.cameras) };
    if (!camera.placed) {
      problems.push({ ...about, said: `nothing says where ${camera.label} is: it is shown live, and is not on the bench` });
    }
    if (shows(camera.key) && camera.showing === 'nothing') {
      const stream = camera.stream;
      problems.push({ ...about, said: `${camera.label} shows no frame: ${stream ? `its stream is ${stream.state}${stream.reason ? ` (${stream.reason})` : ''}` : 'no stream of it runs yet'}` });
    }
  }
  // A lamp the station could not reach is told as it was last read, and takes no command.
  for (const lamp of seen.lamps ?? []) {
    if (!lamp.online) {
      problems.push({ site, lamp: lamp.address, said: `the station cannot reach Wi-Fi lamp ${lamp.address}${lamp.error ? ` (${lamp.error})` : ''}: what is told of it is as it was last read` });
    } else if (lamp.light && !lamp.light.ok) {
      problems.push({ site, lamp: lamp.address, said: `Wi-Fi lamp ${lamp.address} says its light does not work` });
    }
  }
  return problems;
}

/** The sites a tree places nothing in, where the console shows several: a tree that forgets a site leaves it off the screen. */
export function sitesPlacedNowhere(tree: LayoutNode, sites: readonly string[]): string[] {
  if (sites.length <= 1) {
    return [];
  }
  const named = new Set(componentsOf(tree).map((found) => found.site));
  if (named.has(undefined)) {
    named.add(sites[0]);
  }
  return sites.filter((site) => !named.has(site));
}

/** The sentence of a panel that shows less than it holds, as what is wrong says it and a receipt does. */
export const shortSaid = (panel: Panel): string => `panel ${panelSaid(panel)} shows less than it holds: ${panel.short}`;

/**
 * What is wrong on the screen: each panel the scene draws nothing in, with
 * why; each that shows less than it holds (`Panel.short`: too small for its
 * kind, or lanes it does not draw), with both sizes; and each site the tree
 * places nowhere.
 */
export function screenProblems(panels: readonly Panel[], tree: LayoutNode, sites: readonly string[]): Problem[] {
  return [
    ...panels.filter((panel) => panel.empty !== null).map((panel) => ({ site: panel.site, panel: panel.name, said: `panel ${panelSaid(panel)} shows nothing: ${panel.empty}` })),
    ...panels.filter((panel) => panel.short !== undefined).map((panel) => ({ site: panel.site, panel: panel.name, said: shortSaid(panel) })),
    ...sitesPlacedNowhere(tree, sites).map((site) => ({ site, said: `the tree places none of its components: they are placed with ${JSON.stringify({ site })}` })),
  ];
}

/**
 * The frustums a site's bench views are asked for and do not draw, each with
 * why, as `layout/frustums.ts` works out what a view's frustums come to. A
 * tree keeps what was said of a view whatever it comes to, so that a frustum
 * asked for draws nothing is a thing wrong with the view's panel, for as
 * long as it is so: an agent told only that the option was set took the
 * empty view for a fault of the drawing.
 */
export function frustumProblems(seen: SiteSeen, tree: LayoutNode, first: string | undefined): Problem[] {
  const views = benchViewsOf(tree, seen.id, first);
  if (!views.some((view) => asksFrustums(view.frustums))) {
    return [];
  }
  const site = {
    id: seen.id,
    views,
    cameras: seen.viewCameras ?? [],
    stations: seen.cameras.map((camera) => ({ key: camera.key, label: camera.label, undrawn: camera.undrawn ?? null })),
  };
  return views.flatMap((view) =>
    frustumsOf(view.view, site).undrawn.map((one) => ({
      site: seen.id,
      panel: panelName({ kind: 'bench', ...(view.view === DEFAULT_VIEW ? {} : { key: view.view }) }),
      said: `view ${view.view} draws no frustum for ${JSON.stringify(one.asked)}: ${one.why}`,
    })),
  );
}

/**
 * Everything that is wrong on the console: each site's own problems and the
 * screen's, a site at a time in the console's order. This is the one list;
 * a read answers it narrowed.
 */
export function problemsOf(sites: readonly SiteSeen[], panels: readonly Panel[], tree: LayoutNode): Problem[] {
  const ids = sites.map((site) => site.id);
  const screen = screenProblems(panels, tree, ids);
  const shows = (site: string) => (camera: string) => panels.some((panel) => panel.site === site && panel.key === camera && (panel.kind === 'camera' || panel.kind === 'thermal'));
  return sites.flatMap((site) => [...siteProblems(site, shows(site.id)), ...screen.filter((problem) => problem.site === site.id), ...frustumProblems(site, tree, ids[0])]);
}

/** What a read narrows the list by: a site, a robot of it, a joint of the robot, or a station camera of the site, each as a problem names it. */
export interface Narrowing {
  site?: string;
  robot?: string;
  joint?: string | number;
  camera?: string;
  /** With a camera: its panels, as a problem names a panel. */
  panels?: readonly string[];
}

/**
 * The list narrowed to what a read is about. A problem is kept where it is
 * on the way to what the read names: a site's own problem (its station is
 * away) is kept under any robot or joint of the site, and a robot's own
 * under any joint of it; another robot's, another joint's, and with a robot
 * named a camera's and a panel's, are not. With a camera named, its own
 * and its panels' are kept, and no robot's. `subjects` are the kinds of
 * thing the read tells of at all: a read of servos has nothing of a camera
 * or a panel. A site's own problems are always kept.
 */
export function narrowed(problems: readonly Problem[], by: Narrowing, subjects?: readonly Subject[]): Problem[] {
  return problems.filter((problem) => {
    if (by.site !== undefined && problem.site !== by.site) {
      return false;
    }
    const subject = subjectOf(problem);
    if (subject === null) {
      return true;
    }
    if (subjects && !subjects.includes(subject)) {
      return false;
    }
    if (by.camera !== undefined) {
      return subject === 'camera' ? problem.camera === by.camera : subject === 'panel' && (by.panels ?? []).includes(problem.panel!);
    }
    if (by.robot === undefined) {
      return true;
    }
    if (problem.robot !== by.robot) {
      return false;
    }
    return by.joint === undefined || problem.joint === undefined || problem.joint === by.joint;
  });
}

/** A problem as a line of a list: its sentence, with its site before it in brackets where the list is of several sites. */
export const problemLine = (problem: Problem, several: boolean): string => (several ? `[${problem.site}] ${problem.said}` : problem.said);

/**
 * What is wrong as an answer's words end with it: a line a problem under
 * "What is wrong", or that nothing is. `where` says what the list is of
 * ("on the console", "with Arm's servos"), and `beyond` how many more
 * problems there are outside it, which are said to be there and where to
 * read them: an agent told nothing is wrong with one robot is not told
 * nothing is wrong.
 */
export function wrongSaid(problems: readonly Problem[], where: string, several: boolean, beyond = 0): string {
  const more = beyond > 0 ? `${beyond} more ${beyond === 1 ? 'thing is' : 'things are'} wrong elsewhere: console.describe with "detail": "problems" lists ${beyond === 1 ? 'it' : 'them'}.` : '';
  if (problems.length === 0) {
    return [`Nothing is wrong ${where}.`, ...(more ? [more] : [])].join(' ');
  }
  return [`What is wrong ${where}:`, ...problems.map((problem) => `- ${problemLine(problem, several)}`), ...(more ? [more] : [])].join('\n');
}
