/**
 * The library of component kinds: what each shows, what it needs from a
 * station, and how much room it takes. A tree names kinds; this says whether
 * a kind exists and whether the station has what it shows. Kinds built into
 * the console are listed here; a kind defined on the way, from parts
 * (`parts.ts`), joins the same registry through `custom.ts`.
 */

import { THERMAL_PALETTES } from '@normacore/station-client';
import type { LayoutNode } from './tree.ts';
import { FRUSTUMS_ASKED } from '../../shared/agent-methods.ts';

/**
 * What a kind makes of the component it is placed as, beyond its key: one
 * setting, by name. Said here so that an agent is told what a kind takes
 * (`library.list`), and what it was given is checked before it is shown
 * (`problemsPlacing`).
 */
export interface Setting {
  /** What it changes, in a sentence. */
  what: string;
  /** What it is where the tree says nothing. */
  default: unknown;
  /** The values it takes, where they are a fixed set. */
  oneOf?: readonly string[];
  /** True for a setting that names sites, as many as it likes: every id has to be a site the console shows. */
  sites?: boolean;
}

export interface Kind {
  name: string;
  /** What it shows, in a sentence a person can judge it by. */
  what: string;
  /** The kinds of queue it shows, as the protocol names their types. Empty for what is no one queue: the timeline, the whole bench. */
  queues: string[];
  /** True where a station can have several, each told apart in a tree by a key. */
  several: boolean;
  /**
   * One to a site: where the console shows several sites, a tree may place
   * one in each, told apart by the component's site and needing no key. The
   * site's own: its bench, its traces, its timeline.
   */
  perSite?: boolean;
  /** The least it is given, in pixels; a tree that asks for less is given this anyway. */
  min: { w: number; h: number };
  /** True where it keeps its picture's proportions and leaves the rest of its rectangle to the panel behind. */
  fixedShape: boolean;
  /**
   * What its key names, where a station has several of the kind: a camera's,
   * or a robot's. Such a kind is placed by its key, and a tree that places it
   * has to name one the station has. `view` is a name of the console's own:
   * a view of a site's bench, which the station knows nothing of.
   */
  keyed?: 'camera' | 'robot' | 'view';
  /**
   * What a camera-keyed kind shows a camera for: the light it records, or
   * the heat. A camera has one of the two, and is placed as the kind that
   * shows it: a thermal camera is not placed as a `camera`, nor a video
   * camera as a `thermal`.
   */
  stream?: 'video' | 'thermal';
  /** A kind defined on the way: what it is made of, as a tree of parts (`parts.ts`). Undefined for one built in. */
  parts?: LayoutNode;
  /** The settings the kind takes in a component's `options`, by name. Undefined for a kind that takes none that are checked; the parts of a kind made on the way have their own, said where the kind is defined. */
  options?: Readonly<Record<string, Setting>>;
  /** What its title says on the screen; `$label` is the name of the thing its key names. */
  title?: string;
}

export const KINDS: readonly Kind[] = [
  {
    name: 'bench',
    what: 'One 3D view of the whole station, from its own camera and orbit. One view of a site is unkeyed; further views are named by their key.',
    queues: ['ST3215_INFERENCE'],
    several: true,
    perSite: true,
    keyed: 'view',
    min: { w: 320, h: 240 },
    fixedShape: false,
    options: {
      orbit: { what: 'the orbit this view walks where it names no camera', default: null },
      camera: { what: 'the named camera this view looks through; "main" where none is named', default: 'main' },
      frustums: { what: `whose frustums this view draws: ${FRUSTUMS_ASKED}. A view never draws its own; views.list says what this comes to`, default: null },
    },
  },
  {
    name: 'robot',
    what: 'One robot in 3D, on its own, filling the space it is given.',
    queues: ['ST3215_INFERENCE'],
    several: true,
    min: { w: 160, h: 160 },
    fixedShape: false,
    keyed: 'robot',
  },
  {
    name: 'camera',
    what: 'One camera live: the frames it records, as they arrive.',
    queues: ['USB_VIDEO_FRAMES'],
    several: true,
    min: { w: 160, h: 120 },
    fixedShape: true,
    keyed: 'camera',
    stream: 'video',
  },
  {
    name: 'thermal',
    what: 'One thermal camera live: its frames as a picture in false colour, with the least, the most and the centre temperature of the picture where the camera is calibrated. While the timeline is paused, the picture is the frame recorded at the moment shown.',
    queues: ['HIKMICRO_THERMAL'],
    several: true,
    min: { w: 160, h: 120 },
    fixedShape: true,
    keyed: 'camera',
    stream: 'thermal',
    options: { palette: { what: 'the false colours the picture is drawn in, coolest to hottest: arctic blue through green to yellow; iron black through red and orange to white; silver greys; terminator black through red, with green and blue only at the very top', default: 'iron', oneOf: THERMAL_PALETTES } },
  },
  {
    name: 'recordings',
    what: 'The recordings of several sites on one band, a row each, on one clock: what each station recorded, the window each timeline shows and where its cursor is. Dragging on it puts every site it shows at the same moment, each by its own station\'s clock; the wheel and a Shift-drag zoom and pan all of them, and Space returns them all to live. One to a console.',
    queues: [],
    several: false,
    min: { w: 320, h: 90 },
    fixedShape: false,
    options: { sites: { what: 'the sites shown, by their id; every site where none are named', default: null, sites: true } },
  },
  {
    name: 'signals',
    what: 'Signal traces over the visible window: the ones pinned in the signal list, or the four that move most. One to a site.',
    queues: [],
    several: false,
    perSite: true,
    min: { w: 240, h: 120 },
    fixedShape: false,
  },
  {
    name: 'timeline',
    what: 'The whole recording on one strip, the window showing inside it, and a row for each part of the station. One to a site, each site\'s following its own clock.',
    queues: [],
    several: false,
    perSite: true,
    min: { w: 320, h: 150 },
    fixedShape: false,
  },
];

const registry = new Map<string, Kind>(KINDS.map((kind) => [kind.name, kind]));

/** The library as it stands. */
export function library(): Kind[] {
  return [...registry.values()];
}

export function kindOf(name: string): Kind | null {
  return registry.get(name) ?? null;
}

/** Adds a kind to the library, or replaces one of that name; a kind defined on the way is placed like any other. */
export function addKind(kind: Kind): void {
  registry.set(kind.name, kind);
}

/** Whether the kind is one the console was built with, and so is not one defined on the way. */
export const isBuiltIn = (name: string): boolean => KINDS.some((kind) => kind.name === name);

/** Takes a kind defined on the way out of the library; false where there is none of that name, or it is built in. */
export function removeKind(name: string): boolean {
  return isBuiltIn(name) ? false : registry.delete(name);
}

/**
 * What a site has that a tree can place things by, as `problemsPlacing` reads it: a site being a station with its own bench.
 * Where the console shows several sites, it is the devices of the component's own site.
 */
export interface SiteDevices {
  queueTypes: string[];
  cameras: string[];
  thermals?: readonly string[];
  unshown?: readonly { key: string; type: string }[];
  robots: string[];
}

/**
 * Whether a component can be placed on a site: the kind is in the library,
 * it names a key where it needs one, what it is given by way of options is
 * what the kind takes, and the site has the queues it shows. Returns what
 * stands in the way, in words.
 *
 * A camera-keyed kind is placed by the key of a camera that records what it
 * shows: `thermals`, where it is given, names the station's thermal cameras,
 * and every other camera records video, except one named in `unshown`, whose
 * stream no component shows.
 *
 * `known`, where it is given, is the ids of the console's sites: a component
 * that names a site among them is refused otherwise. Not one of a tree's
 * own problems, that the same site's kind is placed twice there: `duplicatesOf`.
 */
/** The sites the console shows, in words, for saying which there are. */
export function noSiteList(known: readonly string[]): string {
  return known.length === 0 ? 'none' : known.length === 1 ? `one: ${known[0]}` : `several: ${known.join(', ')}`;
}

/** What is said of a site the console does not show: which was named, and which there are. */
export function noSite(id: string, known: readonly string[]): string {
  return `there is no site ${JSON.stringify(id)}; the console shows ${noSiteList(known)}`;
}

export function problemsPlacing(found: { kind: string; key?: string; site?: string; options?: Record<string, unknown> }, station: SiteDevices, known?: readonly string[]): string[] {
  const kind = kindOf(found.kind);
  if (!kind) {
    return [`"${found.kind}" is not a kind in the library`];
  }
  const problems: string[] = [];
  if (known !== undefined && found.site !== undefined && !known.includes(found.site)) {
    problems.push(noSite(found.site, known));
  }
  // Where the station's thermal cameras are told of, a kind takes the cameras that record what it shows; untold, any camera stands for either, as before there were thermal cameras.
  const thermals = station.thermals;
  const keys =
    kind.keyed === 'camera'
      ? thermals === undefined
        ? station.cameras
        : kind.stream === 'thermal'
          ? thermals
          : station.cameras.filter((key) => !thermals.includes(key))
      : kind.keyed === 'robot'
        ? station.robots
        : null;
  if (keys !== null) {
    if (found.key === undefined) {
      problems.push(`a ${found.kind} is placed by its key; the station has ${keys.length === 0 ? 'none' : keys.length === 1 ? `one: ${keys[0]}` : `several: ${keys.join(', ')}`}`);
    } else if (!keys.includes(found.key)) {
      // A camera of the station's, of the other kind: said so, since the fix is to place it as what it is. One whose stream nothing shows is said so too.
      const unshown = kind.keyed === 'camera' ? station.unshown?.find((camera) => camera.key === found.key) : undefined;
      const other =
        unshown
          ? `records a stream no component shows (a queue of type ${unshown.type})`
          : kind.keyed === 'camera' && station.thermals !== undefined && station.cameras.includes(found.key)
            ? kind.stream === 'thermal'
              ? 'records pictures of light, not heat: it is placed as a camera'
              : 'records heat, not light: it is placed as a thermal'
            : null;
      problems.push(other ? `the station's camera ${found.key} ${other}` : kind.keyed === 'robot' && kind.parts ? `the station has no robot ${found.key} for a ${found.kind}` : `the station has no ${found.kind} ${found.key}`);
    }
  } else if (kind.keyed === 'view') {
    if (found.key !== undefined && found.key.trim() === '') {
      problems.push(`a ${found.kind} view is named by its key: a word, not an empty one`);
    }
  } else if (found.key !== undefined) {
    problems.push(kind.perSite ? `there is one ${found.kind} in each site; it takes no key` : `there is one ${found.kind} in the console; it takes no key`);
  }
  for (const queue of kind.queues) {
    if (!station.queueTypes.includes(queue)) {
      problems.push(`the station has no queue of type ${queue} for ${found.kind} to show`);
    }
  }
  // What the kind takes by way of options, where it says what it takes: nothing else is refused on a kind's behalf that has not said.
  if (kind.options) {
    for (const [name, value] of Object.entries(found.options ?? {})) {
      const setting = kind.options[name];
      if (!setting) {
        problems.push(`a ${found.kind} takes ${Object.keys(kind.options).map((taken) => `"${taken}"`).join(', ')} by way of options; not "${name}"`);
      } else if (setting.oneOf && !setting.oneOf.includes(value as string)) {
        problems.push(`"${name}" is one of ${setting.oneOf.join(', ')}; ${JSON.stringify(value)} is not`);
      } else if (setting.sites) {
        // A setting that names sites takes them as a list of ids, each a site the console shows.
        const ids = Array.isArray(value) ? value : [value];
        if (!Array.isArray(value)) {
          problems.push(`"${name}" is a list of the ids of sites`);
        }
        for (const id of ids) {
          if (typeof id !== 'string' || (known !== undefined && !known.includes(id))) {
            problems.push(known === undefined ? `"${name}" names sites by their id; ${JSON.stringify(id)} is not one` : `there is no site ${JSON.stringify(id)}; the console shows ${noSiteList(known)}`);
          }
        }
      }
    }
  }
  return problems;
}
