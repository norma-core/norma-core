# mesh

NormaCore's post-quantum peer-to-peer secure channel. Its first layer
(`"MR1\0"`) is an authenticated, encrypted session between two endpoints using
self-certifying `48`-byte identities (`SHA-384(E("mesh-user-id-v1", "ML-DSA-65", pk))`).
It is meant for every endpoint that talks to a station directly: another
station, the cockpit, or the cloud. Its second layer (`"MRY\0"`, over Tier-2 UDP
or Tier-3 TCP `[u16_be len]` framing) adds open untrusted relay forwarding,
token-bucket bandwidth/packet rate limits, and reflexive endpoint discovery.
Its enrollment layer (`"MRP\0"`) adds cookie-gated, zero-amplification
decentralized `1,952`-byte `ML-DSA-65` public-key exchange from shareable
`mesh://<id>[@relay][?relay=...&tcp=...&direct=...&invite=...][#<name>]`
addresses.

The protocol is the R1 signed-KEM session profile: a four-flight handshake
(ML-KEM-768, ML-DSA-65), ChaCha20-Poly1305 records, and rekeying by replacing
the whole session with a freshly authenticated one.

**Status: integrated into Station and Cockpit (100% user-space, zero OS `tun`/`tap`).** Endpoints derive a domain-isolated
`"mesh.signing.mldsa65.v1"` ML-DSA-65 subkey from `<seed_dir>/.crypto_seed`
(`0600`, `O_CREAT | O_EXCL` shared with NormFS), broadcast their `NodeId`
presence on known/default open relays, dynamically exchange and verify
`1,952`-byte public keys without central registries, continuously search across
4 connection tiers (Tier 0 LAN UDP > Tier 1 WAN hole-punched UDP > Tier 2
lowest-RTT UDP relay > Tier 3 lowest-RTT TCP relay) with dead-direct-path
fallback back to relay, rekey, close cleanly, and multiplex reliable ordered
byte streams (`"MST1"`, `PORT_NORMFS = 1`, `PORT_WEB = 2`) over `1..=8,192`-byte
messages (`make demo`, `cargo test -p mesh -p mesh-relay -p mesh-node -p mesh-test -p station`,
and `mesh-test --scenario all`). `rust/` wraps this library as the safe Rust
`mesh` crate (linking workspace `aws-lc-sys 0.47` directly) with `.crypto_seed`
subkey derivation & peer persistence (`rust/store.rs`), `mesh://` URI & invite
encoding (`rust/address.rs`), multi-chunk `DATA` reassembly (`rust/chunk.rs`),
user-space `"MST1"` stream multiplexing (`rust/stream.rs`), and an async
multi-peer `MeshService` (`rust/service.rs`). Station embeds `MeshStreamMux`
directly in-process (`software/station/bin/station/src/mesh_server.rs`) to serve
NormFS and HTTP/WebSocket with zero open inbound TCP/UDP ports, while
`../../bindings/mesh-napi` + `../../bindings/node` provide an ABI-stable
Node-API native addon used by `station-cockpit` (Electron). Four separated
standalone binaries live under `../../bin/`: `mesh-relay` (open UDP/TCP relay &
discovery daemon with per-circuit and global Mbps/pps ceilings), `mesh-node`
(peer daemon with `keygen`, `address`, `run`, and `proxy`), `mesh-test` (`8`-scenario
end-to-end verification runner), and `mesh-bench` (WireGuard, Tier-2 UDP,
Tier-3 TCP, `"MST1"` stream, and `NormFS`-over-`mesh` benchmark suite).

## Using it

A `mesh_link` is one peer. It does no I/O and has no clock: the caller owns
the socket and passes a monotonic time in milliseconds.

```c
mesh_node_init(&node, own_pk, boot_id, 64, 20, 1u << 20, now);
mesh_link_init(&link, seed, own_pk, peer_pk, stored_floor);

for (;;) {
    if (mesh_link_connect_due(&link, now))            /* side A only */
        mesh_link_connect(&link, next_seq(), path, path_len, now);
    while (mesh_link_poll(&link, out, &n, now) == MESH_OK)
        send(fd, out, n, 0);
    if (a datagram arrived &&
        mesh_link_receive(&node, &link, in, got, path, path_len, pt, sizeof pt,
                          &pt_len, reply, &reply_len, &event, now) == MESH_OK) {
        if (event == MESH_LINK_FLOOR) store(link.floor);   /* before the next poll */
        if (event == MESH_LINK_DATA)  use(pt, pt_len);
        if (reply_len) send(fd, reply, reply_len, 0);
    }
}
mesh_link_send(&link, out, sizeof out, &n, payload, len, now);
```

The side with the smaller identity (A) is the only one that starts a
handshake, so it must know the other side's address. Two numbers must be on
disk before they are used: the handshake sequence A passes to
`mesh_link_connect`, and `link.floor` on side B when `MESH_LINK_FLOOR` is
reported. `tools/mesh-demo.c` is the complete version of the loop above.

When one socket serves several peers, keep an array of `mesh_link`s and a
shared `mesh_entry` pool for incoming M1 reassemblies, and pass each arriving
datagram to `mesh_hub_receive` instead of `mesh_link_receive`. It dispatches
records by session id, cookies and flights 2–4 by route and handshake nonce,
and completed M1s by association, returning the link index in `*which` (or
`MESH_NO_LINK` for probes and incomplete M1s). On an unconnected socket,
`mesh_link_poll_to` and `mesh_link_route` return the encoded route for each
outgoing datagram (decoded back into addresses and ports with
`mesh_path_decode`), and a route change on an active session is validated with
`PATH_CHALLENGE` / `PATH_RESPONSE` before `MESH_LINK_MIGRATED` switches the
active route.

## What is implemented

`include/mesh/mesh.h` is the interface: plain C11 with no allocation and no
I/O. Cryptographic primitives are reached only through the functions of
`include/mesh/crypto.h`, implemented in `src/backend_awslc.c` on AWS-LC, the
library Station already links. `make awslc` builds it from the source cargo
downloaded for `aws-lc-sys`.

The signing key is a 32-byte ML-DSA-65 seed. A link keeps its own copy until
`mesh_link_wipe`; the lower-level handshake functions take it per call.
Nothing depends on NormFS for signing.

| Part | Contents |
|---|---|
| Bytes | Big-endian integers, bounded compare and copy |
| Canonical tuple | `E(x1..xn)` encode and schema-checked decode |
| Handshake datagrams | PROBE, COOKIE and FRAGMENT headers, fixed fragment geometry |
| Admission | Flight commitment, fragmenting, bounded reassembly of one flight, canonical path encode and decode, cookie generations, cookie issue and check, a work budget |
| Handshake flights | M1 to M4 encode and shape checks, transcript values, signed and MACed inputs |
| Records | The 66-byte record header (the AEAD associated data), nonce construction |
| DATA envelope | The 14-byte fragment header of an application message |
| Handshake | Identities and roles, and the four steps of each side up to a shared session id and root |
| Retransmission | Cached answer for an exact copy of an answered flight, at most three times; a send timer with doubling waits under a fixed deadline; wiping an attempt |
| Keys | `K(secret,label,context)` on HKDF-SHA-384, root `.crypto_seed` subkey derivation (`mesh_seed_derive` under `"mesh.signing.mldsa65.v1"`), per-direction record keys and IVs |
| Sealed records | Seal and open with ChaCha20-Poly1305 over the record header |
| Link | One peer end to end: the pending attempt, one reassembly, the timers, active/probed routes (`PATH_CHALLENGE` / `PATH_RESPONSE`), side-B `REKEY_REQUEST` signalling, authenticated `CLOSE` teardown (`mesh_link_close` / `MESH_LINK_CLOSED`), and the sessions, driven by `mesh_link_receive` and `mesh_link_poll` / `mesh_link_poll_to` |
| Hub | Several peers on one socket: dispatch by session id, route and association, and a per-route pool of M1 reassemblies (`mesh_hub_receive`) |
| Relay & discovery | Open untrusted `"MRY\0"` relay and reflexive endpoint discovery (`mesh_relay_receive`): cookie-gated circuit bindings capped per client IP and `(IP, node_id)`, per-circuit and global `FORWARD` packet/byte token-bucket ceilings (`mesh_rate_bucket`, `mesh_relay_set_limits`), candidate circuit and reflexive address discovery, and `24`-byte packet forwarding within `1,200` bytes |
| Decentralized enrollment | Cookie-gated, zero-amplification `"MRP\0"` 2-part `1,952`-byte `ML-DSA-65` public-key exchange (`mesh_enroll_*`): `176`-byte `PROBE` / `COOKIE`, `1,152`-byte `PUSH[0..1]` with optional single-use invite HMAC, `1,104`-byte `REPLY[0..1]`, and strict self-certifying `SHA-384` `NodeId == H(pk)` verification (`mesh_enroll_key_check`) |
| Stream multiplex (`"MST1"`) | User-space reliable stream header (`36` bytes), role-parity stream IDs (`stream_id & 1 == role_is_b`), `64`-slot sliding SACK bitmask, non-wrapping sequence & window membership checks (`mesh_stream_*` in `src/stream.c`, `MeshStreamMux` in `rust/stream.rs`) |
| Session | Current, candidate and previous sessions; READY activation; rekey with a grace period; deadlines and budgets |
| Replay window | Accept each record number at most once within the last 1,024 |
| Counters | Send-number allocation, failed-verification budgets |

A shape check or header decode is syntax only. `mesh_session_open` is the
call that accepts a record: it selects the session, authenticates, commits the
record number and applies the session's rules in one step.

## Evidence

**Proof (`make prove`).** Every function has an ACSL contract checked by
Frama-C/WP with Alt-Ergo, Z3 and CVC5, with guards for every runtime error
(out-of-bounds access, unsigned overflow, lossy unsigned conversion). The
build fails if any obligation is left unproved. Beyond memory safety the
contracts state:

- the tuple decoder accepts only the single canonical layout of a schema;
- header decoders return exactly the fields present in the accepted bytes;
- a handshake flight is accepted exactly when it has the one fixed layout and
  the expected public fields, and every encoder produces that layout;
- field checks are equivalences, so both acceptance and rejection are specified;
- the replay window refines a set of accepted numbers: a number is rejected
  exactly when it is at or above the limit, already accepted, or below the
  window; accepting a number adds it and nothing else; a number leaves the set
  only by falling out of the window; a rejection changes nothing;
- counters never exceed their limits and never wrap;
- a reassembly never writes outside its buffer, whatever the fragments say,
  and the work budget never holds more than its capacity;
- a session object stays well-formed through every call, the highest
  activated handshake sequence never decreases, and a rejected record changes
  no session role;
- the hub keeps the node, every link and the M1 reassembly pool well-formed
  across dispatch, bounds output lengths, and reports an in-range link index
  whenever an event fires.

`make smoke` adds WP's smoke tests, which look for
contradictory preconditions and unreachable code, so that a contract cannot be
proved by being unsatisfiable.

**Tests (`make test`).** Known answers for key derivation and a sealed
record, computed independently with Python's `hashlib`, `hmac` and the
`cryptography` package; rejection of every single flipped bit of a record and
of every framing byte of a flight; round trips at the size limits; and a full
handshake between two keys, where both sides must reach the session that an
independent recomputation from the flights gives, forged flights are refused
without cancelling the attempt, and flights from another run are refused; and
the session rules: READY before data, data that overtakes READY, repeated
READY, rekey with the old session still receiving until its grace ends, stale
handshakes, deadlines at the exact boundary, and the verification budget.
For admission: known answers for the commitment, the path and a cookie;
a cookie refused for another path, node, boot, nonce or commitment and after
its generation's own deadline; fragments in any order with repeats accepted
and conflicting bytes refused; a flight that does not match its commitment
discarded whole. One test runs a whole connection as datagrams. For
retransmission: each lost flight in turn, the answer identical every time,
refusal of a fourth repeat and of anything that is not an exact copy, and
the timer at its boundaries. For the link: two links joined in memory
connect, exchange data and rekey; with one datagram in five lost they
still connect, by resending and by starting again; with everything lost the
attempt ends at its deadline after four probes; cookies and fragments from
another route are refused; a node out of work budget answers nothing. For the
hub: three parties with one socket each connect all three pairs at once, carry
data each way, rekey under concurrent traffic, cap M1 reassemblies per route
without evicting live ones, and keep an active mid-M3 handshake intact across
forged M1s, cross-route M1 replays and cross-peer nonce collisions. For path
validation: canonical route decode round-trips and tamper checks, off-path
reflection resistance, live-probe non-eviction under spoofed floods, delayed
packet anti-rollback watermarks, previous-session isolation, spoofed-source
`READY` resistance, proactive `mesh_link_probe_path` migration, and rekeying
over a migrated route. For link controls: side-B soft-limit `REKEY_REQUEST`
triggering side-A `mesh_link_connect_due` with a four-send retry cap,
previous-session isolation for `REKEY_REQUEST` and `CLOSE`, and authenticated
bidirectional `CLOSE` teardown preserving `activated` and side-B's sequence
floor.

**Demo (`make demo`).** First, three processes on the loopback interface
generate keys, connect all three pairs over unconnected UDP sockets via
`mesh_hub_receive`, exchange messages, rebind one peer's UDP socket to a fresh
ephemeral port mid-session, validate the new route with `PATH_CHALLENGE` /
`PATH_RESPONSE`, and exchange post-migration messages. Second, two processes
with no initial peer addresses discover each other and bootstrap an R1 session
through an untrusted `"MRY\0"` relay process, then probe the discovered direct
UDP route and migrate off the relay onto direct peer-to-peer UDP. They run
against AWS-LC 0.47.

**Symbolic models (`make symbolic`).** `proofs/handshake.spthy` models the
four-flight handshake in Tamarin for any number of endpoints and concurrent
runs, against a network attacker who can also reveal signing keys, ephemeral
secrets and session roots. Proved: each side authenticates the other, the
initiator gets key confirmation, a responder completes a session once, and the
session root stays secret even if both signing keys leak later.
`proofs/path.spthy` models post-handshake path validation over explicit routes
against source spoofing, route eavesdropping, wormhole relays and session-key
compromise, proving challenge-token secrecy, peer challenge-response
authentication, and that an off-path third-party victim route is never
activated even if session keys leak. `proofs/relay.spthy` models `"MRY\0"`
cookie-gated relay binding, `node_id` squatting, poisoned discovery responses
and relay-to-direct path upgrades, proving relay return-routability, session
authentication and secrecy over an untrusted relay, and off-path victim safety
under poisoned discovery. `proofs/lifecycle.spthy` models sequence-floor
anti-rollback, node-wide multi-key AEAD verification horizons, and suspend-aware
session expiry. `proofs/enroll.spthy` models `.crypto_seed` subkey isolation
against sibling `"normfs.signing.mldsa65.v1"` key compromise, `"MRP\0"` cookie
return-routability, self-certifying `NodeId == H(pk)` key-substitution
resistance (plus the `R2` negative-control witness when the hash check is
omitted), and single-use invite authentication and burn-after-R1.
`proofs/stream.spthy` models `"MST1"` stream multiplexing (`PORT_NORMFS = 1`,
`PORT_WEB = 2`), proving per-stream and per-port data/reply authenticity and
isolation, role-parity collision freedom, tombstone duplicate-SYN rejection
(plus the negative-control witness when tombstones are omitted), and
post-close delivery blocking (`48 / 48` lemmas verified across all 6 theories).

## Running the checks

Everything is run by hand on a developer machine. Nothing here runs in CI:
the proof needs more compute than the CI runners have. Run `make test` and
`make smoke` before pushing a change to `src/` or `include/`, and
`make symbolic` after a change to `proofs/`.

Tools, with the versions last used:

| For | Tools |
|---|---|
| `make lib`, `make test` | a C11 compiler, CMake, Ninja, and the AWS-LC source that cargo downloads for `aws-lc-sys` (build Station once, or set `AWSLC_SRC`) |
| `make prove`, `make smoke` | Frama-C 32.1 with WP, Why3 1.8.2, Alt-Ergo 2.6.3, Z3 4.16.0, cvc5 1.3.4 |
| `make symbolic` | Tamarin 1.12.0 and Maude 3.5.1 on `PATH`, or `TAMARIN=/path/to/tamarin-prover` |

Frama-C, Why3 and Alt-Ergo install with `opam install frama-c alt-ergo`; Z3
and cvc5 come from the system packages or their release pages. After
installing or changing a prover, run `why3 config detect` once.

Tamarin and Maude are single binaries from their GitHub release pages
(`tamarin-prover/tamarin-prover` and `maude-lang/Maude`). Unpack them
anywhere, for example under `build/tools`, which git ignores, and put both
directories on `PATH` for the run:

```sh
PATH=$PWD/build/tools/tamarin:$PWD/build/tools/maude:$PATH make symbolic
```

| Command | What it does | Time on 24 cores |
|---|---|---|
| `make test` | Builds AWS-LC on first use, then runs the C tests | seconds |
| `make demo` | Runs the 3-peer roaming UDP mesh and the 3-process relay-to-direct UDP demo | 2 seconds |
| `make prove` | Proves every contract and the absence of runtime errors | about 40 minutes |
| `make smoke` | The same plus the vacuity checks; this is the one to run before a push | 40 to 60 minutes |
| `make prove WP_FCT=mesh_slot_open,mesh_session_open` | Proves only the named functions, for work in progress | a minute or two |
| `make symbolic` | Checks all 6 Tamarin models (`handshake`, `path`, `relay`, `lifecycle`, `enroll`, `stream`); needs about 16 GB of memory | about 7 minutes |

The run succeeds only if it ends with `Proved goals: N / N` and exit status
0. Settings, all overridable on the command line:

- `WP_PAR` (default 6): provers run in parallel. Raise it on an idle machine.
- `WP_TIMEOUT` (default 60): seconds per obligation. On a loaded machine an
  obligation can time out that passes otherwise; rerun with a larger value
  before changing code.
- `WP_PROVERS` (default `alt-ergo,z3,cvc5`).
- `TAMARIN_RTS` (default `-N8 -M16G`): threads and memory limit for Tamarin.

Temporary files go to `build/tmp`, not `/tmp`. `make clean` removes `build/`,
including the AWS-LC build.

## Limits of that evidence

- The proofs are not run in CI. They hold for the commit they were last run
  on by hand; the pull request states the figures for its head.
- The two kinds of proof are not connected. WP covers the C code against its
  contracts, which for the handshake are memory safety and the state it ends
  in; Tamarin covers an idealised protocol. That the C handshake follows the
  modelled protocol rests on review and the tests. Tamarin's cryptography is ideal and says nothing about
  ML-KEM or ML-DSA.
- The backend is trusted, not proved. The proofs assume it writes only what
  `crypto.h` states; whether it computes the right function rests on the
  library and the known-answer tests.
- Record AEAD (`mesh_crypto_aead_seal` / `mesh_crypto_aead_open`) runs on a
  stack `EVP_AEAD_CTX` with zero heap allocations; handshake signing and KEM
  primitives allocate per call and rebuild the ML-DSA key from the seed for
  each signature.
- Handshake objects are large (about 20 KiB each). The caller must call
  `mesh_initiator_wipe` or `mesh_responder_wipe` when an attempt ends;
  nothing is wiped automatically.
- Proofs use WP's typed memory model and hold for callers that meet the
  stated preconditions, including the separation of buffers.
- The replay window keeps one 8-byte slot per position (8 KiB per receive
  key) instead of a 128-byte bitmap. It was chosen because its correctness
  reduces to arithmetic the provers can discharge.
- An unauthenticated or stale M1 does not cancel a responder's pending
  attempt or disturb an M3 reassembly in progress. With `mesh_link_receive`
  alone, one link still has one reassembly buffer, so a sender with a cookie
  can hold it with a made-up M1 commitment for up to three seconds.
  `mesh_hub_receive` moves M1 reassembly into a shared pool capped at
  `per_path` entries per route; a sender that rotates source ports from one
  address gets distinct `path` encodings and can still fill the pool for up
  to three seconds per slot at the cost of cookies and the work budget.
- `node.failures` is a node-wide horizon on failed AEAD verifications across
  every link sharing the `mesh_node`, not a refilling bucket. Two peers that
  share an identical canonical `path` must not collide on `na` during
  concurrent handshakes.
- With one datagram in five lost, a single attempt often fails and the
  caller's next `mesh_link_connect` succeeds: a flight is sent four times at
  most, and side B resends only when it receives a whole duplicate flight.
- A link is about 73 KiB. Records are accepted from any route, while outgoing
  traffic stays on the validated `active_path` until a `PATH_CHALLENGE` to a
  new route gets its matching `PATH_RESPONSE` on that route (at most one live
  probe of four sends over three seconds at a time; an on-path wormhole that
  relays both directions can validate itself as a working route).
- `mesh_link_send` takes 15 to 1038 bytes and does not interpret them.
- The proofs for admission and the link cover memory safety and
  well-formedness. That a
  cookie is accepted only for its own path, and that a completed assembly
  equals the committed flight, rest on the tests and on the trusted HMAC and
  hash, not on a proof.
- `mesh_path_encode` checks the encoding, not the address class: rejecting
  unspecified, multicast and mapped addresses is left to the socket adapter.
- No object is thread-safe. The caller serialises access.
- The session rules implemented are the ones listed above. Key-permission
  leases, policy epochs and the durable sequence store are not implemented;
  the caller must reserve handshake sequence numbers durably.
- The DATA envelope is R1's inner-IP adapter kind. Station will need its own
  message adapter, which is outside the existing protocol models.

## Layout

```
include/mesh/mesh.h   interface and contracts
include/mesh/crypto.h the primitives the library calls
src/                  implementation and loop invariants
tests/                executable tests
tools/mesh-demo.c     multi-peer UDP mesh, relay and port migration demo
proofs/               Tamarin models
rust/                 safe Rust crate (`mesh`) and C/Rust FFI layout checks
build.rs              Cargo C11 build against workspace aws-lc-sys headers
```

Build output and every tool's temporary files stay under `build/`.
