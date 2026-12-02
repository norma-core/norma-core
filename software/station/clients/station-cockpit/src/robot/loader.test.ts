import { afterEach, describe, expect, it } from 'vitest';
import { loadRobot, prefetchDescription, type RobotSink } from './loader.ts';
import type { RobotDevice } from './identify.ts';

/**
 * Two parts, in two files: enough to see the order things are said in. The
 * files are served from a `fetch` of the test's own, as a station would serve
 * them, with one address per test so that nothing read is kept from one to the next.
 */
const URDF = `<?xml version="1.0"?>
<robot name="two">
  <link name="base"><visual><geometry><mesh filename="meshes/base.stl"/></geometry></visual></link>
  <link name="arm"><visual><geometry><mesh filename="meshes/arm.stl"/></geometry></visual></link>
  <joint name="shoulder" type="revolute"><parent link="base"/><child link="arm"/><origin xyz="0 0 0.05"/><axis xyz="0 1 0"/><limit lower="-1" upper="1" effort="1" velocity="1"/></joint>
</robot>`;

const device: RobotDevice = { id: 'two', label: 'Two', urdf: 'devices/two/two.urdf', motors: [[{ name: 'shoulder' }]], links: ['base', 'arm'], stand: { at: [0, 0, 0], up: [0, 0, 1], front: [1, 0, 0] }, frames: false };

let served: Record<string, string | null> = {};
/** What the test's fetch was asked for, in its order. */
let asked: string[] = [];
globalThis.fetch = ((input: URL | Request | string) => {
  const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
  asked.push(path);
  const body = served[path];
  return Promise.resolve(
    body === null ? new Response('not found', { status: 404 }) : new Response(body, { status: 200 }),
  );
}) as typeof fetch;

afterEach(() => {
  served = {};
  asked = [];
});

/** Everything the loader says, in the order it says it. */
function record(): RobotSink & { said: string[] } {
  const said: string[] = [];
  return {
    said,
    description: (spec) => {
      said.push(`description ${spec.id}`);
    },
    mesh: (file) => {
      said.push(`mesh ${file}`);
    },
    settled: () => {
      said.push('settled');
    },
  };
}

describe('reading a robot from a station', () => {
  it('says what has arrived, and then that nothing more will', async () => {
    served = { '/devices/two/two.urdf': URDF, '/devices/two/meshes/base.stl': 'base', '/devices/two/meshes/arm.stl': 'arm' };
    const sink = record();
    await loadRobot('two', device, new URL('http://station.test/'), sink);
    expect(sink.said[0]).toBe('description two');
    expect(sink.said.slice(1, 3).sort()).toEqual(['mesh meshes/arm.stl', 'mesh meshes/base.stl']);
    // Last of all, and once: a view holds what has arrived until it hears this.
    expect(sink.said[3]).toBe('settled');
    expect(sink.said).toHaveLength(4);
  });

  it('reads a description first, without its meshes, and loads the robot from the description it kept', async () => {
    served = { '/devices/two/two.urdf': URDF, '/devices/two/meshes/base.stl': 'base', '/devices/two/meshes/arm.stl': 'arm' };
    await prefetchDescription(device, new URL('http://third.test/'));
    // A description and nothing else: the few kilobytes every ghost needs, before the meshes compete for the station.
    expect(asked).toEqual(['/devices/two/two.urdf']);
    const sink = record();
    await loadRobot('two', device, new URL('http://third.test/'), sink);
    // The description is not fetched again; the meshes are, and the robot is said as it is.
    expect(asked.filter((path) => path.endsWith('.urdf'))).toHaveLength(1);
    expect(sink.said[0]).toBe('description two');
    expect(sink.said.at(-1)).toBe('settled');
  });

  it('says that nothing more will arrive when a file could not be read, after those that were', async () => {
    served = { '/devices/two/two.urdf': URDF, '/devices/two/meshes/base.stl': 'base', '/devices/two/meshes/arm.stl': null };
    const sink = record();
    // Both files are asked for together: the one that is there is said before the one that is not ends it.
    await expect(loadRobot('two', device, new URL('http://second.test/'), sink)).rejects.toThrow('meshes/arm.stl: the station answered 404');
    expect(sink.said[0]).toBe('description two');
    expect(sink.said).toContain('mesh meshes/base.stl');
    expect(sink.said.at(-1)).toBe('settled');
    expect(sink.said.filter((line) => line === 'settled')).toHaveLength(1);
  });
});
