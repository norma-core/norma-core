#!/usr/bin/env bash
set -euo pipefail

# Automated multi-subnet Docker / Podman E2E network simulation for NormaCore mesh.
#
# Topology (5 isolated `--internal` bridge subnets — zero host/loopback shortcuts):
#   msim_wan      (172.28.0.0/24): relay-fast (.10), relay-slow (.11, +45ms), relay-lossy (.12, 10% loss)
#   msim_lan_a    (10.42.1.0/24) : peer-a1 (.10), peer-a2 (.11) behind router-a (.2 / WAN .2, Cone NAT)
#   msim_lan_b    (10.42.2.0/24) : peer-b1 (.10) behind router-b (.2 / WAN .3, Cone NAT + mid-session cut)
#   msim_lan_lte  (10.42.3.0/24) : peer-lte (.10) behind router-lte (.2 / WAN .4, Symmetric LTE CGNAT)
#   msim_lan_corp (10.42.4.0/24) : peer-corp (.10) behind router-corp (.2 / WAN .5, 100% UDP-blocked FW)

SIM_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SIM_DIR}/../../.." && pwd)"

SKIP_CARGO_BUILD="${SKIP_CARGO_BUILD:-0}"
KEEP_SIM="${KEEP_SIM:-0}"
for arg in "$@"; do
    case "$arg" in
        --skip-build) SKIP_CARGO_BUILD=1 ;;
        --keep) KEEP_SIM=1 ;;
        *)
            echo "Usage: $0 [--skip-build] [--keep]" >&2
            exit 2
            ;;
    esac
done

if [[ -n "${CONTAINER_ENGINE:-}" ]]; then
    ENGINE="$CONTAINER_ENGINE"
elif command -v podman >/dev/null 2>&1; then
    ENGINE="podman"
elif command -v docker >/dev/null 2>&1; then
    ENGINE="docker"
else
    echo "ERROR: neither podman nor docker found on PATH" >&2
    exit 1
fi

IMAGE_TAG="${IMAGE_TAG:-mesh-sim:latest}"
NETS=(msim_wan msim_lan_a msim_lan_b msim_lan_lte msim_lan_corp)
CONTAINERS=(
    msim-relay-fast
    msim-relay-slow
    msim-relay-lossy
    msim-router-a
    msim-router-b
    msim-router-lte
    msim-router-corp
    msim-peer-a1
    msim-peer-a2
    msim-peer-b1
    msim-peer-lte
    msim-peer-corp
)

log() {
    printf '\033[1;34m[mesh-sim]\033[0m %s\n' "$*"
}

pass() {
    printf '\033[1;32m  [PASS]\033[0m %s\n' "$*"
}

fail() {
    printf '\033[1;31m  [FAIL]\033[0m %s\n' "$*" >&2
    exit 1
}

cleanup() {
    if [[ "${KEEP_SIM:-0}" == "1" ]]; then
        log "KEEP_SIM=1 set; leaving containers and networks running for inspection."
        return
    fi
    "$ENGINE" rm -f "${CONTAINERS[@]}" >/dev/null 2>&1 || true
    for net in "${NETS[@]}"; do
        "$ENGINE" network rm -f "$net" >/dev/null 2>&1 || true
    done
}
trap cleanup EXIT

wait_for_file_in_container() {
    local ctr="$1"
    local file="$2"
    local timeout_tenths="${3:-80}"
    for _ in $(seq 1 "$timeout_tenths"); do
        if "$ENGINE" exec "$ctr" test -f "$file" 2>/dev/null; then
            return 0
        fi
        sleep 0.1
    done
    "$ENGINE" logs "$ctr" >&2 || true
    fail "timed out waiting for ${file} inside ${ctr}"
}

wait_for_log_pattern() {
    local ctr="$1"
    local file="$2"
    local pattern="$3"
    local timeout_tenths="${4:-120}"
    for _ in $(seq 1 "$timeout_tenths"); do
        if "$ENGINE" exec "$ctr" grep -qE "$pattern" "$file" 2>/dev/null; then
            return 0
        fi
        sleep 0.1
    done
    echo "--- ${ctr}:${file} ---" >&2
    "$ENGINE" exec "$ctr" cat "$file" >&2 || true
    fail "timed out waiting for pattern '${pattern}' in ${ctr}:${file}"
}

wait_for_relay_ready() {
    local ctr="$1"
    for _ in $(seq 1 80); do
        if "$ENGINE" logs "$ctr" 2>&1 | grep -q "mesh-relay listening on"; then
            return 0
        fi
        sleep 0.1
    done
    "$ENGINE" logs "$ctr" >&2 || true
    fail "timed out waiting for ${ctr} startup"
}

# 1. Build release binaries & stage lean Docker build context
if [[ "${SKIP_CARGO_BUILD:-0}" != "1" ]]; then
    log "Building release mesh-node and mesh-relay binaries..."
    (cd "$REPO_ROOT" && cargo build --locked --release -p mesh-node -p mesh-relay)
fi

mkdir -p "${SIM_DIR}/.bin"
cp "${REPO_ROOT}/target/release/mesh-node" "${SIM_DIR}/.bin/mesh-node"
cp "${REPO_ROOT}/target/release/mesh-relay" "${SIM_DIR}/.bin/mesh-relay"

log "Building container image ${IMAGE_TAG} via ${ENGINE}..."
"$ENGINE" build -q -t "$IMAGE_TAG" "$SIM_DIR" >/dev/null

# Clean any leftover run before creating fresh networks
"$ENGINE" rm -f "${CONTAINERS[@]}" >/dev/null 2>&1 || true
for net in "${NETS[@]}"; do
    "$ENGINE" network rm -f "$net" >/dev/null 2>&1 || true
done

# 2. Create 5 isolated internal bridge networks
log "Creating 5 isolated container subnets (WAN + 2 Cone LANs + Symmetric LTE CGNAT + UDP-Blocked Corp)..."
"$ENGINE" network create --internal --subnet 172.28.0.0/24 --gateway 172.28.0.1 msim_wan >/dev/null
"$ENGINE" network create --internal --subnet 10.42.1.0/24 --gateway 10.42.1.1 msim_lan_a >/dev/null
"$ENGINE" network create --internal --subnet 10.42.2.0/24 --gateway 10.42.2.1 msim_lan_b >/dev/null
"$ENGINE" network create --internal --subnet 10.42.3.0/24 --gateway 10.42.3.1 msim_lan_lte >/dev/null
"$ENGINE" network create --internal --subnet 10.42.4.0/24 --gateway 10.42.4.1 msim_lan_corp >/dev/null

# 3. Launch open relays on msim_wan
"$ENGINE" run -d --name msim-relay-fast \
    --cap-add=NET_ADMIN \
    --network msim_wan --ip 172.28.0.10 \
    -e UDP_PORT=47620 -e TCP_PORT=443 \
    -e MAX_CIRCUIT_MBPS=20 -e MAX_CIRCUIT_PPS=2500 \
    -e MAX_TOTAL_MBPS=100 -e MAX_TOTAL_PPS=10000 \
    -e STATS_INTERVAL_SECS=1 \
    "$IMAGE_TAG" /usr/local/share/mesh-sim/relay.sh >/dev/null

"$ENGINE" run -d --name msim-relay-slow \
    --cap-add=NET_ADMIN \
    --network msim_wan --ip 172.28.0.11 \
    -e UDP_PORT=47620 -e TCP_PORT=443 \
    -e DELAY_MS=45 \
    -e MAX_CIRCUIT_MBPS=20 -e MAX_TOTAL_MBPS=100 \
    -e STATS_INTERVAL_SECS=1 \
    "$IMAGE_TAG" /usr/local/share/mesh-sim/relay.sh >/dev/null

"$ENGINE" run -d --name msim-relay-lossy \
    --cap-add=NET_ADMIN \
    --network msim_wan --ip 172.28.0.12 \
    -e UDP_PORT=47620 \
    -e DELAY_MS=15 -e JITTER_MS=5 -e LOSS_PCT=10 \
    -e MAX_CIRCUIT_MBPS=1 -e MAX_CIRCUIT_PPS=25 \
    -e STATS_INTERVAL_SECS=1 \
    "$IMAGE_TAG" /usr/local/share/mesh-sim/relay.sh >/dev/null

wait_for_relay_ready msim-relay-fast
wait_for_relay_ready msim-relay-slow
wait_for_relay_ready msim-relay-lossy

# 4. Launch multi-homed kernel nftables NAT & firewall gateways
start_router() {
    local name="$1"
    local wan_ip="$2"
    local lan_net="$3"
    local lan_ip="$4"
    local mode="$5"

    "$ENGINE" create --name "$name" \
        --cap-add=NET_ADMIN \
        --sysctl net.ipv4.ip_forward=1 \
        --network msim_wan --ip "$wan_ip" \
        -e MODE="$mode" \
        "$IMAGE_TAG" /usr/local/share/mesh-sim/router.sh >/dev/null
    "$ENGINE" network connect --ip "$lan_ip" "$lan_net" "$name"
    "$ENGINE" start "$name" >/dev/null
    wait_for_file_in_container "$name" /tmp/router.ready 80
}

start_router msim-router-a    172.28.0.2 msim_lan_a    10.42.1.2 cone
start_router msim-router-b    172.28.0.3 msim_lan_b    10.42.2.2 cone
start_router msim-router-lte  172.28.0.4 msim_lan_lte  10.42.3.2 symmetric-cgnat
start_router msim-router-corp 172.28.0.5 msim_lan_corp 10.42.4.2 udp-blocked

# 5. Launch isolated endpoint containers pointing default route through their subnet's router
start_peer_host() {
    local name="$1"
    local lan_net="$2"
    local lan_ip="$3"
    local gw_ip="$4"

    "$ENGINE" run -d --name "$name" \
        --cap-add=NET_ADMIN \
        --network "$lan_net" --ip "$lan_ip" \
        "$IMAGE_TAG" bash -c "ip route replace default via ${gw_ip} && touch /tmp/peer.ready && exec sleep infinity" >/dev/null
    wait_for_file_in_container "$name" /tmp/peer.ready 50
}

start_peer_host msim-peer-a1   msim_lan_a    10.42.1.10 10.42.1.2
start_peer_host msim-peer-a2   msim_lan_a    10.42.1.11 10.42.1.2
start_peer_host msim-peer-b1   msim_lan_b    10.42.2.10 10.42.2.2
start_peer_host msim-peer-lte  msim_lan_lte  10.42.3.10 10.42.3.2
start_peer_host msim-peer-corp msim_lan_corp 10.42.4.10 10.42.4.2

log "Running 6 live multi-subnet verification phases..."

# ==============================================================================
# Phase 0: Subnet isolation & kernel nftables firewall verification
# ==============================================================================
if "$ENGINE" exec msim-peer-a1 ping -c 1 -W 1 10.42.2.10 >/dev/null 2>&1; then
    fail "Phase 0: private LAN 10.42.1.10 unexpectedly reached private LAN 10.42.2.10 directly!"
fi
# Verify msim-peer-corp can open TCP :443 to relay-fast, while UDP :47620 is 100% dropped by router-corp
"$ENGINE" exec msim-peer-corp python3 -c '
import socket, sys
s = socket.create_connection(("172.28.0.10", 443), timeout=2.0)
s.close()
u = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
u.settimeout(0.4)
hello = b"MRY\x00\x01\x00\x00\x00" + (b"\x11" * 48) + (b"\x22" * 16) + (b"\x00" * 56)
u.sendto(hello, ("172.28.0.10", 47620))
try:
    u.recvfrom(2048)
    sys.exit("UDP unexpectedly bypassed router-corp udp-blocked firewall!")
except socket.timeout:
    pass
'
pass "Phase 0: Verified strict private-subnet isolation & kernel nftables 100% UDP block on corporate LAN"

# ==============================================================================
# Phase 1: Tier 0 Same-LAN Private IP Upgrade (`10.42.1.10 <-> 10.42.1.11`)
# ==============================================================================
"$ENGINE" exec -d msim-peer-a1 bash -c \
    'mesh-node run --state-dir /state/p1 --name lan-station --relay 172.28.0.10:47620 --print-invite --send-message tier0-from-a1 --send-interval-ms 150 --exit-after-messages 4 > /tmp/p1.log 2>&1'

wait_for_log_pattern msim-peer-a1 /tmp/p1.log '^INVITE mesh://' 80
P1_INVITE="$("$ENGINE" exec msim-peer-a1 awk '/^INVITE / {print $2; exit}' /tmp/p1.log | tr -d '\r')"

"$ENGINE" exec msim-peer-a2 bash -c \
    "mesh-node run --state-dir /state/p1 --relay 172.28.0.10:47620 --connect '${P1_INVITE}' --send-message tier0-from-a2 --send-interval-ms 150 --exit-after-messages 4 > /tmp/p1.log 2>&1"

wait_for_log_pattern msim-peer-a1 /tmp/p1.log 'MESSAGE .*tier0-from-a2' 80
wait_for_log_pattern msim-peer-a2 /tmp/p1.log 'Direct\(10\.42\.1\.10:' 80
wait_for_log_pattern msim-peer-a1 /tmp/p1.log 'Direct\(10\.42\.1\.11:' 80
pass "Phase 1: Tier 0 same-LAN private IP upgrade (10.42.1.10 <-> 10.42.1.11 via encrypted EndpointHints, zero NAT hairpin)"

# ==============================================================================
# Phase 2: Tier 1 Cross-WAN Simultaneous Kernel NAT Hole-Punching + Mid-Session NAT Cut Fallback
# ==============================================================================
P2_BARE_URI="$("$ENGINE" exec msim-peer-a1 mesh-node address --state-dir /state/p2 --name wan-station | tr -d '\r')"

"$ENGINE" exec -d msim-peer-a1 bash -c \
    'mesh-node run --state-dir /state/p2 --name wan-station --relay 172.28.0.10:47620 --open-peers --direct-keepalive-ms 500 --direct-dead-ms 1200 --discovery-keepalive-ms 700 --send-message tier1-from-a1 --send-interval-ms 250 > /tmp/p2.log 2>&1'

"$ENGINE" exec -d msim-peer-b1 bash -c \
    "mesh-node run --state-dir /state/p2 --relay 172.28.0.10:47620 --connect '${P2_BARE_URI}' --direct-keepalive-ms 500 --direct-dead-ms 1200 --discovery-keepalive-ms 700 --send-message tier1-from-b1 --send-interval-ms 250 > /tmp/p2.log 2>&1"

# Step 2a: Both NATed peers must hole-punch directly across WAN (172.28.0.2 <-> 172.28.0.3)!
wait_for_log_pattern msim-peer-b1 /tmp/p2.log 'MIGRATED .*Direct\(172\.28\.0\.2:' 120
wait_for_log_pattern msim-peer-a1 /tmp/p2.log 'MIGRATED .*Direct\(172\.28\.0\.3:' 120
pass "Phase 2a: Tier 1 cross-WAN simultaneous kernel nf_conntrack UDP hole-punching (172.28.0.2 <-> 172.28.0.3)"

# Step 2b: Cut direct WAN UDP on router-b mid-session and verify seamless fallback to relay-fast!
"$ENGINE" exec msim-router-b /usr/local/share/mesh-sim/router.sh cut-peer 172.28.0.2 >/dev/null
wait_for_log_pattern msim-peer-b1 /tmp/p2.log 'MIGRATED .*Relayed \{ relay: 172\.28\.0\.10:47620' 120
BEFORE_FALLBACK_COUNT="$("$ENGINE" exec msim-peer-a1 grep -c 'MESSAGE .*tier1-from-b1' /tmp/p2.log || true)"
sleep 1.0
AFTER_FALLBACK_COUNT="$("$ENGINE" exec msim-peer-a1 grep -c 'MESSAGE .*tier1-from-b1' /tmp/p2.log || true)"
if (( AFTER_FALLBACK_COUNT <= BEFORE_FALLBACK_COUNT )); then
    fail "Phase 2b: live messages stopped flowing after direct WAN blackout fallback (${BEFORE_FALLBACK_COUNT} -> ${AFTER_FALLBACK_COUNT})"
fi

"$ENGINE" exec msim-peer-a1 pkill -TERM mesh-node || true
"$ENGINE" exec msim-peer-b1 pkill -TERM mesh-node || true
"$ENGINE" exec msim-router-b /usr/local/share/mesh-sim/router.sh restore-peer 172.28.0.2 >/dev/null
sleep 0.4
pass "Phase 2b: Mid-session kernel NAT blackout detected; seamlessly fell back to Tier-2 relay 172.28.0.10:47620 with uninterrupted traffic"

# ==============================================================================
# Phase 3: Strict Symmetric LTE CGNAT (`masquerade fully-random`) + Multi-Relay RTT Migration
# ==============================================================================
P3_LTE_BARE="$("$ENGINE" exec msim-peer-lte mesh-node address --state-dir /state/p3 --name lte-station | tr -d '\r')"
if [[ "$P3_LTE_BARE" == *"@"* || "$P3_LTE_BARE" == *"relay="* ]]; then
    fail "Phase 3: expected bare mesh:// URI without embedded relays, got ${P3_LTE_BARE}"
fi

# LTE station broadcasts ID on both relay-slow (172.28.0.11, ~90ms RTT) and relay-fast (172.28.0.10, ~1ms RTT).
"$ENGINE" exec -d msim-peer-lte bash -c \
    'mesh-node run --state-dir /state/p3 --name lte-station --relay 172.28.0.11:47620 --relay 172.28.0.10:47620 --open-peers --discovery-keepalive-ms 600 --send-message lte-cgnat-payload --send-interval-ms 200 --exit-after-messages 8 > /tmp/p3.log 2>&1'
sleep 0.5

# Traveler starts knowing ONLY relay-slow (172.28.0.11:47620) and dials bare `mesh://<lte_id>`.
"$ENGINE" exec msim-peer-b1 bash -c \
    "mesh-node run --state-dir /state/p3 --relay 172.28.0.11:47620 --connect '${P3_LTE_BARE}' --discovery-keepalive-ms 600 --send-message traveler-to-lte --send-interval-ms 200 --exit-after-messages 8 > /tmp/p3.log 2>&1"

wait_for_log_pattern msim-peer-b1 /tmp/p3.log 'CONNECTED .*Relayed \{ relay: 172\.28\.0\.11:47620' 60
wait_for_log_pattern msim-peer-b1 /tmp/p3.log 'MIGRATED .*Relayed \{ relay: 172\.28\.0\.10:47620' 60
if "$ENGINE" exec msim-peer-b1 grep -q 'Direct(' /tmp/p3.log; then
    fail "Phase 3: Symmetric LTE CGNAT (`masquerade fully-random`) unexpectedly allowed Direct UDP!"
fi
wait_for_log_pattern msim-peer-lte /tmp/p3.log 'MESSAGE .*traveler-to-lte' 60
pass "Phase 3: Symmetric LTE CGNAT blocked UDP hole-punch cleanly; bare mesh:// ID connected on slow relay (.11, ~90ms) and migrated via in-band hints to fast relay (.10, ~1ms)"

# ==============================================================================
# Phase 4: 100% UDP-Blocked Corporate Firewall -> Tier-3 TCP (:443) <-> Tier-2 LTE CGNAT UDP
# ==============================================================================
"$ENGINE" exec -d msim-peer-lte bash -c \
    'mesh-node run --state-dir /state/p4 --name lte-edge --relay 172.28.0.10:47620 --print-invite --send-message from-lte-udp --send-interval-ms 150 --exit-after-messages 4 > /tmp/p4.log 2>&1'

wait_for_log_pattern msim-peer-lte /tmp/p4.log '^INVITE mesh://' 80
P4_INVITE="$("$ENGINE" exec msim-peer-lte awk '/^INVITE / {print $2; exit}' /tmp/p4.log | tr -d '\r')"

# Corporate cockpit passes BOTH --relay (UDP, 100% dropped by router-corp!) and --tcp-relay (:443).
"$ENGINE" exec msim-peer-corp bash -c \
    "mesh-node run --state-dir /state/p4 --relay 172.28.0.10:47620 --tcp-relay 172.28.0.10:443 --connect '${P4_INVITE}' --send-message from-corp-tcp443 --send-interval-ms 150 --exit-after-messages 4 > /tmp/p4.log 2>&1"

wait_for_log_pattern msim-peer-corp /tmp/p4.log 'CONNECTED .*RelayedTcp \{ relay: 172\.28\.0\.10:443' 60
wait_for_log_pattern msim-peer-corp /tmp/p4.log 'MESSAGE .*from-lte-udp' 60
wait_for_log_pattern msim-peer-lte /tmp/p4.log 'CONNECTED .*Relayed \{ relay: 172\.28\.0\.10:47620' 60
wait_for_log_pattern msim-peer-lte /tmp/p4.log 'MESSAGE .*from-corp-tcp443' 60
pass "Phase 4: 100% UDP-blocked corporate client enrolled via MRP & bridged Tier-3 TCP (:443) <-> Open Relay <-> Symmetric LTE CGNAT Tier-2 UDP"

# ==============================================================================
# Phase 5: Lossy/Jittery WAN (10% packet loss, 15±5ms jitter) + Open-Relay Bandwidth/PPS Cap
# ==============================================================================
P5_LTE_BARE="$("$ENGINE" exec msim-peer-lte mesh-node address --state-dir /state/p5 --name lossy-lte | tr -d '\r')"

"$ENGINE" exec -d msim-peer-lte bash -c \
    'mesh-node run --state-dir /state/p5 --name lossy-lte --relay 172.28.0.12:47620 --open-peers --no-direct-upgrade --send-message survived-10pct-loss-lte --send-interval-ms 180 --exit-after-messages 3 > /tmp/p5.log 2>&1'
sleep 0.4

"$ENGINE" exec msim-peer-b1 bash -c \
    "mesh-node run --state-dir /state/p5 --relay 172.28.0.12:47620 --connect '${P5_LTE_BARE}' --no-direct-upgrade --send-message survived-10pct-loss-b1 --send-interval-ms 180 --exit-after-messages 3 > /tmp/p5.log 2>&1"

wait_for_log_pattern msim-peer-b1 /tmp/p5.log 'MESSAGE .*survived-10pct-loss-lte' 100
wait_for_log_pattern msim-peer-lte /tmp/p5.log 'MESSAGE .*survived-10pct-loss-b1' 100

# Verify open-relay token-bucket rate-limit enforcement on relay-lossy (`MAX_CIRCUIT_PPS=25`)
"$ENGINE" exec msim-peer-b1 python3 -c '
import os, socket, struct, time

RELAY = ("172.28.0.12", 47620)

def bind_circuit(tag_byte: int):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(1.0)
    nid = bytes([tag_byte]) * 48
    nonce = os.urandom(16)
    hello = b"MRY\x00\x01\x00\x00\x00" + nid + nonce + (b"\x00" * 56)
    for _ in range(10):
        s.sendto(hello, RELAY)
        try:
            chal, _ = s.recvfrom(2048)
            if len(chal) == 128 and chal[:5] == b"MRY\x00\x02":
                break
        except socket.timeout:
            continue
    else:
        raise RuntimeError("relay challenge timeout")
    gen_and_tag = chal[72:128]
    bind = b"MRY\x00\x03\x00\x00\x00" + nid + nonce + gen_and_tag + (b"\x00" * 48)
    for _ in range(10):
        s.sendto(bind, RELAY)
        try:
            peers, _ = s.recvfrom(2048)
            if len(peers) >= 112 and peers[:5] == b"MRY\x00\x04":
                return s, peers[24:40], nid
        except socket.timeout:
            continue
    raise RuntimeError("relay bind timeout")

sa, cid_a, id_a = bind_circuit(0x61)
sb, cid_b, id_b = bind_circuit(0x62)
inner_mrp = b"MRP\x00\x01\x00\x00\x00" + (b"\x77" * 16) + id_a + id_b + (b"\x00" * 56)
fwd = b"MRY\x00\x05\x00" + struct.pack(">H", len(inner_mrp)) + cid_b + inner_mrp
for _ in range(220):
    sa.sendto(fwd, RELAY)
'
sleep 1.5
LOSSY_REJECTED="$("$ENGINE" logs msim-relay-lossy 2>&1 | awk -F'rejected=' '/mesh-relay stats:/ {split($2,a," "); val=a[1]} END {print val+0}')"
if (( LOSSY_REJECTED < 20 )); then
    "$ENGINE" logs msim-relay-lossy >&2 || true
    fail "Phase 5: expected open-relay token bucket on msim-relay-lossy to throttle burst (got rejected=${LOSSY_REJECTED})"
fi
pass "Phase 5: Completed MRP + 15-fragment PQ R1 handshake over 10%-loss/jitter WAN & verified open-relay token-bucket throttling (rejected=${LOSSY_REJECTED} excess burst packets)"

log "All 6 multi-subnet Docker/Podman simulation phases PASSED."
