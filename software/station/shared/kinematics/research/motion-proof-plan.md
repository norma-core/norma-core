# Plan: prove the motion check

Goal: `nc_motion_check` returns `NC_MOTION_CLEAR` only if no listed pair touches anywhere on the
straight joint-space path from start to goal. The first version of the code did not
guarantee this; section 1 explains why. Section 2 describes the design that can, and section 3 lists
the C functions to prove.

**Status:** design A is implemented in `../src/nc_motion.c`. Its C proofs are open. Section 1 describes
the code it replaced, and the costs in section 2 were measured with the prototype.

"Ideal" means exact arithmetic with each stored matrix replaced by its closest proper rotation, as
in `math/CollisionScene.lean`. "Gap" is the distance between two shapes.

## 1. What the first version guaranteed

| Step | Exact arithmetic | After rounding |
| --- | --- | --- |
| Goal check (`nc_scene_check`) | Sound | Sound: this is the proved scene check, with its recorded callee proofs |
| Distance bound (`distance_bound`) | Sound. Any direction gives a lower bound, so a poor search only costs time | Not proved. Sound only while the fixed allowance covers the error (case 3) |
| Travel bound (`relative_travel`) | Sound for revolute and prismatic joints. `TravelTrace` in Lean uses the same formula | Not proved. The 1e-5 relative allowance is far above the error, so no failure is expected |
| Step size where the gap exceeds the allowance by 1 mm | Sound: the step is at most gap divided by travel | As for the distance bound |
| Sampling below that gap | **Not sound** for "no contact" (case 1). It does bound the missed overlap to about 0.5 mm | As above |
| Pair in contact at the start | **Not sound**, and weaker than the header says (case 2) | As above |
| Two shapes on one link, or no moving joint between them | Sound: the relative pose is constant and the goal check covers it | Sound: the test is an exact zero, except for products that underflow |
| World shapes | Sound: the world acts as the link below the first joint | Sound for the travel. The gap has the same limits as above |
| Sample limit (200,000) | Sound: it returns `BLOCKED` | Sound |

### Inputs that return CLEAR despite contact

All three are now regression tests in `../tests/test_motion.c`.

1. **Thin shapes cross between samples.** Two plates, each 0.3 mm thick, pass through each other
   between a clear start and a clear goal. The 1 mm step jumps over the contact. The header
   documents missed contact up to about 0.5 mm deep, so this is a known limit and not a coding
   error. It does rule out the statement we want to prove.
2. **A pair that starts in contact can cross. This is a bug.** Two plates, each 4.4 mm thick, start
   4 mm deep and leave on the far side. The overlap grows by only 0.4 mm on the way, and the code
   accepts growth up to 0.5 mm. It also does not record on which side the pair started. The header
   says that the overlap never grows.
3. **The rounding allowance ignores arm length.** The allowance is 10 µm plus 1e-5 of the size of the
   shapes. Model validation accepts matrices that are off by 1e-6, and that error is multiplied by
   the length of the arm. With a 50 m link the ideal shapes overlap by 1 µm, and with 1,000 m by
   0.2 mm, while the check reports CLEAR. `nc_scene_check` does not certify the same samples.

How likely these are in Station:

- The only robot with collision shapes is the ElRobot follower. Its thinnest part measures about
  8 mm and the next about 25 mm (sampled directions). Case 1 needs two parts with a
  combined thickness below 1 mm to cross completely, and case 2 about 11 mm. Neither can happen
  there, but a corner can still be clipped within the same depth limits.
- Case 3 needs a very long arm or imprecise matrices. The ElRobot joint matrices are exact, and its
  joint offsets add up to 0.45 m.
- In 40,000 random ElRobot motions with a clear start, the current check returned CLEAR for 39,728.
  Only 401 pairs in them needed 1 mm samples. Checking those pairs at 20,000 points each found no
  contact.

### Claims that are only unproved

- The fixed allowances, for arms of ordinary size with accurate matrices.
- The rounding of the path position `s` and of the sampled joint values. Both matter only for
  products of joint change and reach near 1e11 m.
- The overlap estimate. It tests 54 directions, so it can only overstate the real depth. This can
  block a valid motion, but it cannot hide a deeper overlap at a sample.

## 2. Design

### What CLEAR should promise

For every listed pair there is a release point `r` between 0 and 1:

- **From `r` to the goal, the ideal shapes are disjoint at every point of the path.**
- Before `r`, the overlap is at most 6.6 mm: some translation of that length separates the shapes.
- `r` is 0 unless the pair starts in contact or closer than 0.1 mm.

The result must report the largest `r` and how many pairs had one. If there are none, CLEAR means no
contact on the whole path. For a pair that starts in contact, no honest promise of "no contact" is
possible. Station needs these motions, because an arm often rests on the table.

Pairs that stay within a millimetre get the full promise, as long as they keep 0.1 mm of clearance at
every sample. Closer pairs are rejected. The 0.1 mm limits run time, not soundness.

### The options

**A. Certified intervals (chosen).** At each sample, compute the gap along one direction with the
outward-rounded projections that `nc_shapes_collide` already uses. Accept the interval up to the next
sample only if that gap exceeds an outward-rounded bound on the relative travel. Near contact the steps
get shorter, and there is no fixed sampling distance.

**B. Keep the 1 mm samples and prove a weaker promise.** CLEAR would mean that no overlap is deeper
than about 0.5 mm. It is faster near contact, but thin parts may still cross, and the result would
not agree with `nc_scene_check`, where CLEAR means disjoint.

A needs no more proof work than B: both need certified gaps, travel bounds, and evidence that
survives the loop. A gives the statement users expect, so choose A.

### C changes for A

1. Replace the fixed allowances. Place shapes with `place_scene_shape`, which supplies the proved
   pose error, and compute the gap with `shape_projection_upper`.
2. Accept an interval in one small function, `interval_certified`. The direction search and the
   choice of the next step stay outside the trusted part: they can only cost time.
3. Compute the travel bound with `nc_upper_add`, `nc_upper_mul` and `nc_upper_norm`. Add a separate
   term for the rounding of the sampled joint values.
4. For a pair that starts in contact, choose the direction of least overlap once and keep it fixed
   to the lower link. The pair is released when it is 0.1 mm apart along *that* direction. This stops
   case 2. The start limit (5 mm), allowed growth (0.5 mm) and step (1 mm) stay as they are. They
   add up to the 6.6 mm above, which includes rounding.
5. Use the exact test `start[j] == goal[j]` to find pairs without relative motion.
6. Return `collision = NC_COLLISION_INDETERMINATE` for a pair that comes too close.
   `nc_ik_solve_clear` decides from `motion.collision`, not from the status. If that field still
   held CLEAR from the goal check, it would accept a blocked motion.

Use `projection_add_upper` for the final sum. `nc_upper_add` is an upper bound only for nonnegative
operands, and the projection sum is negative. The first prototype had this error.

### Cost

Measured with the prototype on the ElRobot scene: 7 joints, 59 pairs, 4,915 vertices, GCC `-O3`, one
pinned core of a machine that was also running other jobs. Times are for one motion check.

| Motions | Queries | Current, median / p95 | Prototype, median / p95 | CLEAR now, blocked by prototype |
| --- | ---: | ---: | ---: | ---: |
| Random clear start and goal | 20,000 | 0.88 / 1.33 ms | 2.66 / 4.53 ms | 17 |
| Short, up to 20° per joint | 20,000 | 0.59 / 0.85 ms | 0.91 / 1.42 ms | 58 |
| Start in contact, random goal | 1,000 | 0.71 / 2.27 ms | 0.98 / 5.84 ms | 2 |
| Start in contact, short | 1,000 | 1.03 / 2.76 ms | 1.76 / 3.79 ms | 25 |

The slowest prototype query took 14.4 ms. Of the 102 newly blocked motions, 89 come closer than
0.1 mm and 13 fail the fixed-direction contact rule. Two start-contact motions are blocked only by
the current code. `nc_ik_solve_clear` can run up to 11 motion checks for one request.

The prototype also ran on 20,000 random scenes with all shape and joint kinds. Dense sampling found no
contact after the release point in any of its 16,845 CLEAR results. It blocks cases 1 to 3.

Most of the prototype's time goes into rounding allowances for each hull vertex. A variant of
`project_local_convex` adds a single allowance for the whole hull. In separate runs of 1,000 queries
it took 1.23 / 1.96 ms for random motions (current code: 0.71 / 1.07 ms) and 0.42 / 0.56 ms for short
ones (0.38 / 0.45 ms). The contract of that function must then be proved again, so do this last.

The slowest case is a long slide at a small gap. A hull with 250 vertices sliding 0.3 m at 0.11 mm
above a table took 36 to 45 ms, or 7 ms with a single allowance. The current code takes 0.5 ms.

### Link to the Lean theorems

`math/MotionCertificate.lean` proves the promise above from the values the C loop would compute:

| C evidence | Lean |
| --- | --- |
| Travel loop | `TravelTrace`, bounded by `tail_travel_bound` |
| One accepted interval | `IntervalCertified`, interpreted by `certified_interval_overlap` |
| Loop over the path | `MotionCovered` |
| Goal check for a pair without relative motion, or released at the goal | `goal_pair_interval` |
| `NC_MOTION_CLEAR` | `clear_motion_sound`; with no start contact, `clear_motion_disjoint` |

It builds on `ScenePlacement`, `CProjectionCertificate` and `TracePrefix`, which already mirror proved
C contracts. `SweptCertificate.lean` and `SweptScene.lean` are not used. They anchor the whole path at
the goal, count the motion of joints below both links, and overstate rotation by a factor of six.

Not covered in Lean: that the C contracts supply these premises, and that a released pair left on the
side where it started. The second is a property of the algorithm and not part of the promise.

## 3. C functions, in proof order

The contracts are drafts. **Hard** marks the main risks.

1. `motion_sample(count, start, goal, s, q)` computes the clamped joint values.
   - Requires finite inputs within 1e6 and `0 <= s <= 1`.
   - Ensures `\abs(q[j] - (start[j] + s*(goal[j]-start[j]))) <= 1e-15*\max(\abs(start[j]),\abs(goal[j])) + 1e-301`
     and that `q[j]` lies between `start[j]` and `goal[j]`. One Gappa goal per joint.
2. `motion_travel(m, shape, base, radius, start, goal, &rate, &drift)`
   - Requires `model_quality(m)`, `base < shape->link` and a radius that covers the shape.
   - Ensures `travel_trace(m, start, goal, shape->link+1, seed, base+1, reach, rate, drift)`, an
     inductive predicate with the constructors of `TravelTrace`.
   - The loop resembles `nc_geometry_pose_budget`. **Hard:** ranges. Reach can be about 5e7 m and joint
     changes 2e6 rad, so the domain of `nc_upper_mul` must be shown at every step.
3. `pair_projection_sum(a, ta, b, tb, d, allowances, &sum, radius)` is split out of
   `separating_projection_certified`, which then becomes a call followed by `sum < 0`.
   - Ensures `opposite_projections(...)` and `upper_a + upper_b <= sum`.
   - The existing proof already contains these facts. Its callers must be replayed.
4. `interval_certified(sum, s, e, rate, drift, norm, depth)`
   - Requires `0 <= s <= e <= 1` and nonnegative finite `rate`, `drift` and `norm`.
   - Ensures `\result == 1 ==> sum + ((e-s)*rate + drift)*norm < depth`, over the reals.
   - For the contact phase, also check that the squared length of the direction is at least 0.999.
     Lean needs a lower bound on the length when `depth` is positive.
5. `certify_motion_sample(...)` runs FK, places both shapes, and calls 3 and 4 for one interval.
   - Ensures `motion_interval(m, start, goal, a, b, depth, s, e)`, which mirrors `IntervalCertified`.
   - **Hardest.** The next sample overwrites the link poses, but the evidence for this interval must
     remain true. ACSL cannot quantify over an old memory state. State the sample as a value, with
     `\exists motion_sample v` holding `q[16]` and `links[16]`, and prove that `fk_trace_prefix` for
     the workspace implies the same predicate for `v`. `scene_placement` already does this for one
     pose. Try this step alone before writing the rest.
6. `lowest_point`, `projected_gap`, `distance_bound` and the choice of the contact direction
   - Only memory safety, finite output, termination and frames. No geometric claim is needed.
   - Ranges for the 16 search steps may be tedious. If they are, check the direction with
     `isfinite` before use and weaken the postcondition to "initialized".
7. `advance_motion_pair(...)` is the loop for one pair.
   - Invariant: `s` is 0, or `motion_covered(...)` holds up to `s` for the current phase. After the
     release it also holds that `motion_covered` with depth 6.6 mm reached the release point.
   - Ensures `\result == NC_MOTION_CLEAR ==> pair_motion_certified(...)`.
   - **Hard:** `motion_covered` is inductive, and its inputs must be shown unchanged across FK
     and the workspace writes. Use one "outside the buffers" predicate, as in `SceneFrame`.
8. `nc_motion_check(...)` validates, checks the goal and loops over pairs.
   - Ensures `\result == NC_MOTION_CLEAR ==> \forall pair; pair_motion_certified(...)`, and
     `out->collision == NC_COLLISION_CLEAR <==> \result == NC_MOTION_CLEAR`.
   - The goal evidence must survive the pair loop for pairs without relative motion. It has the
     same problem as item 5 and the same solution.
9. A check that compares the new ACSL predicates with `MotionCertificate.lean`, like
   `check_collision_math_interface.py`, and then the caller `nc_ik_solve_clear`.

Items 5 to 8 also depend on the open FK and error-budget replay on the current source.

## Next steps

1. Try item 5 on its own: one sample, evidence by value, then a second sample that overwrites
   the buffers. If the first evidence survives, the remaining work follows known patterns.
2. Prove items 1 to 4, then 6 to 9.

## Differences between the code and the drafts above

| Draft | Code in `../src/` |
| --- | --- |
| `motion_sample`, `motion_travel` | `sample_path`, `bound_travel` |
| `pair_projection_sum` | `nc_pair_projection`. `separating_projection_certified` is unchanged, so its proof still applies |
| `certify_motion_sample`, `advance_motion_pair` | Both in `check_pair`. Split it when proving item 5 |
| Size of the moving shape | Computed for each sample, and the motion is blocked if it exceeds the value used for the travel bound |
