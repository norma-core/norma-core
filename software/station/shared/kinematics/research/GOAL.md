# Goal: verified collision decisions

Prove the contracts of `nc_shapes_collide()` and every function it calls in
`../src/`, so that `NC_COLLISION_CLEAR` is returned only with a checked
separating projection bound.

This is one part of the whole-library proof. The solver, scene, and path
contracts are tracked in the [verification status table](../README.md#verification-status).

## Milestones

| # | Milestone | Done when | State |
| --- | --- | --- | --- |
| 1 | Simplex updates | `line`, `triangle`, `tetrahedron`, and their helpers pass the replay | ✅ Proved |
| 2 | Simplex dispatch | One contract covers the update for two, three, or four points | ✅ Proved |
| 3 | Search loop | Initialization, bounds, frames, and termination are proved for at most 64 iterations | ✅ Proved |
| 4 | Shape projection | `shape_projection_upper` is proved to bound the projection of every supported shape | ✅ Proved |
| 5 | Separation certificate | `separating_projection_certified` returns 1 only when the summed upper bounds are negative | ✅ Proved |
| 6 | Pair decision | `nc_shapes_collide` is proved, and `CLEAR` implies the milestone 5 certificate | ✅ Proved |
| 7 | Link to geometry | The C certificate supplies the premises of `math/CollisionCertificate.lean` | ✅ Proved and audited |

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
5. The other research checks in the CI workflow still pass.
6. The README states what the contract covers and what it leaves open.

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

### 2026-12-08: shape projection and separation certificate

- An earlier unpublished draft already split projection by shape. Isolating the Gram
  inequality in ghost helpers and unfolding one definition at a time closed its
  remaining goals.
- The executed arithmetic changed. The dot-product rounding allowance is now the
  constant 1.5e-14, and the contract proves that it covers the three column errors.
  Vertex bounds come from shape validation, not from a second check. All 400,000
  randomized pair decisions match the previous code.
- WP smoke tests found no contradictory assumptions in the eight functions tested.
  They reported three unreachable defensive exits, which stay in the code. A property
  filter silently skips smoke tests, so check that the report contains them.
- The first full replay failed. A new global square-root lemma slowed
  `repeats_simplex_point` from 5 to about 100 seconds and made it unreliable. The
  projection proofs did not need the lemma, so it is gone. Every global lemma is
  visible to later proofs: avoid them, and always replay the earlier functions.
- Some search goals needed 11 to 13 seconds of a 15-second limit. They now have 60.
- `acceptance_row_inner` moved to the shared header. Two C and Lean correspondence
  checks read it from the old file and failed. Run every candidate check in the CI
  workflow before a commit, not only the projection replay.
- Milestone 6 is next. Its open goals are memory frames across the search call.

### 2026-12-08: pair decision and link to geometry

- The search loop already preserved the shapes and poses, but its contract did not
  return that fact. Returning it removed every shape frame goal from the caller.
  Strengthen the callee before proving the same frame twice.
- The local buffers belong to a thin wrapper. `decide_collision_pair` receives them as
  pointers, which kept its frame goals simple.
- `decide_collision_pair` first passed with an unproved lemma in scope. A function
  result does not count until every lemma it can use is checked.
- The first full replay failed on nine goals in `step_collision_search`. WP gives every
  top-level lemma to every proof, even a proof earlier in the file. Six new pose lemmas
  caused the failures, and longer limits did not help. The lemmas now sit in a block that
  only proofs using `pose_transferred` load. After adding a lemma, replay every function.
- The public contract does not repeat memory validity after the call. Callers already
  supply it as a precondition.
- C and Lean meet in a textual audit, `check_collision_math_interface.py`. The mapping
  from shape kinds to Lean constructors is reviewed by hand, not proved.
- This goal is complete for the experimental candidate. It assumes the Frama-C
  binary64 model and the documented input conditions. Scene decisions, reported
  contact, the solver, and the maintained `src/` core are outside it.

### 2026-12-08: one implementation

- The candidate replaced the maintained `src/`, and `candidate/` was removed. The
  proofs now run on the code that Station builds. Station does not build
  `nc_collision.c` yet.
- The solver changed as well. Its answers and timing were compared with the previous
  solver before the change; see the README. The complete solver is still unproved.

### 2026-12-08: scene decision

- `nc_scene_check` now has a contract. `CLEAR` means that each listed pair has a
  separation certificate for shapes placed on the links returned by the same call.
  `clear_scene_disjoint` in Lean turns this into disjoint ideal shapes.
- The earlier pair contract excluded this caller, which keeps both poses inside the
  collision workspace. Check a contract against its real callers before relying on it.
- Frame goals were first attempted per field and mostly timed out. One predicate for
  "memory outside the buffers is unchanged" closed them within seconds.
- WP loads the lemmas of a block only when a goal mentions one of its predicates. A
  missing lemma looks the same as a hard goal, so print the goal first.
- WP lost the initialization of struct return values. Plain outputs avoid this. The
  allowances now pass through the simplex scratch buffer, which keeps stack use
  unchanged.
- A negative control was first accepted because it named a property that the mutation
  did not affect. Choose the property that carries the removed fact.
- Still open: replaying the FK and error-budget proofs on the current source,
  `nc_ik_solve_clear`, `nc_motion_check`, and motion between configurations.

### 2026-12-09: certified motion check

- An audit found motions that `nc_motion_check` reported clear although the shapes
  touched. Two were limits of sampling and of fixed rounding allowances. The third was a
  bug: a pair that started in contact could pass through and leave on the far side.
- The check now accepts an interval only if a certified gap exceeds a bound on the travel.
  `MotionCertificate.lean` proves this method. The C code is tested but not proved.
- State the theorem before optimising the code. The old check compared well with dense
  sampling in tests, but no useful statement about it was true.
- The prototype skipped pairs without relative motion by testing the travel bound for
  zero. Outward rounding never returns zero, so that test never succeeded.
- Two tests that protect each other hide mutations: shortening the step and checking the
  interval each block an unsafe motion alone. Remove both to test either.

### 2026-12-09: FK replay, goal choice, memory

- `check_fk_budget.py` replays `nc_fk`, `nc_geometry_pose_budget` and the 41 functions
  they reach: 4,183 goals and 155 lemmas. Several goals need 20 to 25 seconds, so its
  limits are 60 seconds.
- `Wp.lemma` can cite a `check lemma` proved in the same run, even in a circle. The
  gate reads the saved proof scripts and fails on such a citation.
- `check_clear.py` proves the choice among solved poses in `nc_ik_solve_clear`. The
  function needs contracts for `nc_ik_solve` and `nc_motion_check` before it can be
  proved. `solver-proof-plan.md` holds the plan for the solver.
- One prover run without a memory limit grew to 19 GB and the kernel killed the whole
  session. Every run now has a 6 GB limit. A run that reaches it needs a narrower goal.
- A queue in front of the prover made gate scripts fail, because their time limits
  include the wait. Limit memory per run instead of queueing.
- `check_motion.py` replays the helpers of `nc_motion_check`: 955 goals. A control that
  selected a postcondition was wrongly accepted, because WP derives the postcondition
  from the loop invariant even when the loop body is wrong. Aim such a control at the
  invariant.
- Gappa exceeds the 6 GB limit on the rounding goals of `bound_travel`; Alt-Ergo proves
  the same steps.
- `proof/check.py --scope foundation` fails locally on the source from before this work
  (`8d8e7ab`) and after it: the lemma `acceptance_pose_domain_frame` times out in
  Alt-Ergo 2.6.3, Z3 4.16.0 and CVC5 1.3.4 at 150 seconds, and the lemma run then
  exceeds 16 GB. CI installs another Z3. Whether CI proves the lemma is not known.
