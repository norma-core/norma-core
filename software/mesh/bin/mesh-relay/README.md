# mesh-relay

Standalone `"MRY\0"` untrusted UDP relay and reflexive endpoint discovery server
for NormaCore peers (Station, cockpit, and cloud endpoints).

`mesh-relay` holds **no signing keys and no session keys**. It verifies client
return-routability with zero-amplification `HELLO` / `CHALLENGE` HMAC-SHA-384
cookies, maintains a non-evicting table of 30-second circuit bindings capped per
client IP (`--per-ip`), returns live peer circuits and observed reflexive UDP
addresses in `PEERS`, and forwards opaque `"MR1\0"` encrypted handshake/session
datagrams within the `1,200`-byte UDP MTU cap until peers upgrade directly via
`PATH_CHALLENGE` / `PATH_RESPONSE`.

## Building

From the repository root:

```bash
cargo build --release -p mesh-relay
```

This produces a single self-contained binary at `target/release/mesh-relay` with
no camera, hardware, Web UI, or NormFS dependencies.

## Running

```bash
# Default: 0.0.0.0:47620, 4096 circuit slots, 8 circuits/IP
./target/release/mesh-relay

# Dual-listener IPv4 + IPv6 + Tier-3 TCP fallback (e.g. UDP/443 + TCP/443)
./target/release/mesh-relay \
  --listen 203.0.113.10:443 \
  --listen [2001:db8::10]:443 \
  --tcp-listen 203.0.113.10:443 \
  --tcp-listen [2001:db8::10]:443 \
  --slots 16384 \
  --per-ip 8 \
  --work-capacity 512 \
  --work-interval-ms 2 \
  --stats-interval-secs 60
```

Open UDP (and optional Tier-3 `--tcp-listen` TCP) port `47620` or `443`
inbound/outbound in your server firewall. `mesh-relay` bridges asymmetrically
across UDP and TCP (`TCP <-> mesh-relay <-> UDP`), so a peer on a UDP-blocked
firewall can communicate directly with a Station on UDP/LTE. Every `"MRY\0"`
control and `"MR1\0"` forwarded datagram fits in `<= 1,200` bytes.

## Example `systemd` Service

```ini
[Unit]
Description=NormaCore Mesh Untrusted UDP Relay & Discovery Node
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
DynamicUser=yes
ExecStart=/usr/local/bin/mesh-relay --listen 0.0.0.0:47620 --slots 16384 --per-ip 8
Restart=always
RestartSec=2
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
```
