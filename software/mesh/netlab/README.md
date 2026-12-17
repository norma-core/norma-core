# mesh-netlab

NAT traversal and network fault test suite for the real `mesh-node` and `mesh-relay` release binaries, built on [`patchbay`](https://crates.io/crates/patchbay) (Linux network namespaces, kernel `nftables` NAT/firewalls, and `tc netem`).

## Running

All tests are opt-in and return immediately unless `MESH_NETLAB=1` is set, so `cargo test --workspace` works everywhere with no extra tools or permissions.

From macOS (runs inside a privileged Linux Docker container using OrbStack / Docker Desktop) or directly on Linux:

```bash
# Run the full suite sequentially and report every failure
software/mesh/netlab/run.sh --no-fail-fast -- --test-threads=1

# Run a single test binary or test case
software/mesh/netlab/run.sh --test smoke
software/mesh/netlab/run.sh --test connectivity
software/mesh/netlab/run.sh --test connectivity easy_easy_direct
software/mesh/netlab/run.sh --test faults
software/mesh/netlab/run.sh --test lifecycle
software/mesh/netlab/run.sh --test simulator

# Record the 9x9 NAT pair grid (81 ordered pairs, about 20 minutes) without failing on mismatches
MESH_NETLAB_GRID=record software/mesh/netlab/run.sh --test grid -- --nocapture

# Asserting grid run (writes <CARGO_TARGET_DIR>/mesh-netlab/grid.md or target/mesh-netlab/grid.md)
software/mesh/netlab/run.sh --test grid
```

Override the binaries under test with `MESH_NODE_BIN` and `MESH_RELAY_BIN` if needed (by default they are located next to the release target directory; build them with `cargo build --release -p mesh-node -p mesh-relay`).

## Linux Host Requirements

- Build prerequisites: `nasm`, `libclang-dev`, `linux-libc-dev`
- Runtime tools: `nftables` (`nft`), `iproute2` (`tc`), and `uidmap` (`newuidmap` / `newgidmap` for `as_root()` nftables tests)
- Unprivileged user namespaces enabled:
  - `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` (Ubuntu 24.04+)
  - `sudo sysctl -w kernel.unprivileged_userns_clone=1` (kernels that disable unprivileged userns by default)

On macOS, `run.sh` builds `software/mesh/netlab/Dockerfile` and runs the suite inside `docker run --rm --privileged` (verified on OrbStack / Docker Desktop).

## Path Vocabulary

| `Path` | `mesh-node` transport line |
|---|---|
| `Local` | `Direct(ip)` where `ip` is the peer's own LAN address |
| `Direct` | any other `Direct(ip)` |
| `Relay` | `Relayed { .. }` |
| `RelayTcp` | `RelayedTcp { .. }` |

## What Counts As A Failure

Paths are ordered `Local` < `Direct` < `Relay` < `RelayTcp`. On a pair whose network has not been disturbed, all of these fail a test:

| Rule | Check |
|---|---|
| A move to a worse path | `Node::assert_no_downgrades` |
| The expected path not held for `SETTLE_WINDOW` (10 s) | `Node::wait_stable` |
| A migration that stays in the same tier | `Node::assert_no_churn` |
| A second `CONNECTED` or any `CLOSED` line | `Node::assert_single_session` |
| A `WARN`, `ERROR` or panic line on stderr | `Node::assert_clean_logs` |

`Pair::hold` applies all five to both nodes and reports every violation at once. Tests that inject a fault call it first, so a fallback is only counted when the fault caused it.

After a fault, traffic is measured in both directions from the arrival times of the 250 ms test messages (`Node::flow`). `Pair::observe` fails when the longest silence or the delivered share is outside the bound:

| Bound | Value | Derived from |
|---|---|---|
| `RECOVERY_FAST` | 5 s | `--direct-keepalive-ms 500` + `--direct-dead-ms 1200`, with margin |
| `RECOVERY_DEFAULT` | 23 s | default 15 s keepalive + 4.5 s dead timeout, with margin |
| `DIRECT_RETURN` | 45 s | default 30 s direct-upgrade retry + probe time |

Both nodes and both directions are always checked, and the session must survive every fault without a `CLOSED` line or a reconnect.

## NAT Kinds

| `Kind` | Models | `patchbay` router configuration |
|---|---|---|
| `Public` | no NAT, public address | `RouterPreset::PublicV4` |
| `Open` | full-cone NAT | `Nat::Open` |
| `Easy` | port-restricted home NAT | `Nat::Moderate` |
| `EasyAf` | address-restricted NAT | `NatConfig` with `EndpointIndependent` mapping + `AddressDependent` filtering |
| `Hard` | symmetric NAT | `Nat::Strict` |
| `Cgnat` | carrier-grade NAT | `RouterPreset::IspCgnat` |
| `CgnatHard` | symmetric carrier NAT (LTE) | `RouterPreset::IspCgnatSymmetric` |
| `DoubleNat` | home NAT behind a carrier NAT | `Nat::Moderate` router with an `IspCgnat` upstream router |
| `UdpBlocked` | corporate network | `Nat::Moderate` + `Firewall::Corporate` (TCP 80/443, UDP 53 only) |

Every router uses `IpSupport::V4Only`.

## Tests

Where a test replaces a phase of the older Docker simulation in `software/mesh/sim`, the phase is named.

### Connectivity (`tests/connectivity.rs`)

| Test | Covers |
|---|---|
| `easy_easy_direct` | two home NATs reach a direct path |
| `same_lan_local` | two peers on one LAN use their LAN addresses |
| `same_lan_cgnat_range_local` | the same on a LAN numbered from `100.64.0.0/10` |
| `hard_hard_relay` | two symmetric NATs stay on the relay |
| `easy_cgnat_hard_relay` | home NAT and symmetric carrier NAT stay on the relay (sim phase 3) |
| `public_relay_peer_direct` | a public peer and a home NAT go direct |
| `cgnat_double_nat_direct_either_dialer` | carrier NAT and double NAT go direct whichever side dials |
| `udp_blocked_uses_tcp_relay` | a UDP-blocked peer uses the TCP relay (sim phase 4) |
| `udp_blocked_easy_af_partner`, `udp_blocked_double_nat_partner`, `udp_blocked_dialer`, `udp_blocked_pair_tcp_relay` | the same with partners that can otherwise go direct, as dialer, and with both sides blocked |
| `no_direct_upgrade_stays_relayed` | `--no-direct-upgrade` keeps a pair on the relay |
| `no_direct_upgrade_same_lan_stays_relayed` | the same for two peers on one LAN |
| `host_firewall_pair_direct` | both hosts drop unsolicited inbound traffic |
| `host_firewall_listener_direct`, `host_firewall_dialer_direct`, `host_firewall_public_listener_direct` | only one host does |
| `host_firewall_hard_nat_relay` | host firewalls plus a symmetric NAT stay on the relay |
| `shared_cgnat_pair_relay` | two homes behind one carrier NAT that does not hairpin |
| `invite_across_nat_direct`, `invite_over_tcp_relay` | invite enrolment across NAT and over the TCP relay (sim phases 1 and 4) |
| `large_messages_small_mtu_direct`, `_relay`, `_tcp_relay` | 8000-byte messages over a 1280 MTU path |
| `steady_traffic_has_no_gaps` | 40 s of undisturbed traffic, both directions |
| `three_nodes_through_one_listener` | one listener, one direct and one relayed dialer |

### Faults & Impairments (`tests/faults.rs`)

| Test | Covers |
|---|---|
| `direct_cut_falls_back_to_relay` | direct path cut, fast keepalive (sim phase 2b) |
| `direct_cut_default_timers` | the same cut at default timers |
| `cut_then_restore_returns_to_direct` | cut, then lift the cut |
| `relay_loss_keeps_direct_path` | relay dies under a direct pair |
| `relay_rtt_migration` | both ends move to the faster relay (sim phase 3) |
| `relay_failover` | active relay dies under a relayed pair |
| `lossy_relay_carries_traffic` | 10% loss both ways on the relay link, delivery measured (sim phase 5) |
| `link_flap_recovers` | 3 s link loss |
| `roam_to_other_network`, `roam_fast_keepalive` | interface replugged to another site |
| `roam_between_two_interfaces` | second interface with 50 ms latency, first one dropped, direct within 30 s |
| `idle_direct_survives_nat_timeout`, `idle_relay_survives_nat_timeout` | one message per 35 s through NATs with a 30 s UDP timeout |

### Lifecycle (`tests/lifecycle.rs`)

| Test | Covers |
|---|---|
| `restart_dialer_reconnects`, `restart_listener_reconnects`, `restart_both_reconnects` | a killed node restarts with its state and the pair reconnects |
| `restart_relayed_dialer_reconnects` | the same on a relay-only pair |
| `restart_dialer_with_relay_down_uses_known_address` | restart while the relay is down, peer has a public address |
| `graceful_shutdown_notifies_peer` | `SIGTERM` exits cleanly and the peer reports `CLOSED` within 2 s |

### Simulator Sanity (`tests/simulator.rs`)

These run no mesh code. They prove the simulated network behaves as named, so a mesh result can be trusted (sim phase 0).

| Test | Proves |
|---|---|
| `udp_blocked_site_blocks_udp_and_allows_tcp_443` | `UdpBlocked` drops UDP and passes TCP 443 |
| `nat_mapping_matches_kind` | easy kinds keep one mapping per socket, hard kinds change it per destination, `Public` does not translate |
| `easy_nat_drops_unsolicited_inbound` | port-restricted filtering is enforced |
| `private_lans_are_isolated` | one site cannot reach another site's private addresses |
| `shared_carrier_nat_cannot_be_punched` | two homes behind one carrier NAT share its address and cannot hole-punch, so relay is the correct path |

### NAT Pair Grid (`tests/grid.rs`)

`nat_grid` runs all 81 ordered pairs of `Kind::ALL`: rows listen, columns dial.

Every cell is pinned. A hard NAT facing `Public`, `Open` or `EasyAf` is expected to go direct, because the hard side can reach the other side's stable address. Each cell also records downgrades, same-tier churn and reconnects, and any of them is a mismatch in asserting mode.

## Not Covered

- Port mapping (NAT-PMP, PCP, UPnP): `mesh` has no implementation.
- IPv6: `mesh-node` listens on `0.0.0.0:0`.
- Direct paths through a hairpinning carrier NAT: `patchbay` 0.8.0 does not deliver a hole punch between two homes behind one carrier NAT even with `hairpin(true)`, checked with plain UDP sockets and no mesh code.
- Stream traffic through `mesh-node proxy`: needs a station on the far side to accept streams, and no mesh binary provides one.
- The raw `MRY` relay rate-cap probe of sim phase 5: `software/mesh/sim/` stays in place for now.
