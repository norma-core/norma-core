/**
 * The console's half of the agent link: the station and the layout as the
 * console holds them, put where `methods.ts` can answer from, and the calls
 * that arrive over the bridge answered one by one. The renderer only
 * answers: who may ask is the main process's to decide (`electron/agent.ts`).
 * A call that says when it is to be made is the holding's to answer
 * (`held.ts`): it is made here all the same, at its moment.
 */
import type { ConsoleModel } from '../console/model.svelte.ts';
import type { SiteModel } from '../console/site.svelte.ts';
import { streamOf, typeName } from '../bench/facts.ts';
import { dogzillaBody, dogzillaPose } from '../robot/dogzilla.ts';
import { defaultTree } from '../layout/default.ts';
import { componentsOf, treeToJson } from '../layout/tree.ts';
import { DEFAULT_VIEW, cameraNameFor } from '../layout/views.ts';
import { settleOnceDrawing } from '../hud/settle.ts';
import { MAX_LANES, type StationSession } from '../session/station.svelte.ts';
import type { SignalTarget } from '../session/catalogue.ts';
import { loadWindow } from '../timeline/history.ts';
import { callAgent, consoleWait, servosOf, stamped, type AgentAnswer, type ServoWorld, type SignalWorld, type SiteWorld, type StationForAgent, type ViewWorld, type World } from './methods.ts';
import { cameraCall } from './cameras.ts';
import { dogzillaCall } from './dogzilla.ts';
import { kinematicsCall } from './kinematics.ts';
import { lampCall } from './lamps.ts';
import { servoCall } from './servos.ts';
import { signalsCall } from './signals.ts';
import { viewsCall } from './views.ts';
import { benchForAgent } from './bench.ts';
import { Holding } from './held.ts';
import { panelAsked, type Screen } from './picture.ts';
import { panelsOf, type Panel } from '../console/panels.ts';
import { qualified } from '../console/sites.ts';
import { PANEL_ASK } from '../../shared/agent-methods.ts';
import { pace } from '../console/pace.ts';

/**
 * The panels of the screen as the console last drew it: the tree's
 * components, each with the rectangle and the title the scene last built
 * gave it. A call that names a panel, to change the tree or to picture it,
 * finds it among these.
 */
function panelsOn(model: ConsoleModel): Panel[] {
  // As the scene makes the default tree: from what each site has.
  const tree = model.layout ?? defaultTree(model.sites.map((site) => ({ id: site.id, ...site.devices() })));
  // Each panel is judged where the arrangement comes to rest in the console's own size, with the lanes each site has now.
  const room = {
    width: model.viewport.w,
    height: model.viewport.h,
    lanes: (id: string): string[] => {
      const session = model.site(id)?.session;
      return session ? session.pinned.map((lane) => laneName(session, lane)) : [];
    },
  };
  return panelsOf(tree, model.screen?.placed ?? [], model.screen?.sites ?? [], model.sites.map((site) => site.id), room);
}

/** A lane as a sentence names it: by what it shows on the screen, or by its signal's path, which is its id after its queue. */
function laneName(session: StationSession, id: string): string {
  const info = session.catalogue.get(id);
  return info?.label === undefined ? id.slice(id.indexOf('#') + 1) : session.labelOf(info);
}

/** How many signals an agent is told of, the ones that move most first: the rest are in the console's list. */
const MOST_SIGNALS = 80;

/**
 * The console's sites and the layout as the console holds them. A site's
 * world is made the first time it is asked for and kept: what it answers
 * from is that site's own session and bench.
 */
export function agentWorld(model: ConsoleModel): World {
  const worlds = new Map<string, SiteWorld>();
  // The changes asked for a later moment are held on the console's own clock, and what becomes of each is noted in its log.
  const held = new Holding(model.changes);
  const worldOf = (site: SiteModel): SiteWorld => {
    const kept = worlds.get(site.id);
    if (kept) {
      return kept;
    }
    const session = site.session;
  // The robots of the bench, as the bench knows them (a servo bus each, with what was said about it), and
  // then any the console draws from a queue of joints, which the bench knows nothing of.
  const robots = (): StationForAgent['robots'] => {
    const list: StationForAgent['robots'] = session.bench.resolved.robots.map((robot) => ({
      key: robot.key,
      label: robot.label,
      model: robot.model,
      role: robot.role,
      place: robot.place,
      hidden: robot.hidden,
    }));
    for (const key of session.robots.keys()) {
      if (!list.some((robot) => robot.key === key)) {
        list.push({ key, label: key, model: 'unknown', role: null, place: null, hidden: false });
      }
    }
    return list;
  };
  // A thermal camera's stream is another stream: what it is doing is asked of that. A camera whose stream no component shows is said so, and has no picture.
  const cameras = (): StationForAgent['cameras'] =>
    session.bench.resolved.cameras.map((camera) => {
      const stream = streamOf(camera.camera);
      // A video camera's picture is a bitmap the console measures nothing of.
      const noPicture = { atMs: null, recorded: false, minC: null, maxC: null, centerC: null, avgC: null };
      if (stream === null) {
        return { key: camera.key, label: camera.label, stream: null, state: 'unshown', hidden: camera.hidden, showing: 'nothing', picture: null };
      }
      const state = stream === 'thermal' ? session.thermalStatus(camera.key)?.state : session.cameraStatus(camera.key)?.state;
      // While the timeline is paused, a thermal camera's picture is a frame as it was recorded.
      const showing = stream === 'thermal' && session.thermalHeld(camera.key) !== null ? 'recorded' : (state === 'live' ? 'live' : 'nothing');
      const drawn = stream === 'thermal' ? session.thermalPicture(camera.key) : null;
      const picture = drawn ? { atMs: drawn.atMs, recorded: drawn.recorded, minC: drawn.min, maxC: drawn.max, centerC: drawn.center, avgC: drawn.average } : stream === 'thermal' ? null : noPicture;
      // Whether a thermal camera gives temperatures at all is its stream's to say, before any picture of it is drawn.
      const calibrated = stream === 'thermal' ? { calibrated: session.thermalStatus(camera.key)?.calibrated ?? null } : {};
      return { key: camera.key, label: camera.label, stream, state: state ?? 'unknown', hidden: camera.hidden, showing, picture, ...calibrated };
    });
  const station = (): StationForAgent => {
    // The station's own signals, the ones that move most first. A servo's readings are told apart, a bus at a time: they are many, and would leave no room for these.
    const signals = session.catalogue.list().filter((signal) => signal.servo === undefined).slice(0, MOST_SIGNALS);
    const servos = servosOf(
      session.catalogue.find((signal) => signal.servo !== undefined),
      session.bench.resolved.robots.flatMap((robot) => (robot.bus !== null ? [{ key: robot.key, bus: robot.bus.key }] : [])),
    );
    // Every queue the station showed in its latest frame, by type and with what became of its payload. Before the first frame
    // there is only what the signals and the cameras name, as there was before the console had a frame to read.
    const queues = new Map<string, { type: string; state: string }>();
    for (const queue of session.bench.facts.queues) {
      queues.set(queue.id, { type: queue.type, state: queue.state });
    }
    if (queues.size === 0) {
      for (const signal of signals) {
        queues.set(signal.queueId, { type: typeName(signal.queueType), state: 'read' });
      }
      for (const servo of servos) {
        queues.set(servo.queueId, { type: 'QDT_ST3215_INFERENCE', state: 'read' });
      }
      for (const camera of session.bench.resolved.cameras) {
        queues.set(camera.camera.id, { type: camera.camera.type, state: 'read' });
      }
    }
    if (robots().some((robot) => robot.model !== 'unknown') && ![...queues.values()].some((queue) => queue.type === 'QDT_ST3215_INFERENCE')) {
      // A servo bus is read from the inference queue, whose signals are bytes the catalogue skips.
      queues.set('st3215/inference', { type: 'QDT_ST3215_INFERENCE', state: 'read' });
    }
    return {
      endpoint: session.endpoint?.label ?? '',
      queues: [...queues].map(([id, said]) => ({ id, ...said })),
      robots: robots(),
      cameras: cameras(),
      lamps: session.bench.facts.lamps.map((lamp) => ({
        lamp: lamp.address,
        online: lamp.online,
        light: lamp.light ? { mode: lamp.light.mode, color: lamp.light.color, brightness: lamp.light.brightness } : null,
      })),
      signals: signals.map((signal) => ({ id: signal.id, path: signal.path, label: signal.label, unit: signal.unit, last: signal.last, min: signal.min, max: signal.max })),
      servos,
      lanes: session.pinned.map((id) => {
        const info = session.catalogue.get(id);
        // A lane that has a name is told by what it shows on the screen: a servo's reading in the bench's words.
        return { id, ...(info?.label === undefined ? {} : { label: session.labelOf(info) }), ...(info?.unit === undefined ? {} : { unit: info.unit }) };
      }),
      lanesAutomatic: session.lanesAutomatic,
      notes: session.bench.resolved.notes.map((note) => ({ level: note.level, text: note.text })),
      recording: {
        follow: site.timeline.follow,
        window: { startMs: site.timeline.window.startMs, endMs: site.timeline.window.endMs },
        cursorMs: site.timeline.cursorMs,
        extent: site.timeline.extent ? { startMs: site.timeline.extent.startMs, endMs: site.timeline.extent.endMs } : null,
        extentKnown: site.timeline.extent !== null,
        shapeSampling: site.timeline.overview === null,
        clockOffsetMs: site.clockOffsetMs(),
      },
    };
  };
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  // What an agent may do with the site's servos: the bench's latest facts, the person's permission, and the site's own connection.
  const servoWorld: ServoWorld = {
    allowed: () => site.motionAllowed,
    station: () => session.status,
    frameAgeMs: () => session.frameAgeMs(),
    fresh: () => session.fresh(),
    facts: () => session.bench.facts,
    // A robot as the bench resolved it is one as it is named; the joints of its description are the site's to keep, from the console that drew it.
    robots: () => session.bench.resolved.robots.map((robot) => ({ ...robot, joints: site.describedJoints(robot.key) })),
    enqueue: (queueId, packets) => session.client.enqueue(queueId, packets),
    entriesAfter: (queueId, after) => session.client.history.entriesAfter(queueId, after),
    tail: (queueId, most) => session.client.history.tail(queueId, most),
    entry: (queueId, id) => session.client.history.entry(queueId, id),
    note: (text) => site.noteMotion(text),
  };
  // The site's named view cameras, and the bench views the tree gives it: the cameras are the console's, the views the tree's.
  const viewWorld: ViewWorld = {
    views: () => {
      const tree = model.layout ?? defaultTree(model.sites.map((shown) => ({ id: shown.id, ...shown.devices() })));
      const first = model.sites[0]?.id;
      return componentsOf(tree)
        .filter((component) => component.kind === 'bench' && (component.site ?? first) === site.id)
        .map((component) => {
          const view = component.key ?? DEFAULT_VIEW;
          const camera = cameraNameFor(view, component.options);
          const placed = model.regions?.placed.find(
            (entry) => entry.component.kind === 'bench' && (entry.component.site ?? first) === site.id && (entry.component.key ?? DEFAULT_VIEW) === view,
          );
          return { view, camera, rect: placed?.rect ?? null, frustums: component.options?.frustums ?? null };
        });
    },
    cameras: () => [...site.viewCameras.values()],
    setCamera: (camera) => site.setViewCamera(camera),
    removeCamera: (name) => site.removeViewCamera(name),
    fieldOf: (key) => site.fieldOf(key),
    visibility: (view, samples) => {
      const ask = model.visibility;
      if (!ask) {
        return Promise.reject(new Error('the console has no screen to look through yet'));
      }
      return ask(`${site.id}:${view}`, samples ?? 16);
    },
  };
  // The site's signals as the Signals list has them, its lanes as a person pins them there, and its recording read back
  // as the window's own history is: the index sampled once, each queue read once, each signal read as its queue is.
  const signalWorld: SignalWorld = {
    find: (test) => session.catalogue.find(test),
    lanes: () => [...session.pinned],
    room: MAX_LANES,
    automatic: () => session.lanesAutomatic,
    pin: (id) => session.pin(id),
    unpin: (id) => session.unpin(id),
    leaveToConsole: () => session.lanesToConsole(),
    extent: () => {
      const axis = site.timeline.extent;
      return axis ? { startMs: axis.startMs, endMs: axis.endMs, frameAt: (timeMs) => axis.timeToId(timeMs) } : null;
    },
    read: (ids, from, to, samples) => {
      const targets = new Map<string, SignalTarget>();
      for (const id of ids) {
        const target = session.catalogue.target(id);
        if (target) {
          targets.set(id, target);
        }
      }
      return loadWindow(session.client.history, targets, from, to, samples);
    },
  };
  const world: SiteWorld = {
    id: site.id,
    label: site.label,
    station,
    servos: () => servoWorld,
    views: () => viewWorld,
    signals: () => signalWorld,
    bench: () => ({
      // What the station said, what the console assumed, and what someone said: each told apart, so that an
      // agent knows what is its place to change.
      describe: () => benchForAgent(session.bench.resolved, session.bench.describe(), session.bench.configProblems(), model.drawnStyle),
      // As it was said, of a robot or a station camera: a thing's parts are said anew one thing at a time, and the rest kept.
      materials: (key: string) => session.bench.config.things[key]?.materials ?? session.bench.config.cameras[key]?.materials ?? {},
      // Each robot as the scene poses it, with how far the console has got drawing it; and each camera's stream as it last said of itself.
      drawn: () => ({
        robots: session.bench.resolved.robots.map((robot) => {
          const joints = site.describedJoints(robot.key);
          if (robot.dogzilla) {
            const computed = joints && robot.dogzilla.angles.length > 0 ? dogzillaPose(robot.dogzilla.angles, joints) : null;
            return {
              key: robot.key,
              label: robot.label,
              place: robot.place,
              device: robot.device,
              joints,
              pose: computed ? computed.pose : [],
              ...(computed && joints ? { body: dogzillaBody(robot.dogzilla, joints, computed.pose) } : {}),
              hidden: robot.hidden,
              waiting: site.robotWaiting(robot.key),
            };
          }
          return {
            key: robot.key,
            label: robot.label,
            place: robot.place,
            device: robot.device,
            joints,
            pose: session.robots.get(robot.key)?.joints.map((joint) => joint.positionNorm) ?? session.bench.poseOf(robot),
            hidden: robot.hidden,
            waiting: site.robotWaiting(robot.key),
          };
        }),
        streams: cameras().flatMap((camera) => {
          if (camera.stream === null) {
            return [];
          }
          const said = camera.stream === 'thermal' ? session.thermalStatus(camera.key) : session.cameraStatus(camera.key);
          return [{ key: camera.key, showing: camera.showing, state: said?.state ?? null, reason: said?.reason ?? null }];
        }),
      }),
      // Each change is drawn at once, not with the station's next frame (`benchEdited`).
      apply: (operations: unknown[]) => {
        const before = session.bench.config;
        const problems = session.bench.apply(operations);
        const changed = !same(before, session.bench.config);
        if (changed) {
          session.benchEdited();
        }
        return { problems, changed };
      },
    }),
  };
  worlds.set(site.id, world);
  return world;
  };
  return {
    sites: () => model.sites.map(worldOf),
    site: (id) => {
      const found = model.site(id);
      return found ? worldOf(found) : null;
    },
    addSite: (address) => {
      const made = model.connectSite(address);
      if ('problem' in made) {
        return { problem: made.problem };
      }
      return { site: { id: made.site.id, label: made.site.label, address: made.site.address } };
    },
    removeSite: (id) => {
      const found = model.site(id);
      if (!found) {
        return null;
      }
      model.removeSite(id);
      worlds.delete(id);
      return { id: found.id, label: found.label, address: found.address };
    },
    window: () => model.viewport,
    seek: (toMs, sites) => model.seek(toMs, sites.map((site) => model.site(site.id)!)),
    live: (sites) => model.followLive(sites.map((site) => model.site(site.id)!)),
    settle: (timeoutMs) =>
      settleOnceDrawing(() => model.settle, timeoutMs, { now: () => performance.now(), wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }),
    changes: () => model.changes,
    restore: (to) => model.restore(to),
    held: () => held,
    // The change drawn is the renderer's word, never ahead of the log's: a scene is built at a change that has been made.
    stamp: () => {
      const waiting = held.waiting().length;
      return { nowMs: model.changes.now(), change: model.changes.latest, drawn: Math.min(model.drawn.change, model.changes.latest), ...(waiting > 0 ? { waiting } : {}) };
    },
    library: () => ({ define: (value, problems) => model.defineKind(value, problems), remove: (name) => model.removeKind(name) }),
    panels: () => panelsOn(model),
    layout: () => {
      // As the console makes the default tree: from what each site has.
      return {
        tree: model.layout,
        defaultTree: () => defaultTree(model.sites.map((site) => ({ id: site.id, ...site.devices() }))),
        set: (tree) => model.setLayout(tree),
      };
    },
  };
}

/** The screen as the console last drew it, for a picture of one panel: its panels, and a station camera's frame. */
export function agentScreen(model: ConsoleModel): Screen {
  return {
    sites: () => model.sites.map((site) => site.id),
    panels: () => panelsOn(model),
    frame: async (site, key, scale, format) => {
      const ask = model.frame;
      if (!ask) {
        throw new Error('the console has no screen drawing it yet');
      }
      try {
        // A camera's stream runs where it is drawn, under its key qualified by its site.
        return await ask(qualified(site, key), scale, format);
      } catch (error) {
        // Why there is none is most often the stream's to say: it is still connecting, or it stopped.
        const session = model.site(site)?.session;
        const said = session?.cameraStatus(key) ?? session?.thermalStatus(key) ?? null;
        const stream = said === null ? '' : `; its stream is ${said.state}${said.reason ? ` (${said.reason})` : ''}`;
        throw new Error(`${error instanceof Error ? error.message : String(error)}${stream}`, { cause: error });
      }
    },
    celsius: (site, key) => {
      const picture = model.site(site)?.session.thermalPicture(key) ?? null;
      return picture === null || picture.min === null || picture.max === null ? null : { least: picture.min, most: picture.max, centre: picture.center };
    },
  };
}

/** Answers the agent link's calls from the console until what it returns is called. */
export function attachAgentLink(world: World, screen: Screen): () => void {
  const agent = window.cockpit?.agent;
  if (!agent) {
    return () => {};
  }
  const answerOf = async (method: string, params: unknown, site?: string): Promise<AgentAnswer> => {
    try {
      // A move talks to a station and waits for the joint; a lamp's light, for the lamp's answer; a camera's format, for its queue to change; a read of history
      // waits for the station; a view camera is read or set here. The rest answer at once.
      if (method === 'console.wait') {
        return await consoleWait(params, world);
      }
      // What the main process asks before a picture of one panel: no method of the link's, and answered from the screen.
      if (method === PANEL_ASK) {
        return await panelAsked(params, screen, site);
      }
      // What a call alters is the agent's change: each method that alters something makes it so where it does (`asAgent`),
      // and answers with the change's receipt.
      return method.startsWith('servos.')
        ? await servoCall(method, params, world, site)
        : method.startsWith('lamps.')
          ? await lampCall(method, params, world, site)
          : method.startsWith('cameras.')
            ? await cameraCall(method, params, world, site)
            : method.startsWith('dogzilla.')
              ? await dogzillaCall(method, params, world, site)
              : method.startsWith('kinematics.')
                ? await kinematicsCall(method, params, world, site)
                : method.startsWith('views.')
                  ? await viewsCall(method, params, world, site)
                  : method.startsWith('signals.')
                    ? await signalsCall(method, params, world, site)
                    : callAgent(method, params, world, site);
    } catch (error) {
      return { ok: false, error: { message: `the console could not answer ${method}: ${error instanceof Error ? error.message : String(error)}` } };
    }
  };
  /** Makes a call as it stands when it is made, and tells whoever waits on events what it changed. */
  const made = async (call: Pick<AgentCall, 'method' | 'params' | 'site'>): Promise<AgentAnswer> => {
    const answer = await answerOf(call.method, call.params, call.site);
    if (answer.ok && (call.method.startsWith('layout.') || call.method === 'console.restore')) {
      // Whatever changed the tree is told to whoever waits on events, with what it is now.
      const tree = world.layout().tree;
      agent.event('layout', { by: call.method, tree: tree ? treeToJson(tree) : null });
    }
    if (answer.ok && call.method.startsWith('bench.') && call.method !== 'bench.describe') {
      // The bench that changed is one site's: the one the call named, or the first.
      agent.event('bench', { by: call.method, site: world.site(call.site)?.id });
    }
    if (answer.ok && (call.method === 'signals.pin' || call.method === 'signals.unpin')) {
      // The lanes of one site changed: whoever waits on events is told which they are now.
      const at = world.site(call.site);
      agent.event('signals', { by: call.method, site: at?.id, lanes: at?.signals().lanes() ?? [] });
    }
    if (answer.ok && (call.method === 'sites.add' || call.method === 'sites.remove')) {
      // A station was attached or let go: whoever waits on events is told which sites there are now.
      agent.event('sites', { by: call.method, sites: world.sites().map((site) => site.id) });
    }
    return answer;
  };
  // A call wakes the screen while nobody sees it: it draws at full rate until a while after the answer (`console/pace.ts`).
  const stopSeen = agent.onSeen?.((seen) => pace.see(seen)) ?? (() => {});
  const stop = agent.onCall((call) => {
    const answered = pace.call();
    void (async () => {
      try {
        // Every call is answered, whatever happened in answering it: an agent left waiting learns nothing.
        // One that says when is answered by the holding: at once, and its change is made at its moment as it is made here.
        const answer = call.atMs === undefined ? await made(call) : await world.held().answer(call, () => made(call));
        // Every answer says when it is and what state it shows, as it stands once the call is answered.
        agent.reply(call.id, stamped(answer, world.stamp()));
      } finally {
        answered();
      }
    })();
  });
  return () => {
    stop();
    stopSeen();
    // Nothing says any more whether the window is seen: the console draws as it does without the link.
    pace.see(true);
    // What is held is the link's to make: with nobody answering, it is let go.
    world.held().drop();
  };
}
