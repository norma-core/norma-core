import { afterEach, expect, it, vi } from 'vitest';
import { appendHash } from './asset-hashes';
import { cloudViewerSocket } from './platform';

const meshId = 'aB_Z-2Qj'.repeat(8);
const prefix = `/stations/${meshId}/viewer/${'b'.repeat(64)}/`;

afterEach(() => {
  vi.unstubAllGlobals();
});

it('preserves the case-sensitive Mesh ID in the Cloud WebSocket path', () => {
  vi.stubGlobal('document', { baseURI: 'https://cloud.example.test' + prefix });
  expect(cloudViewerSocket()).toEqual({
    path: `/stations/${meshId}/viewer/ws`,
    protocols: ['norm-station-viewer', 'b'.repeat(64)],
  });
});

it('scopes a URDF and its absolute mesh URL to the viewer exactly once', () => {
  const origin = 'https://cloud.example.test';
  vi.stubGlobal('document', { baseURI: origin + prefix });
  vi.stubGlobal('window', { location: { origin } });

  const urdf = new URL(appendHash('/devices/lamp/nc_lamp.urdf'));
  const mesh = new URL(appendHash(new URL('meshes/base_bottom.stl', urdf).href));
  expect(urdf.pathname).toBe(prefix + 'devices/lamp/nc_lamp.urdf');
  expect(mesh.pathname).toBe(prefix + 'devices/lamp/meshes/base_bottom.stl');
  expect(urdf.searchParams.has('hash')).toBe(true);
  expect(mesh.searchParams.has('hash')).toBe(true);
});
