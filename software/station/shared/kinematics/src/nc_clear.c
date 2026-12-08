#include "nc_clear.h"
#include "nc_internal.h"

/* Smallest distance to a joint limit as a fraction of that joint's range, at most 0.1. */
static double limit_margin(const nc_model *m, const double q[NC_IK_MAX_DOF]) {
    double margin = 0.1;
    for (uint32_t i = 0; i < m->count; i++) {
        const double lower = m->joints[i].lower, upper = m->joints[i].upper;
        if (lower < upper)
            margin = fmin(margin, fmin(q[i] - lower, upper - q[i]) / (upper - lower));
    }
    return margin;
}

static double seed_distance(const nc_model *m, const double q[NC_IK_MAX_DOF],
                            const double seed[NC_IK_MAX_DOF]) {
    double sum = 0.0;
    for (uint32_t i = 0; i < m->count; i++) {
        const double range = m->joints[i].upper - m->joints[i].lower;
        if (range > 0.0) {
            const double change = (q[i] - seed[i]) / range;
            sum += change * change;
        }
    }
    return sum;
}

/* Best converged solution outside the rejected set, or UINT32_MAX. */
static uint32_t best_solution(const nc_model *m, const nc_ik_result *results, uint32_t count,
                              uint32_t rejected, const double first[NC_IK_MAX_DOF]) {
    uint32_t best = UINT32_MAX;
    double best_margin = 0.0, best_distance = 0.0;
    for (uint32_t s = 0; s < count; s++) {
        double margin, distance;
        if (results[s].status != NC_IK_CONVERGED || (rejected & (UINT32_C(1) << s)))
            continue;
        margin = limit_margin(m, results[s].q);
        distance = seed_distance(m, results[s].q, first);
        if (best == UINT32_MAX || margin > best_margin ||
            (margin == best_margin && distance < best_distance)) {
            best = s;
            best_margin = margin;
            best_distance = distance;
        }
    }
    return best;
}

nc_clear_status nc_ik_solve_clear(const nc_model *m, const nc_pose *target,
                                  const double seeds[][NC_IK_MAX_DOF], uint32_t count,
                                  const nc_ik_options *o, const nc_scene *scene,
                                  const nc_model *motion_model, const double *start,
                                  nc_clear_workspace *w, nc_clear_result *out) {
    uint32_t rejected = 0;
    if (!out)
        return NC_CLEAR_INVALID;
    *out = (nc_clear_result){
        NC_CLEAR_INVALID, UINT32_MAX, NC_COLLISION_INVALID, UINT32_MAX, 1.0, 0, 0};
    if (!w || !seeds || !scene || count == 0 || count > NC_CLEAR_MAX_SEEDS ||
        !motion_model != !start)
        return out->status;
    for (uint32_t s = 0; s < count; s++) {
        const nc_ik_status status =
            nc_ik_solve(m, target, seeds[s], o, &w->kinematics, &w->results[s]);
        if (status == NC_IK_INVALID)
            return out->status;
        out->converged += status == NC_IK_CONVERGED;
    }
    for (uint32_t k = 0; k < out->converged; k++) {
        const uint32_t s = best_solution(m, w->results, count, rejected, seeds[0]);
        uint32_t pair = UINT32_MAX;
        double fraction = 1.0;
        nc_collision_status collision;
        if (s == UINT32_MAX)
            break;
        if (start) {
            nc_motion_result motion;
            const nc_motion_status status = nc_motion_check(
                motion_model, scene, start, w->results[s].q, &w->kinematics, &w->geometry, &motion);
            collision = status == NC_MOTION_INVALID ? NC_COLLISION_INVALID : motion.collision;
            pair = motion.pair;
            fraction = motion.fraction;
        } else {
            collision =
                nc_scene_check(m, scene, w->results[s].q, &w->kinematics, &w->geometry, &pair);
        }
        if (collision == NC_COLLISION_INVALID) {
            out->seed = UINT32_MAX;
            out->collision = collision;
            out->pair = pair;
            return out->status;
        }
        out->checked++;
        if (collision == NC_COLLISION_CLEAR || k == 0) {
            out->seed = s;
            out->collision = collision;
            out->pair = pair;
            out->fraction = fraction;
        }
        if (collision == NC_COLLISION_CLEAR) {
            out->status = NC_CLEAR_FOUND;
            return out->status;
        }
        rejected |= UINT32_C(1) << s;
    }
    out->status = out->converged ? NC_CLEAR_BLOCKED : NC_CLEAR_NO_CONVERGENCE;
    return out->status;
}
