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
software/mesh/netlab/run.sh --test access
software/mesh/netlab/run.sh --test topology

# Record the 9x9 NAT pair grid (81 ordered pairs, about 20 minutes) without failing on mismatches
MESH_NETLAB_GRID=record software/mesh/netlab/run.sh --test grid -- --nocapture

# Asserting grid run (writes <CARGO_TARGET_DIR>/mesh-netlab/grid.md or target/mesh-netlab/grid.md)
software/mesh/netlab/run.sh --test grid
```

Override the binaries under test with `MESH_NODE_BIN` and `MESH_RELAY_BIN` if needed (by default they are located next to the release target directory; build them with `cargo build --release -p mesh-node -p mesh-relay`).

## Linux Host Requirements

- Build prerequisites: `nasm`, `libclang-dev`, `linux-libc-dev`
- Runtime tools: `nftables` (`nft`), `iproute2` (`tc`), `uidmap` (`newuidmap` / `newgidmap` for `as_root()` nftables tests), and `conntrack` (NAT rebinding tests)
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
| Any use of the TCP relay by a node whose network does not block UDP | `Node::assert_no_tcp_relay` |
| Less than 90% of the test messages delivered, or a silence over 1 s, while the path is held | `Pair::check_flows` |

`Pair::hold` applies all of these to both nodes and reports every violation at once. Tests that inject a fault run the same checks first (`Pair::settle_on`), record any violation, and then carry on, so one run reports both the pre-fault state and what the fault did.

These hold in every phase of every test, including after a fault (`Pair::finish`, `Pair::observe`, `Pair::hold_from`):

- no node or relay exits unexpectedly, and no node prints a line the parser does not recognise (`Node::check_health`, `Relay::check_health`). This is polled while a test waits, so a crash ends the wait at once;
- no `ERROR` or panic line from a node or the relay (`Node::assert_no_errors`). Warnings are allowed after a fault.

After a fault, traffic is measured in both directions from the arrival times of the 250 ms test messages (`Node::flow`). `Pair::observe` fails when the longest silence or the delivered share is outside the bound:

| Bound | Value | Derived from |
|---|---|---|
| `RECOVERY_FAST` | 5 s | `--direct-keepalive-ms 500` + `--direct-dead-ms 1200`, with margin |
| `RECOVERY_DEFAULT` | 23 s | default 15 s keepalive + 4.5 s dead timeout, with margin |
| `DIRECT_RETURN` | 45 s | default 30 s direct-upgrade retry + probe time |

Both nodes and both directions are always checked, and the session must survive every fault without a `CLOSED` line or a reconnect. When a test expects a path to come back, it then holds that path for `SETTLE_WINDOW` with traffic flowing and no further path change.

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
| `large_messages_pmtu_blackhole_1280` | the same through a 1280 MTU hop that never reports its MTU |
| `large_messages_reported_mtu_1100` | a 1100 MTU hop that does report its MTU |
| `large_messages_pmtu_blackhole_1100` | a 1100 MTU hop that never reports its MTU. Mesh sends datagrams of up to 1200 bytes and does not probe the path, so this one states the wanted behaviour, not the current one |
| `steady_traffic_has_no_gaps` | 40 s of undisturbed traffic, both directions |
| `simultaneous_dial_makes_one_session` | both nodes dial each other at once and end with one session |
| `three_nodes_through_one_listener` | one listener, one direct and one relayed dialer; the listener's path to each named peer is checked for the expected tier, downgrades and churn |
| `losing_one_peer_does_not_disturb_the_other` | one dialer is killed; the other dialer and the listener's path to it keep their path, session and traffic |

### Access (`tests/access.rs`)

| Test | Covers |
|---|---|
| `single_use_invite_cannot_be_replayed` | a third node reusing a spent invite never connects and does not disturb the enrolled pair |
| `dialer_without_invite_is_rejected` | a third node dialling the listener's plain address never connects |
| `third_node_connects_to_open_listener` | positive control: the same third node, built the same way, does connect when the listener accepts anyone |

In the two rejection tests the third node must still be running at the end, so a node that failed to start cannot pass as "rejected".

### Faults & Impairments (`tests/faults.rs`)

| Test | Covers |
|---|---|
| `direct_cut_falls_back_to_relay` | direct path cut, fast keepalive (sim phase 2b) |
| `direct_cut_default_timers` | the same cut at default timers |
| `cut_then_restore_returns_to_direct` | cut, then lift the cut |
| `relay_loss_keeps_direct_path` | relay dies under a direct pair |
| `relay_rtt_migration`, `tcp_relay_rtt_migration` | both ends move to the faster relay exactly once and stay (sim phase 3) |
| `relay_failover`, `tcp_relay_failover` | active relay dies under a relayed pair |
| `relay_unreachable_for_one_side_moves_both` | only one side loses its route to the active relay; both must move to the other relay |
| `address_renewal_behind_nat_keeps_session`, `address_renewal_on_same_lan_keeps_session` | a node gets a new address on the same network |
| `rate_capped_link_carries_traffic_below_the_cap` | 256 kbit/s of traffic over links capped at 1 Mbit/s |
| `saturated_link_keeps_the_session` | 400 kbit/s of single-datagram messages offered over links capped at 128 kbit/s; only session survival and some delivery are required, the rest is printed |
| `udp_block_then_unblock_mid_session` | all UDP blocked for one side mid-session (falls back to the TCP relay), then allowed again (returns to direct) |
| `one_way_udp_blackhole_falls_back` | one side stops hearing the other on the direct path while the reverse direction still works |
| `nat_rebinding_keeps_session` | a symmetric NAT forgets its mappings while the interface stays up; the peer has a public address |
| `nat_rebinding_behind_two_nats_keeps_session` | the same with the peer behind its own NAT |
| `nat_rebinding_keeps_relayed_session` | the same on a relay-only pair |
| `direct_upgrade_over_slow_reordering_links` | direct path over 60 ms links with jitter, 5% reordering and 2% duplication |
| `lossy_direct_path_stays_direct` | 3% loss each way must not cause fallback to the relay |
| `lossy_relay_carries_traffic` | 10% loss both ways on the relay link, delivery measured (sim phase 5) |
| `link_flap_recovers` | 3 s link loss |
| `roam_to_other_network`, `roam_fast_keepalive` | interface replugged to another site |
| `roam_between_two_interfaces` | second interface with 50 ms latency, first one dropped, direct within 30 s |
| `idle_direct_survives_nat_timeout`, `idle_relay_survives_nat_timeout` | one message per 35 s through NATs with a 30 s UDP timeout |
| `idle_tcp_relay_survives_nat_timeout` | the same over the TCP relay through NATs with a 30 s TCP idle timeout |

### Topology (`tests/topology.rs`)

| Test | Covers |
|---|---|
| `cross_region_pair_direct` | direct path between regions 190 ms apart |
| `cross_region_pair_relayed` | relay-only pair with the relay in a third region |
| `nearest_relay_is_chosen` | two relays, one in the pair's region; both ends settle on it after at most one move |
| `region_reroute_keeps_session` | the route between two regions becomes 350 ms longer and then recovers |
| `full_mesh_of_eight_nodes` | 8 nodes, 28 sessions, two relays; every node's path to every other node is checked for direct, downgrades, churn and traffic |
| `dual_stack_homes_direct` | dual-stack homes (IPv4 NAT, IPv6 firewall), relay reached over IPv4; either address family may carry the direct path |
| `dual_stack_homes_with_ipv6_relay_direct` | the same with the relay reached only over IPv6; the direct path must be IPv6 |
| `ipv6_only_node_and_dual_stack_home_direct`, `ipv6_only_pair_direct` | IPv6-only nodes behind a firewall; the direct path must be IPv6 |

IPv6 tests start nodes with `--listen [::]:0` and the relay on `[::]`.

### Lifecycle (`tests/lifecycle.rs`)

| Test | Covers |
|---|---|
| `restart_dialer_reconnects`, `restart_listener_reconnects`, `restart_both_reconnects` | a killed node restarts with its state and the pair reconnects |
| `restart_relayed_dialer_reconnects` | the same on a relay-only pair |
| `restart_tcp_relayed_dialer_reconnects` | the same on a pair that can only use the TCP relay |
| `restart_dialer_with_relay_down_uses_known_address` | restart while the relay is down, peer has a public address |
| `graceful_restart_reconnects` | `SIGTERM`, then restart |
| `restart_after_invite_enrolment_reconnects` | a node enrolled by invite restarts with the spent invite and reconnects from stored keys |
| `restart_without_invite_reconnects_from_stored_keys` | the same, restarted with the invite removed from its dial address |
| `graceful_shutdown_notifies_peer` | `SIGTERM` exits cleanly and the peer reports one `CLOSED` with reason 0 within 2 s |

A restarted node must reach the expected path with no downgrade, no same-tier churn and no use of the TCP relay (unless its network blocks UDP). The node that kept running may fall back once while its peer is away; a second downgrade, churn or TCP relay use after the restart is a failure.

### Simulator Sanity (`tests/simulator.rs`)

These run no mesh code. They prove the simulated network behaves as named, so a mesh result can be trusted (sim phase 0).

| Test | Proves |
|---|---|
| `udp_blocked_site_blocks_udp_and_allows_tcp_443` | `UdpBlocked` drops UDP, including to the relay port, and passes TCP 443 |
| `nat_filtering_matches_kind` | after one outbound packet, `Open` accepts any host, `EasyAf` any port of the contacted host, `Easy` and `Hard` neither |
| `configured_udp_timeout_expires_mappings` | `SiteOpts::udp_timeouts` really expires a mapping, which the idle tests rely on |
| `nat_flush_changes_hard_mapping` | flushing NAT state changes a symmetric NAT's mapping, which the rebinding test relies on |
| `region_links_add_latency_and_reroute` | region links add the stated latency and a broken link reroutes through the third region |
| `pmtu_blackhole_drops_large_datagrams_silently` | a narrow hop drops large datagrams with and without reporting its MTU, as configured |
| `configured_tcp_timeout_expires_connections` | `SiteOpts::tcp_timeout` really expires an idle TCP connection |
| `rate_cap_limits_throughput` | a rate cap limits delivered bytes |
| `address_renewal_changes_the_lan_address` | renewal gives a new address that still reaches the internet |
| `ipv6_sites_route_filter_and_punch` | IPv6 sites route untranslated, drop unsolicited inbound, and open for simultaneous sends |
| `nat_mapping_matches_kind` | easy kinds keep one mapping per socket, hard kinds change it per destination, `Public` does not translate |
| `easy_nat_drops_unsolicited_inbound` | port-restricted filtering is enforced |
| `private_lans_are_isolated` | one site cannot reach another site's private addresses |
| `shared_carrier_nat_cannot_be_punched` | two homes behind one carrier NAT share its address and cannot hole-punch, so relay is the correct path |

### Harness Self-Tests (`tests/harness.rs`, `tests/unrecognised.rs`, `tests/smoke.rs`)

`unknown_transport_line_fails_the_wait_and_names_the_line` runs a fake node that prints an unknown transport and proves the wait fails naming that line.

### NAT Pair Grid (`tests/grid.rs`)

`nat_grid` runs all 81 ordered pairs of `Kind::ALL`: rows listen, columns dial.

Every cell is pinned. A hard NAT facing `Public`, `Open` or `EasyAf` is expected to go direct, because the hard side can reach the other side's stable address.

Expected path for every pair (listener path / dialer path):

| listens \ dials | public | open | easy | easy-af | hard | cgnat | cgnat-hard | double-nat | udp-blocked |
|---|---|---|---|---|---|---|---|---|---|
| public | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | relay / relay-tcp |
| open | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | relay / relay-tcp |
| easy | direct / direct | direct / direct | direct / direct | direct / direct | relay / relay | direct / direct | relay / relay | direct / direct | relay / relay-tcp |
| easy-af | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | direct / direct | relay / relay-tcp |
| hard | direct / direct | direct / direct | relay / relay | direct / direct | relay / relay | relay / relay | relay / relay | relay / relay | relay / relay-tcp |
| cgnat | direct / direct | direct / direct | direct / direct | direct / direct | relay / relay | direct / direct | relay / relay | direct / direct | relay / relay-tcp |
| cgnat-hard | direct / direct | direct / direct | relay / relay | direct / direct | relay / relay | relay / relay | relay / relay | relay / relay | relay / relay-tcp |
| double-nat | direct / direct | direct / direct | direct / direct | direct / direct | relay / relay | direct / direct | relay / relay | direct / direct | relay / relay-tcp |
| udp-blocked | relay-tcp / relay | relay-tcp / relay | relay-tcp / relay | relay-tcp / relay | relay-tcp / relay | relay-tcp / relay | relay-tcp / relay | relay-tcp / relay | relay-tcp / relay-tcp |
 Both sides must be settled at the same moment before a cell is read. Each cell also records downgrades, same-tier churn, reconnects, a traffic gap while settled, use of the TCP relay on a network that does not block UDP, and error lines; any of them is a mismatch in asserting mode.

## Not Covered

- Port mapping (NAT-PMP, PCP, UPnP): `mesh` has no implementation.
- NAT64: an IPv6-only node reaching an IPv4-only relay or peer.
- Direct paths through a hairpinning carrier NAT: `patchbay` 0.8.0 does not deliver a hole punch between two homes behind one carrier NAT even with `hairpin(true)`, checked with plain UDP sockets and no mesh code.
- Stream traffic through `mesh-node proxy`: needs a station on the far side to accept streams, and no mesh binary provides one.
- The raw `MRY` relay rate-cap probe of sim phase 5: `software/mesh/sim/` stays in place for now.
