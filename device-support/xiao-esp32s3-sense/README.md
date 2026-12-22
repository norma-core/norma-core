# Station lite for the XIAO ESP32-S3 Sense

A small Station on a Seeed XIAO ESP32-S3 Sense: its camera, the real Station Viewer, and NormFS queues on the microSD card.
NormFS itself is the component [normfs-lite](https://github.com/VBMart/normfs/tree/normfs-lite-esp32s3/normfs-lite).

| Queue | What |
|---|---|
| `usbvideo/xiao-<serial>` | every picture, 800x600 JPEG, 22 per second |
| `system/rx` | once a second: load of both cores, memory, tasks, card, Wi-Fi, chip temperature |
| `inference-states` | the newest record of each queue; the viewer follows it |
| `startups` | one record per start |

Ports as in Station: viewer and WebSocket on 8889, NormFS over TCP on 8888. **There is no password: use it in a trusted network only.**

## Build

ESP-IDF 5.5. Copy `main/secrets.h.example` to `main/secrets.h` and fill in the Wi-Fi. For the viewer, build
`software/station/clients/station-viewer` and run `python tools/viewer.py <station-viewer>/dist` first (3D models are left out: they
do not fit into 8 MB). Then `idf.py build flash monitor`.

## Card

FAT32, one partition. The firmware never formats it. Everything goes to `/normfs` on the card, and the real NormFS can open that
folder. Without a card, the queues live in memory (about 5 s of pictures). When a queue reaches its limit the oldest file goes:
the pictures take up to 23 GB, about 13 hours at 500 kB/s. The limits are in `rules` in `main/main.c`.

## Not yet

Commands (tags and settings from the viewer are accepted as records but nothing acts on them), Mesh, motors, updates over the air.

`bash test/test_messages.sh` reads the messages back with `protoc` and compares them with values written by hand.
