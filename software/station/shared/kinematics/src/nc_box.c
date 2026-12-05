#include "nc_internal.h"
#include <float.h>

/* Solve the equality subproblem on the free coordinates using LDL^T. The
 * factor and vectors have fixed capacity; no heap or variable-sized arrays.
 * A nonpositive/nonfinite pivot is a numeric failure, never an accepted solve.
 */
static int solve_free(uint32_t n, const nc_ik_workspace *w, const int active[NC_IK_MAX_DOF],
                      double candidate[NC_IK_MAX_DOF]) {
    double factor[NC_IK_MAX_DOF][NC_IK_MAX_DOF], y[NC_IK_MAX_DOF];
    uint32_t indices[NC_IK_MAX_DOF], count = 0, i, j, k;
    for (i = 0; i < n; i++) {
        candidate[i] = w->step[i];
        if (!active[i])
            indices[count++] = i;
    }
    for (i = 0; i < count; i++) {
        const uint32_t row = indices[i];
        double rhs = w->rhs[row];
        for (j = 0; j < n; j++)
            if (active[j])
                rhs -= w->h[row][j] * w->step[j];
        for (j = 0; j < i; j++) {
            double value = w->h[row][indices[j]];
            for (k = 0; k < j; k++)
                value -= factor[i][k] * factor[k][k] * factor[j][k];
            factor[i][j] = value / factor[j][j];
            rhs -= factor[i][j] * y[j];
            if (!isfinite(factor[i][j]))
                return 0;
        }
        {
            double pivot = w->h[row][row];
            for (j = 0; j < i; j++)
                pivot -= factor[i][j] * factor[i][j] * factor[j][j];
            if (!(pivot > 0.0) || !isfinite(pivot) || !isfinite(rhs))
                return 0;
            factor[i][i] = pivot;
            y[i] = rhs;
        }
    }
    for (i = count; i > 0; i--) {
        const uint32_t row = i - 1u;
        double value = y[row] / factor[row][row];
        for (j = i; j < count; j++)
            value -= factor[j][row] * candidate[indices[j]];
        if (!isfinite(value))
            return 0;
        candidate[indices[row]] = value;
    }
    return 1;
}

/* Minimize 1/2 x^T H x - rhs^T x within low/high. Zero must be feasible.
 * Active-set iterations stay feasible; the outer IK solver independently
 * checks the actual nonlinear cost before accepting the resulting step.
 * Result: 0 numeric/invalid, 1 projected-gradient check passed, 2 a feasible
 * partial step (iteration budget or residual accuracy not certified).
 * Neither 1 nor 2 certifies IK success or exact mathematical QP optimality.
 */
int nc_box_step(uint32_t n, nc_ik_workspace *w) {
    int active[NC_IK_MAX_DOF] = {0}; /* -1 lower, +1 upper, +2 fixed, 0 free */
    double candidate[NC_IK_MAX_DOF];
    uint32_t i, j, iteration;
    if (!w || n == 0 || n > NC_IK_MAX_DOF)
        return 0;
    for (i = 0; i < n; i++) {
        if (!isfinite(w->rhs[i]) || !isfinite(w->low[i]) || !isfinite(w->high[i]) ||
            w->low[i] > 0.0 || w->high[i] < 0.0)
            return 0;
        w->step[i] = 0.0;
        active[i] = w->low[i] == w->high[i] ? 2 : 0;
        for (j = 0; j < n; j++)
            if (!isfinite(w->h[i][j]) || w->h[i][j] != w->h[j][i])
                return 0;
    }
    for (iteration = 0; iteration < 8u * n + 16u; iteration++) {
        uint32_t blocking = n, release = n;
        int bound = 0;
        int residual_ok = 1;
        double fraction = 1.0, worst = 0.0;
        if (!solve_free(n, w, active, candidate))
            return 0;
        for (i = 0; i < n; i++) {
            if (!active[i]) {
                const double direction = candidate[i] - w->step[i];
                double hit = 1.0;
                int side = 0;
                if (!isfinite(direction))
                    return 0;
                if (candidate[i] < w->low[i] && direction < 0.0) {
                    hit = (w->low[i] - w->step[i]) / direction;
                    side = -1;
                } else if (candidate[i] > w->high[i] && direction > 0.0) {
                    hit = (w->high[i] - w->step[i]) / direction;
                    side = 1;
                }
                if (side && hit <= fraction) {
                    fraction = nc_clamp(hit, 0.0, 1.0);
                    blocking = i;
                    bound = side;
                }
            }
        }
        for (i = 0; i < n; i++) {
            if (!active[i]) {
                const double value = blocking == n
                                         ? candidate[i]
                                         : w->step[i] + fraction * (candidate[i] - w->step[i]);
                if (!isfinite(value))
                    return 0;
                w->step[i] = nc_clamp(value, w->low[i], w->high[i]);
            }
        }
        if (blocking != n) {
            active[blocking] = bound;
            w->step[blocking] = bound < 0 ? w->low[blocking] : w->high[blocking];
            continue;
        }
        for (i = 0; i < n; i++) {
            if (active[i] != 2) {
                double gradient = -w->rhs[i], scale = 1.0 + fabs(w->rhs[i]), violation;
                for (j = 0; j < n; j++) {
                    const double term = w->h[i][j] * w->step[j];
                    gradient += term;
                    scale += fabs(term);
                }
                if (!isfinite(gradient) || !isfinite(scale))
                    return 0;
                if (!active[i]) {
                    if (fabs(gradient) > 64.0 * DBL_EPSILON * scale)
                        residual_ok = 0;
                    continue;
                }
                violation = active[i] < 0 ? -gradient : gradient;
                if (violation > 64.0 * DBL_EPSILON * scale && violation > worst) {
                    worst = violation;
                    release = i;
                }
            }
        }
        if (release == n)
            return residual_ok ? 1 : 2;
        active[release] = 0;
    }
    return 2;
}
