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

**Status: early, not usable yet.** Two endpoints can run the handshake, switch
to the new session, rekey and exchange sealed records, but only when a test
hands the datagrams across. There is no socket, no retransmission or
fragment reassembly, no admission control and no discovery.

## What is implemented

`include/mesh/mesh.h` is the interface: plain C11 with no allocation and no
I/O. Cryptographic primitives are reached only through the functions of
`include/mesh/crypto.h`, implemented in `src/backend_awslc.c` on AWS-LC, the
library Station already links. `make awslc` builds it from the source cargo
downloaded for `aws-lc-sys`.

The signing key is a 32-byte ML-DSA-65 seed that the caller passes in; the
library does not store it and does not depend on NormFS for signing.

| Part | Contents |
|---|---|
| Bytes | Big-endian integers, bounded compare and copy |
| Canonical tuple | `E(x1..xn)` encode and schema-checked decode |
| Handshake datagrams | PROBE, COOKIE and FRAGMENT headers, fixed fragment geometry |
| Handshake flights | M1 to M4 encode and shape checks, transcript values, signed and MACed inputs |
| Records | The 66-byte record header (the AEAD associated data), nonce construction |
| DATA envelope | The 14-byte fragment header of an application message |
| Handshake | Identities and roles, and the four steps of each side up to a shared session id and root |
| Keys | `K(secret,label,context)` on HKDF-SHA-384, per-direction record keys and IVs |
| Sealed records | Seal and open with ChaCha20-Poly1305 over the record header |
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
- a session object stays well-formed through every call, the highest
  activated handshake sequence never decreases, and a rejected record changes
  no session role.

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
They run against AWS-LC 0.47.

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
  contracts, which for the handshake are memory safety and the state it ends
  in; Tamarin covers an idealised protocol. That the C handshake follows the
  modelled protocol rests on review and the tests. Tamarin's cryptography is ideal and says nothing about
  ML-KEM or ML-DSA.
- The backend is trusted, not proved. The proofs assume it writes only what
  `crypto.h` states; whether it computes the right function rests on the
  library and the known-answer tests.
- The backend allocates per call, and rebuilds the ML-DSA key from the seed
  for every signature.
- Handshake objects are large (about 20 KiB each) and are not wiped when an
  attempt is abandoned; the caller must do that.
- Proofs use WP's typed memory model and hold for callers that meet the
  stated preconditions, including the separation of buffers.
- The replay window keeps one 8-byte slot per position (8 KiB per receive
  key) instead of a 128-byte bitmap. It was chosen because its correctness
  reduces to arithmetic the provers can discharge.
- No object is thread-safe. The caller serialises access.
- The session rules implemented are the ones listed above. Path validation,
  key-permission leases, policy epochs and the durable sequence store are not
  implemented; the caller must reserve handshake sequence numbers durably.
- The DATA envelope is R1's inner-IP adapter kind. Station will need its own
  message adapter, which is outside the existing protocol models.

## Layout

```
include/mesh/mesh.h   interface and contracts
include/mesh/crypto.h the primitives the library calls
src/                  implementation and loop invariants
tests/                executable tests
proofs/               Tamarin models
```

Build output and every tool's temporary files stay under `build/`.
