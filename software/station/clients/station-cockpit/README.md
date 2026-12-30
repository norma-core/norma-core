# NormaCore Cockpit

A desktop console for stations that are somewhere else: a robot on the bench, a
machine on the shop floor, a Raspberry Pi on the other side of a bad Wi-Fi link.
The console is a client only. Nothing is installed on the station, and apart
from one guarded servo move that a person has to allow, it sends the station
nothing: it observes.

It is early. It shows what a station records as it records it, draws the robots
it reports in 3D from their own descriptions, and lets you scrub back through
what was recorded. Several stations can be open at once, each a **site** with
its own bench and its own timeline, in one window. A coding agent can drive it:
arrange the screen, say what is on the bench, and see the result.

![The console, following a station](docs/console-live.png)

*Shown against a simulated station; its four signals are the test telemetry.*

## What it does

- **Connects to any station.** Type `robot.local`, `10.0.0.5`, or the address
  you open the station's web interface at. With no port it tries the station's
  default port and the usual proxy ports, plain and TLS, all at once; with a
  port it tries that port both ways. It reconnects by itself when the link
  drops, and says so while it does. The console's log
  (`View → Toggle Developer Tools`) says what it tried and which address
  answered.
- **Several stations at once.** Each attached station is a site: its own bench
  in 3D, its own signals and its own timeline. The bar names each site and says
  how its station is doing; `+` attaches another, and launching the app again
  with `--station` adds that station to the window already open. Nothing is
  assumed about how two sites stand to each other.
- **Shows what is moving.** Every number the station reports is discovered as it
  appears, including from devices the console knows nothing about. The four that
  move most become lanes of their own; pin others from the list.
- **Reads the bench.** A station groups its servos by serial port, and the
  console reads each bus as the robot it is likely to be: six servos is an
  SO-101, eight an ElRobot, five the lamp, and a leader is told from a follower
  by the voltage its servos run on. What was assumed rather than given is said
  in words, with where each fact came from. Everything else (which arms there
  are, where each stands, what it is called, which camera is mounted where) is
  for a person or an agent to say, and is kept for that bench between runs.
- **Draws the robots in 3D.** Each robot is drawn from the URDF and meshes the
  station serves, moving as its servos report, on a lit floor, each where it was
  said to stand. Until its meshes arrive it stands in as a translucent low-poly
  ghost of its own shape, moving with its servos. A site's bench can be shown
  several times, each view through a named camera that holds still, follows an
  orbit, or plays a cinematic shot.
- **Shows cameras live, and where they are.** Each camera is a live picture
  beside the bench, decoded off the main thread. A camera placed on an arm's
  link is drawn there and goes where the arm takes it; one placed on the bench
  stands on a post. Each has a colour of its own, on the bench and on its
  picture. A thermal camera is shown in false colour, with what it measures in
  °C where the station kept its calibration, and while the timeline is paused it
  shows the frame recorded at that moment.
- **Shows a servo's readings as signals.** Where each servo is, how warm it is,
  what it draws and on what voltage are signals like any other, named by the
  robot and joint they belong to (`Lamp shoulder · current`).
- **One timeline for everything.** The whole recording on one strip, the visible
  window inside it, and a row per part of the station showing when it produced
  data. A long recording is sampled, so a station that has recorded for days
  answers in seconds. Drag to read any moment back, scroll to zoom, Shift-drag
  to pan, `Space` to return to live.
- **The recordings of several sites on one clock.** The `recordings` band puts
  each site's recording on the console's clock, having measured each station's
  clock against its own, so two recordings stand beside each other as they
  happened. Dragging it puts every site at the same moment.
- **Is an MCP server.** A coding agent on the same machine connects to the
  console and reads it, arranges the screen, says what the bench is, attaches
  stations, and takes pictures of the screen to see what it did. Every change is
  numbered and can be taken back. See [Connecting a coding
  agent](#connecting-a-coding-agent).
- **Moves a servo, when a person allows it.** On a site where a person has
  switched Motion on, an agent can move servos a few degrees at a time, slowly
  and under watch. See [Servo motion](#servo-motion).
- **Runs a DOGZILLA's built-in actions, when a person allows it.** A Yahboom
  DOGZILLA Lite is drawn on the bench posed from its 15 servos and tilted by its
  IMU, its numbers are signals named by joint, and behind the Motion switch an
  agent can run built-in actions (`dogzilla.action`) and stop a walk
  (`dogzilla.stop`). See [DOGZILLA](#dogzilla).
- **Sets a Wi-Fi lamp's light, when a person allows it.** Behind the same Motion
  switch, an agent can turn a lamp's light off or on and give it a colour and a
  brightness. See [Wi-Fi lamps](#wi-fi-lamps).
- **Sets a camera's capture format, when a person allows it.** Behind the same
  Motion switch, an agent can have a USB camera capture with another of the
  formats it offers, or stop its capture and start it again. See [Camera
  formats](#camera-formats).
- **Tells you when it cannot.** A station of another protocol version, an
  address that is not one, a station that is unreachable: each is said in words,
  and nothing is retried that cannot succeed.

The interface is drawn with PixiJS in a Web Worker, with WebGPU where the
machine has it and WebGL otherwise, so the main thread is left to the station's
frames and the input. Every signal trace is one shader, and text is bitmap
glyphs. Following a station, the main thread is idle 94% of the time. The robots
are drawn with [PixiJS 3D](https://github.com/pixijs/3d) on the same canvas. The
fonts are bundled (Inter, JetBrains Mono, IBM Plex Sans and Mono, Barlow Semi
Condensed; SIL Open Font Licence), so the console looks the same on every
platform and offline.

## What it does not do yet

- Keep a layout, or the components made on the way, from one run to the next.
  Which sites were open, and what was said about each bench, are kept.
- Show a video camera's recorded frames while the timeline is paused; a thermal
  camera's are.
- Let a person correct what the bench is taken to be on the screen. For now that
  goes through the agent link.
- Let what one station reports make another act, or link sites in any other way.
- Send a station anything but guarded servo moves, DOGZILLA built-in actions and
  neutral stop, a Wi-Fi lamp's light, and a USB camera's capture format (which
  may be none).
- Let a person set a camera's format on the screen: that is over the agent link
  only.
- Show a Wi-Fi lamp on the screen, or move one. Its light is read and set over
  the agent link; its numbers are signals like any other.
- Change a robot's description; it uses what the station serves. DOGZILLA Lite
  is drawn from `devices/yahboom-dogzilla-lite/lite3.urdf`; DOGZILLA Mini, Pro
  and Rider have no description in the repository, so they are listed and read
  but not drawn.
- Find stations on the network; you type an address.
- Supply WebSocket credentials or redeem Mesh pairing invites.
- Update itself, or come as a release.

## Install and run

There is no release yet: build from source (see [Develop](#develop)).

To open the console on a station, name it at start:
`npm start -- --station robot.local:8889`, or
`COCKPIT_STATION=robot.local:8889 npm start`. Name several to open on several
(`--station a.local:8889 --station b.local:8889`, or a comma-separated
`COCKPIT_STATION`). Without a station it opens on the sites it showed last time,
or, where there were none, on its form, with the card for connecting a coding
agent.

### Connect over Mesh

Cockpit can read and write Station's NormFS queues over encrypted Mesh.
The ordinary WebSocket build works without the plugin. To enable Mesh, install
Git, Rust 1.99 or later, a C11 compiler and CMake in addition to the desktop
[development tools](#develop). In this directory run

```sh
npm run build:mesh
npm start
```

The build pins the [ncmesh](https://github.com/norma-core/ncmesh) source
revision and builds the addon for the host platform. Set `NCMESH_SOURCE` to
a local Git checkout containing that revision to build without fetching it
from GitHub. On Windows, install Python and Visual Studio's Desktop
development with C++ workload. The build uses `node-gyp` to link the Rust
library against the pinned Electron version and downloads its headers on
first use. `npm run package:dir` builds and includes the plugin.

1. Choose **Show my Mesh ID** on the start screen. Cockpit keeps its
   identity in the app profile across restarts. Viewing the ID works offline.
2. On the [Station](../../bin/station/README.md#direct-queue-access-over-mesh)
   host, set `COCKPIT_MESH_ID` to that value and run
   `station --mesh --mesh-allow-peer "$COCKPIT_MESH_ID"`.
   **Without an allow list, every authenticated Mesh peer can read all queues
   and write to application queues, including commands.** Connection history
   includes peer IDs and network addresses.
3. In Station Viewer choose **Connections → Invite → Copy permanent invite**.
   Paste the link into **Station address** in Cockpit and select **Connect**.
   Anyone with a copy can pair while Mesh is on. Share it privately.
4. Cockpit saves the paired Station's public `ncmesh://<mesh-id>` in recent
   stations. Use this shorter ID to reconnect or for `--station`. Keep
   private links out of command lines and environment variables.

Cockpit and Station use `mesh.normacore.dev:443` for discovery over UDP
and TCP. They ask the configured relay for verified public volunteer relays.
A volunteer can see the connecting IP and traffic timing.
Once connected, peers exchange addresses over the encrypted
session and test direct UDP. They switch when the direct path wins the
latency and loss comparison. The Mesh ID stays the same. To use a private relay, set
`COCKPIT_MESH_RELAY` to its `host:port` before starting Cockpit and
configure the same relay on Station. DNS refreshes every 60 seconds.
Successful lookups replace the in-memory address set. Failed or empty
lookups preserve the previous answers.

The native plugin opens temporary loopback ports for the tunnel. Other
processes on the Cockpit host can use the local queue port with Cockpit's
permissions while it is open. Use a trusted host. Cockpit uses Mesh for queue traffic,
including camera streams. Its robot file loader still uses a web connection.
Station also serves the embedded Viewer and its files on Mesh virtual port 2.

To check a local build, run `npm run build` after building the plugin, then
`COCKPIT_TEST_STATION=/absolute/path/to/station npx playwright test e2e/mesh.spec.ts`.
The test uses a separate profile, a temporary Station and a loopback relay.

## The screen is a tree

What is on the screen, and where, is one piece of data: a tree. Rows and columns
share their space by weight, and a component is a leaf. A tree cannot put two
things in one place and fits any window, so a person or an agent can arrange the
screen by writing one down and change it one step at a time. Until someone does,
one is made from what is connected: the bench takes the main area, the cameras
and the signal traces a column beside it, and the timeline lies along the
bottom.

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

The kinds built in are `bench` (the station in 3D, through a named camera),
`robot` (one robot), `camera` and `thermal` (one camera, live), `signals` (the
traces), `timeline`, and `recordings` (several sites' recordings on one band).
What each kind shows, needs and takes as options is in one library,
`src/layout/kinds.ts`. An agent can also define a kind of its own from a few
parts (numbers, bars, a table) and place it like any other.

With several sites, a component says which is its own with `"site"`; one that
does not is the first site's. Each site has its own `signals` and `timeline`,
and may have several `bench` views. Until someone arranges it, each site gets a
column of its own.

A bench view looks through a **view camera**, which belongs to the console, not
to the station. A camera holds still by default; it can follow an **orbit**
(viewpoints, how long to rest at each and how long to travel between them) or a
**cinematic shot** (`arc`, `close-up`, `crane`, `dolly-in` and others, around
the bench or one robot), and several views can share it. A view with
`"frustums": "all"` draws the frustum of every other view of its site: where
that view's camera stands, with the view's name at its eye, and what it takes
in. It stands back to keep those eyes in frame. A station camera's frustum is
drawn where it is named (`"frustums": ["Camera 1"]`). A view never draws its
own, so `"all"` on a site's only view draws nothing, and the console says so.
However the tree changes, the screen travels from one arrangement to the next
instead of jumping.

A tree can also be given at start in the renderer's address:
`?layout=<the tree as JSON>`, beside `?theme=` and `?station=`.

## Connecting a coding agent

The console listens on this machine whenever it runs (start it with
`COCKPIT_AGENT=0` if it should not). The link is HTTP on `127.0.0.1` only,
behind a token: `http://127.0.0.1:47632` unless that port is taken. The token is
made on the first run and kept, so a client's configuration stays the same from
one run to the next.

**Give a coding agent the URL.** The console shows its agent URL on its first
screen, under **Agent** in the bar and at the top of its tray menu:
`http://127.0.0.1:<port>/mcp.md`. Paste it into a coding agent's chat. The page
it returns is the console's API, the MCP entry, and what to read first. It holds
no key: it says where the key is kept on this machine (`agent.json` in the app's
data folder, written with `~` for the home folder) and how to send it, so an
agent on this machine reads it from there. The page answers only a request made
to `127.0.0.1` or `localhost` with no `Origin`, so a web page cannot read it.

The key is the token. Anyone who holds it can arrange the screen and, on sites
where Motion is allowed, move servos, set the light of a Wi-Fi lamp and set or
stop a camera's capture. For an
agent that cannot read the file,
**Show MCP info** under the URL gives the guide URL with the key in it,
`http://127.0.0.1:<port>/agent/<token>`, which is reachable only from this
machine as well.

**Or add it as an MCP server.** With the console running,

```bash
node scripts/agent.mjs mcp-config
```

prints the agent URL and a ready entry with the token in it, as Claude Desktop
takes it, to paste into the client's configuration as it is:

```json
{
  "mcpServers": {
    "station-cockpit": { "type": "http", "url": "http://127.0.0.1:47632/mcp", "headers": { "Authorization": "Bearer …" } }
  }
}
```

It also prints the same entry for ZCode (under `mcp.servers` in
`~/.zcode/cli/config.json`, or through Settings → MCP), the `mcp-remote` command
for a client that only talks to servers over standard input and output, and the
guide URL.

**What an agent can do.** Each method is a tool over MCP (`layout.place` is
`layout_place`) and a call on `/rpc`:

- **Read** the console, a site's bench, its servos, a signal's history, the
  library and the layout. A read answers a short summary that ends with what is
  wrong; `"detail": "problems"` gives only what is wrong, and `"full"`
  everything. A read can be narrowed to a site, a robot, a joint, a link or a
  camera.
- **Arrange the screen** one verb a call (`layout.place`, `layout.move`,
  `layout.swap`, `layout.resize`, …), or set a whole tree with `layout.set`.
  Each call is made whole or refused in words, and the screen is left as it was.
- **Say what the bench is**: which robot is which, where each robot and camera
  stands, what it is made of, which arm drives which (`bench.set`,
  `bench.place`, `bench.paint`, `bench.link`, …).
- **Point the cameras**: views, named cameras, orbits and shots (`views.camera`,
  `views.view`, …).
- **See the screen.** `screenshot` returns a picture of the window, or of one
  panel (a camera's panel is its frame at full size). It works with the window
  closed to the tray, minimised or covered: while the link is on, the console
  keeps drawing where nobody can see it. Unseen it draws four times a second,
  and at full rate from the moment an agent calls until five seconds after the
  answer, so an agent at work finds it as a person in front of it would.
- **Attach and remove stations** (`sites.add`, `sites.remove`). Neither sends
  the station anything.
- **Change, wait and go back.** Every change answers with a numbered receipt.
  `console.wait` waits until the screen has drawn a change and is at rest;
  `console.restore` puts the screen back as it stood after any change, whoever
  made it. A change can be asked for a moment ahead, so an agent that is slow
  between calls can still land changes on a beat.

An agent names things as the screen does: a robot by its label (`Lamp`), a joint
by its name (`shoulder`), a panel by its title. Angles are in degrees "by the
description": where the servo sits in its calibrated range, laid over the
joint's range in the robot's description. That is the angle the joint is drawn
at, never a measurement.

The tray says which agents called in the last five minutes and what each is
calling: an MCP client by the name it gives when it starts (`clientInfo`), a
call on `/rpc` by its `X-Cockpit-Caller` header or its user agent.

`node scripts/agent.mjs agent.describe` lists every method with what it takes,
and the guide page says the same. From a terminal:

```bash
node scripts/agent.mjs console.describe                       # the console in a few lines, and what is wrong
node scripts/agent.mjs layout.get                             # the screen as a line drawing, each panel by its name
node scripts/agent.mjs layout.place '{"kind":"robot","key":"Lamp","beside":"bench","side":"right"}'
node scripts/agent.mjs bench.place '{"thing":"Camera 1","on":"Lamp","link":"head"}'
node scripts/agent.mjs views.camera '{"orbit":"overview"}'
node scripts/agent.mjs console.restore '{"to":0}'             # the screen as the console was found
node scripts/agent.mjs --site bench-b-lan sites.remove        # a call about one site names it
node scripts/agent.mjs screenshot screen.png --panel "Top camera"
```

## In the menu bar

While the agent link is on, closing the window does not quit the console: the
window hides, and the console goes on answering agents, with its stations,
bench and Motion as they were. Hiding changes nothing about Motion. **Quit**
(⌘Q, or in the tray's menu) ends it.

On macOS the console's tray sits in the menu bar as a small bar: the app's mark
(grey while no station is connected), then **S**, **A** and **M**.

- **S** is the stations attached: green while all are connected, orange with
  the count of connected ones while one is lost. It is left out with none.
- **A** is the agents that called in the last five minutes: blue while one is
  calling. It is left out with none.
- **M** is Motion: grey while off, yellow while a person allows it on a site,
  red and pulsing while servos move, with a red ring round the whole bar.

Its menu copies the agent URL, lists each station with its buses and Motion,
each agent with what it is calling, and says what moves the servos. It turns
Motion off, everywhere or on one site; it never allows it.
**Allow motion in the console…** opens the Motion panel, where a person does.
**Show console** brings the window back, as do the Dock icon and starting the
app again. **Copy version** above it says which build is running.

On Windows and Linux the tray is the app's square icon, with a dot in its
corner: red and pulsing while servos move, yellow while Motion is allowed,
orange while a station is lost; its tooltip says the rest.

Neither Windows nor a Linux panel has been tried.

### The tray on Linux

The icon is shown only where the desktop's panel shows tray icons. The console
cannot add that to a desktop; it can only tell whether it is there.

| Desktop | What it needs |
| --- | --- |
| KDE Plasma, Xfce, Cinnamon, MATE, Budgie | Nothing: the panel shows tray icons |
| GNOME | The AppIndicator extension, below |
| Sway, Hyprland and the like | A bar that shows tray icons, such as Waybar with its `tray` module |

On GNOME:

```bash
sudo dnf install gnome-shell-extension-appindicator       # Fedora
sudo apt install gnome-shell-extension-appindicator       # Debian, Ubuntu (Ubuntu has it already)
# log out and in again, then:
gnome-extensions enable appindicatorsupport@rgcjonas.gmail.com
```

To see whether a panel shows tray icons, ask it what the console asks; `(<true>,)`
is yes, and an error is no:

```bash
gdbus call --session --dest org.kde.StatusNotifierWatcher --object-path /StatusNotifierWatcher \
  --method org.freedesktop.DBus.Properties.Get org.kde.StatusNotifierWatcher IsStatusNotifierHostRegistered
```

The console asks every few seconds, so the extension may be turned on while it
runs. While a panel shows tray icons, closing the window hides it as elsewhere
and a click on the icon shows it again. Without one, closing quits, so that a
window is never hidden where nothing leads back to it, and the console says so
once where it was started: `no panel shows tray icons`. With `COCKPIT_AGENT=0` there is no tray, and closing
the window quits.

## Servo motion

The bar's **Motion** panel has a switch for each site, off at every start and
off again whenever the station disconnects. Where a person has switched it on,
an agent can move servos:

- `servos.move` moves one joint a small step, at most 64 ticks (about 5.6°),
  slowly, inside its calibrated range and under a torque limit, and leaves it
  holding.
- `servos.pose` takes several joints of one robot through a short chain of
  poses, at most twelve, as one gesture; `servos.plan` works out such a chain
  for a goal of the robot's point, moving nothing.
- `servos.release` lets go.

A move writes the measured pose first (on these servos a goal write also enables
torque), and is watched for current, temperature, voltage, status and direction.
Joints that were not moved are free, and can move under gravity. `servos.list`
says where each joint is, which way more ticks move it, and what keeps a servo
from being moved. A move is refused on a site where motion is not allowed.

The console is not a safety system: a person must watch.

## Inverse kinematics

A station may solve inverse kinematics itself, for the robots it has
descriptions of. `kinematics.models` says which, and `kinematics.solve` asks
the station for the joints that put a model's tip at a place: `{ "model":
"elrobot-follower", "x": 0, "y": 0.25, "z": 0.15, "robot": "Arm" }`. The place
is in the frame of the model's base link, the robot's own and not the bench's.

It is the station's solver, apart from the console's own planner
(`servos.plan`). For a model the station has shapes for, it answers only joints
at which the robot touches neither itself nor its table, and with a pose to
start from (`robot`, as it stands, or `fromDeg`) it checks the whole motion from
there. It knows nothing else on the bench. A solve moves nothing and needs no
**Motion**: its answer gives the joints by name in degrees (`toDeg`), which
`servos.plan` takes as a pose.

`kinematics.pose` asks the other way: `{ "model": "elrobot-follower", "robot":
"Arm" }` answers where the robot's joints, as it stands, put the model's point
(`position`, metres) and how they turn its tip link (`quaternion`), in the same
base link frame. `atDeg` takes a pose by joint names in place of a robot. It
solves nothing and checks no collision.

It is the measuring step of calibrating a space: with the tip set on a point
whose place is known, it says where that point is in the robot's frame. The
robot's place in the space is worked out from several such pairs, which no
call does. A place answered is as true as the description and the servos'
calibration, not a measurement at the tip.

## DOGZILLA

A station with the `yahboom-dogzilla-lite` driver reports each DOGZILLA on its
`yahboom-dogzilla-lite/inference` queue. A DOGZILLA Lite is drawn on the bench
from `devices/yahboom-dogzilla-lite/lite3.urdf`, posed by its 15 servos, lifted
onto its feet and tilted by its IMU roll and pitch (yaw is not drawn). Its
readings are signals named by robot and joint (`DOGZILLA Lite FL thigh · angle`,
`DOGZILLA Lite · battery`). DOGZILLA Mini, Pro and Rider are listed and read,
not drawn.

`dogzilla.list` reads each DOGZILLA's state and angles. Behind the site's
**Motion** switch, `dogzilla.action` runs a built-in action (`stand_up`,
`lie_down`, `wave`, `restore_default`, …) and follows the servos to rest, and
`dogzilla.stop` sends a neutral stop command. The console never starts a walk;
an action already taken runs to its end on the robot and cannot be cut short by
turning Motion off or losing the station.

## Wi-Fi lamps

A station with the `wifi-lamp` driver has lamps with a controller of their own,
each named by its address. `lamps.list` says each one's light and the modes it
knows, and `lamps.light` sets it: `{ "mode": "off" }` turns it off, another
mode turns it on, and a colour and a brightness may be given with either.

Setting a light is a command to the station, so it stands behind the same
**Motion** switch as a move, and is refused where that is off. The console waits
for the lamp's answer and says what the light is now and what it was. Only the
light is set: nothing here moves a Wi-Fi lamp.

## Camera formats

A station's USB cameras each capture with one of the formats they offer.
`cameras.list` says what each offers and what it does now, and `cameras.format`
sets it: `{ "camera": "Camera 1", "format": "MJPG 1280x720 30 fps" }` is one of
its formats by name (with optional `frameSkip` and `resizeTarget`, both
defaulting to `0` and overriding the station config), `"automatic"` restores the
station's configured format selection, resize target and frame skip, and `"none"`
stops the camera's capture until it is set again.

It is a command to the station, behind the same **Motion** switch as a move,
backed by the `usbvideo` driver's `usbvideo/rx` control queue:

- **Explicit answers on `usbvideo/rx`.** The driver answers each command by
  `command_id` (`ET_COMMAND_SUCCESS`, `ET_COMMAND_REJECTED`, or
  `ET_COMMAND_FAILED`), so the console waits on `usbvideo/rx` without reading
  video frames. Stations without a `usbvideo/rx` queue list cameras for reading
  only and refuse `cameras.format` before sending anything.
- **Per-camera restart.** A format change restarts only the targeted camera for
  a moment without interrupting other cameras on the station.
- **Explicit disabled state.** Setting `"none"` stops the camera's capture and
  publishes `ET_DEVICE_DISABLED` with its offered formats on `usbvideo/rx`, so
  `cameras.list` keeps showing it as disabled (even after reconnecting) until it
  is started again or the station restarts.

## Develop

```bash
cd software/station/clients/station-cockpit
npm ci
npm run install:electron   # the repository's .npmrc does not run install scripts
npm run dev                # renderer with hot reload, opened in Electron
```

`npm run dev` opens the console against any station you can reach. To work
without hardware, run the mock station over a real socket and connect to the
address it prints:

```bash
npm run build:e2e
node test-support/mock-server.mjs     # prints MOCK_STATION_URL=ws://127.0.0.1:<port>/api
MOCK_PROFILE=rich MOCK_ARM=lamp MOCK_ARM_SOURCE=bus MOCK_ARM_OBEYS=1 MOCK_DEVICES_DIR="$PWD/../station-viewer/public" \
  node test-support/mock-server.mjs   # the fuller sample station with the Lamp for its arm (so101 and elrobot are the
                                      # others), read off its servo bus and drawn from hardware/lamp/simulation; with
                                      # MOCK_ARM_OBEYS=1 the arm rests free and does what its servos are told
```

After a robot's meshes change, `npm run make:ghosts` makes the low-poly ghosts
again from `station-viewer/public/devices` and `hardware/lamp`.

### Checks

```bash
npm run type-check         # svelte-check for the renderer, tsc for Electron and tooling
npm run lint
npm test                   # the logic that runs without a window
npm run test:e2e           # builds, then drives the built app in Electron
npm run profile            # ten seconds of following a station, sampled; run it before and after a change
COCKPIT_LIVE_STATION=robot.local:8889 npm test -- bench/live      # the bench against a real station, read-only
COCKPIT_LIVE_STATION=robot.local:8889 npm test -- timeline/live   # the timeline's overview against a real station
```

The end-to-end tests start a mock station on loopback, launch the built app with
a profile of their own, and leave screenshots of each run in `test-results/`.

Two settings in the renderer's local storage force a fallback, to look at it:
`normacore-cockpit.hud` set to `main` draws on the main thread instead of in the
worker, and `normacore-cockpit.backend` set to `webgl` draws with WebGL, as a
machine without WebGPU does.

### Design boards

```bash
npm run board                    # the sample station and the renderer; prints what to open
npm run board -- --open          # the live direction board, in Electron
npm run board:capture            # the boards captured, under design/out/
BOARD_ARM=elrobot npm run board  # the sample station reports the ElRobot
```

The boards compare three visual directions on the same station at the same
moment: `carbon` (the default), `daylight` and `cockpit`, and draw every known
robot in the same poses. A direction can be used on its own with
`?theme=daylight` in the renderer's address.

### Which build is running

Every build is stamped with the commit it was made from
(`scripts/build-stamp.mjs`, run by `npm run build`): the tray's menu says it
(**Copy version — 0.1.0-beta.12 · a8cc5ae**), as do the About panel, the
first line the app prints, the version its MCP server gives
(`0.1.0-beta.12+a8cc5ae`) and the line at the foot of the Signals drawer. A
build from a checkout with uncommitted changes says so (`with uncommitted
changes`, `.dirty`): its commit alone does not say what was built.

### Package

```bash
npm run package:dir        # an unsigned app bundle under release/, for a size check or a local run
```

On macOS arm64 the app's own code is about 3.8 MB; the bundle is 254 MB unpacked
and 129 MB zipped, nearly all of it Electron.

## How it is put together

```
electron/          the main process: the window, the agent link (agent.ts), the MCP server (mcp.ts) and its guide, the tray
shared/            what the main process and the page both read: the bridge, the agent's methods
src/
  console/         what a console shows: its sites, the one tree, the numbered changes and going back
  session/         a station the console is attached to, and what it has learned of it
  bench/           what is on a station: its servo buses read, what is said about them, the guarded servo motion
  layout/          the tree: how the screen is divided, the library of kinds, view cameras, orbits and shots
  timeline/        the time axis, windows, reads from recorded history; several recordings on one clock
  robot/           robot descriptions and meshes as data; which robot a bus is; the ghosts
  hud/             the interface as data (scene.ts), and PixiJS drawing it; the bench in 3D
  agent/           the agent link's half in the page: every method, answered through the console's model
  tray/            what the tray says, worked out from the console and painted
  components/      the DOM: the form, the console, the signal list, the Motion panel, the agent card
e2e/               end-to-end tests, the MCP tests, and the mock station
```

The sandboxed renderer has no Node access. The preload is the only bridge
and the content security policy disallows `eval`.
[station-client](../station-client/README.md) handles the same NormFS protocol
over WebSocket in the renderer or a message port to the Mesh plugin in the
main process. For web connections, the app allows cross-origin responses
from the station under `/devices/` to load a robot's files.

See [AGENTS.md](AGENTS.md) for how the code is organised and the rules that are
easy to get wrong.
