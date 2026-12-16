/**
 * What the tray says, worked out from what the console holds: the menu bar's
 * segmented bar (the mark, then S for stations, A for agents and M for
 * motion), the square icon Windows and Linux show instead, and the menu.
 * Plain data and pure: `paint.ts` makes the pictures, the main process the
 * menu.
 *
 * S is left out while no station is attached and A while no agent has called
 * in the last five minutes; M is always there. A segment has a colour where it
 * wants a look and is grey where it is quiet.
 */
import { CALLERS_RECENT_MS, type AgentCaller } from '../../shared/callers.ts';
import type { TrayAction, TrayOwnAction } from '../../shared/tray.ts';

export type Hue = 'green' | 'orange' | 'blue' | 'yellow' | 'red';

/** A segment of the bar, or a chip before a menu line: its letters and its colour, grey where it has none. */
export interface Chip {
  text: string;
  hue: Hue | null;
  /** Whether it pulses: M while servos move. */
  pulse: boolean;
}

/** A dot before a menu line: a station connected or lost, an agent calling or quiet. */
export type Dot = 'ok' | 'lost' | 'call' | 'idle';

/** The small picture before a menu line; `slot` is an empty one, so its words line up with the rest. */
export type ViewIcon = { chip: Chip } | { dot: Dot } | { slot: true } | { link: true };

export interface ViewItem {
  kind: 'item';
  label: string;
  icon?: ViewIcon;
  /** A line that only says something (a bus, a note) is not chosen, and the system greys it. */
  enabled: boolean;
  action?: TrayAction | TrayOwnAction;
  accelerator?: string;
  submenu?: ViewRow[];
}

export type ViewRow = ViewItem | { kind: 'separator' };

export interface TrayView {
  bar: { lit: boolean; segments: Chip[]; ring: boolean };
  square: { lit: boolean; dot: Hue | null; pulse: boolean };
  tooltip: string;
  menu: ViewRow[];
}

/** A site as the tray tells it. */
export interface SiteFacts {
  id: string;
  label: string;
  /** Connected to its station, frames or not. */
  connected: boolean;
  /** Where it is not: `connecting`, `reconnecting`, `offline` or `error`. */
  word: string;
  /** The servos on each of its buses, in order. */
  buses: number[];
  /** The DOGZILLA robots on this site, by label; none where omitted. */
  dogzillas?: string[];
  /** Whether a person allowed agent motion here. */
  allowed: boolean;
  /** Whether its servos are moving now: a move the console is making, or servos turning under their own torque that it is not. */
  moving: 'console' | 'station' | null;
}

export interface ViewInput {
  sites: SiteFacts[];
  callers: AgentCaller[];
  /** The agent link: the URL that holds no key, where it is on. */
  link: { state: 'starting' | 'on' | 'off' | 'failed'; start?: string };
  nowMs: number;
}

const chip = (text: string, hue: Hue | null = null, pulse = false): Chip => ({ text, hue, pulse });
const item = (label: string, more: Omit<Partial<ViewItem>, 'kind' | 'label'> = {}): ViewItem => ({ kind: 'item', label, enabled: true, ...more });
const note = (label: string): ViewItem => item(label, { icon: { slot: true }, enabled: false });
const SEPARATOR: ViewRow = { kind: 'separator' };

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** How long ago a moment was, as a menu says it: coarse, so the menu changes once a minute at most. */
export function agoSaid(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  return minutes < 1 ? 'just now' : `${minutes} min ago`;
}

/** A few sites by name, or how many where there are more. */
function sitesSaid(sites: SiteFacts[]): string {
  return sites.length <= 2 ? sites.map((site) => site.label).join(' and ') : `${sites.length} sites`;
}

const busesSaid = (buses: number[]): string =>
  buses.length === 0 ? 'no servos read yet' : `${plural(buses.length, 'bus', 'buses')}, ${plural(buses.reduce((sum, n) => sum + n, 0), 'servo')}`;

const siteDevicesSaid = (site: SiteFacts): string => {
  const dogzillas = site.dogzillas ?? [];
  if (dogzillas.length === 0) {
    return busesSaid(site.buses);
  }
  if (site.buses.length === 0) {
    return dogzillas.join(', ');
  }
  return `${busesSaid(site.buses)} · ${dogzillas.join(', ')}`;
};

const lostSaid = (site: SiteFacts): string => (site.word === 'reconnecting' ? 'lost, reconnecting' : site.word);

/** What is moving servos: the agents calling a servo tool where the console moves them, or the station where it does not. */
function movedSaid(moving: SiteFacts[], callers: AgentCaller[]): string | null {
  if (moving.length === 0) {
    return null;
  }
  if (moving.every((site) => site.moving === 'station')) {
    return 'servos turning, not moved by the console';
  }
  const calls = callers.flatMap((caller) => caller.calling.filter((what) => /^(servos|dogzilla)[._]/.test(what)).map((what) => `${what} from ${caller.name}`));
  return calls.length > 0 ? calls.join(', ') : 'a move by the console';
}

/** The site's own submenu: its buses, its Motion, and the way to it in the console. */
function siteMenu(site: SiteFacts, callers: AgentCaller[]): ViewRow[] {
  const rows: ViewRow[] = [];
  if (!site.connected) {
    rows.push(item(lostSaid(site).replace(/^./, (first) => first.toUpperCase()), { icon: { dot: 'lost' }, enabled: false }));
  }
  site.buses.forEach((servos, at) => rows.push(note(`Bus ${at + 1} · ${plural(servos, 'servo')}`)));
  (site.dogzillas ?? []).forEach((label) => rows.push(note(label)));
  if (rows.length > 0) {
    rows.push(SEPARATOR);
  }
  const motion = !site.connected
    ? item(`Motion: off while it is ${site.word === 'reconnecting' ? 'lost' : site.word}`, { icon: { chip: chip('M') }, action: { do: 'open', drawer: 'motion' } })
    : site.moving !== null
      ? item(site.moving === 'console' ? 'Motion: moving' : 'Servos turning', { icon: { chip: chip('M', 'red', true) }, action: { do: 'open', drawer: 'motion' } })
      : site.allowed
        ? item('Motion: allowed', { icon: { chip: chip('M', 'yellow') }, action: { do: 'open', drawer: 'motion' } })
        : item('Motion: off', { icon: { chip: chip('M') }, action: { do: 'open', drawer: 'motion' } });
  rows.push(motion);
  const moved = site.connected ? movedSaid(site.moving === null ? [] : [site], callers) : null;
  if (moved !== null) {
    rows.push(note(moved));
  }
  if (site.allowed) {
    rows.push(item('Turn motion off here', { icon: { slot: true }, action: { do: 'motion-off', site: site.id } }));
  }
  rows.push(SEPARATOR, item('Show in console', { icon: { slot: true }, action: { do: 'site', site: site.id } }));
  return rows;
}

export function trayView({ sites, callers: told, link, nowMs }: ViewInput): TrayView {
  const callers = told.filter((caller) => caller.calling.length > 0 || nowMs - caller.lastMs <= CALLERS_RECENT_MS);
  const ok = sites.filter((site) => site.connected).length;
  const of = sites.length;
  const calling = callers.filter((caller) => caller.calling.length > 0);
  const moving = sites.filter((site) => site.connected && site.moving !== null);
  const allowed = sites.filter((site) => site.allowed);

  const stations = of === 0 ? null : ok === of ? chip(`S${ok}`, 'green') : chip(`S${ok}/${of}`, 'orange');
  const agents = callers.length === 0 ? null : chip(`A${callers.length}`, calling.length > 0 ? 'blue' : null);
  const motion = moving.length > 0 ? chip('M', 'red', true) : allowed.length > 0 ? chip('M', 'yellow') : chip('M');

  const menu: ViewRow[] = [];
  if (link.state === 'on' && link.start !== undefined) {
    menu.push(item(`Copy agent URL — ${link.start}`, { icon: { link: true }, action: { do: 'copy', text: link.start }, accelerator: 'CommandOrControl+C' }));
  } else {
    menu.push(note(link.state === 'failed' ? 'The agent link could not start' : 'The agent link is starting…'));
  }
  menu.push(SEPARATOR);

  if (stations === null) {
    menu.push(note('No station attached'));
  } else {
    menu.push(item(ok === of ? 'Stations, all connected' : `Stations, ${of - ok} lost`, { icon: { chip: stations }, action: { do: 'show' } }));
    for (const site of sites) {
      menu.push(
        item(`${site.label} · ${site.connected ? siteDevicesSaid(site) : lostSaid(site)}`, {
          icon: { dot: site.connected ? 'ok' : 'lost' },
          submenu: siteMenu(site, callers),
        }),
      );
    }
  }
  menu.push(SEPARATOR);

  if (agents === null) {
    menu.push(note('No agent in the last 5 minutes'));
  } else {
    const open: TrayAction = { do: 'open', drawer: 'agent' };
    menu.push(item(calling.length > 0 ? `Agents, ${calling.length} calling` : 'Agents, last 5 minutes', { icon: { chip: agents }, action: open }));
    for (const caller of callers) {
      menu.push(
        caller.calling.length > 0
          ? item(`${caller.name} · calling ${caller.calling.join(', ')}`, { icon: { dot: 'call' }, action: open })
          : item(`${caller.name} · ${agoSaid(nowMs - caller.lastMs)}`, { icon: { dot: 'idle' }, action: open }),
      );
    }
  }
  menu.push(SEPARATOR);

  const openMotion: TrayAction = { do: 'open', drawer: 'motion' };
  menu.push(
    // Servos the console is not moving (a leader arm driving its follower) are said as turning: Motion is the agents' to be allowed.
    item(
      moving.some((site) => site.moving === 'console')
        ? `Motion: moving on ${sitesSaid(moving)}`
        : moving.length > 0
          ? `Servos turning on ${sitesSaid(moving)}`
          : allowed.length > 0
            ? `Motion: allowed on ${sitesSaid(allowed)}`
            : 'Motion: off',
      {
        icon: { chip: motion },
        action: openMotion,
      },
    ),
  );
  const moved = movedSaid(moving, callers);
  if (moved !== null) {
    menu.push(note(moved));
  }
  if (allowed.length > 0) {
    menu.push(item('Turn motion off everywhere', { icon: { slot: true }, action: { do: 'motion-off' }, accelerator: 'CommandOrControl+.' }));
  } else if (of > 0) {
    // Motion is a person's to allow, at the screen: the tray only opens the switches.
    menu.push(item('Allow motion in the console…', { icon: { slot: true }, action: openMotion }));
  }
  menu.push(
    SEPARATOR,
    item('Show console', { icon: { slot: true }, action: { do: 'show' }, accelerator: 'CommandOrControl+O' }),
    item('Quit NormaCore Cockpit', { icon: { slot: true }, action: { do: 'quit' }, accelerator: 'CommandOrControl+Q' }),
  );

  const lost = ok < of;
  return {
    bar: { lit: ok > 0, segments: [...(stations === null ? [] : [stations]), ...(agents === null ? [] : [agents]), motion], ring: moving.length > 0 },
    square: {
      lit: ok > 0,
      dot: moving.length > 0 ? 'red' : allowed.length > 0 ? 'yellow' : lost ? 'orange' : null,
      pulse: moving.length > 0,
    },
    tooltip: [
      'NormaCore Cockpit',
      of === 0 ? 'no station' : ok === of ? plural(of, 'station') : `${ok} of ${plural(of, 'station')} connected`,
      callers.length === 0 ? 'no agent' : calling.length > 0 ? `${plural(callers.length, 'agent')}, ${calling.length} calling` : plural(callers.length, 'agent'),
      moving.length > 0 ? 'servos moving' : allowed.length > 0 ? 'motion allowed' : 'motion off',
    ].join(' · '),
    menu,
  };
}
