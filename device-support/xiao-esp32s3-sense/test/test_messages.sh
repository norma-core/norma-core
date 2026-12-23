#!/bin/bash
# Reads the station's messages back with protoc and the original .proto files, and compares with values written by hand.
# bash test/test_messages.sh [norma-core folder]. Needs gcc and protoc, and normfs-lite: from ../normfs-lite or, after a build, managed_components
set -e
cd "$(dirname "$0")/.."; T=$(mktemp -d); P=${1:-../..}/protobufs; L=$(ls -d ../normfs-lite managed_components/*normfs-lite 2>/dev/null | head -1)
cat > $T/m.c <<'C'
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "st_messages.h"
static void put(const char *d, const char *n, const uint8_t *b, size_t l) { char p[200]; sprintf(p, "%s/%s", d, n); FILE *f = fopen(p, "wb"); fwrite(b, 1, l, f); fclose(f); }
int main(int c, char **v) {
    static uint8_t b[2000]; uint8_t jpeg[300]; memset(jpeg, 'J', 300); uint8_t id[32]; memset(id, 'I', 32);
    struct st_camera cam = {"Maker", "Prod", "SER", "uid-1", 0, 7}; struct st_stamp t = {11, 1800000000000000000u, 33, 300}; uint64_t last = 513; const struct st_format fmt = {1, 800, 600, 22}, two[2] = {{0, 640, 480, 27}, {1, 320, 240, 27}};
    size_t n = st_camera_frame(b, sizeof b, &cam, &t, &fmt, &last, jpeg, 300); put(v[1], "frame", b, n);
    for (size_t k = 0; k < n; k++) if (st_camera_frame(b, k, &cam, &t, &fmt, &last, jpeg, 300) != 0) return 1;
    struct st_entry e[2] = {{"/ab/usbvideo/x", 256, 21}, {"/ab/q", 0, 13}};
    put(v[1], "states", b, st_states(b, sizeof b, &t, e, 2)); put(v[1], "startup", b, st_startup(b, sizeof b, &t, id, "v9"));
    struct st_cpu cpu[2] = {{"core0", 240, 12.5f}, {"core1", 240, 0}}; struct st_disk d = {"SD", "vfat", "card", "/sd", 32000000000u, 31000000000u, 5000000000u};
    struct st_net w = {"wifi", "aa:bb", "10.0.0.9", 77, 4000000000u}; struct st_task k[1] = {{3, "net", "Run", 40}}; struct st_sensor g = {"temp_0", "chip", 51.5f};
    struct st_system y = {"ESP-IDF", "v5", "Board", "Vend", "r1", "host", "xtensa", "nm", "u1", 8000000, 5000000, cpu, 2, &d, 1, &w, 1, k, 1, &g, 1};
    n = st_sysinfo(b, sizeof b, &t, &y); put(v[1], "sysinfo", b, n); static uint8_t z[2000];
    for (size_t j = 0; j < n; j++) if (st_sysinfo(z, j, &t, &y) != 0) return 1;
    if (st_sysinfo(z, n, &t, &y) != n || memcmp(z, b, n)) return 1;
    // a tag: every cut and every wrong byte is refused or taken, never read past the end
    static const uint8_t tag[] = "\x08\x01\x12\x02\x05\x01\x1a\x06" "caf\xc3\xa9!";
    n = st_tag(b, sizeof b, &t, tag, sizeof tag - 1); put(v[1], "tag", b, n);
    for (size_t j = 0; j < n; j++) if (st_tag(z, j, &t, tag, sizeof tag - 1) != 0) return 1;
    for (size_t j = 0; j < sizeof tag - 1; j++) for (int k = 0; k < 256; k++) { uint8_t *y1 = malloc(sizeof tag - 1); memcpy(y1, tag, sizeof tag - 1); y1[j] = (uint8_t)k; st_tag(z, sizeof z, &t, y1, sizeof tag - 1); st_tag(z, sizeof z, &t, y1, j + 1); free(y1); }
    if (st_tag(z, sizeof z, &t, (const uint8_t *)"\x1a\x01\xc3", 3) || st_tag(z, sizeof z, &t, (const uint8_t *)"\x1a\x05zz", 4) || st_tag(z, sizeof z, &t, (const uint8_t *)"\x10\x05", 2)) return 1;
    static const char *const in[] = {"I (19060) station: fine", "E (7) x: a\\b\t\xc3\xa9", "cam_hal: FB-OVF", "W (12", "I (5) "}; char lines[400]; size_t at = 0;
    for (int k = 0; k < 5; k++) { size_t l = st_log_line(lines + at, sizeof lines - at, in[k], strlen(in[k]), 8 + k, 777); if (l != strlen(lines + at)) return 1;
        for (size_t j = 1; j <= l; j++) { char *y1 = malloc(j); if (st_log_line(y1, j, in[k], strlen(in[k]), 8 + k, 777) != 0) return 1; free(y1); } at += l + 1; }
    struct st_log g1 = {ST_LOG_LINES, lines, 5, true, 6}, g2 = {ST_LOG_GAP, NULL, 0, false, 0};
    n = st_log(b, sizeof b, &t, &g1); put(v[1], "log", b, n); for (size_t j = 0; j < n; j++) if (st_log(z, j, &t, &g1) != 0) return 1;
    put(v[1], "gap", b, st_log(b, sizeof b, &t, &g2));
    // camera commands and events
    static const uint8_t ask[] = "\x0a\x05" "uid-1" "\x52\x19\x08\x01\x12\x11\x08\xc7\xa0\xa9\xea\x04\x10\x01\x28\xc0\x02\x30\xf0\x01\x3d\x00\x00\xd8\x41\x18\x03\x20";
    uint8_t cmd[sizeof ask]; memcpy(cmd, ask, sizeof ask - 1); cmd[sizeof ask - 1] = 9; size_t an = sizeof ask; struct st_ask a;
    cmd[8] = (uint8_t)(an - 9); cmd[12] = (uint8_t)(an - 9 - 4 - 4);
    if (!st_camera_ask(cmd, an, &a) || strcmp(a.target, "uid-1") || a.mode != 1 || !a.format || a.fourcc != ST_MJPG || a.index != 1 || a.width != 320 || a.height != 240 || a.fps != 27 || a.frame_skip != 3 || a.resize_target != 9 || a.guid || a.frame_index) return 3;
    for (size_t j = 0; j <= an; j++) for (int k = 0; k < 256; k++) { uint8_t *y1 = malloc(j ? j : 1); memcpy(y1, cmd, j); if (j) y1[(size_t)k * 7 % j] = (uint8_t)k; st_camera_ask(y1, j, &a); free(y1); }
    uint8_t tx[300]; size_t tn = st_camera_taken(tx, sizeof tx, &t, (const uint8_t *)"CMD", 3, "uid-1", cmd, an); put(v[1], "taken", tx, tn); for (size_t j = 0; j < tn; j++) if (st_camera_taken(z, j, &t, (const uint8_t *)"CMD", 3, "uid-1", cmd, an) != 0) return 1;
    struct st_event ev[] = {{ST_CAM_CONNECTED, &cam, two, 2, NULL, "/ab/usbvideo/x", &last, NULL, 0}, {ST_CAM_REJECTED, NULL, NULL, 0, "no", NULL, NULL, tx, tn}};
    for (int k = 0; k < 2; k++) { n = st_camera_event(b, sizeof b, &t, &ev[k]); put(v[1], k ? "refused" : "there", b, n); for (size_t j = 0; j < n; j++) if (st_camera_event(z, j, &t, &ev[k]) != 0) return 1; }
    uint8_t peer[48], self[48]; memset(peer, 'P', 48); memset(self, 'S', 48);
    struct st_link li[] = {{.kind = ST_LINK_STARTED, .start_offset = 0}, {.kind = ST_LINK_DISCONNECTED, .id = id, .duration_ns = 5, .stream = 7, .start_offset = 256, .service = 4, .transport = 3, .reason = 1, .port = 2, .code = 9, .active = 3, .remote = "1.2.3.4:5", .local = "0.0.0.0:7443", .peer = peer, .self = self},
                           {.kind = ST_LINK_CONNECTED, .id = id, .service = 2, .transport = 1, .active = 1, .remote = "1.2.3.4:5", .local = "10.0.0.9:8888"}};
    for (int k = 0; k < 3; k++) { char nm[] = "link0"; nm[4] = (char)('0' + k); n = st_connection(b, sizeof b, &t, &li[k]); put(v[1], nm, b, n); for (size_t j = 0; j < n; j++) if (st_connection(z, j, &t, &li[k]) != 0) return 1; }
    return c == 9; }
C
gcc -std=gnu17 -Wall -Wextra -fsanitize=address,undefined -Imain -I$L/lib $T/m.c main/st_messages.c $L/lib/nl_math.c -o $T/m && $T/m $T
protoc -I$P/drivers/usbvideo --decode=usbvideo.RxEnvelope usbvideo.proto < $T/frame | sed 's/J\{300\}/J*300/' > $T/out
echo ---- >> $T/out; protoc -I$P/station --decode=inference.InferenceRx inference.proto < $T/states >> $T/out
echo ---- >> $T/out; protoc -I$P/station --decode=startups.StationStartup startups.proto < $T/startup >> $T/out
echo ---- >> $T/out; protoc -I$P/drivers/sysinfo --decode=sysinfo.Envelope sysinfo.proto < $T/sysinfo >> $T/out
echo ---- >> $T/out; protoc -I$P/station --decode=inference_tags.RxEnvelope inference_tags.proto < $T/tag >> $T/out
for m in log gap; do echo ---- >> $T/out; protoc -I$P/drivers/dmesg --decode=dmesg.RxEnvelope dmesg.proto < $T/$m >> $T/out; done
echo ---- >> $T/out; protoc -I$P/drivers/usbvideo --decode=usbvideo.TxEnvelope usbvideo.proto < $T/taken >> $T/out
for m in there refused; do echo ---- >> $T/out; protoc -I$P/drivers/usbvideo --decode=usbvideo.RxEnvelope usbvideo.proto < $T/$m >> $T/out; done
for m in 0 1 2; do echo ---- >> $T/out; protoc -I$P/normfs --decode=normfs.connections.Event normfs_connections.proto < $T/link$m >> $T/out; done
diff $T/out - <<'X' && echo "messages ok"
camera {
  product_id: 7
  serial_number: "SER"
  manufacturer: "Maker"
  product: "Prod"
  unique_id: "uid-1"
}
formats {
  fourcc: 1296715847
  index: 1
  width: 800
  height: 600
  frames_per_second: 22
}
last_inference_queue_ptr: "\001\002"
frames {
  format {
    width: 800
    height: 600
    kind: FF_JPEG
  }
  stamps {
    monotonic_stamp_ns: 11
    local_stamp_ns: 1800000000000000000
    app_start_id: 33
    index: 300
  }
  frames_data: "J*300"
}
----
local_stamp_ns: 1800000000000000000
monotonic_stamp_ns: 11
app_start_id: 33
entries {
  queue: "/ab/usbvideo/x"
  ptr: "\000\001"
  type: QDT_USB_VIDEO_FRAMES
}
entries {
  queue: "/ab/q"
  ptr: "\000"
  type: QDT_ST3215_INFERENCE
}
----
monotonic_stamp_ns: 11
local_stamp_ns: 1800000000000000000
app_start_id: 33
station_uuid: "IIIIIIIIIIIIIIIIIIIIIIIIIIIIIIII"
version: "v9"
----
monotonic_stamp_ns: 11
local_stamp_ns: 1800000000000000000
app_start_id: 33
data {
  os {
    name: "ESP-IDF"
    release: "v5"
  }
  memory {
    total_bytes: 8000000
    used_bytes: 5000000
  }
  motherboard {
    name: "Board"
    vendor_name: "Vend"
    version: "r1"
  }
  hostname: "host"
  cpu_arch: "xtensa"
  physical_core_count: 2
  name: "nm"
  unique_id: "u1"
  cpu {
    name: "core0"
    frequency_mhz: 240
    usage: 12.5
  }
  cpu {
    name: "core1"
    frequency_mhz: 240
  }
  disks {
    kind: "SD"
    fs: "vfat"
    name: "card"
    mount_point: "/sd"
    removable: true
    total_space_bytes: 32000000000
    available_space_bytes: 31000000000
    total_written_bytes: 5000000000
  }
  networks {
    iface: "wifi"
    mac_address: "aa:bb"
    ips {
      addr: "10.0.0.9"
    }
    bytes_received: 77
    bytes_transmitted: 4000000000
  }
  processes {
    pid: 3
    name: "net"
    status: "Run"
    cpu_usage: 40
  }
  temperatures {
    id: "temp_0"
    name: "chip"
    value: 51.5
  }
}
----
monotonic_stamp_ns: 11
local_stamp_ns: 1800000000000000000
app_start_id: 33
type: CT_REMOVE_TAG
inference_queue_ptr: "\005\001"
tag: "caf\303\251!"
----
monotonic_stamp_ns: 11
local_stamp_ns: 1800000000000000000
app_start_id: 33
signal_type: DMESG_MESSAGES
records: "6,8,19060000,-;station: fine\n"
records: "3,9,7000,-;x: a\\x5cb\\x09\\xc3\\xa9\n"
records: "5,10,777,-;cam_hal: FB-OVF\n"
records: "5,11,777,-;W (12\n"
records: "6,12,5000,-;\n"
from_backlog: true
dropped_records: 6
----
monotonic_stamp_ns: 11
local_stamp_ns: 1800000000000000000
app_start_id: 33
signal_type: DMESG_GAP
----
monotonic_stamp_ns: 11
local_stamp_ns: 1800000000000000000
app_start_id: 33
command_id: "CMD"
target_camera_unique_id: "uid-1"
command {
  target_camera_unique_id: "uid-1"
  set_format {
    mode: SET_FORMAT_MODE_MANUAL
    format {
      fourcc: 1296715847
      index: 1
      width: 320
      height: 240
      frames_per_second: 27
    }
    frame_skip: 3
    resize_target: 9
  }
}
----
type: ET_DEVICE_CONNECTED
stamp {
  monotonic_stamp_ns: 11
  local_stamp_ns: 1800000000000000000
  app_start_id: 33
  index: 300
}
camera {
  product_id: 7
  serial_number: "SER"
  manufacturer: "Maker"
  product: "Prod"
  unique_id: "uid-1"
}
formats {
  fourcc: 1296715847
  width: 640
  height: 480
  frames_per_second: 27
}
formats {
  fourcc: 1296715847
  index: 1
  width: 320
  height: 240
  frames_per_second: 27
}
last_inference_queue_ptr: "\001\002"
queue_id: "/ab/usbvideo/x"
----
type: ET_COMMAND_REJECTED
stamp {
  monotonic_stamp_ns: 11
  local_stamp_ns: 1800000000000000000
  app_start_id: 33
  index: 300
}
error: "no"
command {
  monotonic_stamp_ns: 11
  local_stamp_ns: 1800000000000000000
  app_start_id: 33
  command_id: "CMD"
  target_camera_unique_id: "uid-1"
  command {
    target_camera_unique_id: "uid-1"
    set_format {
      mode: SET_FORMAT_MODE_MANUAL
      format {
        fourcc: 1296715847
        index: 1
        width: 320
        height: 240
        frames_per_second: 27
      }
      frame_skip: 3
      resize_target: 9
    }
  }
}
----
monotonic_stamp_ns: 11
local_stamp_ns: 1800000000000000000
app_start_id: 33
kind: CK_STARTED
startup_offset: "\000"
----
monotonic_stamp_ns: 11
local_stamp_ns: 1800000000000000000
app_start_id: 33
kind: CK_DISCONNECTED
connection_id: "IIIIIIIIIIIIIIII"
duration_ns: 5
service: CS_WEBSOCKET
stream_id: 7
virtual_port: 2
path {
  transport: CT_RELAY_UDP
  remote: "1.2.3.4:5"
  local: "0.0.0.0:7443"
  peer_id: "PPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPPP"
  local_id: "SSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSS"
}
close_reason: CR_PEER_CLOSED
peer_code: 9
active_count: 3
startup_offset: "\000\001"
----
monotonic_stamp_ns: 11
local_stamp_ns: 1800000000000000000
app_start_id: 33
kind: CK_CONNECTED
connection_id: "IIIIIIIIIIIIIIII"
service: CS_NORMFS
path {
  transport: CT_TCP
  remote: "1.2.3.4:5"
  local: "10.0.0.9:8888"
}
active_count: 1
startup_offset: "\000"
X
rm -r $T
