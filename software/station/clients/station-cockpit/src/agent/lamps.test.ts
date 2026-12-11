import { describe, expect, it } from 'vitest';
import { commands, wifi_lamp } from '@normacore/station-client';
import { NO_FACTS, type LampFacts, type LampLightFacts, type StationFacts } from '../bench/facts.ts';
import { fieldOf } from '../bench/field.ts';
import type { LampTiming } from '../bench/lamp.ts';
import { ChangeLog } from '../console/changes.ts';
import { Holding } from './held.ts';
import { lampCall } from './lamps.ts';
import type { BenchWorld, ServoWorld, SiteWorld, StationForAgent, World } from './methods.ts';

const SOLID: LampLightFacts = { ok: true, mode: 'solid', color: '#ffaa00', brightness: 40, modes: ['off', 'solid', 'breathe'] };
const lampAs = (address = '192.0.2.10', more: Partial<LampFacts> = {}): LampFacts => ({
  id: `/7f3a/wifi-lamp/${address}/rx`,
  device: '7f3a',
  address,
  online: true,
  signal: 'state',
  command: null,
  error: null,
  light: SOLID,
  ...more,
});

const QUICK: LampTiming = { pollMs: 1, replyMs: 30 };

const SIGNAL = wifi_lamp.WifiLampSignalType;

/** An entry of a lamp's queue, as the station's driver writes one. */
function entry(signalType: wifi_lamp.WifiLampSignalType, lamp: LampFacts, light: LampLightFacts | null, commandId?: Uint8Array): Uint8Array {
  return wifi_lamp.RxEnvelope.encode({
    signalType,
    address: lamp.address,
    online: lamp.online,
    ...(light ? { state: { light: { ok: light.ok, mode: light.mode, color: light.color, bri: light.brightness, modes: light.modes } } } : {}),
    ...(commandId ? { command: { commandId, target: lamp.address } } : {}),
    error: lamp.error ?? '',
  }).finish();
}

/**
 * A site's station with the lamps given. A command written to it is answered as the station's driver answers one:
 * the lamp it names takes the light asked, and its queue is written that the command was taken and what became of
 * it, each with the command's id. `answers` false leaves the queue as it was, as a station whose driver is away
 * would. Its facts stay as they were: the answer is the queue's to give.
 */
function stationOf(lamps: LampFacts[], allowed: boolean, answers = true): ServoWorld & { notes: string[]; sent: ReturnType<wifi_lamp.Command['toJSON']>[] } {
  const facts: StationFacts = { ...NO_FACTS, lamps };
  const queues = new Map(lamps.map((lamp) => [lamp.id, [entry(lamp.online ? SIGNAL.WIFI_LAMP_STATE : SIGNAL.WIFI_LAMP_UNREACHABLE, lamp, lamp.light)]]));
  const notes: string[] = [];
  const sent: ReturnType<wifi_lamp.Command['toJSON']>[] = [];
  return {
    notes,
    sent,
    allowed: () => allowed,
    station: () => 'connected',
    frameAgeMs: () => 120,
    fresh: () => true,
    facts: () => facts,
    robots: () => [],
    enqueue: async (_queue, packets) => {
      const command = commands.StationCommandsPack.decode(packets[0]!).commands[0]!;
      const asked = wifi_lamp.Command.decode(command.body!);
      sent.push(asked.toJSON());
      const lamp = lamps.find((one) => one.address === asked.target);
      if (answers && lamp) {
        const light = { ...lamp.light!, mode: asked.light!.mode || lamp.light!.mode, color: asked.light!.color || lamp.light!.color, brightness: asked.light!.setBri ? (asked.light!.bri ?? 0) : lamp.light!.brightness };
        queues.get(lamp.id)!.push(entry(SIGNAL.WIFI_LAMP_COMMAND, lamp, lamp.light, command.commandId!), entry(SIGNAL.WIFI_LAMP_COMMAND_SUCCESS, lamp, light, command.commandId!));
      }
      return [];
    },
    entriesAfter: async (queue, after) => {
      const all = (queues.get(queue) ?? []).map((data, index) => ({ id: BigInt(index), data }));
      return after === null ? all.slice(-1) : all.filter((one) => one.id > after);
    },
    tail: async () => [],
    entry: async () => Promise.reject(new Error('not in this test')),
    note: (text) => {
      notes.push(text);
    },
  };
}

function siteOf(id: string, servos: ServoWorld): SiteWorld {
  return {
    id,
    label: `${id}.lan`,
    station: () => ({ cameras: [] }) as unknown as StationForAgent,
    bench: () => ({ describe: () => ({ robots: [], cameras: [], links: [], notes: [], problems: [] }), drawn: () => ({ robots: [], streams: [] }) }) as unknown as BenchWorld,
    servos: () => servos,
    views: () => ({ views: () => [], cameras: () => [], setCamera: () => undefined, removeCamera: () => false, fieldOf: () => fieldOf(null), visibility: async () => ({ view: '', samples: 0, objects: [], overall: 0, min: 0, max: 0 }) }),
    signals: () => ({ find: () => [], lanes: () => [], room: 8, automatic: () => true, pin: () => false, unpin: () => undefined, leaveToConsole: () => false, extent: () => null, read: async (_ids, from, to) => ({ first: from, last: to, frames: [], series: new Map() }) }),
  };
}

function worldOf(sites: SiteWorld[], changes = new ChangeLog()): World {
  return {
    sites: () => sites,
    site: (id) => (id === undefined ? (sites[0] ?? null) : (sites.find((site) => site.id === id) ?? null)),
    addSite: () => ({ problem: 'not in this test' }),
    removeSite: () => null,
    window: () => ({ w: 100, h: 100 }),
    seek: () => undefined,
    live: () => undefined,
    settle: async () => ({ settled: true, waitedMs: 0, still: [] }),
    changes: () => changes,
    held: () => new Holding(changes),
    stamp: () => ({ nowMs: changes.now(), change: changes.latest, drawn: changes.latest }),
    restore: () => ({ problem: 'not in this test' }),
    library: () => ({ define: () => null, remove: () => false }),
    panels: () => [],
    layout: () => ({ tree: null, defaultTree: () => ({ component: { kind: 'bench' } }), set: () => undefined }),
  };
}

const result = (answer: Awaited<ReturnType<typeof lampCall>>): Record<string, any> => {
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  return (answer as { result: Record<string, any> }).result;
};
const refusal = (answer: Awaited<ReturnType<typeof lampCall>>): string => {
  expect(answer.ok, JSON.stringify(answer)).toBe(false);
  return (answer as { error: { message: string } }).error.message;
};

describe('lamps.list', () => {
  it('says each lamp of a site by its address, with its light and the modes a call may ask of it', async () => {
    const world = worldOf([siteOf('bench-a', stationOf([lampAs()], false))]);
    const said = result(await lampCall('lamps.list', null, world));
    expect(said.words).toBe(
      [
        'site bench-a (bench-a.lan): motion off; station connected; readings 120 ms old; 1 Wi-Fi lamp',
        '  lamp 192.0.2.10: light solid, #ffaa00, brightness 40 of 255',
        '    its modes: off, solid, breathe',
        'Nothing is wrong with the Wi-Fi lamps on the console.',
      ].join('\n'),
    );
    expect(said.wrong).toEqual([]);
  });

  it('gives each lamp beside the words in full, and says so of a site that has none', async () => {
    const world = worldOf([siteOf('bench-a', stationOf([lampAs()], true)), siteOf('bench-b', stationOf([], false))]);
    const said = result(await lampCall('lamps.list', { detail: 'full' }, world));
    expect(said.words.split('\n')).toEqual([
      'site bench-a (bench-a.lan): motion allowed; station connected; readings 120 ms old; 1 Wi-Fi lamp',
      '  lamp 192.0.2.10: light solid, #ffaa00, brightness 40 of 255',
      '    its modes: off, solid, breathe',
      'site bench-b (bench-b.lan): motion off; station connected; readings 120 ms old; no Wi-Fi lamp',
    ]);
    expect(said.sites).toEqual([
      { id: 'bench-a', label: 'bench-a.lan', motion: 'allowed', station: 'connected', readings: { fresh: true, ageMs: 120 }, lamps: [{ lamp: '192.0.2.10', queue: '/7f3a/wifi-lamp/192.0.2.10/rx', online: true, light: SOLID }] },
      { id: 'bench-b', label: 'bench-b.lan', motion: 'off', station: 'connected', readings: { fresh: true, ageMs: 120 }, lamps: [] },
    ]);
  });

  it('tells of a lamp its station cannot reach as it was last read, and has that as what is wrong', async () => {
    const away = lampAs('192.0.2.11', { online: false, signal: 'unreachable', error: 'connection refused' });
    const world = worldOf([siteOf('bench-a', stationOf([lampAs(), away], false))]);
    const said = result(await lampCall('lamps.list', null, world, 'bench-a'));
    expect(said.words.split('\n')).toEqual([
      'site bench-a (bench-a.lan): motion off; station connected; readings 120 ms old; 2 Wi-Fi lamps',
      '  lamp 192.0.2.10: light solid, #ffaa00, brightness 40 of 255',
      '    its modes: off, solid, breathe',
      '  lamp 192.0.2.11: the station cannot reach it (connection refused); its light last read solid, #ffaa00, brightness 40 of 255',
      '    its modes: off, solid, breathe',
      'What is wrong with the Wi-Fi lamps on site bench-a:',
      '- the station cannot reach Wi-Fi lamp 192.0.2.11 (connection refused): what is told of it is as it was last read',
    ]);
    expect(said.wrong).toEqual([{ site: 'bench-a', lamp: '192.0.2.11', said: 'the station cannot reach Wi-Fi lamp 192.0.2.11 (connection refused): what is told of it is as it was last read' }]);
    // One lamp named is that lamp alone, and what is wrong with it alone: the other's trouble is said to be elsewhere.
    const one = result(await lampCall('lamps.list', { lamp: '192.0.2.10' }, world, 'bench-a'));
    expect(one.words.split('\n')).toEqual([
      'site bench-a (bench-a.lan): motion off; station connected; readings 120 ms old',
      '  lamp 192.0.2.10: light solid, #ffaa00, brightness 40 of 255',
      '    its modes: off, solid, breathe',
      'Nothing is wrong with lamp 192.0.2.10 on site bench-a. 1 more thing is wrong elsewhere: console.describe with "detail": "problems" lists it.',
    ]);
    expect(result(await lampCall('lamps.list', { detail: 'problems' }, world)).words).toBe(
      'What is wrong with the Wi-Fi lamps on the console:\n- the station cannot reach Wi-Fi lamp 192.0.2.11 (connection refused): what is told of it is as it was last read',
    );
  });

  it('refuses a lamp the site has not, and a field it does not take, with what there is', async () => {
    const world = worldOf([siteOf('bench-a', stationOf([lampAs()], false))]);
    expect(refusal(await lampCall('lamps.list', { lamp: 'Lamp' }, world))).toBe('site bench-a: there is no Wi-Fi lamp "Lamp"; the station has 192.0.2.10');
    expect(refusal(await lampCall('lamps.list', { robot: 'Lamp' }, world))).toBe('"lamps.list" takes "site", "detail", "lamp"; not "robot"');
    expect(refusal(await lampCall('lamps.list', null, world, 'bench-z'))).toBe('there is no site "bench-z"; the console shows one: bench-a');
  });
});

describe('lamps.light', () => {
  it('is refused while a person has not allowed motion for the site, and sends nothing', async () => {
    const station = stationOf([lampAs()], false);
    const changes = new ChangeLog();
    const world = worldOf([siteOf('bench-a', station)], changes);
    expect(refusal(await lampCall('lamps.light', { mode: 'off' }, world, undefined, QUICK))).toBe(
      "a lamp's light is a command to its station, made by a person's leave as a move is: motion is not allowed for site bench-a; a person must turn it on in the console's Motion panel",
    );
    expect(station.sent).toEqual([]);
    expect(changes.latest).toBe(0);
  });

  it('turns a light off where motion is allowed, and answers what it is and was, with the change\'s receipt', async () => {
    const station = stationOf([lampAs()], true);
    const changes = new ChangeLog();
    const world = worldOf([siteOf('bench-a', station)], changes);
    const said = result(await lampCall('lamps.light', { mode: 'off' }, world, undefined, QUICK));
    expect(station.sent).toEqual([{ target: '192.0.2.10', light: { mode: 'off' } }]);
    expect(said).toMatchObject({
      site: 'bench-a',
      lamp: '192.0.2.10',
      light: { mode: 'off', color: '#ffaa00', brightness: 40 },
      was: { mode: 'solid', color: '#ffaa00', brightness: 40 },
      words: 'the light of lamp 192.0.2.10 is off (#ffaa00, brightness 40 of 255 when lit); it was solid, #ffaa00, brightness 40 of 255.',
    });
    // It is the agent's change, about that lamp of that site, and the person watching is left a line of it.
    expect(said.receipt).toMatchObject({ change: 1, by: 'agent', changed: [{ site: 'bench-a', lamp: '192.0.2.10', said: 'its light is off (#ffaa00, brightness 40 of 255 when lit); it was solid, #ffaa00, brightness 40 of 255' }] });
    expect(station.notes).toEqual(['agent set the light of lamp 192.0.2.10: off (#ffaa00, brightness 40 of 255 when lit)']);

    // On again, with a colour and a brightness in the one call; what is left out stays.
    const lit = result(await lampCall('lamps.light', { lamp: '192.0.2.10', mode: 'breathe', color: '#00FF88', brightness: 200 }, world, 'bench-a', QUICK));
    expect(station.sent[1]).toEqual({ target: '192.0.2.10', light: { mode: 'breathe', color: '#00ff88', setBri: true, bri: 200 } });
    expect(lit.light).toEqual({ mode: 'breathe', color: '#00ff88', brightness: 200 });
    expect(lit.receipt.change).toBe(2);
  });

  it('has no receipt for a light that was so already, and says it was', async () => {
    const changes = new ChangeLog();
    const world = worldOf([siteOf('bench-a', stationOf([lampAs()], true))], changes);
    const said = result(await lampCall('lamps.light', { mode: 'solid' }, world, undefined, QUICK));
    expect(said.words).toBe('the light of lamp 192.0.2.10 was already solid, #ffaa00, brightness 40 of 255.');
    expect(said).not.toHaveProperty('receipt');
    expect(changes.latest).toBe(0);
  });

  it('says what is wrong with a call before it asks whether motion is allowed, as naming reads and sends nothing', async () => {
    const station = stationOf([lampAs(), lampAs('192.0.2.11')], false);
    const world = worldOf([siteOf('bench-a', station)]);
    const refused = async (params: unknown): Promise<string> => refusal(await lampCall('lamps.light', params, world, undefined, QUICK));
    expect(await refused({ mode: 'off' })).toBe('site bench-a: the station has 2 Wi-Fi lamps: name one as "lamp", by its address: 192.0.2.10, 192.0.2.11');
    expect(await refused({ lamp: '192.0.2.10' })).toBe('a light is asked to be something: "mode", "color" or "brightness", one of them at least');
    expect(await refused({ lamp: '192.0.2.10', mode: 'disco' })).toBe('lamp 192.0.2.10 has no mode "disco"; it has off, solid, breathe');
    // What an agent writes first is most often "on": it is told what turns a light on.
    expect(await refused({ lamp: '192.0.2.10', on: true })).toBe(
      'lamps.light takes "lamp", "mode", "color", "brightness"; not "on"; a light is turned off with "mode": "off", and on with another of its modes ("solid" is a steady light)',
    );
    expect(await refused({ lamp: '192.0.2.10', mode: 'off', site: 'bench-a' })).toBe('lamps.light takes "lamp", "mode", "color", "brightness"; not "site": the site travels beside the parameters, not among them');
    expect(await refused(null)).toBe('lamps.light takes { "lamp"?, "mode"?, "color"?, "brightness"? }: what the light is to be, one of the three at least');
    expect(station.sent).toEqual([]);
  });

  it('says that the station recorded nothing of the command where it did not, and leaves a line of it', async () => {
    const station = stationOf([lampAs()], true, false);
    const changes = new ChangeLog();
    const world = worldOf([siteOf('bench-a', station)], changes);
    expect(refusal(await lampCall('lamps.light', { mode: 'off' }, world, undefined, QUICK))).toBe('the command was sent, and the station recorded nothing of it in 0 s; its light reads solid, #ffaa00, brightness 40 of 255');
    expect(station.notes).toEqual(['agent light, lamp 192.0.2.10: the command was sent, and the station recorded nothing of it in 0 s; its light reads solid, #ffaa00, brightness 40 of 255']);
    expect(changes.latest).toBe(0);
  });

  it('is of the site the call names, and refuses a site the console does not show', async () => {
    const a = stationOf([lampAs()], true);
    const b = stationOf([lampAs('192.0.2.20')], true);
    const world = worldOf([siteOf('bench-a', a), siteOf('bench-b', b)]);
    result(await lampCall('lamps.light', { brightness: 0 }, world, 'bench-b', QUICK));
    expect(a.sent).toEqual([]);
    // A brightness of 0 is one the lamp is to take: the command says that it sets it.
    expect(b.sent).toEqual([{ target: '192.0.2.20', light: { setBri: true, bri: 0 } }]);
    expect(refusal(await lampCall('lamps.light', { mode: 'off' }, world, 'bench-z', QUICK))).toBe('there is no site "bench-z"; the console shows bench-a, bench-b');
  });
});
