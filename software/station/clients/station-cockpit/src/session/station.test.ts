import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { StationSession } from './station.svelte.ts';

/** One frame from a real station: five servo buses on one device. */
const recorded = JSON.parse(readFileSync(new URL('../bench/fixtures/five-buses.json', import.meta.url), 'utf8')) as {
  frameId: string;
  entries: Array<{ queue: string; type: string; skipped: boolean; error: string | null; data: unknown }>;
};

/** A session that has had the recorded frame, as from its station. */
function sessionWithFrame(): StationSession {
  const session = new StationSession();
  const frame = {
    id: BigInt(recorded.frameId),
    localStampNs: 1795977431749430149n,
    entries: structuredClone(recorded.entries).map((entry) => ({ queueId: entry.queue, queueType: entry.type, skipped: entry.skipped, error: entry.error, data: entry.data })),
  };
  // The frame arrives as the station's client hands it on.
  (session as unknown as { onFrame(frame: unknown): void }).onFrame(frame);
  return session;
}

describe('the robots a session draws', () => {
  it('follow a change to the bench at once, not with the station next frame', () => {
    const session = sessionWithFrame();
    const drawn = [...session.robots.keys()];
    expect(drawn.length).toBeGreaterThan(0);
    const hidden = drawn[0]!;
    session.bench.apply([{ op: 'set', key: hidden, change: { hidden: true } }]);
    // Still drawn until the session is told: the bench is otherwise followed frame by frame.
    expect(session.robots.has(hidden)).toBe(true);
    const version = session.benchVersion;
    session.benchEdited();
    expect(session.robots.has(hidden)).toBe(false);
    expect(session.benchVersion).toBe(version + 1);
    // And back, where the change is taken back.
    session.bench.undo();
    session.benchEdited();
    expect(session.robots.has(hidden)).toBe(true);
  });
});
