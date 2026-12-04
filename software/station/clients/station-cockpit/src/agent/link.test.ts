import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import lamp from '../../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import type { FrameLike } from '../bench/facts.ts';
import { ChangeLog } from '../console/changes.ts';
import { ConsoleModel } from '../console/model.svelte.ts';
import { SiteModel } from '../console/site.svelte.ts';
import { StationSession } from '../session/station.svelte.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import { agentWorld } from './link.ts';
import { angleOf, jointNamed, robotNamed } from './names.ts';

/**
 * The link's world over a console itself: what a call is answered from is
 * what the console's own site and bench hold, so what names and degrees need
 * is tried here where it is gathered.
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
  return { site, world: agentWorld(model) };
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
