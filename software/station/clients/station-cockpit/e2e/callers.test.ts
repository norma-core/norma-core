import { describe, expect, it } from 'vitest';
import { Callers, nameOf, productOf, Sessions } from '../electron/callers.ts';
import { mcpSaid } from '../electron/agent.ts';
import { CALLERS_RECENT_MS } from '../shared/callers.ts';

describe('who calls the link', () => {
  it('keeps a caller seen for five minutes after its last call, and calling while a call is answered', () => {
    let now = 1_000_000;
    let told = 0;
    const callers = new Callers(() => (told += 1), () => now);
    const ended = callers.begin('claude-code', 'servos_pose');
    expect(callers.recent()).toEqual([{ name: 'claude-code', lastMs: 1_000_000, calling: ['servos_pose'] }]);
    // A call that runs long keeps its caller calling, however long ago it began.
    now += CALLERS_RECENT_MS + 1;
    expect(callers.recent()[0]!.calling).toEqual(['servos_pose']);
    ended();
    ended();
    expect(callers.recent()).toEqual([{ name: 'claude-code', lastMs: now, calling: [] }]);
    // Seen by its last call's end, then gone once that is five minutes old.
    now += CALLERS_RECENT_MS;
    expect(callers.recent()).toHaveLength(1);
    now += 1;
    expect(callers.recent()).toEqual([]);
    // Each begin and end, and a sighting, is told; an end said twice is told once.
    expect(told).toBe(2);
    callers.saw('agent.mjs');
    expect(told).toBe(3);
  });

  it('lists those calling first, then the latest seen', () => {
    let now = 0;
    const callers = new Callers(undefined, () => now);
    callers.saw('a');
    now = 10;
    callers.saw('b');
    now = 20;
    callers.begin('c', 'layout_set');
    callers.begin('a', 'screenshot');
    expect(callers.recent().map((one) => one.name)).toEqual(['a', 'c', 'b']);
    callers.begin('a', 'console_wait');
    expect(callers.recent()[0]!.calling).toEqual(['screenshot', 'console_wait']);
  });

  it('names a caller as a menu may show it', () => {
    expect(nameOf('  claude-code \n')).toBe('claude-code');
    expect(nameOf('x'.repeat(60))).toHaveLength(40);
    expect(nameOf(7)).toBe('');
    expect(productOf('claude-code/2.1.0 (external, cli)')).toBe('claude-code');
    expect(productOf('node')).toBe('node');
    expect(productOf(undefined)).toBe('');
  });

  it('names a session by the id it gave, the latest 64 kept', () => {
    const sessions = new Sessions();
    const first = sessions.open('first');
    expect(sessions.nameOf(first)).toBe('first');
    expect(sessions.nameOf('not one')).toBeUndefined();
    expect(sessions.nameOf(undefined)).toBeUndefined();
    for (let made = 0; made < 64; made += 1) {
      sessions.open(`client ${made}`);
    }
    expect(sessions.nameOf(first)).toBeUndefined();
  });

  it('reads an MCP body for the name a client gives and the tools it calls', () => {
    expect(mcpSaid({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'claude-code', version: '2' } } })).toEqual({ introduced: 'claude-code', tools: [] });
    expect(
      mcpSaid([
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'layout_set' } },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'screenshot' } },
      ]),
    ).toEqual({ introduced: '', tools: ['layout_set', 'screenshot'] });
    expect(mcpSaid(null)).toEqual({ introduced: '', tools: [] });
  });
});
