#!/bin/bash
# Checks the reader of station.yaml on a PC, with all sanitizers: bash test/config/run.sh [norma-core folder]
set -e
cd "$(dirname "$0")/../.."; T=$(mktemp -d); trap 'rm -r $T' EXIT
gcc -std=gnu17 -g -Wall -Wextra -fsanitize=address,undefined -fno-sanitize-recover=undefined -Imain test/config/config.c main/config.c -lm -o $T/c
$T/c "${1:-../..}/software/station/bin/station/station.yaml" "${1:-../..}/device-support/arduino-portenta-x8/yocto/meta-normacore-x8/recipes-core/station/files/station.yaml"
