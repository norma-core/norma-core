import { readFileSync } from 'node:fs';
import { drivers, type Frame } from '@normacore/station-client';
import { describe, expect, it, vi } from 'vitest';
import lamp from '../../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import type { FrameLike } from '../bench/facts.ts';
import { ChangeLog } from '../console/changes.ts';
import { ConsoleModel } from '../console/model.svelte.ts';
import { pace, WAKE_MS } from '../console/pace.ts';
import { SiteModel } from '../console/site.svelte.ts';
import { DEFAULT_THEME } from '../hud/themes.ts';
import { componentsOf, treeToJson } from '../layout/tree.ts';
import { StationSession } from '../session/station.svelte.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import type { AgentCall } from '../../shared/bridge.ts';
import { agentScreen, agentWorld, attachAgentLink } from './link.ts';
import { callAgent, type AgentAnswer } from './methods.ts';
import { angleOf, jointNamed, robotNamed } from './names.ts';

/**
 * The link's world over a console itself: what a call is answered from is
 * what the console's own site and bench hold, so what names and degrees need
 * is tried here where it is gathered, and what the console says in the
 * bench's words where it says it.
 */

/** One frame from a real station, masked: five servo buses, a lamp's among them. */
const recorded = JSON.parse(readFileSync(new URL('../bench/fixtures/five-buses.json', import.meta.url), 'utf8')) as {
  frameId: string;
  entries: Array<{ queue: string; type: string; skipped: boolean; error: string | null; data: unknown }>;
};
/** The recorded frame. Its servos report no range of their own, as that station's did not: here each is given one, from 1000 to 3000. */
function frame(): FrameLike {
  const entries = structuredClone(recorded.entries);
  for (const entry of entries) {
    for (const bus of (entry.data as { buses?: Array<{ motors: Array<{ rangeMin: number; rangeMax: number }> }> } | null)?.buses ?? []) {
      for (const motor of bus.motors) {
        motor.rangeMin = 1000;
        motor.rangeMax = 3000;
      }
    }
  }
  return {
    id: recorded.frameId,
    localStampNs: '1795977431749430149',
    entries: entries.map((entry) => ({ queueId: entry.queue, queueType: entry.type, skipped: entry.skipped, error: entry.error, data: entry.data })),
  };
}

/** The recorded frame as the session reads signals off it: each servo's table as the bytes a station sends. */
function wire(): Frame {
  const entries = structuredClone(recorded.entries).map((entry) => {
    for (const bus of (entry.data as { buses?: Array<{ motors: Array<{ state: unknown }> }> } | null)?.buses ?? []) {
      for (const motor of bus.motors) {
        motor.state = Uint8Array.from(Buffer.from(motor.state as string, 'base64'));
      }
    }
    const queueType = entry.type === 'QDT_ST3215_INFERENCE' ? drivers.QueueDataType.QDT_ST3215_INFERENCE : 0;
    return { queueId: entry.queue, queueType, ptr: new Uint8Array([1]), data: entry.data, skipped: entry.skipped, error: entry.error };
  });
  return { id: 1n, localStampNs: 1_795_977_431_749_430_149n, entries } as unknown as Frame;
}

// The station's files, as a station would serve them: the lamp's description, and a mesh of nothing for every other file.
globalThis.fetch = ((input: URL | Request | string) => {
  const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
  return Promise.resolve(new Response(path.endsWith('.urdf') ? lamp : '', { status: 200 }));
}) as typeof fetch;

/** A console of one site whose station shows the five buses, and the link's world over it. */
function consoleOf() {
  const site = new SiteModel('bench-a', 'bench-a.lan', 'ws://bench-a.lan', new StationSession(), new Timeline(vi.fn()));
  site.session.bench.noteFrame(frame());
  const model = new ConsoleModel([site], new ChangeLog());
  return { site, model, world: agentWorld(model) };
}

/** Reads the lamp's description as a console that draws it does. */
async function drawLamp(site: SiteModel): Promise<void> {
  const robot = site.session.bench.resolved.robots.find((one) => one.model === 'lamp')!;
  const entry = site.robotEntry(robot.key, robot.jointMotors.length);
  site.loadRobot(entry, new URL('http://bench-a.test/'), { description: () => undefined, mesh: () => undefined });
  await vi.waitFor(() => expect(site.describedJoints(robot.key)).not.toBeNull());
}

describe('a robot as the link sees it', () => {
  it('carries what its joints are named by, and what an angle is said from once its description has been read', async () => {
    // Catches a robot handed to the link as a key, a label and motor ids: a joint had no name there and no angle.
    const { site, world } = consoleOf();
    const robots = () => world.site()!.servos().robots();
    const shoulder = () => {
      const robot = robotNamed('lamp', robots(), 'bench-a');
      const found = 'robot' in robot ? jointNamed('shoulder', robot.robot) : robot;
      return 'joint' in found ? found.joint : null;
    };
    // Named, with its motor, its servo's range and which way it turns, before anything was drawn.
    expect(shoulder()).toMatchObject({ name: 'shoulder', number: 2, mirror: false, drive: null });
    expect(shoulder()!.range).toEqual({ min: 1000, max: 3000, calibrated: true });
    expect(angleOf(2000, shoulder()!)).toEqual({ problem: "Lamp's shoulder has no angle by the description: the console has not read where the description has it begin and end" });

    await drawLamp(site);
    const joint = shoulder()!;
    expect(joint.drive).toMatchObject({ prismatic: false });
    // The ends of the servo's range are the ends the description gives the joint.
    expect(angleOf(1000, joint)).toEqual({ degrees: expect.closeTo(35, 3) });
    expect(angleOf(3000, joint)).toEqual({ degrees: expect.closeTo(105, 3) });
  });
});

describe('the bench\'s words, where the console itself says them', () => {
  it('shows a servo\'s reading by its robot and joint in its lane, and says it so to an agent and in the log', () => {
    // Catches a lane named by its port and motor ("ttyACM1 · 2 · position") where the bench has a name for both.
    const { site, model, world } = consoleOf();
    const session = site.session;
    session.catalogue.ingest(wire());
    const robot = session.bench.resolved.robots.find((one) => one.model === 'lamp')!;
    const reading = (field: string): string =>
      session.catalogue.find((signal) => signal.servo?.bus === robot.bus!.key && signal.servo.motor === robot.jointMotors[1] && signal.servo.field === field)[0]!.id;
    const latest = () => model.changes.since().changes.at(-1)!.changed;

    expect(session.pin(reading('position'))).toBe(true);
    // The lane is its signal's id, which a call takes; the sentence beside it is what the lane shows.
    expect(latest()).toEqual([{ site: 'bench-a', lanes: [reading('position')], said: 'Lamp shoulder is pinned as a lane' }]);
    expect(site.sight(DEFAULT_THEME).lanes.map((lane) => lane.label)).toEqual(['Lamp shoulder']);
    expect(world.site()!.station().lanes).toEqual([{ id: reading('position'), label: 'Lamp shoulder', unit: 'ticks' }]);
    // What is not the position says which reading it is.
    session.pin(reading('current'));
    expect(latest()[0]!.said).toBe('Lamp shoulder · current is pinned as a lane');

    // A robot is named in a change as a call takes it, by the label the bench has for it now; and its lanes follow the bench.
    session.bench.apply([{ op: 'set', key: robot.key, change: { label: 'Desk lamp' } }]);
    expect(latest()).toEqual([{ site: 'bench-a', robot: 'Desk lamp', said: 'label is now "Desk lamp"' }]);
    expect(world.site()!.station().lanes.map((lane) => lane.label)).toEqual(['Desk lamp shoulder', 'Desk lamp shoulder · current']);
    // Two robots of one label are told apart by their keys.
    const other = session.bench.resolved.robots.find((one) => one.model !== 'lamp')!;
    session.bench.apply([{ op: 'set', key: other.key, change: { label: 'Desk lamp' } }]);
    expect(latest()).toEqual([{ site: 'bench-a', robot: other.key, said: 'label is now "Desk lamp"' }]);
  });
});

describe('the verbs, over a console itself', () => {
  /** The components of the tree the console holds, each as a call names its panel. */
  const shown = (model: ConsoleModel): string[] => componentsOf(model.layout!).map((found) => (found.key === undefined ? found.kind : `${found.kind} ${found.key}`));

  it('change the tree the console holds, beginning from the one it made of what is connected', () => {
    const { site, model, world } = consoleOf();
    const call = (method: string, params: unknown): AgentAnswer => callAgent(method, params, world);
    const robot = site.session.bench.resolved.robots.find((one) => one.model === 'lamp')!;
    // No tree was set: a verb changes the one made from what is connected (the traces over the timeline, the console
    // drawing no robot yet), and the console holds what comes of it.
    expect(model.layout).toBeNull();
    expect(call('layout.place', { kind: 'bench', beside: 'signals', side: 'above', weight: 3 })).toMatchObject({ ok: true, result: { receipt: { by: 'agent' } } });
    expect(shown(model)).toEqual(['bench', 'signals', 'timeline']);
    expect(call('layout.place', { kind: 'bench', key: 'close', options: { camera: 'main' }, beside: 'bench', side: 'right', weight: 0.5 }).ok).toBe(true);
    expect(shown(model)).toEqual(['bench', 'bench close', 'signals', 'timeline']);
    // The panel a verb made is named in the next as any other is; a robot by its label, the tree keeping its key.
    expect(call('layout.resize', { panel: 'bench close', weight: 2 }).ok).toBe(true);
    expect(JSON.stringify(treeToJson(model.layout!))).toContain('{"kind":"bench","key":"close","options":{"camera":"main"},"weight":2}');
    expect(call('layout.replace', { panel: 'bench close', withKind: 'robot', withKey: 'Lamp' }).ok).toBe(true);
    expect(shown(model)).toEqual(['bench', `robot ${robot.key}`, 'signals', 'timeline']);
    // By its label too it is found on the screen, and refused a second place there.
    expect(call('layout.place', { kind: 'robot', key: 'Lamp', side: 'left' })).toEqual({ ok: false, error: { message: `robot ${robot.key} is on the screen already: layout.move moves it` } });
    // No screen has drawn this console, so the panel shows no title to be called by yet: its kind and key name it, and its kind alone.
    expect(call('layout.swap', { panel: 'Lamp', with: 'timeline' })).toMatchObject({ ok: false, error: { message: expect.stringContaining(`its panels are bench, robot ${robot.key}, signals, timeline`) } });
    expect(call('layout.swap', { panel: `robot ${robot.key}`, with: 'timeline' }).ok).toBe(true);
    expect(call('layout.move', { panel: 'robot', side: 'left' }).ok).toBe(true);
    expect(call('layout.remove', { panel: `robot ${robot.key}` }).ok).toBe(true);
    expect(shown(model)).not.toContain(`robot ${robot.key}`);
    // What a call changed is the agent's in the log, a change a call.
    const changes = model.changes.since().changes;
    expect(changes.map((change) => change.by)).toEqual(['agent', 'agent', 'agent', 'agent', 'agent', 'agent', 'agent']);
  });

  it('say what a site\'s bench is, a thing named by its label, and paint what the bench holds of it', () => {
    const { site, world } = consoleOf();
    const call = (method: string, params: unknown): AgentAnswer => callAgent(method, params, world);
    const bench = site.session.bench;
    const robot = bench.resolved.robots.find((one) => one.model === 'lamp')!;
    const said = () => bench.config.things[robot.key];
    expect(call('bench.set', { thing: 'Lamp', label: 'Desk lamp' }).ok).toBe(true);
    expect(said()).toEqual({ label: 'Desk lamp' });
    expect(call('bench.place', { thing: 'Desk lamp', at: { x: 0.2, y: 0, z: 0.1 } }).ok).toBe(true);
    expect(said()!.place).toMatchObject({ at: { x: 0.2, y: 0, z: 0.1 } });
    // A part a call: what was said of the robot's other parts and of its links stays, and the bench holds each as a material was always kept.
    expect(call('bench.paint', { thing: 'Desk lamp', part: 'body', baseColor: '#202020' }).ok).toBe(true);
    expect(call('bench.paint', { thing: 'Desk lamp', link: 'head', part: 'body', baseColor: '#FFFFFF', emissive: '#ffd080' }).ok).toBe(true);
    expect(call('bench.paint', { thing: 'Desk lamp', link: 'neck', part: 'servos', baseColor: '#ff0000', roughness: 0.4 }).ok).toBe(true);
    expect(call('bench.paint', { thing: 'Desk lamp', part: 'plate', baseColor: 'ink' }).ok).toBe(true);
    expect(said()!.materials).toEqual({
      body: '#202020',
      plate: 'ink',
      links: { head: { body: { baseColor: '#ffffff', emissive: '#ffd080' } }, neck: { servos: { baseColor: '#ff0000', roughness: 0.4 } } },
    });
    // The fields bench.describe gives of a part are the ones the verb takes, so what is read of one part paints another.
    const described = call('bench.describe', { detail: 'full' }) as { ok: true; result: { robots: Array<{ key: string; materials: { links: Record<string, Record<string, Record<string, unknown>>> } }> } };
    const told = described.result.robots.find((one) => one.key === robot.key)!;
    expect(call('bench.paint', { thing: 'Desk lamp', link: 'forearm', part: 'body', ...told.materials.links.head!.body }).ok).toBe(true);
    expect(said()!.materials!.links!.forearm).toEqual({ body: { baseColor: '#ffffff', emissive: '#ffd080' } });
    expect(call('bench.paint', { thing: 'Desk lamp', link: 'forearm', part: 'body' }).ok).toBe(true);
    // A link the robot's description has not is refused by the links it has, and a field that is no colour by its own name. Nothing is changed.
    expect(call('bench.paint', { thing: 'Desk lamp', link: 'elbow', part: 'body', baseColor: '#000000' })).toEqual({
      ok: false,
      error: { message: '"link": Desk lamp\'s description has no link "elbow"; its links are base_link, turntable, upper_arm, forearm, neck, head' },
    });
    const refused = call('bench.paint', { thing: 'Desk lamp', link: 'head', part: 'body', baseColor: 'bright' });
    expect(refused).toMatchObject({ ok: false, error: { message: expect.stringMatching(/^"baseColor" is its colour, as a colour: "#rrggbb"/) } });
    expect(JSON.stringify(refused)).not.toMatch(/operation 1|materials\./);
    // A part is taken back alone: a link's, which leaves the link unsaid of, and each of the robot's own.
    expect(call('bench.paint', { thing: 'Desk lamp', link: 'neck', part: 'servos' }).ok).toBe(true);
    expect(said()!.materials).toEqual({ body: '#202020', plate: 'ink', links: { head: { body: { baseColor: '#ffffff', emissive: '#ffd080' } } } });
    expect(call('bench.paint', { thing: 'Desk lamp', part: 'body' }).ok).toBe(true);
    expect(call('bench.paint', { thing: 'Desk lamp', part: 'plate' }).ok).toBe(true);
    expect(said()!.materials).toEqual({ links: { head: { body: { baseColor: '#ffffff', emissive: '#ffd080' } } } });
    expect(call('bench.paint', { thing: 'Desk lamp', link: 'head', part: 'body' }).ok).toBe(true);
    expect(said()!.materials).toBeUndefined();
    // Nothing said of it is left once each is taken back, and the bench is as it was found.
    expect(call('bench.place', { thing: 'Desk lamp' }).ok).toBe(true);
    expect(call('bench.remove', { thing: 'Desk lamp' }).ok).toBe(true);
    expect(said()).toBeUndefined();
    expect(bench.resolved.robots.find((one) => one.key === robot.key)!.label).toBe('Lamp');
  });
});

describe('what the link tells whoever waits on events', () => {
  /** The link attached to a console, with a bridge that keeps what it is told; `ask` sends a call and gives its answer. */
  function attached() {
    const { model } = consoleOf();
    const events: Array<{ name: string; detail: Record<string, unknown> }> = [];
    const replies = new Map<number, (answer: unknown) => void>();
    let handler: ((call: AgentCall) => void) | null = null;
    vi.stubGlobal('window', {
      cockpit: {
        agent: {
          onCall: (one: (call: AgentCall) => void) => {
            handler = one;
            return () => {
              handler = null;
            };
          },
          reply: (id: number, answer: unknown) => replies.get(id)?.(answer),
          event: (name: string, detail: Record<string, unknown>) => events.push({ name, detail }),
        },
      },
    });
    const detach = attachAgentLink(agentWorld(model), agentScreen(model));
    let next = 0;
    // A call as the main process sends it: the site it is for and the moment its change is to be made at beside the parameters.
    const ask = (method: string, params: unknown, site?: string, atMs?: number): Promise<AgentAnswer> =>
      new Promise((resolve) => {
        const id = (next += 1);
        replies.set(id, (answer) => resolve(answer as AgentAnswer));
        handler!({ id, method, params, ...(site === undefined ? {} : { site }), ...(atMs === undefined ? {} : { atMs }) } as AgentCall);
      });
    return { model, events, ask, detach };
  }

  it('says the tree changed for each verb of the tree and the bench changed for each of the bench, and nothing for a read or a refusal', async () => {
    const { events, ask, detach } = attached();
    try {
      const named = () => events.map((event) => `${event.name} by ${String(event.detail.by)}`);
      // Each verb of the tree, made: the tree as it is now goes with it.
      expect((await ask('layout.place', { kind: 'bench', key: 'close', beside: 'signals', side: 'above' })).ok).toBe(true);
      expect(events.at(-1)).toMatchObject({ name: 'layout', detail: { by: 'layout.place' } });
      expect(JSON.stringify(events.at(-1)!.detail.tree)).toContain('"key":"close"');
      expect((await ask('layout.resize', { panel: 'bench close', weight: 2 })).ok).toBe(true);
      expect((await ask('layout.options', { panel: 'bench close', options: { camera: 'main' } })).ok).toBe(true);
      expect((await ask('layout.swap', { panel: 'bench close', with: 'signals' })).ok).toBe(true);
      expect((await ask('layout.move', { panel: 'bench close', side: 'left' })).ok).toBe(true);
      expect((await ask('layout.replace', { panel: 'bench close', withKind: 'robot', withKey: 'Lamp' })).ok).toBe(true);
      expect((await ask('layout.remove', { panel: 'robot' })).ok).toBe(true);
      expect(named()).toEqual(['layout.place', 'layout.resize', 'layout.options', 'layout.swap', 'layout.move', 'layout.replace', 'layout.remove'].map((by) => `layout by ${by}`));
      expect(JSON.stringify(events.at(-1)!.detail.tree)).not.toContain('robot');

      // Each verb of the bench, made: the site whose bench it is goes with it.
      events.length = 0;
      expect((await ask('bench.set', { thing: 'Lamp', label: 'Desk lamp' })).ok).toBe(true);
      expect(events).toEqual([{ name: 'bench', detail: { by: 'bench.set', site: 'bench-a' } }]);
      expect((await ask('bench.place', { thing: 'Desk lamp', at: { x: 0.2, y: 0, z: 0.1 } }, 'bench-a')).ok).toBe(true);
      expect((await ask('bench.paint', { thing: 'Desk lamp', part: 'body', baseColor: '#202020' })).ok).toBe(true);
      expect((await ask('bench.remove', { thing: 'Desk lamp' })).ok).toBe(true);
      expect((await ask('bench.reset', {})).ok).toBe(true);
      expect(named()).toEqual(['bench.set', 'bench.place', 'bench.paint', 'bench.remove', 'bench.reset'].map((by) => `bench by ${by}`));

      // A read of the bench, a verb refused and a name that is no method any more tell nothing.
      events.length = 0;
      expect((await ask('bench.describe', null)).ok).toBe(true);
      expect((await ask('bench.set', { thing: 'Nobody', label: 'x' })).ok).toBe(false);
      expect((await ask('layout.remove', { panel: 'nope' })).ok).toBe(false);
      expect((await ask('layout.apply', { edits: [] })).ok).toBe(false);
      expect((await ask('bench.apply', { operations: [] })).ok).toBe(false);
      expect((await ask('bench.orbit', { orbit: null })).ok).toBe(false);
      expect(events).toEqual([]);
    } finally {
      detach();
      vi.unstubAllGlobals();
    }
  });

  it('holds a verb that says when and makes it at its moment, a verb a change: the tree\'s and the bench\'s alike', async () => {
    // Catches a verb left out of the changes that may say a moment, and a moment left among a verb's fields, which a verb refuses.
    const NOW = 1_760_000_000_000;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: NOW });
    const { model, events, ask, detach } = attached();
    try {
      // The tree the console keeps: none while it shows its default one.
      const tree = () => JSON.stringify(model.layout ? treeToJson(model.layout) : null);
      const label = () => model.sites[0]!.session.bench.resolved.robots.find((one) => one.model === 'lamp')!.label;
      const found = tree();
      const taller = await ask('layout.resize', { panel: 'timeline', weight: 0.6 }, undefined, NOW + 1000);
      const named = await ask('bench.set', { thing: 'Lamp', label: 'Desk lamp' }, 'bench-a', NOW + 2000);
      const gone = await ask('layout.remove', { panel: 'nope' }, undefined, NOW + 3000);
      // Each is answered at once with what is waiting and no receipt: nothing of it is checked or made yet.
      expect(taller).toMatchObject({ ok: true, result: { waiting: { atMs: NOW + 1000, method: 'layout.resize' } }, console: { change: 0, waiting: 1 } });
      expect(named).toMatchObject({ ok: true, result: { waiting: { atMs: NOW + 2000, method: 'bench.set', site: 'bench-a' } }, console: { change: 0, waiting: 2 } });
      expect(gone).toMatchObject({ ok: true, result: { waiting: { atMs: NOW + 3000, method: 'layout.remove' } }, console: { change: 0, waiting: 3 } });
      expect(JSON.stringify([taller, named, gone])).not.toContain('receipt');
      expect(tree()).toBe(found);
      expect(label()).toBe('Lamp');
      expect(events).toEqual([]);

      // The tree's verb at its moment, and not before it; the bench's a second on.
      await vi.advanceTimersByTimeAsync(999);
      expect(tree()).toBe(found);
      await vi.advanceTimersByTimeAsync(1);
      expect(tree()).toContain('{"kind":"timeline","weight":0.6');
      expect(label()).toBe('Lamp');
      await vi.advanceTimersByTimeAsync(1000);
      expect(label()).toBe('Desk lamp');
      await vi.advanceTimersByTimeAsync(1000);

      // Each made is one change of the agent's, at the moment asked for, with the event a call made then sets off.
      const { changes } = model.changes.since();
      expect(changes.map((one) => [one.change, one.by, one.atMs, one.forMs, one.changed.length > 0])).toEqual([
        [1, 'agent', NOW + 1000, NOW + 1000, true],
        [2, 'agent', NOW + 2000, NOW + 2000, true],
        [3, 'agent', NOW + 3000, NOW + 3000, false],
      ]);
      expect(events.map((event) => `${event.name} by ${String(event.detail.by)}`)).toEqual(['layout by layout.resize', 'bench by bench.set']);
      // The one refused at its moment is refused as a call made then is, whole, and the log says why.
      expect(changes[2]!.problem).toBe('layout.remove was refused: "panel": there is no panel "nope" on site bench-a; its panels are signals, timeline');
      expect((await ask('console.changes', null)).console).toEqual({ nowMs: NOW + 3000, change: 3, drawn: 0 });

      // A moment already past is made at once, as a verb with none is, and says so.
      const past = await ask('layout.resize', { panel: 'timeline', weight: 0.3 }, undefined, NOW);
      expect(past).toMatchObject({ ok: true, result: { receipt: { change: 4, by: 'agent' }, warnings: [expect.stringContaining('this was made at once')] } });
      // Written among a verb's fields, the moment refuses the call, held or not: it is none of them.
      const inside = await ask('layout.resize', { panel: 'timeline', weight: 2, atMs: NOW + 9000 });
      expect(inside).toEqual({
        ok: false,
        error: { message: '"layout.resize" takes "panel", "weight", "min"; not "atMs": the moment a change is made at ("atMs") travels beside the parameters, not among them' },
        console: { nowMs: NOW + 3000, change: 4, drawn: 0 },
      });
      // Reading the tree or the bench has nothing to make at a moment.
      expect(await ask('layout.get', null, undefined, NOW + 9000)).toMatchObject({ ok: false, error: { message: expect.stringContaining('layout.get takes no "atMs"') } });
      expect(await ask('bench.describe', null, 'bench-a', NOW + 9000)).toMatchObject({ ok: false, error: { message: expect.stringContaining('bench.describe takes no "atMs"') } });
    } finally {
      detach();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe('a console nobody sees, and the agent that calls it', () => {
  it('draws a few times a second until a call, at full rate while it is answered, and a while after', async () => {
    const { model } = consoleOf();
    let toldSeen: ((seen: boolean) => void) | null = null;
    let handler: ((call: AgentCall) => void) | null = null;
    const replies = new Map<number, () => void>();
    vi.stubGlobal('window', {
      cockpit: {
        agent: {
          onCall: (one: (call: AgentCall) => void) => {
            handler = one;
            return () => {
              handler = null;
            };
          },
          onSeen: (told: (seen: boolean) => void) => {
            toldSeen = told;
            return () => {
              toldSeen = null;
            };
          },
          reply: (id: number) => replies.get(id)?.(),
          event: () => {},
        },
      },
    });
    const detach = attachAgentLink(agentWorld(model), agentScreen(model));
    try {
      toldSeen!(false);
      // Past the wake of calls answered before (the page has one pace).
      const rested = performance.now() + WAKE_MS;
      expect(pace.full(rested)).toBe(false);
      const answered = new Promise<void>((resolve) => replies.set(1, resolve));
      handler!({ id: 1, method: 'layout.get', params: null } as AgentCall);
      // Woken the moment the call arrives, before it is answered, for as long as it takes.
      expect(pace.full(rested + WAKE_MS * 10)).toBe(true);
      await answered;
      const then = performance.now();
      expect(pace.full(then)).toBe(true);
      expect(pace.full(then + WAKE_MS + 1)).toBe(false);
      // Seen again, it draws at full rate whatever the agents do.
      toldSeen!(true);
      expect(pace.full(then + WAKE_MS + 1)).toBe(true);
    } finally {
      detach();
      vi.unstubAllGlobals();
    }
    // Let go, nothing holds the console back.
    expect(toldSeen).toBeNull();
    expect(pace.full(performance.now() + WAKE_MS * 10)).toBe(true);
  });
});
