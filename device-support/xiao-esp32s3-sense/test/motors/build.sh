#!/bin/bash
# Builds the lite motor driver for the PC with all sanitizers, for motors.py: bash test/motors/build.sh
set -e
cd "$(dirname "$0")/../.."; O=${REFDIR:-$HOME/st3215-ref}; mkdir -p "$O"; L=$(realpath $(ls -d ../normfs-lite managed_components/*normfs-lite 2>/dev/null | head -1)); D=$PWD
cd "$L"; . pc/mbedtls.sh; [ -f "${NLREF:-$HOME/normfs-lite-ref}/libzstd-lite.a" ] || bash pc/build.sh
N=third_party/normfs-0.7.10
gcc -std=gnu17 -g -O1 -fsanitize=address,undefined -fno-sanitize-recover=undefined -Wall -Wextra -DNL_QUEUES=64 -DNL_PAGES=1024 -Ilib -I$N/include -I$N/gremlin -Ithird_party/zstd-1.6.0/lib -I"$D/main" $MBI \
  "$D"/test/motors/lite.c "$D"/main/st3215.c "$D"/main/st3215_calibrate.c lib/*.c $N/src/*.c "${NLREF:-$HOME/normfs-lite-ref}/libzstd-lite.a" $MBL -lpthread -o "$O/lite"
echo "built $O/lite"
