# mesh-bench

Reproducible head-to-head benchmark binary comparing NormaCore's post-quantum,
formally verified **`mesh` (R1)** and **`mesh-relay` (`"MRY\0"`)** against
**WireGuard (`Noise_IK` + Type-4 `ChaCha20-Poly1305`)** and **Raw Plaintext UDP**
on the same CPU and `aws-lc-sys 0.47` cryptographic backend.

## Running

```bash
cargo run --release -p mesh-bench
```

Use `--quick` for a fast CI smoke pass:

```bash
cargo run --release -p mesh-bench -- --quick
```

## Reference Results (Linux x86_64, Single-Core Engine + Loopback Tokio UDP & Tier-3 TCP)

### 1. Handshake & Relay Admission (Single-Core CPU & Wire Cost)

| Protocol | Post-Quantum | Datagrams | Wire Bytes | Latency (µs/op) | Rate (ops/s) |
|---|---|---:|---:|---:|---:|
| WireGuard `Noise_IK` (`X25519`) | No (classical) | 2 | 240 B | ~128 µs | ~7,803 /s |
| `mesh` R1 Direct (`ML-KEM-768` + `ML-DSA-65` + cookie) | Yes (NIST PQ L3) | 19 | 15,527 B | ~724 µs | ~1,381 /s |
| `mesh` Relay Bootstrap + Direct Upgrade | Yes (NIST PQ L3) | 50 | 33,590 B | ~776 µs | ~1,288 /s |

### 2. Single-Core Data-Plane Engine (In-Memory, Zero Socket Syscall Noise)

| Engine | Payload | Wire Overhead | Packet Rate | Goodput (MiB/s) | Goodput (Mbps) | CPU / Packet |
|---|---:|---:|---:|---:|---:|---:|
| WireGuard Type-4 (`seal+open`) | 64 B | +32 B | ~2,826 kpps | ~173 MiB/s | ~1,447 Mbps | ~354 ns |
| `mesh` R1 Session (`seal+open`) | 64 B | +96 B | ~1,748 kpps | ~107 MiB/s | ~895 Mbps | ~572 ns |
| `mesh-relay` Forwarder (`switch`) | 64 B | +24 B | ~16,144 kpps | ~985 MiB/s | ~8,266 Mbps | ~62 ns |
| WireGuard Type-4 (`seal+open`) | 1,024 B | +32 B | ~1,082 kpps | ~1,057 MiB/s | ~8,863 Mbps | ~924 ns |
| `mesh` R1 Session (`seal+open`) | 1,024 B | +96 B | ~853 kpps | ~833 MiB/s | ~6,984 Mbps | ~1,173 ns |
| `mesh-relay` Forwarder (`switch`) | 1,024 B | +24 B | ~13,160 kpps | ~12,851 MiB/s | ~107,802 Mbps | ~76 ns |
| WireGuard Type-4 (`8x1,024` B) | 8,192 B | +256 B | ~1,088 kpps | ~1,062 MiB/s | ~8,912 Mbps | ~919 ns |
| `mesh` R1 Multi-Chunk (`8` KiB) | 8,192 B | +768 B | ~820 kpps | ~800 MiB/s | ~6,713 Mbps | ~1,220 ns |

### 3. Live Socket (`UDP` & Tier-3 `TCP`) End-to-End RTT & Goodput (1,024 B Payload)

| Transport | RTT p50 | RTT p95 | RTT p99 | Stream Rate | Goodput (MiB/s) | Goodput (Mbps) |
|---|---:|---:|---:|---:|---:|---:|
| Raw Plaintext UDP (kernel baseline) | ~5.6 µs | ~6.7 µs | ~17.0 µs | ~736 kpps | ~719 MiB/s | ~6,033 Mbps |
| WireGuard Type-4 UDP | ~8.7 µs | ~10.0 µs | ~13.6 µs | ~721 kpps | ~704 MiB/s | ~5,907 Mbps |
| `mesh` R1 Direct UDP (Tier 1) | ~10.0 µs | ~10.5 µs | ~13.9 µs | ~677 kpps | ~661 MiB/s | ~5,544 Mbps |
| `mesh` R1 via Live `mesh-relay` (Tier 2: 2 UDP hops) | ~13.8 µs | ~16.4 µs | ~20.4 µs | ~380 kpps | ~371 MiB/s | ~3,113 Mbps |
| `mesh` R1 via Live `mesh-relay` (Tier 3 `TCP <-> UDP` bridge) | ~15.8 µs | ~24.8 µs | ~32.8 µs | ~431 kpps | ~421 MiB/s | ~3,533 Mbps |
| `mesh` R1 via Live `mesh-relay` (Tier 3 `TCP`, 2 TCP hops) | ~17.4 µs | ~28.9 µs | ~47.0 µs | ~517 kpps | ~505 MiB/s | ~4,237 Mbps |

## Wire Comparison (`tcpdump` / Wireshark Inspection & Protocol Tradeoffs)

| Property | WireGuard | NormaCore `mesh` + `mesh-relay` |
|---|---|---|
| **Wire identification** | 4-byte LE type (`1..4`) | `"MR1\0"` (session/handshake) & `"MRY\0"` (untrusted relay) |
| **Key exchange & auth** | Classical `X25519` (`Noise_IKpsk2`) | Post-quantum `ML-KEM-768` + `ML-DSA-65` (4-flight signed KEM) |
| **Record AEAD** | `ChaCha20-Poly1305` (0 B AAD) | `ChaCha20-Poly1305` (66 B AAD binding magic, kind, type, dir, 48 B `sid`, `u64` seq, len) |
| **Per-packet wire overhead** | `32` B (`16` B header + `16` B tag) | `96` B direct (`82` B record + `14` B `DATA`), `120` B relayed (`+24` B `"MRY\0"`), `122` B TCP-relayed (`+2` B length prefix) |
| **NAT traversal & discovery** | Static endpoint / roaming only (no built-in relay) | Tier 1 Direct UDP + Tier 2 zero-key `"MRY\0"` UDP relay + Tier 3 `"MRY\0"`-over-TCP (`TCP_NODELAY`) fallback |
| **Formal verification** | Symbolic models (Tamarin / CryptoVerif) | **Both** symbolic (`33 / 33` Tamarin lemmas across 4 theories) **and** C11 implementation proofs (`Frama-C/WP` + vacuity smoke checks) |
