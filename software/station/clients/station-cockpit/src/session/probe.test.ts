import { describe, expect, it } from 'vitest';
import type { SocketFactory, SocketLike } from '@normacore/station-client';
import { FakeSocket, MockStation } from '@normacore/station-client/testing';
import { probeStation, stationCandidates } from './probe.ts';

/** A socket that opens and then says nothing, as a port with something else behind it does. */
class SilentSocket implements SocketLike {
  binaryType: BinaryType = 'arraybuffer';
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;

  send(): void {
    // Nothing answers.
  }

  close(): void {
    this.readyState = 3;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }
}

const urls = (input: string): string[] => stationCandidates(input).map((candidate) => candidate.url);

describe('station candidates', () => {
  it('never sends a Mesh peer ID to a DNS or WebSocket probe', () => {
    const uri = 'ncmesh://' + '45'.repeat(48) + '?direct=127.0.0.1:47621';
    expect(urls(uri)).toEqual([uri]);
  });

  it('tries the station default port both ways, and the ports a proxy stands on, where no port is typed', () => {
    expect(urls('robot.local')).toEqual([
      'ws://robot.local:8889/api',
      'wss://robot.local:8889/api',
      'wss://robot.local:443/api',
      'ws://robot.local:80/api',
      'wss://robot.local:8443/api',
    ]);
  });

  it('keeps the path and every way to reach it', () => {
    expect(urls('wss://robot.example/gateway/')).toEqual([
      'wss://robot.example:443/gateway',
      'ws://robot.example:443/gateway',
      'ws://robot.example:8889/gateway',
      'wss://robot.example:8889/gateway',
      'ws://robot.example:80/gateway',
      'wss://robot.example:8443/gateway',
    ]);
    expect(urls('https://robot.example')).toEqual([
      'wss://robot.example:443/api',
      'ws://robot.example:443/api',
      'ws://robot.example:8889/api',
      'wss://robot.example:8889/api',
      'ws://robot.example:80/api',
      'wss://robot.example:8443/api',
    ]);
  });

  it('tries only the port typed, both ways, where one is named', () => {
    expect(urls('robot.local:9000')).toEqual(['ws://robot.local:9000/api', 'wss://robot.local:9000/api']);
    // A port the URL would drop is still the port that was typed.
    expect(urls('robot.local:80')).toEqual(['ws://robot.local:80/api', 'wss://robot.local:80/api']);
    expect(urls('wss://robot.local:443/api')).toEqual(['wss://robot.local:443/api', 'ws://robot.local:443/api']);
  });

  it('keeps the label the person would name the site by, not the port a guess uses', () => {
    for (const candidate of stationCandidates('robot.local')) {
      expect(candidate.label).toBe('robot.local');
    }
    for (const candidate of stationCandidates('robot.local:9000')) {
      expect(candidate.label).toBe('robot.local:9000');
    }
    expect(stationCandidates('[fe80::1]:8889')[0]).toMatchObject({ host: '[fe80::1]', port: 8889, label: '[fe80::1]' });
  });

  it('refuses what is not an address before trying anything', () => {
    expect(() => stationCandidates('robot local')).toThrow('The station address contains a space.');
  });
});

describe('probing the candidates', () => {
  it('opens them at once and uses the first that answers, saying what it tried and which one worked', async () => {
    const station = new MockStation();
    const winner = 'ws://127.0.0.1:9000/api';
    const silent: SilentSocket[] = [];
    const factory: SocketFactory = (url) => {
      if (url === winner) {
        const socket = new FakeSocket(station);
        queueMicrotask(() => socket.open());
        return socket;
      }
      const socket = new SilentSocket();
      silent.push(socket);
      queueMicrotask(() => socket.open());
      return socket;
    };
    const said: string[] = [];
    const candidates = stationCandidates('127.0.0.1:9000');
    const run = probeStation(candidates, { socketFactory: factory, timeoutMs: 30, log: (line) => said.push(line) });
    expect(await run.result).toMatchObject({ url: winner, label: '127.0.0.1:9000' });
    expect(said).toContain(`trying ${candidates[0]!.url}`);
    expect(said).toContain(`trying ${candidates[1]!.url}`);
    expect(said).toContain(`answered ${winner}`);
    expect(said).toContain(`using ${winner}`);
    // The other address was let go as soon as the first answered.
    expect(silent).toHaveLength(1);
  });

  it('keeps a station of another version as the fallback, so the real client can say why it will not speak', async () => {
    const station = new MockStation();
    station.serverVersion = 2;
    const factory: SocketFactory = () => {
      const socket = new FakeSocket(station);
      queueMicrotask(() => socket.open());
      return socket;
    };
    const said: string[] = [];
    const run = probeStation(stationCandidates('robot.local:9000'), { socketFactory: factory, timeoutMs: 100, log: (line) => said.push(line) });
    expect((await run.result)?.url).toBe('ws://robot.local:9000/api');
    expect(said.some((line) => line.includes('but not as this client speaks'))).toBe(true);
  });

  it('says when nothing answered, and stops everything when it is stopped', async () => {
    const factory: SocketFactory = () => {
      const socket = new SilentSocket();
      queueMicrotask(() => socket.open());
      return socket;
    };
    const none: string[] = [];
    const run = probeStation(stationCandidates('robot.local:9000'), { socketFactory: factory, timeoutMs: 28, log: (line) => none.push(line) });
    expect(await run.result).toBeNull();
    expect(none).toContain('none of the 2 addresses answered');

    const stopped: string[] = [];
    const waiting = probeStation(stationCandidates('robot.local:9000'), { socketFactory: factory, timeoutMs: 5000, log: (line) => stopped.push(line) });
    waiting.stop();
    expect(await waiting.result).toBeNull();
    expect(stopped).toContain('stopped looking');
  });
});
