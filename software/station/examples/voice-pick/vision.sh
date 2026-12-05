#!/usr/bin/env bash
# The table camera on its own (no arm needed), with YOLO. Linux or macOS.
#   ./vision.sh live        live view with boxes and names: open http://localhost:8060
#   ./vision.sh show        one annotated picture -> look.jpg in this folder
#   ./vision.sh look [cup]  print what it sees (positions only after calibrating)
#   ./vision.sh calibrate --markers "x1,y1 x2,y2 x3,y3 x4,y4" --camera-pos X Y Z
# Settings: TABLE_CAMERA (webcam index, default 0), TABLE_DETECTOR (yolo|colour), TABLE_CALIB,
set -euo pipefail
VOICE_DIR="$(cd "$(dirname "$0")" && pwd -P)"
export TABLE_CAMERA="${TABLE_CAMERA:-0}"
export TABLE_DETECTOR="${TABLE_DETECTOR:-yolo}"
export TABLE_CALIB="${TABLE_CALIB:-$VOICE_DIR/table_calib_real.json}"
EXTRA=(--with ultralytics)
[ "$(uname)" = Linux ] && EXTRA+=(--index https://download.pytorch.org/whl/cpu --index-strategy unsafe-best-match)
cd "$VOICE_DIR/../elrobot-ik-api"  # its environment has numpy
exec uv run --with opencv-python-headless ${EXTRA[@]+"${EXTRA[@]}"} python "$VOICE_DIR/table_vision.py" "$@"
