#!/bin/bash
# Compares kin_core.c with the station's own kinematics.rs, byte for byte: test/kinematics/run.sh [norma-core folder] [seed]. Needs gcc, protoc, python3 and cargo.
set -e
cd "$(dirname "$0")"; export NORMA_CORE=$(realpath "${1:-../../../..}"); K=$NORMA_CORE/software/station/shared/kinematics; T=$(mktemp -d); L=$(ls -d ../../../normfs-lite ../../managed_components/*normfs-lite 2>/dev/null | head -1)
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-$HOME/.cache/kin-ref}; (cd ref; cargo build --release ${CARGO_FLAGS} -q)
python3 ../../components/kinematics/gen.py "$NORMA_CORE/hardware/lamp/simulation" $T/lamp_model.h
for s in "O2" "O1 -fsanitize=address,undefined"; do n=${s%% *}
  gcc -c -std=c99 -$s -fno-fast-math -ffp-contract=off -I$K/include $K/src/nc_{math,solver,box,acceptance,collision,motion,clear}.c && mkdir -p $T/$n && mv nc_*.o $T/$n
  gcc -std=gnu17 -Wall -Wextra -$s -ffp-contract=off -I../../main -I$T -I$K/include -I$L/lib lite.c ../../main/kin_core.c $L/lib/nl_math.c $T/$n/*.o -lm -o $T/$n/lite; done
python3 compare.py $NORMA_CORE $CARGO_TARGET_DIR/release/kin-ref $T/O2/lite $T/O1/lite ${2:-1}
rm -r $T
