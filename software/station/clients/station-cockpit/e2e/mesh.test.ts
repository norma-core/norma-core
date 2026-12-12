import { describe, expect, it } from 'vitest';
import { CockpitMeshManager, meshRelaysIn, type NativeMeshAddon } from '../electron/mesh';

describe('mesh station manager in Electron main process', () => {
  it('reads --mesh-relay flags and COCKPIT_MESH_RELAYS without duplicates', () => {
    expect(meshRelaysIn(['cockpit', '.'], {})).toEqual([]);
    expect(
      meshRelaysIn(
        ['cockpit', '.', '--mesh-relay', '203.0.113.10:47610', '--mesh-relay=tcp://203.0.113.10:443'],
        { COCKPIT_MESH_RELAYS: '203.0.113.10:47610, 198.51.100.5:47610' },
      ),
    ).toEqual(['203.0.113.10:47610', 'tcp://203.0.113.10:443', '198.51.100.5:47610']);
  });

  it('starts the native mesh client lazily, reference-counts tunnels, and closes cleanly', async () => {
    const calls: string[] = [];
    const fakeNodeId = 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyAhIiMkJSYnKCkqKywtLi8w';
    const fakeAddon: NativeMeshAddon = {
      async startClientJson(cfg) {
        calls.push(`start:${JSON.parse(cfg).stateDir}`);
        return JSON.stringify({
          clientId: 7,
          nodeId: 'localNode',
          shortPrefix: 'localN',
          shareableUri: 'mesh://localNode',
        });
      },
      async openTunnelJson(raw) {
        const parsed = JSON.parse(raw) as { uri: string };
        calls.push(`open:${parsed.uri}`);
        return JSON.stringify({
          tunnelId: 11,
          nodeId: fakeNodeId,
          shortPrefix: 'AQIDBA',
          label: 'dogzilla#AQIDBA',
          cleanUri: `mesh://${fakeNodeId}@203.0.113.10:47610#dogzilla`,
          webListenAddr: '127.0.0.1:54111',
          wsUrl: 'ws://127.0.0.1:54111/api',
          webUrl: 'http://127.0.0.1:54111/',
        });
      },
      async closeTunnelJson(raw) {
        const parsed = JSON.parse(raw) as { target: string };
        calls.push(`closeTunnel:${parsed.target}`);
        return JSON.stringify({ closed: true });
      },
      async closeClientJson(raw) {
        const parsed = JSON.parse(raw) as { clientId: number };
        calls.push(`closeClient:${parsed.clientId}`);
        return JSON.stringify({ closed: true });
      },
    };

    const mgr = new CockpitMeshManager({
      getStateDir: () => '/tmp/cockpit-test-mesh',
      relays: ['203.0.113.10:47610'],
      loadAddon: () => fakeAddon,
    });

    // Lazy: nothing started until a mesh:// station is requested.
    expect(calls).toEqual([]);

    const inviteUri = `mesh://${fakeNodeId}@203.0.113.10:47610?invite=AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA#dogzilla`;
    const t1 = await mgr.openStation(inviteUri);
    const t2 = await mgr.openStation(t1.cleanUri);
    expect(t1.wsUrl).toBe('ws://127.0.0.1:54111/api');
    expect(t1.cleanUri).not.toContain('invite=');
    expect(t2.nodeId).toBe(fakeNodeId);

    // First release only decrements refcount from 2 -> 1; second closes the tunnel.
    await mgr.releaseStation(fakeNodeId);
    expect(calls.filter((c) => c.startsWith('closeTunnel:'))).toEqual([]);
    await mgr.releaseStation(fakeNodeId);
    expect(calls.filter((c) => c.startsWith('closeTunnel:'))).toEqual([`closeTunnel:${fakeNodeId}`]);

    await mgr.closeAll();
    expect(calls.at(-1)).toBe('closeClient:7');
  });
});
