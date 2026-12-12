#!/usr/bin/env bash
set -euo pipefail

# Multi-homed kernel nftables NAT & firewall gateway for mesh container simulation.
# Modes:
#   cone            - Port-preserving stateful NAT allowing simultaneous WAN UDP hole-punching
#   symmetric-cgnat - Carrier-Grade LTE Symmetric NAT (`masquerade fully-random` + strict inbound drop)
#   udp-blocked     - Corporate firewall dropping 100% of UDP while masquerading TCP (:443 Tier-3)
#
# Runtime fault-injection subcommands (run via `docker/podman exec <router> router.sh ...`):
#   router.sh cut-peer <wan_ip>     - Blackhole direct WAN UDP to/from <wan_ip> mid-session
#   router.sh restore-peer <wan_ip> - Remove the mid-session WAN UDP blackhole

find_if_by_prefix() {
    local regex="$1"
    ip -o -4 addr show | awk -v re="$regex" '$4 ~ re {print $2; exit}'
}

if [[ "${1:-}" == "cut-peer" ]]; then
    PEER_IP="${2:?missing peer WAN IP}"
    nft add element inet mesh_gw blackholed_wan "{ ${PEER_IP} }"
    echo "[router] cut direct WAN UDP <-> ${PEER_IP}"
    exit 0
fi

if [[ "${1:-}" == "restore-peer" ]]; then
    PEER_IP="${2:?missing peer WAN IP}"
    nft delete element inet mesh_gw blackholed_wan "{ ${PEER_IP} }" 2>/dev/null || true
    echo "[router] restored direct WAN UDP <-> ${PEER_IP}"
    exit 0
fi

MODE="${MODE:-cone}"

# Wait up to 5s for both WAN (172.28.0.0/24) and LAN (10.42.x.0/24) interfaces to attach.
WAN_IF=""
LAN_IF=""
for _ in $(seq 1 50); do
    WAN_IF="$(find_if_by_prefix '^172\.28\.0\.')"
    LAN_IF="$(find_if_by_prefix '^10\.42\.')"
    if [[ -n "$WAN_IF" && -n "$LAN_IF" ]]; then
        break
    fi
    sleep 0.1
done

if [[ -z "$WAN_IF" || -z "$LAN_IF" ]]; then
    echo "[router] ERROR: expected WAN (172.28.0.x) and LAN (10.42.x.y) interfaces; got:" >&2
    ip -o -4 addr show >&2
    exit 1
fi

WAN_IP="$(ip -o -4 addr show dev "$WAN_IF" | awk '{split($4,a,"/"); print a[1]; exit}')"
LAN_IP="$(ip -o -4 addr show dev "$LAN_IF" | awk '{split($4,a,"/"); print a[1]; exit}')"

if [[ "$(cat /proc/sys/net/ipv4/ip_forward)" != "1" ]]; then
    sysctl -w net.ipv4.ip_forward=1 >/dev/null
fi
sysctl -w net.ipv4.conf.all.rp_filter=0 >/dev/null 2>&1 || true
sysctl -w "net.ipv4.conf.${WAN_IF}.rp_filter=0" >/dev/null 2>&1 || true
sysctl -w "net.ipv4.conf.${LAN_IF}.rp_filter=0" >/dev/null 2>&1 || true

nft flush ruleset

case "$MODE" in
    cone)
        nft -f - <<EOF
table inet mesh_gw {
    set blackholed_wan {
        type ipv4_addr
    }
    chain postrouting {
        type nat hook postrouting priority srcnat; policy accept;
        oifname "$WAN_IF" masquerade
    }
    chain input {
        type filter hook input priority filter; policy accept;
        # Drop unsolicited WAN UDP to the router IP before nf_conntrack_confirm so early
        # hole-punch probes never confirm an un-NATted local tuple that poisons MASQUERADE ports.
        iifname "$WAN_IF" ct state != { established, related } meta l4proto udp drop
    }
    chain forward {
        type filter hook forward priority filter; policy drop;
        ip saddr @blackholed_wan meta l4proto udp drop
        ip daddr @blackholed_wan meta l4proto udp drop
        iifname "$LAN_IF" oifname "$WAN_IF" accept
        iifname "$WAN_IF" oifname "$LAN_IF" ct state established,related accept
        iifname "$LAN_IF" oifname "$LAN_IF" accept
    }
    chain output {
        type filter hook output priority filter; policy accept;
        # Suppress spurious ICMP port-unreachable during simultaneous hole-punch startup
        oifname "$WAN_IF" ip protocol icmp icmp type destination-unreachable drop
    }
}
EOF
        ;;

    symmetric-cgnat)
        nft -f - <<EOF
table inet mesh_gw {
    chain postrouting {
        type nat hook postrouting priority srcnat; policy accept;
        # Per-(dst_ip, dst_port) randomized external source port (RFC 4787 Symmetric CGNAT)
        oifname "$WAN_IF" masquerade fully-random
    }
    chain input {
        type filter hook input priority filter; policy accept;
        iifname "$WAN_IF" ct state != { established, related } meta l4proto udp drop
    }
    chain forward {
        type filter hook forward priority filter; policy drop;
        iifname "$LAN_IF" oifname "$WAN_IF" accept
        iifname "$WAN_IF" oifname "$LAN_IF" ct state established,related accept
    }
    chain output {
        type filter hook output priority filter; policy accept;
        oifname "$WAN_IF" ip protocol icmp icmp type destination-unreachable drop
    }
}
EOF
        ;;

    udp-blocked)
        nft -f - <<EOF
table inet mesh_gw {
    chain postrouting {
        type nat hook postrouting priority srcnat; policy accept;
        oifname "$WAN_IF" meta l4proto tcp masquerade
    }
    chain input {
        type filter hook input priority filter; policy accept;
        iifname "$WAN_IF" meta l4proto udp drop
    }
    chain forward {
        type filter hook forward priority filter; policy drop;
        # Drop 100% of UDP in both directions (corporate TCP-only network)
        meta l4proto udp drop
        iifname "$LAN_IF" oifname "$WAN_IF" meta l4proto { tcp, icmp } accept
        iifname "$WAN_IF" oifname "$LAN_IF" ct state established,related accept
    }
}
EOF
        ;;

    *)
        echo "[router] unknown MODE=$MODE" >&2
        exit 1
        ;;
esac

echo "[router] READY mode=${MODE} wan=${WAN_IF}(${WAN_IP}) lan=${LAN_IF}(${LAN_IP})"
touch /tmp/router.ready

trap 'exit 0' TERM INT
while true; do
    sleep 3600 &
    wait $! || true
done
