# Station lite for the XIAO ESP32-S3 Sense

A small Station on a Seeed XIAO ESP32-S3 Sense: its camera, the real Station Viewer, and NormFS queues on the microSD card.
NormFS and the mesh are the components [normfs-lite](https://github.com/VBMart/normfs/tree/normfs-lite-esp32s3/normfs-lite) and
[mesh-lite](https://github.com/VBMart/normfs/tree/normfs-lite-esp32s3/mesh-lite).

| Queue | What |
|---|---|
| `usbvideo/xiao-<serial>` | every picture, 800x600 JPEG, 22 per second |
| `system/rx` | once a second: load of both cores, memory, tasks, card, Wi-Fi, chip temperature |
| `inference-states` | the newest record of each queue; the viewer follows it |
| `startups` | one record per start |
| `st3215/rx`, `tx`, `meta`, `inference` | the servos: every read, every command, ranges, and all motors together |
| `commands` | what clients want; servo commands are carried out |

Ports as in Station: viewer and WebSocket on 8889, NormFS over TCP on 8888. **These two have no password: use them in a trusted
network only.** From outside, use the mesh.

## Build

ESP-IDF 5.5. Copy `main/secrets.h.example` to `main/secrets.h` and fill in the Wi-Fi. For the viewer, build
`software/station/clients/station-viewer` and run `python tools/viewer.py <station-viewer>/dist` first (3D models are left out: they
do not fit into 8 MB). Then `idf.py build flash monitor`.

## Card

FAT32, one partition. The firmware never formats it. Everything goes to `/normfs` on the card, and the real NormFS can open that
folder. Without a card, the queues live in memory (about 4 s of pictures). When a queue reaches its limit in `rules` in `main/main.c`,
its oldest file goes: 32 GB for the pictures, 1 GB for `st3215/rx`, 512 MB for `st3215/inference` and the states. When the card has less than
256 MB left, the pictures lose their oldest file, whatever the limits say.

Finished files of all queues but the pictures are compressed, encrypted and signed like in NormFS (about 1/10 of the size). The pictures
stay log files: they do not get smaller, and one core could not sign them fast enough beside everything else. The real NormFS packs
them when it opens the folder. The key, `/normfs/.crypto_seed`, is made at the first start and lies on the card next to the data.
**Who has the card has the key**: the encryption helps only for files that leave the card. Without this file the packed files cannot be read
any more, so keep a copy of it in a safe place. The station's id comes from it too.

FAT searches its folders sector by sector, and with thousands of files every open took a quarter of a second. `main/sector_cache.c` keeps
those sectors in memory (512 kB).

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
way when there is one. The relay sees ids, internet addresses and who talks to whom, but no content. `MESH_RELAY_HOST NULL` in
`main/mesh.h` turns it off. The secret key lies unencrypted in the flash.

## Not yet

Camera settings from the viewer, mesh port 3 (Viewer sessions), servos on USB adapters, updates over the air.

`bash test/test_messages.sh` reads the messages back with `protoc` and compares them with values written by hand.
`test/test_sector_cache.c` checks the sector cache against a pretended card that also fails (its first lines say how to run it).
