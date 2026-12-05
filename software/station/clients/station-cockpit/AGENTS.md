# NormaCore Cockpit

Guidelines for AI coding agents working in `station-cockpit`.

## Commands

```bash
npm ci
npm run install:electron    # once: the repository's .npmrc does not run install scripts
npm run dev                 # renderer with hot reload, opened in Electron
npm run type-check          # svelte-check (renderer) and tsc (Electron, tooling)
npm run lint
npm test                    # logic that runs without a window, in src/ and e2e/
npm run test:e2e            # builds, builds the mock station, drives the app in Electron
npm run make:ghosts         # after a robot's meshes change: the low-poly ghosts, into src/robot/ghosts/
npm run package:dir         # unsigned app bundle under release/, for a size check
npm run board               # design boards, live: the sample station and the renderer; prints addresses
npm run board -- --open     # the same, with the live board opened in Electron
npm run board:capture       # the direction board, captured to design/out/directions;
                            # and the robots board, every robot in one pose, to design/out/robots
BOARD_ARM=elrobot npm run board   # the sample station reports the ElRobot instead of the SO-101
MOCK_ARM_SOURCE=bus MOCK_PROFILE=rich node test-support/mock-server.mjs   # after build:e2e: the sample station reports its arm
                                                                 # through its servo bus, every motor with its registers, as a real
                                                                 # station does (give it MOCK_DEVICES_DIR to serve the robot's files)
npm run profile              # ten seconds of live following, sampled on the main thread; what comes out on top
npm run profile -- 20        # twenty seconds
npm run profile -- 10 main   # with the HUD on the main thread, where the profiler can see the drawing too
node scripts/look-station.mjs http://station:8889/ /tmp/look carbon cockpit
                      # opens the built app against a real station, read-only, and saves a picture and
                      # a report per direction; --at 13,20,25 takes one at each of those seconds instead,
                      # --layout '<tree as JSON>' opens with that tree of station (an orbit to try, say),
                      # --burst 25 takes the whole window as often as it can from the first moment, for
                      # how robots arrive and whether the camera moves smoothly (see "A picture of a live window")
npm start                 # opened on its form; `npm start -- --station host:8889` (or COCKPIT_STATION) opens on a station
                          # (`electron/main.ts` passes it to the page as `?station=`, as the dev URL does; what is not
                          # an address is left to the form to say)
                          # the agent link and the MCP server are on; COCKPIT_AGENT=0 starts without them,
                          # COCKPIT_AGENT_PORT=<n> stands the link on another port than 47632
                          # (with the link the console draws on while its window is hidden, minimised or covered;
                          # without it the page rests there)
node scripts/agent.mjs agent.describe                    # every method, with what it takes
node scripts/agent.mjs console.describe | layout.get
node scripts/agent.mjs console.describe '{"detail":"problems"}'   # a read answers a summary; "problems" is only what is wrong, "full" everything
node scripts/agent.mjs --site <id> servos.list '{"robot":"Lamp","joint":"shoulder"}'   # a read narrowed to one robot, or one joint of it
node scripts/agent.mjs --site <id> bench.describe '{"robot":"Lamp","detail":"full"}'   # a robot whole, with where each link is and which way its axes point
node scripts/agent.mjs layout.resize '{"panel":"timeline","weight":0.6}'   # the tree is changed a verb a call: layout.place, .move, .swap, .remove, .resize, .options, .replace;
                                                         # a panel is named as screenshot takes it, in the site beside the call
node scripts/agent.mjs layout.place '{"kind":"camera","key":"Camera 1","beside":"bench","side":"right"}'
node scripts/agent.mjs views.camera '{"orbit":"overview"}'   # an orbit for the camera the first bench view looks through, where none is named
node scripts/agent.mjs console.wait '{"change":41}'      # until that change is done (its receipt gave the number); the latest where none is named
node scripts/agent.mjs console.changes '{"since":41}'    # the changes made after it, whoever made them, a line each; all that are kept where none is named
node scripts/agent.mjs console.restore '{"to":40}'       # the screen's arrangement back as it stood after that change, as a change of its own; 0 for the console as found
                                                         # (the one way back: a tree's or a bench's change is taken back by restoring to the number before it)
node scripts/agent.mjs --site <id> views.camera '{"camera":"hero","shot":{"shot":"arc","arc":180}}'   # a named camera, or its orbit: views.list says them
node scripts/agent.mjs --site <id> views.view '{"view":"inspect","camera":"main","frustums":"all"}'   # a view's camera, and whose frustums it draws
node scripts/agent.mjs views.camera '{"through":"Camera 1"}'   # the first view's camera stands at a placed station camera and looks through it
node scripts/agent.mjs --site <id> views.visibility '{"view":"default","samples":16}'                  # what a view keeps in frame over its orbit; one view's picture is the MCP screenshot tool with the view's panel
node scripts/agent.mjs --site <id> bench.describe          # a call about one site's bench names its site; left out, the first site's
node scripts/agent.mjs sites.seek '{"toMs":1760000000000}'  # every site at one moment on the console's clock, by its own station's; "sites": [id, …]
node scripts/agent.mjs sites.seek '{"ago":30}'              # the same, the moment said as seconds before now
node scripts/agent.mjs sites.live                           # every site following its station again
node scripts/agent.mjs views.camera '{"orbit":"overhead"}' --in 20   # a change asked ahead: held, and made twenty seconds from now
node scripts/agent.mjs layout.reset --at 1760000005000      # the same, at a moment on the console's clock (`atMs` beside the parameters)
node scripts/agent.mjs --site <id> signals.history '{"signal":{"robot":"bus:…","joint":3}}'   # a joint's position over the whole recording, in a sentence, with its first and last change
node scripts/agent.mjs --site <id> signals.history '{"robot":"Lamp","joint":"shoulder","ago":20,"detail":"full"}'   # the last 20 s until now, with the samples and where its record is kept ("recorded")
node scripts/agent.mjs --site <id> signals.history '{"signal":{"robot":"bus:…","joint":3},"fromFrame":2363,"toFrame":2584}'   # a change's frames (or from "beganAfter" on) again, until "framesApart" is 1
node scripts/agent.mjs --site <id> signals.pin '{"signals":[{"bus":"…","motor":3},{"bus":"…","motor":3,"field":"current"}],"only":true}'   # the lanes the site shows; signals.unpin takes one off, or with none named leaves them to the console again
node scripts/agent.mjs sites.add '{"address":"robot.local:8889"}'  # a station attached, even from the first screen; no command is sent
node scripts/agent.mjs --site <id> sites.remove             # a site taken out; it must be named
node scripts/agent.mjs bench.describe
node scripts/agent.mjs bench.set '{"thing":"bus:…","label":"Left arm"}'   # a bench is changed a verb a call: bench.place, .set, .paint, .remove, .link, .unlink, .reset;
                                                         # a thing is a robot or a station camera, by its label or its key
node scripts/agent.mjs bench.place '{"thing":"Camera 1","on":"Left arm","link":"gripperframe"}'
node scripts/agent.mjs bench.place '{"thing":"Left arm","at":{"x":0,"y":0.4,"z":-0.6},"up":{"x":0,"y":0,"z":1}}'   # an arm on the far wall
node scripts/agent.mjs bench.paint '{"thing":"Left arm","part":"body","baseColor":"#f26b1d"}'   # printed orange: one part a call, its material by its fields
node scripts/agent.mjs bench.paint '{"thing":"Left arm","link":"gripper","part":"body","baseColor":"#ffffff","roughness":0.4}'   # a white gripper: one link's part
node scripts/agent.mjs component.define '{"name":"servo-panel","what":"One arm\'s servos","of":"robot","parts":{"bars":{"bus":"$key","field":"temperature"}}}'
                                                                 # then layout.place '{"kind":"servo-panel","key":"bus:…","side":"right"}'
node scripts/agent.mjs --userData <dir>   # where the console keeps another profile (the tests do)
node scripts/agent.mjs mcp-config          # the console as an MCP server, as a client's configuration has it, and the guide URL for an agent's chat
node scripts/agent.mjs screenshot out.png   # a picture of the console's window, through the MCP server's screenshot tool
node scripts/agent.mjs screenshot out.png --panel timeline   # of one panel: by its kind and key, its title, or its kind; a camera's is its frame at its own size
                                          # (the entry and the guide URL carry the token; the console's Agent card shows the guide URL too)
```

Two local-storage settings in the renderer force a fallback, to see it:
`normacore-cockpit.hud = main` draws on the main thread instead of in the
worker; `normacore-cockpit.backend = webgl` draws with WebGL instead of WebGPU,
which is what a machine without WebGPU gets. A third is for tests:
`normacore-cockpit.gc = "10000 1000"` has PixiJS's collector free what was not
drawn for 10 s, looking every second, in place of a minute and half a minute.
Keep the time unused above the slowest frame the machine draws: PixiJS marks
what a frame uses with the time the frame began and looks once it has ended,
so a slower frame has what it just drew freed under it. At half a second the
e2e case's HUD stopped answering on CI, where software draws; with frames
slowed to 0.6 s, WebGPU's recorded draws pointed at freed buffers.

## What this is

A desktop console for remote stations. It observes, and commands only a
small, guarded servo move that a person allows per site. It is built from
parts that must stay apart.

- **`station-client`** owns the protocol. This package imports it from source
  as `@normacore/station-client`, and its test doubles as
  `@normacore/station-client/testing`. Nothing in `src/` encodes or decodes a
  protocol message by hand.
- **The HUD** (`src/hud`) is described as plain data by `scene.ts` and drawn
  by PixiJS somewhere else: normally in a Web Worker, on the main thread if
  the worker cannot start. `scene.ts` must stay free of PixiJS so the layout
  can be tested in Node and posted to a worker.
- **Robots** (`src/robot`, `src/hud/robot.ts`) are drawn in 3D from their own
  description: the URDF and meshes the station serves with its web interface,
  posed by the servos the station reports. The joint maths is `robot/pose.ts`,
  apart from the renderer so it can be tested; a test poses every robot. Until
  the meshes arrive a robot stands in as a low-poly ghost, made from this
  repository's meshes and never a description of the robot.
- **The bench** (`src/bench`) is what a station has on it and what each
  thing is taken to be. A station's servos come on buses; the bench reads
  each bus mechanically (the robot by how many servos it has shown, the role
  by their voltage), keeps room for what a person or an agent says instead,
  and remembers where every fact came from. It is plain data and pure
  functions: no Svelte, no window, no PixiJS.
- **The DOM** (`src/components`) carries text, controls, the signal list and
  the coding-agent card. It is the only part Svelte renders.
- **The console's rules** (`src/console/model.svelte.ts`) turn its sites —
  each a `StationSession` with a `Timeline` of its own (`src/console/
  site.svelte.ts`) — into the input of one scene, one tree over all of them.
  They are apart from the component that draws them, so several consoles can
  share one, as the design board does.
- **A site is a station with a bench and a recording.** The console assumes
  nothing about how two sites stand to each other. The one cross-site thing
  is the `recordings` band, which is pure maths over the sites' timelines and
  their stations' clock offsets (`src/timeline/merge.ts`).
- **The screen is a tree** (`src/layout`): rows and columns of components, as
  plain data, that a person or an agent writes to arrange what is shown. The
  library of kinds says what each component shows and needs; the default tree
  is made from what is connected; a view's named camera, its orbit and its
  cinematic shots are data of the same kind. No Svelte, no window, no PixiJS.
  A site's `bench` may stand several times, one view each; the cameras are the
  console's, per site, and a view names the camera it looks through.

## Layout

```
electron/            main process; sandboxed window; no station is started here; the agent link (agent.ts), on unless COCKPIT_AGENT=0;
                    mcp.ts is the MCP server the link carries: JSON-RPC, the methods as tools, the screen, the layout, the bench of each site and the console as resources;
                    agent-guide.ts is the Markdown page at GET /agent/<token>: the API, the MCP entry and what to read first
  stations.ts       the stations asked for on the command line and in COCKPIT_STATION: several --station, or a comma-separated list
shared/bridge.ts     what the preload exposes: platform and engine versions; the agent link's half where it is on; and where the link is
                    (`onAgentLink`: starting, on, off or failed, with the guide URL and MCP entry)
shared/agent-methods.ts the methods an agent may call and what each takes, said once for the renderer (agent.describe) and the MCP server
                    (console.describe; sites.add / sites.remove for attaching a station; sites.seek / sites.live over several sites at once)
shared/console-stamp.ts when an answer is and what state it shows ({ nowMs, change, drawn }); a moment as a clock reads it;
                    the sentence said where the screen is behind the latest change
shared/materials.ts  what a material says (baseColor, metallic, roughness, emissive, opacity), what each style shows of it, a thing's parts
                    and the theme's colours a material may name: one table, read by the parser and by the words an agent is told
scripts/agent.mjs    calls the agent link from a terminal
src/console/         ConsoleModel: its sites and the one tree; each site's status, lanes, robots, history reads and the frames
                    its thermal pictures are held at while paused (site.svelte.ts); the ids sites are known by (sites.ts)
src/console/model.test.ts  the hold: which moment is read, one read at a time, and where a read on its way lands; a console of several sites
src/console/changes.ts the numbered log of changes to what the console shows: who made each, when, and when the screen shows it
                    at rest; the latest 500; a change as a receipt's sentence and as one line of a list; for a change asked
                    for a later moment, the moment asked for, and an entry that altered nothing where it could not be made
src/console/changed.ts what a change altered, said thing by thing: the panels of a tree (placed, taken off, moved, given another
                    share), a bench's robots and cameras, an orbit; how long the robots it set gliding take
src/console/panels.ts the panels of the screen as a call names one: what each is called, the title it shows, where the screen has it,
                    why it draws nothing; the one function that finds a panel from what a call said. src/agent/picture.ts answers
                    the main process's ask for the panel a picture is of with it, and with the frame a camera's panel shows
src/console/arrangement.ts the arrangement of the screen as data: the tree, the library's own kinds, and each site's bench, view
                    cameras, lanes and timeline; compared part by part, and which changes altered a part; a part put back,
                    as a change says it, with whose change that was; where a refusal to go back would be
src/console/trace.ts resamples a lane's history and live samples into the fixed grid the GPU draws
src/layout/tree.ts   the tree of station: rows and columns by weight, components as leaves; read, resolved, written
src/layout/kinds.ts  the library of kinds: what each shows, the queues it needs, the least room it takes, the options it takes
src/layout/default.ts the tree a station gets before anyone says otherwise, made from its cameras and robots
src/layout/orbit.ts  the bench camera's orbit: viewpoints, dwell and travel; where the camera is at any moment
src/layout/views.ts  the named view cameras of a site: the default main, how a view's camera is named
src/layout/shots.ts  the cinematic shots an agent may ask for, expanded into orbits around the bench or one robot
src/layout/motion.ts the screen going from one arrangement of the tree to another: every component between where it was and where it goes
src/layout/edits.ts  the edits that change the tree, read from JSON: resize, options, replace, remove, place, move, swap; the engine
                    behind the verbs of the tree, each of which comes to one edit
src/layout/parts.ts  the parts a kind made on the way is made of: read as a tree whose leaves are parts; what each shows, found
src/layout/custom.ts a kind made on the way, read from JSON and put in the library; what it is titled
src/agent/           the agent link's half in the renderer: methods.ts answers calls from a World; link.ts binds it to the console;
                    bench.ts says the bench as an agent is told of it, every fact with its origin, and reads a verb of the bench into
                    the one operation it comes to; layout.ts reads a verb of the tree into the one edit it comes to, its panels
                    found as a picture's are; views.ts reads and sets views and cameras;
                    servos.ts reads the buses and runs the guarded moves; signals.ts names a signal, pins lanes and reads
                    what signals were over a stretch of the recording; held.ts holds the changes asked for a later moment
                    until it comes, on a clock and a timer it is given
src/agent/names.ts   the bench's words for what an agent names (a robot's label, a joint, a link, a station camera, a thing of the
                    bench that is either, a reading, what an orbit looks at), turned into keys, motor ids, signal ids and ticks,
                    and back for what an answer says
src/agent/reads.ts   what every read has in common: how it is narrowed (site, robot, joint, link, camera, detail) and what it refuses, and the
                    summaries of the console, the layout, the library and a bench; servos.ts and signals.ts take theirs from it
src/agent/problems.ts what is wrong on the console, one list from the console's own judgements, each problem naming what it is
                    about as a read names it; every read answers it narrowed
src/agent/sample.test.ts the reads on the sample bench, two rich mock stations as two sites, measured as an agent reads them over MCP
src/session/         StationSession: connection, catalogue of signals, live buffers, robots seen, the bench;
                    probe.ts guesses the addresses worth opening and races them, saying what it tried and what answered
src/session/readings.ts  how a queue's payload is read as signals: a servo bus by its motors and their registers, any other leaf by leaf
src/bench/servo.ts       one servo's register table as the station reports it: position, speed, current, voltage, temperature
src/bench/degrees.ts     a joint's place and a servo's step in degrees: a step by the servo's ticks a turn, an angle by the description
src/bench/frames.ts      where each link of a robot is on the bench and which way its axes point, at the pose the robot is drawn in;
                         which way more ticks move each joint, and which way a placed camera looks, in the bench's and the robot's words
src/bench/facts.ts       what one frame says about a station: its buses and motors, mirroring, cameras, what became of each queue
src/bench/models.ts      the robots the console knows and what tells one bus from another; the lamp's description
src/bench/defaults.ts    what a bus is taken to be, and where things stand, before anyone says otherwise
src/bench/document.ts    the configuration, the operations that change it, and the bench resolved with every fact's origin;
                        a version-1 configuration read as version 2
src/bench/place.ts       where a robot or a camera is: on the bench, a robot or one of its links, turned by its up and front;
                        read, defaulted and said in words
src/bench/materials.ts   what a robot or a camera is made of: a material per part and per link's part; read, refused in words,
                        made numbers against the theme, layered (link over robot over theme, plate over servos), said in words
src/bench/bench.ts       the bench of one station as its frames come in; keeps what was said about a bench with that bench
src/bench/fixtures/      a frame recorded from a real station, masked, for the tests
src/timeline/        TimeAxis, windows, reads from recorded history, the Timeline store; several sites' recordings on the
                    console's clock (merge.ts)
src/robot/           URDF, STL and rotation readers; which robot a frame is from; posing; loading from a station
src/robot/pose.ts    how a servo's place becomes a joint's place: the maths the view uses
src/robot/follow.ts  how the drawn joints follow the readings live: a straight line from each to the next, paced by how far apart they come
src/robot/ghosts.ts  the low-poly shape a robot stands in as before its meshes, by model and mesh file
src/robot/ghosts/    the shapes themselves: generated by scripts/make-ghosts.mjs, base64 positions and indices
src/robot/ghost-simplify.ts  the simplifier the script uses: vertices snapped to a 12 mm grid, degenerate triangles dropped
src/robot/smooth.ts  a mesh's normals rounded across every edge gentler than a crease: a curve lit and outlined as one surface
                    identify.ts also lists each robot's links, where a thing may be placed on it, and its stand:
                    where its base is and which way it faces, in its description's frame
src/hud/scene.ts     layout and scene: pure, structured-cloneable, no imports of PixiJS
src/hud/components.ts a kind made on the way, drawn: its parts as rects and texts in the rectangle its tree of parts gives them
src/hud/theme.ts     HudTheme: everything that decides how the interface looks
src/hud/themes.ts    the visual directions: carbon (the default), daylight, cockpit
src/hud/fonts.ts     the bundled fonts, one list for the canvas and the DOM
src/hud/ubo.ts       completes PixiJS's stand-ins for eval for the 3D package
src/hud/grid.ts      where the background grid is drawn: the field, and never under a panel
src/hud/traces.ts    every signal trace, drawn by one shader from a texture of samples
src/hud/half.ts      the grid as 16-bit floats, the form the trace texture takes
src/hud/colour.ts    colour as the eye has it: how light a colour looks, one colour part of the way to another, in linear light
src/hud/robot.ts     a robot in 3D: its joints, its meshes, the measure of its reach; one on a tile on a View3D;
                    what each style draws a part with where nothing is said (`materialFor`), and how it is lit (`lightingOf`)
src/hud/bench.ts     the bench: every robot in one 3D view, on a lit floor, the camera walking its orbit;
                    each robot and camera hung in the frame of what it is on, each robot on its plate;
                    the view's own pose, the frustums of other views, and what an orbit keeps in frame
src/hud/behind.ts    whether a name over the bench is behind a nearer robot: rays through the name against that robot's part boxes; its fade
src/hud/glide.ts     how a robot given a new place goes there: eased in and out, the short way round, its time by how far
src/hud/visibility.ts whether a robot's box is in a camera's frustum, and the fraction an orbit keeps in frame
src/hud/fit.ts       how far back a camera stands for a box to fill the view: pure maths, for tiles and the orbit
src/hud/camera.ts    a camera's live picture: the stream's newest frame becomes its texture
src/hud/thermal.ts   a thermal camera's picture: its newest frame, or a frame as it was recorded while the timeline is paused, drawn in false colour by station-client, becomes its texture
src/hud/frame.ts     the frame a camera's panel shows, copied and encoded where it is drawn, when a picture of the panel is asked for
src/hud/atlas.ts     lets go of what the 3D library's geometry stores replaced as they grew
src/hud/renderer.ts  PixiJS: one object per scene key
src/hud/worker.ts    the worker entry, and what PixiJS may ask of the worker
src/hud/client.ts    main-thread half: owns the canvas, falls back to inline drawing
src/boards/          design boards (directions, robots), served by boards.html and never built into the app
e2e/                 Electron specs (electron.spec.ts); the sample station, its arms, and their own tests
scripts/             development loop, design boards and their capture
design/out/          captured boards; generated and not kept
```

## Rules that are easy to get wrong

- **The preload cannot import anything at run time.** A sandboxed preload can
  only require Electron's own modules. It imports the bridge type with
  `import type` and repeats the version literal; keep it in step with
  `shared/bridge.ts`.
- **The content security policy has no `unsafe-eval`.** `renderer.ts` imports
  `pixi.js/unsafe-eval` for that reason. Do not loosen the policy instead.
  - PixiJS's stand-in copies each uniform by a table of the types PixiJS's
    own shaders use. The 3D package needs more, so `ubo.ts` completes it
    through the same override the stand-in itself uses. `ubo.ts` has to be
    evaluated before anything adds uniform parsers, which is why
    `renderer.ts` imports it ahead of `robot.ts`; it checks that it was.
  - There are two such stand-ins: one for uniform buffers, which is what
    WebGPU draws through, and one for WebGL's plain uniforms, which is what
    every shader there goes through when it has no uniform block. `ubo.ts`
    completes both.
  - **A copier reads the group it is called with.** PixiJS keeps one sync
    function per layout and calls it for every group of that layout. The
    copiers once kept the value they were made from, so on WebGPU every
    bench view was drawn through the first view's camera (and the shadow
    cameras through the first light's) while the robots' names, placed on
    the CPU, followed each view's own: names on empty floor, models where
    another view would have them. WebGL's copier read the uniform by name and
    was right. `ubo.test.ts` calls one sync function with two groups. The WebGL one threw `functionMap[i] is not a function`
    while WebGPU drew perfectly: the fallback has to be looked at on its own.
  - The particle systems of `@pixi/3d` generate code with `new Function`.
    Do not use them.
- **A frame that fails says so.** The graphics device reports what it
  rejects only to an `uncapturederror` listener, and drops the whole frame the
  command was in; a lost device, and a frame that throws, were silent too, and
  a throwing frame stopped the ticker for good (PixiJS asks for the next frame
  only once the listener returns). `hud/trouble.ts` keeps all three; the
  renderer tells them through `failed` (the first at once, then once a second),
  the page counts them in `data-hud-errors` beside `data-backend`, and
  `console.wait` answers `done: false` at once with `failing` while any is
  recent (2 s; a lost device until PixiJS has made it again). A blank bench
  was once answered as settled. `electron/main.ts` logs `child-process-gone`.
- **There is one way to wait, and it waits for a change.** `console.wait`
  (`consoleWait` in `agent/methods.ts`) takes a change's number, the latest
  where none is named, and answers once that change is done: its `doneAtMs`
  has passed, the screen has drawn it (`drawn` of the stamp), and the screen
  is at rest as `settle` in `hud/settle.ts` judges it. The screen's own
  judgement leaves out a camera gliding to the first point of an orbit just
  set (see the orbit rule); the change's `doneAtMs` has that glide in it, so
  the wait covers it, and sleeps to that moment rather than asking the
  screen again and again. It is bounded by its timeout (0.1 to 120 s, 5 where
  none is said: `WAIT_SECONDS`), and then says what is still on its way and
  until when. At 30 s a beat held 40 s ahead, or a camera's 40 s walk to its
  point, could not be waited for: one agent slept, another waited twice. The link's own deadline follows the timeout asked:
  `answerMsOf('console.wait', params)` is that timeout and 5 s more
  (`WAIT_MARGIN_MS`), never less than the 15 s every call has. With 15 s for
  every call, a wait of 20 s that could not finish was answered by the link
  as late (over MCP an HTTP 500) and the agent never read what was still on
  its way; `e2e/mcp.test.ts` asks the real link for such a wait with the
  timers moved by hand. A wait that names no change waits for the changes
  held for a later moment too (the rule below), and its change is whichever
  is the latest by then; one that names its change waits for that alone. A
  picture waits the same way for the latest change, 3 s at most, and names
  it (`settleForPicture` asks the console which it is first): a picture is
  of the screen as it is, not as it will be once what is held is made, and
  its caption says how many changes are held. There is no `console.settle`
  any more, and no alias for it.
- **A change may be asked for a later moment, and the page holds it until
  then.** An agent is slow between calls, twenty seconds to a minute and
  more, so it lands several changes on a beat only by asking for each
  ahead. A call says when beside its parameters, as it says its site:
  `atMs`, a moment on the console's clock as `console.nowMs` gives it, in
  `/rpc`'s body and as an argument of every MCP tool whose method is in
  `TIMED` (`shared/agent-methods.ts`). `callOf` takes it out of any tool's
  arguments, and it reaches the page in the call (`AgentCall.atMs`), so no
  method finds it among its parameters; `sites.seek`'s own moment is
  `toMs` or `ago`. `attachAgentLink` hands a call that says `atMs` to
  `Holding` (`src/agent/held.ts`) with the way to make it, which is the way
  every call is made: at its moment it runs the same checks, sets off the
  same events and is the agent's change. Nothing is checked ahead. The
  holding is plain: its clock is the log's and its timer is given, so
  `held.test.ts` moves time by hand. It keeps the calls in the order of
  their moments, equal moments in the order asked, sets one timer for the
  earliest, never fires before the moment, and makes one at a time. The
  call answers at once with `{ waiting, words }` and no receipt, since the
  change has no number yet. What became of it is in the log: made, its
  entry has `forMs` and its line says how late (`ChangeLog.heldFor`,
  `lateSaid`); refused then, or with nothing to change, it is an entry of
  its own with `changed: []` and `problem` (`ChangeLog.unmade`), which the
  model keeps an arrangement for like any change. A held change is never
  gone without a word: its entry is the one kind a later change of its run
  does not take the place of (`ChangeLog.write`), or of two seeks asked for
  half a second apart only the later could be checked. A moment already
  past is made at once with a warning; more than `MOST_AHEAD_MS` (10
  minutes) ahead, or one more than `MOST_HELD` (32), is refused. **Motion
  is never held**: the methods in
  `MOTION` refuse `atMs` in words, and a read does too. **A method that
  changes the screen goes into `TIMED`**, or it cannot be asked ahead;
  `held.test.ts` fails where a method is in none of the three lists.
  `console.restore` drops what is held, unmade, as a part of its own change
  (`droppedSaid`), so it is in the receipt, in `dropped` and in the log, and
  a restore to the latest change is a change for it. The stamp counts what
  is held (`console.waiting`, absent at 0) and `console.changes` lists it.
  Held changes are the page's: they do not outlive a reload or a restart,
  and taking the link off lets them go. They land on the moment only while
  the page's timers keep time unseen, which is `drawsUnseen` in
  `electron/main.ts` ("The console draws on where nobody can see its
  window"): a throttled page makes them up to a second late.
- **The screen waits for a slow frame, and does not fail on it.** Where software
  draws (CI's SwiftShader), the HUD takes seconds to start and a frame can take
  several seconds. `settleOnceDrawing` waits for a screen not yet drawing;
  each frame request gets the caller's remaining timeout, including time
  already spent waiting for the scene. The client once discarded every reply
  after 2 s and asked again: a renderer taking longer could keep drawing but
  never settle. `hud/client.test.ts` checks a slow reply, a silent worker and
  a frame that failed. A renderer still silent at the deadline is `HUD_BUSY`
  in `still`; drawing failures remain failures. A window nobody can see is
  no such screen: with a link the page keeps its frames and its timers there
  ("The console draws on where nobody can see its window"); without them
  nothing was sent to be drawn at all, and settle's own deadline came a second
  late.
- **The look is one object.** A `HudTheme` holds colours, fonts, shape and
  the robot's style. The scene carries colours and font stacks in every item,
  so the renderer decides nothing about appearance; the DOM gets the same
  values as CSS variables through `themeCss`, set on the console's root.
  `app.css` holds only the defaults for the connect screen, which are the
  `carbon` direction's.
- **Fonts come from one list**, `src/hud/fonts.ts`: it registers them for the
  canvas, and `main.ts` injects the same faces for the DOM. Add a face there
  and nowhere else. They are latin subsets under the SIL Open Font License,
  with their licences in `src/assets/fonts/OFL`.
- **A `$derived` that is gated by a plain variable never re-evaluates when
  the variable flips**, because it read nothing reactive before stopping. Any
  value a derived depends on must be `$state` (it has cost two boards their
  readiness). The other way round, an `$effect` that reads reactive state
  which it then changes runs again for every change: wrap what it starts in
  `untrack`.
- **PixiJS arcs join the path's current point**, which on a fresh path is the
  local origin. `drawRing` starts with a `moveTo` onto the ring; an arc added
  elsewhere needs the same.
- **Scene keys are identities.** The renderer keeps one object per key and
  destroys objects whose key disappeared. Keys must be stable across frames
  where the object should persist and unique across all the lists.
- **Coordinates are CSS pixels.** The renderer applies the device pixel ratio.
- **The time axis is piecewise linear** between index samples, and the
  overview is read again a minute after each read, never two at once.
  `Timeline.extent` stretches it to the newest frame; use `extent`, not
  `overview.axis`, wherever "now" must be inside the axis.
- **A long recording is sampled a point at a time, and the overview is read
  one at a time.** A station's ranged read costs it in proportion to the span
  it walks, and it keeps walking after a client has stopped waiting: the
  console once asked for the overview of a 49-million-frame recording every
  ten seconds, each read timing out at thirty, the timeline staying blank and
  the station left walking. Now `History.sampleIndex` (in `station-client`)
  reads a wide range as points, 32 at a time, so the whole recording's
  overview is about three seconds on that station; `Timeline` (`src/timeline/
  store.svelte.ts`) reads one overview at a time, the next a minute after the
  last, and after one that failed waits twice as long each time up to ten
  minutes. A station that has recorded nothing is not a failure
  (`entry-not-found`), nor one the client is between connections with.
  `src/timeline/live.test.ts`, run with `COCKPIT_LIVE_STATION`, reads the
  overview against a real station a read at a time and names the one that
  fails.
- **The timeline is drawn from the first frame.** Until the overview arrives
  `timelineInput` (`src/console/model.svelte.ts`) gives the panel with an
  empty strip, the window in it and `SAMPLING HISTORY…`, rather than nothing:
  the bottom of the screen was blank for a minute on a station slow to answer.
- **Lanes take columns where the panel is wide.** `laneColumnsIn`
  (`src/hud/scene.ts`) keeps them in one column while they all keep a readable
  height, and gives them as many columns as it takes for them all to go in
  and the width allows (a lane is at least 200 wide, 64 high): a panel 438 by
  172 shows four in two columns where one column showed two and dropped the
  rest. They read down a column before the next; while the panel travels,
  every lane is kept, in the columns it will have at rest. A lane's name is
  shortened to its width (`charactersIn` in `src/lib/format.ts`), and set
  smaller under 280 wide; its trace starts clear of its value.
- **A tick is left out where it would fall on a row's name.** The timeline's
  tick labels are centred on their ticks across the band, and the rows' names
  sit at its left edge over the tracks; a tick near the edge wrote its time
  over `MOTION`. A tick whose label or line would reach the names is not
  drawn.
- **While following, the window moves with every frame.** Anything keyed on
  the window must quantise it, or it is postponed forever. The console reads
  the window's history again every five seconds; every scene, each lane is
  resampled from that read and the live buffers into the grid the GPU draws
  (`sampleTrace` in `console/trace.ts`).
- **A lane is scaled to what it shows**, the live range and the history in
  the window together (the range `sampleTrace` returns), and its trace is
  clipped to the lane in the shader. A lane scaled to the live range alone
  drew scrubbed history across the lanes above it.
- **Lanes that read the same queue share their reads.** `loadWindow` samples
  the index once and reads each queue once. It gives the frames it sampled
  (`WindowData.frames`) beside their moments, so a change seen between two
  samples can be said by its frames and read again closer.
- **Signals are discovered, not declared.** `extractSignals` lists numeric
  leaves of any payload. Fields ending in `StampNs` or `AppStartId` (either
  case) are time, not signals.
  - **A signal is in the unit its name says.** The station's protocol says
    no units, so a leaf whose name ends in one, or begins with one where more
    words follow, is given it (`unitInName` in `session/readings.ts`:
    `scalingCurFreqKhz` is kHz, `usedBytes` and `bytesReceived` B); a name
    that says none is given none, not a guess. Wherever a value is written
    with its unit (a lane, a readout, the Signals list), the number's prefix
    and the unit's are one (`inUnit` in `lib/format.ts`): 1.50M of kHz is
    1.50 GHz. Without the unit, a CPU's clock read 1.50M on its lane, and with
    the two written apart a readout said 1.50MkHz.
  - **A servo's reading is a signal, named by what it is.** A station lists
    its buses in a changing order and a bus's motors in no order, so a leaf's
    path (`buses[0].motors[3].state`) is no name. `session/readings.ts` reads
    the servo queue by what it holds: `buses[<adapter>|<port>].motors[<id>].<field>`,
    seven fields a motor (`SERVO_FIELDS`, each in the unit an operator reads
    it in). Every place a signal is read goes through it: the catalogue
    (`readingsOf`), live samples and history (`pickReading`; `loadWindow` takes
    the reader as a parameter). Such a signal carries its `servo` origin, a
    `label` (`ttyACM0 · 4 · temperature`) and a `unit`, and is not picked for
    a lane by itself (`lanesByThemselves`): it is one device's detail. An
    agent is told of the buses a bus at a time (`station.describe`'s
    `servos`), or the station's own signals would have no room.
  - **A kind made on the way is data, and its parts are a tree.**
    `component.define` reads a definition (`layout/custom.ts`): a name, a
    sentence, `"of": "robot"` to place it once for each robot by its key,
    a title (`$label`), a least size, and `parts`: rows and columns as the
    tree of station is written, whose leaves are parts (`readout`, `bars`,
    `table`) with what each shows in their options (`layout/parts.ts`; a
    signal by id, or a bus's readings with `$key` for the placed component's
    own bus). The tree's reader takes its leaves from whoever reads them
    (`parseWith`); a reader answers `false` for a leaf it has said is wrong,
    so that the split is not looked for as well. A kind so made joins the
    library (`addKind`) and is placed, edited and refused like any other;
    `kind.keyed` says what its key names. It is drawn by `hud/components.ts`
    as rects and texts with keys of their own, so the renderer has nothing of
    its own to draw it; rows that would be too thin to read are left out, as
    a lane's are, and a part with nothing to show says so. A reading of the
    component's own bus is named by its motor alone. Nothing in a definition
    is code, and a kind is not kept from one run to the next.
- **The signal list is a table with fixed columns** (`grid-template-columns` in
  `SignalPanel.svelte`, sized in `ch` of the row's own mono font). A column
  that sizes itself to its content moves from row to row with what it holds;
  the end-to-end test checks that every numeric column has one pair of edges.
- **Reactive state is for the DOM only.** The HUD loop reads the catalogue and
  the live buffers directly, thirty times a second at most; only counters the
  DOM shows go through `$state`. The time window is a plain field of the
  timeline for the same reason, with a `clockTick` counter at ten a second for
  the DOM.
- **Robots come from the station's files, not from this package.** A station
  serves the web viewer, and with it `devices/<robot>/<robot>.urdf` and the
  meshes it refers to (the lamp's too, under `devices/lamp/`). It sends no CORS headers, because its own viewer never
  needs them, so `electron/main.ts` lets responses under `/devices/` through
  to the renderer and nothing else. In development the sample station serves
  the viewer's `public/` the same way.
- **Robots come from the station's buses.** A station groups its servos by
  serial port (`st3215/inference`: `buses[]`, each with `motors[]`) and lists
  a bus's motors in the order it found them, which is no order: a joint is
  bound to a motor by id, never by its place in the list. A bus is known by
  its adapter and its port, not by its place among the buses, which changes
  from one frame to the next. A motor's `state` is the servo's register
  table read from address 0 (`bench/servo.ts`), bytes the client leaves
  alone, so the signal list never showed a servo's position. The mechanical
  reading is the web viewer's: six servos is a SO-101, eight an ElRobot, five
  the lamp; under 9 V a bus is a leader, over it a follower. It is a starting
  point that says how sure it is, not an identification. A bus that answers
  for fewer servos is read from the motors it has shown, and everything the
  bench says can be corrected through `session.bench.apply`, one operation at
  a time, which is what each verb of the bench an agent calls comes to. `src/robot/identify.ts` keeps the arms' descriptions, taken from the
  viewer's device configurations through `devices.mjs` (their types are
  written by hand in `devices.d.mts`, because the configurations are typed
  against the viewer's own modules: keep the two in step); the lamp's is in
  `bench/models.ts`.
- **A queue of joints (`inference/normvla`) is the sample station's shape.**
  It still makes a robot, told by how many servos report in it. No real
  station has shown one; the sample station does, and its robots must keep
  working (`e2e/`, the design boards).
- **The raw serial traffic is left unread** (`st3215/rx`, in the client's
  `BULK_QUEUE_TYPES` with the video queues). It is bytes under an envelope
  that no signal is read from. Read on every frame it cost bandwidth for
  nothing; left without a decoder it was reported as a queue that could not
  be read, on every frame of every station with a servo bus.
- **The default tree gives a picture room to be as wide as its height
  allows** (`layout/default.ts`). A camera's and a thermal camera's picture
  keep their proportions, and what a tile has to spare is empty panel: in the
  column beside the bench, shared with the traces, and stacked in a column as
  wide as a site's, each was a small picture between two empty margins. So
  the pictures beside the bench have that column to themselves, a site with no
  bench has its pictures side by side over its traces, and the traces lie
  under the bench across its width, where their lanes take columns instead of
  having their names cut in a narrow one. A picture is drawn right under its
  tile's name, across its middle (`CameraView`, `ThermalView`), so what is
  spare is below it, not around it. The tree is in weights and knows no
  window, so these are the shares that suit the common window; judge a change
  by pictures of one site and of two, at 1100, 1361 and 1920 wide.
- **No tab in the bar is cut.** The bar is one line; where it is short, what
  gives is the current station's numbers, a whole one at a time from the end
  (the frames seen first), and then its state word, which its tab says too
  (`.now` wraps onto a line that is not shown). Only then do the tabs scroll,
  and the button that attaches another station stays outside them.
- **Every rectangle comes from the tree.** `scene.layout()` resolves the tree
  of station (`layout/tree.ts`) and nothing places a component anywhere else;
  the DOM takes the same `regions` (`Console.svelte` keeps them in step with
  the canvas by value). A component named twice gets the first of its
  rectangles; a kind not in the library gets none. A kind's least room comes
  from the library and beats a smaller `min` in the tree. A component carries
  `options` for its kind alone to read: a bench view reads `camera` (the named
  camera it looks through, `main` where none is named) and `frustums` (whose
  frustums it draws), and an older layout's inline `orbit` is migrated into a
  named camera when the tree is set. `?layout=` in the address opens with a
  tree (`App.svelte`, `parseTree`, `model.setLayout`); the rest of the app
  reads `model.layout`, and makes the default tree where it is null.
- **A site is a station with its own bench and its own timeline.** Its id is
  made from its address's host (`siteIdOf` in `src/console/sites.ts`; the
  second of two hosts alike becomes `-2`, then `-3`), and is what a person
  and an agent name it by; its label is the host as the console shows it. A
  key is unique within a site only — two stations may have the same robot
  key and the same queue ids, and the sample stations do — so the page hands
  the scene, the agent and the tree a key qualified as `site:key` and
  unqualifies it where the station or the tree names it (`qualified`,
  `unqualified`). A component says its site with `site`; left out, it is the
  first site's. `signals` and `timeline` are a site's own, one of each and no
  key; a `bench` may stand several times in a site, the unkeyed one its
  default view and further views named by `key`. `problemsPlacing` resolves a
  key in the component's own site and refuses a site the console does not show
  in words. `defaultTree` gives one site today's tree and several a column
  each, a site with a bench twice as wide as one without. What is said about a bench is kept by a hash of its adapters and
  cameras, so two identical benches are told the same things: left as it is,
  and written here. A view camera is the console's, per site, and not the
  station's: the same camera may be used by several views.
  A site is attached by the bar's form, by `--station`, or by an agent through
  `sites.add`; the console with no site shows the first screen, and its agent
  link is still answered from `App.svelte`, so an agent can attach the first
  one. `sites.remove` takes one out and must name it: silence never means the
  first.
- **A station address is tried, not merely parsed.** `stationCandidates`
  (`src/session/probe.ts`) makes the addresses worth opening: an address with
  no port gets the station default (`8889`) plain and secure, then the usual
  proxy ports (`443`, `80`, `8443`); an address with a port gets that port
  plain and secure only. `probeStation` opens them all at once, asks each for
  the NormFS setup handshake, and resolves with the first that answers; a
  station of another protocol version is kept as a fallback so the real client
  can say why it will not speak. Each attempt and its outcome is logged as
  `[station] trying …`, `[station] answered …`, `[station] using …` in the
  renderer's console. `StationSession.connect` probes first and then connects
  the `StationClient` to the winner; where nothing answers it falls back to the
  first candidate, so the client's own reconnecting continues. A typed port
  that the URL would drop as a scheme default (`:80`, `:443`) is kept by
  `parseStationAddress`, and the form no longer prints the default-port or TLS
  hint.
- **The recordings band puts several recordings on one clock, and the clock
  is measured, never assumed.** `mergeRecordings` (`src/timeline/merge.ts`)
  is pure: each site's timeline input and its `clockOffsetMs` (its station's
  wall clock minus the console's, from `TimeSync`) go in, and each row comes
  out on the console's clock (`onConsoleClock`) with its stretch, window,
  cursor and whether its clock was read. A row whose clock is not read yet
  stands on its raw time and says so, and one whose overview has not been
  read yet (`activity.length === 0`) shows nothing and says "sampling…";
  the window's `loading` is no reason to hide a row, since its shape is
  known. The axis runs from the earliest start to the latest end, or a
  minute ending now where nothing has a shape, and is at least a second.
  `ConsoleModel.seek` puts one moment of the console's clock on each site's
  station clock (`onStationClock`), moving a window that does not hold it;
  `followLive` returns them. The page's drag, wheel and Shift-drag
  (`seek`, `zoomRecordings`, `panRecordings`) are the same calls, and
  `sites.seek` / `sites.live` are the agent's; a cursor that could not reach
  the moment is said in the answer. A seek says the moment to show as `toMs`,
  or as `ago`, seconds before now on the console's clock, exactly one of
  them (`sitesSeek` in `agent/methods.ts`). It was `atMs`, which now says
  when a change is to be made, beside any call's parameters: a seek that
  says neither, or says `atMs` among its parameters, is refused in words
  that tell the two apart. The band's ticks are `windowTicks`, a
  timeline's own, so a moment reads the same there as on a site's band.
  The axis is drawn over `recordingsTrack(rect)`, clear of the sites' names
  at the left, and the page reads a pointer with `recordingsMoment` against
  that same rectangle: read over the whole band, a drag landed 160 pixels
  from the tick under the pointer. The band spans the union of the sites'
  recordings, so where two recordings overlap only a little, a drag has room
  to put them at one moment only inside that overlap.
- **A station's clock may stand behind the console's, and a difference of
  two stamps is signed.** In `station-client`'s `TimeSync`, stamps are read
  signed (`toSigned()`) before one is taken from another: `Long` subtracts
  unsigned values unsigned, and when the station's clock stood behind the
  console's the offset came out as 2^64 nanoseconds less — 1.8e13 ms — and
  the recordings band drew that site hundreds of thousands of years off the
  band. The chosen offset is still the quickest ping's of the last sixteen,
  and `adjustmentNs` is signed by the same rule.
- **A scene is a copy.** Everything a scene carries reaches the renderer
  through `postMessage`, so nothing in it is the same object twice. Anything
  that skips work when "unchanged" must compare by what it says: the bench's
  look and the robot styles do, through `sameRobotStyle` and `sameLook`.
  Compared by identity they changed with every scene, and with every scene
  the lights, the environment, the passes and the floor (a mesh and a
  material) were built again, thirty times a second, for as long as the app
  ran. That was the console's stutter, and no single frame was slow enough to
  see it in a profiler: look for work that repeats, not only for frames that
  run long.
- **The layout follows the robots.** Robots arrive frames after the first
  scene, once their descriptions are read, and where they stand on the bench
  comes later still: `regions` is replaced whenever the tree's rectangles
  change, and the bench's camera takes in a robot when it is shown.
- **Where a robot stands is the scene's to say, every time.** The renderer
  keeps every robot's description, meshes and whether it has all arrived;
  every bench view of its site has it, one made later too, and a tile's view
  is made the first time a scene places the robot in one (`hud/standing.ts`),
  parked when the tile goes as a bench view is. It was decided once, as the
  robot was described, from the layout of that moment: described with its
  bench on the screen, its `robot` tile was empty; described without, it
  stayed out of the bench put there later. A robot the scene places with
  nothing here to draw (not described yet, and not failed) is in the settle
  answer as "has no model here yet". `Console.svelte` forgets a robot on its
  own once its site no longer has it (gone, or hidden on the bench), and asks
  for it afresh when it comes back; a robot hidden on its own stood on the
  bench for good.
- **A robot is shown whole.** Its parts are held back as they arrive, and it
  is shown once every mesh is in (`RobotModel.whole`) or once the main thread
  says nothing more will arrive (`robot.settled`, which `loadRobot` sends
  after every file still on its way has been said, whatever became of the
  others). It then rises into its place (`hud/reveal.ts`: up through the
  floor and growing, so nothing pops into view). Shown a part at a time, a
  robot arrived as a gripper, then a base, then the rest.
- **A robot glides to a new place.** Given a new place in the frame it is
  in while it is in sight, it goes there over 0.6–1.6 s (`hud/glide.ts`:
  eased in and out, along the straight line and about one axis), and the
  bench's camera takes in the bench once it has arrived; `unsettled()` says
  so meanwhile. It ends exactly on the place as said. A robot put on
  something else, or not shown yet, is put there at once. Before, a robot
  turned or hung from the ceiling jumped there in one frame.
- **A robot's joints follow its readings smoothly.** A station reports its
  servos a few times a second (the lamp's bench, about 2.5); drawn at each
  reading as it came, a moving arm stepped from one to the next. While the
  site's timeline is live (`RobotInput.live`), each new reading is a mark the
  drawn joints go to in a straight line from where they are drawn, over 1.2
  times the measured gap between readings (30–600 ms; `robot/follow.ts`), on
  the ticks after (`RobotModel.tickPose`). At rest the drawn pose is the
  reading exactly; the lag is about one gap. A first reading, one the paused
  timeline is held at, and the reach measurement are drawn at once. Like a
  streaming picture, following goes on for as long as readings change, so
  `unsettled()` does not count it.
- **A robot stands in as a ghost until it can be shown whole.** The console
  keeps a low-poly copy of the meshes of the models it knows — SO-101,
  ElRobot and the lamp — made from `station-viewer/public/devices` and
  `hardware/lamp/simulation` by `scripts/make-ghosts.mjs` into
  `src/robot/ghosts/*.json` (base64 positions and indices; 169 kB binary for
  the three). `RobotModel.buildGhosts` hangs each copy on the same link node
  and at the same visual origin as the real part, so it is posed and placed
  as the robot is; a link with no ghost of it is a bone from its parent
  frame, and a model with none at all is all bones. The real parts are
  created out of sight; `showParts` reveals them and `fadeGhosts` fades the
  ghost over `REVEAL_MS`. A ghosted robot **cross-fades in place**: the rise
  scales the container the ghost is in, so it would collapse the ghost at
  the first frame. The ghost is never a description, a measurement or an
  identity: the station's URDF and meshes decide all three, and a ghost is
  put away when they are drawn.
  - **Every description is read before any meshes, and together.**
    `Console.svelte` asks for all of a site's new descriptions at once and
    starts the robots when they are in, or after 1.5 s where one is slow, so
    the ghosts appear together. `RobotEntry.pending` holds the draw loop while
    they are waited for; without it the loop read `asked: false` as "not
    asked yet" on every scene and described every robot again, rebuilding the
    benches under the arms.
  - **A description that failed is tried again; a mesh that failed is not.**
    `SiteModel.loadRobot` sets `described` when the description arrived. A
    failure before that is retried after five seconds; a failure after it is
    shown with the parts that did arrive, so the robot is not taken apart and
    put back together every few seconds.
  - **A ghost is not stood or framed again as its meshes arrive.**
    `BenchView.settled` returns while a robot is ghosted and not whole: it
    used to re-stand and re-frame on every mesh, and with the ghost's floor
    in the measurement that moved the ghost up and down as parts arrived.
  - **The camera takes in the ghosts.** `BenchView.standing` includes a
    placed robot that is ghosted as well as one shown; framing only the
    first robot shown cropped every other ghost.
  - **A tile has no ghost.** `RobotView` shows only once the robot is whole;
    the ghost is on a bench.
- **Measuring a robot's reach must not move it.** `RobotModel.measure()` puts
  the robot through the poses of `REACH` to find the box a camera keeps in
  view, and puts it back where it was before returning. Left in the last of
  them, every arriving part showed the robot snapped into a stretch for a
  frame or two.
- **The bench's camera never jumps.** When what it has to take in changes (a
  robot shown, moved or gone, a new orbit) `BenchView.frame()` starts a
  reframe: the camera goes from where it is to where the orbit has it, over
  a time set by how far that is, begun again from the current place if
  something changes under way. Only the view's own rectangle changing puts
  it there at once (a window being dragged must not lag).
- **The screen goes from one arrangement of the tree to another; it never
  jumps.** `layout/motion.ts` (`Assembly`) keeps every component between the
  rectangle it had and the one it is going to; one that was not there grows
  into its place from its middle, one that is gone is left out at once and the
  rest take up its room as they travel. `ConsoleModel.compose` turns the
  assembly when the tree's settled rectangles change, jumps when the window's
  size changes (a window being dragged must follow edge for edge), and builds
  the scene from `assembly.at(now)` through `SceneInput.placement`. The scene
  draws the rectangles it is shown and decides how much fits (how many traces)
  from where the component is going, so nothing is dropped and taken back on
  the way. While the assembly moves, the console builds a scene at the
  display's rate instead of thirty times a second (`model.assembling`).
- **A picture of a live window is never clipped, and never scaled to CSS
  pixels.** Playwright's `clip` and `scale: 'css'` make the browser draw each
  picture under a temporary device emulation, and that frame flashes on the
  real window: the page shrunk into the top-left quarter, as many times a
  second as pictures are taken. Nothing in the page sees it (no resize, the
  scale factor constant), so it cost an evening of looking for a redraw bug in
  the HUD that was never there. Take the whole window at the display's scale,
  as `scripts/look-station.mjs` does, and crop and reduce afterwards.
- **The agent link is HTTP on this machine, behind a token, and on unless the
  app is started with `COCKPIT_AGENT=0`.** `electron/agent.ts` answers
  `POST /rpc` with `{ method, params, site?, atMs? }`, streams events on `GET /events`,
  speaks MCP on `POST /mcp`, and serves the guide at `GET /agent/<token>`
  (or `/agent` with the Bearer header): Markdown written by `agent-guide.ts`
  from `METHODS`, `INSTRUCTIONS` and `resourcesOf()`, so it says what the
  console answers. Without the token it says there is nothing there (404), and
  a request that names a page (`Origin`) is refused: the link is for programs,
  and a page that reached it would be a rebinding attack. The token is random,
  made once and kept in `agent.token` in the user data (mode 0600), never
  written to the console's log; the console's own Agent card shows the guide
  URL, which carries it, to the person at the screen to paste into a coding
  agent (`scripts/agent.mjs mcp-config` writes it too). The port is 47632
  where it is free, any free one otherwise. Both stay the same from one run to
  the next because a client's configuration quotes them and cannot read a
  file. A port taken as the link starts is waited for (`PORT_WAIT_MS`, five
  seconds) before any other is taken: most often the last console, or a test's,
  is still closing, and a console that at once stood elsewhere was out of
  reach of its clients for that whole run. `agent.json` (mode 0600) is written
  afresh at every start and removed at close: the address, the token, the
  guide URL, and the MCP entry. The link decides nothing: it carries a call to
  the renderer over two IPC channels and the answer back. The preload exposes
  `cockpit.agent` only where the main process put `--cockpit-agent` in the
  page's arguments, and keeps calls that arrive before the console listens;
  it exposes `onAgentLink` always, replaying the last state, which the main
  process sends as the link starts, comes up or fails. Calls are answered from
  `App.svelte` (`attachAgentLink(agentWorld(model))`), not from the console
  component, so a call that arrives while only the first screen is shown is
  answered; `ConsoleModel.viewport` is the canvas size an agent's layout calls
  see. They are answered by `src/agent/methods.ts`, which is pure: it reads a
  station, a window, a layout and the way back (`restore`) through `World`, and every
  call is answered, also when answering throws (`src/agent/link.ts`).
  Views and cameras answer through `src/agent/views.ts`: `views.list`,
  `views.camera`, `views.view` and `views.remove` arrange a site's named
  cameras and which camera each bench view looks through, and
  `views.visibility` asks the HUD (through `ConsoleModel.visibility`) what an
  orbit keeps in frame. `views.camera` with no camera named gives its orbit to
  the camera the site's first bench view looks through (`main`, unless that
  view was pointed at another); `bench.orbit`, which was a second way to say
  that, is gone. `views.view` refuses a frustum that is no view, no view
  camera and no station camera the bench draws (`frustumWrong`), with why: a
  station camera's label was taken and nothing came of it. A station camera
  the bench draws has a frustum (`BenchView.stationFrustum`), from where it
  is drawn, turned as it is, in its own colour. What it takes in is
  `src/bench/field.ts`: nothing a station sends says a camera's angle, so it
  is 60° across, assumed, and the shape of its frames (4:3 before it has
  shown one); the receipt says it, and that it was assumed, since a cone
  drawn to a guessed angle looks no less sure than a measured one.
  `views.camera` with `through` stands a view camera at a station camera
  (`ViewCamera.through`, by its key): the scene passes it on only where the
  camera is on the bench, and `BenchView` puts its camera at the station
  camera's lens every frame, turned as it is, wide enough to show all of
  its picture, with the station camera's own body left undrawn. Its orbit
  is kept unwalked; an orbit or a shot said again walks it, and so does
  the view while the camera's robot is not drawn yet. `views.visibility`
  says `through` only where the view did stand at the camera, so that the
  one is told from the other.
  `layout.options` and `layout.place` still take any name. A picture of one view is the picture of its panel, as of any
  panel: `screenshot` with a `panel`, which is MCP-only (the rule on the
  MCP server showing the screen says how).
  `sites.add` and `sites.remove` are how an agent attaches a station or takes
  a site out; neither sends a command to a station. Servo motion is the one
  command the console sends: `src/bench/motion.ts` holds the bounds and the
  move, `src/agent/servos.ts` parses `servos.list`, `servos.move`,
  `servos.pose` and `servos.release` and checks the site's permission, and
  `src/agent/link.ts` awaits them because a move waits for a joint. The Motion drawer sets
  `SiteModel.motionAllowed`; it is off at every start, off again whenever the
  station leaves `connected`, and gates both move and release. A move writes
  speed, acceleration and torque limit, then the measured pose as the goal
  (on this firmware a goal write also arms the servo), checks the joint did
  not jump, moves at most 64 ticks inside the calibrated range, watches
  current, temperature, voltage, status and direction, nudges out the
  shortfall to within `settleTicks` (1), and leaves the joint holding; release writes the measured pose
  and switches torque off. **Several joints move as one gesture.**
  `servos.pose` (`movePoses`) takes joints of one bus through up to
  `mostPoses` (12) poses, none more than `mostTicks` from the last for any
  joint, arms them all at their measured poses, and gives each pose about the
  time the chain's longest step takes at the speed asked (`paceOf`): poses
  spaced closer at a gesture's ends go slower, and the gesture eases in and
  out, where every pose at full speed started and stopped it at full speed.
  In each pose the joint that goes furthest goes at the pose's speed and the
  others a share, so that they arrive together. One step at a time a lamp moved like stop-motion: each
  call armed, travelled, waited three frames to call the joint still and held
  it, about four seconds a step. A joint going on the same way is handed its
  next mark once within `throughTicks` (12) of this one, so the chain flows;
  one that turns back waits until it is at rest, since a turn mid-stride at
  speed 150 carries it past where it began and the wrong-way guard stops it.
  So no joint is ever asked for more than `mostTicks` and `throughTicks`
  beyond where it was last seen. Each joint is watched as one move's is, a
  joint that stays in a pose may not be pushed off it, and whatever stops one
  stops them all where they are; a joint still free is left free, since a
  goal write would arm it. As it watches, the chain keeps the fewest and the
  most ticks each joint was read at (`PosedJoint.least` and `most`, beside
  `from` and `settled`), and the answer and its receipt say them where the
  joint went past its two ends by more than `toleranceTicks` (`wentFurther`
  in `agent/names.ts`): a twelve-pose chain whose base went 15 degrees and
  came back was answered by its ends alone, "stayed at 2048 ticks". A joint
  stayed only where it was never read past them. The console waits for a call's answer 15 s, for
  `servos.move` 30, for `servos.pose` 150 and for `console.wait` the time it
  was asked to last and 5 s more (`answerMsOf`, over HTTP and MCP alike): six poses on the lamp ran past 15 s and the agent was told the
  console had not answered while the joints went on, and twelve poses that
  each wait out `settleMs` take some 125 s. **A joint is judged at rest on
  frames, not polls.**
  A real station reports two to four times a second and the move polls ten:
  the same frame read four times was taken for a joint that had stopped,
  before it had begun to move, and the nudge asked for the whole step again
  beyond the mark: on the lamp a move of 16 ticks was sent a goal 16 past its
  mark, and one of 48 a goal 48 past it. Now a joint is at rest when it reads the same on three frames
  not seen before, all after the step could have been travelled (`travelMs`,
  from the speed and acceleration asked for), and each nudge adds at most six
  ticks to the goal before it. A joint is nudged until it is within
  `settleTicks` (1) of its mark, `nudgeLimit` (3) times at most, and is at its
  mark on frames only within that tick: a few ticks short is a stop the still
  frames find. Within `toleranceTicks` (4) is still a move that arrived once
  the nudges are spent, or once the call's time runs out on one. On the real
  bench every move stopped three or four ticks short, inside the tolerance
  that then also ended the nudging, and none was nudged: the lamp, put back
  where it stood after each of three agents' runs, stood 12 ticks further
  forward at the end. The test double reports a frame every 20 ms
  with a servo slow to start (`paced`), as a real one does. **A single
  reading may be a misread.** The lamp's bus read a servo at 34 C as 53, 57
  and 62 C, one frame each (the station's own recording has them too, so they
  are not the console's), and a frame now and then came 1.5 s late: each
  stopped a move. Temperature and voltage now stop a move only when
  `confirmFrames` (2) fresh frames in a row say so, and nothing is concluded
  on a frame that may be a misread; a station whose frames are late is
  waited for up to `quietMs` (3 s). Current, status and position still stop
  a move at the first frame, and motion turned off stops it at once. The
  check before a move still refuses on one reading, which costs nothing but
  asking again. `servos.list` in full keeps the station's own connection
  (`station`) apart from the freshness of its readings (`readings`, with
  `frameAgeMs` behind it), reports `goal: null` while torque is off because the
  goal register is stale then, and gives each motor the voltage floor the move
  uses: its own configured minimum where that is higher, otherwise 4.5 V on a
  5 V leader bus and 11 V on a 12 V one. A servo configured for 13 V or more
  keeps the 12 V floor even if its bus has sagged below 9 V, so a dying 12 V
  bus is not mistaken for a leader. The station-client gained
  `StationClient.enqueue` and exports `commands`; the console derives
  `/commands` from the live `st3215/inference` queue. `bench/servo.ts` now
  reads Moving at `0x42` and Status at `0x41`, as the driver's register map
  does, not the goal-speed byte or the byte before. History is read through
  `src/agent/signals.ts`, so an agent finds when something happened without a
  picture: `signals.history` reads what up to eight signals were over a stretch
  of a site's recording (by moments on the console's clock, by frames, or as
  `ago`, seconds before now counted as `sites.seek` counts them, read from
  then until now) and says each one's first and
  last change and, in full, its samples and largest changes, each change
  between two moments and two frames; reading a change's frames again until they neighbour
  (`framesApart` 1) finds it to a frame. `readPlan` sets a stretch's samples
  exactly `step` frames apart, ending on its last frame where the recording
  allows: `sampleIndex` alone stops short of `to` where the span is no multiple
  of the count, and a moment's frame through `timeToId` is only near, so
  narrowing by moments alone could step past a change; and the console
  measures the station's clock again as it runs, so on the real bench two
  reads a few seconds apart told the same frame some 115 ms apart: frames are
  the record, moments only say it. Reads go one at a time per site
  (`oneAtATime`). Samples are 30 by default and 60 at most, measured on a
  real bench (a day recorded, some 1 100 frames a second): the index
  sampled is the cheap half (0.3 to 1.9 s for 30 to 120 samples, strided or
  by points), each queue's payloads the dear one (30 close together some
  1.5 s, 120 spread over six minutes 12 s, and one the station no longer
  keeps 200 ms to be refused), so through the console 30 samples took 1 to
  6 s and 60 took 7 to 9 s, against the 15 s an
  answer is waited for; 120 took 13 s and a first try at 240 ran past it.
  Even so a read now and then took past 15 s, for no cause found (the
  timeline's own minute-by-minute read was ruled out by sixty reads in a
  row): it goes on, as the station walks it through whoever waits, and the
  same call asked again within a minute is answered from it (`keptRead`)
  rather than read twice. **A station keeps a queue for less time than its
  index:** the bench kept `st3215/inference` for its last five or six minutes
  while its index ran the whole day, so a servo's history is minutes deep
  there, and a read of the day held it in one sample of 29. A sample is null
  where its entry is gone, and `recorded` says how many samples hold a signal
  and the empty one before the first (`beganAfter`), from whose frame the
  agent reads on; said as "in every sample", one sample in 119 was told as a
  day. `signals.pin` and `signals.unpin` change the lanes of the
  site's `signals` component (`session.pin`, at most `MAX_LANES`), and
  `console.describe` in full lists them; a signal is named by its id, by the name
  its lane shows, or a servo's reading by robot and joint or by bus and
  motor. **A site's lanes are the
  console's own choice or as said, and that is a state**
  (`StationSession.lanesAutomatic`): the console's from the start, said
  once a person or an agent pins or unpins one, and the console's again
  where they are left to it (`lanesToConsole`, which `signals.unpin` with
  no signal named calls): it chooses anew at once where it has seen
  `AUTO_PIN_AFTER_FRAMES` frames, and otherwise at the frame it has.
  `console.describe` in full says which, as `lanesAutomatic`. A lane pinned
  where they were the console's leaves its lanes beside the new one, as
  said; `signals.pin` says so in its receipt (`only` shows the named alone),
  since an agent that pins one lane would otherwise not know the others stay.
  They were automatic
  once only, at the 30th frame of a station nobody had pinned a lane of,
  and nothing led back. `scripts/agent.mjs` calls
  the link from a terminal; `e2e/electron.spec.ts` drives a rearrangement
  through it, attaches the first station from the empty screen through it,
  and samples the screen every frame to see it travel. A layout is not kept
  from one run to the next yet.
- **An agent names things in the bench's words, and an angle is the
  description's.** `src/agent/names.ts` turns what a call says into what the
  console works with: a robot by its label or its key (`robotNamed`), a joint
  by its name in the robot's description or its number counted from 1 at the
  base (`jointNamed`), a link by its name (`linkNamed`), a station camera by
  its label or its key (`stationCameraNamed`), a servo's reading by robot,
  joint and field (`readingNamed`), and what the points of an orbit look at
  (`targetsNamed`). Every form a call took before goes on resolving. A name
  is matched exactly, and failing that without regard to case; a key is one
  thing's own and is looked for first; text is a name and a number is a
  count, except in a pose of `servos.pose`, where a key of digits is a
  motor's id as it always was. A servo that drives several joints is named
  by the first. A robot the console has no description of has no joint
  names, no links, no angle and no direction: it is worked by numbers,
  motors and ticks, and the refusal says so.
  **Names are resolved in the agent's half, before anything else sees the
  call.** `servos.move`, `servos.pose` and `servos.release` find their servo
  in `servoNamed` (`agent/servos.ts`); `signals.pin`, `signals.unpin` and
  `signals.history` in `signalNamed`, one servo's reading also among the
  call's own fields (`namesIn`); `views.camera` through `targetsNamed`; the
  verbs of the bench through `operationOf` (`agent/bench.ts`), which finds
  a thing, robot or station camera alike, with `thingNamed`, against the
  bench as it stood before the call; the verbs of the tree through `editOf`
  (`agent/layout.ts`), which finds a panel with `panelCalled` as a picture
  does; and `layout.set` and what a verb of the tree brings through
  `componentsNamed` (`agent/methods.ts`), for the key of a component placed
  by a robot or a station camera. The bench, the tree
  and the motion go on taking keys, motor ids and ticks: nothing below
  `src/agent` was taught a label. What a call names is found before Motion
  is asked for, so a joint that is not there is said so whether or not a
  person has allowed motion. A new argument is a name or a number among the
  call's own fields: never a nested object, and never a choice between
  shapes. Left as they were: the `options.orbit` of a bench component
  inside a tree, and the `bus` of a part of `component.define`, take keys.
  **Answers say the names back.** `nameFor` gives a robot or a station
  camera its label where no other of its site has the same, and its key
  where one has, either of which a call takes: in a change (`benchChanged`,
  given the names by `SiteModel.logTo`; a servo's motion, `noteMotion`) and
  as `robot` in what `servos.move`, `servos.pose` and `servos.release`
  answer, where `joint` is the joint's name, or its number where it has
  none. `servos.list` in full keeps `robot` (the key) and `joint` (the number) and
  adds `name`, the bus's `label`, `byDescription` and `turns`. A lane is
  shown by `signalLabel` ("Lamp shoulder", "Lamp shoulder · current"), and
  the session keeps the one way it is said (`StationSession.labelOf`,
  `nameOf`): the lane, the row of the Signals list and its filter, the
  lanes `console.describe` gives, and the sentence of a change of lanes
  (`lanesSaid`, `putBackSaid`), whose `lanes` stay the signals' ids. A part
  of a kind made on the way names a servo's row itself, by motor and
  register (`hud/components.ts`), and is no lane.
  **What names and degrees need is kept where the link can reach it.**
  `ServoWorld.robots()` answers the robots as the bench resolved them, each
  with the joints of its description (`SiteModel.describedJoints`, kept on
  `RobotEntry.joints` when a console reads the description to draw the
  robot). Nothing reads a description for the link alone: until a console
  has drawn a robot, a joint has its name and its direction, which are the
  console's own (`RobotDevice`), and no angle, and an answer says why.
  **Degrees are in `src/bench/degrees.ts`.** A step is the servo's, 4,096
  ticks a turn (`TICKS_A_TURN`, in `bench/servo.ts`), and only its sign is
  the description's: more degrees are toward the joint's upper limit, which
  is fewer ticks where the joint is mirrored. An angle is not measured: it
  is where the servo sits in its calibrated range, laid over the joint's
  range in the description, the angle the joint is drawn at, and whatever
  says one says "by the description" (`byDescription` in an answer). So a
  step of ten degrees need not move the said angle by ten. An angle outside
  the joint's range is refused, never taken to the nearer end; a servo with
  no calibrated range, a joint that slides and a description not yet read
  have no angle. Degrees are made ticks in `moveAsked` and, for a chain said
  in `posesDeg`, in `posesInTicks`, before the motion sees the call: `bench/motion.ts` takes a bus, a motor and ticks, and its
  caps and its guard see nothing of how the call was said. A chain may be
  said as `stepsDeg` too (`posesOfSteps`): each joint's step in degrees from
  where it stands as the call begins, never from the pose before, so out
  and back is 5 then 0. Every agent on the real bench worked "5°" into
  ticks by hand and spaced a twelve-pose chain itself. A pose further from
  the last than the motion takes is refused there in the words it was said
  in, its pose, joint and step in degrees, against `MOTION.mostTicks`; the
  console spaces nothing and sets no far goal. `servos.list` says beside
  "more ticks" which way more degrees go: "and degrees", or "(fewer
  degrees)" where the servo is mirrored, which alone a summary says. In an answer a
  number of degrees is given to a thousandth, which is finer than a tick, so
  that said back it is the same ticks; in words it is to a tenth. Do not add
  a second way to turn ticks into degrees, and do not say a bound of the
  motion in degrees. `signals.history` gives a joint's position in degrees
  beside its ticks by the same laying (`anglesFor`), every value and sample.
  **Which way a joint goes is said on the bench.** `jointTurnings`
  (`bench/frames.ts`) takes each joint's axis from the frames `linkFrames`
  walks at the pose the robot is drawn in, turned the other way where the
  joint is mirrored, and the reach from the joint to the last link it
  carries; the axis crossed with that reach is the way that link starts to
  go with more ticks (`frames.test.ts` checks it by nudging each joint both
  ways and walking the frames again). It is said in the robot's own
  directions (x its left, y its up, z the way it faces): a joint whose axis
  is about the robot's up turns what it carries to its left or right,
  counterclockwise or clockwise seen from above; any other tips the last
  link it carries the way that link's end goes, by its largest parts ("tip
  the head back and a little up"), or, where the end is on the axis, turns
  it with the side that faces up going one way. It is said for the pose the
  robot is drawn in now, and so in `servos.list` with "from where it stands
  now". "Toward its upper limit" told an agent nothing of the bench: it read
  two full bench descriptions, worked the frames by hand, probed each joint
  by two degrees and still guessed which way was left. A summary says it in
  fewer words (`brief`: "turn it right"), without the range, and says
  once at a robot's head that every joint holds or is free, to stay under
  2,000 characters. `placedFacing` says which way a placed camera looks, in
  the bench's words and in a robot's, by the same frames.
- **A robot has a point, and a goal is planned before it is moved.** A
  robot's device may name its point (`RobotDevice.point`: a link and an
  axis of it, with the word for what goes along it; the Lamp's is its head's
  -z, its light). `servos.list` gives a line a robot of where the point is
  and where it points, and with `towardX`, `towardY`, `towardZ` how far a
  place is and how many degrees the axis is off it (`pointLine` in
  `agent/plan.ts`, from `linksAtPose` in `bench/frames.ts`, which stands the
  robot once and walks its links at any pose). `servos.plan` takes one goal
  (a place or a step for the point, a place to aim at or the aim kept, a
  pose in degrees, or the pose after a change by its number) and answers a
  chain of poses in degrees and ticks, with how near it keeps, each joint's
  steps, the joints near a limit and where the point ends; it moves
  nothing; `servos.pose` moves it by its number (`plan`).
  The solver is `bench/reach.ts`: damped least squares from where the
  servos read, inside the description's limits and the calibrated range
  less the 8-tick margin, with a cost for moving and for nearing a limit; a
  straight line is walked in steps of at most 5 mm and halved where a joint
  would go more than 2 degrees, each pose found from the one before so the
  arm keeps its shape, and checked between poses as the joints move. Two
  agents on the real lamp with this in a kit moved each goal in one chain
  and read its plan first; the readings on the way out of a 2.5 cm line at
  full stretch stood 2.3 and 2.8 mm off where the plan said 0.2: the servos
  stop two to five ticks short of a pose where a joint turns back, until the
  next pose is sent. So a plan says how far four ticks on every joint move
  its point (`settleM`), and calls itself the description's arithmetic. The
  poses a robot stood in after each change are kept (`keepMoved`, the latest
  500 of a robot; the latest 50 plans), so `asAt` can name them.
- **A move takes a plan, and says where the point went.** `servos.pose`
  takes `plan`, a plan's number, as a fourth way to say its chain; the plan
  names its robot. It is refused once any joint stands more than 3 ticks
  from where it stood when the plan was made, with the change that moved it
  (`planSent` in `agent/plan.ts`), and nothing moves. A plan of more than 12
  poses goes as several chains of `movePoses`, one after another, standing
  still between two: the motion's cap of 12 a chain stays; at most 36 poses
  a call, so the move is answered within the 150 s the console waits for
  it. While it moves, `PosesAsked.watch` is shown every new frame (it judges
  nothing), and the robot's ticks are kept; after it, each frame's point is
  measured against the plan's way (`wayThrough`, `offWayOn` in
  `bench/reach.ts`), going on past the way's end along it not counted, and
  the last against the way's end (`againstEnd`: how far, past or short of
  it along the way, and to the side); the answer and the receipt say both
  (`way.offM`, `way.end`, `readings`) and how many times it stood still
  between chains. One number for both misled an agent on the real lamp:
  servos that settle a few ticks short left the head 3.3 mm past a line's
  end and 0.2 mm off it, read as "3.3 mm off the way", and the line was
  scored failed. Every `servos.pose` of a robot with a point ends with the point's
  line. The answer is a move's, not a read's: four lines (the move; each
  joint's angles from and to, with the ticks it settled at; the plan's way;
  the point), and beside them its poses in the shape a pose is said in, each
  joint by name to its ticks (`from`, `asked`, `settled`, `settledDeg`,
  `wentFurther`); a servo's registers are `servos.list`'s. With every joint's
  registers and two sentences a joint it ran 6,200 characters, and agents
  cut it with `grep`; it is about 2,600. Two agents on the real lamp with rules 8 and 9 alone (each chain
  typed back as `posesDeg`) made 24 and 29 calls and wrote 26k and 31k
  tokens for five problems where a kit that moved plans by number made 17
  and 18 and wrote 21k: typing chains back, digging them out of a 4,000
  character answer, and a `servos.list` after every move. With `plan` and
  the shorter answer they made 19 and 21 calls and wrote 22k and 21k.
  Count calls and output, not seconds: the same kit run again two hours
  later took 194 s where it had taken 137 and 151, with the same work; the
  model was slower between calls and the servos slower to settle. The station keeps
  only the last few minutes of its recording, so a move's way is read as it
  happens, not after.
- **Every change to what the console shows is numbered, where it is made.**
  `ChangeLog` (`src/console/changes.ts`, a plain module) counts changes from
  1, 0 being the console as found, and keeps the latest 500 (`since` says
  which older ones are gone). A change is `{ change, by, atMs, doneAtMs,
  changed }`: `by` is `agent`, `person` or `station`, and `changed` names
  each thing altered in the words a read names it by, with one sentence of
  what became of it (`changed.ts` writes them for a tree, a bench, a site's lanes and
  an orbit). A tree is compared as the screen takes it (`treeTaken`): a bench
  view that names no camera looks through its own, and a tree an agent sets
  comes back with that camera named, so naming it is no change, and two
  trees that show the same screen are none at all: a weight of one, no least
  size and the default gap are what is left unsaid, and a node alone in its
  split, or the whole screen, has no share. Compared as written, the
  first rearrangement of a default screen said of every bench view that its
  options had changed. A panel on both screens is said once, with its
  options said anew, where it moved, and its share and least size with what
  they were. It moved where it stands elsewhere among the others
  (`movedOf`): the panels' order in rows and columns is compared without
  their room (`shapeOf`, a split of one is its child and one inside a split
  of its own way is part of it), and the moved are the fewest that, taken
  out of both, leave the rest alike, every panel of each smallest set that
  does (two that swapped both moved). A panel beside one placed or taken off
  did not move. Where that search passes `MOST_TRIED` sets, a panel moved
  whose neighbours changed. The words say what it now stands beside in its
  own row or column, and the site whose part of the screen it is in where
  that is another's: "the panels are arranged anew" answered a tree that put
  a site's thermal panel into another site's row. Only a change to a split's
  own room is still said so. It is recorded by the model's own mutators, never by the agent
  link, so a person's drag is logged as an agent's call is: `setLayout`,
  `putKind` (which `defineKind` ends in), `removeKind`, `connectSite` and
  `removeSite` in `model.svelte.ts`; the bench (`Bench.onChange`), the lanes
  (`StationSession.onLanes`), the timeline (`Timeline.onChange`), the view
  cameras and Motion in `site.svelte.ts` (`logTo`). A change is a person's
  unless said otherwise; what a station's connection did says
  `by: 'station'` (Motion withdrawn as it drops, the lanes pinned from its
  first frames); an agent's method runs inside `asAgent`, which gathers
  everything it altered into one change (`together`). What the console
  opens on (`?layout=`, `?station=`) is change 0 (`asFound`). `doneAtMs` is
  `atMs` plus the glides whose length is known as the change is made: the
  panels' travel (`turnMs`), the robots' glide (`benchGlideMs`), a camera's
  `travel` to the first point of an orbit set on a view already shown. The
  bench camera taking in a changed bench is not in it: how far it goes is
  known only once the robots stand, and `console.wait` waits for it by the
  screen's own word. A servo move by an agent is logged as it ends
  (`noteMotion` in `agent/servos.ts`), with `atMs` when it began; one that
  wrote nothing is no change. A continuous gesture is a run (`how.run`: a
  drag along a timeline): each change of it within a second takes the place
  of the one before, the numbers still counting, or 500 would hold a few
  seconds of dragging; one asked for a moment ahead keeps its place. A read
  is never a change. A new mutator records its
  change where it mutates, or the log, the receipts and `drawn` are wrong
  together.
- **The arrangement is kept as it stood after each change.** What a person
  or an agent arranges is one value (`Arrangement` in
  `console/arrangement.ts`): the tree as said (null for the default), the
  kinds defined on the way, and for each site what was said of its bench
  (`BenchConfig`), its view cameras, its lanes (automatic, or the ids in
  order) and its timeline (following, or its window and cursor). The model
  takes one as each change is logged (`ChangeLog.onMade`) and keeps it by
  the change's number for as long as the log keeps the change
  (`arrangementAfter`); 0 is the console as found and is kept for the run.
  Keeping one is keeping references: a tree, a kind, a bench's
  configuration, a camera and the map of a site's cameras are each replaced
  whole when they change and never altered in place, so no later change
  reaches into one kept. The lanes are copied out of the session's state
  and the timeline's numbers read into a value of their own. **Alter one of
  those values in place and every arrangement kept is wrong at once.** Not
  in it, and never put back: which sites are attached, Motion, where a
  servo is, the window's size. Two things alter the arrangement without
  being a change, and both are told to the model: the console put as it
  opens (`asFound` ends in `onFound`, and the arrangement at the latest
  change is taken again), and a bench reading the configuration kept for it
  when its station first shows what is on it (`Bench.onLoaded`: every
  arrangement kept of that site that holds what the bench had until then
  holds what it read instead, or going back to "as found" would unsay what
  was said of the bench in another run). A site is told from one of the
  same id attached later by `attach`, the count of its attaching.
- **Going back is `ConsoleModel.restore(to)`, and it is a change.**
  `console.restore { to }` is the one way back the link has. It compares
  the arrangement now with the one kept after change `to`, part by part
  (`differing`: the tree, each kind, and of each site both have its bench,
  each camera, its lanes and its timeline), and puts each part that differs
  back through the model's own mutators (`putBack`), so the screen, the
  kept files and the log follow as for any change: the tree as it was kept
  and not normalized again, a kind by `putKind` or `removeKind`, a bench
  whole by `Bench.put`, a camera by `setViewCamera` or `removeViewCamera`,
  the lanes by `lanesToConsole` or `setLanes`, the timeline by
  `Timeline.show`. Kinds and cameras the tree names go before the tree and
  those it no longer names after it (`inOrder`). All of it is one change
  (`together`), an agent's when the link asked for it. Each part is said
  once, in the restore's own words (`ChangeLog.saidAs` takes the entries
  the mutators logged and puts `putBackSaid` in their place): that it is
  back, and whose change that was. Whose it was is worked out from the
  arrangements kept, never from what a change said of itself
  (`alteredSince`: each is compared with the one before it, and a change
  after which the part is not as before is one that altered it). Changes
  the log has dropped cannot be named: the model keeps the arrangement of
  the newest one dropped (`droppedLast`) only to see that a part was
  altered before the earliest kept, and such a part says "changes no longer
  kept" (`unkept`). It refuses a number not made yet and one the log no
  longer keeps (dropped, or replaced by the next of its run), and says
  which is. It puts a person's changes back as an agent's and says so;
  whether it should refuse over them is to be settled in a trial, and
  `restoreRefused` in `console/arrangement.ts` is where a refusal goes: it
  is asked before anything is put back and answers null. Sites attached or
  taken out since are left, and said by id in `warnings`
  (`sitesLeftSaid`). The console as found holds only the sites it opened
  on (`--station`, or the ones kept from the last run): a station attached
  from the form or by `sites.add` came after it, so `restore(0)` leaves
  what was said of that site as it is, and an agent that wants the screen
  as it found it goes back to the change its first answer's `console`
  gave; the guide says so, and the MCP test in `e2e/electron.spec.ts` does
  both. **A new thing a person or an agent can arrange goes
  into `Arrangement`, `Part`, `partIn`, `partsBetween`, `putBack` and
  `putBackSaid`**, or going back leaves it where it is and says nothing.
  There is no undo beside it, for an agent or a person: the link had
  `layout.undo`, `layout.redo`, `bench.undo` and `bench.redo`, nothing on
  the screen ever called them, and they went with what only they needed
  (`History`, `ConsoleModel.undoLayout`, `Bench.undo`). The Edit menu's
  Undo and Redo (`electron/main.ts`) are Electron's own, for a text field.
  If a person at the screen is given a way back, it is `restore` too.
- **A change answers with its receipt, and every answer says when it is.**
  A method that changes something answers `{ receipt, words }`
  (`receiptAnswer`): the change as logged, and nothing of the state after,
  which is read with a read; `problems` and `warnings` stay, since no read
  gives them. A call that changed nothing answers no receipt and says so.
  Servo calls keep their fields and gain `receipt`. Every answer, a refusal
  too, carries `console: { nowMs, change, drawn }` on its envelope, beside
  `result` or `error` (`ConsoleStamp` in `shared/console-stamp.ts`,
  `stamped` in `agent/methods.ts`); the MCP server puts it in the JSON of
  the tool's text (`textOf`). `drawn` is the renderer's word, not a guess:
  `Console.svelte` sends each scene with the number of the latest change
  (`hud.render(scene, model.changes.latest)`), the renderer says which
  change the scene it has just drawn was built at (`onDrawn`, the `drawn`
  event), and the model keeps it (`noteDrawn`). Where `drawn` is behind
  `change` the answer's words say so (`behindSaid`), and a picture's caption
  says which change it shows and when its frame was drawn (`pictureSaid` in
  `electron/mcp.ts`). `console.changes` lists the changes after one, a line
  each (`changeLine`).
- **Every read is narrowed the same way, and what is wrong is one list.**
  `console.describe`, `servos.list`, `bench.describe`, `signals.history`,
  `library.list` and `layout.get` take `site` (beside the call), `robot`,
  `joint` and `detail` where they can use them, `bench.describe` a `link`
  and `console.describe` a `camera` (`scopeAsked` in `src/agent/reads.ts`): a scope that
  names nothing is refused with what there is, and one a read cannot use as
  an argument it does not take. `summary`, which is answered where no detail
  is said, is a few lines of words that end with what is wrong in what was
  read, and beside them only what a next call names; `problems` is only what
  is wrong; `full` is the answer as it was before a read could be narrowed,
  and a test of a read's fields asks for it. A summary's JSON is a subset of
  full's fields under the same names, never a second vocabulary, and the MCP
  server prints a problem's sentence once, in the words (`textOf`). The MCP
  resources stay the full answers.
  What is wrong is gathered in `src/agent/problems.ts`, a plain module, from
  judgements the console already makes: the session's `status` and `fresh`,
  `motorTroubles` (what a move is refused for, in `bench/motion.ts`), the
  bench's notes of level warn and error and what was wrong in its kept
  configuration, `SiteModel.robotWaiting`, a camera's stream and place, a
  `Panel`'s `empty`, a site the tree places nowhere. No threshold is kept
  there: a new judgement belongs where the console judges, and the list says
  it. Each problem names what it is about as a read names it (`site`, and
  `robot`, `joint`, `camera` or `panel`), under `wrong` (`problems` is what a
  call could not do), and a narrower read answers the same list narrowed
  (`narrowed`) with how many more things are wrong outside it. A new read
  takes its narrowing from `scopeAsked` and its last words from `wrongIn`.
  A panel that shows less than it holds is one of those problems
  (`Panel.short`, judged in `src/console/panels.ts` with the tree placed at
  rest in the window): one smaller than its kind's least size, said with
  both sizes, since a row given to many panels squeezes one past what its
  kind is drawn at; and a `signals` panel too low to draw all its lanes,
  said with the lanes left out and the height they need at its width
  (`laneHeightFor`). A change that leaves a panel so names it in its
  receipt (`ChangeLog.followedBy` in `asAgent`), so the agent that made it
  learns at once rather than at its next read.
  One fact is never only in a full read: the agents on the real bench read
  30,000 characters for a thermal camera's hottest reading and 19,500 for a
  gripper's frame, and cut the answers short. So `console.describe` takes
  `camera` in place of a robot (the site's line and that camera's; in full,
  that camera alone), and its camera line says what a thermal picture
  measures, least to most and the centre in °C (`celsiusSaid`, the same
  words a thermal panel's picture has in its caption), or "no temperatures:
  not calibrated". `bench.describe` takes `link` with its robot: that link's
  frame in five lines, its axes in the bench's words and the robot's
  (`linkFrameOf`); a robot's summary names its links in one line, since
  their names are what that read takes.
  `bench.describe` in full says where each link of a drawn robot is and
  where its axes point on the bench (`src/bench/frames.ts`). The joints are
  walked there with the functions the view poses a robot by (`driveOf`,
  `localFrame`), so the frames told are the frames drawn; `forwardKinematics`
  in `robot/pose.ts` is not used for it, since it composes a link's turn
  before its parent's, which holds only one turned joint deep. The sizes are
  held by `src/agent/sample.test.ts` on two rich mock stations: a summary
  under 2,000 characters as an agent reads it over MCP, and the problems of
  a bench that is well under 200. A summary of history is of one signal at
  that size: each further signal adds its sentence and its values beside it,
  about 1,200 characters. `e2e/electron.spec.ts` reads the narrowed reads
  from the built app: the console at its three levels, one robot's and one
  joint's servos, an arm's link frames, the last seconds of a joint, a tile
  that shows nothing, and the two-site bench's own problems.
- **The MCP server is written by hand, and the main process has no
  dependencies.** `electron/mcp.ts` is JSON-RPC 2.0 and the MCP methods
  `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list` and
  `resources/read`, over the Streamable HTTP transport: the official SDK
  would bring a dozen packages into the app. The methods are said once in
  `shared/agent-methods.ts`, which both the renderer and the main process
  read: the main process cannot import `src/`, whose modules import with
  `.ts` extensions. A tool is a method with its dot as an underscore; its
  arguments are the method's parameters, but for `layout_set`, which wraps
  the tree (`{ "tree": … }`), as MCP arguments have to be an object. Each
  verb of the tree and of the bench has a schema of its own, flat, with the
  fields it must have required and no others allowed; a tool the console
  has no more is refused with the verbs that took its place. A tool
  about one site (`SITED`: `console.describe`, `layout.get`, the verbs of the tree, `bench.*`, `sites_remove`, `servos.list`,
  `servos.move`, `servos.pose`, `servos.plan`, `servos.release`, `views.*` and `signals.*`) takes `site` beside its parameters, and
  `callOf` lifts it out to travel beside the call; a tool over several sites
  (`sites_seek`, `sites_live`) takes their ids in its parameters, as a list;
  `sites_add` takes the station's address as its one argument. A method's
  refusal is the tool's error (`isError`), in words. `servos_list`, `servos_plan`,
  `signals_history`, `console_wait` and `console_changes` are read-only by the
  name heuristic; the move, the release and the pins are not. `cockpit://library` is `library.list` in full, with the kinds and the orbit presets; `cockpit://bench` tells every site's bench in full, one call each. The server is
  stateless: it sets no session, answers a POST with `application/json` (a
  batch with an array), answers 202 to what holds only notifications, and
  405 to `GET` and `DELETE`, which the official client expects of a server
  without streams. `MCP-Protocol-Version` is checked after `initialize`; an
  unknown version gets 400. `@modelcontextprotocol/sdk` is a dev dependency
  only: `e2e/electron.spec.ts` connects the official client to the built app
  and works through it, which is the proof that the hand-written server is
  spoken to as the protocol says; `e2e/mcp.test.ts` has the protocol and the
  transport on their own.
- **The MCP server shows the screen.** `screenshot` is the one tool that is
  no method of the renderer's, and `cockpit://screen` the same picture as a
  resource: an agent that arranges a screen has to see it. The picture is
  taken by the main process (`captureScreen` in `electron/main.ts`), with
  `webContents.capturePage()` and no rectangle: whole, at the screen's
  density, by the compositor, whatever state the window is in (minimised,
  the app hidden, behind other windows, wider than the display). That holds
  for the taking of the picture; that the page has drawn what was last
  changed while nobody can see it is the next rule's doing. Only the copy is resized, to the
  window's own size times the `scale` asked for (0.25 to 2); `jpeg` is the
  other format. Nothing about the window is changed for it, which is why
  Playwright's clipping and CSS scaling are never used on the live window
  (they flash): the e2e checks that no `resize` reaches the page and that
  `innerWidth`, `innerHeight` and `devicePixelRatio` stand. `mcp.ts` knows
  only a `Capture` function (the image as base64, its type, its size): the
  link is given one in `AgentLinkOptions.capture`, and without it the tool
  and the resource say there is no window, as a tool's error. `serverInfo`
  is sent as `{ name, version }`, never with the function in it.
- **A picture of one panel is found by what the panel is called, on the
  page.** `screenshot` takes `panel` (and `site`): a name, never a kind and
  a key apart or a rectangle. `src/console/panels.ts` is the one place a
  panel is found from what a call said: as a receipt and the line drawing
  name it (`panelName` in `layout/tree.ts`, the one place a kind and a key
  are joined into a name), then by the title it shows, exactly and failing
  that without regard to case, then by its kind where its site has one. It
  looks in one site, the one named or the first. A title is the one the
  scene writes, read off the scene's own input (`SiteInput`): there is no
  second way of making titles, so a kind that gains a title gains it there.
  What fits two panels is refused with each by its kind and key; whether a
  shared title should resolve some other way is decided in
  `meantBySharedTitle` and nowhere else. The main process cannot read any
  of this, so it asks the page (`PANEL_ASK` in `shared/agent-methods.ts`,
  answered by `src/agent/picture.ts`): that ask is no method and no tool,
  the page answers it beside the methods, and `/rpc` refuses it by name
  without carrying it. The page answers from `ConsoleModel.screen`, which
  the console that draws sets with every scene: each component's rectangle
  in that scene and what each site showed in it. `model.regions` is not
  that: it is replaced only when a site's own parts move. A panel with
  nothing to picture (no rectangle yet, no room, nothing drawn in it, a
  camera with no frame) is refused in words: no picture is a blank one.
- **A station camera's panel is pictured as the frame it shows, copied
  where it is drawn.** The panel's rectangle is small, and the frame is
  not: a picture of a `camera` or a `thermal` panel is the frame at its own
  size. The frames are decoded in the HUD worker and stay there (the camera
  rule): each view keeps what it shows, a `CameraView` the bitmap its
  texture holds and a `ThermalView` the pixels drawn into its texture, in
  its palette. Only when a picture is asked for is that copied into a
  canvas of its own and encoded (`src/hud/frame.ts`), by a `frame` command
  the worker answers with a `frame` event, the image's bytes handed over.
  The copy is drawn before the first wait, since the view closes its bitmap
  at the next frame. Nothing is decoded twice, and nothing crosses a thread
  on a render: this is the one way a camera's picture reaches the main
  thread, one encoded image for each ask. It asks nothing of the renderer, so it is the same with
  WebGPU and WebGL and on the main thread. Do not read a frame back from
  the GPU for this, and do not send frames to the page as they are shown.
  The caption says what the frame is: its size, live or recorded, and the
  station's moment of it (`CameraFrame.localStampMs`, a thermal picture's
  `atMs`).
- **The console draws on where nobody can see its window, while there is a
  link.** An agent is the one user who works while nobody looks. Chromium
  gives the page of a window that is hidden, minimised or, on macOS, wholly
  behind other windows no frames, and lets its timers go once a second. The
  scene loop is `requestAnimationFrame`, so a change made through the link
  was never drawn: the wait for it answered that it was not, a second after
  its time was up (`console.wait` says `done: false` and `change N is not
  drawn yet`, and every answer's `console.drawn` stays behind its `change`);
  `capturePage` still answered, with the screen as it had been, and taking a
  picture let one frame through, so each picture showed what the one before
  it had caused. `electron/main.ts` therefore makes the window with
  `webPreferences.backgroundThrottling: false` while the link is on or
  starting (`drawsUnseen`), and gives the throttling back if the link fails
  to start; with `COCKPIT_AGENT=0` the page rests as any page does. That one
  preference is enough, for the three states and for frames and timers both;
  the page is also told it is visible all the while (`document.visibilityState`).
  The Chromium switches often named beside it are not set, because each was
  tried alone and none does it: `disable-backgrounding-occluded-windows` keeps
  a covered window drawing and not a hidden or minimised one,
  `disable-background-timer-throttling` keeps the timers and no frames,
  `disable-renderer-backgrounding` changes neither. Unseen, the console then
  costs what it costs seen, where a resting page cost a seventh of that: the
  numbers are under "Measurements to keep honest".
  - **Playwright hides this.** It emulates focus on every page it drives
    (`Emulation.setFocusEmulationEnabled`), and Chromium keeps such a page
    drawing as if it were seen: launched through `launch`, a console whose
    window is hidden, minimised or covered never stops, with or without the
    preference. A DevTools session alone does not do that. The e2e for this
    rule starts Electron by hand (`launchUnwatched`), reaches only its main
    process, over Node's inspector, and asks the console through its link.
  - **A window of the app's own covers the console's where it holds a page.**
    On macOS a `BaseWindow` holding a `WebContentsView`, placed over the
    console's window, has its page told it is hidden about a second later; a
    `BaseWindow` holding nothing, or a plain `View`, does not. A
    `BrowserWindow` would as well, but the link asks the first window
    `BrowserWindow.getAllWindows()` gives, which may then be the cover. A
    cover made in the moment a hidden window is shown again may end up under
    it. A window behind another application's is nothing a test can arrange
    without scripting the desktop: that one is checked by hand, and was on
    macOS, with a window of another process laid over the whole of the
    console's. Without the preference a change then made through the link was
    not drawn in ten seconds and the picture showed the screen before it;
    with it the change was drawn and at rest in a third of a second.
- **A thing is where it was said to be, said the same way whatever it is.**
  A robot and a camera each have a `place` (`src/bench/place.ts`): what it is
  on (`"bench"`, or a robot's key), a link of that robot or none, `at`, `up`
  and `front`. Every frame is an origin with y its up and z its front: the
  middle of the bench's floor (x right, z towards the operator), a robot's own
  frame, or a link's frame from its description. What a place leaves out is
  the default: on the bench; at a robot's default spot on the floor, or the
  origin of what it is on; upright and facing +z, or turned with what was said
  the shortest way (`placeOf`; both said, the up is kept and the front squared
  to it). A place is said whole, and null takes it back. `readPlace` refuses
  the form before it (`{ x, z, yaw }`, a camera's height and tilt, `mountedOn`,
  `mount`) with the same place written as it is now, and `parseBench` reads a
  version-1 bench as version 2 the same way (`fromVersion1`): a saved yaw
  becomes a front, model by model alike, so a robot faces where its arm
  reaches rather than where its old base pose turned it. `applyOperations`
  refuses a link the robot has not (where the console knows the robot's
  links: `links` in `robot/identify.ts`, checked against the descriptions by
  `identify.test.ts`), a robot on itself and a ring of robots each on the
  next; `resolveBench` says so of ones kept from before. `bench.describe` says
  where each thing ended up in the words of its frame (`placeWords`), for an
  agent to check against the bench as it really is.
- **A robot's own frame is measured, not taken from a viewer.** Each
  `RobotDevice.stand` says, in its description's frame, where the underside
  of its base is on its first joint's axis (`at`), which way that axis runs
  away from the base (`up`), and which way the arm reaches with its joints in
  the middle of their range (`front`); `RobotModel.root` undoes it, so a
  robot's own frame is y up and z front whatever its URDF says.
  `robot/stand.test.ts` measures each again from the URDF and the meshes.
  The stands replaced the viewer's base pose, which the console applied in
  three.js's Euler order where the viewer means the URDF's: the ElRobot was
  drawn on its side for as long as it did.
- **The bench view hangs each thing in the frame of what it is on.** A robot
  is `at` (its place) over `rise` (what it rises into place by, and what a
  thing on the robot itself hangs from) over `model.root`; `BenchView.frameOf`
  finds the stage, a robot's `rise`, or `model.link(name)`. A robot whose
  frame is not there yet waits out of sight and is hung when it comes
  (`addRobot`); one on a robot that goes waits again (`removeRobot`); a ring
  is never hung. Nothing is snapped to the floor: a robot is where it was
  said to be, and rises into place along its own up. Every robot is drawn on
  a thin plate in the servos' colour, square to its up and a millimetre under
  its base, so one on a wall or another robot is seen to be fixed there; on
  the floor, the floor hides it. The scene qualifies the robot a place names
  as it does the robots (`onSite` in `hud/scene.ts`): before, a camera on a
  robot named it by its key in the station while the bench knew it by its
  key in the site, and it was drawn nowhere.
- **A thing is made of what it was said to be made of; how it is drawn is the
  person's.** A robot and a camera each have `materials` (`src/bench/materials.ts`):
  a material for each part (a robot's `body`, `servos` and `plate`, a camera's
  `body`) and, for a robot, for the `body` and `servos` of any link by name. A
  material is a colour on its own, or `baseColor`, `metallic`, `roughness`,
  `emissive` and `opacity`, the words glTF, Blender and Unreal use; a colour is
  `#rrggbb` or one of the theme's colours by name, which the scene makes the
  theme's own every scene, so it changes with the theme. What a link's part
  leaves out is the robot's part, what the plate leaves out is the servos', and
  the rest is the theme's (`partMaterial`). The bench's engine takes a thing's
  materials whole, and null takes them back; an agent says them a part a call
  with `bench.paint`, a material's fields flat (the rule on verbs), which
  comes to that one operation. A link the robot has not is refused, and
  `bench.describe` in full gives them as said (writing back the colours as drawn would pin the theme's), with
  the `parts` a material may be said for. The style is the direction's: each
  draws what it can (`shared/materials.ts`, one table for the parser, the
  method's text and the guide), and an agent is told what it said that the
  style does not show, from the style the console last drew in
  (`ConsoleModel.drawnStyle`), so that it is not left setting metal on a toon
  arm and seeing nothing. `RobotModel` keeps each mesh with its link and part
  and makes one material for each that differs (`material`, shared by every
  part said alike), lets go of the ones drawn in before, and keeps the bench's
  plate in its robot's plate material (`paint`). A camera is drawn flat: its
  body's colour is the one it is told apart by, on the bench and as the dot
  before its name on its picture, in place of the theme's camera colour.
- **A camera is drawn where it was said to be, and nowhere until then.**
  Nothing on a station says where a camera is, so the console draws nothing
  for one nobody has placed (the bench says so in a note, per camera). A
  camera looks along its front, with its up as the top of its picture. One on
  a robot or a link goes wherever the arm takes it; one on the bench above
  the floor stands on a post down to the floor, rises from it as a robot
  does, and counts towards what the bench's camera looks at. The named
  viewpoints stand at 0.7 of the fit and crop the corners of the reach, and a
  stand at the edge of the bench fell in a cropped corner: a stand is a thing
  on the bench, not a reach, so where the view takes in the whole bench the
  camera is held far enough back to keep it (`BenchView.held`, the box about
  the look-at point that holds every stand: `holdingOf` in `hud/fit.ts`); a
  viewpoint on one robot or on a place is a close look, and holds nothing.
  `BenchView.setCameras` compares what was said by value (scenes come thirty
  times a second) and builds nothing again for a camera said to be where it
  was. Each camera is drawn in the colour that is its own (its materials'
  body colour, or `HudTheme.cameraColors` in the station's order): the marker and its name
  on the bench, and the dot before its name on its picture
  (`SceneBenchCamera.color`; the dot is a scene's `dots` item). **Nothing is
  drawn between a picture and its camera.** A line from the tile across the
  bench was tried first and read as a stray line: it crossed the whole view
  at an angle and ended at the tile's corner, far from the picture. A
  camera's name and the ring at its lens follow it every frame
  (`HudRenderer.follow`), and are hidden while it is carried out of the
  bench's panel.
- **The bench is resolved when what the bench is changes, and refreshed for
  every reading.** `Bench.noteFrame` resolves on a change of structure only;
  `Bench.refresh` then swaps each robot's bus and each camera for the latest
  frame's. Left as it was, `resolved` held the first frame's registers, and
  a robot posed from its bus (`poseOf`) stood in that pose for as long as the
  station ran: every arm of a real station was still in the view. The sample
  station reports its arm through its bus with `MOCK_ARM_SOURCE=bus`, so this
  path is seen end to end.
- **The HUD's canvas is kept to the window's size, at the window's scale.**
  `Console.svelte` measures the console through a `ResizeObserver` and tells
  the HUD; the same measurement is written to `ConsoleModel.viewport`, which
  is the window an agent's layout calls see. While the HUD is starting there
  is nothing to tell, and a window
  resized in that moment (a window manager restoring its size, a capture tool
  sizing it) left the HUD at the size it had had for good: the scene was laid
  out for the window and drawn into a smaller canvas, stretched to fit (seen
  as every panel gone but the bench, and that blown up). It is measured again
  once the HUD exists, and with every scene the canvas's buffer is compared
  with the window's size at its scale (`fit`).
- **The assembly keeps copies of the components; it must be told when one
  says something else.** `ConsoleModel.compose` turns the assembly when the
  rectangles change and `restate`s it when they do not: the scene is built
  from `assembly.at(now)`, so with the arrangement the same and only
  `options` changed (an orbit given through `views.camera`) the scene read the
  old copy and the camera never got the orbit. For the same reason
  `Console.svelte` replaces its `regions` when a component in them says
  something else, not only when a rectangle moves.
- **The console assumes nothing about a bench beyond the mechanical reading of
  its buses.** Which arms a station has and how many, whether there is a
  lamp, where each thing stands, what it is called, which camera sits on
  which arm: those are an agent's to say, through the verbs of the bench
  (`bench.set`, `bench.place`, `bench.paint`, `bench.link`), and the
  defaults exist to be corrected and say so (`origins` on every fact). Do not
  build a "typical setup" into the console, and do not take any one real
  bench (a photograph, the mix of arms on the station in the next room) as
  its model. What makes a dialogue safe is that the console keeps what was
  said of each bench after every change, with the rest of the arrangement:
  a wrong placement is one `console.restore` away from undone. The bench
  keeps no history of its own; `Bench.put` says the whole of it at once, as
  it was said before.
  `src/agent/bench.ts` is how an agent is told of the bench. Nothing is
  assumed about how two sites stand to each other either: the console shows
  them side by side and merges their recordings by measured time, and sends
  nothing from one to another.
- **A method is one verb, and its arguments are names and numbers.** No
  argument is a list of operations, an operation by name, or a choice
  between shapes: `layout.apply` and `bench.apply` took edits and operations
  as data, and `bench.orbit` was a second way to say `views.camera`, and
  the three are gone. A call that names one is refused with the verbs that
  took its place (`goneSaid` in `shared/agent-methods.ts`), on `/rpc` and as
  a tool. The tree is changed with `layout.place`, `layout.move`,
  `layout.swap`, `layout.remove`, `layout.resize`, `layout.options` and
  `layout.replace`; a bench with `bench.place`, `bench.set`, `bench.paint`,
  `bench.remove`, `bench.link`, `bench.unlink` and `bench.reset`. One call
  is one change with one receipt, and the whole tree at once is
  `layout.set`: there is no batch. A verb is made whole or refused whole: a
  field it does not take refuses it with the fields it has (`LAYOUT_VERBS`,
  `BENCH_VERBS`), and so does anything the engine finds wrong, where a list
  was mostly made and said the rest. A panel is named as `screenshot` takes
  one (`panelCalled`), in the site beside the call or the first, and a
  second panel of the same call has a site of its own (`besideSite`,
  `withSite`), the call's where none is said; a component a verb brings is
  written with the site the call names, and with none where it names none,
  which is the first's. A component that is on the screen is not
  brought a second time (`onScreen`): `layout.place` says to move it, and
  `layout.replace` to swap. A thing of the bench is a robot or a station
  camera by its label or its key, as `thing`. A place is said whole, and so
  is the one part `bench.paint` names (`part`): the robot's or the camera's
  own, or with `link` one link's, what was said of every other part and of
  the other links staying (`painted` in `bench/materials.ts`). Its material
  is no argument: the verb takes a material's fields flat, each by the name
  in `MATERIAL_FIELDS` (`baseColor`, `metallic`, `roughness`, `emissive`,
  `opacity`), which are the names `bench.describe` in full gives a material's fields
  by, so what is read of a part is said of another field by field. The bench
  keeps a material as it did, a colour on its own or its fields: a call
  that says `baseColor` alone is kept as the colour, and one that says no
  field takes the part back, a link's to the robot's and the robot's to
  the theme's. A field that is wrong is refused by its own name
  (`fieldProblems`), not by where the bench keeps it. A field added to
  `MATERIAL_FIELDS` is an argument of the verb and of its tool by that
  alone. What still has a shape of its own is data the bench and the
  library already had, not a grammar of the call: a point (`at`, `up`,
  `front`), a kind's `options`, and the orbit and shot of `views.camera`.
  Each verb changes the screen, so
  each is in `TIMED` and may say `atMs` beside its parameters (the rule on
  a change asked for a later moment): the fourteen are, and `layout.get`
  and `bench.describe`, which read, are not. The moment is none of a verb's
  fields: `callOf` takes it out of a tool's arguments, and written among
  the parameters on `/rpc` it is refused as any field the verb does not
  take, with where it goes (`besideSaid`, as for a site written inside). A
  new verb gets a line in `shared/agent-methods.ts`, a place in `TIMED`, a
  flat schema in `electron/mcp.ts` with its required fields and
  `additionalProperties: false`, and where it is about one site, a place
  in `SITED`.
- **The edits** (`src/layout/edits.ts`) are the engine under the verbs of
  the tree: resize, options, replace, remove, place, move, swap, each verb
  coming to one of them (`editOf`, then `applyEdit`). A component goes
  beside another into the split that already divides that way, or round it in
  a new split that takes the leaf's share; without `beside` it goes beside
  the whole screen. A leaf moved keeps its options and its weight, and not
  its least size, which was a size along the split it left; one that could
  not be put where it was sent stays where it was. An edit names a component
  by its kind, its key and its site, and a key of null is the component that
  has none: a site's unkeyed bench view is told from its keyed ones.
- **The floor is one mesh, laid once and sized by scaling.** Built again, it
  is a material again, and with a material a pipeline.
- **The bench camera walks an orbit that is data, and by default stands still.**
  `defaultOrbit` is the `still` preset: one front-right point at `distance: 1`,
  exactly as far back as everything every robot could reach needs (it was 1.2,
  a fifth more floor round robots that seldom reach that far), so the bench
  does not move while its robots arrive. `ORBIT_PRESETS` also names
  `overview` and `close` (three views round the front, at the fit and close up)
  and `overhead`; `parseOrbit` takes a preset's name or `{ "preset": … }`, and
  `library.list` in full (`cockpit://library`) says them with their whole orbits. An orbit
  is what a person or an agent asks for. `layout/orbit.ts` is pure:
  `orbitMoment` says which two points the camera is between and how far along,
  `poseAt` the azimuth, elevation, distance, lens and what it looks at. Azimuth
  0 is the operator's side of the bench (+z), 90 its right, 180 the far side;
  elevation is degrees above the floor. `BenchView.setOrbit` ignores the same
  orbit sent again (scenes come thirty times a second); a different one
  replaces it at once, the camera going from where it is to its first point in
  the new orbit's `travel` seconds, and the orbit's clock starts where that
  glide ends (started with it, the first rest was shorter by the glide; a time
  before the start is the first point, at rest). The glide is the walk's, and
  `unsettled()` does not count it; `console.wait` waits for it by the
  change's `doneAtMs`, at most its timeout, so a picture after an orbit with
  `travel: 10` waits its 3 s and says until when the camera is on its way.
  A `dwell` of 0 with several points is no rest at all; only `dwell`
  and `travel` both 0 hold the first point (0 held it for good before, in
  silence). A target names its robot by its label or its key, and may name
  one of its links: `views.camera` finds both on the bench
  (`targetsNamed`, in `agent/names.ts`) and keep the robot's key, which the
  scene finds it by, and the link as the description spells it. A target
  whose robot is not on the bench, or is hidden on it, is looked at as the
  middle of the bench, and a link the robot has not as the robot whole; both
  are said in `problems`. A link is looked at where its own frame is
  (`BenchView.linkPoint`), with the room a place has about it. `BenchView.tick` moves the camera before
  each draw, and does nothing while it rests: a camera at rest on a link is
  not turned after it when the link moves. The look at a robot or a place goes from the point left to the one
  come to as the camera moves, never by a jump: `poseAt` names both.
- **A camera is fitted to boxes, exactly** (`hud/fit.ts`). `RobotModel`
  measures, in the scene's space, the box that holds a robot in every pose of
  `REACH` (`centre` and `half`); `sightOf` is the one box round them all; and
  `fitDistance` puts each of the box's eight corners in the camera's place and
  lets the one that needs the most room decide. A viewpoint's `distance` is a
  multiple of that fit, so `1` holds everything a robot could reach and `0.7`
  crops the far corners of it. The reach box is much larger than a robot lying
  down: fitted at `1` the robots looked lost, which is why the named viewpoints
  stand at `0.7`. The bench is seen through a 30° lens (`BENCH_LENS`): with an
  exact fit the lens changes the perspective, not the framing, and a long one
  keeps the front row from looming over the back. The tiles keep `aimCamera`.
- **A part's lit side is the colour it is said to be, in every style.** What
  is said of a part is drawn as said; what is not is the style's, by rules
  short enough to say, and they are worked out for the eye (`hud/colour.ts`:
  OKLab's lightness, mixing in linear light). The rules:
  - **No film curve** (`AS_LIT`, tone mapping `none`). ACES pales a strong
    colour and turns its hue: an orange arm was drawn apricot in `solid`, and
    yellow in the hologram once its glow was strong; the theme's own field
    colour was drawn black.
  - **The light adds up to one** (`lightingOf`). A theme says `light` (1: a
    face turned squarely to the light is its own colour) and `fill` (the share
    of that which reaches every face); the sun gives the rest. The lit shader
    gives back a π-th of the light on it, the toon one takes the sun whole and
    two fifths of the fill: `lightingOf` turns the shares into the library's
    intensities for each, and a test adds them up again for every direction.
    The sky is part of the fill (it lights a face turned up as strongly as it
    is there), so a bright sky takes room from the flat fill and never adds to
    it: counted on top, white parts on a tile were one flat white. The bench
    gives half its fill to the sun (`LIT`), so that shadows show on its floor.
  - **The floor is matte** (`specular: { factor: 0 }`): the sun's shine on it
    was a grey veil over its colour at every angle. In the lit styles it is
    now about the colour the theme says; under toon lights it comes out about
    three quarters of it, so Daylight says it lighter than it is to be seen.
    A floor is kept apart from black parts as well as white ones (Carbon's is
    a slate, not a near-black): a part the floor's own lightness has no edge.
  - **Toon**: two bands, the lit one the colour itself; a highlight the
    smaller the rougher the part, and none on a matte one (a highlight that
    covers a face is read as another colour); on a dark part more light at
    its edge and a lighter line, since neither shading nor ink shows on it; no
    ink on a see-through part, which would show its own outline through
    itself and be drawn grey.
  - **Hologram**: a part gives off `glow` of its colour from every face and
    the light adds the rest, so its far side is that share of its colour and
    no side is dark. A colour too dark to be seen as light (black gives none
    off) is made up with the theme's light to a least lightness; a full blue
    or red is lighter than that and is left alone. A light said for a part
    (`emissive`) is given off as said, over the part as said. The halo
    (`HALO`) is weak and wide: on the dark floor a little light is plenty and
    a soft edge is what reads as lit from within, while on the part the same
    light is added to what is already bright and washed every face to white.
  Judge a change to any of these by pictures of a real bench in all three
  directions, plain and with colours only said (an orange arm, a white part,
  a black arm, a blue one): the numbers in the tests say the rules hold, not
  that the result is good to look at.
- **The floor's grid is mipmapped.** Its tile is 128 pixels to one step, with
  a line of two; `autoGenerateMipmaps` and `maxAnisotropy: 4` on the source.
  Without mips the far grid broke into moiré; a tile of 256 with a line of two
  made the lines vanish where the camera stands. The floor is sized by the
  farthest any point of the orbit stands (`farthest`), never per frame, so a
  moving camera does not lay it again and again.
- **The fog is one object, moved** (`BenchView.haze`). `View3D` keeps the
  object it is given and reads its `near` and `far` every time it draws, so
  they follow the camera without a new object. The fog is by depth from the
  camera, not by distance along the ray, and the background and the fog are
  written the same way, so they meet without a seam where their colour is the
  same.
- **A robot's name goes over what is drawn of it** (`RobotModel.crown()`),
  not over its reach: robots lying down left their names in the air, over
  their neighbours. Until a part is drawn, the name hangs over the reach, so
  what is coming can be seen. The bench says a name, and why a description
  could not be read; that a robot is still arriving is plain from its parts.
- **A camera's picture never crosses to the main thread.** `CameraStream`
  (in `station-client`) runs in the worker per camera: a tail read, then a
  follow read (`limit: 0`, which arms no timeout), VP8 through WebCodecs, the
  chain checked before each chunk, and the newest frame shown once it has
  caught up. `CameraView.tick` swaps the bitmap into one `ImageSource` in
  place. Only the stream's status is posted to the main thread, four times a
  second at most.
- **A thermal camera is a `thermal`, never a `camera`; a stream no component
  shows is neither.** What a camera records is read off its queue's type
  (`streamOf` in `bench/facts.ts`): `QDT_HIKMICRO_THERMAL` is heat,
  `QDT_USB_VIDEO_FRAMES` is light, and anything else is null: no station
  writes another type now (`QDT_FFMPEG_VIDEO_STREAM_RX` survives as a number
  in `drivers.proto` only), and were one to, the console has no component
  for it, so it is placed as nothing and said so, rather than placed as a
  `camera` whose tile would stay empty. Such a camera stays on the bench. A
  thermal camera is named `Thermal N` by default, placed as a `thermal` by
  the default tree, placed on the bench like any camera, and told to an
  agent with `stream` in `station.describe` and `bench.describe`, with
  `showing` (`live`, `recorded` or `nothing`) and, for a thermal one,
  `picture`: what the picture on screen measures and the moment of its frame.
  `problemsPlacing` refuses a camera as the other kind, saying which to use,
  and a camera of an unshown stream by its type; a station's thermal cameras
  are passed to it as `thermals` and its unshown ones as `unshown` wherever
  the agent's world is asked (`agent/methods.ts`, `agent/link.ts`). The page
  composes thermal cameras into `SceneInput.thermals` and keeps them out of
  `cameras`: placed as both, the thermal camera had a second, empty tile.
- **What a kind takes by way of options is said with the kind**
  (`Kind.options`, a `Setting` each: what it changes, its default, and the
  values where they are a fixed set). `kindSaid` tells it in `library.list` in full,
  and `problemsPlacing` refuses a value outside `oneOf`, or a setting the
  kind does not take, in words that say what is right. Only a kind that has
  said what it takes is checked on that account: the bench reads its orbit,
  and a kind made on the way its parts' own. The thermal kind takes
  `palette`, one of the client's `THERMAL_PALETTES`. The page reads a
  component's options off the tree it draws (`optionsOf` in
  `console/model.svelte.ts`), the scene carries the palette beside the
  picture, and `ThermalView.setPalette` draws the picture on screen again,
  as it was, in the new colours.
- **A thermal camera's stream is its own, and its picture is drawn where it is
  shown.** `ThermalStream` (`station-client/src/thermal/stream.ts`) follows
  the camera's queue on a connection of its own, as a camera's does, and
  reads the device's record once: the entry each frame points at holds the
  factory calibration the frames are turned into degrees with. It hands
  frames over undrawn; `ThermalView.tick` (`hud/thermal.ts`) draws the
  newest with `renderThermalFrame` into one `BufferImageSource` in place, so
  that a frame nobody looks at is never drawn. The stream's state is posted
  as `thermal.status`; what the picture measures as `thermal.reads`, with
  each picture that changes it and four times a second at most, since the
  words are made on the page. Without a calibration the picture is of raw
  values and the tile says so. The decoder and the conversion are the web
  viewer's, moved into `station-client`; the stand-in calibration in the unit
  tests means its degrees are checked against a real camera in
  `thermal/live.test.ts` there (`COCKPIT_LIVE_STATION`). What a picture
  measures is drawn in the corner across from the name, the range at the
  tile's edge and the centre's reading before it, each left out where it
  would leave the name less than ten characters; a cross at the picture's
  centre marks the point the centre reading is read at, dark under light so
  that it reads over any colour. It is lines, not a ring: rings turn with the
  ticker, and anything turning keeps the HUD drawing.
- **A tile's name is cut at the tile's edge** (`named` in `hud/scene.ts`,
  `clipText` in `lib/format.ts`), and short of what stands in the corner
  across from it: a stream's reason can be a sentence, and it ran past the
  tile onto its neighbours before.
- **No name is written over another, and none leaves its panel.** The names
  over robots on a bench are placed by `namesOnBench` (`hud/labels.ts`, pure
  and tested): one that would fall on another is lifted just above it, one
  near an edge is moved in, and one whose robot's crown is not over the
  bench's panel is not drawn — a name was drawn past the panel and into
  another site's timeline, and two SO-101s side by side had their names
  written over each other. A camera's name is placed with the robots'
  (it was written over the name of the robot that carried it). A name
  behind a robot nearer the camera fades out where it hangs, and back once
  clear (`hud/behind.ts`, pure and tested): five rays through the middle of
  it are tested against the boxes of the other robots' parts, each in that
  part's own frame, and two of the five meeting one before the name hide
  it, none clear it. A camera's name is never hidden by the robot that
  carries it. A hidden name makes no other name move for it. The names are
  written on the picture, not in the scene, so the SO-101 follower's name,
  and its gripper camera's, were written across the lamp hung from the
  ceiling in front of them. A lane's "waiting for samples" is cut to its
  trace's width, and left out where not even "waiting…" fits (it ran over
  the bench beside the signals panel). The timeline's and the recordings
  band's tick labels are kept inside their track and left out where they
  would meet the label before; the tick ladder goes on to weeks, months and
  years, and a tick a day or more apart is `30 Nov` (the year across a
  year): a band months wide drew a label a day, all of them crowded into one
  another. A timeline's cursor time is in its header, where it takes the
  place of the window's length while paused: drawn at the band's foot it was
  written over the SYSTEM row, the rows now reaching the bottom.
- **While the timeline is paused, a thermal camera's picture is the frame
  recorded at the moment shown.** The moment is the cursor's, or the end of
  the window where the cursor is nowhere (`ConsoleModel.heldAtMs`); live, it
  is null and nothing is held. The station's index says of every frame each
  queue's newest entry, so `holdPictures` reads the index entry of that
  moment once for every thermal camera: one read at a time, and only the
  moment shown last is read, so scrubbing costs the station what it can
  answer; a read left behind lands nowhere. Until the recording's shape has
  been read (`Timeline.extent`) no moment can be found in it, and nothing is
  held. The page then asks the HUD for that entry (`thermal.at`), and
  `ThermalStream.at` reads it over the stream's own connection, one read
  more; the live frames go by unseen until `thermal.live`. What came of the
  hold is posted with the stream's state (`thermal.status`, `held`), and what
  the picture measures as `thermal.reads` with its size, its moment and
  whether it was recorded. The tile is outlined as the paused timeline is,
  and says when the frame was. A video camera's tile is not held: its frames
  decode from a keyframe, which is another piece of work.
- **The sample station has a thermal camera with `MOCK_THERMAL=1`**
  (`e2e/rich-station.ts`): a raw frame every few live frames, each live frame
  pointing at the newest as a station's index does, and a device record with
  no calibration. Its frames are too large for the recorded history, so they
  come live only; a console knows the camera once a live frame points at
  one, which is what the end-to-end test waits for. Its picture is a warm
  disc wandering slowly, so whether the picture moved is asked of a hash of
  its pixels (`regionOf` in `e2e/electron.spec.ts`), not of its mean. A
  follow is answered as its entries are written, to the connection that
  asked: the sample station's socket once dropped that answer on the floor,
  and every stream in every end-to-end test showed its first frame and no
  more, for as long as it went unnoticed.
- **A `toon` outline is the mesh's back faces drawn expanded** (the library's
  `OutlinePass`), by a width in the mesh's own units, and the meshes are not
  all in the same ones: an SO-101's are metres, an ElRobot's and the lamp's
  millimetres under a visual's `scale` of 0.001. One width for the pass was
  six millimetres on the one and six micrometres on the others, which had no
  ink at all (and was once put down to their winding). Each toon material
  says its own outline (`passes: { outline: … }` with `solidMeshDescriptor`),
  its width divided by the visual's scale, so a material is made per unit
  (`RobotModel.material`). An STL gives every triangle one flat normal, and
  an outline pushed out along those comes apart into slivers on a finely cut
  curve: `smoothNormals` (`robot/smooth.ts`) rounds the normals across every
  edge gentler than 35° when a mesh is drawn, and leaves real edges sharp.
- **One servo can drive several joints, some of them backwards.** The
  ElRobot's gripper is one servo for a gear and two jaws; the description ties
  the jaws to the gear with mimic joints of opposite sign, which the viewer
  writes as every joint running backwards but the first. `DrivenJoint` carries
  that, `pose.ts` applies it, and a test checks that the jaws close together.
  There is no Dogzilla description in the repository; only its OS image.
- **Every console loads a robot for its own renderer** (`model.loadRobot`),
  while what kind of robot it is, and how far the first console got reading
  it, is shared (`model.robotEntry`). Loading it once for a shared model left
  two consoles of the board with empty tiles.
- **In `@pixi/3d` 0.1.0 the topology to draw is the material's to choose**
  (`topology` on the material, not only the geometry), **the width of an
  outline is in the mesh's own units** (which differ from robot to robot), and a mesh
  drawn as lines (`line-list`) blanks the whole 3D view without an error. The
  hologram style glows instead of being drawn as lines for that reason.
- **A bench view off the screen is parked.** Views are made once for their key
  and kept; one the tree no longer places is hidden, and a hidden view is not
  drawn. On WebGPU, PixiJS's collector then freed its camera's uniform buffer
  (the 3D package exempts its other baked buffers, not that one) while the
  draws the view had recorded still pointed at it: shown again, the device
  dropped every frame, and nothing was drawn under the top bar until a
  restart. On the edge from shown to hidden the renderer now calls
  `View3D.unload()` (`BenchView.park`, `hud/parking.ts`), which the next frame
  that draws it builds again from; a parked view is neither ticked nor counted
  by `unsettled()`. The e2e case shows a bench again past a collector shortened
  through `normacore-cockpit.gc`, on both backends; on WebGL it never bit.
- **A site taken out of the console is taken out of the HUD.** `site.forget`
  destroys its bench views and their names and camera rings, forgets its
  robots and stops its cameras' streams; `Console.svelte` sends it for each
  site gone since the last frame (`SitesTold`) and forgets what it had asked
  for it, so a site added again is asked for afresh.
- **A console outside the window only draws once it is in it.** A capture
  has to scroll to it and wait before it takes the picture.

## Performance

The interface is judged on a machine weaker than the one it is built on, and
the trace below is of ten seconds on one machine. `npm run profile` prints it
again; run it before and after a change to the drawing, with `-- 10 main` so
the drawing is on the thread the profiler sees.

Measured on the real bench (five robots and a camera, a window of 1327 × 869,
the normal build, after a minute of settling, for a minute), before and after
the round of changes below: the renderer process went from 16.6 to 10.3 per
cent of a core and the GPU process from 11.5 to 7.8; the page's heap, after a
collection, from 125 MB to 10, the drawing worker's typed arrays from 276 MB
to 148, and the renderer's resident memory from 905 MB to 622. The numbers to
quote come without a profiler attached: the CPU and allocation samplers cost
several times what the console itself does on a thread, and make a process
look two to four times as busy. The worker is reached over DevTools only
through the page's session (`Target.setAutoAttach` on it); a session attached
from the browser's own never answers.

- **Scenes are built at the HUD's rate and no faster** (`SCENE_INTERVAL_MS`,
  thirty a second): the HUD would drop what arrives between two of its own
  frames. They were built on every animation frame, four times as often.
- **A frame is drawn only when there is one to draw.** The ticker goes on
  ticking, but PixiJS's own render is taken off it (`HudRenderer.tick`), and
  `app.render()` is called for a scene, for a movement (`BenchView.tick`,
  `RobotView.tick` and `CameraView.tick` say whether they moved), for a
  camera's frame once a scene's interval has passed since the last draw, or
  for a turning ring or a breathing cursor at thirty a second when nothing
  else asks. Sixty frames a second were drawn for some thirty that differed;
  the frames presented went from fifty-nine to thirty-two a second, and the
  GPU process is where it shows.
- **The system entry is decoded without its lists of processes and users.**
  On a real station the two are hundreds of messages with names and command
  lines in every frame and in every sample of history, most of the entry's
  bytes, and no signal of the console's is read from them: nine tenths of
  the page's allocations were there, two megabytes a second, with seven
  collector threads kept busy by them, and a read of the window's history
  held seventy megabytes of them while it ran. `station-client` leaves them
  out unless a client asks for them (`DecodeOptions.systemLists`); the
  console does not.
- **What the geometry stores replaced is let go of.** The 3D library's
  geometry store doubles as meshes arrive and keeps every buffer it replaced
  until the store is destroyed, since a draw recorded in the frame of the
  growth may still read it: a hundred megabytes were left behind by loading
  five robots. `releaseReplacedGeometry` (`hud/atlas.ts`) destroys them at
  the start of each frame, when nothing reads them. It brings the 3D package
  in, so it is imported after `ubo.ts`: imported before it, the package adds
  its uniform parsers ahead of the stand-in for `eval`, and every frame of
  the HUD failed in the upload of the camera.
- **A mesh is one geometry for every robot of a model** (`MeshGeometries` in
  `hud/robot.ts`), keyed by where the robot's description is on the station
  and by the file's name there: a leader and its follower are described in
  two files side by side, with the same meshes, and were each parsed, kept
  and put into the geometry store. The geometry is destroyed with the last
  robot using it; a mesh's destruction does not touch it.
- **A robot's files are kept read for half a minute, not for good**
  (`KEPT_MS` in `robot/loader.ts`): every console takes its copy of a mesh
  as the robot appears, together, and after that the copies were only held,
  five robots' meshes for as long as the console ran.
- **What the worker still holds is the geometry store and its source.** The
  store's capacity is a power of two the library chooses (eighty megabytes
  for the vertex data of three models, with half of it spare), and the
  meshes' own data is kept on the processor's side after it was uploaded;
  both are the library's to change, or the meshes' to be smaller.
- **Nothing is made per scene that can be kept.** The renderer keeps one
  object per scene key and marks each with the scene's generation instead of
  comparing sets; a label's look is compared field by field, never through a
  key built for the purpose; a robot's style is compared by identity first; a
  lane's text is made again only when its number changes; rings turn by their
  transform, not by being drawn again.
- **Every trace is one draw.** No polyline is built on the CPU. Each lane is
  resampled into a fixed grid (`TRACE_SAMPLES`), posted as one typed array,
  and `hud/traces.ts` draws one quad whose shader finds the stretch of line
  near each pixel and measures its distance to it. The soft light around a
  trace is the same distance. The quad covers the lanes and nothing else:
  every pixel of it is the shader's work.
  - The samples are 16-bit floats in an `r16float` `BufferImageSource`
    (`hud/half.ts`). WebGPU takes a 32-bit float texture for "unfilterable"
    unless the device has a feature PixiJS does not ask for, and Chromium's
    shader compiler has no spelling for such a texture that it accepts; a
    16-bit one is read as floats everywhere. Eleven bits place a lane to a
    fiftieth of a pixel, and the converter is tested against the engine's own.
  - **A gap is a value below every sample, never a NaN.** In a shader on this
    device `x != x` is true at the top level and false inside a loop; the gaps
    came out as lines down to the floor of the lane. `toHalf` writes `GAP`.
  - **A sample is held for four points or three of its source's intervals,
    whichever is longer.** A window's history is read as at most
    `WINDOW_SAMPLES` samples, the further apart the longer the window; held
    for four points alone, a recording that never stopped came out in dashes,
    and over a long window as nothing at all.
  - **The GLSL is 3.00 because its fragment says `#version 300 es`.** Without
    those words PixiJS compiles every shader as 1.00, even on WebGL2: no
    `texelFetch`, no loop but from a constant to a constant. `half` is a
    reserved word in both.
  - **A plain `TextureSource` is never uploaded.** It has no upload method,
    so its texture is made and left at zero, and nothing is reported. Typed
    arrays go through `BufferImageSource`.
- **Text is bitmap glyphs** (`BitmapText`), rasterised once at the screen's
  density; a number that changes thirty times a second is then only a
  different set of quads. Only a glowing label is a canvas `Text`.
- **The background grid is the field's.** It is the scene's own (`Scene.grid`),
  in the layer at the very back, and it stops at the panels' edges instead of
  running under them: the panels are glass, and a grid under them shows
  through. The scene lists every panel for it (`SceneGrid.covered`), the
  DOM's with them. It was kept among the data lines and the timeline's dots,
  which are drawn over the panels, and ran across the robot's tile and the
  status panel.
- **The renderer takes its size when it is created**, not only when it is
  resized. A canvas that never changes size is never resized, and the trace
  quad stayed one pixel square.
- **A robot's view is measured as its parts arrive**, and for the last time
  when the last one is. Measured once, from a robot half loaded, the camera
  stayed at the distance of one part of it and the finished arm filled its
  tile as a close-up.
- **PixiJS's adapter for workers imports an XML parser of 57 kB** for texture
  formats the HUD never reads. `worker.ts` sets an adapter of its own that is
  the same without it.

## Testing

Tests are regression guards, not a coverage target. Before adding one, name
the plausible bug it catches. Unit tests live in `src/**/*.test.ts` and in
`e2e/**/*.test.ts`: the pure modules, the layout, the robot description, and
the sample station read through the real client. Anything that needs the
protocol uses `MockStation` from the client's `testing` entry. Only
`*.spec.ts` files are run by Playwright.

The ghost data is generated from the repository's meshes: `scripts/make-ghosts.mjs` reads the URDFs of the
three known models and simplifies the files they name (`src/robot/ghost-simplify.ts`, tested against
synthetic meshes). `src/robot/ghosts.test.ts` keeps the data readable and a ghost smaller than the mesh
it stands in for; `src/hud/robot-ghost.test.ts` builds a robot with and without a ghost and checks that it
is put away when the robot is. The bench is tested against a frame recorded from a real station
(`src/bench/fixtures/five-buses.json`: five buses, adapter serials and the
device hash replaced, the system entry left out). The sample station speaks
another shape, so it cannot stand in for it. When a real station can be
reached, `COCKPIT_LIVE_STATION=host:8889 npm test -- bench/live` follows it
for eight seconds, read-only, checks the wiring on real data and prints the
bench in words. `npm test -- timeline/live` reads the overview the timeline is
made of, a read at a time, and says how long each took against the client's
timeout. It is the slow part of connecting to a station with a long
recording: measured on one (a Raspberry Pi 5 with 153 million frames), the
first frame's id took 10.6 s to find and the 480 samples of the overview
19.7 s, so the timeline says it is sampling for half a minute, and nothing
can be held at a moment of the past until it is done. One index entry read
by id costs about 100 ms there, and a thermal frame read back over a
stream's connection 460 ms. Both are skipped without the variable. The thermal camera's degrees
are checked against a real camera by the client's own
`npm test -- thermal/live`, in `station-client`.

The log of changes is tested where it is plain (`src/console/changes.test.ts`:
the numbering, the 500 kept and what `since` says of the rest, a run taking
its own place, many alterations gathered into one change, who made it) and
where it is made (`src/console/model.test.ts`: each mutator of the model logs
its change, a person's as an agent's, with `doneAtMs` for a glide).
`src/agent/methods.test.ts` holds a change answered by its receipt and read
back with a read, `console.wait` against a clock moved by hand (a glide the
screen does not count, a change not yet drawn, a drawing that fails) and
`console.changes`; `src/hud/client.test.ts` holds `drawn` staying behind
until the renderer says otherwise, and `e2e/mcp.test.ts` the captions.

A change asked for a later moment is tested in four places.
`src/agent/held.test.ts` holds the holding alone, on a clock and a timer
moved by hand: the order, the one timer, a timer early or late, one made at
a time, the limits, what is refused, and what the log says of each.
`src/agent/moment.test.ts` calls through `attachAgentLink` over a real
model, with the bridge stood in for and vitest's timers: three changes a
second apart each made on its moment with its events, a past moment,
motion refused, a restore that drops what is held (asked at once and asked
ahead), a seek by `ago`, and two seeks half a second apart each kept. `src/agent/methods.test.ts` holds
`console.wait`, `console.changes` and `console.restore` with something
held, and `e2e/mcp.test.ts` the moment taken out of a tool's arguments and
`/rpc`'s body, and which tools take it. `e2e/electron.spec.ts` asks the
built app the same over MCP, where the timer is the page's own: each change
within 250 ms of its moment by the log.

The arrangement and going back are tested in three places.
`src/console/arrangement.test.ts` compares arrangements written out by hand:
the parts that differ, the sites told apart, and which changes altered a
part. `src/console/model.test.ts` holds a real model: the arrangement kept
after each change and by reference, as found after the console is put as it
opens and after a bench reads its kept configuration, and `restore`: every
part back as found, a person's change put back and said to be theirs, a
restore undone by a restore, `to` equal to the latest, lanes back to the
console's choice, a site attached since and one taken out since, a number
not made yet, one replaced by its run and one dropped, a part altered by
changes no longer kept, and `doneAtMs` over a glide.
`src/agent/restore.test.ts` calls `console.restore` through the link's own
world over a real model and reads the state back with the reads an agent
has; `src/agent/methods.test.ts` holds what the method takes and refuses.

The verbs of the tree and of the bench are tested where each part is made.
`src/layout/edits.test.ts` and `src/bench/bench.test.ts` hold the engines,
and `src/bench/materials.test.ts` the parts of one thing said anew.
`src/agent/methods.test.ts` holds each verb through `callAgent` over a fake
world: what it makes, each refusal in its own words, a field it does not
take, a component already on the screen, a second panel in another site,
the unkeyed bench view told from a keyed one, and the names that are no
methods any more; it pins the list of methods too. `src/agent/link.test.ts`
holds the verbs over a real console (the tree and the bench it keeps, a
part painted a call through what the bench holds and what `bench.describe`
gives of one said of another field by field), a verb of each held for a
moment and made at it, and the `layout` and
`bench` events for each verb through `attachAgentLink` over a bridge of
its own. `e2e/mcp.test.ts` holds each verb's schema, the site lifted out
of a verb's arguments, and a tool that is gone refused with what took its
place. `e2e/electron.spec.ts` calls the verbs on the built app, on `/rpc`
and through the official client.

Names and degrees are tested where each is made. `src/bench/degrees.test.ts`
holds the laying of a servo's range over a joint's, both ways and at the
ends; `src/agent/names.test.ts` what each name finds and refuses, over the
three known models and an arm of none, with the descriptions the repository
has; `src/agent/servos.test.ts` a station of one servo that obeys, moved by
its robot and joint in degrees, with what the answers and the receipt say;
`src/agent/signals.test.ts`, `src/agent/methods.test.ts` and
`src/layout/orbit.test.ts` the calls that take a name. `src/agent/link.test.ts`
and `src/console/site.test.ts` hold a real console over the recorded frame:
what the link is given of a robot before and after its description is read,
and a lane, a change and the lanes an agent reads in the bench's words. The
sample station's arm does not obey a command, so `e2e/electron.spec.ts`
checks names where no joint has to move: what `servos_list` says of each
joint, what a move named by robot and joint is refused for, a camera placed
on a link by labels, a view's camera told to look at a link, and a servo's
reading as its row of the Signals list and its lane name it.

The sample station has a thermal camera with `MOCK_THERMAL=1`, and the
end-to-end test of it takes pictures through the MCP server and reads the
tile's pixels: false colour is channels that differ; a palette set through
the link changes their balance; a picture held at a recorded frame while the
timeline is paused keeps the same pixels while the camera goes on recording,
and the next live frame changes them.

The end-to-end tests in `e2e/` drive the built app in Electron against a mock
station over a real WebSocket on loopback. They assert on the DOM (`.state`,
`data-signal-id`, `data-pinned`, `aria-valuetext`), never on pixels. A new
scenario belongs there only if it crosses the process boundary: connecting,
reconnecting, scrubbing, a protocol mismatch. One starts on the first screen
with no station, checks the Agent card's URL is the one in `agent.json`, reads
the guide from it, attaches a mock station through `sites_add` with the
official MCP client, then takes it out with `sites_remove` and sees the first
screen return. Another types a bare host and reads the trace to see both the
plain and secure address tried and which one was used; `src/session/probe.test.ts`
has the same with in-memory stations and silent sockets.

One test has no Playwright page at all, because Playwright keeps the page of
a window it drives drawing while the window cannot be seen, which is the
very thing the test is about. `launchUnwatched` starts the built app on a
sample station as a person would, and gives `main`, which runs a function in
the main process over Node's inspector as `app.evaluate` does. The test is
an agent's: it covers the console's window with another (on macOS), then
hides it, and each time makes a change through the link, takes the change's
number from its receipt, expects `console_wait` for that change to answer
`done: true` with `console.drawn` at that number, a picture taken at once to
say it shows that change and to show it, a picture that waits to say nothing
of waiting, and twenty timers of 50 ms in the page to take about a second
and not twenty. It has run on macOS only; elsewhere it hides the window and
does not cover it.

The two-station test starts two sample stations with `MOCK_STATION_ID`, so
that their queue ids, hosts and bus serials differ as two real stations' do.
It attaches the second from the bar, checks `console.describe` for both, a
bench call by site, a component placed in a site, that scrubbing one band
leaves the other live, then places the recordings band, drags it and checks
both cursors stand within 50 ms of each other on the console's clock, seeks
both with `sites.seek`, returns them with Space and `sites.live`, launches a
third station into the window, and removes a site. Gestures on the band are
taken only after the arrangement has settled (`still()`), since the screen
travels and a click meanwhile lands on whatever passes under the pointer.

Always look at the captures in `design/out/` after a change to the HUD or the
robots. The unit tests cannot see a line drawn to the wrong place, a robot
drawn sideways, or a tile left empty, and each of those was only visible
there. The robots board (`design/out/robots/`) shows every registered robot
in the same three poses, so one drawn wrongly shows against the others.

Look at WebGL as well, with `normacore-cockpit.backend` set to `webgl`. It has
a shader of its own and a uniform path of its own, and both were broken while
WebGPU drew everything right. A line that is not where the samples are is the
drawing; a line where the samples are wrong is the resampler: dump the grid
(`ConsoleModel.compose`) before the shader is doubted.

## Design boards

`boards.html` is a second entry, served by the development server and never
built into the app. `npm run board` starts the sample station (`MOCK_PROFILE=rich`:
forty minutes of history, six queues from five parts of the station, an arm
moving) and the renderer, and prints what to open. The sample station's arm
is a real one: `e2e/robot-arm.ts` takes its joints and limits from the
viewer's device configuration and URDF; `BOARD_ARM=elrobot` picks the other.

Two boards: the direction board compares the three visual directions on one
station, and the robots board draws every registered robot from its files in
one pose, for a change to the drawing of robots to be judged on all of them.

## Measurements to keep honest

- App's own code: 3.55 MB (asar) before the ghost data, which adds about
  0.23 MB of base64 to the drawing worker and its main-thread fallback (169 kB
  of positions and indices for three models). Bundle: 254 MB unpacked, 129 MB
  zipped with the Finder's compressor, nearly all Electron. If either grows, find out why
  before accepting it; a build with source maps and the bytes of each source
  counted from them says what grew.
- The main bundle is 1.12 MB, of which 0.9 MB is the protocol bindings. The
  HUD's worker is 0.80 MB, and the main-thread fallback is a chunk of 0.79 MB
  with the same code in it: Vite builds the worker on its own, so the HUD is
  on disk twice and only one of the two ever runs. About 0.3 MB of each is
  `@pixi/3d` with both of its backends.
- Ten seconds of following a station, window 1616 × 1016, on the machine the
  boards are captured on. Script on all threads, HUD on the main thread as
  the profiler needs it: 1155 ms before the work above, about 570 ms after.
  In the worker, as it ships: the main thread is 94 % idle, under 300 ms of
  its samples on script in ten seconds and as much again in the browser's own
  work, no long task, no frame later than 9 ms, and 19 ms of garbage
  collection.
- Two sites in one window against one, the same machine, window 1616 × 1016
  at 2×, the recordings band above them, after settling, for 45 s of
  following, read from `app.getAppMetrics()` with no profiler attached:
  renderer 1.3 % of a core against 0.7, GPU 0.6 against 0.4, browser 0.3
  against 0.1, and the renderer's resident memory 812 MB against 740. The
  stations were `bench-a.lan` (five robots, a camera, 18.6 h recorded) and
  `bench-b.lan` (one arm, two cameras, 159 days recorded). The merged
  band's axis is 159 days wide; the two recordings overlap for 18.6 h, 6.8
  pixels of a 1240-pixel track, and a click on it inside that overlap put
  both cursors at one console moment, 0 ms apart, as did `sites.seek` ten
  minutes back. A drag of several pixels cannot stay inside so small an
  overlap: the drag that puts both at one moment is exercised end to end on
  two sample stations, whose recordings overlap entirely (within 50 ms).
- The console where nobody sees it, a minute each on the sample station
  (`MOCK_PROFILE=rich`, its arm read off its servo bus with its meshes, a
  camera), window 960 × 572 at 2× on a 120 Hz display, sixteen cores, no
  profiler: the processor time of all the console's processes, from
  `cumulativeCPUUsage` in `app.getAppMetrics()`. Seen, 33 % of one core
  (renderer 19, GPU 12, network 2). Hidden and drawing on, as it is with a
  link, 30 % (17, 11, 1.5). Hidden and resting, as it was before and still is
  with `COCKPIT_AGENT=0`, 4 % (2.4, 1.4, 0.3). Drawing unseen is a quarter of
  a core here that a resting page did not take, for as long as the console
  runs with nobody looking, and on a battery it is paid from that.
  Half a minute each, again: 29, 31 and 5 %. `percentCPUUsage` from the same
  call read 1.1 % for the renderer over a half minute in which this says 18:
  it is a share of all the machine's cores, not of one.
