import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Clock3, Copy } from "lucide-react";
import { copyToClipboard } from "@/api/clipboard-utils";
import type { Status } from "@/api/cloudSetup";

type Pairing = Extract<Status, { state: "pairing" }>;

function useSecondsLeft(expiresAt: number) {
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const expired = seconds === 0;
  useEffect(() => {
    if (expired) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [expired]);
  return seconds;
}

export default function StationPairing({ pairing, busy, onCancel }: {
  pairing: Pairing;
  busy: boolean;
  onCancel: () => void;
}) {
  const seconds = useSecondsLeft(pairing.expires_at_ms);
  const code = `${pairing.code.slice(0, 5)}-${pairing.code.slice(5)}`;
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (copyState !== "copied") return;
    const id = window.setTimeout(() => setCopyState("idle"), 2000);
    return () => window.clearTimeout(id);
  }, [copyState]);

  async function copy() {
    try {
      await copyToClipboard(code);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  if (!seconds) {
    return (
      <div className="space-y-4">
        <p role="status" className="font-medium">Code expired</p>
        <p className="text-sm text-text-secondary">Start over to get a new pairing code.</p>
        <button type="button" className="min-h-11 w-full rounded-lg bg-surface-tertiary font-medium hover:bg-surface-elevated" disabled={busy} onClick={onCancel}>Start over</button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <p className="text-sm leading-6 text-text-secondary">Choose a workspace in NormaCore Cloud.</p>
        <a
          className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent-success px-4 py-2.5 text-sm font-semibold text-slate-950 hover:brightness-110"
          href={`${pairing.verification_url}#code=${encodeURIComponent(pairing.code)}`}
          target="_blank" rel="noopener noreferrer"
        >
          Review in Cloud <ArrowUpRight size={18} aria-hidden="true" />
        </a>
      </div>
      <div className="space-y-2.5">
        <h2 className="text-sm font-semibold">On another device</h2>
        <p className="text-pretty text-sm leading-5 text-text-secondary">
          Open <span className="select-all font-medium text-text-primary [overflow-wrap:anywhere]">{pairing.verification_url.replace(/^https:\/\//, "")}</span> and enter this code.
        </p>
        <div className="flex items-center justify-between gap-1.5 rounded-lg border border-border-default bg-surface-base px-3 py-2 sm:px-4">
          <code className="select-all whitespace-nowrap font-mono text-[clamp(1.125rem,5.75vw,1.625rem)] font-medium tracking-wider">{code}</code>
          <button type="button"
            onClick={() => void copy()}
            aria-label="Copy pairing code"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium text-text-secondary hover:bg-surface-tertiary hover:text-text-primary sm:w-24"
          >
            {copyState === "copied" ? <Check size={17} className="text-accent-success" /> : <Copy size={17} />}
            <span className="hidden sm:inline">{copyState === "copied" ? "Copied" : "Copy"}</span>
          </button>
        </div>
        <p role="status" className={copyState === "failed" ? "text-sm text-text-secondary" : "sr-only"}>
          {copyState === "failed" ? "Select the code to copy it manually." : copyState === "copied" ? "Code copied" : ""}
        </p>
      </div>
      <div className="border-t border-border-default pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span role="status" className="inline-flex items-center gap-2 font-medium">
            <span className="size-2 rounded-full bg-accent-warning" aria-hidden="true" />Waiting for approval
          </span>
          <span role="timer" className="inline-flex items-center gap-1.5 tabular-nums text-text-secondary">
            <Clock3 size={15} aria-hidden="true" />
            <span className="sr-only">Code expires in</span>
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} left
          </span>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-sm text-text-secondary">
          <span>You can close this tab.</span>
          <button type="button" className="min-h-10 underline decoration-border-subtle underline-offset-4 hover:text-text-primary disabled:opacity-50" disabled={busy} onClick={onCancel}>
            Cancel pairing
          </button>
        </div>
      </div>
    </div>
  );
}
