import { useRef, useState, type FormEvent } from "react";
import { Navigate, useOutletContext } from "react-router-dom";
import { setup, type Status, type CloudSetup } from "@/api/cloudSetup";
import { copyToClipboard } from "@/api/clipboard-utils";

type Challenge = { id: string; expires_at_ms: number; next_try_at_ms: number };

const button = "rounded bg-accent-success-bg px-4 py-2 text-sm font-medium text-text-primary disabled:opacity-50";
const field = "w-full rounded border border-border-default bg-surface-base px-3 py-2 text-text-primary";

export default function CloudSetupPage() {
  const { status, setStatus, loadError, retry } = useOutletContext<CloudSetup>();
  const [emailSetup, setEmailSetup] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [upload, setUpload] = useState(false);
  const [challenge, setChallenge] = useState<Challenge>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copiedCode, setCopiedCode] = useState("");
  const running = useRef(false);
  const pairingCode = status?.state === "pairing"
    ? `${status.code.slice(0, 5)}-${status.code.slice(5)}`
    : "";

  async function copyPairingCode() {
    setCopiedCode("");
    setError("");
    try {
      await copyToClipboard(pairingCode);
      setCopiedCode(pairingCode);
    } catch {
      setError("Could not copy the pairing code. You can select and copy it manually.");
    }
  }

  async function act(command: Record<string, unknown>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      if (command.action === "request_code") {
        setChallenge(await setup<Challenge>(command));
      } else {
        const next = await setup<Status>(command);
        setStatus(next);
        setCode("");
        if (next.state === "ready") setChallenge(undefined);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Station setup failed.");
      const next = await setup<Status>().catch(() => undefined);
      if (next?.state === "pairing" || next?.state === "recover" || next?.state === "expired" || next?.state === "configured" || next?.state === "saved") setStatus(next);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!emailSetup) {
      void act({ action: "pair", name, upload });
    } else if (challenge) {
      void act({ action: "authenticate", email, challenge: challenge.id, code, name, upload });
    } else {
      void act({ action: "request_code", email });
    }
  }

  if (status?.state === "saved" || status?.state === "configured") return <Navigate to="/" replace />;

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-6 sm:py-10">
      <section className="space-y-5 rounded-xl border border-border-default bg-surface-primary p-4 sm:p-6">
        <h1 className="text-xl font-semibold text-text-primary">Connect to NormaCore Cloud</h1>
        {error && <p role="alert" className="text-sm text-text-primary">{error}</p>}
        {loadError && <div role="alert">{loadError} <button type="button" className="underline" onClick={retry}>Retry</button></div>}
        {!status && !loadError && <p role="status">Loading station setup…</p>}
        {status?.state === "pairing" && (
          <div className="space-y-3">
            <p>Open Cloud to review this Station and choose a workspace.</p>
            <div className="flex flex-wrap items-center gap-3">
              <p className="font-mono text-2xl tracking-wider">{pairingCode}</p>
              <button type="button" className={button} onClick={() => void copyPairingCode()}>Copy code</button>
              {copiedCode === pairingCode && <span role="status">Code copied</span>}
            </div>
            <a className={`${button} inline-block`} href={`${status.verification_url}#code=${encodeURIComponent(status.code)}`} target="_blank" rel="noopener noreferrer">Review in Cloud</a>
            <p className="text-sm text-text-secondary">On another device, open {status.verification_url} and enter the code above.</p>
            <p role="status">Waiting for approval. Code expires at {new Date(status.expires_at_ms).toLocaleTimeString()}. You can close this tab.</p>
            <button type="button" className="block text-sm underline" disabled={busy} onClick={() => void act({ action: "cancel_pairing" })}>Cancel and get a new code</button>
          </div>
        )}
        {status?.state === "recover" && (
          <>
            <p>A token request is pending. Resume it to finish this setup.</p>
            <button type="button" className={button} disabled={busy} onClick={() => void act({ action: "recover" })}>Resume setup</button>
          </>
        )}
        {status?.state === "expired" && (
          <>
            <p>The previous setup expired. Check your workspace’s API tokens for <strong>{status.station_name}</strong>. Revoke it if it was created during the previous setup.</p>
            <button type="button" className={button} disabled={busy} onClick={() => void act({ action: "restart_expired" })}>Start setup again</button>
          </>
        )}
        {status?.state === "no_workspaces" && (
          <>
            <p>This account has no eligible workspaces. Ask a workspace owner to add you.</p>
            <button type="button" className={button} onClick={() => { setChallenge(undefined); setCode(""); setStatus({ state: "ready" }); }}>Use another email</button>
          </>
        )}
        {status?.state === "select" && (
          <div className="space-y-3">
            <h2 className="font-medium">Choose a workspace</h2>
            <ul className="space-y-2">
              {status.workspaces.map((workspace) => (
                <li key={workspace.id}>
                  <button type="button" disabled={busy} className={button}
                    onClick={() => void act({ action: "select", flow_id: status.flow_id, team_id: workspace.id })}>
                    {workspace.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {status?.state === "ready" && (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-text-primary">
              {emailSetup ? "Sign in with an emailed code." : "Name this Station, then choose a workspace in Cloud."}
            </p>
            <label className="block space-y-1">
              <span>Station name</span>
              <input className={field} required disabled={busy} maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            {emailSetup && <label className="block space-y-1">
              <span>Cloud account email</span>
              <input className={field} type="email" autoComplete="email" required disabled={busy} readOnly={!!challenge} value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>}
            <label className="flex items-center gap-2">
              <input type="checkbox" disabled={busy} checked={upload} onChange={(event) => setUpload(event.target.checked)} />
              <span>Enable cloud storage</span>
            </label>
            {challenge && (
              <label className="block space-y-1">
                <span>Sign-in code</span>
                <input className={field} autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required disabled={busy} maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} />
              </label>
            )}
            <div className="flex flex-wrap gap-3">
              <button type="submit" className={button} disabled={busy}>
                {emailSetup ? (challenge ? "Sign in" : "Email a code") : "Get pairing code"}
              </button>
              {!challenge && <button type="button" className="text-sm underline" disabled={busy} onClick={() => {setEmailSetup(!emailSetup); setError("");}}>{emailSetup ? "Use Cloud pairing" : "Use an email code"}</button>}
              {challenge && (
                <button type="button" disabled={busy} className="text-sm underline" onClick={() => { setChallenge(undefined); setCode(""); setError(""); }}>
                  Back
                </button>
              )}
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
