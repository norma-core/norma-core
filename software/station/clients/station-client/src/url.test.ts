import { describe, expect, it } from 'vitest';
import {
  InvalidStationAddress,
  isMeshStationAddress,
  parseMeshStationAddress,
  parseStationAddress,
  toWebUrl,
} from './url.js';

describe('station address', () => {
  it('fills in the station default port and the NormFS path', () => {
    expect(parseStationAddress('robot.local')).toMatchObject({
      url: 'ws://robot.local:8889/api',
      label: 'robot.local',
      host: 'robot.local',
      port: 8889,
      secure: false,
    });
    expect(parseStationAddress(' 10.0.0.5:9000 ').url).toBe('ws://10.0.0.5:9000/api');
    expect(parseStationAddress('[fe80::1]:8889').label).toBe('[fe80::1]');
  });

  it('keeps a port that is the scheme default where it was typed', () => {
    // A URL drops `:80` and `:443`; the station still has to be reached where the person said.
    expect(parseStationAddress('robot.local:80')).toMatchObject({ url: 'ws://robot.local/api', port: 80, label: 'robot.local:80' });
    expect(parseStationAddress('ws://robot.local:80/api')).toMatchObject({ port: 80, label: 'robot.local:80' });
    expect(parseStationAddress('wss://robot.example:443')).toMatchObject({ url: 'wss://robot.example/api', port: 443, label: 'robot.example', secure: true });
    expect(parseStationAddress('[fe80::1]:80')).toMatchObject({ port: 80, label: '[fe80::1]:80' });
  });

  it('accepts the web address the docs tell people to open', () => {
    expect(parseStationAddress('http://robot.local:8889').url).toBe('ws://robot.local:8889/api');
    expect(parseStationAddress('https://robot.example').url).toBe('wss://robot.example/api');
    expect(parseStationAddress('https://robot.example')).toMatchObject({ secure: true, port: 443, label: 'robot.example' });
    expect(parseStationAddress('wss://robot.example/gateway/').url).toBe('wss://robot.example/gateway');
  });

  it('keeps an explicit path for stations behind a proxy', () => {
    expect(parseStationAddress('ws://proxy.example/station-7/api').url).toBe('ws://proxy.example:8889/station-7/api');
  });

  it('rejects what cannot be a station, with a reason', () => {
    const reasons = ['', 'robot local', 'ftp://robot.local', 'ws://user:secret@robot.local', 'ws://'].map(
      (input) => {
        try {
          parseStationAddress(input);
          return 'accepted';
        } catch (error) {
          return error instanceof InvalidStationAddress ? error.message : 'wrong error';
        }
      },
    );
    expect(reasons).toEqual([
      'Enter the station address.',
      'The station address contains a space.',
      '"ftp://" is not supported; use ws:// or wss://.',
      'Do not put credentials in the station address.',
      '"ws://" is not a station address.',
    ]);
  });

  it('derives the web interface address', () => {
    expect(toWebUrl(parseStationAddress('robot.local:9000'))).toBe('http://robot.local:9000/');
    expect(toWebUrl(parseStationAddress('wss://robot.example/api?token=1'))).toBe('https://robot.example/');
  });

  it('parses mesh:// station addresses, strips invite tokens in cleanUri, and redacts errors', () => {
    const nodeIdHex = '0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f30';
    const inviteB64 = 'U2VjcmV0SW52aXRlVG9rZW5Gb3JQYWlyaW5nVGVzdDE';
    const raw = `mesh://${nodeIdHex}@203.0.113.10:47610?tcp=203.0.113.10:443&direct=192.168.1.50:47610&invite=${inviteB64}#dogzilla`;
    expect(isMeshStationAddress(raw)).toBe(true);
    expect(isMeshStationAddress('robot.local:8889')).toBe(false);

    const parsed = parseMeshStationAddress(raw);
    expect(parsed.nodeId).toHaveLength(64);
    expect(parsed.label).toBe(`dogzilla#${parsed.shortPrefix}`);
    expect(parsed.relays).toEqual(['203.0.113.10:47610']);
    expect(parsed.tcpRelays).toEqual(['203.0.113.10:443']);
    expect(parsed.directAddrs).toEqual(['192.168.1.50:47610']);
    expect(parsed.hasInvite).toBe(true);
    expect(parsed.cleanUri).not.toContain('invite=');
    expect(parsed.uri).toContain(`invite=${inviteB64}`);

    // Malformed relay alongside a valid invite token must redact the query in diagnostics.
    expect(() =>
      parseMeshStationAddress(`mesh://${parsed.nodeId}?invite=${inviteB64}&relay=bad_endpoint#rover`),
    ).toThrowError(InvalidStationAddress);
    try {
      parseMeshStationAddress(`mesh://${parsed.nodeId}?invite=${inviteB64}&relay=bad_endpoint#rover`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      expect(msg).not.toContain(inviteB64);
      expect(msg).toContain('?<redacted>#rover');
    }
  });
});
