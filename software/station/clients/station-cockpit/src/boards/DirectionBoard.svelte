<script lang="ts">
  import { untrack } from 'svelte';
  import Console from '../components/Console.svelte';
  import { ConsoleModel } from '../console/model.svelte.ts';
  import { SiteModel } from '../console/site.svelte.ts';
  import { DIRECTIONS } from '../hud/themes.ts';

  /**
   * The direction board: the visual directions on the same station, at the
   * same moment, from one connection. What differs between the frames is the
   * theme and nothing else, which is what makes them comparable.
   */

  const SIZES = {
    laptop: { width: 1440, height: 900 },
    desk: { width: 1920, height: 1200 },
  } as const;

  /** The lanes, in order: the arm's joints first, then the station's own health. */
  const LANES = [
    'inference/normvla#joints[0].positionNorm',
    'inference/normvla#joints[1].goalNorm',
    'inference/normvla#joints[2].positionNorm',
    'inference/normvla#joints[3].currentMa',
    'inference/normvla#joints[4].positionNorm',
    'system-info#data.cpu[0].usage',
    'system-info#data.temperatures[0].value',
    'system-info#data.memory.usedBytes',
  ];
  const WINDOW_MS = 30_000;
  /** Enough frames for the live buffers to hold something, and for the numbers to settle. */
  const READY_FRAMES = 200;
  /** Where the cursor is put on the paused board: a little past the middle of the window. */
  const CURSOR_AT = 0.62;

  const NOTES: Record<string, { intent: string; forIt: string; against: string }> = {
    carbon: {
      intent: 'The engineer’s console: neutral, flat, rounded panels, a faint grid.',
      forIt: 'Reads as a professional tool, and is the calmest of the three for long sessions.',
      against: 'The least distinctive: the look of many dashboards.',
    },
    daylight: {
      intent: 'Print on paper: ink lines, a hairline graph grid, square corners, no glow.',
      forIt: 'Bright rooms, photographs, printouts. The only one that is not a dark dashboard.',
      against: 'The traces carry less far across a room.',
    },
    cockpit: {
      intent: 'Night operations: luminous traces over deep blue, condensed type, a grid of dots.',
      forIt: 'The closest to a game interface; the traces carry furthest in a dark room.',
      against: 'The glow softens small text. The most styled, so the soonest to date.',
    },
  };

  let { station, size = 'laptop', paused = false }: { station: string | null; size?: keyof typeof SIZES; paused?: boolean } = $props();

  // The window size is fixed for the life of the page: the initial value is all that is wanted.
  // svelte-ignore state_referenced_locally
  const frame = SIZES[size] ?? SIZES.laptop;
  // The board shows one site: the station it is given, from one connection shared by every direction.
  // The station is read once, as the site's address: the effect below connects it, and must not track it.
  // svelte-ignore state_referenced_locally
  const site = new SiteModel('board', 'board', station ?? '');
  const session = site.session;
  const timeline = site.timeline;
  const model = new ConsoleModel([site]);
  const hud = $state<Record<string, string>>({});
  let frames = $state(0);
  let lanesPinned = false;
  // State: the board's readiness depends on it, and a plain variable would never make that re-evaluate.
  let cursorPlaced = $state(false);

  const ready = $derived(
    paused === cursorPlaced &&
      session.status === 'connected' &&
      model.windowLoaded &&
      frames >= READY_FRAMES &&
      DIRECTIONS.every((theme) => hud[theme.id] === 'worker'),
  );

  /** What the capture turns into the palette and type strips beside the screens. */
  const summary = $derived(
    JSON.stringify(
      DIRECTIONS.map((theme) => ({
        id: theme.id,
        name: theme.name,
        notes: NOTES[theme.id],
        colors: Object.fromEntries(Object.entries(theme.colors).map(([name, value]) => [name, `#${(value as number).toString(16).padStart(6, '0')}`])),
        laneColors: theme.laneColors.map((color) => `#${color.toString(16).padStart(6, '0')}`),
        display: theme.fonts.display.split(',')[0]!.replace(/'/g, ''),
        mono: theme.fonts.mono.split(',')[0]!.replace(/'/g, ''),
        displayWeight: theme.text.word,
      })),
    ),
  );

  $effect(() => {
    // Connecting changes reactive state, and so does starting the model. None
    // of it may be tracked here, or this effect would run again with every
    // change, disconnecting and reconnecting each time.
    const offFrame = untrack(() => {
      model.start();
      timeline.setSpan(WINDOW_MS);
      session.connect(station ?? '');
      // The lanes are chosen by name before the console has seen enough frames to choose its own.
      return session.client.on('frame', () => {
        frames += 1;
        pinLanes();
        placeCursor();
      });
    });
    return () => {
      offFrame();
      model.stop();
      session.disconnect();
    };
  });

  function pinLanes(): void {
    if (lanesPinned || session.catalogue.size === 0) {
      return;
    }
    for (const id of [...session.pinned]) {
      session.unpin(id);
    }
    for (const id of LANES) {
      if (session.catalogue.get(id)) {
        session.pin(id);
      }
    }
    lanesPinned = true;
  }

  function placeCursor(): void {
    if (!paused || cursorPlaced || !model.windowLoaded || frames < READY_FRAMES) {
      return;
    }
    timeline.scrubTo(timeline.window.startMs + (timeline.window.endMs - timeline.window.startMs) * CURSOR_AT);
    cursorPlaced = true;
  }
</script>

<div
  class="board"
  data-board="directions"
  data-size={size}
  data-state={paused ? 'paused' : 'live'}
  data-ready={ready}
  data-frames={frames}
  data-loaded={model.windowLoaded}
  data-status={session.status}
  data-hud={DIRECTIONS.map((theme) => hud[theme.id] ?? 'starting').join(' ')}
  data-notes={summary}
>
  <header class="intro">
    <p class="kicker">NormaCore Cockpit · design board 1</p>
    <h1>Three visual directions on one screen</h1>
    <p>
      The same station at the same moment, drawn three times from one connection. Only the theme differs: colours, type,
      shape and light. Layout, data and behaviour are the same in every frame, so that the look can be judged on its own.
    </p>
    <p class="meta">
      {frame.width} × {frame.height} · {paused ? 'paused on a moment' : 'live'} · sample station “bench-arm-01”
    </p>
  </header>

  {#each DIRECTIONS as theme, index (theme.id)}
    {@const note = NOTES[theme.id]}
    <section class="direction" data-direction={theme.id}>
      <header>
        <p class="letter">{String.fromCharCode(65 + index)}</p>
        <h2>{theme.name}</h2>
        <p class="intent">{note.intent}</p>
      </header>
      <div class="frame" style="width:{frame.width}px;height:{frame.height}px">
        <Console {model} {theme} onHud={(mode) => (hud[theme.id] = mode)} />
      </div>
    </section>
  {/each}
</div>

<style>
  /* The page around the frames is deliberately plain, and midway between light and dark, so no direction is flattered by its company. */
  .board {
    position: fixed;
    inset: 0;
    overflow: auto;
    background: #23262b;
    color: #e6e8eb;
    font: 16px/1.5 system-ui, sans-serif;
    padding: 56px 64px 96px;
    display: grid;
    gap: 64px;
    justify-items: start;
    user-select: text;
  }

  .intro {
    max-width: 72ch;
    display: grid;
    gap: 10px;
  }

  .kicker {
    color: #9aa3ad;
    font-size: 14px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  h1 {
    font-size: 34px;
    line-height: 1.1;
    letter-spacing: -0.01em;
    font-weight: 650;
  }

  .meta {
    color: #9aa3ad;
    font-variant-numeric: tabular-nums;
  }

  .direction {
    display: grid;
    gap: 14px;
  }

  .direction header {
    display: grid;
    grid-template-columns: 44px 1fr;
    column-gap: 18px;
    align-items: baseline;
  }

  .letter {
    grid-row: span 2;
    font-size: 40px;
    font-weight: 200;
    line-height: 1;
    color: #9aa3ad;
  }

  h2 {
    font-size: 24px;
    font-weight: 650;
    line-height: 1.1;
  }

  .intent {
    color: #b4bbc3;
  }

  .frame {
    position: relative;
    overflow: hidden;
    box-shadow: 0 24px 64px rgb(0 0 0 / 0.45), 0 0 0 1px rgb(255 255 255 / 0.08);
  }
</style>
