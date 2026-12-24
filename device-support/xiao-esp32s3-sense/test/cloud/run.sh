#!/bin/bash
# Tests main/cloud_core.c on Linux: bash test/cloud/run.sh [norma-core folder]. Needs gcc, python3 and the mbedTLS sources of ESP-IDF (MB=...)
set -e
NC=$(realpath "${1:-$(dirname "$0")/../../../..}"); cd "$(dirname "$0")/../.."; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
F() { ls -d ../$1 managed_components/*$1 2>/dev/null | head -1; }; L=$(F normfs-lite); M=$(F mesh-lite); MB=${MB:-/mnt/c/esp/esp-idf/components/mbedtls/mbedtls}
N=$M/third_party/ncmesh-0.3.1; K=$M/third_party/mlkem-native-2.1.0/mlkem; D=$M/third_party/mldsa-native-2.1.0/mldsa
cat > $T/t.c <<'C'
#include "../cloud_core.c"
size_t test_size(void) { return sizeof(struct cloud); }
bool test_viewer(const struct cloud *c, uint8_t *out) { memcpy(out, c->viewer, CLOUD_ID); return c->has_viewer; }
C
sed -i "s|../cloud_core.c|$PWD/main/cloud_core.c|" $T/t.c
gcc -std=gnu17 -Wall -Wextra -g -O1 -fsanitize=address,undefined -fno-sanitize-recover=all -fPIC -c -Imain -I$L/lib -I$MB/include $T/t.c -o $T/t.o & a=$!
gcc -O2 -w -fPIC -shared -include $M/lib/pq_config.h -I$N/include -I$N -I$MB/include -I$MB/library -I$K -I$D -I$M/lib $M/lib/backend_mbedtls.c $K/mlkem_native.c $D/mldsa_native.c \
  $MB/library/{sha256,sha512,chachapoly,chacha20,poly1305,constant_time,platform_util,platform}.c $L/lib/nl_math.c -o $T/libc.so & b=$!
wait $a; wait $b
gcc -shared -fsanitize=address,undefined $T/t.o -L$T -Wl,-rpath,$T -l:libc.so -o $T/cloud.so
ASAN_OPTIONS=detect_leaks=0 LD_PRELOAD=$(gcc -print-file-name=libasan.so) python3 test/cloud/test_cloud.py "$NC" $T/cloud.so
