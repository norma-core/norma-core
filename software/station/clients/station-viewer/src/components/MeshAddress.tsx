import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from '@/api/clipboard-utils';

export default function MeshAddress({ address }: { address: string }) {
  const [expanded, setExpanded] = useState(false);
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
      setFeedback('Select the address to copy it manually');
    }
  }

  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <button type="button" className="min-w-0 break-all text-left font-mono text-accent-data hover:underline"
        title={address} aria-expanded={expanded} aria-label={expanded ? 'Collapse Mesh address' : 'Show full Mesh address'}
        onClick={() => setExpanded(!expanded)}>
        {expanded ? <span className="select-all">{address}</span> : `${address.slice(0, 17)}…${address.slice(-8)}`}
      </button>
      <button type="button" className="shrink-0 rounded p-1.5 text-text-secondary hover:bg-surface-tertiary hover:text-text-primary"
        onClick={copy} aria-label="Copy Mesh address" title="Copy Mesh address">
        {feedback === 'Copied' ? <Check size={15} className="text-accent-success" /> : <Copy size={15} />}
      </button>
      <span role="status" className={feedback === 'Copied' ? 'sr-only' : 'text-text-muted'}>{feedback}</span>
    </span>
  );
}
