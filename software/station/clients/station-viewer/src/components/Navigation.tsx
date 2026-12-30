import { useSyncExternalStore } from "react";
import webSocketManager from "@/api/websocket";
import type { CloudSetup } from "@/api/cloudSetup";
import CloudMeshWarning from "./CloudMeshWarning";
import { Link, useLocation } from "react-router-dom";
import { useTheme } from "@/hooks/useTheme";
import { cloudViewerBase, isElectron } from "@/utils/platform";
import { Cloud, ExternalLink, Laptop, Moon, Sun } from "lucide-react";

const THEME_OPTIONS = ['auto', 'light', 'dark'] as const;
const THEME_LABELS = {
  auto: 'Auto',
  light: 'Light',
  dark: 'Dark',
} as const;
const THEME_ICONS = {
  auto: Laptop,
  light: Sun,
  dark: Moon,
} as const;

function CloudAccess({ cloud, base }: { cloud: CloudSetup; base?: string }) {
  const linkStyle = "inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-1 max-[376px]:px-1 text-xs font-medium text-text-secondary hover:bg-surface-tertiary hover:text-text-primary";
  if (base) {
    return <a className={linkStyle} href={base.split("/viewer/")[0]}><Cloud size={15} /> Back to Cloud</a>;
  }
  if (isElectron()) return null;
  const status = cloud.status;
  if (status?.state !== "configured" && status?.state !== "saved") {
    const label = status?.state === "ready" ? "Connect Cloud" : "Cloud setup";
    return (
      <Link className={linkStyle} to="/cloud" aria-label={label}>
        <Cloud size={15} aria-hidden="true" />
        <span className="hidden min-[376px]:inline">{label}</span>
        <span className="min-[376px]:hidden">Cloud</span>
      </Link>
    );
  }
  const state = cloud.loadError ? undefined : status.registration;
  const meshOff = status.mesh_enabled === false;
  const labels = {
    registered: ["Registered", "Cloud has verified this Station’s registration."],
    registering: ["Registering", "Station is registering with Cloud."],
    retrying: ["Retrying", "Station will retry automatically. Check its network connection if this persists."],
    stopped: ["Needs attention", "Check the Station logs and Cloud access settings."],
  };
  const [label, detail] = state ? labels[state] : ["Status unavailable", cloud.loadError || "Open Cloud to check registration."];
  const summary = meshOff && state === "registered" ? "Mesh off" : label;
  return <details className="shrink-0 sm:relative" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }} onKeyDown={event => {
    if (event.key === "Escape") {
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }
  }}>
    <summary className={linkStyle + " cursor-pointer list-none"} aria-label={`Cloud ${summary.toLowerCase()}, registration details`}>
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${meshOff || state === "stopped" || state === "retrying" ? "bg-amber-500" : state === "registered" ? "bg-green-500" : "bg-current"}`} />
      <span><span className="hidden min-[376px]:inline">Cloud · </span>{summary}</span>
    </summary>
    <div className="absolute inset-x-2 top-full z-50 mt-1 max-h-[calc(100dvh-6rem)] space-y-3 overflow-y-auto sm:inset-x-auto sm:left-0 sm:mt-2 sm:w-72 rounded-lg border border-border-default bg-surface-primary p-3 text-sm shadow-lg">
      <p>{detail}</p>
      {meshOff && <CloudMeshWarning />}
      {status.station_url && <a className="inline-flex items-center gap-1 underline" href={status.station_url}>Open station in Cloud <ExternalLink size={13} /></a>}
      {cloud.loadError && <button className="block underline" onClick={cloud.retry}>Refresh status</button>}
    </div>
  </details>;
}

function Navigation({ cloud }: { cloud: CloudSetup }) {
  const location = useLocation();
  const { connections } = webSocketManager;
  const count = useSyncExternalStore(connections.subscribe, connections.getCount);
  const { themePreference, setThemePreference } = useTheme();

  const isActive = (path: string) => {
    return (location.pathname.replace(/\/+$/, '') || '/') === path;
  };

  const handleCycleTheme = () => {
    const currentIndex = THEME_OPTIONS.indexOf(themePreference);
    const nextIndex = (currentIndex + 1) % THEME_OPTIONS.length;
    setThemePreference(THEME_OPTIONS[nextIndex]);
  };

  const nextThemePreference = THEME_OPTIONS[(THEME_OPTIONS.indexOf(themePreference) + 1) % THEME_OPTIONS.length];
  const ThemeIcon = THEME_ICONS[themePreference];

  const cloudBase = cloudViewerBase();
  const logoSrc = window.stationMesh?.logo ?? `${cloudBase ?? (isElectron() ? './' : '/')}logo.svg`;

  return (
    <div className="relative z-40 bg-surface-primary border-b-2 border-border-default">
      <div className="px-2 sm:px-4 py-2 flex flex-wrap items-center gap-1 sm:gap-4">
        <Link to="/" className="group">
          <img
            src={logoSrc}
            alt="Station View"
            title="NormaCore"
            className="h-5 sm:h-8 logo-first-load logo-invert opacity-80 transition-opacity duration-200 group-hover:opacity-100"
          />
        </Link>
        <CloudAccess cloud={cloud} base={cloudBase} />
        <nav className="flex max-[500px]:order-last max-[500px]:w-full max-[500px]:justify-around sm:gap-4">
          {[['/', 'Home'], ['/history', 'History'], ['/connections', 'Connections']].map(([path, label]) => (
            <Link
              key={path}
              to={path}
              aria-current={isActive(path) ? 'page' : undefined}
              className={'inline-flex items-center gap-1.5 px-1.5 sm:px-3 py-1 rounded text-sm font-medium transition-colors ' + (
                isActive(path)
                  ? 'bg-accent-success-bg text-text-primary'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface-tertiary'
              )}
            >
              {label}
              {path === '/connections' && count != null && (
                <span
                  className="min-w-5 rounded-full bg-surface-tertiary px-1.5 text-center text-xs leading-5 font-semibold text-text-primary tabular-nums"
                  title="Open sockets, Mesh sessions and streams"
                  aria-label={count + ' open connections'}
                >
                  {count}
                </span>
              )}
            </Link>
          ))}
        </nav>

        <button
          type="button"
          onClick={handleCycleTheme}
          className="group relative ml-auto inline-flex items-center gap-2 rounded-lg border border-border-default bg-surface-secondary px-3 py-1.5 max-[376px]:px-2 text-xs font-medium text-text-primary transition-colors hover:bg-surface-tertiary"
          aria-label={`Theme: ${THEME_LABELS[themePreference]}. Switch to ${THEME_LABELS[nextThemePreference]}.`}
          title={`Theme: ${THEME_LABELS[themePreference]} -> ${THEME_LABELS[nextThemePreference]}`}
        >
          <ThemeIcon size={14} className="text-text-muted" />
          <span className="hidden sm:inline rounded bg-surface-primary px-2 py-0.5 text-text-primary shadow-sm">
            {THEME_LABELS[themePreference]}
          </span>
          <span className="pointer-events-none invisible absolute left-1/2 top-full z-50 mt-2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-surface-primary px-2 py-1 text-[11px] font-medium text-text-primary opacity-0 shadow-lg ring-1 ring-border-default transition-all duration-150 group-hover:visible group-hover:opacity-100 sm:block">
            {`Switch to ${THEME_LABELS[nextThemePreference]}`}
          </span>
        </button>

        <span
          className="hidden text-[11px] font-mono text-text-muted sm:inline"
          title="Station build version and commit hash"
        >
          {`⎇ ${__STATION_VERSION__}`}
        </span>
      </div>
    </div>
  );
}

export default Navigation;
