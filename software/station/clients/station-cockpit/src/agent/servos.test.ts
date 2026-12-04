import { describe, expect, it } from 'vitest';
import type { StationFacts } from '../bench/facts.ts';
import type { BenchWorld, SiteWorld, StationForAgent, ServoWorld, World } from './methods.ts';
import { servoCall } from './servos.ts';
import { ChangeLog } from '../console/changes.ts';

const facts: StationFacts = {
  frameId: '1',
  timeMs: 0,
  servoDevices: [
    {
      id: 'st3215',
      buses: [
        {
          key: 'SER|/dev/ttyACM0',
          device: 'st3215',
          port: '/dev/ttyACM0',
          adapter: 'SER',
          vid: null,
          pid: null,
          baud: null,
          product: null,
          motors: [
            {
              id: 1,
              range: { min: 1000, max: 3000, calibrated: true },
              live: { position: 2000, velocity: 0, current: 10, voltageDecivolts: 120, voltageMinDecivolts: 110, voltageMaxDecivolts: 140, temperatureC: 34, torque: false, moving: false, status: 0, goal: 2000 },
              ageMs: 0,
              error: null,
            },
          ],
          listed: [1],
          voltageDecivolts: 120,
        },
      ],
    },
  ],
  jointQueues: [],
  mirroring: [],
  cameras: [],
  queues: [{ id: '/ns/st3215/inference', type: 'QDT_ST3215_INFERENCE', state: 'read', error: null }],
};

/** A site's servos with a person's permission as given, and a note of what an agent did. */
function servosFor(allowed: boolean): ServoWorld & { notes: string[] } {
  const notes: string[] = [];
  return {
    notes,
    allowed: () => allowed,
    station: () => 'connected',
    frameAgeMs: () => 0,
    fresh: () => true,
    facts: () => facts,
    robots: () => [{ key: 'bus:SER|/dev/ttyACM0', label: 'Lamp', jointMotors: [1] }],
    enqueue: async () => [],
    note: (text) => {
      notes.push(text);
    },
  };
}

function worldWith(servos: ServoWorld, changes = new ChangeLog()): World {
  const site: SiteWorld = {
    id: 'arc',
    label: 'bench-a.lan',
    station: () => ({}) as StationForAgent,
    bench: () => ({}) as BenchWorld,
    servos: () => servos,
    views: () => ({ views: () => [], cameras: () => [], setCamera: () => undefined, removeCamera: () => false, visibility: async () => ({ view: '', samples: 0, objects: [], overall: 0, min: 0, max: 0 }) }),
    signals: () => ({ find: () => [], lanes: () => [], room: 8, automatic: () => true, pin: () => false, unpin: () => undefined, leaveToConsole: () => false, extent: () => null, read: async (_ids, from, to) => ({ first: from, last: to, frames: [], series: new Map() }) }),
  };
  return {
    sites: () => [site],
    site: (id) => (id === undefined || id === 'arc' ? site : null),
    addSite: () => ({ problem: 'not in this test' }),
    removeSite: () => null,
    window: () => ({ w: 100, h: 100 }),
    seek: () => undefined,
    live: () => undefined,
    settle: async () => ({ settled: true, waitedMs: 0, still: [] }),
    changes: () => changes,
    stamp: () => ({ nowMs: changes.now(), change: changes.latest, drawn: changes.latest }),
    restore: () => ({ problem: 'not in this test' }),
    library: () => ({ define: () => null, remove: () => false }),
    layout: () => ({
      tree: null,
      defaultTree: () => ({ kind: 'bench' }) as never,
      set: () => undefined,
      undo: () => false,
      redo: () => false,
      canUndo: () => false,
      canRedo: () => false,
    }),
  };
}

const result = (answer: Awaited<ReturnType<typeof servoCall>>): Record<string, any> => {
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
  return (answer as { result: Record<string, any> }).result;
};

describe('servos.list', () => {
  it('tells each bus and motor, its state, and whether motion is allowed', async () => {
    const said = result(await servoCall('servos.list', null, worldWith(servosFor(true))));
    expect(said.words).toContain('motion allowed');
    expect(said.words).toContain('1 servo');
    expect(said.sites).toEqual([
      expect.objectContaining({
        id: 'arc',
        label: 'bench-a.lan',
        motion: 'allowed',
        station: 'connected',
        readings: { fresh: true, ageMs: 0 },
        buses: [
          expect.objectContaining({
            serial: 'SER',
            port: '/dev/ttyACM0',
            key: 'SER|/dev/ttyACM0',
            voltageV: 12,
            motors: [
              expect.objectContaining({
                id: 1,
                robot: 'bus:SER|/dev/ttyACM0',
                joint: 1,
                position: 2000,
                goal: null,
                goalHeld: false,
                range: { min: 1000, max: 3000, calibrated: true },
                torque: false,
                moving: false,
                status: 0,
                currentMa: 10,
                voltageV: 12,
                voltageFloorV: 11,
                temperatureC: 34,
                ageMs: 0,
                error: null,
              }),
            ],
          }),
        ],
      }),
    ]);
  });

  it('says a site the console does not show', async () => {
    const answer = await servoCall('servos.list', null, worldWith(servosFor(false)), 'nope');
    expect(answer).toMatchObject({ ok: false, error: { message: expect.stringContaining('there is no site "nope"') } });
  });
});

describe('servos.move and servos.release', () => {
  it('are refused when motion is off, without touching the station', async () => {
    const servos = servosFor(false);
    const move = await servoCall('servos.move', { bus: 'SER', motor: 1, by: 10 }, worldWith(servos));
    expect(move).toMatchObject({ ok: false, error: { message: expect.stringContaining('motion is not allowed') } });
    const release = await servoCall('servos.release', { bus: 'SER' }, worldWith(servos));
    expect(release).toMatchObject({ ok: false, error: { message: expect.stringContaining('motion is not allowed') } });
    expect(servos.notes).toEqual([]);
  });

  it('checks the move parameters before touching the station', async () => {
    const servos = servosFor(true);
    const world = worldWith(servos);
    expect(await servoCall('servos.move', { bus: 'SER', motor: 1, to: 2010, target: 1 }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('not "target"') },
    });
    expect(await servoCall('servos.move', { motor: 1, by: 10 }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"bus"') },
    });
    expect(await servoCall('servos.move', { bus: 'SER', motor: '1', by: 10 }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"motor"') },
    });
    expect(await servoCall('servos.move', { bus: 'SER', motor: 1, by: '10' }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"by"') },
    });
    expect(await servoCall('servos.release', { bus: 'SER', motor: 1, all: true }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('not "all"') },
    });
    expect(servos.notes).toEqual([]);
  });

  it('answers a move to the pose the joint already holds without writing anything', async () => {
    const servos = servosFor(true);
    const said = result(await servoCall('servos.move', { bus: 'SER', motor: 1, to: 2000 }, worldWith(servos)));
    expect(said).toMatchObject({ site: 'arc', bus: 'SER', motor: 1, from: 2000, settled: 2000, holding: false, nudges: 0 });
    expect(said.words).toContain('already at 2000');
    expect(servos.notes).toEqual(['agent moved bus SER motor 1: 2000 -> 2000; torque off']);
  });

  it('logs a servo written to as the agent\'s change, made when the call began and at rest when it ended; and nothing where none was written to', async () => {
    const clock = { now: 5000 };
    const changes = new ChangeLog(() => clock.now);
    // Motor 1 holds with torque on: letting it go writes to it, and the station answers a moment later.
    const held = structuredClone(facts);
    held.servoDevices[0]!.buses[0]!.motors[0]!.live!.torque = true;
    let reading = held;
    const servos: ServoWorld = {
      ...servosFor(true),
      facts: () => reading,
      enqueue: async () => {
        clock.now += 300;
        reading = facts;
        return [];
      },
    };
    const said = result(await servoCall('servos.release', { bus: 'SER', motor: 1 }, worldWith(servos, changes)));
    expect(said.words).toContain('motor 1 released at 2000');
    // The call keeps what it answered, and gains the change's receipt.
    expect(said).toMatchObject({ site: 'arc', bus: 'SER', motors: [{ id: 1, torque: false }], receipt: { change: 1, by: 'agent' } });
    expect(changes.since().changes).toEqual([
      { change: 1, by: 'agent', atMs: 5000, doneAtMs: clock.now, changed: [{ site: 'arc', robot: 'bus:SER|/dev/ttyACM0', said: 'motor 1 released at 2000' }] },
    ]);
    expect(clock.now).toBeGreaterThanOrEqual(5300);
    // Free already: nothing is written, and nothing is logged. Nor for a move to where the joint is.
    const free = result(await servoCall('servos.release', { bus: 'SER' }, worldWith(servosFor(true), changes)));
    const there = result(await servoCall('servos.move', { bus: 'SER', motor: 1, to: 2000 }, worldWith(servosFor(true), changes)));
    expect(changes.latest).toBe(1);
    // A call that changed nothing has no receipt, and its words say that nothing moved.
    expect(free).not.toHaveProperty('receipt');
    expect(free.words).toContain('was already free');
    expect(there).not.toHaveProperty('receipt');
    expect(there.words).toContain('already at 2000');
  });
});

describe('servos.pose', () => {
  it('is refused when motion is off, without touching the station', async () => {
    const servos = servosFor(false);
    const answer = await servoCall('servos.pose', { bus: 'SER', poses: [{ 1: 2010 }] }, worldWith(servos));
    expect(answer).toMatchObject({ ok: false, error: { message: expect.stringContaining('motion is not allowed') } });
    expect(servos.notes).toEqual([]);
  });

  it('checks its parameters before touching the station', async () => {
    const servos = servosFor(true);
    const world = worldWith(servos);
    expect(await servoCall('servos.pose', { bus: 'SER', poses: [{ 1: 2010 }], motor: 1 }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('not "motor"') },
    });
    expect(await servoCall('servos.pose', { poses: [{ 1: 2010 }] }, world)).toMatchObject({ ok: false, error: { message: expect.stringContaining('"bus"') } });
    expect(await servoCall('servos.pose', { bus: 'SER', poses: { 1: 2010 } }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"poses" is a list') },
    });
    expect(await servoCall('servos.pose', { bus: 'SER', poses: [{ 1: 2010 }], speed: 'fast' }, world)).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('"speed" is a number') },
    });
    expect(servos.notes).toEqual([]);
  });

  it('says in words a pose that asks too much of a joint, and notes it', async () => {
    const servos = servosFor(true);
    const answer = await servoCall('servos.pose', { bus: 'SER', poses: [{ 1: 2040 }, { 1: 2110 }] }, worldWith(servos));
    expect(answer).toMatchObject({
      ok: false,
      error: { message: 'pose 2 asks motor 1 to go 70 ticks from where pose 1 left it, 2040; a pose may be at most 64 ticks from the last.' },
    });
    expect(servos.notes).toEqual(['agent poses: pose 2 asks motor 1 to go 70 ticks from where pose 1 left it, 2040; a pose may be at most 64 ticks from the last']);
  });
});
