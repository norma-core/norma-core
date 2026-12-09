# mesh

NormaCore's secure peer-to-peer link. Its first layer, the only one started,
is an authenticated, encrypted session between two endpoints that already know each other's public signing
key. It is meant for every endpoint that talks to a station directly: another
station, the cockpit, or the cloud. Finding peers, exchanging keys and relaying
packets are a second layer of this library, not written yet; the session
layer never learns a key from the network.

The protocol is the R1 signed-KEM session profile: a four-flight handshake
(ML-KEM-768, ML-DSA-65), ChaCha20-Poly1305 records, and rekeying by replacing
the whole session with a freshly authenticated one.

**Status: early, not usable yet.** Only the crypto-free core below exists.
There is no handshake, no key schedule, no session state machine and no
socket. Nothing here protects traffic.

## What is implemented

`include/mesh/mesh.h` is the whole interface. It is plain C11 with no
allocation, no I/O and no dependencies.

| Part | Contents |
|---|---|
| Bytes | Big-endian integers, bounded compare and copy |
| Canonical tuple | `E(x1..xn)` encode and schema-checked decode |
| Handshake datagrams | PROBE, COOKIE and FRAGMENT headers, fixed fragment geometry |
| Handshake flights | M1 to M4 encode and shape checks, transcript values, signed and MACed inputs |
| Records | The 66-byte record header (the AEAD associated data), nonce construction |
| DATA envelope | The 14-byte fragment header of an application message |
| Replay window | Accept each record number at most once within the last 1,024 |
| Counters | Send-number allocation, failed-verification budgets |

Decoding is syntax only. A decoded message has not been authenticated, has not
passed replay, and authorises nothing.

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
- counters never exceed their limits and never wrap.

`make smoke` adds WP's smoke tests, which look for
contradictory preconditions and unreachable code, so that a contract cannot be
proved by being unsatisfiable.

**Symbolic model (`make symbolic`).** `proofs/handshake.spthy` models the
four-flight handshake in Tamarin for any number of endpoints and concurrent
runs, against a network attacker who can also reveal signing keys, ephemeral
secrets and session roots. Proved: each side authenticates the other, the
initiator gets key confirmation, a responder completes a session once, and the
session root stays secret even if both signing keys leak later. Three
negative controls show the attacker does win when the excluded secrets are
given away. The model leaves out sequence numbers, retransmission, cookies,
fragmentation and everything after the handshake.

## Limits of that evidence

- The two kinds of proof are not connected. WP covers the C code against its
  contracts; Tamarin covers an idealised protocol whose handshake is not
  implemented yet. Tamarin's cryptography is ideal and says nothing about
  ML-KEM or ML-DSA.
- There are no executable tests yet. The contracts are the only check.
- Proofs use WP's typed memory model and hold for callers that meet the
  stated preconditions, including the separation of buffers.
- The replay window keeps one 8-byte slot per position (8 KiB per receive
  key) instead of a 128-byte bitmap. It was chosen because its correctness
  reduces to arithmetic the provers can discharge.
- Replay and counter objects are not thread-safe. The caller serialises access.
- The DATA envelope is R1's inner-IP adapter kind. Station will need its own
  message adapter, which is outside the existing protocol models.

## Layout

```
include/mesh/mesh.h   interface and contracts
src/                  implementation and loop invariants
proofs/               Tamarin models
```

Build output and every tool's temporary files stay under `build/`.
