# Goal: verified collision decisions in the experimental candidate

Prove the contracts of `nc_shapes_collide()` and every function it calls in
`candidate/src/`, so that `NC_COLLISION_CLEAR` is returned only with a checked
separating projection bound.

This is one part of the whole-library proof. The solver, scene, and path
contracts are tracked in the [verification status table](../README.md#verification-status).

## Milestones

| # | Milestone | Done when | State |
| --- | --- | --- | --- |
| 1 | Simplex updates | `line`, `triangle`, `tetrahedron`, and their helpers pass the replay | ✅ Proved |
| 2 | Simplex dispatch | One contract covers the update for two, three, or four points | ✅ Proved |
| 3 | Search loop | Initialization, bounds, frames, and termination are proved for at most 64 iterations | ✅ Proved |
| 4 | Shape projection | `shape_projection_upper` is proved to bound the projection of every supported shape | Open |
| 5 | Separation certificate | `separating_projection_certified` returns 1 only when the summed upper bounds are negative | Open |
| 6 | Pair decision | `nc_shapes_collide` is proved, and `CLEAR` implies the milestone 5 certificate | Open |
| 7 | Link to geometry | The C certificate supplies the premises of `math/CollisionCertificate.lean` | Open |

Reported contact (`NC_COLLISION_HIT`) is a rounded search result. Proving that it
implies ideal overlap is outside this goal.

## Acceptance for each milestone

1. Every obligation of each new or changed function is valid in
   `check_projection_arithmetic.py`, with Gappa configured as in CI. All earlier
   functions in the replay still pass.
2. No new axioms, `admit`, or assumed lemmas. A lemma used by a proof is itself
   checked in the replay.
3. A deliberate mutation of the new code or contract is rejected by the replay.
4. If executed C changed: simplex results match the previous commit bit for bit,
   native tests pass with GCC and Clang, Clang sanitizers pass, and the stack
   bound stays within 8 KiB.
5. The README states what the contract covers and what it leaves open.

Commit each milestone when it meets these conditions. Do not weaken a contract
to close a proof without recording the change below.

## Reflection log

After each milestone, or when an approach stalls, record what worked, what is
still unproved, and whether the next milestone is still the right one.

### 2026-12-07: simplex updates

- The open `triangle` goals were mostly memory frames across calls that write
  local arrays. Moving the arithmetic into `plan_triangle`, which returns only
  scalars, closed them. Prefer this to adding frame assertions.
- Assert pointer validity right after the last local array is declared. Later
  uses then match that fact directly.
- The update contracts cover storage, bounds, and the retained newest point.
  They do not state that the direction points toward the origin. Milestone 6
  does not need that property, because `CLEAR` rests on the separate certificate.
- Clang's summed stack bound is 7,952 of 8,192 bytes after the dispatch helper.
  New helpers must stay small.
- The first full replay failed because tactic search on the mutated `tetrahedron`
  exceeded its time limit. A timeout is not a rejection. The new controls use only
  the solvers, and the unchanged source must pass with the same settings.

### 2026-12-08: search loop

- Two goals failed because contracts were incomplete. The search did not require
  the point count to be separate from poses and mesh vertices. The simplex updates
  did not state that the count stays initialized. Check the contract before tuning
  a strategy.
- WP stops tactics at depth 5 by default, so some goals never reached a solver
  fully unfolded. Z3 reports "failed" when it exceeds the memory limit. A frame
  predicate over every address caused that.
- For calls with several writes, prove that each operand cell is unchanged with
  `Wp.havoc`, then apply a transfer lemma. The lemma does not expose the write terms.
- `collision_seed_support` is gone. Its two writes are now separate statements, and
  each has a simple frame. Clang's stack bound fell to 7,936 bytes.
- Milestone 4 is next. It carries the soundness of `CLEAR`. The search only
  proposes a direction, so its remaining gaps cannot cause a false `CLEAR`.
