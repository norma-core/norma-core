#!/usr/bin/env bash
set -euo pipefail

UDP_PORT="${UDP_PORT:-47620}"
TCP_PORT="${TCP_PORT:-}"
SLOTS="${SLOTS:-1024}"
PER_IP="${PER_IP:-16}"
DELAY_MS="${DELAY_MS:-0}"
JITTER_MS="${JITTER_MS:-0}"
LOSS_PCT="${LOSS_PCT:-0}"
MAX_CIRCUIT_MBPS="${MAX_CIRCUIT_MBPS:-0}"
MAX_CIRCUIT_PPS="${MAX_CIRCUIT_PPS:-0}"
MAX_TOTAL_MBPS="${MAX_TOTAL_MBPS:-0}"
MAX_TOTAL_PPS="${MAX_TOTAL_PPS:-0}"
STATS_INTERVAL_SECS="${STATS_INTERVAL_SECS:-1}"

WAN_IF="$(ip -o -4 addr show | awk '$4 ~ /^172\.28\.0\./ {print $2; exit}')"
if [[ -z "$WAN_IF" ]]; then
    WAN_IF="eth0"
fi

USE_USER_IMPAIR=0
if [[ "$DELAY_MS" != "0" || "$LOSS_PCT" != "0" ]]; then
    NETEM_ARGS=()
    if [[ "$DELAY_MS" != "0" ]]; then
        if [[ "$JITTER_MS" != "0" ]]; then
            NETEM_ARGS+=(delay "${DELAY_MS}ms" "${JITTER_MS}ms")
        else
            NETEM_ARGS+=(delay "${DELAY_MS}ms")
        fi
    fi
    if [[ "$LOSS_PCT" != "0" ]]; then
        NETEM_ARGS+=(loss "${LOSS_PCT}%")
    fi

    if tc qdisc replace dev "$WAN_IF" root netem "${NETEM_ARGS[@]}" 2>/dev/null; then
        echo "[relay.sh] enabled kernel tc netem on ${WAN_IF}: ${NETEM_ARGS[*]}"
    else
        echo "[relay.sh] kernel sch_netem unavailable; falling back to wan_impair.py (${NETEM_ARGS[*]})"
        USE_USER_IMPAIR=1
    fi
fi

RELAY_ARGS=(
    --slots "$SLOTS"
    --max-circuit-mbps "$MAX_CIRCUIT_MBPS"
    --max-circuit-pps "$MAX_CIRCUIT_PPS"
    --max-total-mbps "$MAX_TOTAL_MBPS"
    --max-total-pps "$MAX_TOTAL_PPS"
    --stats-interval-secs "$STATS_INTERVAL_SECS"
)

if [[ "$USE_USER_IMPAIR" == "1" ]]; then
    INTERNAL_UDP="127.0.0.1:14762"
    RELAY_ARGS+=(--listen "$INTERNAL_UDP" --per-ip 64)
    IMPAIR_ARGS=(
        --udp-listen "0.0.0.0:${UDP_PORT}"
        --udp-target "$INTERNAL_UDP"
        --delay-ms "$DELAY_MS"
        --jitter-ms "$JITTER_MS"
        --loss-pct "$LOSS_PCT"
    )
    if [[ -n "$TCP_PORT" ]]; then
        INTERNAL_TCP="127.0.0.1:10443"
        RELAY_ARGS+=(--tcp-listen "$INTERNAL_TCP")
        IMPAIR_ARGS+=(--tcp-listen "0.0.0.0:${TCP_PORT}" --tcp-target "$INTERNAL_TCP")
    fi
    python3 /usr/local/share/mesh-sim/wan_impair.py "${IMPAIR_ARGS[@]}" &
    IMPAIR_PID=$!
    trap 'kill $IMPAIR_PID 2>/dev/null || true' EXIT
    exec /usr/local/bin/mesh-relay "${RELAY_ARGS[@]}"
else
    RELAY_ARGS+=(--listen "0.0.0.0:${UDP_PORT}" --per-ip "$PER_IP")
    if [[ -n "$TCP_PORT" ]]; then
        RELAY_ARGS+=(--tcp-listen "0.0.0.0:${TCP_PORT}")
    fi
    exec /usr/local/bin/mesh-relay "${RELAY_ARGS[@]}"
fi
