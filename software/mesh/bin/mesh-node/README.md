# mesh-node

Standalone NormaCore mesh peer binary driving the verified R1 post-quantum
secure channel (`ML-KEM-768` + `ML-DSA-65` + `ChaCha20-Poly1305`), durable
atomic sequence/floor persistence, `"MRY\0"` untrusted relay discovery, automatic
`PATH_CHALLENGE` / `PATH_RESPONSE` direct-UDP upgrade, and `1..=8192`-byte
multi-chunk `DATA` framing.

## Building

```bash
cargo build --release -p mesh-node
```

## Quick Start (Two Nodes Through a Standalone `mesh-relay`)

```bash
# 1. Generate durable ML-DSA-65 identities
./target/release/mesh-node keygen --state-dir /tmp/node-a --out-pub /tmp/a.pub
./target/release/mesh-node keygen --state-dir /tmp/node-b --out-pub /tmp/b.pub

# 2. Start the untrusted UDP relay on a server
./target/release/mesh-relay --listen 0.0.0.0:47620

# 3. Start both nodes with zero static peer addresses (they discover via relay and upgrade to direct UDP)
./target/release/mesh-node run \
  --state-dir /tmp/node-a \
  --relay 127.0.0.1:47620 \
  --peer /tmp/b.pub \
  --send-message "hello from node-a"

./target/release/mesh-node run \
  --state-dir /tmp/node-b \
  --relay 127.0.0.1:47620 \
  --peer /tmp/a.pub \
  --send-message "hello from node-b"
```
