# Multi-Subnet 4-Tier Container Network Simulation (`software/mesh/sim`)

End-to-end Docker / Podman topology simulator verifying NormaCore `mesh` + `mesh-relay` across **5 isolated Linux container subnets**, **real kernel `nftables` / `nf_conntrack` NAT gateways** (Cone NAT, Carrier-Grade Symmetric LTE NAT, and 100% UDP-blocked corporate firewalls), **WAN latency / jitter / packet loss** (`tc netem` with automatic user-space L4 fallback for unprivileged rootless user namespaces), and **open-relay token-bucket bandwidth/PPS throttling**.

Unlike loopback unit tests, every subnet is created with `--internal` and zero host routes: endpoints can only communicate across subnets by traversing their subnet's multi-homed `router-*` container and the simulated `172.28.0.0/24` WAN.

## Simulated Network Topology

```mermaid
flowchart LR
  subgraph LAN_A["msim_lan_a (10.42.1.0/24)"]
    A1["peer-a1 (10.42.1.10)"]
    A2["peer-a2 (10.42.1.11)"]
  end

  subgraph LAN_B["msim_lan_b (10.42.2.0/24)"]
    B1["peer-b1 (10.42.2.10)"]
  end

  subgraph LAN_LTE["msim_lan_lte (10.42.3.0/24)"]
    LTE["peer-lte (10.42.3.10)"]
  end

  subgraph LAN_CORP["msim_lan_corp (10.42.4.0/24)"]
    CORP["peer-corp (10.42.4.10)"]
  end

  RA["router-a (Cone NAT 172.28.0.2)"]
  RB["router-b (Cone NAT 172.28.0.3)"]
  RLTE["router-lte (Symmetric CGNAT 172.28.0.4)"]
  RCORP["router-corp (100% UDP DROP 172.28.0.5)"]

  subgraph WAN["msim_wan (172.28.0.0/24)"]
    RF["relay-fast (172.28.0.10 UDP:47620 + TCP:443)"]
    RS["relay-slow (172.28.0.11 +45ms / ~90ms RTT)"]
    RL["relay-lossy (172.28.0.12 10% loss, 15+-5ms jitter, 25 pps cap)"]
  end

  A1 & A2 --- RA --- WAN
  B1 --- RB --- WAN
  LTE --- RLTE --- WAN
  CORP --- RCORP --- WAN
```

## Quick Start (Automated 6-Phase Verification Suite)

Works out-of-the-box with **rootless Podman** or **Docker** (no `docker-compose` plugin required):

```bash
./software/mesh/sim/run_sim.sh
```

Useful flags:
- `--skip-build`: reuse already-built `target/release/{mesh-node,mesh-relay}` binaries.
- `--keep` (or `KEEP_SIM=1`): keep all 12 containers and 5 networks running after the suite finishes so you can `podman exec` / `docker exec` into any router, relay, or peer.

## Verified Phases

| Phase | Topology & Fault Condition | Asserted Behavior |
|---|---|---|
| **0. Isolation & Firewall Sanity** | `10.42.1.10 -> 10.42.2.10` direct ping; `10.42.4.10 -> 172.28.0.10:47620` raw UDP probe | Private subnets cannot route directly; corporate `nftables` gateway drops 100% of UDP while permitting TCP `:443`. |
| **1. Tier 0 Same-LAN Direct** | `10.42.1.10` & `10.42.1.11` behind `router-a`, zero `.pub` files (`mesh://...?invite=...`) | Dynamic `"MRP\0"` `1,952` B `ML-DSA-65` key exchange via `relay-fast`, encrypted in-band `EndpointHints` exchange, and upgrade straight to private LAN `Direct(10.42.1.1x:...)` without NAT hairpinning. |
| **2a. Tier 1 Cross-WAN NAT Hole-Punch** | `10.42.1.10` (`router-a`) <-> `10.42.2.10` (`router-b`), bare `mesh://<id>` | Simultaneous outbound `PATH_CHALLENGE` probes punch through both Linux kernel `nf_conntrack` NAT tables and upgrade to `Direct(172.28.0.2:...)` / `Direct(172.28.0.3:...)`. |
| **2b. Mid-Session NAT Cut Fallback** | Live `router.sh cut-peer 172.28.0.2` injected into `router-b` `nftables` mid-stream | Unanswered direct keepalive pings trigger automatic `PATH_CHALLENGE` fallback back to `Relayed { relay: 172.28.0.10:47620 }` with uninterrupted message delivery. |
| **3. Symmetric LTE CGNAT + RTT Migration** | `router-lte` (`masquerade fully-random`); caller knows only `relay-slow` (`~90 ms` RTT) and dials bare `mesh://<id>` | Kernel per-destination random source ports block direct hole-punching cleanly; caller connects on `relay-slow` (`.11`), learns out-of-list `relay-fast` (`.10`, `~1 ms` RTT) via `EndpointHints`, and migrates to `relay-fast`. |
| **4. 100% UDP-Blocked Corp Firewall** | `router-corp` (`meta l4proto udp drop`) <-> `relay-fast` (`:443` TCP / `:47620` UDP) <-> `router-lte` (`Symmetric CGNAT`) | Corporate node automatically falls back to Tier-3 `RelayedTcp(172.28.0.10:443)`, completes `"MRP\0"` + 4-flight PQ R1 handshake, and exchanges bidirectional messages with the Tier-2 UDP LTE station. |
| **5. Lossy WAN + Open-Relay Rate Caps** | `relay-lossy` (`10%` random packet loss, `15±5 ms` jitter, `--max-circuit-pps 25 --max-circuit-mbps 1`) | `"MRP\0"` + 15-fragment PQ R1 handshake recovers via flight retransmission under 10% packet loss, and C11 `mesh_rate_bucket` throttles high-rate `FORWARD` packet bursts (`rejected >= 20`). |

## Interactive Compose Lab (`compose.yaml`)

If you use `docker compose` or `podman compose` and want an interactive lab:

```bash
cargo build --locked --release -p mesh-node -p mesh-relay
mkdir -p software/mesh/sim/.bin
cp target/release/mesh-node target/release/mesh-relay software/mesh/sim/.bin/

docker compose -f software/mesh/sim/compose.yaml up --build -d
docker logs mesh-sim-station-lte-1
```
