#include "nc_internal.h"

/* Checked scalar range corollaries of the IEEE error contracts. Empty inline
 * calls keep nonlinear range reasoning out of the memory proof and emit no code. */
/*@ requires \is_finite(a0) && \is_finite(a1) && \is_finite(a2);
    requires \is_finite(b0) && \is_finite(b1) && \is_finite(b2) && \is_finite(result);
    requires \abs((real)result-((real)a0*b0+(real)a1*b1+(real)a2*b2)) <=
        4e-16*(\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2))+1e-322;
    terminates \true; exits \false;
    assigns \nothing;
    ensures -1.01 <= b0 <= 1.01 && -1.01 <= b1 <= 1.01 && -1.01 <= b2 <= 1.01 ==>
        \abs((real)result) <= 1.02*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2))+1e-300;
    ensures -3.1 <= b0 <= 3.1 && -3.1 <= b1 <= 3.1 && -3.1 <= b2 <= 3.1 ==>
        \abs((real)result) <= 3.11*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2))+1e-300;
*/
static inline void fk_dot_range(double a0, double a1, double a2, double b0, double b1, double b2,
                                double result) {
    /*@ assert range_product_0_0: -1.01 <= b0 <= 1.01 ==> \abs((real)a0*b0) <= 1.01*\abs((real)a0); */
    /*@ assert range_product_0_1: -1.01 <= b1 <= 1.01 ==> \abs((real)a1*b1) <= 1.01*\abs((real)a1); */
    /*@ assert range_product_0_2: -1.01 <= b2 <= 1.01 ==> \abs((real)a2*b2) <= 1.01*\abs((real)a2); */
    /*@ assert range_sum_0: -1.01 <= b0 <= 1.01 && -1.01 <= b1 <= 1.01 && -1.01 <= b2 <= 1.01 ==> (\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2)) <= 1.01*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2)); */
    /*@ assert range_product_1_0: -3.1 <= b0 <= 3.1 ==> \abs((real)a0*b0) <= 3.1*\abs((real)a0); */
    /*@ assert range_product_1_1: -3.1 <= b1 <= 3.1 ==> \abs((real)a1*b1) <= 3.1*\abs((real)a1); */
    /*@ assert range_product_1_2: -3.1 <= b2 <= 3.1 ==> \abs((real)a2*b2) <= 3.1*\abs((real)a2); */
    /*@ assert range_sum_1: -3.1 <= b0 <= 3.1 && -3.1 <= b1 <= 3.1 && -3.1 <= b2 <= 3.1 ==> (\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2)) <= 3.1*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2)); */
    /*@ assert range_triangle: \abs((real)a0*b0+(real)a1*b1+(real)a2*b2) <= \abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2); */
    /*@ assert range_result: \abs((real)result) <= (\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2))+4e-16*(\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2))+1e-322; */
    (void)a0;
    (void)a1;
    (void)a2;
    (void)b0;
    (void)b1;
    (void)b2;
    (void)result;
}

/*@ requires \is_finite(a0) && \is_finite(a1) && \is_finite(a2);
    requires \is_finite(b0) && \is_finite(b1) && \is_finite(b2) && \is_finite(result) && \is_finite(offset);
    requires \abs((real)result-((real)offset+(real)a0*b0+(real)a1*b1+(real)a2*b2)) <=
        5e-16*(\abs((real)offset)+\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2))+1e-322;
    terminates \true; exits \false;
    assigns \nothing;
    ensures -1e6 <= b0 <= 1e6 && -1e6 <= b1 <= 1e6 && -1e6 <= b2 <= 1e6 ==>
        \abs((real)result) <= 1.000001*\abs((real)offset)+1.000001e6*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2))+1e-300;
    ensures -1.1e6 <= b0 <= 1.1e6 && -1.1e6 <= b1 <= 1.1e6 && -1.1e6 <= b2 <= 1.1e6 ==>
        \abs((real)result) <= 1.000001*\abs((real)offset)+1.1000011e6*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2))+1e-300;
*/
static inline void fk_translation_range(double a0, double a1, double a2, double b0, double b1,
                                        double b2, double offset, double result) {
    /*@ assert range_product_0_0: -1e6 <= b0 <= 1e6 ==> \abs((real)a0*b0) <= 1e6*\abs((real)a0); */
    /*@ assert range_product_0_1: -1e6 <= b1 <= 1e6 ==> \abs((real)a1*b1) <= 1e6*\abs((real)a1); */
    /*@ assert range_product_0_2: -1e6 <= b2 <= 1e6 ==> \abs((real)a2*b2) <= 1e6*\abs((real)a2); */
    /*@ assert range_sum_0: -1e6 <= b0 <= 1e6 && -1e6 <= b1 <= 1e6 && -1e6 <= b2 <= 1e6 ==> (\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2)) <= 1e6*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2)); */
    /*@ assert range_product_1_0: -1.1e6 <= b0 <= 1.1e6 ==> \abs((real)a0*b0) <= 1.1e6*\abs((real)a0); */
    /*@ assert range_product_1_1: -1.1e6 <= b1 <= 1.1e6 ==> \abs((real)a1*b1) <= 1.1e6*\abs((real)a1); */
    /*@ assert range_product_1_2: -1.1e6 <= b2 <= 1.1e6 ==> \abs((real)a2*b2) <= 1.1e6*\abs((real)a2); */
    /*@ assert range_sum_1: -1.1e6 <= b0 <= 1.1e6 && -1.1e6 <= b1 <= 1.1e6 && -1.1e6 <= b2 <= 1.1e6 ==> (\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2)) <= 1.1e6*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2)); */
    /*@ assert range_triangle: \abs((real)offset+(real)a0*b0+(real)a1*b1+(real)a2*b2) <= \abs((real)offset)+\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2); */
    /*@ assert range_result: \abs((real)result) <= (\abs((real)offset)+\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2))+5e-16*(\abs((real)offset)+\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2))+1e-322; */
    (void)a0;
    (void)a1;
    (void)a2;
    (void)b0;
    (void)b1;
    (void)b2;
    (void)offset;
    (void)result;
}

/*@ requires \is_finite(x) && \is_finite(low) && \is_finite(high) && low <= high;
    assigns \nothing;
    ensures low <= \result <= high;
    ensures \is_finite(\result); */
double nc_clamp(double x, double low, double high) {
    return x < low ? low : (x > high ? high : x);
}

/*@ requires \valid_read(a+(0..2)) && \valid_read(b+(0..2));
    requires \initialized(a+(0..2)) && \initialized(b+(0..2));
    requires \is_finite(a[0]) && \is_finite(b[0]);
    requires \is_finite(a[1]) && \is_finite(b[1]);
    requires \is_finite(a[2]) && \is_finite(b[2]);
    requires -1e50 <= a[0] <= 1e50 && -1e50 <= b[0] <= 1e50;
    requires -1e50 <= a[1] <= 1e50 && -1e50 <= b[1] <= 1e50;
    requires -1e50 <= a[2] <= 1e50 && -1e50 <= b[2] <= 1e50;
    terminates \true; exits \false;
    assigns \nothing;
    ensures \is_finite(\result);
    ensures -3.1e100 <= \result <= 3.1e100;
    ensures dot_evaluation: \result == dot_binary64((double*)a,(double*)b);
    ensures a == b ==> \result >= 0.0;
    ensures \abs((real)\result - ((real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2])) <=
        4e-16 * (\abs((real)a[0]*b[0])+\abs((real)a[1]*b[1])+\abs((real)a[2]*b[2])) + 1e-322;
    ensures dot_legacy_range: -1e30 <= a[0] <= 1e30 && -1e30 <= a[1] <= 1e30 && -1e30 <= a[2] <= 1e30 && -1e30 <= b[0] <= 1e30 && -1e30 <= b[1] <= 1e30 && -1e30 <= b[2] <= 1e30 ==> -3.1e60 <= \result <= 3.1e60;
*/
double nc_dot(const double a[3], const double b[3]) {
    /* Preserve the original left-associated IEEE operations. The proof bounds
     * each rounding error, including gradual underflow, before composing them. */
    const double p0 = a[0] * b[0];
    /*@ assert \abs((real)p0 - (real)a[0]*b[0]) <= 1.12e-16 * \abs((real)a[0]*b[0]) + 1e-323; */
    const double p1 = a[1] * b[1];
    /*@ assert \abs((real)p1 - (real)a[1]*b[1]) <= 1.12e-16 * \abs((real)a[1]*b[1]) + 1e-323; */
    const double p2 = a[2] * b[2];
    /*@ assert \abs((real)p2 - (real)a[2]*b[2]) <= 1.12e-16 * \abs((real)a[2]*b[2]) + 1e-323; */
    const double sum = p0 + p1;
    /*@ assert \abs((real)sum - (real)p0 - p1) <= 1.12e-16 * \abs((real)p0 + p1) + 1e-323; */
    const double result = sum + p2;
    /*@ assert \abs((real)result - (real)sum - p2) <= 1.12e-16 * \abs((real)sum + p2) + 1e-323; */
    return result;
}

/*@ lemma simplex_cross_first_component_range:
      \forall real a,b,c,d,out;
      \abs(a) <= 3e9 && \abs(b) <= 3e9 && \abs(c) <= 3e9 && \abs(d) <= 3e9 &&
      \abs(out-(a*b-c*d)) <= 3e-16*(\abs(a*b)+\abs(c*d))+1e-322 ==>
      -2e19 <= out <= 2e19;
*/
/*@ lemma simplex_cross_second_component_range:
      \forall real a,b,c,d,out;
      ((\abs(a) <= 2e19 && \abs(b) <= 3e9 && \abs(c) <= 2e19 && \abs(d) <= 3e9) ||
       (\abs(a) <= 3e9 && \abs(b) <= 2e19 && \abs(c) <= 3e9 && \abs(d) <= 2e19)) &&
      \abs(out-(a*b-c*d)) <= 3e-16*(\abs(a*b)+\abs(c*d))+1e-322 ==>
      -1.3e29 <= out <= 1.3e29;
*/

/*@ requires \is_finite(a) && \is_finite(b) && \is_finite(c) && \is_finite(d);
    requires -3e30 <= a <= 3e30 && -3e30 <= b <= 3e30;
    requires -3e30 <= c <= 3e30 && -3e30 <= d <= 3e30;
    terminates \true; exits \false;
    assigns \nothing;
    ensures \is_finite(\result) && -1.9e61 <= \result <= 1.9e61;
    ensures products_binary64: \result == cross_binary64_component(a,b,c,d);
    ensures \abs((real)\result - ((real)a*b-(real)c*d)) <=
        3e-16 * (\abs((real)a*b)+\abs((real)c*d)) + 1e-322;
    ensures cross_product_small: \abs((real)a) <= 3e9 && \abs((real)b) <= 3e9 &&
        \abs((real)c) <= 3e9 && \abs((real)d) <= 3e9 ==> -2e19 <= \result <= 2e19;
    ensures cross_product_mixed: \abs((real)a) <= 2e19 && \abs((real)b) <= 3e9 &&
        \abs((real)c) <= 2e19 && \abs((real)d) <= 3e9 ==> -1.3e29 <= \result <= 1.3e29;
    ensures cross_product_mixed_reverse: \abs((real)a) <= 3e9 && \abs((real)b) <= 2e19 &&
        \abs((real)c) <= 3e9 && \abs((real)d) <= 2e19 ==> -1.3e29 <= \result <= 1.3e29;
*/
static double difference_of_products(double a, double b, double c, double d) {
    const double ab = a * b, cd = c * d;
    /*@ assert \abs((real)ab - (real)a*b) <= 1.12e-16 * \abs((real)a*b) + 1e-323; */
    /*@ assert \abs((real)cd - (real)c*d) <= 1.12e-16 * \abs((real)c*d) + 1e-323; */
    const double result = ab - cd;
    /*@ assert \abs((real)result - (real)ab + cd) <= 1.12e-16 * \abs((real)ab-cd) + 1e-323; */
    return result;
}

/*@ requires \valid_read(a+(0..2)) && \valid_read(b+(0..2));
    requires \initialized(a+(0..2)) && \initialized(b+(0..2));
    requires \valid(out+(0..2));
    requires \is_finite(a[0]) && \is_finite(b[0]);
    requires \is_finite(a[1]) && \is_finite(b[1]);
    requires \is_finite(a[2]) && \is_finite(b[2]);
    requires -3e30 <= a[0] <= 3e30 && -3e30 <= b[0] <= 3e30;
    requires -3e30 <= a[1] <= 3e30 && -3e30 <= b[1] <= 3e30;
    requires -3e30 <= a[2] <= 3e30 && -3e30 <= b[2] <= 3e30;
    terminates \true; exits \false;
    assigns out[0..2];
    ensures cross_finite_frame:
        \forall double *p; \valid_read{Pre}(p) && \initialized{Pre}(p) &&
          \is_finite(\old(*p)) && \separated(p,out+(0..2)) ==>
          \initialized(p) && \is_finite(*p) && (real)*p == \old((real)*p);
    ensures cross_binary64_x: out[0] ==
        \old(cross_binary64_component(a[1],b[2],a[2],b[1]));
    ensures cross_binary64_y: out[1] ==
        \old(cross_binary64_component(a[2],b[0],a[0],b[2]));
    ensures cross_binary64_z: out[2] ==
        \old(cross_binary64_component(a[0],b[1],a[1],b[0]));
    ensures \initialized(out+(0..2));
    ensures \initialized(out+2) && \is_finite(out[2]) && -1.9e61 <= out[2] <= 1.9e61;
    ensures \initialized(out+1) && \is_finite(out[1]) && -1.9e61 <= out[1] <= 1.9e61;
    ensures \initialized(out+0) && \is_finite(out[0]) && -1.9e61 <= out[0] <= 1.9e61;
    ensures \forall char *p; \valid_read{Pre}(p) && \initialized{Pre}(p) ==> \initialized(p);
    ensures \forall integer j; 0 <= j < 3 ==> \is_finite(out[j]) && -1.9e61 <= out[j] <= 1.9e61;
    ensures \abs((real)out[0] - \at((real)a[1]*b[2]-(real)a[2]*b[1],Pre)) <=
        3e-16 * \at(\abs((real)a[1]*b[2])+\abs((real)a[2]*b[1]),Pre) + 1e-322;
    ensures \abs((real)out[1] - \at((real)a[2]*b[0]-(real)a[0]*b[2],Pre)) <=
        3e-16 * \at(\abs((real)a[2]*b[0])+\abs((real)a[0]*b[2]),Pre) + 1e-322;
    ensures \abs((real)out[2] - \at((real)a[0]*b[1]-(real)a[1]*b[0],Pre)) <=
        3e-16 * \at(\abs((real)a[0]*b[1])+\abs((real)a[1]*b[0]),Pre) + 1e-322;
    ensures cross_small: \old(\abs((real)a[0]) <= 3e9 && \abs((real)a[1]) <= 3e9 &&
        \abs((real)a[2]) <= 3e9 && \abs((real)b[0]) <= 3e9 && \abs((real)b[1]) <= 3e9 &&
        \abs((real)b[2]) <= 3e9) ==> -2e19 <= out[0] <= 2e19 &&
        -2e19 <= out[1] <= 2e19 && -2e19 <= out[2] <= 2e19;
    ensures cross_mixed: \old(\abs((real)a[0]) <= 2e19 && \abs((real)a[1]) <= 2e19 &&
        \abs((real)a[2]) <= 2e19 && \abs((real)b[0]) <= 3e9 && \abs((real)b[1]) <= 3e9 &&
        \abs((real)b[2]) <= 3e9) ==> -1.3e29 <= out[0] <= 1.3e29 &&
        -1.3e29 <= out[1] <= 1.3e29 && -1.3e29 <= out[2] <= 1.3e29;
    ensures cross_mixed_reverse: \old(\abs((real)a[0]) <= 3e9 && \abs((real)a[1]) <= 3e9 &&
        \abs((real)a[2]) <= 3e9 && \abs((real)b[0]) <= 2e19 && \abs((real)b[1]) <= 2e19 &&
        \abs((real)b[2]) <= 2e19) ==> -1.3e29 <= out[0] <= 1.3e29 &&
        -1.3e29 <= out[1] <= 1.3e29 && -1.3e29 <= out[2] <= 1.3e29;
*/
void nc_cross(const double a[3], const double b[3], double out[3]) {
    double x = 0.0, y = 0.0, z = 0.0;
    x = difference_of_products(a[1], b[2], a[2], b[1]);
    y = difference_of_products(a[2], b[0], a[0], b[2]);
    z = difference_of_products(a[0], b[1], a[1], b[0]);
    out[0] = x;
    out[1] = y;
    out[2] = z;
}

/*@ requires \valid_read(a+(0..2)) && \initialized(a+(0..2));
    requires \separated(a+(..), &__fc_errno);
    requires \is_finite(a[0]) && \is_finite(a[1]) && \is_finite(a[2]);
    requires -1e50 <= a[0] <= 1e50 && -1e50 <= a[1] <= 1e50 && -1e50 <= a[2] <= 1e50;
    terminates \true; exits \false;
    assigns \nothing;
    ensures \is_finite(\result) && 0.0 <= \result <= 2e50;
    ensures \abs((real)\result * \result - ((real)a[0]*a[0]+(real)a[1]*a[1]+(real)a[2]*a[2])) <=
        1e-15 * ((real)a[0]*a[0]+(real)a[1]*a[1]+(real)a[2]*a[2]) + 1e-321;
    ensures norm_nonzero_lower: \result == 0.0 || 1e-200 <= \result;
    ensures norm_legacy_range: -1e30 <= a[0] <= 1e30 && -1e30 <= a[1] <= 1e30 && -1e30 <= a[2] <= 1e30 ==> \result <= 2e30;
*/
double nc_norm(const double a[3]) {
    /* Explicit initialization also makes scalar-call initialization visible to WP. */
    double squared = 0.0;
    squared = nc_dot(a, a);
    /*@ assert norm_representable: (real)squared == (real)\round_double(\NearestEven,(real)squared); */
    /*@ assert norm_squared_gap: squared == 0.0 || 4e-324 <= squared; */
    double result = 0.0;
    result = sqrt(squared);
    /*@ assert norm_result_gap: result == 0.0 || 1e-200 <= result; */
    /*@ assert \sqrt((real)squared)*\sqrt((real)squared) == (real)squared; */
    /*@ assert \abs((real)result - \sqrt((real)squared)) <=
        1.12e-16 * \sqrt((real)squared) + 1e-323; */
    /*@ assert norm_margin: \forall real x; 0 <= x ==>
        (1.12e-16*x+1e-323) * (2.1*x+1e-323) <= 3e-16*x*x+1e-323; */
    /*@ assert norm_factors: \abs((real)result * result - \sqrt((real)squared)*\sqrt((real)squared)) ==
        \abs((real)result - \sqrt((real)squared)) * ((real)result + \sqrt((real)squared)); */
    /*@ assert norm_sum: 0 <= (real)result + \sqrt((real)squared) <= 2.1*\sqrt((real)squared) + 1e-323; */
    /*@ assert norm_product: \abs((real)result - \sqrt((real)squared)) * ((real)result + \sqrt((real)squared)) <=
        (1.12e-16*\sqrt((real)squared)+1e-323) * (2.1*\sqrt((real)squared)+1e-323); */
    /*@ assert \abs((real)result * result - \sqrt((real)squared)*\sqrt((real)squared)) <=
        3e-16 * squared + 1e-323; */
    /*@ assert \abs((real)result * result - squared) <= 3e-16 * squared + 1e-323; */
    return result;
}

/*@ requires \is_finite(value) && -2 <= value <= 2;
    requires \is_finite(length) && 0.999998 <= length <= 1.000002;
    terminates \true; exits \false;
    assigns \nothing;
    ensures \is_finite(\result) && -2.01 <= \result <= 2.01;
    ensures -1.001 <= value <= 1.001 ==> -1.01 <= \result <= 1.01;
    ensures \abs((real)\result-(real)value/length) <= 3e-16;
*/
static inline double normalize_component(double value, double length) {
    return value / length;
}

/*@ requires \valid_read(axis+(0..2)) && \initialized(axis+(0..2));
    requires \valid(out+(0..2)) && \separated(axis+(0..2), out+(0..2));
    requires \separated(axis+(..), out+(..), &__fc_errno);
    requires \is_finite(axis[0]) && \is_finite(axis[1]) && \is_finite(axis[2]);
    requires -2 <= axis[0] <= 2 && -2 <= axis[1] <= 2 && -2 <= axis[2] <= 2;
    requires 0.999998 <= (real)axis[0]*axis[0]+(real)axis[1]*axis[1]+(real)axis[2]*axis[2] <= 1.000002;
    terminates \true; exits \false;
    assigns out[0..2];
    ensures fk_frame_initialization: vector3_initialization_frame{Pre,Post}(out);
    ensures fk_frame_numeric: vector3_numeric_frame{Pre,Post}(out);
    ensures \initialized(out+(0..2));
    ensures \forall integer i; 0 <= i < 3 ==> \is_finite(out[i]) && -2.01 <= out[i] <= 2.01;
    ensures \forall integer i; 0 <= i < 3 ==> -1.01 <= out[i] <= 1.01;
    ensures \abs((real)out[0] - \at((real)axis[0]/\sqrt((real)axis[0]*axis[0]+(real)axis[1]*axis[1]+(real)axis[2]*axis[2]),Pre)) <= 4e-15;
    ensures \abs((real)out[1] - \at((real)axis[1]/\sqrt((real)axis[0]*axis[0]+(real)axis[1]*axis[1]+(real)axis[2]*axis[2]),Pre)) <= 4e-15;
    ensures \abs((real)out[2] - \at((real)axis[2]/\sqrt((real)axis[0]*axis[0]+(real)axis[1]*axis[1]+(real)axis[2]*axis[2]),Pre)) <= 4e-15;
    ensures trace_axis_value: fk_trace_axis(\old((real)axis[0]),\old((real)axis[1]),\old((real)axis[2]),(real)out[0],(real)out[1],(real)out[2]);
*/
void nc_normalize_axis(const double axis[3], double out[3]) {
    /* Model validation admits small axis-length errors. Preserve the direction
     * while removing that scale from both FK motion and the world Jacobian. */
    const double values[3] = {axis[0], axis[1], axis[2]};
    /*@ assert -1.001 <= values[0] <= 1.001; */
    /*@ assert -1.001 <= values[1] <= 1.001; */
    /*@ assert -1.001 <= values[2] <= 1.001; */
    double length = 0.0;
    length = nc_norm(values);
    /*@ assert 0.999998 <= length <= 1.000002; */
    double x = 0.0, y = 0.0, z = 0.0;
    x = normalize_component(values[0], length);
    y = normalize_component(values[1], length);
    z = normalize_component(values[2], length);
    /*@ assert \abs((real)x-(real)values[0]/length) <= 3e-16; */
    /*@ assert \abs((real)y-(real)values[1]/length) <= 3e-16; */
    /*@ assert \abs((real)z-(real)values[2]/length) <= 3e-16; */
    /*@ assert 0.999998 <= \sqrt((real)values[0]*values[0]+(real)values[1]*values[1]+(real)values[2]*values[2]) <= 1.000002; */
    /*@ assert \let s = (real)values[0]*values[0]+(real)values[1]*values[1]+(real)values[2]*values[2];
        \sqrt(s)*\sqrt(s) == s; */
    /*@ assert \let s = (real)values[0]*values[0]+(real)values[1]*values[1]+(real)values[2]*values[2];
        \abs((real)length*length-s) <= 1.000003e-15; */
    /*@ assert \let s = (real)values[0]*values[0]+(real)values[1]*values[1]+(real)values[2]*values[2];
        ((real)length-\sqrt(s))*((real)length+\sqrt(s)) == (real)length*length-s; */
    /*@ assert \abs((real)length-\sqrt((real)values[0]*values[0]+(real)values[1]*values[1]+(real)values[2]*values[2])) <= 6e-16; */
    /*@ assert \let r = \sqrt((real)values[0]*values[0]+(real)values[1]*values[1]+(real)values[2]*values[2]);
        \abs((real)values[0]/length-(real)values[0]/r) <= 1.4e-15; */
    /*@ assert \let r = \sqrt((real)values[0]*values[0]+(real)values[1]*values[1]+(real)values[2]*values[2]);
        \abs((real)values[1]/length-(real)values[1]/r) <= 1.4e-15; */
    /*@ assert \let r = \sqrt((real)values[0]*values[0]+(real)values[1]*values[1]+(real)values[2]*values[2]);
        \abs((real)values[2]/length-(real)values[2]/r) <= 1.4e-15; */
    out[0] = x;
    out[1] = y;
    out[2] = z;
}

/*@ requires \valid(pose);
    terminates \true; exits \false;
    assigns pose->r[0..8],pose->p[0..2];
    ensures motion_frame_initialization: pose_initialization_frame{Pre,Post}(pose);
    ensures motion_frame_numeric: pose_numeric_frame{Pre,Post}(pose);
    ensures \initialized(pose);
    ensures \initialized(pose->r+(0..8)) && \initialized(pose->p+(0..2));
    ensures \forall integer j; 0 <= j < 9 ==> \is_finite(pose->r[j]);
    ensures \forall integer j; 0 <= j < 3 ==> \is_finite(pose->p[j]);
    ensures \forall integer j; 0 <= j < 9 ==> pose->r[j] == (j % 4 == 0 ? 1.0 : 0.0);
    ensures \forall integer j; 0 <= j < 3 ==> pose->p[j] == 0.0;
    ensures trace_identity_value: fk_trace_identity(*pose);
*/
void nc_pose_identity(nc_pose *pose) {
    uint32_t i;
    /*@ loop invariant 0 <= i <= 9;
        loop invariant identity_init_monotone: \forall char *p; \initialized{Pre}(p) ==> \initialized(p);
        loop invariant \initialized(pose->r+(0..i-1));
        loop invariant \forall integer j; 0 <= j < i ==> \is_finite(pose->r[j]);
        loop invariant \forall integer j; 0 <= j < i ==> pose->r[j] == (j % 4 == 0 ? 1.0 : 0.0);
        loop assigns i, pose->r[0..8]; loop variant 9-i; */
    for (i = 0; i < 9; i++)
        pose->r[i] = (i % 4u == 0u) ? 1.0 : 0.0;
    pose->p[0] = 0.0;
    pose->p[1] = 0.0;
    pose->p[2] = 0.0;
}

/* Fixed-size writes with no arithmetic, aliasing reads or allocations. */
/*@ requires \valid(out+(0..2));
    requires \is_finite(x) && \is_finite(y) && \is_finite(z);
    terminates \true; exits \false;
    assigns out[0..2];
    ensures fk_frame_initialization: vector3_initialization_frame{Pre,Post}(out);
    ensures fk_frame_numeric: vector3_numeric_frame{Pre,Post}(out);
    ensures \initialized(out+(0..2));
    ensures fk_store_init_0: \initialized(out+0);
    ensures fk_store_init_1: \initialized(out+1);
    ensures fk_store_init_2: \initialized(out+2);
    ensures \is_finite(out[0]) && (real)out[0] == (real)x;
    ensures \is_finite(out[1]) && (real)out[1] == (real)y;
    ensures \is_finite(out[2]) && (real)out[2] == (real)z;
*/
static inline void vector3_store(double out[3], double x, double y, double z) {
    out[0] = x;
    out[1] = y;
    out[2] = z;
}

/*@ requires \valid_read(pose) && \valid_read(v+(0..2)) && \valid(out+(0..2));
    requires \initialized(pose->r+(0..8)) && \initialized(v+(0..2));
    requires \separated(pose, out+(0..2));
    requires rotation_bounded(pose,1e30);
    requires \is_finite(v[0]) && -1e30 <= v[0] <= 1e30 && \is_finite(v[1]) && -1e30 <= v[1] <= 1e30 && \is_finite(v[2]) && -1e30 <= v[2] <= 1e30;
    terminates \true; exits \false;
    assigns out[0..2];
    ensures fk_frame_initialization: vector3_initialization_frame{Pre,Post}(out);
    ensures fk_frame_numeric: vector3_numeric_frame{Pre,Post}(out);
    ensures \initialized(out+(0..2));
    ensures fk_rotate_init_0: \initialized(out+0);
    ensures fk_rotate_init_1: \initialized(out+1);
    ensures fk_rotate_init_2: \initialized(out+2);
    ensures \is_finite(out[0]) && -3.1e60 <= out[0] <= 3.1e60;
    ensures \abs((real)out[0] - \at((real)pose->r[0]*v[0]+(real)pose->r[1]*v[1]+(real)pose->r[2]*v[2],Pre)) <=
        4e-16 * \at(\abs((real)pose->r[0]*v[0])+\abs((real)pose->r[1]*v[1])+\abs((real)pose->r[2]*v[2]),Pre) + 1e-322;
    ensures \is_finite(out[1]) && -3.1e60 <= out[1] <= 3.1e60;
    ensures \abs((real)out[1] - \at((real)pose->r[3]*v[0]+(real)pose->r[4]*v[1]+(real)pose->r[5]*v[2],Pre)) <=
        4e-16 * \at(\abs((real)pose->r[3]*v[0])+\abs((real)pose->r[4]*v[1])+\abs((real)pose->r[5]*v[2]),Pre) + 1e-322;
    ensures \is_finite(out[2]) && -3.1e60 <= out[2] <= 3.1e60;
    ensures \abs((real)out[2] - \at((real)pose->r[6]*v[0]+(real)pose->r[7]*v[1]+(real)pose->r[8]*v[2],Pre)) <=
        4e-16 * \at(\abs((real)pose->r[6]*v[0])+\abs((real)pose->r[7]*v[1])+\abs((real)pose->r[8]*v[2]),Pre) + 1e-322;
    ensures -1.01 <= \at(v[0],Pre) <= 1.01 && -1.01 <= \at(v[1],Pre) <= 1.01 && -1.01 <= \at(v[2],Pre) <= 1.01 ==>
        \abs((real)out[0]) <= 1.02*(\abs(\at((real)pose->r[0],Pre))+\abs(\at((real)pose->r[1],Pre))+\abs(\at((real)pose->r[2],Pre)))+1e-300;
    ensures -1.01 <= \at(v[0],Pre) <= 1.01 && -1.01 <= \at(v[1],Pre) <= 1.01 && -1.01 <= \at(v[2],Pre) <= 1.01 ==>
        \abs((real)out[1]) <= 1.02*(\abs(\at((real)pose->r[3],Pre))+\abs(\at((real)pose->r[4],Pre))+\abs(\at((real)pose->r[5],Pre)))+1e-300;
    ensures -1.01 <= \at(v[0],Pre) <= 1.01 && -1.01 <= \at(v[1],Pre) <= 1.01 && -1.01 <= \at(v[2],Pre) <= 1.01 ==>
        \abs((real)out[2]) <= 1.02*(\abs(\at((real)pose->r[6],Pre))+\abs(\at((real)pose->r[7],Pre))+\abs(\at((real)pose->r[8],Pre)))+1e-300;
*/
void nc_rotate(const nc_pose *pose, const double v[3], double out[3]) {
    const double values[3] = {v[0], v[1], v[2]};
    double x = 0.0, y = 0.0, z = 0.0;
    /*@ assert rotate_operands: -1e30 <= pose->r[0] <= 1e30 && -1e30 <= pose->r[1] <= 1e30 && -1e30 <= pose->r[2] <= 1e30 &&
        -1e30 <= pose->r[3] <= 1e30 && -1e30 <= pose->r[4] <= 1e30 && -1e30 <= pose->r[5] <= 1e30 &&
        -1e30 <= pose->r[6] <= 1e30 && -1e30 <= pose->r[7] <= 1e30 && -1e30 <= pose->r[8] <= 1e30; */
    x = nc_dot(pose->r, values);
    fk_dot_range(pose->r[0], pose->r[1], pose->r[2], values[0], values[1], values[2], x);
    y = nc_dot(pose->r + 3, values);
    fk_dot_range(pose->r[3], pose->r[4], pose->r[5], values[0], values[1], values[2], y);
    z = nc_dot(pose->r + 6, values);
    fk_dot_range(pose->r[6], pose->r[7], pose->r[8], values[0], values[1], values[2], z);
    /*@ assert rotate_range_0: -3.1e60 <= x <= 3.1e60; */
    /*@ assert rotate_range_1: -3.1e60 <= y <= 3.1e60; */
    /*@ assert rotate_range_2: -3.1e60 <= z <= 3.1e60; */
    vector3_store(out, x, y, z);
}

/* A checked structural initialization lemma. The empty inline call has no
 * runtime effect; separating it keeps arithmetic facts out of the memory proof. */
/*@ requires \valid_read(pose);
    requires \initialized(pose->r+(0..8)) && \initialized(pose->p+(0..2));
    terminates \true; exits \false;
    assigns \nothing;
    ensures \initialized(pose);
*/
static inline void pose_initialized(const nc_pose *pose) {
    (void)pose;
}

/*@ requires \is_finite(a0) && \is_finite(a1) && \is_finite(a2);
    requires \is_finite(b0) && \is_finite(b1) && \is_finite(b2) && \is_finite(offset);
    requires -1e30 <= a0 <= 1e30 && -1e30 <= a1 <= 1e30 && -1e30 <= a2 <= 1e30;
    requires -1e30 <= b0 <= 1e30 && -1e30 <= b1 <= 1e30 && -1e30 <= b2 <= 1e30;
    requires -1e30 <= offset <= 1e30 && (translate == 0 || translate == 1);
    terminates \true; exits \false;
    assigns \nothing;
    ensures \is_finite(\result) && -3.1e60 <= \result <= 3.1e60;
    ensures translate == 0 ==>
        \abs((real)\result-((real)a0*b0+(real)a1*b1+(real)a2*b2)) <=
        4e-16*(\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2))+1e-322;
    ensures translate == 1 ==>
        \abs((real)\result-((real)offset+(real)a0*b0+(real)a1*b1+(real)a2*b2)) <=
        5e-16*(\abs((real)offset)+\abs((real)a0*b0)+\abs((real)a1*b1)+\abs((real)a2*b2))+1e-322;
    ensures translate == 0 && -1.01 <= b0 <= 1.01 && -1.01 <= b1 <= 1.01 && -1.01 <= b2 <= 1.01 ==>
        \abs((real)\result) <= 1.02*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2))+1e-300;
    ensures translate == 0 && -3.1 <= b0 <= 3.1 && -3.1 <= b1 <= 3.1 && -3.1 <= b2 <= 3.1 ==>
        \abs((real)\result) <= 3.11*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2))+1e-300;
    ensures translate == 1 && -1e6 <= b0 <= 1e6 && -1e6 <= b1 <= 1e6 && -1e6 <= b2 <= 1e6 ==>
        \abs((real)\result) <= 1.000001*\abs((real)offset)+1.000001e6*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2))+1e-300;
    ensures translate == 1 && -1.1e6 <= b0 <= 1.1e6 && -1.1e6 <= b1 <= 1.1e6 && -1.1e6 <= b2 <= 1.1e6 ==>
        \abs((real)\result) <= 1.000001*\abs((real)offset)+1.1000011e6*(\abs((real)a0)+\abs((real)a1)+\abs((real)a2))+1e-300;
*/
static inline double compose_entry(double a0, double a1, double a2, double b0, double b1, double b2,
                                   double offset, int translate) {
    /* Preserve the original left-associated IEEE operations. Translation
     * starts with the offset; rotation starts with the first product. */
    const double x = a0 * b0, y = a1 * b1, z = a2 * b2;
    /*@ assert \abs((real)x-(real)a0*b0) <= 1.12e-16*\abs((real)a0*b0)+1e-323; */
    /*@ assert \abs((real)y-(real)a1*b1) <= 1.12e-16*\abs((real)a1*b1)+1e-323; */
    /*@ assert \abs((real)z-(real)a2*b2) <= 1.12e-16*\abs((real)a2*b2)+1e-323; */
    if (translate) {
        const double first = offset + x;
        /*@ assert \abs((real)first-(real)offset-x) <= 1.12e-16*\abs((real)offset+x)+1e-323; */
        /*@ assert \abs((real)first-((real)offset+(real)a0*b0)) <=
            2.3e-16*(\abs((real)offset)+\abs((real)a0*b0))+3e-323; */
        /*@ assert -1.1e60 <= first <= 1.1e60; */
        const double second = first + y;
        /*@ assert \abs((real)second-(real)first-y) <= 1.12e-16*\abs((real)first+y)+1e-323; */
        /*@ assert \abs((real)second-((real)offset+(real)a0*b0+(real)a1*b1)) <=
            3.5e-16*(\abs((real)offset)+\abs((real)a0*b0)+\abs((real)a1*b1))+6e-323; */
        /*@ assert -2.1e60 <= second <= 2.1e60; */
        const double result = second + z;
        /*@ assert \abs((real)result-(real)second-z) <= 1.12e-16*\abs((real)second+z)+1e-323; */
        fk_translation_range(a0, a1, a2, b0, b1, b2, offset, result);
        return result;
    }
    const double sum = x + y;
    /*@ assert \abs((real)sum-(real)x-y) <= 1.12e-16*\abs((real)x+y)+1e-323; */
    const double result = sum + z;
    /*@ assert \abs((real)result-(real)sum-z) <= 1.12e-16*\abs((real)sum+z)+1e-323; */
    fk_dot_range(a0, a1, a2, b0, b1, b2, result);
    return result;
}

/* Fixed-size pose write; operands have already been snapshotted. */
/*@ requires \valid(out);
    requires \is_finite(r0) && \is_finite(r1) && \is_finite(r2) && \is_finite(r3) && \is_finite(r4) && \is_finite(r5) && \is_finite(r6) && \is_finite(r7) && \is_finite(r8) && \is_finite(p0) && \is_finite(p1) && \is_finite(p2);
    terminates \true; exits \false;
    assigns *out;
    ensures fk_frame_initialization: pose_initialization_frame{Pre,Post}(out);
    ensures fk_frame_numeric: pose_numeric_frame{Pre,Post}(out);
    ensures aggregate_initialized: \initialized(out);
    ensures \initialized(out->r+(0..8)) && \initialized(out->p+(0..2));
    ensures \is_finite(out->r[0]) && (real)out->r[0] == (real)r0;
    ensures \is_finite(out->r[1]) && (real)out->r[1] == (real)r1;
    ensures \is_finite(out->r[2]) && (real)out->r[2] == (real)r2;
    ensures \is_finite(out->r[3]) && (real)out->r[3] == (real)r3;
    ensures \is_finite(out->r[4]) && (real)out->r[4] == (real)r4;
    ensures \is_finite(out->r[5]) && (real)out->r[5] == (real)r5;
    ensures \is_finite(out->r[6]) && (real)out->r[6] == (real)r6;
    ensures \is_finite(out->r[7]) && (real)out->r[7] == (real)r7;
    ensures \is_finite(out->r[8]) && (real)out->r[8] == (real)r8;
    ensures \is_finite(out->p[0]) && (real)out->p[0] == (real)p0;
    ensures \is_finite(out->p[1]) && (real)out->p[1] == (real)p1;
    ensures \is_finite(out->p[2]) && (real)out->p[2] == (real)p2;
*/
static inline void pose_store(nc_pose *out, double r0, double r1, double r2, double r3, double r4,
                              double r5, double r6, double r7, double r8, double p0, double p1,
                              double p2) {
    out->r[0] = r0;
    out->r[1] = r1;
    out->r[2] = r2;
    out->r[3] = r3;
    out->r[4] = r4;
    out->r[5] = r5;
    out->r[6] = r6;
    out->r[7] = r7;
    out->r[8] = r8;
    out->p[0] = p0;
    out->p[1] = p1;
    out->p[2] = p2;
}

/*@ requires \valid_read(a) && \valid_read(b) && \valid(out);
    requires \initialized(a->r+(0..8)) && \initialized(a->p+(0..2));
    requires \initialized(b->r+(0..8)) && \initialized(b->p+(0..2));
    requires rotation_bounded(a,1e30) && rotation_bounded(b,1e30);
    requires translation_bounded(a,1e30) && translation_bounded(b,1e30);
    terminates \true; exits \false;
    assigns *out;
    ensures fk_frame_initialization: pose_initialization_frame{Pre,Post}(out);
    ensures fk_frame_numeric: pose_numeric_frame{Pre,Post}(out);
    ensures \initialized(out);
    ensures \initialized(out->r+(0..8)) && \initialized(out->p+(0..2));
    ensures compose_finite_r0: \is_finite(out->r[0]) && -3.1e60 <= out->r[0] <= 3.1e60;
    ensures compose_numeric_01: \abs((real)out->r[0]-\at(((real)a->r[0]*b->r[0]+(real)a->r[1]*b->r[3]+(real)a->r[2]*b->r[6]),Pre)) <= 4e-16*\at((\abs((real)a->r[0]*b->r[0])+\abs((real)a->r[1]*b->r[3])+\abs((real)a->r[2]*b->r[6])),Pre)+1e-322;
    ensures compose_numeric_02: \is_finite(out->r[1]) && -3.1e60 <= out->r[1] <= 3.1e60;
    ensures compose_numeric_03: \abs((real)out->r[1]-\at(((real)a->r[0]*b->r[1]+(real)a->r[1]*b->r[4]+(real)a->r[2]*b->r[7]),Pre)) <= 4e-16*\at((\abs((real)a->r[0]*b->r[1])+\abs((real)a->r[1]*b->r[4])+\abs((real)a->r[2]*b->r[7])),Pre)+1e-322;
    ensures compose_numeric_04: \is_finite(out->r[2]) && -3.1e60 <= out->r[2] <= 3.1e60;
    ensures compose_numeric_05: \abs((real)out->r[2]-\at(((real)a->r[0]*b->r[2]+(real)a->r[1]*b->r[5]+(real)a->r[2]*b->r[8]),Pre)) <= 4e-16*\at((\abs((real)a->r[0]*b->r[2])+\abs((real)a->r[1]*b->r[5])+\abs((real)a->r[2]*b->r[8])),Pre)+1e-322;
    ensures compose_numeric_06: \is_finite(out->p[0]) && -3.1e60 <= out->p[0] <= 3.1e60;
    ensures compose_numeric_07: \abs((real)out->p[0]-\at(((real)a->p[0]+(real)a->r[0]*b->p[0]+(real)a->r[1]*b->p[1]+(real)a->r[2]*b->p[2]),Pre)) <= 5e-16*\at((\abs((real)a->p[0])+\abs((real)a->r[0]*b->p[0])+\abs((real)a->r[1]*b->p[1])+\abs((real)a->r[2]*b->p[2])),Pre)+1e-322;
    ensures compose_numeric_08: \is_finite(out->r[3]) && -3.1e60 <= out->r[3] <= 3.1e60;
    ensures compose_numeric_09: \abs((real)out->r[3]-\at(((real)a->r[3]*b->r[0]+(real)a->r[4]*b->r[3]+(real)a->r[5]*b->r[6]),Pre)) <= 4e-16*\at((\abs((real)a->r[3]*b->r[0])+\abs((real)a->r[4]*b->r[3])+\abs((real)a->r[5]*b->r[6])),Pre)+1e-322;
    ensures compose_numeric_10: \is_finite(out->r[4]) && -3.1e60 <= out->r[4] <= 3.1e60;
    ensures compose_numeric_11: \abs((real)out->r[4]-\at(((real)a->r[3]*b->r[1]+(real)a->r[4]*b->r[4]+(real)a->r[5]*b->r[7]),Pre)) <= 4e-16*\at((\abs((real)a->r[3]*b->r[1])+\abs((real)a->r[4]*b->r[4])+\abs((real)a->r[5]*b->r[7])),Pre)+1e-322;
    ensures compose_numeric_12: \is_finite(out->r[5]) && -3.1e60 <= out->r[5] <= 3.1e60;
    ensures compose_numeric_13: \abs((real)out->r[5]-\at(((real)a->r[3]*b->r[2]+(real)a->r[4]*b->r[5]+(real)a->r[5]*b->r[8]),Pre)) <= 4e-16*\at((\abs((real)a->r[3]*b->r[2])+\abs((real)a->r[4]*b->r[5])+\abs((real)a->r[5]*b->r[8])),Pre)+1e-322;
    ensures compose_numeric_14: \is_finite(out->p[1]) && -3.1e60 <= out->p[1] <= 3.1e60;
    ensures compose_numeric_15: \abs((real)out->p[1]-\at(((real)a->p[1]+(real)a->r[3]*b->p[0]+(real)a->r[4]*b->p[1]+(real)a->r[5]*b->p[2]),Pre)) <= 5e-16*\at((\abs((real)a->p[1])+\abs((real)a->r[3]*b->p[0])+\abs((real)a->r[4]*b->p[1])+\abs((real)a->r[5]*b->p[2])),Pre)+1e-322;
    ensures compose_numeric_16: \is_finite(out->r[6]) && -3.1e60 <= out->r[6] <= 3.1e60;
    ensures compose_numeric_17: \abs((real)out->r[6]-\at(((real)a->r[6]*b->r[0]+(real)a->r[7]*b->r[3]+(real)a->r[8]*b->r[6]),Pre)) <= 4e-16*\at((\abs((real)a->r[6]*b->r[0])+\abs((real)a->r[7]*b->r[3])+\abs((real)a->r[8]*b->r[6])),Pre)+1e-322;
    ensures compose_numeric_18: \is_finite(out->r[7]) && -3.1e60 <= out->r[7] <= 3.1e60;
    ensures compose_numeric_19: \abs((real)out->r[7]-\at(((real)a->r[6]*b->r[1]+(real)a->r[7]*b->r[4]+(real)a->r[8]*b->r[7]),Pre)) <= 4e-16*\at((\abs((real)a->r[6]*b->r[1])+\abs((real)a->r[7]*b->r[4])+\abs((real)a->r[8]*b->r[7])),Pre)+1e-322;
    ensures compose_numeric_20: \is_finite(out->r[8]) && -3.1e60 <= out->r[8] <= 3.1e60;
    ensures compose_numeric_21: \abs((real)out->r[8]-\at(((real)a->r[6]*b->r[2]+(real)a->r[7]*b->r[5]+(real)a->r[8]*b->r[8]),Pre)) <= 4e-16*\at((\abs((real)a->r[6]*b->r[2])+\abs((real)a->r[7]*b->r[5])+\abs((real)a->r[8]*b->r[8])),Pre)+1e-322;
    ensures compose_numeric_22: \is_finite(out->p[2]) && -3.1e60 <= out->p[2] <= 3.1e60;
    ensures compose_numeric_23: \abs((real)out->p[2]-\at(((real)a->p[2]+(real)a->r[6]*b->p[0]+(real)a->r[7]*b->p[1]+(real)a->r[8]*b->p[2]),Pre)) <= 5e-16*\at((\abs((real)a->p[2])+\abs((real)a->r[6]*b->p[0])+\abs((real)a->r[7]*b->p[1])+\abs((real)a->r[8]*b->p[2])),Pre)+1e-322;
    ensures compose_numeric_24: -1.01 <= \at(b->r[0],Pre) <= 1.01 && -1.01 <= \at(b->r[3],Pre) <= 1.01 && -1.01 <= \at(b->r[6],Pre) <= 1.01 ==>
        \abs((real)out->r[0]) <= 1.02*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300;
    ensures compose_numeric_25: -3.1 <= \at(b->r[0],Pre) <= 3.1 && -3.1 <= \at(b->r[3],Pre) <= 3.1 && -3.1 <= \at(b->r[6],Pre) <= 3.1 ==>
        \abs((real)out->r[0]) <= 3.11*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300;
    ensures compose_numeric_26: -1.01 <= \at(b->r[1],Pre) <= 1.01 && -1.01 <= \at(b->r[4],Pre) <= 1.01 && -1.01 <= \at(b->r[7],Pre) <= 1.01 ==>
        \abs((real)out->r[1]) <= 1.02*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300;
    ensures compose_numeric_27: -3.1 <= \at(b->r[1],Pre) <= 3.1 && -3.1 <= \at(b->r[4],Pre) <= 3.1 && -3.1 <= \at(b->r[7],Pre) <= 3.1 ==>
        \abs((real)out->r[1]) <= 3.11*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300;
    ensures compose_numeric_28: -1.01 <= \at(b->r[2],Pre) <= 1.01 && -1.01 <= \at(b->r[5],Pre) <= 1.01 && -1.01 <= \at(b->r[8],Pre) <= 1.01 ==>
        \abs((real)out->r[2]) <= 1.02*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300;
    ensures compose_numeric_29: -3.1 <= \at(b->r[2],Pre) <= 3.1 && -3.1 <= \at(b->r[5],Pre) <= 3.1 && -3.1 <= \at(b->r[8],Pre) <= 3.1 ==>
        \abs((real)out->r[2]) <= 3.11*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300;
    ensures compose_numeric_30: -1e6 <= \at(b->p[0],Pre) <= 1e6 && -1e6 <= \at(b->p[1],Pre) <= 1e6 && -1e6 <= \at(b->p[2],Pre) <= 1e6 ==>
        \abs((real)out->p[0]) <= 1.000001*\abs(\at((real)a->p[0],Pre))+1.000001e6*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300;
    ensures compose_numeric_31: -1.1e6 <= \at(b->p[0],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[1],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[2],Pre) <= 1.1e6 ==>
        \abs((real)out->p[0]) <= 1.000001*\abs(\at((real)a->p[0],Pre))+1.1000011e6*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300;
    ensures compose_numeric_32: -1.01 <= \at(b->r[0],Pre) <= 1.01 && -1.01 <= \at(b->r[3],Pre) <= 1.01 && -1.01 <= \at(b->r[6],Pre) <= 1.01 ==>
        \abs((real)out->r[3]) <= 1.02*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300;
    ensures compose_numeric_33: -3.1 <= \at(b->r[0],Pre) <= 3.1 && -3.1 <= \at(b->r[3],Pre) <= 3.1 && -3.1 <= \at(b->r[6],Pre) <= 3.1 ==>
        \abs((real)out->r[3]) <= 3.11*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300;
    ensures compose_numeric_34: -1.01 <= \at(b->r[1],Pre) <= 1.01 && -1.01 <= \at(b->r[4],Pre) <= 1.01 && -1.01 <= \at(b->r[7],Pre) <= 1.01 ==>
        \abs((real)out->r[4]) <= 1.02*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300;
    ensures compose_numeric_35: -3.1 <= \at(b->r[1],Pre) <= 3.1 && -3.1 <= \at(b->r[4],Pre) <= 3.1 && -3.1 <= \at(b->r[7],Pre) <= 3.1 ==>
        \abs((real)out->r[4]) <= 3.11*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300;
    ensures compose_numeric_36: -1.01 <= \at(b->r[2],Pre) <= 1.01 && -1.01 <= \at(b->r[5],Pre) <= 1.01 && -1.01 <= \at(b->r[8],Pre) <= 1.01 ==>
        \abs((real)out->r[5]) <= 1.02*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300;
    ensures compose_numeric_37: -3.1 <= \at(b->r[2],Pre) <= 3.1 && -3.1 <= \at(b->r[5],Pre) <= 3.1 && -3.1 <= \at(b->r[8],Pre) <= 3.1 ==>
        \abs((real)out->r[5]) <= 3.11*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300;
    ensures compose_numeric_38: -1e6 <= \at(b->p[0],Pre) <= 1e6 && -1e6 <= \at(b->p[1],Pre) <= 1e6 && -1e6 <= \at(b->p[2],Pre) <= 1e6 ==>
        \abs((real)out->p[1]) <= 1.000001*\abs(\at((real)a->p[1],Pre))+1.000001e6*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300;
    ensures compose_numeric_39: -1.1e6 <= \at(b->p[0],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[1],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[2],Pre) <= 1.1e6 ==>
        \abs((real)out->p[1]) <= 1.000001*\abs(\at((real)a->p[1],Pre))+1.1000011e6*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300;
    ensures compose_numeric_40: -1.01 <= \at(b->r[0],Pre) <= 1.01 && -1.01 <= \at(b->r[3],Pre) <= 1.01 && -1.01 <= \at(b->r[6],Pre) <= 1.01 ==>
        \abs((real)out->r[6]) <= 1.02*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300;
    ensures compose_numeric_41: -3.1 <= \at(b->r[0],Pre) <= 3.1 && -3.1 <= \at(b->r[3],Pre) <= 3.1 && -3.1 <= \at(b->r[6],Pre) <= 3.1 ==>
        \abs((real)out->r[6]) <= 3.11*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300;
    ensures compose_numeric_42: -1.01 <= \at(b->r[1],Pre) <= 1.01 && -1.01 <= \at(b->r[4],Pre) <= 1.01 && -1.01 <= \at(b->r[7],Pre) <= 1.01 ==>
        \abs((real)out->r[7]) <= 1.02*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300;
    ensures compose_numeric_43: -3.1 <= \at(b->r[1],Pre) <= 3.1 && -3.1 <= \at(b->r[4],Pre) <= 3.1 && -3.1 <= \at(b->r[7],Pre) <= 3.1 ==>
        \abs((real)out->r[7]) <= 3.11*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300;
    ensures compose_numeric_44: -1.01 <= \at(b->r[2],Pre) <= 1.01 && -1.01 <= \at(b->r[5],Pre) <= 1.01 && -1.01 <= \at(b->r[8],Pre) <= 1.01 ==>
        \abs((real)out->r[8]) <= 1.02*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300;
    ensures compose_numeric_45: -3.1 <= \at(b->r[2],Pre) <= 3.1 && -3.1 <= \at(b->r[5],Pre) <= 3.1 && -3.1 <= \at(b->r[8],Pre) <= 3.1 ==>
        \abs((real)out->r[8]) <= 3.11*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300;
    ensures compose_numeric_46: -1e6 <= \at(b->p[0],Pre) <= 1e6 && -1e6 <= \at(b->p[1],Pre) <= 1e6 && -1e6 <= \at(b->p[2],Pre) <= 1e6 ==>
        \abs((real)out->p[2]) <= 1.000001*\abs(\at((real)a->p[2],Pre))+1.000001e6*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300;
    ensures compose_numeric_47: -1.1e6 <= \at(b->p[0],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[1],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[2],Pre) <= 1.1e6 ==>
        \abs((real)out->p[2]) <= 1.000001*\abs(\at((real)a->p[2],Pre))+1.1000011e6*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300;

    ensures compose_origin_rotation: \forall real scale; 1 <= scale &&
      rotation_bounded{Pre}(a,scale) && rotation_bounded{Pre}(b,1.01) ==>
      rotation_bounded(out,3.1*scale);
    ensures compose_origin_translation: \forall real scale; 1 <= scale &&
      rotation_bounded{Pre}(a,scale) && translation_bounded{Pre}(a,500000*scale) &&
      translation_bounded{Pre}(b,1e6) ==> translation_bounded(out,3.6e6*scale);
    ensures compose_motion_rotation: \forall real scale; 1 <= scale &&
      rotation_bounded{Pre}(a,3.1*scale) && rotation_bounded{Pre}(b,3.1) ==>
      rotation_bounded(out,29*scale);
    ensures compose_motion_translation: \forall real scale; 1 <= scale &&
      rotation_bounded{Pre}(a,3.1*scale) && translation_bounded{Pre}(a,3.6e6*scale) &&
      translation_bounded{Pre}(b,1.1e6) ==> translation_bounded(out,14.5e6*scale);
    ensures compose_envelope_post: compose_envelope{Pre,Post}(a,b,out);
    ensures trace_composition_value: fk_trace_compose(\old(*a),\old(*b),*out);
*/
void nc_compose(const nc_pose *a, const nc_pose *b, nc_pose *out) {
    /* Snapshot every operand and compute every result before writing out,
     * including when out aliases either or both input poses. */
    const double ar0 = a->r[0], ar1 = a->r[1], ar2 = a->r[2], ar3 = a->r[3], ar4 = a->r[4],
                 ar5 = a->r[5], ar6 = a->r[6], ar7 = a->r[7], ar8 = a->r[8];
    const double ap0 = a->p[0], ap1 = a->p[1], ap2 = a->p[2];
    const double br0 = b->r[0], br1 = b->r[1], br2 = b->r[2], br3 = b->r[3], br4 = b->r[4],
                 br5 = b->r[5], br6 = b->r[6], br7 = b->r[7], br8 = b->r[8];
    const double bp0 = b->p[0], bp1 = b->p[1], bp2 = b->p[2];
    /*@ assert \is_finite(ar0) && -1e30 <= ar0 <= 1e30; */
    /*@ assert \is_finite(ar1) && -1e30 <= ar1 <= 1e30; */
    /*@ assert \is_finite(ar2) && -1e30 <= ar2 <= 1e30; */
    /*@ assert \is_finite(ar3) && -1e30 <= ar3 <= 1e30; */
    /*@ assert \is_finite(ar4) && -1e30 <= ar4 <= 1e30; */
    /*@ assert \is_finite(ar5) && -1e30 <= ar5 <= 1e30; */
    /*@ assert \is_finite(ar6) && -1e30 <= ar6 <= 1e30; */
    /*@ assert \is_finite(ar7) && -1e30 <= ar7 <= 1e30; */
    /*@ assert \is_finite(ar8) && -1e30 <= ar8 <= 1e30; */
    /*@ assert \is_finite(ap0) && -1e30 <= ap0 <= 1e30; */
    /*@ assert \is_finite(ap1) && -1e30 <= ap1 <= 1e30; */
    /*@ assert \is_finite(ap2) && -1e30 <= ap2 <= 1e30; */
    /*@ assert \is_finite(br0) && -1e30 <= br0 <= 1e30; */
    /*@ assert \is_finite(br1) && -1e30 <= br1 <= 1e30; */
    /*@ assert \is_finite(br2) && -1e30 <= br2 <= 1e30; */
    /*@ assert \is_finite(br3) && -1e30 <= br3 <= 1e30; */
    /*@ assert \is_finite(br4) && -1e30 <= br4 <= 1e30; */
    /*@ assert \is_finite(br5) && -1e30 <= br5 <= 1e30; */
    /*@ assert \is_finite(br6) && -1e30 <= br6 <= 1e30; */
    /*@ assert \is_finite(br7) && -1e30 <= br7 <= 1e30; */
    /*@ assert \is_finite(br8) && -1e30 <= br8 <= 1e30; */
    /*@ assert \is_finite(bp0) && -1e30 <= bp0 <= 1e30; */
    /*@ assert \is_finite(bp1) && -1e30 <= bp1 <= 1e30; */
    /*@ assert \is_finite(bp2) && -1e30 <= bp2 <= 1e30; */
    double r0 = 0.0, r1 = 0.0, r2 = 0.0, r3 = 0.0, r4 = 0.0, r5 = 0.0, r6 = 0.0, r7 = 0.0, r8 = 0.0;
    double p0 = 0.0, p1 = 0.0, p2 = 0.0;
    r0 = compose_entry(ar0, ar1, ar2, br0, br3, br6, 0.0, 0);
    r1 = compose_entry(ar0, ar1, ar2, br1, br4, br7, 0.0, 0);
    r2 = compose_entry(ar0, ar1, ar2, br2, br5, br8, 0.0, 0);
    p0 = compose_entry(ar0, ar1, ar2, bp0, bp1, bp2, ap0, 1);
    r3 = compose_entry(ar3, ar4, ar5, br0, br3, br6, 0.0, 0);
    r4 = compose_entry(ar3, ar4, ar5, br1, br4, br7, 0.0, 0);
    r5 = compose_entry(ar3, ar4, ar5, br2, br5, br8, 0.0, 0);
    p1 = compose_entry(ar3, ar4, ar5, bp0, bp1, bp2, ap1, 1);
    r6 = compose_entry(ar6, ar7, ar8, br0, br3, br6, 0.0, 0);
    r7 = compose_entry(ar6, ar7, ar8, br1, br4, br7, 0.0, 0);
    r8 = compose_entry(ar6, ar7, ar8, br2, br5, br8, 0.0, 0);
    p2 = compose_entry(ar6, ar7, ar8, bp0, bp1, bp2, ap2, 1);
    pose_store(out, r0, r1, r2, r3, r4, r5, r6, r7, r8, p0, p1, p2);
    pose_initialized(out);
    /*@ assert compose_cut_finite_r0: \is_finite(out->r[0]) && -3.1e60 <= out->r[0] <= 3.1e60; */
    /*@ assert compose_cut_numeric_02: \is_finite(out->r[1]) && -3.1e60 <= out->r[1] <= 3.1e60; */
    /*@ assert compose_cut_numeric_04: \is_finite(out->r[2]) && -3.1e60 <= out->r[2] <= 3.1e60; */
    /*@ assert compose_cut_numeric_06: \is_finite(out->p[0]) && -3.1e60 <= out->p[0] <= 3.1e60; */
    /*@ assert compose_cut_numeric_08: \is_finite(out->r[3]) && -3.1e60 <= out->r[3] <= 3.1e60; */
    /*@ assert compose_cut_numeric_10: \is_finite(out->r[4]) && -3.1e60 <= out->r[4] <= 3.1e60; */
    /*@ assert compose_cut_numeric_12: \is_finite(out->r[5]) && -3.1e60 <= out->r[5] <= 3.1e60; */
    /*@ assert compose_cut_numeric_14: \is_finite(out->p[1]) && -3.1e60 <= out->p[1] <= 3.1e60; */
    /*@ assert compose_cut_numeric_16: \is_finite(out->r[6]) && -3.1e60 <= out->r[6] <= 3.1e60; */
    /*@ assert compose_cut_numeric_18: \is_finite(out->r[7]) && -3.1e60 <= out->r[7] <= 3.1e60; */
    /*@ assert compose_cut_numeric_20: \is_finite(out->r[8]) && -3.1e60 <= out->r[8] <= 3.1e60; */
    /*@ assert compose_cut_numeric_22: \is_finite(out->p[2]) && -3.1e60 <= out->p[2] <= 3.1e60; */
    /*@ assert compose_cut_numeric_24: -1.01 <= \at(b->r[0],Pre) <= 1.01 && -1.01 <= \at(b->r[3],Pre) <= 1.01 && -1.01 <= \at(b->r[6],Pre) <= 1.01 ==>
        \abs((real)out->r[0]) <= 1.02*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_25: -3.1 <= \at(b->r[0],Pre) <= 3.1 && -3.1 <= \at(b->r[3],Pre) <= 3.1 && -3.1 <= \at(b->r[6],Pre) <= 3.1 ==>
        \abs((real)out->r[0]) <= 3.11*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_26: -1.01 <= \at(b->r[1],Pre) <= 1.01 && -1.01 <= \at(b->r[4],Pre) <= 1.01 && -1.01 <= \at(b->r[7],Pre) <= 1.01 ==>
        \abs((real)out->r[1]) <= 1.02*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_27: -3.1 <= \at(b->r[1],Pre) <= 3.1 && -3.1 <= \at(b->r[4],Pre) <= 3.1 && -3.1 <= \at(b->r[7],Pre) <= 3.1 ==>
        \abs((real)out->r[1]) <= 3.11*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_28: -1.01 <= \at(b->r[2],Pre) <= 1.01 && -1.01 <= \at(b->r[5],Pre) <= 1.01 && -1.01 <= \at(b->r[8],Pre) <= 1.01 ==>
        \abs((real)out->r[2]) <= 1.02*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_29: -3.1 <= \at(b->r[2],Pre) <= 3.1 && -3.1 <= \at(b->r[5],Pre) <= 3.1 && -3.1 <= \at(b->r[8],Pre) <= 3.1 ==>
        \abs((real)out->r[2]) <= 3.11*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_30: -1e6 <= \at(b->p[0],Pre) <= 1e6 && -1e6 <= \at(b->p[1],Pre) <= 1e6 && -1e6 <= \at(b->p[2],Pre) <= 1e6 ==>
        \abs((real)out->p[0]) <= 1.000001*\abs(\at((real)a->p[0],Pre))+1.000001e6*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_31: -1.1e6 <= \at(b->p[0],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[1],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[2],Pre) <= 1.1e6 ==>
        \abs((real)out->p[0]) <= 1.000001*\abs(\at((real)a->p[0],Pre))+1.1000011e6*(\abs(\at((real)a->r[0],Pre))+\abs(\at((real)a->r[1],Pre))+\abs(\at((real)a->r[2],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_32: -1.01 <= \at(b->r[0],Pre) <= 1.01 && -1.01 <= \at(b->r[3],Pre) <= 1.01 && -1.01 <= \at(b->r[6],Pre) <= 1.01 ==>
        \abs((real)out->r[3]) <= 1.02*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_33: -3.1 <= \at(b->r[0],Pre) <= 3.1 && -3.1 <= \at(b->r[3],Pre) <= 3.1 && -3.1 <= \at(b->r[6],Pre) <= 3.1 ==>
        \abs((real)out->r[3]) <= 3.11*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_34: -1.01 <= \at(b->r[1],Pre) <= 1.01 && -1.01 <= \at(b->r[4],Pre) <= 1.01 && -1.01 <= \at(b->r[7],Pre) <= 1.01 ==>
        \abs((real)out->r[4]) <= 1.02*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_35: -3.1 <= \at(b->r[1],Pre) <= 3.1 && -3.1 <= \at(b->r[4],Pre) <= 3.1 && -3.1 <= \at(b->r[7],Pre) <= 3.1 ==>
        \abs((real)out->r[4]) <= 3.11*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_36: -1.01 <= \at(b->r[2],Pre) <= 1.01 && -1.01 <= \at(b->r[5],Pre) <= 1.01 && -1.01 <= \at(b->r[8],Pre) <= 1.01 ==>
        \abs((real)out->r[5]) <= 1.02*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_37: -3.1 <= \at(b->r[2],Pre) <= 3.1 && -3.1 <= \at(b->r[5],Pre) <= 3.1 && -3.1 <= \at(b->r[8],Pre) <= 3.1 ==>
        \abs((real)out->r[5]) <= 3.11*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_38: -1e6 <= \at(b->p[0],Pre) <= 1e6 && -1e6 <= \at(b->p[1],Pre) <= 1e6 && -1e6 <= \at(b->p[2],Pre) <= 1e6 ==>
        \abs((real)out->p[1]) <= 1.000001*\abs(\at((real)a->p[1],Pre))+1.000001e6*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_39: -1.1e6 <= \at(b->p[0],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[1],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[2],Pre) <= 1.1e6 ==>
        \abs((real)out->p[1]) <= 1.000001*\abs(\at((real)a->p[1],Pre))+1.1000011e6*(\abs(\at((real)a->r[3],Pre))+\abs(\at((real)a->r[4],Pre))+\abs(\at((real)a->r[5],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_40: -1.01 <= \at(b->r[0],Pre) <= 1.01 && -1.01 <= \at(b->r[3],Pre) <= 1.01 && -1.01 <= \at(b->r[6],Pre) <= 1.01 ==>
        \abs((real)out->r[6]) <= 1.02*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_41: -3.1 <= \at(b->r[0],Pre) <= 3.1 && -3.1 <= \at(b->r[3],Pre) <= 3.1 && -3.1 <= \at(b->r[6],Pre) <= 3.1 ==>
        \abs((real)out->r[6]) <= 3.11*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_42: -1.01 <= \at(b->r[1],Pre) <= 1.01 && -1.01 <= \at(b->r[4],Pre) <= 1.01 && -1.01 <= \at(b->r[7],Pre) <= 1.01 ==>
        \abs((real)out->r[7]) <= 1.02*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_43: -3.1 <= \at(b->r[1],Pre) <= 3.1 && -3.1 <= \at(b->r[4],Pre) <= 3.1 && -3.1 <= \at(b->r[7],Pre) <= 3.1 ==>
        \abs((real)out->r[7]) <= 3.11*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_44: -1.01 <= \at(b->r[2],Pre) <= 1.01 && -1.01 <= \at(b->r[5],Pre) <= 1.01 && -1.01 <= \at(b->r[8],Pre) <= 1.01 ==>
        \abs((real)out->r[8]) <= 1.02*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_45: -3.1 <= \at(b->r[2],Pre) <= 3.1 && -3.1 <= \at(b->r[5],Pre) <= 3.1 && -3.1 <= \at(b->r[8],Pre) <= 3.1 ==>
        \abs((real)out->r[8]) <= 3.11*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_46: -1e6 <= \at(b->p[0],Pre) <= 1e6 && -1e6 <= \at(b->p[1],Pre) <= 1e6 && -1e6 <= \at(b->p[2],Pre) <= 1e6 ==>
        \abs((real)out->p[2]) <= 1.000001*\abs(\at((real)a->p[2],Pre))+1.000001e6*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300; */
    /*@ assert compose_cut_numeric_47: -1.1e6 <= \at(b->p[0],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[1],Pre) <= 1.1e6 && -1.1e6 <= \at(b->p[2],Pre) <= 1.1e6 ==>
        \abs((real)out->p[2]) <= 1.000001*\abs(\at((real)a->p[2],Pre))+1.1000011e6*(\abs(\at((real)a->r[6],Pre))+\abs(\at((real)a->r[7],Pre))+\abs(\at((real)a->r[8],Pre)))+1e-300; */
    /*@ assert compose_envelope_cut: compose_envelope{Pre,Here}(a,b,out); */
    /*@ assert trace_compose_scalar_0: \abs((real)out->r[0]-\at(((real)a->r[0]*b->r[0]+(real)a->r[1]*b->r[3]+(real)a->r[2]*b->r[6]),Pre)) <= 4e-16*\at((\abs((real)a->r[0]*b->r[0])+\abs((real)a->r[1]*b->r[3])+\abs((real)a->r[2]*b->r[6])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_1: \abs((real)out->r[1]-\at(((real)a->r[0]*b->r[1]+(real)a->r[1]*b->r[4]+(real)a->r[2]*b->r[7]),Pre)) <= 4e-16*\at((\abs((real)a->r[0]*b->r[1])+\abs((real)a->r[1]*b->r[4])+\abs((real)a->r[2]*b->r[7])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_2: \abs((real)out->r[2]-\at(((real)a->r[0]*b->r[2]+(real)a->r[1]*b->r[5]+(real)a->r[2]*b->r[8]),Pre)) <= 4e-16*\at((\abs((real)a->r[0]*b->r[2])+\abs((real)a->r[1]*b->r[5])+\abs((real)a->r[2]*b->r[8])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_3: \abs((real)out->p[0]-\at(((real)a->p[0]+(real)a->r[0]*b->p[0]+(real)a->r[1]*b->p[1]+(real)a->r[2]*b->p[2]),Pre)) <= 5e-16*\at((\abs((real)a->p[0])+\abs((real)a->r[0]*b->p[0])+\abs((real)a->r[1]*b->p[1])+\abs((real)a->r[2]*b->p[2])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_4: \abs((real)out->r[3]-\at(((real)a->r[3]*b->r[0]+(real)a->r[4]*b->r[3]+(real)a->r[5]*b->r[6]),Pre)) <= 4e-16*\at((\abs((real)a->r[3]*b->r[0])+\abs((real)a->r[4]*b->r[3])+\abs((real)a->r[5]*b->r[6])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_5: \abs((real)out->r[4]-\at(((real)a->r[3]*b->r[1]+(real)a->r[4]*b->r[4]+(real)a->r[5]*b->r[7]),Pre)) <= 4e-16*\at((\abs((real)a->r[3]*b->r[1])+\abs((real)a->r[4]*b->r[4])+\abs((real)a->r[5]*b->r[7])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_6: \abs((real)out->r[5]-\at(((real)a->r[3]*b->r[2]+(real)a->r[4]*b->r[5]+(real)a->r[5]*b->r[8]),Pre)) <= 4e-16*\at((\abs((real)a->r[3]*b->r[2])+\abs((real)a->r[4]*b->r[5])+\abs((real)a->r[5]*b->r[8])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_7: \abs((real)out->p[1]-\at(((real)a->p[1]+(real)a->r[3]*b->p[0]+(real)a->r[4]*b->p[1]+(real)a->r[5]*b->p[2]),Pre)) <= 5e-16*\at((\abs((real)a->p[1])+\abs((real)a->r[3]*b->p[0])+\abs((real)a->r[4]*b->p[1])+\abs((real)a->r[5]*b->p[2])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_8: \abs((real)out->r[6]-\at(((real)a->r[6]*b->r[0]+(real)a->r[7]*b->r[3]+(real)a->r[8]*b->r[6]),Pre)) <= 4e-16*\at((\abs((real)a->r[6]*b->r[0])+\abs((real)a->r[7]*b->r[3])+\abs((real)a->r[8]*b->r[6])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_9: \abs((real)out->r[7]-\at(((real)a->r[6]*b->r[1]+(real)a->r[7]*b->r[4]+(real)a->r[8]*b->r[7]),Pre)) <= 4e-16*\at((\abs((real)a->r[6]*b->r[1])+\abs((real)a->r[7]*b->r[4])+\abs((real)a->r[8]*b->r[7])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_10: \abs((real)out->r[8]-\at(((real)a->r[6]*b->r[2]+(real)a->r[7]*b->r[5]+(real)a->r[8]*b->r[8]),Pre)) <= 4e-16*\at((\abs((real)a->r[6]*b->r[2])+\abs((real)a->r[7]*b->r[5])+\abs((real)a->r[8]*b->r[8])),Pre)+1e-322; */
    /*@ assert trace_compose_scalar_11: \abs((real)out->p[2]-\at(((real)a->p[2]+(real)a->r[6]*b->p[0]+(real)a->r[7]*b->p[1]+(real)a->r[8]*b->p[2]),Pre)) <= 5e-16*\at((\abs((real)a->p[2])+\abs((real)a->r[6]*b->p[0])+\abs((real)a->r[7]*b->p[1])+\abs((real)a->r[8]*b->p[2])),Pre)+1e-322; */
}

/*@ requires count <= 16;
    requires \valid_read(v+(0..count-1));
    requires \initialized(v+(0..count-1));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures (\result == 1) <==> (\forall integer j; 0 <= j < count ==>
        (\is_finite(v[j]) && -1e6 <= v[j] <= 1e6));
*/
int nc_vector_finite(const double *v, uint32_t count) {
    uint32_t i;
    /*@ loop invariant 0 <= i <= count;
        loop invariant \forall integer j; 0 <= j < i ==>
            (\is_finite(v[j]) && -1e6 <= v[j] <= 1e6);
        loop assigns i; loop variant count-i; */
    for (i = 0; i < count; i++)
        if (!isfinite(v[i]) || fabs(v[i]) > 1e6)
            return 0;
    return 1;
}

/*@ requires \valid_read(a+(0..2)) && \valid_read(b+(0..2));
    requires \initialized(a+(0..2)) && \initialized(b+(0..2));
    requires \forall integer k; 0 <= k < 3 ==>
        \is_finite(a[k]) && \is_finite(b[k]) && -2.0 <= a[k] <= 2.0 && -2.0 <= b[k] <= 2.0;
    requires same == 0 || same == 1;
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 && same == 0 ==> \abs((real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2]) <= 1.00000001e-6;
    ensures \result == 1 && same == 1 ==> \abs((real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2]-1.0) <= 1.00000001e-6;
    ensures \result == 1 && same == 1 && a == b ==> -1.01 <= a[0] <= 1.01;
    ensures \result == 1 && same == 1 && a == b ==> -1.01 <= a[1] <= 1.01;
    ensures \result == 1 && same == 1 && a == b ==> -1.01 <= a[2] <= 1.01;
*/
static int row_pair_valid(const double a[3], const double b[3], int same) {
    double d = 0.0;
    d = nc_dot(a, b);
    /*@ assert \abs((real)d - ((real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2])) <= 5e-15; */
    /*@ assert -13.0 <= d <= 13.0; */
    if (same) {
        const double error = d - 1.0;
        /*@ assert \abs((real)error - ((real)d - 1.0)) <= 2e-15; */
        if (fabs(error) > 1e-6)
            return 0;
        /*@ assert \abs((real)error) <= (real)(double)1e-6; */
        /*@ assert \abs((real)d-1.0) <= 1.000000002e-6; */
    } else {
        if (fabs(d) > 1e-6)
            return 0;
        /*@ assert \abs((real)d) <= (real)(double)1e-6; */
    }
    return 1;
}

/*@ requires \valid_read(p) && \initialized(p);
    requires pose_bounded(p);
    assigns \nothing;
    ensures \is_finite(\result);
    ensures \abs((real)\result - pose_determinant(p)) <= 1e-13;
*/
static double rotation_determinant(const nc_pose *p) {
    const double r0 = p->r[0];
    const double r1 = p->r[1];
    const double r2 = p->r[2];
    const double r3 = p->r[3];
    const double r4 = p->r[4];
    const double r5 = p->r[5];
    const double r6 = p->r[6];
    const double r7 = p->r[7];
    const double r8 = p->r[8];
    /*@ assert \is_finite(r0) && -2.0 <= r0 <= 2.0; */
    /*@ assert \is_finite(r1) && -2.0 <= r1 <= 2.0; */
    /*@ assert \is_finite(r2) && -2.0 <= r2 <= 2.0; */
    /*@ assert \is_finite(r3) && -2.0 <= r3 <= 2.0; */
    /*@ assert \is_finite(r4) && -2.0 <= r4 <= 2.0; */
    /*@ assert \is_finite(r5) && -2.0 <= r5 <= 2.0; */
    /*@ assert \is_finite(r6) && -2.0 <= r6 <= 2.0; */
    /*@ assert \is_finite(r7) && -2.0 <= r7 <= 2.0; */
    /*@ assert \is_finite(r8) && -2.0 <= r8 <= 2.0; */
    double x = 0.0, y = 0.0, z = 0.0;
    x = difference_of_products(r4, r8, r5, r7);
    /*@ assert \abs((real)x - ((real)r4*r8-(real)r5*r7)) <= 2.5e-15; */
    /*@ assert -9.0 <= x <= 9.0; */
    y = difference_of_products(r5, r6, r3, r8);
    /*@ assert \abs((real)y - ((real)r5*r6-(real)r3*r8)) <= 2.5e-15; */
    /*@ assert -9.0 <= y <= 9.0; */
    z = difference_of_products(r3, r7, r4, r6);
    /*@ assert \abs((real)z - ((real)r3*r7-(real)r4*r6)) <= 2.5e-15; */
    /*@ assert -9.0 <= z <= 9.0; */
    const double ax = r0 * x, by = r1 * y, cz = r2 * z;
    /*@ assert \abs((real)ax-(real)r0*x) <= 2.1e-15; */
    /*@ assert \abs((real)by-(real)r1*y) <= 2.1e-15; */
    /*@ assert \abs((real)cz-(real)r2*z) <= 2.1e-15; */
    /*@ assert \abs((real)ax-(real)r0*((real)r4*r8-(real)r5*r7)) <= 8e-15; */
    /*@ assert \abs((real)by-(real)r1*((real)r5*r6-(real)r3*r8)) <= 8e-15; */
    /*@ assert \abs((real)cz-(real)r2*((real)r3*r7-(real)r4*r6)) <= 8e-15; */
    const double sum = ax + by;
    /*@ assert \abs((real)sum-(real)ax-by) <= 4.1e-15; */
    const double result = sum + cz;
    /*@ assert \abs((real)result-(real)sum-cz) <= 6.1e-15; */
    return result;
}

/*@ requires pose == \null || \valid_read(pose);
    requires pose == \null || \initialized(pose);
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 ==> pose != \null;
    ensures \result == 1 ==> pose_bounded(pose);
    ensures \result == 1 ==> (\forall integer a,b; 0 <= a < 3 && 0 <= b < 3 ==>
        \abs(pose_row_inner(pose,a,b)-(a==b ? 1 : 0)) <= 1.00000001e-6);
    ensures \result == 1 ==> pose_determinant(pose) > 0.0;
    ensures \result == 1 ==> pose_quality(pose);
*/
int nc_pose_valid(const nc_pose *pose) {
    uint32_t i, j;
    double determinant = 0.0;
    if (!pose || !nc_vector_finite(pose->r, 9) || !nc_vector_finite(pose->p, 3))
        return 0;
    /*@ loop invariant 0 <= i <= 9;
        loop invariant \forall integer k; 0 <= k < i ==> -2.0 <= pose->r[k] <= 2.0;
        loop assigns i; loop variant 9-i; */
    for (i = 0; i < 9; i++)
        if (fabs(pose->r[i]) > 2.0)
            return 0;
    /*@ assert pose_bounded(pose); */
    /*@ loop invariant 0 <= i <= 3;
        loop invariant \forall integer k; 0 <= k < 3*i ==> -1.01 <= pose->r[k] <= 1.01;
        loop invariant \forall integer a,b; 0 <= a < i && 0 <= b < 3 ==>
            \abs(pose_row_inner(pose,a,b)-(a==b ? 1 : 0)) <= 1.00000001e-6;
        loop assigns i,j; loop variant 3-i; */
    for (i = 0; i < 3; i++) {
        /*@ loop invariant 0 <= j <= 3;
            loop invariant j > i ==> -1.01 <= pose->r[3*i] <= 1.01 &&
                -1.01 <= pose->r[3*i+1] <= 1.01 && -1.01 <= pose->r[3*i+2] <= 1.01;
            loop invariant \forall integer b; 0 <= b < j ==>
                \abs(pose_row_inner(pose,i,b)-(i==b ? 1 : 0)) <= 1.00000001e-6;
            loop assigns j; loop variant 3-j; */
        for (j = 0; j < 3; j++)
            if (!row_pair_valid(pose->r + 3 * i, pose->r + 3 * j, i == j))
                return 0;
    }
    /*@ assert \forall integer a,b; 0 <= a < 3 && 0 <= b < 3 ==>
        \abs(pose_row_inner(pose,a,b)-(a==b ? 1 : 0)) <= 1.00000001e-6; */
    determinant = rotation_determinant(pose);
    return determinant > 1e-12;
}

/*@ requires \valid_read(j) && \initialized(j);
    requires \initialized(j->axis+(0..2));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 ==> joint_quality(j);
*/
static int joint_valid(const nc_joint *j) {
    if (!nc_pose_valid(&j->origin) || !nc_vector_finite(j->axis, 3) || fabs(j->axis[0]) > 2.0 ||
        fabs(j->axis[1]) > 2.0 || fabs(j->axis[2]) > 2.0 || !row_pair_valid(j->axis, j->axis, 1) ||
        !isfinite(j->lower) || !isfinite(j->upper) || j->lower > j->upper || fabs(j->lower) > 1e6 ||
        fabs(j->upper) > 1e6 || (j->kind != NC_REVOLUTE && j->kind != NC_PRISMATIC))
        return 0;
    /*@ assert \is_finite(j->lower) && \is_finite(j->upper) &&
        -1e6 <= j->lower <= j->upper <= 1e6; */
    /*@ assert pose_quality(&j->origin); */
    /*@ assert \forall integer k; 0 <= k < 3 ==> \is_finite(j->axis[k]) && -2.0 <= j->axis[k] <= 2.0; */
    /*@ assert \abs((real)j->axis[0]*j->axis[0]+(real)j->axis[1]*j->axis[1]+(real)j->axis[2]*j->axis[2]-1.0) <= 1.00000001e-6; */
    /*@ assert j->kind == NC_REVOLUTE || j->kind == NC_PRISMATIC; */
    return 1;
}

/*@ requires m == \null || \valid_read(m);
    requires m == \null || \initialized(&m->count);
    requires m != \null && 1 <= m->count <= 16 ==>
        \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1));
    requires m != \null && 1 <= m->count <= 16 ==>
        (\forall integer k; 0 <= k < m->count ==> \initialized(m->joints[k].axis+(0..2)));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 ==> m != \null && model_quality(m);
*/
int nc_model_valid(const nc_model *m) {
    uint32_t i;
    if (!m || m->count == 0 || m->count > NC_IK_MAX_DOF || !nc_pose_valid(&m->tip))
        return 0;
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant \forall integer k; 0 <= k < i ==> joint_quality(&m->joints[k]);
        loop assigns i; loop variant m->count-i; */
    for (i = 0; i < m->count; i++)
        if (!joint_valid(&m->joints[i]))
            return 0;
    return 1;
}

/*@ requires m == \null || \valid_read(m);
    requires m == \null || \initialized(&m->count);
    requires m != \null && 1 <= m->count <= 16 ==>
        (\forall integer j; 0 <= j < m->count ==>
            \initialized(&m->joints[j].lower) && \initialized(&m->joints[j].upper));
    requires q == \null || \valid_read(q+(0..15));
    requires m != \null && q != \null && m->count <= 16 ==>
        \initialized(q+(0..m->count-1));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures (\result == 1) <==> (m != \null && q != \null &&
        1 <= m->count <= 16 &&
        (\forall integer j; 0 <= j < m->count ==>
            \is_finite(q[j]) && \is_finite(m->joints[j].lower) &&
            \is_finite(m->joints[j].upper) &&
            m->joints[j].lower <= q[j] <= m->joints[j].upper));
*/
int nc_configuration_valid(const nc_model *m, const double q[NC_IK_MAX_DOF]) {
    uint32_t i;
    if (!m || !q || m->count == 0 || m->count > NC_IK_MAX_DOF)
        return 0;
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant \forall integer j; 0 <= j < i ==>
            \is_finite(q[j]) && \is_finite(m->joints[j].lower) &&
            \is_finite(m->joints[j].upper) &&
            m->joints[j].lower <= q[j] <= m->joints[j].upper;
        loop assigns i; loop variant m->count-i; */
    for (i = 0; i < m->count; i++)
        if (!isfinite(q[i]) || !isfinite(m->joints[i].lower) || !isfinite(m->joints[i].upper) ||
            q[i] < m->joints[i].lower || q[i] > m->joints[i].upper)
            return 0;
    return 1;
}

/* Power-of-two subdivision avoids float-to-integer conversions. The
 * spacing predicate describes the rounded arithmetic used in this function. */
/*@ logic integer path_grid_at(integer pass) = 1 << pass;
    logic real path_grid_spacing(real start,real goal,integer count) =
        (real)\round_double(\NearestEven,
            \abs((real)\round_double(\NearestEven,goal-start))/(real)count);
    predicate path_grid_inputs{L}(double *start,double *goal,double *limit,integer count) =
        \forall integer j; 0 <= j < count ==>
            \is_finite(start[j]) && -1e6 <= start[j] <= 1e6 &&
            \is_finite(goal[j]) && -1e6 <= goal[j] <= 1e6 &&
            \is_finite(limit[j]) && 0 < limit[j];
    predicate path_grid_fits{L}(double *start,double *goal,double *limit,integer count,integer steps) =
        \forall integer j; 0 <= j < count ==>
            path_grid_spacing((real)start[j],(real)goal[j],steps) <= (real)limit[j];
*/
/*@ lemma path_grid_double:
      \forall integer pass; 0 <= pass < 21 ==>
        path_grid_at(pass+1) == 2*path_grid_at(pass);
*/
/*@ lemma path_grid_end:
      path_grid_at(21) == 2097152;
*/
/*@ requires count <= 16;
    requires \valid_read(start+(0..count-1)) && \valid_read(goal+(0..count-1));
    requires \valid_read(max_step+(0..count-1));
    requires \initialized(start+(0..count-1)) && \initialized(goal+(0..count-1));
    requires \initialized(max_step+(0..count-1));
    requires \separated(start+(..),&__fc_errno) && \separated(goal+(..),&__fc_errno);
    requires \separated(max_step+(..),&__fc_errno);
    terminates \true;
    exits \false;
    assigns \nothing;
    ensures path_grid_budget: \result == 0 || (1 <= \result <= budget && \result <= NC_PATH_MAX_STEPS);
    ensures path_grid_accepted: \result > 0 ==> count > 0 && budget > 0 &&
        path_grid_inputs(start,goal,max_step,count) &&
        path_grid_fits(start,goal,max_step,count,\result);
    ensures path_grid_power_of_two: \result > 0 ==>
        (\exists integer pass; 0 <= pass < 21 && \result == path_grid_at(pass));
    ensures path_grid_exhausted: \result == 0 && count > 0 && 1 <= budget <= NC_PATH_MAX_STEPS &&
        path_grid_inputs(start,goal,max_step,count) ==>
        (\exists integer pass; 0 <= pass < 21 &&
            1 <= path_grid_at(pass) <= budget &&
            budget/2 < path_grid_at(pass) &&
            !path_grid_fits(start,goal,max_step,count,path_grid_at(pass)));
*/
uint32_t nc_path_steps(uint32_t count, const double *start, const double *goal,
                       const double *max_step, uint32_t budget) {
    uint32_t n = 1, i, pass;
    if (count == 0 || count > NC_IK_MAX_DOF || budget == 0 || budget > NC_PATH_MAX_STEPS)
        return 0;
    /*@ loop invariant 0 <= i <= count;
        loop invariant path_grid_inputs(start,goal,max_step,i);
        loop assigns i; loop variant count-i; */
    for (i = 0; i < count; i++) {
        if (!isfinite(start[i]) || !isfinite(goal[i]) || !isfinite(max_step[i]) ||
            fabs(start[i]) > 1e6 || fabs(goal[i]) > 1e6 || max_step[i] <= 0)
            return 0;
        /*@ assert grid_validated_slot:
            \is_finite(start[i]) && -1e6 <= start[i] <= 1e6 &&
            \is_finite(goal[i]) && -1e6 <= goal[i] <= 1e6 &&
            \is_finite(max_step[i]) && 0 < max_step[i]; */
    }
    /*@ assert grid_input_domain: path_grid_inputs(start,goal,max_step,count); */
    /*@ assert grid_budget_positive: 1 <= budget <= NC_PATH_MAX_STEPS; */
    /*@ loop invariant 0 <= pass <= 21;
        loop invariant grid_available: 1 <= n <= budget;
        loop invariant grid_maximum: n <= NC_PATH_MAX_STEPS;
        loop invariant grid_resolution: n == path_grid_at(pass);
        loop assigns pass,n,i; loop variant 21-pass; */
    for (pass = 0; pass < 21; pass++) {
        int fits = 1;
        /*@ loop invariant 0 <= i <= count;
            loop invariant fits == 0 || fits == 1;
            loop invariant (fits == 1) <==> path_grid_fits(start,goal,max_step,i,n);
            loop assigns i,fits; loop variant count-i; */
        for (i = 0; i < count; i++) {
            /*@ assert grid_operands: \is_finite(start[i]) && -1e6 <= start[i] <= 1e6 &&
                \is_finite(goal[i]) && -1e6 <= goal[i] <= 1e6 &&
                \is_finite(max_step[i]) && 0 < max_step[i]; */
            const double delta = goal[i] - start[i];
            /*@ assert grid_delta: \is_finite(delta) && -2e6 <= delta <= 2e6; */
            double distance = 0.0;
            distance = fabs(delta);
            /*@ assert grid_distance: \is_finite(distance) && 0 <= distance <= 2e6 &&
                (real)distance == \abs((real)delta); */
            const double divisor = (double)n;
            /*@ assert grid_divisor: \is_finite(divisor) && (real)divisor == n && 1 <= divisor <= 1048576; */
            /*@ assert grid_division_range: 0 <= (real)distance/(real)divisor <= 2e6; */
            const double spacing = distance / divisor;
            /*@ assert grid_spacing_evaluated: \is_finite(spacing) &&
                (real)spacing == path_grid_spacing((real)start[i],(real)goal[i],n); */
            if (spacing > max_step[i])
                fits = 0;
        }
        if (fits)
            return n;
        if (n > budget / 2u)
            return 0;
        /*@ assert grid_next_resolution: path_grid_at(pass+1) == 2*path_grid_at(pass); */
        n *= 2u;
    }
    /*@ assert grid_last_pass: pass == 21; */
    /*@ assert grid_last_count: path_grid_at(21) == 2097152; */
    /*@ assert grid_iteration_limit_impossible: \false; */
    return 0;
}

/* The endpoints use a direct copy. The interior contract describes the
 * executed binary64 operations. Sampling does not certify the intervals. */
/*@ logic real path_fraction(integer index, integer steps) =
        (real)\round_double(\NearestEven,(real)index / (real)steps);
    logic real path_sample(real start, real goal, real fraction) =
        (real)\round_double(\NearestEven,start+(real)\round_double(\NearestEven,
            (real)\round_double(\NearestEven,goal-start)*fraction));
*/
/*@ requires count <= 16 && 1 <= steps <= NC_PATH_MAX_STEPS && index <= steps;
    requires \valid_read(start+(0..count-1)) && \valid_read(goal+(0..count-1));
    requires \initialized(start+(0..count-1)) && \initialized(goal+(0..count-1));
    requires \forall integer j; 0 <= j < count ==>
        \is_finite(start[j]) && -1e6 <= start[j] <= 1e6 &&
        \is_finite(goal[j]) && -1e6 <= goal[j] <= 1e6;
    requires \valid(out+(0..count-1));
    requires \separated(out+(0..count-1),start+(0..count-1));
    requires \separated(out+(0..count-1),goal+(0..count-1));
    terminates \true;
    exits \false;
    assigns out[0..count-1];
    ensures path_ready: \initialized(out+(0..count-1));
    ensures path_interpolation_init_frame:
        \forall char *p; \initialized{Pre}(p) ==> \initialized(p);
    ensures path_finite: \forall integer j; 0 <= j < count ==>
        \is_finite(out[j]) && -4e6 <= out[j] <= 4e6;
    ensures path_start_exact: index == 0 ==> (\forall integer j; 0 <= j < count ==>
        (real)out[j] == \old((real)start[j]));
    ensures path_goal_exact: index == steps ==> (\forall integer j; 0 <= j < count ==>
        (real)out[j] == \old((real)goal[j]));
    ensures path_interior_binary64: 0 < index < steps ==> (\forall integer j; 0 <= j < count ==>
        (real)out[j] == path_sample(\old((real)start[j]),\old((real)goal[j]),path_fraction(index,steps)));
*/
void nc_path_interpolate(uint32_t count, const double *start, const double *goal, uint32_t index,
                         uint32_t steps, double *out) {
    uint32_t i;
    if (index == 0) {
        /*@ loop invariant 0 <= i <= count;
            loop invariant \initialized(out+(0..i-1));
            loop invariant path_initialized_prefix_frame:
                \forall char *p; \initialized{Pre}(p) ==> \initialized(p);
            loop invariant \forall integer j; 0 <= j < i ==>
                \is_finite(out[j]) && -1e6 <= out[j] <= 1e6 &&
                (real)out[j] == \at((real)start[j],Pre);
            loop assigns i,out[0..count-1]; loop variant count-i; */
        for (i = 0; i < count; i++) {
            /*@ assert path_start_operand: \is_finite(start[i]) && -1e6 <= start[i] <= 1e6 &&
                (real)start[i] == \at((real)start[\at(i,Here)],Pre); */
            out[i] = start[i];
        }
    } else if (index == steps) {
        /*@ loop invariant 0 <= i <= count;
            loop invariant \initialized(out+(0..i-1));
            loop invariant path_initialized_prefix_frame:
                \forall char *p; \initialized{Pre}(p) ==> \initialized(p);
            loop invariant \forall integer j; 0 <= j < i ==>
                \is_finite(out[j]) && -1e6 <= out[j] <= 1e6 &&
                (real)out[j] == \at((real)goal[j],Pre);
            loop assigns i,out[0..count-1]; loop variant count-i; */
        for (i = 0; i < count; i++) {
            /*@ assert path_goal_operand: \is_finite(goal[i]) && -1e6 <= goal[i] <= 1e6 &&
                (real)goal[i] == \at((real)goal[\at(i,Here)],Pre); */
            out[i] = goal[i];
        }
    } else {
        /*@ assert path_fraction_index_range: 1 <= index < steps && index <= 1048576; */
        const double numerator = (double)index, denominator = (double)steps;
        /*@ assert path_fraction_numerator_finite: \is_finite(numerator); */
        /*@ assert path_fraction_numerator_exact: (real)numerator == index; */
        /*@ assert path_fraction_numerator: 0 <= numerator <= 1048576; */
        /*@ assert path_fraction_denominator: \is_finite(denominator) && (real)denominator == steps &&
            1 <= denominator <= 1048576; */
        /*@ assert path_fraction_order: 0 <= numerator <= denominator; */
        /*@ assert path_fraction_real_range: 0 <= (real)numerator / (real)denominator <= 1; */
        const double t = numerator / denominator;
        /*@ assert path_fraction_bounds: \is_finite(t) && 0 <= t <= 1; */
        /*@ assert path_fraction_rounding: (real)t == path_fraction(index,steps); */
        /*@ loop invariant 0 <= i <= count;
            loop invariant \initialized(out+(0..i-1));
            loop invariant path_initialized_prefix_frame:
                \forall char *p; \initialized{Pre}(p) ==> \initialized(p);
            loop invariant \forall integer j; 0 <= j < i ==>
                \is_finite(out[j]) && -4e6 <= out[j] <= 4e6 &&
                (real)out[j] == path_sample(\at((real)start[j],Pre),\at((real)goal[j],Pre),
                                             path_fraction(index,steps));
            loop assigns i,out[0..count-1]; loop variant count-i; */
        for (i = 0; i < count; i++) {
            /*@ assert path_interior_operands: \is_finite(start[i]) && \is_finite(goal[i]) &&
                -1e6 <= start[i] <= 1e6 && -1e6 <= goal[i] <= 1e6 &&
                (real)start[i] == \at((real)start[\at(i,Here)],Pre) &&
                (real)goal[i] == \at((real)goal[\at(i,Here)],Pre); */
            const double initial = start[i];
            const double delta = goal[i] - initial;
            /*@ assert path_delta_range: \is_finite(delta) && -2e6 <= delta <= 2e6; */
            const double shift = delta * t;
            /*@ assert path_shift_range: \is_finite(shift) && -2e6 <= shift <= 2e6; */
            out[i] = initial + shift;
            /*@ assert path_calculated_coordinate: \is_finite(out[i]) && -4e6 <= out[i] <= 4e6 &&
                (real)out[i] == path_sample(\at((real)start[\at(i,Here)],Pre),
                    \at((real)goal[\at(i,Here)],Pre),path_fraction(index,steps)); */
        }
    }
}

/* Rodrigues polynomial on represented axis/sine/cosine values. The physical
 * normalized-axis and libm error connection is proved separately. */
/*@ requires \valid_read(axis+(0..2)) && \initialized(axis+(0..2));
    requires \valid(out) && \separated(axis+(0..2),out);
    requires \forall integer k; 0 <= k < 3 ==> \is_finite(axis[k]) && -2.01 <= axis[k] <= 2.01;
    requires \is_finite(c) && -1 <= c <= 1;
    requires \is_finite(s) && -1 <= s <= 1;
    terminates \true; exits \false;
    assigns *out;
    ensures motion_frame_initialization: pose_initialization_frame{Pre,Post}(out);
    ensures motion_frame_numeric: pose_numeric_frame{Pre,Post}(out);
    ensures aggregate_initialized: \initialized(out);
    ensures \initialized(out->r+(0..8)) && \initialized(out->p+(0..2));
    ensures \is_finite(out->r[0]) && -11 <= out->r[0] <= 11;
    ensures \is_finite(out->r[1]) && -11 <= out->r[1] <= 11;
    ensures \is_finite(out->r[2]) && -11 <= out->r[2] <= 11;
    ensures \is_finite(out->r[3]) && -11 <= out->r[3] <= 11;
    ensures \is_finite(out->r[4]) && -11 <= out->r[4] <= 11;
    ensures \is_finite(out->r[5]) && -11 <= out->r[5] <= 11;
    ensures \is_finite(out->r[6]) && -11 <= out->r[6] <= 11;
    ensures \is_finite(out->r[7]) && -11 <= out->r[7] <= 11;
    ensures \is_finite(out->r[8]) && -11 <= out->r[8] <= 11;
    ensures \is_finite(out->p[0]) && out->p[0] == 0.0;
    ensures \is_finite(out->p[1]) && out->p[1] == 0.0;
    ensures \is_finite(out->p[2]) && out->p[2] == 0.0;
    ensures \forall integer k; 0 <= k < 9 ==> \is_finite(out->r[k]) && -11 <= out->r[k] <= 11;
    ensures \forall integer k; 0 <= k < 3 ==> \is_finite(out->p[k]) && out->p[k] == 0.0;
    ensures \abs((real)out->r[0]-\at(((real)c)+((real)axis[0])*((real)axis[0])*(1-((real)c)),Pre)) <= 8e-15;
    ensures \abs((real)out->r[1]-\at(((real)axis[0])*((real)axis[1])*(1-((real)c))-((real)axis[2])*((real)s),Pre)) <= 8e-15;
    ensures \abs((real)out->r[2]-\at(((real)axis[0])*((real)axis[2])*(1-((real)c))+((real)axis[1])*((real)s),Pre)) <= 8e-15;
    ensures \abs((real)out->r[3]-\at(((real)axis[1])*((real)axis[0])*(1-((real)c))+((real)axis[2])*((real)s),Pre)) <= 8e-15;
    ensures \abs((real)out->r[4]-\at(((real)c)+((real)axis[1])*((real)axis[1])*(1-((real)c)),Pre)) <= 8e-15;
    ensures \abs((real)out->r[5]-\at(((real)axis[1])*((real)axis[2])*(1-((real)c))-((real)axis[0])*((real)s),Pre)) <= 8e-15;
    ensures \abs((real)out->r[6]-\at(((real)axis[2])*((real)axis[0])*(1-((real)c))-((real)axis[1])*((real)s),Pre)) <= 8e-15;
    ensures \abs((real)out->r[7]-\at(((real)axis[2])*((real)axis[1])*(1-((real)c))+((real)axis[0])*((real)s),Pre)) <= 8e-15;
    ensures \abs((real)out->r[8]-\at(((real)c)+((real)axis[2])*((real)axis[2])*(1-((real)c)),Pre)) <= 8e-15;
    behavior unit_component_bounds:
      assumes -1.01 <= axis[0] <= 1.01;
      assumes -1.01 <= axis[1] <= 1.01;
      assumes -1.01 <= axis[2] <= 1.01;
      ensures rotation_bounded(out,3.1);

*/
void nc_rodrigues(const double axis[3], double c, double s, nc_pose *out) {
    const double x = axis[0], y = axis[1], z = axis[2], v = 1.0 - c;
    double r0 = 0.0, r1 = 0.0, r2 = 0.0, r3 = 0.0, r4 = 0.0, r5 = 0.0, r6 = 0.0, r7 = 0.0, r8 = 0.0;
    /*@ for unit_component_bounds: assert -1.01 <= x <= 1.01; */
    /*@ for unit_component_bounds: assert -1.01 <= y <= 1.01; */
    /*@ for unit_component_bounds: assert -1.01 <= z <= 1.01; */
    /*@ assert \is_finite(x) && -2.01 <= x <= 2.01; */
    /*@ assert \is_finite(y) && -2.01 <= y <= 2.01; */
    /*@ assert \is_finite(z) && -2.01 <= z <= 2.01; */
    /*@ assert \is_finite(v) && 0 <= v <= 2; */
    /*@ assert \abs((real)v-(1-(real)c)) <= 2.3e-16; */
    r0 = c + x * x * v;
    r1 = x * y * v - z * s;
    r2 = x * z * v + y * s;
    r3 = y * x * v + z * s;
    r4 = c + y * y * v;
    r5 = y * z * v - x * s;
    r6 = z * x * v - y * s;
    r7 = z * y * v + x * s;
    r8 = c + z * z * v;
    /*@ for unit_component_bounds: assert motion_unit_range_0: -3.1 <= r0 <= 3.1; */
    /*@ for unit_component_bounds: assert motion_unit_range_1: -3.1 <= r1 <= 3.1; */
    /*@ for unit_component_bounds: assert motion_unit_range_2: -3.1 <= r2 <= 3.1; */
    /*@ for unit_component_bounds: assert motion_unit_range_3: -3.1 <= r3 <= 3.1; */
    /*@ for unit_component_bounds: assert motion_unit_range_4: -3.1 <= r4 <= 3.1; */
    /*@ for unit_component_bounds: assert motion_unit_range_5: -3.1 <= r5 <= 3.1; */
    /*@ for unit_component_bounds: assert motion_unit_range_6: -3.1 <= r6 <= 3.1; */
    /*@ for unit_component_bounds: assert motion_unit_range_7: -3.1 <= r7 <= 3.1; */
    /*@ for unit_component_bounds: assert motion_unit_range_8: -3.1 <= r8 <= 3.1; */
    /*@ assert motion_range_0: \is_finite(r0) && -11 <= r0 <= 11; */
    /*@ assert motion_range_1: \is_finite(r1) && -11 <= r1 <= 11; */
    /*@ assert motion_range_2: \is_finite(r2) && -11 <= r2 <= 11; */
    /*@ assert motion_range_3: \is_finite(r3) && -11 <= r3 <= 11; */
    /*@ assert motion_range_4: \is_finite(r4) && -11 <= r4 <= 11; */
    /*@ assert motion_range_5: \is_finite(r5) && -11 <= r5 <= 11; */
    /*@ assert motion_range_6: \is_finite(r6) && -11 <= r6 <= 11; */
    /*@ assert motion_range_7: \is_finite(r7) && -11 <= r7 <= 11; */
    /*@ assert motion_range_8: \is_finite(r8) && -11 <= r8 <= 11; */
    out->p[0] = 0.0;
    out->p[1] = 0.0;
    out->p[2] = 0.0;
    out->r[0] = r0;
    out->r[1] = r1;
    out->r[2] = r2;
    out->r[3] = r3;
    out->r[4] = r4;
    out->r[5] = r5;
    out->r[6] = r6;
    out->r[7] = r7;
    out->r[8] = r8;
}
