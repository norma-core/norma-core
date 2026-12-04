import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import lamp from '../../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import type { FrameLike } from '../bench/facts.ts';
import { StationSession } from '../session/station.svelte.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import { SiteModel } from './site.svelte.ts';

/** One frame from a real station, masked: five servo buses, a lamp's among them. */
const recorded = JSON.parse(readFileSync(new URL('../bench/fixtures/five-buses.json', import.meta.url), 'utf8')) as {
  frameId: string;
  entries: Array<{ queue: string; type: string; skipped: boolean; error: string | null; data: unknown }>;
};
const frame = (): FrameLike => ({
  id: recorded.frameId,
  localStampNs: '1795977431749430149',
  entries: structuredClone(recorded.entries).map((entry) => ({ queueId: entry.queue, queueType: entry.type, skipped: entry.skipped, error: entry.error, data: entry.data })),
});

// The station's files, as a station would serve them: the lamp's description, and a mesh of nothing for every other file.
globalThis.fetch = ((input: URL | Request | string) => {
  const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
  return Promise.resolve(new Response(path.endsWith('.urdf') ? lamp : '', { status: 200 }));
}) as typeof fetch;

describe('a robot\'s description, once a console has read it', () => {
  it('leaves the joints of the description with the site, where an angle is said from', async () => {
    // Catches the description going to the renderer and nowhere else: an agent asked for the lamp's shoulder in degrees and the console had no limits to lay them over.
    const site = new SiteModel('bench-a', 'bench-a.lan', 'ws://bench-a.lan', new StationSession(), new Timeline(vi.fn()));
    site.session.bench.noteFrame(frame());
    const robot = site.session.bench.resolved.robots.find((one) => one.model === 'lamp')!;
    expect(site.describedJoints(robot.key)).toBeNull();

    const entry = site.robotEntry(robot.key, robot.jointMotors.length);
    const said: string[] = [];
    site.loadRobot(entry, new URL('http://bench-a.test/'), { description: (spec) => said.push(spec.id), mesh: () => undefined });
    await vi.waitFor(() => expect(said).toEqual([entry.id]));

    const shoulder = site.describedJoints(robot.key)!.find((joint) => joint.name === 'shoulder')!;
    expect(shoulder.lower).toBeCloseTo((35 * Math.PI) / 180, 4);
    expect(shoulder.upper).toBeCloseTo((105 * Math.PI) / 180, 4);

    // What was read of one model says nothing of another: the bench told the bus is no lamp has no description of it to give.
    site.session.bench.apply([{ op: 'set', key: robot.key, change: { model: 'unknown' } }]);
    expect(site.describedJoints(robot.key)).toBeNull();
  });

  it('says why a robot is not drawn yet, as far as the console got reading it, and nothing once it is', async () => {
    // Catches a robot the screen does not show yet told of as if it were: an agent framed a camera on an arm whose description was still being read.
    const site = new SiteModel('bench-a', 'bench-a.lan', 'ws://bench-a.lan', new StationSession(), new Timeline(vi.fn()));
    site.session.bench.noteFrame(frame());
    const robot = site.session.bench.resolved.robots.find((one) => one.model === 'lamp')!;
    // Before any console has shown the site, and once one has and waits its turn to read.
    expect(site.robotWaiting(robot.key)).toBe('the console has not asked for its description yet');
    const entry = site.robotEntry(robot.key, robot.jointMotors.length);
    expect(site.robotWaiting(robot.key)).toBe('the console has not asked for its description yet');
    entry.pending = true;
    expect(site.robotWaiting(robot.key)).toBe('reading its description');
    site.loadRobot(entry, new URL('http://bench-a.test/'), { description: () => undefined, mesh: () => undefined });
    expect(site.robotWaiting(robot.key)).toBe('reading its description');
    // Every mesh in, it is drawn, and nothing is said.
    await vi.waitFor(() => expect(entry.status).toBe('ready'));
    expect(site.robotWaiting(robot.key)).toBeNull();
    // A description that could not be read is said with why.
    entry.status = 'failed';
    entry.described = false;
    entry.error = 'the station answered 404';
    expect(site.robotWaiting(robot.key)).toBe('its description could not be read: the station answered 404');
    // A bus the console has no description of has nothing to wait for: the bench says that of it.
    site.session.bench.apply([{ op: 'set', key: robot.key, change: { model: 'unknown' } }]);
    expect(site.robotWaiting(robot.key)).toBeNull();
  });
});
