// @vitest-environment happy-dom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import MeshAddress from './MeshAddress';

const { link } = vi.hoisted(() => ({ link: 'ncmesh://' + 'b'.repeat(4196) }));
vi.mock('@/api/websocket', () => ({ default: { normFs: {} } }));
vi.mock('@/api/connections', () => ({ permanentInvite: async () => link }));

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'execCommand');
});

it.each([true, false])('copies inside the modal or offers manual selection when clipboard delivery is %s', async allowed => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('isSecureContext', false);
  const mount = document.createElement('div');
  document.body.append(mount);
  const root = createRoot(mount);
  let clipboard = 'previous value';
  // An HTTP browser can report success while leaving the clipboard untouched.
  // A modal makes the rest of the document inert, including body-level fields.
  document.execCommand = () => {
    const active = document.activeElement;
    if (allowed && active instanceof HTMLTextAreaElement && active.closest('dialog[open]')) {
      const transfer = new DataTransfer();
      const event = new ClipboardEvent('copy', { cancelable: true, clipboardData: transfer });
      clipboard = active.dispatchEvent(event)
        ? active.value.slice(active.selectionStart, active.selectionEnd)
        : transfer.getData('text/plain');
    }
    return true;
  };
  try {
    await act(async () => root.render(createElement(MeshAddress, { address: 'ncmesh://' + 'a'.repeat(64) })));
    await act(async () => mount.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!.click());
    const dialog = mount.querySelector('dialog')!;
    await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Copy permanent invite"]')!.click());
    if (allowed) {
      expect(clipboard === link).toBe(true);
      expect(dialog.textContent).toContain('Invite copied');
    } else {
      expect(clipboard).toBe('previous value');
      expect(dialog.textContent).not.toContain('Invite copied');
      const field = dialog.querySelector('input')!;
      field.click();
      expect(field.value.slice(field.selectionStart!, field.selectionEnd!) === link).toBe(true);
    }
    expect(document.querySelector('textarea')).toBeNull();
    await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Close invite"]')!.click());
    expect(mount.querySelector('dialog')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    mount.remove();
  }
});
