import { readFileSync } from 'node:fs';
import { drivers, type Frame } from '@normacore/station-client';
import { describe, expect, it, vi } from 'vitest';
import lamp from '../../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import type { FrameLike } from '../bench/facts.ts';
import { ChangeLog } from '../console/changes.ts';
import { ConsoleModel } from '../console/model.svelte.ts';
import { SiteModel } from '../console/site.svelte.ts';
import { DEFAULT_THEME } from '../hud/themes.ts';
import { StationSession } from '../session/station.svelte.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import { agentWorld } from './link.ts';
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
      session.catalogue.find((signal) => signal.servo?.bus === robot.bus.key && signal.servo.motor === robot.jointMotors[1] && signal.servo.field === field)[0]!.id;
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
