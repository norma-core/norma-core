// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import Long from 'long';
import { meshAddressFromSetup, permanentInvite } from './connections';
import { ErrBufferFull, ErrInvalidResponse, NormFsClient } from './normfs';
import { normfs } from './proto.js';

vi.mock('./websocket.js', () => ({ default: {} }));
const identity = {
  version: Long.ONE,
  meshPeerId: new Uint8Array(48).fill(17),
  meshStatus: normfs.MeshStatus.MS_ENABLED,
};
const address = meshAddressFromSetup(identity)!;
const invite = 'ncmesh://' + 'b'.repeat(4196);

function socket() {
  const client = new NormFsClient();
  const send = vi.spyOn(client, 'send').mockImplementation(() => {});
  const setup = vi.fn();
  client.addEventListener('__setup_response', setup);
  function reply(fields: Partial<normfs.ISetupResponse>) {
    const bytes = normfs.ServerResponse.encode({ setup: { ...identity, ...fields } }).finish();
    client.processStreamFsResponse(normfs.ServerResponse.decode(bytes));
  }
  return { client, reply, send, setup };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('requests a permanent link explicitly and keeps it out of startup events and subscriptions', async () => {
  const { client, send, reply, setup } = socket();
  const ready = client.onOpen();
  expect(send.mock.calls[0][0].setup?.meshShare).toBeUndefined();
  reply({});
  expect(meshAddressFromSetup(await ready)).toBe(address);
  expect(setup).toHaveBeenCalledOnce();
  async function copy(n: number) {
    const link = permanentInvite(client, address);
    expect(send.mock.calls[n][0].setup?.meshShare).toBe(normfs.MeshShare.MSH_INVITE);
    await expect(permanentInvite(client, address)).rejects.toBe(ErrBufferFull);
    reply({ meshInvite: invite });
    expect(await link).toBe(invite);
    expect(setup).toHaveBeenCalledOnce();
  }
  await copy(1);
  await copy(2);
});

it('drops private or late setup replies and clears an outstanding request on disconnect', async () => {
  const { client, reply, setup } = socket();
  const opening = client.onOpen();
  reply({ meshInvite: invite });
  await expect(opening).rejects.toBe(ErrInvalidResponse);
  const link = permanentInvite(client, address);
  client.onClose();
  await expect(link).rejects.toThrow('closed');
  reply({ meshInvite: invite });
  vi.useFakeTimers();
  const late = permanentInvite(client, address);
  vi.advanceTimersByTime(11000);
  await expect(late).rejects.toThrow('timeout');
  reply({ meshInvite: invite });
  expect(setup).not.toHaveBeenCalled();
});

it.each([
  ['another Station', { meshPeerId: new Uint8Array(48) }],
  ['a disabled listener', { meshStatus: normfs.MeshStatus.MS_DISABLED }],
  ['a public ID', { meshInvite: address }],
  ['routing hints', { meshInvite: invite + '?relay=example.org:443' }],
  ['an empty reply', { meshInvite: '' }],
] as const)('refuses %s', async (_reason, data) => {
  const { client, reply } = socket();
  const link = permanentInvite(client, address);
  reply({ meshInvite: invite, ...data });
  await expect(link).rejects.toThrow('private Mesh invite');
});
