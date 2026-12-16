<script lang="ts">
  import { onMount } from 'svelte';
  import { Hud } from '../hud/client.ts';
  import type { Rect, Scene } from '../hud/scene.ts';
  import { component, row } from '../layout/tree.ts';
  import { themeCss, type HudTheme } from '../hud/theme.ts';
  import { DEFAULT_THEME } from '../hud/themes.ts';
  import { DOGZILLA_LITE } from '../bench/models.ts';
  import { DEVICES, type RobotDevice } from '../robot/identify.ts';
  import { loadRobot } from '../robot/loader.ts';
  import { meshFiles } from '../robot/urdf.ts';

  /**
   * The robots board: every robot the console knows, drawn from its own
   * description and meshes in one pose, side by side. It is how a change to
   * the drawing of robots is judged on all of them, not on the first.
   */
  const TILE = { width: 380, height: 330 } as const;
  /** The one site the board's hand-built scene says of: its tiles are robots in no site in particular. */
  const BOARD = 'board';
  /** The title row above each robot. */
  const LABEL = 36;
  const GAP = 24;
  const MARGIN = 28;

  let { devices, pose = 0.5, theme = DEFAULT_THEME }: { devices: string; pose?: number; theme?: HudTheme } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  let hud: Hud | null = null;
  const progress = $state<Record<string, { loaded: number; total: number; failed: string | null }>>({});

  /** Every robot the console knows how to draw: bus robots plus the DOGZILLA Lite. */
  const ALL_DEVICES: readonly RobotDevice[] = [...DEVICES, DOGZILLA_LITE];

  const columns = Math.max(1, ALL_DEVICES.length);
  const rows = Math.ceil(ALL_DEVICES.length / columns);
  const width = MARGIN * 2 + columns * TILE.width + (columns - 1) * GAP;
  const height = MARGIN * 2 + rows * TILE.height + (rows - 1) * GAP;
  // Derived: it reads the progress, which changes as meshes arrive.
  const ready = $derived(
    ALL_DEVICES.every((device) => {
      const state = progress[device.id];
      return state !== undefined && state.total > 0 && state.loaded >= state.total;
    }),
  );
  const report = $derived(JSON.stringify(ALL_DEVICES.map((device) => [device.id, progress[device.id] ?? null])));

  function tiles(): Rect[] {
    return ALL_DEVICES.map((_, index) => ({
      x: MARGIN + (index % columns) * (TILE.width + GAP),
      y: MARGIN + Math.floor(index / columns) * (TILE.height + GAP),
      w: TILE.width,
      h: TILE.height,
    }));
  }

  function labelFor(device: RobotDevice): string {
    const state = progress[device.id];
    if (!state) {
      return `${device.label}: reading its description`;
    }
    if (state.failed) {
      return `${device.label}: ${state.failed}`;
    }
    return state.loaded < state.total ? `${device.label}: ${state.loaded} of ${state.total} parts` : device.label;
  }

  function scene(): Scene {
    const { colors, fonts, shape } = theme;
    const rects: Scene['rects'] = [];
    const texts: Scene['texts'] = [];
    const robots: Scene['robots'] = [];
    ALL_DEVICES.forEach((device, index) => {
      const tile = tiles()[index]!;
      rects.push({
        key: `robot.${device.id}.panel`,
        ...tile,
        fill: colors.panel,
        alpha: 0.9,
        radius: shape.lane,
        stroke: colors.panelEdge,
        strokeAlpha: 0.6,
        strokeWidth: shape.strokeWidth,
      });
      rects.push({
        key: `robot.${device.id}.field`,
        x: tile.x + 8,
        y: tile.y + LABEL,
        w: tile.w - 16,
        h: tile.h - LABEL - 10,
        fill: colors.grid,
        alpha: 0.45,
        radius: Math.max(2, shape.lane - 6),
      });
      texts.push({
        key: `robot.${device.id}.label`,
        text: labelFor(device),
        x: tile.x + 16,
        y: tile.y + 12,
        size: 15,
        color: colors.inkMuted,
        font: fonts.display,
        weight: 600,
        align: 'left',
        alpha: 1,
        tracking: 0,
      });
      robots.push({
        id: device.id,
        site: BOARD,
        label: device.label,
        pose: device.motors.map(() => pose),
        rect: { x: tile.x, y: tile.y + LABEL, w: tile.w, h: tile.h - LABEL - 10 },
        style: theme.robot,
        // Every robot in the direction's own colours, so that one drawn wrongly shows against the others.
        materials: {},
      });
    });
    const nothing = { x: 0, y: 0, w: 0, h: 0 };
    return {
      grid: null,
      rects,
      robots,
      cameras: [],
      thermals: [],
      benches: [],
      traces: null,
      lines: [],
      dots: [],
      texts,
      rings: [],
      regions: { recordings: null, sites: [{ site: BOARD, bench: null, benches: [], status: nothing, signals: null, lanes: [], timeline: nothing, overview: nothing }], robots: tiles(), cameras: [], thermals: [], placed: [] },
      tree: row(ALL_DEVICES.map((device) => component('robot', device.id))),
    };
  }

  onMount(() => {
    const element = canvas;
    if (!element) {
      return;
    }
    let disposed = false;
    let frame = 0;
    void (async () => {
      const created = await Hud.create(element, { width, height, dpr: window.devicePixelRatio || 1 });
      if (disposed) {
        created.hud.destroy();
        return;
      }
      hud = created.hud;
      const target = created.hud;
      const base = new URL(devices);
      for (const device of ALL_DEVICES) {
        progress[device.id] = { loaded: 0, total: 0, failed: null };
        void loadRobot(device.id, device, base, {
          description: (spec) => {
            target.describeRobot(spec);
            progress[device.id]!.total = meshFiles(spec.description).length;
          },
          mesh: (file, buffer) => {
            target.robotMesh(device.id, file, buffer.slice(0));
            progress[device.id]!.loaded += 1;
          },
          settled: () => target.robotSettled(device.id),
        }, { framing: 'pose' }).catch((error: unknown) => {
          progress[device.id]!.failed = error instanceof Error ? error.message : String(error);
        });
      }
      const loop = (): void => {
        frame = requestAnimationFrame(loop);
        target.render(scene());
      };
      loop();
    })();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      hud?.destroy();
    };
  });
</script>

<div
  class="board"
  data-board="robots"
  data-ready={ready}
  data-pose={pose}
  data-progress={report}
  style="width:{width}px;height:{height}px;{themeCss(theme)}"
>
  <canvas bind:this={canvas} class="hud" aria-hidden="true"></canvas>
</div>

<style>
  .board {
    position: relative;
    overflow: hidden;
    background: var(--field-image) var(--field);
  }

  .hud {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
  }
</style>
