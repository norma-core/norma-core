# 🤖 NormaCore.Dev Station

Physical operations platform for robotics - real-time data collection, inference integration, and robot control.

## 📥 Download

**Latest Release: [GitHub Releases](https://github.com/norma-core/norma-core/releases/latest)**

Download pre-built binaries from the [latest release page](https://github.com/norma-core/norma-core/releases/latest):

- **macOS ARM64** (Apple Silicon): `station-macos-arm64.dmg` - Desktop app with bundled station binary
- **macOS ARM64** (Apple Silicon): `station-macos-arm64.zip` - Command-line binaries archive
- **Linux ARM64** (Raspberry Pi): `station-linux-arm64.tar.gz`
- **Linux AMD64** (Intel/AMD): `station-linux-amd64.tar.gz`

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
```

## 🚀 Quick Start

### Linux: USB Access Setup

On Linux, you need to add your user to the `dialout` group to access USB devices (servos, cameras, etc.) without sudo:

```bash
sudo usermod -a -G dialout $USER
```

Then **log out and log back in** for the group change to take effect.

### Running Station

```bash
station --web --tcp
```

Open your browser at **http://localhost:8889** to see the web interface.

![Station Web Interface](images/screenshot.png)

## Inverse kinematics API

Start Station with `--web` to use the JSON API on the same address as the
Station Viewer. Station parses the built-in URDFs and prepares their IK chains
before accepting requests. The catalogue includes each distinct tracked robot
URDF. The ElRobot Viewer assets duplicate the hardware URDFs.

| Model ID | Base link | IK tip link |
| --- | --- | --- |
| `elrobot-follower` | `base_link` | `Gripper_Base_v1_1` |
| `elrobot-leader` | `base_link` | `Wrist_Roll_SO101_1` |
| `nc-lamp` | `base_link` | `head` |
| `so101-follower` | `base` | `gripperframe` |
| `so101-leader` | `base` | `gripperframe` |

- `GET /api/ik/models` lists the model IDs, selected frames, and ordered joint
  names, types, and limits.
- `GET /api/ik/models/{id}/urdf` returns the XML used to prepare that model.
- `POST /api/ik/models/{id}/solve` solves for the selected tip in the model's
  base frame. Supply `position_m` as three metres and optionally supply a unit
  `quaternion_xyzw` for orientation. Omit the quaternion for position-only IK.
  An optional `seed` contains one value per joint in catalogue order, in
  radians for revolute joints and metres for prismatic joints. The default
  seed uses zero clamped to each joint's limits.

```sh
curl -sS http://localhost:8889/api/ik/models
curl -sS http://localhost:8889/api/ik/models/nc-lamp/solve \
  -H 'Content-Type: application/json' \
  -d '{"position_m":[0.24367,0,0.30058]}'
```

A `converged` response includes `joints` in catalogue order, with a default
position tolerance of 3 mm and an orientation tolerance of 2° when requested.
`no_convergence` means the solver exhausted its search without an accepted
solution. Both `no_convergence` and `numeric_failure` return null joint
positions.

For `elrobot-follower`, the solver tries up to 11 starting configurations, ranks
the solutions by distance from the joint limits and then by closeness to the
seed, and returns the first one without a collision. Pass the current joint
positions as `seed`. The optional `avoid` field selects the check:

| `avoid` | Checks |
| --- | --- |
| `self_and_table` (default) | The arm against itself and against a table at `z = 0` |
| `self` | The arm against itself |
| `none` | Nothing. Other models support only this value. |

`collision` means that solutions exist but every one found was rejected. The
response then names the two parts that blocked the best one. `collision_checked`
reports whether the check ran. **It covers the returned configuration only, not
the motion towards it, and not other objects or a held load.**

The shapes are convex hulls of the printed parts that cover every gripper
opening. Servo housings, cables and contact inside the gripper are not checked.
Neighbouring parts are kept apart by reduced joint ranges where needed. After
changing the follower URDF or its meshes, rebuild the shapes:

```sh
uv run hardware/elrobot/simulation/build_collision_hulls.py
```

Run the same live HTTP regression used in x86-64 CI after building Station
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
|  | Windows | 📋 Planned |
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
          NormFS persistence mode: durable writes WAL/store files (video and thermal store only); cloud-only sends every queue's pages straight to the configured bucket, or keeps them in memory without one; memory-only keeps every queue in memory (NormFS's own normfs/system aside) and ignores cloud-offload [default: durable] [possible values: durable, cloud-only, memory-only]
  -c, --config <CONFIG>
          Path to configuration file [default: station.yaml]
  -t, --tcp [<TCP>]
          Addr to listen for normfs TCP server. If provided without a value, it will listen on 0.0.0.0:8888
      --web [<WEB>]
          Addr to listen for websocket server. If provided without a value, it will listen on 0.0.0.0:8889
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

`frame-skip` thins the recorded stream — `frame-skip: 2` drops two frames after
each frame it keeps, recording one of every three. Skipped frames are discarded
before any image conversion, so this reduces CPU load. Note that the live camera
view in `station-viewer` reads the same queue as the recorder, so `frame-skip`
also thins the live preview by the same factor.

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
# Optional: S3-compatible cloud offload, on once a bucket is set here or in the
# environment. Without a bucket station warns once and keeps queues on disk
# (durable) or in memory only (cloud-only); a bucket without an endpoint is an
# error. Durable mode starts without a network and uploads once the link is up;
# cloud-only with a bucket also needs it reachable and accepting its keys at
# startup, as opening a queue lists it (until NormFS 0.4.2). cloud-only uploads
# the open pages every minute, so a slow queue lands within a minute rather than
# once a 4 MiB page fills; there --max-queue-disk-size bounds NormFS's own
# normfs/system, the one queue it keeps on disk. --normfs-persistence-mode
# memory-only keeps every queue but normfs/system in memory and ignores this
# section, exclude included, so the bucket can be turned off for a run without
# editing it.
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

`exclude` lists queues that are not uploaded. Each entry must be one of the
patterns in station's queue rules (`queue_settings` in `src/main.rs`), such as
`*video/*` (camera frames, but not `usbvideo/tx`) or `*/hikmicro-thermal/*`; any
other entry stops station with an error naming it. The queues of a listed
pattern keep their page settings. In durable mode they stay on the local disk,
capped by `--max-queue-disk-size` like queues without a bucket, so their oldest
files are deleted. In cloud-only mode they are kept in memory only: the live
view works, nothing is stored or uploaded. Use it for queues too large for the
uplink, such as camera and thermal frames on LTE, and for the commands and tx
queues, so that driving never waits for the bucket.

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
compiler, Protocol Buffers' `protoc` on `PATH`, and Node 22 with npm for the Web
UI. Run the following from `software/station/bin/station`:

```bash
# Building for host OS/arch: builds the Web UI first, then station
make build

# Binary location
{REPO_ROOT}/target/release/station

# Cross-compile for Linux ARM64 (e.g., Raspberry Pi)
make client                               # Web UI, needed once
cargo zigbuild --target aarch64-unknown-linux-gnu --release -p station

# Cross-compile for Linux AMD64 (on macOS, requires NASM)
brew install nasm  # Required for turbojpeg on macOS
cargo zigbuild --target x86_64-unknown-linux-gnu --release -p station
```

`cargo zigbuild` comes from [cargo-zigbuild](https://github.com/rust-cross/cargo-zigbuild)
and needs Zig. `make build-arm64` and `make build-amd64` wrap the same
cross-compilation, including the Web UI; pass `FEATURES=ov5647` for the
Raspberry Pi camera. See `make help`.

## 📖 License

MIT - See [LICENSE](LICENSE)
