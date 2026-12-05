#ifndef NC_BATCH_H
#define NC_BATCH_H

#include "nc_ik.h"

#ifdef __cplusplus
extern "C" {
#endif

#define NC_IK_BATCH_MAX_SEEDS 11u

/* Caller-owned continuation state. Initialize only through batch_begin, then
 * leave it and results unchanged except through batch_continue. Model, target,
 * options and seed rows must remain identical across those calls. Geometry may
 * change, but every candidate must then be checked against the new scene.
 *
 * A pending bit means the corresponding fast attempt has not had bounded
 * recovery. spent counts all updates already performed for that seed. Each bit
 * may be consumed only once; a continuation never receives a fresh budget.
 * All mutable objects and inputs must have disjoint valid extents. Results and
 * seeds have count slots/rows; each seed row has NC_IK_MAX_DOF doubles.
 *
 * CONVERGED means pose convergence only. This API never certifies a path or
 * treats a collision/unsupported/inconclusive path result as acceptance. If no
 * returned candidate passes the caller's complete motion checks, continue the
 * pending seeds and check the new candidates. Non-convergence is not a proof
 * that no feasible motion exists. The caller retains its ranking policy.
 */
typedef struct {
  uint32_t count, budget, pending_mask;
  uint32_t spent[NC_IK_BATCH_MAX_SEEDS];
} nc_ik_batch_state;

nc_ik_status nc_ik_solve_batch(const nc_model *, const nc_pose *,
                               const double seeds[][NC_IK_MAX_DOF],
                               uint32_t count, const nc_ik_options *,
                               nc_ik_workspace *, nc_ik_result *,
                               uint32_t *recovered);

nc_ik_status nc_ik_batch_begin(const nc_model *, const nc_pose *,
                               const double seeds[][NC_IK_MAX_DOF],
                               uint32_t count, const nc_ik_options *,
                               nc_ik_workspace *, nc_ik_result *,
                               uint32_t *recovered, nc_ik_batch_state *);

/* Replaces only pending result slots, even if a replacement has a larger pose
 * residual: the previous pose may have been rejected by motion validation.
 * With no pending slots this is an idempotent query (zero recovered calls).
 * Detected malformed state/input returns INVALID without changing state or
 * results; recovered is reset to zero. This does not authenticate caller data.
 */
nc_ik_status nc_ik_batch_continue(const nc_model *, const nc_pose *,
                                  const double seeds[][NC_IK_MAX_DOF],
                                  uint32_t count, const nc_ik_options *,
                                  nc_ik_workspace *, nc_ik_result *,
                                  uint32_t *recovered, nc_ik_batch_state *);

#ifdef __cplusplus
}
#endif
#endif
