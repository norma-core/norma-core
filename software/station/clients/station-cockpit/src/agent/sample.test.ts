import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FakeSocket } from '@normacore/station-client/testing';
import { StationClient, type Frame } from '@normacore/station-client';
import { describe, expect, it, vi } from 'vitest';
import { RichStation } from '../../e2e/rich-station.ts';
import { ARMS } from '../../e2e/robot-arm.ts';
import { textOf } from '../../electron/mcp.ts';
import { ChangeLog } from '../console/changes.ts';
import { ConsoleModel } from '../console/model.svelte.ts';
import { SiteModel } from '../console/site.svelte.ts';
import { buildScene } from '../hud/scene.ts';
import { DEFAULT_THEME } from '../hud/themes.ts';
import type { SignalTarget } from '../session/catalogue.ts';
import { StationSession } from '../session/station.svelte.ts';
import { loadOverview, loadWindow } from '../timeline/history.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import { dogzillaCall } from './dogzilla.ts';
import { agentWorld } from './link.ts';
import { callAgent, stamped, type AgentAnswer, type SiteWorld, type World } from './methods.ts';
import { servoCall } from './servos.ts';
import { signalsCall } from './signals.ts';

/**
 * The reads on the sample bench: two of the rich mock stations as two sites
 * of one console, each read through the real client, the console's own
 * model and the link's world over it. What an agent is given is measured
 * here as it reads it over MCP (`textOf`): the words, then the JSON beside
 * them.
 */

const MINUTE = 60;
const viewerFiles = fileURLToPath(new URL('../../../station-viewer/public/', import.meta.url));

// The stations' files, as a station serves them: a robot's description from the viewer's, and a mesh of nothing for a file it has not.
globalThis.fetch = ((input: URL | Request | string) => {
  const file = viewerFiles + new URL(input instanceof Request ? input.url : String(input)).pathname.replace(/^\//, '');
  return Promise.resolve(new Response(file.endsWith('.urdf') && existsSync(file) ? readFileSync(file, 'utf8') : '', { status: 200 }));
}) as typeof fetch;

/** A site of the sample bench: a rich station with its arm on its servo bus, its history recorded, read through the real client. */
async function siteOf(id: string, rich: RichStation) {
  rich.recordHistory(Date.now(), 30);
  // A thermal camera records while the station is live only.
  const stop = rich.follow();
  rich.frame(17 * MINUTE, 1 / 10, { kind: 'take', since: 3 }, BigInt(Date.now()) * 1_000_000n);
  stop();
  FakeSocket.reset();
  const client = new StationClient({ socketFactory: () => new FakeSocket(rich.station), minPollGapMs: 5, statsIntervalMs: 0 });
  client.connect(`${id}.lan`);
  FakeSocket.latest().open();
  await vi.waitFor(() => expect(client.latestFrame).not.toBeNull());
  const session = new StationSession();
  session.status = 'connected';
  // The station's last frames as the session reads them live: enough of them for the console to choose its lanes.
  const last = await client.history.lastFrameId();
  for (const frame of await client.history.readFrames(Array.from({ length: 40 }, (_, n) => last - BigInt(39 - n)))) {
    (session as unknown as { onFrame(frame: Frame): void }).onFrame(frame);
  }
  const timeline = new Timeline(vi.fn());
  timeline.overview = await loadOverview(client.history, 8);
  const site = new SiteModel(id, `${id}.lan`, `ws://${id}.lan`, session, timeline);
  // Each camera's stream as the screen that draws it reports it: live.
  for (const camera of session.bench.resolved.cameras) {
    if (/THERMAL$/.test(camera.camera.type)) {
      site.noteThermal(camera.key, { state: 'live', reason: null, framesPerSecond: 25, device: null, calibrated: false }, null);
    } else {
      site.noteCamera(camera.key, { state: 'live', reason: null, framesPerSecond: 15, lagMs: 40, width: 640, height: 480 }, { queueId: camera.camera.id, product: null, uniqueId: null, current: null, formats: [] });
    }
  }
  return { site, client };
}

/** The sample bench as a console shows it: two sites, or the first alone, every robot drawn, a scene built, and the link's world over it with each site's history read from its station. */
async function sampleBench(both = true) {
  const sites = [await siteOf('bench-a', new RichStation(ARMS.so101, true, false)), ...(both ? [await siteOf('bench-b', new RichStation(ARMS.elrobot, true, true))] : [])];
  const model = new ConsoleModel(
    sites.map((each) => each.site),
    new ChangeLog(),
  );
  for (const { site } of sites) {
    for (const [key, sample] of site.session.robots) {
      const entry = site.robotEntry(key, sample.joints.length);
      site.loadRobot(entry, new URL('http://bench-a.test/'), { description: () => undefined, mesh: () => undefined });
    }
  }
  await vi.waitFor(() => {
    for (const { site } of sites) {
      for (const key of site.session.robots.keys()) {
        expect(site.robotWaiting(key)).toBeNull();
      }
    }
  });
  model.viewport.w = 1600;
  model.viewport.h = 900;
  const composed = model.compose({ width: 1600, height: 900 }, DEFAULT_THEME);
  model.screen = { placed: buildScene(composed).regions.placed, sites: composed.sites };
  const world = agentWorld(model);
  // A site's history is read from the station the test holds, as the link reads it from the session's own client.
  const withHistory = (at: SiteWorld | null): SiteWorld | null => {
    const held = sites.find((each) => each.site.id === at?.id);
    if (!at || !held) {
      return at;
    }
    const signals = at.signals();
    return {
      ...at,
      signals: () => ({
        ...signals,
        read: (ids, from, to, samples) => {
          const targets = new Map<string, SignalTarget>(ids.flatMap((one) => {
            const target = held.site.session.catalogue.target(one);
            return target ? [[one, target] as const] : [];
          }));
          return loadWindow(held.client.history, targets, from, to, samples);
        },
      }),
    };
  };
  const reading: World = { ...world, sites: () => world.sites().map((at) => withHistory(at)!), site: (id) => withHistory(world.site(id)) };
  /** A call as the link routes it and stamps it. */
  const call = async (method: string, params: unknown = null, site?: string): Promise<AgentAnswer> => {
    const answer = method.startsWith('servos.') ? await servoCall(method, params, reading, site) : method.startsWith('signals.') ? await signalsCall(method, params, reading, site) : callAgent(method, params, reading, site);
    return stamped(answer, reading.stamp());
  };
  /** What an agent reads of a call over MCP. */
  const read = async (method: string, params: unknown = null, site?: string): Promise<string> => {
    const answer = await call(method, params, site);
    expect(answer.ok, JSON.stringify(answer)).toBe(true);
    return textOf((answer as { result: unknown }).result, answer.console);
  };
  return { model, sites, world: reading, call, read };
}

/** An answer with every number in it taken as one: what two reads of the same thing a moment apart have alike. */
const shapeOf = (text: string): string => text.replace(/\d+/g, '0');

/** The length of a direction: 1 for a unit vector. */
const lengthOf = (vector: { x: number; y: number; z: number }): number => Math.hypot(vector.x, vector.y, vector.z);
const dot = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => a.x * b.x + a.y * b.y + a.z * b.z;

describe('the reads on the sample bench', () => {
  it('answer a summary of under 2,000 characters each, where the full answers are many times that', async () => {
    // Catches a summary growing with the bench: six reads made nine tenths of what four agents read on a bench of five robots, and were cut with head -c.
    const { read, sites } = await sampleBench();
    const lane = sites[0]!.site.session.pinned[0]!;
    const reads: [string, Record<string, unknown>, string?][] = [
      ['console.describe', {}],
      ['servos.list', {}],
      ['bench.describe', {}, 'bench-a'],
      ['bench.describe', {}, 'bench-b'],
      ['layout.get', {}],
      ['library.list', {}],
      ['signals.history', { signal: lane, ago: 20 }, 'bench-a'],
      ['signals.history', { robot: 'SO-101 follower', joint: 2, ago: 20 }, 'bench-a'],
    ];
    for (const [method, params, site] of reads) {
      // oxlint-disable-next-line no-await-in-loop
      const summary = await read(method, params, site);
      // oxlint-disable-next-line no-await-in-loop
      const full = await read(method, { ...params, detail: 'full' }, site);
      expect(summary.length, `${method} ${site ?? ''}: ${summary}`).toBeLessThan(2000);
      expect(full.length, `${method} ${site ?? ''}`).toBeGreaterThan(2 * summary.length);
      // What is answered where no detail is said is the summary. The two are read a moment apart, so a reading's age or
      // a moment may have another digit: they are the same answer with every number taken as one.
      // oxlint-disable-next-line no-await-in-loop
      expect(shapeOf(await read(method, { ...params, detail: 'summary' }, site)), method).toBe(shapeOf(summary));
    }
  });

  it('name the bench\'s real problems for "problems", each with what it is about, and narrow them to a site, a robot and a joint', async () => {
    // Catches a problem an agent cut off with the rest of a long answer: a servo with no calibrated range, a camera placed nowhere.
    const { call, read } = await sampleBench();
    const said = (await call('console.describe', { detail: 'problems' })) as { ok: true; result: { words: string; wrong: Record<string, unknown>[] } };
    expect(said.result.words.split('\n')).toEqual([
      'What is wrong on the console:',
      '- [bench-a] nothing says where Camera 1 is: it is shown live, and is not on the bench',
      "- [bench-b] ElRobot follower's rev_motor_07: motor 7 has no calibrated range; the console will not guess where it may go",
      '- [bench-b] nothing says where Camera 1 is: it is shown live, and is not on the bench',
      '- [bench-b] nothing says where Thermal 1 is: it is shown live, and is not on the bench',
    ]);
    expect(said.result.wrong.map(({ said: _said, ...about }) => about)).toEqual([
      { site: 'bench-a', camera: 'Camera 1' },
      { site: 'bench-b', robot: 'ElRobot follower', joint: 'rev_motor_07' },
      { site: 'bench-b', camera: 'Camera 1' },
      { site: 'bench-b', camera: 'Thermal 1' },
    ]);
    expect((await read('console.describe', { detail: 'problems' })).length).toBeLessThan(1000);
    // What a problem is about is what the next read names: that joint's servo, and nothing of its neighbours.
    const joint = await read('servos.list', { robot: 'ElRobot follower', joint: 'rev_motor_07' }, 'bench-b');
    expect(joint).toContain('    rev_motor_07: 674 ticks, no angle (its servo has no calibrated range); holding; more ticks turn it left\n');
    expect(joint).not.toContain('rev_motor_06:');
    expect(joint).toContain("What is wrong with ElRobot follower's rev_motor_07 on site bench-b:\n- ElRobot follower's rev_motor_07: motor 7 has no calibrated range");
    expect(joint.length).toBeLessThan(800);
    // One robot's servos, one site's console, one site's bench: the same list, narrowed.
    const arm = await read('servos.list', { robot: 'SO-101 follower' });
    expect(arm.split('\n').slice(0, 3)).toEqual([
      expect.stringMatching(/^site bench-a \(bench-a\.lan\): motion off; station connected; readings \d+ ms old$/),
      // Every joint holds: said once at the robot's head, as what its angles are by and its ways.
      "  SO-101 follower, bus usb-serial-A, 6 servos, all holding; angles by the description, ways the robot's as it stands now:",
      expect.stringMatching(/^ {4}joint 1: \d+ ticks, -?\d+\.\d°; more ticks turn it (left|right)$/),
    ]);
    expect(arm).toContain('Nothing is wrong with SO-101 follower on site bench-a. 4 more things are wrong elsewhere: console.describe with "detail": "problems" lists them.');
    expect(arm.length).toBeLessThan(1000);
    expect(await read('console.describe', { detail: 'problems' }, 'bench-a')).toContain('What is wrong on site bench-a:\n- nothing says where Camera 1 is: it is shown live, and is not on the bench\n3 more things are wrong elsewhere');
    expect(await read('bench.describe', { detail: 'problems' }, 'bench-b')).toContain('What is wrong on the bench of site bench-b:\n- nothing says where Camera 1 is');
  });

  it('answer "problems" in under 200 characters where nothing is wrong', async () => {
    // Catches the cheapest read costing as much as a summary on a bench that is well: it is the one an agent makes before each step.
    const { call, read, model } = await sampleBench(false);
    expect((await call('bench.place', { thing: 'Camera 1', at: { x: 0, y: 0.6, z: 0.4 } })).ok).toBe(true);
    // The screen has drawn the change, as a console's renderer says it has a frame later.
    model.drawn = { change: model.changes.latest, atMs: model.changes.now() };
    const lane = 'data.cpu[0].usage';
    for (const [method, params] of [
      ['console.describe', {}],
      ['servos.list', {}],
      ['servos.list', { robot: 'SO-101 follower', joint: 2 }],
      ['bench.describe', {}],
      ['layout.get', {}],
      ['library.list', {}],
      ['signals.history', { robot: 'SO-101 follower', joint: 2 }],
      ['signals.history', { signal: lane }],
    ] as [string, Record<string, unknown>][]) {
      // oxlint-disable-next-line no-await-in-loop
      const said = await read(method, { ...params, detail: 'problems' });
      expect(said, method).toMatch(/^Nothing is wrong [^\n]*\.\n\n\{/);
      expect(said.length, `${method}: ${said}`).toBeLessThan(200);
    }
    expect(await read('console.describe', { detail: 'problems' })).toMatch(/^Nothing is wrong on the console\.\n/);
  });

  it('give each link of a drawn robot its origin and its axes on the bench in bench.describe in full, as unit vectors and in words', async () => {
    // Catches a camera aimed along a link's axis the wrong way round: no read said which way a link's x, y and z point.
    const { call } = await sampleBench();
    const answer = (await call('bench.describe', { detail: 'full' }, 'bench-a')) as { ok: true; result: { words: string; robots: { label: string; place: { at: { x: number; y: number; z: number } }; frames: { links: { link: string; at: { x: number; y: number; z: number }; x: never; y: never; z: never; said: string }[] } }[] } };
    expect(answer.ok).toBe(true);
    const robot = answer.result.robots[0]!;
    const links = robot.frames.links;
    expect(links.map((link) => link.link)).toEqual(['base', 'baseframe', 'shoulder', 'upper_arm', 'lower_arm', 'wrist', 'gripper', 'gripperframe', 'moving_jaw_so101_v1']);
    for (const link of links) {
      for (const axis of [link.x, link.y, link.z]) {
        expect(lengthOf(axis), link.link).toBeCloseTo(1, 3);
      }
      // A frame's axes are at right angles to each other.
      expect(dot(link.x, link.y), link.link).toBeCloseTo(0, 3);
      expect(dot(link.y, link.z), link.link).toBeCloseTo(0, 3);
      expect(link.said, link.link).toMatch(/^x points [a-z, ]+, y points [a-z, ]+, z points [a-z, ]+$/);
    }
    // The arm stands upright on the bench: its base link's own up, which is its z, is the bench's y.
    const base = links[0]!;
    expect(base.z).toEqual({ x: 0, y: 1, z: 0 });
    expect(base.said).toContain('z points up');
    // The description's own origin is a corner of the base, a hand's width from where the arm stands; the shoulder is above it.
    expect(Math.hypot(base.at.x - robot.place.at.x, base.at.z - robot.place.at.z)).toBeLessThan(0.3);
    expect(links.find((link) => link.link === 'shoulder')!.at.y).toBeGreaterThan(base.at.y);
    // The same in the words, a line a link.
    expect(answer.result.words).toContain(`    base: origin at x ${base.at.x.toFixed(3)} m, y ${base.at.y.toFixed(3)} m, z ${base.at.z.toFixed(3)} m; ${base.said}`);
  });

  it('read one link of a robot, and one camera, in a few lines and without a full read', async () => {
    // Catches a gripper's frame found only in bench.describe in full of its robot (19,500 characters), and a thermal camera's reading only in the site's full read.
    const { call, read } = await sampleBench();
    // A robot's summary names its links, which is what the narrower read takes.
    expect(await read('bench.describe', { robot: 'SO-101 follower' }, 'bench-a')).toContain(
      '\n  links of SO-101 follower, from the base out: base, baseframe, shoulder, upper_arm, lower_arm, wrist, gripper, gripperframe, moving_jaw_so101_v1\n',
    );
    const full = (await call('bench.describe', { detail: 'full' }, 'bench-a')) as { ok: true; result: Record<string, any> };
    const base = full.result.robots[0].frames.links.find((link: { link: string }) => link.link === 'base');
    const one = await read('bench.describe', { robot: 'SO-101 follower', link: 'Base' }, 'bench-a');
    const vector = (axis: { x: number; y: number; z: number }): string => `(${axis.x.toFixed(3)}, ${axis.y.toFixed(3)}, ${axis.z.toFixed(3)})`;
    expect(one.split('\n').slice(0, 5)).toEqual([
      "SO-101 follower's link base, as SO-101 follower is drawn now, in the bench's frame (x to the operator's right, y up, z towards the operator):",
      `  origin at x ${base.at.x.toFixed(3)} m, y ${base.at.y.toFixed(3)} m, z ${base.at.z.toFixed(3)} m`,
      `  axes: x ${vector(base.x)}, y ${vector(base.y)}, z ${vector(base.z)}`,
      `  on the bench: ${base.said}`,
      // The arm stands upright, facing the operator: its base's up is the robot's, and the bench's right is the robot's left.
      expect.stringMatching(/^ {2}to SO-101 follower: x points [^,]+, y points [^,]+, z points up$/),
    ]);
    expect(one.length).toBeLessThan(1000);
    const frame = (await call('bench.describe', { robot: 'SO-101 follower', link: 'base', detail: 'full' }, 'bench-a')) as { ok: true; result: Record<string, any> };
    expect(frame.result.frame).toEqual({ ...base, robotSaid: expect.stringMatching(/z points up$/) });
    expect(await call('bench.describe', { robot: 'SO-101 follower', link: 'claw' }, 'bench-a')).toMatchObject({
      ok: false,
      error: { message: 'SO-101 follower\'s description has no link "claw"; its links are base, baseframe, shoulder, upper_arm, lower_arm, wrist, gripper, gripperframe, moving_jaw_so101_v1' },
    });
    // One camera: its site's line and its own, which says plainly that a camera not calibrated gives no temperatures.
    const thermal = await read('console.describe', { camera: 'Thermal 1' }, 'bench-b');
    expect(thermal.split('\n')[1]).toBe('  camera: Thermal 1 (thermal, live; no temperatures: not calibrated)');
    expect(thermal.length).toBeLessThan(800);
  });

  it('say which way a camera on a robot looks, on the bench and to the robot, at every level that says where it is', async () => {
    // Catches a camera on a gripper told only in the gripper's own axes: an agent could not say whether it looked at the bench.
    const { call, read } = await sampleBench();
    expect((await call('bench.place', { thing: 'Camera 1', on: 'SO-101 follower', link: 'gripperframe', front: { x: 1, y: 0, z: 0 } }, 'bench-a')).ok).toBe(true);
    const full = (await call('bench.describe', { detail: 'full' }, 'bench-a')) as { ok: true; result: Record<string, any> };
    const gripper = full.result.robots[0].frames.links.find((link: { link: string }) => link.link === 'gripperframe');
    const camera = full.result.cameras.find((one: { label: string }) => one.label === 'Camera 1');
    // It looks along the link's +x, wherever the arm holds it now.
    expect(camera.faces).toEqual({ bench: gripper.x, said: expect.any(String), robot: { key: full.result.robots[0].key, label: 'SO-101 follower', said: expect.any(String) } });
    const told = `it looks ${camera.faces.said} (to SO-101 follower: ${camera.faces.robot.said})`;
    expect(full.result.words).toContain(`Which way each placed camera looks, as the robots stand now:\n  Camera 1: ${camera.faces.said} (to SO-101 follower: ${camera.faces.robot.said})`);
    // The summary's line says it after where the camera is, and so does a read of the robot it is on.
    expect(await read('bench.describe', {}, 'bench-a')).toMatch(new RegExp(`\\n  Camera 1: video; on SO-101 follower's link gripperframe at [^;]*; ${told.replace(/[()]/g, '\\$&')}\\n`));
    expect(await read('bench.describe', { robot: 'SO-101 follower' }, 'bench-a')).toContain(`; ${told}`);
    const narrowed = (await call('bench.describe', { robot: 'SO-101 follower', detail: 'full' }, 'bench-a')) as { ok: true; result: Record<string, any> };
    expect(narrowed.result.cameras.map((one: { faces: unknown }) => one.faces)).toEqual([camera.faces]);
  });

  it('read the last seconds of a joint for "ago", and answer its sentence with no samples', async () => {
    // Catches "what did the joint just do" read as the whole recording, or from a clock the agent kept from an earlier answer.
    const { call, world } = await sampleBench();
    const answer = (await call('signals.history', { robot: 'SO-101 follower', joint: 2, ago: 20 }, 'bench-a')) as { ok: true; result: Record<string, any> };
    expect(answer.ok, JSON.stringify(answer)).toBe(true);
    const said = answer.result;
    const nowMs = world.stamp().nowMs;
    expect(nowMs - said.fromMs).toBeLessThan(21_000);
    expect(nowMs - said.fromMs).toBeGreaterThan(15_000);
    expect(said.toMs).toBeGreaterThan(nowMs - 2000);
    expect(said.signals).toHaveLength(1);
    expect(Object.keys(said.signals[0])).toEqual(['id', 'label', 'unit', 'first', 'last', 'least', 'most', 'firstChange', 'lastChange']);
    expect(said.signals[0].label).toBe('SO-101 follower joint 2');
    expect(said.words.split('\n')[1]).toMatch(/^SO-101 follower joint 2 \(angles by the description\): \d+ ticks \(-?\d+\.\d°\) at first/);
    expect(said.words).toContain("Nothing is wrong with SO-101 follower's joint 2 on site bench-a.");
  });

  it('keeps summaries under 2,000 characters with a DOGZILLA Lite on the bench', async () => {
    const { site, client } = await siteOf('dog-site', new RichStation(ARMS.so101, true, false, false, false, true));
    const model = new ConsoleModel([site], new ChangeLog());
    for (const [key, sample] of site.session.robots) {
      const entry = site.robotEntry(key, sample.joints.length);
      site.loadRobot(entry, new URL('http://dog-site.test/'), { description: () => undefined, mesh: () => undefined });
    }
    await vi.waitFor(() => {
      for (const key of site.session.robots.keys()) {
        expect(site.robotWaiting(key)).toBeNull();
      }
    });
    model.viewport.w = 1600;
    model.viewport.h = 900;
    const composed = model.compose({ width: 1600, height: 900 }, DEFAULT_THEME);
    model.screen = { placed: buildScene(composed).regions.placed, sites: composed.sites };
    const world = agentWorld(model);
    const consoleText = textOf(stamped(callAgent('console.describe', {}, world), world.stamp()));
    const benchText = textOf(stamped(callAgent('bench.describe', {}, world), world.stamp()));
    const dogzillaText = textOf(stamped(await dogzillaCall('dogzilla.list', {}, world), world.stamp()));
    expect(consoleText).toContain('DOGZILLA Lite');
    expect(benchText).toContain('DOGZILLA Lite');
    expect(dogzillaText).toContain('DOGZILLA Lite');
    expect(consoleText.length).toBeLessThan(2000);
    expect(benchText.length).toBeLessThan(2000);
    expect(dogzillaText.length).toBeLessThan(2000);
    client.disconnect();
  });
});
