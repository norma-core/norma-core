#!/bin/bash
# The lamp modules on a PC
set -e; cd "$(dirname "$0")"; gcc -std=gnu17 -Wall -Wextra -Wno-unused-parameter -O1 -g -fsanitize=address,undefined test_motion.c ../../main/lamp_motion.c -lm -o /tmp/lamp_motion; /tmp/lamp_motion
