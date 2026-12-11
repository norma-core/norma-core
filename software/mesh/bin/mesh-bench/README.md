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

## Reference Results (Linux x86_64, Single-Core Engine + Loopback Tokio UDP)

### 1. Handshake & Relay Admission (Single-Core CPU & Wire Cost)

| Protocol | Post-Quantum | Datagrams | Wire Bytes | Latency (µs/op) | Rate (ops/s) |
|---|---|---:|---:|---:|---:|
| WireGuard `Noise_IK` (`X25519`) | No (classical) | 2 | 240 B | ~211 µs | ~4,740 /s |
| `mesh` R1 Direct (`ML-KEM-768` + `ML-DSA-65` + cookie) | Yes (NIST PQ L3) | 19 | 15,527 B | ~1,090 µs | ~915 /s |
| `mesh` Relay Bootstrap + Direct Upgrade | Yes (NIST PQ L3) | 50 | 33,590 B | ~1,100 µs | ~900 /s |

### 2. Single-Core Data-Plane Engine (In-Memory, Zero Socket Syscall Noise)

| Engine | Payload | Wire Overhead | Packet Rate | Goodput (MiB/s) | Goodput (Mbps) | CPU / Packet |
|---|---:|---:|---:|---:|---:|---:|
| WireGuard Type-4 (`seal+open`) | 64 B | +32 B | ~2,490 kpps | ~152 MiB/s | ~1,275 Mbps | ~402 ns |
| `mesh` R1 Session (`seal+open`) | 64 B | +96 B | ~1,510 kpps | ~92 MiB/s | ~773 Mbps | ~662 ns |
| `mesh-relay` Forwarder (`switch`) | 64 B | +24 B | ~13,715 kpps | ~837 MiB/s | ~7,022 Mbps | ~73 ns |
| WireGuard Type-4 (`seal+open`) | 1,024 B | +32 B | ~901 kpps | ~880 MiB/s | ~7,378 Mbps | ~1,110 ns |
| `mesh` R1 Session (`seal+open`) | 1,024 B | +96 B | ~689 kpps | ~673 MiB/s | ~5,642 Mbps | ~1,452 ns |
| `mesh-relay` Forwarder (`switch`) | 1,024 B | +24 B | ~11,231 kpps | ~10,968 MiB/s | ~92,009 Mbps | ~89 ns |
| WireGuard Type-4 (`8x1,024` B) | 8,192 B | +256 B | ~892 kpps | ~871 MiB/s | ~7,303 Mbps | ~1,122 ns |
| `mesh` R1 Multi-Chunk (`8` KiB) | 8,192 B | +768 B | ~673 kpps | ~657 MiB/s | ~5,512 Mbps | ~1,486 ns |

### 3. Live `tokio::net::UdpSocket` End-to-End RTT & Goodput (1,024 B Payload)

| Transport | RTT p50 | RTT p95 | RTT p99 | Stream Rate | Goodput (MiB/s) | Goodput (Mbps) |
|---|---:|---:|---:|---:|---:|---:|
| Raw Plaintext UDP (kernel baseline) | ~8.4 µs | ~9.4 µs | ~15.4 µs | ~969 kpps | ~946 MiB/s | ~7,936 Mbps |
| WireGuard Type-4 UDP | ~10.5 µs | ~11.9 µs | ~19.8 µs | ~468 kpps | ~458 MiB/s | ~3,838 Mbps |
| `mesh` R1 Direct UDP | ~12.4 µs | ~14.2 µs | ~21.9 µs | ~602 kpps | ~588 MiB/s | ~4,934 Mbps |
| `mesh` R1 via Live `mesh-relay` (2 UDP hops) | ~15.8 µs | ~19.7 µs | ~26.9 µs | ~228 kpps | ~223 MiB/s | ~1,868 Mbps |

## Wire Comparison (`tcpdump` / Wireshark Inspection & Protocol Tradeoffs)

| Property | WireGuard | NormaCore `mesh` + `mesh-relay` |
|---|---|---|
| **Wire identification** | 4-byte LE type (`1..4`) | `"MR1\0"` (session/handshake) & `"MRY\0"` (untrusted relay) |
| **Key exchange & auth** | Classical `X25519` (`Noise_IKpsk2`) | Post-quantum `ML-KEM-768` + `ML-DSA-65` (4-flight signed KEM) |
| **Record AEAD** | `ChaCha20-Poly1305` (0 B AAD) | `ChaCha20-Poly1305` (66 B AAD binding magic, kind, type, dir, 48 B `sid`, `u64` seq, len) |
| **Per-packet wire overhead** | `32` B (`16` B header + `16` B tag) | `96` B direct (`82` B record + `14` B `DATA`), `120` B relayed (`+24` B `"MRY\0"`) |
| **NAT traversal & discovery** | Static endpoint / roaming only (no built-in relay) | Built-in zero-key `"MRY\0"` cookie-gated relay + automatic `PATH_CHALLENGE` / `PATH_RESPONSE` direct UDP upgrade |
| **Formal verification** | Symbolic models (Tamarin / CryptoVerif) | **Both** symbolic (`23 / 23` Tamarin lemmas) **and** C11 implementation proofs (`11,479 / 11,479` Frama-C/WP + `2,569` vacuity checks) |
