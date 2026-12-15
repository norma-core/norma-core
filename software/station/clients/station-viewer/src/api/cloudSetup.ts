import { useEffect, useState } from "react";

type Workspace = { id: string; name: string };
export type Status = { mesh_enabled: boolean } & (
  | { state: "ready" | "recover" | "no_workspaces" }
  | { state: "saved" | "configured"; station_url?: string; registration?: "registering" | "registered" | "retrying" | "stopped" }
  | { state: "expired"; station_name: string }
  | { state: "pairing"; code: string; verification_url: string; expires_at_ms: number }
  | { state: "select"; flow_id: string; workspaces: Workspace[] }
);
export async function setup<T>(command?: Record<string, unknown>): Promise<T> {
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

export function useCloudSetup(local: boolean) {
  const [status, setStatus] = useState<Status>();
  const [loadError, setLoadError] = useState("");
  const [revision, setRevision] = useState(0);
  const configured = status?.state === "configured" || status?.state === "saved";
  const pairing = status?.state === "pairing";
  useEffect(() => {
    if (!local) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const next = await setup<Status>();
        if (active) {
          setStatus(next);
          setLoadError("");
        }
      } catch {
        if (active) setLoadError("Station could not report its Cloud status.");
      } finally {
        if (active && (configured || pairing)) timer = setTimeout(read, pairing ? 3000 : 10000);
      }
    }
    void read();
    return () => { active = false; clearTimeout(timer); };
  }, [local, configured, pairing, revision]);
  return {status, setStatus, loadError, retry: () => setRevision(value => value + 1)};
}
export type CloudSetup = ReturnType<typeof useCloudSetup>;
