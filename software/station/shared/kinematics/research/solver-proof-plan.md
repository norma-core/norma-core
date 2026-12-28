# nc_ik_solve proof plan

Audit of `nc_ik_solve` on commit f8256bb (FK replay plus the clear branch). The call
closure from the Frama-C call graph (`-cg-roots nc_ik_solve`, ghost calls included) has
81 functions. The external ones are `__finite`, `__fc_signbit`, `fabs`, `sqrt`, `sin`,
`cos`, `atan2`, `fmax`, `fmin` and `tan`.

## Call graph and status

| Function | Contract | Proved now |
|---|---|---|
| `nc_ik_solve` (nc_solver.c) | none | no |
| `linearize` | none | no |
| `objective_hessian`, `objective_redamp` | none | no |
| `nc_box_step_seeded`, `solve_free` (nc_box.c) | none | no |
| `evaluate` | execution and frame only | no |
| `rotation_error` | yes | 4 functions, 1229 goals recorded in status.json, not replayed on this source |
| `redamp`, `damped_square_add`, `options_valid` | yes | listed in `proof/check.py`, not replayed here |
| `nc_pose_error_bound` and its 27 helpers | yes | 1718 goals recorded, not replayed on this source |
| `forward` and the other 32 FK functions, `nc_configuration_valid`, `nc_model_valid`, `nc_pose_valid` | yes | replayed by `check_fk_budget.py` (forward 526, nc_configuration_valid 97, nc_model_valid 60, nc_pose_valid 141) |
| `nc_clamp`, `nc_cross`, `nc_norm` | yes | nc_norm 35 in the FK replay; the other two are in the strict foundation list |

## Loops that need invariants and variants

- `nc_ik_solve`: the seed loop, the outer loop over `iteration <= max_iterations` (a `continue` still advances `iteration`), and two copy loops, the guess loop and the trial loop.
- `linearize`: the column loop, and the normal-matrix loop with its nested `j` and `k` loops.
- `objective_hessian`: the `i`, `j`, `k` loops. `objective_redamp`: one loop.
- `nc_box_step_seeded`: the input check with its nested `j` loop, the active-set loop (at most `8n+16` passes), and four inner loops.
- `solve_free`: gathering, factorization (three nested loops), and the descending back substitution.

Every loop has a constant or argument bound. No termination problem was found.

## Where a NaN or an overflow could reach an output

- The outputs are `out->q`, the two error fields, `iterations` and `status`.
- `q` is written only from `w->q`, which is always the result of `nc_clamp` on finite operands. The step is clamped to `[low, high]` in the box solver.
- The two error fields come from `evaluate`, which returns 0 unless `cost` is finite, or from `nc_pose_error_bound`, which ensures finite bounds.
- `solve_free` and the box solver check every pivot, solution, direction, gradient and scale with `isfinite`. A blocking ratio can overflow to `+inf`, but it is then rejected by `hit <= fraction` before it reaches `nc_clamp`.
- `linearize` divides by `tan(0.5*theta)`. `theta` is the norm of the rotation error, which is at most about pi. Stock Frama-C `tan` promises only a finite result, so a range contract is needed (below).

## Assumptions to add (trusted, reported)

1. `fmin` has only a stock memory frame. It needs the same finite contract that `nc_libm.h` gives `fmax`.
2. `tan` on `[5e-5, 1.6]`: a finite result with `|tan(x)| >= x/2`, and no errno write. The stock contract may set `errno`, which would contradict "assigns only `*w` and `*out`". The alternative is to state `errno` in the assigns clause.

## Inputs that would violate Stage A or B

None found. A random test of 100,000 calls checked the Stage A properties: status equals the
result field, no input changes, finite seeds unless INVALID, and for CONVERGED, `q` within the
limits and finite errors within tolerance. The models had 1 to 8 joints, about 1% of the seeds
contained a NaN, and 80% of the targets were reachable. There were no violations with GCC or
Clang at -O2: 49768 CONVERGED, 49230 NO_CONVERGENCE, 1002 INVALID. Two remarks:

- If every evaluated cost equals `DBL_MAX` exactly, `out->q` is never copied. A NO_CONVERGENCE result then reports zeros, which can lie outside the limits. Stage A constrains only CONVERGED, so this is not a violation.
- After the final `break` on maximal damping, `w->end` holds the last rejected trial, not `out->q`. Only the workspace is affected.

## What Stage B needs

- Success uses `nc_pose_error_bound(m, w->q, target, &w->end, ...)`. The bounds are about exactly the returned `q` only if `w->end` is the FK trace of `w->q`.
- This holds when `evaluate_current == 0`: then `w->end` came from evaluating the accepted trial, and `q` was copied from it. Otherwise the state is evaluated again at that point.
- The invariant to prove: `evaluate_current == 0` implies that the FK trace of `w->q` is in the workspace. `evaluate`'s contract must export `forward`'s trace (an internal contract change). The transport rules in `acceptance-trace-transport.json` then carry the trace from `w->trial` to `w->q`.

## Order of work

1. Contracts: the two libm additions, then `solve_free`, `nc_box_step_seeded`, `objective_redamp`, `objective_hessian`, `linearize`, `evaluate` (frame only).
2. `nc_ik_solve`, split into a validation wrapper and a search body if the goal count requires it.
3. Each function is committed separately and replayed by `research/check_solver.py`.

`nc_ik_solve_fast` and the `chan_*` step now have proved contracts in the same replay. `nc_ik_solve_batch` still needs contracts for `batch_solve_impl` and its entry points, plus results that stay separated per seed.
