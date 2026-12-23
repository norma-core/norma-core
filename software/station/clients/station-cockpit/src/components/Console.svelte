<script lang="ts">
  import { tick as afterRender } from 'svelte';
  import type { ConsoleModel, SiteModel } from '../console/model.svelte.ts';
  import { Hud, SCENE_INTERVAL_MS } from '../hud/client.ts';
  import { pace, UNSEEN_MS } from '../console/pace.ts';
  import { buildLabel, stampOf } from '../../shared/build.ts';
  import { buildScene, recordingsMoment, recordingsTrack, type Rect, type Regions, type SiteRegions } from '../hud/scene.ts';
  import { settle } from '../hud/settle.ts';
  import type { StationEndpoint } from '@normacore/station-client';
  import { devicesAt, prefetchDescription } from '../robot/loader.ts';
  import { streamOf, type CameraStream } from '../bench/facts.ts';
  import { themeCss, type HudTheme } from '../hud/theme.ts';
  import { formatDuration } from '../lib/format.ts';
  import { WINDOW_SPANS_MS } from '../timeline/model.ts';
  import { qualified, SitesTold, unqualified } from '../console/sites.ts';
  import AgentLinkCard from './AgentLinkCard.svelte';
  import MotionPanel from './MotionPanel.svelte';
  import SignalPanel from './SignalPanel.svelte';
  import AddressForm from './AddressForm.svelte';

  /**
   * One console: the canvas, the parts of each site's timeline that take
   * input, and the panel beside them. What it shows is decided by `model`; how
   * it looks by `theme`. Neither is owned here, so the same model can be shown
   * in more than one console and one console can change its look.
   *
   * A console shows several sites at once, each a station with its own bench
   * and its own timeline; the bar names them and its controls act on the one
   * that is current, and another station is attached from it.
   */
  let {
    model,
    theme,
    agentLink = null,
    onHud,
  }: {
    model: ConsoleModel;
    theme: HudTheme;
    /** Where the agent link is, as the page tells it; null where nothing told it, as on a design board. */
    agentLink?: AgentLinkInfo | null;
    /** Told which graphics path the canvas took, once it is known. */
    onHud?: (mode: 'worker' | 'main' | 'failed') => void;
  } = $props();

  /** The site the bar's controls act on; there is always one while a console is shown. */
  const current = $derived(model.current);
  const status = $derived(model.statusInput());
  // What assistive technology is told of each site's window. The window is not state, it moves
  // with every frame; `clockTick`, read first, has this re-read at most ten times a second,
  // and at once when a person moves it.
  const aria = $derived.by(() => {
    const said = new Map<string, { min: number; max: number; now: number; middle: number; text: string }>();
    for (const site of model.sites) {
      void site.timeline.clockTick;
      const window = site.timeline.window;
      said.set(site.id, {
        min: Math.round(window.startMs),
        max: Math.round(window.endMs),
        now: Math.round(site.timeline.cursorMs ?? window.endMs),
        middle: Math.round(window.startMs + (window.endMs - window.startMs) / 2),
        text: site.cursorText(),
      });
    }
    return said;
  });
  // Each site's state as one word and its tone, for the bar's tabs.
  const states = $derived.by(() => {
    const said = new Map<string, { word: string; tone: string }>();
    for (const site of model.sites) {
      const state = site.statusInput();
      said.set(site.id, { word: state.word, tone: state.tone });
    }
    return said;
  });
  /** How long a site's new descriptions are waited for together, so that its robots stand in as ghosts at once. */
  const DESCRIPTIONS_AT_ONCE_MS = 1500;
  /** How long the HUD may take to start before the screen says it is still starting. */
  const HUD_SLOW_MS = 10_000;
  // The robots each site's console has asked for, by their qualified ids; a console that comes apart asks again.
  const robotsAsked = new Map<string, Set<string>>();
  /** The cameras whose streams were asked for, by their qualified key, with what each records: a thermal camera's stream is another stream. */
  const camerasAsked = new Map<string, CameraStream>();
  /** The sites the HUD has been told of, to tell it of the ones taken out. */
  const sitesTold = new SitesTold();
  /** What each thermal camera is asked to show by its qualified key: `live`, or an entry of its queue to hold at, as it was recorded. */
  const thermalsShowing = new Map<string, bigint | null>();
  // Where each station serves its files, worked out once per station: it was once per scene.
  const filesAt = new Map<StationEndpoint, URL>();

  // Not reactive on purpose: the HUD may swap the element, and that must not restart the effect below.
  let canvas: HTMLCanvasElement | undefined;
  let root: HTMLElement | undefined = $state();
  let hud: Hud | null = null;
  let hudMode = $state<'starting' | 'worker' | 'main' | 'failed'>('starting');
  /** Why the HUD draws on the main thread, as `Hud.create` found it. */
  let hudWhy = $state<string | null>(null);
  /** Whether the HUD has been starting for longer than it should: said, so that an empty screen is not taken for a broken one. */
  let hudSlow = $state(false);
  /** What a site says of its queues, as a notice: after the site's name where the console shows more than one. */
  const queuesNotice = (label: string, said: string): string => `${model.sites.length > 1 ? `${label}: ${said}` : said.charAt(0).toUpperCase() + said.slice(1)}.`;
  /** Which graphics API drew the HUD, as the renderer reports it: `WebGPU` or `WebGL`. */
  let backend = $state('');
  /** How many things went wrong in the HUD since it started: commands it could not carry out, and frames the drawing lost. */
  let hudFailures = $state(0);
  let regions = $state<Regions | null>(null);
  // Not reactive either: only the loop reads it, outside any effect.
  const viewport = { width: 0, height: 0, dpr: 1 };

  // The theme as CSS variables for the DOM around the canvas.
  const chrome = $derived(themeCss(theme));
  /** Whether the signal list is showing: it drops from the bar, and covers nothing that stays. */
  let signalsOpen = $state(false);
  /** Whether the agent card is showing; it and the signal list are one panel at a time. */
  let agentOpen = $state(false);
  /** Whether the per-site motion switches are showing; the three drawers are one at a time. */
  let motionOpen = $state(false);
  /** Whether the form that attaches another station is showing, under the bar. */
  let adding = $state(false);

  function toggleSignals(): void {
    signalsOpen = !signalsOpen;
    if (signalsOpen) {
      agentOpen = false;
      motionOpen = false;
    }
  }

  function toggleAgent(): void {
    agentOpen = !agentOpen;
    if (agentOpen) {
      signalsOpen = false;
      motionOpen = false;
    }
  }

  function toggleMotion(): void {
    motionOpen = !motionOpen;
    if (motionOpen) {
      signalsOpen = false;
      agentOpen = false;
    }
  }

  // The tray's Agents and Motion lines open their drawers, with the window shown.
  $effect(() =>
    window.cockpit?.tray?.onAction((action) => {
      if (action.do === 'open') {
        signalsOpen = false;
        agentOpen = action.drawer === 'agent';
        motionOpen = action.drawer === 'motion';
      }
    }),
  );
  // The numbers an operator glances at, as the bar shows them.
  const numbers = $derived({
    fps: status?.fps === null || status === undefined ? '—' : (status.fps ?? NaN).toFixed(1),
    rtt: status?.rttMs === null || status === undefined ? '—' : (status.rttMs ?? NaN).toFixed(0),
    frames: (status?.frames ?? 0).toLocaleString('en-US'),
  });

  // The HUD and the loop that feeds it.
  $effect(() => {
    const element = canvas;
    const container = root;
    if (!element || !container) {
      return;
    }
    let disposed = false;
    let frame = 0;
    let local: Hud | null = null;

    // The console is measured, not the window: on a board several share a page.
    const measure = (): void => {
      viewport.width = container.clientWidth;
      viewport.height = container.clientHeight;
      viewport.dpr = window.devicePixelRatio || 1;
      // What an agent's layout calls see: the canvas, not the window.
      model.viewport.w = viewport.width;
      model.viewport.h = viewport.height;
      local?.resize(viewport.width, viewport.height, viewport.dpr);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    /** When the canvas was last brought to the window's size, so that a HUD which cannot be is not asked thirty times a second. */
    let fittedAt = -Infinity;
    /**
     * The canvas is the window's size at the window's scale, or is made so.
     * While the HUD is starting there is nothing to tell of a resize, and a
     * window resized in that moment left the HUD at the size it had had for
     * good: the screen was laid out for the window and drawn into a canvas of
     * the size the window had had, stretched to fit.
     */
    const fit = (now: number): void => {
      // The canvas as it is now: the HUD may have swapped the element for another.
      const drawn = canvas;
      if (!local || !drawn || now - fittedAt < 500) {
        return;
      }
      // The buffer the renderer makes of the window's size at its scale (PixiJS rounds the same way).
      const wanted = [Math.round(viewport.width * viewport.dpr), Math.round(viewport.height * viewport.dpr)];
      if (drawn.width === wanted[0] && drawn.height === wanted[1]) {
        return;
      }
      fittedAt = now;
      measure();
    };
    // A scene at most as often as the HUD draws one. The page's own loop runs at the
    // display's rate, which can be four times that: scenes built in between were thrown away.
    let lastScene = -Infinity;
    /** The HUD told how fast to draw, and whether at full rate: a new HUD is told again. */
    let paced: { hud: Hud; full: boolean } | null = null;
    /** The timer the loop rests on, where it does. */
    let resting: ReturnType<typeof setTimeout> | null = null;
    /**
     * At full rate the loop runs with the display; where nobody sees the window and no agent is working with it
     * (`console/pace.ts`), on a timer a quarter of a second long, and a scene each time: a loop that ran with the
     * display there still had the page make a frame 120 times a second for nothing.
     */
    const loop = (now: number): void => {
      const full = pace.full(now);
      if (full) {
        frame = requestAnimationFrame(loop);
      } else {
        resting = setTimeout(() => {
          resting = null;
          loop(performance.now());
        }, UNSEEN_MS);
      }
      fit(now);
      if (local && (paced?.hud !== local || paced.full !== full)) {
        paced = { hud: local, full };
        local.pace(full ? null : UNSEEN_MS);
      }
      // While the screen goes from one arrangement to another, a scene is built as often as the display draws.
      if (!full || now - lastScene >= (model.assembling(now) ? 0 : SCENE_INTERVAL_MS)) {
        lastScene = now;
        tick();
      }
    };
    // A call does not wait out the rest: the loop goes back to the display's rate at once.
    const stopWaking = pace.onWake(() => {
      if (resting !== null) {
        clearTimeout(resting);
        resting = null;
        frame = requestAnimationFrame(loop);
      }
    });

    // The graphics device once took minutes to answer at a launch, in the worker and on the main thread alike: the screen
    // says it is starting meanwhile.
    const slow = setTimeout(() => {
      hudSlow = true;
    }, HUD_SLOW_MS);
    void (async () => {
      try {
        measure();
        const created = await Hud.create(element, { ...viewport }).finally(() => {
          clearTimeout(slow);
          hudSlow = false;
        });
        if (disposed) {
          created.hud.destroy();
          return;
        }
        local = created.hud;
        hud = local;
        model.visibility = (viewId, samples) => local ? local.visibility(viewId, samples) : Promise.reject(new Error('the screen is not drawing yet'));
        model.frame = (id, scale, format) => local ? local.frame(id, scale, format) : Promise.reject(new Error('the screen is not drawing yet'));
        model.settle = (timeoutMs) => {
          const drawing = local;
          if (!drawing) {
            return Promise.reject(new Error('the screen is not drawing yet'));
          }
          return settle(
            {
              sentSince: (at) => drawing.sentSince(at),
              assembling: (now) => model.assembling(now),
              afterNextFrame: (remainingMs) => drawing.afterNextFrame(remainingMs),
              now: () => performance.now(),
              wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
            },
            timeoutMs,
          );
        };
        // The window may have changed size while the HUD was starting, when there was nothing to tell: it is measured again now there is.
        measure();
        // What each camera's stream says of itself comes from where the stream runs, by the key the console knows the camera by.
        local.onCamera = (id, said, info) => model.noteCamera(id, said, info);
        local.onThermal = (id, said, held) => model.noteThermal(id, said, held);
        local.onThermalReads = (id, picture) => model.noteThermalReads(id, picture);
        local.onFailures = (count) => {
          hudFailures = count;
        };
        local.onDrawn = (change, atMs) => model.noteDrawn(change, atMs);
        hudMode = created.hud.mode;
        hudWhy = created.hud.why;
        backend = created.hud.backend ?? '';
        onHud?.(created.hud.mode);
        if (created.canvas !== element) {
          canvas = created.canvas;
        }
        loop(performance.now());
      } catch (error) {
        console.error('The HUD could not start:', error);
        hudMode = 'failed';
        onHud?.('failed');
      }
    })();

    return () => {
      disposed = true;
      clearTimeout(slow);
      cancelAnimationFrame(frame);
      if (resting !== null) {
        clearTimeout(resting);
      }
      stopWaking();
      observer.disconnect();
      local?.destroy();
      hud = null;
      model.visibility = null;
      model.frame = null;
      model.settle = null;
      model.screen = null;
    };
  });

  function tick(): void {
    if (!hud) {
      return;
    }
    model.step();
    forgetGoneSites();
    drawRobots();
    drawCameras();
    const composed = model.compose(viewport, theme);
    const scene = buildScene(composed);
    // The scene is of the console as it stands now: whoever draws it says so, and the screen is known to show the latest change it was built at.
    hud.render(scene, model.changes.latest);
    // Every panel's rectangle in this scene, and what each site showed in it: what a picture of one panel is found by.
    model.screen = { placed: scene.regions.placed, sites: composed.sites };
    // The rectangles, and what each component in them says: an orbit given to the bench changes nothing on the DOM, but
    // the regions are the tree as the screen shows it, and are read as that.
    if (!regions || !sameRegions(regions, scene.regions)) {
      regions = scene.regions;
      model.regions = scene.regions;
    }
  }

  /**
   * Tells the HUD of each site taken out of the console, and forgets what was
   * asked for it: added again, its robots and cameras are asked for afresh.
   */
  function forgetGoneSites(): void {
    for (const site of sitesTold.gone(model.sites.map((one) => one.id))) {
      hud?.forgetSite(site);
      robotsAsked.delete(site);
      for (const asked of [...camerasAsked.keys()]) {
        if (unqualified(asked)?.site === site) {
          camerasAsked.delete(asked);
          thermalsShowing.delete(asked);
        }
      }
    }
  }

  /**
   * Asks for every robot each site's station reports, once each. Their
   * description and meshes are read from where that station serves its web
   * interface.
   */
  function drawRobots(): void {
    if (!hud) {
      return;
    }
    for (const site of model.sites) {
      const endpoint = site.session.endpoint;
      if (!endpoint || endpoint.url.startsWith('ncmesh://')) {
        continue;
      }
      // A robot gone from the station, or hidden on its bench, is forgotten, each on its own; another station, or the
      // same one started afresh, has all of them go. Back again, a robot is asked for afresh. Forgotten only with all of
      // its site's, a robot hidden on its own stood on the bench for good.
      const asked = robotsAsked.get(site.id);
      for (const id of [...(asked ?? [])]) {
        const robotKey = unqualified(id)?.key;
        if (robotKey === undefined || !site.session.robots.has(robotKey)) {
          hud?.forgetRobot(id);
          asked!.delete(id);
          site.forgetRobot(robotKey ?? id);
        }
      }
      let base = filesAt.get(endpoint);
      if (!base) {
        base = devicesAt(endpoint);
        filesAt.set(endpoint, base);
      }
      const waiting = robotsAsked.get(site.id) ?? new Set<string>();
      robotsAsked.set(site.id, waiting);
      // The descriptions of this site's new robots are read first, together, and their meshes only after:
      // every description is a few kilobytes, and a ghost of each robot stands in before the meshes compete.
      const fresh: Array<{ entry: ReturnType<SiteModel['robotEntry']>; sink: Parameters<SiteModel['loadRobot']>[2] }> = [];
      for (const [robot, sample] of site.session.robots) {
        const id = qualified(site.id, robot);
        const entry = site.robotEntry(robot, sample.joints.length);
        // A robot whose description is not known yet is not asked for; when the bench says what it is, the entry changes.
        if (entry.device === null) {
          waiting.delete(id);
          continue;
        }
        if (entry.status === 'failed') {
          // A description that could not be read is tried again; one whose meshes failed is shown as far as it
          // got. Retrying that one would take the robot apart and put it back together on every scene.
          if (entry.retryAt === 0 || performance.now() < entry.retryAt) {
            continue;
          }
          entry.status = 'loading';
          entry.error = null;
          entry.asked = false;
          entry.pending = false;
          entry.described = false;
          entry.loaded = 0;
          entry.total = -1;
          entry.retryAt = 0;
          waiting.delete(id);
        }
        if (waiting.has(id)) {
          if (entry.pending || entry.asked) {
            continue;
          }
          // The robot is known now where it was not when it was asked for.
          waiting.delete(id);
        }
        waiting.add(id);
        entry.pending = true;
        fresh.push({
          entry,
          sink: {
            description: (spec) => hud?.describeRobot(spec),
            // The buffer is shared between consoles; the worker takes ownership of a copy.
            mesh: (file, buffer) => hud?.robotMesh(id, file, buffer.slice(0)),
            settled: () => hud?.robotSettled(id),
          },
        });
      }
      if (fresh.length === 0) {
        continue;
      }
      // Every description is asked for first, and the robots stand in together: one ghost appearing after
      // another made the bench look as if it were being rebuilt. A station answering one file late must not
      // keep every robot off the bench for long, so after `DESCRIPTIONS_AT_ONCE_MS` what is in starts anyway.
      const ready = fresh.map(({ entry }) => (entry.device ? prefetchDescription(entry.device, base).catch(() => undefined) : Promise.resolve()));
      let started = false;
      const start = (): void => {
        if (started) {
          return;
        }
        started = true;
        clearTimeout(patience);
        for (const { entry, sink } of fresh) {
          site.loadRobot(entry, base, sink);
        }
      };
      const patience = setTimeout(start, DESCRIPTIONS_AT_ONCE_MS);
      void Promise.all(ready).then(start, start);
    }
  }

  /**
   * Asks for every camera each site's station reports, once each. Its stream
   * runs where its picture is drawn, on a connection of its own to that
   * station; the console knows the camera by its key qualified with its
   * site's id.
   */
  function drawCameras(): void {
    const target = hud;
    if (!target) {
      return;
    }
    for (const site of model.sites) {
      const url = site.session.client.current?.url;
      if (!url) {
        continue;
      }
      const shown = new Set<string>();
      for (const camera of site.session.bench.resolved.cameras) {
        if (camera.hidden) {
          continue;
        }
        const stream = streamOf(camera.camera);
        // A camera whose stream no component shows has neither a tile nor a stream: it is on the bench, and that is all.
        if (stream === null) {
          continue;
        }
        const id = qualified(site.id, camera.key);
        shown.add(id);
        if (!camerasAsked.has(id)) {
          camerasAsked.set(id, stream);
          if (stream === 'thermal') {
            target.thermal(id, camera.camera.id, url);
            thermalsShowing.set(id, null);
          } else {
            target.camera(id, camera.camera.id, url);
          }
        }
        if (stream === 'thermal') {
          // While the site's timeline is paused its picture is the frame recorded at the moment shown; while live, the stream's newest.
          const recorded = site.recordedFrame(camera.camera.id);
          if ((recorded?.entry ?? null) !== thermalsShowing.get(id)) {
            thermalsShowing.set(id, recorded?.entry ?? null);
            if (recorded) {
              target.thermalAt(id, recorded.entry);
            } else {
              target.thermalLive(id);
            }
          }
        }
      }
      for (const [asked, stream] of [...camerasAsked]) {
        if (!shown.has(asked) && asked.startsWith(`${site.id}:`)) {
          // Gone from the station, or kept out of the bench: its stream must stop, or it is read for nothing.
          camerasAsked.delete(asked);
          thermalsShowing.delete(asked);
          if (stream === 'thermal') {
            target.thermalStop(asked);
          } else {
            target.cameraStop(asked);
          }
        }
      }
    }
  }

  function sameRegions(a: Regions, b: Regions): boolean {
    return (
      a.sites.length === b.sites.length &&
      a.sites.every((site, index) => sameSite(site, b.sites[index]!)) &&
      // Robots arrive with their buses, frames after the first scene: the panel starts under them.
      a.robots.length === b.robots.length &&
      a.robots.every((rect, index) => sameRect(rect, b.robots[index]!)) &&
      a.cameras.length === b.cameras.length &&
      a.cameras.every((rect, index) => sameRect(rect, b.cameras[index]!)) &&
      a.thermals.length === b.thermals.length &&
      a.thermals.every((rect, index) => sameRect(rect, b.thermals[index]!))
    );
  }

  function sameSite(a: SiteRegions, b: SiteRegions): boolean {
    return (
      sameNullable(a.bench, b.bench) &&
      a.benches.length === b.benches.length &&
      a.benches.every((rect, index) => sameRect(rect, b.benches[index]!)) &&
      sameNullable(a.status, b.status) &&
      sameNullable(a.signals, b.signals) &&
      sameNullable(a.timeline, b.timeline) &&
      sameNullable(a.overview, b.overview) &&
      a.lanes.length === b.lanes.length &&
      a.lanes.every((rect, index) => sameRect(rect, b.lanes[index]!))
    );
  }

  function sameNullable(a: Rect | null, b: Rect | null): boolean {
    return a === null || b === null ? a === b : sameRect(a, b);
  }

  function sameRect(a: Rect, b: Rect): boolean {
    return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  }

  // ---- Timeline interaction --------------------------------------------------

  /** A site's regions as the screen shows it now; undefined where the screen has none for it yet. */
  function regionOf(site: SiteModel): SiteRegions | undefined {
    const index = model.sites.indexOf(site);
    return regions && index >= 0 ? regions.sites[index] : undefined;
  }

  /** Where a rectangle goes on the screen, or nothing at all where there is none. */
  function styleOf(rect: Rect | null | undefined): string {
    return rect ? `left:${rect.x}px; top:${rect.y}px; width:${rect.w}px; height:${rect.h}px;` : 'display:none';
  }

  function timeAt(site: SiteModel, clientX: number): number {
    const rect = regionOf(site)?.timeline;
    const window = site.timeline.window;
    const left = root ? root.getBoundingClientRect().left : 0;
    const fraction = rect ? (clientX - left - rect.x) / Math.max(1, rect.w) : 0;
    return window.startMs + Math.min(Math.max(fraction, 0), 1) * (window.endMs - window.startMs);
  }

  function span(site: SiteModel): number {
    return site.timeline.window.endMs - site.timeline.window.startMs;
  }

  /** Wheel has to be a non-passive listener so that zooming can replace scrolling; it zooms the site's timeline the pointer is over. */
  function catchWheel(node: HTMLDivElement, site: SiteModel) {
    let over = site;
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      over.timeline.zoom(timeAt(over, event.clientX), Math.exp(event.deltaY * 0.0012));
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return {
      update(next: SiteModel): void {
        over = next;
      },
      destroy(): void {
        node.removeEventListener('wheel', wheel);
      },
    };
  }

  /** A gesture on a timeline, `site` being the site whose it is; or on the recordings band, where `site` is none and every site the band shows is moved together. */
  let gesture: { kind: 'scrub' | 'pan'; pointerId: number; lastX: number; moved: boolean; site: SiteModel | null } | null = null;

  function down(event: PointerEvent, kind: 'scrub' | 'pan', site: SiteModel | null): void {
    if (event.button !== 0 && event.button !== 1) {
      return;
    }
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    gesture = { kind, pointerId: event.pointerId, lastX: event.clientX, moved: false, site };
  }

  function move(event: PointerEvent): void {
    const currentGesture = gesture;
    if (!currentGesture || currentGesture.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - currentGesture.lastX;
    if (!currentGesture.moved && Math.abs(dx) < 3) {
      return;
    }
    currentGesture.moved = true;
    const { site } = currentGesture;
    // The recordings band moves every site it shows together, each by its own clock; a timeline moves its own site only.
    if (site === null) {
      if (currentGesture.kind === 'scrub') {
        model.seek(recordingsTimeAt(event.clientX));
      } else {
        // Panned by the track's own width, which the moments are drawn over, not the band's, which holds the names too.
        const track = regions?.recordings ? recordingsTrack(regions.recordings) : null;
        model.panRecordings((-dx / Math.max(1, track?.w ?? 1)) * recordingsSpan());
      }
    } else if (currentGesture.kind === 'scrub') {
      site.timeline.scrubTo(timeAt(site, event.clientX));
    } else {
      site.timeline.pan((-dx / Math.max(1, regionOf(site)?.timeline?.w ?? 1)) * span(site));
    }
    currentGesture.lastX = event.clientX;
  }

  function up(event: PointerEvent): void {
    const currentGesture = gesture;
    if (!currentGesture || currentGesture.pointerId !== event.pointerId) {
      return;
    }
    gesture = null;
    if (!currentGesture.moved) {
      const { site } = currentGesture;
      if (site === null) {
        model.seek(recordingsTimeAt(event.clientX));
      } else if (currentGesture.kind === 'scrub') {
        site.timeline.scrubTo(timeAt(site, event.clientX));
      } else {
        site.timeline.moveTo(timeAt(site, event.clientX));
      }
    }
  }

  // ---- The recordings band: several sites' recordings on the console's clock ---------------------------------

  /** The moment under a pointer on the recordings band, on the console's clock: read against the track the ticks are drawn on. */
  function recordingsTimeAt(clientX: number): number {
    const rect = regions?.recordings;
    const axis = model.recordingsAxis;
    const left = root ? root.getBoundingClientRect().left : 0;
    return rect && axis ? recordingsMoment(rect, axis, clientX - left) : (axis?.startMs ?? 0);
  }

  function recordingsSpan(): number {
    const axis = model.recordingsAxis;
    return axis ? axis.endMs - axis.startMs : 0;
  }

  /** Wheel on the recordings band zooms every site it shows together, about the moment under the pointer. */
  function catchWheelRecordings(node: HTMLDivElement) {
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      model.zoomRecordings(recordingsTimeAt(event.clientX), Math.exp(event.deltaY * 0.0012));
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return {
      destroy(): void {
        node.removeEventListener('wheel', wheel);
      },
    };
  }

  function keyRecordings(event: KeyboardEvent): void {
    const axis = model.recordingsAxis;
    if (!axis) {
      return;
    }
    const middle = (axis.startMs + axis.endMs) / 2;
    const step = recordingsSpan() / 40;
    switch (event.key) {
      case 'ArrowLeft':
        model.panRecordings(-step);
        break;
      case 'ArrowRight':
        model.panRecordings(step);
        break;
      case '+':
      case '=':
        model.zoomRecordings(middle, 0.5);
        break;
      case '-':
      case '_':
        model.zoomRecordings(middle, 2);
        break;
      case ' ':
      case 'Home':
        model.followLive();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  /** How many sites the recordings band shows are paused, for assistive technology. */
  const pausedSites = $derived(model.sites.reduce((count, site) => count + (site.timeline.follow ? 0 : 1), 0));

  function cancel(event: PointerEvent): void {
    if (gesture?.pointerId === event.pointerId) {
      gesture = null;
    }
  }

  function key(event: KeyboardEvent, site: SiteModel): void {
    const timeline = site.timeline;
    const middle = (timeline.window.startMs + timeline.window.endMs) / 2;
    const step = span(site) / 40;
    switch (event.key) {
      case 'ArrowLeft':
        timeline.pan(-step);
        break;
      case 'ArrowRight':
        timeline.pan(step);
        break;
      case '+':
      case '=':
        timeline.zoom(middle, 0.5);
        break;
      case '-':
      case '_':
        timeline.zoom(middle, 2);
        break;
      case ' ':
      case 'Home':
        timeline.followLive();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  /** Attaches the console to another station from the bar; the form stays open while the address is refused. */
  function addSite(address: string): string | null {
    const existing = model.sites.find((site) => site.address === address);
    const result = existing ? { site: existing } : model.connectSite(address);
    if ('problem' in result) return result.problem;
    model.currentId = result.site.id;
    adding = false;
    void afterRender().then(() => {
      tabs?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    return null;
  }

  let tabs: HTMLElement;
  function disconnect(address: string): void {
    for (const site of model.sites.filter((item) => item.address === address)) {
      model.removeSite(site.id);
    }
  }
</script>

<main
  bind:this={root}
  class="console"
  style={chrome}
  data-hud={hudMode}
  data-backend={backend || undefined}
  data-hud-errors={hudFailures || undefined}
  data-regions={regions ? JSON.stringify(regions) : undefined}
  data-sites={model.sites.map((site) => site.id).join(' ')}
>
  <canvas bind:this={canvas} class="hud" aria-hidden="true"></canvas>

  {#each model.sites as site (site.id)}
    {@const said = aria.get(site.id)}
    <div
      class="band"
      style={styleOf(regionOf(site)?.timeline)}
      use:catchWheel={site}
      role="slider"
      tabindex="0"
      aria-label={`Timeline of ${site.label}. Scroll to zoom, drag to scrub, hold Shift and drag to pan, Space returns to live.`}
      aria-valuemin={said?.min}
      aria-valuemax={said?.max}
      aria-valuenow={said?.now}
      aria-valuetext={said?.text}
      onpointerdown={(event) => down(event, 'scrub', site)}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={cancel}
      onkeydown={(event) => key(event, site)}
    ></div>
    <div
      class="strip"
      style={styleOf(regionOf(site)?.overview)}
      use:catchWheel={site}
      role="slider"
      tabindex="0"
      aria-label={`Whole recording of ${site.label}. Drag to move the window.`}
      aria-valuemin={Math.round(site.timeline.extent?.startMs ?? 0)}
      aria-valuemax={Math.round(site.timeline.extent?.endMs ?? 0)}
      aria-valuenow={said?.middle}
      onpointerdown={(event) => down(event, 'pan', site)}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={cancel}
      onkeydown={(event) => key(event, site)}
    ></div>
  {/each}

  {#if regions?.recordings}
    <div
      class="recordings"
      style={styleOf(regions.recordings)}
      use:catchWheelRecordings
      role="slider"
      tabindex="0"
      aria-label="Recordings of the sites on one clock. Drag to put every site at one moment, scroll to zoom them all, hold Shift and drag to pan them all, Space returns them all to live."
      aria-valuemin={Math.round(model.recordingsAxis?.startMs ?? 0)}
      aria-valuemax={Math.round(model.recordingsAxis?.endMs ?? 0)}
      aria-valuenow={Math.round(model.recordingsAxis?.endMs ?? 0)}
      aria-valuetext={`${pausedSites} of ${model.sites.length} sites paused`}
      onpointerdown={(event) => down(event, 'scrub', null)}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={cancel}
      onkeydown={keyRecordings}
    ></div>
  {/if}

  <header class="bar">
    <p class="brand">NormaCore</p>
    <nav class="sites" bind:this={tabs} aria-label="Sites">
      {#each model.sites as site (site.id)}
        {@const state = states.get(site.id)}
        <button
          class="site"
          class:on={site === current}
          data-state={state?.tone}
          aria-current={site === current ? 'true' : undefined}
          title={site.session.endpoint?.url}
          onclick={() => (model.currentId = site.id)}
        >
          {site.label}<span class="site-word">{state?.word}</span>
        </button>
      {/each}
    </nav>
    <button class="site add" aria-expanded={adding} aria-controls="add-site" title="Attach another station" onclick={() => (adding = !adding)}>+</button>
    {#if current}
      <div class="now">
        <p class="state" data-state={status?.tone}>{status?.word}</p>
        <p class="numbers num" aria-label="Frames a second, round trip in milliseconds, frames seen">
          <span class="number">{numbers.fps}<small>frames/s</small></span>
          <span class="number">{numbers.rtt}<small>ms</small></span>
          <span class="number">{numbers.frames}<small>frames</small></span>
        </p>
      </div>

      <div class="controls">
        <button class="live" class:on={current.timeline.follow} onclick={() => current?.timeline.followLive()} disabled={current.timeline.follow}>● Live</button>
        <label class="span-label">
          Window
          <select
            value={current.timeline.spanMs}
            onchange={(event) => current?.timeline.setSpan(Number(event.currentTarget.value))}
            aria-label="Window length"
          >
            {#each WINDOW_SPANS_MS as length (length)}
              <option value={length}>{formatDuration(length)}</option>
            {/each}
          </select>
        </label>
        {#if agentLink}
          <button class="agent" aria-expanded={agentOpen} aria-controls="agent" onclick={toggleAgent}>Agent</button>
        {/if}
        <button
          class="motion"
          data-on={model.sites.some((site) => site.motionAllowed) ? 'true' : undefined}
          aria-expanded={motionOpen}
          aria-controls="motion"
          title="Allow agents to move this console's servos and set its Wi-Fi lamps' light"
          onclick={toggleMotion}>Motion</button>
        <button class="signals" aria-expanded={signalsOpen} aria-controls="signals" onclick={toggleSignals}>
          Signals
        </button>
        <button class="disconnect" onclick={() => current && model.removeSite(current.id)}>{model.sites.length > 1 ? 'Remove site' : 'Disconnect'}</button>
      </div>
    {/if}
  </header>

  {#if adding}
    <div id="add-site" class="add-site">
      <AddressForm compact recents label="Address of another station" onConnect={addSite}
        attached={model.sites.map((site) => site.address)} onDisconnect={disconnect} />
    </div>
  {/if}

  <!-- One column of notices: each site's, then the drawing's, under one another. -->
  <div class="notices">
    {#each model.sites as site (site.id)}
      {#if site.session.problem || site.timeline.error || site.session.frame?.failed || site.session.frame?.undecodable}
        <div class="site-notices" data-site={site.id}>
          {#if site.session.problem}
            <p class="problem" class:fatal={site.session.problem.fatal} role="status">
              {model.sites.length > 1 ? `${site.label}: ` : ''}{site.session.problem.message}{site.session.problem.fatal ? '' : site.session.status === 'reconnecting' ? ' Retrying…' : ''}
            </p>
          {/if}
          {#if site.timeline.error}
            <p class="notice" role="status">{model.sites.length > 1 ? `${site.label}: ` : ''}{site.timeline.error}</p>
          {/if}
          {#if site.session.frame?.failed}
            <p class="notice" role="status">{queuesNotice(site.label, site.session.frame.failed)}</p>
          {/if}
          {#if site.session.frame?.undecodable}
            <p class="notice" role="status">{queuesNotice(site.label, site.session.frame.undecodable)}</p>
          {/if}
        </div>
      {/if}
    {/each}
    {#if hudMode === 'failed'}
      <p class="problem fatal" role="alert">The graphics layer could not start. Check that hardware acceleration is enabled.</p>
    {:else if hudMode === 'main'}
      <p class="notice" role="status">Drawing on the main thread: {hudWhy ?? 'the background renderer did not start'}.</p>
    {:else if hudMode === 'starting' && hudSlow}
      <p class="notice" role="status">The graphics layer is still starting.</p>
    {/if}
  </div>

  {#if current}
    <aside id="signals" class="drawer" class:open={signalsOpen} aria-label="Signals" inert={!signalsOpen}>
      <SignalPanel session={current.session} laneColors={theme.laneColors} />
      <footer class="hint">
        <span>Wheel zoom · drag the timeline to scrub · Shift-drag to pan · Space returns to live</span>
        {#if window.cockpit}
          <span class="num about" data-testid="about">
            {buildLabel(stampOf(__COCKPIT_BUILD__, 'unknown'))} · Chromium {window.cockpit?.chrome}
          </span>
        {/if}
      </footer>
    </aside>
  {/if}

  {#if agentLink}
    <aside id="agent" class="drawer agent-drawer" class:open={agentOpen} aria-label="Agent link" inert={!agentOpen}>
      <AgentLinkCard info={agentLink} compact />
    </aside>
  {/if}

  <aside id="motion" class="drawer motion-drawer" class:open={motionOpen} aria-label="Agent motion" inert={!motionOpen}>
    <MotionPanel sites={model.sites} />
  </aside>
</main>

<style>
  .console {
    position: relative;
    height: 100%;
    overflow: hidden;
    background: var(--field-image) var(--field);
    color: var(--ink);
  }

  .hud {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
  }

  .band,
  .strip,
  .recordings {
    position: absolute;
    touch-action: none;
  }

  .band,
  .recordings {
    cursor: crosshair;
    border-radius: var(--radius-lane);
  }

  .strip {
    z-index: 2;
    cursor: grab;
    border-radius: var(--radius-small);
  }

  .strip:active {
    cursor: grabbing;
  }

  .band:focus-visible,
  .strip:focus-visible,
  .recordings:focus-visible {
    outline: 2px solid var(--pulse);
    outline-offset: 2px;
  }

  /* The window's top edge: where the window's buttons stand in the page (macOS), they stand at the bar's left, which starts
     after them (`--window-buttons`), and the bar moves the window as a title bar would, but for what takes a click in it. */
  .bar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 44px;
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: 0 var(--space-5) 0 max(28px, var(--window-buttons));
    background: var(--panel);
    border-bottom: 1px solid var(--panel-edge);
    color: var(--ink);
    white-space: nowrap;
    -webkit-app-region: drag;
  }

  .bar button,
  .bar select,
  .bar label,
  .sites {
    -webkit-app-region: no-drag;
  }

  /* The signal list drops from the bar, over the canvas, and takes nothing from it while closed. Wide enough for a name to be read whole: a servo's is its port, its motor and its register. */
  .drawer {
    position: absolute;
    top: 52px;
    right: 16px;
    bottom: 16px;
    width: 520px;
    max-width: calc(100% - 44px);
    display: none;
    flex-direction: column;
    gap: var(--space-4);
    padding: 16px;
    background: var(--panel);
    border: 1px solid var(--panel-edge);
    border-radius: var(--radius-panel);
    box-shadow: 0 12px 40px rgb(0 0 0 / 0.35);
    z-index: 3;
  }

  .drawer.open {
    display: flex;
  }

  /* The agent card is a little wider than the signal list, and scrolls where it is taller than the window. */
  .agent-drawer {
    width: 600px;
    overflow-y: auto;
  }

  .motion-drawer {
    width: 560px;
    overflow-y: auto;
  }

  /* Every notice stands in this one column, so that two never lie over one another. */
  .notices,
  .site-notices {
    display: grid;
    gap: var(--space-2);
  }

  /* Wide enough for a notice that names what it is about, a queue by its name and type, to stay on its one line
     between the bar and the panels: a second line lies over the top of the panel under it. */
  .notices {
    position: absolute;
    top: 52px;
    left: 28px;
    max-width: min(960px, calc(100% - 64px));
    z-index: 2;
  }

  /* How the current site's station is doing is what gives where the bar is short, before a tab is cut: it goes from the end,
     a whole item at a time (one that does not fit wraps onto a line that is not shown): the frames seen first, then the round
     trip and the frame rate, and last the state, which its tab says as well. */
  .now {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--space-4);
    height: 20px;
    overflow: hidden;
    min-width: 0;
    flex-shrink: 1000;
  }

  .numbers {
    display: contents;
    color: var(--ink-muted);
  }

  .number {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    font-size: 15px;
    color: var(--ink);
  }

  .number small {
    font-family: var(--font);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-faint);
  }

  .brand {
    color: var(--pulse);
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    font-size: 14px;
  }

    .state {
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--idle);
  }

  .state[data-state='live'] {
    color: var(--live);
  }

  .state[data-state='paused'],
  .state[data-state='warn'] {
    color: var(--warn);
  }

  .state[data-state='connecting'] {
    color: var(--pulse);
  }

  .state[data-state='danger'] {
    color: var(--danger);
  }

  .controls {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-left: auto;
  }

  .controls button,
  .controls select {
    border: 1px solid var(--panel-edge);
    background: var(--control-bg);
    color: var(--ink);
    border-radius: var(--radius-small);
    padding: 8px 12px;
    font: 600 15px / 1.2 var(--font);
    cursor: pointer;
  }

  .controls button:disabled {
    cursor: default;
  }

  .live.on {
    background: var(--live);
    border-color: var(--live);
    color: var(--on-accent);
  }

  .span-label {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--ink-muted);
    font-size: 15px;
  }

  .disconnect:hover {
    border-color: var(--danger);
    color: var(--danger);
  }

  .controls .agent {
    border-color: var(--pulse);
    color: var(--pulse);
  }

  .controls .motion[data-on='true'] {
    border-color: var(--warn);
    color: var(--warn);
  }

  .problem {
    padding: 10px 12px;
    border-radius: var(--radius-small);
    background: var(--warn-wash);
    color: var(--warn);
    font-size: 16px;
    user-select: text;
  }

  .problem.fatal {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .notice {
    color: var(--ink-muted);
    font-size: 15px;
    user-select: text;
  }

  .hint {
    color: var(--ink-faint);
    font-size: 14px;
    line-height: 1.4;
    padding: 0 var(--space-2);
    display: grid;
    gap: 4px;
  }

  /* The sites, each a tab in the bar: its name and, smaller, how its station is doing. The current one is marked. A tab is
     never cut: where there are more than the bar holds, the row of them scrolls. */
  .sites {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .site {
    flex-shrink: 0;
    display: inline-flex;
    align-items: baseline;
    gap: 8px;
    max-width: 360px;
    padding: 6px 12px;
    border: 1px solid transparent;
    border-radius: var(--radius-small);
    background: transparent;
    color: var(--ink-muted);
    font: 700 16px / 1.2 var(--font);
    overflow: hidden;
    white-space: nowrap;
  }

  .site.on {
    border-color: var(--panel-edge);
    background: var(--control-bg);
    color: var(--ink);
  }

  .site-word {
    font: 600 12px / 1 var(--font);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--idle);
  }

  .site[data-state='live'] .site-word {
    color: var(--live);
  }

  .site[data-state='paused'] .site-word,
  .site[data-state='warn'] .site-word {
    color: var(--warn);
  }

  .site[data-state='danger'] .site-word {
    color: var(--danger);
  }

  /* Beside the tabs and not among them, so that it stays in the bar where the tabs have to scroll. */
  .site.add {
    margin-left: calc(var(--space-1) - var(--space-4));
    padding: 6px 12px;
    font: 600 20px / 1 var(--font);
    color: var(--ink-faint);
  }

  .site.add:hover,
  .site.add[aria-expanded='true'] {
    color: var(--pulse);
    border-color: var(--pulse);
  }

  /* The form that attaches another station, dropping from the bar as the signal list does. */
  .add-site {
    position: absolute;
    top: 52px;
    left: 28px;
    width: 560px;
    max-width: calc(100% - 44px);
    padding: 16px;
    background: var(--panel);
    border: 1px solid var(--panel-edge);
    border-radius: var(--radius-panel);
    box-shadow: 0 12px 40px rgb(0 0 0 / 0.35);
    z-index: 3;
  }
</style>
