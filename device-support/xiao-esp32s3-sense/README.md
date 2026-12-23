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

Ports as in Station: viewer and WebSocket on 8889, NormFS over TCP on 8888. **These two have no password: use them in a trusted
network only.** From outside, use the mesh.

## Build

ESP-IDF 5.5. Copy `main/secrets.h.example` to `main/secrets.h` and fill in the Wi-Fi. For the viewer, build
`software/station/clients/station-viewer` and run `python tools/viewer.py <station-viewer>/dist` first (3D models are left out: they
do not fit into 8 MB). Then `idf.py build flash monitor`.

## Card

FAT32, one partition. The firmware never formats it. Everything goes to `/normfs` on the card, and the real NormFS can open that
folder. Without a card, the queues live in memory (about 5 s of pictures). When a queue reaches its limit the oldest file goes:
the pictures take up to 23 GB, about 13 hours at 500 kB/s. The limits are in `rules` in `main/main.c`.

Finished files of all queues but the pictures are compressed, encrypted and signed like in NormFS (about 1/10 of the size). The pictures
stay log files: they do not get smaller, and one core could not sign them fast enough beside everything else. The real NormFS packs
them when it opens the folder. The key, `/normfs/.crypto_seed`, is made at the first start and lies on the card next to the data.
**Who has the card has the key**: the encryption helps only for files that leave the card. Without this file the packed files cannot be read
any more, so keep a copy of it in a safe place. The station's id comes from it too.

FAT searches its folders sector by sector, and with thousands of files every open took a quarter of a second. `main/sector_cache.c` keeps
those sectors in memory (512 kB).

## Mesh

The board is an [ncmesh](https://github.com/norma-core/ncmesh) node on UDP port 7443, like a Station with mesh: mesh port 1 is NormFS, port 2 the viewer.
Press `i` in the serial console and it prints its invite; give that to a client. **The invite is a secret: who has it can read and write
everything.** At home the way is direct, from outside it goes through the project's public relay `mesh.normacore.dev`, and moves to a direct
way when there is one. The relay sees ids, internet addresses and who talks to whom, but no content. `MESH_RELAY_HOST NULL` in
`main/mesh.h` turns it off. The secret key lies unencrypted in the flash.

## Not yet

Commands (tags and settings from the viewer are accepted as records but nothing acts on them), mesh port 3 (Viewer sessions), motors, updates over the air.

`bash test/test_messages.sh` reads the messages back with `protoc` and compares them with values written by hand.
`test/test_sector_cache.c` checks the sector cache against a pretended card that also fails (its first lines say how to run it).
