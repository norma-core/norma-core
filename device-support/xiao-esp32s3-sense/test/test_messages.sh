#!/bin/bash
# Reads the station's messages back with protoc and the original .proto files, and compares with values written by hand.
# bash test/test_messages.sh [norma-core folder]. Needs gcc and protoc, and normfs-lite: from ../normfs-lite or, after a build, managed_components
set -e
cd "$(dirname "$0")/.."; T=$(mktemp -d); P=${1:-../..}/protobufs; L=$(ls -d ../normfs-lite managed_components/*normfs-lite 2>/dev/null | head -1)
cat > $T/m.c <<'C'
#include <stdio.h>
#include <string.h>
#include "st_messages.h"
static void put(const char *d, const char *n, const uint8_t *b, size_t l) { char p[200]; sprintf(p, "%s/%s", d, n); FILE *f = fopen(p, "wb"); fwrite(b, 1, l, f); fclose(f); }
int main(int c, char **v) {
    static uint8_t b[2000]; uint8_t jpeg[300]; memset(jpeg, 'J', 300); uint8_t id[32]; memset(id, 'I', 32);
    struct st_camera cam = {"Maker", "Prod", "SER", "uid-1", 0, 7}; struct st_stamp t = {11, 1800000000000000000u, 33, 300}; uint64_t last = 513;
    size_t n = st_camera_frame(b, sizeof b, &cam, &t, 800, 600, 22, &last, jpeg, 300); put(v[1], "frame", b, n);
    for (size_t k = 0; k < n; k++) if (st_camera_frame(b, k, &cam, &t, 800, 600, 22, &last, jpeg, 300) != 0) return 1;
    struct st_entry e[2] = {{"/ab/usbvideo/x", 256, 21}, {"/ab/q", 0, 13}};
    put(v[1], "states", b, st_states(b, sizeof b, &t, e, 2)); put(v[1], "startup", b, st_startup(b, sizeof b, &t, id, "v9"));
    struct st_cpu cpu[2] = {{"core0", 240, 12.5f}, {"core1", 240, 0}}; struct st_disk d = {"SD", "vfat", "card", "/sd", 32000000000u, 31000000000u, 5000000000u};
    struct st_net w = {"wifi", "aa:bb", "10.0.0.9", 77, 4000000000u}; struct st_task k[1] = {{3, "net", "Run", 40}}; struct st_sensor g = {"temp_0", "chip", 51.5f};
    struct st_system y = {"ESP-IDF", "v5", "Board", "Vend", "r1", "host", "xtensa", "nm", "u1", 8000000, 5000000, cpu, 2, &d, 1, &w, 1, k, 1, &g, 1};
    n = st_sysinfo(b, sizeof b, &t, &y); put(v[1], "sysinfo", b, n); static uint8_t z[2000];
    for (size_t j = 0; j < n; j++) if (st_sysinfo(z, j, &t, &y) != 0) return 1;
    if (st_sysinfo(z, n, &t, &y) != n || memcmp(z, b, n)) return 1;
    return c == 9; }
C
gcc -std=gnu17 -Wall -Wextra -fsanitize=address,undefined -Imain -I$L/lib $T/m.c main/st_messages.c $L/lib/nl_math.c -o $T/m && $T/m $T
protoc -I$P/drivers/usbvideo --decode=usbvideo.RxEnvelope usbvideo.proto < $T/frame | sed 's/J\{300\}/J*300/' > $T/out
echo ---- >> $T/out; protoc -I$P/station --decode=inference.InferenceRx inference.proto < $T/states >> $T/out
echo ---- >> $T/out; protoc -I$P/station --decode=startups.StationStartup startups.proto < $T/startup >> $T/out
echo ---- >> $T/out; protoc -I$P/drivers/sysinfo --decode=sysinfo.Envelope sysinfo.proto < $T/sysinfo >> $T/out
diff $T/out - <<'X' && echo "messages ok"
camera {
  product_id: 7
  serial_number: "SER"
  manufacturer: "Maker"
  product: "Prod"
  unique_id: "uid-1"
}
formats {
  fourcc: 1196444237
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
X
rm -r $T
