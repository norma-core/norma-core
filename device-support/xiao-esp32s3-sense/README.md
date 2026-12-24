# Station lite for the XIAO ESP32-S3 Sense

A small Station on a Seeed XIAO ESP32-S3 Sense: its camera, the real Station Viewer, and NormFS queues on the microSD card.
NormFS and the mesh are the components [normfs-lite](https://github.com/VBMart/normfs/tree/normfs-lite-esp32s3/normfs-lite) and
[mesh-lite](https://github.com/VBMart/normfs/tree/normfs-lite-esp32s3/mesh-lite).

| Queue | What |
|---|---|
| `usbvideo/<32 hex digits>` | every picture, 640x480 JPEG, 22 per second. The name is the MD5 of the camera's id `xiao-<serial>`, as in Station |
| `usbvideo/rx`, `usbvideo/tx` | what happens to the camera, and the commands for it |
| `normfs/connections` | who connected, when and how it ended |
| `system/rx` | once a second: load of both cores, memory, tasks, card, Wi-Fi, chip temperature |
| `inference-states` | the newest record of each queue; the viewer follows it |
| `startups` | one record per start |
| `st3215/rx`, `tx`, `meta`, `inference` | the servos: every read, every command, ranges, and all motors together |
| `wifi-lamp/nc-lamp/rx`, `wifi-lamp/tx` | only in a lamp build: the state of the lamp, 2 times a second and 10 while it moves, and its commands |
| `commands` | what clients want; servo or lamp commands are carried out |

Ports as in Station: viewer and WebSocket on 8889, NormFS over TCP on 8888. Port 80 takes files for the card and new firmware, and gives
`/jpg` and `/api/status`. **None of them has a password: use them in a trusted network only.** From outside, use the mesh.

## Build

ESP-IDF 5.5. Copy `main/secrets.h.example` to `main/secrets.h` and fill in the Wi-Fi. Then `idf.py build flash monitor`.

The viewer's pages and 3D models lie on the card, in `/viewer`. Build `software/station/clients/station-viewer`, then
`python tools/card.py <address of the board> <station-viewer>/dist` sends them over Wi-Fi (22 MB, about a minute; the next time only what changed).
Without them port 8889 shows a small page with the picture and the lamp's buttons.

Later versions go over Wi-Fi: `curl --data-binary @build/station_lite.bin http://<address>/update`. A new version that does not come up with Wi-Fi
and port 80 for 30 seconds is replaced by the old one at the next reset.

## Lamp

`idf.py -B build-lamp -DLAMP=1 build` is the firmware for the [NC lamp](../../hardware/lamp) with the Sense board: 5 servos, 48 LEDs on GPIO 3, the
camera, and a microSD card. It writes the records of `software/drivers/wifi-lamp`, so the Station Viewer shows its lamp panel: light, poses,
gestures, joint sliders and the 3D arm. The partition table is that of the lamp's own firmware, so `POST /update` changes a lamp to this one and
back, and settings (torque, white balance, look at power-on) stay.

- The motion and the effects are those of `hardware/lamp/firmware/esp32-s3`: angle limits, no pose with the shade below 15 mm over the desk,
  torque off by way of a pose that stands by itself, the hold test. One difference: torque goes off when the arm has arrived, not when it should have.
- Port 80 has the same REST interface (`/api/lamp`, `/api/led`, `/api/pose`, `/api/action`, `/api/torque`, `/api/hold`, `/api/idle`, `/api/cam`,
  `/api/status`) and the same MCP server (`/mcp`), as `nc-lamp.local`.
- Not here: object detector and fruit search, video on port 81, the own access point, the old web page.
- Raw `st3215` commands are rejected: they would go round the checks. The motors' queues are recorded as usual.
- The camera runs all the time and warms the head. Over 95 C on the chip it pauses until 85 C. `/api/cam?on=0` turns it off, and that is remembered.
- LEDs, their first position and direction: `main/light.h`. `CLOCK_TZ` in `secrets.h` sets the clock effect.

`test/lamp/run.sh` checks the motion on a PC, `compare_light.sh` compares the effects with the lamp's own code, and `test/lamp/board.py` checks a board
with simulated motors (`-DLAMP=1 -DMOTOR_SIM=1`). It runs on a real lamp: camera, card, light, viewer and reading the motors are tried there. All five joints were tried on the real arm: the poses "desk", "far" and "rest", the gestures "yes", "no" and "scan", and motors off in "desk".

## Card

FAT32, one partition. The firmware never formats it. Everything goes to `/normfs` on the card, and the real NormFS can open that
folder. Without a card, the queues live in memory (about 4 s of pictures). When a queue reaches its limit in `rules` in `main/main.c`,
its oldest file goes: 4 GB for the pictures (about 3 hours), 1 GB for `st3215/rx`, 512 MB for `st3215/inference` and the states. When the card has less than
256 MB left, the pictures lose their oldest file, whatever the limits say.

Finished files of all queues but the pictures are compressed, encrypted and signed like in NormFS (about 1/10 of the size). The pictures
stay log files: they do not get smaller, and one core could not sign them fast enough beside everything else. The real NormFS packs
them when it opens the folder. The key, `/normfs/.crypto_seed`, is made at the first start and lies on the card next to the data.
**Who has the card has the key**: the encryption helps only for files that leave the card. Without this file the packed files cannot be read
any more, so keep a copy of it in a safe place. The station's id comes from it too.

FAT searches its folders sector by sector, and with thousands of files every open took a quarter of a second. `main/sector_cache.c` keeps
those sectors in memory (256 kB).

When the card falls behind, every second picture is left out until it has caught up. `quality`, `waiting` (percent of the memory for video that is not on the card yet) and `skipped` are in `/api/status`.

The OV3660 of newer boards gets three other sensor settings at the start (`gaps()` in `camera.c`): with the driver's own ones the video stopped for up to
1.3 s, now 27 pictures/s without a gap over 0.15 s. `joined` counts pictures that still came glued together. `GET /api/log` gives the last 6 kB of the log.

## station.yaml

As the real station, this one reads `station.yaml` once, at the start. It lies on the card (`/station.yaml`), and is written with the defaults when there
is none. **What is not in the file is off**, as in Station: a file with only `usb-video` has no motors, no log and no mesh.

| Key | Here |
|---|---|
| `drivers/st3215/enabled` | the servo bus |
| `drivers/system-info` | `system/rx` |
| `drivers/dmesg/enabled` | `dmesg/rx` |
| `drivers/usb-video/enabled` | as in Station; no `usb-video` at all means no camera |
| `.../formats` | the first one that the camera has: 640x480 or 320x240, mjpeg. When none fits, the camera waits for a command |
| `.../frame-skip` | leaves out so many pictures after each one that is kept |
| `.../jpeg-quality` | only here, the real station ignores it: 4 (fine, large) to 63 (rough, small), 12 when it is not there. It does not change by itself |
| `.../codec`, `resize_target` | `vp8` and resizing cannot be done: the pictures stay JPEG in their size, and the log says so |
| `mesh/listen` | the UDP port |
| `mesh/relays` | the first UDP relay is used; `tcp-relays` and `self-relay` do nothing, and the log says so |
| `mesh/allow-peers` | only these ids may open a stream, 16 at most, hex or base64url; `"*"` (in quotes) means everybody. Without it: every peer with the invite |
| `cloud-offload` | the S3 bucket. It goes before the settings of the page `/s3`, which then changes nothing. The keys lie in the file on the card, readable |
| `cloud` | not used, the log says so |

    curl -T station.yaml http://<ip>/station.yaml        # checked first: a file with a mistake is refused, with the line
    curl -X POST http://<ip>/restart

With a mistake in a file that came to the card in another way the real station does not start. This one starts with the defaults, and `config` in
`/api/status` says what is wrong. The file is never given out over the network. Tests: `test/config/run.sh` on a PC, `test/config/board.py`
and `switches.py` with a board.

## Camera commands

The camera takes the commands of the station's `usbvideo` driver from `commands`: `automatic` (what `station.yaml` says), `manual` (one of the two offered
formats, with `frame-skip`), and `none` (off). The answers and events are in `usbvideo/rx`. Cockpit (`cameras.format`) and the client library use them; the station viewer has no
page for it. A change takes 0.2 to 0.5 s. A command is valid until the next start, as in Station; only on/off over `/api/cam` is kept. Test: `test/control/camera.py`.

## Connection log

`normfs/connections` has one record when a client comes, changes from HTTP to WebSocket, or goes (with the reason and how long it lasted), and the same for mesh sessions with
their way: direct or by relay. The viewer shows it at `/connections`. The internet addresses of clients are in it, and it goes to the S3 bucket with the other queues.
When the card is behind for so long that 128 events wait, new connections are left out; `links/leftOut` in `/api/status` counts them. Tests: `test/control/links.py`, `mesh.py`.

## Log and tags

- `dmesg/rx` holds this board's log, from its first line at each start, in the form of the station's dmesg driver (`6,<number>,<microseconds>,-;text`).
  About 100 B per second. What the board says while it crashes is not in it: that goes to the USB console only.
- `inference-tags/rx` holds the tags that a client puts on a moment or takes away (`STC_INFERENCE_TAG_COMMAND`), as in Station. The viewer shows them in its history.

Both go to the card and to the S3 bucket, like the other small queues. `test/journal/board.py` checks them on a board.

## NormaCore Cloud

The viewer's Cloud page links the station to a workspace, as in Station: it shows a code, the owner approves it on cloud.normacore.dev, and the
station registers itself, signed with its mesh key. The token lies in `/cloud.bin` on the card. **The registration gives the cloud the station's
mesh contact, which is the same as an invite: the cloud can then connect to this station.** That contact cannot be changed yet. Differences:

- No cloud storage at NormaCore: recordings stay on the card, or go to your own S3 bucket (below). No sign-in by email code, only the pairing code.
- Whether the link was removed in the cloud is asked every 5 minutes, not every 30 seconds: each HTTPS request takes 1.5 seconds here.

### The viewer inside the cloud

The cloud asks on mesh port 3 to let one browser in (`mesh-lite/lib/nl_viewer`). The browser gets a temporary mesh address, through the relay only, with
full control as in Station. It ends when the cloud ends it, is silent for 10 s, or after 30 minutes. Differences: **one browser at a time** (Station: 8), the next
one waits up to 10 s; and 4 connections at once, more wait for a place. Measured from a PC through the public relay (67 ms away): connected after 1.6-2.1 s,
about 270 kB/s. **The video of 640x480 can need more than that**: a client that wants every picture then falls behind.

A connection over the mesh ends in one to the board's own port, and lwIP could hold about 100 kB for each. A few at once took all PSRAM, then the card driver got
no memory and the board restarted. So these connections have a small receive window (`narrow()` in `main/mesh.c`), and about 340 kB of PSRAM stay free.

NormFS closes a plain TCP client that is silent for 10 s, but not a stream of the mesh. Here both come to port 8888, so `local_is_mesh` in `nl_net.h` tells them apart.
The cloud keeps a NormFS stream of its own open and speaks on it about every 10 s; when that stream is closed, it also ends the access of the browser.

`test/cloud/run.sh` checks it on a PC against a stand-in cloud, `test/cloud/mock.py` and `board.py` do so with a board.

## Arm calculation (lamp only)

The station's inverse kinematics for the `nc-lamp` model: which joint angles put the light at a place, and is the whole way there free. Clients ask with
`STC_KINEMATICS_COMMAND`, the model is in `kinematics/models`, the answers come in `kinematics/results`. **It only calculates: no motor moves.**

- The solver is the station's own C code (`software/station/shared/kinematics`), and the model is made from `hardware/lamp/simulation` while building.
  `main/kin_core.c` does what `kinematics.rs` does. `test/kinematics/run.sh` compares both on a PC: the answers are the same, byte for byte.
- About 1 s with the check of the whole way, up to 3.5 s; 10-30 ms for angles alone. One question at a time on the lowest priority, 16 may wait, later ones get `S_BUSY`.
  The camera and the card lose nothing meanwhile (`test/kinematics/load.py`).
- A command may have 500 B, its id included. 110 kB of flash, 45 kB of PSRAM. `arm` in `/api/status` shows the times.
- `test/kinematics/board.py` asks a board and compares with the station's answers.

## S3 bucket

`http://<board>/s3` sets it up: endpoint, region, bucket, a folder, access key and secret key. Off until then. Each finished store file is copied once
(one PUT, one HEAD that checks the size), under the name the real NormFS uses, so a real NormFS with the same key file can read old records from the bucket, and
`<queue>/001.store` put back as `<queue>/store/001.store` restores a folder. Any S3 service with path-style addresses and signature version 4 should do;
**tried against a stand-in only (`normfs-lite/test/s3mock.py`), not yet against a real service.**

- **The pictures are not sent.** They are 30 times more data than all the rest together, and the card has no time to read them again.
- The files are encrypted with `/normfs/.crypto_seed`. **Without a copy of that file nobody can read the bucket.**
- The keys lie unencrypted in the flash, as the Wi-Fi password does; `GET /api/s3` never shows the secret one. The page itself is plain HTTP: set it up at home.
  Use a key that may only put and read objects in this one bucket.
- While the storage does not answer, queues grow over their limits instead of losing files that were not sent. When the card gets full, the largest queue still
  loses its oldest file.
- `/normfs/.sent` remembers how far each queue is. After a power cut the last minute is asked for again, not sent again.
- The recording goes first: sending waits while the pictures are behind. About 75 kB/s with HTTPS; a lamp makes about 15. Needs 45 kB of PSRAM.
- Nothing is read back from the bucket by the board, and nothing is ever deleted there.

`normfs-lite/test/s3.py` checks it on a PC, with the real NormFS as the reader; `test/s3/board.py` on a board.

## Wi-Fi

The board joins the strongest access point with the given name, not the first one it hears, and looks for a better one every 5 minutes while the
signal is below -70 dBm. In the house where it was measured that is the difference between 1.0 and 3.8 MB/s. The receive buffers are larger than
ESP-IDF's: with the default, 7 of 16 uploads to the board fell to 20-300 kB/s, with these none.

## Servos

ST3215 bus servos on UART1: TX on D6 (GPIO 43), RX on D7 (GPIO 44), 1,000,000 baud, for a board like Seeed's Bus Servo Driver Board, which the
XIAO plugs into. **The supply of that board must fit the servos (there are 7 V and 12 V ones).** Without motors nothing changes.

`main/st3215.c` does what `software/drivers/st3215` does: finds motors 1 to 8, reads each up to 50 times a second, and carries out all commands of the
viewer: write, register write, action, sync write, reset, range reset and freeze, and the automatic calibration of an SO101 (6 motors) or
an ElRobot (8 motors). Differences:

- One `st3215/inference` record per round over the motors, not one per read. Records about commands come at once.
- After an answer with a wrong checksum or id the bus stays open; the real driver opens the port again.
- After an action or a write below address 40 the motor's settings are read again. The real driver does that only after some commands.
- An echo of the sent bytes, which some adapters give, is found and taken out.
- A sync write whose motors have values of different length is refused.
- The automatic calibration gives up when no states come for 5 s; the real one would wait for ever.

`test/motors` compares it with the real driver: both get the same simulated arms and commands, then all their records are compared
(`reference.sh`, `build.sh`, `motors.py`, on Linux). `idf.py -B build-sim -DMOTOR_SIM=1 build` makes a firmware with eight simulated motors for the
board itself (nothing may be wired to D6 and D7), and `test/motors/board.py` checks it. **Not tried with real motors yet.**

## Mesh

The board is an [ncmesh](https://github.com/norma-core/ncmesh) node on UDP port 7443, like a Station with mesh: mesh port 1 is NormFS, port 2 the viewer.
Press `i` in the serial console and it prints its invite; give that to a client. **The invite is a secret: who has it can read and write
everything.** At home the way is direct, from outside it goes through the project's public relay `mesh.normacore.dev`, and moves to a direct
way when there is one. The relay sees ids, internet addresses and who talks to whom, but no content. To turn it off, take it out of `station.yaml`.
When a direct way breaks and only the relay is left, a client that the board calls needs about 30 s to come back. The secret key lies unencrypted in the flash, the known peers in `/mesh.bin` on the card.

## Not yet

Several browsers in the cloud at a time, motor mirroring, training data, servos on USB adapters.

`bash test/test_messages.sh` reads the messages back with `protoc` and compares them with values written by hand.
`test/test_sector_cache.c` checks the sector cache against a pretended card that also fails (its first lines say how to run it).
