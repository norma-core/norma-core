# mesh

Layer 1 of NormaCore's secure peer-to-peer link: an authenticated, encrypted
session between two endpoints that already know each other's public signing
key. It is meant for every endpoint that talks to a station directly: another
station, the cockpit, or the cloud. Finding peers, exchanging keys and relaying
packets belong to a separate discovery layer; this one never learns a key from
the network.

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
- field checks are equivalences, so both acceptance and rejection are specified;
- the replay window refines a set of accepted numbers: a number is rejected
  exactly when it is at or above the limit, already accepted, or below the
  window; accepting a number adds it and nothing else; a number leaves the set
  only by falling out of the window; a rejection changes nothing;
- counters never exceed their limits and never wrap.

`make smoke` adds WP's smoke tests, which look for
contradictory preconditions and unreachable code, so that a contract cannot be
proved by being unsatisfiable.

## Limits of that evidence

- The proofs cover this C code against its own contracts. Nothing yet connects
  it to a symbolic model of the protocol; that is planned alongside the
  handshake.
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
```

Build output and every tool's temporary files stay under `build/`.
