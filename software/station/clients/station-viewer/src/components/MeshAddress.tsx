import { useEffect, useRef, useState } from 'react';
import { Check, Copy, KeyRound, X } from 'lucide-react';
import { copyToClipboard } from '@/api/clipboard-utils';
import { permanentInvite } from '@/api/connections';
import webSocketManager from '@/api/websocket';

function InviteDialog({ address, close }: { address: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<'ready' | 'copying' | 'copied' | 'error'>('ready');
  const [manual, setManual] = useState<string>();

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function copy() {
    setState('copying');
    try {
      const link = await permanentInvite(webSocketManager.normFs, address);
      if (!dialog.current?.open) return;
      try {
        await copyToClipboard(link, dialog.current);
        setState('copied');
      } catch {
        // Sandboxed Viewers and insecure LAN origins can deny clipboard access.
        setManual(link);
        setState('ready');
      }
    } catch {
      setState('error');
    }
  }

  const action = state === 'copied' ? 'Invite copied' : state === 'copying' ? 'Copying…' : 'Copy permanent invite';

  return (
    <dialog
      ref={dialog}
      aria-label="Permanent Mesh invite"
      onCancel={close}
      className="fixed inset-0 m-auto w-[min(26rem,calc(100%-2rem))] rounded-2xl border border-border-default bg-surface-secondary p-5 text-left text-sm text-text-primary shadow-xl backdrop:bg-black/60"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <KeyRound size={18} className="text-accent-data" />Permanent Mesh invite
        </h2>
        <button type="button" aria-label="Close invite" className="rounded-md p-1.5 hover:bg-surface-tertiary" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <p className="mt-1 break-all font-mono text-xs text-text-muted">{address.slice(0, 17)}…{address.slice(-8)}</p>
      <p className="my-4 leading-relaxed text-text-secondary">
        Share this private link only with people you trust. Anyone with a copy can pair whenever Mesh is on,
        even after a restart. The Station’s peer allowlist still applies.
      </p>
      {manual ? (
        <label className="block">
          Select the link and copy it manually.
          <input
            readOnly spellCheck={false} autoComplete="off" value={manual}
            onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()}
            className="mt-2 w-full select-all rounded-lg border border-border-default bg-surface-primary p-3 font-mono text-xs"
          />
        </label>
      ) : (
        <button type="button" aria-label={action} onClick={() => void copy()} disabled={state === 'copying'}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent-data px-4 py-2.5 font-semibold text-surface-primary disabled:opacity-60">
          {state === 'copied' ? <Check size={16} /> : <Copy size={16} />}
          <span aria-live="polite">{action}</span>
        </button>
      )}
      {state === 'error' && <p role="alert" className="mt-3 text-accent-critical">Invite unavailable. Check the Station connection and try again.</p>}
    </dialog>
  );
}

export default function MeshAddress({ address }: { address: string }) {
  const [expanded, setExpanded] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(''), 2000);
    return () => clearTimeout(timer);
  }, [feedback]);

  async function copy() {
    try {
      await copyToClipboard(address);
      setFeedback('Copied');
    } catch {
      setExpanded(true);
      setFeedback('Select the ID to copy it manually');
    }
  }

  return (
    <>
      <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1">
        <span className="inline-flex min-w-0 max-w-full items-center">
          <button type="button" className="min-w-0 break-all text-left font-mono text-sm text-accent-data hover:underline"
            title={address} aria-expanded={expanded} aria-label={expanded ? 'Collapse Mesh ID' : 'Show full Mesh ID'}
            onClick={() => setExpanded(!expanded)}>
            {expanded ? <span className="select-all">{address}</span> : `${address.slice(0, 17)}…${address.slice(-8)}`}
          </button>
          <button type="button" className="shrink-0 rounded p-1.5 text-text-secondary hover:bg-surface-tertiary hover:text-text-primary"
            onClick={copy} aria-label="Copy Mesh ID" title="Copy Mesh ID for a paired device">
            {feedback === 'Copied' ? <Check size={15} className="text-accent-success" /> : <Copy size={15} />}
          </button>
        </span>
        <button type="button" title="Share a permanent invite with a new peer" aria-haspopup="dialog"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border-default px-2.5 py-1.5 text-xs font-medium text-text-primary hover:bg-surface-tertiary"
          onClick={() => setSharing(true)}>
          <KeyRound size={14} className="text-accent-data" />Invite
        </button>
        <span role="status" className={feedback === 'Copied' ? 'sr-only' : 'text-text-muted'}>{feedback}</span>
      </span>
      {sharing && <InviteDialog key={address} address={address} close={() => setSharing(false)} />}
    </>
  );
}
