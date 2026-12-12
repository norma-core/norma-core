import { afterEach, describe, expect, it } from 'vitest';
import { ConsoleModel } from './model.svelte.ts';

describe('ConsoleModel mesh:// site attachment and invite hygiene', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('refuses mesh:// addresses outside Cockpit desktop with a clear message', () => {
    const model = new ConsoleModel();
    const nodeId = 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyAhIiMkJSYnKCkqKywtLi8w';
    const res = model.connectSite(`mesh://${nodeId}#rover`);
    expect('problem' in res).toBe(true);
    if ('problem' in res) {
      expect(res.problem).toContain('NormaCore Cockpit desktop app');
    }
  });

  it('passes full invite URI to openMeshStation once, while persisting cleanUri on SiteModel and ChangeLog', () => {
    const openedUris: string[] = [];
    const closedTargets: string[] = [];
    const nodeId = 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyAhIiMkJSYnKCkqKywtLi8w';
    const inviteSecret = 'U2VjcmV0SW52aXRlVG9rZW5Gb3JQYWlyaW5nVGVzdDE';

    (globalThis as { window?: unknown }).window = {
      cockpit: {
        version: 7,
        platform: 'linux',
        chrome: '',
        electron: '',
        openMeshStation: (uri: string) => {
          openedUris.push(uri);
          // Leave promise pending so WebSocket is not dialed in Node unit test.
          return new Promise(() => {});
        },
        closeMeshStation: (target: string) => {
          closedTargets.push(target);
        },
      },
    };

    const model = new ConsoleModel();
    const rawInvite = `mesh://${nodeId}@203.0.113.10:47610?invite=${inviteSecret}#dogzilla`;
    const made = model.connectSite(rawInvite);
    expect('site' in made).toBe(true);
    if (!('site' in made)) return;

    expect(openedUris).toEqual([rawInvite]);
    expect(made.site.label).toBe('dogzilla#AQIDBA');
    expect(made.site.id).toBe('dogzilla-aqidba');
    expect(made.site.address).toBe(`mesh://${nodeId}@203.0.113.10:47610#dogzilla`);
    expect(made.site.address).not.toContain(inviteSecret);

    const lastChange = model.changes.since().changes.at(-1);
    expect(JSON.stringify(lastChange)).not.toContain(inviteSecret);

    model.removeSite(made.site.id);
    expect(closedTargets).toEqual([nodeId]);
  });
});
