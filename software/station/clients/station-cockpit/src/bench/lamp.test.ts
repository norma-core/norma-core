import { describe, expect, it } from 'vitest';
import { commands, drivers, wifi_lamp } from '@normacore/station-client';
import { NO_FACTS, type LampFacts, type LampLightFacts, type StationFacts } from './facts.ts';
import { lampCommandsQueue, lampNamed, lightProblem, lightSaid, setLight, type LampStation, type LampTiming, type LightAsked } from './lamp.ts';

const QUEUE = '/7f3a/wifi-lamp/192.0.2.10/rx';
const SOLID: LampLightFacts = { ok: true, mode: 'solid', color: '#ffaa00', brightness: 40, modes: ['off', 'solid', 'breathe'] };
const OFF: LampLightFacts = { ...SOLID, mode: 'off' };
const lampAs = (more: Partial<LampFacts> = {}): LampFacts => ({ id: QUEUE, device: '7f3a', address: '192.0.2.10', online: true, signal: 'state', command: null, error: null, light: SOLID, ...more });

/** A test's station answers at once: a poll a millisecond, and a wait of thirty for an answer that never comes. */
const QUICK: LampTiming = { pollMs: 1, replyMs: 30 };

const SIGNAL = wifi_lamp.WifiLampSignalType;
const SIGNALS: Record<LampFacts['signal'], wifi_lamp.WifiLampSignalType> = {
  unknown: SIGNAL.WIFI_LAMP_SIGNAL_TYPE_UNSPECIFIED,
  state: SIGNAL.WIFI_LAMP_STATE,
  command: SIGNAL.WIFI_LAMP_COMMAND,
  success: SIGNAL.WIFI_LAMP_COMMAND_SUCCESS,
  rejected: SIGNAL.WIFI_LAMP_COMMAND_REJECTED,
  failed: SIGNAL.WIFI_LAMP_COMMAND_FAILED,
  unreachable: SIGNAL.WIFI_LAMP_UNREACHABLE,
};

/** An entry of the lamp's queue, as the station's driver writes one: what it is, the lamp's whole state, and the command it is about. */
function entry(signal: LampFacts['signal'], light: LampLightFacts | null, more: { id?: Uint8Array; online?: boolean; error?: string | null } = {}): Uint8Array {
  return wifi_lamp.RxEnvelope.encode({
    signalType: SIGNALS[signal],
    address: '192.0.2.10',
    online: more.online ?? true,
    ...(light ? { state: { light: { ok: light.ok, mode: light.mode, color: light.color, bri: light.brightness, modes: light.modes } } } : {}),
    ...(more.id ? { command: { commandId: more.id, target: '192.0.2.10' } } : {}),
    error: more.error ?? '',
  }).finish();
}

/** What the lamp's driver writes at one moment after a command, given the command's id: an entry, or several at once. */
type Step = (id: Uint8Array) => Uint8Array[];

/**
 * A station with one lamp. Its queue holds the lamp as it was last read; once a command is written, each read of the
 * queue finds what the next of `steps` wrote. Its facts never change: they are the frames a console was handed, which
 * may hold nothing of a command's answer.
 */
function stationWith(lamp: LampFacts = lampAs(), steps: readonly Step[] = [], more: { live?: boolean; allowed?: boolean; others?: LampFacts[]; unread?: 'before' | 'after' } = {}) {
  const facts: StationFacts = { ...NO_FACTS, lamps: [lamp, ...(more.others ?? [])] };
  const written: Uint8Array[] = [entry(lamp.signal, lamp.light, { online: lamp.online, error: lamp.error })];
  let waiting: Step[] | null = null;
  let id: Uint8Array = new Uint8Array();
  const sent: { queue: string; id: string; command: ReturnType<wifi_lamp.Command['toJSON']> }[] = [];
  const reads: (bigint | null)[] = [];
  const station: LampStation = {
    facts: () => facts,
    live: () => more.live ?? true,
    allowed: () => more.allowed ?? true,
    enqueue: async (queue, packets) => {
      for (const packet of packets) {
        for (const command of commands.StationCommandsPack.decode(packet).commands) {
          expect(command.type).toBe(drivers.StationCommandType.STC_WIFI_LAMP_COMMAND);
          id = command.commandId!;
          sent.push({ queue, id: [...id].map((byte) => byte.toString(16).padStart(2, '0')).join(''), command: wifi_lamp.Command.decode(command.body!).toJSON() });
        }
      }
      waiting = [...steps];
      return [];
    },
    entriesAfter: async (queue, after) => {
      expect(queue).toBe(lamp.id);
      reads.push(after);
      if (more.unread === (after === null ? 'before' : 'after')) {
        throw new Error('the station did not answer in time');
      }
      written.push(...(waiting?.shift()?.(id) ?? []));
      const all = written.map((data, index) => ({ id: BigInt(index), data }));
      return after === null ? all.slice(-1) : all.filter((one) => one.id > after);
    },
  };
  return { station, sent, reads };
}

const took: Step = (id) => [entry('command', SOLID, { id })];
const succeeded = (light: LampLightFacts): Step => (id) => [entry('success', light, { id })];
const set = (station: LampStation, asked: LightAsked) => setLight(station, asked, QUICK);

describe('a lamp\'s light, set', () => {
  it('sends one light command to the lamp\'s station, by the lamp\'s address, and answers what the lamp says became of it', async () => {
    const { station, sent } = stationWith(lampAs(), [took, succeeded(OFF)]);
    const outcome = await set(station, { mode: 'off' });
    expect(outcome).toEqual({
      ok: true,
      result: {
        lamp: '192.0.2.10',
        was: { mode: 'solid', color: '#ffaa00', brightness: 40 },
        light: { mode: 'off', color: '#ffaa00', brightness: 40 },
        changed: true,
        said: 'the light of lamp 192.0.2.10 is off (#ffaa00, brightness 40 of 255 when lit); it was solid, #ffaa00, brightness 40 of 255',
      },
    });
    // The station's commands queue is the sibling of the lamp's own; what is left out of the command stays as the lamp has it.
    expect(sent).toHaveLength(1);
    expect(sent[0]!.queue).toBe('/7f3a/commands');
    expect(sent[0]!.command).toEqual({ target: '192.0.2.10', light: { mode: 'off' } });
    expect(sent[0]!.id).toHaveLength(16);
  });

  it('reads the answer off the lamp\'s queue, where no frame the console was handed holds it', async () => {
    // Catches the answer looked for in the frames: the station writes a frame for every entry, and the console's live
    // feed takes the newest at each poll. Here the driver wrote that it took the command, the lamp's answer and its
    // next reading before the console looked again, so its frames went from one reading to the next.
    const dim = { ...SOLID, brightness: 12 };
    const { station, reads } = stationWith(lampAs({ light: dim }), [(id) => [...took(id), ...succeeded({ ...dim, mode: 'off' })(id), entry('state', { ...dim, mode: 'off' })]]);
    const outcome = await set(station, { mode: 'off' });
    expect(outcome.ok && outcome.result).toMatchObject({ light: { mode: 'off', brightness: 12 }, was: { mode: 'solid', brightness: 12 }, changed: true });
    // Where the queue stood is read before the command is sent, and only what was written after it since.
    expect(reads).toEqual([null, 0n]);
  });

  it('takes what the light was from the queue\'s newest entry, not from an older frame', async () => {
    const { station } = stationWith(lampAs(), [took, succeeded(OFF)]);
    // The frame the facts are of says a brightness of 200; the lamp was read again since, at 40, which its queue ends with.
    const behind = { ...station, facts: () => ({ ...NO_FACTS, lamps: [lampAs({ light: { ...SOLID, brightness: 200 } })] }) };
    const outcome = await set(behind, { mode: 'off' });
    expect(outcome.ok && outcome.result.was).toEqual({ mode: 'solid', color: '#ffaa00', brightness: 40 });
  });

  it('says a colour in lower case and a brightness as one the lamp is to take', async () => {
    const lit = { ...SOLID, color: '#00ff88', brightness: 200 };
    const { station, sent } = stationWith(lampAs(), [took, succeeded(lit)]);
    const outcome = await set(station, { color: '#00FF88', brightness: 200 });
    expect(outcome.ok && outcome.result.light).toEqual({ mode: 'solid', color: '#00ff88', brightness: 200 });
    // A brightness of 0 is one too: the command says that it sets it.
    expect(sent[0]!.command).toEqual({ target: '192.0.2.10', light: { color: '#00ff88', setBri: true, bri: 200 } });
  });

  it('says so where the light was so already, and where the lamp took it otherwise than asked', async () => {
    const same = await set(stationWith(lampAs(), [took, succeeded(SOLID)]).station, { mode: 'solid' });
    expect(same.ok && same.result).toMatchObject({ changed: false, said: 'the light of lamp 192.0.2.10 was already solid, #ffaa00, brightness 40 of 255' });
    // A lamp may hold a brightness under what it is asked: what it reads is what is told.
    const dimmer = await set(stationWith(lampAs(), [took, succeeded({ ...SOLID, brightness: 200 })]).station, { brightness: 255 });
    expect(dimmer.ok && dimmer.result.said).toBe(
      'the light of lamp 192.0.2.10 is solid, #ffaa00, brightness 200 of 255; it was solid, #ffaa00, brightness 40 of 255; the lamp took the command and reads brightness 200, not 255',
    );
  });

  it('says what the station or the lamp said where the command was not taken', async () => {
    const rejected = await set(stationWith(lampAs(), [took, (id) => [entry('rejected', SOLID, { id, error: 'invalid light mode' })]]).station, { mode: 'solid' });
    expect(rejected).toEqual({ ok: false, sent: true, problem: 'the station rejected the command: invalid light mode' });
    const failed = await set(stationWith(lampAs(), [took, (id) => [entry('failed', SOLID, { id, online: false, error: 'expired after 3.2 s waiting for the lamp' })]]).station, { mode: 'off' });
    expect(failed).toEqual({ ok: false, sent: true, problem: 'lamp 192.0.2.10 did not take the command: expired after 3.2 s waiting for the lamp' });
  });

  it('takes no entry for the answer but the one with the command\'s id', async () => {
    // Another command's answer, and a reading that happens to be as asked, are not this command's.
    const other = new Uint8Array(8).fill(7);
    const others = await set(stationWith(lampAs(), [took, () => [entry('success', OFF, { id: other }), entry('state', OFF)]]).station, { mode: 'off' });
    expect(others).toEqual({ ok: false, sent: true, problem: 'the station took the command, and recorded no answer to it in 0 s; its light reads off (#ffaa00, brightness 40 of 255 when lit)' });
  });

  it('gives up after its wait where the station records nothing of the command, and says what the light reads', async () => {
    const silent = await set(stationWith().station, { mode: 'off' });
    expect(silent).toEqual({ ok: false, sent: true, problem: 'the command was sent, and the station recorded nothing of it in 0 s; its light reads solid, #ffaa00, brightness 40 of 255' });
  });

  it('sends nothing where the lamp is not there, the light is none it has, the station is away, a person gave no leave, or the lamp is not reached', async () => {
    const refusedBy = async (asked: LightAsked, lamp = lampAs(), more: Parameters<typeof stationWith>[2] = {}): Promise<string> => {
      const { station, sent } = stationWith(lamp, [], more);
      const outcome = await set(station, asked);
      expect(sent, JSON.stringify(asked)).toEqual([]);
      expect(outcome).toMatchObject({ ok: false, sent: false });
      return outcome.ok ? '' : outcome.problem;
    };
    expect(await refusedBy({ lamp: '192.0.2.99', mode: 'off' })).toBe('there is no Wi-Fi lamp "192.0.2.99"; the station has 192.0.2.10');
    expect(await refusedBy({ mode: 'off' }, lampAs(), { others: [lampAs({ id: '/7f3a/wifi-lamp/192.0.2.11/rx', address: '192.0.2.11' })] })).toBe(
      'the station has 2 Wi-Fi lamps: name one as "lamp", by its address: 192.0.2.10, 192.0.2.11',
    );
    expect(await refusedBy({})).toBe('a light is asked to be something: "mode", "color" or "brightness", one of them at least');
    expect(await refusedBy({ mode: 'disco' })).toBe('lamp 192.0.2.10 has no mode "disco"; it has off, solid, breathe');
    expect(await refusedBy({ color: 'orange' })).toBe('"color" is a colour as "#rrggbb"');
    expect(await refusedBy({ brightness: 256 })).toBe('"brightness" is a whole number from 0 to 255');
    expect(await refusedBy({ brightness: 12.5 })).toBe('"brightness" is a whole number from 0 to 255');
    expect(await refusedBy({ mode: 'off' }, lampAs(), { live: false })).toBe('the station is not connected, or its readings have stopped');
    expect(await refusedBy({ mode: 'off' }, lampAs(), { allowed: false })).toBe('motion is not allowed for this site; a person must turn it on in the console');
    expect(await refusedBy({ mode: 'off' }, lampAs({ online: false, signal: 'unreachable', error: 'connection refused' }))).toBe('the station could not reach lamp 192.0.2.10 when it last tried (connection refused)');
    // A queue that cannot be read has no answer to wait for: the command is not sent.
    expect(await refusedBy({ mode: 'off' }, lampAs(), { unread: 'before' })).toBe('the queue of lamp 192.0.2.10 could not be read: the station did not answer in time');
  });

  it('says that the station did not take a command it could not be written, and that an answer could not be read', async () => {
    const { station } = stationWith();
    const outcome = await set({ ...station, enqueue: () => Promise.reject(new Error('the socket closed')) }, { mode: 'off' });
    expect(outcome).toEqual({ ok: false, sent: false, problem: 'the station did not take the command: the socket closed' });
    const unread = await set(stationWith(lampAs(), [took, succeeded(OFF)], { unread: 'after' }).station, { mode: 'off' });
    expect(unread).toEqual({ ok: false, sent: true, problem: 'the command was sent, and the queue of lamp 192.0.2.10 could not be read for its answer: the station did not answer in time' });
  });
});

describe('a lamp, named and said', () => {
  it('is the station\'s only lamp where none is named, and none where the station has none', () => {
    const one = lampAs();
    expect(lampNamed({ ...NO_FACTS, lamps: [one] })).toEqual({ lamp: one });
    expect(lampNamed({ ...NO_FACTS, lamps: [one] }, '192.0.2.10')).toEqual({ lamp: one });
    expect(lampNamed(NO_FACTS)).toEqual({ problem: 'the station has no Wi-Fi lamp' });
    expect(lampNamed(NO_FACTS, '192.0.2.10')).toEqual({ problem: 'there is no Wi-Fi lamp "192.0.2.10"; the station has none' });
  });

  it('takes any mode of a lamp that lists none, as long as it is a name', () => {
    // A lamp not read yet, or one that does not list its modes: the lamp itself says what it has not.
    expect(lightProblem(lampAs({ light: null }), { mode: 'sparkle' })).toBeNull();
    expect(lightProblem(lampAs({ light: null }), { mode: 'two words' })).toBe('"mode" is "off" or another of the lamp\'s modes');
  });

  it('finds the commands queue beside the lamp\'s own, on a station with an id and on one without', () => {
    expect(lampCommandsQueue({ id: '/7f3a/wifi-lamp/192.0.2.10/rx' })).toBe('/7f3a/commands');
    expect(lampCommandsQueue({ id: 'wifi-lamp/192.0.2.10/rx' })).toBe('commands');
  });

  it('says a light in a few words, and an unlit one with what it keeps for when it is lit', () => {
    expect(lightSaid({ mode: 'breathe', color: '#00ff88', brightness: 255 })).toBe('breathe, #00ff88, brightness 255 of 255');
    expect(lightSaid({ mode: 'off', color: '', brightness: 0 })).toBe('off (brightness 0 of 255 when lit)');
  });
});
