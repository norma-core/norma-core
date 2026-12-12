import {
  isMeshStationAddress,
  parseMeshStationAddress,
  parseStationAddress,
  THERMAL_PALETTES,
  type CameraInfo,
  type CameraStatus,
  type ThermalPalette,
  type ThermalStatus,
} from '@normacore/station-client';
import { parseDefinition, titleOf } from '../layout/custom.ts';
import { addKind, kindOf, library, removeKind, type Kind } from '../layout/kinds.ts';
import { namedAs, partsOf, selectorOf, signalsOf } from '../layout/parts.ts';
import { componentsOf, isComponent, type LayoutNode, type Placed } from '../layout/tree.ts';
import { Assembly, sameArrangement, turnMs } from '../layout/motion.ts';
import { defaultTree } from '../layout/default.ts';
import { parseOrbit, type Orbit } from '../layout/orbit.ts';
import { DEFAULT_VIEW, cameraNameFor } from '../layout/views.ts';
import { placeTree, type ComponentInput, type Regions, type SceneInput, type SignalShown, type SiteInput } from '../hud/scene.ts';
import type { HudTheme } from '../hud/theme.ts';
import type { ViewVisibilityReport } from '../hud/visibility.ts';
import type { SettleReport } from '../hud/settle.ts';
import type { ThermalHeld, ThermalPicture } from '../hud/protocol.ts';
import type { FrameImage } from '../hud/frame.ts';
import { TRACE_SAMPLES } from './trace.ts';
import { StationSession } from '../session/station.svelte.ts';
import { Timeline } from '../timeline/store.svelte.ts';
import { RobotEntry, SiteModel } from './site.svelte.ts';
import type { RobotSink } from '../robot/loader.ts';
import { siteIdAmong, siteIdOf, unqualified } from './sites.ts';
import { mergeRecordings, onStationClock } from '../timeline/merge.ts';
import { ChangeLog, type Maker } from './changes.ts';
import { treeChanged } from './changed.ts';
import { alteredSince, differing, putBackSaid, restoreRefused, sitesBetween, type Arrangement, type Part, type PutBack, type Restored, type SiteArrangement, type Stood } from './arrangement.ts';
import type { BenchConfig } from '../bench/document.ts';

export type { RobotEntry, RobotStatus } from './site.svelte.ts';
export { SiteModel } from './site.svelte.ts';

/** Lanes to a site in the grid the GPU reads; a row each. */
const LANES_A_SITE = 8;
/** How many sites the grid has room for as it is first made; it grows where a console shows more. */
const SITES_AT_FIRST = 4;

export interface Viewport {
  width: number;
  height: number;
}

/**
 * What a console shows: its sites, each a station with its own bench and its
 * own recording (`SiteModel`), and the one tree of station that divides the
 * screen among them. It is apart from the component that draws it, so several
 * consoles can share one (the direction board does) and the rules can be read
 * without Svelte. The sites are Svelte state, because the page lists them.
 */
export class ConsoleModel {
  /** The sites the console shows, in their order. The first is the one a component or a call that names no site is for. */
  readonly sites = $state<SiteModel[]>([]);
  /** The site the bar's controls act on, by its id; where it is none, or names a site that is gone, the first site's. */
  currentId = $state<string | null>(null);
  /**
   * Every site's lanes' values, the sites' grids one after another: what the
   * scene hands the GPU. Grown, and every site re-handed its part, where a
   * console shows more sites than it has room for.
   */
  private traceGrid = new Float32Array(LANES_A_SITE * TRACE_SAMPLES * SITES_AT_FIRST);
  /** The tree of station as last drawn: null where it is left to the default made from what is connected. */
  get layout(): LayoutNode | null {
    return this.tree;
  }
  /** The tree as it was last said. What it was before is kept with the rest of the arrangement, after each change (`stood`). */
  private tree: LayoutNode | null = null;
  private started = false;
  /** The sites the recordings band shows, as the tree places one: those its options name, or every site; none where the tree places none. Read by the page as a drag is made. */
  recordingsShown: SiteModel[] = [];
  /** The stretch of time the recordings band is drawn over, on the console's clock; null where the tree places none. */
  recordingsAxis: { startMs: number; endMs: number } | null = null;
  /** The canvas area the console last drew into, as an agent's layout calls see it; the window's own until a console measures it. */
  readonly viewport = { w: 0, h: 0 };
  /** The style robots were last drawn in, for an agent to be told what of a material it does not show; null until the console is drawn. */
  drawnStyle: HudTheme['robot']['style'] | null = null;

  /**
   * `changes` is the log every change to what the console shows is noted in,
   * whoever made it: the model's own mutators note theirs, and each site is
   * given it for what is done to the site.
   */
  constructor(sites: SiteModel[] = [], readonly changes = new ChangeLog()) {
    for (const site of sites) {
      this.add(site);
    }
    // The console as it stands is how it was found, until it is put as it opens (`asFound`), which is no change either;
    // from here on the arrangement is kept as it stands after each change, for as long as the log keeps the change.
    this.stood.set(0, this.arrangement());
    changes.onMade = (change, gone) => {
      if (gone.replaced !== null) {
        this.stood.delete(gone.replaced);
      }
      for (const number of gone.dropped) {
        // The arrangement of the newest change dropped stays, in the place of the one dropped before it:
        // what the earliest change still kept altered is told by comparing with it.
        if (this.droppedLast > 0) {
          this.stood.delete(this.droppedLast);
        }
        this.droppedLast = number;
      }
      this.stood.set(change.change, this.arrangement());
    };
    changes.onFound = () => this.stood.set(changes.latest, this.arrangement());
  }

  /**
   * The arrangement as it stood after each change the log keeps, by the
   * change's number, and at 0 as the console was found: that one is kept for
   * as long as the console runs, whatever the log drops. One history of the
   * whole arrangement: the tree, the library, and each site's bench, view
   * cameras, lanes and timeline (`arrangement.ts`).
   */
  private readonly stood = new Map<number, Arrangement>();
  /**
   * The newest change the log has dropped for there being more than it
   * keeps; 0 while it has dropped none. Its arrangement is kept on, to tell
   * what the earliest change kept altered, and is not one to go back to.
   */
  private droppedLast = 0;
  /** Which attaching of a station each site is, by its id: counted from 1 as sites are put in the console, so that a site taken out and attached again is told from the one that was there. */
  private readonly attachings = new Map<string, number>();
  private attached = 0;

  /** The arrangement of the screen as it stands, as data: what a person or an agent has arranged, each value as the console holds it. */
  arrangement(): Arrangement {
    return {
      tree: this.layout,
      kinds: library().filter((kind) => kind.parts !== undefined),
      sites: new Map(this.sites.map((site) => [site.id, this.siteArrangement(site)] as const)),
    };
  }

  /** The arrangement as it stood after a change, by its number; 0 for the console as found. Null for a change not made yet, and for one the log no longer keeps. */
  arrangementAfter(change: number): Arrangement | null {
    return change === 0 || this.changes.get(change) !== null ? (this.stood.get(change) ?? null) : null;
  }

  /**
   * One site's part of the arrangement. The bench's configuration, the map
   * of cameras and each camera in it are kept as they are: each is replaced
   * whole when it changes. The lanes are copied out of the session's state,
   * and the timeline's few numbers are read into a value of their own.
   */
  private siteArrangement(site: SiteModel): SiteArrangement {
    return {
      attach: this.attachings.get(site.id) ?? 0,
      bench: site.session.bench.config,
      cameras: site.viewCameras,
      lanes: site.session.lanesAutomatic ? 'automatic' : [...site.session.pinned],
      timeline: site.timeline.showing(),
    };
  }

  /**
   * Puts the arrangement back as it stood after a change, 0 being the
   * console as found: every part that is not as it stood then, each through
   * the mutator that changes it, and all of it one change, whoever's it is
   * (an agent's where its call asks for it). There is one way back and this
   * is it: a restore is a change with a number of its own, so going back to
   * the number before it puts back what it undid.
   *
   * Each part put back is said once, with the changes after `to` that
   * altered it and who made each. Those are worked out from the
   * arrangements kept, each compared with the one before it, and not from
   * what the changes said of themselves. A person's changes are put back as
   * an agent's are.
   *
   * Not put back: which sites are attached. A site attached since is left
   * as it is, and one taken out since is not attached again; both are
   * returned. Nor Motion, nor where any servo is.
   *
   * Refused, in words, for a change not made yet and for one whose
   * arrangement is no longer kept. Where the console is as it stood then
   * already, nothing is altered and there is no change.
   */
  restore(to: number): Restored {
    const latest = this.changes.latest;
    if (to > latest) {
      return { problem: `there is no change ${to} yet: the latest is ${latest}` };
    }
    const then = this.arrangementAfter(to);
    if (!then) {
      return { problem: this.notKeptSaid(to) };
    }
    const before = this.arrangement();
    const { attachedSince, takenOutSince } = sitesBetween(before, then);
    // The arrangements kept from the one gone back to on, in the order of their changes: what altered a part is read off them.
    const since: Stood[] = [...this.stood]
      .filter(([change]) => change >= to)
      .sort(([a], [b]) => a - b)
      .map(([change, arrangement]) => ({ change, arrangement }));
    const putBack: PutBack[] = differing(before, then).map((part) => {
      const made = alteredSince(part, since).map((change) => ({ change, by: this.changes.get(change)?.by }));
      // A change the log no longer keeps stands for every change dropped: which of them altered the part, and who made it, is not told.
      const altered = made.filter((one): one is { change: number; by: Maker } => one.by !== undefined);
      return { part, altered, ...(altered.length < made.length ? { unkept: true as const } : {}) };
    });
    // Whether to go back over a person's changes is asked here, before anything is put back (`restoreRefused`): it is not refused.
    const refused = restoreRefused(putBack);
    if (refused !== null) {
      return { problem: refused };
    }
    this.changes.together(() => {
      for (const one of inOrder(putBack, then)) {
        this.changes.saidAs(
          () => this.putBack(one.part, then),
          () => {
            // A site's lanes are said by what they show now, named as the lanes name them.
            const session = one.part.part === 'lanes' ? this.site(one.part.site)?.session : undefined;
            return putBackSaid(one, to, this.arrangement(), [...(session?.pinned ?? [])], (id) => session?.nameOf(id) ?? id);
          },
        );
      }
    });
    return { putBack, attachedSince, takenOutSince };
  }

  /** Why a change's arrangement cannot be gone back to, the change having been made: which it was that took its place, or how far back the changes are kept. */
  private notKeptSaid(to: number): string {
    const kept = this.changes.since().changes.map((change) => change.change);
    const earliest = kept[0];
    if (earliest === undefined || to < earliest) {
      return `change ${to} is no longer kept: ${earliest === undefined ? 'only 0, the console as found, is' : `the earliest kept is ${earliest}, and 0, the console as found, always is`}`;
    }
    // A change between two that are kept was one of a run: a later one of the same gesture took its place.
    const next = kept.find((change) => change > to);
    const last = kept.findLast((change) => change < to) ?? 0;
    return `change ${to} is no longer kept: ${next === undefined ? 'a later one' : `change ${next}`}, of the same gesture, took its place; the one kept before it is ${last}`;
  }

  /** Puts one part back as an arrangement has it, through the mutator that changes it; a part of a site the console no longer shows is left. */
  private putBack(part: Part, then: Arrangement): void {
    if (part.part === 'tree') {
      // The tree as it was said then, as it is kept: its cameras are put back beside it, and it names them already.
      this.changing(() => this.show(then.tree));
      return;
    }
    if (part.part === 'kind') {
      const kind = then.kinds.find((defined) => defined.name === part.kind);
      if (kind) {
        this.putKind(kind);
      } else {
        this.removeKind(part.kind);
      }
      return;
    }
    const site = this.site(part.site);
    const at = then.sites.get(part.site);
    if (!site || !at) {
      return;
    }
    switch (part.part) {
      case 'bench':
        // Drawn at once, not with the station's next frame.
        if (site.session.bench.put(at.bench)) {
          site.session.benchEdited();
        }
        return;
      case 'camera': {
        const camera = at.cameras.get(part.camera);
        if (camera) {
          site.setViewCamera(camera);
        } else {
          site.removeViewCamera(part.camera);
        }
        return;
      }
      case 'lanes':
        // Lanes that were the console's choice then are its choice again, and it chooses anew.
        if (at.lanes === 'automatic') {
          site.session.lanesToConsole();
        } else {
          site.session.setLanes(at.lanes);
        }
        return;
      default:
        site.timeline.show(at.timeline);
    }
  }

  /**
   * A site's bench has read the configuration kept for it, which nobody
   * said now and is no change: the station has shown what is on the bench,
   * and what was said of that bench in another run takes the place of what
   * the bench had until it knew which it was. Every arrangement kept of the
   * site that holds what the bench had until then holds what it read
   * instead: that is what the bench was said to be all along, and putting
   * the console back as found must not unsay it.
   */
  private benchLoaded(site: SiteModel, attach: number, before: BenchConfig): void {
    const bench = site.session.bench.config;
    for (const [change, arrangement] of this.stood) {
      const at = arrangement.sites.get(site.id);
      if (at && at.attach === attach && at.bench === before) {
        this.stood.set(change, { ...arrangement, sites: new Map(arrangement.sites).set(site.id, { ...at, bench }) });
      }
    }
  }

  /** The site an id names; the first where none is named; undefined where the one named is not the console's. */
  site(id?: string): SiteModel | undefined {
    return id === undefined ? this.sites[0] : this.sites.find((site) => site.id === id);
  }

  /** The site the bar's controls act on. */
  get current(): SiteModel | undefined {
    return this.site(this.currentId ?? undefined) ?? this.sites[0];
  }

  /**
   * Attaches the console to another station, as a site of its own; returns
   * the site it made, or why it could not. The site goes by what its host is
   * called, told from any other site of that name by a number after.
   */
  connectSite(address: string): { site: SiteModel } | { problem: string } {
    let label: string;
    let storedAddress = address;
    try {
      if (isMeshStationAddress(address)) {
        const parsedMesh = parseMeshStationAddress(address);
        label = parsedMesh.label;
        storedAddress = parsedMesh.cleanUri;
      } else {
        label = parseStationAddress(address).label;
      }
    } catch (error) {
      return { problem: error instanceof Error ? error.message : String(error) };
    }
    const id = siteIdAmong(siteIdOf(label), this.sites.map((site) => site.id));
    const session = new StationSession();
    const refused = session.connect(address);
    if (refused !== null) {
      return { problem: refused };
    }
    const site = new SiteModel(id, label, storedAddress, session, new Timeline());
    this.add(site, true);
    this.changes.record({ site: id, said: `attached, at ${storedAddress}` });
    return { site };
  }

  /** Attaches the console to another station; returns why it could not, or null once the site is connecting. */
  addSite(address: string): string | null {
    const made = this.connectSite(address);
    return 'problem' in made ? made.problem : null;
  }

  /** Puts a site in the console, already made; connected and started where the console is started. */
  private add(site: SiteModel, start = false): void {
    this.sites.push(site);
    this.attached += 1;
    const attach = this.attached;
    this.attachings.set(site.id, attach);
    site.session.bench.onLoaded = (before) => this.benchLoaded(site, attach, before);
    site.logTo(this.changes, (camera) => this.benchViews(this.treeShown()).filter((view) => view.site === site.id && view.camera === camera).map((view) => view.view));
    this.handOutGrids();
    if (this.started || start) {
      site.start();
    }
  }

  /** Takes a site out of the console, letting its station go; what the tree placed in it is placed nowhere until the tree changes. */
  removeSite(id: string): void {
    const site = this.site(id);
    if (!site) {
      return;
    }
    site.close();
    this.sites.splice(this.sites.indexOf(site), 1);
    this.attachings.delete(id);
    if (this.currentId === id) {
      this.currentId = null;
    }
    this.changes.record({ site: id, said: 'taken out of the console, its station let go' });
  }

  /** The tree the screen is divided by: the one set, or the default made from what the sites have. */
  private treeShown(): LayoutNode {
    return this.layout ?? defaultTree(this.sites.map((site) => ({ id: site.id, ...site.devices() })));
  }

  /** The views of the sites' benches a tree places, each with its site and the camera it looks through. */
  private benchViews(tree: LayoutNode): { site: string; view: string; camera: string }[] {
    const first = this.sites[0]?.id;
    const views: { site: string; view: string; camera: string }[] = [];
    for (const found of componentsOf(tree)) {
      const site = found.site ?? first;
      if (found.kind === 'bench' && site !== undefined) {
        const view = found.key ?? DEFAULT_VIEW;
        views.push({ site, view, camera: cameraNameFor(view, found.options) });
      }
    }
    return views;
  }

  /**
   * Defines a kind of the library, or defines again one of that name, and
   * notes it; null where anything was wrong, which is said. The library is
   * the console's own, whichever of its sites a tree places the kind in.
   */
  defineKind(value: unknown, problems: string[] = []): Kind | null {
    const read = parseDefinition(value, problems);
    return read.kind ? this.putKind(read.kind) : null;
  }

  /** Puts a kind in the library as it is, in the place of any of its name, and notes it: a definition just read, or a kind put back as it was. */
  putKind(kind: Kind): Kind {
    const was = kindOf(kind.name);
    addKind(kind);
    this.changes.record({ kind: kind.name, said: was ? 'defined again' : 'defined: a tree may place it' });
    return kind;
  }

  /** Takes a kind defined on the way out of the library, and notes it; false where there is none of that name, or it is built in. */
  removeKind(name: string): boolean {
    const removed = removeKind(name);
    if (removed) {
      this.changes.record({ kind: name, said: 'taken out of the library' });
    }
    return removed;
  }

  /** Gives every site its part of the grid the GPU reads, making the grid bigger where there is not enough of it. */
  private handOutGrids(): void {
    const floats = LANES_A_SITE * TRACE_SAMPLES;
    if (this.sites.length * floats > this.traceGrid.length) {
      const grown = new Float32Array(floats * Math.max(this.sites.length, this.traceGrid.length / floats * 2));
      grown.set(this.traceGrid);
      this.traceGrid = grown;
    }
    this.sites.forEach((site, index) => site.setGrid(this.traceGrid.subarray(index * floats, (index + 1) * floats)));
  }

  /** Makes each site's timeline read its station's history and follow its connection. */
  start(): void {
    this.started = true;
    for (const site of this.sites) {
      site.start();
    }
  }

  stop(): void {
    this.started = false;
    for (const site of this.sites) {
      site.stop();
    }
  }

  /** One frame of the console: each site notes its newest frame and reads history where its window needs it. */
  step(): void {
    for (const site of this.sites) {
      site.step();
    }
  }

  /** True once every site has read history for a window; only then are the traces whole. */
  get windowLoaded(): boolean {
    return this.sites.length > 0 && this.sites.every((site) => site.windowLoaded);
  }

  /** The state of the site the bar acts on, as one word and the numbers an operator glances at. */
  statusInput() {
    return this.current?.statusInput();
  }

  /** Where the cursor of the site the bar acts on is, for assistive technology. */
  cursorText(): string {
    return this.current?.cursorText() ?? '';
  }

  compose(viewport: Viewport, theme: HudTheme, layout?: LayoutNode, now = performance.now()): SceneInput {
    this.drawnStyle = theme.robot.style;
    // The tree drawn is the one given, or the one set for the screen; a default is made where there is none, from what the sites have.
    if (layout !== undefined) {
      this.show(layout);
    }
    const first = this.sites[0]?.id;
    const tree: LayoutNode = this.layout ?? defaultTree(this.sites.map((site) => ({ id: site.id, ...site.devices() })));
    const settled = placeTree(viewport.width, viewport.height, tree);
    const resized = this.lastViewport.w > 0 && (this.lastViewport.w !== viewport.width || this.lastViewport.h !== viewport.height);
    // The first arrangement of all grows into place, as every later one does. The screen goes from the arrangement it had to the one
    // the tree gives now, and never jumps: only a window that changed size is followed at once, edge for edge.
    if (resized) {
      this.assembly.jump(settled);
    } else if (!sameArrangement(settled, this.assembly.settled)) {
      this.assembly.turn(settled, now);
    } else {
      // The same arrangement, with a component that may say something else now: the scene is built from what the tree says.
      this.assembly.restate(settled);
    }
    this.lastViewport = { w: viewport.width, h: viewport.height };

    // What each site shows, and what the tree says of it: the palette each thermal camera placed in it is drawn in, and the
    // components made on the way that are placed in it.
    const sites = this.sites.map((site) => {
      const sight = site.sight(theme);
      for (const thermal of sight.thermals) {
        thermal.palette = paletteOf(optionsOf(tree, 'thermal', thermal.key, site.id, first));
      }
      return { id: site.id, label: site.label, ...sight, components: this.componentsIn(tree, site, first) };
    });

    // What the recordings band shows, where the tree places one: kept for the page, which maps a drag on the band to a moment on the console's clock.
    const band = componentsOf(tree).find((found) => found.kind === 'recordings');
    if (band) {
      const said = band.options?.sites;
      const named = Array.isArray(said) ? said.filter((id): id is string => typeof id === 'string') : [];
      this.recordingsShown = named.length === 0 ? [...this.sites] : this.sites.filter((site) => named.includes(site.id));
      const merged = mergeRecordings(sites.filter((site) => this.recordingsShown.some((shown) => shown.id === site.id)).map((site) => ({ id: site.id, label: site.label, timeline: site.timeline, clockOffsetMs: site.clockOffsetMs })), now);
      this.recordingsAxis = { startMs: merged.startMs, endMs: merged.endMs };
    } else {
      this.recordingsShown = [];
      this.recordingsAxis = null;
    }

    return {
      width: viewport.width,
      height: viewport.height,
      layout: this.layout ?? undefined,
      placement: { shown: this.assembly.at(now), settled },
      theme,
      sites,
      viewCameras: new Map(this.sites.map((site) => [site.id, site.viewCameras])),
      traces: this.traceGrid,
    };
  }

  /** The sites a call names, by id; every site where none is named; and which of them the console does not show. */
  sitesNamed(ids?: readonly string[]): { sites: SiteModel[]; unknown: string[] } {
    if (ids === undefined) {
      return { sites: [...this.sites], unknown: [] };
    }
    const sites: SiteModel[] = [];
    const unknown: string[] = [];
    for (const id of ids) {
      const site = this.site(id);
      if (site) {
        if (!sites.includes(site)) {
          sites.push(site);
        }
      } else {
        unknown.push(id);
      }
    }
    return { sites, unknown };
  }

  /**
   * Puts the cursor of each site at one moment, on the console's clock: each
   * by its own station's clock, which the console has measured. A moment
   * outside a site's window moves the window to hold it, as a drag on a
   * timeline does; every site stops following live.
   */
  seek(atMs: number, sites: readonly SiteModel[] = this.recordingsShown.length > 0 ? this.recordingsShown : [...this.sites]): void {
    // The sites' timelines moved as one are one change.
    this.changes.together(() => {
      for (const site of sites) {
        const stationMs = onStationClock(atMs, site.clockOffsetMs() ?? 0);
        const window = site.timeline.window;
        if (stationMs < window.startMs || stationMs > window.endMs) {
          site.timeline.moveTo(stationMs);
        }
        site.timeline.scrubTo(stationMs);
      }
    });
  }

  /** Has every site follow its station live again. */
  followLive(sites: readonly SiteModel[] = this.recordingsShown.length > 0 ? this.recordingsShown : [...this.sites]): void {
    this.changes.together(() => {
      for (const site of sites) {
        site.timeline.followLive();
      }
    });
  }

  /** Zooms every site's window about one moment, on the console's clock; a factor above one zooms out. */
  zoomRecordings(pivotMs: number, factor: number, sites: readonly SiteModel[] = this.recordingsShown): void {
    this.changes.together(() => {
      for (const site of sites) {
        site.timeline.zoom(onStationClock(pivotMs, site.clockOffsetMs() ?? 0), factor);
      }
    });
  }

  /** Slides every site's window in time. */
  panRecordings(deltaMs: number, sites: readonly SiteModel[] = this.recordingsShown): void {
    this.changes.together(() => {
      for (const site of sites) {
        site.timeline.pan(deltaMs);
      }
    });
  }

  /** The components made on the way that the tree places in a site: each shows what its parts find on the site's station now. */
  private componentsIn(tree: LayoutNode, site: SiteModel, first: string | undefined): ComponentInput[] {
    const components: ComponentInput[] = [];
    for (const found of componentsOf(tree)) {
      const kind = kindOf(found.kind);
      if (!kind?.parts || (found.site ?? first) !== site.id) {
        continue;
      }
      // A component placed once for each robot is placed by the robot's key in the site.
      const robot = found.key === undefined ? null : site.session.bench.robot(found.key);
      components.push({
        kind: kind.name,
        ...(found.key === undefined ? {} : { key: found.key }),
        title: titleOf(kind, robot?.label ?? found.key),
        parts: kind.parts,
        signals: partsOf(kind.parts).map((leaf) => namedAs(leaf, signalsOf(selectorOf(leaf), found.key, site.session.catalogue).map(shownOf))),
      });
    }
    return components;
  }

  /**
   * Reads a robot's description and meshes for one console and hands each to
   * its `sink` as it arrives. Every console asks: each has a renderer of its
   * own. What each file holds is read from the station only once.
   */
  loadRobot(entry: RobotEntry, base: URL, sink: RobotSink): void {
    this.site(unqualified(entry.id)?.site)?.loadRobot(entry, base, sink);
  }

  /** Notes what a camera's stream said of itself, as the HUD reports it, by the key the console knows the camera by. */
  noteCamera(id: string, said: CameraStatus, info: CameraInfo): void {
    const found = unqualified(id);
    if (found) {
      this.site(found.site)?.noteCamera(found.key, said, info);
    }
  }

  noteThermal(id: string, said: ThermalStatus, held: ThermalHeld | null): void {
    const found = unqualified(id);
    if (found) {
      this.site(found.site)?.noteThermal(found.key, said, held);
    }
  }

  noteThermalReads(id: string, picture: ThermalPicture | null): void {
    const found = unqualified(id);
    if (found) {
      this.site(found.site)?.noteThermalReads(found.key, picture);
    }
  }

  /** The screen going from one arrangement of the tree to another, and the size of the window it last showed it in. */
  readonly assembly = new Assembly();
  private lastViewport = { w: 0, h: 0 };
  /** The regions the scene last gave each component, for the agent's view calls. */
  regions: Regions | null = null;
  /**
   * The screen as the scene last built showed it, for a picture of one panel:
   * the rectangle that scene gave every component, and what each site showed
   * in it. The sites are the scene's own input, so that a panel's title is
   * read off what was drawn. Set with every scene by the console that draws
   * it; null until one is built.
   */
  screen: { placed: readonly Placed[]; sites: readonly SiteInput[] } | null = null;
  /**
   * Asks the HUD for the frame a camera is showing, by the camera's qualified key, as an image at the frame's own
   * size times a scale; set by the console that draws it, and null while none does. Rejects, with why, where the
   * camera has no frame to hand back.
   */
  frame: ((id: string, scale: number, format: 'png' | 'jpeg') => Promise<FrameImage>) | null = null;
  /** Asks the HUD what a bench view has in frame; set by the console that draws it, and null while none does. */
  visibility: ((viewId: string, samples: number) => Promise<ViewVisibilityReport>) | null = null;
  /** Waits for the screen to show what has changed; set by the console that draws it, and null while none does. */
  settle: ((timeoutMs: number) => Promise<SettleReport>) | null = null;
  /**
   * The latest change a frame drawn shows, and when that frame was drawn: the
   * console that draws tags each scene with the latest change it was built
   * at, and its renderer says which it has drawn (`noteDrawn`). Behind the
   * log's latest until that scene is drawn, and while no console draws.
   */
  drawn: { change: number; atMs: number | null } = { change: 0, atMs: null };

  /** Notes that the screen shows a change, as the renderer that drew it says. */
  noteDrawn(change: number, atMs: number): void {
    if (change > this.drawn.change) {
      this.drawn = { change, atMs };
    }
  }

  /** Whether the screen is on its way from one arrangement to another: scenes are built as often as the display draws meanwhile. */
  assembling(now: number = performance.now()): boolean {
    return this.assembly.moving(now);
  }

  /** The tree of station the screen is divided by from now on, as an agent or a link sets it; null leaves it to the default made from what is connected. */
  setLayout(tree: LayoutNode | null): void {
    this.changing(() => this.show(tree === null ? null : this.normalizeLayout(tree)));
  }

  /** Takes a tree as the one said; one that says what the last said is left, and the value kept stays the one it was. */
  private show(tree: LayoutNode | null): void {
    if (JSON.stringify(tree) !== JSON.stringify(this.tree)) {
      this.tree = tree;
    }
  }

  /**
   * Makes a change to the tree and notes it as one change, with the cameras
   * it made on the way: what became of each panel, and when the screen is at
   * rest in the new arrangement. That is the time the panels take to travel
   * there (`turnMs`), or the time a view already shown takes to go to a
   * camera's new orbit, whichever is the longer.
   */
  private changing(change: () => void): void {
    this.changes.together(() => {
      const before = this.treeShown();
      const orbits = this.orbitsShown(before);
      change();
      const after = this.treeShown();
      if (JSON.stringify(before) === JSON.stringify(after)) {
        return;
      }
      let glide = this.lastViewport.w > 0 ? turnMs(this.assembly.at(performance.now()), placeTree(this.lastViewport.w, this.lastViewport.h, after)) : 0;
      for (const [view, orbit] of this.orbitsShown(after)) {
        const was = orbits.get(view);
        if (was !== undefined && JSON.stringify(was) !== JSON.stringify(orbit)) {
          glide = Math.max(glide, orbit.travel * 1000);
        }
      }
      this.changes.record(treeChanged(before, after, this.sites[0]?.id), { glideMs: glide });
    });
  }

  /** The orbit each bench view of a tree walks, by its site and its name: that of the camera it looks through. */
  private orbitsShown(tree: LayoutNode): Map<string, Orbit> {
    const orbits = new Map<string, Orbit>();
    for (const view of this.benchViews(tree)) {
      const orbit = this.site(view.site)?.viewCamera(view.camera)?.orbit;
      if (orbit) {
        orbits.set(`${view.site}:${view.view}`, orbit);
      }
    }
    return orbits;
  }

  /**
   * Makes each bench leaf point at a named camera: an orbit written inline in
   * the leaf becomes that view's camera, and a view whose camera the site has
   * not got gets one, with the inline orbit or the default. The camera
   * registry is the console's; the layout that comes out names cameras and no
   * longer carries their orbits.
   */
  private normalizeLayout(tree: LayoutNode): LayoutNode {
    const first = this.sites[0]?.id;
    const walk = (node: LayoutNode): LayoutNode => {
      if (isComponent(node)) {
        const component = node.component;
        if (component.kind !== 'bench') {
          return node;
        }
        const site = this.sites.find((candidate) => candidate.id === (component.site ?? first));
        if (!site) {
          return node;
        }
        const view = component.key ?? DEFAULT_VIEW;
        const options = { ...(component.options ?? {}) };
        const camera = cameraNameFor(view, options);
        const explicit = typeof options.camera === 'string' && options.camera.trim() !== '';
        if (!explicit && options.orbit !== undefined) {
          site.setViewCamera({ name: camera, orbit: parseOrbit(options.orbit) });
        }
        if (!site.viewCamera(camera)) {
          site.setViewCamera({ name: camera, orbit: parseOrbit(options.orbit) });
        }
        delete options.orbit;
        options.camera = camera;
        return { ...node, component: { ...component, options } };
      }
      return { ...node, children: node.children.map(walk) };
    };
    return walk(tree);
  }
}

/**
 * The parts to put back in the order they are put back in, so that each
 * finds what it needs: the kinds and the cameras the tree names before the
 * tree, and what the tree no longer names taken out after it. Then each
 * site's bench, lanes and timeline.
 */
function inOrder(putBack: readonly PutBack[], then: Arrangement): PutBack[] {
  const there = (part: Part): boolean =>
    part.part === 'kind' ? then.kinds.some((kind) => kind.name === part.kind) : part.part === 'camera' ? then.sites.get(part.site)?.cameras.has(part.camera) === true : true;
  const rank = (part: Part): number => {
    switch (part.part) {
      case 'kind':
        return there(part) ? 0 : 4;
      case 'camera':
        return there(part) ? 1 : 3;
      case 'tree':
        return 2;
      case 'bench':
        return 5;
      case 'lanes':
        return 6;
      default:
        return 7;
    }
  };
  // The sort keeps parts of one rank in the order they were found in: site by site.
  return [...putBack].sort((a, b) => rank(a.part) - rank(b.part));
}

/** A signal as a part of a component shows it. */
function shownOf(signal: { id: string; label?: string; unit?: string; last: number | null; min: number | null; max: number | null; servo?: { bus: string; motor: number; field: string } }): SignalShown {
  return {
    id: signal.id,
    label: signal.label ?? signal.id,
    ...(signal.unit === undefined ? {} : { unit: signal.unit }),
    value: signal.last,
    min: signal.min,
    max: signal.max,
    ...(signal.servo === undefined ? {} : { servo: { ...signal.servo } }),
  };
}

/** The options the tree gives one component of one site, where it names them; undefined where it names it not, or says nothing of it. A component that names no site is the first site's. */
function optionsOf(node: LayoutNode, kind: string, key: string, site: string, first: string | undefined): Record<string, unknown> | undefined {
  if (isComponent(node)) {
    return node.component.kind === kind && node.component.key === key && (node.component.site ?? first) === site ? node.component.options : undefined;
  }
  for (const child of node.children) {
    const found = optionsOf(child, kind, key, site, first);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/** The palette a tree says a thermal camera is drawn in: one of those there are, where it says one; iron where it says nothing. What is not one is refused before a tree that says it is shown. */
function paletteOf(options: Record<string, unknown> | undefined): ThermalPalette {
  const palette = options?.palette;
  return typeof palette === 'string' && (THERMAL_PALETTES as readonly string[]).includes(palette) ? (palette as ThermalPalette) : 'iron';
}
