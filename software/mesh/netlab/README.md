# mesh-netlab

NAT traversal and network fault test suite for the real `mesh-node` and `mesh-relay` release binaries, modelled on Tailscale's `natlab` and built on [`patchbay`](https://crates.io/crates/patchbay) (Linux network namespaces, kernel `nftables` NAT/firewalls, and `tc netem`).

## Running

All tests are opt-in and return immediately unless `MESH_NETLAB=1` is set, so `cargo test --workspace` works everywhere with no extra tools or permissions.

From macOS (runs inside a privileged Linux Docker container using OrbStack / Docker Desktop) or directly on Linux:

```bash
# Run the full suite sequentially
software/mesh/netlab/run.sh -- --test-threads=1

# Run a single test binary or test case
software/mesh/netlab/run.sh --test smoke
software/mesh/netlab/run.sh --test connectivity
software/mesh/netlab/run.sh --test connectivity easy_easy_direct
software/mesh/netlab/run.sh --test faults

# Record the 9x9 NAT pair grid without failing on mismatches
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

| `Path` | `mesh-node` transport line | Tailscale equivalent |
|---|---|---|
| `Local` | `Direct(ip)` where `ip` is the peer's own LAN address | `local` |
| `Direct` | any other `Direct(ip)` | `direct` |
| `Relay` | `Relayed { .. }` | `derp` |
| `RelayTcp` | `RelayedTcp { .. }` | `derp` (no Tailscale split) |

## NAT Kinds

| `Kind` | Tailscale type | `patchbay` router configuration |
|---|---|---|
| `Public` | `one2one` | `RouterPreset::PublicV4` |
| `Open` | (none) | `Nat::Open` |
| `Easy` | `easy` | `Nat::Moderate` |
| `EasyAf` | `easyAF` | `NatConfig` with `EndpointIndependent` mapping + `AddressDependent` filtering |
| `Hard` | `hard` | `Nat::Strict` |
| `Cgnat` | `cgnat` | `RouterPreset::IspCgnat` |
| `CgnatHard` | (none; sim LTE) | `RouterPreset::IspCgnatSymmetric` |
| `DoubleNat` | (none) | `Nat::Moderate` router with an `IspCgnat` upstream router |
| `UdpBlocked` | (none; sim corp) | `Nat::Moderate` + `Firewall::Corporate` (TCP 80/443, UDP 53 only) |

Every router uses `IpSupport::V4Only`.

## Test Mapping

### Connectivity (`tests/connectivity.rs`)

| Test | Source / Tailscale analogue |
|---|---|
| `easy_easy_direct` | `TestEasyEasy` |
| `same_lan_local` | `TestSameLAN` |
| `hard_hard_relay` | `TestFallbackDERPRegionForPeer` shape |
| `easy_cgnat_hard_relay` | `software/mesh/sim` phase 3 |
| `public_relay_peer_direct` | `TestPeerRelay` topology |
| `udp_blocked_uses_tcp_relay` | `software/mesh/sim` phase 4 |
| `no_direct_upgrade_stays_relayed` | `TestNoNATTraversal` |
| `host_firewall_pair_direct` | `TestHostFWPair` |

### Faults & Impairments (`tests/faults.rs`)

| Test | Source / Tailscale analogue |
|---|---|
| `direct_cut_falls_back_to_relay` | `software/mesh/sim` phase 2b |
| `relay_rtt_migration` | `software/mesh/sim` phase 3 |
| `lossy_relay_handshake` | `software/mesh/sim` phase 5 (handshake half) |
| `link_flap_recovers` | `TestLinuxRoaming` |
| `roam_to_other_network` | `TestLinuxRoaming` |

### NAT Pair Grid (`tests/grid.rs`)

| Test | Source / Tailscale analogue |
|---|---|
| `nat_grid` | `TestGrid` (all 45 unordered pairs of `Kind::ALL`) |

## Not Ported

- Port-mapping NAT types and tests (`easyPMP`, `hardPCP`, `TestPortmap*`): `mesh` has no NAT-PMP/PCP/UPnP implementation.
- IPv6 tests (`TestJustIPv6`, `TestEasy4AndJust6`): `mesh-node` listens on `0.0.0.0:0`.
- Control-plane tests (netmap cache, DERP region fallback): no `mesh` equivalent.
- `software/mesh/sim` phase-5 raw `MRY` relay rate-cap probe: `software/mesh/sim/` stays in place for now.
