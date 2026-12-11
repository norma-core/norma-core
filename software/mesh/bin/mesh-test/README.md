# mesh-test

Separated standalone end-to-end verification binary for NormaCore's `mesh`,
`mesh-relay`, and `mesh-node` stack.

## Building & Running

Build all three standalone binaries and run the full end-to-end suite
(including multi-process `mesh-relay` + `mesh-node` subprocess testing):

```bash
cargo build --release -p mesh-relay -p mesh-node -p mesh-test
./target/release/mesh-test --scenario all
```

## Scenarios Covered

| Scenario | What it verifies |
|---|---|
| `durable-store` | Atomic `0600` ML-DSA-65 seed persistence and monotonic per-peer `seq`/`floor` state across restarts |
| `multi-chunk-8k` | Bidirectional `1` B, `1,024` B, `1,025` B, `4,096` B, and `8,192` B (8-chunk max) R1 `DATA` fragmentation and reassembly |
| `relay-upgrade` | Zero-address discovery over `mesh-relay`, R1 post-quantum handshake, automatic `PATH_CHALLENGE` / `PATH_RESPONSE` direct-UDP upgrade, live rekey, and `CLOSE` |
| `three-node-restart` | 3-peer full triangle mesh via `mesh-relay`, initiator shutdown (`CLOSE`), and durable restart continuity against elevated responder `floor` |
| `security-regressions` | `2^50` node AEAD verify horizon (`F1`), relay `node_id` squatting cap + multi-candidate failover (`F2`), suspend-aware `CLOCK_BOOTTIME` hard session expiry (`F4`), and `+64` batched durable `seq` leases (`F6`) |
| `tier3-tcp-fallback` | Simulated UDP-blocked firewall automatic failover to Tier-3 `RelayedTcp` (`TCP_NODELAY`) + asymmetric `TCP <-> mesh-relay <-> UDP` bridging of 8 KiB messages and `CLOSE` |
| `subprocess-e2e` | Spawns real `mesh-relay` and `mesh-node` OS processes, runs `keygen`, connects via relay, upgrades to direct UDP, exchanges messages, and exits cleanly |
