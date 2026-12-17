# NormaCore Cockpit

Guidelines for AI coding agents working in `station-cockpit`. The rules below
are grouped by the part of the console they are about: read the group for what
you change. What the console does for a person is in the [README](README.md).
What each method of the agent link takes and answers is said once, in
`shared/agent-methods.ts`, and the guide the console serves is made from it.

## Commands

```bash
npm ci
npm run install:electron    # once: the repository's .npmrc does not run install scripts
npm run build:mesh          # optional native Mesh addon for this host
npm run dev                 # renderer with hot reload, opened in Electron
npm run type-check          # svelte-check (renderer) and tsc (Electron, tooling)
npm run lint
npm test                    # logic that runs without a window, in src/ and e2e/
npm run test:e2e            # builds, builds the mock station, drives the app in Electron
npm run make:ghosts         # after a robot's meshes change: the low-poly ghosts, into src/robot/ghosts/
npm run package:dir         # unsigned app bundle under release/, for a size check
npm run board               # design boards: the sample station and the renderer; prints what to open
npm run board -- --open     # the same, opened in Electron
npm run board:capture       # the boards captured, to design/out/directions and design/out/robots
npm run profile             # ten seconds of following a station, sampled on the main thread
npm run profile -- 10 main  # the same with the HUD on the main thread, where the profiler sees the drawing
npm start                   # on the sites it showed last, or its form; `npm start -- --station host:8889` on a station
node scripts/agent.mjs agent.describe   # the agent link from a terminal: every method, with what it takes
node scripts/agent.mjs mcp-config       # the MCP entry and the guide URL, both with the token
```

After `npm run build:e2e`, `node test-support/mock-server.mjs` runs the sample
station over a real socket and prints its address. `MOCK_PROFILE=rich` gives it
forty minutes of history and an arm moving, and only then are the rest read:
`MOCK_ARM_SOURCE=bus` reports the arm through its servo bus as a real station
does (`MOCK_DEVICES_DIR` serves the robot's files); `MOCK_THERMAL=1` adds a
thermal camera; `MOCK_LAMP=1` adds a Wi-Fi lamp that answers light commands;
`MOCK_USB_CAMERA=1` adds a USB camera that takes format commands;
`MOCK_DOGZILLA=1` adds a DOGZILLA Lite that answers built-in actions (with
scripted servo motion) and neutral stop commands;
`MOCK_ARM=lamp` makes the arm the Lamp, read off its bus alone (so with
`MOCK_ARM_SOURCE=bus`) and standing straight up at home; `MOCK_ARM_OBEYS=1`
has the arm rest free and do what its servos are told through the commands
queue, which is what a move is tried on;
`MOCK_STATION_ID` makes a second station differ from the first;
`BOARD_ARM=elrobot npm run board` reports the ElRobot instead of the SO-101,
and `BOARD_DOGZILLA=1 npm run board` includes the DOGZILLA Lite.

`node scripts/look-station.mjs <station URL> <out dir>` opens the built app
against a real station, read-only, and saves a picture and a report per
direction (`--theme carbon,cockpit`, `--at 13,20,25`, `--layout '<tree>'`,
`--burst 25` to see robots arrive).

The agent link is on unless the app starts with `COCKPIT_AGENT=0`;
`COCKPIT_AGENT_PORT=<n>` moves it off 47632. `scripts/agent.mjs` takes
`--site <id>`, `--in <s>` or `--at <ms>`, `--events`, `--userData <dir>`, and
`screenshot <file>` with `--panel`, `--scale` and `--format`.

Settings in the renderer's local storage force a fallback, to look at it:
`normacore-cockpit.hud = main` draws on the main thread instead of in the
worker, and `normacore-cockpit.backend = webgl` draws with WebGL, as a machine
without WebGPU does. `normacore-cockpit.gc = "10000 1000"` is for tests:
PixiJS's collector frees what was not drawn for 10 s, looking every second. Keep
that time above the slowest frame the machine draws: PixiJS marks what a frame
uses with the frame's start, so a slower frame has what it just drew freed under
it.

## What this is

A desktop console for remote stations. It observes, and commands only what a
person allows per site: a small, guarded servo move, a Wi-Fi lamp's light and
a USB camera's capture format. It is built from parts that must stay apart.

- **`station-client`** owns the protocol. This package imports it from source as
  `@normacore/station-client`, and its test doubles as
  `@normacore/station-client/testing`. Nothing in `src/` encodes or decodes a
  protocol message by hand.
- **The HUD** (`src/hud`) is described as plain data by `scene.ts` and drawn by
  PixiJS somewhere else: normally in a Web Worker, on the main thread if the
  worker cannot start. `scene.ts` must stay free of PixiJS so the layout can be
  tested in Node and posted to a worker.
- **Robots** (`src/robot`, `src/hud/robot.ts`) are drawn in 3D from their own
  description: the URDF and meshes the station serves with its web interface,
  posed by the servos the station reports. The joint maths is `robot/pose.ts`,
  apart from the renderer so it can be tested. Until the meshes arrive a robot
  stands in as a low-poly ghost, made from this repository's meshes.
- **The bench** (`src/bench`) is what a station has on it and what each thing is
  taken to be. The bench reads each servo bus mechanically, keeps room for what
  a person or an agent says instead, and remembers where every fact came from.
  It is plain data and pure functions: no Svelte, no window, no PixiJS.
- **The DOM** (`src/components`) carries text, controls, the signal list, the
  Motion panel and the coding-agent card. It is the only part Svelte renders.
- **The console's rules** (`src/console/model.svelte.ts`) turn its sites, each a
  `StationSession` with a `Timeline` of its own (`src/console/site.svelte.ts`),
  into the input of one scene: one tree over all of them. They are apart from
  the component that draws them, so several consoles can share one, as the
  design board does.
- **A site is a station with a bench and a recording.** The console assumes
  nothing about how two sites stand to each other. The one cross-site thing is
  the `recordings` band, pure maths over the sites' timelines and their
  stations' clock offsets (`src/timeline/merge.ts`).
- **The screen is a tree** (`src/layout`): rows and columns of components, as
  plain data, that a person or an agent writes to arrange what is shown. The
  library of kinds says what each component shows and needs; the default tree is
  made from what is connected; the view cameras, their orbits and the cinematic
  shots are data of the same kind.
- **The agent link** (`electron/agent.ts`, `electron/mcp.ts`) carries an agent's
  calls from HTTP to the page and the answers back, and decides nothing. The
  page answers them in `src/agent`, through the same model a person's actions go
  through.

## Layout

```
electron/
  main.ts            the window, the menu, the screen capture, the tray; keeps drawing unseen while the link is on,
                     and hides the window on close
  agent.ts           the agent link: /rpc, /events, /mcp and the guide, on 127.0.0.1 behind a token
  mcp.ts             the MCP server the link carries, written by hand
  agent-guide.ts     the Markdown guide, made from the methods: GET /mcp.md without the key, GET /agent/<token> with it
  callers.ts         who calls the link, by name, and what each is calling
  tray.ts            the tray: shows what the page painted, pulses, and turns a choice into an action
  tray-menu.ts       the tray's menu as Electron builds it, pure
  tray-host.ts       whether the desktop's panel shows tray icons, on Linux
  stations.ts        the stations asked for with --station and COCKPIT_STATION
  window-state.ts    where the window was and how big, kept between runs
  preload.ts         the bridge to the page; requires nothing but Electron at run time
shared/
  bridge.ts          what the preload exposes
  build.ts           what a console was built from (the stamp), and how it is said
  callers.ts         an agent that called, as the page is told of it
  tray.ts            the tray's picture and menu, and the actions it hands back
  agent-methods.ts   every method an agent may call and what it takes, read by the page and the main process
  console-stamp.ts   when an answer is, and which change the screen has drawn
  materials.ts       what a material says, and what each style shows of it
  window-frame.ts    where the window's buttons stand in the page (macOS), and the room they take
scripts/             agent.mjs (the link from a terminal), build-stamp.mjs (the commit a build is made from), dev,
                     the boards and their capture, look-station, make-ghosts, profile-hud, tray-mark.py (the
                     tray's pictures, cut from the app's icon)
public/tray/         the app's mark for the tray, in a band and square, at 1x and 2x; made by tray-mark.py
src/
  agent/             the link's half in the page: methods.ts answers calls from a World and link.ts binds it to
                     the console; names.ts (the bench's words), reads.ts (narrowing), problems.ts, bench.ts,
                     layout.ts, views.ts, servos.ts, plan.ts, lamps.ts, cameras.ts, kinematics.ts, dogzilla.ts,
                     signals.ts, held.ts (changes asked ahead), picture.ts (a panel's picture)
  console/           ConsoleModel and its sites; the log of changes (changes.ts, changed.ts); the arrangement
                     kept after each (arrangement.ts); the panels as a call names them (panels.ts); a lane
                     resampled for the GPU (trace.ts); how often to draw while nobody looks (pace.ts)
  tray/              what the tray says (view.ts, pure, from facts.ts), painted (paint.ts), kept up to date (run.ts)
  layout/            the tree (tree.ts), the library of kinds (kinds.ts), the default tree, the edits under the
                     verbs, kinds made on the way (custom.ts, parts.ts), view cameras, orbits and shots, and the
                     screen moving between arrangements (motion.ts)
  session/           StationSession: connecting (probe.ts), the catalogue of signals, live buffers, readings
  bench/             what is on a station, read (facts.ts, models.ts, defaults.ts) and said (document.ts,
                     place.ts, materials.ts); the bench as frames come (bench.ts); degrees, link frames, the
                     planner (reach.ts), a camera's field, the guarded servo motion (motion.ts), a Wi-Fi
                     lamp's light (lamp.ts), a USB camera's capture format (capture.ts), and DOGZILLA
                     actions/stop (dogzilla.ts)
  timeline/          the time axis, windows, history reads, the Timeline store; recordings on one clock (merge.ts)
  robot/             URDF and STL readers, which robot a frame is from (identify.ts), posing, following the
                     readings, loading from a station, the ghosts (ghosts/ is generated)
  hud/               the scene as data (scene.ts) and PixiJS drawing it: renderer.ts, worker.ts, client.ts (the
                     main-thread half), the bench in 3D (bench.ts, robot.ts), traces, cameras, settle, themes
  components/        the DOM
  boards/            design boards, served by boards.html and never built into the app
e2e/                 the Electron spec, the MCP tests, and the sample station
design/out/          captured boards; generated and not kept
```

## Rules

### The process and the page

- **The preload cannot import anything at run time.** A sandboxed preload can
  only require Electron's own modules. It imports the bridge type with
  `import type` and repeats the version literal: keep it in step with
  `shared/bridge.ts`. It exposes `cockpit.agent` and `cockpit.tray` only where
  the main process put `--cockpit-agent` in the page's arguments, and
  `onAgentLink` always, replaying the link's last state.
- **Bridge 8 pairs with a permanent Mesh invite.** The address form passes
  the private URI only to `mesh.pair`. Keep the public Mesh ID it returns
  in recents, site URLs and stream messages. Never log or save the invite.
- **Bridge 7 adds optional Mesh.** The preload hands the main process a
  MessagePort per NormFS stream. The renderer and HUD worker use the same
  socket factory. Keep keys, native loading and tunnel ownership in
  `electron/mesh.ts`. A Mesh address bypasses WebSocket probing and HTTP
  asset requests.
- **Bridge 6 introduced the tray.** The main process tells the page whether
  the window can be seen (`cockpit:seen`, shown and not minimised) and who calls
  the link (`cockpit:callers`), each replayed to a late subscriber; the page
  sends the tray's picture (`cockpit:tray`) and is handed what the menu chose
  that only it can do (`cockpit:tray-action`: Motion off, a drawer, a site).
  Copying the URL, showing the window and quitting are the main process's own.
- **The page paints the tray; the main process shows it.** The main process
  cannot draw text, and the page has the console's state: `src/tray/view.ts`
  works out what the tray says, `paint.ts` paints it on an `OffscreenCanvas`
  (the bar at 1x and 2x, its pulse frame, the menu's chips and dots), and
  `run.ts` publishes a picture only when what it says changed. Until the page
  has painted, or after it went, `electron/tray.ts` shows the square icon and a
  plain menu (`fallbackRows`). Every touch of the tray goes through
  `CockpitTray.change`, which lets a destroyed tray be: a quit asked over Node's
  inspector (Playwright's, the e2e's) interrupts whatever JavaScript is running,
  and destroyed the tray between two lines of a paint, ending in a dialog.
- **Closing the window hides it while the link is on** (`hidesOnClose`): the
  page is what answers the link, so a closed window answered nothing. Only
  quitting (`before-quit` sets `quitting`) closes it. On Linux only while a
  panel is known to show tray icons: Electron's tray there is a
  StatusNotifierItem, drawn only where a panel hosts such items, and
  `electron/tray-host.ts` asks the session bus every few seconds whether one
  does (KDE's always, GNOME's with the AppIndicator extension). With none,
  closing quits; a window hidden when the host goes is shown again. Not with
  `COCKPIT_AGENT=0`, which has no tray. Hiding changes nothing about
  Motion. The tray allows no motion: it turns it off (`withdrawMotion`, as the
  Motion panel does) and opens the panel where a person allows it.
- **The content security policy has no `unsafe-eval`; do not loosen it.**
  `renderer.ts` imports `pixi.js/unsafe-eval`, and `hud/ubo.ts` completes
  PixiJS's two stand-ins for `eval` (uniform buffers, which WebGPU draws
  through, and WebGL's plain uniforms) for what the 3D package needs. `ubo.ts`
  must be evaluated before anything adds uniform parsers, so `renderer.ts`
  imports it before `robot.ts` and `atlas.ts`, and it checks that it was. A
  copier reads the group it is called with, never the value it was made from:
  PixiJS calls one sync function for every group of a layout (`ubo.test.ts`). Do
  not use `@pixi/3d`'s particle systems: they generate code with `new Function`.
- **The main process has no dependencies.** It cannot import `src/`, whose
  modules import with `.ts` extensions; what both sides need is in `shared/`.
  That is why the MCP server is written by hand.
- **On macOS the window has no title bar; the page is its top edge.** The window
  is made with `titleBarStyle: 'hidden'`, its buttons standing in the console's
  bar (`shared/window-frame.ts`). `frameWindow` (`lib/window-frame.ts`) sets
  `data-frame="page"` and `--window-buttons`, the room the bar leaves them, 0 in
  full screen, which the main process tells the page (`onFullScreen`). The bar
  moves the window (`-webkit-app-region: drag`): anything in it that takes a
  click is `no-drag`, or a click on it moves the window instead. A screen
  without the bar has a strip along the top for it (`body::before` in
  `app.css`). Elsewhere the system draws the frame and none of this is set.
- **A console says which commit it is.** `scripts/build-stamp.mjs` writes the
  package's version, the commit, whether the checkout held changes not
  committed, and when, to `dist-electron/build.json`: `build:electron` runs it,
  and `vite.config.mts` runs it again and takes it in as `__COCKPIT_BUILD__`, so
  the page and the process say one commit. The main process reads it as it
  starts (`BUILD`) for the first line it prints, the About panel, the tray's
  menu (`withVersion`, before **Show console**, in the painted menu and the
  plain one) and the MCP server's version, which the guide repeats. It is said
  one way, from `shared/build.ts`: `0.1.0-beta.12+a8cc5ae`, with `.dirty` where
  the checkout held changes. Do not read the version from anywhere else.
- **Robots' files pass CORS by exception.** A station's web interface sends no
  CORS headers, so `electron/main.ts` lets responses under `/devices/` through
  to the renderer, and nothing else.

### Svelte

- **A `$derived` gated by a plain variable never re-evaluates when the variable
  flips**, because it read nothing reactive before stopping: anything a derived
  depends on must be `$state`. The other way round, an `$effect` that changes
  reactive state it reads runs again for every change: wrap what it starts in
  `untrack`.
- **Reactive state is for the DOM only.** The HUD loop reads the catalogue and
  the live buffers directly, thirty times a second at most; only counters the
  DOM shows go through `$state`. The time window is a plain field of the
  timeline, with a `clockTick` counter at ten a second for the DOM.

### Drawing

- **A scene is a copy.** It reaches the renderer through `postMessage`, so
  nothing in it is the same object twice: anything that skips work when
  "unchanged" compares by value (`sameRobotStyle`, `sameLook`). Compared by
  identity, the lights, passes and floor were built again every scene, and no
  single frame was slow enough to show it.
- **Scene keys are identities.** The renderer keeps one object per key and
  destroys those whose key went: keys are stable across frames where the object
  should persist, and unique across all the lists.
- **Coordinates are CSS pixels**, and the renderer applies the device pixel
  ratio. The canvas is kept to the window's size at its scale: `Console.svelte`
  measures through a `ResizeObserver`, measures again once the HUD exists, and
  every scene compares the canvas's buffer with the window (`fit`). The renderer
  takes its size when it is created, not only on a resize.
- **The look is one object.** A `HudTheme` holds colours, fonts, shape and the
  robot's style. The scene carries them in every item, so the renderer decides
  nothing about appearance, and the DOM gets the same values as CSS variables
  (`themeCss`). `app.css` holds only the connect screen's defaults, the `carbon`
  direction's.
- **Fonts come from one list**, `hud/fonts.ts`: it registers them for the
  canvas, and `main.ts` injects the same faces into the DOM. Add a face there
  and nowhere else. They are latin subsets under the SIL Open Font License, with
  their licences in `src/assets/fonts/OFL`.
- **A frame that fails says so.** The device reports what it rejects only to an
  `uncapturederror` listener; a lost device and a throwing frame are silent too,
  and a throwing frame stops the ticker. the renderer catches all three and
  `hud/trouble.ts` keeps them, the page counts them in `data-hud-errors` beside
  `data-backend`, and `console.wait` answers `done: false` with `failing` while
  one is recent.
- **The screen waits for a slow frame, and does not fail on it.** Where software
  draws (SwiftShader on CI), the HUD takes seconds to start and a frame several.
  `settleOnceDrawing` waits for a screen not yet drawing, each frame request
  gets the caller's remaining time, and a renderer silent at the deadline is
  `HUD_BUSY` in `still`, not a failure (`hud/client.test.ts`).
- **A worker that runs is waited for.** The worker says `started` once its
  script has run, and `ready` once its fonts and graphics device are; it has
  10 s for the first and five minutes for the second (`START_TIMEOUT_MS`,
  `READY_TIMEOUT_MS`). At one launch the device took over two minutes to
  answer, on the main thread as in the worker, for a reason not found: falling
  back sooner only moved the wait, and left the page drawing for the rest of the
  run. The screen says it is still starting after 10 s (`HUD_SLOW_MS`), and a
  fallback says why: `Hud.why`, in the notice and the log.
- **Every trace is one draw.** Each lane is resampled into a fixed grid
  (`TRACE_SAMPLES`, `console/trace.ts`), posted as one typed array, and
  `hud/traces.ts` draws one quad whose shader measures each pixel's distance to
  the line; the glow is the same distance. No polyline is built on the CPU.
  - The samples are 16-bit floats in an `r16float` `BufferImageSource`
    (`hud/half.ts`): WebGPU will not filter a 32-bit float texture here. A plain
    `TextureSource` is never uploaded, silently.
  - A gap is `GAP`, a value below every sample, never a NaN. A sample is held
    for four points or three of its source's intervals, whichever is longer, or
    a long window draws as dashes.
  - The GLSL is 3.00 because the fragment says `#version 300 es`; without it
    PixiJS compiles 1.00, even on WebGL2.
  - A line not where the samples are is the drawing; a line where the samples
    are wrong is the resampler. Dump the grid (`ConsoleModel.compose`) before
    doubting the shader.
- **Text is bitmap glyphs** (`BitmapText`), rasterised once at the screen's
  density; only a glowing label is a canvas `Text`. A tile's name is cut at its
  edge, short of what stands in the opposite corner (`named` in `hud/scene.ts`,
  `clipText`).
- **The background grid is the field's** (`Scene.grid`, in the back layer), and
  stops at the panels' edges (`SceneGrid.covered` lists them, the DOM's too):
  the panels are glass, and a grid under them shows through.
- **PixiJS arcs join the path's current point**, which on a fresh path is the
  local origin. `drawRing` starts with a `moveTo` onto the ring, and so must an
  arc added elsewhere.
- **In `@pixi/3d` 0.1.0** the topology to draw is the material's (`topology` on
  the material, not only the geometry), and a mesh drawn as `line-list` blanks
  the whole 3D view without an error, which is why the hologram style glows
  instead.
- **A `toon` outline is set per unit of the mesh.** The `OutlinePass` expands
  back faces by a width in the mesh's own units, and an SO-101's meshes are
  metres while the ElRobot's and the lamp's are millimetres under a visual
  `scale` of 0.001: each toon material says its own outline
  (`RobotModel.material`). `smoothNormals` (`robot/smooth.ts`) rounds an STL's
  normals across edges gentler than 35°, so an outline does not split into
  slivers.
- **A part's lit side is the colour it is said to be, in every style**, worked
  out for the eye (`hud/colour.ts`: OKLab lightness, mixing in linear light).
  There is no film curve (`AS_LIT`): ACES pales a strong colour and turns its
  hue. The light adds up to one (`lightingOf`, checked for every direction), the
  sky part of the fill, and the bench gives half its fill to the sun for shadows
  (`LIT`). The floor is matte and kept apart from black parts as well as white
  ones. Toon has two bands, the lit one the colour itself, and no ink on a
  see-through part; the hologram gives off `glow` of a part's colour from every
  face, raising a colour too dark to glow. Judge a change by pictures of a real
  bench in all three directions, plain and with colours said (orange, white,
  black, blue): the tests say the rules hold, not that the result looks right.
- **The floor and the fog are one object each.** The floor is one mesh, laid
  once and scaled to the farthest point of the orbit (`farthest`), never per
  frame, with a mipmapped grid (`maxAnisotropy: 4`). The fog (`BenchView.haze`)
  is moved, not made again: `View3D` reads its `near` and `far` every draw. It
  is by depth, as the background is, so the two meet without a seam.
- **A bench view off the screen is parked.** Views are made once per key; one
  the tree no longer places is hidden, and on that edge `View3D.unload()` is
  called (`BenchView.park`, `hud/parking.ts`), to be built again by the next
  frame that draws it. Hidden but loaded, its camera's uniform buffer was freed
  under draws still recorded on WebGPU, and the device dropped every frame once
  it was shown again.

### The console while nobody looks

- **The console draws on where nobody can see its window, while there is a
  link.** Chromium gives a hidden, minimised or (on macOS) covered window no
  frames and slows its timers, so a change made through the link was never
  drawn. `electron/main.ts` makes the window with `backgroundThrottling: false`
  while the link is on or starting (`drawsUnseen`), and gives it back if the
  link fails; with `COCKPIT_AGENT=0` the page rests. That one preference covers
  all three states, frames and timers; the Chromium switches often named beside
  it each miss one.
- **Unseen, it draws a few times a second until an agent calls**
  (`src/console/pace.ts`). Drawing unseen at full rate cost what drawing seen
  does. The page loop builds a scene every `UNSEEN_MS` and tells the HUD to draw
  no more often (`Hud.pace`, the worker's ticker `maxFPS`) where the window
  cannot be seen, no call is running and none was answered in the last
  `WAKE_MS`. A call wakes it at once (`attachAgentLink`), before it is answered,
  so `console.wait` and a picture behave as in front of a person; agents at work
  call every few seconds, and stay inside the wake. The page cannot tell for
  itself: with throttling off, the Page Visibility API says visible always, so
  the main process says (`cockpit:seen`). A covered window is still seen:
  Electron reports no occlusion.
- **Playwright hides this**: it emulates focus on every page it drives, and such
  a page keeps drawing while hidden. The e2e for the rule starts Electron itself
  (`launchUnwatched`) and reaches only its main process. On macOS a window of
  the app's own hides the console only where it holds a page (a `BaseWindow`
  with a `WebContentsView`); another application's window over it is checked by
  hand.
- **A picture of a live window is never clipped, and never scaled to CSS
  pixels.** Playwright's `clip` and `scale: 'css'` draw each picture under a
  temporary device emulation that flashes on the real window, and nothing in the
  page sees it. Take the whole window at the display's scale, as
  `scripts/look-station.mjs` does, and crop afterwards.
- **A console outside the window only draws once it is in it**: a capture
  scrolls to it and waits.

### The tree and the screen

- **Every rectangle comes from the tree.** `scene.layout()` resolves the tree
  (`layout/tree.ts`), and nothing places a component anywhere else; the DOM
  takes the same `regions`. A component named twice gets its first rectangle,
  and a kind not in the library none. A kind's least room comes from the library
  and beats a smaller `min`. A component's `options` are for its kind alone.
  `?layout=` opens with a tree (`parseTree`, `model.setLayout`); the rest of the
  app reads `model.layout`, and makes the default tree where it is null.
- **The screen goes from one arrangement to another; it never jumps.**
  `layout/motion.ts` (`Assembly`) keeps every component between the rectangle it
  had and the one it goes to: a new one grows from its middle, one that went is
  left out and the rest take its room. `ConsoleModel.compose` turns the assembly
  when the settled rectangles change, and jumps when the window's size does. The
  scene decides how much fits from where a component is going, so nothing is
  dropped and taken back on the way. While it moves, scenes come at the
  display's rate (`model.assembling`).
- **The assembly keeps copies of the components: tell it when one says something
  else.** With the rectangles the same and only `options` changed, `compose`
  `restate`s it, or the scene reads the old copy. `Console.svelte` likewise
  replaces `regions` when a component in them changes, not only when a rectangle
  moves.
- **The edits** (`layout/edits.ts`: resize, options, replace, remove, place,
  move, swap) are the engine under the verbs of the tree, each verb coming to
  one (`editOf`, `applyEdit`). A component goes beside another into the split
  that already divides that way, or round it in a new split that takes the
  leaf's share; without `beside`, beside the whole screen. A moved leaf keeps
  its options and weight, not its least size. A key of null is the component
  that has none, so a site's unkeyed bench view is told from its keyed ones.
- **The default tree gives a picture room to be as wide as its height allows**
  (`layout/default.ts`): the pictures beside the bench get a column to
  themselves, the traces lie under the bench across its width, and several sites
  get a column each. The tree is in weights and knows no window: judge a change
  by one site and by two, at 1100, 1361 and 1920 wide.
- **No tab in the bar is cut.** Where the bar is short, the current station's
  numbers give way one at a time from the end, then its state word; only then do
  the tabs scroll, and the button that attaches a station stays outside them.
- **What a kind takes as options is said with the kind** (`Kind.options`, a
  `Setting` each, with its default and its values where they are a fixed set).
  `library.list` in full tells it (`kindSaid`), and `problemsPlacing` refuses a
  value outside `oneOf`, or a setting the kind does not take, in words. The
  thermal kind takes `palette`, one of the client's `THERMAL_PALETTES`. The page
  reads options off the tree it draws (`optionsOf`).
- **A kind made on the way is data, and its parts are a tree.**
  `component.define` (`layout/custom.ts`) reads a name, a sentence,
  `"of": "robot"` to place it once per robot, a title, a least size and `parts`:
  rows and columns whose leaves are `readout`, `bars` or `table`
  (`layout/parts.ts`). It joins the library (`addKind`) and is placed and
  refused like any kind, and `hud/components.ts` draws it as rects and texts.
  Nothing in a definition is code, and it is not kept from one run to the next.
- **The signal list is a table with fixed columns** (`grid-template-columns` in
  `SignalPanel.svelte`, sized in `ch` of the row's mono font): a column that
  sizes itself to its content moves from row to row. The e2e checks that every
  numeric column has one pair of edges.
- **No name is written over another, and none leaves its panel.** `namesOnBench`
  (`hud/labels.ts`) lifts a name off another, moves one in from an edge, and
  leaves out one whose robot is not over the panel; a camera's name is placed
  with the robots'. A name behind a nearer robot fades (`hud/behind.ts`), but
  never behind the robot that carries its camera. Tick labels stay inside their
  track, clear of the rows' names and of each other.

### Sites, stations and the timeline

- **A site is a station with its own bench and its own timeline.** Its id is
  made from its address's host (`siteIdOf`; a second host alike becomes `-2`,
  `siteIdAmong`). A key is unique within a site only, so the page hands the
  scene, the agent and the tree keys qualified as `site:key` and unqualifies
  them where the station or the tree names them (`qualified`, `unqualified`, the
  scene's `onSite`). A component says its site with `site`, the first site's
  where left out; `signals` and `timeline` are one each a site, and a `bench`
  may stand several times, the unkeyed one its default view. `sites.remove` must
  name its site. With no site the link is still answered (from `App.svelte`), so
  an agent can attach the first.
- **A site taken out is taken out of the HUD.** `site.forget` destroys its bench
  views, names and camera rings, forgets its robots and stops its streams.
  `Console.svelte` sends it for each site gone (`SitesTold`), so a site added
  again is asked for afresh.
- **A station address is tried, not merely parsed.** `stationCandidates`
  (`session/probe.ts`) makes the addresses worth opening: with no port, `8889`
  plain and secure, then `443`, `80` and `8443`; with a port, that port both
  ways. `probeStation` opens them all at once and takes the first that answers
  the NormFS handshake, keeping a station of another protocol version as a
  fallback so the client can say why it will not speak. Each attempt is logged
  in the renderer's console (`[station] trying …`).
- **The time axis is piecewise linear** between index samples. `Timeline.extent`
  stretches it to the newest frame: use `extent`, not `overview.axis`, wherever
  "now" must be inside the axis.
- **A long recording is sampled a point at a time, and its overview read one at
  a time.** A station's ranged read costs it the span it walks, and it keeps
  walking after a client stops waiting. `History.sampleIndex` (station-client)
  reads a wide range as points; `Timeline` (`timeline/store.svelte.ts`) reads
  one overview at a time, the next a minute after the last, backing off after a
  failure up to ten minutes. A station that has recorded nothing
  (`entry-not-found`) is no failure.
- **The timeline is drawn from the first frame.** Until the overview arrives,
  `timelineInput` gives the panel an empty strip, its window and
  `SAMPLING HISTORY…`.
- **While following, the window moves with every frame.** Anything keyed on it
  must quantise it, or it is postponed for ever. The window's history is read
  again every five seconds, and every scene each lane is resampled from that
  read and the live buffers (`sampleTrace`).
- **The recordings band puts several recordings on one clock, and the clock is
  measured, never assumed.** `mergeRecordings` (`timeline/merge.ts`) is pure:
  each site's timeline and its `clockOffsetMs` (from `TimeSync`: the quickest of
  the last sixteen pings) go in, rows on the console's clock come out, and a row
  whose clock is not read yet says so. `ConsoleModel.seek` puts one moment of
  the console's clock on each site's own, and `followLive` returns them; the
  page's gestures and `sites.seek` / `sites.live` are the same calls. A seek
  says its moment as `toMs` or `ago`, never `atMs`, which says when a change is
  made. The pointer is read against the same rectangle the axis is drawn over
  (`recordingsTrack`, `recordingsMoment`).
- **A difference of two stamps is signed.** In `TimeSync`, stamps are made
  signed (`toSigned()`) before one is taken from another: `Long` subtracts
  unsigned, and a station whose clock stood behind the console's came out 2^64
  nanoseconds off.

### Signals and lanes

- **Signals are discovered, not declared.** `extractSignals` lists the numeric
  leaves of any payload. Fields ending in `StampNs` or `AppStartId` are time,
  not signals.
- **A signal is in the unit its name says, and no other.** The protocol says no
  units, so a name that ends in one, or begins with one before more words, gives
  it (`unitInName` in `session/readings.ts`: `scalingCurFreqKhz` is kHz); a name
  that says none is given none. Where a value is written with its unit, the
  number's prefix and the unit's are one (`inUnit` in `lib/format.ts`: 1.50M of
  kHz is 1.50 GHz).
- **A servo's reading is a signal, named by what it is.** A station lists its
  buses in a changing order and a bus's motors in none, so a leaf's path is no
  name: `session/readings.ts` names them
  `buses[<adapter>|<port>].motors[<id>].<field>` (`SERVO_FIELDS`), and
  everything that reads a signal goes through it (`readingsOf`, `pickReading`).
  Such a signal is not picked for a lane by itself (`lanesByThemselves`), and is
  shown by the bench's names ("Lamp shoulder · current"), said one way
  everywhere (`StationSession.labelOf`).
- **Lanes that read the same queue share their reads.** `loadWindow` samples the
  index once and reads each queue once, and gives the frames it sampled
  (`WindowData.frames`), so a change seen between two samples can be read again
  closer.
- **A lane is scaled to what it shows**, the live range and the history in the
  window together, and its trace is clipped to the lane in the shader.
- **Lanes take columns where the panel is wide** (`laneColumnsIn` in
  `hud/scene.ts`: each at least 200 wide and 64 high, read down a column first),
  and while the panel travels they keep the columns they will have at rest. A
  lane's name is shortened to its width (`charactersIn`).
- **A site's lanes are the console's choice or as said, and that is a state**
  (`StationSession.lanesAutomatic`): the console's from the start, said once
  anyone pins or unpins one, and the console's again through `lanesToConsole`
  (`signals.unpin` with no signal named). A lane pinned while they were the
  console's leaves the others beside it, and the receipt says so. A site has at
  most `MAX_LANES`.
- **The raw serial traffic is left unread** (`st3215/rx`, in the client's
  `BULK_QUEUE_TYPES`): no signal is read from it, and reading it every frame
  cost bandwidth for nothing.

### Robots and the bench

- **Robots come from the station's files, not from this package.** A station
  serves `devices/<robot>/<robot>.urdf` and its meshes with its web viewer; in
  development the sample station serves the viewer's `public/` the same way.
  `robot/identify.ts` keeps the arms' descriptions from the viewer's device
  configurations (`devices.mjs`, typed by hand in `devices.d.mts`: keep the two
  in step); the lamp's is in `bench/models.ts`.
- **Robots come from the station's buses, or from a dedicated robot driver.** A
  station groups ST3215 servos by serial port (`st3215/inference`: `buses[]`,
  each with `motors[]`), keyed `bus:<adapter>|<port>`. A DOGZILLA comes from
  `yahboom-dogzilla-lite/inference`, keyed `dogzilla:<port>`, with `bus: null`
  and `dogzilla: DogzillaFacts` on `ResolvedRobot`; its model comes from the
  driver and is never guessed by servo count. A joint on a bus is bound to a
  motor by its id and a bus known by its adapter and port, never by a place in
  a list. A motor's `state` is its register table from address 0
  (`bench/servo.ts`). The mechanical reading is the web viewer's: six servos is
  an SO-101, eight an ElRobot, five the lamp; under 9 V a leader, over it a
  follower. It says how sure it is: it is a starting point, not an
  identification. A queue of joints (`inference/normvla`) is the sample
  station's shape only, kept working for `e2e/` and the boards, whose bus gives
  ranges and no registers. Once a station has read a servo off a bus, a queue
  of joints is what a model infers, not an arm, and the scene leaves it out
  (`StationSession.armsOnBuses`).
- **The console assumes nothing about a bench beyond that reading.** Which arms,
  how many, where each stands, what it is called and which camera is on which
  arm are an agent's to say, through the verbs of the bench, and the defaults
  say they are defaults (`origins` on every fact). Do not build a "typical
  setup" into the console, or model it on any one real bench. What is said is
  kept by a hash of the bench's adapters and cameras, and every change keeps the
  arrangement, so a wrong placement is one `console.restore` away from undone.
- **The bench is resolved when its structure changes, and refreshed for every
  reading.** `Bench.noteFrame` resolves on a change of structure only, and
  `Bench.refresh` swaps each robot's bus and each camera for the latest frame's;
  otherwise a robot posed from its bus stands in the first frame's pose for
  good. `MOCK_ARM_SOURCE=bus` shows this path end to end.
- **A thing is where it was said to be, said the same way whatever it is.** A
  robot and a camera each have a `place` (`bench/place.ts`): what it is on
  (`"bench"` or a robot's key), a link of it or none, `at`, `up` and `front`.
  Every frame is an origin with y up and z front: the middle of the bench's
  floor (x right, z towards the operator), a robot's own frame, or a link's.
  What a place leaves out is the default, a place is said whole, and null takes
  it back. `readPlace` refuses the old form (`{ x, z, yaw }`, `mountedOn`) with
  the place written as it is now, and `parseBench` reads a version-1 bench as
  version 2. A link the robot has not, a robot on itself and a ring of robots
  are refused.
- **A robot's own frame is measured, not taken from a viewer.** Each
  `RobotDevice.stand` says where the underside of its base is, which way its
  first axis runs and which way the arm reaches; `RobotModel.root` undoes it, so
  every robot's own frame is y up and z front (`robot/stand.test.ts` measures
  each from the URDF and meshes).
- **The bench view hangs each thing in the frame of what it is on**
  (`BenchView.frameOf`: the stage, a robot's `rise`, or `model.link(name)`). A
  thing whose frame is not there yet waits out of sight, a ring is never hung,
  and nothing is snapped to the floor. Every robot stands on a thin plate in its
  servos' colour, so one on a wall or another robot is seen to be fixed there.
- **A thing is made of what it was said to be made of; how it is drawn is the
  direction's.** `bench/materials.ts` keeps a material per part (a robot's
  `body`, `servos` and `plate`, a camera's `body`) and per link's `body` and
  `servos`: a colour, or `baseColor`, `metallic`, `roughness`, `emissive` and
  `opacity`. A link's part falls back to the robot's, the plate to the servos',
  the rest to the theme (`partMaterial`). `shared/materials.ts` is one table for
  the parser, the method's text and the guide, and says what each style shows,
  so an agent is told what it said that the style last drawn
  (`ConsoleModel.drawnStyle`) does not show.
- **Where a robot stands is the scene's to say, every time.** The renderer keeps
  every robot's description and meshes; every bench view of its site has it, and
  a tile's view is made the first time a scene places it there
  (`hud/standing.ts`). `Console.svelte` forgets a robot once its site no longer
  has it, and asks for it again when it comes back.
- **Every console loads a robot for its own renderer** (`model.loadRobot`),
  while what the robot is and how far reading it got is shared
  (`model.robotEntry`). Loaded once for a shared model, the board's second
  console had empty tiles.
- **A robot is shown whole, and stands in as a ghost until then.** Its parts are
  held back until every mesh is in (`RobotModel.whole`) or the main thread says
  nothing more will come (`robot.settled`). Meanwhile it stands as a low-poly
  ghost made from this repository's meshes (`scripts/make-ghosts.mjs`, into
  `src/robot/ghosts/`), hung on the same link nodes so it is posed as the robot
  is; a link with no ghost is a bone. The real parts are made out of sight and
  the ghost fades as they show (`fadeGhosts`, `REVEAL_MS`); a robot with no
  ghost rises into place (`hud/reveal.ts`). A ghost is never a description, a
  measurement or an identity. A tile has no ghost.
  - A site's descriptions are asked for at once, and its robots start when all
    are in, or after 1.5 s, so the ghosts appear together; `RobotEntry.pending`
    holds the draw loop meanwhile.
  - A description that failed is tried again after five seconds; a mesh that
    failed is not, and the robot is shown with the parts that came.
  - A ghost is not stood or framed again as its meshes arrive
    (`BenchView.settled`), and the camera takes in ghosts as well as shown
    robots.
- **A robot glides to a new place** in its frame while it is in sight, over 0.6
  to 1.6 s (`hud/glide.ts`: eased, along the straight line and about one axis),
  ending exactly on the place said; `unsettled()` says so meanwhile. A robot put
  on something else, or not shown yet, is put there at once.
- **A robot's joints follow its readings smoothly.** While its site is live
  (`RobotInput.live`), each new reading is a mark the drawn joints go to in a
  straight line, over 1.2 times the measured gap between readings (30 to 600 ms;
  `robot/follow.ts`, `RobotModel.tickPose`). At rest the drawn pose is the
  reading exactly. A first reading, a paused timeline's and the reach
  measurement are drawn at once. Following is not counted by `unsettled()`.
- **One servo can drive several joints, some of them backwards.** The ElRobot's
  gripper is one servo for a gear and two jaws, tied by mimic joints of opposite
  sign: `DrivenJoint` carries that, and `pose.ts` applies it.
- **Measuring a robot's reach must not move it.** `RobotModel.measure()` puts
  the robot through the poses of `REACH` for the box a camera keeps in view, and
  puts it back before returning. A tile's robot is measured as its parts arrive,
  and for the last time when the last one does.
- **A robot's name goes over what is drawn of it** (`RobotModel.crown()`), not
  over its reach; until a part is drawn, it hangs over the reach.

### The bench camera and the views

- **A site's view cameras are the console's, not the station's.** Each is named,
  with an orbit (`layout/views.ts`). A bench view names the camera it looks
  through in its options (`main` where none is named), and several views may
  share one. An older layout's inline `options.orbit` is made a named camera
  when the tree is set.
- **The bench camera walks an orbit that is data, and by default stands still.**
  `defaultOrbit` is the `still` preset, so the bench does not move while robots
  arrive; `ORBIT_PRESETS` also names `overview`, `close` and `overhead`, and
  `layout/shots.ts` expands a cinematic shot into an orbit. `layout/orbit.ts` is
  pure (`orbitMoment`, `poseAt`). Azimuth 0 is the operator's side of the bench
  (+z), 90 its right. `BenchView.setOrbit` ignores the same orbit sent again; a
  new one glides the camera from where it is to its first point over the orbit's
  `travel`, and the orbit's clock starts where that glide ends. A target names a
  robot and may name a link (`targetsNamed`); one not on the bench is looked at
  as the bench's middle, and said in `problems`.
- **The bench's camera never jumps.** When what it takes in changes,
  `BenchView.frame()` starts a reframe from where the camera is, over a time set
  by how far, begun again if something changes on the way. Only the view's own
  rectangle changing puts it there at once, since a window being dragged must
  not lag.
- **A camera is fitted to boxes, exactly** (`hud/fit.ts`). `RobotModel` measures
  the box that holds a robot in every pose of `REACH`, `sightOf` is the box
  round them all, and `fitDistance` lets the corner that needs the most room
  decide. A viewpoint's `distance` is a multiple of that fit: `1` holds all a
  robot could reach, the named viewpoints stand at about `0.7`. A view of the
  whole bench is held far enough back to keep every camera's stand
  (`BenchView.held`). The bench lens is 30° (`BENCH_LENS`).
- **What a view's frustums come to is worked out in one place**
  (`layout/frustums.ts`, `frustumsOf`): what it draws, and what it was asked
  for that draws nothing, with why. A tree keeps what was said of a view
  whatever it comes to, and four calls can say it (`views.view`,
  `layout.options`, `layout.place`, a whole tree), so nothing is checked at one
  call and trusted after. The scene draws that list (`SceneBench.draws`) and
  the renderer derives nothing. Every change an agent makes says what it did to
  the frustums a view draws, whichever call made it (`asAgent`,
  `frustumChanges`); `views.list` gives each view `draws` and `undrawn`; and a
  frustum asked for that draws nothing is on the one list of what is wrong
  (`frustumProblems`). The words agents are told are one constant
  (`FRUSTUM_WORDS`, `FRUSTUMS_ASKED` in `shared/agent-methods.ts`). An agent
  once asked a site's only view for every frustum, was told the option was set,
  and took the empty view for a fault of the drawing: five texts said three
  different things of "all".
- **"all" is the site's other views; a view never draws its own.** A view is
  named by its own name or by the camera it looks through. A station camera is
  drawn only by name: its field is `bench/field.ts`, 60° across, assumed, in
  the shape of its frames, and the receipt says it was assumed. `views.view`
  refuses a name of nothing the site has, a label two station cameras share,
  and a station camera the bench does not draw; what is there and has no
  frustum to draw now is kept and said.
- **A view keeps in frame the eyes it draws** (`BenchView.eyeReach`,
  `setFrustums`, `whole`). It frames the bench and those eyes as one box, each
  eye's box holding it the whole way round its orbit, so the view does not
  move in and out as the other camera walks; it glides there, and
  `console.wait` waits for it. Not for a close look at a robot or a place, and
  not the eye of a view that draws a view's frustum itself: two views cannot
  each stand back far enough to show where the other stands, and asked of
  both, each went on standing back for the other. The resolver says which
  (`eyeKept`). A frustum whose eye is out of frame is a tint over the floor.
- **A frustum is one shape, moved** (`BenchView.putFrustum`): a unit pyramid
  shared by every frustum of a view, put at the eye, turned and scaled. Built
  for each pose, the volume and its edges were made and destroyed with every
  scene while a camera walked. Each has its view's name at its eye
  (`EyeTag`); a station camera's has the camera's own name.
- **Sampling an orbit does not touch a move under way** (`stanceAt` with
  `atRest`). Asked for a moment after a reframe's end, `stanceAt` ended the
  reframe; `views.visibility` did that once a call, and an eye's box is asked
  for with every scene.
- `views.camera` with `through` stands a view camera at a station camera's lens
  (`ViewCamera.through`), with the station camera's own body left undrawn.

### Cameras

- **A camera's picture never crosses to the main thread.** `CameraStream`
  (station-client) runs in the worker, one per camera: a tail read, then a
  follow read, VP8 through WebCodecs, the newest frame shown once it has caught
  up. `CameraView.tick` swaps the bitmap into one `ImageSource` in place. Only
  the stream's status is posted to the page, four times a second at most.
- **A thermal camera is a `thermal`, never a `camera`; a stream no component
  shows is neither.** What a camera records is read off its queue's type
  (`streamOf` in `bench/facts.ts`): `QDT_HIKMICRO_THERMAL` is heat,
  `QDT_USB_VIDEO_FRAMES` is light, and anything else is placed as nothing and
  said so. The page keeps thermal cameras in `SceneInput.thermals` and out of
  `cameras`, and `problemsPlacing` refuses a camera placed as the other kind,
  saying which to use. Reads tell an agent `stream`, `showing` (`live`,
  `recorded` or `nothing`) and, for a thermal camera, `picture`.
- **A thermal camera's stream is its own, and its picture is drawn where it is
  shown.** `ThermalStream` (station-client) follows the queue on a connection of
  its own and reads the device's record once for the factory calibration.
  `ThermalView.tick` draws the newest frame with `renderThermalFrame` into one
  `BufferImageSource`, so a frame nobody sees is never drawn. Without a
  calibration the picture is of raw values, and the tile says so. The cross at
  the picture's centre is lines, not a ring: a turning ring keeps the HUD
  drawing.
- **While the timeline is paused, a thermal camera's picture is the frame
  recorded at the moment shown** (`SiteModel.heldAtMs`: the cursor, or the
  window's end). `holdPictures` reads that moment's index entry, one read at a
  time and only for the latest moment asked, and the HUD reads the frame over
  the stream's own connection (`thermal.at`, `ThermalStream.at`) until
  `thermal.live`. Nothing is held until the recording's shape is read
  (`Timeline.extent`). A video camera is not held: its frames decode from a
  keyframe, which is work not done yet.
- **A camera is drawn where it was said to be, and nowhere until then.** Nothing
  on a station says where a camera is, so one nobody has placed is not drawn,
  and the bench says so. A camera looks along its front, its up the top of its
  picture. Each camera has a colour of its own (its body's material, or
  `HudTheme.cameraColors`): its marker and name on the bench and the dot before
  its name on its picture. Nothing is drawn between a picture and its camera.
- **A camera panel's picture is the frame it shows, copied where it is drawn.**
  Asked for a picture of a `camera` or a `thermal` panel, the worker copies what
  the view shows into a canvas of its own and encodes it (`hud/frame.ts`: a
  `frame` command, answered by a `frame` event) before the view closes its
  bitmap at the next frame. That is the one way a camera's picture reaches the
  main thread: do not read frames back from the GPU, or send them to the page as
  they are shown. The caption says the frame's size, whether it is live or
  recorded, and the station's moment of it.
- **The sample station has a thermal camera with
  `MOCK_PROFILE=rich MOCK_THERMAL=1`** (`e2e/rich-station.ts`): raw frames with
  no calibration, live only, of a warm disc wandering slowly, so whether the
  picture moved is asked of a hash of its pixels (`regionOf`), not of its mean.
  A follow is answered as its entries are written, to the connection that asked.

### The agent link

- **The link is HTTP on this machine, behind a token.** `electron/agent.ts`
  answers `POST /rpc` (`{ method, params, site?, atMs? }`), streams
  `GET /events`, speaks MCP on `POST /mcp`, and serves the guide at
  `GET /agent/<token>`. Without the token it answers 404, and a request that
  names a page (`Origin`) is refused: a page that reached the link would be a
  rebinding attack. The token is random, kept in `agent.token` (mode 0600) and
  never logged; the port is 47632 where free. Both stay the same between runs
  because a client's configuration quotes them, so a taken port is waited for
  (`PORT_WAIT_MS`) before another is used. The link decides nothing: it carries
  a call to the page over IPC and the answer back.
- **`GET /mcp.md` is the guide without the key**, the URL the console shows
  first. It says where the key is (`agent.json`, the path written with `~` so
  the user's name is not in it) and how to send it. It answers without the token,
  so it is refused for an `Origin` and for a `Host` other than `127.0.0.1:<port>`
  or `localhost:<port>`: a rebinding page reaches the link under a name of its
  own. `GET /agent/<token>` is the same guide with the key in it, for an agent
  that cannot read the file.
- **The link knows who calls it, and only to say so** (`electron/callers.ts`).
  An MCP client is named by the `clientInfo.name` it gives in `initialize`,
  whose answer carries an `Mcp-Session-Id` that names its later requests; a
  call on `/rpc` by its `X-Cockpit-Caller` header, else its user agent's
  product. A name is printable and at most 40 characters. The tray shows the
  callers of the last five minutes (`CALLERS_RECENT_MS`) and what each is
  calling. A name decides nothing.
- **Calls are answered in the page, by plain code.** `App.svelte` attaches the
  link (`attachAgentLink`), not the console component, so a call is answered on
  the first screen too. `src/agent/methods.ts` is pure: it reads and changes the
  console through `World`, and every call is answered, also when answering
  throws (`link.ts`). `ConsoleModel.viewport` is the window an agent's layout
  calls see.
- **The methods are said once**, in `shared/agent-methods.ts`, which the page
  and the main process both read: what each takes and answers, which may be
  asked ahead (`TIMED`), which move servos (`MOTION`), and how long the link
  waits for each (`answerMsOf`). `agent.describe`, the guide and the MCP tools
  are made from it, so their words are kept there.
- **A method is one verb, and its arguments are names and numbers.** No argument
  is a list of operations, an operation by name, or a choice between shapes; a
  method that is gone (`layout.apply`, `bench.apply`, `bench.orbit`) is refused
  with the verbs that took its place (`goneSaid`). One call is one change with
  one receipt, made whole or refused whole, and a field a verb does not take
  refuses it with the fields it has (`LAYOUT_VERBS`, `BENCH_VERBS`). A panel is
  named as `screenshot` names one (`panelCalled`). `bench.paint` takes a
  material's fields flat, by the names in `MATERIAL_FIELDS`, which
  `bench.describe` gives back. What keeps a shape of its own is data the bench
  and the library already had: a point, a kind's `options`, an orbit or a shot.
- **A new verb** gets a line in `shared/agent-methods.ts`, a place in `TIMED`,
  and in `electron/mcp.ts` a place in `SITED` where it is about one site and a
  flat schema with its required fields and `additionalProperties: false`.
  `held.test.ts` fails for a method that is in none of the lists.
- **An agent names things in the bench's words.** `src/agent/names.ts` turns
  what a call says into keys, motor ids and ticks: a robot by label or key, a
  joint by its name or its number from 1 at the base, a link, a station camera,
  a servo's reading, what an orbit looks at. A name is matched exactly, then
  without regard to case, a key before a label. Names are resolved in the
  agent's half before anything else sees the call, and before motion is asked
  for, so a joint that is not there is said so whether or not motion is allowed.
  Nothing below `src/agent` was taught a label.
- **Answers say the names back.** `nameFor` gives a robot or a camera its label
  where no other of its site has it, and its key where one does. Nothing reads a
  description for the link alone: until a console has drawn a robot
  (`RobotEntry.joints`), its joints have no angle, and the answer says why.
- **Degrees are in `src/bench/degrees.ts`, and only there.** A step is the
  servo's own, 4,096 ticks a turn, signed by the description: more degrees are
  toward the joint's upper limit. An angle is never measured: it is where the
  servo sits in its calibrated range, laid over the joint's range in the
  description, and is said "by the description". An angle outside the range is
  refused, not clamped. Degrees are made ticks before the motion sees a call, so
  every bound of the motion is in ticks: do not add a second conversion, or say
  a bound in degrees. JSON gives degrees to a thousandth, so that said back they
  are the same ticks.
- **Which way a joint goes is said on the bench.** `jointTurnings`
  (`bench/frames.ts`) crosses each joint's axis at the pose drawn with the reach
  to the last link it carries, and says it in the robot's own directions ("tip
  the head back and a little up"); `frames.test.ts` nudges each joint both ways
  to check it. `linkFrames` walks the links with the functions the view poses
  by, not `forwardKinematics`, which holds only one turned joint deep.
- **Every read is narrowed the same way, and what is wrong is one list.** The
  reads take `site`, `robot`, `joint` and `detail` where they can use them
  (`scopeAsked` in `agent/reads.ts`), and a scope that names nothing is refused
  with what there is. `summary`, the default, is a few lines of words ending
  with what is wrong, and beside them only what a next call names; `problems` is
  only what is wrong; `full` is everything, as the MCP resources are. A
  summary's JSON is a subset of full's fields, never a second vocabulary.
  `src/agent/problems.ts` gathers what is wrong from judgements the console
  already makes and keeps no threshold of its own: a new judgement belongs where
  the console judges. A change that leaves a panel short of room names it in its
  receipt. `src/agent/sample.test.ts` holds the sizes: a summary under 2,000
  characters over MCP.

### MCP

- **The MCP server is written by hand.** `electron/mcp.ts` is JSON-RPC 2.0 with
  `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list` and
  `resources/read` over Streamable HTTP; the official SDK would bring a dozen
  packages into the app. A tool is a method with its dot as an underscore, its
  arguments the method's parameters (`layout_set` wraps the tree), each verb
  with a flat schema. `callOf` lifts `site` and `atMs` out of a tool's
  arguments. A refusal is the tool's error (`isError`), in words. The server is
  stateless: notifications alone get 202, `GET` and `DELETE` 405, an unknown
  `MCP-Protocol-Version` 400. The session id that `initialize` answers with
  only names the client (the latest 64 are kept): an unknown or missing one is
  never refused. `@modelcontextprotocol/sdk` is a dev dependency
  only: `e2e/electron.spec.ts` drives the built app through the official client,
  and `e2e/mcp.test.ts` holds the protocol alone.
- **The MCP server shows the screen.** `screenshot` is the one tool that is no
  method of the page's (`cockpit://screen` is the same picture). The main
  process takes it with `webContents.capturePage()`: the whole window, or a
  panel's rectangle of it, at the screen's density, whatever state the window is
  in. Only the copy is resized (`scale`, `format`), and nothing about the window
  changes for it; the e2e checks that no `resize` reaches the page.
- **A picture of one panel is found by what the panel is called.**
  `src/console/panels.ts` is the one place a panel is found from what a call
  said: by the name a receipt gives it (`panelName`, the one place a kind and a
  key are joined), then by the title it shows, then by its kind. A name that
  fits two is refused with both. The main process asks the page (`PANEL_ASK`,
  answered by `src/agent/picture.ts`), which answers from `ConsoleModel.screen`.
  A panel with nothing to picture is refused in words, never pictured blank.

### Changes, waiting and going back

- **Every change to what the console shows is numbered where it is made.**
  `ChangeLog` (`console/changes.ts`) counts from 1 (0 is the console as found)
  and keeps the latest 500. A change is
  `{ change, by, atMs, doneAtMs, changed }`: `by` is `agent`, `person` or
  `station`, and `changed` names each thing altered as a read names it
  (`changed.ts`). It is recorded by the model's own mutators, never by the link,
  so a person's drag is logged as an agent's call is; an agent's method runs
  inside `asAgent`, which gathers what it altered into one change. `doneAtMs`
  adds the glides known when the change is made. A drag is a run (`how.run`):
  its changes within a second replace one another. A read is never a change. **A
  new mutator records its change where it mutates**, or the log, the receipts
  and `drawn` are wrong together.
- **A tree is compared as the screen takes it** (`treeTaken`): what is left
  unsaid (a weight of one, the default gap, a view's own camera) is no change.
  The panels that moved are the fewest that, taken out, leave the panels' order
  otherwise alike (`movedOf`).
- **A change answers with its receipt, and every answer says when it is.** A
  method that changes something answers `{ receipt, words }`: the change as
  logged, not the state after, which is read with a read. Every answer, a
  refusal too, carries `console: { nowMs, change, drawn }`
  (`shared/console-stamp.ts`). `drawn` is the renderer's word: each scene is
  sent with the latest change's number, and the renderer says which it has
  drawn. Where `drawn` is behind, the words say so, and a picture's caption says
  which change it shows.
- **There is one way to wait, and it waits for a change.** `console.wait` takes
  a change's number, the latest where none is named, and answers once its
  `doneAtMs` has passed, the screen has drawn it, and the screen is at rest as
  `hud/settle.ts` judges. It is bounded by its timeout (`WAIT_SECONDS`: 0.1 to
  120 s, 5 by default) and then says what is still on its way; the link waits
  for it that long and `WAIT_MARGIN_MS` more. A picture waits the same way for
  the latest change, 3 s at most.
- **A change may be asked for a later moment, and the page holds it.** An agent
  is slow between calls, so it lands changes on a beat by asking ahead: `atMs`,
  on the console's clock, beside a call's parameters (never among them) for any
  method in `TIMED`. `Holding` (`agent/held.ts`) keeps the calls in order, one
  timer for the earliest, never early, and makes each as a call made then would
  be: nothing is checked ahead. The call answers at once with
  `{ waiting, words }`, and the log says what became of it. At most `MOST_HELD`
  are held, none more than `MOST_AHEAD_MS` ahead. **Motion and reads are never
  held.** `console.restore` drops what is held. Held changes do not outlive a
  reload.
- **The arrangement is kept as it stood after each change.** `Arrangement`
  (`console/arrangement.ts`) is the tree as said, the kinds made on the way, and
  each site's bench configuration, view cameras, lanes and timeline, kept by the
  change's number for as long as the log keeps it. Keeping one is keeping
  references: a tree, a kind, a bench configuration, a camera and a site's map
  of cameras are replaced whole when they change, never altered in place.
  **Alter one in place and every arrangement kept is wrong at once.** Never in
  it: which sites are attached, Motion, where a servo is, the window's size. Two
  things alter the arrangement without being a change, and must tell the model:
  the console put as it opens (`onFound`), and a bench reading the configuration
  kept for it (`Bench.onLoaded`), or going back to the console as found unsays
  what was said of that bench in an earlier run.
- **Going back is `ConsoleModel.restore(to)`, and it is a change.**
  `console.restore { to }` compares the arrangement now with the one kept after
  `to`, part by part, and puts each part that differs back through the model's
  own mutators (`putBack`), as one change that says of each part whose change it
  was, worked out from the arrangements kept (`alteredSince`), never from what a
  change said of itself. It refuses a number not made yet, or no longer kept. It
  puts a person's changes back as it does an agent's, and leaves sites attached
  or removed since. **A new thing a person or an agent can arrange goes into
  `Arrangement`, `Part`, `partIn`, `partsBetween`, `putBack` and
  `putBackSaid`**, or going back leaves it where it is and says nothing. There
  is no undo beside `restore`.

### Servo motion

The console observes; the commands it sends are a guarded servo move, a
Wi-Fi lamp's light and a USB camera's capture format, which may be none
(both below), each on a site where a person has allowed it. It is not a
safety system: a person must watch.

- **Motion is a person's to allow, per site.** The Motion panel sets
  `SiteModel.motionAllowed`; it is off at every start and off again whenever the
  station leaves `connected`, and it gates moving and releasing alike.
  `src/agent/servos.ts` reads the calls and checks the permission;
  `src/bench/motion.ts` holds the bounds (`MOTION`) and the move. The command
  goes through `StationClient.enqueue`, to the `/commands` the console derives
  from the live `st3215/inference` queue.
- **A move is small, slow and watched.** It writes speed, acceleration and
  torque limit, then the measured pose as the goal (on this firmware a goal
  write also arms the servo), and checks that the joint did not jump. It moves
  at most `mostTicks` (64) inside the calibrated range less `marginTicks`,
  watches current, temperature, voltage, status and direction, nudges the
  shortfall to within `settleTicks` (1), and leaves the joint holding.
  `servos.release` writes the measured pose and switches torque off. The voltage
  floor is the servo's own where higher, otherwise 4.5 V on a 5 V bus and 11 V
  on a 12 V one.
- **A joint is judged at rest on frames, not polls.** The console's live feed
  takes the newest of a station's frames at each poll, two to four a second
  from a station far away (the station writes them far more often, one for
  every entry), and the move polls ten times: a joint is at rest when
  three frames not seen before, all after the step could have been travelled
  (`travelMs`), read the same. Each nudge adds at most six ticks to the goal
  before it.
- **A single reading may be a misread.** Temperature and voltage stop a move
  only when `confirmFrames` (2) fresh frames in a row say so, and a station
  whose frames are late is waited for up to `quietMs` (3 s). Current, status and
  position stop it at the first frame, and motion turned off stops it at once.
  The check before a move refuses on one reading, which costs only asking again.
- **Several joints move as one gesture.** `servos.pose` (`movePoses`) takes
  joints of one bus through up to `mostPoses` (12) poses, none more than
  `mostTicks` from the last, and paces each pose by its longest step, so the
  gesture eases in and out and the joints of a pose arrive together. A joint
  going on the same way is handed its next mark within `throughTicks` (12); one
  that turns back waits until it is at rest. Whatever stops one joint stops them
  all, and a joint still free is left free.
- **The link waits for a move as long as a move takes**: 15 s for any call, 30 s
  for `servos.move` and 150 s for `servos.pose` (`answerMsOf`).
- **A robot has a point, and a goal is planned before it is moved.** A robot's
  device may name its point (`RobotDevice.point`: a link and an axis of it; the
  lamp's is its head's light). `servos.plan` takes one goal and answers a chain
  of poses with how near it keeps and where the point ends, and moves nothing;
  the solver is `bench/reach.ts` (damped least squares inside the limits less
  the margin, a line walked in steps of at most 5 mm). A plan is the
  description's arithmetic, and says how far four ticks on every joint move the
  point (`settleM`), since the servos stop a few ticks short.
- **A move takes a plan by its number.** `servos.pose` with `plan` is refused
  once any joint stands more than 3 ticks from where it stood when the plan was
  made (`planSent`). A plan of more than 12 poses goes as several chains, at
  most 36 poses a call. After it, the answer says apart how far the point was
  off the plan's way and how far past or short of its end.
- **`servos.list` in full** keeps the station's own connection (`station`) apart
  from the freshness of its readings (`readings`, `frameAgeMs`), and reports
  `goal: null` while torque is off, since the goal register is stale then.

### Inverse kinematics

- **The station solves; the console asks.** `kinematics.models` and
  `kinematics.solve` (`src/agent/kinematics.ts`) go through `station-client`'s
  `readKinematicsModels` and `solveKinematics`. No solver is built here, and
  `servos.plan` stays the console's own arithmetic (`bench/reach.ts`): do not
  make one call the other. They meet in a pose: a solve answers `toDeg`, joints
  by name in degrees by the description, which `servos.plan` takes.
- **A solve is a read, not in `MOTION`.** It writes a command to the station's
  queue, but only the station's solver takes it, and it answers with numbers:
  nothing moves and no driver acts. A method that would send a solved pose to
  servos is a motion feature, behind the guard, and not a field more here.
- **A place is in the model's base link frame**, the robot's own, and every
  word that takes or gives one says so. The solver knows nothing of the bench;
  putting a bench place into a robot's frame is not done here.
- **A pose given is a checked start only where there are shapes.** For a model
  the station has collision shapes for, the pose goes as `start` and the whole
  motion is checked; for one without, the station refuses `start`, so the pose
  goes as `seed`, brought inside the joints' ranges. A robot's pose is taken by
  the model's joint names, and a robot that has not all of them is refused:
  nothing guesses which model a robot is.
- **`kinematics.pose` is the same question the other way**, through
  `poseKinematics`: joints go, and the station answers where they put the
  model's point and how they turn its tip link. It too is a read, not in
  `MOTION`. Its pose is `robot`, as it stands, or `atDeg`; a joint may lie 0.1
  rad past its range, as the station takes it, and no collision is checked.
  The quaternion is the station's: nothing here works a description forward.
- **The queues are found beside the results queue** the station's latest frame
  shows (`queuesOf`), under its prefix; under none where the frame shows no
  such queue.

### DOGZILLA

A Yahboom DOGZILLA is reported by the station's `yahboom-dogzilla-lite` driver
on `yahboom-dogzilla-lite/inference` (and its `rx`/`tx` queues), not on an
ST3215 servo bus. It is a robot on the bench keyed `dogzilla:<port>`, never
guessed by servo count.

- **One servo-to-joint table.** `station-viewer/src/devices/yahboom-dogzilla-lite/config.ts`
  holds the 15-servo table, foot geometry (`FOOT_CENTER_X`, `FOOT_CENTER_Y`,
  `FOOT_RADIUS`, `BODY_BELLY_HEIGHT`) and default pose. Both the viewer's
  `robot-model.ts` and the cockpit's `src/robot/devices.mjs` read it.
- **Drawing, lift and tilt.** `DOGZILLA_LITE` (`src/bench/models.ts`) draws from
  `devices/yahboom-dogzilla-lite/lite3.urdf` with its low-poly ghost in
  `src/robot/ghosts/yahboom-dogzilla-lite.json`. `src/robot/dogzilla.ts` turns
  the 15 angles into a clamped 0..1 pose (reporting `outOfLimits`), computes
  `liftM` from the lowest foot, and builds `bodyTurn(rollDeg, pitchDeg)` (yaw is
  never drawn). `RobotModel.setBody` eases lift and tilt between the robot's own
  frame and its root link; `bench/frames.ts` applies the same transform for link
  frames. Mini, Pro and Rider have no description: listed and read, not drawn.
- **Signals and problems.** `session/readings.ts` keys DOGZILLA signals by port
  (`devices[<port>].servos[<id>].angle|position`, `gripper`, `battery`, `roll`,
  `pitch`, `yaw`), excluded from auto-pinned lanes for individual servos and
  labelled by robot and joint (`names.ts`). `problems.ts` reports disconnected,
  stale readings, missing model description (from `resolveBench` notes) and
  out-of-limits joints, with no battery threshold.
- **Actions and neutral stop behind Motion.** `dogzilla.action` and
  `dogzilla.stop` are in `MOTION` and `SITED`, never take `atMs`, wait up to
  45 s (`answerMsOf`), refuse ambiguous/shared serials (empty included), and
  pulse the tray's **M** red while awaiting confirmation or rest. Non-neutral
  walking commands are never built or sent. Confirmation and motion following
  read `rx`, `tx` and `inference` in order via `entriesAfter` (`src/bench/dogzilla.ts`),
  never from live frames. An action already taken runs to its end on the robot
  and cannot be cut short by turning Motion off or losing the station.
- **The sample station has one with `MOCK_DOGZILLA=1`** (`e2e/rich-station.ts`),
  answering actions with `tx`, `COMMAND_SUCCESS` and scripted servo motion, and
  answering neutral stop with `tx` only.

### Wi-Fi lamps

A Wi-Fi lamp is a lamp with a controller of its own, which the station's
`wifi-lamp` driver reads and drives over the network. It is no robot of the
bench, whatever a robot there is called, and it is named by its address, as
the station's configuration writes it.

- **A lamp is read from the newest entry of its queue.** `readFacts` makes a
  `LampFacts` of each `QDT_WIFI_LAMP_RX` entry (`wifi-lamp/<address>/rx`):
  whether the station reached it, its light, and what the entry is (a reading,
  a command taken, what became of one). Every entry carries the lamp's whole
  state. Its numbers are signals like any queue's; its mode and colour are
  text, and are told by `lamps.list` and `console.describe` only.
- **Only the light is set, and behind Motion.** `lamps.light` is in `MOTION`
  (`shared/agent-methods.ts`): the methods that command a station, made by a
  person's leave and at once, never held for a later moment. The station's
  queue also takes a gesture, a pose and torque for a lamp, which move it; no
  code here builds one. Adding any of them is a motion feature, with a guard of
  its own, and not a field more on `lamps.light`.
- **The command is confirmed by its id.** `src/bench/lamp.ts` (`setLight`)
  writes one `STC_WIFI_LAMP_COMMAND` to the `commands` queue beside the lamp's
  own, with an id of its own, and waits up to `replyMs` (8 s) for the entry of
  the lamp's queue that carries that id: taken, then succeeded, rejected or
  failed. The answer is the lamp's, not what was asked.
- **The answer is read from the lamp's queue, never from the frames.** A
  station writes a frame for every entry of every queue and skips none. It is
  the console's live feed (`LiveFeed`, station-client) that takes the newest
  frame at each of its polls, a few a second from a station far away, so the
  frames a console was handed need not hold an entry that another followed:
  the driver reads the lamp again a second after a command. `setLight` reads
  where the lamp's queue stands, sends the command, and reads every entry
  written after (`History.entriesAfter`, `ServoWorld.entriesAfter`), in
  order. A reading that happens to be as asked is not the answer: only the
  entry with the command's id is. Anything else that must see each entry of a
  queue reads it the same way.
- **A lamp the station cannot reach takes no command**, and is a problem of the
  console's one list, about that lamp (`Problem.lamp`). No other read's
  problems are of lamps: `narrowed` keeps them out of a read of servos, of the
  bench, or of a camera.
- **The sample station has one with `MOCK_LAMP=1`** (`e2e/rich-station.ts`): it
  reads the commands queue each frame and answers a light command an entry a
  frame, as the driver does.

### Camera formats

A USB (`usbvideo`) or Raspberry Pi CSI (`ov5647`) camera captures with one of
the formats it offers, and the station's shared `VideoControlHub` takes
`STC_USB_VIDEO_COMMAND` on `commands`, copies it to `usbvideo/tx`, and publishes
camera lifecycle events and per-command results on `usbvideo/rx`
(`QDT_USB_VIDEO_RX`, Passive pool in `station`). `cameras.list` reads it and
`cameras.format` sets it.

- **No `usbvideo/rx` queue, no live format control.** Stations without
  `usbvideo/rx` still list their video cameras in `cameras.list` (`settable:
  false`), and `cameras.format` refuses before sending anything.
- **Per-command answers on `usbvideo/rx`.** The driver publishes
  `ET_COMMAND_SUCCESS` (once a frame lands for `auto`/`manual`, or once capture
  stops for `none`), `ET_COMMAND_REJECTED` (malformed command, unknown camera,
  unsupported fourcc, or unmatched manual format), or `ET_COMMAND_FAILED`
  (capture error, superseded, or driver stop), keyed by `command_id`.
  `setCapture` (`src/bench/capture.ts`) polls only `usbvideo/rx` (up to
  `replyMs`, 12 s) and never reads video frames while waiting.
- **A manual format is one the camera offers, or it is not sent.** The driver
  matches a manual format on every field (`sameCaptureFormat` in
  `station-client` mirrors `same_camera_format`). `cameras.format` accepts a
  format only by the name `cameras.list` gave it and sends the exact offered
  `CameraFormat`, with optional `frameSkip` and `resizeTarget` (both defaulting
  to `0`: keep every frame, no resizing, overriding station config). Switching
  back to `"automatic"` restores the station's configured format selection,
  `resize_target`, and `frame_skip`.
- **Per-camera restart.** A format command bumps only the targeted camera's
  `format_revision`, ending only its capture loop without touching other cameras
  or their queues. One command is in flight per site at a time.
- **Explicit disabled state and active format.** `usbvideo/rx` publishes
  `ET_DEVICE_CONNECTED`, `ET_DEVICE_RECORDING_START` (with the exact active
  format), `ET_DEVICE_RECORDING_END`, `ET_DEVICE_DISABLED` (with all offered
  formats and `queue_id`), and `ET_DEVICE_DISCONNECTED`. Disabled cameras are
  discovered directly from `usbvideo/rx` even if disabled before this console
  connected — no in-memory camera cache is needed.
- **Behind Motion, as a lamp's light is** (`MOTION`): made by a person's
  leave and at once, never held. What is asked is judged first, so a format
  not offered is refused whether or not motion is allowed.
- **The sample station has one with `MOCK_USB_CAMERA=1`**
  (`e2e/rich-station.ts`), mirroring `usbvideo/tx` and `usbvideo/rx`.
  `e2e/rich-station.test.ts` reads it through `readStationCaptures`.
- **No control on the screen sets a format**: the agent link only.

### History reads

- **`signals.history` reads what up to eight signals were over a stretch of a
  site's recording** (`src/agent/signals.ts`), by moments, by frames or as
  `ago`. `readPlan` sets the samples exactly `step` frames apart: frames are the
  record, and moments only say it, since the console measures the station's
  clock again as it runs. Reading a change's frames again until they neighbour
  (`framesApart` 1) finds it to a frame.
- **A history read is dear, so it is bounded and kept.** The index is the cheap
  half; each queue's payloads are the dear one. Reads go one at a time per site
  (`oneAtATime`), samples are 30 by default and 60 at most, which keeps a read
  inside the 15 s an answer is waited for, and the same call within a minute is
  answered from the read already made (`keptRead`).
- **A station keeps a queue for less time than its index**, so a servo's history
  may be minutes deep where the index is a day. A sample is null where its entry
  is gone, and `recorded` and `beganAfter` say where the record begins.

## Performance

The interface is judged on a machine weaker than the one it is built on.
`npm run profile` prints ten seconds of following a station; run it before and
after a change to the drawing, with `-- 10 main` so that the drawing is on the
thread the profiler sees. Quote numbers measured without a profiler: the CPU and
allocation samplers make a process look two to four times as busy. The worker is
reached over DevTools only through the page's session (`Target.setAutoAttach` on
it).

- **Scenes are built at the HUD's rate and no faster** (`SCENE_INTERVAL_MS`,
  thirty a second): the HUD would drop what arrives between two of its frames.
- **A frame is drawn only when there is one to draw.** PixiJS's render is taken
  off the ticker (`HudRenderer.tick`), and `app.render()` is called for a scene,
  for a movement (a view's `tick` says whether it moved), for a camera's frame
  once a scene's interval has passed, or for a turning ring or a breathing
  cursor at thirty a second.
- **Nothing is made per scene that can be kept.** The renderer marks each object
  with the scene's generation instead of comparing sets; a label's look is
  compared field by field, never through a key built for it; a lane's text is
  made again only when its number changes; rings turn by their transform, not by
  being drawn again.
- **The system entry is decoded without its lists of processes and users**
  (`DecodeOptions.systemLists` in station-client, which the console leaves off):
  on a real station they are most of each frame's bytes, and no signal is read
  from them.
- **What the geometry store replaced is let go of** (`releaseReplacedGeometry`,
  `hud/atlas.ts`, at the start of each frame). It brings the 3D package in, so
  it is imported after `ubo.ts`.
- **A mesh is one geometry for every robot of a model** (`MeshGeometries` in
  `hud/robot.ts`), keyed by where the description is on the station and the
  file's name, and destroyed with the last robot using it.
- **A robot's files are kept read for half a minute** (`KEPT_MS` in
  `robot/loader.ts`), not for as long as the console runs.
- **What the worker still holds is the geometry store and its source**: the
  store's capacity is a power of two the library chooses, and the meshes' data
  stays on the processor's side after upload. Both are the library's to change,
  or the meshes' to be smaller.
- **PixiJS's adapter for workers imports an XML parser of 57 kB** for texture
  formats the HUD never reads; `worker.ts` sets an adapter of its own without
  it.

## Testing

Tests are regression guards, not a coverage target: before adding one, name the
plausible bug it catches. Unit tests are `src/**/*.test.ts` and
`e2e/**/*.test.ts`; only `*.spec.ts` files are run by Playwright. Anything that
needs the protocol uses `MockStation` from the client's `testing` entry.

- **The bench** is tested against a frame recorded from a real station
  (`src/bench/fixtures/five-buses.json`, its serials and device hash replaced
  and its system entry left out). The sample station speaks another shape and
  cannot stand in for it.
- **Against a real station**, with `COCKPIT_LIVE_STATION=host:8889`:
  `npm test -- bench/live` follows it for eight seconds, read-only, and prints
  the bench in words; `npm test -- timeline/live` reads the overview a read at a
  time and says how long each took. Both are skipped without the variable. On a
  Raspberry Pi 5 with 153 million frames recorded, the first frame's id took
  10.6 s and the overview's 480 samples 19.7 s, which is why the timeline says
  it is sampling.
- **The ghosts**: `src/robot/ghosts.test.ts` keeps the data readable and smaller
  than the mesh it stands in for; `src/hud/robot-ghost.test.ts` builds a robot
  with a ghost and without one.
- **Where the rest is tested**: the log, receipts and waiting in
  `console/changes.test.ts`, `console/model.test.ts`, `agent/methods.test.ts`
  and `hud/client.test.ts`; changes asked ahead in `agent/held.test.ts` (on a
  clock moved by hand) and `agent/moment.test.ts`; going back in
  `console/arrangement.test.ts`, `console/model.test.ts` and
  `agent/restore.test.ts`; the verbs in `layout/edits.test.ts`,
  `bench/bench.test.ts`, `agent/methods.test.ts` and `agent/link.test.ts`; names
  and degrees in `bench/degrees.test.ts`, `agent/names.test.ts` and
  `agent/servos.test.ts` (a servo that obeys, `paced` as a real one is).
  `e2e/mcp.test.ts` holds each tool's schema and what is lifted out of its
  arguments. The tray's words in `tray/view.test.ts`, which holds the boards'
  scenarios; its menu as Electron builds it, the version row too, in `e2e/tray.test.ts`;
  the build stamp in `e2e/build.test.ts`; who calls
  the link in `e2e/callers.test.ts`; the pace in `console/pace.test.ts`, and a
  call waking it in `agent/link.test.ts`.

The end-to-end tests drive the built app in Electron against a mock station over
a real WebSocket on loopback, and assert on the DOM and on what the link
answers; only the camera tests read pixels. A scenario belongs there only if it
crosses the process boundary. Gestures wait until the arrangement has settled
(`still()`), since the screen travels. On CI the HUD is drawn in software,
seconds a frame: waits on the screen take their time from `drawS` and
`pictureMs`, and the tests that draw much are marked slow there.

Always look at the captures in `design/out/` after a change to the HUD or the
robots: the unit tests cannot see a line drawn in the wrong place, a robot drawn
sideways or a tile left empty. The robots board shows every registered robot in
the same three poses, so one drawn wrongly shows against the others. Look at
WebGL as well (`normacore-cockpit.backend = webgl`): it has a shader and a
uniform path of its own, and both have broken while WebGPU drew everything
right.

## Design boards

`boards.html` is a second entry, served by the development server and never
built into the app. `npm run board` starts the sample station
(`MOCK_PROFILE=rich`) and the renderer, and prints what to open. The sample
station's arm is a real one: `e2e/robot-arm.ts` takes its joints and limits from
the viewer's device configuration and URDF. The direction board compares the
three directions on one station at one moment; the robots board draws every
registered robot from its files in one pose, so a change to the drawing of
robots is judged on all of them.

`MOCK_ARM=lamp` makes the sample station's arm the Lamp, from the repository's
own description under `hardware/lamp/simulation`, which the station serves at
`devices/lamp/` wherever it serves the viewer's files. The boards do not start
one: a Lamp is read off its bus, so it needs `MOCK_ARM_SOURCE=bus`. Its home is
standing straight up, where nothing leans, and not the description's default
pose; a take begins there and the Lamp comes back to it afterwards, so with
`MOCK_ARM_OBEYS=1` it rests free at home.

## Measurements to keep honest

- **Size.** The app's own code is 3.55 MB (asar), and the ghost data adds about
  0.23 MB of base64. The bundle is 254 MB unpacked and 129 MB zipped with the
  Finder's compressor, nearly all of it Electron. The main bundle is 1.12 MB,
  0.9 MB of it the protocol bindings; the HUD's worker is 0.80 MB, and the
  main-thread fallback is the same code again (Vite builds the worker on its
  own), about 0.3 MB of each `@pixi/3d`. If any of these grows, find out why
  before accepting it: a build with source maps, and the bytes of each source
  counted from them, says what grew.
- **Following a station** for ten seconds (window 1616 × 1016): with the HUD on
  the main thread, as the profiler needs it, about 570 ms of script on all
  threads. In the worker, as it ships, the main thread is 94 % idle, with no
  long task and no frame later than 9 ms.
- **A real bench** (five robots and a camera, window 1327 × 869, a minute after
  settling, for a minute, no profiler): the renderer process 10.3 % of a core
  and the GPU process 7.8 %; the page's heap after a collection 10 MB, the
  drawing worker's typed arrays 148 MB, the renderer's resident memory 622 MB.
- **Two sites against one** (1616 × 1016 at 2×, 45 s, `app.getAppMetrics()`):
  renderer 1.3 % of a core against 0.7, GPU 0.6 against 0.4.
- **Unseen** (the rich sample station with its arm and a camera, 960 × 572 at
  2×, a minute each, all the console's processes from `cumulativeCPUUsage`):
  seen, 33 % of one core; hidden and drawing on, as with a link, 30 %; hidden
  and resting, as with `COCKPIT_AGENT=0`, 4 %. `percentCPUUsage` from the same
  call is a share of all the machine's cores, not of one; `cumulativeCPUUsage`
  is in seconds, so a difference over a stretch is a fraction of a core.
- **Paced** (the same, 30 s each, alternated so that the sample station's own
  drift shows, the window closed to the tray): seen, 18 % of one core; hidden
  and resting, 9.5 % and 8.4 % (the renderer 5 to 6, the GPU 1.7, the network
  service 1.1: the station's data still arrives and is read); hidden with an
  agent calling every 4 s, 18.5 % and 17 %, as seen. A call after 7 s at rest
  was answered and drawn in 73 ms. A pace that only lowered the ticker's
  `maxFPS` and kept the page's loop on `requestAnimationFrame` rested at 9.6 %
  and 18.7 % in two stretches: the display refreshes 120 times a second here,
  and both loops ran with it.
