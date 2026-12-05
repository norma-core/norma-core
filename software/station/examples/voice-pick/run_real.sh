#!/usr/bin/env bash
# Start the REAL robot stack: the station (talks to the motors over USB), the elrobot-ik API
# on top of it, and the voice actions server (with the table camera + YOLO) on top of that.
# Same ports as the sim, so the tunnel and the ElevenLabs agent work unchanged. Linux or macOS.
#   ./run_real.sh                station + API + actions
#   ./run_real.sh --no-station   if the station already runs (e.g. started by a teammate)
# Station UI: http://localhost:8889   Arm API: http://localhost:8020/docs   Ctrl+C stops all.
#
# Settings (environment variables, all optional):
#   STATION_DIR     folder with the station binary (default: ~/hackathon/station)
#   TABLE_CAMERA    webcam index                 (default 0; on a Mac try 1 if 0 is the built-in camera)
#   TABLE_DETECTOR  yolo or colour               (default yolo)
#   MOTION_SPEED    servo speed                  (default 300, the API's own default is 600)
set -euo pipefail
VOICE_DIR="$(cd "$(dirname "$0")" && pwd -P)"
IK_DIR="$VOICE_DIR/../elrobot-ik-api"
STATION_DIR="${STATION_DIR:-$HOME/hackathon/station}"
PIDS=()
trap 'kill ${PIDS[@]+"${PIDS[@]}"} 2>/dev/null' EXIT

if [ "${1:-}" != "--no-station" ]; then
  [ -x "$STATION_DIR/station" ] || { echo "No station binary in $STATION_DIR: set STATION_DIR, or use --no-station"; exit 1; }
  (cd "$STATION_DIR" && ./station --web) &
  PIDS+=($!)
  sleep 3
fi

cd "$IK_DIR"
# Slower than the default (600) while you get used to the real arm. Raise it once you trust it.
MOTION_SPEED="${MOTION_SPEED:-300}" STATION_URL=ws://localhost:8889/api IK_PORT=8020 uv run elrobot-ik &
PIDS+=($!)
sleep 3

TOKEN_FILE="$VOICE_DIR/.actions_token"
[ -f "$TOKEN_FILE" ] && export ACTIONS_TOKEN="$(cat "$TOKEN_FILE")"
export TABLE_CAMERA="${TABLE_CAMERA:-0}"
export TABLE_DETECTOR="${TABLE_DETECTOR:-yolo}"
export TABLE_CALIB="${TABLE_CALIB:-$VOICE_DIR/table_calib_real.json}"
EXTRA=()
if [ "$TABLE_DETECTOR" = yolo ]; then
  EXTRA=(--with ultralytics)
  # On Linux, the plain torch download includes GPU libraries (GBs); take the CPU-only build.
  [ "$(uname)" = Linux ] && EXTRA+=(--index https://download.pytorch.org/whl/cpu --index-strategy unsafe-best-match)
fi
uv run --with httpx --with opencv-python-headless ${EXTRA[@]+"${EXTRA[@]}"} python "$VOICE_DIR/actions_server.py"
