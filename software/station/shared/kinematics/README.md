# 🤖 Kinematics

An allocation-free C99 core for forward kinematics, inverse kinematics, collision
queries, and sampled joint-space path checks. It is intended for embedding in
Station and is currently an experimental standalone library.

🚧 **Full-core formal verification is incomplete.** See the
[verification status table](#verification-status) below. The audit of
2026-12-05 is recorded in [research/status.json](research/status.json); it
predates the solver proof, so where the two differ the table is newer.

[🤝 Using the solver](#using-the-solver) · [⚡ Performance](#measured-ik-performance) · [🛠️ Build and test](#build-and-test) ·
[🧭 Geometry and paths](#geometry-and-paths) · [🔬 Proof status](#verification-status)

<a id="using-the-solver"></a>

## 🤝 Using the solver

For AI agents and people deciding how to call this code. There are two ways in, and
most callers want the first.

| You want | Use | Read |
| --- | --- | --- |
| Joint positions for a built-in robot, from any process or machine | Station's queues | [station_py README](../station_py/README.md) |
| The solver inside your own C or Rust program, with your own model | This library | The rest of this file |

**Through Station.** Station loads the built-in URDFs, owns the collision shapes
and answers `STC_KINEMATICS_COMMAND` commands with one result each. You send a
target and get joints back; you do not build models or scenes. The messages are in
[kinematics.proto](../../../../protobufs/station/kinematics.proto), and the
[Station README](../../bin/station/README.md#inverse-kinematics-queues) describes
the queues.

**Directly from C.** Pick the entry point by what must be guaranteed:

| Function | Header | Returns a solution that |
| --- | --- | --- |
| `nc_ik_solve` | [nc_ik.h](include/nc_ik.h) | Reaches the target within the tolerances. No collision check |
| `nc_ik_solve_clear` | [nc_clear.h](include/nc_clear.h) | Also passes `nc_scene_check` for the pairs you list, chosen from up to 11 seeds |
| `nc_ik_solve_clear` with `motion_model` and `start` | [nc_clear.h](include/nc_clear.h) | Also has a straight joint-space motion from `start` that `nc_motion_check` certifies clear |

Rules that callers get wrong:

- **You supply everything.** The library has no URDF parser, no shapes and no pair
  list of its own. Fold fixed joints into origins, reduce mimic joints, and list
  every pair you want checked. Pairs you leave out are not checked.
- **A status is the only result.** Read joints only after `NC_IK_CONVERGED` or
  `NC_CLEAR_FOUND`. `NC_IK_NO_CONVERGENCE` does not prove a target unreachable, and
  an indeterminate collision status is not clearance.
- **`CLEAR` covers the listed pairs at that configuration, or along that one
  motion.** The motion is the straight line in joint space with all joints moving
  in proportion. Another trajectory between the same endpoints is not covered.
- **The motion model may differ from the solving model.** Station widens its joint
  limits to include a measured start that lies just outside the limits used for
  solutions.
- **Workspaces are scratch memory, one per thread.** `nc_clear_workspace` is
  large; allocate it on the heap or statically, not on a small stack.
- **The tip is part of the model.** To solve for a tool point, compose the offset
  into `model.tip`. Collision shapes do not depend on it.

[kinematics.rs](../../bin/station/src/kinematics.rs) in Station is a complete
caller: it builds models from URDF, sets up the scene and pairs, and calls all
three variants.

Which of these guarantees are proved, and which are only tested, is in the
[verification status table](#verification-status). In short: `nc_ik_solve` has a
proved contract for what `NC_IK_CONVERGED` means. `nc_ik_solve_clear` has one for
`NC_CLEAR_FOUND` when no start is given. `nc_motion_check`, and with it the
motion variant of `nc_ik_solve_clear`, is tested but has no proved contract yet.

<a id="measured-ik-performance"></a>

## ⚡ Measured IK performance

### One solve

`nc_ik_solve()` with default options, as Station calls it. Each row has 3,000 random
reachable full-pose targets. The seed is the zero configuration, clamped to the joint
limits. "Previous" is the solver that this version replaced on 2026-12-08.

| Robot | Converged | Median (previous) | p95 (previous) | p99 (previous) |
| --- | ---: | ---: | ---: | ---: |
| ElRobot follower, 7 joints | 77.6% | 8.9 µs (11.8) | **37.6 µs** (88.3) | 58.0 µs (202.1) |
| NC lamp, 5 joints | 82.8% | 4.0 µs (4.6) | **15.7 µs** (38.2) | 20.5 µs (47.6) |
| SO-101 follower, 5 joints | 84.6% | 5.2 µs (6.3) | **19.9 µs** (46.4) | 24.8 µs (58.0) |

Each query counts its fastest of five repeats, on one pinned CPU of the host below,
with GCC `-O3` and no LTO. From a nearby seed, every target converged with p95 at most
2.2 µs. A single seed does not reach every target; a failed solve does not mean that the
target is unreachable.

Over 600,000 queries on the five built-in Station robots, both solvers returned the
same status except for two targets that only the new solver reached. Joint values
agreed within 3e-7. An independent FK confirmed the tolerances and joint limits of
every converged result. Results of 400,000 pair and scene collision queries were
identical.

### Batch of seeds

The batch solver in [nc_batch.h](include/nc_batch.h) was measured at commit `aaf914b` on
2026-12-05 using the ElRobot seven-joint arm. Station does not use it. Each of the two
runs had seven interleaved rounds.

| Query | Median | p95 | p99 |
| --- | ---: | ---: | ---: |
| Nearby pose, one seed | 1.64–1.78 µs | **2.28–2.88 µs** | 3.55–3.71 µs |
| Full query, all 11 seeds plus conditional recovery | 60.31–65.54 µs | **89.57–104.69 µs** | 331.89–419.02 µs |

Each range gives the two runs' statistics. Each round used the same 100
nearby-pose queries for the one-seed measurement and 300 full queries split
equally among nearby, cold-start, and near-limit cases. Native timing covers
solver work and batch-state initialization. With the prepared Python/FFI call
and shared ranking included, p95 was **18.29–29.44 µs**
for a nearby pose and **401.36–642.61 µs** for a full query.

The table includes all queries, including failures. The solver accepted 100/100
nearby queries and 299/300 full queries in each round. Every accepted output
passed independent FK, joint-limit, **3 mm position / 2° orientation** checks.
Successful full queries had native p95 **88.58–103.33 µs**. The one unsolved
case, repeated seven times per run, had p95 **471.69–637.49 µs**.

Host: AMD Ryzen AI 9 HX 370, x86-64 Linux, GCC 16.2.1, with `-O3 -flto
-fno-semantic-interposition -fno-fast-math -ffp-contract=off`. Runs used CPU 0 with
low observed host load and idle proof processes. CPU scheduling and frequency
could vary between rounds. The default Makefile uses `-O2`. The measured
library SHA-256 is
`8e74298cdb2eb98a5a3940cdba642160dec033142b47c0ce2f07b895e0139788`.

These measurements cover local IK workloads. Collision checks, complete motion
paths, and Station integration require separate measurements.

## 🗂️ Layout

| Path | Contents |
| --- | --- |
| [include/nc_ik.h](include/nc_ik.h) | Public API, types, ownership rules, and status semantics |
| [include/nc_batch.h](include/nc_batch.h) | Experimental solver for several seeds |
| `src/` | Implementation and C proof annotations |
| `tests/` | Native kinematics, geometry, invalid-input, and path regressions |
| `proof/` | Frama-C/WP gates, resource checks, and trusted assumptions |
| `proof/math/` | Lean geometry and error-bound proofs, with pinned toolchain metadata |
| `research/math/` | Additional trigonometric, motion, FK, and acceptance theorems |
| `research/strategies/` | Frama-C/WP strategies used by the C proofs |

<a id="build-and-test"></a>

## 🛠️ Build and test

Run these commands from the repository root. Native builds require a C99 compiler,
Make, an archiver, and the platform math library. Resource checks use Python 3;
the formatting check uses `clang-format`.

```sh
make -C software/station/shared/kinematics all test resources format-check
make -C software/station/shared/kinematics CC=clang sanitize
```

The static and shared libraries are written to `target/ik-c/`. The `test` target
links the ABI smoke test against the static library and checks its public type
layout against `tests/abi_lp64.txt`. The current milestone covers x86-64
Linux. CI checks the build, public ABI, native tests, sanitizers, and resource
bounds with GCC and Clang.

Check the vector arithmetic against 6,324 deterministic high-precision cases:

```sh
python3 software/station/shared/kinematics/research/check_norm_contracts.py \
  --library target/ik-c/libnc_ik.so
```

This standard-library-only Python check covers subnormals, cancellation, the old
input range, and the wider internal search range. It also runs in each native CI
matrix job. It tests numerical bounds; it does not measure solver latency.

CI audits allocation symbols, the call graph, and compiler-reported stack bounds. The
GCC build uses the longest path in the emitted call graph. The Clang build uses the
longest path in the source call graph. The 8 KiB bound excludes external library stack.

Compile without fast-math or floating-point contraction. The supplied Makefiles
set `-fno-fast-math -ffp-contract=off`.

## 🧩 Model and memory ownership

- A model is an independent serial chain with 1–16 active joints. Revolute and
  prismatic joints are supported, including mixed chains.
- The caller supplies parsed model data. There is no URDF parser in this library.
  Fold fixed joints into the following joint's `origin` or the final `tip`, and
  reduce coupled or mimic joints before constructing `nc_model`.
- Use radians for revolute joints and metres for translations and prismatic
  joints. Rotation matrices use row-major storage.
- Joint axes must be near unit length. FK normalizes accepted axes before use.
  An accepted near-orthogonal pose matrix represents its closest proper rotation;
  acceptance budgets account for the difference from that rigid interpretation.
- Callers own models, geometry, full-capacity joint arrays, result objects, and
  workspaces. Mutable workspaces and outputs must not overlap inputs or each other.
  Use separate workspaces for concurrent queries and keep query inputs immutable.
- The core does not allocate, recurse, create threads, or use variable-length
  arrays or mutable global state. It uses caller storage and bounded stack locals.

Inputs must satisfy the finite domains and object extents documented in
[nc_ik.h](include/nc_ik.h) and the C contracts. Numerical guarantees require IEEE
binary64 with round-to-nearest/ties-to-even and gradual underflow. The library's
`sqrt`, `sin`, and `cos` assumptions are detailed in
[src/nc_libm.h](src/nc_libm.h) and [proof/trusted-base.json](proof/trusted-base.json).
Those platform assumptions are not proofs of a particular system's math library.

## 💻 Minimal IK example

This example solves a one-joint prismatic chain. Save it as `example.c` in the
repository root after building the library.

```c
#include "nc_ik.h"

int main(void) {
    nc_model model = {0};
    nc_pose target;
    nc_ik_options options;
    nc_ik_workspace workspace;
    nc_ik_result result;
    double seed[NC_IK_MAX_DOF] = {0};

    model.count = 1;
    nc_pose_identity(&model.tip);
    nc_pose_identity(&model.joints[0].origin);
    model.joints[0].kind = NC_PRISMATIC;
    model.joints[0].axis[0] = 1.0;
    model.joints[0].lower = -1.0;
    model.joints[0].upper = 1.0;

    nc_pose_identity(&target);
    target.p[0] = 0.25;
    nc_ik_options_default(&options);

    nc_ik_status status = nc_ik_solve(
        &model, &target, seed, &options, &workspace, &result);
    return status == NC_IK_CONVERGED ? 0 : 1;
}
```

```sh
cc -std=c99 -Isoftware/station/shared/kinematics/include \
  example.c target/ik-c/libnc_ik.a -lm -o target/ik-c/example
./target/ik-c/example
```

`nc_fk()` writes the computed link poses and endpoint into the supplied workspace.
`nc_ik_options_default()` initializes iteration limits, tolerances, damping, and
step sizes; callers can then adjust the options for their application.

| IK status | Meaning |
| --- | --- |
| `NC_IK_CONVERGED` | The returned pose meets the acceptance bounds under the documented numerical assumptions. This does not certify a collision-free configuration or path. |
| `NC_IK_NO_CONVERGENCE` | Search did not establish an acceptable solution, including insufficient numerical certainty. It does not prove that the target is unreachable. |
| `NC_IK_INVALID` | An input failed validation. |
| `NC_IK_NUMERIC` | A numerical failure prevented a successful solve. |

The experimental batch solver permits internal search configurations outside joint
limits. Returned successful configurations still undergo limit and pose checks.

<a id="geometry-and-paths"></a>

## 🧭 Geometry and paths

Supported shapes are spheres, capsules, boxes, cylinders, and convex hulls of
caller-owned vertices. Triangle-mesh fields reserve an extension point; mesh
queries currently return `NC_COLLISION_UNSUPPORTED`. The shape validator accepts
coordinates in `[-1e6, 1e6]`, radii and half-extents in `[0, 1e6]`, and convex
hulls with 1 to 65,536 vertices.

`nc_shapes_collide()` checks a pair at supplied world transforms.
`nc_scene_check()` checks the caller's explicit pair list, including any desired
self-collision and world-obstacle pairs. A shape's `link` is a joint/link index,
or `-1` for world geometry. The library does not automatically generate pairs or
decide which adjacent-link contacts to exclude.

A `CLEAR` pair requires a separating projection bound that accounts for the
implemented numerical uncertainty. Unsupported inputs, exhausted geometric
budgets, or insufficient separation certainty must be handled through the returned
status; they are not clearance results. Scene queries also propagate FK and local
transform allowances for attached geometry. Complete verification of this logic
and its callers remains unfinished.

`nc_path_check()` samples joint-space interpolation and checks both endpoints,
including any initial contact. The planner doubles the number of intervals until
the rounded per-joint spacing meets the supplied limits or the budget runs out.
The spacing check uses binary64 arithmetic. The computed sample coordinates also
round individually.

**Clear samples do not certify the intervals between them.** With any collision
pairs, the current checker returns `NC_PATH_INDETERMINATE` when all samples are
clear. `NC_PATH_CLEAR` is currently possible only for a valid scene with an empty
pair list, meaning the caller requested no collision restrictions. A detected
contact returns `NC_PATH_BLOCKED`; insufficient sampling budget returns
`NC_PATH_BUDGET`. When zero samples ran, the result records
`collision = NC_COLLISION_INDETERMINATE`.

## 🔬 Formal verification

<a id="verification-status"></a>

### 🚦 Verification status

**Audited snapshot: 2026-12-05; the solver, collision-filtered IK and motion
check rows were updated on 2026-12-23, after every Frama-C/WP replay was run again on a corrected prover (see [the prover defect](#prover-defect)).** ✅ means the listed component's contracts are
proved under their stated assumptions. It does not mean the whole library is
verified. 🟡 means partial or conditional coverage; 🚧 means work in progress;
⬜ means the required proof is still missing; 📌 marks a trusted assumption.

| Area | State | What this means |
| --- | --- | --- |
| **Whole library** | 🔴 **Incomplete** | Full verification requires every shipped C function and its callers. That gate is not satisfied. |
| Vector dot product and norm | ✅ Extended ranges proved | **2 functions / 63 obligations** cover larger finite search inputs and a lower bound for nonzero norms; **29 compatibility obligations** retain the previous caller guarantees. Executable code is unchanged. |
| Rotation-error calculation | ✅ Component proved | **4 functions / 1,229 obligations**, including **1,123** for the rotation helper, establish finite execution, output validation, and memory effects under [explicit math-library assumptions](research/search-math-assumptions.json). Ideal rotation-logarithm accuracy and complete solver acceptance remain outside this component. |
| Forward kinematics | ✅ Component proved | **35 functions / 3,363 obligations**, including **507** for the forward pass and **127** for the public entry point. A successful call guarantees that the recorded links and tool pose match the computed binary64 transforms. See the [proof scope and assumptions](research/fk-proof-scope.json). |
| Copying the FK trace to a result | ✅ Helper proved | **1 proof-only helper / 2 obligations** show that equal joint values preserve the FK trace. `nc_ik_solve` now uses it for its converged result; see the solver row. |
| Preserving model validity | ✅ Mathematical rule proved | **1 new theorem**, using two previously proved rules, shows that unchanged model values retain their validation guarantees. The solver proof shows that `nc_ik_solve` leaves the model unchanged. |
| Workspace ranges and input separation | ✅ Rules proved | **6 theorems** establish equivalent array write ranges and separation of target-pose values from FK outputs. The updated FK contracts passed, and the solver proof uses them. |
| Geometry error-budget calculation | ✅ Component proved | **15 functions / 972 obligations** establish the budget updates actually executed for each origin, joint motion, and local transform. |
| Geometry, FK, and acceptance mathematics | ✅ Theorems proved | **133 Lean theorems**, including dependencies, pass kernel checking. They include conditional chain bounds and the final position/angle theorem in [AcceptanceTrace.lean](research/math/AcceptanceTrace.lean). |
| Applying FK error bounds at call sites | 🟡 Proved for `nc_ik_solve` and `nc_ik_solve_fast` | The mathematics requires matching FK/budget traces and validated inputs. `nc_ik_solve` and `nc_ik_solve_fast` are proved to supply them for a converged result. The batch entry points are not proved to. |
| Acceptance error-bound calculation | ✅ Component proved | **28 functions / 1,718 obligations**, including **819** for the acceptance function, establish its executed trace and returned-bound contracts. The conditional position/angle theorem is linked to that C witness. |
| Moving the acceptance trace to the result | ✅ Rules proved | **5 theorems** show that the validated error bounds carry over when the solver returns the same joint values and preserves the model and poses. `nc_ik_solve` is proved to establish those premises. See the [proof scope](research/acceptance-trace-transport.json). |
| Validator output and acceptance input | ✅ Rules proved | Validated target poses, joint origins, and tool transforms meet the error-bound routine’s numeric domain. A local replay checks these rules, the acceptance trace transfer, and their dependencies. |
| Final IK pose acceptance (`nc_ik_solve`) | ✅ Contract proved | When `nc_ik_solve` returns `NC_IK_CONVERGED`, the returned joints are finite and within the model's limits, the reported errors are within the tolerances, and an FK trace and acceptance trace exist for exactly the returned joint values with the reported errors as their bounds. The Lean theorem in [AcceptanceTrace.lean](research/math/AcceptanceTrace.lean) turns that trace into a bound on the ideal pose error. The C and Lean statements are tied by a [source comparison](research/check_acceptance_math_interface.py), which is a checked correspondence and not one proof across both tools. |
| Solver search, statuses, and joint limits | 🟡 `nc_ik_solve`, `nc_ik_solve_fast` and the batch contracts proved; batch counts open | **18,905 obligations** in 185 functions and 93 lemma stages cover `nc_ik_solve`, the per-seed fast solver `nc_ik_solve_fast` that the batch functions call, and everything they call: memory, initialization, finite arithmetic, termination, and the meaning of `NC_IK_CONVERGED` above, which `nc_ik_solve_fast` gives for the options it is passed. Both public functions are also proved to leave their inputs unchanged, to return an initialized result on every status, and to report finite errors and an iteration count within the options' limit. The [replay](research/check_solver.py) rejects 68 broken versions; it takes about thirteen hours on a shared machine. `NC_IK_NO_CONVERGENCE` claims nothing about reachability. The batch functions are not roots of this replay and no function it proves calls them; their contracts have a separate replay, [check_batch.py](research/check_batch.py): **2,533 obligations** in 22 functions and the 53 lemma stages they use, 62 broken versions rejected, about six hours. For a call that does not return `NC_IK_INVALID` it proves that every slot it reports `NC_IK_CONVERGED` carries `nc_ik_solve`'s converged result for the batch's target and options, that a `NC_IK_CONVERGED` return has at least one such slot, and that `nc_ik_batch_continue` consumes every pending bit and leaves the other slots as they were. It does not prove that `*recovered` equals the number of recovered slots (only that it is at most `count`), nor what `NC_IK_NUMERIC` and `NC_IK_NO_CONVERGENCE` say about the slots. Those contracts keep an untouched result slot by the real value and finiteness of each double, not by its bit pattern: they do not fix the sign of a zero or a NaN payload. |
| Shape validation | ✅ Helper contract proved | **269 obligations** cover shape bounds, initialized vertex access, and rejection of unsupported meshes. The [scope](research/shape-validation.json) records the verified pose and vector dependencies. |
| Shape poses from world and link transforms | ✅ Helper contract proved | **77 obligations** cover world-pose copies and link-attached binary64 composition. Public FK also proves finite cached link bounds for the scene caller. See the [proof scope](research/shape-transform.json). |
| Collision projection arithmetic | ✅ Helpers proved | **136 obligations** cover signed upper addition, bounded dot-product error, and conservative padded projections. The dot product also has an exact binary64 evaluation contract. [replay](research/check_projection_arithmetic.py) checks all 34 dot obligations and rejects a wrong-component mutation. |
| Support-direction arithmetic | ✅ Helper proved | The scalar column dot product specifies the exact binary64 rounding and operation order. The [replay](research/check_projection_arithmetic.py) checks initialization and bounds when assembling the rotated direction. |
| Box support point and curved radial offset | ✅ Helpers proved | **146 reported obligations** cover the selected and bounded local box vertex, the guarded binary64 radial offset and the cylinder norm rounding bound. The [cylinder local support-point replay](research/check_projection_arithmetic.py) also checks **57** obligations, the **9** component-bound obligations and their real-arithmetic lemma. Full path verification remains open. |
| Sphere and capsule local offsets | ✅ Helpers proved | **65 obligations** cover the bounds on the three active norm components and the local support point for an already selected center or endpoint. |
| Local support-point selection | ✅ Helpers proved | **169 obligations** cover capability dispatch, initialized and bounded local points, and capsule endpoint choice using rounded dot scores. |
| World-space support point | ✅ Wrapper proved | **155 obligations** cover support-point computation from a validated shape and bounded pose components. The proof covers finite arithmetic, output initialization, and preservation of finite values and initialized storage outside the output. The scalar world transform specifies the binary64 operation order with contraction disabled. Read-only shape and pose inputs may share storage. The replay rejects a mutation that omits an output coordinate. |
| Support-vector subtraction | ✅ Helper proved | **25 obligations** cover initialized output, the round-to-nearest binary64 difference, and the bounds used by the paired support check. |
| Convex support vertex selection | ✅ Helper contract proved | **91 obligations** cover the maximum rounded dot score, vertex access, and the prefix rule. Clearance requires its own projection certificate. [replay](research/check_projection_arithmetic.py) rejects a minimum-score mutation. |
| Shape bounds and separation mathematics | ✅ Lean theorems proved | **24 theorems** cover projection and radius bounds for all supported shapes, inflation for pose and rounding errors, and separation across a strictly positive gap. Proving that every C call supplies those bounds remains open. See [CollisionProjection.lean](research/math/CollisionProjection.lean). |
| Paired support points | ✅ Contracts proved | **97 function obligations** and **one initialization lemma** cover validation of convex coordinate bounds, preservation of read-only inputs, both support calls, and an initialized, bounded difference. The [replay](research/check_projection_arithmetic.py) verifies the functions and the lemma. |
| Search initialization and direction normalization | ✅ Helpers proved | **164 function obligations** and **two norm inequalities** cover the initial axis, the binary64 tolerance, and bounded direction normalization. The collision search loop uses these contracts. |
| Repeated simplex points | ✅ Helpers proved | **61 function obligations** and a prefix lemma cover the scan and the rounding error bounds for both outcomes. The search uses a detected repeat to return an indeterminate result. |
| Simplex cross products | ✅ Arithmetic proved | **118 function obligations** and **two real-arithmetic lemmas** cover the exact binary64 operation order, both mixed-range operand orders, and the two successive cross products used by simplex search. The geometric decision proofs remain open. |
| Line simplex update | ✅ Contracts proved | **137 function obligations** cover choosing the direction, retaining the segment or its newest vertex, and returning initialized, bounded outputs under the caller’s input conditions. |
| Simplex point insertion | ✅ Contracts proved | **16 copy and 12 insertion obligations** cover preserving earlier points and extending the initialized, bounded simplex by one point. |
| Triangle region selection | ✅ Classifier proved | **126 obligations** cover the binary64 calculations and the choice of edge or face orientation. Its role in the collision decision remains under verification. |
| Triangle simplex update | ✅ Contracts proved | **168 planning and 152 update obligations** cover keeping the newest point, retaining one to three initialized, bounded points, and returning a bounded direction. The contract does not state which region was selected or that the direction points toward the origin. The replay rejects a mutation that loses a coordinate of the newest point. |
| Tetrahedron face selection | ✅ Contracts proved | **150 obligations** cover the binary64 arithmetic, normal orientation, and selection of the first face with a positive rounded score. Proving ideal containment remains open. |
| Tetrahedron simplex update | ✅ Contracts proved | **56 face-reduction and 115 update obligations** cover leaving the four points unchanged on reported contact, and otherwise keeping the newest point in a reduced, bounded simplex. The contract does not show that reported contact implies ideal containment of the origin. The replay rejects a mutation that loses a coordinate of the newest point. |
| Simplex update dispatch | ✅ Contract proved | **75 obligations** cover the update for two, three, or four points. Contact is reported only from four points. Otherwise one to three initialized, bounded points and a bounded direction remain. |
| Collision search loop | ✅ Contracts proved | **434 obligations** in five functions and **three transfer lemmas** cover at most 64 iterations, initialized and bounded buffers, and unchanged shapes and poses. A proposed direction is initialized and bounded. The proof does not show that the search finds a separating direction when one exists. The replay rejects a mutation that proposes a direction after the iteration limit. |
| Shape projection bounds | ✅ Contracts proved | **1,185 obligations** in 19 functions cover an upper bound for boxes, cylinders, spheres, capsules, and convex meshes. The bound includes rounding, rotation, and position allowances. The contract states the scalar inequalities used by [ProjectionLayout.lean](research/math/ProjectionLayout.lean). The replay rejects a mutation that drops the pose allowance. |
| Separation certificate | ✅ Contract proved | **160 obligations** cover opposite projections of two validated shapes. The check succeeds only when their upper bounds have a negative sum. The replay rejects a mutation that accepts a positive sum. |
| Pair collision decision | ✅ Contract proved | **186 obligations** in three functions and **seven pose lemmas** cover `nc_shapes_collide`. `CLEAR` is returned only with a separation certificate. [CollisionPair.lean](research/math/CollisionPair.lean) proves that the certificate separates the ideal shapes, each placed at the closest proper rotation to its stored matrix. A [source audit](research/check_collision_math_interface.py) compares the C and Lean definitions. `HIT` is a rounded search result without a proof of ideal overlap. |
| Scene collision decision (`nc_scene_check`) | 🟡 Proved; callee replays are separate | **1,167 obligations** in seven functions and their lemmas (one of them needed a strategy repair after the 2026-12-15 merge, when the replay stood at 1,166) show that `CLEAR` is returned only when every listed pair has valid shapes and a separation certificate for the link poses of the same call. [CollisionScene.lean](research/math/CollisionScene.lean) proves that the ideal shapes of every listed pair are then disjoint at that configuration. The [replay](research/check_scene.py) rejects four broken versions. It relies on the FK and error-budget contracts, which [check_fk_budget.py](research/check_fk_budget.py) replays (4,183 obligations, about two hours). Pairs that are not listed, motion between configurations, and `HIT` are not covered. |
| Path step planning and interpolation | ✅ Helper contracts proved | The step planner checks binary64 spacing and returns a budget failure if its final grid does not fit. The sampler copies endpoints, follows the binary64 formula for interior samples, and preserves initialization of data the caller has already initialized. **214** obligations for step planning and **114** for sampling. A local run [replays both functions and the two subdivision lemmas](research/check_path_sampling.py). |
| Swept motion mathematics | ✅ Lean theorems proved | **10 theorems** bound ideal revolute and prismatic point motion, compose per-joint bounds, and prove separation across the whole interval when the anchor gap exceeds projected travel. The C path checker still needs to compute and apply the motion bounds. See [MotionEnvelope.lean](research/math/MotionEnvelope.lean). |
| Swept reach and ideal FK | ✅ Lean theorems proved | **20 theorems** relate the backwards reach and travel trace to the forward model, including attached shape offsets. The final C collision certificate is under verification. See [SweptChainTrace.lean](research/math/SweptChainTrace.lean). |
| World-space shape projection | ✅ Lean theorem proved | The reported local shape bounds, polar or FK rotation error, and translation error imply an upper bound on the projection of every material point. Integration with the verified C caller remains open. See [CollisionCertificate.lean](research/math/CollisionCertificate.lean). |
| Whole-interval separation theorem | ✅ Lean theorem proved | A strictly positive separating gap at the goal, reduced by both shapes' maximum projected travel, separates the pair throughout the affine joint-space path. The theorem covers stationary and link-attached geometry. See [SweptCertificate.lean](research/math/SweptCertificate.lean). |
| Row-major projection layout | ✅ Lean theorem proved | The scalar C inequalities for direction, Gram entries, support and radius yield the geometric projection witness once the goal-pose bounds are supplied. See [ProjectionLayout.lean](research/math/ProjectionLayout.lean). |
| Scene pair coverage | ✅ Lean theorem proved | A certificate for every configured pair implies separation for all those pairs throughout the path. Pair indexes must be in range and distinct. No C function computes this path certificate yet. See [SweptScene.lean](research/math/SweptScene.lean). |
| Collision-filtered IK (`nc_ik_solve_clear`) | 🟡 Proved without a start; motion path open | **1,492 of 1,494 obligations** cover the call with no `start` and no `motion_model`. `NC_CLEAR_FOUND` then names a result that has `nc_ik_solve`'s converged guarantee above and whose listed pairs all have a separation certificate for exactly its joint values. The [replay](research/check_clear.py) rejects nine broken versions. It uses two solver lemmas as hypotheses and fails unless a solver replay report for the same sources proves them. The two open obligations are on the path with a `start`: that path claims nothing, because `nc_motion_check` has no contract. |
| Certified motion method | ✅ Lean theorems proved | **26 theorems** show that intervals whose certified gap exceeds the bounded travel keep every listed pair disjoint from its release point to the goal, and bound the overlap before it. See [MotionCertificate.lean](research/math/MotionCertificate.lean). |
| Motion check (`nc_motion_check`) | 🟡 Helpers proved | Implements that method. **4,467 obligations** cover path sampling, the travel bound, the interval test, the search for an interval end, the wrappers that place a shape and project a pair, and the steps of the walk along the path. A C predicate transcribes the Lean interval certificate by hand, and a proved lemma derives it from those facts. The [replay](research/check_motion.py) rejects 78 broken versions. `check_pair`, the function that walks one pair along the path, takes each sample and places the pair in a helper, `walk_place`. A further 1,480 obligations about these two are proved in fourteen groups: sampling, the placements, the walk state, `walk_place`'s postconditions and its preconditions at the call, the pair's shapes unchanged across the call, the first gap and direction feeding the travel bound, and the function's result. Ten stated properties in `check_pair`'s loop are not proved, and the replay lists them with what depends on them: four at the head of the loop and six of the preconditions of the `bound_travel` call. The preconditions of the calls after it (`least_overlap`, the second gap, the contact test, the advance) are not in any proved group yet. Later commits (2026-12-27) are not in that replay: they move the radius store with the travel bound into `walk_travel` and `least_overlap`'s result store into `overlap_store` (clang's object code is unchanged; with gcc two stack slots of `check_pair` are exchanged), and add asserts that carry the shapes, the direction vectors and the walk state through the first iteration up to the second gap. A partial replay of that commit (2026-12-28) passed eleven of twelve `check_pair` groups, the eight new ones among them; in `check_pair_path` one part of `call_travel_path` was not proved in that run. Of the six new controls five were rejected and `contact_least_unwritten` was accepted, so its mutation was strengthened and is not rerun yet; `shape_cells_next_shape` gave no verdict within its time limit. A further commit (2026-12-28) proves `walk_contact`'s precondition on the base rows at its call: `walk_direction`, `pair_gap`, `walk_travel` and `least_overlap` each state in their contract that the rows survive the call (object code unchanged for gcc and clang). A replay of that commit (2026-12-28) passed its two new groups (`check_pair_base` 48 of 48, `check_pair_contacts` 24 of 24) and four other affected groups; `check_pair_path` again left one leaf of `call_travel_path` unproved, in a run that a suspend of the machine interrupted, so that goal counts as open. Four of the six new controls were rejected; `direction_base_unseparated` and `contacts_bound_unstated` were accepted, so those two mutations do not test their property and need replacing. A later commit groups twenty call preconditions that no group covered (`check_pair_calls`, proved one run at a time, not replayed) and points `contact_least_unwritten` at `step_walk_contact`, where it is rejected. A further commit (2026-12-28) is the first step towards those properties: `walk_place`, `walk_direction`, `pair_gap`, `walk_travel` and `least_overlap` each state that the model, the path and both shapes are unchanged since their entry, and `check_pair` chains this from its entry to the call of `least_overlap` in each iteration (groups `walk_place_kept` and `check_pair_kept`; object code unchanged for gcc and clang). A replay of that commit (2026-12-28) rejected the seven new controls and `contact_least_unwritten`, and passed `walk_place_kept`, `check_pair_kept`, `check_pair_calls`, `walk_place_walk`, `walk_place_ensures` and `check_pair_base`. Two groups failed: `walk_place_joints` was stopped at the memory limit, and that commit caused it: the group passes on the commit before (47 of 47), and the asserts added to `walk_place` enlarge the context of its postcondition `place_joints`. A fix is proved in a separate run (51 of 51) and not committed yet, so this group fails at the current head; `check_pair_path` completed 19 of 22 goals in a run that a suspend of the machine interrupted. The next commit (2026-12-28) extends the chain over the rest of the iteration and proves the loop invariant `walk_kept`: `walk_contact` and `walk_advance` state the same fact, and the three stores that end a contact phase move into a function of their own, `walk_release` (clang's object code is unchanged, gcc's changes without changing its size; tests pass). Its properties were proved in separate runs, `walk_contact`, `walk_advance` and `walk_release` as whole functions; the new group `check_pair_track` and six new controls are not replayed yet. Four named properties of `check_pair` are in no group and not proved: the loop invariants `walk_travel` and `walk_certified` and the asserts `walk_gap` and `walk_interval`, which together say that each accepted interval is certified. Neither function is proved as a whole. `check_pair`, `walk_place` and `nc_motion_check` therefore have no proved contract, so nothing shows that the function establishes those facts together. Tests compare the check with dense sampling and include three cases that the previous version wrongly reported clear. The [plan](research/motion-proof-plan.md) lists the remaining C proofs. |
| Sampled path check (`nc_path_check`) | ⬜ Not proved | Does not cover motion between samples; use `nc_motion_check` for that. Clear samples with nonempty collision-pair lists return `NC_PATH_INDETERMINATE`. |
| Memory, initialization, IEEE arithmetic, and termination | 🟡 Component coverage | These checks are included in the closed C components. Coverage of the entire library is unfinished. |
| Platform math library | 📌 Trusted assumptions | Bounds for external math functions are documented in [trusted-base.json](proof/trusted-base.json). Their platform implementations are not proved here. |
| Whole-library proof gate | 🔴 Blocked by missing proofs | `make proof` intentionally fails until all required contracts and obligations are complete. Passing component checks cannot make it green. |

Counts describe local research runs, rather than a passing whole-library gate.
Those up to 2026-12-05 are recorded in [status.json](research/status.json); the
solver, collision-filtered IK and motion check counts come from later replays of
the scripts linked in their rows. Components share helpers, so their counts must
not be added together.

🧪 **Platform checks target x86-64.** Native tests, sanitizer runs, and ABI checks
exercise the compiled library. Independent numerical checks provide additional
test evidence. ⚡ **Performance** is measured separately from verification.

Frama-C/WP checks C execution contracts, including memory, initialization,
floating-point operations, loops, and frame conditions. Lean checks the underlying
geometry and error-bound theorems. Lean is a development proof tool and adds no
runtime dependency to the C library.

### 🧰 Running the C proofs locally

The Frama-C/WP replays do not run in CI: the solver replay alone takes about thirteen
hours. CI runs the tests, sanitizers, linters, the Lean checks and the C/Lean
correspondence checks. Run the replays on your own machine after changing a
contract, an annotation or a proved function.

Pinned tools (Ubuntu 24.04 package names; other systems need the same versions):

```sh
sudo apt-get install -y --no-install-recommends opam z3 cvc5 clang build-essential \
  pkg-config libgmp-dev libmpfr-dev libboost-dev libgtksourceview-3.0-dev graphviz
opam init --bare --no-setup --yes
opam switch create proof ocaml-base-compiler.4.14.2 --yes
opam install --switch proof --yes frama-c.32.1 why3.1.8.2 alt-ergo.2.6.3
opam exec --switch proof -- why3 config detect

# Gappa 1.8.3, built from source and checked by hash.
mkdir -p target/gappa-source target/ik-proof-tools
curl --fail --location https://gappa.gitlabpages.inria.fr/releases/gappa-1.8.3.tar.gz \
  --output target/gappa.tar.gz
echo '9b3e14e95a5b6aa0ee909b1d1e5c1fac04042024f29b66377cfb9e1923b25f5c  target/gappa.tar.gz' \
  | sha256sum --check -
tar -xzf target/gappa.tar.gz --strip-components=1 -C target/gappa-source
(cd target/gappa-source && ./configure --prefix="$PWD/../ik-proof-tools" && ./remake -j2 && ./remake install)
```

<a id="prover-defect"></a>

**Frama-C 32.1 as released is not enough.** Its WP can prove a false goal when a
strategy applies `Wp.unfold`, `Wp.instance` or a quantifier `Wp.split` below the
root of a proof tree; the strategies here do that. [research/wp-capture](research/wp-capture/README.md)
has a reproduction and a patch that corrects the defect and refuses a tactic if
the capture would still occur. Build the patched Frama-C as described there and
pass it to every script below with `--frama-c`. All counts in the status table
are from that build; no proof was lost against the released version. The
solver, collision-filtered IK, batch, scene, FK budget and acceptance replays ran
on the current sources on 2026-12-23. The motion replay ran on 2026-12-20; since
then only `src/nc_solver.c`, its strategies and a comment in the motion strategy
file changed, and the path-sampling and projection replays read none of those.

Why3 reaches Gappa through the adapter [proof/gappa.py](proof/gappa.py) and the
driver [proof/gappa_ieee.drv](proof/gappa_ieee.drv). Write `target/ik-gappa.conf`
with one `[prover]` entry named `Gappa`, version `1.8.3`, shortcut `gappa`, that
driver, and the command
`env GAPPA=<absolute path of target/ik-proof-tools/bin/gappa> python3 <absolute path of proof/gappa.py> -Eprecision=70`.

Then, from the repository root, with `opam exec --switch proof --` before each
command. Each script writes `report.json` under `target/ik-c/` and needs a build
directory that does not exist yet:

```sh
K=software/station/shared/kinematics
python3 -m unittest discover -s $K/proof -p 'test_*.py' -v
python3 $K/proof/check_libm_model.py --build target/ik-c
python3 $K/proof/check_logic_gate.py --build target/ik-c
python3 $K/research/check_budget_trace.py
python3 $K/research/check_budget_math_interface.py
python3 $K/research/check_acceptance_transport.py --why3-config target/ik-gappa.conf
python3 $K/research/check_path_sampling.py --why3-config target/ik-gappa.conf
python3 $K/research/check_fk_budget.py --why3-config target/ik-gappa.conf    # about two hours
python3 $K/research/check_solver.py --why3-config target/ik-gappa.conf       # about thirteen hours
python3 $K/research/check_batch.py --why3-config target/ik-gappa.conf        # about six hours
python3 $K/research/check_projection_arithmetic.py --why3-config target/ik-gappa.conf
python3 $K/research/check_scene.py
python3 $K/research/check_clear.py --solver-report target/ik-c/solver/report.json
python3 $K/research/check_motion.py
python3 $K/research/check_motion.py --check-pair-sampling all --build target/ik-c/motion-check-pair
```

`check_clear.py` uses two solver lemmas as hypotheses and refuses to pass without
a `check_solver.py` report for the same sources. The times are from a desktop
machine with four prover jobs. A goal close to its time limit can miss on a loaded
machine; rerun that function alone before reading a miss as a broken proof.

The whole-library gate is:

```sh
make -C software/station/shared/kinematics proof
```

The full gate intentionally fails while any required contract or proof is missing.
Passing a helper proof or a mathematical theorem is not full-core certification.
The geometry budget trace has conditional link and endpoint error theorems. The
acceptance theorem also bounds ideal pose error when supplied with its complete
trace witness. The C acceptance function establishes that witness, and
its helper and lemma dependencies are closed. `nc_ik_solve` is proved to
supply matching traces and validated inputs for a converged result. The
remaining work is the motion check (`check_pair` and `nc_motion_check`), the
path of `nc_ik_solve_clear` that uses it, the batch functions' counts, and
`nc_path_check`.

The budget trace has a separate read-only definition check:

```sh
python3 software/station/shared/kinematics/research/check_budget_trace.py
```

It uses Frama-C 32.1 to inspect both inductive constructors of the budget trace
and of its two by-value copies (over a solver result and over a motion sample), and
rejects missing updates, skipped indices, or negative recursion in the parsed
definitions. Check
the C/Lean predicate correspondence, including arithmetic and state indices, with:

```sh
python3 software/station/shared/kinematics/research/check_budget_math_interface.py
```

Check the acceptance contract's C/Lean correspondence with:

```sh
python3 software/station/shared/kinematics/research/check_acceptance_math_interface.py
```

This check also rejects eight deliberate changes to budgets, state labels,
chain length, matrix components, and angle constants. It runs in the CI quality
job and needs only Python.

These structural checks do not prove C execution or the mathematical theorems;
those require the separate WP and Lean proofs. Use `--build` with a fresh output
directory when rerunning a structural check.

🔁 Replay the acceptance trace and validator lemmas with the configured WP provers:

```sh
python3 software/station/shared/kinematics/research/check_acceptance_transport.py
```

The replay checks 12 lemmas and one deliberately invalid statement. It verifies dependencies
before using them and writes its report under `target/ik-c/research-acceptance-transport`.

Every lemma is a hypothesis of every function proof, so each must be proved
somewhere. One unguided run over all of them does not finish, and the full gate
above still attempts exactly that. The lemma gate takes each lemma either from
a replay script's passing report on the same sources or from a direct run over
the lemmas no script covers, and fails on any lemma left over:

```sh
python3 software/station/shared/kinematics/proof/check_lemmas.py --build target/ik-c \
  --evidence target/ik-c/fk-budget --evidence target/ik-c/scene-check
```

Name the build directory of every replay script that has run. Evidence binds a
lemma by name and source hash; a script that proves a lemma in its own
snapshot of the sources is trusted to state it unchanged.

The strict subset is `proof/check.py --scope foundation --lemmas separate
--evidence DIR ...`. One run over the whole subset exhausts the memory of an
ordinary machine, so a function that a replay script proved, for the
current sources, is taken from that script's evidence and not rerun; the gate
trusts the script's snapshot to keep the function's contract and code. Every
other function of the subset is proved there, one process each.

Replay the scene collision proof with:

```sh
python3 software/station/shared/kinematics/research/check_scene.py
```

Use the Lean and mathlib versions pinned in
[proof/math/toolchain.json](proof/math/toolchain.json):

```sh
python3 software/station/shared/kinematics/proof/math/check.py \
  --mathlib /path/to/pinned/mathlib
python3 software/station/shared/kinematics/research/check_math.py \
  --mathlib /path/to/pinned/mathlib
```

These commands check proofs with Lean's kernel, audit theorem axioms, and write
local reports under `target/ik-c/`. Both mathematical gates also run negative
controls; the research gate checks missing budget updates and weakened acceptance
bounds. The Lean checks run in CI; their tool installation is recorded in
[the kinematics workflow](../../../../.github/workflows/station-kinematics-pr-check.yml).
