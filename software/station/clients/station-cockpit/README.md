# NormaCore Cockpit

A desktop console for stations that are somewhere else: a robot on the bench,
a machine on the shop floor, a Raspberry Pi on the other side of a bad Wi-Fi
link. The console is only a client. Nothing is installed on the station, and
it has no way to change what the station does: it observes.

It is early. It shows what a station records, as it records it, draws the
robots it reports in 3D from their own descriptions, and lets you scrub back
through what was recorded before. Several stations can be open at once, each a
**site** of its own with its own bench and its own timeline, in one window and
one tree of station.

![The console, following a station](docs/console-live.png)

*Shown against a simulated station; its four signals are the test telemetry.*

## What it does

- **Connects to any station.** Type `robot.local`, `10.0.0.5`, or the address
  you open the station's web interface at. With no port it tries the
  station's default and the ports a proxy stands on, plain and TLS, all at
  once; with a port it tries that port both ways. The console's log
  (`View → Toggle Developer Tools`) says what it tried and which address
  answered. It reconnects by itself when the link drops, and says so while it
  does.
- **Several stations at once.** Each station the console is attached to is a
  **site**: its own bench in 3D, its own signals and its own timeline, in the
  one window. The bar names each site and says how its station is doing; `+`
  attaches another, and launching the app again with a `--station` adds that
  station to the window already open. One tree arranges every site, each
  component saying which is its own. Nothing is assumed about how two sites
  stand to each other: a site is a station with a bench and a recording.
- **Shows what is moving.** Every number the station reports is discovered as
  it appears, including from devices this console knows nothing about. The
  four that move most become lanes on their own; pin others from the list,
  and the lanes are as you said from then on. An agent can leave them to
  the console again (`signals.unpin` with no signal named).
- **Reads the bench.** A station groups its servos by serial port. The
  console reads each bus as the robot it is taken to be: six servos is a
  SO-101, eight an ElRobot, five the lamp, and a leader from a follower by the
  voltage its servos run on. Each robot is drawn in 3D from the URDF and
  meshes the station serves, moving as its servos report, and follows the
  same look as the rest of the interface. What was assumed rather than given
  is said in words, with where each fact came from, and everything a bench
  resolves to can be corrected a verb a call. That is all the
  console assumes: which arms a station has, how many, whether there is a
  lamp, where things stand and what a camera is mounted on are an agent's to
  say, through the link below. Nothing in the console is modelled on any one
  real bench.
- **Shows a robot from the moment it is known.** A station says which servos it has; its description is
  a few kilobytes, and the console has a low-poly copy of the arms and the lamp this repository
  describes. A robot therefore stands in as a translucent ghost — its own shape, at its place, moving
  with its servos — until the station's meshes have all arrived, then fades into the robot itself. A
  model the console has no copy of is drawn as its bones; a robot with no ghost at all rises into its
  place as before. The copies are made from the meshes in the repository by `scripts/make-ghosts.mjs`.
- **Shows the bench as a place, as often as you like.** The robots stand together in one 3D scene,
  on a lit floor, each at the place it was given, and cast shadows as they do
  on a table. Each arrives whole, rising from the floor once every part of it
  is read, and the camera makes room for it smoothly. A site's bench may be
  shown more than once: each view has its own rectangle and named camera, and
  one camera may be used by several views. The camera holds one still view of
  the bench by default; an orbit or a cinematic shot is something a person or
  an agent asks for, so that what moves is the robot and not the view.
- **Shows cameras live, and where they are.** Each camera the station records
  is a live picture beside the bench, decoded in the worker, so the main
  thread never carries a frame. Several cameras are each a stream of their
  own. Where each one is, an agent says: fixed to a link of an arm, it is
  drawn there and goes wherever the arm takes it; standing on the bench, it
  is drawn on a post at its place. Each camera has a colour of its own: the
  marker and its name on the bench, and the dot before its name on its
  picture, so with several cameras you can see which picture is which. Until
  someone says where a camera is, nothing is drawn for it.
- **Shows a servo's readings as signals.** Where each servo is, how warm
  it is, what it draws and on what voltage: each is a signal like any other,
  in the list, pinnable as a lane, with its history. A reading of a robot
  on the bench goes by the robot and its joint, as the bench names them:
  `Lamp shoulder` for where the shoulder is, `Lamp shoulder · current` for
  what it draws. They are left out of the lanes that appear by themselves.
- **Moves a servo, when a person allows it.** The bar's Motion panel allows
  agents to move servos on a site, one joint at a time, at most 64 ticks a
  call and slowly, inside the joint's calibrated range and under a torque
  limit. Motion is off until a person allows it and off again when the
  station disconnects. A move writes the measured pose first (on these
  servos a goal write also enables torque), watches current, temperature,
  voltage, status and direction, nudges out the servo's shortfall, and leaves
  the joint holding until `servos.release` lets go. The voltage floor is the
  servo's own where it is higher, otherwise 4.5 V on a 5 V leader bus and
  11 V on a 12 V one, so a leader is not blocked by a follower's floor.
  Other joints are free and can move under gravity, and the answer names any
  that did. An agent names the joint as the screen does (`"robot": "Lamp",
  "joint": "shoulder"`) and may say where it goes in degrees; the answer
  gives ticks and degrees together. The console is not a safety system: a
  person must watch.
- **Components made on the way.** An agent can define a new kind of
  component from a few parts (a number, bars, a table) that show the
  signals it names, and place it in the tree like any other. One defined for
  a robot is placed once per arm, and finds that arm's readings itself.
- **Is an MCP server, and tells you how to connect.** Any MCP client on the
  machine (ZCode, Claude Desktop) connects to the console over HTTP and works
  with the same methods as tools: it reads the layout and the bench, arranges
  the screen, says what the bench is, attaches or removes stations, makes
  components on the way — and sees the screen in a picture, before it begins
  and after each change. The console shows the URL to give a coding agent on
  its first screen and under Agent in the bar; the page it returns describes
  the API and how to connect.
- **One timeline for everything.** The whole recording on one strip, the
  visible window inside it, and a row per part of the station showing when its
  queues produced new data — however long the recording is: it is sampled a
  point at a time where it is too long to walk through, so a station that has
  recorded for hours answers in seconds. The panel is there from the first
  frame, saying that history is being sampled.
- **Scrub, zoom, pan.** Drag the timeline to read any moment back, with the
  frame number and the values under the cursor. Scroll to zoom. Hold Shift
  and drag to pan. `Space` returns to live.
- **The recordings of several sites on one clock.** A `recordings` component
  puts each site's recording on one band, a row each, on the console's clock:
  the console has measured each station's clock against its own (off the
  pings), so two recordings stand beside each other as they happened. Drag
  on it to put every site at one moment, each by its own station's clock;
  scroll and Shift-drag zoom and pan them all; `Space` returns them all to
  live. An agent does the same with `sites.seek` and `sites.live`.
- **Tells you when it cannot.** A station that speaks another protocol
  version, an address that is not one, a station that is unreachable: each is
  stated in words, and nothing is retried that cannot succeed.

The interface is drawn with PixiJS in a Web Worker, so the main thread is
left to the station's frames, the input and the page around it. Every signal
trace is one shader on the GPU, which reads the samples from a texture and
measures each pixel's distance to the line, and text is bitmap glyphs; the
main thread builds a scene thirty times a second at most and makes nothing
in between that it can keep. Following a station, the main thread is idle 94%
of the time; with two stations in one window it took 1.3% of a core against
0.7 for one, measured over 45 seconds without a profiler. WebGPU is used
where the machine has it, and WebGL otherwise.
The robots are drawn with [PixiJS 3D](https://github.com/pixijs/3d) on the
same canvas, between the panels and the text over them. Text, controls and
the signal list are ordinary DOM. The fonts are bundled (Inter, JetBrains
Mono, IBM Plex Sans and Mono, Barlow Semi Condensed; SIL Open Font Licence),
so the console looks the same on every platform and offline.

## What it does not do yet

- Show a video camera's frames as they were recorded while the timeline is
  paused. A thermal camera's are (below); a video camera's tile goes on
  showing live frames.
- Stand a robot in as a ghost on a tile: the low-poly shapes are drawn on a
  bench; a robot a site has no bench for appears whole, in its tile.
- Keep a layout from one run to the next, per set of connected devices or at
  all (which sites were shown is kept); the kinds made on the way; and put
  an agent inside the console. The link is there (below), as an MCP server
  among other things: an agent outside rearranges the screen while you
  watch, and the screen can be put back as it stood after any change.
- Link sites to each other, or let what one station reports make another
  station act. A station mirrors its own motors within itself; from one site
  to another the console reads and shows, and sends nothing. Links between
  sites, and acting, are designed for and not built. (The one command the
  console can send is the guarded servo move above, on a site a person
  allows.)
- Let a person correct what a robot is taken to be, other than through the
  console's API. An agent, inside or outside the interface, is a later step.
- Make a component of parts other than a number, bars and a table: a
  sparkline of its own, a camera's picture or a robot in 3D inside a
  component made on the way.
- Keep the kinds made on the way from one run to the next.
- Draw the Dogzilla: the repository has no description of it.
- Change a robot's description: it uses what the station serves.
- Send commands, or anything else that changes the station's state. The one
  exception is the guarded servo move above, on a site a person allows.
- Find stations on the network; you type an address.
- Authenticate or pair with a station. It tries `ws://` and `wss://` alike,
  and has no credentials of its own.
- Update itself.
- Package for Windows or Linux. The configuration is there; it has only been
  built for macOS on Apple silicon.

## The screen is a tree

What is on the screen, and where, is one piece of data: a **tree of station**.
Rows and columns share their space by weight; a component is a leaf. A tree
cannot describe two things in one place, and it fits any window, so a person or
an agent can arrange the screen by writing one down and change it with one
number. Before anyone says otherwise, one is made from what is connected: the
bench takes the main area, the cameras and the signal traces take a column
beside it, and the timeline lies along the bottom.

```json
{
  "column": [
    { "row": [
      { "kind": "bench", "weight": 3, "options": { "camera": "main" } },
      { "column": [
        { "kind": "bench", "key": "inspect", "weight": 1, "options": { "camera": "overhead", "frustums": "all" } },
        { "kind": "camera", "key": "camera:…" }
      ], "weight": 1 }
    ] },
    { "kind": "timeline", "min": 230, "weight": 0.15 }
  ]
}
```

The kinds built in are `bench` (a view of the whole station in 3D; a site may
have several, each keyed and looking through its own named camera), `robot`
(one robot in 3D, by key), `camera` (one camera live, by key), `thermal` (one
thermal camera live, by key), `signals` (the signal traces), `timeline`, and
`recordings` (the recordings of several sites on one band, one to a console). A
tree names them; what each needs from a station, and the least room it takes,
is in one library (`src/layout/kinds.ts`), where a kind defined on the way
from shared parts will join them.

A `robot` tile is for a site whose robots are not on its bench: where the tree
gives the site a `bench`, its robots stand there, and a `robot` tile would stay
empty. A close-up of one robot is a bench view whose camera targets the robot
by its label or its key (`"target": { "robot": "Lamp" }`, or a `close-up` shot
with that subject), or one of its links, where the link is as the camera
comes to it (`"target": { "robot": "Lamp", "link": "head" }`).

With several sites, every component may say which is its own (`"site"`, by
the id `console.describe` gives it); one left out is the first site's.
`signals` and `timeline` are a site's own — one of each in a site, with no key
— and a robot's or a camera's key is looked up in its component's site alone,
since two stations may well have the same keys. A `bench` may stand several
times in a site: the unkeyed one is its default view, and further views are
named by their `key`. Before anyone says otherwise, several sites get a
column each, side by side, every site its main area over its own timeline. A
site the console does not have is refused in words, and a tree that forgets a
site is warned of it.

The **recordings** band is the one component that belongs to no site. It puts
the recordings of the sites on one clock, the console's: a row a site, its
stretch, what each moment recorded, the window its timeline shows and where
its cursor is, over one axis with ticks. Each station keeps its own wall
clock; the console measures each against its own off the pings (the quickest
of the last sixteen) and takes the difference off. Until a station's clock has
been read its row stands on its raw time and says so. Dragging on the band
pauses every site it shows and puts each cursor at the same moment on its own
station's clock; the wheel and Shift-drag zoom and pan them all; `Space`
returns them all to live. It is placed like any other component, above the
sites' row as `{"kind": "recordings", "weight": 0.2}`, and its `sites` option
names which to show: every site where none is named.

A camera is placed as the kind that shows what it records. The console reads
it off the queue the camera records to: a HikMicro thermal camera is a
`thermal`, and a tree that places it as a `camera` is refused, in words that
say why. A camera whose stream no component shows (a queue of a type the
console has no kind for) is placed as nothing: it is on the bench, and an
agent is told so rather than given a tile that would stay empty. A thermal
camera's tile shows its frames in false colour and, where the station kept
the camera's calibration, what the picture measures in degrees Celsius: the
least and the most of it, and the centre's own, with a cross marking the
point it is read at. The palette is an option of the component, set in a tree
or on its panel (`layout.options '{"panel":"thermal","options":{"palette":"arctic"}}'`:
`arctic`, `iron` (the default), `silver` or `terminator`); what a kind takes
by way of options is in the library, and what it does not take is refused in
words. While the timeline is paused, a thermal camera's picture is the frame
recorded at the moment shown, found from the station's index, and the tile
says it is a recorded frame and when. It can be mounted on a robot or stood
on the bench like any camera.

A site's **view cameras** are the console's, not the station's. Each is a named
camera with an orbit, or a cinematic shot expanded into one; a bench view names
the camera it looks through in its options (`"camera": "main"` where none is
named), and any number of views may use the same camera. Changing a camera
moves every view that uses it, while each view keeps its own rectangle and
aspect. `views.list` says the views and cameras; `views.camera` makes or
changes one; `views.view` switches a view to another camera and chooses whose
frustums it draws (`"frustums": "all"`, or a list of view or camera names; any
other name is refused with the ones there are);
`views.remove` takes a camera out when no view uses it. An overhead inspector
view with `frustums: "all"` draws every other view's camera as a wireframe and
a faint volume, so you can see where each stands and what it covers. A station
camera has no frustum: the bench draws a placed one where it is, in every view
of its site, as a small camera body with a lens and an arrow along where it
looks.
`screenshot` with the view's panel (`"panel": "bench close"`, or `"bench"` for
the unkeyed view) returns a picture of one view, cropped to its rectangle;
`views.visibility` samples a view's orbit and reports the fraction of each
robot's box that is in frame (frustum-only, not a pixel measure).

An **orbit** is a list of viewpoints (a named one, or azimuth, elevation and
distance, with what it looks at and its lens), how long to rest on each and how
long the move takes. The camera walks it until another orbit arrives, then
goes from where it is to the new one's first point. Its corner says which
viewpoint it is at. The default is the still `still` preset; `library.list`
names the presets — `still`, `overview`, `close`, `overhead` — and in full
(or the `cockpit://library` resource) gives their whole orbits, and `views.camera
'{"orbit":"overview"}'` selects one for the site's first view's camera, which
is the camera a call means where it names none.

A **cinematic shot** is a smaller vocabulary expanded into an orbit: its name
(`establishing`, `arc`, `orbit`, `close-up`, `hero`, `top-down`, `dolly-in`,
`dolly-out`, `crane`, `profile`), a subject (`bench`, the default, or a robot's
key), a framing (`wide`, `medium` or `close`), how far round (`arc`), how high
(`elevation`), the lens, the times and the direction. Its distance stays a
multiple of the fit computed from what is actually on the bench, so a shot
keeps its subject as robots arrive or move. `views.camera
'{"camera":"hero","shot":{"shot":"arc","subject":"bench","arc":180}}'` is one.

A layout written before named cameras, with `options.orbit` inline, still
works: the orbit becomes the camera the view names, or the view's own name
where it has none.

A layout can be opened with: `?layout=<the tree as JSON>` in the renderer's
address, with `?theme=` and `?station=`. Whichever way the tree changes, the
screen goes to the new arrangement rather than jumping: every part travels
from where it was to where it is going, a new one grows into its place, and
the first arrangement grows into place when the console opens.

## An agent says what the bench is, and arranges the screen

The same tree can be set by an agent outside the console, while you watch and
comment. The console listens on this machine whenever it runs (start it with
`COCKPIT_AGENT=0` if it should not). The link is an HTTP endpoint on
127.0.0.1 only, protected by a token: `http://127.0.0.1:47632/mcp` unless
that port is taken, and a token made once and kept, so that a client's
configuration stays the same from one run to the next.

### Give a coding agent the URL

The console shows the link's guide URL on its first screen, and under
**Agent** in the bar once it is open. It is
`http://127.0.0.1:<port>/agent/<token>`; the same URL is in `agent.json` as
`guide`, and `scripts/agent.mjs mcp-config` prints it too. The same page is
at `/agent` with the token in the `Authorization` header. Paste the URL into
a coding agent's chat: the page it returns is Markdown with the console's API,
the ready MCP entry (token included), the resources to read first, and the
first-screen flow for attaching a station. The URL carries the token and is
the key to the console: it is reachable only from this machine, but anyone
who holds it can arrange the screen and, on sites where Motion is allowed,
move servos.

The token is random, made on the first run and kept in `agent.token` (mode
0600), so the URL and a client's configuration stay the same from one run to
the next. A new profile gets a new token. The token is not written to the
console's log.

With no site yet, an agent asks the person for a station address and calls
`sites.add`; `sites.remove` takes a site out and must name it. Neither sends
anything to the station: the console only reads it, as it does when a person
connects one.

Agent motion is separate, and a person's to allow: the bar's **Motion**
panel has a switch for each site, off by default and off again when the
station disconnects. Where it is on, `servos.list` says where each joint is
and, in full, what each bus and motor has — including the station's own
connection, kept apart from the freshness of its readings — `servos.move`
moves one servo a small bounded
step inside its calibrated range and leaves it holding, and `servos.release`
lets go. A motor with torque off reports `goal: null`: its goal register is
stale then, not a command of zero. The same methods are `servos_list`,
`servos_move` and `servos_release` over MCP; `servos.list` is read-only, the
other two are not. A move is refused in words on a site where motion is not
allowed.

A read answers a summary: a few lines of words that end with what is wrong
in what was read, and beside them only what a next call names. Every read
(`console.describe`, `servos.list`, `bench.describe`, `signals.history`,
`library.list`, `layout.get`) takes the same narrowing: `site` beside the
call, `robot`, `joint`, and `detail`, which is `"problems"` (only what is
wrong, or that nothing is), `"summary"` (where none is said) or `"full"`
(everything, as a read answered before). A site, a robot or a joint that is
not there is refused with what there is. What is wrong is one list of what
the console itself judges (a station not connected, readings gone stale, what
keeps a servo from being moved, a robot not drawn, a camera placed nowhere or
showing no frame, a panel that shows nothing, a site the tree places
nowhere); each problem names what it is about, so the next read is of exactly
that. In full, `bench.describe` gives for every link of a robot the console
has drawn where its frame's origin is and where its x, y and z axes point on
the bench, as unit vectors and in words, and every placed station camera which
way it looks, on the bench and to a robot it is on (the summary says it too),
and `signals.history` a signal's samples, a joint's position in ticks and in
degrees by the description; `signals.history` takes `"ago"`, seconds before now on the console's
clock as `sites.seek` counts them, and reads from then until now.

A call names things as the screen does. A robot is its label (`Lamp`) or its
key (`bus:…`), a joint its name in the robot's description (`shoulder`) or
its number counted from 1 at the base, a station camera its label or its key,
and a servo's reading its robot, joint and field; the keys and numbers a read
gives go on working, and a label two things of a site share is refused with
their keys. Answers say the same names back: `servos.list` gives each joint
its name, and a change names a robot by its label where no other of its site
has the same. Ticks and degrees go together: `servos.move` takes `to` and
`by` in ticks or `toDeg` and `byDeg` in degrees, `servos.pose` takes `poses`
in ticks or `posesDeg` in degrees, and the servo answers and the history of a
joint's position give both. A step's degrees are the servo's own; an angle is
"by the description", the limits of the robot's description laid over the
servo's calibrated range, which is the angle the joint is drawn at and never a
measurement. Which way a joint goes is said on the bench: `servos.list` says
what a few more ticks do to each joint of a drawn robot, in the robot's own
directions from the pose it stands in now ("more ticks tip the head back and a
little up").

The screen's views and cameras are the agent's too: `views.list`,
`views.camera`, `views.view` and `views.remove` arrange them, `screenshot`
with a view's panel returns a picture of one view, and `views.visibility` says
what its orbit keeps in frame. An overhead view with `frustums: "all"` is the quickest way to
see where every camera stands and what it covers.

```bash
node scripts/agent.mjs sites.add '{"address":"robot.local:8889"}'
node scripts/agent.mjs --site bench-b-lan sites.remove
node scripts/agent.mjs --site bench-a views.camera '{"camera":"hero","shot":{"shot":"arc","arc":180}}'
node scripts/agent.mjs --site bench-a views.visibility '{"view":"default","samples":16}'
```

### As an MCP server

The console speaks the Model Context Protocol over Streamable HTTP: the
methods below are its tools (`layout_place` is `layout.place`), and the
screen, the layout, the bench of each site and the console are resources to
read before changing anything. To connect a client, have the console write
its entry:

```bash
node scripts/agent.mjs mcp-config
```

It prints a ready-made entry with the token in it, to paste as it is, and the
guide URL for an agent's chat. In ZCode that entry goes under `mcp.servers`
in `~/.zcode/cli/config.json` (or through Settings → MCP):

```json
{
  "mcp": {
    "servers": {
      "station-cockpit": { "type": "http", "url": "http://127.0.0.1:47632/mcp", "headers": { "Authorization": "Bearer …" } }
    }
  }
}
```

Claude Desktop takes the same entry under `mcpServers`. A client that only
talks to servers over their input and output reaches it through
`mcp-remote` (`scripts/agent.mjs mcp-config` writes that command too). A
client that cannot show the token keeps working after the console restarts;
it is told nothing when the console is not running.

The screen, the layout, the library (the kinds of component and the camera's orbit presets), each site's bench and the console are resources to read before changing anything. The server can **show the screen**. Its `screenshot` tool answers with a
picture of the console's window as it is now — the whole window, at its own
size, as a png — and `cockpit://screen` is the same picture as a resource. An
agent that arranges a screen takes one before it begins and another after
each change, where a person at the screen would only look. `scale` (0.25 to
2) makes the picture smaller or larger than the window, and `format: jpeg`
makes it smaller to carry. The picture is taken by the compositor without
changing the window: not its size, not its scale, and nothing flickers on
the screen. It is taken the same with the window minimised, the app hidden
or the window behind others, and shows what was last changed there too:
while the link is on, the console goes on drawing where nobody can see it,
which costs what drawing where somebody can costs.

With `panel`, the picture is of **one panel** of the screen, cropped from the
window: `screenshot {"panel": "timeline"}`. A panel is named as the line
drawing of `layout_get` and a change's receipt name it, by its kind and its
key (`bench`, `bench close`, `camera camera:top`); or by the title it shows on
the screen (`Top camera`, without regard to case); or by its kind alone where
its site has one of that kind. `site` says which site's panel, the first
where none is named. A name that fits no panel is answered with what the
site's panels are called, and one that fits two (a robot's tile and a panel
of its readings both show the robot's name) with each by its kind and key.
A bench view is a panel like any other, so one view's picture is
`screenshot` with `"panel": "bench"`, or `"bench <key>"`.

A **station camera's panel** (a `camera` or a `thermal`) is pictured as the
frame it is showing, at the frame's own size, and not as its rectangle of the
screen, where a frame of 1280 × 720 may be drawn 176 pixels wide. The words
under the picture say that it is the camera's own frame, its size, whether it
is live or the frame recorded at the moment the timeline is paused on (which
a thermal camera is held at), and the station's moment of the frame. A
thermal camera's frame is as the panel draws it, in its palette. `scale` and
`format` apply to the frame. A panel with nothing to picture (a camera that
has shown no frame yet, a timeline with no recording, a panel no scene has
placed) is an error that says why, never a blank picture.

### From a terminal

```bash
node scripts/agent.mjs agent.describe                    # the methods, and what each takes
node scripts/agent.mjs console.describe                  # the console in a few lines: each site's station, robots, cameras and lanes,
                                                         # and what is wrong, each problem with what it is about
node scripts/agent.mjs console.describe '{"detail":"problems"}'   # only what is wrong, or that nothing is; any read takes it
node scripts/agent.mjs console.describe '{"detail":"full"}'       # everything: every site with its station (every queue of its latest frame,
                                                         # robots and where they stand, cameras and what each shows, signals) and its
                                                         # timeline (following live or paused, its window, its cursor, how far its
                                                         # station's clock is from the console's); the window and the layout
node scripts/agent.mjs library.list                      # the kinds of component and the orbit's viewpoints and presets, by name;
                                                         # in full, the options each kind takes and the orbits themselves
node scripts/agent.mjs layout.get                        # a line drawing of the tree, each panel by its name with its size and its
                                                         # title, and why a panel shows nothing; in full, the tree as JSON too
node scripts/agent.mjs layout.resize '{"panel":"bench","weight":2}'
                                                         # the tree is changed a verb a call. A panel is named as screenshot takes
                                                         # it: by its kind and key ("bench close", "camera camera:top"), by the
                                                         # title it shows ("Lamp"), or by its kind alone where its site has one
node scripts/agent.mjs layout.options '{"panel":"Thermal 1","options":{"palette":"arctic"}}'
                                                         # what a kind makes of its component: here, a thermal camera's colours;
                                                         # "merge": true adds them to the options the panel has
node scripts/agent.mjs layout.place '{"kind":"robot","key":"Lamp","beside":"bench","side":"right"}'
                                                         # a component that is not on the screen, beside a panel that is; without
                                                         # "beside", beside the whole screen. A robot or a camera by its label or key
node scripts/agent.mjs layout.move '{"panel":"Lamp","beside":"timeline","side":"above","weight":0.5}'
node scripts/agent.mjs layout.swap '{"panel":"bench","with":"signals"}'
node scripts/agent.mjs layout.replace '{"panel":"signals","withKind":"bench","withKey":"close","withOptions":{"camera":"close"}}'
node scripts/agent.mjs layout.remove '{"panel":"bench close"}'
                                                         # each is one change with one receipt, made whole or refused in words;
                                                         # layout.set shows a whole tree at once, and layout.reset the default
node scripts/agent.mjs views.camera '{"orbit":"overview"}'  # the first bench view's camera: still, overview, close or overhead; or the points themselves:
node scripts/agent.mjs views.camera '{"orbit":{"points":["overhead",{"name":"the lamp","target":{"robot":"Lamp","link":"head"},"distance":0.5}],"dwell":6}}'
                                                         # a point may look at a robot, by its label or its key, or at one of its links
node scripts/agent.mjs console.restore '{"to":40}'        # the screen as it stood after change 40: whatever was changed since is
                                                         # put back, the panels, the benches, the cameras, the lanes, the timelines;
                                                         # to take change 41 back, restore to 40; 0 is the console as it was found
node scripts/agent.mjs bench.describe                     # the bench: where each robot and camera is, a line each
node scripts/agent.mjs bench.describe '{"robot":"Lamp","detail":"full"}'
                                                         # one robot whole: what it is taken to be, where each fact came from, and
                                                         # where each of its links is on the bench and which way its axes point
node scripts/agent.mjs bench.set '{"thing":"bus:…","label":"the left arm","role":"follower"}'
                                                         # what a thing of the bench is: a robot or a station camera, by its
                                                         # label on the screen or its key. What the call does not name stays
node scripts/agent.mjs bench.place '{"thing":"the left arm","at":{"x":-0.4,"y":0,"z":0}}'
                                                         # where it is, in metres from the middle of the bench's floor (x to the
                                                         # right, y up, z towards the operator); "up" and "front" turn it
node scripts/agent.mjs bench.place '{"thing":"Camera 1","on":"the left arm","link":"gripperframe"}'
                                                         # the camera fixed to a link of that robot: it is drawn there,
                                                         # and goes wherever the arm takes it
node scripts/agent.mjs bench.place '{"thing":"Camera 1","at":{"x":1.1,"y":0.5,"z":0.7},"front":{"x":-1.1,"y":-0.5,"z":-0.7}}'
                                                         # or standing on the bench: where its lens is, and where it looks.
                                                         # A place is said whole; the thing alone takes it back
node scripts/agent.mjs bench.paint '{"thing":"the left arm","part":"body","baseColor":"#f26b1d"}'
node scripts/agent.mjs bench.paint '{"thing":"the left arm","link":"gripper","part":"servos","baseColor":"#1b1b1b","metallic":0.6}'
                                                         # what it is made of, a part a call: the robot's own or one link's, its
                                                         # material said whole by its fields; none of them takes the part back
node scripts/agent.mjs bench.link '{"from":"the leader","to":"the left arm"}'   # which robot drives which; bench.unlink takes it back
node scripts/agent.mjs bench.remove '{"thing":"the left arm"}'   # everything said of one thing taken back; bench.reset, of the whole bench
node scripts/agent.mjs servos.list                        # a line a joint: its name, ticks, degrees by the description, free or
                                                         # holding, which way more ticks move it on the bench; in full, every register
node scripts/agent.mjs servos.list '{"robot":"Lamp","joint":"shoulder"}'
                                                         # one joint's servo, and what is wrong with it
node scripts/agent.mjs signals.history '{"robot":"Lamp","joint":"shoulder","ago":20}'
                                                         # what the joint did in the last 20 seconds, in a sentence, in ticks and degrees
node scripts/agent.mjs servos.move '{"robot":"Lamp","joint":"shoulder","byDeg":5}'
                                                         # a robot by its label, a joint by its name, a step in degrees: where
                                                         # a person has allowed Motion; "bus" and "motor", "to" and "by" as before
node scripts/agent.mjs servos.pose '{"robot":"Lamp","posesDeg":[{"shoulder":72},{"shoulder":70}]}'
                                                         # a short chain of poses, in degrees by the description or in ticks ("poses")
node scripts/agent.mjs signals.pin '{"robot":"Lamp","joint":"shoulder","field":"current"}'
                                                         # a servo's reading as a lane, which shows it as "Lamp shoulder · current"
node scripts/agent.mjs --site bench-b-lan bench.describe  # a call about one site's bench names its site beside its parameters;
                                                         # left out, it is the first site's
node scripts/agent.mjs sites.seek '{"toMs":1760000000000}'  # every site at one moment on the console's clock, each by its own station's;
                                                         # "sites": ["id", …] for some of them
node scripts/agent.mjs sites.seek '{"ago":30}'              # the same, the moment said as seconds before now
node scripts/agent.mjs views.camera '{"orbit":"overhead"}' --in 20  # a change asked ahead: held, and made twenty seconds from now
node scripts/agent.mjs layout.reset --at 1760000005000    # the same, at a moment on the console's clock (`atMs` beside the parameters)
node scripts/agent.mjs sites.live '{"sites":["id"]}'        # those sites following their stations again
node scripts/agent.mjs sites.add '{"address":"robot.local:8889"}'  # a station attached from the first screen; the console connects by itself
node scripts/agent.mjs --site bench-b-lan sites.remove    # a site taken out; it must be named
node scripts/agent.mjs component.define '{"name":"servo-panel","what":"One arm\'s servos: how warm each is, and what each draws","of":"robot","title":"Servos of $label","parts":{"column":[{"bars":{"bus":"$key","field":"temperature","min":20,"max":80}},{"table":{"bus":"$key","fields":["current","voltage"]}}]}}'
                                                         # a kind of component made on the way, from parts; "$key" is the
                                                         # key of the arm it is placed for. Then:
node scripts/agent.mjs layout.place '{"kind":"servo-panel","key":"bus:…","beside":"bench","side":"below"}'
node scripts/agent.mjs component.remove '{"name":"servo-panel"}'
node scripts/agent.mjs --events                           # told of each change as it happens
node scripts/agent.mjs screenshot screen.png              # a picture of the console's window as it is now (the MCP
                                                         # server's `screenshot` tool): [--scale 0.5] [--format jpeg]
node scripts/agent.mjs screenshot top.png --panel "camera camera:top"   # one panel's picture; a camera's is its frame at its own size.
                                                         # [--site <id>] where the console shows several sites
```

What is said about a bench is kept for that bench between runs, and is that
bench's own: two sites with the same adapters and cameras are told the same
things.

Where a camera is, nothing on a station says: until someone says, it is shown
live and is not on the bench (`bench.describe` says so, among what is wrong).
A camera fixed to a robot is named by one of the links of the robot's
description (`bench.describe` in full lists them, each with where it is on
the bench); its place says whereabouts on the link and
which way it looks. On the bench it is drawn at that link, with its name over
it and a line to its tile, and it moves with the arm. A camera standing on
the bench is drawn on a post at its place. What a place leaves out is the
console's default, and `origins` says which facts were given and which
assumed.

Every answer is JSON: a result, or what was wrong in words (`"the station
has no camera camera:9"`, `"side" is left, right, above, below; "up" is not`).
A tree is shown only if every component in it can be placed; what cannot be is
said, and the tree on the screen is left as it was. A method is one verb, and
its arguments are names and numbers: the tree and a bench are changed a verb a
call (`layout.place`, `layout.move`, `layout.swap`, `layout.remove`,
`layout.resize`, `layout.options`, `layout.replace`; `bench.place`,
`bench.set`, `bench.paint`, `bench.remove`, `bench.link`, `bench.unlink`,
`bench.reset`), each made whole or refused whole, and no method takes a list of
operations. An agent inside the console would call the same methods.

Everything that alters what the console shows is a numbered change, whoever
made it: an agent, a person at the screen, or the station. A call that
changes something answers with the change's receipt, not with the state
after: its number, who made it, when, when the screen shows it at rest
(`doneAtMs`), and each thing it altered (a tree's, each panel placed, taken
off, moved among the others or given another share, one entry a panel); what
the console is now is read
(`layout.get`, `bench.describe`, `views.list`). `console.wait '{"change":41}'`
answers when that change is done, and `console.changes '{"since":41}'` lists
what was changed after it, a person's changes among them.
`console.restore '{"to":40}'` puts the screen's arrangement back as it stood
after that change, and `'{"to":0}'` as the console was found: the panels, the
kinds defined on the way, and each site's bench, view cameras, lanes and
timeline. It is a change itself, so restoring to the number before it undoes
it; its receipt says of each thing put back whose change that was, and it
puts a person's changes back as it does an agent's. Which sites are attached,
whether Motion is allowed and where a servo is are never put back. Every
answer says, beside its result, when it is and which change the screen has
drawn: `"console": { "nowMs", "change", "drawn" }`; a picture's caption says
which change it shows.

An agent is slow between calls, so it lands changes on a beat by asking for
each ahead of time. A call that changes what the console shows may say when,
beside its parameters as it says its site: `"atMs"`, a moment on the
console's clock, on `/rpc` and as an argument of the MCP tool; every verb of
the tree and of the bench may, and no read. It is answered
at once with what is waiting, and the console makes the change at that
moment as a call made then would be. The log says what became of it: the
change, the moment asked for and how late it was made, or why it could not
be made. `console.changes` lists what is still held, `console.wait` with no
change named waits for it, and `console.restore` drops it. At most 32 changes
are held, each at most 10 minutes ahead, and none outlives a reload of the
page or a restart of the console; a moment already past is made at once.
Motion is never set for a later moment: the servo methods refuse `atMs`.

## Install and run

There is no release yet. Build from source; see below.

To open the console on a station, name it at start: `npm start -- --station
robot.local:8889` (or `COCKPIT_STATION=robot.local:8889 npm start`). Name
several to open on several: `--station bench-a.local:8889 --station
lab.local:8889`, or `COCKPIT_STATION=bench-a.local:8889,lab.local:8889`. It
connects by itself, and its MCP server is on from then on; launching the app
again with a `--station` while its window is open adds that station to it as
another site. Without a station it opens on its form, with the sites it
showed before, and with the coding-agent card: an agent can attach the first
station from there.

## Develop

```bash
cd software/station/clients/station-cockpit
npm ci
npm run install:electron   # the repository's .npmrc does not run install scripts
npm run dev                # renderer with hot reload, opened in Electron
```

`npm run dev` opens the console against any station you can reach. To develop
against a station on this machine without hardware, run the mock station over
a real socket and connect to the address it prints:

```bash
npm run build:e2e
node test-support/mock-server.mjs     # prints MOCK_STATION_URL=ws://127.0.0.1:<port>/api
npm run make:ghosts                   # after a robot's meshes change: the low-poly ghosts the arms stand in as,
                                      # from station-viewer/public/devices and hardware/lamp
```

### Checks

```bash
npm run type-check         # svelte-check for the renderer, tsc for Electron and tooling
npm run lint
npm test                   # the logic that can run without a window
npm run test:e2e           # builds, then drives the built app in Electron
npm run profile            # ten seconds of following a station, sampled; run it before and after a change
npm run profile -- 10 main # the same with the HUD on the main thread, where the profiler sees the drawing
COCKPIT_LIVE_STATION=robot.local:8889 npm test -- bench/live
                      # the bench against a real station, read-only; skipped without the variable
COCKPIT_LIVE_STATION=robot.local:8889 npm test -- timeline/live
                      # the timeline's overview against a real station, a read at a time, and how long each took
                      # (in station-client: npm test -- thermal/live, a real thermal camera's frames as degrees Celsius)
```

Two settings in the renderer's local storage force a fallback, to look at it:
`normacore-cockpit.hud` set to `main` draws on the main thread instead of in
the worker, and `normacore-cockpit.backend` set to `webgl` draws with WebGL,
as a machine without WebGPU does.

### Design boards

```bash
npm run board                 # the sample station and the renderer; prints what to open
npm run board -- --open       # the live direction board, in Electron
npm run board:capture         # the direction board captured, under design/out/directions,
                              # and every robot in one pose, under design/out/robots
BOARD_ARM=elrobot npm run board  # the sample station reports the ElRobot
```

The boards compare three visual directions on the same station at the same
moment: `carbon` (the default), `daylight` and `cockpit`. Any of them can be
used on its own with `?theme=daylight` in the renderer's address.

The end-to-end tests start a mock station on loopback, launch the built app
with a profile of their own, and connect to it over the network. Screenshots
from each run are left in `test-results/`.

### Package

```bash
npm run package:dir        # an unsigned app bundle under release/, for a size check or a local run
```

Measured on macOS arm64, Electron 45.5: the app's own code is 3.55 MB, of
which about 0.6 MB is the 3D renderer (it is on disk twice, once for the
worker and once for the main-thread fallback; one of the two runs). The
bundle is 254 MB unpacked and 129 MB zipped with the Finder's compressor,
nearly all of it Electron.

## How it is put together

```
electron/          the main process: a window, a menu, and nothing else
  stations.ts       the stations asked for on the command line and in the environment
  preload.ts        exposes the platform and engine versions; cannot import anything
shared/bridge.ts    the shape of what the preload exposes
src/
  console/          what a console shows: its sites, each a station with its status, lanes, robots
                    and timeline; the one tree; and when to read history
  lib/sites.ts      which sites the console showed, kept from one run to the next
  layout/           the tree of station: how the screen is divided, the library of kinds, the camera's orbit
  session/          the station this console is attached to, and what it learned
  bench/            what is on a station: its servo buses read mechanically, and what is said about them instead
  timeline/         the time axis, windows, and reads from recorded history; several sites'
                    recordings on one clock (merge.ts)
  robot/            robot descriptions and meshes as data; which robot a frame is from; the low-poly ghosts
                    a robot stands in as before its meshes (ghosts.ts, ghosts/)
  hud/              the interface as data (scene.ts), the directions (themes.ts), PixiJS drawing it;
                    the bench in 3D (bench.ts), every trace in one shader (traces.ts)
e2e/                end-to-end tests, and the mock station entry
```

The console is sandboxed: the renderer has no Node, the preload is the only
bridge and it carries no capabilities, and the content security policy allows
no `eval`, which is why `pixi.js/unsafe-eval` is imported. Stations are
reached over WebSocket directly from the renderer.

The robots' files are read from the station's web interface, which sends no
CORS headers; the app lets responses under `/devices/` through and nothing
else.

See [AGENTS.md](AGENTS.md) for the rules that are easy to get wrong, and
[../station-client](../station-client/README.md) for the protocol.
