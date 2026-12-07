import { useEffect, useRef, useState, type FormEvent } from "react";

type Workspace = { id: string; name: string };
type Status =
  | { state: "ready" | "recover" | "configured" | "saved" | "no_workspaces" }
  | { state: "expired"; station_name: string }
  | { state: "select"; flow_id: string; workspaces: Workspace[] };
type Challenge = { id: string; expires_at_ms: number; next_try_at_ms: number };

const button = "rounded bg-accent-success-bg px-4 py-2 text-sm font-medium text-text-primary disabled:opacity-50";
const field = "w-full rounded border border-border-default bg-surface-base px-3 py-2 text-text-primary";

async function setup<T>(command?: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/cloud-setup", {
    method: command ? "POST" : "GET",
    headers: command ? { "Content-Type": "application/json" } : undefined,
    body: command ? JSON.stringify(command) : undefined,
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Station setup failed.");
  return result as T;
}

export default function CloudSetupPage() {
  const [status, setStatus] = useState<Status>();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [upload, setUpload] = useState(false);
  const [challenge, setChallenge] = useState<Challenge>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);

  useEffect(() => {
    let active = true;
    setup<Status>().then(
      (value) => { if (active) setStatus(value); },
      (failure: Error) => { if (active) setError(failure.message); },
    );
    return () => { active = false; };
  }, []);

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
      if (next?.state === "recover" || next?.state === "expired" || next?.state === "configured" || next?.state === "saved") setStatus(next);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (challenge) {
      void act({ action: "authenticate", email, challenge: challenge.id, code, name, upload });
    } else {
      void act({ action: "request_code", email });
    }
  }

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-6 sm:py-10">
      <section className="space-y-5 rounded-xl border border-border-default bg-surface-primary p-4 sm:p-6">
        <h1 className="text-xl font-semibold text-text-primary">Connect to NormaCore Cloud</h1>
        {error && <p role="alert" className="text-sm text-text-primary">{error}</p>}
        {!status && !error && <p role="status">Loading station setup…</p>}
        {status?.state === "configured" && <p>This station has Cloud configured.</p>}
        {status?.state === "saved" && (
          <p>Cloud settings saved. The station is starting its outbound connection. Check the Stations page in NormaCore Cloud for its online status.</p>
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
              Sign in with an emailed code. This station will connect to NormaCore Cloud and wait for requests from authorized clients.
            </p>
            <label className="block space-y-1">
              <span>Station name</span>
              <input className={field} required disabled={busy} maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="block space-y-1">
              <span>Cloud account email</span>
              <input className={field} type="email" autoComplete="email" required disabled={busy} readOnly={!!challenge} value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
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
                {challenge ? "Sign in" : "Email a code"}
              </button>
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
