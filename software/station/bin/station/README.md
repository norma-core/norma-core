# 🤖 NormaCore.Dev Station

Physical operations platform for robotics - real-time data collection, inference integration, and robot control.

## 📥 Download

**Latest Release: [GitHub Releases](https://github.com/norma-core/norma-core/releases/latest)**

Download pre-built binaries from the [latest release page](https://github.com/norma-core/norma-core/releases/latest):

- **macOS ARM64** (Apple Silicon): `station-macos-arm64.dmg` - Desktop app with bundled station binary
- **macOS ARM64** (Apple Silicon): `station-macos-arm64.zip` - Command-line binaries archive
- **Linux ARM64** (Raspberry Pi): `station-linux-arm64.tar.gz`
- **Linux AMD64** (Intel/AMD): `station-linux-amd64.tar.gz`
- **Linux AMD64** desktop apps: `station-app-linux-amd64.AppImage`, `cockpit-app-linux-amd64.AppImage` - one file each, station inside the first; for Ubuntu 24.04, Debian 13 or newer
- **Windows x64**: `station-windows-amd64.zip` - Command-line binary
- **Windows x64** desktop apps: `station-app-windows-amd64.exe`, `cockpit-app-windows-amd64.exe` - one file each, station inside the first; not signed, so Windows may warn about an unknown publisher

**macOS Desktop App:**
```bash
# Install station-macos-arm64.dmg and drag NormaCore Station to Applications
# Station binary runs automatically in the background
```

**Command-line Binaries:**
```bash
# Linux
tar -xzf station-linux-*.tar.gz
./station --web --tcp

# macOS
unzip station-macos-arm64.zip
./station --web --tcp

# Windows (PowerShell)
Expand-Archive station-windows-amd64.zip .
.\station.exe --web --tcp
```

**Linux Desktop Apps:**
```bash
chmod +x station-app-linux-amd64.AppImage
./station-app-linux-amd64.AppImage   # needs fuse3, which Ubuntu Desktop has; without it, add --appimage-extract-and-run
```

## 🚀 Quick Start

### Linux: USB Access Setup

Linux permissions depend on which device interface the driver uses:

- **Serial devices**, such as servo adapters on `/dev/ttyUSB*` or `/dev/ttyACM*`,
  commonly use the `dialout` group.
- **V4L2 cameras** need read/write access to `/dev/videoN`. An active desktop
  session may already grant access through an ACL. Headless users and services
  may need the device's group, commonly `video`, or a suitable udev rule.
- **Direct USB capture** through libuvc, including the separate Hikmicro driver,
  needs read/write access to `/dev/bus/usb/<bus>/<device>` through the system's
  device permissions or udev rules. Serial group membership does not grant it.

Rules vary by distribution; upstream examples are systemd's
[device groups](https://github.com/systemd/systemd/blob/main/rules.d/50-udev-default.rules.in)
and [desktop access tags](https://github.com/systemd/systemd/blob/main/rules.d/70-uaccess.rules.in).

Check the device's ownership and existing access before changing groups. On a
system using these groups, add the account that runs Station as needed:

```bash
# For serial devices owned by dialout:
sudo usermod -a -G dialout "$USER"

# For video devices owned by video, when no session ACL already grants access:
sudo usermod -a -G video "$USER"
```

Log out and back in after changing your account's groups; restart a service
after updating its account or supplementary groups. With the default camera
features, Station automatically uses V4L2 when direct USB access is unavailable.
See [Linux USB cameras](#linux-usb-cameras) for backend behavior and filtering.

### Running Station

```bash
station --web --tcp
```

Open your browser at **http://localhost:8889** to see the web interface.

![Station Web Interface](images/screenshot.png)

## Inverse kinematics queues

Station solves inverse kinematics for its built-in URDFs through NormFS queues, the
same way drivers receive commands. No flag is needed, and the Cloud relay carries
these queues like any others.

| Queue | Contents |
| --- | --- |
| `commands` | A `DriverCommand` of type `STC_KINEMATICS_COMMAND` whose body is a `kinematics.Command` |
| `kinematics/results` | One `kinematics.Result` per command, with the command's `command_id` |
| `kinematics/models` | `kinematics.ModelEvent` entries that add or remove a model |

The messages are defined in
[kinematics.proto](../../../../protobufs/station/kinematics.proto). The catalogue
includes each distinct tracked robot URDF. The ElRobot Viewer assets duplicate the
hardware URDFs.

| Model ID | Base link | IK tip link |
| --- | --- | --- |
| `elrobot-follower` | `base_link` | `Gripper_Base_v1_1` |
| `elrobot-leader` | `base_link` | `Wrist_Roll_SO101_1` |
| `nc-lamp` | `base_link` | `head` |
| `so101-follower` | `base` | `gripperframe` |
| `so101-leader` | `base` | `gripperframe` |
| `so101-pgripper-follower` | `base` | `gripperframe` |

- Replay `kinematics/models` from its first available entry to get the current
  catalogue. `MET_ADD` adds or replaces a model by `id`. `MET_REMOVE` removes it.
  Each model includes its frames, joint order, types, limits and URDF. At startup
  Station records only changes when the catalogue is available. If just the
  queue position survived a volatile run, Station republishes all models.
  In that case the first available ID can be greater than zero.
- **Commands:** a `Command` names a `model_id` and gives `position_m` as three metres
  for the selected tip in the model's base frame. Add a unit `quaternion_xyzw` for
  orientation, or leave it empty for position-only IK. An optional `seed` has one value
  per joint in catalogue order, in radians for revolute joints and metres for prismatic
  joints. The default seed uses zero clamped to each joint's limits.
- **Tool point:** `tool_offset_m` moves the target from the tip link's origin to a
  point given in that link's frame, such as a gripper's jaw tips. For the ElRobot
  follower's jaw tips use `[0.0018, 0.104, 0.0003]`. The orientation stays that of the
  link. Collision checks are unaffected.
- **Pose at joints:** a `Command` with `joints` (one value per joint in catalogue order)
  asks the opposite question and solves nothing: the result is `S_POSE`, with
  `position_m` of the model's point and `quaternion_xyzw` (unit, `w >= 0`) of the tip
  link in the base frame. Use it to find where a robot is from its measured joints.
  Each value may pass its limit by 0.1 rad, because measured positions do.
  `tool_offset_m` applies as for a solve; `position_m`, `quaternion_xyzw`, `seed`,
  `start` and `avoid` must be left out. No collision is checked.
- **Results:** set a unique `command_id` on the `DriverCommand` and follow
  `kinematics/results` before sending. Every command gets exactly one result.
  `S_REJECTED` carries the reason in `error`, for example an unknown model or a seed of
  the wrong length. `S_BUSY` means more than 32 commands were waiting; send it again.

The Python client has helpers for both queues:

```python
from station_py import new_kinematics, new_station_client, read_models

client = await new_station_client("localhost", logger)
models = await read_models(client)          # {"nc-lamp": Model, ...}
ik = await new_kinematics(client)
result = await ik.solve("nc-lamp", [0.29909, 0.0, 0.23013])
if result.get_status() == kinematics.Status.S_CONVERGED:
    print(result.get_joints())
```

`solve` also takes `quaternion_xyzw`, `seed`, `start`, `avoid` and `tool_offset_m`.
`await ik.forward("nc-lamp", joints)` asks for the pose at joints.
See [example_kinematics.py](../../shared/station_py/example_kinematics.py), and the
[station_py guide](../../shared/station_py/README.md) for frames, statuses and the rules
an agent should follow before moving an arm.

An `S_CONVERGED` result includes `joints` in catalogue order, with a default
position tolerance of 3 mm and an orientation tolerance of 2° when requested.
`S_NO_CONVERGENCE` means the solver exhausted its search without an accepted
solution. `joints` is empty for every status except `S_CONVERGED` and `S_POSE`. With
either, `position_m` and `quaternion_xyzw` give the pose at those joints.

For a model with collision shapes, which every built-in one has, the solver tries up
to 11 starting configurations, ranks
the solutions by distance from the joint limits and then by closeness to the
seed, and returns the first one without a collision. The optional `avoid` field
selects the check:

| `avoid` | Checks |
| --- | --- |
| `A_DEFAULT` | `A_SELF_AND_TABLE` for a model with collision shapes, `A_NONE` for one without |
| `A_SELF_AND_TABLE` | The robot against itself and against a table at `z = 0` |
| `A_SELF` | The robot against itself |
| `A_NONE` | Nothing. A model without shapes supports only this value and the default. |

`S_COLLISION` means that solutions exist but every one found was rejected. The
result then names the two parts that blocked the best one in `collision`. `collision_checked`
reports whether the check ran. It does not cover other objects or a held load.

**Pass the current joint positions as `start` to check the motion too.** A
solution is then returned only if the straight joint-space motion towards it is
clear, and `path_checked` is true. `start` also replaces the default seed. When
the motion is blocked, `collision_at` says where, from 0 at the start to 1 at the
solution. The check covers the whole motion, not only samples of it.

An arm may start in contact, for example resting on the table, if the overlap is at
most 5 mm. Until those parts have separated, an overlap of up to 6.6 mm between them
is accepted. They must separate on the side where they started.

- The joints must move in proportion to each other. Sending every motor its final
  goal with the same speed does not follow the checked motion.
- Motions that pass within 0.1 mm of contact may be refused.
- Without `start`, only the returned configuration is checked.

Every built-in model has shapes: one convex hull for each link's collision meshes,
covering every gripper opening. A hull with more than 256 corners is replaced by a
polytope around it that stands at most 2 mm off. Where servo housings are links of
their own, as on the ElRobot arms, they are checked against the table only. Cables
and contact inside a gripper are not checked, and the ElRobot leader's handle has no
collision mesh to build from.
Neighbouring parts are kept apart by reduced joint ranges where needed. After
changing a URDF or its meshes, rebuild the shapes; `--check` compares without writing:

```sh
uv run hardware/build_collision_hulls.py
```

The web interface serves each file beside its URDF, at the model's
`collision_web_path`. The ElRobot and lamp files there are copies of the ones under
`hardware/`; copy them again after a rebuild, and a Station test fails until you do.

Run the same live regression used in x86-64 CI after building Station
from the repository root:

```sh
cargo build -p station --locked
python3 software/station/bin/station/tests/check_ik_urdfs.py
```

## 🐍 Python Examples

Control your robots with just a few lines of Python - **no dependencies needed!**

### 1. Subscribe to ST3215 Motor State Updates

Real-time access to **ALL motor registers** - complete raw state for every motor:

- **Full register dump** - All bytes of motor memory
- **Parse any register** - Position, current, temperature, voltage, torque limits, PIDs, etc.
- **Calibrated ranges** - Min/max from calibration for safe control
- **Bus metadata** - Serial number, latency, system timestamps
- **Live updates** - Subscribe over tcp

```python
import asyncio
from station_py import new_station_client
from target.gen_python.protobuf.drivers.st3215 import st3215

async def main():
    client = await new_station_client("localhost", logger)
    client.follow("st3215/inference", entries_queue)

    # Raw access to complete motor state:
    # motor.get_state() -> bytes  # ALL registers!
    # Parse any register at any address - you have full control

asyncio.run(main())
```

![ST3215 Motor State Monitor](../../shared/station_py/images/image.png)

### 2. Send Commands to Motors

Control motor positions with calibrated ranges:

```python
import asyncio
from station_py import new_station_client, send_commands
from target.gen_python.protobuf.station import commands, drivers
from target.gen_python.protobuf.drivers.st3215 import st3215

async def main():
    client = await new_station_client("localhost", logger)

    # Move motor to position
    st3215_cmd = st3215.Command(
        target_bus_serial="YOUR_BUS_SERIAL",
        write=st3215.ST3215WriteCommand(
            motor_id=1,
            address=0x2A,  # Target position register
            value=(2000).to_bytes(2, byteorder='little')
        )
    )

    cmd = commands.DriverCommand(
        type=drivers.StationCommandType.STC_ST3215_COMMAND,
        body=st3215_cmd.encode()
    )

    await send_commands(client, [cmd])

asyncio.run(main())
```

## 📚 Complete Examples

- **[SO101 Auto-Calibration (Python)](../../examples/so101-autocalibration-py/)** - Motor control workflow with state subscription and command sending
- **[SO101/ElRobot Remote Teleop (Python)](../../examples/st3215-remote-teleop-py/)** - Mirror motor positions from leader arm to follower arm across stations
- **[SmolVLA Fine-tune (Python)](../../../ai/smolvla_py/)** - Train and deploy vision-language-action policy on SO101 arm
- **[Dataset Export Guide](../../../../docs/datasets/export-parquet/)** - Export Parquet datasets from station history for ML training

## ✨ Features

- 🤖 **Robot & sensor agnostic** - Works with any hardware through extensible drivers
- 💻 **Runs on any computer** - Low resource usage, works on Raspberry Pi out of the box
- 📦 **Zero-dependency** - Single binary without external libraries
- 📱 **Operate & monitor from any device** - Web-based interface accessible from phones, tablets, laptops
- 🌐 **Operate & monitor over any network** - Local or remote access via TCP/WebSocket
- 🕸️ **Sensor mesh** - Build distributed sensor networks using the API
- 🔌 **Plug & play** - Auto-detection and zero-configuration setup
- 🛡️ **Fail-safe by design** - Current limiting, automatic recovery, safe defaults
- 🔐 **Robotic data encryption** - AES-256 encryption, compression, signing with robot key and automatic key rotation
- 📜 **Full lifetime history** - Every sensor reading and command permanently stored
- 🗂️ **Automated dataset assembly** - Ready-to-use datasets for training ML models

## 🗂️ Platform & Feature Support

| Category | Integration | Status |
|----------|-------------|--------|
| **Operating Systems** | macOS | ✅ Supported |
|  | Linux | ✅ Supported |
|  | Windows | ✅ Supported |
|  | FreeBSD | 📋 Planned |
| **Robots & Actuators** | [SO-101 arm / ST3215 arms](../../../drivers/st3215) | ✅ Supported |
|  | [ElRobot](../../../../hardware/elrobot/) | ✅ Supported |
|  | [Yahboom DOGZILLA-Lite / Luwu XGO2-Lite family](../../../drivers/yahboom-dogzilla-lite) | ✅ Supported |
|  | OpenArm | 🚧 Work in Progress |
|  | Waveshare RoArm-M2 | 📋 Planned |
|  | Yahboom ROSMASTER X3 | 📋 Planned |
| **Sensors** | [AirGradient Open Air O-1PST](../../../drivers/airgradient-open-air-o-1pst) | ✅ Supported |
|  | [Arduino Nicla Sense Env](../../../drivers/arduino-nicla-sense-env) | ✅ Linux supported |
|  | [Arduino Nicla Sense ME](../../../drivers/arduino-nicla-sense-me) | ✅ Supported |
|  | [INA226 power/current monitor](../../../drivers/ina226) | ✅ Linux supported |
|  | [HIKMICRO thermal sensors](../../../drivers/hikmicro-thermal) | ✅ Linux supported |
|  | [Kernel log (dmesg)](../../../drivers/dmesg) | ✅ Linux supported |
| **Cameras & Devices** | [UVC USB cameras](../../../drivers/usbvideo) | ✅ Supported |
|  | [Raspberry Pi OV5647 camera](../../../drivers/ov5647) | ✅ Supported |
|  | [VESC Trampa motor controllers](../../../drivers/vesc-trampa) | ✅ Supported |
|  | [Victron SmartSolar MPPT](../../../drivers/victron-smartsolar-mppt) | ✅ Supported |
|  | [PWM output](../../../drivers/pwm-output) | ✅ Linux supported |
|  | IP cameras | 🚧 Work in Progress |
| **Client Libraries** | Golang | 🚧 Work in Progress ([examples available](../../shared/station/)) |
|  | Python | 🚧 Work in Progress ([examples available](../../shared/station_py/)) |
|  | JavaScript | 📋 Planned |
|  | TypeScript | 📋 Planned |
| **Robotics Frameworks** | ROS | 📋 Planned |

Some supported integrations are optional Cargo features when building from source.

### WiFi lamp

The robot desk lamp with the XIAO ESP32-S3 head is read and driven over WiFi:

```yaml
drivers:
  wifi-lamp:
    enabled: true
    update-interval: 15s   # default
    lamps:
      - ip: 192.168.0.56
```

See [software/drivers/wifi-lamp](../../../drivers/wifi-lamp/README.md).

### Linux USB cameras

On Linux, the default `libuvc` and `v4l2` Cargo features enable direct USB and
kernel-backed USB camera capture. The V4L2 backend uses `v4l2r`. Station checks
access per camera: it uses libuvc when direct USB access is available, and V4L2
through `/dev/video*` otherwise.
If direct capture fails before producing frames and V4L2 supports an equivalent
mode, Station can fall back to V4L2 in a new queue. No camera-backend configuration
option is needed. Other platforms do not build this backend or its dependency.

Each Linux USB video backend can also be disabled at build time. With only
`v4l2` enabled, USB video discovery and capture use `/dev/video*` exclusively,
including when running as root. This does not disable libuvc in the separate
Hikmicro driver. With neither feature enabled, Linux USB video discovers no
cameras. macOS continues to use AVFoundation independently of these features.

The initial V4L2 backend supports single-planar MJPEG, YUYV, RGB24 and BGR24
with discrete resolutions and frame intervals. Both Linux backends exclude
built-in cameras when every USB connection up to the root hub is known to be
`fixed`. A fixed port inside an external composite camera, such as Orbbec RGB,
does not establish that the camera is built into the host. A removable, unknown,
or missing classification anywhere on the upstream path keeps it eligible.
Hikmicro cameras use their dedicated driver.
Device permissions still apply; an active capture by another application may
make a camera busy.
It does not detach the kernel driver when using V4L2.

Libuvc cameras retain their `vendorId:productId:busNumber:deviceNumber` IDs.
V4L2 cameras use their device node path (for example, `/dev/video0`) as
`camera.uniqueId`. Every format on that node shares the ID; additional capture
nodes have their own IDs. The queue ID is `usbvideo/<md5(camera.uniqueId)>`.
Node numbering can change after reconnect or reboot. USB vendor, product,
serial, bus and device metadata remain available, and automatic backend
matching uses the USB identity to avoid duplicate cameras. A fallback closes
the libuvc queue before publishing the V4L2 ID and queue. Manual format choices
are mapped to the equivalent V4L2 format; disabled capture remains disabled.
Once selected, the backend stays selected while the device is present, avoiding
simultaneous capture if permissions change. Reconnection allows a fresh choice.

The active backend and device path are logged when capture starts. V4L2 leaves
the format `guid` empty because the kernel API does not provide the UVC format
GUID; exact frame intervals stay inside the driver. V4L2 metadata-node payloads
are not captured.

**Want integration for your robot, sensor, or device?** [Open an issue](https://github.com/norma-core/norma-core/issues) with your hardware details!

## 📖 Usage

```bash
station --help
```

```bash
NormaCore.Dev station: physical operations platform

Usage: station [OPTIONS]

Options:
      --max-queue-disk-size <MAX_QUEUE_DISK_SIZE>
          Maximum queue disk size, e.g. `2G`, `512M`, or a plain byte count [default: 2G]
      --max-memory-usage <MAX_MEMORY_USAGE>
          Maximum in-memory buffer size, e.g. `256M`, `1.5G`, or a plain byte count [default: 256M]
      --normfs-file-size <NORMFS_FILE_SIZE>
          Maximum NormFS WAL file size before rotation, e.g. `128M`, `1G`, or a plain byte count [default: 4M]
      --normfs-base-folder <NORMFS_BASE_FOLDER>
          Base folder for normfs storage [default: ./station_data]
      --normfs-persistence-mode <NORMFS_PERSISTENCE_MODE>
          Durable stores data locally. Cloud-only sends application queues to the bucket when configured and keeps system and connection logs on disk. Memory-only keeps queues in RAM and disables offload [default: durable] [possible values: durable, cloud-only, memory-only]
  -c, --config <CONFIG>
          Path to configuration file [default: station.yaml]
  -t, --tcp [<TCP>]
          Addr to listen for normfs TCP server. If provided without a value, it will listen on 0.0.0.0:8888
      --web [<WEB>]
          Addr to listen for websocket server. If provided without a value, it will listen on 0.0.0.0:8889
      --mesh [<IP:PORT|PORT>]
          Serve NormFS queues and the embedded Viewer over Mesh. Defaults to 0.0.0.0:0 and mesh.normacore.dev:443 over UDP and TCP
      --mesh-listen <IP:PORT>
          Serve Mesh on this UDP socket without adding default relays
      --mesh-allow-peer <MESH_ID|*>
          Restrict Mesh queue and Viewer access to these Mesh IDs (repeatable). By default or with '*', all authenticated peers can read all queues and write application queues
      --mesh-relay <HOST:PORT>
          Add a UDP relay for discovery and fallback (repeatable)
      --mesh-tcp-relay <HOST:PORT>
          Add a TCP fallback relay (repeatable)
      --mesh-self-relay <IP:PORT>
          Run an open UDP relay on a separate socket
      --no-mesh
          Disable Mesh for this run, even if configured in station.yaml
      --static-path <STATIC_PATH>
          Local filesystem directory whose contents are served in place of the matching path embedded into this binary at build time (e.g. an override at `<DIR>/devices/elrobot/elrobot_follower.urdf` replaces the baked-in ElRobot URDF). Useful for iterating on any robot's assets (URDFs, meshes, ...) without rebuilding station-viewer and station
  -h, --help
          Print help
  -V, --version
          Print version
```

### Examples

```bash
# Run with default settings
station

# With web interface
station --web

# With custom config
station --config my-robot.yaml

# Full example
station \
  --config robot.yaml \
  --normfs-base-folder ./data \
  --max-queue-disk-size 5G \
  --max-memory-usage 256M \
  --tcp 0.0.0.0:8888 \
  --web 0.0.0.0:8889
```

### Direct queue access over Mesh

Mesh is off by default. Pass `--mesh` to serve queues and the embedded Viewer
using `mesh.normacore.dev:443` for UDP discovery and TCP fallback. Once
connected, peers exchange addresses over the encrypted session and test
direct UDP. They switch when the direct path scores better on round-trip
time and probe loss. The `--web` and `--tcp` listeners are independent.

Station and its temporary Cloud Viewer sessions ask configured relays for
verified public volunteer relays. A volunteer can see the connecting IP and
traffic timing. Viewer sessions stay relayed, including on the same LAN.

Station uses NormFS 0.7.14 and ncmesh 0.4.1. When upgrading from 0.2.x,
update Station, Cloud, clients and relays in the same maintenance window.
Older clients may expect a peer address in relay discovery replies. Since
ncmesh 0.3.0, peers exchange direct addresses inside the encrypted session.
Mesh IDs and private invites stay valid.

**By default every authenticated Mesh peer can read all queues and write
application queues, including commands.** To restrict access to Cockpit,
choose **Show my Mesh ID** in Cockpit, set `COCKPIT_MESH_ID` to that value
and start Station.

```sh
station --mesh --mesh-allow-peer "$COCKPIT_MESH_ID"
```

For a new device, open Station Viewer and choose **Connections → Invite →
Copy permanent invite**. Paste the private `ncmesh://` link into Cockpit's
**Station address** field. Anyone with a copy can pair while Mesh is on,
including after a restart. The peer allowlist still applies. Any connected
Viewer, including one opened through Cloud, can request the invite.

Use the shorter `ncmesh://<mesh-id>` from Viewer or the Station log to
reconnect a paired device. It contains the public 48-byte `mesh_peer_id`
in base64url and stays stable with the same data directory. NormFS returns
the ID even when Mesh is off. Viewer then shows the WebSocket endpoint.
Only a Viewer WebSocket setup with `mesh_share = MSH_INVITE` returns the
permanent link. Routine setup and connection events omit it.

The same peer policy covers two virtual ports on one encrypted Mesh session.
Neither port requires a local TCP listener.

| Virtual port | Protocol | Use |
| --- | --- | --- |
| 1 (`PORT_NORMFS`) | Framed NormFS | Direct queue access from Cockpit and native clients |
| 2 (`PORT_WEB`) | HTTP/1.1 | Embedded Viewer files and WebSocket upgrade on `/api` |

On port 2, use `GET` or `HEAD` for `/`, the Viewer routes, logos, and files
under `/assets/`, `/devices/` and `/libav/`. Send `Accept-Encoding: gzip`
to request precompressed files. Upgrade `GET /api` to a WebSocket for binary
NormFS messages. Station accepts up to 16 concurrent web streams, including
upgraded sockets. Cloud setup routes and `--static-path` overrides are
available only on the separate `--web` listener.

### Inspect connections

Open **Connections** in Viewer or visit `/connections/`. The counter includes
Mesh sessions, their service streams, TCP queue clients, HTTP sockets and
WebSockets. An HTTP upgrade keeps the same connection ID and counts once.
Expand a row to copy the full peer ID or socket address and inspect the
inbound path, round-trip time and probe loss when available. Station
verifies the peer ID. Relays report their own short IDs, so the list can
be incomplete or inaccurate. Traffic in the other direction can follow a
different path. During a Mesh key refresh, the active list can show the
last measured RTT and loss for up to eight seconds while a new probe
arrives on the same path. A timeout or a known route change clears them.

**Recently disconnected peers** shows the last observed path, time and
reason when known. Closing one stream leaves its peer online. **Event log**
shows starts, connections, upgrades, path changes, measurements and
disconnects. Use **Load older events** to search further back. If a record
cannot be decoded, Viewer counts it as unreadable and continues through
the log. This leaves the stored records untouched.

**History** shows the `normfs/connections` event referenced by the selected
inference frame, starting with the Station startup marker. Frames store a
queue offset, so several events between frames can share one History
interval. Use **Event log** to see every event. Frames recorded before
Station tracked this queue have no connection reference.

Cloud checks reachability with NormFS ping and pong on a single Mesh
stream on port 1. Viewer assets and WebSockets use port 2.

All authorized queue readers, including Mesh and Cloud clients, can read
the full IDs and socket addresses in `normfs/connections`. Viewer reads
`active_count` from the last event for the counter. Opening the list starts
a subscription at that event's `startup_offset`. Each `CK_STARTED` clears the
active and recent lists. In durable and cloud-only modes, Station keeps
the connection log on disk. A clean shutdown flushes pending entries.
Station writes full pages and flushes the open page every two seconds.
After a crash the latest events may have been visible in Viewer before
reaching disk. Reconnect from the new tail to get the recovered startup
offset. With `--normfs-persistence-mode memory-only`, history ends when
Station exits.

Use `app_start_id` to line up connection events with other Station queues.
`local_stamp_ns` gives Unix time. `monotonic_stamp_ns` measures elapsed time
within the run, even if the wall clock changes. The process start ID counts
whole seconds, so compare `startup_offset` to distinguish two runs in the
same connection log that start during the same second.

### Configure Mesh listeners and relays

Use `--mesh 47621` or `--mesh 0.0.0.0:47621` to bind a fixed UDP port.
Bare `--mesh` uses `mesh.listen` from `station.yaml` if present, otherwise
`0.0.0.0:0`. For discovery, Cockpit and Station need a reachable relay
in common or relays that peer with each other. Set `COCKPIT_MESH_RELAY`
to a private relay's `host:port` to override Cockpit's default. To enable
Mesh on Station without the public defaults, use
`--mesh-listen IP:PORT` or a YAML block like this one. Replace the example
value with the client's Mesh ID.

```yaml
mesh:
  listen: "0.0.0.0:47621"
  allow-peers: ["<client-mesh-id>"]
  # relays: ["relay.example.org:47610"]
  # tcp-relays: ["relay.example.org:443"]
  # self-relay: "127.0.0.1:47620"
```

- CLI relay flags append to the YAML lists. Specifying any UDP, TCP or
  self-relay in either place replaces both public defaults for `--mesh`.
  The self-relay is an open UDP forwarding service on a separate socket.
  Its clients are independent of queue permissions.
- A relay hostname can resolve to multiple IPs. Station keeps all answers in
  memory and checks DNS every 60 seconds. UDP uses the listener's IP family.
  TCP can use IPv4 and IPv6. Successful lookups retire removed IPs unless
  another name or a literal still supplies them. A failed or empty lookup
  keeps the previous set. Direct connections work while DNS is unavailable.
- CLI listener addresses and the CLI peer list replace the corresponding
  YAML values. Repeat `--mesh-allow-peer` for multiple clients. An empty YAML
  list denies everyone. Use `["*"]` alone to allow all authenticated peers.
- Restart Station to change the configured names or access rules. DNS changes
  take effect automatically. `--no-mesh` disables the endpoint for one run.

## 📝 Configuration

Station uses YAML configuration. When the file named by `--config` does not
exist, Station writes a default one on first run. This is that default as
written on Linux; on macOS the inference shared-memory file is `/tmp/normvla`
instead:

```yaml
drivers:
  st3215:
    enabled: true
    current-threshold: 100
    deadband: 20
  vesc-trampa:
    enabled: true
    port-baud-rate: 115200
  system-info: true
  usb-video:
    enabled: true
    resize_target: 224
    formats: []
    frame-skip: 0
    codec: vp8
    keyframe-interval: 1s
inference:
- queue-id: inference/normvla
  shm: /dev/shm/normvla
  shm-size-mb: 12
  format: normvla
  st3215-bus: auto
  update-interval: 100ms
```

`st3215.current-threshold` (default `100`) and `deadband` (default `20`) apply
to leader → follower mirroring: while a follower motor's current reading is at
or above the threshold, mirroring holds it where it is instead of moving it
further toward the leader. Per-motor values override the default:

```yaml
drivers:
  st3215:
    motor-current-thresholds:  # Per-motor overrides, by motor ID
      8: 40
      5: 60
```

`usb-video.formats` is an ordered list of complete capture preferences, each
written `<resolution>@<fps>,<format>`, for example `1024x768@20fps,mjpeg` or
`max@minfps,jpeg`. The resolution is `max` or an exact `<width>x<height>`; the
frame rate is `minfps`, `maxfps` or an exact `<fps>fps`; the format is a pixel
format such as `mjpeg`, `yuyv`, `i420`, `420v`, `rgb`, `bgr`, `rgba` or `bgra`.

```yaml
drivers:
  usb-video:
    formats:
      - format: "1280x720@30fps,mjpeg"
      - format: "max@minfps,mjpeg"
```

Preferences are tried in list order. Exact selectors are strict: a camera that
offers none of the listed formats logs a warning and is ignored rather than
captured in a format you did not ask for. Leave the list empty to pick the best
available format automatically. A malformed entry disables the usb-video driver
for every camera instead of falling back to automatic selection. `formats` is
independent of `resize_target`, which controls the size of the stored frames:
you can capture at `1280x720` and store at `224`.

A `format` such as `"320x240@maxfps,mjpeg"` selects MJPEG capture at exactly
320×240 and prefers the highest frame rate available at that resolution. An
empty list prefers MJPEG, then higher frame rates, then lower resolutions.

`frame-skip` thins the recorded stream — `frame-skip: 2` drops two frames after
each frame it keeps, recording one of every three. Skipped frames are discarded
before any image conversion, so this reduces CPU load. Note that the live camera
view in `station-viewer` reads the same queue as the recorder, so `frame-skip`
also thins the live preview by the same factor. When a camera is switched to a
manual format via `STC_USB_VIDEO_COMMAND` (`SET_FORMAT_MODE_MANUAL`), the
command's own `frame_skip` and `resize_target` fields override station config
(`0` keeps every frame / disables resizing); switching back to
`SET_FORMAT_MODE_AUTO` restores the station's configured `formats`,
`resize_target`, and `frame-skip`. The Raspberry Pi `ov5647` driver shares the
same `usbvideo/tx` and `usbvideo/rx` control queues and supports the same
`STC_USB_VIDEO_COMMAND` format, `frame_skip`, `resize_target`, `none`, and
`automatic` controls (and optional `resize_target` / `frame-skip` config keys).

`codec` picks how each kept frame is stored. `vp8` (the default) writes one
VP8 frame per entry with a keyframe every `keyframe-interval` (default `1s`);
each entry points at its keyframe, so a frame is read by id from that keyframe
forward. `jpeg` writes one JPEG per entry.
VP8 entries take about a quarter of the space; normvla still gets JPEG, and station-viewer decodes them in the browser.
A longer `keyframe-interval` stores less, since a keyframe is several times the
size of the frames after it, but a jump to a frame decodes more of its chain.
Values above `5s` are taken as `5s`, so the viewer can still decode a chain in
time. Each file still opens on a keyframe.

```yaml
# Optional S3-compatible upload destination, used when Cloud upload is disabled.
# Without an available destination, durable mode keeps writing locally and
# cloud-only mode keeps new records in memory. Cloud-only mode flushes open
# pages every minute so a sparse queue can upload without filling a 4 MiB page.
# In cloud-only mode, --max-queue-disk-size still limits the system and
# connection logs. Memory-only keeps both logs in RAM.
# Memory-only ignores the storage section, including exclusions.
cloud-offload:
  bucket: "my-robot-data"  # leave empty to use env: AWS_S3_BUCKET
  region: "us-east-1"  # leave empty to use env: AWS_REGION
  access_key_id: "YOUR_KEY"  # leave empty to use env: AWS_ACCESS_KEY_ID
  secret_access_key: "YOUR_SECRET"  # leave empty to use env: AWS_SECRET_ACCESS_KEY
  endpoint: "https://s3.amazonaws.com"  # Required (also for AWS), leave empty to use env: AWS_ENDPOINT_URL
  exclude:  # Optional: queues kept off the bucket
    - "*video/*"
    - "*/hikmicro-thermal/*"
```

`exclude` lists queue rules to keep off the active bucket. Use one of the
patterns in `queue_rules` in `src/main.rs`. For example, `*video/*` excludes
camera frames while the more specific `usbvideo/tx` and `usbvideo/rx` rules stay enabled. An
unknown pattern rejects the settings. Queues keep their page settings when
the list changes. Excluded durable queues write to local disk. The ordinary
disk cap applies to queues that have always been excluded. For queues that
previously uploaded, cleanup protects files that may still be pending. In
cloud-only mode, excluded queues use bounded memory for the live view.

## 🌐 Web Interface

Access the web interface at `http://localhost:8889` (when `--web` is enabled):

- Real-time robot state visualization
- 3D URDF rendering
- Servo calibration tools
- Video feed monitoring
- Timeline navigation

See [station-viewer](../../clients/station-viewer) for details.

## 🔧 Building

The binary embeds the Web UI. Building it needs Rust (CI uses 1.99), a C
compiler, CMake, Protocol Buffers' `protoc` on `PATH`, and Node 22 with npm for
the Web UI. Install NASM for x86_64 and macOS builds. Linux targets also need
libclang and Linux UAPI headers for the default V4L2 backend.

On Debian/Ubuntu, install the native build dependencies with:

```bash
sudo apt-get install build-essential cmake nasm protobuf-compiler libclang-dev linux-libc-dev
```

On macOS, install CMake, NASM and Protobuf with `brew install cmake nasm protobuf`.
Native macOS builds use AVFoundation. Cross-compiling to Linux also requires
libclang and Linux headers, including their target-specific dependencies; build
on a Linux host/container or provide a Linux sysroot. These build dependencies
are not required when using a prebuilt Station binary.

Run the following from `software/station/bin/station`:

```bash
# Building for host OS/arch: builds the Web UI first, then station
make build

# Binary location
{REPO_ROOT}/target/release/station

# Cross-compile for Linux ARM64 (e.g., Raspberry Pi)
make client                               # Web UI, needed once
cargo zigbuild --target aarch64-unknown-linux-gnu --release -p station

# Cross-compile for Linux AMD64 with the Linux build dependencies above
cargo zigbuild --target x86_64-unknown-linux-gnu --release -p station
```

`cargo zigbuild` comes from [cargo-zigbuild](https://github.com/rust-cross/cargo-zigbuild)
and needs Zig. `make build-arm64` and `make build-amd64` wrap the same
cross-compilation, including the Web UI; pass `FEATURES=ov5647` for the
Raspberry Pi camera. See `make help`.
The Makefile's `FEATURES=...` adds features to the default set; use Cargo's
`--no-default-features` when selecting just one USB video backend.

For a nonstandard header location, set `V4L2R_VIDEODEV2_H_PATH` to the directory
containing `videodev2.h`; cross builds must supply headers usable for the target.
To select one USB video backend while retaining the other default integrations:

```bash
# V4L2 only: no direct USB access by usbvideo (also useful for hardware tests).
cargo build --release -p station --no-default-features --features arduino,ina226,v4l2

# libuvc only: omit V4L2.
cargo build --release -p station --no-default-features --features arduino,ina226,libuvc
```

The camera capture smoke test is opt-in and requires an explicitly selected
device. Run it as the intended unprivileged user to check capture, decoding and
reopening without direct USB access:

```bash
NORMA_V4L2_TEST_DEVICE=/dev/video0 cargo test -p usbvideo --no-default-features --features v4l2 \
  linux::v4l2::tests::hardware_capture_and_reopen -- --ignored --nocapture
```

This test opens only the explicitly selected node and bypasses discovery,
including the built-in camera filter.

### Windows

Windows builds use Media Foundation for USB cameras. They need Rust, Visual
Studio Build Tools with the "Desktop development with C++" workload, CMake,
`protoc` on `PATH`, LLVM (its libclang reads the kinematics headers) and Node 22
or newer (tested with Build Tools 2026, Rust 1.100 and Node 24); NASM and `make`
are not needed. With winget:

```powershell
winget install Rustlang.Rustup
winget install Kitware.CMake
winget install Google.Protobuf
winget install LLVM.LLVM
winget install OpenJS.NodeJS.LTS
```

Build the Web UI first, then station, which embeds it. In PowerShell, from the
repository root:

```powershell
cd software\station\clients\station-viewer
npm.cmd ci
npm.cmd run build
cd ..\..\..\..
cargo build --release -p station
```

`npm.cmd` works where PowerShell's default execution policy blocks `npm.ps1`.
Rebuild the Web UI and then station after changing the Web UI. Stop a running
station before rebuilding, as Windows does not let Cargo replace a running
`station.exe`.

Run station from a folder holding its `station.yaml`; it keeps its data in
`station_data` there:

```powershell
$repo = "C:\path\to\norma-core"
& "$repo\target\release\station.exe" --tcp 127.0.0.1:8888 --web 127.0.0.1:8889
```

Then open http://127.0.0.1:8889. Without an address, `--tcp` and `--web`
listen on every network interface, and Windows Firewall asks to allow them.
Ctrl+C, Ctrl+Break or closing the console window stops station cleanly.

USB cameras built into the computer and virtual cameras (such as Phone Link's)
are not recorded. A camera's id names its USB controller, ports and model, for
example `cxhc3-1.4.3-328f:0073`, and stays the same while the camera stays in
its port.

## 📖 License

MIT - See [LICENSE](LICENSE)

## NormaCore Cloud connection

**Requires a matching Cloud backend.** Station uses its Mesh ID for
registration, pairing, token scope, unlink checks and URLs. Cloud must support
the registration proof below, migrate or reissue grants for the new IDs
and open Mesh streams to Station. The previous outbound WebSocket proxy has
been removed.

### Connect a Station

Pairing, registration and optional uploads work over HTTPS with Mesh off.
Station shows a warning in Cloud setup and the registration menu when remote
access is disabled. Start Station with `--mesh` or set `mesh.listen` in YAML
for remote Viewer and queue access. If you restrict peers, include the Cloud proxy's
Mesh ID in the list. For example, to allow both Cloud and Cockpit, run

```sh
station --mesh --mesh-allow-peer "$CLOUD_MESH_ID" --mesh-allow-peer "$COCKPIT_MESH_ID" --web 127.0.0.1:8889
```

Open `/cloud` on the local web listener, for example
[http://127.0.0.1:8889/cloud](http://127.0.0.1:8889/cloud) on the Station itself.
Enter the Station name, choose whether to enable workspace storage and
select **Get pairing code**.
Choose **Review in Cloud** to open the approval page with the code filled in.
On another device, open the displayed address and enter the ten-character
code within ten minutes. Verify the Mesh ID, workspace and permissions before choosing
**Approve station**. Station checks for approval every five seconds while
the local web server runs. You can close the tab. Pending pairing survives
a restart with the same configuration, Mesh ID and Cloud origin.

Use **Cancel pairing** to return to setup and request a new code. For email code setup,
**Resume setup** retries a lost token response using the original request,
saved privately beside the configuration for up to 23 hours. If recovery
expires, revoke any token issued for that setup before starting again.

Alternatively, supply a workspace token in YAML.

```yaml
cloud:
  origin: https://cloud.normacore.dev
  token: <saved API token>
  name: Workshop station
  upload: true
  exclude: []
```

The token needs **Station read-write** permission scoped to Station's
Mesh ID. Keep the Station data directory across restarts. Optional `upload: true` also
requires the token's **Storage** permission. It uploads through
`/s/storage/v1/` using that same token, without S3 gateway credentials. Protect
the local YAML file as a credential. The token is omitted from diagnostic output.

`upload` defaults to false. With upload enabled, the existing durable/cloud-only
persistence and queue exclusion rules apply. Memory-only mode never uploads.
Cloud storage takes priority when `cloud.upload` is enabled. Otherwise the
station uses its configured S3 backend. Cloud and S3 endpoints require HTTPS.
A trailing slash is added to the S3 base URL when needed.
Existing local TCP/WebSocket access and legacy S3 configurations keep working.

A workspace owner can choose **Unlink station** in Cloud. Station checks
the issuing Cloud origin every 30 seconds. When Cloud confirms a release
or a deleted, revoked or expired token for this Mesh ID, Station stops
registration and uploads using that token. It removes the saved `cloud`
section so you can pair again. Network failures and permission errors
preserve the pairing. Local queues, Mesh peers and separately configured
S3 credentials are independent.
To revoke a proxy's direct Mesh access, restrict the list and restart Station.
Saving or releasing Cloud settings rewrites the YAML file with owner-only
permissions and removes comments and formatting.
After disconnection, durable queues that uploaded keep their pending files on disk
beyond the disk target until an upload destination is configured again.

Station checks saved YAML changes every few seconds. Rejected settings are
checked again after six seconds, then at doubling intervals up to a minute.
An edit is checked at once. A new destination must support create-only writes, reads and listings. Station tests
those operations using one empty object per instance and destination. Failed
checks leave the previous upload destination and registration in place. Already attempted
uploads finish on their original destination, and later files go to the
replacement. Earlier files may remain at the old destination. Local disk cleanup
keeps pending files until their remote copies are verified and retains the latest
local store file per queue for ID recovery. The disk target may be exceeded while
uploads are pending.

Cloud-only queues keep entries in memory while uploads are disabled, and can
start uploading without reopening the queue. Files already accepted for upload
finish when their destination is available. Queue exclusions also reload. An
excluded queue keeps new entries in memory in cloud-only mode and on local disk
in durable mode. Durable queues that previously allowed uploads can exceed
their disk target while files are pending. With memory-only persistence, saved
Cloud credentials can change live while storage stays in memory.

### Cloud registration and remote Viewer

Station sends a protobuf registration to HTTPS `POST /exec`. The ID is the
raw 48-byte `mesh_peer_id`. Cloud must derive that ID from the supplied
ML-DSA-65 public key using `ncmesh::PublicKey::node_id()` and verify the
signature over the exact bytes in [station.proto](../../../../protobufs/cloud/station.proto).
With Mesh enabled, Station signs the digest of its ML-KEM-768 encapsulation
key as part of the v4 registration. Cloud uses the registered keys for
first contact. With Mesh disabled, the digest covers empty input and Cloud
clears the contact. Pairing and uploads continue over HTTPS.

Station signs with its Mesh key. NormFS derives separate keys from the same
root seed for local storage and keeps its instance ID for queues and files.

Cloud must return the same ID and `/stations/<mesh-id>`, using the 64
case-sensitive base64url characters from the `ncmesh://` address, without
padding. [onboarding.proto](../../../../protobufs/cloud/onboarding.proto)
uses the same raw Mesh ID for pairing, release and token grants.
Transport failures retry with a delay of one to thirty seconds. Retries
reuse the signed request and transaction UUID for up to 23 hours before
Station signs a fresh request. The **Registered** status confirms that
Cloud accepted the registration. Reachability depends on Mesh.

Cloud returns its Mesh ID in `viewer_peer_id` as part of the authenticated
registration. Station accepts [Viewer leases](../../../../protobufs/cloud/viewer.proto)
on Mesh port 3 only from that peer, subject to the configured Mesh allowlist.
Each lease gives one browser a temporary Station address. Revocation, a
registration change or ten seconds without renewal closes its streams.
The lease ends after at most 30 minutes.

The browser reaches a Mesh relay over WebRTC or secure WebSockets (WSS).
Station serves the embedded Viewer on port 2 of the temporary address.
Live data, camera feeds and commands use NormFS streams on port 1. Cloud
authenticates workspace members and supplies the connection bootstrap.
It never forwards Viewer files or queue traffic. Local Viewer and the
native WebSocket API keep using the regular listeners.

The Connections page shows the permanent Station ID. The **Invite** action
explicitly requests a permanent pairing link. A peer with that link and
allowlist access can connect independently of a Cloud session.
