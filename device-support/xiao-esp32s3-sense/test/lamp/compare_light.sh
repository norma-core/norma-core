#!/bin/bash
# compare_light.sh <norma-core>/hardware/lamp/firmware/esp32-s3/main
set -e; cd "$(dirname "$0")"; T=$(mktemp -d); cp "$1"/{light.cpp,config.h} "$T"; cp "$1/light.h" "$T/theirs.h"; sed -i 's/#include "light.h"/#include "theirs.h"/' "$T/light.cpp"; sed -i "s/namespace light/namespace theirs/" "$T/light.cpp" "$T/theirs.h"
gcc -std=gnu17 -O1 -c ../../main/light_fx.c -o $T/fx.o; g++ -std=gnu++20 -O1 -w -I"$T" -Istub compare_light.cpp $T/fx.o -o $T/cmp; $T/cmp; rm -r "$T"
