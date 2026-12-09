#include "nc_internal.h"
#include <float.h>

/* Solve the equality subproblem on the free coordinates using LDL^T. The
 * factor and vectors have fixed capacity; no heap or variable-sized arrays.
 * A nonpositive/nonfinite pivot is a numeric failure, never an accepted solve.
 */
/* Each guard stands before the operation it protects, so every computed
 * value is finite. Pivots stay in (0, BOX_PIVOT], multipliers within BOX_L,
 * forward values within BOX_Y and solutions within BOX_V. A rejected guard is
 * a numeric failure, as a non-finite value was before. */
#define BOX_PIVOT 1e130
#define BOX_L 1e85
#define BOX_Y 1e200
#define BOX_V 1e150
/* A guard |a| <= K*p bounds the quotient a/p even for a subnormal p: K*p
 * itself stays normal, so its rounding is relative. The quotient helpers
 * walk that argument as assertions instead of global lemmas, which as
 * hypotheses of every goal swamp the solvers. */
/*@ predicate box_ratio(double a, double p, real bound) =
        \is_finite(\round_double(\NearestEven,a/p)) &&
        \abs(\round_double(\NearestEven,a/p)) <= bound;
*/
/*@ predicate ldl_done{L}(double (*f)[16], double *y, integer count, integer k) =
        (\forall integer t,s; 0 <= s < k && s < t < count ==> \initialized(&f[t][s]) &&
            \is_finite(f[t][s]) && -1.0000001e85 <= f[t][s] <= 1.0000001e85) &&
        (\forall integer s; 0 <= s < k ==> \initialized(&f[s][s]) && \is_finite(f[s][s]) &&
            0.0 < f[s][s] <= 1.0000001e130 && \initialized(&y[s]) && \is_finite(y[s]) &&
            -1e200 <= y[s] <= 1e200);
    predicate ldl_open_rows{L}(double (*f)[16], integer from, integer count, integer k, real grow) =
        \forall integer t,s; k <= s <= t && from <= t < count ==> \initialized(&f[t][s]) &&
            \is_finite(f[t][s]) && -1.0000001e130 - grow <= f[t][s] <= 1.0000001e130 + grow;
    predicate ldl_open_rhs{L}(double *y, integer from, integer count, real grow) =
        \forall integer t; from <= t < count ==> \initialized(&y[t]) && \is_finite(y[t]) &&
            -1.7e137 - grow <= y[t] <= 1.7e137 + grow;
    predicate ldl_column_scaled{L}(double (*f)[16], integer from, integer to, integer k) =
        \forall integer t; from <= t < to ==> \initialized(&f[t][k]) && \is_finite(f[t][k]) &&
            -1.0000001e85 <= f[t][k] <= 1.0000001e85;
*/

/*@ requires 1 <= n <= 16;
    requires \valid_read(w) && \valid_read(active+(0..15)) && \valid(candidate+(0..15));
    requires \valid(indices+(0..15));
    requires \separated(candidate+(0..15),w,active+(0..15),indices+(0..15));
    requires \separated(indices+(0..15),w,active+(0..15));
    requires \initialized(active+(0..n-1));
    requires \forall integer i; 0 <= i < n ==> \initialized(&w->step[i]) &&
        \is_finite(w->step[i]) && -1e6 <= w->step[i] <= 1e6;
    terminates \true; exits \false;
    assigns candidate[0..n-1],indices[0..15];
    ensures gather_count: \result <= n;
    ensures gather_indices: \forall integer t; 0 <= t < 16 ==>
        \initialized(&indices[t]) && 0 <= indices[t] < n;
    ensures gather_candidate: \forall integer t; 0 <= t < n ==>
        \initialized(&candidate[t]) && \is_finite(candidate[t]) &&
        -1.1e150 <= candidate[t] <= 1.1e150;
*/
static uint32_t free_gather(uint32_t n, const nc_ik_workspace *w, const int active[NC_IK_MAX_DOF],
                            double candidate[NC_IK_MAX_DOF], uint32_t indices[NC_IK_MAX_DOF]) {
    uint32_t count = 0, i;
    /*@ loop invariant 0 <= i <= 16;
        loop invariant \forall integer t; 0 <= t < i ==> \initialized(&indices[t]) && indices[t] == 0;
        loop assigns i,indices[0..15];
        loop variant 16-i; */
    for (i = 0; i < NC_IK_MAX_DOF; i++)
        indices[i] = 0;
    /*@ loop invariant 0 <= i <= n && 0 <= count <= i;
        loop invariant \forall integer t; 0 <= t < 16 ==>
            \initialized(&indices[t]) && 0 <= indices[t] < n;
        loop invariant \forall integer t; 0 <= t < i ==>
            \initialized(&candidate[t]) && \is_finite(candidate[t]) &&
            -1.1e150 <= candidate[t] <= 1.1e150;
        loop assigns i,count,indices[0..15],candidate[0..n-1];
        loop variant n-i; */
    for (i = 0; i < n; i++) {
        candidate[i] = w->step[i];
        if (!active[i])
            indices[count++] = i;
    }
    return count;
}

/*@ requires \is_finite(rhs) && -1e140 <= rhs <= 1e140;
    requires \is_finite(entry) && -1.0000001e130 <= entry <= 1.0000001e130;
    requires \is_finite(step) && -1e6 <= step <= 1e6;
    terminates \true; exits \false;
    assigns \nothing;
    ensures form_bound: \is_finite(\result) && \abs(\result) <= \abs(rhs) + 1.01e136;
*/
static double form_term(double rhs, double entry, double step) {
    return rhs - entry * step;
}

/*@ requires 1 <= n <= 16 && count <= n;
    requires \valid_read(w) && \valid_read(active+(0..15)) && \valid_read(indices+(0..15));
    requires \valid(factor+(0..15)) && \valid(y+(0..15));
    requires \separated(factor+(0..15),y+(0..15),w,active+(0..15),indices+(0..15));
    requires \separated(y+(0..15),w,active+(0..15),indices+(0..15));
    requires \initialized(active+(0..n-1));
    requires \forall integer t; 0 <= t < 16 ==> \initialized(&indices[t]) && 0 <= indices[t] < n;
    requires \forall integer i; 0 <= i < n ==> \initialized(&w->step[i]) &&
        \is_finite(w->step[i]) && -1e6 <= w->step[i] <= 1e6;
    requires \forall integer i; 0 <= i < n ==> \initialized(&w->rhs[i]) &&
        \is_finite(w->rhs[i]) && -1.0000001e130 <= w->rhs[i] <= 1.0000001e130;
    requires \forall integer i,j; 0 <= i < n && 0 <= j < n ==> \initialized(&w->h[i][j]) &&
        \is_finite(w->h[i][j]) && -1.0000001e130 <= w->h[i][j] <= 1.0000001e130;
    terminates \true; exits \false;
    assigns factor[0..count-1][0..count-1],y[0..count-1];
    ensures form_rows: ldl_open_rows(factor,0,count,0,0);
    ensures form_rhs: ldl_open_rhs(y,0,count,0);
*/
static void free_form(uint32_t n, uint32_t count, const nc_ik_workspace *w,
                      const int active[NC_IK_MAX_DOF], const uint32_t indices[NC_IK_MAX_DOF],
                      double factor[][NC_IK_MAX_DOF], double y[NC_IK_MAX_DOF]) {
    uint32_t i, j;
    /*@ loop invariant 0 <= i <= count;
        loop invariant ldl_open_rows(factor,0,i,0,0) && ldl_open_rhs(y,0,i,0);
        loop assigns i,j,factor[0..count-1][0..count-1],y[0..count-1];
        loop variant count-i; */
    for (i = 0; i < count; i++) {
        const uint32_t row = indices[i];
        double rhs = w->rhs[row];
        /*@ loop invariant 0 <= j <= n;
            loop invariant \is_finite(rhs) && -1.0000001e130 - j*1.01e136 <= rhs <= 1.0000001e130 + j*1.01e136;
            loop assigns j,rhs;
            loop variant n-j; */
        for (j = 0; j < n; j++)
            if (active[j])
                rhs = form_term(rhs, w->h[row][j], w->step[j]);
        y[i] = rhs;
        /*@ loop invariant 0 <= j <= i+1;
            loop invariant \forall integer s; 0 <= s < j ==> \initialized(&factor[i][s]) &&
                \is_finite(factor[i][s]) && -1.0000001e130 <= factor[i][s] <= 1.0000001e130;
            loop assigns j,factor[i][0..i];
            loop variant i+1-j; */
        for (j = 0; j <= i; j++)
            factor[i][j] = w->h[row][indices[j]];
    }
}

/*@ requires \valid(cell) && \valid(rhs) && \separated(cell,rhs);
    requires \is_finite(pivot) && 0.0 < pivot <= 1.0000001e130;
    requires \is_finite(source) && -1e200 <= source <= 1e200;
    requires \initialized(cell) && \is_finite(*cell);
    requires \initialized(rhs) && \is_finite(*rhs) && -1e287 <= *rhs <= 1e287;
    terminates \true; exits \false;
    assigns *cell,*rhs;
    ensures entry_status: \result == 0 || \result == 1;
    ensures entry_ratio: \result == 1 ==> \initialized(cell) && \is_finite(*cell) &&
        -1.0000001e85 <= *cell <= 1.0000001e85;
    ensures entry_rhs: \result == 1 ==> \initialized(rhs) && \is_finite(*rhs) &&
        \abs(*rhs) <= \abs(\old(*rhs)) + 1.01e285;
*/
static int scale_entry(double pivot, double source, double *cell, double *rhs) {
    const double value = *cell;
    if (!(fabs(value) <= BOX_L * pivot))
        return 0;
    /*@ assert entry_guard: \abs(value) <= \round_double(\NearestEven,(double)1e85*pivot); */
    /*@ assert entry_exact: (real)pivot == (real)\round_double(\NearestEven,(real)pivot); */
    /*@ assert entry_gap: 4e-324 <= pivot; */
    /*@ assert entry_product:
            \round_double(\NearestEven,(double)1e85*pivot) <= (double)1e85*pivot*1.0000000000000003; */
    /*@ assert entry_real: \abs((real)value/pivot) <= 1.0000000000000003e85; */
    /*@ assert entry_quotient: box_ratio(value,pivot,1.0000001e85); */
    const double ratio = value / pivot;
    *cell = ratio;
    *rhs -= ratio * source;
    return 1;
}

/*@ requires \is_finite(lower) && -1.0000001e85 <= lower <= 1.0000001e85;
    requires \is_finite(pivot) && 0.0 < pivot <= 1.0000001e130;
    terminates \true; exits \false;
    assigns \nothing;
    ensures weight_bound: \is_finite(\result) && -1.0000003e215 <= \result <= 1.0000003e215;
*/
static double update_weight(double lower, double pivot) {
    return lower * pivot;
}

/*@ requires \valid(cell) && \initialized(cell) && \is_finite(*cell) && -1e302 <= *cell <= 1e302;
    requires \is_finite(weighted) && -1.0000003e215 <= weighted <= 1.0000003e215;
    requires \is_finite(lower) && -1.0000001e85 <= lower <= 1.0000001e85;
    terminates \true; exits \false;
    assigns *cell;
    ensures cell_bound: \initialized(cell) && \is_finite(*cell) &&
        \abs(*cell) <= \abs(\old(*cell)) + 1.01e300;
*/
static void update_cell(double weighted, double lower, double *cell) {
    *cell -= weighted * lower;
}

/*@ requires \valid(cell) && \initialized(cell) && \is_finite(*cell) && -1e302 <= *cell <= 1e302;
    requires \is_finite(lower) && -1.0000001e85 <= lower <= 1.0000001e85;
    requires \is_finite(pivot) && 0.0 < pivot <= 1.0000001e130;
    terminates \true; exits \false;
    assigns *cell;
    ensures diagonal_bound: \initialized(cell) && \is_finite(*cell) &&
        \abs(*cell) <= \abs(\old(*cell)) + 1.01e300;
*/
static void update_diagonal(double lower, double pivot, double *cell) {
    *cell -= lower * lower * pivot;
}

/*@ requires \valid(value);
    requires \is_finite(numerator) && \is_finite(diagonal) && 0.0 < diagonal <= 1.0000001e130;
    terminates \true; exits \false;
    assigns *value;
    ensures start_status: \result == 0 || \result == 1;
    ensures start_value: \result == 1 ==> \initialized(value) && \is_finite(*value) &&
        -1.0000001e150 <= *value <= 1.0000001e150;
*/
static int back_start(double numerator, double diagonal, double *value) {
    if (!(fabs(numerator) <= BOX_V * diagonal))
        return 0;
    /*@ assert start_guard:
            \abs(numerator) <= \round_double(\NearestEven,(double)1e150*diagonal); */
    /*@ assert start_exact: (real)diagonal == (real)\round_double(\NearestEven,(real)diagonal); */
    /*@ assert start_gap: 4e-324 <= diagonal; */
    /*@ assert start_product: \round_double(\NearestEven,(double)1e150*diagonal) <=
            (double)1e150*diagonal*1.0000000000000003; */
    /*@ assert start_real: \abs((real)numerator/diagonal) <= 1.0000000000000003e150; */
    /*@ assert start_quotient: box_ratio(numerator,diagonal,1.0000001e150); */
    *value = numerator / diagonal;
    return 1;
}

/*@ requires \is_finite(value) && -1e237 <= value <= 1e237;
    requires \is_finite(lower) && -1.0000001e85 <= lower <= 1.0000001e85;
    requires \is_finite(solved) && -1.1e150 <= solved <= 1.1e150;
    terminates \true; exits \false;
    assigns \nothing;
    ensures term_bound: \is_finite(\result) && \abs(\result) <= \abs(value) + 1.2e235;
*/
static double back_term(double value, double lower, double solved) {
    return value - lower * solved;
}

/*@ requires k < count <= 16;
    requires \valid(factor+(0..15)) && \valid(y+(0..15)) && \separated(factor+(0..15),y+(0..15));
    requires \is_finite(pivot) && 0.0 < pivot <= 1.0000001e130;
    requires \initialized(&y[k]) && \is_finite(y[k]) && -1e200 <= y[k] <= 1e200;
    requires ldl_open_rows(factor,k+1,count,k,k*1.01e300) && ldl_open_rhs(y,k+1,count,k*1.01e285);
    requires ldl_done(factor,y,count,k) && \initialized(&factor[k][k]);
    terminates \true; exits \false;
    assigns factor[k+1..count-1][k],y[k+1..count-1];
    ensures scale_status: \result == 0 || \result == 1;
    ensures scale_column: \result == 1 ==> ldl_column_scaled(factor,k+1,count,k);
    ensures scale_rhs: \result == 1 ==> ldl_open_rhs(y,k+1,count,(k+1)*1.01e285);
    ensures scale_rest: ldl_open_rows(factor,k+1,count,k+1,k*1.01e300);
    ensures scale_prefix: ldl_done(factor,y,count,k) && \initialized(&factor[k][k]) &&
        factor[k][k] == \old(factor[k][k]) && \initialized(&y[k]) && y[k] == \old(y[k]);
*/
static int free_scale(uint32_t count, uint32_t k, double pivot, double factor[][NC_IK_MAX_DOF],
                      double y[NC_IK_MAX_DOF]) {
    const double source = y[k];
    uint32_t i;
    /*@ loop invariant k+1 <= i <= count;
        loop invariant ldl_column_scaled(factor,k+1,i,k);
        loop invariant scale_kept: ldl_open_rows(factor,k+1,count,k+1,k*1.01e300);
        loop invariant scale_prefix: ldl_done(factor,y,count,k) && \initialized(&factor[k][k]) &&
            factor[k][k] == \at(factor[k][k],Pre) && \initialized(&y[k]) && y[k] == \at(y[k],Pre);
        loop invariant ldl_open_rhs(y,k+1,i,(k+1)*1.01e285) && ldl_open_rhs(y,i,count,k*1.01e285);
        loop invariant \forall integer t; i <= t < count ==> \initialized(&factor[t][k]) &&
            \is_finite(factor[t][k]) && -1.0000001e130 - k*1.01e300 <= factor[t][k] <= 1.0000001e130 + k*1.01e300;
        loop assigns i,factor[k+1..count-1][k],y[k+1..count-1];
        loop variant count-i; */
    for (i = k + 1u; i < count; i++) {
        if (!scale_entry(pivot, source, &factor[i][k], &y[i]))
            return 0;
    }
    return 1;
}

/*@ requires k < i < 16;
    requires \valid(factor+(0..15));
    requires \is_finite(pivot) && 0.0 < pivot <= 1.0000001e130;
    requires ldl_column_scaled(factor,k+1,i+1,k);
    requires ldl_open_rows(factor,k+1,i,k+1,(k+1)*1.01e300);
    requires \forall integer s; k < s <= i ==> \initialized(&factor[i][s]) &&
        \is_finite(factor[i][s]) && -1.0000001e130 - k*1.01e300 <= factor[i][s] <= 1.0000001e130 + k*1.01e300;
    terminates \true; exits \false;
    assigns factor[i][k+1..i];
    ensures update_rows: ldl_open_rows(factor,k+1,i+1,k+1,(k+1)*1.01e300);
    ensures update_row: \forall integer s; k < s <= i ==> \initialized(&factor[i][s]) &&
        \is_finite(factor[i][s]) &&
        -1.0000001e130 - (k+1)*1.01e300 <= factor[i][s] <= 1.0000001e130 + (k+1)*1.01e300;
*/
static void free_update_row(uint32_t k, uint32_t i, double pivot, double factor[][NC_IK_MAX_DOF]) {
    const double lower = factor[i][k];
    uint32_t j;
    if (i > k + 1u) {
        const double weighted = update_weight(lower, pivot);
        /*@ loop invariant k+1 <= j <= i;
            loop invariant \forall integer s; k < s < j ==> \initialized(&factor[i][s]) &&
                \is_finite(factor[i][s]) &&
                -1.0000001e130 - (k+1)*1.01e300 <= factor[i][s] <= 1.0000001e130 + (k+1)*1.01e300;
            loop invariant update_pending: \forall integer s; j <= s <= i ==>
                \initialized(&factor[i][s]) && \is_finite(factor[i][s]) &&
                -1.0000001e130 - k*1.01e300 <= factor[i][s] <= 1.0000001e130 + k*1.01e300;
            loop invariant update_column: ldl_column_scaled(factor,k+1,i+1,k);
            loop assigns j,factor[i][k+1..i-1];
            loop variant i-j; */
        for (j = k + 1u; j < i; j++)
            update_cell(weighted, factor[j][k], &factor[i][j]);
    }
    update_diagonal(lower, pivot, &factor[i][i]);
}

/* Right-looking LDL: every cell still receives k=0,1,... updates
 * in the original order. Diagonal products keep (L*L)*D, while
 * off-diagonal products keep (L*D)*L. No reassociation or FMA. */
/*@ requires k < count <= 16;
    requires \valid(factor+(0..15)) && \valid(y+(0..15)) && \separated(factor+(0..15),y+(0..15));
    requires ldl_done(factor,y,count,k) && ldl_open_rows(factor,k,count,k,k*1.01e300) &&
        ldl_open_rhs(y,k,count,k*1.01e285);
    terminates \true; exits \false;
    assigns factor[0..15][0..15],y[0..15];
    ensures column_status: \result == 0 || \result == 1;
    ensures column_done: \result == 1 ==> ldl_done(factor,y,count,k+1) &&
        ldl_open_rows(factor,k+1,count,k+1,(k+1)*1.01e300) &&
        ldl_open_rhs(y,k+1,count,(k+1)*1.01e285);
*/
static int free_column(uint32_t count, uint32_t k, double factor[][NC_IK_MAX_DOF],
                       double y[NC_IK_MAX_DOF]) {
    const double pivot = factor[k][k];
    uint32_t i;
    if (!(pivot > 0.0) || !(pivot <= BOX_PIVOT) || !(fabs(y[k]) <= BOX_Y))
        return 0;
    if (!free_scale(count, k, pivot, factor, y))
        return 0;
    /*@ loop invariant k+1 <= i <= count;
        loop invariant ldl_column_scaled(factor,k+1,count,k);
        loop invariant column_kept: ldl_done(factor,y,count,k) && factor[k][k] == pivot &&
            \initialized(&factor[k][k]) && \initialized(&y[k]) && \is_finite(y[k]) &&
            -1e200 <= y[k] <= 1e200;
        loop invariant ldl_open_rows(factor,k+1,i,k+1,(k+1)*1.01e300);
        loop invariant ldl_open_rows(factor,i,count,k+1,k*1.01e300);
        loop invariant column_rhs: ldl_open_rhs(y,k+1,count,(k+1)*1.01e285);
        loop assigns i,factor[k+1..count-1][k+1..count-1];
        loop variant count-i; */
    for (i = k + 1u; i < count; i++)
        free_update_row(k, i, pivot, factor);
    return 1;
}

/*@ requires 1 <= n <= 16 && count <= n;
    requires \valid(factor+(0..15)) && \valid(y+(0..15)) && \valid_read(indices+(0..15));
    requires \valid(candidate+(0..15));
    requires \separated(candidate+(0..15),factor+(0..15),y+(0..15),indices+(0..15));
    requires \forall integer t; 0 <= t < 16 ==> \initialized(&indices[t]) && 0 <= indices[t] < n;
    requires ldl_done(factor,y,count,count);
    requires \forall integer t; 0 <= t < n ==> \initialized(&candidate[t]) &&
        \is_finite(candidate[t]) && -1.1e150 <= candidate[t] <= 1.1e150;
    terminates \true; exits \false;
    assigns candidate[0..n-1];
    ensures back_status: \result == 0 || \result == 1;
    ensures back_solution: \forall integer t; 0 <= t < n ==> \initialized(&candidate[t]) &&
        \is_finite(candidate[t]) && -1.1e150 <= candidate[t] <= 1.1e150;
*/
static int free_back(uint32_t n, uint32_t count, double factor[][NC_IK_MAX_DOF],
                     const double y[NC_IK_MAX_DOF], const uint32_t indices[NC_IK_MAX_DOF],
                     double candidate[NC_IK_MAX_DOF]) {
    uint32_t i, j;
    (void)n;
    /*@ loop invariant 0 <= i <= count;
        loop invariant back_factor: ldl_done(factor,y,count,count);
        loop invariant \forall integer t; 0 <= t < n ==> \initialized(&candidate[t]) &&
            \is_finite(candidate[t]) && -1.1e150 <= candidate[t] <= 1.1e150;
        loop assigns i,j,candidate[0..n-1];
        loop variant i; */
    for (i = count; i > 0; i--) {
        const uint32_t row = i - 1u;
        const double diagonal = factor[row][row];
        /*@ assert back_diagonal: \is_finite(diagonal) && 0.0 < diagonal <= 1.0000001e130; */
        double value;
        if (!back_start(y[row], diagonal, &value))
            return 0;
        /*@ loop invariant i <= j <= count;
            loop invariant \is_finite(value) &&
                -1.0000001e150 - (j-i)*1.2e235 <= value <= 1.0000001e150 + (j-i)*1.2e235;
            loop assigns j,value;
            loop variant count-j; */
        for (j = i; j < count; j++)
            value = back_term(value, factor[j][row], candidate[indices[j]]);
        if (!(fabs(value) <= BOX_V))
            return 0;
        candidate[indices[row]] = value;
    }
    return 1;
}

/*@ requires 1 <= n <= 16;
    requires \valid_read(w) && \valid_read(active+(0..15)) && \valid(candidate+(0..15));
    requires \separated(candidate+(0..15),w) && \separated(candidate+(0..15),active+(0..15));
    requires \separated(w,active+(0..15));
    requires \initialized(active+(0..n-1));
    requires \forall integer i; 0 <= i < n ==> \initialized(&w->step[i]) &&
        \is_finite(w->step[i]) && -1e6 <= w->step[i] <= 1e6;
    requires \forall integer i; 0 <= i < n ==> \initialized(&w->rhs[i]) &&
        \is_finite(w->rhs[i]) && -1.0000001e130 <= w->rhs[i] <= 1.0000001e130;
    requires \forall integer i,j; 0 <= i < n && 0 <= j < n ==> \initialized(&w->h[i][j]) &&
        \is_finite(w->h[i][j]) && -1.0000001e130 <= w->h[i][j] <= 1.0000001e130;
    terminates \true; exits \false;
    assigns candidate[0..n-1];
    ensures free_status: \result == 0 || \result == 1;
    ensures free_solution: \result == 1 ==> \forall integer i; 0 <= i < n ==>
        \initialized(&candidate[i]) && \is_finite(candidate[i]) &&
        -1.1e150 <= candidate[i] <= 1.1e150;
*/
static int solve_free(uint32_t n, const nc_ik_workspace *w, const int active[NC_IK_MAX_DOF],
                      double candidate[NC_IK_MAX_DOF]) {
    double factor[NC_IK_MAX_DOF][NC_IK_MAX_DOF], y[NC_IK_MAX_DOF];
    uint32_t indices[NC_IK_MAX_DOF], count = 0, k;
    int solved = 0;
    /* Initialized before each call so that WP sees the stored result as initialized. */
    count = free_gather(n, w, active, candidate, indices);
    free_form(n, count, w, active, indices, factor, y);
    /*@ loop invariant 0 <= k <= count;
        loop invariant ldl_done(&factor[0],&y[0],count,k) &&
            ldl_open_rows(&factor[0],k,count,k,k*1.01e300) && ldl_open_rhs(&y[0],k,count,k*1.01e285);
        loop invariant solve_candidate: \forall integer t; 0 <= t < n ==>
            \initialized(&candidate[t]) && \is_finite(candidate[t]) &&
            -1.1e150 <= candidate[t] <= 1.1e150;
        loop assigns k,factor[0..15][0..15],y[0..15];
        loop variant count-k; */
    for (k = 0; k < count; k++)
        if (!free_column(count, k, factor, y))
            return 0;
    solved = free_back(n, count, factor, y, indices, candidate);
    return solved;
}

/*@ predicate box_checked{L}(nc_ik_workspace *w, integer n) =
        \forall integer t; 0 <= t < n ==>
            \initialized(&w->rhs[t]) && \is_finite(w->rhs[t]) &&
            -1.0000001e130 <= w->rhs[t] <= 1.0000001e130 &&
            \initialized(&w->low[t]) && \is_finite(w->low[t]) && -1e6 <= w->low[t] <= 0.0 &&
            \initialized(&w->high[t]) && \is_finite(w->high[t]) && 0.0 <= w->high[t] <= 1e6 &&
            (\forall integer s; 0 <= s < n ==> \initialized(&w->h[t][s]) &&
                \is_finite(w->h[t][s]) && -1.0000001e130 <= w->h[t][s] <= 1.0000001e130);
    predicate box_feasible{L}(nc_ik_workspace *w, integer n) =
        \forall integer t; 0 <= t < n ==> \initialized(&w->step[t]) &&
            \is_finite(w->step[t]) && w->low[t] <= w->step[t] <= w->high[t];
*/

/*@ requires \is_finite(low) && \is_finite(high);
    terminates \true; exits \false;
    assigns \nothing;
    ensures initial_value: -1 <= \result <= 2;
*/
static int box_initial(double low, double high, int hint) {
    return low == high   ? 2
           : hint == -1  ? -1
           : hint == 1   ? 1
           : low == 0.0  ? -1
           : high == 0.0 ? 1
                         : 0;
}

/*@ requires 1 <= n <= 16 && \valid(w) && \valid(active+(0..15));
    requires guess == \null || \valid_read(guess+(0..15));
    requires \separated(active+(0..15),w) && (guess == \null || \separated(guess+(0..15),w));
    requires guess == \null || \separated(guess+(0..15),active+(0..15));
    requires \forall integer i; 0 <= i < n ==>
        \initialized(&w->rhs[i]) && \is_finite(w->rhs[i]) &&
        \initialized(&w->low[i]) && \is_finite(w->low[i]) &&
        \initialized(&w->high[i]) && \is_finite(w->high[i]);
    requires \forall integer i,j; 0 <= i < n && 0 <= j < n ==>
        \initialized(&w->h[i][j]) && \is_finite(w->h[i][j]);
    requires guess != \null ==> \initialized(guess+(0..n-1));
    requires \initialized(active+(0..15));
    terminates \true; exits \false;
    assigns active[0..n-1],w->step[0..n-1];
    ensures start_status: \result == 0 || \result == 1;
    ensures start_active: \initialized(active+(0..15));
    ensures start_ready: \result == 1 ==> box_checked(w,n) && box_feasible(w,n);
*/
static int box_start(uint32_t n, nc_ik_workspace *w, const int guess[NC_IK_MAX_DOF],
                     int active[NC_IK_MAX_DOF]) {
    uint32_t i, j;
    /*@ loop invariant 0 <= i <= n;
        loop invariant box_checked(w,i) && box_feasible(w,i);
        loop invariant \forall integer t; i <= t < n ==> \initialized(&w->rhs[t]) &&
            \is_finite(w->rhs[t]);
        loop invariant \initialized(active+(0..15));
        loop assigns i,j,active[0..n-1],w->step[0..n-1];
        loop variant n-i; */
    for (i = 0; i < n; i++) {
        if (!(fabs(w->rhs[i]) <= 1e130) || !(w->low[i] >= -1e6) || !(w->high[i] <= 1e6) ||
            w->low[i] > 0.0 || w->high[i] < 0.0)
            return 0;
        active[i] = box_initial(w->low[i], w->high[i], guess ? guess[i] : 0);
        w->step[i] = active[i] == -1 ? w->low[i] : active[i] == 1 ? w->high[i] : 0.0;
        /*@ loop invariant 0 <= j <= n;
            loop invariant \forall integer s; 0 <= s < j ==>
                -1.0000001e130 <= w->h[i][s] <= 1.0000001e130;
            loop assigns j;
            loop variant n-j; */
        for (j = 0; j < n; j++)
            if (!(fabs(w->h[i][j]) <= 1e130) || w->h[i][j] != w->h[j][i])
                return 0;
    }
    return 1;
}

/* A ratio above 2 can never be taken, so it is not computed: the quotient
 * could overflow. */
/*@ requires \valid(hit) && \initialized(hit) && *hit == 1.0;
    requires \is_finite(target) && -1.1e150 <= target <= 1.1e150;
    requires \is_finite(low) && \is_finite(high) && -1e6 <= low <= high <= 1e6;
    requires \is_finite(step) && low <= step <= high;
    requires \is_finite(direction) && direction == (double)(target - step);
    terminates \true; exits \false;
    assigns *hit;
    ensures side_value: \result == -1 || \result == 0 || \result == 1;
    ensures side_hit: \initialized(hit) && \is_finite(*hit) && -2.0000001 <= *hit <= 2.0000001;
*/
static int box_side(double target, double low, double high, double step, double direction,
                    double *hit) {
    int side = 0;
    if (target < low && direction < 0.0) {
        const double gap = low - step;
        if (fabs(gap) <= -2.0 * direction) {
            /*@ assert side_low_gap: \abs(gap) <= -2.0 * direction; */
            /*@ assert side_low_real: \abs((real)gap / direction) <= 2.0; */
            *hit = gap / direction;
            side = -1;
        }
    } else if (target > high && direction > 0.0) {
        const double gap = high - step;
        if (fabs(gap) <= 2.0 * direction) {
            /*@ assert side_high_gap: \abs(gap) <= 2.0 * direction; */
            /*@ assert side_high_real: \abs((real)gap / direction) <= 2.0; */
            *hit = gap / direction;
            side = 1;
        }
    }
    return side;
}

/*@ requires 1 <= n <= 16 && \valid_read(w) && \valid_read(active+(0..15));
    requires \valid_read(candidate+(0..15)) && \valid(blocking) && \valid(bound) &&
        \valid(fraction);
    requires \separated(blocking,bound,fraction,w,active+(0..15),candidate+(0..15));
    requires box_checked(w,n) && box_feasible(w,n) && \initialized(active+(0..15));
    requires \forall integer t; 0 <= t < n ==> \initialized(&candidate[t]) &&
        \is_finite(candidate[t]) && -1.1e150 <= candidate[t] <= 1.1e150;
    terminates \true; exits \false;
    assigns *blocking,*bound,*fraction;
    ensures blocking_status: \result == 0 || \result == 1;
    ensures blocking_found: \result == 1 ==> \initialized(blocking) && *blocking <= n &&
        \initialized(bound) && (*bound == -1 || *bound == 0 || *bound == 1) &&
        \initialized(fraction) && \is_finite(*fraction) && 0.0 <= *fraction <= 1.0;
*/
static int box_blocking(uint32_t n, const nc_ik_workspace *w, const int active[NC_IK_MAX_DOF],
                        const double candidate[NC_IK_MAX_DOF], uint32_t *blocking, int *bound,
                        double *fraction) {
    uint32_t i, index = n;
    int found = 0;
    double limit = 1.0;
    /*@ loop invariant 0 <= i <= n && 0 <= index <= n;
        loop invariant found == -1 || found == 0 || found == 1;
        loop invariant \is_finite(limit) && 0.0 <= limit <= 1.0;
        loop assigns i,index,found,limit;
        loop variant n-i; */
    for (i = 0; i < n; i++) {
        if (!active[i]) {
            const double direction = candidate[i] - w->step[i];
            double hit = 1.0;
            int side = 0;
            if (!isfinite(direction))
                return 0;
            side = box_side(candidate[i], w->low[i], w->high[i], w->step[i], direction, &hit);
            if (side && hit <= limit) {
                limit = nc_clamp(hit, 0.0, 1.0);
                index = i;
                found = side;
            }
        }
    }
    *blocking = index;
    *bound = found;
    *fraction = limit;
    return 1;
}

/*@ requires 1 <= n <= 16 && \valid(w) && \valid_read(active+(0..15));
    requires \valid_read(candidate+(0..15));
    requires \separated(w,active+(0..15),candidate+(0..15));
    requires box_checked(w,n) && box_feasible(w,n) && \initialized(active+(0..15));
    requires \forall integer t; 0 <= t < n ==> \initialized(&candidate[t]) &&
        \is_finite(candidate[t]) && -1.1e150 <= candidate[t] <= 1.1e150;
    requires blocking <= n && \is_finite(fraction) && 0.0 <= fraction <= 1.0;
    terminates \true; exits \false;
    assigns w->step[0..n-1];
    ensures move_status: \result == 0 || \result == 1;
    ensures move_feasible: box_feasible(w,n);
    ensures move_checked: box_checked(w,n);
*/
static int box_move(uint32_t n, nc_ik_workspace *w, const int active[NC_IK_MAX_DOF],
                    const double candidate[NC_IK_MAX_DOF], uint32_t blocking, double fraction) {
    uint32_t i;
    /*@ loop invariant 0 <= i <= n;
        loop invariant box_feasible(w,n) && box_checked(w,n);
        loop assigns i,w->step[0..n-1];
        loop variant n-i; */
    for (i = 0; i < n; i++) {
        if (!active[i]) {
            const double value =
                blocking == n ? candidate[i] : w->step[i] + fraction * (candidate[i] - w->step[i]);
            if (!isfinite(value))
                return 0;
            w->step[i] = nc_clamp(value, w->low[i], w->high[i]);
        }
    }
    return 1;
}

/*@ requires \valid(gradient) && \valid(scale) && \separated(gradient,scale);
    requires \initialized(gradient) && \is_finite(*gradient) && -1e140 <= *gradient <= 1e140;
    requires \initialized(scale) && \is_finite(*scale) && 0.0 <= *scale <= 1e140;
    requires \is_finite(entry) && -1.0000001e130 <= entry <= 1.0000001e130;
    requires \is_finite(step) && -1e6 <= step <= 1e6;
    terminates \true; exits \false;
    assigns *gradient,*scale;
    ensures accumulate_gradient: \initialized(gradient) && \is_finite(*gradient) &&
        \abs(*gradient) <= \abs(\old(*gradient)) + 1.01e136;
    ensures accumulate_scale: \initialized(scale) && \is_finite(*scale) &&
        0.0 <= *scale <= \old(*scale) + 1.02e136;
*/
static void box_accumulate(double entry, double step, double *gradient, double *scale) {
    const double term = entry * step;
    *gradient += term;
    *scale += fabs(term);
}

/*@ requires 1 <= n <= 16 && \valid_read(w) && \valid_read(active+(0..15));
    requires \valid(release) && \valid(residual_ok);
    requires \separated(release,residual_ok,w,active+(0..15));
    requires box_checked(w,n) && box_feasible(w,n) && \initialized(active+(0..15));
    terminates \true; exits \false;
    assigns *release,*residual_ok;
    ensures release_status: \result == 0 || \result == 1;
    ensures release_found: \result == 1 ==> \initialized(release) && *release <= n &&
        \initialized(residual_ok);
*/
static int box_release(uint32_t n, const nc_ik_workspace *w, const int active[NC_IK_MAX_DOF],
                       uint32_t *release, int *residual_ok) {
    uint32_t i, j, index = n;
    int accurate = 1;
    double worst = 0.0;
    /*@ loop invariant 0 <= i <= n && 0 <= index <= n;
        loop invariant \is_finite(worst) && 0.0 <= worst;
        loop assigns i,j,index,worst,accurate;
        loop variant n-i; */
    for (i = 0; i < n; i++) {
        if (active[i] != 2) {
            double gradient = -w->rhs[i], scale = 1.0 + fabs(w->rhs[i]), violation;
            /*@ loop invariant 0 <= j <= n;
                loop invariant \is_finite(gradient) &&
                    -1.0000001e130 - j*1.01e136 <= gradient <= 1.0000001e130 + j*1.01e136;
                loop invariant \is_finite(scale) && 0.0 <= scale <= 2e130 + j*1.02e136;
                loop assigns j,gradient,scale;
                loop variant n-j; */
            for (j = 0; j < n; j++)
                box_accumulate(w->h[i][j], w->step[j], &gradient, &scale);
            if (!isfinite(gradient) || !isfinite(scale))
                return 0;
            if (!active[i]) {
                if (fabs(gradient) > 64.0 * DBL_EPSILON * scale)
                    accurate = 0;
                continue;
            }
            violation = active[i] < 0 ? -gradient : gradient;
            if (violation > 64.0 * DBL_EPSILON * scale && violation > worst) {
                worst = violation;
                index = i;
            }
        }
    }
    *release = index;
    *residual_ok = accurate;
    return 1;
}

/* Minimize 1/2 x^T H x - rhs^T x within low/high. Zero must be feasible.
 * Active-set iterations stay feasible; the outer IK solver independently
 * checks the actual nonlinear cost before accepting the resulting step.
 * Result: 0 numeric/invalid, 1 projected-gradient check passed, 2 a feasible
 * partial step (iteration budget or residual accuracy not certified).
 * Neither 1 nor 2 certifies IK success or exact mathematical QP optimality.
 */
/*@ requires w == \null || \valid(w);
    requires guess == \null || \valid_read(guess+(0..15));
    requires w != \null && 1 <= n <= 16 ==>
        (\forall integer i; 0 <= i < n ==>
            \initialized(&w->rhs[i]) && \is_finite(w->rhs[i]) &&
            \initialized(&w->low[i]) && \is_finite(w->low[i]) &&
            \initialized(&w->high[i]) && \is_finite(w->high[i])) &&
        (\forall integer i,j; 0 <= i < n && 0 <= j < n ==>
            \initialized(&w->h[i][j]) && \is_finite(w->h[i][j])) &&
        (guess != \null ==> \initialized(guess+(0..n-1)));
    requires w != \null && guess != \null ==> \separated(guess+(0..15),w);
    terminates \true; exits \false;
    assigns w->step[0..n-1];
    ensures box_status: 0 <= \result <= 2;
    ensures box_feasible: \result != 0 ==> 1 <= n <= 16 &&
        \forall integer i; 0 <= i < n ==> \initialized(&w->step[i]) &&
            \is_finite(w->step[i]) && w->low[i] <= w->step[i] <= w->high[i];
*/
int nc_box_step_seeded(uint32_t n, nc_ik_workspace *w, const int guess[NC_IK_MAX_DOF]) {
    int active[NC_IK_MAX_DOF] = {0}; /* -1 lower, +1 upper, +2 fixed, 0 free */
    double candidate[NC_IK_MAX_DOF];
    uint32_t iteration;
    if (!w || n == 0 || n > NC_IK_MAX_DOF)
        return 0;
    if (!box_start(n, w, guess, active))
        return 0;
    /*@ loop invariant 0 <= iteration <= 8*n+16;
        loop invariant search_ready: box_checked(w,n) && box_feasible(w,n);
        loop invariant \initialized(active+(0..15));
        loop assigns iteration,active[0..15],candidate[0..15],w->step[0..n-1];
        loop variant 8*n+16-iteration; */
    for (iteration = 0; iteration < 8u * n + 16u; iteration++) {
        uint32_t blocking = n, release = n;
        int bound = 0;
        int residual_ok = 1;
        double fraction = 1.0;
        if (!solve_free(n, w, active, candidate))
            return 0;
        if (!box_blocking(n, w, active, candidate, &blocking, &bound, &fraction))
            return 0;
        if (!box_move(n, w, active, candidate, blocking, fraction))
            return 0;
        if (blocking != n) {
            active[blocking] = bound;
            w->step[blocking] = bound < 0 ? w->low[blocking] : w->high[blocking];
            continue;
        }
        if (!box_release(n, w, active, &release, &residual_ok))
            return 0;
        if (release == n)
            return residual_ok ? 1 : 2;
        active[release] = 0;
    }
    return 2;
}

/*@ requires w == \null || \valid(w);
    requires w != \null && 1 <= n <= 16 ==>
        (\forall integer i; 0 <= i < n ==>
            \initialized(&w->rhs[i]) && \is_finite(w->rhs[i]) &&
            \initialized(&w->low[i]) && \is_finite(w->low[i]) &&
            \initialized(&w->high[i]) && \is_finite(w->high[i])) &&
        (\forall integer i,j; 0 <= i < n && 0 <= j < n ==>
            \initialized(&w->h[i][j]) && \is_finite(w->h[i][j]));
    terminates \true; exits \false;
    assigns w->step[0..n-1];
    ensures 0 <= \result <= 2;
    ensures \result != 0 ==> 1 <= n <= 16 &&
        \forall integer i; 0 <= i < n ==> \initialized(&w->step[i]) &&
            \is_finite(w->step[i]) && w->low[i] <= w->step[i] <= w->high[i];
*/
int nc_box_step(uint32_t n, nc_ik_workspace *w) {
    return nc_box_step_seeded(n, w, NULL);
}
