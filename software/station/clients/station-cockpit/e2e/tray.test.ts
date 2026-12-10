import { describe, expect, it, vi } from 'vitest';
import { fallbackRows, isPicture, templateOf, withVersion } from '../electron/tray-menu.ts';
import type { TrayRow } from '../shared/tray.ts';

const png = { x1: new Uint8Array([1]), x2: new Uint8Array([2]) };

describe("the tray's menu as Electron builds it", () => {
  it('makes each row an item, with its picture, its key shown and never bound, and its choice handed on', () => {
    const act = vi.fn();
    const rows: TrayRow[] = [
      { kind: 'item', label: 'Copy agent URL — http://127.0.0.1:47632/mcp.md', icon: png, action: { do: 'copy', text: 'x' }, accelerator: 'CommandOrControl+C' },
      { kind: 'separator' },
      { kind: 'item', label: 'Bus 1 · 6 servos', enabled: false },
      { kind: 'item', label: 'bench-a', submenu: [{ kind: 'item', label: 'Turn motion off here', action: { do: 'motion-off', site: 'bench-a' } }] },
    ];
    const template = templateOf(rows, (made) => `image of ${made.x1[0]}`, act);
    expect(template[0]).toMatchObject({ label: rows[0]!.kind === 'item' ? rows[0]!.label : '', enabled: true, icon: 'image of 1', accelerator: 'CommandOrControl+C', registerAccelerator: false });
    expect(template[1]).toEqual({ type: 'separator' });
    expect(template[2]).toEqual({ label: 'Bus 1 · 6 servos', enabled: false });
    template[0]!.click!(undefined as never, undefined, undefined as never);
    expect(act).toHaveBeenCalledWith({ do: 'copy', text: 'x' });
    const own = (template[3]!.submenu as Array<{ click?: () => void; label?: string }>)[0]!;
    expect(own.label).toBe('Turn motion off here');
    own.click!();
    expect(act).toHaveBeenLastCalledWith({ do: 'motion-off', site: 'bench-a' });
  });

  it('has a plain menu before the page paints one: the URL where the link is on, the window, and out', () => {
    expect(fallbackRows(undefined).map((row) => (row.kind === 'item' ? row.label : '---'))).toEqual(['Show console', 'Quit NormaCore Cockpit']);
    expect(fallbackRows('http://127.0.0.1:1/mcp.md').map((row) => (row.kind === 'item' ? row.label : '---'))).toEqual([
      'Copy agent URL — http://127.0.0.1:1/mcp.md',
      '---',
      'Show console',
      'Quit NormaCore Cockpit',
    ]);
  });

  it('says which build is running in every menu, before the way back to the window, and copies it', () => {
    // Catches a menu that lost the version, painted by the page or the plain one: which build runs could then be told
    // only from a terminal.
    const version = { label: '0.1.0-beta.12 · a8cc5ae', text: '0.1.0-beta.12+a8cc5ae' };
    const slot = { x1: new Uint8Array([9]), x2: new Uint8Array([9]) };
    const painted: TrayRow[] = [
      { kind: 'item', label: 'Copy agent URL — x', action: { do: 'copy', text: 'x' } },
      { kind: 'separator' },
      { kind: 'item', label: 'Show console', icon: slot, action: { do: 'show' } },
      { kind: 'item', label: 'Quit NormaCore Cockpit', icon: slot, action: { do: 'quit' } },
    ];
    const rows = withVersion(painted, version);
    expect(rows.map((row) => (row.kind === 'item' ? row.label : '---'))).toEqual([
      'Copy agent URL — x',
      '---',
      'Copy version — 0.1.0-beta.12 · a8cc5ae',
      'Show console',
      'Quit NormaCore Cockpit',
    ]);
    // In line with the rows round it, and a click copies the version string.
    expect(rows[2]).toMatchObject({ icon: slot, action: { do: 'copy', text: '0.1.0-beta.12+a8cc5ae' } });
    expect(withVersion(fallbackRows(undefined), version).map((row) => (row.kind === 'item' ? row.label : '---'))).toEqual([
      'Copy version — 0.1.0-beta.12 · a8cc5ae',
      'Show console',
      'Quit NormaCore Cockpit',
    ]);
    // A menu with no way to the window still says it, last.
    expect(withVersion([{ kind: 'item', label: 'a' }], version).at(-1)).toMatchObject({ label: 'Copy version — 0.1.0-beta.12 · a8cc5ae' });
  });

  it('shows only what is a picture', () => {
    expect(isPicture({ shape: 'bar', icon: png, tooltip: 't', menu: [] })).toBe(true);
    expect(isPicture({ shape: 'bar', icon: { x1: [1], x2: [2] }, tooltip: 't', menu: [] })).toBe(false);
    expect(isPicture({ icon: png, menu: [] })).toBe(false);
    expect(isPicture(null)).toBe(false);
  });
});

describe('whether a Linux panel shows tray icons', () => {
  it('takes only a plain true from the watcher for a host, and no answer for none', async () => {
    const { hostSaid, trayHosted } = await import('../electron/tray-host.ts');
    expect(hostSaid('(<true>,)\n')).toBe(true);
    expect(hostSaid('(<false>,)\n')).toBe(false);
    expect(hostSaid('')).toBe(false);
    type Done = (error: Error | null, stdout: string) => void;
    const answering = (error: Error | null, stdout: string) => ((_file: string, _args: string[], _options: unknown, done: Done) => done(error, stdout)) as never;
    expect(await trayHosted(answering(null, '(<true>,)\n'))).toBe(true);
    // No watcher on the bus, as on a GNOME without the extension: gdbus fails, and prints nothing to read.
    expect(await trayHosted(answering(new Error('GDBus.Error: The name is not activatable'), ''))).toBe(false);
    expect(
      await trayHosted((() => {
        throw new Error('spawn gdbus ENOENT');
      }) as never),
    ).toBe(false);
  });
});
