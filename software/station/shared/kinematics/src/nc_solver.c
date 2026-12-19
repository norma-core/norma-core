/* Classifier/control contracts must precede math.h: Frama-C keeps the first
 * terminates clause when merging prototypes, including a missing clause. The
 * libc value/frame contracts are retained and audited separately. */
#ifdef __FRAMAC__
/*@ terminates \true; exits \false; */
extern double fabs(double x);
/*@ terminates \true; exits \false; */
extern int __finite(double d);
/* Totality only for existing external libm/classifier declarations. Their
 * value and frame contracts remain those in nc_libm.h and stock math.h. */
/*@ terminates \true; exits \false; */
extern double sin(double x);
/*@ terminates \true; exits \false; */
extern double cos(double x);
/*@ terminates \true; exits \false; */
extern int __fc_signbit(double x);

/* External sqrt totality only; stock numerical and memory contracts remain unchanged. */
/*@ terminates \true; exits \false; */
extern double sqrt(double x);

#endif

#include "nc_libm.h"
#include "nc_trig.h"
/* Benchmark-only paired trigonometric kernel; not shipped or proved.
 * Independent Taylor implementation, not copied from SLEEF/CORE-MATH.
 * RNE binary64, gradual underflow, no contraction or fast-math required.
 * Restrict custom reduction to |q| <= represented pi; retain libc otherwise.
 * Coefficients are nearest binary64 representations of +/-1/n!.
 */
/*@
    logic double kernel_sine_fp(double r, double z) = \add_double(r,\mul_double(\mul_double(r,z),\add_double((double)(-0.1666666666666666574148081281236954964697360992431640625),\mul_double(z,\add_double((double)(0.00833333333333333321768510160154619370587170124053955078125),\mul_double(z,\add_double((double)(-0.0001984126984126984125263171154784913596813566982746124267578125),\mul_double(z,\add_double((double)(0.000002755731922398589251095059327045788677423843182623386383056640625),\mul_double(z,\add_double((double)(-0.0000000250521083854417202238661793213536643776251366944052278995513916015625),\mul_double(z,\add_double((double)(0.0000000001605904383682161334086291829494519585452838583705670316703617572784423828125),\mul_double(z,\add_double((double)(-0.000000000000764716373181981640551384421244277041630581226439034026043373160064220428466796875),\mul_double(z,(double)(0.0000000000000028114572543455205981105182743959940509838606355341728004759715986438095569610595703125)))))))))))))))));
    logic double kernel_cosine_tail_fp(double z) = \add_double((double)(-0.5),\mul_double(z,\add_double((double)(0.041666666666666664353702032030923874117434024810791015625),\mul_double(z,\add_double((double)(-0.00138888888888888894189432843262466121814213693141937255859375),\mul_double(z,\add_double((double)(0.0000248015873015873015657896394348114199601695872843265533447265625),\mul_double(z,\add_double((double)(-0.000000275573192239858882757858569989561914326259284280240535736083984375),\mul_double(z,\add_double((double)(0.000000002087675698786810018655514943446138698135428057867102324962615966796875),\mul_double(z,\add_double((double)(-0.00000000001147074559772972450729657045037464453175746204038887299248017370700836181640625),\mul_double(z,(double)(0.0000000000000477947733238738525344615263277673151019113266524396266277108225040137767791748046875)))))))))))))));
    logic double kernel_cosine_fp(double z) = \add_double((double)(1.0),\mul_double(z,kernel_cosine_tail_fp(z)));
*/
/*@ requires \is_finite(r) && -0.786 <= r <= 0.786;
    requires \is_finite(z) && 0 <= z <= 0.618;
    requires \abs((real)z-(real)r*(real)r) <= 6e-17;
    terminates \true; exits \false; assigns \nothing;
    ensures exact_sine: \is_finite(kernel_sine_fp(r,z)) && (real)\result == (real)kernel_sine_fp(r,z);
    ensures result_range: \is_finite(\result) && -0.87 <= \result <= 0.87;
    ensures sine_polynomial_error: \abs((real)\result-kernel_sine_poly((real)r)) <= 1e-15;
*/
static inline double bounded_sine_polynomial(double r, double z) {
    double sp =
        0.0000000000000028114572543455205981105182743959940509838606355341728004759715986438095569610595703125;
    sp =
        -0.000000000000764716373181981640551384421244277041630581226439034026043373160064220428466796875 +
        z * sp;
    sp = 0.0000000001605904383682161334086291829494519585452838583705670316703617572784423828125 +
         z * sp;
    sp = -0.0000000250521083854417202238661793213536643776251366944052278995513916015625 + z * sp;
    sp = 0.000002755731922398589251095059327045788677423843182623386383056640625 + z * sp;
    sp = -0.0001984126984126984125263171154784913596813566982746124267578125 + z * sp;
    sp = 0.00833333333333333321768510160154619370587170124053955078125 + z * sp;
    sp = -0.1666666666666666574148081281236954964697360992431640625 + z * sp;
    /*@ assert sine_polynomial: \is_finite(sp) && -0.167 <= sp <= -0.15; */
    const double sr = r + (r * z) * sp;
    /*@ assert reduced_sine: \is_finite(sr) && -0.87 <= sr <= 0.87; */

    return sr;
}

/*@ requires \is_finite(r) && -0.786 <= r <= 0.786;
    requires \is_finite(z) && 0 <= z <= 0.618;
    requires \abs((real)z-(real)r*(real)r) <= 6e-17;
    terminates \true; exits \false; assigns \nothing;
    ensures exact_cosine_tail: \is_finite(kernel_cosine_tail_fp(z)) && (real)\result == (real)kernel_cosine_tail_fp(z);
    ensures tail_range: \is_finite(\result) && -0.501 <= \result <= -0.47;
    ensures cosine_tail_error: \abs((real)\result-kernel_cosine_tail((real)r*(real)r)) <= 2e-16;
*/
static inline double bounded_cosine_tail(double r, double z) {
    (void)r;
    double cp =
        0.0000000000000477947733238738525344615263277673151019113266524396266277108225040137767791748046875;
    /*@ assert cosine_h16_range: \is_finite(cp) && -2.0/20922789888000 <= cp <= 2.0/20922789888000; */
    /*@ assert cosine_h16_error: \abs((real)cp-kernel_cosine_h16((real)r*(real)r)) <= 1e-29; */
    cp =
        -0.00000000001147074559772972450729657045037464453175746204038887299248017370700836181640625 +
        z * cp;
    /*@ assert cosine_h14_range: \is_finite(cp) && -2.0/87178291200 <= cp <= 2.0/87178291200; */
    /*@ assert cosine_h14_error: \abs((real)cp-kernel_cosine_h14((real)r*(real)r)) <= 1e-26; */
    cp = 0.000000002087675698786810018655514943446138698135428057867102324962615966796875 + z * cp;
    /*@ assert cosine_h12_range: \is_finite(cp) && -2.0/479001600 <= cp <= 2.0/479001600; */
    /*@ assert cosine_h12_error: \abs((real)cp-kernel_cosine_h12((real)r*(real)r)) <= 1e-24; */
    cp = -0.000000275573192239858882757858569989561914326259284280240535736083984375 + z * cp;
    /*@ assert cosine_h10_range: \is_finite(cp) && -2.0/3628800 <= cp <= 2.0/3628800; */
    /*@ assert cosine_h10_error: \abs((real)cp-kernel_cosine_h10((real)r*(real)r)) <= 1e-22; */
    cp = 0.0000248015873015873015657896394348114199601695872843265533447265625 + z * cp;
    /*@ assert cosine_h8_range: \is_finite(cp) && -2.0/40320 <= cp <= 2.0/40320; */
    /*@ assert cosine_h8_error: \abs((real)cp-kernel_cosine_h8((real)r*(real)r)) <= 1e-20; */
    cp = -0.00138888888888888894189432843262466121814213693141937255859375 + z * cp;
    /*@ assert cosine_h6_range: \is_finite(cp) && -2.0/720 <= cp <= 2.0/720; */
    /*@ assert cosine_h6_error: \abs((real)cp-kernel_cosine_h6((real)r*(real)r)) <= 1e-18; */
    cp = 0.041666666666666664353702032030923874117434024810791015625 + z * cp;
    /*@ assert cosine_h4_range: \is_finite(cp) && -2.0/24 <= cp <= 2.0/24; */
    /*@ assert cosine_h4_error: \abs((real)cp-kernel_cosine_h4((real)r*(real)r)) <= 1e-17; */
    cp = -0.5 + z * cp;
    /*@ assert cosine_h2_range: \is_finite(cp) && -2.0/2 <= cp <= 2.0/2; */
    /*@ assert cosine_h2_error: \abs((real)cp-kernel_cosine_h2((real)r*(real)r)) <= 2e-16; */
    /*@ assert cosine_polynomial: \is_finite(cp) && -0.501 <= cp <= -0.47; */
    return cp;
}

/*@ requires \is_finite(r) && -0.786 <= r <= 0.786;
    requires \is_finite(z) && 0 <= z <= 0.618;
    requires \abs((real)z-(real)r*(real)r) <= 6e-17;
    terminates \true; exits \false; assigns \nothing;
    ensures exact_cosine: \is_finite(kernel_cosine_fp(z)) && (real)\result == (real)kernel_cosine_fp(z);
    ensures result_range: \is_finite(\result) && 0.69 <= \result <= 1;
    ensures cosine_polynomial_error: \abs((real)\result-kernel_cosine_poly((real)r)) <= 1e-15;
*/
static inline double bounded_cosine_polynomial(double r, double z) {
    (void)r;
    double cp = 0.0;
    cp = bounded_cosine_tail(r, z);
    const double cr = 1.0 + z * cp;
    /*@ assert reduced_cosine: \is_finite(cr) && 0.69 <= cr <= 1; */
    /*@ assert cosine_final_rounding: \abs((real)cr-(1+(real)z*(real)cp)) <= 2e-16; */

    return cr;
}

/*@ requires \valid(sine) && \valid(cosine) && \separated(sine,cosine);
    requires \is_finite(s) && -1 <= s <= 1;
    requires \is_finite(c) && -1 <= c <= 1;
    terminates \true; exits \false; assigns *sine,*cosine;
    ensures outputs_initialized: \initialized(sine) && \initialized(cosine);
    ensures sine_value: \is_finite(*sine) && (real)*sine == (real)s;
    ensures cosine_value: \is_finite(*cosine) && (real)*cosine == (real)c;
    ensures sine_range: -1 <= *sine <= 1;
    ensures cosine_range: -1 <= *cosine <= 1;
    ensures frame_initialization: \forall char *p;
      \valid_read{Pre}(p) && \initialized{Pre}(p) && \separated(p,sine,cosine) ==>
      \initialized(p);
    ensures frame_numeric: \forall double *p;
      \valid_read{Pre}(p) && \separated(p,sine,cosine) ==>
      (\is_finite(*p) <==> \at(\is_finite(*p),Pre)) && (real)*p == \at((real)*p,Pre);
*/
static inline void bounded_trig_store(double *sine, double *cosine, double s, double c) {
    *sine = s;
    *cosine = c;
}

/*@ ghost
/@ requires \is_finite(x);
   terminates \true; exits \false; assigns \nothing;
   ensures negation_numeric: \is_finite(\neg_double(x)) && (real)\neg_double(x) == -(real)x;
@/
static void trig_negation_relation(double x) {}
*/

/*@ ghost
/@ requires \is_finite(q);
   requires (real)q != 0;
   terminates \true; exits \false; assigns \nothing;
   ensures sign_numeric: (\sign(q) == \Negative <==> (real)q < 0);
@/
static void trig_sign_relation(double q) {}
*/

/*@ requires \is_finite(q) && -1e6 <= q <= 1e6;
    requires \valid(sine) && \valid(cosine) && \separated(sine,cosine);
    requires \separated(sine,cosine,&__fc_errno);
    terminates \true; exits \false;
    assigns *sine,*cosine;
    ensures reduced_domain: 0.000000007450580596923828125 <= \abs((real)q) <= 3.141592653589793115997963468544185161590576171875 ==>
      -0.786 <= kernel_reduced_angle(\abs((real)q)) <= 0.786;
    ensures reduction_zero: 0.000000007450580596923828125 <= \abs((real)q) <= 0.78539816339744827899949086713604629039764404296875 ==>
      kernel_reduced_angle(\abs((real)q)) == \abs((real)q);
    ensures reduction_half_pi: 0.78539816339744827899949086713604629039764404296875 < \abs((real)q) <= 2.35619449019234483699847260140813887119293212890625 ==>
      \abs(kernel_reduced_angle(\abs((real)q)) - (\abs((real)q)-(1.5707963267948965579989817342720925807952880859375+0.0000000000000000612323399573676603586882014729198302312846062338790031898128063403419218957424163818359375))) <= 1e-15;
    ensures reduction_pi: 2.35619449019234483699847260140813887119293212890625 < \abs((real)q) <= 3.141592653589793115997963468544185161590576171875 ==>
      \abs(kernel_reduced_angle(\abs((real)q)) - (\abs((real)q)-(3.141592653589793115997963468544185161590576171875+0.000000000000000122464679914735320717376402945839660462569212467758006379625612680683843791484832763671875))) <= 1e-15;
    ensures fallback_accuracy: \abs((real)q) > 3.141592653589793115997963468544185161590576171875 ==>
      \abs(nc_libm_sin((real)q)-nc_ideal_sin((real)q)) <= 1e-14 &&
      \abs(nc_libm_cos((real)q)-nc_ideal_cos((real)q)) <= 1e-14;
    ensures fallback_values: \abs((real)q) > 3.141592653589793115997963468544185161590576171875 ==>
      (real)*sine == nc_libm_sin((real)q) && (real)*cosine == nc_libm_cos((real)q);
    ensures tiny_values: \abs((real)q) < 0.000000007450580596923828125 ==>
      (real)*sine == (real)q && (real)*cosine == 1;
    ensures kernel_sine_error: \abs((real)*sine-kernel_sine_reference((real)q)) <= 1e-15;
    ensures kernel_cosine_error: \abs((real)*cosine-kernel_cosine_reference((real)q)) <= 1e-15;
    ensures outputs_initialized: \initialized(sine) && \initialized(cosine);
    ensures sine_range: \is_finite(*sine) && -1 <= *sine <= 1;
    ensures cosine_range: \is_finite(*cosine) && -1 <= *cosine <= 1;
    ensures frame_initialization: \forall char *p;
        \valid_read{Pre}(p) && \initialized{Pre}(p) && \separated(p,sine,cosine) ==>
        \initialized(p);
    ensures frame_numeric: \forall double *p;
        \valid_read{Pre}(p) && \separated(p,sine,cosine) ==>
        (\is_finite(*p) <==> \at(\is_finite(*p),Pre)) && (real)*p == \at((real)*p,Pre);
*/
static inline void bounded_sincos(double q, double *sine, double *cosine) {
    double a = 0.0;
    a = fabs(q);
    /*@ assert absolute_argument: (real)a == \abs((real)q); */
    if (!(a <= 3.141592653589793115997963468544185161590576171875)) {
        /*@ assert fallback_domain: \abs((real)q) > 3.141592653589793115997963468544185161590576171875; */
        double fallback_sine = 0.0;
        fallback_sine = sin(q);
        double fallback_cosine = 0.0;
        fallback_cosine = cos(q);
        /*@ assert fallback_sine_reference: (real)fallback_sine == kernel_sine_reference((real)q); */
        /*@ assert fallback_cosine_reference: (real)fallback_cosine == kernel_cosine_reference((real)q); */
        bounded_trig_store(sine, cosine, fallback_sine, fallback_cosine);
        return;
    }
    if (a < 0.000000007450580596923828125) {
        /*@ assert tiny_domain: \abs((real)q) < 0.000000007450580596923828125; */
        /*@ assert tiny_sine_reference: (real)q == kernel_sine_reference((real)q); */
        /*@ assert tiny_cosine_reference: 1 == kernel_cosine_reference((real)q); */
        bounded_trig_store(sine, cosine, q, 1.0);
        return;
    }
    /*@ assert kernel_domain: 0.000000007450580596923828125 <= \abs((real)q) <= 3.141592653589793115997963468544185161590576171875; */
    /*@ ghost trig_sign_relation(q); */
    double r;
    int quadrant;
    if (a <= 0.78539816339744827899949086713604629039764404296875) {
        quadrant = 0;
        /*@ assert quadrant_0_domain: \abs((real)q) <= 0.78539816339744827899949086713604629039764404296875; */
        r = a;
    } else if (a <= 2.35619449019234483699847260140813887119293212890625) {
        quadrant = 1;
        /*@ assert quadrant_1_domain: 0.78539816339744827899949086713604629039764404296875 < \abs((real)q) <= 2.35619449019234483699847260140813887119293212890625; */
        r = (a - 1.5707963267948965579989817342720925807952880859375) -
            0.0000000000000000612323399573676603586882014729198302312846062338790031898128063403419218957424163818359375;
        /*@ assert half_pi_reduction_error: \abs((real)r-((real)a-(1.5707963267948965579989817342720925807952880859375+0.0000000000000000612323399573676603586882014729198302312846062338790031898128063403419218957424163818359375))) <= 1e-15; */
    } else {
        quadrant = 2;
        /*@ assert quadrant_2_domain: 2.35619449019234483699847260140813887119293212890625 < \abs((real)q); */
        r = (a - 3.141592653589793115997963468544185161590576171875) -
            0.000000000000000122464679914735320717376402945839660462569212467758006379625612680683843791484832763671875;
        /*@ assert pi_reduction_error: \abs((real)r-((real)a-(3.141592653589793115997963468544185161590576171875+0.000000000000000122464679914735320717376402945839660462569212467758006379625612680683843791484832763671875))) <= 1e-15; */
    }
    /*@ assert reduced_argument: \is_finite(r) && -0.786 <= r <= 0.786; */
    /*@ assert reduction_model: (real)r == kernel_reduced_angle(\abs((real)q)); */
    const double z = r * r;
    /*@ assert reduced_square: \is_finite(z) && 0 <= z <= 0.618; */
    /*@ assert reduced_square_error: \abs((real)z-(real)r*(real)r) <= 6e-17; */
    double sr = 0.0;
    sr = bounded_sine_polynomial(r, z);
    double cr = 0.0;
    cr = bounded_cosine_polynomial(r, z);
    /*@ ghost trig_negation_relation(sr); */
    /*@ ghost trig_negation_relation(cr); */
    double s, c;
    if (quadrant == 0) {
        s = sr;
        c = cr;
        /*@ assert quadrant_0_range: \is_finite(s) && -1 <= s <= 1 && \is_finite(c) && -1 <= c <= 1; */
        /*@ assert quadrant_0_values: (real)s == (real)sr && (real)c == (real)cr; */
    } else if (quadrant == 1) {
        s = cr;
        c = -sr;
        /*@ assert quadrant_1_range: \is_finite(s) && -1 <= s <= 1 && \is_finite(c) && -1 <= c <= 1; */
        /*@ assert quadrant_1_values: (real)s == (real)cr && (real)c == -(real)sr; */
    } else {
        s = -sr;
        c = -cr;
        /*@ assert quadrant_2_range: \is_finite(s) && -1 <= s <= 1 && \is_finite(c) && -1 <= c <= 1; */
        /*@ assert quadrant_2_values: (real)s == -(real)sr && (real)c == -(real)cr; */
    }
    /*@ assert positive_sine_error: \abs((real)s-kernel_positive_sine_reference(\abs((real)q))) <= 1e-15; */
    /*@ assert positive_cosine_error: \abs((real)c-kernel_positive_cosine_reference(\abs((real)q))) <= 1e-15; */
    /*@ ghost trig_negation_relation(s); */
    double signed_s = s;
    if (signbit(q)) {
        /*@ assert negative_argument: (real)q < 0; */
        signed_s = -s;
    } else {
        /*@ assert positive_argument: (real)q > 0; */
    }
    /*@ assert signed_sine_value: (real)signed_s == ((real)q < 0 ? -(real)s : (real)s); */
    /*@ assert signed_sine_range: \is_finite(signed_s) && -1 <= signed_s <= 1; */
    /*@ assert signed_sine_error: \abs((real)signed_s-kernel_sine_reference((real)q)) <= 1e-15; */
    /*@ assert signed_cosine_error: \abs((real)c-kernel_cosine_reference((real)q)) <= 1e-15; */
    bounded_trig_store(sine, cosine, signed_s, c);
}
#include "nc_internal.h"
#include <float.h>
/* Classifier/control contracts must precede math.h: Frama-C keeps the first
 * terminates clause when merging prototypes, including a missing clause. The
 * libc value/frame contracts are retained and audited separately. */
#ifdef __FRAMAC__
/*@ terminates \true; exits \false; */
extern double fabs(double x);
/*@ terminates \true; exits \false; */
extern int __finite(double d);
#endif

#include <math.h>

/* Exact binary64 maximum in decimal: WP cannot decode this platform's
 * hexadecimal DBL_MAX macro in generated runtime alarms. */
#define LDL_MAX                                                                                    \
    179769313486231570814527423731704356798070567525844996598917476803157260780028538760589558632766878171540458953514382464234321326889464182768467546703537516986049910576551282076245490090389328944075868508455133942304583236903222948165808559332123348274797826204144723168738177180919299881250404026184124858368.0
/*@ predicate guard_round_order(real x, real y) =
      (0 <= x <= y <= LDL_MAX ==> (real)(double)x <= (real)(double)y);
    check lemma finite_round_monotonic64:
      \forall real x,y; guard_round_order(x,y);
*/
/*@ predicate guard_product_order(real x, real y, real z) =
      (0 < z && x < y ==> x*z < y*z);
    check lemma exact_product_monotonic:
      \forall real x,y,z; guard_product_order(x,y,z);
*/
/*@ requires \is_finite(a) && \is_finite(b) && b > 0;
    requires \valid(out);
    terminates \true; exits \false;
    assigns *out;
    ensures result_status: \result == 0 || \result == 1;
    ensures failure_value: \result == 0 ==> *out == \old(*out);
    ensures initialization_frame: \initialized{Pre}(out) ==> \initialized(out);
    ensures finite_frame: \initialized{Pre}(out) && \is_finite(\old(*out)) ==> \is_finite(*out);
    ensures finite_result: \result == 1 ==> \initialized(out) &&
   \is_finite(*out); ensures exact_division: \result == 1 ==> *out ==
   \div_double(a,b); ensures exact_range: \result == 1 ==> -LDL_MAX <=
   (real)a/(real)b <= LDL_MAX;
*/
static inline int ldl_divide(double a, double b, double *out) {
    double magnitude = 0.0;
    magnitude = fabs(a);
    /*@ assert magnitude_value: (real)magnitude == \abs((real)a); */
    /*@ assert magnitude_range: 0 <= magnitude <= LDL_MAX; */
    /*@ assert magnitude_representable:
      (real)magnitude == (real)(double)((real)magnitude); */
    if (b < 1.0) {
        const double bound = LDL_MAX * b;
        /*@ assert exact_product_range: 0 <= (real)LDL_MAX*b <= LDL_MAX; */
        /*@ assert bound_round:
        (real)bound == (real)(double)((real)LDL_MAX*b); */
        if (magnitude >= bound)
            return 0;
        /*@ assert strict_guard: (real)magnitude < bound; */
        /*@ assert rounded_threshold_order:
       guard_round_order((real)LDL_MAX*b,(real)magnitude); */
        /*@ assert round_monotone:
        (real)LDL_MAX*b <= magnitude ==>
        (real)(double)((real)LDL_MAX*b) <=
        (real)(double)((real)magnitude); */
        /*@ assert exact_guard: (real)magnitude < (real)LDL_MAX*b; */
    }
    /*@ assert exact_quotient_range: -LDL_MAX <= (real)a/(real)b <= LDL_MAX; */
    *out = a / b;
    return 1;
}

/* The ordinary finite range takes only comparisons; division is confined to
 * extreme magnitudes. Equality at a rounded overflow threshold is rejected. */
/*@ requires \is_finite(a) && \is_finite(b) && \valid(out);
    terminates \true; exits \false; assigns *out;
    ensures result_status: \result == 0 || \result == 1;
    ensures failure_value: \result == 0 ==> *out == \old(*out);
    ensures initialization_frame: \initialized{Pre}(out) ==> \initialized(out);
    ensures finite_frame: \initialized{Pre}(out) && \is_finite(\old(*out)) ==> \is_finite(*out);
    ensures finite_result: \result == 1 ==> \initialized(out) && \is_finite(*out);
    ensures exact_product: \result == 1 ==> *out == \mul_double(a,b);
    ensures exact_range: \result == 1 ==> -LDL_MAX <= (real)a*b <= LDL_MAX;
*/
static inline int ldl_multiply(double a, double b, double *out) {
    double aa = 0.0, bb = 0.0;
    aa = fabs(a);
    bb = fabs(b);
    /*@ assert magnitudes: (real)aa == \abs((real)a) && (real)bb == \abs((real)b); */
    /*@ assert ranges: 0 <= aa <= LDL_MAX && 0 <= bb <= LDL_MAX; */
    /*@ assert product_magnitude: \abs((real)a*b) == (real)aa*bb; */
    if ((aa > 1e150 || bb > 1e150) && aa > 1.0 && bb > 1.0) {
        /*@ assert divisor_range: 1 < bb <= LDL_MAX; */
        /*@ assert exact_threshold: 0 <= (real)LDL_MAX/bb <= LDL_MAX; */
        const double bound = LDL_MAX / bb;
        /*@ assert bound_round: (real)bound == (real)(double)((real)LDL_MAX/bb); */
        if (aa >= bound)
            return 0;
        /*@ assert strict_guard: (real)aa < bound; */
        /*@ assert argument_round: (real)aa == (real)(double)((real)aa); */
        /*@ assert rounded_threshold_order: guard_round_order((real)LDL_MAX/bb,(real)aa); */
        /*@ assert exact_guard: (real)aa < (real)LDL_MAX/bb; */
        /*@ assert exact_threshold_product: ((real)LDL_MAX/bb)*bb == LDL_MAX; */
        /*@ assert instantiated_product_order: guard_product_order((real)aa,(real)LDL_MAX/bb,(real)bb); */
        /*@ assert exact_multiplier_order: (real)aa*bb < ((real)LDL_MAX/bb)*bb; */
        /*@ assert product_bound: (real)aa*bb < LDL_MAX; */
    }
    /*@ assert exact_product_range: -LDL_MAX <= (real)a*b <= LDL_MAX; */
    *out = a * b;
    return 1;
}

/*@ requires \is_finite(a) && \is_finite(b) && \valid(out);
    terminates \true; exits \false; assigns *out;
    ensures result_status: \result == 0 || \result == 1;
    ensures failure_value: \result == 0 ==> *out == \old(*out);
    ensures initialization_frame: \initialized{Pre}(out) ==> \initialized(out);
    ensures finite_frame: \initialized{Pre}(out) && \is_finite(\old(*out)) ==> \is_finite(*out);
    ensures finite_result: \result == 1 ==> \initialized(out) && \is_finite(*out);
    ensures exact_difference: \result == 1 ==> *out == \sub_double(a,b);
    ensures exact_range: \result == 1 ==> -LDL_MAX <= (real)a-b <= LDL_MAX;
*/
static inline int ldl_subtract(double a, double b, double *out) {
    double aa = 0.0, bb = 0.0;
    aa = fabs(a);
    bb = fabs(b);
    /*@ assert magnitudes: (real)aa == \abs((real)a) && (real)bb == \abs((real)b); */
    /*@ assert ranges: 0 <= aa <= LDL_MAX && 0 <= bb <= LDL_MAX; */
    if ((aa > 1e150 || bb > 1e150) && ((a > 0.0 && b < 0.0) || (a < 0.0 && b > 0.0))) {
        /*@ assert exact_threshold: 0 <= (real)LDL_MAX-bb <= LDL_MAX; */
        const double bound = LDL_MAX - bb;
        /*@ assert bound_round: (real)bound == (real)(double)((real)LDL_MAX-bb); */
        if (aa >= bound)
            return 0;
        /*@ assert strict_guard: (real)aa < bound; */
        /*@ assert argument_round: (real)aa == (real)(double)((real)aa); */
        /*@ assert rounded_threshold_order: guard_round_order((real)LDL_MAX-bb,(real)aa); */
        /*@ assert exact_guard: (real)aa < (real)LDL_MAX-bb; */
        /*@ assert difference_bound: \abs((real)a-b) == (real)aa+bb < LDL_MAX; */
    }
    /*@ assert exact_difference_range: -LDL_MAX <= (real)a-b <= LDL_MAX; */
    *out = a - b;
    return 1;
}

/*@ requires o == \null || \valid(o);
    assigns *o;
    ensures o != \null ==> o->max_iterations == 256 && o->position_only == 0;
    ensures default_initialized: o != \null ==> \initialized(o);
    ensures o != \null ==> o->position_tolerance == (double)0.003;
    ensures o != \null ==> o->angle_tolerance == (double)0.03490658503988659;
    ensures o != \null ==> o->orientation_scale == (double)0.08594366926962348;
    ensures o != \null ==> o->damping == (double)1e-4;
    ensures o != \null ==> (\forall integer j; 0 <= j < 16 ==>
        o->max_step[j] == 0.25);
*/
void nc_ik_options_default(nc_ik_options *o) {
    uint32_t i;
    if (!o)
        return;
    *o = (nc_ik_options){0};
    o->max_iterations = 256;
    o->position_tolerance = 0.003;
    o->angle_tolerance = 0.03490658503988659;
    o->orientation_scale = 0.08594366926962348;
    o->damping = 1e-4;
    /*@ loop invariant 0 <= i <= 16;
        loop invariant \forall integer j; 0 <= j < i ==> o->max_step[j] == 0.25;
        loop invariant default_loop_initialized: \initialized(o);
        loop assigns i, o->max_step[0..15];
        loop variant 16-i; */
    for (i = 0; i < NC_IK_MAX_DOF; i++)
        o->max_step[i] = 0.25;
}

/*@ check lemma trace_motion_congruence: \forall nc_joint_kind kind; \forall real x,y,z,q; \forall nc_pose a,b;
      fk_trace_motion(kind,x,y,z,q,a) && fk_trace_equal(a,b) ==> fk_trace_motion(kind,x,y,z,q,b);
*/
/*@ check lemma trace_motion_projection{L}: \forall nc_joint_kind kind,real x,y,z,q,nc_pose *p;
      ((kind == NC_PRISMATIC && p->r[0] == 1 && p->r[1] == 0 && p->r[2] == 0 && p->r[3] == 0 && p->r[4] == 1 && p->r[5] == 0 && p->r[6] == 0 && p->r[7] == 0 && p->r[8] == 1 &&
      \abs((real)p->p[0]-x*q) <= 3e-16*\abs(q)+1e-323 &&
      \abs((real)p->p[1]-y*q) <= 3e-16*\abs(q)+1e-323 &&
      \abs((real)p->p[2]-z*q) <= 3e-16*\abs(q)+1e-323) ||
      (kind == NC_REVOLUTE && p->p[0] == 0 && p->p[1] == 0 && p->p[2] == 0 &&
        (\exists real sw,cw; motion_trig_certificate(q,sw,cw) &&
        \abs((real)p->r[0]-(cw+x*x*(1-cw))) <= 8e-15 &&
        \abs((real)p->r[1]-(x*y*(1-cw)-z*sw)) <= 8e-15 &&
        \abs((real)p->r[2]-(x*z*(1-cw)+y*sw)) <= 8e-15 &&
        \abs((real)p->r[3]-(y*x*(1-cw)+z*sw)) <= 8e-15 &&
        \abs((real)p->r[4]-(cw+y*y*(1-cw))) <= 8e-15 &&
        \abs((real)p->r[5]-(y*z*(1-cw)-x*sw)) <= 8e-15 &&
        \abs((real)p->r[6]-(z*x*(1-cw)-y*sw)) <= 8e-15 &&
        \abs((real)p->r[7]-(z*y*(1-cw)+x*sw)) <= 8e-15 &&
        \abs((real)p->r[8]-(cw+z*z*(1-cw))) <= 8e-15))) ==> fk_trace_motion(kind,x,y,z,q,*p);
*/
/*@ check lemma trace_revolute_projection{L}: \forall real x,y,z,q,sw,cw,nc_pose *p;
      ( p->p[0] == 0 && p->p[1] == 0 && p->p[2] == 0 &&
        (motion_trig_certificate(q,sw,cw) &&
        \abs((real)p->r[0]-(cw+x*x*(1-cw))) <= 8e-15 &&
        \abs((real)p->r[1]-(x*y*(1-cw)-z*sw)) <= 8e-15 &&
        \abs((real)p->r[2]-(x*z*(1-cw)+y*sw)) <= 8e-15 &&
        \abs((real)p->r[3]-(y*x*(1-cw)+z*sw)) <= 8e-15 &&
        \abs((real)p->r[4]-(cw+y*y*(1-cw))) <= 8e-15 &&
        \abs((real)p->r[5]-(y*z*(1-cw)-x*sw)) <= 8e-15 &&
        \abs((real)p->r[6]-(z*x*(1-cw)-y*sw)) <= 8e-15 &&
        \abs((real)p->r[7]-(z*y*(1-cw)+x*sw)) <= 8e-15 &&
        \abs((real)p->r[8]-(cw+z*z*(1-cw))) <= 8e-15)) ==> fk_trace_motion(NC_REVOLUTE,x,y,z,q,*p);
*/

/*@ requires kind == NC_REVOLUTE || kind == NC_PRISMATIC;
    requires \valid_read(axis+(0..2)) && \initialized(axis+(0..2));
    requires \valid(t) && \separated(axis+(0..2),t);
    requires \separated(axis+(..), t, &__fc_errno);
    requires \is_finite(axis[0]) && -1.01 <= axis[0] <= 1.01 && \is_finite(axis[1]) && -1.01 <= axis[1] <= 1.01 && \is_finite(axis[2]) && -1.01 <= axis[2] <= 1.01;
    requires \is_finite(q) && -1e6 <= q <= 1e6;
    terminates \true; exits \false;
    assigns *t;
    ensures motion_frame_initialization: pose_initialization_frame{Pre,Post}(t);
    ensures motion_frame_numeric: pose_numeric_frame{Pre,Post}(t);
    ensures motion_rotation_summary: rotation_bounded(t,3.1);
    ensures motion_translation_summary: translation_bounded(t,1.1e6);
    ensures aggregate_initialized: \initialized(t);
    ensures \initialized(t->r+(0..8)) && \initialized(t->p+(0..2));
    ensures trace_motion_value: fk_trace_motion(kind,\old((real)axis[0]),\old((real)axis[1]),\old((real)axis[2]),(real)q,*t);
    behavior prismatic:
      assumes kind == NC_PRISMATIC;
      ensures rotation_bounded(t,3.1);
      ensures \forall integer k; 0 <= k < 3 ==> \is_finite(t->p[k]) && -1.1e6 <= t->p[k] <= 1.1e6;
      ensures (\forall integer k; 0 <= k < 9 ==> t->r[k] == (k % 4 == 0 ? 1.0 : 0.0));
      ensures \abs((real)t->p[0]-\at((real)axis[0]*q,Pre)) <= 3e-16*\abs((real)q)+1e-323;
      ensures \abs((real)t->p[1]-\at((real)axis[1]*q,Pre)) <= 3e-16*\abs((real)q)+1e-323;
      ensures \abs((real)t->p[2]-\at((real)axis[2]*q,Pre)) <= 3e-16*\abs((real)q)+1e-323;
    behavior revolute:
      assumes kind == NC_REVOLUTE;
      ensures rotation_bounded(t,3.1);
      ensures revolute_certificate: \exists real sw,cw;
        motion_trig_certificate((real)q,sw,cw) &&
        \abs((real)t->r[0]-\at(cw+((real)axis[0])*((real)axis[0])*(1-cw),Pre)) <= 8e-15 &&
        \abs((real)t->r[1]-\at(((real)axis[0])*((real)axis[1])*(1-cw)-((real)axis[2])*sw,Pre)) <= 8e-15 &&
        \abs((real)t->r[2]-\at(((real)axis[0])*((real)axis[2])*(1-cw)+((real)axis[1])*sw,Pre)) <= 8e-15 &&
        \abs((real)t->r[3]-\at(((real)axis[1])*((real)axis[0])*(1-cw)+((real)axis[2])*sw,Pre)) <= 8e-15 &&
        \abs((real)t->r[4]-\at(cw+((real)axis[1])*((real)axis[1])*(1-cw),Pre)) <= 8e-15 &&
        \abs((real)t->r[5]-\at(((real)axis[1])*((real)axis[2])*(1-cw)-((real)axis[0])*sw,Pre)) <= 8e-15 &&
        \abs((real)t->r[6]-\at(((real)axis[2])*((real)axis[0])*(1-cw)-((real)axis[1])*sw,Pre)) <= 8e-15 &&
        \abs((real)t->r[7]-\at(((real)axis[2])*((real)axis[1])*(1-cw)+((real)axis[0])*sw,Pre)) <= 8e-15 &&
        \abs((real)t->r[8]-\at(cw+((real)axis[2])*((real)axis[2])*(1-cw),Pre)) <= 8e-15;
      ensures \is_finite(t->p[0]) && t->p[0] == 0.0;
      ensures \is_finite(t->p[1]) && t->p[1] == 0.0;
      ensures \is_finite(t->p[2]) && t->p[2] == 0.0;
    complete behaviors;
    disjoint behaviors;
*/
static void motion(nc_joint_kind kind, const double axis[3], double q, nc_pose *t) {
    const double x = axis[0], y = axis[1], z = axis[2];
    /*@ assert \is_finite(x) && -1.01 <= x <= 1.01; */
    /*@ assert \is_finite(y) && -1.01 <= y <= 1.01; */
    /*@ assert \is_finite(z) && -1.01 <= z <= 1.01; */
    if (kind == NC_PRISMATIC) {
        nc_pose_identity(t);
        t->p[0] = x * q;
        t->p[1] = y * q;
        t->p[2] = z * q;
    } else {
        double c = 0.0, s = 0.0;
        bounded_sincos(q, &s, &c);
        /*@ assert motion_trig_values: motion_trig_certificate((real)q,(real)s,(real)c); */
        nc_rodrigues(axis, c, s, t);
    }
    /*@ assert trace_motion_scalar: (kind == NC_PRISMATIC && t->r[0] == 1 && t->r[1] == 0 && t->r[2] == 0 && t->r[3] == 0 && t->r[4] == 1 && t->r[5] == 0 && t->r[6] == 0 && t->r[7] == 0 && t->r[8] == 1 &&
      \abs((real)t->p[0]-(\at((real)axis[0],Pre))*((real)q)) <= 3e-16*\abs(((real)q))+1e-323 &&
      \abs((real)t->p[1]-(\at((real)axis[1],Pre))*((real)q)) <= 3e-16*\abs(((real)q))+1e-323 &&
      \abs((real)t->p[2]-(\at((real)axis[2],Pre))*((real)q)) <= 3e-16*\abs(((real)q))+1e-323) ||
      (kind == NC_REVOLUTE && t->p[0] == 0 && t->p[1] == 0 && t->p[2] == 0 &&
        (\exists real sw,cw; motion_trig_certificate(((real)q),sw,cw) &&
        \abs((real)t->r[0]-(cw+(\at((real)axis[0],Pre))*(\at((real)axis[0],Pre))*(1-cw))) <= 8e-15 &&
        \abs((real)t->r[1]-((\at((real)axis[0],Pre))*(\at((real)axis[1],Pre))*(1-cw)-(\at((real)axis[2],Pre))*sw)) <= 8e-15 &&
        \abs((real)t->r[2]-((\at((real)axis[0],Pre))*(\at((real)axis[2],Pre))*(1-cw)+(\at((real)axis[1],Pre))*sw)) <= 8e-15 &&
        \abs((real)t->r[3]-((\at((real)axis[1],Pre))*(\at((real)axis[0],Pre))*(1-cw)+(\at((real)axis[2],Pre))*sw)) <= 8e-15 &&
        \abs((real)t->r[4]-(cw+(\at((real)axis[1],Pre))*(\at((real)axis[1],Pre))*(1-cw))) <= 8e-15 &&
        \abs((real)t->r[5]-((\at((real)axis[1],Pre))*(\at((real)axis[2],Pre))*(1-cw)-(\at((real)axis[0],Pre))*sw)) <= 8e-15 &&
        \abs((real)t->r[6]-((\at((real)axis[2],Pre))*(\at((real)axis[0],Pre))*(1-cw)-(\at((real)axis[1],Pre))*sw)) <= 8e-15 &&
        \abs((real)t->r[7]-((\at((real)axis[2],Pre))*(\at((real)axis[1],Pre))*(1-cw)+(\at((real)axis[0],Pre))*sw)) <= 8e-15 &&
        \abs((real)t->r[8]-(cw+(\at((real)axis[2],Pre))*(\at((real)axis[2],Pre))*(1-cw))) <= 8e-15)); */
}

/* Copy the already computed pose into one link cache entry. */
/*@ requires \valid(out) && \valid_read(source) && \separated(out,source);
    requires \initialized(source);
    requires rotation_bounded(source,1e30);
    requires translation_bounded(source,1e30);
    terminates \true; exits \false;
    assigns *out;
    ensures fk_frame_initialization: pose_initialization_frame{Pre,Post}(out);
    ensures fk_frame_numeric: pose_numeric_frame{Pre,Post}(out);
    ensures aggregate_initialized: \initialized(out);
    ensures link_rotation_bounded: rotation_bounded(out,1e30);
    ensures link_translation_bounded: translation_bounded(out,1e30);
    ensures \forall integer k; 0 <= k < 9 ==>
      \is_finite(out->r[k]) && -1e30 <= out->r[k] <= 1e30 &&
      (real)out->r[k] == \at((real)source->r[k],Pre);
    ensures \forall integer k; 0 <= k < 3 ==>
      \is_finite(out->p[k]) && -1e30 <= out->p[k] <= 1e30 &&
      (real)out->p[k] == \at((real)source->p[k],Pre);
    ensures trace_link_copy_value: fk_trace_equal(*out,\old(*source));
*/
static inline void fk_store_link(nc_pose *out, const nc_pose *source) {
    const double r0 = source->r[0];
    const double r1 = source->r[1];
    const double r2 = source->r[2];
    const double r3 = source->r[3];
    const double r4 = source->r[4];
    const double r5 = source->r[5];
    const double r6 = source->r[6];
    const double r7 = source->r[7];
    const double r8 = source->r[8];
    const double p0 = source->p[0];
    const double p1 = source->p[1];
    const double p2 = source->p[2];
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

/* The two compositions in a joint step retain their actual rounded values.
 * These are witnesses of the C execution, not assumed exact rigid transforms. */
/*@ predicate fk_trace_witness(nc_pose before, nc_pose origin, nc_pose middle,
      nc_pose delta,nc_pose after,nc_joint_kind kind,
      real a,real b,real c,real q,real x,real y,real z) =
      fk_trace_axis(a,b,c,x,y,z) && fk_trace_motion(kind,x,y,z,q,delta) &&
      fk_trace_compose(before,origin,middle) && fk_trace_compose(middle,delta,after);
*/
/*@ check lemma trace_step_congruence: \forall nc_pose before,origin,after,new_before,new_origin,new_after;
      \forall nc_joint_kind kind; \forall real a,b,c,q;
      fk_trace_step(before,origin,kind,a,b,c,q,after) &&
      fk_trace_equal(before,new_before) && fk_trace_equal(origin,new_origin) && fk_trace_equal(after,new_after) ==>
      fk_trace_step(new_before,new_origin,kind,a,b,c,q,new_after);
*/
/*@ check lemma trace_step_before_equal: \forall nc_pose before,origin,after,new_before;
      \forall nc_joint_kind kind; \forall real a,b,c,q;
      fk_trace_step(before,origin,kind,a,b,c,q,after) && fk_trace_equal(before,new_before) ==>
      fk_trace_step(new_before,origin,kind,a,b,c,q,after);
*/
/*@ ghost
/@ requires trace_join_inputs: fk_trace_witness(before,origin,middle,delta,after,kind,(real)a,(real)b,(real)c,(real)q,(real)x,(real)y,(real)z);
   terminates \true; exits \false;
   assigns \nothing;
   ensures trace_step_joined: fk_trace_step(before,origin,kind,(real)a,(real)b,(real)c,(real)q,after);
@/
static void fk_trace_join(nc_pose before,nc_pose origin,nc_pose middle,nc_pose delta,nc_pose after,
    nc_joint_kind kind,double a,double b,double c,double q,double x,double y,double z) {}
*/

/*@ check lemma trace_prefix_extend{L}: \forall nc_model *m,double *q,nc_ik_workspace *w,integer n;
      0 <= n < 16 && fk_trace_prefix(m,q,w,n) &&
      (n == 0 ? fk_trace_initial_step(m->joints[n].origin,m->joints[n].kind,
          (real)m->joints[n].axis[0],(real)m->joints[n].axis[1],(real)m->joints[n].axis[2],
          (real)q[n],w->links[n]) :
          fk_trace_step(w->links[n-1],m->joints[n].origin,m->joints[n].kind,
          (real)m->joints[n].axis[0],(real)m->joints[n].axis[1],(real)m->joints[n].axis[2],
          (real)q[n],w->links[n])) ==>
      fk_trace_prefix(m,q,w,n+1);
*/
/*@ check lemma trace_initial_congruence: \forall nc_pose origin,after,new_origin,new_after;
      \forall nc_joint_kind kind; \forall real a,b,c,q;
      fk_trace_initial_step(origin,kind,a,b,c,q,after) &&
      fk_trace_equal(origin,new_origin) && fk_trace_equal(after,new_after) ==>
      fk_trace_initial_step(new_origin,kind,a,b,c,q,new_after);
*/
/*@ check lemma trace_prefix_transport{A,B}: \forall nc_model *m,double *q,nc_ik_workspace *w,integer n,count;
      0 <= n <= count <= 16 && fk_trace_prefix{A}(m,q,w,n) &&
      fk_trace_model_equal{A,B}(m,q,count) && fk_trace_cache_equal{A,B}(w,n) ==>
      fk_trace_prefix{B}(m,q,w,n);
*/
/*@ check lemma trace_step_origin_equal: \forall nc_pose before,origin,after,new_origin;
      \forall nc_joint_kind kind; \forall real a,b,c,q;
      fk_trace_step(before,origin,kind,a,b,c,q,after) && fk_trace_equal(origin,new_origin) ==>
      fk_trace_step(before,new_origin,kind,a,b,c,q,after);
*/
/*@ predicate fk_trace_inputs_match{A,B}(nc_model *m, double *src, double *dst) =
      1 <= \at(m->count,A) <= 16 && \at(m->count,A) == \at(m->count,B) &&
      fk_trace_equal(\at(m->tip,A),\at(m->tip,B)) &&
      (\forall integer j; 0 <= j < \at(m->count,A) ==>
        fk_trace_equal(\at(m->joints[j].origin,A),\at(m->joints[j].origin,B)) &&
        \at((real)m->joints[j].axis[0],A) == \at((real)m->joints[j].axis[0],B) &&
        \at((real)m->joints[j].axis[1],A) == \at((real)m->joints[j].axis[1],B) &&
        \at((real)m->joints[j].axis[2],A) == \at((real)m->joints[j].axis[2],B) &&
        \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B) &&
        \at((real)src[j],A) == \at((real)dst[j],B));
*/
/* The inputs of both traces, kept: what a frame step shows from the solver's
 * frame lemmas and copied joint values. */
/*@ predicate solve_trace_inputs{A,B}(nc_model *m, double *src, double *dst) =
      fk_trace_inputs_match{A,B}(m,src,dst) && budget_trace_inputs_match{A,B}(m,src,dst) &&
      fk_pose_numeric_equal{A,B}(\at(&m->tip,A));
*/
/* A pose's entries kept as reals: all the FK trace reads of it. */
/*@ predicate pose_real_equal{A,B}(nc_pose *p) =
      (\forall integer k; 0 <= k < 9 ==> \at((real)p->r[k],A) == \at((real)p->r[k],B)) &&
      (\forall integer k; 0 <= k < 3 ==> \at((real)p->p[k],A) == \at((real)p->p[k],B));
*/
/*@ check lemma pose_real_value{A,B}: \forall nc_pose *p;
      pose_real_equal{A,B}(p) ==> fk_trace_equal(\at(*p,A),\at(*p,B));
*/
/*@ check lemma solve_pose_value{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) ==> fk_trace_equal(\at(*p,A),\at(*p,B));
*/
/*@ check lemma fk_trace_inputs_parts{A,B}: \forall nc_model *m,double *src,*dst;
      fk_trace_inputs_match{A,B}(m,src,dst) ==>
      1 <= \at(m->count,A) <= 16 && \at(m->count,A) == \at(m->count,B) &&
      fk_trace_equal(\at(m->tip,A),\at(m->tip,B));
*/
/*@ check lemma fk_links_prefix_retarget{A,B}: \forall nc_model *m,double *src,*dst,
        nc_ik_workspace l,integer n;
      0 <= n <= \at(m->count,A) && fk_trace_inputs_match{A,B}(m,src,dst) &&
      fk_links_prefix{A}(m,src,l,n) ==> fk_links_prefix{B}(m,dst,l,n);
*/
/*@ check lemma fk_links_full_retarget{A,B}: \forall nc_model *m,double *src,*dst,
        nc_ik_workspace l;
      fk_trace_inputs_match{A,B}(m,src,dst) &&
      fk_links_prefix{A}(m,src,l,\at(m->count,A)) ==> fk_links_prefix{B}(m,dst,l,\at(m->count,B));
*/
/*@ check lemma fk_endpoint_trace_retarget{A,B}: \forall nc_model *m,double *src,*dst,nc_pose *e;
      fk_trace_inputs_match{A,B}(m,src,dst) && fk_trace_equal(\at(*e,A),\at(*e,B)) &&
      fk_endpoint_trace{A}(m,src,e) ==> fk_endpoint_trace{B}(m,dst,e);
*/
/*@ check lemma solve_converged_trace_retarget{A,B}: \forall nc_model *m,double *src,*dst,
        nc_pose *t,real position,angle;
      solve_trace_inputs{A,B}(m,src,dst) &&
      fk_pose_numeric_equal{A,B}(t) && fk_pose_numeric_equal{B,A}(t) &&
      solve_converged_trace{A}(m,src,t,position,angle) ==>
      solve_converged_trace{B}(m,dst,t,position,angle);
*/
/*@ predicate solve_pose_frame{A,B}(nc_pose *t) =
      \forall double *p; !\separated(p,t) ==>
        (\at(\is_finite(*p),B) <==> \at(\is_finite(*p),A)) &&
        \at((real)*p,B) == \at((real)*p,A);
    predicate solve_options_frame{A,B}(nc_ik_options *o) =
      \forall double *p; !\separated(p,o) ==>
        (\at(\is_finite(*p),B) <==> \at(\is_finite(*p),A)) &&
        \at((real)*p,B) == \at((real)*p,A);
    predicate solve_model_init_frame{A,B}(nc_model *m) =
      \forall char *p; !\separated(p,m) ==> (\initialized{A}(p) ==> \initialized{B}(p));
    predicate solve_pose_init_frame{A,B}(nc_pose *t) =
      \forall char *p; !\separated(p,t) ==> (\initialized{A}(p) ==> \initialized{B}(p));
    predicate solve_options_init_frame{A,B}(nc_ik_options *o) =
      \forall char *p; !\separated(p,o) ==> (\initialized{A}(p) ==> \initialized{B}(p));
    predicate solve_int_frame{A,B}(nc_model *m, nc_ik_options *o) =
      \at(m->count,A) == \at(m->count,B) &&
      (\forall integer j; 0 <= j < 16 ==> \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B)) &&
      \at(o->max_iterations,A) == \at(o->max_iterations,B) &&
      \at(o->position_only,A) == \at(o->position_only,B);
    predicate solve_kept{A,B}(nc_model *m, nc_pose *target, nc_ik_options *o) =
      solve_model_frame{A,B}(m) && solve_pose_frame{A,B}(target) &&
      solve_options_frame{A,B}(o) && solve_model_init_frame{A,B}(m) &&
      solve_pose_init_frame{A,B}(target) && solve_options_init_frame{A,B}(o) &&
      solve_int_frame{A,B}(m,o);
*/
/*@ check lemma solve_limits_domain{L}: \forall nc_model *m, double *q;
      model_quality(m) && control_q_limits(m,q,m->count) ==> control_q_domain(q,m->count);
*/
/*@ check lemma solve_kept_limits{A,B}: \forall nc_model *m, nc_pose *t, nc_ik_options *o, double *q;
      \at(m->count,A) <= 16 && solve_kept{A,B}(m,t,o) &&
      control_q_limits{B}(m,q,\at(m->count,B)) ==>
      \forall integer j; 0 <= j < \at(m->count,A) ==> \at(\is_finite(q[j]),B) &&
        \at(m->joints[j].lower,A) <= \at(q[j],B) <= \at(m->joints[j].upper,A);
*/
/*@ check lemma solve_kept_trans{A,B,C}: \forall nc_model *m, nc_pose *t, nc_ik_options *o;
      solve_kept{A,B}(m,t,o) && solve_kept{B,C}(m,t,o) ==> solve_kept{A,C}(m,t,o);
*/
/*@ check lemma solve_frame_pose_equal{A,B}: \forall nc_pose *t;
      solve_pose_frame{A,B}(t) ==> fk_pose_numeric_equal{A,B}(t);
*/
/*@ check lemma solve_frame_tip_equal{A,B}: \forall nc_model *m;
      solve_model_frame{A,B}(m) ==> fk_pose_numeric_equal{A,B}(\at(&m->tip,A));
*/
/*@ check lemma solve_frame_pose_quality{A,B}: \forall nc_pose *t;
      solve_pose_frame{A,B}(t) && pose_quality{A}(t) ==> pose_quality{B}(t);
*/
/*@ check lemma solve_frame_tip_quality{A,B}: \forall nc_model *m;
      solve_model_frame{A,B}(m) && pose_quality{A}(\at(&m->tip,A)) ==>
      pose_quality{B}(\at(&m->tip,A));
*/
/*@ check lemma solve_frame_origin_equal{A,B}: \forall nc_model *m, integer j;
      0 <= j < 16 && solve_model_frame{A,B}(m) ==>
      fk_pose_numeric_equal{A,B}(\at(&m->joints[j].origin,A));
*/
/*@ check lemma solve_frame_origin_quality{A,B}: \forall nc_model *m, integer j;
      0 <= j < 16 && solve_model_frame{A,B}(m) &&
      pose_quality{A}(\at(&m->joints[j].origin,A)) ==>
      pose_quality{B}(\at(&m->joints[j].origin,A));
*/
/*@ check lemma solve_frame_joint_fields_equal{A,B}: \forall nc_model *m, integer j;
      0 <= j < 16 && solve_model_frame{A,B}(m) ==>
      (\forall integer k; 0 <= k < 3 ==>
        (\at(\is_finite(m->joints[j].axis[k]),A) <==> \at(\is_finite(m->joints[j].axis[k]),B)) &&
        \at((real)m->joints[j].axis[k],A) == \at((real)m->joints[j].axis[k],B)) &&
      (\at(\is_finite(m->joints[j].lower),A) <==> \at(\is_finite(m->joints[j].lower),B)) &&
      (\at(\is_finite(m->joints[j].upper),A) <==> \at(\is_finite(m->joints[j].upper),B)) &&
      \at((real)m->joints[j].lower,A) == \at((real)m->joints[j].lower,B) &&
      \at((real)m->joints[j].upper,A) == \at((real)m->joints[j].upper,B);
*/
/*@ check lemma solve_frame_joint_quality{A,B}: \forall nc_model *m, integer j;
      0 <= j < 16 && solve_model_frame{A,B}(m) &&
      \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B) &&
      joint_quality{A}(\at(&m->joints[j],A)) ==> joint_quality{B}(\at(&m->joints[j],A));
*/
/*@ check lemma solve_frame_model_quality{A,B}: \forall nc_model *m, nc_ik_options *o;
      solve_model_frame{A,B}(m) && solve_int_frame{A,B}(m,o) && model_quality{A}(m) ==>
      model_quality{B}(m);
*/
/*@ check lemma solve_frame_count_init{A,B}: \forall nc_model *m;
      solve_model_init_frame{A,B}(m) && \initialized{A}(\at(&m->count,A)) ==>
      \initialized{B}(\at(&m->count,A));
*/
/*@ check lemma solve_frame_tip_init{A,B}: \forall nc_model *m;
      solve_model_init_frame{A,B}(m) && \initialized{A}(\at(&m->tip,A)) ==>
      \initialized{B}(\at(&m->tip,A));
*/
/*@ check lemma solve_frame_joint_init{A,B}: \forall nc_model *m, integer j;
      0 <= j < 16 && solve_model_init_frame{A,B}(m) &&
      \initialized{A}(\at(&m->joints[j],A)) ==> \initialized{B}(\at(&m->joints[j],A));
*/
/*@ check lemma solve_frame_axis_init{A,B}: \forall nc_model *m, integer j;
      0 <= j < 16 && solve_model_init_frame{A,B}(m) &&
      \initialized{A}(\at(&m->joints[j].axis[0],A)+(0..2)) ==>
      \initialized{B}(\at(&m->joints[j].axis[0],A)+(0..2));
*/
/*@ check lemma solve_frame_model_init{A,B}: \forall nc_model *m, nc_ik_options *o;
      solve_model_init_frame{A,B}(m) && solve_int_frame{A,B}(m,o) &&
      control_model_init{A}(m) ==> control_model_init{B}(m);
*/
/*@ check lemma solve_frame_pose_init{A,B}: \forall nc_pose *t;
      solve_pose_init_frame{A,B}(t) && \initialized{A}(t) ==> \initialized{B}(t);
*/
/*@ check lemma solve_frame_option_fields_init{A,B}: \forall nc_ik_options *o;
      solve_options_init_frame{A,B}(o) &&
      \initialized{A}(\at(&o->max_iterations,A)) &&
      \initialized{A}(\at(&o->position_tolerance,A)) &&
      \initialized{A}(\at(&o->angle_tolerance,A)) &&
      \initialized{A}(\at(&o->orientation_scale,A)) &&
      \initialized{A}(\at(&o->damping,A)) && \initialized{A}(\at(&o->position_only,A)) ==>
      \initialized{B}(\at(&o->max_iterations,A)) &&
      \initialized{B}(\at(&o->position_tolerance,A)) &&
      \initialized{B}(\at(&o->angle_tolerance,A)) &&
      \initialized{B}(\at(&o->orientation_scale,A)) &&
      \initialized{B}(\at(&o->damping,A)) && \initialized{B}(\at(&o->position_only,A));
*/
/*@ check lemma solve_frame_step_init{A,B}: \forall nc_ik_options *o, integer j;
      0 <= j < 16 && solve_options_init_frame{A,B}(o) &&
      \initialized{A}(\at(&o->max_step[j],A)) ==> \initialized{B}(\at(&o->max_step[j],A));
*/
/*@ check lemma solve_frame_options_init{A,B}: \forall nc_ik_options *o, integer n;
      n <= 16 && solve_options_init_frame{A,B}(o) && control_options_init{A}(o,n) ==>
      control_options_init{B}(o,n);
*/
/*@ check lemma solve_frame_option_fields_equal{A,B}: \forall nc_ik_options *o;
      solve_options_frame{A,B}(o) ==>
      (\at(\is_finite(o->position_tolerance),A) <==> \at(\is_finite(o->position_tolerance),B)) &&
      \at((real)o->position_tolerance,A) == \at((real)o->position_tolerance,B) &&
      (\at(\is_finite(o->angle_tolerance),A) <==> \at(\is_finite(o->angle_tolerance),B)) &&
      \at((real)o->angle_tolerance,A) == \at((real)o->angle_tolerance,B) &&
      (\at(\is_finite(o->orientation_scale),A) <==> \at(\is_finite(o->orientation_scale),B)) &&
      \at((real)o->orientation_scale,A) == \at((real)o->orientation_scale,B) &&
      (\at(\is_finite(o->damping),A) <==> \at(\is_finite(o->damping),B)) &&
      \at((real)o->damping,A) == \at((real)o->damping,B);
*/
/*@ check lemma solve_frame_step_equal{A,B}: \forall nc_ik_options *o, integer j;
      0 <= j < 16 && solve_options_frame{A,B}(o) ==>
      (\at(\is_finite(o->max_step[j]),A) <==> \at(\is_finite(o->max_step[j]),B)) &&
      \at((real)o->max_step[j],A) == \at((real)o->max_step[j],B);
*/
/*@ check lemma solve_frame_options_quality{A,B}:
      \forall nc_model *m, nc_ik_options *o, integer n;
      n <= 16 && solve_options_frame{A,B}(o) && solve_int_frame{A,B}(m,o) &&
      control_options_quality{A}(o,n) ==> control_options_quality{B}(o,n);
*/
/*@ check lemma solve_frame_inputs{A,B}:
      \forall nc_model *m, nc_pose *target, nc_ik_options *o;
      solve_kept{A,B}(m,target,o) &&
      control_model_init{A}(m) && model_quality{A}(m) && \initialized{A}(target) &&
      pose_quality{A}(target) && control_options_init{A}(o,\at(m->count,A)) &&
      control_options_quality{A}(o,\at(m->count,A)) ==>
      control_model_init{B}(m) && model_quality{B}(m) && \initialized{B}(target) &&
      pose_quality{B}(target) && control_options_init{B}(o,\at(m->count,B)) &&
      control_options_quality{B}(o,\at(m->count,B));
*/
/*@ check lemma solve_frame_origin_value{A,B}: \forall nc_model *m, integer j;
      0 <= j < 16 && solve_model_frame{A,B}(m) ==>
      fk_trace_equal(\at(m->joints[j].origin,A),\at(m->joints[j].origin,B));
*/
/*@ check lemma solve_frame_tip_value{A,B}: \forall nc_model *m;
      solve_model_frame{A,B}(m) ==> fk_trace_equal(\at(m->tip,A),\at(m->tip,B));
*/
/*@ check lemma solve_frame_origin_budget{A,B}: \forall nc_model *m, integer j,
        pose_budget before,after;
      0 <= j < 16 && solve_model_frame{A,B}(m) &&
      budget_trace_origin{A}(\at(&m->joints[j].origin,A),before,after) ==>
      budget_trace_origin{B}(\at(&m->joints[j].origin,B),before,after);
*/
/* Stated over the model frame and the integer fields only, so that a
 * strategy can name every operand: the whole solve_kept has too many. */
/*@ check lemma solve_model_trace_inputs{A,B}: \forall nc_model *m, double *src, double *dst;
      1 <= \at(m->count,A) <= 16 && solve_model_frame{A,B}(m) &&
      \at(m->count,A) == \at(m->count,B) &&
      (\forall integer j; 0 <= j < 16 ==> \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B)) &&
      (\forall integer j; 0 <= j < \at(m->count,A) ==>
        \at((real)src[j],A) == \at((real)dst[j],B)) ==>
      solve_trace_inputs{A,B}(m,src,dst);
*/

/* A result held by value: the trace's model inputs kept across labels, and
 * the chain read from the result's own joints. */
/*@ predicate budget_result_kept{A,B}(nc_model *model, nc_ik_result r, integer n) =
      \forall pose_budget last;
        budget_result_chain{A}(model,r,n,last) ==> budget_result_chain{B}(model,r,n,last);
    predicate budget_result_bridged{L}(nc_model *model, double *q, nc_ik_result r, integer n) =
      \forall pose_budget last;
        budget_trace_chain(model,q,n,last) ==> budget_result_chain(model,r,n,last);
*/
/*@ check lemma solve_model_frame_reverse{A,B}: \forall nc_model *m;
      solve_model_frame{A,B}(m) ==> solve_model_frame{B,A}(m);
*/
/*@ check lemma solve_frame_model_inputs{A,B}: \forall nc_model *m;
      1 <= \at(m->count,A) <= 16 && solve_model_frame{A,B}(m) &&
      \at(m->count,A) == \at(m->count,B) &&
      (\forall integer j; 0 <= j < 16 ==> \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B)) ==>
      solve_model_inputs{A,B}(m);
*/
/*@ check lemma budget_result_bridge{L}: \forall nc_model *model, double *q, nc_ik_result r,
        integer n;
      0 <= n <= 16 && (\forall integer j; 0 <= j < 16 ==> (real)q[j] == (real)r.q[j]) ==>
      budget_result_bridged(model,q,r,n);
*/
/*@ check lemma budget_result_complete_bridge{L}:
      \forall nc_model *model, double *q, nc_ik_result r, integer n, nc_pose *local,
        real rotation,position;
        0 <= n <= 16 && (\forall integer j; 0 <= j < 16 ==> (real)q[j] == (real)r.q[j]) &&
        budget_trace_complete(model,q,n,local,rotation,position) ==>
        budget_result_complete(model,r,n,local,rotation,position);
*/
/*@ check lemma budget_result_retarget{A,B}: \forall nc_model *model, nc_ik_result r, integer n;
      0 <= n <= 16 && budget_model_match{A,B}(model) ==> budget_result_kept{A,B}(model,r,n);
*/
/*@ check lemma budget_result_complete_retarget{A,B}:
      \forall nc_model *model, nc_ik_result r, integer n, nc_pose *local, real rotation,position;
        0 <= n <= 16 && budget_model_match{A,B}(model) &&
        fk_pose_numeric_equal{A,B}(local) &&
        budget_result_complete{A}(model,r,n,local,rotation,position) ==>
        budget_result_complete{B}(model,r,n,local,rotation,position);
*/
/*@ check lemma fk_links_result_retarget{A,B}: \forall nc_model *m, nc_ik_result r,
        nc_ik_workspace l;
      fk_model_match{A,B}(m) && fk_links_result{A}(m,r,l,\at(m->count,A)) ==>
      fk_links_result{B}(m,r,l,\at(m->count,B));
*/
/*@ check lemma solve_converged_held_retarget{A,B}: \forall nc_model *m, nc_ik_result r,
        nc_pose *t;
      solve_model_inputs{A,B}(m) &&
      fk_pose_numeric_equal{A,B}(t) && fk_pose_numeric_equal{B,A}(t) &&
      solve_converged_held{A}(m,r,t) ==> solve_converged_held{B}(m,r,t);
*/
/*@ check lemma solve_converged_held_bridge{L}: \forall nc_model *m, nc_ik_result *r,
        nc_pose *t;
      1 <= m->count <= 16 &&
      solve_converged_trace(m,&r->q[0],t,r->position_error,r->angle_error) ==>
      solve_converged_held(m,*r,t);
*/
/* A result's fact depends on its fields only: two results with the same
 * status and the same finite values carry the same fact. nc_clear.c keeps
 * its results fieldwise. */
/*@ predicate budget_result_moved{L}(nc_model *model, nc_ik_result r1, nc_ik_result r2,
        integer n) =
      \forall pose_budget last;
        budget_result_chain(model,r1,n,last) ==> budget_result_chain(model,r2,n,last);
*/
/*@ check lemma budget_result_same{L}: \forall nc_model *model, nc_ik_result r1, r2, integer n;
      0 <= n <= 16 && (\forall integer j; 0 <= j < 16 ==> (real)r1.q[j] == (real)r2.q[j]) ==>
      budget_result_moved(model,r1,r2,n);
*/
/*@ check lemma budget_result_complete_same{L}:
      \forall nc_model *model, nc_ik_result r1, r2, integer n, nc_pose *local,
        real rotation,position;
        0 <= n <= 16 && (\forall integer j; 0 <= j < 16 ==> (real)r1.q[j] == (real)r2.q[j]) &&
        budget_result_complete(model,r1,n,local,rotation,position) ==>
        budget_result_complete(model,r2,n,local,rotation,position);
*/
/*@ check lemma fk_links_result_same{L}: \forall nc_model *m, nc_ik_result r1, r2,
        nc_ik_workspace l, integer n;
      n <= 16 && (\forall integer j; 0 <= j < 16 ==> (real)r1.q[j] == (real)r2.q[j]) &&
      fk_links_result(m,r1,l,n) ==> fk_links_result(m,r2,l,n);
*/
/*@ check lemma solve_converged_held_same{L}: \forall nc_model *m, nc_ik_result r1, r2,
        nc_pose *t;
      1 <= m->count <= 16 &&
      (\forall integer j; 0 <= j < 16 ==> (real)r1.q[j] == (real)r2.q[j]) &&
      (real)r1.position_error == (real)r2.position_error &&
      (real)r1.angle_error == (real)r2.angle_error &&
      solve_converged_held(m,r1,t) ==> solve_converged_held(m,r2,t);
*/
/*@ check lemma solve_converged_result_same{L}: \forall nc_model *m, nc_pose *t,
        nc_ik_options *o, nc_ik_result r1, r2;
      1 <= m->count <= 16 && r1.status == r2.status &&
      (\forall integer j; 0 <= j < 16 ==> (\is_finite(r1.q[j]) <==> \is_finite(r2.q[j])) &&
        (real)r1.q[j] == (real)r2.q[j]) &&
      (\is_finite(r1.position_error) <==> \is_finite(r2.position_error)) &&
      (real)r1.position_error == (real)r2.position_error &&
      (\is_finite(r1.angle_error) <==> \is_finite(r2.angle_error)) &&
      (real)r1.angle_error == (real)r2.angle_error &&
      solve_converged_result(m,t,o,r1) ==> solve_converged_result(m,t,o,r2);
*/
/* A converged result across two states with the same model, target and
 * options, as callers that keep the result see it. */
/*@ check lemma solve_converged_result_moved{A,B}: \forall nc_model *m, nc_pose *t,
        nc_ik_options *o, nc_ik_result r;
      1 <= \at(m->count,A) <= 16 && solve_model_inputs{A,B}(m) &&
      (\forall integer j; 0 <= j < 16 ==>
        \at((real)m->joints[j].lower,A) == \at((real)m->joints[j].lower,B) &&
        \at((real)m->joints[j].upper,A) == \at((real)m->joints[j].upper,B)) &&
      fk_pose_numeric_equal{A,B}(t) && fk_pose_numeric_equal{B,A}(t) &&
      \at((real)o->position_tolerance,A) == \at((real)o->position_tolerance,B) &&
      \at((real)o->angle_tolerance,A) == \at((real)o->angle_tolerance,B) &&
      \at(o->position_only,A) == \at(o->position_only,B) &&
      solve_converged_result{A}(m,t,o,r) ==> solve_converged_result{B}(m,t,o,r);
*/
/* The same with the model kept as memory, the form a caller's frame gives. */
/*@ check lemma solve_converged_result_framed{A,B}: \forall nc_model *m, nc_pose *t,
        nc_ik_options *o, nc_ik_result r;
      1 <= \at(m->count,A) <= 16 && solve_model_frame{A,B}(m) &&
      \at(m->count,A) == \at(m->count,B) &&
      (\forall integer j; 0 <= j < 16 ==> \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B)) &&
      (\forall integer j; 0 <= j < 16 ==>
        \at((real)m->joints[j].lower,A) == \at((real)m->joints[j].lower,B) &&
        \at((real)m->joints[j].upper,A) == \at((real)m->joints[j].upper,B)) &&
      fk_pose_numeric_equal{A,B}(t) && fk_pose_numeric_equal{B,A}(t) &&
      \at((real)o->position_tolerance,A) == \at((real)o->position_tolerance,B) &&
      \at((real)o->angle_tolerance,A) == \at((real)o->angle_tolerance,B) &&
      \at(o->position_only,A) == \at(o->position_only,B) &&
      solve_converged_result{A}(m,t,o,r) ==> solve_converged_result{B}(m,t,o,r);
*/
/* The same back at an earlier state, for a callee's result held by value. */
/*@ check lemma solve_kept_result_back{A,B}: \forall nc_model *m, nc_pose *t,
        nc_ik_options *o, nc_ik_result r;
      1 <= \at(m->count,B) <= 16 && solve_kept{B,A}(m,t,o) &&
      solve_converged_result{A}(m,t,o,r) ==> solve_converged_result{B}(m,t,o,r);
*/
/* A model's initialization across a frame that keeps its count, without the
 * options solve_frame_model_init also asks for: the batch checks the model
 * before it knows the options are present. */
/*@ check lemma batch_model_init_kept{A,B}: \forall nc_model *m;
      \at(m->count,A) == \at(m->count,B) && solve_model_init_frame{A,B}(m) &&
      control_model_init{A}(m) ==> control_model_init{B}(m);
*/
/* The same forward to a later state, for a fact the caller held before a call. */
/*@ check lemma solve_kept_result_forward{A,B}: \forall nc_model *m, nc_pose *t,
        nc_ik_options *o, nc_ik_result r;
      1 <= \at(m->count,A) <= 16 && solve_kept{A,B}(m,t,o) &&
      solve_converged_result{A}(m,t,o,r) ==> solve_converged_result{B}(m,t,o,r);
*/
/* The same for options with equal tolerances, as the batch's reduced-budget copies. */
/*@ check lemma solve_converged_result_options{L}: \forall nc_model *m, nc_pose *t,
        nc_ik_options *a, nc_ik_options *b, nc_ik_result r;
      (real)a->position_tolerance == (real)b->position_tolerance &&
      (real)a->angle_tolerance == (real)b->angle_tolerance &&
      a->position_only == b->position_only &&
      solve_converged_result(m,t,a,r) ==> solve_converged_result(m,t,b,r);
*/
/*@ ghost
/@ requires fk_trace_identity(before);
   requires fk_trace_step(before,origin,kind,(real)a,(real)b,(real)c,(real)q,after);
   terminates \true; exits \false;
   assigns \nothing;
   ensures trace_initial_joined: fk_trace_initial_step(origin,kind,(real)a,(real)b,(real)c,(real)q,after);
@/
static void fk_trace_first(nc_pose before,nc_pose origin,nc_joint_kind kind,
    double a,double b,double c,double q,nc_pose after) {}
*/

/* Transfer the FK witness to the returned configuration after its value copy.
 * This ghost helper proves a predicate consequence; it does not compute FK. */
/*@ ghost
/@ requires 0 <= n <= 16;
   requires \valid_read(m) && \valid_read(w);
   requires \valid_read(source+(0..15)) && \valid_read(result+(0..15));
   requires \initialized(source+(0..n-1)) && \initialized(result+(0..n-1));
   requires \initialized(m->joints+(0..n-1)) && \initialized(w->links+(0..n-1));
   requires trace_retarget_values: \forall integer j; 0 <= j < n ==>
     (real)source[j] == (real)result[j];
   requires trace_retarget_input: fk_trace_prefix(m,source,w,n);
   terminates \true; exits \false; assigns \nothing;
   ensures trace_retarget_result: fk_trace_prefix(m,result,w,n);
@/
static void fk_trace_result_configuration(const nc_model *m,const double *source,
    const double *result,const nc_ik_workspace *w,uint32_t n) {}
*/

/* A proof-only finite envelope for at most 16 joint compositions.
 * Its factor covers validated origins and the conservative motion range. */
/*@ logic real fk_scale(integer n) =
      n == 0 ? 1 :
      n == 1 ? 29 :
      n == 2 ? 841 :
      n == 3 ? 24389 :
      n == 4 ? 707281 :
      n == 5 ? 20511149 :
      n == 6 ? 594823321 :
      n == 7 ? 17249876309 :
      n == 8 ? 500246412961 :
      n == 9 ? 14507145975869 :
      n == 10 ? 420707233300201 :
      n == 11 ? 12200509765705829 :
      n == 12 ? 353814783205469041 :
      n == 13 ? 10260628712958602189 :
      n == 14 ? 297558232675799463481 :
      n == 15 ? 8629188747598184440949 :
      250246473680347348787521;
*/
/*@ requires \valid_read(m) && \valid_read(q+(0..15)) && \valid(w);
    requires \initialized(&m->count) && 1 <= m->count <= 16;
    requires \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1));
    requires \forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2));
    requires \initialized(q+(0..m->count-1));
    requires model_quality(m);
    requires \forall integer j; 0 <= j < m->count ==> \is_finite(q[j]) && -1e6 <= q[j] <= 1e6;
    requires \separated(m,w) && \separated(m+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(q+(..),&__fc_errno);
    requires \separated(q+(0..15),w->links+(0..15));
    requires \separated(q+(0..15),&w->end);
    requires \separated(q+(0..15),w->axes[0..15]+(0..2));
    requires \separated(q+(0..15),w->origins[0..15]+(0..2));
    terminates \true; exits \false;
    assigns w->links[0..m->count-1],w->end,((double *)w->axes)[0..3*m->count-1],
        ((double *)w->origins)[0..3*m->count-1];
    ensures fk_model_quality_preserved: model_quality(m);
    ensures fk_model_init_preserved: fk_model_initialized(m,m->count);
    ensures fk_q_init_preserved: fk_configuration_initialized(q,m->count);
    ensures fk_q_domain_preserved: fk_vector_bounded(q,m->count,1e6);
    ensures \initialized(&w->end);
    ensures fk_cache_initialized(w,m->count);
    ensures fk_end_rotation_output: \forall integer k; 0 <= k < 9 ==> \is_finite(w->end.r[k]) && -1e30 <= w->end.r[k] <= 1e30;
    ensures fk_end_translation_output: \forall integer k; 0 <= k < 3 ==> \is_finite(w->end.p[k]) && -1e30 <= w->end.p[k] <= 1e30;
    ensures fk_cache_rotation_output: \forall integer j,k; 0 <= j < m->count && 0 <= k < 9 ==>
        \is_finite(w->links[j].r[k]) && -1e30 <= w->links[j].r[k] <= 1e30;
    ensures fk_cache_vectors_output: \forall integer j,k; 0 <= j < m->count && 0 <= k < 3 ==>
        \is_finite(w->links[j].p[k]) && -1e30 <= w->links[j].p[k] <= 1e30 &&
        \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30 &&
        \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30;
    ensures trace_links_output: fk_trace_prefix(m,q,w,m->count);
    ensures trace_tip_output: fk_trace_compose(w->links[m->count-1],m->tip,w->end);
*/
static void forward(const nc_model *m, const double *q, nc_ik_workspace *w) {
    nc_pose t, d;
    double axis[3];
    uint32_t i;
    /* Caller-owned valid buffers cannot overlap these live local objects. */
    /*@ assert fk_local_objects: \separated(&t,&d,axis+(0..2)); */
    /*@ assert fk_local_model: \separated(m,&t,&d,axis+(0..2)); */
    /*@ assert fk_local_q: \separated(q+(0..15),&t,&d,axis+(0..2)); */
    /*@ assert fk_q_local_separation: \separated(q+(0..m->count-1),&t,&d,axis+(0..2)); */
    /*@ assert fk_local_workspace: \separated(w,&t,&d,axis+(0..2)); */
    /*@ assert fk_model_init_before: fk_model_initialized(m,m->count); */
    /*@ assert fk_q_init_before: fk_configuration_initialized(q,m->count); */
    /*@ assert fk_q_bound_before: fk_vector_bounded(q,m->count,1e6); */
    /*@ assert fk_q_readable_before: \forall integer k; 0 <= k < m->count ==> \valid_read(q+k); */
    nc_pose_identity(&t);
    /*@ assert fk_model_identity: fk_model_initialized(m,m->count); */
    /*@ assert fk_quality_identity: model_quality(m); */
    /*@ assert fk_q_identity: fk_configuration_initialized(q,m->count); */
    /*@ assert fk_q_bound_identity: fk_vector_bounded(q,m->count,1e6); */
    /*@ assert fk_cache_identity: fk_cache_initialized(w,0); */
    /*@ assert fk_numeric_cache_identity: fk_cache_numeric(w,0); */
    /*@ loop invariant fk_index: 0 <= i <= m->count;
        loop invariant trace_links_prefix: fk_trace_prefix(m,q,w,i);
        loop invariant trace_identity_cursor: i == 0 ==> fk_trace_identity(t);
        loop invariant trace_link_cursor: i > 0 ==> fk_trace_equal(t,w->links[i-1]);
        loop invariant fk_valid: \valid_read(m) && \valid(w) && \valid_read(q+(0..15));
        loop invariant fk_model_init: fk_model_initialized(m,m->count);
        loop invariant fk_model_quality: model_quality(m);
        loop invariant fk_q_init: fk_configuration_initialized(q,m->count);
        loop invariant fk_q_vector_bound: fk_vector_bounded(q,m->count,1e6);
        loop invariant fk_q_readable: \forall integer k; 0 <= k < m->count ==> \valid_read(q+k);
        loop invariant fk_q_domain: \forall integer j; 0 <= j < m->count ==>
            \initialized(m->joints[j].axis+(0..2)) && \is_finite(q[j]) && -1e6 <= q[j] <= 1e6;
        loop invariant fk_pose_init: \initialized(&t);
        loop invariant fk_rotation_bound: rotation_bounded(&t,fk_scale(i));
        loop invariant fk_translation_bound: translation_bounded(&t,500000*fk_scale(i));
        loop invariant fk_cache_init: fk_cache_initialized(w,i);
        loop invariant fk_links_rotation: \forall integer j,k; 0 <= j < i && 0 <= k < 9 ==>
            \is_finite(w->links[j].r[k]) && -1e30 <= w->links[j].r[k] <= 1e30;
        loop invariant fk_cached_vectors: \forall integer j,k; 0 <= j < i && 0 <= k < 3 ==>
            \is_finite(w->links[j].p[k]) && -1e30 <= w->links[j].p[k] <= 1e30 &&
            \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30 &&
            \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30;
        loop assigns i,t,d,axis[0..2],w->links[0..m->count-1],w->axes[0..m->count-1][0..2],w->origins[0..m->count-1][0..2];
        loop variant m->count-i; */
    for (i = 0; i < m->count; i++) {
        /*@ ghost TraceBefore: ; */
        /*@ assert trace_axis_sep_origin: \separated(axis+(0..2),&t); */
        /*@ assert trace_axis_sep_rotate: \separated(axis+(0..2),w->axes[i]+(0..2)); */
        /*@ assert trace_axis_sep_origins: \separated(axis+(0..2),w->origins[i]+(0..2)); */
        /*@ assert trace_axis_sep_motion: \separated(axis+(0..2),&d); */
        /*@ assert trace_axis_sep_compose: \separated(axis+(0..2),&t); */
        /*@ assert trace_axis_sep_store: \separated(axis+(0..2),&w->links[i]); */
        /*@ assert trace_preserve_count_bound: 0 <= i <= 16; */
        /*@ assert trace_preserve_workspace_readable: \valid_read(w); */

        /*@ assert trace_preserve_model_sep_normalize: \separated(m,axis+(0..2)); */
        /*@ assert trace_preserve_q_sep_normalize: \separated(q+(0..15),axis+(0..2)); */
        /*@ assert trace_preserve_cache_sep_normalize: \separated(w->links+(0..i-1),axis+(0..2)); */
        /*@ assert trace_preserve_model_sep_origin: \separated(m,&t); */
        /*@ assert trace_preserve_q_sep_origin: \separated(q+(0..15),&t); */
        /*@ assert trace_preserve_cache_sep_origin: \separated(w->links+(0..i-1),&t); */
        /*@ assert trace_preserve_model_sep_rotate: \separated(m,w->axes[i]+(0..2)); */
        /*@ assert trace_preserve_q_sep_rotate: \separated(q+(0..15),w->axes[i]+(0..2)); */
        /*@ assert trace_preserve_cache_sep_rotate: \separated(w->links+(0..i-1),w->axes[i]+(0..2)); */
        /*@ assert trace_preserve_model_sep_origins: \separated(m,w->origins[i]+(0..2)); */
        /*@ assert trace_preserve_q_sep_origins: \separated(q+(0..15),w->origins[i]+(0..2)); */
        /*@ assert trace_preserve_cache_sep_origins: \separated(w->links+(0..i-1),w->origins[i]+(0..2)); */
        /*@ assert trace_preserve_model_sep_motion: \separated(m,&d); */
        /*@ assert trace_preserve_q_sep_motion: \separated(q+(0..15),&d); */
        /*@ assert trace_preserve_cache_sep_motion: \separated(w->links+(0..i-1),&d); */
        /*@ assert trace_preserve_model_sep_compose: \separated(m,&t); */
        /*@ assert trace_preserve_q_sep_compose: \separated(q+(0..15),&t); */
        /*@ assert trace_preserve_cache_sep_compose: \separated(w->links+(0..i-1),&t); */
        /*@ assert trace_preserve_model_sep_store: \separated(m,&w->links[i]); */
        /*@ assert trace_preserve_q_sep_store: \separated(q+(0..15),&w->links[i]); */
        /*@ assert trace_preserve_cache_sep_store: \separated(w->links+(0..i-1),&w->links[i]); */
        /*@ assert trace_store_delta_separated: \separated(&d,&w->links[i]); */
        /*@ assert fk_numeric_cache_begin: fk_cache_numeric(w,i); */
        /*@ assert fk_numeric_cache_readable: fk_cache_readable(w,i); */
        /*@ assert fk_numeric_current_readable: fk_cache_readable(w,i+1); */
        /*@ assert fk_numeric_axes_readable: \forall integer k; 0 <= k < 3 ==> \valid_read(&w->axes[i][k]); */
        /*@ assert fk_numeric_origins_readable: \forall integer k; 0 <= k < 3 ==> \valid_read(&w->origins[i][k]); */
        /*@ assert 1 <= fk_scale(i) <= 1e22; */
        /*@ assert fk_scale(i+1) == 29*fk_scale(i); */
        /*@ assert fk_origin_rotation_input: rotation_bounded(&m->joints[i].origin,1.01); */
        /*@ assert fk_origin_translation_input: translation_bounded(&m->joints[i].origin,1e6); */
        /*@ assert fk_axis_near_unit: 0.999998 <= (real)m->joints[i].axis[0]*m->joints[i].axis[0]+(real)m->joints[i].axis[1]*m->joints[i].axis[1]+(real)m->joints[i].axis[2]*m->joints[i].axis[2] <= 1.000002; */
        /*@ assert fk_model_axis_finite: \is_finite(m->joints[i].axis[0]) &&
            \is_finite(m->joints[i].axis[1]) && \is_finite(m->joints[i].axis[2]); */
        /*@ assert trace_normalized_readable: \valid_read(&t); */
        /*@ assert trace_normalized_separated: \separated(&t,axis+(0..2)); */
        nc_normalize_axis(m->joints[i].axis, axis);
        /*@ assert trace_axis_value_normalize: fk_trace_axis(
            \at((real)m->joints[i].axis[0],TraceBefore),\at((real)m->joints[i].axis[1],TraceBefore),\at((real)m->joints[i].axis[2],TraceBefore),
            (real)axis[0],(real)axis[1],(real)axis[2]); */
        /*@ assert trace_normalized_frame: vector3_numeric_frame{TraceBefore,Here}(&axis[0]); */
        /*@ assert trace_preserve_ints_normalize: fk_trace_model_ints{TraceBefore,Here}(m,m->count); */
        /*@ assert trace_preserve_model_normalize: fk_trace_model_equal{TraceBefore,Here}(m,q,m->count); */
        /*@ assert trace_joint_values_normalize:
            fk_trace_equal(\at(m->joints[i].origin,TraceBefore),m->joints[i].origin) &&
            \at((real)m->joints[i].axis[0],TraceBefore) == (real)m->joints[i].axis[0] &&
            \at((real)m->joints[i].axis[1],TraceBefore) == (real)m->joints[i].axis[1] &&
            \at((real)m->joints[i].axis[2],TraceBefore) == (real)m->joints[i].axis[2] &&
            \at(m->joints[i].kind,TraceBefore) == m->joints[i].kind &&
            \at((real)q[i],TraceBefore) == (real)q[i]; */
        /*@ assert trace_preserve_cache_normalize: fk_trace_cache_equal{TraceBefore,Here}(w,i); */

        /*@ assert trace_normalized_cursor: fk_trace_equal(\at(t,TraceBefore),t); */
        /*@ assert fk_model_normalize: fk_model_initialized(m,m->count); */
        /*@ assert fk_quality_normalize: model_quality(m); */
        /*@ assert fk_q_normalize: fk_configuration_initialized(q,m->count); */
        /*@ assert fk_q_bound_normalize: fk_vector_bounded(q,m->count,1e6); */
        /*@ assert fk_cache_normalize: fk_cache_initialized(w,i); */
        /*@ assert fk_numeric_cache_normalize: fk_cache_numeric(w,i); */
        /*@ assert fk_axis_domain_normalize: fk_vector_bounded((double*)axis,3,1.01); */
        /*@ assert fk_axis_initialized_normalize: fk_configuration_initialized((double*)axis,3); */
        /*@ assert fk_pose_normalize: \initialized(&t); */
        /*@ assert fk_rotation_normalize: rotation_bounded(&t,fk_scale(i)); */
        /*@ assert fk_translation_normalize: translation_bounded(&t,500000*fk_scale(i)); */
        /*@ assert fk_origin_rotation_normalized: rotation_bounded(&m->joints[i].origin,1.01); */
        /*@ assert fk_origin_translation_normalized: translation_bounded(&m->joints[i].origin,1e6); */
        /*@ assert fk_origin_init: \initialized(m->joints[i].origin.r+(0..8)) && \initialized(m->joints[i].origin.p+(0..2)); */
        /*@ assert fk_t_init_1: \initialized(t.r+(0..8)) && \initialized(t.p+(0..2)); */
        /*@ assert trace_normalized_reverse: fk_trace_equal(t,\at(t,TraceBefore)); */
        /*@ assert trace_origin_readable: \valid_read(&m->joints[i].origin); */
        /*@ assert trace_origin_separated: \separated(&m->joints[i].origin,&t); */
        /*@ ghost TraceOriginCall: ; */
        nc_compose(&t, &m->joints[i].origin, &t);
        /*@ assert trace_origin_frame: pose_numeric_frame{TraceOriginCall,Here}(&t); */
        /*@ assert trace_preserve_ints_origin: fk_trace_model_ints{TraceOriginCall,Here}(m,m->count); */
        /*@ assert trace_preserve_model_origin: fk_trace_model_equal{TraceOriginCall,Here}(m,q,m->count); */
        /*@ assert trace_preserve_cache_origin: fk_trace_cache_equal{TraceOriginCall,Here}(w,i); */
        /*@ assert trace_preserve_model_all_origin: fk_trace_model_equal{TraceBefore,Here}(m,q,m->count); */
        /*@ assert trace_joint_values_origin:
            fk_trace_equal(\at(m->joints[i].origin,TraceBefore),m->joints[i].origin) &&
            \at((real)m->joints[i].axis[0],TraceBefore) == (real)m->joints[i].axis[0] &&
            \at((real)m->joints[i].axis[1],TraceBefore) == (real)m->joints[i].axis[1] &&
            \at((real)m->joints[i].axis[2],TraceBefore) == (real)m->joints[i].axis[2] &&
            \at(m->joints[i].kind,TraceBefore) == m->joints[i].kind &&
            \at((real)q[i],TraceBefore) == (real)q[i]; */
        /*@ assert trace_preserve_cache_all_origin: fk_trace_cache_equal{TraceBefore,Here}(w,i); */
        /*@ assert trace_axis_same_origin: fk_trace_axis_equal{TraceOriginCall,Here}(&axis[0]); */
        /*@ assert trace_origin_output_reflexive: fk_trace_equal(t,t); */
        /*@ assert trace_origin_call:
            fk_trace_compose(\at(t,TraceOriginCall),\at(m->joints[i].origin,TraceOriginCall),t); */
        /*@ assert trace_origin_operand:
            fk_trace_equal(\at(m->joints[i].origin,TraceOriginCall),m->joints[i].origin); */
        /*@ assert trace_origin_composition: fk_trace_compose(\at(t,TraceBefore),m->joints[i].origin,t); */
        /*@ assert trace_before_reflexive: fk_trace_equal(\at(t,TraceBefore),\at(t,TraceBefore)); */
        /*@ assert trace_first_origin_reverse: fk_trace_equal(m->joints[i].origin,\at(m->joints[i].origin,TraceBefore)); */
        /*@ assert trace_first_snapshot: fk_trace_compose(\at(t,TraceBefore),\at(m->joints[i].origin,TraceBefore),t); */
        /*@ ghost TraceMiddle: ; */
        /*@ assert fk_model_origin: fk_model_initialized(m,m->count); */
        /*@ assert fk_quality_origin: model_quality(m); */
        /*@ assert fk_q_origin: fk_configuration_initialized(q,m->count); */
        /*@ assert fk_q_bound_origin: fk_vector_bounded(q,m->count,1e6); */
        /*@ assert fk_cache_origin: fk_cache_initialized(w,i); */
        /*@ assert fk_numeric_cache_origin: fk_cache_numeric(w,i); */
        /*@ assert fk_axis_domain_origin: fk_vector_bounded((double*)axis,3,1.01); */
        /*@ assert fk_axis_initialized_origin: fk_configuration_initialized((double*)axis,3); */
        /*@ assert fk_rotation_origin: rotation_bounded(&t,3.1*fk_scale(i)); */
        /*@ assert fk_translation_origin: translation_bounded(&t,3.6e6*fk_scale(i)); */
        /*@ assert fk_axes_slot_valid: \valid(w->axes[i]+(0..2)); */
        /*@ assert fk_q_axes_separation: \separated(q+(0..m->count-1),w->axes[i]+(0..2)); */
        /*@ assert fk_t_rot_bounded_1e30: rotation_bounded(&t,1e30); */
        /*@ assert fk_axis_bounded_1e30: \is_finite(axis[0]) && -1e30 <= axis[0] <= 1e30 && \is_finite(axis[1]) && -1e30 <= axis[1] <= 1e30 && \is_finite(axis[2]) && -1e30 <= axis[2] <= 1e30; */
        /*@ assert fk_rotated_axis_input_0: -1.01 <= axis[0] <= 1.01; */
        /*@ assert fk_rotated_axis_input_1: -1.01 <= axis[1] <= 1.01; */
        /*@ assert fk_rotated_axis_input_2: -1.01 <= axis[2] <= 1.01; */
        /*@ assert fk_rotated_pose_input_0: -3.1*fk_scale(i) <= t.r[0] <= 3.1*fk_scale(i); */
        /*@ assert fk_rotated_pose_input_1: -3.1*fk_scale(i) <= t.r[1] <= 3.1*fk_scale(i); */
        /*@ assert fk_rotated_pose_input_2: -3.1*fk_scale(i) <= t.r[2] <= 3.1*fk_scale(i); */
        /*@ assert fk_rotated_pose_input_3: -3.1*fk_scale(i) <= t.r[3] <= 3.1*fk_scale(i); */
        /*@ assert fk_rotated_pose_input_4: -3.1*fk_scale(i) <= t.r[4] <= 3.1*fk_scale(i); */
        /*@ assert fk_rotated_pose_input_5: -3.1*fk_scale(i) <= t.r[5] <= 3.1*fk_scale(i); */
        /*@ assert fk_rotated_pose_input_6: -3.1*fk_scale(i) <= t.r[6] <= 3.1*fk_scale(i); */
        /*@ assert fk_rotated_pose_input_7: -3.1*fk_scale(i) <= t.r[7] <= 3.1*fk_scale(i); */
        /*@ assert fk_rotated_pose_input_8: -3.1*fk_scale(i) <= t.r[8] <= 3.1*fk_scale(i); */
        /*@ assert fk_rotated_axis_scale: 1 <= 3.1*fk_scale(i) <= 1e23; */
        /*@ assert trace_rotate_readable: \valid_read(&t); */
        /*@ assert trace_rotate_separated: \separated(&t,w->axes[i]+(0..2)); */
        nc_rotate(&t, axis, w->axes[i]);
        /*@ assert trace_rotate_frame: vector3_numeric_frame{TraceMiddle,Here}(&w->axes[i][0]); */
        /*@ assert trace_preserve_ints_rotate: fk_trace_model_ints{TraceMiddle,Here}(m,m->count); */
        /*@ assert trace_preserve_model_rotate: fk_trace_model_equal{TraceMiddle,Here}(m,q,m->count); */
        /*@ assert trace_preserve_cache_rotate: fk_trace_cache_equal{TraceMiddle,Here}(w,i); */
        /*@ assert trace_preserve_model_all_rotate: fk_trace_model_equal{TraceBefore,Here}(m,q,m->count); */
        /*@ assert trace_joint_values_rotate:
            fk_trace_equal(\at(m->joints[i].origin,TraceBefore),m->joints[i].origin) &&
            \at((real)m->joints[i].axis[0],TraceBefore) == (real)m->joints[i].axis[0] &&
            \at((real)m->joints[i].axis[1],TraceBefore) == (real)m->joints[i].axis[1] &&
            \at((real)m->joints[i].axis[2],TraceBefore) == (real)m->joints[i].axis[2] &&
            \at(m->joints[i].kind,TraceBefore) == m->joints[i].kind &&
            \at((real)q[i],TraceBefore) == (real)q[i]; */
        /*@ assert trace_preserve_cache_all_rotate: fk_trace_cache_equal{TraceBefore,Here}(w,i); */
        /*@ assert trace_axis_same_rotate: fk_trace_axis_equal{TraceMiddle,Here}(&axis[0]); */
        /*@ assert trace_axis_all_rotate: fk_trace_axis_equal{TraceOriginCall,Here}(&axis[0]); */
        /*@ assert trace_middle_rotate: fk_trace_equal(\at(t,TraceMiddle),t); */
        /*@ assert fk_new_axis_initialized_0: \initialized(&w->axes[i][0]); */
        /*@ assert fk_new_axis_initialized_1: \initialized(&w->axes[i][1]); */
        /*@ assert fk_new_axis_initialized_2: \initialized(&w->axes[i][2]); */
        /*@ assert fk_model_rotate: fk_model_initialized(m,m->count); */
        /*@ assert fk_quality_separate_axes: \separated(m,w->axes[i]+(0..2)); */
        /*@ assert fk_quality_rotate: model_quality(m); */
        /*@ assert fk_q_rotate: fk_configuration_initialized(q,m->count); */
        /*@ assert fk_q_bound_rotate: fk_vector_bounded(q,m->count,1e6); */
        /*@ assert fk_cache_rotate: fk_cache_initialized(w,i); */
        /*@ assert fk_numeric_cache_rotate: fk_cache_numeric(w,i); */
        /*@ assert fk_axis_domain_rotate: fk_vector_bounded((double*)axis,3,1.01); */
        /*@ assert fk_axis_initialized_rotate: fk_configuration_initialized((double*)axis,3); */
        /*@ assert fk_pose_rotate: \initialized(&t); */
        /*@ assert fk_rotation_rotate: rotation_bounded(&t,3.1*fk_scale(i)); */
        /*@ assert fk_translation_rotate: translation_bounded(&t,3.6e6*fk_scale(i)); */
        /*@ assert fk_rotated_axis_output_0: \is_finite(w->axes[i][0]) && -1e30 <= w->axes[i][0] <= 1e30; */
        /*@ assert fk_rotated_axis_output_1: \is_finite(w->axes[i][1]) && -1e30 <= w->axes[i][1] <= 1e30; */
        /*@ assert fk_rotated_axis_output_2: \is_finite(w->axes[i][2]) && -1e30 <= w->axes[i][2] <= 1e30; */
        /*@ assert fk_rotated_axis_domain: \forall integer k; 0 <= k < 3 ==> \is_finite(w->axes[i][k]) && -1e30 <= w->axes[i][k] <= 1e30; */
        /*@ assert fk_numeric_axes_rotate: fk_vector_bounded(&w->axes[i][0],3,1e30); */
        /*@ assert fk_numeric_origin_input: translation_bounded(&t,1e30); */
        /*@ assert fk_numeric_origin_input_0: \is_finite(t.p[0]) && -1e30 <= t.p[0] <= 1e30; */
        /*@ assert fk_numeric_origin_input_1: \is_finite(t.p[1]) && -1e30 <= t.p[1] <= 1e30; */
        /*@ assert fk_numeric_origin_input_2: \is_finite(t.p[2]) && -1e30 <= t.p[2] <= 1e30; */
        /*@ assert trace_origins_readable: \valid_read(&t); */
        /*@ assert trace_origins_separated: \separated(&t,w->origins[i]+(0..2)); */
        /*@ ghost OriginsBefore: ; */
        /*@ assert fk_q_origins_separation: \separated(q+(0..m->count-1),w->origins[i]+(0..2)); */
        w->origins[i][0] = t.p[0];
        w->origins[i][1] = t.p[1];
        w->origins[i][2] = t.p[2];
        /*@ assert fk_origin_store_frame: vector3_initialization_frame{OriginsBefore,Here}(&w->origins[i][0]); */
        /*@ assert fk_origin_numeric_frame: vector3_numeric_frame{OriginsBefore,Here}(&w->origins[i][0]); */
        /*@ assert trace_preserve_ints_origins: fk_trace_model_ints{OriginsBefore,Here}(m,m->count); */
        /*@ assert trace_preserve_model_origins: fk_trace_model_equal{OriginsBefore,Here}(m,q,m->count); */
        /*@ assert trace_preserve_cache_origins: fk_trace_cache_equal{OriginsBefore,Here}(w,i); */
        /*@ assert trace_preserve_model_all_origins: fk_trace_model_equal{TraceBefore,Here}(m,q,m->count); */
        /*@ assert trace_joint_values_origins:
            fk_trace_equal(\at(m->joints[i].origin,TraceBefore),m->joints[i].origin) &&
            \at((real)m->joints[i].axis[0],TraceBefore) == (real)m->joints[i].axis[0] &&
            \at((real)m->joints[i].axis[1],TraceBefore) == (real)m->joints[i].axis[1] &&
            \at((real)m->joints[i].axis[2],TraceBefore) == (real)m->joints[i].axis[2] &&
            \at(m->joints[i].kind,TraceBefore) == m->joints[i].kind &&
            \at((real)q[i],TraceBefore) == (real)q[i]; */
        /*@ assert trace_preserve_cache_all_origins: fk_trace_cache_equal{TraceBefore,Here}(w,i); */
        /*@ assert trace_axis_same_origins: fk_trace_axis_equal{OriginsBefore,Here}(&axis[0]); */
        /*@ assert trace_axis_all_origins: fk_trace_axis_equal{TraceOriginCall,Here}(&axis[0]); */
        /*@ assert trace_origins_cursor: fk_trace_equal(\at(t,OriginsBefore),t); */
        /*@ assert trace_middle_origins: fk_trace_equal(\at(t,TraceMiddle),t); */
        /*@ assert fk_numeric_origin_output_0: \is_finite(w->origins[i][0]) && -1e30 <= w->origins[i][0] <= 1e30; */
        /*@ assert fk_numeric_origin_output_1: \is_finite(w->origins[i][1]) && -1e30 <= w->origins[i][1] <= 1e30; */
        /*@ assert fk_numeric_origin_output_2: \is_finite(w->origins[i][2]) && -1e30 <= w->origins[i][2] <= 1e30; */
        /*@ assert fk_model_origins: fk_model_initialized(m,m->count); */
        /*@ assert fk_quality_separate_origins: \separated(m,w->origins[i]+(0..2)); */
        /*@ assert fk_quality_origins: model_quality(m); */
        /*@ assert fk_q_origins: fk_configuration_initialized(q,m->count); */
        /*@ assert fk_q_bound_origins: fk_vector_bounded(q,m->count,1e6); */
        /*@ assert fk_cache_origins: fk_cache_initialized(w,i); */
        /*@ assert fk_numeric_cache_origins: fk_cache_numeric(w,i); */
        /*@ assert fk_numeric_axes_origins: fk_vector_bounded(&w->axes[i][0],3,1e30); */
        /*@ assert fk_numeric_origins_origins: fk_vector_bounded(&w->origins[i][0],3,1e30); */
        /*@ assert fk_current_axes_initialized_0: \initialized(&w->axes[i][0]); */
        /*@ assert fk_current_axes_initialized_1: \initialized(&w->axes[i][1]); */
        /*@ assert fk_current_axes_initialized_2: \initialized(&w->axes[i][2]); */
        /*@ assert fk_current_origins_initialized_0: \initialized(&w->origins[i][0]); */
        /*@ assert fk_current_origins_initialized_1: \initialized(&w->origins[i][1]); */
        /*@ assert fk_current_origins_initialized_2: \initialized(&w->origins[i][2]); */
        /*@ assert fk_current_vectors_origins: fk_current_vectors_initialized(w,i); */
        /*@ assert fk_axis_domain_origins: fk_vector_bounded((double*)axis,3,1.01); */
        /*@ assert fk_axis_initialized_origins: fk_configuration_initialized((double*)axis,3); */
        /*@ assert fk_pose_origins: \initialized(&t); */
        /*@ assert fk_rotation_origins: rotation_bounded(&t,3.1*fk_scale(i)); */
        /*@ assert fk_translation_origins: translation_bounded(&t,3.6e6*fk_scale(i)); */
        /*@ assert fk_kind_valid: m->joints[i].kind == NC_REVOLUTE || m->joints[i].kind == NC_PRISMATIC; */
        /*@ assert fk_axis_init: \initialized(axis+(0..2)); */
        /*@ assert fk_axis_bounded_101: \is_finite(axis[0]) && -1.01 <= axis[0] <= 1.01 && \is_finite(axis[1]) && -1.01 <= axis[1] <= 1.01 && \is_finite(axis[2]) && -1.01 <= axis[2] <= 1.01; */
        /*@ assert fk_q_bounded: \is_finite(q[i]) && -1e6 <= q[i] <= 1e6; */
        /*@ assert trace_motion_cursor_readable: \valid_read(&t); */
        /*@ assert trace_motion_cursor_separated: \separated(&t,&d); */
        /*@ ghost TraceMotionInput: ; */
        motion(m->joints[i].kind, axis, q[i], &d);
        /*@ assert trace_motion_cursor_frame: pose_numeric_frame{TraceMotionInput,Here}(&d); */
        /*@ assert trace_preserve_ints_motion: fk_trace_model_ints{TraceMotionInput,Here}(m,m->count); */
        /*@ assert trace_preserve_model_motion: fk_trace_model_equal{TraceMotionInput,Here}(m,q,m->count); */
        /*@ assert trace_preserve_cache_motion: fk_trace_cache_equal{TraceMotionInput,Here}(w,i); */
        /*@ assert trace_preserve_model_all_motion: fk_trace_model_equal{TraceBefore,Here}(m,q,m->count); */
        /*@ assert trace_joint_values_motion:
            fk_trace_equal(\at(m->joints[i].origin,TraceBefore),m->joints[i].origin) &&
            \at((real)m->joints[i].axis[0],TraceBefore) == (real)m->joints[i].axis[0] &&
            \at((real)m->joints[i].axis[1],TraceBefore) == (real)m->joints[i].axis[1] &&
            \at((real)m->joints[i].axis[2],TraceBefore) == (real)m->joints[i].axis[2] &&
            \at(m->joints[i].kind,TraceBefore) == m->joints[i].kind &&
            \at((real)q[i],TraceBefore) == (real)q[i]; */
        /*@ assert trace_preserve_cache_all_motion: fk_trace_cache_equal{TraceBefore,Here}(w,i); */
        /*@ assert trace_axis_same_motion: fk_trace_axis_equal{TraceMotionInput,Here}(&axis[0]); */
        /*@ assert trace_axis_all_motion: fk_trace_axis_equal{TraceOriginCall,Here}(&axis[0]); */
        /*@ assert trace_motion_cursor: fk_trace_equal(\at(t,TraceMotionInput),t); */
        /*@ assert trace_motion_snapshot_motion: fk_trace_motion(\at(m->joints[i].kind,TraceBefore),
            \at((real)axis[0],TraceOriginCall),\at((real)axis[1],TraceOriginCall),\at((real)axis[2],TraceOriginCall),
            \at((real)q[i],TraceBefore),d); */
        /*@ assert trace_middle_motion: fk_trace_equal(\at(t,TraceMiddle),t); */
        /*@ assert fk_model_motion: fk_model_initialized(m,m->count); */
        /*@ assert fk_quality_motion: model_quality(m); */
        /*@ assert fk_q_motion: fk_configuration_initialized(q,m->count); */
        /*@ assert fk_q_bound_motion: fk_vector_bounded(q,m->count,1e6); */
        /*@ assert fk_cache_motion: fk_cache_initialized(w,i); */
        /*@ assert fk_numeric_cache_motion: fk_cache_numeric(w,i); */
        /*@ assert fk_numeric_axes_motion: fk_vector_bounded(&w->axes[i][0],3,1e30); */
        /*@ assert fk_numeric_origins_motion: fk_vector_bounded(&w->origins[i][0],3,1e30); */
        /*@ assert fk_current_vectors_motion: fk_current_vectors_initialized(w,i); */
        /*@ assert fk_pose_motion: \initialized(&t); */
        /*@ assert fk_rotation_motion: rotation_bounded(&t,3.1*fk_scale(i)); */
        /*@ assert fk_translation_motion: translation_bounded(&t,3.6e6*fk_scale(i)); */
        /*@ assert fk_motion_rotation_operand: rotation_bounded(&d,3.1); */
        /*@ assert fk_motion_translation_operand: translation_bounded(&d,1.1e6); */
        /*@ assert fk_motion_rotation_call_domain: rotation_bounded(&d,1e30); */
        /*@ assert fk_motion_translation_call_domain: translation_bounded(&d,1e30); */
        /*@ assert fk_t_init_2: \initialized(t.r+(0..8)) && \initialized(t.p+(0..2)); */
        /*@ assert fk_t_rot_bounded_1e30_2: rotation_bounded(&t,1e30); */
        /*@ assert fk_t_trans_bounded_1e30_2: translation_bounded(&t,1e30); */
        /*@ assert trace_motion_reverse: fk_trace_equal(t,\at(t,TraceMiddle)); */
        /*@ assert trace_motion_readable: \valid_read(&d); */
        /*@ assert trace_motion_separated: \separated(&d,&t); */
        /*@ ghost TraceMotionCall: ; */
        nc_compose(&t, &d, &t);
        /*@ assert trace_motion_frame: pose_numeric_frame{TraceMotionCall,Here}(&t); */
        /*@ assert trace_preserve_ints_compose: fk_trace_model_ints{TraceMotionCall,Here}(m,m->count); */
        /*@ assert trace_preserve_model_compose: fk_trace_model_equal{TraceMotionCall,Here}(m,q,m->count); */
        /*@ assert trace_preserve_cache_compose: fk_trace_cache_equal{TraceMotionCall,Here}(w,i); */
        /*@ assert trace_preserve_model_all_compose: fk_trace_model_equal{TraceBefore,Here}(m,q,m->count); */
        /*@ assert trace_joint_values_compose:
            fk_trace_equal(\at(m->joints[i].origin,TraceBefore),m->joints[i].origin) &&
            \at((real)m->joints[i].axis[0],TraceBefore) == (real)m->joints[i].axis[0] &&
            \at((real)m->joints[i].axis[1],TraceBefore) == (real)m->joints[i].axis[1] &&
            \at((real)m->joints[i].axis[2],TraceBefore) == (real)m->joints[i].axis[2] &&
            \at(m->joints[i].kind,TraceBefore) == m->joints[i].kind &&
            \at((real)q[i],TraceBefore) == (real)q[i]; */
        /*@ assert trace_preserve_cache_all_compose: fk_trace_cache_equal{TraceBefore,Here}(w,i); */
        /*@ assert trace_axis_same_compose: fk_trace_axis_equal{TraceMotionCall,Here}(&axis[0]); */
        /*@ assert trace_axis_all_compose: fk_trace_axis_equal{TraceOriginCall,Here}(&axis[0]); */
        /*@ assert trace_motion_output_reflexive: fk_trace_equal(t,t); */
        /*@ assert trace_motion_call: fk_trace_compose(\at(t,TraceMotionCall),\at(d,TraceMotionCall),t); */
        /*@ assert trace_motion_operand: fk_trace_equal(\at(d,TraceMotionCall),d); */
        /*@ assert trace_motion_snapshot_compose: fk_trace_motion(\at(m->joints[i].kind,TraceBefore),
            \at((real)axis[0],TraceOriginCall),\at((real)axis[1],TraceOriginCall),\at((real)axis[2],TraceOriginCall),
            \at((real)q[i],TraceBefore),d); */
        /*@ assert trace_motion_composition: fk_trace_compose(\at(t,TraceMiddle),d,t); */
        /*@ assert fk_model_composed: fk_model_initialized(m,m->count); */
        /*@ assert fk_quality_composed: model_quality(m); */
        /*@ assert fk_q_composed: fk_configuration_initialized(q,m->count); */
        /*@ assert fk_q_bound_composed: fk_vector_bounded(q,m->count,1e6); */
        /*@ assert fk_cache_composed: fk_cache_initialized(w,i); */
        /*@ assert fk_numeric_cache_composed: fk_cache_numeric(w,i); */
        /*@ assert fk_numeric_axes_composed: fk_vector_bounded(&w->axes[i][0],3,1e30); */
        /*@ assert fk_numeric_origins_composed: fk_vector_bounded(&w->origins[i][0],3,1e30); */
        /*@ assert fk_current_vectors_composed: fk_current_vectors_initialized(w,i); */
        /*@ assert fk_rotation_composed: rotation_bounded(&t,29*fk_scale(i)); */
        /*@ assert fk_translation_composed: translation_bounded(&t,14.5e6*fk_scale(i)); */
        /*@ assert fk_link_slot_valid: \valid(&w->links[i]) && \separated(&w->links[i], &t); */
        /*@ assert fk_q_link_separation: \separated(q+(0..m->count-1),&w->links[i]); */
        /*@ assert fk_t_rot_bounded_1e30_3: rotation_bounded(&t,1e30); */
        /*@ assert fk_t_trans_bounded_1e30_3: translation_bounded(&t,1e30); */
        /*@ assert trace_store_delta_readable: \valid_read(&d); */
        /*@ assert trace_store_cursor_readable: \valid_read(&t); */
        /*@ assert trace_store_cursor_separated: \separated(&t,&w->links[i]); */
        /*@ ghost TraceStoreCall: ; */
        fk_store_link(&w->links[i], &t);
        /*@ assert trace_store_frame: pose_numeric_frame{TraceStoreCall,Here}(&w->links[i]); */
        /*@ assert trace_preserve_ints_store: fk_trace_model_ints{TraceStoreCall,Here}(m,m->count); */
        /*@ assert trace_preserve_model_store: fk_trace_model_equal{TraceStoreCall,Here}(m,q,m->count); */
        /*@ assert trace_preserve_cache_store: fk_trace_cache_equal{TraceStoreCall,Here}(w,i); */
        /*@ assert trace_preserve_model_all_store: fk_trace_model_equal{TraceBefore,Here}(m,q,m->count); */
        /*@ assert trace_joint_values_store:
            fk_trace_equal(\at(m->joints[i].origin,TraceBefore),m->joints[i].origin) &&
            \at((real)m->joints[i].axis[0],TraceBefore) == (real)m->joints[i].axis[0] &&
            \at((real)m->joints[i].axis[1],TraceBefore) == (real)m->joints[i].axis[1] &&
            \at((real)m->joints[i].axis[2],TraceBefore) == (real)m->joints[i].axis[2] &&
            \at(m->joints[i].kind,TraceBefore) == m->joints[i].kind &&
            \at((real)q[i],TraceBefore) == (real)q[i]; */
        /*@ assert trace_preserve_cache_all_store: fk_trace_cache_equal{TraceBefore,Here}(w,i); */
        /*@ assert trace_axis_same_store: fk_trace_axis_equal{TraceStoreCall,Here}(&axis[0]); */
        /*@ assert trace_axis_all_store: fk_trace_axis_equal{TraceOriginCall,Here}(&axis[0]); */
        /*@ assert trace_store_copy: fk_trace_equal(w->links[i],\at(t,TraceStoreCall)); */
        /*@ assert trace_store_copy_reverse: fk_trace_equal(\at(t,TraceStoreCall),w->links[i]); */
        /*@ assert trace_store_delta: fk_trace_equal(\at(d,TraceStoreCall),d); */
        /*@ assert trace_motion_snapshot_store: fk_trace_motion(\at(m->joints[i].kind,TraceBefore),
            \at((real)axis[0],TraceOriginCall),\at((real)axis[1],TraceOriginCall),\at((real)axis[2],TraceOriginCall),
            \at((real)q[i],TraceBefore),d); */
        /*@ assert trace_store_middle_reflexive: fk_trace_equal(\at(t,TraceMiddle),\at(t,TraceMiddle)); */
        /*@ assert trace_store_cursor: fk_trace_equal(\at(t,TraceStoreCall),t); */
        /*@ assert trace_store_cursor_reverse: fk_trace_equal(t,\at(t,TraceStoreCall)); */
        /*@ assert trace_store_transport_inputs:
            fk_trace_transport(\at(t,TraceMiddle),\at(d,TraceStoreCall),\at(t,TraceStoreCall),
                \at(t,TraceMiddle),d,w->links[i]); */
        /*@ assert trace_second_stored: fk_trace_compose(\at(t,TraceMiddle),d,w->links[i]); */
        /*@ assert trace_cursor_extended: fk_trace_equal(t,w->links[i]); */
        /*@ assert trace_axis_witness: fk_trace_axis((real)m->joints[i].axis[0],(real)m->joints[i].axis[1],(real)m->joints[i].axis[2],
            \at((real)axis[0],TraceOriginCall),\at((real)axis[1],TraceOriginCall),\at((real)axis[2],TraceOriginCall)); */
        /*@ assert trace_motion_witness: fk_trace_motion(m->joints[i].kind,
            \at((real)axis[0],TraceOriginCall),\at((real)axis[1],TraceOriginCall),\at((real)axis[2],TraceOriginCall),(real)q[i],d); */
        /*@ assert trace_first_witness: fk_trace_compose(\at(t,TraceBefore),m->joints[i].origin,\at(t,TraceMiddle)); */
        /*@ assert trace_step_witness:
            fk_trace_witness(\at(t,TraceBefore),m->joints[i].origin,\at(t,TraceMiddle),d,w->links[i],
                m->joints[i].kind,(real)m->joints[i].axis[0],(real)m->joints[i].axis[1],(real)m->joints[i].axis[2],
                (real)q[i],\at((real)axis[0],TraceOriginCall),\at((real)axis[1],TraceOriginCall),\at((real)axis[2],TraceOriginCall)); */
        /*@ assert trace_step_joined:
            fk_trace_step(\at(t,TraceBefore),m->joints[i].origin,m->joints[i].kind,
                (real)m->joints[i].axis[0],(real)m->joints[i].axis[1],(real)m->joints[i].axis[2],(real)q[i],w->links[i]); */
        /*@ assert trace_initial_identity: i == 0 ==> fk_trace_identity(\at(t,TraceBefore)); */
        /*@ assert trace_initial_joined: i == 0 ==>
            fk_trace_initial_step(m->joints[i].origin,m->joints[i].kind,
                (real)m->joints[i].axis[0],(real)m->joints[i].axis[1],(real)m->joints[i].axis[2],(real)q[i],w->links[i]); */
        /*@ assert trace_link_history: i > 0 ==> fk_trace_equal(\at(t,TraceBefore),w->links[i-1]); */
        /*@ assert trace_following_origin_reflexive: fk_trace_equal(m->joints[i].origin,m->joints[i].origin); */
        /*@ assert trace_following_output_reflexive: fk_trace_equal(w->links[i],w->links[i]); */
        /*@ assert trace_following_joined: i > 0 ==>
            fk_trace_step(w->links[i-1],m->joints[i].origin,m->joints[i].kind,
                (real)m->joints[i].axis[0],(real)m->joints[i].axis[1],(real)m->joints[i].axis[2],(real)q[i],w->links[i]); */
        /*@ assert trace_prefix_preserved: fk_trace_prefix(m,q,w,i); */
        /*@ assert trace_prefix_index_bound: 0 <= i < 16; */
        /*@ assert trace_prefix_next_step:
            (i == 0 ? fk_trace_initial_step(m->joints[i].origin,m->joints[i].kind,
                (real)m->joints[i].axis[0],(real)m->joints[i].axis[1],(real)m->joints[i].axis[2],(real)q[i],w->links[i]) :
                fk_trace_step(w->links[i-1],m->joints[i].origin,m->joints[i].kind,
                (real)m->joints[i].axis[0],(real)m->joints[i].axis[1],(real)m->joints[i].axis[2],(real)q[i],w->links[i])); */
        /*@ assert trace_prefix_extended: fk_trace_prefix(m,q,w,i+1); */
        /*@ assert fk_model_link: fk_model_initialized(m,m->count); */
        /*@ assert fk_quality_separate_link: \separated(m,&w->links[i]); */
        /*@ assert fk_quality_link: model_quality(m); */
        /*@ assert fk_q_link: fk_configuration_initialized(q,m->count); */
        /*@ assert fk_q_bound_link: fk_vector_bounded(q,m->count,1e6); */
        /*@ assert fk_cache_link: fk_cache_initialized(w,i); */
        /*@ assert fk_numeric_cache_link: fk_cache_numeric(w,i); */
        /*@ assert fk_numeric_axes_link: fk_vector_bounded(&w->axes[i][0],3,1e30); */
        /*@ assert fk_numeric_origins_link: fk_vector_bounded(&w->origins[i][0],3,1e30); */
        /*@ assert fk_current_vectors_link: fk_current_vectors_initialized(w,i); */
        /*@ assert fk_cache_extended: fk_cache_initialized(w,i+1); */
        /*@ assert fk_numeric_link_rotation: rotation_bounded(&w->links[i],1e30); */
        /*@ assert fk_numeric_link_translation: translation_bounded(&w->links[i],1e30); */
        /*@ assert fk_numeric_cache_extended: fk_cache_numeric(w,i+1); */
        /*@ assert fk_pose_link: \initialized(&t); */
        /*@ assert fk_rotation_link: rotation_bounded(&t,29*fk_scale(i)); */
        /*@ assert fk_translation_link: translation_bounded(&t,14.5e6*fk_scale(i)); */
    }
    /*@ assert fk_final_index: i == m->count; */
    /*@ assert fk_numeric_cache_final: fk_cache_numeric(w,m->count); */
    /*@ assert fk_numeric_cache_final_readable: fk_cache_readable(w,m->count); */
    /*@ assert fk_final_rotation_input: rotation_bounded(&t,fk_scale(m->count)); */
    /*@ assert fk_final_translation_input: translation_bounded(&t,500000*fk_scale(m->count)); */
    /*@ assert 1 <= fk_scale(m->count) <= 2.6e23; */
    /*@ assert fk_tip_rotation_operand: rotation_bounded(&m->tip,1.01); */
    /*@ assert fk_tip_translation_operand: translation_bounded(&m->tip,1e6); */
    /*@ assert trace_tip_count_bound: 1 <= m->count <= 16; */
    /*@ assert trace_final_prefix: fk_trace_prefix(m,q,w,m->count); */
    /*@ assert trace_final_cursor: fk_trace_equal(t,w->links[m->count-1]); */
    /*@ assert trace_tip_model_readable: \valid_read(m) && \valid_read(q+(0..15)); */
    /*@ assert trace_tip_workspace_readable: \valid_read(w); */
    /*@ assert trace_tip_model_separated: \separated(m,&w->end); */
    /*@ assert trace_tip_q_separated: \separated(q+(0..15),&w->end); */
    /*@ assert trace_tip_cache_separated: \separated(w->links+(0..m->count-1),&w->end); */
    /*@ assert trace_tip_cursor_readable: \valid_read(&t); */
    /*@ assert trace_tip_cursor_separated: \separated(&t,&w->end); */
    /*@ assert trace_tip_origin_readable: \valid_read(&m->tip); */
    /*@ assert trace_tip_origin_separated: \separated(&m->tip,&w->end); */
    /*@ ghost TraceTipCall: ; */
    nc_compose(&t, &m->tip, &w->end);
    /*@ assert trace_tip_frame: pose_numeric_frame{TraceTipCall,Here}(&w->end); */
    /*@ assert trace_tip_composition: fk_trace_compose(\at(t,TraceTipCall),\at(m->tip,TraceTipCall),w->end); */
    /*@ assert trace_tip_ints: fk_trace_model_ints{TraceTipCall,Here}(m,m->count); */
    /*@ assert trace_tip_model_preserved: fk_trace_model_equal{TraceTipCall,Here}(m,q,m->count); */
    /*@ assert trace_tip_cache_preserved: fk_trace_cache_equal{TraceTipCall,Here}(w,m->count); */
    /*@ assert trace_tip_prefix_preserved: fk_trace_prefix(m,q,w,m->count); */
    /*@ assert trace_tip_saved_link: fk_trace_equal(\at(w->links[m->count-1],TraceTipCall),w->links[m->count-1]); */
    /*@ assert trace_tip_saved_origin: fk_trace_equal(\at(m->tip,TraceTipCall),m->tip); */
    /*@ assert trace_tip_cursor_link: fk_trace_equal(\at(t,TraceTipCall),w->links[m->count-1]); */
    /*@ assert trace_tip_output_reflexive: fk_trace_equal(w->end,w->end); */
    /*@ assert trace_tip_transport:
        fk_trace_transport(\at(t,TraceTipCall),\at(m->tip,TraceTipCall),w->end,
            w->links[m->count-1],m->tip,w->end); */
    /*@ assert trace_tip_result: fk_trace_compose(w->links[m->count-1],m->tip,w->end); */
    /*@ assert fk_cache_end: fk_cache_initialized(w,m->count); */
    /*@ assert fk_numeric_cache_end: fk_cache_numeric(w,m->count); */
    /*@ assert fk_rotation_end: rotation_bounded(&w->end,3.1*fk_scale(m->count)); */
    /*@ assert fk_translation_end: translation_bounded(&w->end,3.6e6*fk_scale(m->count)); */
    /*@ assert fk_end_rotation_domain: rotation_bounded(&w->end,1e30); */
    /*@ assert fk_end_translation_domain: translation_bounded(&w->end,1e30); */
}

/*@ requires m == \null || \valid_read(m);
    requires m == \null || \initialized(&m->count);
    requires m != \null && 1 <= m->count <= 16 ==>
        \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1));
    requires m != \null && 1 <= m->count <= 16 ==>
        (\forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2)));
    requires q == \null || \valid_read(q+(0..15));
    requires m != \null && q != \null && 1 <= m->count <= 16 ==> \initialized(q+(0..m->count-1));
    requires w == \null || \valid(w);
    requires \separated(m,w) && \separated(m+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(q+(..),&__fc_errno);
    requires w != \null ==> \separated(q+(0..15),w->links+(0..15));
    requires w != \null ==> \separated(q+(0..15),&w->end);
    requires w != \null ==> \separated(q+(0..15),w->axes[0..15]+(0..2));
    requires w != \null ==> \separated(q+(0..15),w->origins[0..15]+(0..2));
    terminates \true;
    exits \false;
    assigns w->links[0..15],w->end,
        ((double *)w->axes)[0..47],((double *)w->origins)[0..47];
    ensures \result == 0 || \result == 1;
    ensures \result == 1 ==> m != \null && q != \null && w != \null && \at(model_quality(m),Pre);
    ensures public_fk_trace_links: \result == 1 ==> fk_trace_prefix(m,q,w,m->count);
    ensures public_fk_trace_tip: \result == 1 ==> fk_trace_compose(w->links[m->count-1],m->tip,w->end);
    ensures \result == 1 ==> (\forall integer j; 0 <= j < \at(m->count,Pre) ==>
        \at(\is_finite(q[j]) && m->joints[j].lower <= q[j] <= m->joints[j].upper,Pre));
    ensures \result == 1 ==> \initialized(&w->end);
    ensures \result == 1 ==> fk_cache_initialized(w,\at(m->count,Pre));
    ensures scene_fk_links_numeric: \result == 1 ==> fk_cache_numeric(w,\at(m->count,Pre));
    ensures \result == 1 ==> (\forall integer k; 0 <= k < 9 ==>
        \is_finite(w->end.r[k]) && -1e6 <= w->end.r[k] <= 1e6);
    ensures \result == 1 ==> (\forall integer k; 0 <= k < 3 ==>
        \is_finite(w->end.p[k]) && -1e6 <= w->end.p[k] <= 1e6);
*/
int nc_fk(const nc_model *m, const double q[NC_IK_MAX_DOF], nc_ik_workspace *w) {
    if (!w || !nc_model_valid(m) || !nc_configuration_valid(m, q))
        return 0;
    forward(m, q, w);
    /*@ assert fk_cache_initialized(w,\at(m->count,Pre)); */
    return nc_vector_finite(w->end.p, 3) && nc_vector_finite(w->end.r, 9);
}

/* SO(3) logarithm via a stable quaternion extraction, including rotations
 * around pi. The Jacobian below uses its right-Jacobian inverse.
 */
/*@ requires \valid_read(target) && \valid_read(actual) && \valid(e+(0..2));
    requires \initialized(target->r+(0..8)) && \initialized(actual->r+(0..8));
    requires \forall integer t; 0 <= t < 9 ==>
      \is_finite(target->r[t]) && -2 <= target->r[t] <= 2 &&
      \is_finite(actual->r[t]) && -1e30 <= actual->r[t] <= 1e30;
    requires \separated(e+(0..2),target) && \separated(e+(0..2),actual);
    requires \separated(target+(..),&__fc_errno) && \separated(actual+(..),&__fc_errno) && \separated(e+(..),&__fc_errno);
    terminates \true; exits \false;
    assigns e[0..2];
    ensures rotation_status: \result == 0 || \result == 1;
    ensures rotation_initialized: \result == 1 ==> \initialized(e+(0..2));
    ensures rotation_success_range: \result == 1 ==>
      (\forall integer t; 0 <= t < 3 ==> \is_finite(e[t]) && -1e6 <= e[t] <= 1e6);
*/
static int rotation_error(const nc_pose *target, const nc_pose *actual, double e[3]) {
    double r[9], v[3] = {0, 0, 0}, qw, s, n = 0.0, angle;
    int valid = 0;
    uint32_t i, j, k;
    /*@ assert search_local_separation: \separated(target,r+(0..8),v+(0..2)) && \separated(actual,r+(0..8),v+(0..2)) && \separated(e+(0..2),r+(0..8),v+(0..2)); */
    /*@ loop invariant 0 <= i <= 3;
        loop invariant \forall integer t; 0 <= t < 3*i ==>
          \initialized(r+t) && \is_finite(r[t]) && -6.1e30 <= r[t] <= 6.1e30;
        loop assigns i,j,r[0..8]; loop variant 3-i; */
    for (i = 0; i < 3; i++)
        /*@ loop invariant 0 <= j <= 3;
            loop invariant \forall integer t; 0 <= t < 3*i+j ==>
              \initialized(r+t) && \is_finite(r[t]) && -6.1e30 <= r[t] <= 6.1e30;
            loop assigns j,r[0..8]; loop variant 3-j; */
        for (j = 0; j < 3; j++)
            r[3 * i + j] = target->r[3 * i] * actual->r[3 * j] +
                           target->r[3 * i + 1] * actual->r[3 * j + 1] +
                           target->r[3 * i + 2] * actual->r[3 * j + 2];
    /*@ assert search_matrix_complete: \initialized(r+(0..8)) &&
          (\forall integer t; 0 <= t < 9 ==> \is_finite(r[t]) && -6.1e30 <= r[t] <= 6.1e30); */
    /*@ assert search_entry_0: \is_finite(r[0]) && -6.1e30 <= r[0] <= 6.1e30; */
    /*@ assert search_entry_1: \is_finite(r[1]) && -6.1e30 <= r[1] <= 6.1e30; */
    /*@ assert search_entry_2: \is_finite(r[2]) && -6.1e30 <= r[2] <= 6.1e30; */
    /*@ assert search_entry_3: \is_finite(r[3]) && -6.1e30 <= r[3] <= 6.1e30; */
    /*@ assert search_entry_4: \is_finite(r[4]) && -6.1e30 <= r[4] <= 6.1e30; */
    /*@ assert search_entry_5: \is_finite(r[5]) && -6.1e30 <= r[5] <= 6.1e30; */
    /*@ assert search_entry_6: \is_finite(r[6]) && -6.1e30 <= r[6] <= 6.1e30; */
    /*@ assert search_entry_7: \is_finite(r[7]) && -6.1e30 <= r[7] <= 6.1e30; */
    /*@ assert search_entry_8: \is_finite(r[8]) && -6.1e30 <= r[8] <= 6.1e30; */
    if (r[0] + r[4] + r[8] > 0.0) {
        s = 2.0 * sqrt(fmax(0.0, 1.0 + r[0] + r[4] + r[8]));
        if (!(s > 1e-15))
            return 0;
        /*@ assert search_scale: \is_finite(s) && 1e-15 < s <= 1e16; */
        qw = 0.25 * s;
        v[0] = (r[7] - r[5]) / s;
        v[1] = (r[2] - r[6]) / s;
        v[2] = (r[3] - r[1]) / s;
        /*@ assert search_vector_0: \is_finite(v[0]) && -1e47 <= v[0] <= 1e47; */
        /*@ assert search_vector_1: \is_finite(v[1]) && -1e47 <= v[1] <= 1e47; */
        /*@ assert search_vector_2: \is_finite(v[2]) && -1e47 <= v[2] <= 1e47; */

    } else {
        i = r[0] > r[4] ? 0u : 1u;
        if (r[8] > r[3 * i + i])
            i = 2u;
        j = (i + 1u) % 3u;
        k = (i + 2u) % 3u;
        /*@ assert search_diagonal_indices: 0 <= i < 3 && 0 <= j < 3 && 0 <= k < 3; */
        /*@ assert search_diagonal_i: \is_finite(r[3*i+i]) && -6.1e30 <= r[3*i+i] <= 6.1e30; */
        /*@ assert search_diagonal_j: \is_finite(r[3*j+j]) && -6.1e30 <= r[3*j+j] <= 6.1e30; */
        /*@ assert search_diagonal_k: \is_finite(r[3*k+k]) && -6.1e30 <= r[3*k+k] <= 6.1e30; */
        s = 2.0 * sqrt(fmax(0.0, 1.0 + r[3 * i + i] - r[3 * j + j] - r[3 * k + k]));
        if (!(s > 1e-15))
            return 0;
        /*@ assert search_scale: \is_finite(s) && 1e-15 < s <= 1e16; */
        v[i] = 0.25 * s;
        /* Named sums give the quotient's range a bounded numerator; with the
         * indices symbolic the provers do not find that bound themselves. */
        {
            const double pair_j = r[3 * i + j] + r[3 * j + i];
            const double pair_k = r[3 * i + k] + r[3 * k + i];
            const double pair_w = r[3 * k + j] - r[3 * j + k];
            /*@ assert search_pair_j: \is_finite(pair_j) && -1.3e31 <= pair_j <= 1.3e31; */
            /*@ assert search_pair_k: \is_finite(pair_k) && -1.3e31 <= pair_k <= 1.3e31; */
            /*@ assert search_pair_w: \is_finite(pair_w) && -1.3e31 <= pair_w <= 1.3e31; */
            v[j] = pair_j / s;
            v[k] = pair_k / s;
            qw = pair_w / s;
        }
        /*@ assert search_vector_i: \is_finite(v[i]) && -1e47 <= v[i] <= 1e47; */
        /*@ assert search_vector_j: \is_finite(v[j]) && -1e47 <= v[j] <= 1e47; */
        /*@ assert search_vector_k: \is_finite(v[k]) && -1e47 <= v[k] <= 1e47; */
    }
    /*@ assert search_scalar: \is_finite(qw) && -1e47 <= qw <= 1e47; */
    /*@ assert search_quaternion: \is_finite(qw) && -1e47 <= qw <= 1e47 &&
          \initialized(v+(0..2)) &&
          (\forall integer t; 0 <= t < 3 ==> \is_finite(v[t]) && -1e47 <= v[t] <= 1e47); */
    if (qw < 0.0) {
        qw = -qw;
        /*@ loop invariant 0 <= i <= 3;
            loop invariant \initialized(v+(0..2));
            loop invariant \forall integer t; 0 <= t < 3 ==>
              \is_finite(v[t]) && -1e47 <= v[t] <= 1e47;
            loop assigns i,v[0..2]; loop variant 3-i; */
        for (i = 0; i < 3; i++)
            v[i] = -v[i];
    }
    /*@ assert search_norm_inputs: \initialized(v+(0..2)) &&
          (\forall integer t; 0 <= t < 3 ==> \is_finite(v[t]) && -1e47 <= v[t] <= 1e47); */
    n = nc_norm(v);
    /*@ assert search_norm_initialized: \initialized(&n); */
    angle = 2.0 * atan2(n, qw);
    /*@ assert search_angle: \is_finite(angle) && -6.3 <= angle <= 6.3; */
    s = n > 1e-12 ? angle / n : 2.0;
    /*@ assert search_multiplier: \is_finite(s) && -7e12 <= s <= 7e12; */
    /*@ loop invariant 0 <= i <= 3;
        loop invariant \initialized(e+(0..i-1));
        loop invariant \initialized(v+(0..2));
        loop invariant \forall integer t; 0 <= t < 3 ==>
          \is_finite(v[t]) && -1e47 <= v[t] <= 1e47;
        loop assigns i,e[0..2]; loop variant 3-i; */
    for (i = 0; i < 3; i++) {
        /*@ assert search_output_operand: \is_finite(v[i]) && -1e47 <= v[i] <= 1e47; */
        /*@ assert search_output_multiplier: \is_finite(s) && -7e12 <= s <= 7e12; */
        e[i] = s * v[i];
    }
    valid = nc_vector_finite(e, 3);
    /*@ assert search_return_initialized: \initialized(&valid); */
    return valid;
}

/*@ predicate search_linear_inputs{L}(nc_ik_workspace *w, integer n) =
        (\forall integer k; 0 <= k < 3 ==> \initialized(&w->end.p[k]) &&
            \is_finite(w->end.p[k]) && -1e30 <= w->end.p[k] <= 1e30) &&
        (\forall integer j,k; 0 <= j < n && 0 <= k < 3 ==>
            \initialized(&w->axes[j][k]) && \is_finite(w->axes[j][k]) &&
            -1e30 <= w->axes[j][k] <= 1e30 &&
            \initialized(&w->origins[j][k]) && \is_finite(w->origins[j][k]) &&
            -1e30 <= w->origins[j][k] <= 1e30) &&
        (\forall integer k; 0 <= k < 6 ==> \initialized(&w->error[k]) && \is_finite(w->error[k])) &&
        (\forall integer k; 0 <= k < 3 ==> -1.0000001e30 <= w->error[k] <= 1.0000001e30) &&
        (\forall integer k; 3 <= k < 6 ==> -1e6 <= w->error[k] <= 1e6);
    predicate search_column_inputs{L}(nc_model *m, nc_ik_options *o, nc_ik_workspace *w,
            integer n) =
        \forall integer k; 0 <= k < n ==>
            \initialized(&m->joints[k].kind) && \initialized(&m->joints[k].lower) &&
            \initialized(&m->joints[k].upper) && \is_finite(m->joints[k].lower) &&
            \is_finite(m->joints[k].upper) && \initialized(&w->q[k]) && \is_finite(w->q[k]) &&
            -1e6 <= m->joints[k].lower <= w->q[k] <= m->joints[k].upper <= 1e6 &&
            \initialized(&o->max_step[k]) && \is_finite(o->max_step[k]) &&
            0.0 < o->max_step[k] <= 1e6;
    predicate search_column_bounded{L}(nc_ik_workspace *w, integer c) =
        \forall integer r; 0 <= r < 6 ==> \initialized(&w->jacobian[r][c]) &&
            \is_finite(w->jacobian[r][c]) && -4.4e60 <= w->jacobian[r][c] <= 4.4e60;
    predicate search_jacobian_bounded{L}(nc_ik_workspace *w, integer n) =
        \forall integer r,c; 0 <= r < 6 && 0 <= c < n ==> \initialized(&w->jacobian[r][c]) &&
            \is_finite(w->jacobian[r][c]) && -4.4e60 <= w->jacobian[r][c] <= 4.4e60;
    predicate search_box_entry{L}(nc_ik_workspace *w, integer c) =
        \initialized(&w->low[c]) && \is_finite(w->low[c]) && -1e6 <= w->low[c] <= 0.0 &&
        \initialized(&w->high[c]) && \is_finite(w->high[c]) && 0.0 <= w->high[c] <= 1e6;
    predicate search_step_boxed{L}(nc_ik_workspace *w, integer n) =
        \forall integer j; 0 <= j < n ==> \initialized(&w->step[j]) &&
            \is_finite(w->step[j]) && w->low[j] <= w->step[j] <= w->high[j];
    predicate search_box_bounded{L}(nc_ik_workspace *w, integer n) =
        \forall integer c; 0 <= c < n ==>
            \initialized(&w->low[c]) && \is_finite(w->low[c]) && -1e6 <= w->low[c] <= 0.0 &&
            \initialized(&w->high[c]) && \is_finite(w->high[c]) && 0.0 <= w->high[c] <= 1e6;
    predicate search_row_bounded{L}(nc_ik_workspace *w, integer r, integer n) =
        \initialized(&w->rhs[r]) && \is_finite(w->rhs[r]) && -2.7e91 <= w->rhs[r] <= 2.7e91 &&
        (\forall integer c; 0 <= c < n ==> \initialized(&w->h[r][c]) &&
            \is_finite(w->h[r][c]) && -1.2e122 <= w->h[r][c] <= 1.2e122);
    predicate search_rows_bounded{L}(nc_ik_workspace *w, integer i, integer n) =
        \forall integer r; 0 <= r < i ==>
            \initialized(&w->rhs[r]) && \is_finite(w->rhs[r]) && -2.7e91 <= w->rhs[r] <= 2.7e91 &&
            (\forall integer c; 0 <= c < n ==> \initialized(&w->h[r][c]) &&
                \is_finite(w->h[r][c]) && -1.2e122 <= w->h[r][c] <= 1.2e122);
    predicate search_system_bounded{L}(nc_ik_workspace *w, integer n) =
        search_rows_bounded(w,n,n);
*/

/*@ predicate evaluate_cache{L}(nc_ik_workspace *w, integer n) =
        (\forall integer k; 0 <= k < 9 ==> \initialized(&w->end.r[k]) &&
            \is_finite(w->end.r[k]) && -1e30 <= w->end.r[k] <= 1e30) &&
        (\forall integer k; 0 <= k < 3 ==> \initialized(&w->end.p[k]) &&
            \is_finite(w->end.p[k]) && -1e30 <= w->end.p[k] <= 1e30) &&
        (\forall integer j,k; 0 <= j < n && 0 <= k < 3 ==>
            \initialized(&w->axes[j][k]) && \is_finite(w->axes[j][k]) &&
            -1e30 <= w->axes[j][k] <= 1e30 &&
            \initialized(&w->origins[j][k]) && \is_finite(w->origins[j][k]) &&
            -1e30 <= w->origins[j][k] <= 1e30);
*/

/* forward states initialization over whole objects; its readers need members. */
/*@ ghost
/@ requires members_from_whole: \valid(w) && \initialized(&w->end);
   terminates \true; exits \false;
   assigns \nothing;
   ensures members_end: \initialized(w->end.r+(0..8)) && \initialized(w->end.p+(0..2));
@/
static void evaluate_members_end(nc_ik_workspace *w) {}
*/
/* The converse: no prover carries the whole-object form past a store. */
/*@ ghost
/@ requires \valid(w) && \initialized(w->end.r+(0..8)) && \initialized(w->end.p+(0..2));
   terminates \true; exits \false;
   assigns \nothing;
   ensures members_whole: \initialized(&w->end);
@/
static void evaluate_whole_end(nc_ik_workspace *w) {}
*/
/*@ ghost
/@ requires \valid(w) && n <= 16 && fk_cache_initialized(w,n);
   terminates \true; exits \false;
   assigns \nothing;
   ensures members_cache: \forall integer j; 0 <= j < n ==>
       \initialized(w->axes[j]+(0..2)) && \initialized(w->origins[j]+(0..2));
@/
static void evaluate_members_cache(nc_ik_workspace *w, uint32_t n) {}
*/
/* The cache's links as members and back, for fast_step's frame across
 * fast_record: the whole-object form does not get past the call. */
/*@ ghost
/@ requires \valid(w) && n <= 16 && fk_cache_initialized(w,n);
   terminates \true; exits \false;
   assigns \nothing;
   ensures cache_members: \forall integer j; 0 <= j < n ==>
       \initialized(w->links[j].r+(0..8)) && \initialized(w->links[j].p+(0..2)) &&
       \initialized(w->axes[j]+(0..2)) && \initialized(w->origins[j]+(0..2));
@/
static void fast_cache_members(nc_ik_workspace *w, uint32_t n) {}
*/
/*@ ghost
/@ requires \valid(w) && n <= 16;
   requires \forall integer j; 0 <= j < n ==>
       \initialized(w->links[j].r+(0..8)) && \initialized(w->links[j].p+(0..2));
   requires \forall integer j; 0 <= j < n ==>
       \initialized(w->axes[j]+(0..2)) && \initialized(w->origins[j]+(0..2));
   terminates \true; exits \false;
   assigns \nothing;
   ensures cache_whole: fk_cache_initialized(w,n);
@/
static void fast_cache_whole(nc_ik_workspace *w, uint32_t n) {}
*/
/*@ ghost
/@ requires \valid(w) && n <= 16;
   requires \forall integer j,k; 0 <= j < n && 0 <= k < 3 ==>
       \is_finite(w->links[j].p[k]) && -1e30 <= w->links[j].p[k] <= 1e30 &&
       \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30 &&
       \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30;
   terminates \true; exits \false;
   assigns \nothing;
   ensures vectors_bounded: \forall integer j,k; 0 <= j < n && 0 <= k < 3 ==>
       \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30 &&
       \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30;
@/
static void evaluate_vectors(nc_ik_workspace *w, uint32_t n) {}
*/
/*@ ghost
/@ requires \valid(w) && n <= 16;
   requires \initialized(w->end.r+(0..8)) && \initialized(w->end.p+(0..2));
   requires \forall integer j; 0 <= j < n ==>
       \initialized(w->axes[j]+(0..2)) && \initialized(w->origins[j]+(0..2));
   requires \forall integer k; 0 <= k < 9 ==>
       \is_finite(w->end.r[k]) && -1e30 <= w->end.r[k] <= 1e30;
   requires \forall integer k; 0 <= k < 3 ==>
       \is_finite(w->end.p[k]) && -1e30 <= w->end.p[k] <= 1e30;
   requires \forall integer j,k; 0 <= j < n && 0 <= k < 3 ==>
       \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30 &&
       \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30;
   terminates \true; exits \false;
   assigns \nothing;
   ensures members_ready: evaluate_cache(w,n);
@/
static void evaluate_members(nc_ik_workspace *w, uint32_t n) {}
*/

/* The stored workspace, as a value, witnesses the trace of the endpoint
 * without the workspace's memory. */
/*@ ghost
/@ requires \valid_read(m) && \valid_read(w) && \valid_read(q+(0..15));
   requires 1 <= m->count <= 16;
   requires capture_links: fk_trace_prefix(m,q,w,m->count);
   requires capture_end: fk_trace_compose(w->links[m->count-1],m->tip,w->end);
   terminates \true; exits \false; assigns \nothing;
   ensures capture_traced: fk_endpoint_trace(m,q,&w->end);
@/
static void fk_endpoint_capture(const nc_model *m, const double *q, const nc_ik_workspace *w) {
    /@ assert capture_prefix: fk_links_prefix(m,q,*w,m->count); @/
}
*/

/*@ requires \valid_read(m) && \valid_read(q+(0..15)) && \valid(w);
    requires \initialized(&m->count) && 1 <= m->count <= 16;
    requires \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1));
    requires \forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2));
    requires \initialized(q+(0..m->count-1));
    requires model_quality(m);
    requires \forall integer j; 0 <= j < m->count ==> \is_finite(q[j]) && -1e6 <= q[j] <= 1e6;
    requires \separated(m,w) && \separated(m+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(q+(..),&__fc_errno);
    requires \separated(q+(0..15),w->links+(0..15));
    requires \separated(q+(0..15),&w->end);
    requires \separated(q+(0..15),w->axes[0..15]+(0..2));
    requires \separated(q+(0..15),w->origins[0..15]+(0..2));
    terminates \true; exits \false;
    assigns w->links[0..m->count-1],w->end,((double *)w->axes)[0..3*m->count-1],
        ((double *)w->origins)[0..3*m->count-1];
    ensures forward_init: \initialized(&w->end) && fk_cache_initialized(w,m->count);
    ensures forward_end_rotation: \forall integer k; 0 <= k < 9 ==>
        \is_finite(w->end.r[k]) && -1e30 <= w->end.r[k] <= 1e30;
    ensures forward_end_translation: \forall integer k; 0 <= k < 3 ==>
        \is_finite(w->end.p[k]) && -1e30 <= w->end.p[k] <= 1e30;
    ensures forward_vectors: \forall integer j,k; 0 <= j < m->count && 0 <= k < 3 ==>
        \is_finite(w->links[j].p[k]) && -1e30 <= w->links[j].p[k] <= 1e30 &&
        \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30 &&
        \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30;
    ensures forward_traced: fk_endpoint_trace(m,q,&w->end);
*/
static void evaluate_forward(const nc_model *m, const double *q, nc_ik_workspace *w) {
    forward(m, q, w);
    /*@ ghost fk_endpoint_capture(m, q, w); */
}

/* Writes only: every value was read before the call. */
/*@ requires \valid(w) && 1 <= n <= 16 && evaluate_cache(w,n);
    requires \is_finite(e0) && -1.0000001e30 <= e0 <= 1.0000001e30;
    requires \is_finite(e1) && -1.0000001e30 <= e1 <= 1.0000001e30;
    requires \is_finite(e2) && -1.0000001e30 <= e2 <= 1.0000001e30;
    requires \is_finite(e3) && -1e6 <= e3 <= 1e6 && \is_finite(e4) && -1e6 <= e4 <= 1e6;
    requires \is_finite(e5) && -1e6 <= e5 <= 1e6;
    requires \valid_read(m) && \separated(w,m);
    requires errors_cache_init: fk_cache_initialized(w,n);
    terminates \true; exits \false;
    assigns w->error[0..5];
    ensures errors_stored: evaluate_cache(w,n) && search_linear_inputs(w,n);
    ensures errors_cache_kept: fk_cache_initialized(w,n);
    ensures errors_model: solve_model_frame{Pre,Post}((nc_model *)m);
*/
static void evaluate_errors(nc_ik_workspace *w, double e0, double e1, double e2, double e3,
                            double e4, double e5) /*@ ghost (uint32_t n, const nc_model *m) */ {
    w->error[0] = e0;
    w->error[1] = e1;
    w->error[2] = e2;
    w->error[3] = e3;
    w->error[4] = e4;
    w->error[5] = e5;
}

/* No prover carries a whole-object initialization past a store elsewhere;
 * stores only add initialized cells, so the cache follows from that. */
/*@ check lemma fk_cache_init_kept{A,B}: \forall nc_ik_workspace *w, integer n;
      (\forall char *p; \initialized{A}(p) ==> \initialized{B}(p)) &&
      fk_cache_initialized{A}(w,n) ==> fk_cache_initialized{B}(w,n);
*/
/*@ requires \valid_read(w) && 1 <= n <= 16 && evaluate_cache(w,n) && search_linear_inputs(w,n);
    requires \valid(position) && \valid(angle) && \valid(cost);
    requires \separated(position,angle,cost) && \separated(position,w) &&
        \separated(angle,w) && \separated(cost,w);
    requires \separated(w+(..),&__fc_errno) && \separated(position,angle,cost,&__fc_errno);
    requires \is_finite(r0) && -1e6 <= r0 <= 1e6 && \is_finite(r1) && -1e6 <= r1 <= 1e6;
    requires \is_finite(r2) && -1e6 <= r2 <= 1e6;
    requires \is_finite(weight) && 0.0 <= weight <= 1e12;
    requires cost_cache_init: fk_cache_initialized(w,n);
    terminates \true; exits \false;
    assigns *position,*angle,*cost;
    ensures cost_status: \result == 0 || \result == 1;
    ensures cost_cache_kept: fk_cache_initialized(w,n);
    ensures cost_kept: evaluate_cache(w,n) && search_linear_inputs(w,n);
    ensures cost_values: \result == 1 ==> \initialized(position) && \initialized(angle) &&
        \initialized(cost) && \is_finite(*position) && 0 <= *position &&
        \is_finite(*angle) && 0 <= *angle && \is_finite(*cost) && 0 <= *cost;
    ensures cost_bounded: \result == 1 ==> *position <= 2e50 && *angle <= 2e30;
*/
static int evaluate_cost(const nc_ik_workspace *w, double r0, double r1, double r2, double weight,
                         double *position, double *angle, double *cost)
/*@ ghost (uint32_t n) */ {
    const double v[3] = {r0, r1, r2};
    double distance = 0.0, turn = 0.0, total = 0.0;
    distance = nc_norm(w->error);
    turn = nc_norm(v);
    /*@ assert cost_terms: \is_finite(distance) && 0.0 <= distance <= 2e50 &&
            \is_finite(turn) && 0.0 <= turn <= 2e30; */
    total = distance * distance + weight * turn * turn;
    /*@ assert cost_total: \is_finite(total) && 0.0 <= total; */
    *position = distance;
    *angle = turn;
    *cost = total;
    /*@ assert cost_init_kept: \forall char *p; \initialized{Pre}(p) ==> \initialized(p); */
    return isfinite(total) ? 1 : 0;
}

/* OPEN callee contract: execution/frame/initialization only. No relation to
 * ideal rigid FK or a successful physical pose is assumed by this contract. */
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) && control_options_quality(o,m->count);
    requires \valid_read(q+(0..15)) && \initialized(q+(0..m->count-1));
    requires control_q_domain(q,m->count) && \valid(w);
    requires \valid(position) && \valid(angle) && \valid(cost);
    requires \separated(position,angle,cost);
    requires \separated(position,w) && \separated(position,m) && \separated(position,target);
    requires \separated(position,o) && \separated(position,q+(0..15));
    requires \separated(angle,w) && \separated(angle,m) && \separated(angle,target);
    requires \separated(angle,o) && \separated(angle,q+(0..15));
    requires \separated(cost,w) && \separated(cost,m) && \separated(cost,target);
    requires \separated(cost,o) && \separated(cost,q+(0..15));
    requires \separated(w,m) && \separated(w,target) && \separated(w,o);
    requires \separated(q+(0..15),w->links+(0..15),&w->end,
        w->axes[0..15]+(0..2),w->origins[0..15]+(0..2),w->error+(0..5));
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(q+(..),&__fc_errno);
    requires \separated(position,angle,cost,&__fc_errno);
    terminates \true;
    exits \false;
    assigns w->links[0..m->count-1],w->end,((double *)w->axes)[0..3*m->count-1],
        ((double *)w->origins)[0..3*m->count-1],w->error[0..5],*position,*angle,*cost;
    ensures \result == 0 || \result == 1;
    ensures evaluate_end_init: \initialized(w->end.r+(0..8)) && \initialized(w->end.p+(0..2));
    ensures \result == 1 ==> \initialized(position) && \initialized(angle) && \initialized(cost);
    ensures \result == 1 ==> \initialized(w->error+(0..5));
    ensures \result == 1 ==> \is_finite(*cost) && 0 <= *cost;
    ensures \result == 1 ==> \is_finite(*position) && 0 <= *position;
    ensures \result == 1 ==> \is_finite(*angle) && 0 <= *angle;
    ensures evaluate_bounded: \result == 1 ==> *position <= 2e50 && *angle <= 2e30;
    ensures evaluate_linear_inputs: \result == 1 ==> search_linear_inputs(w,m->count);
    ensures evaluate_traced: \result == 1 ==> fk_endpoint_trace(m,q,&w->end);
    ensures evaluate_cache: \result == 1 ==> \initialized(&w->end) &&
        fk_cache_initialized(w,m->count);
*/
static int evaluate(const nc_model *m, const nc_pose *target, const double *q,
                    const nc_ik_options *o, nc_ik_workspace *w, double *position, double *angle,
                    double *cost) {
    /*@ ghost const uint32_t n = m->count; */
    const double tx = target->p[0], ty = target->p[1], tz = target->p[2];
    const double weight = o->position_only ? 0.0 : o->orientation_scale * o->orientation_scale;
    const nc_pose goal = *target;
    double rot[3], e0 = 0.0, e1 = 0.0, e2 = 0.0, r0 = 0.0, r1 = 0.0, r2 = 0.0;
    int valid = 0;
    evaluate_forward(m, q, w);
    /*@ ghost Forwarded: ; */
    /*@ ghost evaluate_members_end(w); */
    /*@ ghost evaluate_members_cache(w, n); */
    /*@ ghost evaluate_vectors(w, n); */
    /*@ ghost evaluate_members(w, n); */
    if (!rotation_error(&goal, &w->end, rot))
        return 0;
    /*@ assert evaluate_rotated_model: solve_model_frame{Forwarded,Here}((nc_model *)m); */
    /*@ assert evaluate_rotated_cache: \initialized(&w->end) && fk_cache_initialized(w,n); */
    r0 = rot[0];
    r1 = rot[1];
    r2 = rot[2];
    e0 = tx - w->end.p[0];
    e1 = ty - w->end.p[1];
    e2 = tz - w->end.p[2];
    /*@ ghost Stored: ; */
    evaluate_errors(w, e0, e1, e2, r0, r1, r2) /*@ ghost (n, m) */;
    /*@ assert evaluate_errors_call: solve_model_frame{Stored,Here}((nc_model *)m); */
    /*@ assert evaluate_errors_model: solve_model_frame{Forwarded,Here}((nc_model *)m); */
    valid = evaluate_cost(w, r0, r1, r2, weight, position, angle, cost) /*@ ghost (n) */;
    /* The trace reads only the model, q and w->end, which nothing after the
     * forward pass writes; these restate that for the retarget lemma. */
    /*@ assert evaluate_traced_model: solve_model_frame{Forwarded,Here}((nc_model *)m); */
    /*@ assert evaluate_traced_ints: m->count == \at(m->count,Forwarded) &&
            (\forall integer j; 0 <= j < 16 ==>
              m->joints[j].kind == \at(m->joints[j].kind,Forwarded)); */
    /*@ assert evaluate_traced_q: \forall integer j; 0 <= j < \at(m->count,Forwarded) ==>
            \at((real)q[j],Forwarded) == (real)q[j]; */
    /*@ assert evaluate_traced_inputs:
            solve_trace_inputs{Forwarded,Here}((nc_model *)m,(double *)q,(double *)q); */
    /*@ assert evaluate_traced_end: pose_real_equal{Forwarded,Here}(&w->end); */
    /*@ ghost evaluate_whole_end(w); */
    return valid;
}

/*@ requires \is_finite(a) && \is_finite(b) && \is_finite(c) && \is_finite(d);
    requires -1e31 <= a <= 1e31 && -1e31 <= c <= 1e31;
    requires -1e70 <= b <= 1e70 && -1e70 <= d <= 1e70;
    terminates \true; exits \false;
    assigns \nothing;
    ensures component_finite: \is_finite(\result) && -2.1e101 <= \result <= 2.1e101;
    ensures component_offset: \abs(a) <= 1e30 && \abs(c) <= 1e30 &&
        \abs(b) <= 2.1e30 && \abs(d) <= 2.1e30 ==> -4.3e60 <= \result <= 4.3e60;
    ensures component_rotation: \abs(a) <= 1e6 && \abs(c) <= 1e6 &&
        \abs(b) <= 1e30 && \abs(d) <= 1e30 ==> -2.1e36 <= \result <= 2.1e36;
    ensures component_curl: \abs(a) <= 1e6 && \abs(c) <= 1e6 &&
        \abs(b) <= 2.1e36 && \abs(d) <= 2.1e36 ==> -4.3e42 <= \result <= 4.3e42;
    ensures component_velocity: \abs(a) <= 1e30 && \abs(c) <= 1e30 &&
        \abs(b) <= 4.4e60 && \abs(d) <= 4.4e60 ==> -8.9e90 <= \result <= 8.9e90;
*/
static double search_cross_component(double a, double b, double c, double d) {
    const double ab = a * b, cd = c * d;
    /*@ assert component_ab: \abs((real)ab - (real)a*b) <= 1.12e-16 * \abs((real)a*b) + 1e-323; */
    /*@ assert component_cd: \abs((real)cd - (real)c*d) <= 1.12e-16 * \abs((real)c*d) + 1e-323; */
    const double result = ab - cd;
    /*@ assert component_difference: \abs((real)result - ((real)ab - cd)) <=
            1.12e-16 * \abs((real)ab - cd) + 1e-323; */
    return result;
}

/* The arithmetic of nc_cross, with the operand ranges the solver's linear
 * model needs. nc_cross itself only accepts operands up to 3e30. */
/*@ requires \valid_read(a+(0..2)) && \valid_read(b+(0..2)) && \valid(out+(0..2));
    requires \initialized(a+(0..2)) && \initialized(b+(0..2));
    requires \separated(out+(0..2),a+(0..2)) && \separated(out+(0..2),b+(0..2));
    requires \forall integer k; 0 <= k < 3 ==> \is_finite(a[k]) && -1e31 <= a[k] <= 1e31;
    requires \forall integer k; 0 <= k < 3 ==> \is_finite(b[k]) && -1e70 <= b[k] <= 1e70;
    terminates \true; exits \false;
    assigns out[0..2];
    ensures search_cross_initialized: \initialized(out+(0..2));
    ensures search_cross_finite: \forall integer k; 0 <= k < 3 ==>
        \is_finite(out[k]) && -2.1e101 <= out[k] <= 2.1e101;
    ensures search_cross_offset: \old(\forall integer k; 0 <= k < 3 ==>
        -1e30 <= a[k] <= 1e30 && -2.1e30 <= b[k] <= 2.1e30) ==>
        \forall integer k; 0 <= k < 3 ==> -4.3e60 <= out[k] <= 4.3e60;
    ensures search_cross_rotation: \old(\forall integer k; 0 <= k < 3 ==>
        -1e6 <= a[k] <= 1e6 && -1e30 <= b[k] <= 1e30) ==>
        \forall integer k; 0 <= k < 3 ==> -2.1e36 <= out[k] <= 2.1e36;
    ensures search_cross_curl: \old(\forall integer k; 0 <= k < 3 ==>
        -1e6 <= a[k] <= 1e6 && -2.1e36 <= b[k] <= 2.1e36) ==>
        \forall integer k; 0 <= k < 3 ==> -4.3e42 <= out[k] <= 4.3e42;
    ensures search_cross_velocity: \old(\forall integer k; 0 <= k < 3 ==>
        -1e30 <= a[k] <= 1e30 && -4.4e60 <= b[k] <= 4.4e60) ==>
        \forall integer k; 0 <= k < 3 ==> -8.9e90 <= out[k] <= 8.9e90;
*/
static void search_cross(const double a[3], const double b[3], double out[3]) {
    double x = 0.0, y = 0.0, z = 0.0;
    x = search_cross_component(a[1], b[2], a[2], b[1]);
    y = search_cross_component(a[2], b[0], a[0], b[2]);
    z = search_cross_component(a[0], b[1], a[1], b[0]);
    out[0] = x;
    out[1] = y;
    out[2] = z;
}

/* The tangent is only checked, never trusted: a value that is not finite or
 * too small in magnitude falls back to the small-angle coefficient. */
/*@ requires \is_finite(theta) && 0.0 <= theta <= 2e6;
    terminates \true; exits \false;
    assigns \nothing;
    ensures search_coefficient: \is_finite(\result) && -3.001e8 <= \result <= 3.001e8;
*/
static double linearize_coefficient(double theta) {
    double a = 1.0 / 12.0;
    if (theta > 1e-4) {
        double tangent = 0.0;
        tangent = tan(0.5 * theta);
        if (isfinite(tangent) && fabs(tangent) >= 0.25 * theta) {
            const double half = 0.5 * theta;
            /*@ assert coefficient_real: \abs((real)half / tangent) <= 2.000001; */
            const double ratio = half / tangent;
            /*@ assert coefficient_ratio: -2.000001 <= ratio <= 2.000001; */
            const double numerator = 1.0 - ratio, square = theta * theta;
            /*@ assert coefficient_square: 9.9999e-9 <= square; */
            a = numerator / square;
        }
    }
    return a;
}

/*@ requires \is_finite(scale) && 0.0 <= scale <= 1e6;
    requires \is_finite(axis) && -1e30 <= axis <= 1e30;
    requires \is_finite(c) && -2.1e36 <= c <= 2.1e36;
    requires \is_finite(cc) && -4.3e42 <= cc <= 4.3e42;
    requires \is_finite(a) && -3.001e8 <= a <= 3.001e8;
    terminates \true; exits \false;
    assigns \nothing;
    ensures rotation_entry: \is_finite(\result) && -4.4e60 <= \result <= 4.4e60;
*/
static double linearize_rotation_entry(double scale, double axis, double c, double cc, double a) {
    return scale * (axis + 0.5 * c + a * cc);
}

/* Writes only, after every read: the column's inputs are in the same
 * workspace, and WP need not carry them across these stores. */
/*@ requires \valid_read(m) && \valid_read(o) && \valid(w) && \separated(w,m) && \separated(w,o);
    requires i < m->count <= 16;
    requires search_jacobian_bounded(w,i) && search_box_bounded(w,i);
    requires search_linear_inputs(w,m->count) && search_column_inputs(m,o,w,m->count);
    requires \is_finite(j0) && -4.4e60 <= j0 <= 4.4e60 && \is_finite(j1) && -4.4e60 <= j1 <= 4.4e60;
    requires \is_finite(j2) && -4.4e60 <= j2 <= 4.4e60 && \is_finite(j3) && -4.4e60 <= j3 <= 4.4e60;
    requires \is_finite(j4) && -4.4e60 <= j4 <= 4.4e60 && \is_finite(j5) && -4.4e60 <= j5 <= 4.4e60;
    requires \is_finite(low) && -1e6 <= low <= 0.0 && \is_finite(high) && 0.0 <= high <= 1e6;
    terminates \true; exits \false;
    assigns w->jacobian[0..5][i],w->low[i],w->high[i];
    ensures store_column: search_jacobian_bounded(w,i+1);
    ensures store_box: search_box_bounded(w,i+1);
    ensures store_kept: search_linear_inputs(w,m->count) && search_column_inputs(m,o,w,m->count);
*/
static void linearize_store(nc_ik_workspace *w, uint32_t i, double j0, double j1, double j2,
                            double j3, double j4, double j5, double low,
                            double high) /*@ ghost (const nc_model *m, const nc_ik_options *o) */ {
    w->jacobian[0][i] = j0;
    w->jacobian[1][i] = j1;
    w->jacobian[2][i] = j2;
    w->jacobian[3][i] = j3;
    w->jacobian[4][i] = j4;
    w->jacobian[5][i] = j5;
    w->low[i] = low;
    w->high[i] = high;
}

/*@ requires \valid_read(m) && \valid_read(o) && \valid(w) && \separated(w,m) && \separated(w,o);
    requires i < m->count <= 16;
    requires \is_finite(scale) && 0.0 <= scale <= 1e6;
    requires \is_finite(a) && -3.001e8 <= a <= 3.001e8;
    requires search_jacobian_bounded(w,i) && search_box_bounded(w,i);
    requires search_linear_inputs(w,m->count) && search_column_inputs(m,o,w,m->count);
    terminates \true; exits \false;
    assigns w->jacobian[0..5][i],w->low[i],w->high[i];
    ensures column_bounded: search_jacobian_bounded(w,i+1);
    ensures column_box: search_box_bounded(w,i+1);
    ensures column_kept: search_linear_inputs(w,m->count) && search_column_inputs(m,o,w,m->count);
*/
static void linearize_column(const nc_model *m, const nc_ik_options *o, nc_ik_workspace *w,
                             uint32_t i, double scale, double a) {
    const double d0 = w->end.p[0] - w->origins[i][0], d1 = w->end.p[1] - w->origins[i][1],
                 d2 = w->end.p[2] - w->origins[i][2];
    const double x0 = w->axes[i][0], x1 = w->axes[i][1], x2 = w->axes[i][2];
    double j0 = x0, j1 = x1, j2 = x2, j3 = 0.0, j4 = 0.0, j5 = 0.0;
    double low = 0.0, high = 0.0;
    if (m->joints[i].kind == NC_REVOLUTE) {
        const double e0 = w->error[3], e1 = w->error[4], e2 = w->error[5];
        double c0 = 0.0, c1 = 0.0, c2 = 0.0, cc0 = 0.0, cc1 = 0.0, cc2 = 0.0;
        j0 = search_cross_component(x1, d2, x2, d1);
        j1 = search_cross_component(x2, d0, x0, d2);
        j2 = search_cross_component(x0, d1, x1, d0);
        c0 = search_cross_component(e1, x2, e2, x1);
        c1 = search_cross_component(e2, x0, e0, x2);
        c2 = search_cross_component(e0, x1, e1, x0);
        cc0 = search_cross_component(e1, c2, e2, c1);
        cc1 = search_cross_component(e2, c0, e0, c2);
        cc2 = search_cross_component(e0, c1, e1, c0);
        j3 = linearize_rotation_entry(scale, x0, c0, cc0, a);
        j4 = linearize_rotation_entry(scale, x1, c1, cc1, a);
        j5 = linearize_rotation_entry(scale, x2, c2, cc2, a);
    }
    low = fmax(m->joints[i].lower - w->q[i], -o->max_step[i]);
    high = fmin(m->joints[i].upper - w->q[i], o->max_step[i]);
    linearize_store(w, i, j0, j1, j2, j3, j4, j5, low, high) /*@ ghost (m, o) */;
}

/*@ requires i < n <= 16 && \valid(w);
    requires \is_finite(scale) && 0.0 <= scale <= 1e6;
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    requires search_jacobian_bounded(w,n) && search_box_bounded(w,n);
    requires search_linear_inputs(w,n) && search_rows_bounded(w,i,n);
    terminates \true; exits \false;
    assigns w->rhs[i],w->h[i][0..n-1];
    ensures row_bounded: search_rows_bounded(w,i+1,n);
    ensures row_kept: search_jacobian_bounded(w,n) && search_box_bounded(w,n) &&
        search_linear_inputs(w,n);
*/
static void linearize_row(uint32_t n, nc_ik_workspace *w, uint32_t i, double scale,
                          double damping) {
    uint32_t j, k;
    double rhs = 0.0, row[NC_IK_MAX_DOF];
    /*@ loop invariant 0 <= k <= 6;
        loop invariant \is_finite(rhs) && -k*4.5e90 <= rhs <= k*4.5e90;
        loop assigns k,rhs;
        loop variant 6-k; */
    for (k = 0; k < 6; k++)
        rhs += w->jacobian[k][i] * w->error[k] * (k < 3 ? 1.0 : scale);
    /*@ loop invariant 0 <= j <= n;
        loop invariant row_prefix: \forall integer c; 0 <= c < j ==> \initialized(&row[c]) &&
            \is_finite(row[c]) && -1.2e122 <= row[c] <= 1.2e122;
        loop invariant row_inputs: search_jacobian_bounded(w,n) && search_box_bounded(w,n) &&
            search_linear_inputs(w,n) && search_rows_bounded(w,i,n);
        loop assigns j,k,row[0..n-1];
        loop variant n-j; */
    for (j = 0; j < n; j++) {
        double value = (i == j) ? damping : 0.0;
        /*@ loop invariant 0 <= k <= 6;
            loop invariant \is_finite(value) && -k*1.94e121 <= value <= 1e12 + k*1.94e121;
            loop assigns k,value;
            loop variant 6-k; */
        for (k = 0; k < 6; k++)
            value += w->jacobian[k][i] * w->jacobian[k][j];
        row[j] = value;
    }
    /*@ loop invariant 0 <= j <= n;
        loop invariant row_stored: \forall integer c; 0 <= c < j ==>
            \initialized(&w->h[i][c]) && \is_finite(w->h[i][c]) &&
            -1.2e122 <= w->h[i][c] <= 1.2e122;
        loop invariant row_store_inputs: search_jacobian_bounded(w,n) &&
            search_box_bounded(w,n) && search_linear_inputs(w,n) && search_rows_bounded(w,i,n);
        loop assigns j,w->h[i][0..n-1];
        loop variant n-j; */
    for (j = 0; j < n; j++)
        w->h[i][j] = row[j];
    w->rhs[i] = rhs;
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(o) && control_options_init(o,m->count) && control_options_quality(o,m->count);
    requires \valid(w) && \separated(w,m) && \separated(w,o);
    requires \separated(m+(..),&__fc_errno) && \separated(o+(..),&__fc_errno);
    requires \separated(w+(..),&__fc_errno);
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    requires \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires search_linear_inputs(w,m->count);
    terminates \true; exits \false;
    assigns ((double *)w->jacobian)[0..95],w->low[0..15],w->high[0..15],w->rhs[0..15],
        ((double *)w->h)[0..255];
    ensures search_linear_jacobian: search_jacobian_bounded(w,m->count);
    ensures search_linear_system: search_system_bounded(w,m->count);
    ensures search_linear_box: search_box_bounded(w,m->count);
*/
static void linearize(const nc_model *m, const nc_ik_options *o, nc_ik_workspace *w,
                      double damping) {
    uint32_t i;
    const uint32_t n = m->count;
    const double scale = o->position_only ? 0.0 : o->orientation_scale;
    double theta = 0.0, a = 0.0;
    theta = nc_norm(w->error + 3);
    /*@ assert search_theta: \is_finite(theta) && 0.0 <= theta <= 2e6; */
    a = linearize_coefficient(theta);
    /*@ assert search_columns_ready: n <= 16 && search_column_inputs(m,o,w,n); */
    /*@ loop invariant 0 <= i <= n;
        loop invariant search_columns: search_jacobian_bounded(w,i) && search_box_bounded(w,i);
        loop invariant search_inputs_kept: search_linear_inputs(w,n) &&
            search_column_inputs(m,o,w,n);
        loop assigns i,w->jacobian[0..5][0..n-1],w->low[0..n-1],w->high[0..n-1];
        loop variant n-i; */
    for (i = 0; i < n; i++)
        linearize_column(m, o, w, i, scale, a);
    /*@ loop invariant 0 <= i <= n;
        loop invariant search_rows: search_rows_bounded(w,i,n);
        loop invariant search_rows_kept: search_jacobian_bounded(w,n) &&
            search_box_bounded(w,n) && search_linear_inputs(w,n);
        loop assigns i,w->rhs[0..n-1],w->h[0..n-1][0..n-1];
        loop variant n-i; */
    for (i = 0; i < n; i++)
        linearize_row(n, w, i, scale, damping);
}

/*@ requires n <= 16;
    requires o == \null || \valid_read(o);
    requires o == \null || (\initialized(&o->max_iterations) &&
        \initialized(&o->position_tolerance) && \initialized(&o->angle_tolerance) &&
        \initialized(&o->orientation_scale) && \initialized(&o->damping) &&
        \initialized(&o->position_only) && \initialized(o->max_step+(0..n-1)));
    terminates \true; exits \false;
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures (\result == 1) <==> (o != \null &&
        1 <= o->max_iterations <= NC_IK_MAX_ITERATIONS &&
        \is_finite(o->position_tolerance) && 0.0 < o->position_tolerance <= 1.0 &&
        \is_finite(o->angle_tolerance) && 0.0 < o->angle_tolerance <= (double)3.141592653589794 &&
        \is_finite(o->orientation_scale) && 0.0 < o->orientation_scale <= 1e6 &&
        \is_finite(o->damping) && (double)1e-12 <= o->damping <= 1e12 &&
        (o->position_only == 0 || o->position_only == 1) &&
        (\forall integer j; 0 <= j < n ==>
            \is_finite(o->max_step[j]) && 0.0 < o->max_step[j] <= 1e6));
*/
static int options_valid(const nc_ik_options *o, uint32_t n) {
    uint32_t i;
    if (!o || o->max_iterations == 0 || o->max_iterations > NC_IK_MAX_ITERATIONS ||
        !(o->position_tolerance > 0.0 && o->position_tolerance <= 1.0) ||
        !(o->angle_tolerance > 0.0 && o->angle_tolerance <= 3.141592653589794) ||
        !(o->orientation_scale > 0.0 && o->orientation_scale <= 1e6) ||
        !(o->damping >= 1e-12 && o->damping <= 1e12) ||
        (o->position_only != 0 && o->position_only != 1))
        return 0;
    /*@ loop invariant 0 <= i <= n;
        loop invariant \forall integer j; 0 <= j < i ==>
            \is_finite(o->max_step[j]) && 0.0 < o->max_step[j] <= 1e6;
        loop assigns i;
        loop variant n-i; */
    for (i = 0; i < n; i++)
        if (!(o->max_step[i] > 0.0 && o->max_step[i] <= 1e6))
            return 0;
    return 1;
}

/*@ requires \is_finite(sum) && \is_finite(value);
    requires 0.0 <= sum <= 7e200 && -1e100 <= value <= 1e100;
    terminates \true; exits \false;
    assigns \nothing;
    ensures \is_finite(\result);
    ensures 0.0 <= \result <= (real)sum+1.1e200;
    ensures \result == (double)((real)sum+(double)((real)value*value));
*/
static inline double damped_square_add(double sum, double value) {
    const double squared = value * value;
    /*@ assert \is_finite(squared) && 0.0 <= squared <= 1.01e200; */
    const double result = sum + squared;
    /*@ assert result_increment_bound: result <= (real)sum+1.1e200; */
    return result;
}

/*@ logic double redamp_prefix{L}(nc_ik_workspace *w, integer i, double damping, integer k) =
        k == 0 ? damping :
        k == 1 ? (double)((real)(damping) + (double)((real)w->jacobian[0][i]*w->jacobian[0][i])) :
        k == 2 ? (double)((real)((double)((real)(damping) + (double)((real)w->jacobian[0][i]*w->jacobian[0][i]))) + (double)((real)w->jacobian[1][i]*w->jacobian[1][i])) :
        k == 3 ? (double)((real)((double)((real)((double)((real)(damping) + (double)((real)w->jacobian[0][i]*w->jacobian[0][i]))) + (double)((real)w->jacobian[1][i]*w->jacobian[1][i]))) + (double)((real)w->jacobian[2][i]*w->jacobian[2][i])) :
        k == 4 ? (double)((real)((double)((real)((double)((real)((double)((real)(damping) + (double)((real)w->jacobian[0][i]*w->jacobian[0][i]))) + (double)((real)w->jacobian[1][i]*w->jacobian[1][i]))) + (double)((real)w->jacobian[2][i]*w->jacobian[2][i]))) + (double)((real)w->jacobian[3][i]*w->jacobian[3][i])) :
        k == 5 ? (double)((real)((double)((real)((double)((real)((double)((real)((double)((real)(damping) + (double)((real)w->jacobian[0][i]*w->jacobian[0][i]))) + (double)((real)w->jacobian[1][i]*w->jacobian[1][i]))) + (double)((real)w->jacobian[2][i]*w->jacobian[2][i]))) + (double)((real)w->jacobian[3][i]*w->jacobian[3][i]))) + (double)((real)w->jacobian[4][i]*w->jacobian[4][i])) :
        (double)((real)((double)((real)((double)((real)((double)((real)((double)((real)((double)((real)(damping) + (double)((real)w->jacobian[0][i]*w->jacobian[0][i]))) + (double)((real)w->jacobian[1][i]*w->jacobian[1][i]))) + (double)((real)w->jacobian[2][i]*w->jacobian[2][i]))) + (double)((real)w->jacobian[3][i]*w->jacobian[3][i]))) + (double)((real)w->jacobian[4][i]*w->jacobian[4][i]))) + (double)((real)w->jacobian[5][i]*w->jacobian[5][i]));
*/

/*@ requires count <= 16 && \valid(w);
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    requires \forall integer k,i; 0 <= k < 6 && 0 <= i < count ==> \initialized(&w->jacobian[k][i]);
    requires \forall integer k,i; 0 <= k < 6 && 0 <= i < count ==>
        \is_finite(w->jacobian[k][i]) && -1e100 <= w->jacobian[k][i] <= 1e100;
    requires redamp_initialized: \forall integer r,c; 0 <= r < count && 0 <= c < count ==>
        \initialized(&w->h[r][c]);
    terminates \true; exits \false;
    assigns w->h[0..count-1][0..count-1];
    ensures \forall integer i; 0 <= i < count ==>
        \initialized(&w->h[i][i]) && \is_finite(w->h[i][i]) &&
        0.0 <= w->h[i][i] <= 7e200 &&
        w->h[i][i] == redamp_prefix{Pre}(w,i,damping,6);
    ensures \forall integer i,j; 0 <= i < count && 0 <= j < count && i != j ==>
        w->h[i][j] == \old(w->h[i][j]) &&
        (\old(\initialized(&w->h[i][j])) ==> \initialized(&w->h[i][j])) &&
        (\old(\is_finite(w->h[i][j])) ==> \is_finite(w->h[i][j]));
    ensures redamp_all_initialized: \forall integer r,c; 0 <= r < count && 0 <= c < count ==>
        \initialized(&w->h[r][c]);
*/
static void redamp(uint32_t count, nc_ik_workspace *w, double damping) {
    uint32_t i, k;
    /*@ loop invariant 0 <= i <= count;
        loop invariant \forall integer r,c; 0 <= r < 6 && 0 <= c < count ==> \initialized(&w->jacobian[r][c]);
        loop invariant \forall integer r,c; 0 <= r < 6 && 0 <= c < count ==>
            \is_finite(w->jacobian[r][c]) && -1e100 <= w->jacobian[r][c] <= 1e100 &&
            w->jacobian[r][c] == \at(w->jacobian[r][c],Pre);
        loop invariant \forall integer j; 0 <= j < i ==>
            \initialized(&w->h[j][j]) && \is_finite(w->h[j][j]) && 0.0 <= w->h[j][j] <= 7e200 &&
            w->h[j][j] == redamp_prefix{Pre}(w,j,damping,6);
        loop invariant \forall integer r,c; 0 <= r < count && 0 <= c < count && r != c ==>
            w->h[r][c] == \at(w->h[r][c],Pre) &&
            (\at(\initialized(&w->h[r][c]),Pre) ==> \initialized(&w->h[r][c])) &&
            (\at(\is_finite(w->h[r][c]),Pre) ==> \is_finite(w->h[r][c]));
        loop assigns i,k,w->h[0..count-1][0..count-1];
        loop variant count-i;
    */
    for (i = 0; i < count; i++) {
        /*@ assert column_separation: \forall integer r; 0 <= r < 6 ==> &w->h[i][i] != &w->jacobian[r][i]; */
        /*@ assert column_finite: \forall integer r; 0 <= r < 6 ==> \is_finite(w->jacobian[r][i]); */
        /*@ assert column_bound: \forall integer r; 0 <= r < 6 ==> -1e100 <= w->jacobian[r][i] <= 1e100; */
        w->h[i][i] = damping;
        /*@ loop invariant 0 <= k <= 6;
            loop invariant \forall integer r; 0 <= r < 6 ==> \initialized(&w->jacobian[r][i]);
            loop invariant \forall integer r; 0 <= r < 6 ==> \is_finite(w->jacobian[r][i]);
            loop invariant \forall integer r; 0 <= r < 6 ==> -1e100 <= w->jacobian[r][i] <= 1e100;
            loop invariant \forall integer r; 0 <= r < 6 ==> w->jacobian[r][i] == \at(w->jacobian[r][\at(i,Here)],Pre);
            loop invariant \initialized(&w->h[i][i]) && \is_finite(w->h[i][i]);
            loop invariant 0.0 <= w->h[i][i] <= 1e12 + k*1.1e200;
            loop invariant w->h[i][i] == redamp_prefix{Pre}(w,i,damping,k);
            loop assigns k,w->h[i][i];
            loop variant 6-k;
        */
        for (k = 0; k < 6; k++) {
            /*@ assert \initialized(&w->jacobian[k][i]) && \is_finite(w->jacobian[k][i]); */
            /*@ assert jacobian_component_bound: -1e100 <= w->jacobian[k][i] <= 1e100; */
            /*@ assert prefix_successor: redamp_prefix{Pre}(w,i,damping,k+1) ==
                (double)((real)redamp_prefix{Pre}(w,i,damping,k)+(double)((real)w->jacobian[k][i]*w->jacobian[k][i])); */
            double next = 0.0;
            next = damped_square_add(w->h[i][i], w->jacobian[k][i]);
            w->h[i][i] = next;
        }
    }
}

/* Analytic objective-curvature experiment, independent implementation.
 * Objective: 1/2 ||p_target-p(q)||^2 + scale^2/2 ||Log(R_target R(q)^T)||^2.
 * For i <= j, the axis and origin of joint i do not depend on q_j.
 * Thus d(J_position_i)/dq_j = axis_i x J_position_j for a revolute i,
 * and zero for a prismatic i. The orientation gradient is -scale^2 r.axis_i,
 * whose derivative uses the existing SO(3) right-Jacobian inverse.
 * The formula concerns the smooth principal-log branch. Existing computed
 * Jacobian approximations and IEEE error still need quantitative proofs.
 * This model may be indefinite; it is not a certified convex-QP Hessian. */
/*@ predicate search_hessian_bounded{L}(nc_ik_workspace *w, integer n) =
        \forall integer r,c; 0 <= r < n && 0 <= c < n ==> \initialized(&w->h[r][c]) &&
            \is_finite(w->h[r][c]) && -1.2e122 <= w->h[r][c] <= 1.2e122;
    predicate search_diagonal_bounded{L}(double *diagonal, integer n) =
        \forall integer r; 0 <= r < n ==> \initialized(&diagonal[r]) &&
            \is_finite(diagonal[r]) && -1.2e122 <= diagonal[r] <= 1.2e122;
*/
/*@ requires \is_finite(value) && -7.62e121 <= value <= 7.62e121;
    requires \is_finite(error) && -1.0000001e30 <= error <= 1.0000001e30;
    requires \is_finite(derivative) && -8.9e90 <= derivative <= 8.9e90;
    requires \is_finite(scale) && 0.0 <= scale <= 1e6;
    requires \is_finite(axis) && -1e30 <= axis <= 1e30;
    requires \is_finite(jacobian) && -4.4e60 <= jacobian <= 4.4e60;
    terminates \true; exits \false;
    assigns \nothing;
    ensures objective_step: \is_finite(\result) &&
        \abs(\result) <= \abs(value) + 9e120;
*/
static double objective_term(double value, double error, double derivative, double scale,
                             double axis, double jacobian) {
    const double reduced = value - error * derivative;
    return reduced + scale * axis * jacobian;
}

/*@ requires \valid_read(m) && \valid_read(w) && \separated(w,m);
    requires i <= j < m->count && j < 16 && \initialized(&m->joints[i].kind);
    requires \is_finite(scale) && 0.0 <= scale <= 1e6;
    requires search_linear_inputs(w,m->count) && search_jacobian_bounded(w,m->count);
    terminates \true; exits \false;
    assigns \nothing;
    ensures objective_value: \is_finite(\result) && -8.6e121 <= \result <= 8.6e121;
*/
static double objective_entry(const nc_model *m, const nc_ik_workspace *w, uint32_t i, uint32_t j,
                              double scale) {
    double value = 0.0;
    /*@ loop invariant 0 <= k <= 3;
        loop invariant \is_finite(value) && -k*1.94e121 <= value <= k*1.94e121;
        loop assigns k,value;
        loop variant 3-k; */
    for (uint32_t k = 0; k < 3; k++)
        value += w->jacobian[k][i] * w->jacobian[k][j];
    if (m->joints[i].kind == NC_REVOLUTE) {
        double velocity[3], derivative[3];
        /*@ loop invariant 0 <= k <= 3;
            loop invariant \forall integer t; 0 <= t < k ==> \initialized(&velocity[t]) &&
                \is_finite(velocity[t]) && -4.4e60 <= velocity[t] <= 4.4e60;
            loop assigns k,velocity[0..2];
            loop variant 3-k; */
        for (uint32_t k = 0; k < 3; k++)
            velocity[k] = w->jacobian[k][j];
        search_cross(w->axes[i], velocity, derivative);
        /*@ loop invariant 0 <= k <= 3;
            loop invariant \is_finite(value) &&
                -5.82e121 - k*9e120 <= value <= 5.82e121 + k*9e120;
            loop assigns k,value;
            loop variant 3-k; */
        for (uint32_t k = 0; k < 3; k++)
            value = objective_term(value, w->error[k], derivative[k], scale, w->axes[i][k],
                                   w->jacobian[k + 3u][j]);
    }
    return value;
}

/*@ requires i <= j < 16 && \valid(w);
    requires \is_finite(value) && -8.6e121 <= value <= 8.6e121;
    terminates \true; exits \false;
    assigns w->h[i][j],w->h[j][i];
    ensures store_entry: \initialized(&w->h[i][j]) && w->h[i][j] == value &&
        \is_finite(w->h[i][j]) && \initialized(&w->h[j][i]) && w->h[j][i] == value &&
        \is_finite(w->h[j][i]);
*/
static void objective_store(nc_ik_workspace *w, uint32_t i, uint32_t j, double value) {
    w->h[i][j] = value;
    w->h[j][i] = value;
}

/*@ requires i < 16 && \valid(w) && \valid(diagonal) && \separated(diagonal,w);
    requires \initialized(&w->h[i][i]) && \is_finite(w->h[i][i]) &&
        -8.6e121 <= w->h[i][i] <= 8.6e121;
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    terminates \true; exits \false;
    assigns w->h[i][i],*diagonal;
    ensures diagonal_value: \initialized(diagonal) && \is_finite(*diagonal) &&
        -8.6e121 <= *diagonal <= 8.6e121;
    ensures diagonal_damped: \initialized(&w->h[i][i]) && \is_finite(w->h[i][i]) &&
        -1.2e122 <= w->h[i][i] <= 1.2e122;
*/
static void objective_diagonal(nc_ik_workspace *w, uint32_t i, double damping, double *diagonal) {
    *diagonal = w->h[i][i];
    w->h[i][i] = *diagonal + damping;
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(o) && control_options_init(o,m->count) && control_options_quality(o,m->count);
    requires \valid(w) && \valid(diagonal+(0..15));
    requires \separated(w,m) && \separated(w,o) && \separated(diagonal+(0..15),w);
    requires \separated(diagonal+(0..15),m) && \separated(diagonal+(0..15),o);
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    requires search_linear_inputs(w,m->count) && search_jacobian_bounded(w,m->count);
    terminates \true; exits \false;
    assigns w->h[0..m->count-1][0..m->count-1],diagonal[0..m->count-1];
    ensures objective_system: search_hessian_bounded(w,m->count);
    ensures objective_diagonal: search_diagonal_bounded(diagonal,m->count);
*/
static void objective_hessian(const nc_model *m, const nc_ik_options *o, nc_ik_workspace *w,
                              double damping, double diagonal[NC_IK_MAX_DOF]) {
    const uint32_t n = m->count;
    const double scale = o->position_only ? 0.0 : o->orientation_scale;
    /*@ assert objective_count: n <= 16 &&
            \forall integer k; 0 <= k < n ==> \initialized(&m->joints[k].kind); */
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant objective_done: \forall integer r,c; 0 <= r < i && 0 <= c < m->count ==>
            \initialized(&w->h[r][c]) && \is_finite(w->h[r][c]) &&
            -1.2e122 <= w->h[r][c] <= 1.2e122 &&
            \initialized(&w->h[c][r]) && \is_finite(w->h[c][r]) &&
            -1.2e122 <= w->h[c][r] <= 1.2e122;
        loop invariant objective_diagonal_prefix: search_diagonal_bounded(diagonal,i);
        loop invariant objective_inputs: search_linear_inputs(w,m->count) &&
            search_jacobian_bounded(w,m->count);
        loop invariant objective_kinds: \forall integer k; 0 <= k < n ==>
            \initialized(&m->joints[k].kind);
        loop assigns i,w->h[0..m->count-1][0..m->count-1],diagonal[0..m->count-1];
        loop variant m->count-i; */
    for (uint32_t i = 0; i < n; i++) {
        /*@ loop invariant i <= j <= m->count;
            loop invariant objective_row: \forall integer c; i <= c < j ==>
                \initialized(&w->h[i][c]) && \is_finite(w->h[i][c]) &&
                -8.6e121 <= w->h[i][c] <= 8.6e121 &&
                \initialized(&w->h[c][i]) && \is_finite(w->h[c][i]) &&
                -8.6e121 <= w->h[c][i] <= 8.6e121;
            loop invariant objective_kept: \forall integer r,c; 0 <= r < i && 0 <= c < m->count ==>
                \initialized(&w->h[r][c]) && \is_finite(w->h[r][c]) &&
                -1.2e122 <= w->h[r][c] <= 1.2e122 &&
                \initialized(&w->h[c][r]) && \is_finite(w->h[c][r]) &&
                -1.2e122 <= w->h[c][r] <= 1.2e122;
            loop invariant objective_row_inputs: search_linear_inputs(w,m->count) &&
                search_jacobian_bounded(w,m->count);
            loop invariant objective_row_kinds: \forall integer k; 0 <= k < n ==>
                \initialized(&m->joints[k].kind);
            loop assigns j,w->h[0..m->count-1][0..m->count-1];
            loop variant m->count-j; */
        for (uint32_t j = i; j < n; j++) {
            double value = 0.0;
            value = objective_entry(m, w, i, j, scale);
            objective_store(w, i, j, value);
        }
        objective_diagonal(w, i, damping, &diagonal[i]);
    }
}

/*@ requires count <= 16 && \valid(w) && \valid_read(diagonal+(0..15));
    requires \separated(diagonal+(0..15),w);
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    requires search_diagonal_bounded(diagonal,count);
    requires redamp_initialized: \forall integer r,c; 0 <= r < count && 0 <= c < count ==>
        \initialized(&w->h[r][c]);
    terminates \true; exits \false;
    assigns w->h[0..count-1][0..count-1];
    ensures redamp_diagonal: \forall integer r; 0 <= r < count ==>
        \initialized(&w->h[r][r]) && \is_finite(w->h[r][r]) && -1.3e122 <= w->h[r][r] <= 1.3e122;
    ensures redamp_off_diagonal: \forall integer r,c; 0 <= r < count && 0 <= c < count && r != c ==>
        w->h[r][c] == \old(w->h[r][c]) &&
        (\old(\initialized(&w->h[r][c])) ==> \initialized(&w->h[r][c])) &&
        (\old(\is_finite(w->h[r][c])) ==> \is_finite(w->h[r][c]));
    ensures redamp_all_initialized: \forall integer r,c; 0 <= r < count && 0 <= c < count ==>
        \initialized(&w->h[r][c]);
*/
static void objective_redamp(uint32_t count, nc_ik_workspace *w, double damping,
                             const double diagonal[NC_IK_MAX_DOF]) {
    /*@ loop invariant 0 <= i <= count;
        loop invariant \forall integer r; 0 <= r < i ==>
            \initialized(&w->h[r][r]) && \is_finite(w->h[r][r]) && -1.3e122 <= w->h[r][r] <= 1.3e122;
        loop invariant \forall integer r,c; 0 <= r < count && 0 <= c < count && r != c ==>
            w->h[r][c] == \at(w->h[r][c],Pre) &&
            (\at(\initialized(&w->h[r][c]),Pre) ==> \initialized(&w->h[r][c])) &&
            (\at(\is_finite(w->h[r][c]),Pre) ==> \is_finite(w->h[r][c]));
        loop assigns i,w->h[0..count-1][0..count-1];
        loop variant count-i; */
    for (uint32_t i = 0; i < count; i++)
        w->h[i][i] = diagonal[i] + damping;
}

/* Each phase of nc_ik_solve is a helper, so that the outer loop's proof
 * sees one call per phase instead of the havoc of an inner loop. */
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(seed+(0..15)) && \initialized(seed+(0..m->count-1));
    requires \valid(w) && \separated(w,m) && \separated(w,seed+(0..15));
    terminates \true; exits \false;
    assigns w->q[0..15];
    ensures start_status: \result == 0 || \result == 1;
    ensures start_seed: \result == 1 ==> \forall integer j; 0 <= j < m->count ==>
        \is_finite(\old(seed[j]));
    ensures start_limits: \result == 1 ==> \initialized(w->q+(0..m->count-1)) &&
        control_q_limits(m,w->q+0,m->count);
*/
static int solve_start(const nc_model *m, const double seed[NC_IK_MAX_DOF], nc_ik_workspace *w) {
    uint32_t i;
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant start_seed_prefix: \forall integer j; 0 <= j < i ==> \is_finite(\at(seed[j],Pre));
        loop invariant start_prefix: \initialized(w->q+(0..i-1)) && control_q_limits(m,w->q+0,i);
        loop assigns i,w->q[0..15];
        loop variant m->count-i; */
    for (i = 0; i < m->count; i++) {
        double clamped = 0.0;
        if (!isfinite(seed[i]))
            return 0;
        clamped = nc_clamp(seed[i], m->joints[i].lower, m->joints[i].upper);
        w->q[i] = clamped;
    }
    return 1;
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid(out) && \valid_read(q+(0..15)) && \separated(out,q+(0..15));
    requires \separated(out,m);
    requires \initialized(q+(0..m->count-1)) && control_q_limits(m,q,m->count);
    requires control_out_init(out);
    terminates \true; exits \false;
    assigns out->q[0..m->count-1];
    ensures copy_values: \forall integer j; 0 <= j < m->count ==> out->q[j] == q[j];
    ensures copy_limits: control_q_limits(m,out->q+0,m->count);
    ensures copy_initialized: control_out_init(out);
*/
static void solve_copy(const nc_model *m, const double q[NC_IK_MAX_DOF], nc_ik_result *out) {
    uint32_t i;
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant control_out_init(out);
        loop invariant copy_prefix: \forall integer j; 0 <= j < i ==> out->q[j] == q[j];
        loop invariant copy_prefix_limits: control_q_limits(m,out->q+0,i);
        loop assigns i,out->q[0..m->count-1];
        loop variant m->count-i; */
    for (i = 0; i < m->count; i++)
        out->q[i] = q[i];
}

/* The validators' quality predicates imply the acceptance domain: the
 * definitions differ only in the name of the row inner product. */
/*@ ghost
/@ requires \valid_read(pose) && pose_quality(pose);
   terminates \true; exits \false; assigns \nothing;
   ensures solve_pose_bridge: acceptance_pose_domain(pose);
@/
static void solve_pose_domain(const nc_pose *pose) {}
*/
/*@ ghost
/@ requires \valid_read(m) && \initialized(&m->count) && model_quality(m);
   terminates \true; exits \false; assigns \nothing;
   ensures solve_tip_bridge: acceptance_pose_domain(&m->tip);
   ensures solve_joint_bridge: \forall integer k; 0 <= k < m->count ==>
       acceptance_pose_domain(&m->joints[k].origin);
@/
static void solve_model_domain(const nc_model *m) {
    solve_pose_domain(&m->tip);
    /@ loop invariant 0 <= k <= m->count;
       loop invariant \forall integer j; 0 <= j < k ==>
           acceptance_pose_domain(&m->joints[j].origin);
       loop assigns k;
       loop variant m->count-k; @/
    for (uint32_t k = 0; k < m->count; k++) {
        /@ assert solve_joint_quality: joint_quality(&m->joints[k]); @/
        solve_pose_domain(&m->joints[k].origin);
    }
}
*/

/* The reported errors of an open result: evaluate_cost's bounds, which keep
 * the batch's squared residuals finite. */
/*@ predicate solve_out_bounded{L}(nc_ik_result *out) =
        \is_finite(out->position_error) && 0 <= out->position_error <= 2e50 &&
        \is_finite(out->angle_error) && 0 <= out->angle_error <= 2e30;
*/
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \valid_read(w) && \valid(out);
    requires \separated(out,w) && \separated(out,m) && \separated(out,target) &&
        \separated(out,o);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(w+(..),&__fc_errno) && \separated(out+(..),&__fc_errno);
    requires \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires \initialized(w->end.r+(0..8)) && \initialized(w->end.p+(0..2));
    requires converged_traced: fk_endpoint_trace(m,w->q+0,&w->end);
    requires control_out_init(out);
    terminates \true; exits \false;
    assigns out->q[0..m->count-1],(&out->position_error)[0..0],(&out->angle_error)[0..0],
        (&out->status)[0..0];
    ensures converged_status: \result == 0 || \result == 1;
    ensures converged_initialized: control_out_init(out);
    ensures converged_unchanged: \result == 0 ==> out->status == \old(out->status);
    ensures converged_bounded: \result == 0 && \at(solve_out_bounded(out),Pre) ==>
        solve_out_bounded(out);
    ensures converged_result: \result == 1 ==> out->status == NC_IK_CONVERGED &&
        control_q_limits(m,out->q+0,m->count) &&
        (\forall integer j; 0 <= j < m->count ==> out->q[j] == w->q[j]) &&
        \is_finite(out->position_error) && 0 <= out->position_error <= o->position_tolerance &&
        \is_finite(out->angle_error) && 0 <= out->angle_error &&
        (o->position_only == 0 ==> out->angle_error <= o->angle_tolerance);
    ensures converged_pose: \result == 1 ==>
        solve_converged_trace(m,out->q+0,target,out->position_error,out->angle_error);
*/
static int solve_converged(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                           const nc_ik_workspace *w, double position, double angle,
                           nc_ik_result *out) {
    double position_bound = 0.0, angle_bound = 0.0;
    if (!(position <= o->position_tolerance && (o->position_only || angle <= o->angle_tolerance) &&
          nc_configuration_valid(m, w->q)))
        return 0;
    /*@ assert converged_model_init: fk_model_initialized(m,m->count); */
    /*@ ghost solve_pose_domain(target); */
    /*@ ghost solve_model_domain(m); */
    /*@ assert converged_q: \forall integer k; 0 <= k < m->count ==>
            \is_finite(w->q[k]) && -1e6 <= w->q[k] <= 1e6; */
    /* The trace was stated at entry; the bound locals have been written since. */
    /*@ assert converged_bound_kept:
            solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert converged_bound_inputs:
            solve_trace_inputs{Pre,Here}((nc_model *)m,&w->q[0],&w->q[0]); */
    /*@ assert converged_bound_end: pose_real_equal{Pre,Here}(&w->end); */
    /*@ assert converged_bound_traced: fk_endpoint_trace(m,w->q+0,&w->end); */
    /*@ ghost ConvergedBound: ; */
    if (!(nc_pose_error_bound(m, w->q, target, &w->end, &position_bound, &angle_bound) &&
          position_bound <= o->position_tolerance &&
          (o->position_only || angle_bound <= o->angle_tolerance)))
        return 0;
    /*@ assert converged_current: solve_converged_trace{ConvergedBound}(m,&w->q[0],target,
            position_bound,angle_bound); */
    solve_copy(m, w->q, out);
    /*@ assert converged_copied: control_q_limits(m,out->q+0,m->count) &&
            (\forall integer j; 0 <= j < m->count ==> out->q[j] == w->q[j]); */
    /*@ assert converged_copy_source: \forall integer j; 0 <= j < \at(m->count,ConvergedBound) ==>
            \at((real)w->q[j],ConvergedBound) == (real)w->q[j]; */
    /*@ assert converged_copied_q: \forall integer j; 0 <= j < \at(m->count,ConvergedBound) ==>
            \at((real)w->q[j],ConvergedBound) == (real)out->q[j]; */
    out->position_error = position_bound;
    out->angle_error = angle_bound;
    out->status = NC_IK_CONVERGED;
    /*@ assert converged_out_kept: solve_kept{ConvergedBound,Here}((nc_model *)m,
            (nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert converged_out_q: \forall integer j; 0 <= j < \at(m->count,ConvergedBound) ==>
            \at((real)w->q[j],ConvergedBound) == (real)out->q[j]; */
    /*@ assert converged_out_inputs:
            solve_trace_inputs{ConvergedBound,Here}((nc_model *)m,&w->q[0],&out->q[0]); */
    /*@ assert converged_out_target: fk_pose_numeric_equal{ConvergedBound,Here}(target) &&
            fk_pose_numeric_equal{Here,ConvergedBound}(target); */
    /*@ assert converged_out_trace:
            solve_converged_trace(m,out->q+0,target,out->position_error,out->angle_error); */
    return 1;
}

/*@ requires 1 <= n <= 16 && \valid(w) && \valid(guess+(0..15)) &&
        \separated(guess+(0..15),w);
    requires \forall integer j; 0 <= j < n ==> \initialized(&w->low[j]) &&
        \initialized(&w->high[j]) && \initialized(&w->step[j]);
    requires \initialized(guess+(0..15));
    terminates \true; exits \false;
    assigns guess[0..n-1];
    ensures guess_initialized: \initialized(guess+(0..15));
*/
static void solve_guess(uint32_t n, const nc_ik_workspace *w, int guess[NC_IK_MAX_DOF]) {
    uint32_t i;
    /*@ loop invariant 0 <= i <= n;
        loop invariant \initialized(guess+(0..15));
        loop assigns i,guess[0..n-1];
        loop variant n-i; */
    for (i = 0; i < n; i++)
        guess[i] = w->low[i] == w->high[i]    ? 2
                   : w->step[i] == w->low[i]  ? -1
                   : w->step[i] == w->high[i] ? 1
                                              : 0;
}

/*@ requires \is_finite(q) && \is_finite(step) && -1e6 <= q <= 1e6 && -1e6 <= step <= 1e6;
    requires \is_finite(lower) && \is_finite(upper) && lower <= upper;
    terminates \true; exits \false;
    assigns \nothing;
    ensures trial_entry: \is_finite(\result) && lower <= \result <= upper;
*/
static double solve_trial_entry(double q, double step, double lower, double upper) {
    double clamped = 0.0;
    clamped = nc_clamp(q + step, lower, upper);
    return clamped;
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid(w) && \separated(w,m);
    requires \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires search_box_bounded(w,m->count);
    requires search_step_boxed(w,m->count);
    terminates \true; exits \false;
    assigns w->trial[0..m->count-1];
    ensures trial_limits: \initialized(w->trial+(0..m->count-1)) &&
        control_q_limits(m,w->trial+0,m->count);
*/
static void solve_trial(const nc_model *m, nc_ik_workspace *w) {
    uint32_t i;
    /* The operand ranges are proved once, before any store; the loop carries
     * only that q and step are unchanged, which keeps each check small. */
    /*@ assert trial_entry_ranges: \forall integer j; 0 <= j < m->count ==>
            -1e6 <= w->q[j] <= 1e6 && -1e6 <= w->step[j] <= 1e6; */
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant trial_prefix: \initialized(w->trial+(0..i-1)) &&
            control_q_limits(m,w->trial+0,i);
        loop invariant trial_inputs_kept: \forall integer j; 0 <= j < m->count ==>
            w->q[j] == \at(w->q[j],Pre) && w->step[j] == \at(w->step[j],Pre);
        loop assigns i,w->trial[0..m->count-1];
        loop variant m->count-i; */
    for (i = 0; i < m->count; i++) {
        double clamped = 0.0;
        /*@ assert trial_joint: \is_finite(m->joints[i].lower) &&
                \is_finite(m->joints[i].upper) &&
                -1e6 <= m->joints[i].lower <= m->joints[i].upper <= 1e6; */
        /*@ assert trial_operands: -1e6 <= w->q[i] <= 1e6 && -1e6 <= w->step[i] <= 1e6; */
        clamped = solve_trial_entry(w->q[i], w->step[i], m->joints[i].lower, m->joints[i].upper);
        w->trial[i] = clamped;
    }
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid(w) && \separated(w,m);
    requires \initialized(w->trial+(0..m->count-1)) && control_q_limits(m,w->trial+0,m->count);
    terminates \true; exits \false;
    assigns w->q[0..m->count-1];
    ensures take_values: \forall integer j; 0 <= j < m->count ==> w->q[j] == w->trial[j];
    ensures take_limits: \initialized(w->q+(0..m->count-1)) &&
        control_q_limits(m,w->q+0,m->count);
    ensures take_traced: fk_endpoint_trace{Pre}(m,w->trial+0,&w->end) ==>
        fk_endpoint_trace(m,w->q+0,&w->end);
*/
static void solve_take(const nc_model *m, nc_ik_workspace *w) {
    uint32_t i;
    /* The trial values are restated against Pre so that each step only has to
     * see past one store to q, not the loop's havoc of all of q. */
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant take_trial_kept: \forall integer j; 0 <= j < m->count ==>
            w->trial[j] == \at(w->trial[j],Pre);
        loop invariant take_prefix: \initialized(w->q+(0..i-1)) &&
            (\forall integer j; 0 <= j < i ==> w->q[j] == w->trial[j]) &&
            control_q_limits(m,w->q+0,i);
        loop invariant take_model_kept: pose_real_equal{Pre,Here}(&m->tip) &&
            (\forall integer j; 0 <= j < m->count ==>
              pose_real_equal{Pre,Here}(&m->joints[j].origin));
        loop assigns i,w->q[0..m->count-1];
        loop variant m->count-i; */
    for (i = 0; i < m->count; i++) {
        /*@ assert take_prefix_ranges: \forall integer j; 0 <= j < i ==>
              \is_finite(w->q[j]) && m->joints[j].lower <= w->q[j] <= m->joints[j].upper; */
        /*@ assert take_trial_limit: \is_finite(w->trial[i]) &&
              m->joints[i].lower <= w->trial[i] <= m->joints[i].upper; */
        w->q[i] = w->trial[i];
        /*@ assert take_stored: \initialized(&w->q[i]) && w->q[i] == w->trial[i]; */
        /*@ assert take_prefix_kept: \forall integer j; 0 <= j < i ==>
              w->q[j] == \at(w->q[j],LoopCurrent) && w->trial[j] == \at(w->trial[j],LoopCurrent); */
        /*@ assert take_prefix_ranges_kept: \forall integer j; 0 <= j < i ==>
              \is_finite(w->q[j]) && m->joints[j].lower <= w->q[j] <= m->joints[j].upper; */
        /*@ assert take_prefix_values: \forall integer j; 0 <= j <= i ==> w->q[j] == w->trial[j]; */
        /*@ assert take_prefix_limits: control_q_limits(m,w->q+0,i+1); */
        /*@ assert take_model_step: pose_real_equal{LoopCurrent,Here}(&m->tip) &&
              (\forall integer j; 0 <= j < m->count ==>
                pose_real_equal{LoopCurrent,Here}(&m->joints[j].origin)); */
    }
    /* The trial's trace is the new q's: the model and the endpoint are not
     * written here, and q now holds the trial's values. */
    /*@ assert take_trace_model: pose_real_equal{Pre,Here}(&m->tip) &&
            (\forall integer j; 0 <= j < m->count ==>
              pose_real_equal{Pre,Here}(&m->joints[j].origin)); */
    /*@ assert take_trace_inputs: fk_trace_inputs_match{Pre,Here}(m,&w->trial[0],&w->q[0]); */
    /*@ assert take_trace_end: pose_real_equal{Pre,Here}(&w->end); */
}

/* nc_ik_solve rewrites *w and *out on every iteration while its callees read
 * the inputs. The frames state that the inputs' own bytes are unchanged; they
 * are stated over each input's footprint because provers do not instantiate a
 * frame stated as "everything outside *w and *out". */
/*@ requires \valid(out);
    terminates \true; exits \false;
    assigns *out;
    ensures reset_out: control_out_init(out) && out->status == NC_IK_INVALID;
    ensures reset_iterations: out->iterations == 0;
    ensures reset_errors: out->position_error == 0 && out->angle_error == 0;
*/
static void solve_reset(nc_ik_result *out) {
    *out = (nc_ik_result){0};
    out->status = NC_IK_INVALID;
}

/*@ predicate search_reused{L}(nc_ik_workspace *w, integer n) =
        search_jacobian_bounded(w,n) && search_box_bounded(w,n) &&
        (\forall integer r; 0 <= r < n ==> \initialized(&w->rhs[r]) && \is_finite(w->rhs[r])) &&
        (\forall integer r,c; 0 <= r < n && 0 <= c < n ==>
            \initialized(&w->h[r][c]) && \is_finite(w->h[r][c]));
    predicate search_evaluated{L}(nc_ik_workspace *w, integer n, double position,
            double angle, double cost) =
        search_linear_inputs(w,n) &&
        \initialized(w->end.r+(0..8)) && \initialized(w->end.p+(0..2)) &&
        \is_finite(position) && 0 <= position && position <= 2e50 &&
        \is_finite(angle) && 0 <= angle && angle <= 2e30 &&
        \is_finite(cost) && 0 <= cost;
*/
/* The FK trace of the current configuration, and of the trial, with the
 * endpoint that the last evaluation left in w->end. */
/*@ predicate search_traced{L}(nc_model *m, nc_ik_workspace *w) =
        fk_endpoint_trace(m,w->q+0,&w->end);
    predicate search_trial_traced{L}(nc_model *m, nc_ik_workspace *w) =
        fk_endpoint_trace(m,w->trial+0,&w->end);
*/
/*@ check lemma search_traced_kept{A,B}: \forall nc_model *m, nc_ik_workspace *w;
      solve_trace_inputs{A,B}(m,\at(&w->q[0],A),\at(&w->q[0],A)) &&
      pose_real_equal{A,B}(\at(&w->end,A)) && search_traced{A}(m,w) ==>
      search_traced{B}(m,w);
*/
/*@ check lemma search_trial_traced_kept{A,B}: \forall nc_model *m, nc_ik_workspace *w;
      solve_trace_inputs{A,B}(m,\at(&w->trial[0],A),\at(&w->trial[0],A)) &&
      pose_real_equal{A,B}(\at(&w->end,A)) && search_trial_traced{A}(m,w) ==>
      search_trial_traced{B}(m,w);
*/
/* The callees of solve_model assign partial rows of 2-D arrays, which WP
 * states as a nested quantifier that provers do not instantiate when they
 * must show other memory unchanged. These wrappers assign whole members,
 * cast flat, which WP states as one contiguous block. */
/* evaluate, with its footprint widened to whole blocks and its three outputs
 * gathered in one struct: count-sized ranges and single-cell writes leave
 * effects that the phases' frames cannot get past. */
typedef struct {
    double position, angle, cost;
} solve_errors;
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) && control_options_quality(o,m->count);
    requires \valid_read(q+(0..15)) && \initialized(q+(0..m->count-1));
    requires control_q_domain(q,m->count) && \valid(w) && \valid(e);
    requires evaluate_q_limits: control_q_limits(m,q,m->count);
    requires \separated(e,w) && \separated(e,m) && \separated(e,target);
    requires \separated(e,o) && \separated(e,q+(0..15));
    requires \separated(w,m) && \separated(w,target) && \separated(w,o);
    requires \separated(q+(0..15),w->links+(0..15),&w->end,((double *)w->axes)+(0..47),
        ((double *)w->origins)+(0..47),w->error+(0..5));
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(q+(..),&__fc_errno) && \separated(e+(..),&__fc_errno);
    terminates \true;
    exits \false;
    assigns w->links[0..15],w->end,((double *)w->axes)[0..47],((double *)w->origins)[0..47],
        w->error[0..5],*e;
    ensures \result == 0 || \result == 1;
    ensures evaluate_end_init: \initialized(w->end.r+(0..8)) && \initialized(w->end.p+(0..2));
    ensures \result == 1 ==> \initialized(&e->position) && \initialized(&e->angle) &&
        \initialized(&e->cost);
    ensures \result == 1 ==> \initialized(w->error+(0..5));
    ensures \result == 1 ==> \is_finite(e->cost) && 0 <= e->cost;
    ensures \result == 1 ==> \is_finite(e->position) && 0 <= e->position;
    ensures \result == 1 ==> \is_finite(e->angle) && 0 <= e->angle;
    ensures evaluate_bounded: \result == 1 ==> e->position <= 2e50 && e->angle <= 2e30;
    ensures evaluate_linear_inputs: \result == 1 ==> search_linear_inputs(w,m->count);
    ensures evaluate_q_kept: \initialized(q+(0..m->count-1)) && control_q_limits(m,q,m->count);
    ensures evaluate_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures evaluate_traced: \result == 1 ==> fk_endpoint_trace(m,q,&w->end);
    ensures evaluate_cache_ready: \result == 1 ==> \initialized(&w->end) &&
        fk_cache_initialized(w,m->count);
    ensures evaluate_result_frame: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
        \separated(r,w) && \separated(r,e) && \separated(r,m) && control_out_init{Pre}(r) &&
        control_q_limits{Pre}(m,r->q+0,m->count) ==>
        control_out_init(r) && control_q_limits(m,r->q+0,m->count);
    ensures evaluate_bounded_frame: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
        \separated(r,w) && \separated(r,e) && solve_out_bounded{Pre}(r) ==>
        solve_out_bounded(r);
*/
static int solve_evaluate(const nc_model *m, const nc_pose *target, const double *q,
                          const nc_ik_options *o, nc_ik_workspace *w, solve_errors *e) {
    return evaluate(m, target, q, o, w, &e->position, &e->angle, &e->cost);
}

/*@ requires count <= 16 && \valid(w);
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    requires \forall integer k,i; 0 <= k < 6 && 0 <= i < count ==> \initialized(&w->jacobian[k][i]);
    requires \forall integer k,i; 0 <= k < 6 && 0 <= i < count ==>
        \is_finite(w->jacobian[k][i]) && -1e100 <= w->jacobian[k][i] <= 1e100;
    requires redamp_initialized: \forall integer r,c; 0 <= r < count && 0 <= c < count ==>
        \initialized(&w->h[r][c]);
    terminates \true; exits \false;
    assigns ((double *)w->h)[0..255];
    ensures \forall integer i; 0 <= i < count ==>
        \initialized(&w->h[i][i]) && \is_finite(w->h[i][i]) &&
        0.0 <= w->h[i][i] <= 7e200 &&
        w->h[i][i] == redamp_prefix{Pre}(w,i,damping,6);
    ensures \forall integer i,j; 0 <= i < count && 0 <= j < count && i != j ==>
        w->h[i][j] == \old(w->h[i][j]) &&
        (\old(\is_finite(w->h[i][j])) ==> \is_finite(w->h[i][j]));
    ensures redamp_all_initialized: \forall integer r,c; 0 <= r < count && 0 <= c < count ==>
        \initialized(&w->h[r][c]);
*/
static void solve_redamp(uint32_t count, nc_ik_workspace *w, double damping) {
    redamp(count, w, damping);
}

/*@ requires count <= 16 && \valid(w) && \valid_read(diagonal+(0..15));
    requires \separated(diagonal+(0..15),w);
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    requires search_diagonal_bounded(diagonal,count);
    requires redamp_initialized: \forall integer r,c; 0 <= r < count && 0 <= c < count ==>
        \initialized(&w->h[r][c]);
    terminates \true; exits \false;
    assigns ((double *)w->h)[0..255];
    ensures redamp_diagonal: \forall integer r; 0 <= r < count ==>
        \initialized(&w->h[r][r]) && \is_finite(w->h[r][r]) && -1.3e122 <= w->h[r][r] <= 1.3e122;
    ensures redamp_off_diagonal: \forall integer r,c; 0 <= r < count && 0 <= c < count && r != c ==>
        w->h[r][c] == \old(w->h[r][c]) &&
        (\old(\is_finite(w->h[r][c])) ==> \is_finite(w->h[r][c]));
    ensures redamp_all_initialized: \forall integer r,c; 0 <= r < count && 0 <= c < count ==>
        \initialized(&w->h[r][c]);
*/
static void solve_objective_redamp(uint32_t count, nc_ik_workspace *w, double damping,
                                   const double diagonal[NC_IK_MAX_DOF]) {
    objective_redamp(count, w, damping, diagonal);
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(o) && control_options_init(o,m->count) && control_options_quality(o,m->count);
    requires \valid(w) && \separated(w,m) && \separated(w,o);
    requires \separated(m+(..),&__fc_errno) && \separated(o+(..),&__fc_errno);
    requires \separated(w+(..),&__fc_errno);
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    requires \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires search_linear_inputs(w,m->count);
    requires \valid_read(target) && \separated(w,target);
    terminates \true; exits \false;
    assigns ((double *)w->jacobian)[0..95],w->low[0..15],w->high[0..15],w->rhs[0..15],
        ((double *)w->h)[0..255];
    ensures search_linear_jacobian: search_jacobian_bounded(w,m->count);
    ensures search_linear_system: search_system_bounded(w,m->count);
    ensures search_linear_box: search_box_bounded(w,m->count);
    ensures linearize_reused: search_reused(w,m->count);
    ensures linearize_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void solve_linearize(const nc_model *m, const nc_ik_options *o, nc_ik_workspace *w,
                            double damping) /*@ ghost (const nc_pose *target) */ {
    linearize(m, o, w, damping);
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(o) && control_options_init(o,m->count) && control_options_quality(o,m->count);
    requires \valid(w) && \valid(diagonal+(0..15));
    requires \separated(w,m) && \separated(w,o) && \separated(diagonal+(0..15),w);
    requires \separated(diagonal+(0..15),m) && \separated(diagonal+(0..15),o);
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    requires search_linear_inputs(w,m->count) && search_jacobian_bounded(w,m->count);
    requires search_box_bounded(w,m->count) &&
        (\forall integer r; 0 <= r < m->count ==> \initialized(&w->rhs[r]) && \is_finite(w->rhs[r]));
    terminates \true; exits \false;
    assigns ((double *)w->h)[0..255],diagonal[0..15];
    ensures objective_system: search_hessian_bounded(w,m->count);
    ensures objective_diagonal: search_diagonal_bounded(diagonal,m->count);
    ensures hessian_kept: search_box_bounded(w,m->count) && search_jacobian_bounded(w,m->count) &&
        (\forall integer r; 0 <= r < m->count ==> \initialized(&w->rhs[r]) && \is_finite(w->rhs[r]));
    ensures hessian_reused: search_reused(w,m->count);
*/
static void solve_objective_hessian(const nc_model *m, const nc_ik_options *o, nc_ik_workspace *w,
                                    double damping, double diagonal[NC_IK_MAX_DOF]) {
    objective_hessian(m, o, w, damping, diagonal);
}

/* The loop state of nc_ik_solve. It lives in one struct so that each phase
 * below is a call with one assigns clause; inline, the phases' branches
 * multiplied into more paths than the provers could take. */
/* A call's result reaches s through an initialized local: WP does not mark a
 * cell initialized when a result is stored in it directly. The phases write
 * fields only through callees whose assigns are one-element ranges, which WP
 * models as block writes that its havoc tactic can step past; a field store in
 * the phase itself would stay in the memory term as an update it cannot. */
typedef struct {
    solve_errors current, trial;
    double damping, best;
    double diagonal[NC_IK_MAX_DOF];
    int active_guess[NC_IK_MAX_DOF];
    int evaluate_current, reuse_linearization, use_objective;
} solve_state;

/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(s);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o) &&
        \separated(s,w) && \separated(s,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(s+(..),&__fc_errno);
    requires measure_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires measure_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires measure_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    requires measure_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    requires measure_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    requires measure_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires measure_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    requires measure_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    requires measure_best: \is_finite(s->best);
    requires measure_traced: s->evaluate_current == 0 ==> search_traced(m,w);
    terminates \true; exits \false;
    assigns w->links[0..15],w->end,((double *)w->axes)[0..47],((double *)w->origins)[0..47],
        w->error[0..5],s->current;
    ensures measure_status: \result == 0 || \result == 1;
    ensures measure_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures measure_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    ensures measure_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures measure_q: \result == 0 ==> (\initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count));
    ensures measure_init: \result == 0 ==> (\initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective));
    ensures measure_damping: \result == 0 ==> (\is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12);
    ensures measure_flags: \result == 0 ==> ((s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1));
    ensures measure_evaluated: \result == 0 ==> (s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost));
    ensures measure_reused: \result == 0 ==> (s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count));
    ensures measure_diagonal: \result == 0 ==> (s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count));
    ensures measure_best: \result == 0 ==> (\is_finite(s->best));
    ensures measure_evaluated_state: \result == 0 ==> search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    ensures measure_traced_state: \result == 0 ==> search_traced(m,w);
*/
static int solve_measure(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                         nc_ik_workspace *w, nc_ik_result *out, solve_state *s) {
    (void)out;
    if (s->evaluate_current && !solve_evaluate(m, target, w->q, o, w, &s->current))
        return 1;
    return 0;
}

/* solve_converged with the input frame stated, so that solve_finish needs no
 * frame of its own across the call. */
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \valid_read(w) && \valid(out);
    requires \separated(out,w) && \separated(out,m) && \separated(out,target) &&
        \separated(out,o);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(w+(..),&__fc_errno) && \separated(out+(..),&__fc_errno);
    requires \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires \initialized(w->end.r+(0..8)) && \initialized(w->end.p+(0..2));
    requires conclude_traced: search_traced(m,(nc_ik_workspace *)w);
    requires control_out_init(out);
    terminates \true; exits \false;
    assigns out->q[0..m->count-1],(&out->position_error)[0..0],(&out->angle_error)[0..0],
        (&out->status)[0..0];
    ensures converged_status: \result == 0 || \result == 1;
    ensures converged_initialized: control_out_init(out);
    ensures converged_unchanged: \result == 0 ==> out->status == \old(out->status);
    ensures converged_bounded: \result == 0 && \at(solve_out_bounded(out),Pre) ==>
        solve_out_bounded(out);
    ensures converged_result: \result == 1 ==> out->status == NC_IK_CONVERGED &&
        control_q_limits(m,out->q+0,m->count) &&
        (\forall integer j; 0 <= j < m->count ==> out->q[j] == w->q[j]) &&
        \is_finite(out->position_error) && 0 <= out->position_error <= o->position_tolerance &&
        \is_finite(out->angle_error) && 0 <= out->angle_error &&
        (o->position_only == 0 ==> out->angle_error <= o->angle_tolerance);
    ensures converged_pose: \result == 1 ==>
        solve_converged_trace(m,out->q+0,target,out->position_error,out->angle_error);
    ensures conclude_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static int solve_conclude(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                          const nc_ik_workspace *w, double position, double angle,
                          nc_ik_result *out) {
    int converged = 0;
    converged = solve_converged(m, target, o, w, position, angle, out);
    return converged;
}

/* solve_copy with the input frame stated, as for solve_conclude. */
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid(out) && \valid_read(q+(0..15)) && \separated(out,q+(0..15));
    requires \separated(out,m);
    requires \valid_read(target) && \valid_read(o) && \separated(out,target) && \separated(out,o);
    requires \initialized(q+(0..m->count-1)) && control_q_limits(m,q,m->count);
    requires control_out_init(out);
    terminates \true; exits \false;
    assigns out->q[0..m->count-1];
    ensures copy_values: \forall integer j; 0 <= j < m->count ==> out->q[j] == q[j];
    ensures copy_limits: control_q_limits(m,out->q+0,m->count);
    ensures copy_initialized: control_out_init(out);
    ensures copy_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void solve_copy_kept(const nc_model *m, const double *q, nc_ik_result *out)
/*@ ghost (const nc_pose *target, const nc_ik_options *o) */ {
    solve_copy(m, q, out);
}

/*@ requires \valid(s) && \valid(out) && \separated(s,out);
    requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \initialized(&s->current.position) && \initialized(&s->current.angle) &&
        \initialized(&s->current.cost) && \is_finite(s->current.cost);
    terminates \true; exits \false;
    assigns (&s->best)[0..0],(&out->position_error)[0..0],(&out->angle_error)[0..0];
    ensures keep_values: s->best == s->current.cost &&
        out->position_error == s->current.position && out->angle_error == s->current.angle;
    ensures keep_initialized: \initialized(&s->best) && \initialized(&out->position_error) &&
        \initialized(&out->angle_error) && \is_finite(s->best);
    ensures keep_bounded: \is_finite(\old(s->current.position)) &&
        0 <= \old(s->current.position) <= 2e50 && \is_finite(\old(s->current.angle)) &&
        0 <= \old(s->current.angle) <= 2e30 ==> solve_out_bounded(out);
    ensures keep_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void solve_keep(solve_state *s, nc_ik_result *out)
/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o) */ {
    s->best = s->current.cost;
    out->position_error = s->current.position;
    out->angle_error = s->current.angle;
}

/*@ requires \valid(out) && \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires control_out_init(out);
    terminates \true; exits \false;
    assigns (&out->iterations)[0..0];
    ensures mark_value: \initialized(&out->iterations) && out->iterations == iteration;
    ensures mark_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures mark_out: control_out_init(out);
    ensures mark_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void solve_mark(nc_ik_result *out, uint32_t iteration)
/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o) */ {
    out->iterations = iteration;
}

/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(s);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o) &&
        \separated(s,w) && \separated(s,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(s+(..),&__fc_errno);
    requires record_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires record_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires record_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    requires record_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    requires record_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    requires record_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires record_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    requires record_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    requires record_best: \is_finite(s->best);
    requires record_evaluated_state: search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires record_traced: search_traced(m,w);
    terminates \true; exits \false;
    assigns (&s->best)[0..0],(&out->position_error)[0..0],(&out->angle_error)[0..0],
        out->q[0..15];
    ensures record_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures record_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    ensures record_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures record_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    ensures record_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    ensures record_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    ensures record_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    ensures record_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    ensures record_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    ensures record_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    ensures record_best: \is_finite(s->best);
    ensures record_evaluated_state: search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    ensures record_traced: search_traced(m,w);
*/
static void solve_record(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                         nc_ik_workspace *w, nc_ik_result *out, solve_state *s) {
    (void)target;
    (void)o;
    if (s->current.cost < s->best) {
        solve_copy_kept(m, w->q, out) /*@ ghost (target, o) */;
        solve_keep(s, out) /*@ ghost (m, target, o) */;
        /* The copies write only out and s; the trace is the entry's. */
        /*@ assert record_trace_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,
                (nc_ik_options *)o); */
        /*@ assert record_trace_q: \forall integer j; 0 <= j < \at(m->count,Pre) ==>
                \at((real)w->q[j],Pre) == (real)w->q[j]; */
        /*@ assert record_trace_inputs:
                solve_trace_inputs{Pre,Here}((nc_model *)m,&w->q[0],&w->q[0]); */
        /*@ assert record_trace_end: pose_real_equal{Pre,Here}(&w->end); */
    }
}

/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(s);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o) &&
        \separated(s,w) && \separated(s,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(s+(..),&__fc_errno);
    requires finish_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires finish_bounded: solve_out_bounded(out);
    requires finish_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires finish_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    requires finish_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    requires finish_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    requires finish_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires finish_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    requires finish_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    requires finish_best: \is_finite(s->best);
    requires finish_evaluated_state: search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires finish_traced: search_traced(m,w);
    terminates \true; exits \false;
    assigns out->q[0..15],(&out->position_error)[0..0],(&out->angle_error)[0..0],
        (&out->status)[0..0];
    ensures finish_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures finish_status: \result == 0 || \result == 1;
    ensures finish_out: \result == 0 ==> (control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE);
    ensures finish_bounded: out->status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(out);
    ensures finish_q: \result == 0 ==> (\initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count));
    ensures finish_init: \result == 0 ==> (\initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective));
    ensures finish_damping: \result == 0 ==> (\is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12);
    ensures finish_flags: \result == 0 ==> ((s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1));
    ensures finish_evaluated: \result == 0 ==> (s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost));
    ensures finish_reused: \result == 0 ==> (s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count));
    ensures finish_diagonal: \result == 0 ==> (s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count));
    ensures finish_best: \result == 0 ==> (\is_finite(s->best));
    ensures finish_evaluated_state: \result == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    ensures finish_traced: \result == 0 ==> search_traced(m,w);
    ensures finish_return: \result == 1 ==> control_out_init(out) &&
        (out->status == NC_IK_NUMERIC ||
         (out->status == NC_IK_CONVERGED && control_q_limits(m,out->q+0,m->count) &&
          \is_finite(out->position_error) && 0 <= out->position_error <= o->position_tolerance &&
          \is_finite(out->angle_error) && 0 <= out->angle_error &&
          (o->position_only == 0 ==> out->angle_error <= o->angle_tolerance) &&
          solve_converged_trace(m,out->q+0,target,out->position_error,out->angle_error)));
*/
static int solve_finish(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                        nc_ik_workspace *w, nc_ik_result *out, solve_state *s) {
    int converged = 0;
    converged = solve_conclude(m, target, o, w, s->current.position, s->current.angle, out);
    /* The conclusion writes only out; the trace is the entry's. */
    /*@ assert finish_trace_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,
            (nc_ik_options *)o); */
    /*@ assert finish_trace_q: \forall integer j; 0 <= j < \at(m->count,Pre) ==>
            \at((real)w->q[j],Pre) == (real)w->q[j]; */
    /*@ assert finish_trace_inputs: solve_trace_inputs{Pre,Here}((nc_model *)m,&w->q[0],&w->q[0]); */
    /*@ assert finish_trace_end: pose_real_equal{Pre,Here}(&w->end); */
    return converged;
}

/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(s);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o) &&
        \separated(s,w) && \separated(s,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(s+(..),&__fc_errno);
    requires check_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires check_bounded: solve_out_bounded(out);
    requires check_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires check_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    requires check_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    requires check_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    requires check_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires check_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    requires check_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    requires check_best: \is_finite(s->best);
    requires check_traced: s->evaluate_current == 0 ==> search_traced(m,w);
    terminates \true; exits \false;
    assigns *w,*out,*s;
    ensures check_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures check_status: \result == 0 || \result == 1;
    ensures check_out: \result == 0 ==> (control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE);
    ensures check_bounded: out->status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(out);
    ensures check_q: \result == 0 ==> (\initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count));
    ensures check_init: \result == 0 ==> (\initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective));
    ensures check_damping: \result == 0 ==> (\is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12);
    ensures check_flags: \result == 0 ==> ((s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1));
    ensures check_evaluated: \result == 0 ==> (s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost));
    ensures check_reused: \result == 0 ==> (s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count));
    ensures check_diagonal: \result == 0 ==> (s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count));
    ensures check_best: \result == 0 ==> (\is_finite(s->best));
    ensures check_evaluated_state: \result == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    ensures check_traced: \result == 0 ==> search_traced(m,w);
    ensures check_return: \result == 1 ==> control_out_init(out) &&
        (out->status == NC_IK_NUMERIC ||
         (out->status == NC_IK_CONVERGED && control_q_limits(m,out->q+0,m->count) &&
          \is_finite(out->position_error) && 0 <= out->position_error <= o->position_tolerance &&
          \is_finite(out->angle_error) && 0 <= out->angle_error &&
          (o->position_only == 0 ==> out->angle_error <= o->angle_tolerance) &&
          solve_converged_trace(m,out->q+0,target,out->position_error,out->angle_error)));
*/
static int solve_check(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                       nc_ik_workspace *w, nc_ik_result *out, solve_state *s) {
    int finished = 0;
    if (solve_measure(m, target, o, w, out, s)) {
        out->status = NC_IK_NUMERIC;
        return 1;
    }
    solve_record(m, target, o, w, out, s);
    finished = solve_finish(m, target, o, w, out, s);
    return finished;
}

/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(s);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o) &&
        \separated(s,w) && \separated(s,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(s+(..),&__fc_errno);
    requires model_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires model_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires model_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    requires model_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    requires model_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    requires model_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires model_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    requires model_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    requires model_best: \is_finite(s->best);
    requires model_traced: s->evaluate_current == 0 ==> search_traced(m,w);
    requires model_ready: s->reuse_linearization == 1 ||
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    terminates \true; exits \false;
    assigns *w,*s;
    ensures model_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures model_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    ensures model_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures model_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    ensures model_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    ensures model_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    ensures model_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    ensures model_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    ensures model_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    ensures model_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    ensures model_best: \is_finite(s->best);
    ensures model_traced: s->evaluate_current == 0 ==> search_traced(m,w);
    ensures model_cost: \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost;
    ensures model_system: search_reused(w,m->count);
    ensures model_objective: s->use_objective == 1 ==> search_diagonal_bounded(s->diagonal+0,m->count);
*/
static void solve_model(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                        nc_ik_workspace *w, nc_ik_result *out, solve_state *s) {
    const uint32_t n = m->count;
    const double damping = s->damping;
    const int objective = s->use_objective;
    (void)target;
    (void)out;
    if (s->reuse_linearization) {
        if (objective)
            solve_objective_redamp(n, w, damping, s->diagonal);
        else
            solve_redamp(n, w, damping);
    } else {
        solve_linearize(m, o, w, damping) /*@ ghost (target) */;
        /*@ assert model_linearized_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert model_linearized_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
            pose_quality(target) && control_options_init(o,m->count) &&
            control_options_quality(o,m->count); */
        if (objective)
            solve_objective_hessian(m, o, w, damping, s->diagonal);
    }
    /* The linear model writes neither q nor the endpoint. */
    /*@ assert model_trace_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,
            (nc_ik_options *)o); */
    /*@ assert model_trace_q: \forall integer j; 0 <= j < \at(m->count,Pre) ==>
            \at((real)w->q[j],Pre) == (real)w->q[j]; */
    /*@ assert model_trace_inputs: solve_trace_inputs{Pre,Here}((nc_model *)m,&w->q[0],&w->q[0]); */
    /*@ assert model_trace_end: pose_real_equal{Pre,Here}(&w->end); */
}

/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(s);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o) &&
        \separated(s,w) && \separated(s,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(s+(..),&__fc_errno);
    requires step_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires step_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires step_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    requires step_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    requires step_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    requires step_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires step_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    requires step_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    requires step_best: \is_finite(s->best);
    requires step_traced: s->evaluate_current == 0 ==> search_traced(m,w);
    requires step_cost: \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost;
    requires step_system: search_reused(w,m->count);
    requires step_objective: s->use_objective == 1 ==> search_diagonal_bounded(s->diagonal+0,m->count);
    terminates \true; exits \false;
    assigns *w,*s;
    ensures step_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures step_status: 0 <= \result <= 2;
    ensures step_out: \result == 0 ==> (control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE);
    ensures step_q: \result == 0 ==> (\initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count));
    ensures step_init: \result == 0 ==> (\initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective));
    ensures step_damping: \result == 0 ==> (\is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12);
    ensures step_flags: \result == 0 ==> ((s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1));
    ensures step_evaluated: \result == 0 ==> (s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost));
    ensures step_reused: \result == 0 ==> (s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count));
    ensures step_diagonal: \result == 0 ==> (s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count));
    ensures step_best: \result == 0 ==> (\is_finite(s->best));
    ensures step_traced: \result == 0 ==> (s->evaluate_current == 0 ==> search_traced(m,w));
    ensures step_cost: \result == 0 ==> (\is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost);
    ensures step_system: \result == 0 ==> (search_reused(w,m->count));
    ensures step_objective: \result == 0 ==> (s->use_objective == 1 ==> search_diagonal_bounded(s->diagonal+0,m->count));
    ensures step_taken: \result == 0 ==> search_step_boxed(w,m->count);
    ensures retry_out: \result == 1 ==> (control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE);
    ensures step_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures retry_q: \result == 1 ==> (\initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count));
    ensures retry_init: \result == 1 ==> (\initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective));
    ensures retry_damping: \result == 1 ==> (\is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12);
    ensures retry_flags: \result == 1 ==> ((s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1));
    ensures retry_evaluated: \result == 1 ==> (s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost));
    ensures retry_reused: \result == 1 ==> (s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count));
    ensures retry_diagonal: \result == 1 ==> (s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count));
    ensures retry_best: \result == 1 ==> (\is_finite(s->best));
    ensures retry_traced: \result == 1 ==> (s->evaluate_current == 0 ==> search_traced(m,w));
    ensures step_failed: \result == 2 ==> control_out_init(out);
*/
static int solve_step(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                      nc_ik_workspace *w, nc_ik_result *out, solve_state *s) {
    const double damping = s->damping;
    const int reuse = s->reuse_linearization, evaluate_current = s->evaluate_current;
    (void)out;
    if (nc_box_step_seeded(m->count, w, s->active_guess)) {
        /* The box call's postcondition, restated so that the folded goal
         * keeps its premise when solve_cut_result filters the state out. */
        /*@ assert step_boxed_entries: 1 <= m->count <= 16 &&
            \forall integer i; 0 <= i < m->count ==> \initialized(&w->step[i]) &&
                \is_finite(w->step[i]) && w->low[i] <= w->step[i] <= w->high[i]; */
        /*@ assert step_boxed: 1 <= m->count <= 16 && search_step_boxed(w,m->count); */
        /* The box writes only its own members; the trace is the entry's. */
        /*@ assert step_boxed_trace_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,
                (nc_ik_options *)o); */
        /*@ assert step_boxed_trace_q: \forall integer j; 0 <= j < \at(m->count,Pre) ==>
                \at((real)w->q[j],Pre) == (real)w->q[j]; */
        /*@ assert step_boxed_trace_inputs: solve_trace_inputs{Pre,Here}((nc_model *)m,&w->q[0],&w->q[0]); */
        /*@ assert step_boxed_trace_end: pose_real_equal{Pre,Here}(&w->end); */
        return 0;
    }
    /*@ assert step_boxed_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert step_boxed_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count); */
    /* A represented normal matrix can lose positive definiteness when
     * damping is small relative to J^T J. Retry with larger damping within
     * the same outer budget. No failed step is used. Keep the current
     * Jacobian/RHS and the FK reevaluation flag. */
    if (damping < 1e12) {
        double next = damping;
        next = fmin(1e12, damping * 4.0);
        s->damping = next;
        s->reuse_linearization = 1;
        /*@ assert step_retry_trace_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,
                (nc_ik_options *)o); */
        /*@ assert step_retry_trace_q: \forall integer j; 0 <= j < \at(m->count,Pre) ==>
                \at((real)w->q[j],Pre) == (real)w->q[j]; */
        /*@ assert step_retry_trace_inputs: solve_trace_inputs{Pre,Here}((nc_model *)m,&w->q[0],&w->q[0]); */
        /*@ assert step_retry_trace_end: pose_real_equal{Pre,Here}(&w->end); */
        return 1;
    }
    if (reuse && evaluate_current)
        (void)solve_evaluate(m, target, w->q, o, w, &s->current);
    return 2;
}

/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(s);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o) &&
        \separated(s,w) && \separated(s,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(s+(..),&__fc_errno);
    requires attempt_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires attempt_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires attempt_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    requires attempt_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    requires attempt_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    requires attempt_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires attempt_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    requires attempt_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    requires attempt_best: \is_finite(s->best);
    requires attempt_cost: \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost;
    requires attempt_system: search_reused(w,m->count);
    requires attempt_objective: s->use_objective == 1 ==> search_diagonal_bounded(s->diagonal+0,m->count);
    requires attempt_step: search_step_boxed(w,m->count);
    terminates \true; exits \false;
    assigns w->links[0..15],w->end,((double *)w->axes)[0..47],((double *)w->origins)[0..47],
        w->error[0..5],w->trial[0..15],s->active_guess[0..15],s->trial;
    ensures try_status: \result == 0 || \result == 1;
    ensures try_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures try_trial: \initialized(w->trial+(0..m->count-1)) &&
        control_q_limits(m,w->trial+0,m->count);
    ensures try_guess: \initialized(s->active_guess+(0..15));
    ensures try_evaluated: \result == 1 ==>
        (\initialized(&s->trial.position) && \initialized(&s->trial.angle) &&
        \initialized(&s->trial.cost) &&
        search_evaluated(w,m->count,s->trial.position,s->trial.angle,s->trial.cost));
    ensures try_traced: \result == 1 ==> search_trial_traced(m,w);
*/
static int solve_try(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                     nc_ik_workspace *w, nc_ik_result *out, solve_state *s) {
    (void)out;
    /*@ assert try_count_bound: 1 <= m->count <= 16; */
    /*@ assert try_box_init: \forall integer j; 0 <= j < m->count ==> \initialized(&w->low[j]) &&
        \initialized(&w->high[j]) && \initialized(&w->step[j]); */
    solve_trial(m, w);
    /*@ assert try_tried_count: m->count == \at(m->count,Pre); */
    /*@ assert try_trial_limits: \initialized(w->trial+(0..m->count-1)) &&
        control_q_limits(m,w->trial+0,m->count); */
    /*@ assert try_tried_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert try_tried_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count); */
    solve_guess(m->count, w, s->active_guess);
    /*@ assert try_guessed_count: m->count == \at(m->count,Pre); */
    /*@ assert try_guessed_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert try_guessed_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count); */
    /*@ assert try_trial_domain: control_q_domain(w->trial+0,m->count); */
    return solve_evaluate(m, target, w->trial, o, w, &s->trial) ? 1 : 0;
}

/* The step's acceptance tests, kept out of solve_decide so that their
 * short-circuit branches do not multiply its paths. */
/*@ requires \valid_read(s) && (trial_valid == 0 || trial_valid == 1);
    requires \initialized(&s->current.cost) && \is_finite(s->current.cost) && 0 <= s->current.cost;
    requires trial_valid == 1 ==>
        \initialized(&s->trial.cost) && \is_finite(s->trial.cost) && 0 <= s->trial.cost;
    terminates \true; exits \false;
    assigns \nothing;
    ensures accepts_status: \result == 0 || \result == 1;
    ensures accepts_valid: \result == 1 ==> trial_valid == 1;
*/
static int solve_accepts(const solve_state *s, int trial_valid) {
    const double cost = s->current.cost;
    return trial_valid && s->trial.cost < cost && cost - s->trial.cost > 64.0 * NC_EPSILON * cost;
}

/*@ requires \valid_read(s) && (trial_valid == 0 || trial_valid == 1);
    requires \initialized(&s->use_objective);
    requires \initialized(&s->current.cost) && \is_finite(s->current.cost) && 0 <= s->current.cost;
    requires trial_valid == 1 ==>
        \initialized(&s->trial.cost) && \is_finite(s->trial.cost) && 0 <= s->trial.cost;
    terminates \true; exits \false;
    assigns \nothing;
    ensures switches_status: \result == 0 || \result == 1;
*/
static int solve_switches(const solve_state *s, int trial_valid) {
    const double cost = s->current.cost;
    return !s->use_objective && trial_valid &&
           fabs(s->trial.cost - cost) <= NC_HALF_EPSILON_ROOT * cost;
}

/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(s);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o) &&
        \separated(s,w) && \separated(s,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(s+(..),&__fc_errno);
    requires decide_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires decide_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires decide_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    requires decide_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    requires decide_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    requires decide_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    requires decide_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    requires decide_best: \is_finite(s->best);
    requires decide_cost: \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost;
    requires decide_system: search_reused(w,m->count);
    requires decide_objective: s->use_objective == 1 ==> search_diagonal_bounded(s->diagonal+0,m->count);
    requires decide_trial: \initialized(w->trial+(0..m->count-1)) &&
        control_q_limits(m,w->trial+0,m->count);
    requires decide_valid: trial_valid == 0 || trial_valid == 1;
    requires decide_trial_traced: trial_valid == 1 ==> search_trial_traced(m,w);
    requires decide_evaluated_trial: trial_valid == 1 ==>
        (\initialized(&s->trial.position) && \initialized(&s->trial.angle) &&
        \initialized(&s->trial.cost) &&
        search_evaluated(w,m->count,s->trial.position,s->trial.angle,s->trial.cost));
    terminates \true; exits \false;
    assigns *w,*s;
    ensures decide_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures attempt_status: \result == 0 || \result == 1;
    ensures attempt_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    ensures decide_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures attempt_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    ensures attempt_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    ensures attempt_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    ensures attempt_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    ensures attempt_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    ensures attempt_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    ensures attempt_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    ensures attempt_best: \is_finite(s->best);
    ensures decide_traced: s->evaluate_current == 0 ==> search_traced(m,w);
*/
static int solve_decide(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                        nc_ik_workspace *w, nc_ik_result *out, solve_state *s, int trial_valid) {
    const double damping = s->damping;
    double next = damping;
    int switch_model = 0;
    (void)target;
    (void)o;
    (void)out;
    /* A sqrt-epsilon relative cost change requests a curvature model,
     * not success or earlier termination. Preserve remaining budget. */
    switch_model = solve_switches(s, trial_valid);
    if (solve_accepts(s, trial_valid)) {
        solve_take(m, w);
        /*@ ghost Taken: ; */
        s->current.position = s->trial.position;
        s->current.angle = s->trial.angle;
        s->current.cost = s->trial.cost;
        s->evaluate_current = 0;
        s->reuse_linearization = 0;
        next = fmax(1e-12, damping * 0.5);
        s->damping = next;
        /* The taken trial's trace, past the state stores. */
        /*@ assert decide_taken_kept: solve_kept{Taken,Here}((nc_model *)m,(nc_pose *)target,
                (nc_ik_options *)o); */
        /*@ assert decide_taken_q: \forall integer j; 0 <= j < \at(m->count,Taken) ==>
                \at((real)w->q[j],Taken) == (real)w->q[j]; */
        /*@ assert decide_taken_inputs: solve_trace_inputs{Taken,Here}((nc_model *)m,&w->q[0],&w->q[0]); */
        /*@ assert decide_taken_end: pose_real_equal{Taken,Here}(&w->end); */
        /*@ assert decide_taken_traced: search_traced(m,w); */
    } else {
        s->reuse_linearization = 1;
        s->evaluate_current = 1;
        next = fmin(1e12, damping * 4.0);
        s->damping = next;
        if (s->damping >= 1e12)
            return 1;
    }
    /*@ assert decide_merged: s->evaluate_current == 0 ==> search_traced(m,w); */
    /*@ ghost Decided: ; */
    if (switch_model) {
        s->use_objective = 1;
        s->reuse_linearization = 0;
    }
    /*@ assert decide_switched_kept: solve_kept{Decided,Here}((nc_model *)m,(nc_pose *)target,
            (nc_ik_options *)o); */
    /*@ assert decide_switched_q: \forall integer j; 0 <= j < \at(m->count,Decided) ==>
            \at((real)w->q[j],Decided) == (real)w->q[j]; */
    /*@ assert decide_switched_inputs: solve_trace_inputs{Decided,Here}((nc_model *)m,&w->q[0],&w->q[0]); */
    /*@ assert decide_switched_end: pose_real_equal{Decided,Here}(&w->end); */
    return 0;
}
/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(s);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o) &&
        \separated(s,w) && \separated(s,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(s+(..),&__fc_errno);
    requires attempt_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires attempt_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires attempt_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    requires attempt_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    requires attempt_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    requires attempt_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires attempt_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    requires attempt_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    requires attempt_best: \is_finite(s->best);
    requires attempt_cost: \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost;
    requires attempt_system: search_reused(w,m->count);
    requires attempt_objective: s->use_objective == 1 ==> search_diagonal_bounded(s->diagonal+0,m->count);
    requires attempt_step: search_step_boxed(w,m->count);
    requires attempt_traced: s->evaluate_current == 0 ==> search_traced(m,w);
    terminates \true; exits \false;
    assigns *w,*s;
    ensures attempt_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures attempt_status: \result == 0 || \result == 1;
    ensures attempt_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    ensures attempt_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures attempt_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    ensures attempt_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    ensures attempt_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    ensures attempt_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    ensures attempt_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    ensures attempt_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    ensures attempt_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    ensures attempt_best: \is_finite(s->best);
    ensures attempt_traced: s->evaluate_current == 0 ==> search_traced(m,w);
*/
static int solve_attempt(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                         nc_ik_workspace *w, nc_ik_result *out, solve_state *s) {
    const int valid = solve_try(m, target, o, w, out, s) ? 1 : 0;
    /*@ assert attempt_tried_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert attempt_tried_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count); */
    return solve_decide(m, target, o, w, out, s, valid);
}

/*@ requires \valid(out) && \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    terminates \true; exits \false;
    assigns (&out->status)[0..0];
    ensures fail_status: \initialized(&out->status) && out->status == NC_IK_NUMERIC;
    ensures fail_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures fail_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures fail_out: \initialized{Pre}(&m->count) && control_out_init{Pre}(out) &&
        control_q_limits{Pre}((nc_model *)m,out->q+0,m->count) ==>
        control_out_init(out) && control_q_limits((nc_model *)m,out->q+0,m->count) &&
        out->iterations == \old(out->iterations);
*/
static void solve_fail(nc_ik_result *out)
/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o) */ {
    out->status = NC_IK_NUMERIC;
}

/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(s);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o) &&
        \separated(s,w) && \separated(s,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(s+(..),&__fc_errno);
    requires iterate_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires iterate_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires iterate_init: \initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective);
    requires iterate_damping: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12;
    requires iterate_flags: (s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1);
    requires iterate_evaluated: s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost);
    requires iterate_reused: s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count);
    requires iterate_diagonal: s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count);
    requires iterate_best: \is_finite(s->best);
    requires iterate_bounded: solve_out_bounded(out);
    requires iterate_last: last == 0 || last == 1;
    requires iterate_traced: s->evaluate_current == 0 ==> search_traced(m,w);
    terminates \true; exits \false;
    assigns *w,*out,*s;
    ensures iterate_status: \result == 0 || \result == 1;
    ensures iterate_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures iterate_out: \result == 0 ==> (control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE);
    ensures iterate_q: \result == 0 ==> (\initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count));
    ensures iterate_init: \result == 0 ==> (\initialized(&s->damping) && \initialized(&s->current.position) &&
        \initialized(&s->current.angle) && \initialized(&s->current.cost) && \initialized(&s->best) &&
        \initialized(s->active_guess+(0..15)) && \initialized(&s->evaluate_current) &&
        \initialized(&s->reuse_linearization) && \initialized(&s->use_objective));
    ensures iterate_damping: \result == 0 ==> (\is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12);
    ensures iterate_flags: \result == 0 ==> ((s->evaluate_current == 0 || s->evaluate_current == 1) &&
        (s->reuse_linearization == 0 || s->reuse_linearization == 1) &&
        (s->use_objective == 0 || s->use_objective == 1));
    ensures iterate_evaluated: \result == 0 ==> (s->evaluate_current == 0 ==>
        search_evaluated(w,m->count,s->current.position,s->current.angle,s->current.cost));
    ensures iterate_reused: \result == 0 ==> (s->reuse_linearization == 1 ==> \is_finite(s->current.position) && 0 <= s->current.position && \is_finite(s->current.angle) &&
        0 <= s->current.angle && \is_finite(s->current.cost) && 0 <= s->current.cost &&
        search_reused(w,m->count));
    ensures iterate_diagonal: \result == 0 ==> (s->reuse_linearization == 1 && s->use_objective == 1 ==>
        search_diagonal_bounded(s->diagonal+0,m->count));
    ensures iterate_best: \result == 0 ==> (\is_finite(s->best));
    ensures iterate_bounded: out->status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(out);
    ensures iterate_continue: \result == 0 ==> last == 0;
    ensures iterate_traced: \result == 0 ==> (s->evaluate_current == 0 ==> search_traced(m,w));
    ensures iterate_stop: \result == 1 ==> control_out_init(out) &&
        (out->status == NC_IK_NO_CONVERGENCE || out->status == NC_IK_NUMERIC ||
         (out->status == NC_IK_CONVERGED && control_q_limits(m,out->q+0,m->count) &&
          \is_finite(out->position_error) && 0 <= out->position_error <= o->position_tolerance &&
          \is_finite(out->angle_error) && 0 <= out->angle_error &&
          (o->position_only == 0 ==> out->angle_error <= o->angle_tolerance) &&
          solve_converged_trace(m,out->q+0,target,out->position_error,out->angle_error)));
*/
static int solve_iterate(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                         nc_ik_workspace *w, nc_ik_result *out, solve_state *s, int last) {
    int action = 0;
    if (!s->reuse_linearization || last) {
        if (solve_check(m, target, o, w, out, s))
            return 1;
        /*@ assert iterate_checked_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert iterate_checked_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
            pose_quality(target) && control_options_init(o,m->count) &&
            control_options_quality(o,m->count); */
    }
    if (last)
        return 1;
    solve_model(m, target, o, w, out, s);
    /*@ assert iterate_modelled_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert iterate_modelled_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count); */
    action = solve_step(m, target, o, w, out, s);
    if (action == 1)
        return 0;
    if (action == 2) {
        solve_fail(out) /*@ ghost (m, target, o) */;
        return 1;
    }
    /*@ assert iterate_stepped_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert iterate_stepped_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count); */
    if (solve_attempt(m, target, o, w, out, s))
        return 1;
    return 0;
}

/* solve_reset with the start configuration carried across, as a small
 * goal of its own rather than a frame in nc_ik_solve's loop entry. */
/*@ requires \valid(out) && \valid_read(m) && \valid_read(w) && \separated(out,m) &&
        \separated(out,w);
    requires 1 <= m->count <= 16;
    requires reset_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    terminates \true; exits \false;
    assigns *out;
    ensures reset_out: control_out_init(out) && out->status == NC_IK_INVALID;
    ensures reset_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    ensures reset_bounded: solve_out_bounded(out);
*/
static void solve_reset_q(nc_ik_result *out)
/*@ ghost (const nc_model *m, const nc_ik_workspace *w) */ {
    solve_reset(out);
}

/*@ requires \valid(s) && \valid(out) && \separated(s,out);
    requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \separated(s,m) && \separated(s,target) && \separated(s,o);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \is_finite(damping) && (double)1e-12 <= damping <= 1e12;
    requires \valid_read(w) && \separated(w,s) && \separated(w,out) && 1 <= m->count <= 16;
    requires begin_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    terminates \true; exits \false;
    assigns (&s->damping)[0..0],(&s->best)[0..0],(&s->evaluate_current)[0..0],
        (&out->status)[0..0];
    ensures begin_values: s->damping == damping && s->best == NC_DOUBLE_MAX &&
        s->evaluate_current == 1 && out->status == NC_IK_NO_CONVERGENCE;
    ensures begin_initialized: \initialized(&s->damping) && \initialized(&s->best) &&
        \initialized(&s->evaluate_current) && \initialized(&out->status);
    ensures begin_state: \is_finite(s->damping) && (double)1e-12 <= s->damping <= 1e12 &&
        \is_finite(s->best) && s->evaluate_current == 1;
    ensures begin_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures begin_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
*/
static void solve_begin(solve_state *s, nc_ik_result *out, double damping)
/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o,
               const nc_ik_workspace *w) */
{
    s->damping = damping;
    s->best = NC_DOUBLE_MAX;
    s->evaluate_current = 1;
    out->status = NC_IK_NO_CONVERGENCE;
}

/* What a CONVERGED result guarantees, and where each part is proved.
 *
 * Proved here in C: the returned joints are within their limits, and
 * solve_converged_pose holds. That is, the binary64 forward kinematics of
 * the returned joints, as this code computes it with every rounding
 * accounted for, places the tip within position_error of the target's
 * position and its rotation within the chord bound that angle_error
 * covers. The error budget of that chain is the exact one that the
 * acceptance check executed. solve_converged_result states all of this
 * by value: *out as returned, against m, target and o as they were at
 * entry, so a caller that keeps a copy of the result keeps the fact.
 *
 * Proved in Lean, not here: acceptance_converged_bounds in
 * research/math/AcceptanceTrace.lean takes the same witness and concludes
 * that the ideal, real-number forward kinematics of the returned joints is
 * within position_error of the target position and within angle_error of
 * the target's nearest rotation.
 *
 * The link between the two is a checked syntactic correspondence between
 * solve_converged_trace and ConvergedTrace
 * (research/check_acceptance_math_interface.py), listed in
 * proof/trusted-base.json; it is not a proof. */
/*@ requires m == \null || (\valid_read(m) && control_model_init(m));
    requires target == \null || (\valid_read(target) && \initialized(target));
    requires o == \null || \valid_read(o);
    requires m != \null && o != \null && 1 <= m->count <= 16 ==> control_options_init(o,m->count);
    requires seed == \null || \valid_read(seed+(0..15));
    requires m != \null && seed != \null && 1 <= m->count <= 16 ==>
        \initialized(seed+(0..m->count-1));
    requires w == \null || \valid(w);
    requires out == \null || \valid(out);
    requires w == \null || out == \null || \separated(w,out);
    requires (w == \null || m == \null || \separated(w,m)) &&
        (w == \null || target == \null || \separated(w,target)) &&
        (w == \null || o == \null || \separated(w,o)) &&
        (w == \null || seed == \null || \separated(w,seed+(0..15)));
    requires (out == \null || m == \null || \separated(out,m)) &&
        (out == \null || target == \null || \separated(out,target)) &&
        (out == \null || o == \null || \separated(out,o)) &&
        (out == \null || seed == \null || \separated(out,seed+(0..15)));
    requires (m == \null || \separated(m+(..),&__fc_errno)) &&
        (target == \null || \separated(target+(..),&__fc_errno));
    requires (o == \null || \separated(o+(..),&__fc_errno)) &&
        (seed == \null || \separated(seed+(..),&__fc_errno));
    requires (w == \null || \separated(w+(..),&__fc_errno)) &&
        (out == \null || \separated(out+(..),&__fc_errno));
    terminates \true;
    exits \false;
    assigns *out,*w;
    ensures solve_status: \result == NC_IK_CONVERGED || \result == NC_IK_NO_CONVERGENCE ||
        \result == NC_IK_INVALID || \result == NC_IK_NUMERIC;
    ensures solve_no_result: out == \null ==> \result == NC_IK_INVALID;
    ensures solve_result_status: out != \null ==>
        \initialized(&out->status) && out->status == \result;
    ensures solve_valid_inputs: \result != NC_IK_INVALID ==>
        m != \null && o != \null && w != \null && seed != \null && target != \null &&
        out != \null && \old(model_quality(m)) &&
        (\forall integer j; 0 <= j < \old(m->count) ==> \old(\is_finite(seed[j])));
    ensures solve_converged_configuration: \result == NC_IK_CONVERGED ==>
        \forall integer j; 0 <= j < \old(m->count) ==> \initialized(&out->q[j]) &&
            \is_finite(out->q[j]) &&
            \old(m->joints[j].lower) <= out->q[j] <= \old(m->joints[j].upper);
    ensures solve_converged_errors: \result == NC_IK_CONVERGED ==>
        \initialized(&out->position_error) && \initialized(&out->angle_error) &&
        \is_finite(out->position_error) &&
        0 <= out->position_error <= \old(o->position_tolerance) &&
        \is_finite(out->angle_error) && 0 <= out->angle_error &&
        (\old(o->position_only) == 0 ==> out->angle_error <= \old(o->angle_tolerance));
    ensures solve_converged_pose: \result == NC_IK_CONVERGED ==>
        solve_converged_trace(m,out->q+0,target,out->position_error,out->angle_error);    ensures solve_converged_result: \result == NC_IK_CONVERGED ==>
        solve_converged_result{Pre}(m,target,o,*out);
    ensures solve_result_initialized: out != \null ==> control_out_init(out);
    ensures solve_inputs_kept: m != \null && target != \null && o != \null ==>
        solve_kept{Pre,Post}(m,target,o);
    ensures solve_errors_bounded: \result == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(out);
    ensures solve_iterations: out != \null ==>
        out->iterations == 0 || (o != \null && out->iterations <= \old(o->max_iterations));
*/
nc_ik_status nc_ik_solve(const nc_model *m, const nc_pose *target, const double seed[NC_IK_MAX_DOF],
                         const nc_ik_options *o, nc_ik_workspace *w, nc_ik_result *out) {
    solve_state s = {0};
    uint32_t iteration;
    int valid;
    if (!out)
        return NC_IK_INVALID;
    /* Validation reads only the inputs and w->q is scratch, so running it
     * before *out is reset changes nothing observable; it lets the input
     * facts be stated at Pre, where nothing has been written yet. */
    valid = w && seed && nc_model_valid(m) && nc_pose_valid(target) && options_valid(o, m->count);
    /*@ assert solve_entry_inputs: valid ==> control_model_init(m) && model_quality(m) && \initialized(target) &&
            pose_quality(target) && control_options_init(o,m->count) &&
            control_options_quality(o,m->count); */
    valid = valid && solve_start(m, seed, w);
    /*@ assert solve_seed_valid: valid ==> \forall integer j; 0 <= j < \at(m->count,Pre) ==>
            \at(\is_finite(seed[j]),Pre); */
    if (!valid) {
        solve_reset(out);
        return out->status;
    }
    solve_reset_q(out) /*@ ghost (m, w) */;
    /*@ assert solve_start_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    solve_begin(&s, out, o->damping) /*@ ghost (m, target, o, w) */;
    /*@ loop invariant 0 <= iteration <= o->max_iterations;
        loop invariant solve_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
        loop invariant solve_valid: \at(control_model_init(m) && model_quality(m) && \initialized(target) &&
            pose_quality(target) && control_options_init(o,m->count) &&
            control_options_quality(o,m->count),Pre) &&
            (\forall integer j; 0 <= j < \at(m->count,Pre) ==> \at(\is_finite(seed[j]),Pre));
        loop invariant solve_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
        loop invariant solve_out_bounded: solve_out_bounded(out);
        loop invariant solve_q: \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
        loop invariant solve_init: \initialized(&s.damping) && \initialized(&s.current.position) &&
            \initialized(&s.current.angle) && \initialized(&s.current.cost) && \initialized(&s.best) &&
            \initialized(s.active_guess+(0..15)) && \initialized(&s.evaluate_current) &&
            \initialized(&s.reuse_linearization) && \initialized(&s.use_objective);
        loop invariant solve_damping: \is_finite(s.damping) && (double)1e-12 <= s.damping <= 1e12;
        loop invariant solve_flags: (s.evaluate_current == 0 || s.evaluate_current == 1) &&
            (s.reuse_linearization == 0 || s.reuse_linearization == 1) &&
            (s.use_objective == 0 || s.use_objective == 1);
        loop invariant solve_evaluated: s.evaluate_current == 0 ==>
            search_evaluated(w,m->count,s.current.position,s.current.angle,s.current.cost);
        loop invariant solve_reused: s.reuse_linearization == 1 ==> \is_finite(s.current.position) && 0 <= s.current.position && \is_finite(s.current.angle) &&
            0 <= s.current.angle && \is_finite(s.current.cost) && 0 <= s.current.cost &&
            search_reused(w,m->count);
        loop invariant solve_diagonal: s.reuse_linearization == 1 && s.use_objective == 1 ==>
            search_diagonal_bounded(s.diagonal+0,m->count);
        loop invariant solve_best: \is_finite(s.best);
        loop invariant solve_traced: s.evaluate_current == 0 ==> search_traced(m,w);
        loop assigns iteration,s,*out,*w;
        loop variant o->max_iterations-iteration; */
    for (iteration = 0; iteration <= o->max_iterations; iteration++) {
        /*@ assert solve_head_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert solve_head_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
            pose_quality(target) && control_options_init(o,m->count) &&
            control_options_quality(o,m->count); */
        if (solve_iterate(m, target, o, w, out, &s, iteration == o->max_iterations))
            break;
    }
    /* solve_iterate returns 1 on the last pass, so the loop only ends by the
     * break and iteration is the pass that ended it. */
    /*@ assert solve_stop_pose: out->status == NC_IK_CONVERGED ==>
            solve_converged_trace(m,out->q+0,target,out->position_error,out->angle_error); */
    /*@ ghost Stopped: ; */
    solve_mark(out, iteration) /*@ ghost (m, target, o) */;
    /* The mark writes only the iteration count; the pose fact is the stop's. */
    /*@ assert solve_mark_kept: solve_kept{Stopped,Here}((nc_model *)m,(nc_pose *)target,
            (nc_ik_options *)o); */
    /*@ assert solve_mark_q: \forall integer j; 0 <= j < \at(m->count,Stopped) ==>
            \at((real)out->q[j],Stopped) == (real)out->q[j]; */
    /*@ assert solve_mark_inputs:
            solve_trace_inputs{Stopped,Here}((nc_model *)m,&out->q[0],&out->q[0]); */
    /*@ assert solve_mark_target: fk_pose_numeric_equal{Stopped,Here}(target) &&
            fk_pose_numeric_equal{Here,Stopped}(target); */
    /*@ assert solve_mark_errors: out->status == \at(out->status,Stopped) &&
            out->position_error == \at(out->position_error,Stopped) &&
            out->angle_error == \at(out->angle_error,Stopped); */
    /*@ assert solve_mark_pose: out->status == NC_IK_CONVERGED ==>
            solve_converged_trace(m,out->q+0,target,out->position_error,out->angle_error); */
    /*@ assert solve_end_frame: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert solve_end_q: out->status == NC_IK_CONVERGED ==> control_q_limits(m,out->q+0,m->count); */
    /*@ assert solve_end_count: 1 <= \at(m->count,Pre) <= 16; */
    /*@ assert solve_end_limits: out->status == NC_IK_CONVERGED ==>
            \forall integer j; 0 <= j < \at(m->count,Pre) ==> \is_finite(out->q[j]) &&
            \at(m->joints[j].lower,Pre) <= out->q[j] <= \at(m->joints[j].upper,Pre); */
    /* The pose fact read as a value of *out, then moved to the inputs at entry. */
    /*@ assert solve_end_held: out->status == NC_IK_CONVERGED ==>
            solve_converged_held((nc_model *)m,*out,(nc_pose *)target); */
    /*@ assert solve_end_reverse: solve_model_frame{Here,Pre}((nc_model *)m); */
    /*@ assert solve_end_inputs: solve_model_inputs{Here,Pre}((nc_model *)m); */
    /*@ assert solve_end_target: fk_pose_numeric_equal{Here,Pre}(target) &&
            fk_pose_numeric_equal{Pre,Here}(target); */
    /*@ assert solve_end_held_pre: out->status == NC_IK_CONVERGED ==>
            solve_converged_held{Pre}((nc_model *)m,*out,(nc_pose *)target); */
    /*@ assert solve_end_errors: out->status == NC_IK_CONVERGED ==>
            \is_finite(out->position_error) &&
            0 <= out->position_error <= \at(o->position_tolerance,Pre) &&
            \is_finite(out->angle_error) && 0 <= out->angle_error &&
            (\at(o->position_only,Pre) == 0 ==> out->angle_error <= \at(o->angle_tolerance,Pre)); */
    /*@ assert solve_end_result: out->status == NC_IK_CONVERGED ==>
            solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out); */
    return out->status;
}

/* Experimental allocation-free Chan-style LM. Internal search may leave joint
 * limits; returned configurations and pose bounds are checked before success.
 * It uses a geometric Jacobian, damping equal to weighted squared pose error
 * divided by two, an unrestricted step, and whole-turn normalization after
 * convergence. The factorization uses a guarded LDL solve.
 * o->damping/max_step are validated but are not this prototype's step policy.
 */

/*@ requires \is_finite(scale) && 0 <= scale <= 1e6;
    requires \is_finite(axis) && -1e30 <= axis <= 1e30;
    terminates \true; exits \false; assigns \nothing;
    ensures input_initialization: \forall char *p; \valid_read{Pre}(p) &&
      \initialized{Pre}(p) ==> \initialized(p);
    ensures finite_product: \is_finite(\result) && -1.1e36 <= \result <= 1.1e36;
    ensures ieee_product: \result == \mul_double(scale,axis);
    ensures error_bound: \abs((real)\result - (real)scale*axis) <=
      1.12e-16 * \abs((real)scale*axis) + 1e-323;
*/
static inline double jacobian_axis_product(double scale, double axis) {
    return scale * axis;
}

/*@ strategy jacobian_columns:
    \prover("alt-ergo","z3","cvc5",3),
    \tactic("Wp.unfold", \ingoal(P_geometric_column(a,b,c,d,e,f,g,h,i)), \children(jacobian_columns)),
    \tactic("Wp.unfold", \ingoal(L_jacobian_cross(a,b,c,d)), \children(jacobian_columns)),
    \tactic("Wp.unfold", \ingoal(L_jacobian_cross_budget(a,b,c,d)), \children(jacobian_columns));
*/

/*@ proof jacobian_columns:
      cross_column_0,cross_column_1,cross_column_2,
      completed_component_0,completed_component_1,completed_component_2;
*/

/*@ strategy jacobian_try_first:
    \prover("alt-ergo","z3","cvc5",3),
    \tactic("Wp.unfold", \ingoal(P_jacobian_prefix_storage_frame(a,b,c,d,e,f)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(P_jacobian_axes_values_frame(a,b,c,d)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(P_jacobian_origins_values_frame(a,b,c,d)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(P_jacobian_other_columns_values_frame(a,b,c,d,e)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(P_jacobian_inputs_equal(a,b,c,d)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \pattern(P_jacobian_inputs_equal(a,b,c,d)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(P_geometric_values(a,b,c,d,e,f,g,h,i,j)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \pattern(P_geometric_values(a,b,c,d,e,f,g,h,i,j)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(P_geometric_column(a,b,c,d,e,f,g,h,i)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(L_jacobian_cross(a,b,c,d)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(L_jacobian_cross_budget(a,b,c,d)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(P_geometric_prefix(a,b,c,d,e,f,g,h)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(P_jacobian_cache(a,b,c,d)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \pattern(P_jacobian_cache(a,b,c,d)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \ingoal(P_control_out_init(a,b)), \children(jacobian_try_first)),
    \tactic("Wp.unfold", \pattern(P_control_out_init(a,b)), \children(jacobian_try_first));
*/

/*@ strategy columns_transport_finish:
    \prover("alt-ergo","z3","cvc5",10);
*/

/*@ strategy columns_transport_goal:
    \tactic("Wp.unfold", \goal(P_geometric_column((..))),
      \children(columns_transport_finish));
*/

/*@ strategy columns_transport_frame:
    \tactic("Wp.unfold", \incontext(P_jacobian_prefix_storage_frame((..))),
      \children(columns_transport_goal));
*/

/*@ strategy columns_transport_before:
    \tactic("Wp.unfold", \incontext(P_geometric_column((..))),
      \children(columns_transport_frame));
*/

/*@ strategy columns_transport_inputs:
    \tactic("Wp.unfold", \incontext(P_geometric_inputs_preserved((..))),
      \children(columns_transport_before));
*/

/*@ strategy columns_transport_focus:
    \tactic("Wp.unfold", \goal(P_geometric_columns_preserved((..))),
      \children(columns_transport_inputs));
*/

/*@ strategy writer_finish:
    \prover("alt-ergo","z3","cvc5",60);
*/

/*@ strategy writer_values_frame:
    \tactic("Wp.lemma",
      \goal(P_geometric_values(fb,sb,ub,m,o,w,j,k,lin,ang)),
      \when(P_geometric_values(fa,sa,ua,ma,oa,wa,ja,ka,lina,anga)),
      \param("lemma","geometric_values_frame"),
      \param("P1",fb), \param("P2",sb), \param("P3",ub),
      \param("P4",fa), \param("P5",sa), \param("P6",ua),
      \param("P7",m), \param("P8",o), \param("P9",w), \param("P10",j),
      \children(writer_finish));
*/

/*@ strategy writer_values_expand:
    \tactic("Wp.unfold", \incontext(P_geometric_values((..))),
      \children(writer_values_expand)),
    \tactic("Wp.unfold", \goal(P_geometric_column((..))),
      \children(writer_values_expand)),
    \prover("alt-ergo","z3","cvc5",10);
*/

/*@ strategy writer_inputs_expand:
    \tactic("Wp.unfold", \goal(P_geometric_inputs_preserved((..))),
      \children(writer_finish));
*/

/*@ proof writer_values_frame: frame_column_1_values,frame_column_2_values; */
/*@ proof writer_values_expand: stored_column_1,stored_column_2; */
/*@ proof writer_inputs_expand: frame_geometry_summary; */

/*@ strategy jacobian_closure:
    columns_transport_focus,
    jacobian_try_first;
*/

/*@ strategy jacobian_focus:
    \tactic("Wp.unfold", \ingoal(P_geometric_column(a,b,c,d,e,f,g,h,i)), \children(jacobian_focus)),
    \tactic("Wp.unfold", \ingoal(L_jacobian_cross(a,b,c,d)), \children(jacobian_focus)),
    \tactic("Wp.unfold", \ingoal(L_jacobian_cross_budget(a,b,c,d)), \children(jacobian_focus)),
    \tactic("Wp.unfold", \ingoal(P_geometric_prefix(a,b,c,d,e,f,g,h)), \children(jacobian_focus)),
    \tactic("Wp.unfold", \ingoal(P_jacobian_cache(a,b,c,d)), \children(jacobian_focus)),
    \tactic("Wp.unfold", \pattern(P_jacobian_cache(a,b,c,d)), \children(jacobian_focus)),
    \prover("alt-ergo","z3","cvc5",3);
*/

/*@ strategy jacobian_unfold:
    \tactic("Wp.unfold", \pattern(P_jacobian_cache(a,b,c,d)), \children(jacobian_unfold)),
    \tactic("Wp.unfold", \ingoal(L_jacobian_cross(a,b,c,d)), \children(jacobian_unfold)),
    \tactic("Wp.unfold", \ingoal(L_jacobian_cross_budget(a,b,c,d)), \children(jacobian_unfold)),
    \tactic("Wp.unfold", \pattern(P_geometric_prefix(a,b,c,d,e,f,g,h)), \children(jacobian_unfold)),
    \tactic("Wp.unfold", \pattern(P_geometric_column(a,b,c,d,e,f,g,h,i)), \children(jacobian_unfold)),
    \prover("alt-ergo","z3","cvc5",3);
*/

/*@ ghost
/@ requires \is_finite(a) && \is_finite(b) && \is_finite(p) && \is_finite(q) && \is_finite(r) && \is_finite(s) && \is_finite(u) && \is_finite(v) && \is_finite(z);
    requires -1e30 <= a <= 1e30 && -1e30 <= b <= 1e30;
    requires -1e30 <= p <= 1e30 && -1e30 <= q <= 1e30 && -1e30 <= r <= 1e30 && -1e30 <= s <= 1e30;
    requires \abs((real)u-((real)p-q)) <= 1.12e-16 * \abs((real)p-q) + 1e-323;
    requires \abs((real)v-((real)r-s)) <= 1.12e-16 * \abs((real)r-s) + 1e-323;
    requires \abs((real)z-((real)a*v-(real)b*u)) <= 3e-16*(\abs((real)a*v)+\abs((real)b*u))+1e-322;
    terminates \true; exits \false; assigns \nothing;
    ensures \abs((real)z-((real)a*((real)r-s)-(real)b*((real)p-q))) <=
      1e-15*(\abs((real)a)*(\abs((real)r)+\abs((real)s))+\abs((real)b)*(\abs((real)p)+\abs((real)q))) + 1e-290;
@/
void jacobian_error_join(double a, double b, double p, double q, double r, double s, double u,
                         double v, double z) {
    /@ assert u_magnitude: \abs((real)u) <= 1.000000000000000112*(\abs((real)p)+\abs((real)q))+1e-323; @/
    /@ assert v_magnitude: \abs((real)v) <= 1.000000000000000112*(\abs((real)r)+\abs((real)s))+1e-323; @/

    /@ assert product_v: \abs((real)a*((real)v-((real)r-s))) == \abs((real)a)*\abs((real)v-((real)r-s)); @/
    /@ assert product_u: \abs((real)b*((real)u-((real)p-q))) == \abs((real)b)*\abs((real)u-((real)p-q)); @/
    /@ assert transport_identity: (real)z-((real)a*((real)r-s)-(real)b*((real)p-q)) ==
     ((real)z-((real)a*v-(real)b*u)) + (real)a*((real)v-((real)r-s)) - (real)b*((real)u-((real)p-q)); @/
    /@ assert transport_triangle: \abs((real)z-((real)a*((real)r-s)-(real)b*((real)p-q))) <=
     \abs((real)z-((real)a*v-(real)b*u)) + \abs((real)a*((real)v-((real)r-s))) + \abs((real)b*((real)u-((real)p-q))); @/
    /@ assert transport_v: \abs((real)a*((real)v-((real)r-s))) <= \abs((real)a)*(1.12e-16*\abs((real)r-s)+1e-323); @/
    /@ assert transport_u: \abs((real)b*((real)u-((real)p-q))) <= \abs((real)b)*(1.12e-16*\abs((real)p-q)+1e-323); @/
    /@ assert error_transport:
   \abs((real)z-((real)a*((real)r-s)-(real)b*((real)p-q))) <=
   3e-16*(\abs((real)a*v)+\abs((real)b*u))+1e-322+
   \abs((real)a)*(1.12e-16*\abs((real)r-s)+1e-323)+
   \abs((real)b)*(1.12e-16*\abs((real)p-q)+1e-323); @/

    /@ assert products_av: \abs((real)a*v) == \abs((real)a)*\abs((real)v); @/
    /@ assert products_bu: \abs((real)b*u) == \abs((real)b)*\abs((real)u); @/
    /@ assert bound_av: \abs((real)a*v) <= \abs((real)a)*(1.000000000000000112*(\abs((real)r)+\abs((real)s))+1e-323); @/
    /@ assert bound_bu: \abs((real)b*u) <= \abs((real)b)*(1.000000000000000112*(\abs((real)p)+\abs((real)q))+1e-323); @/
    /@ assert norm_v: \abs((real)r-s) <= \abs((real)r)+\abs((real)s); @/
    /@ assert norm_u: \abs((real)p-q) <= \abs((real)p)+\abs((real)q); @/
    /@ assert round_v: \abs((real)a)*(1.12e-16*\abs((real)r-s)+1e-323) <= \abs((real)a)*(1.12e-16*(\abs((real)r)+\abs((real)s))+1e-323); @/
    /@ assert round_u: \abs((real)b)*(1.12e-16*\abs((real)p-q)+1e-323) <= \abs((real)b)*(1.12e-16*(\abs((real)p)+\abs((real)q))+1e-323); @/
    /@ assert sum_magnitudes:
   3e-16*(\abs((real)a*v)+\abs((real)b*u))+1e-322+
   \abs((real)a)*(1.12e-16*\abs((real)r-s)+1e-323)+
   \abs((real)b)*(1.12e-16*\abs((real)p-q)+1e-323) <=
   1e-15*(\abs((real)a)*(\abs((real)r)+\abs((real)s))+\abs((real)b)*(\abs((real)p)+\abs((real)q))) + 1e-290; @/
}
*/

/*@ requires \is_finite(a) && \is_finite(b) && \is_finite(c) && \is_finite(d);
    requires -3e30 <= a <= 3e30 && -3e30 <= b <= 3e30;
    requires -3e30 <= c <= 3e30 && -3e30 <= d <= 3e30;
    terminates \true; exits \false;
    assigns \nothing;
    ensures input_initialization: \forall char *p; \valid_read{Pre}(p) &&
      \initialized{Pre}(p) ==> \initialized(p);
    ensures \is_finite(\result) && -1.9e61 <= \result <= 1.9e61;
    ensures \abs((real)\result - ((real)a*b-(real)c*d)) <=
        3e-16 * (\abs((real)a*b)+\abs((real)c*d)) + 1e-322;
*/
static double jacobian_difference_of_products(double a, double b, double c, double d) {
    const double ab = a * b, cd = c * d;
    /*@ assert \abs((real)ab - (real)a*b) <= 1.12e-16 * \abs((real)a*b) + 1e-323; */
    /*@ assert \abs((real)cd - (real)c*d) <= 1.12e-16 * \abs((real)c*d) + 1e-323; */
    const double result = ab - cd;
    /*@ assert \abs((real)result - (real)ab + cd) <= 1.12e-16 * \abs((real)ab-cd) + 1e-323; */
    return result;
}

/*@ requires \is_finite(a) && \is_finite(b) && \is_finite(p) &&
      \is_finite(q) && \is_finite(r) && \is_finite(s);
    requires -1e30 <= a <= 1e30 && -1e30 <= b <= 1e30;
    requires -1e30 <= p <= 1e30 && -1e30 <= q <= 1e30 &&
      -1e30 <= r <= 1e30 && -1e30 <= s <= 1e30;
    terminates \true; exits \false; assigns \nothing;
    ensures input_initialization: \forall char *ptr; \valid_read{Pre}(ptr) &&
      \initialized{Pre}(ptr) ==> \initialized(ptr);
    ensures finite_velocity: \is_finite(\result) && -1.9e61 <= \result <= 1.9e61;
    ensures geometric_velocity:
      \abs((real)\result - ((real)a*((real)r-s)-(real)b*((real)p-q))) <=
      1e-15*(\abs((real)a)*(\abs((real)r)+\abs((real)s))+
             \abs((real)b)*(\abs((real)p)+\abs((real)q))) + 1e-290;
*/
static inline double jacobian_velocity(double a, double b, double p, double q, double r, double s) {
    double u = 0.0, v = 0.0, z = 0.0;
    u = p - q;
    /*@ assert u_range: \is_finite(u) && -2.1e30 <= u <= 2.1e30; */
    /*@ assert u_error: \abs((real)u - ((real)p-q)) <=
        1.12e-16 * \abs((real)p-q) + 1e-323; */
    v = r - s;
    /*@ assert v_range: \is_finite(v) && -2.1e30 <= v <= 2.1e30; */
    /*@ assert v_error: \abs((real)v - ((real)r-s)) <=
        1.12e-16 * \abs((real)r-s) + 1e-323; */
    z = jacobian_difference_of_products(a, v, b, u);
    /*@ ghost jacobian_error_join(a,b,p,q,r,s,u,v,z); */
    return z;
}

/*@ requires \valid(w) && 0 <= i < 16;
    requires \is_finite(linear0);
    requires \is_finite(angular0);
    requires \is_finite(linear1);
    requires \is_finite(angular1);
    requires \is_finite(linear2);
    requires \is_finite(angular2);
    terminates \true; exits \false;
    assigns w->jacobian[0][i], w->jacobian[1][i], w->jacobian[2][i],
            w->jacobian[3][i], w->jacobian[4][i], w->jacobian[5][i];
    ensures input_initialization: \forall char *p; \valid_read{Pre}(p) &&
      \initialized{Pre}(p) ==> \initialized(p);
    ensures preserved_doubles: \forall double *p; \valid_read{Pre}(p) &&
      \initialized{Pre}(p) &&
      \separated(p, &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]) ==>
      \initialized(p) &&
      (\is_finite(*p) <==> \at(\is_finite(*p),Pre)) &&
      (real)*p == \at((real)*p,Pre);
    ensures error_initialization: \forall integer k; 0 <= k < 6 &&
      \initialized{Pre}(&w->error[k]) ==> \initialized(&w->error[k]);
    ensures error_finiteness: \forall integer k; 0 <= k < 6 &&
      \initialized{Pre}(&w->error[k]) ==> (\is_finite(w->error[k]) <==> \at(\is_finite(w->error[k]),Pre));
    ensures error_values: \forall integer k; 0 <= k < 6 &&
      \initialized{Pre}(&w->error[k]) ==> (real)w->error[k] == \at((real)w->error[k],Pre);
    ensures end_initialization: \forall integer k; 0 <= k < 3 &&
      \initialized{Pre}(&w->end.p[k]) ==> \initialized(&w->end.p[k]);
    ensures end_finiteness: \forall integer k; 0 <= k < 3 &&
      \initialized{Pre}(&w->end.p[k]) ==> (\is_finite(w->end.p[k]) <==> \at(\is_finite(w->end.p[k]),Pre));
    ensures end_values: \forall integer k; 0 <= k < 3 &&
      \initialized{Pre}(&w->end.p[k]) ==> (real)w->end.p[k] == \at((real)w->end.p[k],Pre);
    ensures axes_initialization: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->axes[j][k]) ==> \initialized(&w->axes[j][k]);
    ensures axes_finiteness: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->axes[j][k]) ==> (\is_finite(w->axes[j][k]) <==> \at(\is_finite(w->axes[j][k]),Pre));
    ensures axes_values: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->axes[j][k]) ==> (real)w->axes[j][k] == \at((real)w->axes[j][k],Pre);
    ensures origins_initialization: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->origins[j][k]) ==> \initialized(&w->origins[j][k]);
    ensures origins_finiteness: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->origins[j][k]) ==> (\is_finite(w->origins[j][k]) <==> \at(\is_finite(w->origins[j][k]),Pre));
    ensures origins_values: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->origins[j][k]) ==> (real)w->origins[j][k] == \at((real)w->origins[j][k],Pre);
    ensures other_columns_initialization: \forall integer j,k; 0 <= j < 16 && 0 <= k < 6 && j != i &&
      \initialized{Pre}(&w->jacobian[k][j]) ==> \initialized(&w->jacobian[k][j]);
    ensures other_columns_finiteness: \forall integer j,k; 0 <= j < 16 && 0 <= k < 6 && j != i &&
      \initialized{Pre}(&w->jacobian[k][j]) ==> (\is_finite(w->jacobian[k][j]) <==> \at(\is_finite(w->jacobian[k][j]),Pre));
    ensures other_columns_values: \forall integer j,k; 0 <= j < 16 && 0 <= k < 6 && j != i &&
      \initialized{Pre}(&w->jacobian[k][j]) ==> (real)w->jacobian[k][j] == \at((real)w->jacobian[k][j],Pre);
    ensures cache_preserved: \forall integer n; 0 <= n <= 16 &&
      jacobian_cache{Pre}(w,n) ==> jacobian_cache(w,n);
    ensures result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
    ensures option_scalar_preserved: \forall nc_ik_options *cfg;
      \valid_read{Pre}(cfg) && \initialized{Pre}(&cfg->orientation_scale) &&
      \separated(cfg,w) ==>
      \initialized(&cfg->orientation_scale) &&
      (\is_finite(cfg->orientation_scale) <==> \at(\is_finite(cfg->orientation_scale),Pre)) &&
      (real)cfg->orientation_scale == \at((real)cfg->orientation_scale,Pre);
    ensures cache_inputs_preserved: \forall integer n,j;
      0 <= j < n <= 16 && jacobian_cache{Pre}(w,n) ==>
      jacobian_inputs_equal{Pre,Here}(w,j);
    ensures cache_cross_preserved: \forall integer n,j,k;
      0 <= j < n <= 16 && 0 <= k < 3 && jacobian_cache{Pre}(w,n) ==>
      jacobian_cross(w,j,k) == jacobian_cross{Pre}(w,j,k);
    ensures cache_budget_preserved: \forall integer n,j,k;
      0 <= j < n <= 16 && 0 <= k < 3 && jacobian_cache{Pre}(w,n) ==>
      jacobian_cross_budget(w,j,k) == jacobian_cross_budget{Pre}(w,j,k);
    ensures axes_values_summary: jacobian_axes_values_frame{Pre,Here}(w);
    ensures origins_values_summary: jacobian_origins_values_frame{Pre,Here}(w);
    ensures other_columns_values_summary: jacobian_other_columns_values_frame{Pre,Here}(w,i);
    ensures prefix_storage_preserved: \forall integer count;
      0 <= count <= i ==> jacobian_prefix_storage_frame{Pre,Here}(w,count);
    ensures value_0: \initialized(&w->jacobian[0][i]) &&
      \is_finite(w->jacobian[0][i]) && w->jacobian[0][i] == linear0;
    ensures value_3: \initialized(&w->jacobian[3][i]) &&
      \is_finite(w->jacobian[3][i]) && w->jacobian[3][i] == angular0;
    ensures value_1: \initialized(&w->jacobian[1][i]) &&
      \is_finite(w->jacobian[1][i]) && w->jacobian[1][i] == linear1;
    ensures value_4: \initialized(&w->jacobian[4][i]) &&
      \is_finite(w->jacobian[4][i]) && w->jacobian[4][i] == angular1;
    ensures value_2: \initialized(&w->jacobian[2][i]) &&
      \is_finite(w->jacobian[2][i]) && w->jacobian[2][i] == linear2;
    ensures value_5: \initialized(&w->jacobian[5][i]) &&
      \is_finite(w->jacobian[5][i]) && w->jacobian[5][i] == angular2;
*/
static inline void jacobian_store_column(nc_ik_workspace *w, uint32_t i, double linear0,
                                         double angular0, double linear1, double angular1,
                                         double linear2, double angular2) {
    w->jacobian[0][i] = linear0;
    w->jacobian[3][i] = angular0;
    w->jacobian[1][i] = linear1;
    w->jacobian[4][i] = angular1;
    w->jacobian[2][i] = linear2;
    w->jacobian[5][i] = angular2;
    /*@ assert frame_fact_end_initialization: \forall integer k; 0 <= k < 3 &&
      \initialized{Pre}(&w->end.p[k]) ==> \initialized(&w->end.p[k]); */
    /*@ assert frame_fact_end_finiteness: \forall integer k; 0 <= k < 3 &&
      \initialized{Pre}(&w->end.p[k]) ==> (\is_finite(w->end.p[k]) <==> \at(\is_finite(w->end.p[k]),Pre)); */
    /*@ assert frame_fact_end_values: \forall integer k; 0 <= k < 3 &&
      \initialized{Pre}(&w->end.p[k]) ==> (real)w->end.p[k] == \at((real)w->end.p[k],Pre); */
    /*@ assert frame_fact_axes_initialization: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->axes[j][k]) ==> \initialized(&w->axes[j][k]); */
    /*@ assert frame_fact_axes_finiteness: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->axes[j][k]) ==> (\is_finite(w->axes[j][k]) <==> \at(\is_finite(w->axes[j][k]),Pre)); */
    /*@ assert frame_fact_axes_values: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->axes[j][k]) ==> (real)w->axes[j][k] == \at((real)w->axes[j][k],Pre); */
    /*@ assert frame_fact_origins_initialization: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->origins[j][k]) ==> \initialized(&w->origins[j][k]); */
    /*@ assert frame_fact_origins_finiteness: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->origins[j][k]) ==> (\is_finite(w->origins[j][k]) <==> \at(\is_finite(w->origins[j][k]),Pre)); */
    /*@ assert frame_fact_origins_values: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->origins[j][k]) ==> (real)w->origins[j][k] == \at((real)w->origins[j][k],Pre); */
    /*@ assert store_frame_preserved_doubles: \forall double *p; \valid_read{Pre}(p) &&
      \initialized{Pre}(p) &&
      \separated(p, &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]) ==>
      \initialized(p) &&
      (\is_finite(*p) <==> \at(\is_finite(*p),Pre)) &&
      (real)*p == \at((real)*p,Pre); */
    /*@ assert store_frame_option_scalar_preserved: \forall nc_ik_options *cfg;
      \valid_read{Pre}(cfg) && \initialized{Pre}(&cfg->orientation_scale) &&
      \separated(cfg,w) ==>
      \initialized(&cfg->orientation_scale) &&
      (\is_finite(cfg->orientation_scale) <==> \at(\is_finite(cfg->orientation_scale),Pre)) &&
      (real)cfg->orientation_scale == \at((real)cfg->orientation_scale,Pre); */
    /*@ assert store_frame_cache_inputs_preserved: \forall integer n,j;
      0 <= j < n <= 16 && jacobian_cache{Pre}(w,n) ==>
      jacobian_inputs_equal{Pre,Here}(w,j); */
    /*@ assert store_frame_cache_cross_preserved: \forall integer n,j,k;
      0 <= j < n <= 16 && 0 <= k < 3 && jacobian_cache{Pre}(w,n) ==>
      jacobian_cross(w,j,k) == jacobian_cross{Pre}(w,j,k); */
    /*@ assert store_frame_cache_budget_preserved: \forall integer n,j,k;
      0 <= j < n <= 16 && 0 <= k < 3 && jacobian_cache{Pre}(w,n) ==>
      jacobian_cross_budget(w,j,k) == jacobian_cross_budget{Pre}(w,j,k); */
}

/*@ requires \valid(w) && 0 <= i < 16;
    requires \is_finite(linear0);
    requires \is_finite(angular0);
    requires \is_finite(linear1);
    requires \is_finite(angular1);
    requires \is_finite(linear2);
    requires \is_finite(angular2);
    requires \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16;
    requires 0 <= i < m->count;
    requires \forall integer j; 0 <= j < m->count ==>
      \initialized(&m->joints[j].kind) &&
      (m->joints[j].kind == NC_REVOLUTE || m->joints[j].kind == NC_PRISMATIC);
    requires \valid_read(o) && \initialized(&o->position_only) && \initialized(&o->orientation_scale);
    requires \is_finite(o->orientation_scale) && 0 <= o->orientation_scale <= 1e6;
    requires \separated(w,m) && \separated(w,o);
    requires jacobian_cache(w,m->count);
    requires geometric_prefix(m,o,w,i);
    requires geometric_values(m,o,w,i,0,linear0,angular0);
    requires geometric_values(m,o,w,i,1,linear1,angular1);
    requires geometric_values(m,o,w,i,2,linear2,angular2);
    terminates \true; exits \false;
    assigns w->jacobian[0][i], w->jacobian[1][i], w->jacobian[2][i],
            w->jacobian[3][i], w->jacobian[4][i], w->jacobian[5][i];
    ensures input_initialization: \forall char *p; \valid_read{Pre}(p) &&
      \initialized{Pre}(p) ==> \initialized(p);
    ensures preserved_doubles: \forall double *p; \valid_read{Pre}(p) &&
      \initialized{Pre}(p) &&
      \separated(p, &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]) ==>
      \initialized(p) &&
      (\is_finite(*p) <==> \at(\is_finite(*p),Pre)) &&
      (real)*p == \at((real)*p,Pre);
    ensures error_initialization: \forall integer k; 0 <= k < 6 &&
      \initialized{Pre}(&w->error[k]) ==> \initialized(&w->error[k]);
    ensures error_finiteness: \forall integer k; 0 <= k < 6 &&
      \initialized{Pre}(&w->error[k]) ==> (\is_finite(w->error[k]) <==> \at(\is_finite(w->error[k]),Pre));
    ensures error_values: \forall integer k; 0 <= k < 6 &&
      \initialized{Pre}(&w->error[k]) ==> (real)w->error[k] == \at((real)w->error[k],Pre);
    ensures end_initialization: \forall integer k; 0 <= k < 3 &&
      \initialized{Pre}(&w->end.p[k]) ==> \initialized(&w->end.p[k]);
    ensures end_finiteness: \forall integer k; 0 <= k < 3 &&
      \initialized{Pre}(&w->end.p[k]) ==> (\is_finite(w->end.p[k]) <==> \at(\is_finite(w->end.p[k]),Pre));
    ensures end_values: \forall integer k; 0 <= k < 3 &&
      \initialized{Pre}(&w->end.p[k]) ==> (real)w->end.p[k] == \at((real)w->end.p[k],Pre);
    ensures axes_initialization: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->axes[j][k]) ==> \initialized(&w->axes[j][k]);
    ensures axes_finiteness: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->axes[j][k]) ==> (\is_finite(w->axes[j][k]) <==> \at(\is_finite(w->axes[j][k]),Pre));
    ensures axes_values: jacobian_axes_values_frame{Pre,Here}(w);
    ensures origins_initialization: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->origins[j][k]) ==> \initialized(&w->origins[j][k]);
    ensures origins_finiteness: \forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{Pre}(&w->origins[j][k]) ==> (\is_finite(w->origins[j][k]) <==> \at(\is_finite(w->origins[j][k]),Pre));
    ensures origins_values: jacobian_origins_values_frame{Pre,Here}(w);
    ensures other_columns_initialization: \forall integer j,k; 0 <= j < 16 && 0 <= k < 6 && j != i &&
      \initialized{Pre}(&w->jacobian[k][j]) ==> \initialized(&w->jacobian[k][j]);
    ensures other_columns_finiteness: \forall integer j,k; 0 <= j < 16 && 0 <= k < 6 && j != i &&
      \initialized{Pre}(&w->jacobian[k][j]) ==> (\is_finite(w->jacobian[k][j]) <==> \at(\is_finite(w->jacobian[k][j]),Pre));
    ensures other_columns_values: jacobian_other_columns_values_frame{Pre,Here}(w,i);
    ensures cache_preserved: \forall integer n; 0 <= n <= 16 &&
      jacobian_cache{Pre}(w,n) ==> jacobian_cache(w,n);
    ensures result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
    ensures geometric_column_0: geometric_column(m,o,w,i,0);
    ensures geometric_column_1: geometric_column(m,o,w,i,1);
    ensures geometric_column_2: geometric_column(m,o,w,i,2);
    ensures previous_prefix: geometric_prefix(m,o,w,i);
    ensures extended_prefix: geometric_prefix(m,o,w,i+1);
    ensures value_0: \initialized(&w->jacobian[0][i]) &&
      \is_finite(w->jacobian[0][i]) && w->jacobian[0][i] == linear0;
    ensures value_3: \initialized(&w->jacobian[3][i]) &&
      \is_finite(w->jacobian[3][i]) && w->jacobian[3][i] == angular0;
    ensures value_1: \initialized(&w->jacobian[1][i]) &&
      \is_finite(w->jacobian[1][i]) && w->jacobian[1][i] == linear1;
    ensures value_4: \initialized(&w->jacobian[4][i]) &&
      \is_finite(w->jacobian[4][i]) && w->jacobian[4][i] == angular1;
    ensures value_2: \initialized(&w->jacobian[2][i]) &&
      \is_finite(w->jacobian[2][i]) && w->jacobian[2][i] == linear2;
    ensures value_5: \initialized(&w->jacobian[5][i]) &&
      \is_finite(w->jacobian[5][i]) && w->jacobian[5][i] == angular2;
*/
static inline void jacobian_write_column(const nc_model *m, const nc_ik_options *o,
                                         nc_ik_workspace *w, uint32_t i, double linear0,
                                         double angular0, double linear1, double angular1,
                                         double linear2, double angular2) {
    (void)m;
    (void)o;
    jacobian_store_column(w, i, linear0, angular0, linear1, angular1, linear2, angular2);
    /*@ assert frame_cache_inputs: \forall integer j; 0 <= j < m->count ==>
      jacobian_inputs_equal{Pre,Here}(w,j); */
    /*@ assert frame_cross_values: \forall integer j,k; 0 <= j < m->count && 0 <= k < 3 ==>
      jacobian_cross(w,j,k) == jacobian_cross{Pre}(w,j,k); */
    /*@ assert frame_cross_budgets: \forall integer j,k; 0 <= j < m->count && 0 <= k < 3 ==>
      jacobian_cross_budget(w,j,k) == jacobian_cross_budget{Pre}(w,j,k); */
    /*@ assert frame_orientation_scale:
      \is_finite(o->orientation_scale) &&
      (real)o->orientation_scale == \at((real)o->orientation_scale,Pre); */
    /*@ assert frame_previous_columns: jacobian_prefix_storage_frame{Pre,Here}(w,i); */
    /*@ assert stored_column_0: geometric_column(m,o,w,i,0); */
    /*@ assert frame_column_1_inputs: jacobian_inputs_equal{Pre,Here}(w,i); */
    /*@ assert frame_column_1_kind: m->joints[i].kind == \at(m->joints[i].kind,Pre); */
    /*@ assert frame_column_1_position_only: o->position_only == \at(o->position_only,Pre); */
    /*@ assert frame_column_1_axis_finite: \is_finite(w->axes[i][1]); */
    /*@ assert frame_column_1_values: geometric_values(m,o,w,i,1,linear1,angular1); */
    /*@ assert stored_column_1: geometric_column(m,o,w,i,1); */
    /*@ assert frame_column_2_inputs: jacobian_inputs_equal{Pre,Here}(w,i); */
    /*@ assert frame_column_2_kind: m->joints[i].kind == \at(m->joints[i].kind,Pre); */
    /*@ assert frame_column_2_position_only: o->position_only == \at(o->position_only,Pre); */
    /*@ assert frame_column_2_axis_finite: \is_finite(w->axes[i][2]); */
    /*@ assert frame_column_2_values: geometric_values(m,o,w,i,2,linear2,angular2); */
    /*@ assert stored_column_2: geometric_column(m,o,w,i,2); */
    /*@ assert frame_position_only:
      o->position_only == \at(o->position_only,Pre); */
    /*@ assert frame_model_kinds: \forall integer j; 0 <= j < i ==>
      m->joints[j].kind == \at(m->joints[j].kind,Pre); */
    /*@ assert frame_geometry_inputs: \forall integer j; 0 <= j < i ==>
      m->joints[j].kind == \at(m->joints[j].kind,Pre) &&
      jacobian_inputs_equal{Pre,Here}(w,j); */
    /*@ assert frame_geometry_summary: geometric_inputs_preserved{Pre,Here}(m,o,w,i); */
    /*@ assert frame_geometry: geometric_columns_preserved{Pre,Here}(m,o,w,i); */
    /*@ assert preserved_prefix: geometric_prefix(m,o,w,i); */
}

/*@ requires \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16;
    requires \forall integer j; 0 <= j < m->count ==>
      \initialized(&m->joints[j].kind) &&
      (m->joints[j].kind == NC_REVOLUTE || m->joints[j].kind == NC_PRISMATIC);
    requires \valid_read(o) && \initialized(&o->position_only) && \initialized(&o->orientation_scale);
    requires \is_finite(o->orientation_scale) && 0 <= o->orientation_scale <= 1e6;
    requires \valid(w) && \initialized(w->end.p+(0..2));
    requires \forall integer j; 0 <= j < m->count ==>
      \initialized(w->origins[j]+(0..2)) && \initialized(w->axes[j]+(0..2));
    requires \forall integer k; 0 <= k < 3 ==>
      \is_finite(w->end.p[k]) && -1e30 <= w->end.p[k] <= 1e30;
    requires \forall integer j,k; 0 <= j < m->count && 0 <= k < 3 ==>
      \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30 &&
      \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30;
    requires \separated(w,m) && \separated(w,o);
    requires 0 <= i < m->count;
    requires \is_finite(scale) && 0 <= scale <= 1e6;
    requires (real)scale == (o->position_only ? 0 : (real)o->orientation_scale);
    requires geometric_prefix(m,o,w,i);
    terminates \true; exits \false;
    assigns w->jacobian[0][i], w->jacobian[1][i], w->jacobian[2][i],
            w->jacobian[3][i], w->jacobian[4][i], w->jacobian[5][i];
    ensures input_initialization: \forall char *p; \valid_read{Pre}(p) &&
      \initialized{Pre}(p) ==> \initialized(p);
    ensures cached_inputs: jacobian_cache(w,m->count);
    ensures model_count: m->count == \at(m->count,Pre);
    ensures option_numeric: \is_finite(o->orientation_scale) &&
      0 <= o->orientation_scale <= 1e6;
    ensures option_scale: (real)scale == (o->position_only ? 0 : (real)o->orientation_scale);
    ensures completed_column: geometric_column(m,o,w,i,0) &&
      geometric_column(m,o,w,i,1) && geometric_column(m,o,w,i,2);
    ensures extended_prefix: geometric_prefix(m,o,w,i+1);
    ensures result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
    ensures error_initialization: \forall integer k; 0 <= k < 6 && \initialized{Pre}(&w->error[k]) ==>
      \initialized(&w->error[k]);
    ensures error_finiteness: \forall integer k; 0 <= k < 6 && \initialized{Pre}(&w->error[k]) ==>
      (\is_finite(w->error[k]) <==> \at(\is_finite(w->error[k]),Pre));
    ensures error_values: \forall integer k; 0 <= k < 6 && \initialized{Pre}(&w->error[k]) ==>
      (real)w->error[k] == \at((real)w->error[k],Pre);
*/

static inline void chan_jacobian_column(const nc_model *m, const nc_ik_options *o,
                                        nc_ik_workspace *w, uint32_t i, double scale) {
    (void)o;
    /*@ assert active_column_storage: \valid(&w->jacobian[0][i]) &&
        \valid(&w->jacobian[1][i]) && \valid(&w->jacobian[2][i]) &&
        \valid(&w->jacobian[3][i]) && \valid(&w->jacobian[4][i]) &&
        \valid(&w->jacobian[5][i]); */
    /*@ assert model_column_separation: \separated(m, &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert options_column_separation: \separated(o, &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert error_column_separation: \separated(w->error+(0..5), &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert end_column_separation: \separated(w->end.p+(0..2), &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert axes_column_separation: \forall integer j; 0 <= j < m->count ==>
      \separated(w->axes[j]+(0..2), &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert origins_column_separation: \forall integer j; 0 <= j < m->count ==>
      \separated(w->origins[j]+(0..2), &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert scale_cell_separation: \separated(&o->orientation_scale, &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert error_cell_separation: \forall integer k; 0 <= k < 6 ==>
      \separated(&w->error[k], &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert axis_0_cell_separation: \separated(&w->axes[i][0], &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert axis_1_cell_separation: \separated(&w->axes[i][1], &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert axis_2_cell_separation: \separated(&w->axes[i][2], &w->jacobian[0][i], &w->jacobian[1][i], &w->jacobian[2][i], &w->jacobian[3][i], &w->jacobian[4][i], &w->jacobian[5][i]); */
    /*@ assert cache_at_entry: jacobian_cache(w,m->count); */
    /*@ assert active_cache_initialized:
      \initialized(&w->axes[i][0]) &&
      \initialized(&w->origins[i][0]) &&
      \initialized(&w->end.p[0]) &&
      \initialized(&w->axes[i][1]) &&
      \initialized(&w->origins[i][1]) &&
      \initialized(&w->end.p[1]) &&
      \initialized(&w->axes[i][2]) &&
      \initialized(&w->origins[i][2]) &&
      \initialized(&w->end.p[2]); */
    /*@ assert active_cache_numeric:
      \is_finite(w->axes[i][0]) && -1e30 <= w->axes[i][0] <= 1e30 &&
      \is_finite(w->origins[i][0]) && -1e30 <= w->origins[i][0] <= 1e30 &&
      \is_finite(w->end.p[0]) && -1e30 <= w->end.p[0] <= 1e30 &&
      \is_finite(w->axes[i][1]) && -1e30 <= w->axes[i][1] <= 1e30 &&
      \is_finite(w->origins[i][1]) && -1e30 <= w->origins[i][1] <= 1e30 &&
      \is_finite(w->end.p[1]) && -1e30 <= w->end.p[1] <= 1e30 &&
      \is_finite(w->axes[i][2]) && -1e30 <= w->axes[i][2] <= 1e30 &&
      \is_finite(w->origins[i][2]) && -1e30 <= w->origins[i][2] <= 1e30 &&
      \is_finite(w->end.p[2]) && -1e30 <= w->end.p[2] <= 1e30; */
    const nc_joint_kind kind = m->joints[i].kind;
    const double axis0 = w->axes[i][0];
    const double axis1 = w->axes[i][1];
    const double axis2 = w->axes[i][2];

    /*@ assert \is_finite(w->axes[i][0]) && -1e30 <= w->axes[i][0] <= 1e30; */
    /*@ assert \is_finite(scale) && 0 <= scale <= 1e6; */
    double linear0 = 0.0, angular0 = 0.0;
    double linear1 = 0.0, angular1 = 0.0;
    double linear2 = 0.0, angular2 = 0.0;
    if (kind == NC_REVOLUTE) {
        linear0 = jacobian_velocity(axis1, axis2, w->end.p[1], w->origins[i][1], w->end.p[2],
                                    w->origins[i][2]);
        angular0 = jacobian_axis_product(scale, axis0);
        linear1 = jacobian_velocity(axis2, axis0, w->end.p[2], w->origins[i][2], w->end.p[0],
                                    w->origins[i][0]);
        angular1 = jacobian_axis_product(scale, axis1);
        linear2 = jacobian_velocity(axis0, axis1, w->end.p[0], w->origins[i][0], w->end.p[1],
                                    w->origins[i][1]);
        angular2 = jacobian_axis_product(scale, axis2);
    } else {
        linear0 = axis0;
        linear1 = axis1;
        linear2 = axis2;
    }
    /*@ assert cached_inputs_before_write: jacobian_cache(w,m->count); */
    /*@ assert active_axis_0_before_write: \initialized(&w->axes[i][0]) &&
      \is_finite(w->axes[i][0]) && -1e30 <= w->axes[i][0] <= 1e30 &&
      (real)w->axes[i][0] == (real)axis0; */
    /*@ assert active_axis_1_before_write: \initialized(&w->axes[i][1]) &&
      \is_finite(w->axes[i][1]) && -1e30 <= w->axes[i][1] <= 1e30 &&
      (real)w->axes[i][1] == (real)axis1; */
    /*@ assert active_axis_2_before_write: \initialized(&w->axes[i][2]) &&
      \is_finite(w->axes[i][2]) && -1e30 <= w->axes[i][2] <= 1e30 &&
      (real)w->axes[i][2] == (real)axis2; */
    /*@ assert error_initialization_before_write: \forall integer k; 0 <= k < 6 && \initialized{Pre}(&w->error[k]) ==>
      \initialized(&w->error[k]); */
    /*@ assert error_finiteness_before_write: \forall integer k; 0 <= k < 6 && \initialized{Pre}(&w->error[k]) ==>
      (\is_finite(w->error[k]) <==> \at(\is_finite(w->error[k]),Pre)); */
    /*@ assert error_values_before_write: \forall integer k; 0 <= k < 6 && \initialized{Pre}(&w->error[k]) ==>
      (real)w->error[k] == \at((real)w->error[k],Pre); */
    /*@ assert result_initialization_before_write: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r); */
    /*@ assert computed_component_0:
      \is_finite(linear0) && -1.9e61 <= linear0 <= 1.9e61 &&
      \is_finite(angular0) && -1.1e36 <= angular0 <= 1.1e36 &&
      (m->joints[i].kind == NC_PRISMATIC ==>
        linear0 == w->axes[i][0] && angular0 == 0.0) &&
      (m->joints[i].kind == NC_REVOLUTE ==>
        \abs((real)linear0 - jacobian_cross(w,i,0)) <=
          jacobian_cross_budget(w,i,0) &&
        \abs((real)angular0 -
            (o->position_only ? 0 : (real)o->orientation_scale) * w->axes[i][0]) <=
          1.12e-16 * \abs((o->position_only ? 0 : (real)o->orientation_scale) * w->axes[i][0]) + 1e-323); */
    /*@ assert computed_component_1:
      \is_finite(linear1) && -1.9e61 <= linear1 <= 1.9e61 &&
      \is_finite(angular1) && -1.1e36 <= angular1 <= 1.1e36 &&
      (m->joints[i].kind == NC_PRISMATIC ==>
        linear1 == w->axes[i][1] && angular1 == 0.0) &&
      (m->joints[i].kind == NC_REVOLUTE ==>
        \abs((real)linear1 - jacobian_cross(w,i,1)) <=
          jacobian_cross_budget(w,i,1) &&
        \abs((real)angular1 -
            (o->position_only ? 0 : (real)o->orientation_scale) * w->axes[i][1]) <=
          1.12e-16 * \abs((o->position_only ? 0 : (real)o->orientation_scale) * w->axes[i][1]) + 1e-323); */
    /*@ assert computed_component_2:
      \is_finite(linear2) && -1.9e61 <= linear2 <= 1.9e61 &&
      \is_finite(angular2) && -1.1e36 <= angular2 <= 1.1e36 &&
      (m->joints[i].kind == NC_PRISMATIC ==>
        linear2 == w->axes[i][2] && angular2 == 0.0) &&
      (m->joints[i].kind == NC_REVOLUTE ==>
        \abs((real)linear2 - jacobian_cross(w,i,2)) <=
          jacobian_cross_budget(w,i,2) &&
        \abs((real)angular2 -
            (o->position_only ? 0 : (real)o->orientation_scale) * w->axes[i][2]) <=
          1.12e-16 * \abs((o->position_only ? 0 : (real)o->orientation_scale) * w->axes[i][2]) + 1e-323); */
    /*@ assert completed_prefix_before_write: geometric_prefix(m,o,w,i); */
    jacobian_write_column(m, o, w, i, linear0, angular0, linear1, angular1, linear2, angular2);
    /*@ assert cached_inputs_after_write: jacobian_cache(w,m->count); */
    /*@ assert stored_component_0: geometric_column(m,o,w,i,0); */
    /*@ assert stored_component_1: geometric_column(m,o,w,i,1); */
    /*@ assert stored_component_2: geometric_column(m,o,w,i,2); */
    /*@ assert prior_prefix_after_write: geometric_prefix(m,o,w,i); */
    /*@ assert current_column_complete:
      geometric_column(m,o,w,i,0) && geometric_column(m,o,w,i,1) &&
      geometric_column(m,o,w,i,2); */
    /*@ assert extended_prefix: geometric_prefix(m,o,w,i+1); */
}

/*@ requires \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16;
    requires \forall integer j; 0 <= j < m->count ==>
      \initialized(&m->joints[j].kind) &&
      (m->joints[j].kind == NC_REVOLUTE || m->joints[j].kind == NC_PRISMATIC);
    requires \valid_read(o) && \initialized(&o->position_only) && \initialized(&o->orientation_scale);
    requires \is_finite(o->orientation_scale) && 0 <= o->orientation_scale <= 1e6;
    requires \valid(w) && \initialized(w->end.p+(0..2));
    requires \forall integer j; 0 <= j < m->count ==>
      \initialized(w->origins[j]+(0..2)) && \initialized(w->axes[j]+(0..2));
    requires \forall integer k; 0 <= k < 3 ==>
      \is_finite(w->end.p[k]) && -1e30 <= w->end.p[k] <= 1e30;
    requires \forall integer j,k; 0 <= j < m->count && 0 <= k < 3 ==>
      \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30 &&
      \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30;
    requires \separated(w,m) && \separated(w,o);
    terminates \true; exits \false;
    assigns w->jacobian[0][0..m->count-1], w->jacobian[1][0..m->count-1], w->jacobian[2][0..m->count-1], w->jacobian[3][0..m->count-1], w->jacobian[4][0..m->count-1], w->jacobian[5][0..m->count-1];
    ensures input_initialization: \forall char *p; \valid_read{Pre}(p) && \initialized{Pre}(p) ==> \initialized(p);
    ensures jacobian_columns: \forall integer j,k; 0 <= j < m->count && 0 <= k < 3 ==>
      geometric_column(m,o,w,j,k);
    ensures result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
    ensures error_frame: \forall integer k; 0 <= k < 6 && \initialized{Pre}(&w->error[k]) ==>
      \initialized(&w->error[k]) &&
      (\is_finite(w->error[k]) <==> \at(\is_finite(w->error[k]),Pre)) &&
      (real)w->error[k] == \at((real)w->error[k],Pre);
*/

static void chan_jacobian(const nc_model *m, const nc_ik_options *o, nc_ik_workspace *w) {
    const uint32_t n = m->count;
    const double scale = o->position_only ? 0.0 : o->orientation_scale;
    uint32_t i;
    /*@ assert error_jacobian_separation: \forall integer k; 0 <= k < 6 ==>
      \separated(&w->error[k],
        w->jacobian[0]+(0..n-1), w->jacobian[1]+(0..n-1),
        w->jacobian[2]+(0..n-1), w->jacobian[3]+(0..n-1),
        w->jacobian[4]+(0..n-1), w->jacobian[5]+(0..n-1)); */
    /*@ loop invariant 0 <= i <= n;
      loop invariant model_count: n == m->count;
      loop invariant option_scale: (real)scale == (o->position_only ? 0 : (real)o->orientation_scale);
      loop invariant \forall char *p; \valid_read{Pre}(p) && \initialized{Pre}(p) ==> \initialized(p);
      loop invariant cached_inputs: jacobian_cache(w,n);
      loop invariant completed_columns: geometric_prefix(m,o,w,i);
      loop invariant option_numeric: \is_finite(o->orientation_scale) &&
        0 <= o->orientation_scale <= 1e6;
      loop invariant error_frame: \forall integer k; 0 <= k < 6 && \initialized{Pre}(&w->error[k]) ==>
        \initialized(&w->error[k]) &&
        (\is_finite(w->error[k]) <==> \at(\is_finite(w->error[k]),Pre)) &&
        (real)w->error[k] == \at((real)w->error[k],Pre);



      loop assigns i,w->jacobian[0][0..n-1], w->jacobian[1][0..n-1], w->jacobian[2][0..n-1], w->jacobian[3][0..n-1], w->jacobian[4][0..n-1], w->jacobian[5][0..n-1]; loop variant n-i; */
    for (i = 0; i < n; i++) {
        chan_jacobian_column(m, o, w, i, scale);
    }
}

/*@ strategy result_frame_focus:
    \prover("alt-ergo","z3","cvc5",9),
    \tactic("Wp.unfold", \pattern(P_control_out_init(a,b)),
            \children(result_frame_focus));
*/
/* A frame after a store to a cell that was already initialized: unfolded,
 * the provers see the store cell by cell instead of as a whole map. */
/*@ proof result_frame_focus: result_initialization, column_divided_frame,
      column_multiplied_frame, column_subtracted_frame; */
/*@ strategy system_after_unfold:
    \prover("alt-ergo","z3","cvc5",10);
*/
/*@ strategy system_focus:
    \tactic("Wp.unfold", \ingoal(L_chan_gram_sum(a,b,c,d,1+e,f)),
            \children(system_after_unfold)),
    \tactic("Wp.unfold", \ingoal(L_chan_gram_sum(a,b,c,d,0,f)),
            \children(system_after_unfold));
*/
/*@ proof system_focus: gram_initial_fold, gram_recurrence; */
/*@ logic real chan_rhs_sum{L}(nc_ik_workspace *w, integer i,
                                   integer k, double scale) =
      k <= 0 ? 0 : (real)(double)(chan_rhs_sum{L}(w,i,k-1,scale) +
        (real)(double)((real)(double)((real)w->jacobian[k-1][i]*w->error[k-1]) *
                      (k <= 3 ? 1 : (real)scale)));
    logic real chan_gram_sum{L}(nc_ik_workspace *w, integer i, integer j,
                                    integer k, double cost) =
      k <= 0 ? (i == j ? (real)(double)(0.5*(real)cost) : 0) :
        (real)(double)(chan_gram_sum{L}(w,i,j,k-1,cost) +
          (real)(double)((real)w->jacobian[k-1][i]*w->jacobian[k-1][j]));
*/
/*@ requires \valid(w) && 1 <= n <= 16;
    requires \is_finite(scale) && 0 <= scale <= 1e6;
    requires \is_finite(cost) && 0 <= cost;
    requires \forall integer k,j; 0 <= k < 6 && 0 <= j < n ==>
      \initialized(&w->jacobian[k][j]) && \is_finite(w->jacobian[k][j]) &&
      -2e61 <= w->jacobian[k][j] <= 2e61;
    requires \forall integer k; 0 <= k < 6 ==>
      \initialized(&w->error[k]) && \is_finite(w->error[k]) &&
      -2e30 <= w->error[k] <= 2e30;
    terminates \true; exits \false;
    assigns w->rhs[0..n-1], w->h[0..n-1][0..n-1];
    ensures rhs_equation: \forall integer i; 0 <= i < n ==>
      w->rhs[i] == chan_rhs_sum{Pre}(w,i,6,scale);
    ensures matrix_equation: \forall integer i,j; 0 <= j <= i < n ==>
      w->h[i][j] == chan_gram_sum{Pre}(w,i,j,6,cost);
    ensures rhs_initialized: \initialized(w->rhs+(0..n-1));
    ensures rhs_range: \forall integer i; 0 <= i < n ==>
      \is_finite(w->rhs[i]) && -3e98 <= w->rhs[i] <= 3e98;
    ensures matrix_initialized: \forall integer i,j; 0 <= j <= i < n ==>
      \initialized(&w->h[i][j]);
    ensures matrix_range: \forall integer i,j; 0 <= j <= i < n ==>
      \is_finite(w->h[i][j]) && -1.5e308 <= w->h[i][j] <= 1.5e308;
    ensures result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
*/
static inline void chan_system(nc_ik_workspace *w, uint32_t n, double scale, double cost) {
    /*@ loop invariant 0 <= i <= n;
      loop invariant rhs_equations: \forall integer a; 0 <= a < i ==>
        w->rhs[a] == chan_rhs_sum{Pre}(w,a,6,scale);
      loop invariant matrix_equations: \forall integer a,b; 0 <= b <= a < i ==>
        w->h[a][b] == chan_gram_sum{Pre}(w,a,b,6,cost);
      loop invariant completed_rhs: \forall integer a; 0 <= a < i ==>
        \initialized(&w->rhs[a]) && \is_finite(w->rhs[a]) && -3e98 <= w->rhs[a] <= 3e98;
      loop invariant completed_rows: \forall integer a,b; 0 <= b <= a < i ==>
        \initialized(&w->h[a][b]) && \is_finite(w->h[a][b]) &&
        -1.5e308 <= w->h[a][b] <= 1.5e308;
      loop invariant jacobian_values: \forall integer k,j; 0 <= k < 6 && 0 <= j < n ==>
        w->jacobian[k][j] == \at(w->jacobian[k][j],Pre);
      loop invariant error_values: \forall integer k; 0 <= k < 6 ==>
        w->error[k] == \at(w->error[k],Pre);
      loop invariant jacobian_inputs: \forall integer k,j; 0 <= k < 6 && 0 <= j < n ==>
        \initialized(&w->jacobian[k][j]) && \is_finite(w->jacobian[k][j]) &&
        -2e61 <= w->jacobian[k][j] <= 2e61;
      loop invariant error_inputs: \forall integer k; 0 <= k < 6 ==>
        \initialized(&w->error[k]) && \is_finite(w->error[k]) &&
        -2e30 <= w->error[k] <= 2e30;
      loop invariant result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
      loop assigns i, w->rhs[0..n-1], w->h[0..n-1][0..n-1];
      loop variant n-i;
  */
    for (uint32_t i = 0; i < n; i++) {
        w->rhs[i] = 0.0;
        /*@ loop invariant 0 <= k <= 6;
        loop invariant \initialized(&w->rhs[i]) && \is_finite(w->rhs[i]);
        loop invariant rhs_equation: w->rhs[i] == chan_rhs_sum{Pre}(w,i,k,scale);
        loop invariant rhs_partial_range: -(integer)k*5e97 <= w->rhs[i] <= (integer)k*5e97;
      loop invariant jacobian_values: \forall integer k,j; 0 <= k < 6 && 0 <= j < n ==>
        w->jacobian[k][j] == \at(w->jacobian[k][j],Pre);
      loop invariant error_values: \forall integer k; 0 <= k < 6 ==>
        w->error[k] == \at(w->error[k],Pre);
      loop invariant jacobian_inputs: \forall integer k,j; 0 <= k < 6 && 0 <= j < n ==>
        \initialized(&w->jacobian[k][j]) && \is_finite(w->jacobian[k][j]) &&
        -2e61 <= w->jacobian[k][j] <= 2e61;
      loop invariant error_inputs: \forall integer k; 0 <= k < 6 ==>
        \initialized(&w->error[k]) && \is_finite(w->error[k]) &&
        -2e30 <= w->error[k] <= 2e30;
        loop invariant result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
      loop assigns k, w->rhs[i]; loop variant 6-k;
    */
        for (uint32_t k = 0; k < 6; k++)
            /*@ assert rhs_pointwise_ranges:
          \is_finite(w->jacobian[k][i]) && -2e61 <= w->jacobian[k][i] <= 2e61 &&
          \is_finite(w->error[k]) && -2e30 <= w->error[k] <= 2e30;
      */
            /*@ assert rhs_pointwise_inputs:
          \let row = (integer)k; \let col = (integer)i;
          (real)w->jacobian[k][i] == (real)\at(w->jacobian[row][col],Pre) &&
          (real)w->error[k] == (real)\at(w->error[row],Pre);
      */
            /*@ assert rhs_recurrence:
          \let row = (integer)k; \let col = (integer)i;
          chan_rhs_sum{Pre}(w,i,k+1,scale) ==
            (real)(double)(chan_rhs_sum{Pre}(w,i,k,scale) +
              (real)(double)((real)(double)((real)\at(w->jacobian[row][col],Pre)*
                (real)\at(w->error[row],Pre)) * (k < 3 ? 1 : (real)scale)));
      */
            w->rhs[i] += w->jacobian[k][i] * w->error[k] * (k < 3 ? 1.0 : scale);
        /*@ loop invariant 0 <= j <= i+1;
        loop invariant previous_equations: \forall integer a,b; 0 <= b <= a < i ==>
          w->h[a][b] == chan_gram_sum{Pre}(w,a,b,6,cost);
        loop invariant column_equations: \forall integer b; 0 <= b < j ==>
          w->h[i][b] == chan_gram_sum{Pre}(w,i,b,6,cost);
        loop invariant previous_rows: \forall integer a,b; 0 <= b <= a < i ==>
          \initialized(&w->h[a][b]) && \is_finite(w->h[a][b]) &&
          -1.5e308 <= w->h[a][b] <= 1.5e308;
        loop invariant completed_columns: \forall integer b; 0 <= b < j ==>
          \initialized(&w->h[i][b]) && \is_finite(w->h[i][b]) &&
          -1.5e308 <= w->h[i][b] <= 1.5e308;
      loop invariant jacobian_values: \forall integer k,j; 0 <= k < 6 && 0 <= j < n ==>
        w->jacobian[k][j] == \at(w->jacobian[k][j],Pre);
      loop invariant error_values: \forall integer k; 0 <= k < 6 ==>
        w->error[k] == \at(w->error[k],Pre);
      loop invariant jacobian_inputs: \forall integer k,j; 0 <= k < 6 && 0 <= j < n ==>
        \initialized(&w->jacobian[k][j]) && \is_finite(w->jacobian[k][j]) &&
        -2e61 <= w->jacobian[k][j] <= 2e61;
      loop invariant error_inputs: \forall integer k; 0 <= k < 6 ==>
        \initialized(&w->error[k]) && \is_finite(w->error[k]) &&
        -2e30 <= w->error[k] <= 2e30;
        loop invariant result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
      loop assigns j, w->h[i][0..i]; loop variant i+1-j;
    */
        for (uint32_t j = 0; j <= i; j++) {
            double value = i == j ? 0.5 * cost : 0.0;
            /*@ assert gram_initial_value:
          (real)value == (i == j ? (real)(double)(0.5*(real)cost) : 0); */
            /*@ assert gram_initial_fold:
          chan_gram_sum{Pre}(w,i,j,0,cost) ==
            (i == j ? (real)(double)(0.5*(real)cost) : 0); */
            /*@ loop invariant 0 <= k <= 6;
          loop invariant \is_finite(value);
          loop invariant gram_equation: value == chan_gram_sum{Pre}(w,i,j,k,cost);
          loop invariant gram_partial_range: -(9+(integer)k)*1e307 <= value <= (9+(integer)k)*1e307;
          loop invariant result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
      loop assigns k, value; loop variant 6-k;
      */
            for (uint32_t k = 0; k < 6; k++)
                /*@ assert gram_pointwise_ranges:
            \is_finite(w->jacobian[k][i]) && -2e61 <= w->jacobian[k][i] <= 2e61 &&
            \is_finite(w->jacobian[k][j]) && -2e61 <= w->jacobian[k][j] <= 2e61;
        */
                /*@ assert gram_pointwise_inputs:
            \let row = (integer)k; \let col = (integer)i; \let other = (integer)j;
            (real)w->jacobian[k][i] == (real)\at(w->jacobian[row][col],Pre) &&
            (real)w->jacobian[k][j] == (real)\at(w->jacobian[row][other],Pre);
        */
                /*@ assert gram_recurrence:
            \let row = (integer)k; \let col = (integer)i; \let other = (integer)j;
            chan_gram_sum{Pre}(w,i,j,k+1,cost) ==
              (real)(double)(chan_gram_sum{Pre}(w,i,j,k,cost) +
                (real)(double)((real)\at(w->jacobian[row][col],Pre)*
                  (real)\at(w->jacobian[row][other],Pre)));
        */
                value += w->jacobian[k][i] * w->jacobian[k][j];
            w->h[i][j] = value;
        }
    }
}

/*@ requires \valid(w) && 1 <= n <= 16;
    requires \forall integer a,b; 0 <= b <= a < n ==>
      \initialized(&w->h[a][b]) && \is_finite(w->h[a][b]);
    requires \forall integer a; 0 <= a < n ==>
      \initialized(&w->rhs[a]) && \is_finite(w->rhs[a]);
    terminates \true; exits \false;
    assigns w->h[0..n-1][0..n-1], w->rhs[0..n-1], w->step[0..n-1];
    ensures result_status: \result == 0 || \result == 1;
    ensures step_initialized: \result == 1 ==> \initialized(w->step+(0..n-1));
    ensures step_finite: \result == 1 ==> (\forall integer a; 0 <= a < n ==> \is_finite(w->step[a]));
    ensures positive_pivots: \result == 1 ==> (\forall integer a; 0 <= a < n ==> w->h[a][a] > 0);
    ensures lower_finite: \forall integer a,b; 0 <= b <= a < n ==>
      \initialized(&w->h[a][b]) && \is_finite(w->h[a][b]);
    ensures rhs_finite: \forall integer a; 0 <= a < n ==>
      \initialized(&w->rhs[a]) && \is_finite(w->rhs[a]);
    ensures result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
*/
static inline int chan_factorization(nc_ik_workspace *w, uint32_t n) {
    /* Full unbounded system; fixed-capacity in-place LDL with finite guards. */
    /*@
      loop invariant factor_index: 0 <= k <= n;
      loop invariant factor_lower: \forall integer a,b; 0 <= b <= a < n ==>
          \initialized(&w->h[a][b]) && \is_finite(w->h[a][b]);
      loop invariant factor_rhs: \forall integer a; 0 <= a < n ==>
          \initialized(&w->rhs[a]) && \is_finite(w->rhs[a]);
      loop invariant factor_positive: \forall integer a; 0 <= a < k ==> w->h[a][a] > 0;
      loop invariant result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
      loop assigns k, w->h[0..n-1][0..n-1], w->rhs[0..n-1];
      loop variant n-k;
  */
    for (uint32_t k = 0; k < n; k++) {
        const double pivot = w->h[k][k];
        if (!(pivot > 0.0) || !isfinite(pivot) || !isfinite(w->rhs[k]))
            return 0;
        /*@
      loop invariant column_index: k+1 <= i <= n;
      loop invariant column_lower: \forall integer a,b; 0 <= b <= a < n ==>
          \initialized(&w->h[a][b]) && \is_finite(w->h[a][b]);
      loop invariant column_rhs: \forall integer a; 0 <= a < n ==>
          \initialized(&w->rhs[a]) && \is_finite(w->rhs[a]);
      loop invariant column_positive: \forall integer a; 0 <= a < k ==> w->h[a][a] > 0;
      loop invariant column_pivot: \is_finite(pivot) && pivot > 0;
      loop invariant column_diagonal_value: w->h[k][k] == pivot;
      loop invariant result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
      loop assigns i, w->h[k+1..n-1][k], w->rhs[k+1..n-1];
      loop variant n-i;
  */
        for (uint32_t i = k + 1; i < n; i++) {
            /* Each call writes one cell of w; the result frame is restated
             * after each so that no goal crosses more than one write. */
            if (!isfinite(w->h[i][k]) || !ldl_divide(w->h[i][k], pivot, &w->h[i][k]))
                return 0;
            /*@ assert column_divided_frame: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
                  \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r); */
            double product = 0.0;
            if (!isfinite(w->rhs[i]) || !ldl_multiply(w->h[i][k], w->rhs[k], &product))
                return 0;
            /*@ assert column_multiplied_frame: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
                  \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r); */
            if (!ldl_subtract(w->rhs[i], product, &w->rhs[i]))
                return 0;
            /*@ assert column_subtracted_frame: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
                  \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r); */
        }
        /*@
      loop invariant row_index: k+1 <= i <= n;
      loop invariant row_lower: \forall integer a,b; 0 <= b <= a < n ==>
          \initialized(&w->h[a][b]) && \is_finite(w->h[a][b]);
      loop invariant row_rhs: \forall integer a; 0 <= a < n ==>
          \initialized(&w->rhs[a]) && \is_finite(w->rhs[a]);
      loop invariant row_positive: \forall integer a; 0 <= a < k ==> w->h[a][a] > 0;
      loop invariant row_pivot: \is_finite(pivot) && pivot > 0;
      loop invariant row_diagonal_value: w->h[k][k] == pivot;
      loop invariant result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
      loop assigns i, w->h[k+1..n-1][k+1..n-1];
      loop variant n-i;
  */
        for (uint32_t i = k + 1; i < n; i++) {
            double weighted = 0.0;
            if (!ldl_multiply(w->h[i][k], pivot, &weighted))
                return 0;
            /*@
      loop invariant update_index: k+1 <= j <= i;
      loop invariant update_lower: \forall integer a,b; 0 <= b <= a < n ==>
          \initialized(&w->h[a][b]) && \is_finite(w->h[a][b]);
      loop invariant update_rhs: \forall integer a; 0 <= a < n ==>
          \initialized(&w->rhs[a]) && \is_finite(w->rhs[a]);
      loop invariant update_positive: \forall integer a; 0 <= a < k ==> w->h[a][a] > 0;
      loop invariant update_pivot: \is_finite(pivot) && pivot > 0;
      loop invariant update_weighted: \is_finite(weighted);
      loop invariant update_diagonal_value: w->h[k][k] == pivot;
      loop invariant result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
      loop assigns j, w->h[i][k+1..i-1];
      loop variant i-j;
  */
            for (uint32_t j = k + 1; j < i; j++) {
                double product = 0.0;
                if (!isfinite(w->h[i][j]) || !ldl_multiply(weighted, w->h[j][k], &product) ||
                    !ldl_subtract(w->h[i][j], product, &w->h[i][j]))
                    return 0;
            }
            double diagonal_product = 0.0;
            if (!isfinite(w->h[i][i]) || !ldl_multiply(weighted, w->h[i][k], &diagonal_product) ||
                !ldl_subtract(w->h[i][i], diagonal_product, &w->h[i][i]))
                return 0;
        }
    }
    /*@
      loop invariant back_index: 0 <= i <= n;
      loop invariant back_lower: \forall integer a,b; 0 <= b <= a < n ==>
          \initialized(&w->h[a][b]) && \is_finite(w->h[a][b]);
      loop invariant back_rhs: \forall integer a; 0 <= a < n ==>
          \initialized(&w->rhs[a]) && \is_finite(w->rhs[a]);
      loop invariant back_positive: \forall integer a; 0 <= a < n ==> w->h[a][a] > 0;
      loop invariant back_steps: \forall integer a; i <= a < n ==> \initialized(&w->step[a]) && \is_finite(w->step[a]);
      loop invariant result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
      loop assigns i, w->step[0..n-1];
      loop variant i;
  */
    for (uint32_t i = n; i > 0; i--) {
        const uint32_t row = i - 1;
        double value = 0.0;
        if (!isfinite(w->rhs[row]) || !ldl_divide(w->rhs[row], w->h[row][row], &value))
            return 0;
        /*@
      loop invariant back_update_index: i <= j <= n;
      loop invariant back_update_value: \is_finite(value);
      loop invariant back_update_steps: \forall integer a; i <= a < n ==> \initialized(&w->step[a]) && \is_finite(w->step[a]);
      loop invariant result_initialization: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
      \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
      loop assigns j, value;
      loop variant n-j;
  */
        for (uint32_t j = i; j < n; j++) {
            double product = 0.0;
            if (!ldl_multiply(w->h[j][row], w->step[j], &product) ||
                !ldl_subtract(value, product, &value))
                return 0;
        }
        if (!isfinite(value))
            return 0;
        w->step[row] = value;
    }
    return 1;
}

/*@ ghost
/@ requires 1 <= n <= 16;
    requires \valid_read(w);
    requires \forall integer j,k; 0 <= j < n && 0 <= k < 3 ==>
      geometric_column(m,o,w,j,k);
    terminates \true; exits \false; assigns \nothing;
    ensures numeric_rows: \forall integer j,k; 0 <= j < n && 0 <= k < 6 ==>
      \initialized(&w->jacobian[k][j]) && \is_finite(w->jacobian[k][j]) &&
      -2e61 <= w->jacobian[k][j] <= 2e61;
@/
void jacobian_numeric_rows(const nc_model *m, const nc_ik_options *o,
                           const nc_ik_workspace *w, uint32_t n) {
  /@ loop invariant 0 <= j <= n;
      loop invariant completed_columns: \forall integer a,k;
        0 <= a < j && 0 <= k < 6 ==>
        \initialized(&w->jacobian[k][a]) && \is_finite(w->jacobian[k][a]) &&
        -2e61 <= w->jacobian[k][a] <= 2e61;
      loop assigns j;
      loop variant n-j;
  @/
  for (uint32_t j = 0; j < n; ++j) {
    /@ loop invariant 0 <= k <= 6;
        loop invariant completed_rows: \forall integer b; 0 <= b < k ==>
          \initialized(&w->jacobian[b][j]) && \is_finite(w->jacobian[b][j]) &&
          -2e61 <= w->jacobian[b][j] <= 2e61;
        loop assigns k;
        loop variant 6-k;
    @/
    for (uint32_t k = 0; k < 6; ++k) {
      if (k < 3) {
        /@ assert linear_column: geometric_column(m,o,w,j,k); @/
      } else {
        /@ assert angular_column: geometric_column(m,o,w,j,k-3); @/
      }
      /@ assert numeric_entry:
        \initialized(&w->jacobian[k][j]) && \is_finite(w->jacobian[k][j]) &&
        -2e61 <= w->jacobian[k][j] <= 2e61; @/
    }
  }
}
*/

/* OPEN callee contract. In particular it does not assert an unproved bound on
 * a successful step or hide the pending overflow proof inside factorization. */
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(o) && control_options_init(o,m->count) && control_options_quality(o,m->count);
    requires \valid(w) && \initialized(&w->end) && fk_cache_initialized(w,m->count);
    requires \initialized(w->error+(0..5));
    requires jacobian_cache(w,m->count);
    requires \forall integer k; 0 <= k < 6 ==> \is_finite(w->error[k]) && -2e30 <= w->error[k] <= 2e30;
    requires \is_finite(cost) && 0 <= cost;
    requires \separated(w,m) && \separated(w,o);
    requires \separated(m+(..),&__fc_errno) && \separated(o+(..),&__fc_errno);
    requires \separated(w+(..),&__fc_errno);
    terminates \true;
    exits \false;
    assigns w->jacobian[0..5][0..m->count-1],w->h[0..m->count-1][0..m->count-1],
        w->rhs[0..m->count-1],w->step[0..m->count-1];
    ensures \result == 0 || \result == 1;
    ensures chan_step_initialized: \result == 1 ==> \initialized(w->step+(0..m->count-1));
    ensures \result == 1 ==> (\forall integer j; 0 <= j < m->count ==> \is_finite(w->step[j]));

    ensures \forall nc_ik_result *r; \valid_read{Pre}(r) &&
        \separated(r,w) && control_out_init{Pre}(r) ==> control_out_init(r);
*/
static int chan_step(const nc_model *m, const nc_ik_options *o, nc_ik_workspace *w, double cost) {
    const uint32_t n = m->count;
    const double scale = o->position_only ? 0.0 : o->orientation_scale;
    chan_jacobian(m, o, w);
    /*@ ghost jacobian_numeric_rows(m,o,w,n); */
    chan_system(w, n, scale, cost);
    return chan_factorization(w, n);
}

/* Adapted revolute normalization routine.
 * Copyright (c) 2020 Peter Corke and Jesse Haviland, MIT;
 * see research/licenses/normalization-MIT.txt.
 */

/* Only count, active kinds/limits and q are read. Full rigid-pose quality is
 * not needed by this numerical normalization operation. The solver still
 * validates model quality, returned limits and recomputed pose afterwards. */
/*@ requires \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16;
    requires \forall integer j; 0 <= j < m->count ==>
        \initialized(&m->joints[j].kind) && \initialized(&m->joints[j].lower) &&
        \initialized(&m->joints[j].upper);
    requires \forall integer j; 0 <= j < m->count ==>
        (m->joints[j].kind == NC_REVOLUTE || m->joints[j].kind == NC_PRISMATIC) &&
        \is_finite(m->joints[j].lower) && \is_finite(m->joints[j].upper) &&
        -1e6 <= m->joints[j].lower <= m->joints[j].upper <= 1e6;
    requires \valid(q+(0..15)) && \initialized(q+(0..m->count-1));
    requires \forall integer j; 0 <= j < m->count ==>
        \is_finite(q[j]) && -1e6 <= q[j] <= 1e6;
    requires \separated(q+(0..15),m);
    requires \separated(m+(..),&__fc_errno) && \separated(q+(..),&__fc_errno);
    terminates \true;
    exits \false;
    assigns q[0..m->count-1];
    ensures normalization_initialized: \initialized(q+(0..m->count-1));
    ensures normalization_finite: \forall integer j; 0 <= j < m->count ==>
        \is_finite(q[j]) && -3e6 <= q[j] <= 3e6;
    ensures normalization_passthrough: \forall integer j; 0 <= j < m->count &&
        (m->joints[j].kind == NC_PRISMATIC ||
         m->joints[j].lower <= \old(q[j]) <= m->joints[j].upper) ==> q[j] == \old(q[j]);
    ensures normalization_result_frame: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
        \separated(r,q+(0..15)) && control_out_init{Pre}(r) ==> control_out_init(r);
*/

static void chan_normalize(const nc_model *m, double q[NC_IK_MAX_DOF]) {
    const double pi = 0x1.921fb54442d18p+1, tau = 0x1.921fb54442d18p+2;
    uint32_t i, k;
    /*@ loop invariant 0 <= i <= m->count;
      loop invariant \initialized(q+(0..m->count-1));
      loop invariant \forall integer j; 0 <= j < i ==>
          \is_finite(q[j]) && -3e6 <= q[j] <= 3e6;
      loop invariant \forall integer j; i <= j < m->count ==> q[j] == \at(q[j],Pre) &&
          \is_finite(q[j]) && -1e6 <= q[j] <= 1e6;
      loop invariant \forall integer j; 0 <= j < i &&
          (m->joints[j].kind == NC_PRISMATIC ||
           m->joints[j].lower <= \at(q[j],Pre) <= m->joints[j].upper) ==> q[j] == \at(q[j],Pre);
      loop invariant \forall char *p; \valid_read{Pre}(p) && \initialized{Pre}(p) ==> \initialized(p);
      loop assigns i,k,q[0..m->count-1]; loop variant m->count-i; */
    for (i = 0; i < m->count; i++) {
        const double lower = m->joints[i].lower, upper = m->joints[i].upper;
        if (m->joints[i].kind == NC_PRISMATIC || (lower <= q[i] && q[i] <= upper))
            continue;
        double angle = q[i];
        if (!(angle >= -pi && angle < pi)) {
            angle = fmod(angle + pi, tau);
            if (angle < 0.0)
                angle += tau;
            angle -= pi;
        }
        /*@ assert \is_finite(angle) && -10 <= angle <= 10; */
        if (angle < lower) {
            const double quotient = (lower - angle) / tau;
            /*@ assert \is_finite(quotient) && -200000 <= quotient <= 200000; */
            double turns = 0.0;
            turns = ceil(quotient);
            /*@ assert \is_finite(turns) && -200001 <= turns <= 200001; */
            const double displacement = tau * turns;
            /*@ assert \is_finite(displacement) && -1500000 <= displacement <= 1500000; */
            angle += displacement;
        } else if (angle > upper) {
            const double quotient = (angle - upper) / tau;
            /*@ assert \is_finite(quotient) && -200000 <= quotient <= 200000; */
            double turns = 0.0;
            turns = ceil(quotient);
            /*@ assert \is_finite(turns) && -200001 <= turns <= 200001; */
            const double displacement = tau * turns;
            /*@ assert \is_finite(displacement) && -1500000 <= displacement <= 1500000; */
            angle -= displacement;
        }
        /*@ assert \is_finite(angle) && -3e6 <= angle <= 3e6; */
        if (!(lower <= angle && angle <= upper)) {
            const double bounds[2] = {lower, upper};
            /*@ loop invariant 0 <= k <= 2;
          loop invariant \is_finite(angle) && -3e6 <= angle <= 3e6;
          loop assigns k,angle; loop variant 2-k; */
            for (k = 0; k < 2; k++) {
                /*@ assert \is_finite(q[i]) && -1e6 <= q[i] <= 1e6; */
                /*@ assert \is_finite(bounds[k]) && -1e6 <= bounds[k] <= 1e6; */
                const double quotient = (q[i] - bounds[k]) / tau;
                /*@ assert \is_finite(quotient) && -400000 <= quotient <= 400000; */
                double turns = 0.0;
                turns = round(quotient);
                /*@ assert \is_finite(turns) && -400001 <= turns <= 400001; */
                if (turns != 0.0 && bounds[k] + turns * tau == q[i]) {
                    angle = bounds[k];
                    break;
                }
            }
        }
        q[i] = angle;
        /*@ assert \forall char *p; \valid_read{Pre}(p) && \initialized{Pre}(p) ==> \initialized(p); */
    }
}

/* nc_ik_solve_fast's phases, each proved on its own: as one function the
 * provers time out on its paths. */
/* evaluate with solve_evaluate's block footprint, for a q that is only in the
 * domain: the fast path does not keep q within the joint limits. */
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) && control_options_quality(o,m->count);
    requires \valid_read(q+(0..15)) && \initialized(q+(0..m->count-1));
    requires control_q_domain(q,m->count) && \valid(w) && \valid(e);
    requires \separated(e,w) && \separated(e,m) && \separated(e,target);
    requires \separated(e,o) && \separated(e,q+(0..15));
    requires \separated(w,m) && \separated(w,target) && \separated(w,o);
    requires \separated(q+(0..15),w->links+(0..15),&w->end,((double *)w->axes)+(0..47),
        ((double *)w->origins)+(0..47),w->error+(0..5));
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(q+(..),&__fc_errno) && \separated(e+(..),&__fc_errno);
    terminates \true; exits \false;
    assigns w->links[0..15],w->end,((double *)w->axes)[0..47],((double *)w->origins)[0..47],
        w->error[0..5],*e;
    ensures fast_evaluate_status: \result == 0 || \result == 1;
    ensures fast_evaluate_errors: \result == 1 ==> \initialized(&e->position) &&
        \initialized(&e->angle) && \initialized(&e->cost) &&
        \is_finite(e->position) && 0 <= e->position && \is_finite(e->angle) && 0 <= e->angle &&
        \is_finite(e->cost) && 0 <= e->cost;
    ensures fast_evaluate_bounded: \result == 1 ==> e->position <= 2e50 && e->angle <= 2e30;
    ensures fast_evaluate_q: \initialized(q+(0..m->count-1)) && control_q_domain(q,m->count);
    ensures fast_evaluate_ready: \result == 1 ==> search_linear_inputs(w,m->count) &&
        \initialized(&w->end) && fk_cache_initialized(w,m->count);
    ensures fast_evaluate_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures fast_evaluate_result_frame: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
        \separated(r,w) && \separated(r,e) && \separated(r,m) && control_out_init{Pre}(r) &&
        control_q_limits{Pre}(m,r->q+0,m->count) ==>
        control_out_init(r) && control_q_limits(m,r->q+0,m->count) &&
        r->status == \at(r->status,Pre) && r->iterations == \at(r->iterations,Pre);
    ensures fast_evaluate_bounded_frame: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
        \separated(r,w) && \separated(r,e) && solve_out_bounded{Pre}(r) ==>
        solve_out_bounded(r);
*/
static int fast_evaluate(const nc_model *m, const nc_pose *target, const double *q,
                         const nc_ik_options *o, nc_ik_workspace *w, solve_errors *e) {
    return evaluate(m, target, q, o, w, &e->position, &e->angle, &e->cost);
}

/* A finite step added to a joint within 1e6 stays finite: the exact sum is at
 * most DBL_MAX + 1e6, below DBL_MAX plus half its ulp, so it rounds to at
 * most DBL_MAX. */
/*@ check lemma fast_step_fits: \forall double q, s;
      \is_finite(q) && -1e6 <= q <= 1e6 && \is_finite(s) ==> \is_finite(\add_double(q,s));
*/
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(seed+(0..15)) && \initialized(seed+(0..m->count-1));
    requires \valid(w) && \valid(out) && \separated(w,out);
    requires \separated(w,m) && \separated(out,m);
    requires \separated(w,seed+(0..15)) && \separated(out,seed+(0..15));
    requires \separated(seed+(..),&__fc_errno) && \separated(m+(..),&__fc_errno);
    requires control_out_init(out);
    terminates \true; exits \false;
    assigns w->q[0..m->count-1],out->q[0..m->count-1];
    ensures seed_status: \result == 0 || \result == 1;
    ensures seed_initialized: control_out_init(out);
    ensures seed_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures seed_ready: \result == 1 ==> \initialized(w->q+(0..m->count-1)) &&
        control_q_limits(m,w->q+0,m->count) && control_q_limits(m,out->q+0,m->count);
*/
static int fast_seed(const nc_model *m, const double seed[NC_IK_MAX_DOF], nc_ik_workspace *w,
                     nc_ik_result *out) {
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant control_out_init(out);
        loop invariant seed_prefix: \initialized(w->q+(0..i-1)) &&
            control_q_limits(m,w->q+0,i) && control_q_limits(m,out->q+0,i);
        loop assigns i,w->q[0..m->count-1],out->q[0..m->count-1];
        loop variant m->count-i; */
    for (uint32_t i = 0; i < m->count; i++) {
        if (!isfinite(seed[i]))
            return 0;
        /*@ assert seed_joint: \is_finite(m->joints[i].lower) && \is_finite(m->joints[i].upper) &&
              m->joints[i].lower <= m->joints[i].upper; */
        out->q[i] = w->q[i] = (seed[i] < m->joints[i].lower
                                   ? m->joints[i].lower
                                   : (seed[i] > m->joints[i].upper ? m->joints[i].upper : seed[i]));
        /*@ assert seed_stored: \is_finite(w->q[i]) &&
              m->joints[i].lower <= w->q[i] <= m->joints[i].upper && out->q[i] == w->q[i]; */
    }
    return 1;
}

/*@ requires \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16;
    requires \valid_read(w) && \initialized(w->q+(0..m->count-1));
    requires \separated(w+(..),&__fc_errno);
    terminates \true; exits \false;
    assigns \nothing;
    ensures domain_status: \result == 0 || \result == 1;
    ensures domain_ok: \result == 1 ==> control_q_domain((double *)w->q+0,m->count);
*/
static int fast_domain(const nc_model *m, const nc_ik_workspace *w) {
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant domain_prefix: control_q_domain((double *)w->q+0,i);
        loop assigns i; loop variant m->count-i; */
    for (uint32_t i = 0; i < m->count; i++)
        if (!isfinite(w->q[i]) || fabs(w->q[i]) > 1e6)
            return 0;
    return 1;
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(w) && \valid(out) && \separated(out,w) && \separated(out,m);
    requires \valid_read(target) && \valid_read(o) && \separated(out,target) && \separated(out,o);
    requires \initialized(w->q+(0..m->count-1)) && control_q_limits(m,(double *)w->q+0,m->count);
    requires control_out_init(out);
    terminates \true; exits \false;
    assigns out->q[0..15],(&out->position_error)[0..0],(&out->angle_error)[0..0];
    ensures record_initialized: control_out_init(out);
    ensures record_bounded: \is_finite(position) && 0 <= position <= 2e50 &&
        \is_finite(angle) && 0 <= angle <= 2e30 ==> solve_out_bounded(out);
    ensures record_limits: control_q_limits(m,out->q+0,m->count);
    ensures record_counts: out->status == \old(out->status) &&
        out->iterations == \old(out->iterations);
    ensures record_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures record_q: \initialized(w->q+(0..m->count-1)) &&
        control_q_limits(m,(double *)w->q+0,m->count) &&
        (control_q_domain{Pre}((double *)w->q+0,m->count) ==>
          control_q_domain((double *)w->q+0,m->count));    ensures record_end: \initialized{Pre}(w->end.r+(0..8)) &&
        \initialized{Pre}(w->end.p+(0..2)) ==>
        \initialized(w->end.r+(0..8)) && \initialized(w->end.p+(0..2));
    ensures record_links: m->count <= 16 && (\forall integer j; 0 <= j < m->count ==>
          \initialized{Pre}(w->links[j].r+(0..8)) && \initialized{Pre}(w->links[j].p+(0..2))) ==>
        (\forall integer j; 0 <= j < m->count ==>
          \initialized(w->links[j].r+(0..8)) && \initialized(w->links[j].p+(0..2)));
    ensures record_vectors: m->count <= 16 && (\forall integer j; 0 <= j < m->count ==>
          \initialized{Pre}(w->axes[j]+(0..2)) && \initialized{Pre}(w->origins[j]+(0..2))) ==>
        (\forall integer j; 0 <= j < m->count ==>
          \initialized(w->axes[j]+(0..2)) && \initialized(w->origins[j]+(0..2)));
    ensures record_inputs: m->count <= 16 &&
        search_linear_inputs{Pre}((nc_ik_workspace *)w,m->count) ==>
        search_linear_inputs((nc_ik_workspace *)w,m->count);
*/
static void fast_record(const nc_model *m, const nc_ik_workspace *w, nc_ik_result *out,
                        double position, double angle)
/*@ ghost (const nc_pose *target, const nc_ik_options *o) */ {
    /* solve_copy_kept is the same loop, with its frame stated; it goes first
     * so that its preconditions are the entry's. */
    solve_copy_kept(m, w->q, out) /*@ ghost (target, o) */;
    out->position_error = position;
    out->angle_error = angle;
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \valid_read(w) && \valid(out);
    requires \separated(out,w) && \separated(out,m) && \separated(out,target) &&
        \separated(out,o);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(w+(..),&__fc_errno) && \separated(out+(..),&__fc_errno);
    requires \initialized(w->q+(0..m->count-1)) && control_q_limits(m,w->q+0,m->count);
    requires control_out_init(out);
    requires converge_bounds: \is_finite(position) && 0 <= position <= o->position_tolerance &&
        \is_finite(angle) && 0 <= angle && (o->position_only != 0 || angle <= o->angle_tolerance);
    requires converge_trace: solve_converged_trace(m,&w->q[0],target,position,angle);
    terminates \true; exits \false;
    assigns out->q[0..m->count-1],out->position_error,out->angle_error,out->status;
    ensures converge_status: out->status == NC_IK_CONVERGED;
    ensures converge_initialized: control_out_init(out);
    ensures converge_limits: control_q_limits(m,out->q+0,m->count);
    ensures converge_result: solve_converged_result((nc_model *)m,(nc_pose *)target,
        (nc_ik_options *)o,*out);
    ensures converge_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void fast_converge(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                          const nc_ik_workspace *w, nc_ik_result *out, double position,
                          double angle) {
    (void)target;
    (void)o;
    /* solve_copy is the same loop; as a call its frame is a range, which the
     * provers carry past where they do not carry single stores. */
    solve_copy(m, w->q, out);
    /*@ assert converge_copied_q: \forall integer j; 0 <= j < \at(m->count,Pre) ==>
          \at((real)w->q[j],Pre) == (real)out->q[j]; */
    out->position_error = position;
    out->angle_error = angle;
    out->status = NC_IK_CONVERGED;
    /*@ assert converge_out_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert converge_out_q: \forall integer j; 0 <= j < \at(m->count,Pre) ==>
          \at((real)w->q[j],Pre) == (real)out->q[j]; */
    /*@ assert converge_out_inputs:
          solve_trace_inputs{Pre,Here}((nc_model *)m,&w->q[0],&out->q[0]); */
    /*@ assert converge_out_target: fk_pose_numeric_equal{Pre,Here}(target) &&
          fk_pose_numeric_equal{Here,Pre}(target); */
    /*@ assert converge_out_trace:
          solve_converged_trace(m,out->q+0,target,out->position_error,out->angle_error); */
    /*@ assert converge_held: solve_converged_held((nc_model *)m,*out,(nc_pose *)target); */
}

/* Returns 1 when the solve is finished, with out->status set. */
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \valid(w) && \valid(out) && \valid(e);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(e,w) && \separated(e,m) && \separated(e,target) &&
        \separated(e,o) && \separated(e,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(e+(..),&__fc_errno);
    requires \initialized(w->q+(0..m->count-1)) && control_q_domain(w->q+0,m->count);
    requires control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE;
    requires control_q_limits(m,out->q+0,m->count);
    terminates \true; exits \false;
    assigns w->q[0..m->count-1],w->links[0..15],w->end,((double *)w->axes)[0..47],
        ((double *)w->origins)[0..47],w->error[0..5],*e,out->q[0..m->count-1],
        out->position_error,out->angle_error,out->status;
    ensures accept_status: \result == 0 || \result == 1;
    ensures accept_initialized: control_out_init(out);
    ensures accept_limits: control_q_limits(m,out->q+0,m->count);
    ensures accept_continue: \result == 0 ==> out->status == NC_IK_NO_CONVERGENCE &&
        \initialized(w->q+(0..m->count-1)) && control_q_domain(w->q+0,m->count) &&
        \initialized(&e->cost) && \is_finite(e->cost) && 0 <= e->cost &&
        search_linear_inputs(w,m->count) && \initialized(&w->end) &&
        fk_cache_initialized(w,m->count);
    ensures accept_finished: \result == 1 ==> out->status == NC_IK_NO_CONVERGENCE ||
        out->status == NC_IK_NUMERIC || out->status == NC_IK_CONVERGED;
    ensures accept_bounded: \at(solve_out_bounded(out),Pre) &&
        out->status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(out);
    ensures accept_converged: out->status == NC_IK_CONVERGED ==>
        solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out);
    ensures accept_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static int fast_accept(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                       nc_ik_workspace *w, nc_ik_result *out, solve_errors *e) {
    chan_normalize(m, w->q);
    /*@ assert accept_normalized_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert accept_normalized_out: control_out_init(out) &&
          control_q_limits(m,out->q+0,m->count); */
    /*@ assert accept_normalized_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out); */
    if (!nc_configuration_valid(m, w->q))
        return 1;
    /*@ assert accept_valid_q: \initialized(w->q+(0..m->count-1)) &&
          control_q_limits(m,w->q+0,m->count); */
    /*@ assert accept_valid_domain: control_q_domain(w->q+0,m->count); */
    /*@ ghost Recheck: ; */
    /* Recompute after normalization: no periodicity/roundoff assumption is
     * allowed to bypass actual final pose and conservative error bounds.
     * solve_evaluate is evaluate with a footprint the frames below get past. */
    if (!solve_evaluate(m, target, w->q, o, w, e)) {
        /*@ assert accept_failed_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert accept_failed_out: control_out_init(out) &&
              control_q_limits(m,out->q+0,m->count); */
        solve_fail(out) /*@ ghost (m, target, o) */;
        return 1;
    }
    /*@ assert accept_evaluated_out: control_out_init(out) &&
          control_q_limits(m,out->q+0,m->count); */
    /*@ assert accept_evaluated_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out); */
    /*@ assert accept_evaluated_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert accept_evaluated_limits: control_q_limits(m,w->q+0,m->count); */
    /*@ assert accept_evaluated_q: control_q_domain(w->q+0,m->count); */
    /*@ assert accept_traced: fk_endpoint_trace(m,w->q+0,&w->end); */
    /*@ assert accept_inputs: control_model_init(m) && model_quality(m) &&
          \initialized(target) && pose_quality(target) && control_options_init(o,m->count) &&
          control_options_quality(o,m->count); */
    /*@ assert accept_model_init: fk_model_initialized(m,m->count); */
    /*@ assert accept_tip_init: \initialized(m->tip.r+(0..8)) && \initialized(m->tip.p+(0..2)); */
    /*@ ghost solve_pose_domain(target); */
    /*@ ghost solve_model_domain(m); */
    double position_bound, angle_bound;
    /*@ assert accept_bound_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert accept_bound_traced: fk_endpoint_trace(m,w->q+0,&w->end); */
    /*@ ghost AcceptBound: ; */
    if (nc_pose_error_bound(m, w->q, target, &w->end, &position_bound, &angle_bound) &&
        position_bound <= o->position_tolerance &&
        (o->position_only || angle_bound <= o->angle_tolerance)) {
        /*@ assert accept_current: solve_converged_trace{AcceptBound}(m,&w->q[0],target,
              position_bound,angle_bound); */
        /*@ assert accept_current_kept: solve_kept{AcceptBound,Here}((nc_model *)m,
              (nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert accept_current_inputs:
              solve_trace_inputs{AcceptBound,Here}((nc_model *)m,&w->q[0],&w->q[0]); */
        /*@ assert accept_current_target: fk_pose_numeric_equal{AcceptBound,Here}(target) &&
              fk_pose_numeric_equal{Here,AcceptBound}(target); */
        /*@ assert accept_current_here: solve_converged_trace(m,&w->q[0],target,
              position_bound,angle_bound); */
        fast_converge(m, target, o, w, out, position_bound, angle_bound);
        /*@ assert accept_result_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert accept_result_pre: solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,
              (nc_ik_options *)o,*out); */
        return 1;
    }
    /*@ assert accept_rejected_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert accept_rejected_out: control_out_init(out) &&
          control_q_limits(m,out->q+0,m->count); */
    /*@ assert accept_rejected_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out); */
    return 0;
}

/* chan_step with a footprint of whole blocks: the frames in fast_advance get
 * past a call that assigns blocks but not past chan_step's two-dimensional
 * ranges. */
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(o) && control_options_init(o,m->count) && control_options_quality(o,m->count);
    requires \valid(w) && \initialized(&w->end) && fk_cache_initialized(w,m->count);
    requires \initialized(w->error+(0..5));
    requires jacobian_cache(w,m->count);
    requires \forall integer k; 0 <= k < 6 ==> \is_finite(w->error[k]) && -2e30 <= w->error[k] <= 2e30;
    requires \is_finite(cost) && 0 <= cost;
    requires \separated(w,m) && \separated(w,o);
    requires \separated(m+(..),&__fc_errno) && \separated(o+(..),&__fc_errno);
    requires \separated(w+(..),&__fc_errno);
    terminates \true; exits \false;
    assigns ((double *)w->jacobian)[0..95],((double *)w->h)[0..255],w->rhs[0..15],
        w->step[0..15];
    ensures advance_chan_status: \result == 0 || \result == 1;
    ensures advance_chan_step: \result == 1 ==> \initialized(w->step+(0..m->count-1)) &&
        (\forall integer j; 0 <= j < m->count ==> \is_finite(w->step[j]));
*/
static int advance_chan(const nc_model *m, const nc_ik_options *o, nc_ik_workspace *w,
                        double cost) {
    return chan_step(m, o, w, cost);
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(o) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \valid(w) && \initialized(&w->end) && fk_cache_initialized(w,m->count);
    requires search_linear_inputs(w,m->count);
    requires \is_finite(cost) && 0 <= cost;
    requires advance_domain: \initialized(w->q+(0..m->count-1)) &&
        control_q_domain(w->q+0,m->count);
    requires \separated(w,m) && \separated(w,o);
    requires \valid_read(target) && \separated(w,target);
    requires \valid_read(out) && \separated(out,w) && \separated(out,m);
    requires advance_out: control_out_init(out) && control_q_limits((nc_model *)m,out->q+0,m->count);
    requires \separated(m+(..),&__fc_errno) && \separated(o+(..),&__fc_errno);
    requires \separated(w+(..),&__fc_errno) && \separated(out+(..),&__fc_errno);
    terminates \true; exits \false;
    assigns ((double *)w->jacobian)[0..95],((double *)w->h)[0..255],w->rhs[0..15],
        w->step[0..15],w->q[0..m->count-1];
    ensures advance_status: \result == 0 || \result == 1;
    ensures advance_initialized: \initialized(w->q+(0..m->count-1));
    ensures advance_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures advance_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures advance_result_frame: control_out_init(out) &&
        control_q_limits((nc_model *)m,out->q+0,m->count) &&
        out->status == \old(out->status) && out->iterations == \old(out->iterations);
*/
static int fast_advance(const nc_model *m, const nc_ik_options *o, nc_ik_workspace *w,
                        double cost) /*@ ghost (const nc_pose *target, const nc_ik_result *out) */ {
    /*@ assert advance_cache: jacobian_cache(w,m->count) && \initialized(w->error+(0..5)) &&
          \forall integer k; 0 <= k < 6 ==> \is_finite(w->error[k]) &&
            -2e30 <= w->error[k] <= 2e30; */
    if (!advance_chan(m, o, w, cost))
        return 0;
    /*@ assert advance_stepped_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert advance_stepped_out: control_out_init(out) &&
          control_q_limits((nc_model *)m,out->q+0,m->count) &&
          out->status == \at(out->status,Pre) && out->iterations == \at(out->iterations,Pre); */
    /*@ assert advance_q_ready: \initialized(w->q+(0..m->count-1)); */
    /* Restated pointwise: equality of doubles does not carry finiteness, and
     * the folded predicate does not get past the call's frame. */
    /*@ assert advance_q_values: \forall integer j; 0 <= j < m->count ==>
          \is_finite(w->q[j]) && -1e6 <= w->q[j] <= 1e6; */
    /*@ assert advance_q_domain: control_q_domain(w->q+0,m->count); */
    /*@ assert advance_step_ready: \initialized(w->step+(0..m->count-1)); */
    /*@ assert advance_step_finite: \forall integer j; 0 <= j < m->count ==> \is_finite(w->step[j]); */
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant \initialized(w->q+(0..m->count-1));
        loop invariant advance_loop_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,
            (nc_ik_options *)o);
        loop invariant advance_out_kept: control_out_init(out) &&
            control_q_limits((nc_model *)m,out->q+0,m->count) &&
            out->status == \at(out->status,Pre) && out->iterations == \at(out->iterations,Pre);
        loop invariant advance_rest: \forall integer j; i <= j < m->count ==>
            \is_finite(w->q[j]) && -1e6 <= w->q[j] <= 1e6 && \is_finite(w->step[j]);
        loop assigns i,w->q[0..m->count-1];
        loop variant m->count-i; */
    for (uint32_t i = 0; i < m->count; i++) {
        /*@ assert advance_fits: \is_finite(\add_double(w->q[i],w->step[i])); */
        w->q[i] += w->step[i];
    }
    return 1;
}

/*@ requires \valid(out) && \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    terminates \true; exits \false;
    assigns (&out->status)[0..0];
    ensures open_status: \initialized(&out->status) && out->status == NC_IK_NO_CONVERGENCE;
    ensures open_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures open_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures open_out: \initialized{Pre}(&m->count) && control_out_init{Pre}(out) &&
        control_q_limits{Pre}((nc_model *)m,out->q+0,m->count) ==>
        control_out_init(out) && control_q_limits((nc_model *)m,out->q+0,m->count) &&
        out->iterations == \old(out->iterations);
*/
static void fast_open(nc_ik_result *out)
/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o) */ {
    out->status = NC_IK_NO_CONVERGENCE;
}

/* The store is a call so that the frames of fast_step's postcondition get
 * past it: they get past a call that assigns a block, not a single store
 * through a pointer. The joint count bounds the reads of out's frame to the
 * model's extent, which best is separated from. */
/*@ requires \valid(best) && \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid_read(w) && \valid_read(out);
    requires \separated(best,m) && \separated(best,target) && \separated(best,o) &&
        \separated(best,w) && \separated(best,out);
    requires keep_range: \is_finite(value) && 0 <= value;
    terminates \true; exits \false;
    assigns best[0..0];
    ensures fast_keep_value: \initialized(best) && \is_finite(*best) && 0 <= *best;
    ensures fast_keep_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures fast_keep_bounded: \at(solve_out_bounded(out),Pre) ==> solve_out_bounded(out);
    ensures fast_keep_out: m->count <= 16 && control_out_init{Pre}(out) &&
        control_q_limits{Pre}((nc_model *)m,out->q+0,m->count) ==>
        control_out_init(out) && control_q_limits((nc_model *)m,out->q+0,m->count) &&
        out->iterations == \old(out->iterations) && out->status == \old(out->status);
    ensures fast_keep_q: \initialized{Pre}(&m->count) &&
        \initialized{Pre}(w->q+(0..m->count-1)) ==> \initialized(w->q+(0..m->count-1));
*/
static void fast_keep(double *best, double value)
/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o,
           const nc_ik_workspace *w, const nc_ik_result *out) */
{
    *best = value;
}

/* One pass of nc_ik_solve_fast's loop. Returns 1 when the solve is finished,
 * with out->status set, and 0 after a step, with *best the lowest cost so far. */
/*@ requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    requires \valid(w) && \valid(out) && \valid(best);
    requires inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
        pose_quality(target) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) && \separated(w,out);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \separated(best,m) && \separated(best,target) && \separated(best,o) &&
        \separated(best,w) && \separated(best,out);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \separated(o+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(out+(..),&__fc_errno) && \separated(best,&__fc_errno);
    requires step_iteration: iteration <= o->max_iterations;
    requires step_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE &&
        control_q_limits(m,out->q+0,m->count);
    requires step_q: \initialized(w->q+(0..m->count-1));
    requires step_best: \initialized(best) && \is_finite(*best) && 0 <= *best;
    terminates \true; exits \false;
    assigns *w,*out,best[0..0];
    ensures step_status: \result == 0 || \result == 1;
    ensures step_best: \result == 0 ==> \initialized(best) && \is_finite(*best) && 0 <= *best;
    ensures step_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures step_result: control_out_init(out) && control_q_limits(m,out->q+0,m->count) &&
        out->iterations == iteration;
    ensures step_continue: \result == 0 ==> out->status == NC_IK_NO_CONVERGENCE &&
        iteration < o->max_iterations && \initialized(w->q+(0..m->count-1));
    ensures step_finished: \result == 1 ==> out->status == NC_IK_NO_CONVERGENCE ||
        out->status == NC_IK_NUMERIC || out->status == NC_IK_CONVERGED;
    ensures step_converged: out->status == NC_IK_CONVERGED ==>
        solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out);
    ensures fast_step_bounded: \at(solve_out_bounded(out),Pre) &&
        out->status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(out);
*/
static int fast_step(const nc_model *m, const nc_pose *target, const nc_ik_options *o,
                     nc_ik_workspace *w, nc_ik_result *out, double *best, uint32_t iteration) {
    solve_errors current, recheck;
    double lowest = *best;
    /*@ assert fast_count: 1 <= m->count <= 16; */
    solve_mark(out, iteration) /*@ ghost (m, target, o) */;
    /*@ assert fast_counted_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    if (!fast_domain(m, w)) {
        solve_fail(out) /*@ ghost (m, target, o) */;
        return 1;
    }
    /*@ ghost FastEvaluate: ; */
    if (!fast_evaluate(m, target, w->q, o, w, &current)) {
        /*@ assert fast_failed_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        solve_fail(out) /*@ ghost (m, target, o) */;
        return 1;
    }
    /*@ assert fast_evaluated_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert fast_evaluated_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
      pose_quality(target) && control_options_init(o,m->count) &&
      control_options_quality(o,m->count); */
    /*@ assert fast_evaluated_q: control_q_domain(w->q+0,m->count); */
    if (current.cost < lowest && nc_configuration_valid(m, w->q)) {
        lowest = current.cost;
        /*@ ghost evaluate_members_end(w); */
        /*@ ghost fast_cache_members(w, m->count); */
        /*@ assert fast_record_links: m->count <= 16 && (\forall integer j; 0 <= j < m->count ==>
              \initialized(w->links[j].r+(0..8)) && \initialized(w->links[j].p+(0..2))); */
        fast_record(m, w, out, current.position, current.angle) /*@ ghost (target, o) */;
        /*@ assert fast_recorded_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert fast_recorded_end: \initialized(w->end.r+(0..8)) &&
              \initialized(w->end.p+(0..2)); */
        /*@ assert fast_recorded_links: \forall integer j; 0 <= j < m->count ==>
              \initialized(w->links[j].r+(0..8)) && \initialized(w->links[j].p+(0..2)); */
        /*@ assert fast_recorded_vectors: \forall integer j; 0 <= j < m->count ==>
              \initialized(w->axes[j]+(0..2)) && \initialized(w->origins[j]+(0..2)); */
        /*@ ghost evaluate_whole_end(w); */
        /*@ ghost fast_cache_whole(w, m->count); */
        /*@ assert fast_recorded_ready: search_linear_inputs(w,m->count) &&
              \initialized(&w->end) && fk_cache_initialized(w,m->count); */
    }
    /*@ assert fast_record_state: control_out_init(out) &&
          out->status == NC_IK_NO_CONVERGENCE && out->iterations <= o->max_iterations &&
          control_q_limits(m,out->q+0,m->count); */
    /*@ assert fast_record_q: \initialized(w->q+(0..m->count-1)) &&
          control_q_domain(w->q+0,m->count); */
    /*@ ghost FastAccept: ; */
    /* The step starts from the rechecked cost when the recheck ran. */
    double next = current.cost;
    if (current.cost < o->position_tolerance * o->position_tolerance) {
        if (fast_accept(m, target, o, w, out, &recheck)) {
            /*@ assert fast_accepted_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
            /*@ assert fast_accepted_result: out->status == NC_IK_CONVERGED ==>
                  solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,
                    (nc_ik_options *)o,*out); */
            return 1;
        }
        next = recheck.cost;
    }
    /*@ assert fast_open_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert fast_open_state: out->status == NC_IK_NO_CONVERGENCE &&
          control_out_init(out) && control_q_limits(m,out->q+0,m->count) &&
          \initialized(w->q+(0..m->count-1)) && control_q_domain(w->q+0,m->count) &&
          \is_finite(next) && 0 <= next && search_linear_inputs(w,m->count) &&
          \initialized(&w->end) && fk_cache_initialized(w,m->count); */
    if (iteration == o->max_iterations)
        return 1;
    /*@ ghost FastAdvance: ; */
    if (!fast_advance(m, o, w, next) /*@ ghost (target, out) */) {
        /*@ assert fast_stuck_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        solve_fail(out) /*@ ghost (m, target, o) */;
        return 1;
    }
    /*@ assert fast_advanced_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    fast_keep(best, lowest) /*@ ghost (m, target, o, w, out) */;
    return 0;
}

/* CONDITIONAL caller contract: depends on the still-open numerical callee
 * obligations above. Reported bound acceptance is not an ideal-FK theorem. */
/*@ requires m == \null || (\valid_read(m) && control_model_init(m));
    requires target == \null || (\valid_read(target) && \initialized(target));
    requires o == \null || \valid_read(o);
    requires m != \null && o != \null && 1 <= m->count <= 16 ==>
        control_options_init(o,m->count);
    requires seed == \null || \valid_read(seed+(0..15));
    requires m != \null && seed != \null && 1 <= m->count <= 16 ==>
        \initialized(seed+(0..m->count-1));
    requires w == \null || \valid(w);
    requires out == \null || \valid(out);
    requires w == \null || out == \null || \separated(w,out);
    requires (w == \null || m == \null || \separated(w,m)) && (w == \null || target == \null || \separated(w,target)) && (w == \null || o == \null || \separated(w,o)) && (w == \null || seed == \null || \separated(w,seed+(0..15)));
    requires (out == \null || m == \null || \separated(out,m)) && (out == \null || target == \null || \separated(out,target)) && (out == \null || o == \null || \separated(out,o)) && (out == \null || seed == \null || \separated(out,seed+(0..15)));
    requires (m == \null || \separated(m+(..),&__fc_errno)) && (target == \null || \separated(target+(..),&__fc_errno));
    requires (o == \null || \separated(o+(..),&__fc_errno)) && (seed == \null || \separated(seed+(..),&__fc_errno));
    requires (w == \null || \separated(w+(..),&__fc_errno)) && (out == \null || \separated(out+(..),&__fc_errno));
    terminates \true;
    exits \false;
    assigns *out,*w;
    ensures \result == NC_IK_CONVERGED || \result == NC_IK_NO_CONVERGENCE ||
        \result == NC_IK_INVALID || \result == NC_IK_NUMERIC;
    ensures out == \null ==> \result == NC_IK_INVALID;
    ensures fast_result_initialized: out != \null ==> (\initialized(out->q+(0..15)) && \initialized(&out->position_error) && \initialized(&out->angle_error) && \initialized(&out->iterations) && \initialized(&out->status));
    ensures fast_result_status: out != \null ==> out->status == \result;
    ensures \result != NC_IK_INVALID ==> m != \null && o != \null && w != \null &&
        seed != \null && target != \null && out != \null;
    ensures fast_model_valid: \result != NC_IK_INVALID ==> model_quality(m);
    ensures fast_options_valid: \result != NC_IK_INVALID ==> control_options_quality(o,m->count);
    ensures fast_budget: \result != NC_IK_INVALID ==> out->iterations <= o->max_iterations;
    ensures fast_limits: \result != NC_IK_INVALID ==> control_q_limits(m,out->q+0,m->count);
    ensures fast_acceptance: \result == NC_IK_CONVERGED ==>
        \is_finite(out->position_error) && 0 <= out->position_error <= o->position_tolerance &&
        \is_finite(out->angle_error) && 0 <= out->angle_error &&
        (o->position_only == 0 ==> out->angle_error <= o->angle_tolerance);
    ensures fast_converged_result: \result == NC_IK_CONVERGED ==>
        solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out);
    ensures fast_inputs_kept: m != \null && target != \null && o != \null ==>
        solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
    ensures fast_errors_bounded: \result == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(out);
    ensures fast_iterations: out != \null ==>
        out->iterations == 0 || (o != \null && out->iterations <= \old(o->max_iterations));
*/
static nc_ik_status nc_ik_solve_fast(const nc_model *m, const nc_pose *target,
                                     const double seed[NC_IK_MAX_DOF], const nc_ik_options *o,
                                     nc_ik_workspace *w, nc_ik_result *out) {
    uint32_t iteration;
    if (!out)
        return NC_IK_INVALID;
    /* The inputs are checked before out is reset, as in nc_ik_solve: the
     * checks' preconditions are then the entry's, and the reset is a call
     * whose footprint the frames get past. */
    const int valid =
        w && seed && nc_model_valid(m) && nc_pose_valid(target) && options_valid(o, m->count);
    /*@ assert fast_inputs: valid ==> control_model_init(m) && model_quality(m) &&
          \initialized(target) && pose_quality(target) && control_options_init(o,m->count) &&
          control_options_quality(o,m->count); */
    solve_reset(out);
    /*@ assert fast_reset_bounded: solve_out_bounded(out); */
    if (!valid)
        return out->status;
    /*@ assert fast_checked_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    if (!fast_seed(m, seed, w, out))
        return out->status;
    fast_open(out) /*@ ghost (m, target, o) */;
    double best = DBL_MAX;
    /*@ assert fast_seeded_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ loop invariant fast_loop_count: 0 <= iteration <= o->max_iterations;
        loop invariant fast_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
        loop invariant fast_loop_inputs: control_model_init(m) && model_quality(m) && \initialized(target) &&
          pose_quality(target) && control_options_init(o,m->count) &&
          control_options_quality(o,m->count);
        loop invariant fast_loop_out: control_out_init(out) && out->status == NC_IK_NO_CONVERGENCE &&
            control_q_limits(m,out->q+0,m->count);
        loop invariant fast_loop_q: \initialized(w->q+(0..m->count-1));
        loop invariant fast_loop_bounded: solve_out_bounded(out);
        loop invariant fast_loop_best: \initialized(&best) && \is_finite(best) && 0 <= best;
        loop assigns iteration,best,*out,*w;
        loop variant o->max_iterations-iteration; */
    for (iteration = 0; iteration <= o->max_iterations; iteration++) {
        /*@ ghost FastStep: ; */
        if (fast_step(m, target, o, w, out, &best, iteration)) {
            /*@ assert fast_stepped_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
            /*@ assert fast_stepped_result: out->status == NC_IK_CONVERGED ==>
                  solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,
                    (nc_ik_options *)o,*out); */
            /*@ assert fast_stepped_errors: out->status == NC_IK_CONVERGED ==>
                  \is_finite(out->position_error) &&
                  0 <= out->position_error <= \at(o->position_tolerance,Pre) &&
                  \is_finite(out->angle_error) && 0 <= out->angle_error &&
                  (\at(o->position_only,Pre) == 0 ==>
                    out->angle_error <= \at(o->angle_tolerance,Pre)); */
            return out->status;
        }
    }
    return out->status;
}

/* Benchmark-only multi-start policy. Eligible seeds get at most 32 fast updates
 * and at most one quarter of their budget. If none converges, bounded recovery
 * retries those same seeds using only their remaining update budgets. Any fast
 * numeric failure also gets bounded recovery. Ranking stays with the caller. No
 * new seeds, mutable global state, allocation, or acceptance bypass. Standalone
 * nc_ik_solve retains the existing bounded algorithm.
 *
 * Caller supplies 1..11 rows of 16 doubles, count result slots and workspace;
 * inputs, results, recovered and workspace must have disjoint valid extents.
 * The experimental entry's aggregate result reports any convergence, otherwise
 * a remaining numeric failure or ordinary non-convergence, never unreachable.
 */
#include "nc_batch.h"

/* The first n result slots field by field, as solve_converged_result_same
 * reads them: a whole-struct equality across a call's block footprint does
 * not get past the provers. */
/*@ predicate batch_prefix_kept{A,B}(nc_ik_result *r, integer n) =
      \forall integer k; 0 <= k < n ==>
        \at(r[k].status,A) == \at(r[k].status,B) &&
        \at(r[k].iterations,A) == \at(r[k].iterations,B) &&
        (\forall integer j; 0 <= j < 16 ==>
          (\at(\is_finite(r[k].q[j]),A) <==> \at(\is_finite(r[k].q[j]),B)) &&
          \at((real)r[k].q[j],A) == \at((real)r[k].q[j],B)) &&
        (\at(\is_finite(r[k].position_error),A) <==> \at(\is_finite(r[k].position_error),B)) &&
        \at((real)r[k].position_error,A) == \at((real)r[k].position_error,B) &&
        (\at(\is_finite(r[k].angle_error),A) <==> \at(\is_finite(r[k].angle_error),B)) &&
        \at((real)r[k].angle_error,A) == \at((real)r[k].angle_error,B) &&
        (\forall integer j; 0 <= j < 16 ==>
          (\initialized{A}(\at(&r[k].q[j],A)) ==> \initialized{B}(\at(&r[k].q[j],A)))) &&
        (\initialized{A}(\at(&r[k].position_error,A)) ==> \initialized{B}(\at(&r[k].position_error,A))) &&
        (\initialized{A}(\at(&r[k].angle_error,A)) ==> \initialized{B}(\at(&r[k].angle_error,A))) &&
        (\initialized{A}(\at(&r[k].iterations,A)) ==> \initialized{B}(\at(&r[k].iterations,A))) &&
        (\initialized{A}(\at(&r[k].status,A)) ==> \initialized{B}(\at(&r[k].status,A)));
*/
/* The prefix of two states as struct values. */
/*@ check lemma batch_prefix_values{A,B}: \forall nc_ik_result *r, integer k, n;
      0 <= k < n && batch_prefix_kept{A,B}(r,n) ==>
      \at(r[k],A).status == \at(r[k],B).status &&
      (\forall integer j; 0 <= j < 16 ==>
        (\is_finite(\at(r[k],A).q[j]) <==> \is_finite(\at(r[k],B).q[j])) &&
        (real)\at(r[k],A).q[j] == (real)\at(r[k],B).q[j]) &&
      (\is_finite(\at(r[k],A).position_error) <==> \is_finite(\at(r[k],B).position_error)) &&
      (real)\at(r[k],A).position_error == (real)\at(r[k],B).position_error &&
      (\is_finite(\at(r[k],A).angle_error) <==> \is_finite(\at(r[k],B).angle_error)) &&
      (real)\at(r[k],A).angle_error == (real)\at(r[k],B).angle_error;
*/
/* A slot's initialization survives a state that keeps the prefix. */
/*@ check lemma batch_prefix_init{A,B}: \forall nc_ik_result *r, integer k, n;
      0 <= k < n && batch_prefix_kept{A,B}(r,n) && control_out_init{A}(r+k) ==>
      control_out_init{B}(r+k);
*/
/* A slot's error bounds survive a state that keeps the prefix. */
/*@ check lemma batch_prefix_bounded{A,B}: \forall nc_ik_result *r, integer k, n;
      0 <= k < n && batch_prefix_kept{A,B}(r,n) && solve_out_bounded{A}(r+k) ==>
      solve_out_bounded{B}(r+k);
*/
/* batch_prefix_kept from lo on: batch_recover keeps the slots after the one
 * it is recovering, and an offset prefix would ask the provers to match
 * r+(s+1)+k against r+k'. The doubles are kept as a real value and a
 * finiteness flag, not as a bit pattern: the sign of a zero and the payload of
 * a NaN are not fixed by it. The status and iteration fields are integers and
 * are kept exactly. */
/*@ predicate batch_rest_kept{A,B}(nc_ik_result *r, integer lo, integer n) =
      \forall integer k; lo <= k < n ==>
        \at(r[k].status,A) == \at(r[k].status,B) &&
        \at(r[k].iterations,A) == \at(r[k].iterations,B) &&
        (\forall integer j; 0 <= j < 16 ==>
          (\at(\is_finite(r[k].q[j]),A) <==> \at(\is_finite(r[k].q[j]),B)) &&
          \at((real)r[k].q[j],A) == \at((real)r[k].q[j],B)) &&
        (\at(\is_finite(r[k].position_error),A) <==> \at(\is_finite(r[k].position_error),B)) &&
        \at((real)r[k].position_error,A) == \at((real)r[k].position_error,B) &&
        (\at(\is_finite(r[k].angle_error),A) <==> \at(\is_finite(r[k].angle_error),B)) &&
        \at((real)r[k].angle_error,A) == \at((real)r[k].angle_error,B) &&
        (\forall integer j; 0 <= j < 16 ==>
          (\initialized{A}(\at(&r[k].q[j],A)) ==> \initialized{B}(\at(&r[k].q[j],A)))) &&
        (\initialized{A}(\at(&r[k].position_error,A)) ==> \initialized{B}(\at(&r[k].position_error,A))) &&
        (\initialized{A}(\at(&r[k].angle_error,A)) ==> \initialized{B}(\at(&r[k].angle_error,A))) &&
        (\initialized{A}(\at(&r[k].iterations,A)) ==> \initialized{B}(\at(&r[k].iterations,A))) &&
        (\initialized{A}(\at(&r[k].status,A)) ==> \initialized{B}(\at(&r[k].status,A)));
*/
/*@ check lemma batch_rest_init{A,B}: \forall nc_ik_result *r, integer k, lo, n;
      lo <= k < n && batch_rest_kept{A,B}(r,lo,n) && control_out_init{A}(r+k) ==>
      control_out_init{B}(r+k);
*/
/*@ check lemma batch_rest_bounded{A,B}: \forall nc_ik_result *r, integer k, lo, n;
      lo <= k < n && batch_rest_kept{A,B}(r,lo,n) && solve_out_bounded{A}(r+k) ==>
      solve_out_bounded{B}(r+k);
*/
/*@ check lemma batch_rest_trans{A,B,C}: \forall nc_ik_result *r, integer lo, n;
      batch_rest_kept{A,B}(r,lo,n) && batch_rest_kept{B,C}(r,lo,n) ==> batch_rest_kept{A,C}(r,lo,n);
*/
/* Clearing one slot's pending bit leaves every other slot's bit as it was. */
/*@ check lemma batch_mask_clear: \forall integer x, s, k;
      0 <= x <= 4294967295 && 0 <= s <= 10 && 0 <= k <= 10 && s != k ==>
      (((x & (unsigned int)~(1 << s)) & (1 << k)) != 0 <==> (x & (1 << k)) != 0);
*/
/* And clears that slot's own bit. */
/*@ check lemma batch_mask_cleared: \forall integer x, s;
      0 <= x <= 4294967295 && 0 <= s <= 10 ==> ((x & (unsigned int)~(1 << s)) & (1 << s)) == 0;
*/
/*@ check lemma batch_rest_sub{A,B}: \forall nc_ik_result *r, integer k, lo, n;
      lo <= k < n && batch_rest_kept{A,B}(r,lo,n) ==> batch_rest_kept{A,B}(r,k,k+1);
*/
/*@ check lemma batch_rest_counts{A,B}: \forall nc_ik_result *r, integer k, lo, n;
      lo <= k < n && batch_rest_kept{A,B}(r,lo,n) ==>
      \at(r[k].iterations,A) == \at(r[k].iterations,B) &&
      \at(r[k].status,A) == \at(r[k].status,B);
*/
/*@ check lemma batch_rest_values{A,B}: \forall nc_ik_result *r, integer k, lo, n;
      lo <= k < n && batch_rest_kept{A,B}(r,lo,n) ==>
      \at(r[k],A).status == \at(r[k],B).status &&
      (\forall integer j; 0 <= j < 16 ==>
        (\is_finite(\at(r[k],A).q[j]) <==> \is_finite(\at(r[k],B).q[j])) &&
        (real)\at(r[k],A).q[j] == (real)\at(r[k],B).q[j]) &&
      (\is_finite(\at(r[k],A).position_error) <==> \is_finite(\at(r[k],B).position_error)) &&
      (real)\at(r[k],A).position_error == (real)\at(r[k],B).position_error &&
      (\is_finite(\at(r[k],A).angle_error) <==> \is_finite(\at(r[k],B).angle_error)) &&
      (real)\at(r[k],A).angle_error == (real)\at(r[k],B).angle_error;
*/
/*@ check lemma batch_rest_converged{P,A,B}: \forall nc_model *m, nc_pose *t,
        nc_ik_options *o, nc_ik_result *r, integer k, lo, n;
      lo <= k < n && \at(1 <= m->count <= 16,P) && batch_rest_kept{A,B}(r,lo,n) &&
      solve_converged_result{P}(m,t,o,\at(r[k],A)) ==> solve_converged_result{P}(m,t,o,\at(r[k],B));
*/
/* A converged slot stays converged across a state that keeps the prefix. */
/*@ check lemma batch_prefix_converged{P,A,B}: \forall nc_model *m, nc_pose *t,
        nc_ik_options *o, nc_ik_result *r, integer k, n;
      0 <= k < n && \at(1 <= m->count <= 16,P) && batch_prefix_kept{A,B}(r,n) &&
      solve_converged_result{P}(m,t,o,\at(r[k],A)) ==> solve_converged_result{P}(m,t,o,\at(r[k],B));
*/

/* batch_solve_impl's phases, each proved on its own: as one function the
 * provers do not finish its goals. The small helpers below are single stores
 * made calls, whose footprints the frames of the phases get past. */
/*@ ghost
/@ requires \valid_read(r) && control_out_init(r);
   terminates \true; exits \false;
   assigns \nothing;
   ensures out_whole: \initialized(r);
@/
static void batch_out_whole(nc_ik_result *r) {}
*/

/*@ requires p == \null || \valid(p);
    terminates \true; exits \false;
    assigns p[0..0];
    ensures zero_value: p != \null ==> \initialized(p) && *p == 0;
*/
static void batch_zero(uint32_t *p) {
    if (p)
        *p = 0;
}

/*@ requires \valid(recovered) && \initialized(recovered) &&
        *recovered < NC_IK_BATCH_MAX_SEEDS;
    requires \separated(recovered,m) && \separated(recovered,target) && \separated(recovered,o);
    requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    terminates \true; exits \false;
    assigns recovered[0..0];
    ensures count_value: \initialized(recovered) && *recovered == \old(*recovered) + 1;
    ensures batch_count_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void batch_count(uint32_t *recovered)
/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o) */ {
    (*recovered)++;
}

/*@ requires pending == \null || (\valid(pending) && \initialized(pending));
    requires pending != \null ==>
        \separated(pending,m) && \separated(pending,target) && \separated(pending,o);
    requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    terminates \true; exits \false;
    assigns pending[0..0];
    ensures mark_initialized: pending != \null ==> \initialized(pending);
    ensures batch_mark_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void batch_mark(uint32_t *pending, uint32_t bit)
/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o) */ {
    if (pending)
        *pending |= bit;
}

/* A field added to nc_ik_options needs its line in batch_options_copy; the
 * array below has a negative size until the field list here is updated. */
typedef char batch_options_fields[sizeof(nc_ik_options) == sizeof(struct {
                                      uint32_t a;
                                      double b, c, d, e, f[NC_IK_MAX_DOF];
                                      int g;
                                  })
                                      ? 1
                                      : -1];

/* Only the model's joint count of step limits is copied: no reader of the
 * options looks past it, and the caller's options need not be initialized
 * past it either. For a step limit that is not finite batch_copy_rest promises
 * nothing, since IEEE equality fails on NaN; every caller's options satisfy
 * control_options_quality, which makes each limit it reads finite. */
/*@ requires \valid_read(o) && \valid(copy) && \separated(o,copy);
    requires count <= 16 && control_options_init(o,count);
    requires \separated(copy,m) && \separated(copy,target);
    requires \valid_read(m) && \valid_read(target);
    terminates \true; exits \false;
    assigns copy[0..0];
    ensures batch_copy_members: control_options_init(copy,count);
    ensures batch_copy_values: copy->max_iterations == max_iterations &&
        copy->position_tolerance == o->position_tolerance &&
        copy->angle_tolerance == o->angle_tolerance && copy->position_only == o->position_only;
    ensures batch_copy_rest: copy->orientation_scale == o->orientation_scale &&
        copy->damping == o->damping &&
        \forall integer k; 0 <= k < count ==>
            \is_finite(o->max_step[k]) ==> copy->max_step[k] == o->max_step[k];
    ensures batch_copy_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void batch_options_copy(const nc_ik_options *o, nc_ik_options *copy, uint32_t max_iterations,
                               uint32_t count)
/*@ ghost (const nc_model *m, const nc_pose *target) */ {
    copy->max_iterations = max_iterations;
    copy->position_tolerance = o->position_tolerance;
    copy->angle_tolerance = o->angle_tolerance;
    copy->orientation_scale = o->orientation_scale;
    copy->damping = o->damping;
    copy->position_only = o->position_only;
    /*@ assert copy_fields_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ loop invariant copy_loop_count: 0 <= j <= count;
        loop invariant copy_loop_members: control_options_init(copy,j);
        loop invariant copy_loop_values: copy->max_iterations == max_iterations &&
          copy->position_tolerance == o->position_tolerance &&
          copy->angle_tolerance == o->angle_tolerance && copy->position_only == o->position_only;
        loop invariant copy_loop_rest: copy->orientation_scale == o->orientation_scale &&
          copy->damping == o->damping &&
          \forall integer k; 0 <= k < j ==>
            \is_finite(o->max_step[k]) ==> copy->max_step[k] == o->max_step[k];
        loop assigns j,copy->max_step[0..15];
        loop variant count-j; */
    for (uint32_t j = 0; j < count; j++)
        copy->max_step[j] = o->max_step[j];
}

/*@ requires \valid(out) && \initialized(&out->iterations) &&
        out->iterations + spent <= NC_IK_MAX_ITERATIONS;
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    terminates \true; exits \false;
    assigns (&out->iterations)[0..0];
    ensures spend_value: \initialized(&out->iterations) &&
        out->iterations == \old(out->iterations) + spent;
    ensures spend_init: \at(control_out_init(out),Pre) ==> control_out_init(out);
    ensures spend_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void batch_spend(nc_ik_result *out, uint32_t spent)
/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o) */ {
    out->iterations += spent;
}

/* The fast result back in place, with the recovered attempt's update count. */
/*@ requires \valid(out) && \valid_read(fast) && \separated(out,fast);
    requires \initialized(fast) && \initialized(&out->iterations);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o);
    requires \valid_read(m) && \valid_read(target) && \valid_read(o);
    terminates \true; exits \false;
    assigns out[0..0];
    ensures restore_value: control_out_init(out) && out->status == fast->status &&
        out->iterations == \old(out->iterations);
    ensures restore_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void batch_restore(nc_ik_result *out, const nc_ik_result *fast)
/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o) */ {
    /*@ loop invariant restore_loop_count: 0 <= j <= 16;
        loop invariant restore_loop_q: \initialized(out->q+(0..j-1));
        loop invariant restore_loop_iterations: \initialized(&out->iterations) &&
          out->iterations == \at(out->iterations,Pre);
        loop invariant restore_loop_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
        loop assigns j,out->q[0..15];
        loop variant 16-j; */
    for (uint32_t j = 0; j < NC_IK_MAX_DOF; j++)
        out->q[j] = fast->q[j];
    out->position_error = fast->position_error;
    out->angle_error = fast->angle_error;
    out->status = fast->status;
}

/* The recovery's solve, as a call of its own: the caller's options are not
 * the ones solved with, and their frame across the solve is stated where the
 * context is this call alone. */
/*@ requires \valid_read(m) && control_model_init(m) && 1 <= m->count <= 16;
    requires \valid_read(target) && \initialized(target);
    requires \valid_read(options) && control_options_init(options,m->count);
    requires \valid_read(seed+(0..15)) && \initialized(seed+(0..m->count-1));
    requires \valid(w) && \valid(out) && \valid_read(o);
    requires \separated(w,out) && \separated(w,m) && \separated(w,target) &&
        \separated(w,options) && \separated(w,seed+(0..15)) && \separated(w,o);
    requires \separated(out,m) && \separated(out,target) && \separated(out,options) &&
        \separated(out,seed+(0..15)) && \separated(out,o);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno) &&
        \separated(options+(..),&__fc_errno) && \separated(seed+(..),&__fc_errno) &&
        \separated(w+(..),&__fc_errno) && \separated(out+(..),&__fc_errno);
    terminates \true; exits \false;
    assigns out[0..0],w[0..0];
    ensures call_status: \initialized(&out->status) && out->status == \result;
    ensures call_result: \result == NC_IK_CONVERGED ==>
        solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)options,*out);
    ensures call_initialized: control_out_init(out);
    ensures call_bounded: \result == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(out);
    ensures call_iterations: out->iterations <= \old(options->max_iterations);
    ensures call_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)options);
    ensures call_caller_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static nc_ik_status batch_solve_call(const nc_model *m, const nc_pose *target,
                                     const double seed[NC_IK_MAX_DOF], const nc_ik_options *options,
                                     nc_ik_workspace *w, nc_ik_result *out)
/*@ ghost (const nc_ik_options *o) */ {
    return nc_ik_solve(m, target, seed, options, w, out);
}

/* The same for the fast pass. */
/*@ requires \valid_read(m) && control_model_init(m) && 1 <= m->count <= 16;
    requires \valid_read(target) && \initialized(target);
    requires \valid_read(options) && control_options_init(options,m->count);
    requires \valid_read(seed+(0..15)) && \initialized(seed+(0..m->count-1));
    requires \valid(w) && \valid(out) && \valid_read(o);
    requires \separated(w,out) && \separated(w,m) && \separated(w,target) &&
        \separated(w,options) && \separated(w,seed+(0..15)) && \separated(w,o);
    requires \separated(out,m) && \separated(out,target) && \separated(out,options) &&
        \separated(out,seed+(0..15)) && \separated(out,o);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno) &&
        \separated(options+(..),&__fc_errno) && \separated(seed+(..),&__fc_errno) &&
        \separated(w+(..),&__fc_errno) && \separated(out+(..),&__fc_errno);
    terminates \true; exits \false;
    assigns out[0..0],w[0..0];
    ensures fast_wrap_status: \initialized(&out->status) && out->status == \result;
    ensures fast_wrap_result: \result == NC_IK_CONVERGED ==>
        solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)options,*out);
    ensures fast_wrap_initialized: control_out_init(out);
    ensures fast_wrap_bounded: \result == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(out);
    ensures fast_wrap_iterations: out->iterations <= \old(options->max_iterations);
    ensures fast_wrap_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)options);
    ensures fast_wrap_caller_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static nc_ik_status batch_fast_call(const nc_model *m, const nc_pose *target,
                                    const double seed[NC_IK_MAX_DOF], const nc_ik_options *options,
                                    nc_ik_workspace *w, nc_ik_result *out)
/*@ ghost (const nc_ik_options *o) */ {
    return nc_ik_solve_fast(m, target, seed, options, w, out);
}

/*@ requires m == \null || (\valid_read(m) && control_model_init(m));
    requires target == \null || (\valid_read(target) && \initialized(target));
    requires o == \null || \valid_read(o);
    requires m != \null && o != \null && 1 <= m->count <= 16 ==> control_options_init(o,m->count);
    requires 1 <= count <= NC_IK_BATCH_MAX_SEEDS;
    requires seeds != \null ==> \valid_read(seeds+(0..count-1)) &&
        (m != \null && 1 <= m->count <= 16 ==> \forall integer s; 0 <= s < count ==>
            \initialized(&seeds[s][0..m->count-1]));
    requires (m == \null || \separated(m+(..),&__fc_errno)) &&
        (target == \null || \separated(target+(..),&__fc_errno)) &&
        (o == \null || \separated(o+(..),&__fc_errno)) &&
        (seeds == \null || \separated(seeds+(..),&__fc_errno));
    terminates \true; exits \false;
    assigns \nothing;
    ensures valid_status: \result == 0 || \result == 1;
    ensures valid_inputs: \result == 1 ==> w != \null && seeds != \null && m != \null &&
        target != \null && o != \null && model_quality(m) && pose_quality(target) &&
        control_options_quality(o,m->count);
*/
static int batch_valid(const nc_model *m, const nc_pose *target,
                       const double seeds[][NC_IK_MAX_DOF], uint32_t count, const nc_ik_options *o,
                       const nc_ik_workspace *w) {
    if (!w || !seeds || !nc_model_valid(m) || !nc_pose_valid(target) || !options_valid(o, m->count))
        return 0;
    /*@ loop invariant valid_rows: 0 <= s <= count;
        loop assigns s;
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++)
        /*@ loop invariant valid_row: 0 <= j <= m->count;
            loop assigns j;
            loop variant m->count-j; */
        for (uint32_t j = 0; j < m->count; j++)
            if (!isfinite(seeds[s][j]))
                return 0;
    return 1;
}

/* The geometric full-pose phase is an optional search policy. Keep the
 * bounded policy for constrained/position-only chains and small budgets;
 * these do not have a qualified recovery reserve for the fast phase. */
/*@ requires \valid_read(m) && control_model_init(m) && 1 <= m->count <= 16;
    requires \valid_read(o) && control_options_init(o,m->count);
    terminates \true; exits \false;
    assigns \nothing;
    ensures eligible_status: \result == 0 || \result == 1;
*/
static int batch_fast_eligible(const nc_model *m, const nc_ik_options *o) {
    int fast_eligible = !o->position_only && o->max_iterations >= 64;
    /*@ loop invariant eligible_count: 0 <= j <= m->count;
        loop invariant eligible_flag: fast_eligible == 0 || fast_eligible == 1;
        loop assigns j,fast_eligible;
        loop variant m->count-j; */
    for (uint32_t j = 0; j < m->count; j++)
        fast_eligible = fast_eligible && m->joints[j].kind == NC_REVOLUTE &&
                        m->joints[j].lower < m->joints[j].upper;
    return fast_eligible;
}

/*@ requires 1 <= count <= NC_IK_BATCH_MAX_SEEDS && \valid_read(results+(0..count-1));
    requires \forall integer s; 0 <= s < count ==> \initialized(&results[s].status);
    requires outcome_found: successes != 0 ==>
        \exists integer s; 0 <= s < count && results[s].status == NC_IK_CONVERGED;
    terminates \true; exits \false;
    assigns \nothing;
    ensures outcome_status: \result == NC_IK_CONVERGED || \result == NC_IK_NO_CONVERGENCE ||
        \result == NC_IK_NUMERIC;
    ensures outcome_converged: \result == NC_IK_CONVERGED ==>
        \exists integer s; 0 <= s < count && results[s].status == NC_IK_CONVERGED;
*/
static nc_ik_status batch_outcome(const nc_ik_result *results, uint32_t count, uint32_t successes) {
    if (successes != 0)
        return NC_IK_CONVERGED;
    /*@ loop invariant outcome_scan: 0 <= s <= count;
        loop assigns s;
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++)
        if (results[s].status == NC_IK_NUMERIC)
            return NC_IK_NUMERIC;
    return NC_IK_NO_CONVERGENCE;
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno) &&
        \separated(o+(..),&__fc_errno);
    requires 1 <= count <= NC_IK_BATCH_MAX_SEEDS;
    requires \valid_read(seeds+(0..count-1)) && \separated(seeds+(..),&__fc_errno);
    requires \forall integer s; 0 <= s < count ==> \initialized(&seeds[s][0..m->count-1]);
    requires \valid(w) && \valid(results+(0..count-1));
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) &&
        \separated(w,seeds+(0..count-1)) && \separated(w+(..),&__fc_errno);
    requires \separated(results+(0..count-1),w) && \separated(results+(0..count-1),m) &&
        \separated(results+(0..count-1),target) && \separated(results+(0..count-1),o) &&
        \separated(results+(0..count-1),seeds+(0..count-1)) &&
        \separated(results+(..),&__fc_errno);
    terminates \true; exits \false;
    assigns w[0..0],results[0..count-1];
    ensures plain_status: \result == NC_IK_CONVERGED || \result == NC_IK_NO_CONVERGENCE ||
        \result == NC_IK_NUMERIC;
    ensures plain_slots: \forall integer k; 0 <= k < count ==>
            control_out_init(&results[k]) && results[k].iterations <= o->max_iterations &&
            (results[k].status == NC_IK_CONVERGED ==>
              solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]));
    ensures plain_converged: \result == NC_IK_CONVERGED ==>
        \exists integer s; 0 <= s < count && results[s].status == NC_IK_CONVERGED;
    ensures plain_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static nc_ik_status batch_plain(const nc_model *m, const nc_pose *target,
                                const double seeds[][NC_IK_MAX_DOF], uint32_t count,
                                const nc_ik_options *o, nc_ik_workspace *w, nc_ik_result *results) {
    uint32_t successes = 0;
    /*@ loop invariant plain_count: 0 <= s <= count && successes <= s;
        loop invariant plain_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
        loop invariant plain_done: \forall integer k; 0 <= k < s ==>
            control_out_init(&results[k]) && results[k].iterations <= o->max_iterations &&
            (results[k].status == NC_IK_CONVERGED ==>
              solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]));
        loop invariant plain_found: successes != 0 ==>
            \exists integer k; 0 <= k < s && results[k].status == NC_IK_CONVERGED;
        loop assigns s,successes,w[0..0],results[0..count-1];
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++) {
        /*@ assert plain_inputs: control_model_init(m) && model_quality(m) &&
              \initialized(target) && pose_quality(target) &&
              control_options_init(o,m->count) && control_options_quality(o,m->count); */
        /*@ assert plain_count_same: m->count == \at(m->count,Pre); */
        /*@ assert plain_budget_before: o->max_iterations == \at(o->max_iterations,Pre); */
        /*@ assert plain_seed: \initialized(&seeds[s][0..m->count-1]); */
        /*@ assert plain_apart: \forall integer k, j; 0 <= k < s && 0 <= j < 16 ==>
              \separated(&results[k].q[j], w) && \separated(&results[k].q[j], &results[s]); */
        /*@ ghost PlainCall: ; */
        successes += batch_solve_call(m, target, seeds[s], o, w, &results[s]) /*@ ghost (o) */ ==
                     NC_IK_CONVERGED;
        /*@ assert plain_call_kept: solve_kept{PlainCall,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert plain_call_result: results[s].status == NC_IK_CONVERGED ==>
              solve_converged_result{PlainCall}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[s]); */
        /*@ assert plain_call_pre: results[s].status == NC_IK_CONVERGED ==>
              solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[s]); */
        /*@ assert plain_budget_after: o->max_iterations == \at(o->max_iterations,Pre); */
        /*@ assert plain_prefix: batch_prefix_kept{PlainCall,Here}(results,s); */
        /*@ assert plain_others: \forall integer k; 0 <= k < s ==>
              control_out_init(&results[k]) &&
              results[k].iterations == \at(results[k].iterations,PlainCall) &&
              results[k].status == \at(results[k].status,PlainCall) &&
              (results[k].status == NC_IK_CONVERGED ==>
                solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k])); */
    }
    return batch_outcome(results, count, successes);
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno) &&
        \separated(o+(..),&__fc_errno);
    requires 1 <= count <= NC_IK_BATCH_MAX_SEEDS;
    requires \valid_read(seeds+(0..count-1)) && \separated(seeds+(..),&__fc_errno);
    requires \forall integer s; 0 <= s < count ==> \initialized(&seeds[s][0..m->count-1]);
    requires \valid(w) && \valid(results+(0..count-1));
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) &&
        \separated(w,seeds+(0..count-1)) && \separated(w+(..),&__fc_errno);
    requires \separated(results+(0..count-1),w) && \separated(results+(0..count-1),m) &&
        \separated(results+(0..count-1),target) && \separated(results+(0..count-1),o) &&
        \separated(results+(0..count-1),seeds+(0..count-1)) &&
        \separated(results+(..),&__fc_errno);
    terminates \true; exits \false;
    assigns w[0..0],results[0..count-1];
    ensures fast_count: \result <= count;
    ensures fast_slots: \forall integer k; 0 <= k < count ==>
            control_out_init(&results[k]) && results[k].iterations < o->max_iterations &&
            (results[k].status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(&results[k])) &&
            (results[k].status == NC_IK_CONVERGED ==>
              solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]));
    ensures fast_found: \result != 0 ==>
        \exists integer s; 0 <= s < count && results[s].status == NC_IK_CONVERGED;
    ensures batch_fast_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static uint32_t batch_fast(const nc_model *m, const nc_pose *target,
                           const double seeds[][NC_IK_MAX_DOF], uint32_t count,
                           const nc_ik_options *o, nc_ik_workspace *w, nc_ik_result *results) {
    uint32_t successes = 0;
    uint32_t budget = o->max_iterations / 4;
    if (budget > 32)
        budget = 32;
    nc_ik_options fast_options;
    batch_options_copy(o, &fast_options, budget, m->count) /*@ ghost (m, target) */;
    /*@ assert fast_options_copy: control_options_init(&fast_options,m->count) &&
          fast_options.max_iterations < o->max_iterations &&
          fast_options.position_tolerance == o->position_tolerance &&
          fast_options.angle_tolerance == o->angle_tolerance &&
          fast_options.position_only == o->position_only; */
    /*@ loop invariant fast_loop_count: 0 <= s <= count && successes <= s;
        loop invariant fast_loop_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
        loop invariant fast_loop_options: control_options_init(&fast_options,m->count) &&
          fast_options.max_iterations < o->max_iterations &&
          fast_options.position_tolerance == o->position_tolerance &&
          fast_options.angle_tolerance == o->angle_tolerance &&
          fast_options.position_only == o->position_only;
        loop invariant fast_loop_done: \forall integer k; 0 <= k < s ==>
            control_out_init(&results[k]) && results[k].iterations < o->max_iterations &&
            (results[k].status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(&results[k])) &&
            (results[k].status == NC_IK_CONVERGED ==>
              solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]));
        loop invariant fast_loop_found: successes != 0 ==>
            \exists integer k; 0 <= k < s && results[k].status == NC_IK_CONVERGED;
        loop assigns s,successes,w[0..0],results[0..count-1];
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++) {
        /*@ assert fast_call_inputs: control_model_init(m) && model_quality(m) &&
              \initialized(target) && pose_quality(target); */
        /*@ assert bf_count_same: m->count == \at(m->count,Pre); */
        /*@ assert bf_seed: \initialized(&seeds[s][0..m->count-1]); */
        /*@ assert bf_budget_before: o->max_iterations == \at(o->max_iterations,Pre); */
        /*@ assert bf_apart: \forall integer k, j; 0 <= k < s && 0 <= j < 16 ==>
              \separated(&results[k].q[j], w) && \separated(&results[k].q[j], &results[s]); */
        /*@ ghost FastCall: ; */
        successes +=
            batch_fast_call(m, target, seeds[s], &fast_options, w, &results[s]) /*@ ghost (o) */ ==
            NC_IK_CONVERGED;
        /*@ assert fast_call_kept: solve_kept{FastCall,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert fast_call_result: results[s].status == NC_IK_CONVERGED ==>
              solve_converged_result{FastCall}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,
                results[s]); */
        /*@ assert bf_call_pre: results[s].status == NC_IK_CONVERGED ==>
              solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[s]); */
        /*@ assert bf_budget_after: o->max_iterations == \at(o->max_iterations,Pre); */
        /*@ assert bf_prefix: batch_prefix_kept{FastCall,Here}(results,s); */
        /*@ assert bf_others_init: \forall integer k; 0 <= k < s ==>
              control_out_init(&results[k]); */
        /*@ assert bf_others_counts: \forall integer k; 0 <= k < s ==>
              results[k].iterations == \at(results[k].iterations,FastCall) &&
              results[k].status == \at(results[k].status,FastCall); */
        /*@ assert bf_others: \forall integer k; 0 <= k < s ==>
              results[k].status == NC_IK_CONVERGED ==>
                solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]); */
        /*@ assert bf_bound: \forall integer k; 0 <= k < s ==>
              results[k].iterations < o->max_iterations; */
        /*@ assert bf_bounded: \forall integer k; 0 <= k < s ==>
              results[k].status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(&results[k]); */
        /*@ assert bf_slot: control_out_init(&results[s]) &&
              results[s].iterations < o->max_iterations &&
              (results[s].status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(&results[s])) &&
              (results[s].status == NC_IK_CONVERGED ==>
                solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[s])); */
    }
    return successes;
}

/*@ requires \is_finite(scale) && 0 <= scale <= 1e6;
    requires \is_finite(position) && 0 <= position <= 2e50;
    requires \is_finite(angle) && 0 <= angle <= 2e30;
    terminates \true; exits \false;
    assigns \nothing;
    ensures residual_finite: \is_finite(\result);
*/
static double batch_residual(double scale, double position, double angle) {
    return position * position + scale * scale * angle * angle;
}

/* One slot after the fast pass. Returns 1 when its recovery converged. */
/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno) &&
        \separated(o+(..),&__fc_errno);
    requires \valid_read(seed+(0..15)) && \initialized(seed+(0..m->count-1)) &&
        \separated(seed+(..),&__fc_errno);
    requires \valid(w) && \valid(out) && \valid(recovered) && \initialized(recovered);
    requires pending == \null || (\valid(pending) && \initialized(pending));
    requires slot_fast: control_out_init(out) && out->iterations < o->max_iterations &&
        (out->status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(out));
    requires slot_count: *recovered < NC_IK_BATCH_MAX_SEEDS;
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) &&
        \separated(w,seed+(0..15)) && \separated(w,out) && \separated(w,recovered) &&
        \separated(w+(..),&__fc_errno);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o) &&
        \separated(out,seed+(0..15)) && \separated(out,recovered) &&
        \separated(out+(..),&__fc_errno);
    requires \separated(recovered,m) && \separated(recovered,target) &&
        \separated(recovered,o) && \separated(recovered,seed+(0..15)) &&
        \separated(recovered,&__fc_errno);
    requires pending != \null ==> \separated(pending,m) && \separated(pending,target) &&
        \separated(pending,o) && \separated(pending,seed+(0..15)) && \separated(pending,w) &&
        \separated(pending,out) && \separated(pending,recovered) &&
        \separated(pending,&__fc_errno);
    terminates \true; exits \false;
    assigns w[0..0],out[0..0],recovered[0..0],pending[0..0];
    ensures slot_status: \result == 0 || \result == 1;
    ensures slot_converged: \result == 1 ==> out->status == NC_IK_CONVERGED;
    ensures slot_result: control_out_init(out) && out->iterations <= \old(o->max_iterations);
    ensures slot_fact: out->status == NC_IK_CONVERGED ==>
        *out == \old(*out) || solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out);
    ensures slot_open: !recover_all && \old(out->status) != NC_IK_NUMERIC ==>
        \result == 0 && *out == \old(*out);
    ensures slot_recovered: \old(*recovered) <= *recovered <= \old(*recovered) + 1;
    ensures slot_counters: \initialized(recovered) && (pending == \null || \initialized(pending));
    ensures slot_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static int batch_recover_slot(const nc_model *m, const nc_pose *target,
                              const double seed[NC_IK_MAX_DOF], const nc_ik_options *o,
                              nc_ik_workspace *w, nc_ik_result *out, int recover_all, uint32_t bit,
                              uint32_t *recovered, uint32_t *pending) {
    /*@ ghost batch_out_whole(out); */
    const nc_ik_result fast = *out;
    /*@ assert slot_fast_whole: \initialized(&fast); */
    /*@ assert slot_fast_members: \initialized(&fast.position_error) &&
          \initialized(&fast.angle_error) && \initialized(&fast.status) &&
          \initialized(&fast.iterations); */
    if (!recover_all && fast.status != NC_IK_NUMERIC) {
        batch_mark(pending, bit) /*@ ghost (m, target, o) */;
        return 0;
    }
    if (fast.iterations >= o->max_iterations)
        return 0;
    batch_count(recovered) /*@ ghost (m, target, o) */;
    /*@ assert slot_counted: \initialized(recovered) && (pending == \null || \initialized(pending)); */
    /*@ assert slot_count_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    nc_ik_options remaining;
    batch_options_copy(o, &remaining, o->max_iterations - fast.iterations, m->count)
        /*@ ghost (m, target) */;
    /*@ assert slot_before_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert slot_remaining: control_options_init(&remaining,m->count) &&
          remaining.max_iterations + fast.iterations == o->max_iterations; */
    /*@ assert slot_tolerances: remaining.position_tolerance == o->position_tolerance &&
          remaining.angle_tolerance == o->angle_tolerance &&
          remaining.position_only == o->position_only; */
    /*@ assert slot_budget: remaining.max_iterations + fast.iterations == \at(o->max_iterations,Pre); */
    /*@ assert slot_count_same: m->count == \at(m->count,Pre); */
    /*@ assert slot_seed: \initialized(seed+(0..m->count-1)); */
    /*@ ghost SlotCall: ; */
    batch_solve_call(m, target, seed, &remaining, w, out) /*@ ghost (o) */;
    /*@ assert slot_call_counters: \initialized(recovered) && (pending == \null || \initialized(pending)); */
    /*@ assert slot_call_own: out->status == NC_IK_CONVERGED ==> solve_converged_result{SlotCall}((nc_model *)m,(nc_pose *)target,&remaining,*out); */
    /*@ assert slot_call_result: out->status == NC_IK_CONVERGED ==> solve_converged_result{SlotCall}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out); */
    /*@ assert slot_call_kept: solve_kept{SlotCall,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert slot_call_pre: out->status == NC_IK_CONVERGED ==> solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out); */
    /*@ assert slot_call_iterations: out->iterations <= remaining.max_iterations; */
    batch_spend(out, fast.iterations) /*@ ghost (m, target, o) */;
    /*@ assert slot_spent_counters: \initialized(recovered) && (pending == \null || \initialized(pending)); */
    /*@ assert slot_total: control_out_init(out) && out->iterations <= \at(o->max_iterations,Pre); */
    /*@ assert slot_spent: out->status == NC_IK_CONVERGED ==> solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out); */
    if (out->status == NC_IK_CONVERGED)
        return 1;
    if (out->status == NC_IK_NO_CONVERGENCE && fast.status == NC_IK_NO_CONVERGENCE) {
        const double scale = o->position_only ? 0.0 : o->orientation_scale;
        /* Compared in place: WP 32 records no initialization for a local
         * assigned from a call's double result, so a named copy cannot be read. */
        if (batch_residual(scale, fast.position_error, fast.angle_error) <
            batch_residual(scale, out->position_error, out->angle_error))
            batch_restore(out, &fast) /*@ ghost (m, target, o) */;
    }
    return 0;
}

/*@ requires \valid_read(m) && control_model_init(m) && model_quality(m);
    requires \valid_read(target) && \initialized(target) && pose_quality(target);
    requires \valid_read(o) && control_options_init(o,m->count) &&
        control_options_quality(o,m->count);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno) &&
        \separated(o+(..),&__fc_errno);
    requires 1 <= count <= NC_IK_BATCH_MAX_SEEDS;
    requires \valid_read(seeds+(0..count-1)) && \separated(seeds+(..),&__fc_errno);
    requires \forall integer s; 0 <= s < count ==> \initialized(&seeds[s][0..m->count-1]);
    requires \valid(w) && \valid(results+(0..count-1));
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) &&
        \separated(w,seeds+(0..count-1)) && \separated(w+(..),&__fc_errno);
    requires \separated(results+(0..count-1),w) && \separated(results+(0..count-1),m) &&
        \separated(results+(0..count-1),target) && \separated(results+(0..count-1),o) &&
        \separated(results+(0..count-1),seeds+(0..count-1)) &&
        \separated(results+(..),&__fc_errno);
    requires \valid(recovered) && \initialized(recovered) && *recovered == 0;
    requires pending == \null || (\valid(pending) && \initialized(pending));
    requires \separated(recovered,m) && \separated(recovered,target) &&
        \separated(recovered,o) && \separated(recovered,seeds+(0..count-1)) &&
        \separated(recovered,w) && \separated(recovered,results+(0..count-1)) &&
        \separated(recovered,&__fc_errno);
    requires pending != \null ==> \separated(pending,m) && \separated(pending,target) &&
        \separated(pending,o) && \separated(pending,seeds+(0..count-1)) &&
        \separated(pending,w) && \separated(pending,results+(0..count-1)) &&
        \separated(pending,recovered) && \separated(pending,&__fc_errno);
    requires recover_slots: \forall integer k; 0 <= k < count ==>
        control_out_init(&results[k]) && results[k].iterations < o->max_iterations &&
        (results[k].status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(&results[k]));
    requires recover_converged: \forall integer k; 0 <= k < count ==>
        results[k].status == NC_IK_CONVERGED ==>
          solve_converged_result((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]);
    requires recover_found: successes <= count && (successes != 0 ==>
        \exists integer s; 0 <= s < count && results[s].status == NC_IK_CONVERGED);
    terminates \true; exits \false;
    assigns w[0..0],results[0..count-1],recovered[0..0],pending[0..0];
    ensures recover_status: \result == NC_IK_CONVERGED || \result == NC_IK_NO_CONVERGENCE ||
        \result == NC_IK_NUMERIC;
    ensures recover_result_slots: \forall integer k; 0 <= k < count ==>
        control_out_init(&results[k]) && results[k].iterations <= o->max_iterations &&
        (results[k].status == NC_IK_CONVERGED ==> results[k] == \old(results[k]) ||
          solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]));
    ensures recover_converged: \result == NC_IK_CONVERGED ==>
        \exists integer s; 0 <= s < count && results[s].status == NC_IK_CONVERGED;
    ensures recover_count: *recovered <= count;
    ensures recover_counters: \initialized(recovered) && (pending == \null || \initialized(pending));
    ensures recover_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static nc_ik_status batch_recover(const nc_model *m, const nc_pose *target,
                                  const double seeds[][NC_IK_MAX_DOF], uint32_t count,
                                  const nc_ik_options *o, nc_ik_workspace *w, nc_ik_result *results,
                                  uint32_t *recovered, uint32_t *pending, uint32_t successes) {
    const int recover_all = successes == 0;
    /*@ loop invariant recover_loop_count: 0 <= s <= count && successes <= count+s &&
          \initialized(recovered) && *recovered <= s &&
          (pending == \null || \initialized(pending));
        loop invariant recover_loop_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
        loop invariant recover_loop_done: \forall integer k; 0 <= k < s ==>
            control_out_init(&results[k]) && results[k].iterations <= o->max_iterations &&
            (results[k].status == NC_IK_CONVERGED ==>
              solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]));
        loop invariant recover_loop_open: \forall integer k; s <= k < count ==>
            control_out_init(&results[k]) && results[k].iterations < o->max_iterations &&
            (results[k].status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(&results[k])) &&
            (results[k].status == NC_IK_CONVERGED ==>
              solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]));
        loop invariant recover_loop_found: successes != 0 ==>
            \exists integer k; 0 <= k < count && results[k].status == NC_IK_CONVERGED &&
              (k < s || !recover_all);
        loop invariant recover_loop_all: recover_all ==> successes <= s;
        loop assigns s,successes,w[0..0],results[0..count-1],recovered[0..0],pending[0..0];
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++) {
        /*@ assert br_seed: \valid_read(seeds[s]+(0..15)) &&
              \initialized(&seeds[s][0..m->count-1]) && \separated(seeds[s]+(..),&__fc_errno); */
        /*@ assert br_slot: control_out_init(&results[s]) &&
              results[s].iterations < o->max_iterations &&
              (results[s].status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(&results[s])); */
        /*@ assert br_bit: (1 << s) <= 4294967295; */
        /*@ assert br_apart: \forall integer k, j; 0 <= k < count && k != s && 0 <= j < 16 ==>
              \separated(&results[k].q[j], w) && \separated(&results[k].q[j], &results[s]); */
        /*@ assert br_apart_fields: \forall integer k; 0 <= k < count && k != s ==>
              \separated(&results[k].position_error, w) && \separated(&results[k].position_error, &results[s]) &&
              \separated(&results[k].angle_error, w) && \separated(&results[k].angle_error, &results[s]) &&
              \separated(&results[k].iterations, recovered) && \separated(&results[k].status, recovered) &&
              (pending == \null || (\separated(&results[k].iterations, pending) &&
                \separated(&results[k].status, pending))); */
        /*@ ghost RecoverCall: ; */
        successes +=
            (uint32_t)batch_recover_slot(m, target, seeds[s], o, w, &results[s], recover_all,
                                         UINT32_C(1) << s, recovered, pending);
        /*@ assert br_call_pre: results[s].status == NC_IK_CONVERGED ==>
              solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[s]); */
        /*@ assert br_before_kept: batch_prefix_kept{RecoverCall,Here}(results,s); */
        /*@ assert br_before_init: \forall integer k; 0 <= k < s ==>
              control_out_init(&results[k]); */
        /*@ assert br_before_conv: \forall integer k; 0 <= k < s ==>
              results[k].status == NC_IK_CONVERGED ==>
                solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]); */
        /*@ assert br_rest_kept: batch_rest_kept{RecoverCall,Here}(results,s+1,count); */
        /*@ assert br_rest_init: \forall integer k; s < k < count ==>
              control_out_init(&results[k]); */
        /*@ assert br_rest_counts: \forall integer k; s < k < count ==>
              results[k].iterations == \at(results[k].iterations,RecoverCall) &&
              results[k].status == \at(results[k].status,RecoverCall); */
        /*@ assert br_rest_conv: \forall integer k; s < k < count ==>
              results[k].status == NC_IK_CONVERGED ==>
                solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]); */
        /*@ assert br_rest_bounded: \forall integer k; s < k < count ==>
              results[k].status == NC_IK_NO_CONVERGENCE ==> solve_out_bounded(&results[k]); */
    }
    return batch_outcome(results, count, successes);
}

/* Pairs of the batch's objects are apart when both are present: nc_ik.h and
 * nc_batch.h require disjoint extents for every mutable object, and a caller
 * may pass NULL for recovered. */
/*@ requires m == \null || (\valid_read(m) && control_model_init(m));
    requires target == \null || (\valid_read(target) && \initialized(target));
    requires o == \null || \valid_read(o);
    requires m != \null && o != \null && 1 <= m->count <= 16 ==> control_options_init(o,m->count);
    requires batch_rows: seeds != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        \valid_read(seeds+(0..count-1)) &&
        (m != \null && 1 <= m->count <= 16 ==> \forall integer s; 0 <= s < count ==>
            \initialized(&seeds[s][0..m->count-1]));
    requires batch_slots: results != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        \valid(results+(0..count-1));
    requires w == \null || \valid(w);
    requires recovered == \null || \valid(recovered);
    requires pending == \null || \valid(pending);
    requires batch_slots_apart: results != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        (w == \null || \separated(results+(0..count-1),w)) &&
        (m == \null || \separated(results+(0..count-1),m)) &&
        (target == \null || \separated(results+(0..count-1),target)) &&
        (o == \null || \separated(results+(0..count-1),o)) &&
        (seeds == \null || \separated(results+(0..count-1),seeds+(0..count-1))) &&
        (recovered == \null || \separated(results+(0..count-1),recovered)) &&
        (pending == \null || \separated(results+(0..count-1),pending)) &&
        \separated(results+(..),&__fc_errno);
    requires batch_rows_apart: seeds != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        (w == \null || \separated(seeds+(0..count-1),w)) &&
        (recovered == \null || \separated(seeds+(0..count-1),recovered)) &&
        (pending == \null || \separated(seeds+(0..count-1),pending)) &&
        \separated(seeds+(..),&__fc_errno);
    requires batch_work_apart: w != \null ==>
        (m == \null || \separated(w,m)) && (target == \null || \separated(w,target)) &&
        (o == \null || \separated(w,o)) &&
        (recovered == \null || \separated(w,recovered)) &&
        (pending == \null || \separated(w,pending)) && \separated(w+(..),&__fc_errno);
    requires batch_count_apart: recovered != \null ==>
        (m == \null || \separated(recovered,m)) &&
        (target == \null || \separated(recovered,target)) &&
        (o == \null || \separated(recovered,o)) &&
        (pending == \null || \separated(recovered,pending)) &&
        \separated(recovered,&__fc_errno);
    requires batch_mask_apart: pending != \null ==>
        (m == \null || \separated(pending,m)) &&
        (target == \null || \separated(pending,target)) &&
        (o == \null || \separated(pending,o)) && \separated(pending,&__fc_errno);
    requires (m == \null || \separated(m+(..),&__fc_errno)) &&
        (target == \null || \separated(target+(..),&__fc_errno)) &&
        (o == \null || \separated(o+(..),&__fc_errno));
    terminates \true;
    exits \false;
    assigns w[0..0],results[0..count-1],recovered[0..0],pending[0..0];
    ensures batch_status: \result == NC_IK_CONVERGED || \result == NC_IK_NO_CONVERGENCE ||
        \result == NC_IK_INVALID || \result == NC_IK_NUMERIC;
    ensures batch_valid_inputs: \result != NC_IK_INVALID ==>
        m != \null && target != \null && o != \null && w != \null && seeds != \null &&
        results != \null && recovered != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS;
    ensures batch_slots_initialized: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> control_out_init(&results[s]);
    ensures batch_slot_iterations: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> results[s].iterations <= \old(o->max_iterations);
    ensures batch_converged_slots: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> results[s].status == NC_IK_CONVERGED ==>
            solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,
                results[s]);
    ensures batch_converged: \result == NC_IK_CONVERGED ==>
        \exists integer s; 0 <= s < count && results[s].status == NC_IK_CONVERGED;
    ensures batch_recovered: \result != NC_IK_INVALID ==> *recovered <= count;
    ensures batch_model_count: \result != NC_IK_INVALID ==> 1 <= \old(m->count) <= 16;
    ensures batch_pending_init: pending != \null ==> \initialized(pending);
*/
static nc_ik_status batch_solve_impl(const nc_model *m, const nc_pose *target,
                                     const double seeds[][NC_IK_MAX_DOF], uint32_t count,
                                     const nc_ik_options *o, nc_ik_workspace *w,
                                     nc_ik_result *results, uint32_t *recovered,
                                     uint32_t *pending) {
    batch_zero(pending);
    if (!recovered)
        return NC_IK_INVALID;
    batch_zero(recovered);
    if (!results || count == 0 || count > NC_IK_BATCH_MAX_SEEDS)
        return NC_IK_INVALID;
    /*@ loop invariant reset_count: 0 <= s <= count;
        loop invariant reset_slots: \forall integer k; 0 <= k < s ==> control_out_init(&results[k]);
        loop invariant reset_counters: \initialized(recovered) && *recovered == 0 &&
          (pending == \null || \initialized(pending));
        loop assigns s,results[0..count-1];
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++)
        solve_reset(&results[s]);
    /*@ assert impl_reset_frames:
          (m != \null ==> solve_model_init_frame{Pre,Here}((nc_model *)m) &&
            m->count == \at(m->count,Pre)) &&
          (target != \null ==> solve_pose_init_frame{Pre,Here}((nc_pose *)target)) &&
          (o != \null ==> solve_options_init_frame{Pre,Here}((nc_ik_options *)o)); */
    /*@ assert impl_reset_model: m == \null || control_model_init(m); */
    /*@ assert impl_reset_target: target == \null || \initialized(target); */
    /*@ assert impl_reset_options: m != \null && o != \null && 1 <= m->count <= 16 ==>
          control_options_init(o,m->count); */
    if (!batch_valid(m, target, seeds, count, o, w))
        return NC_IK_INVALID;
    /*@ assert impl_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert impl_inputs: control_model_init(m) && \initialized(target) &&
          control_options_init(o,m->count); */
    /* Initialized before the calls assign them: WP 32 records the value a
     * call returns but not that its destination is then initialized. */
    nc_ik_status status = NC_IK_INVALID;
    if (!batch_fast_eligible(m, o)) {
        status = batch_plain(m, target, seeds, count, o, w, results);
        return status;
    }
    /*@ ghost FastPhase: ; */
    uint32_t successes = 0;
    successes = batch_fast(m, target, seeds, count, o, w, results);
    /*@ assert impl_fast_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert impl_fast_slots: \forall integer k; 0 <= k < count ==>
          results[k].status == NC_IK_CONVERGED ==>
            solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,
              results[k]); */
    /*@ assert impl_counters: \initialized(recovered) && *recovered == 0 &&
          (pending == \null || \initialized(pending)); */
    /*@ assert impl_fast_here: \forall integer k; 0 <= k < count ==>
          results[k].status == NC_IK_CONVERGED ==>
            solve_converged_result((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]); */
    status = batch_recover(m, target, seeds, count, o, w, results, recovered, pending, successes);
    return status;
}

/*@ requires m == \null || (\valid_read(m) && control_model_init(m));
    requires target == \null || (\valid_read(target) && \initialized(target));
    requires o == \null || \valid_read(o);
    requires m != \null && o != \null && 1 <= m->count <= 16 ==> control_options_init(o,m->count);
    requires batch_rows: seeds != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        \valid_read(seeds+(0..count-1)) &&
        (m != \null && 1 <= m->count <= 16 ==> \forall integer s; 0 <= s < count ==>
            \initialized(&seeds[s][0..m->count-1]));
    requires batch_slots: results != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        \valid(results+(0..count-1));
    requires w == \null || \valid(w);
    requires recovered == \null || \valid(recovered);
    requires batch_slots_apart: results != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        (w == \null || \separated(results+(0..count-1),w)) &&
        (m == \null || \separated(results+(0..count-1),m)) &&
        (target == \null || \separated(results+(0..count-1),target)) &&
        (o == \null || \separated(results+(0..count-1),o)) &&
        (seeds == \null || \separated(results+(0..count-1),seeds+(0..count-1))) &&
        (recovered == \null || \separated(results+(0..count-1),recovered)) &&
        \separated(results+(..),&__fc_errno);
    requires batch_rows_apart: seeds != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        (w == \null || \separated(seeds+(0..count-1),w)) &&
        (recovered == \null || \separated(seeds+(0..count-1),recovered)) &&
        \separated(seeds+(..),&__fc_errno);
    requires batch_work_apart: w != \null ==>
        (m == \null || \separated(w,m)) && (target == \null || \separated(w,target)) &&
        (o == \null || \separated(w,o)) &&
        (recovered == \null || \separated(w,recovered)) && \separated(w+(..),&__fc_errno);
    requires batch_count_apart: recovered != \null ==>
        (m == \null || \separated(recovered,m)) &&
        (target == \null || \separated(recovered,target)) &&
        (o == \null || \separated(recovered,o)) &&
        \separated(recovered,&__fc_errno);
    requires (m == \null || \separated(m+(..),&__fc_errno)) &&
        (target == \null || \separated(target+(..),&__fc_errno)) &&
        (o == \null || \separated(o+(..),&__fc_errno));
    terminates \true;
    exits \false;
    assigns w[0..0],results[0..count-1],recovered[0..0];
    ensures batch_status: \result == NC_IK_CONVERGED || \result == NC_IK_NO_CONVERGENCE ||
        \result == NC_IK_INVALID || \result == NC_IK_NUMERIC;
    ensures batch_valid_inputs: \result != NC_IK_INVALID ==>
        m != \null && target != \null && o != \null && w != \null && seeds != \null &&
        results != \null && recovered != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS;
    ensures batch_slots_initialized: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> control_out_init(&results[s]);
    ensures batch_slot_iterations: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> results[s].iterations <= \old(o->max_iterations);
    ensures batch_converged_slots: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> results[s].status == NC_IK_CONVERGED ==>
            solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,
                results[s]);
    ensures batch_converged: \result == NC_IK_CONVERGED ==>
        \exists integer s; 0 <= s < count && results[s].status == NC_IK_CONVERGED;
    ensures batch_recovered: \result != NC_IK_INVALID ==> *recovered <= count;
*/
nc_ik_status nc_ik_solve_batch(const nc_model *m, const nc_pose *target,
                               const double seeds[][NC_IK_MAX_DOF], uint32_t count,
                               const nc_ik_options *o, nc_ik_workspace *w, nc_ik_result *results,
                               uint32_t *recovered) {
    return batch_solve_impl(m, target, seeds, count, o, w, results, recovered, NULL);
}

/*@ requires m == \null || (\valid_read(m) && control_model_init(m));
    requires target == \null || (\valid_read(target) && \initialized(target));
    requires o == \null || \valid_read(o);
    requires m != \null && o != \null && 1 <= m->count <= 16 ==> control_options_init(o,m->count);
    requires batch_rows: seeds != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        \valid_read(seeds+(0..count-1)) &&
        (m != \null && 1 <= m->count <= 16 ==> \forall integer s; 0 <= s < count ==>
            \initialized(&seeds[s][0..m->count-1]));
    requires batch_slots: results != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        \valid(results+(0..count-1));
    requires w == \null || \valid(w);
    requires recovered == \null || \valid(recovered);
    requires state == \null || \valid(state);
    requires batch_slots_apart: results != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        (w == \null || \separated(results+(0..count-1),w)) &&
        (m == \null || \separated(results+(0..count-1),m)) &&
        (target == \null || \separated(results+(0..count-1),target)) &&
        (o == \null || \separated(results+(0..count-1),o)) &&
        (seeds == \null || \separated(results+(0..count-1),seeds+(0..count-1))) &&
        (recovered == \null || \separated(results+(0..count-1),recovered)) &&
        (state == \null || \separated(results+(0..count-1),state)) &&
        \separated(results+(..),&__fc_errno);
    requires batch_rows_apart: seeds != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        (w == \null || \separated(seeds+(0..count-1),w)) &&
        (recovered == \null || \separated(seeds+(0..count-1),recovered)) &&
        (state == \null || \separated(seeds+(0..count-1),state)) &&
        \separated(seeds+(..),&__fc_errno);
    requires batch_work_apart: w != \null ==>
        (m == \null || \separated(w,m)) && (target == \null || \separated(w,target)) &&
        (o == \null || \separated(w,o)) &&
        (recovered == \null || \separated(w,recovered)) &&
        (state == \null || \separated(w,state)) && \separated(w+(..),&__fc_errno);
    requires batch_count_apart: recovered != \null ==>
        (m == \null || \separated(recovered,m)) &&
        (target == \null || \separated(recovered,target)) &&
        (o == \null || \separated(recovered,o)) &&
        (state == \null || \separated(recovered,state)) &&
        \separated(recovered,&__fc_errno);
    requires batch_state_apart: state != \null ==>
        (m == \null || \separated(state,m)) &&
        (target == \null || \separated(state,target)) &&
        (o == \null || \separated(state,o)) && \separated(state+(..),&__fc_errno);
    requires (m == \null || \separated(m+(..),&__fc_errno)) &&
        (target == \null || \separated(target+(..),&__fc_errno)) &&
        (o == \null || \separated(o+(..),&__fc_errno));
    terminates \true;
    exits \false;
    assigns w[0..0],results[0..count-1],recovered[0..0],state[0..0];
    ensures begin_status: \result == NC_IK_CONVERGED || \result == NC_IK_NO_CONVERGENCE ||
        \result == NC_IK_INVALID || \result == NC_IK_NUMERIC;
    ensures begin_valid_inputs: \result != NC_IK_INVALID ==>
        m != \null && target != \null && o != \null && w != \null && seeds != \null &&
        results != \null && recovered != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS;
    ensures begin_slots_initialized: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> control_out_init(&results[s]);
    ensures begin_slot_iterations: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> results[s].iterations <= \old(o->max_iterations);
    ensures begin_converged_slots: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> results[s].status == NC_IK_CONVERGED ==>
            solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,
                results[s]);
    ensures begin_converged: \result == NC_IK_CONVERGED ==>
        \exists integer s; 0 <= s < count && results[s].status == NC_IK_CONVERGED;
    ensures begin_recovered: \result != NC_IK_INVALID ==> *recovered <= count;
    ensures begin_no_state: state == \null ==> \result == NC_IK_INVALID &&
        (recovered != \null ==> \initialized(recovered) && *recovered == 0);
    ensures begin_state: \result != NC_IK_INVALID ==>
        state->count == count && state->budget == \old(o->max_iterations) &&
        \initialized(&state->pending_mask) &&
        (\forall integer s; 0 <= s < count ==> state->spent[s] == results[s].iterations);
*/
nc_ik_status nc_ik_batch_begin(const nc_model *m, const nc_pose *target,
                               const double seeds[][NC_IK_MAX_DOF], uint32_t count,
                               const nc_ik_options *o, nc_ik_workspace *w, nc_ik_result *results,
                               uint32_t *recovered, nc_ik_batch_state *state) {
    if (!state) {
        if (recovered)
            *recovered = 0;
        return NC_IK_INVALID;
    }
    *state = (nc_ik_batch_state){0};
    /*@ assert begin_zero_kept: m != \null && target != \null && o != \null ==>
          solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /* Initialized before the call assigns it, as in batch_solve_impl. */
    nc_ik_status status = NC_IK_INVALID;
    status =
        batch_solve_impl(m, target, seeds, count, o, w, results, recovered, &state->pending_mask);
    if (status == NC_IK_INVALID)
        return status;
    /*@ assert begin_call_pre: \forall integer k; 0 <= k < count ==>
          results[k].status == NC_IK_CONVERGED ==>
            solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,
              results[k]); */
    /*@ assert begin_call_max: o->max_iterations == \at(o->max_iterations,Pre); */
    state->count = count;
    state->budget = o->max_iterations;
    /*@ loop invariant begin_count: 0 <= s <= count;
        loop invariant begin_spent: \forall integer k; 0 <= k < s ==>
          state->spent[k] == results[k].iterations;
        loop invariant begin_fields: state->count == count &&
          state->budget == \at(o->max_iterations,Pre) && \initialized(&state->pending_mask);
        loop invariant begin_slots: \forall integer k; 0 <= k < count ==>
          control_out_init(&results[k]) && results[k].iterations <= \at(o->max_iterations,Pre) &&
          (results[k].status == NC_IK_CONVERGED ==>
            solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,
              results[k]));
        loop assigns s,state->spent[0..count-1];
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++)
        state->spent[s] = results[s].iterations;
    return status;
}

/* One pending slot of nc_ik_batch_continue, kept apart so that the provers see
 * this solve and its stores without the caller's validation and loop context. */
/*@ requires \valid_read(m) && control_model_init(m) && 1 <= m->count <= 16;
    requires \valid_read(target) && \initialized(target);
    requires \valid_read(o) && control_options_init(o,m->count);
    requires \separated(m+(..),&__fc_errno) && \separated(target+(..),&__fc_errno) &&
        \separated(o+(..),&__fc_errno);
    requires \valid_read(seed+(0..15)) && \initialized(seed+(0..m->count-1)) &&
        \separated(seed+(..),&__fc_errno);
    requires \valid(w) && \valid(out) && \valid(spent) && \initialized(spent);
    requires cs_open: *spent < o->max_iterations <= NC_IK_MAX_ITERATIONS;
    requires \separated(w,m) && \separated(w,target) && \separated(w,o) &&
        \separated(w,seed+(0..15)) && \separated(w,out) && \separated(w,spent) &&
        \separated(w+(..),&__fc_errno);
    requires \separated(out,m) && \separated(out,target) && \separated(out,o) &&
        \separated(out,seed+(0..15)) && \separated(out,spent) &&
        \separated(out+(..),&__fc_errno);
    requires \separated(spent,m) && \separated(spent,target) && \separated(spent,o) &&
        \separated(spent,seed+(0..15)) && \separated(spent,&__fc_errno);
    terminates \true; exits \false;
    assigns w[0..0],out[0..0],spent[0..0];
    ensures cs_result: control_out_init(out) && out->iterations <= \old(o->max_iterations);
    ensures cs_spent: \initialized(spent) && *spent == out->iterations;
    ensures cs_fact: out->status == NC_IK_CONVERGED ==>
        solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out);
    ensures cs_kept: solve_kept{Pre,Post}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
*/
static void batch_continue_slot(const nc_model *m, const nc_pose *target,
                                const double seed[NC_IK_MAX_DOF], const nc_ik_options *o,
                                nc_ik_workspace *w, nc_ik_result *out, uint32_t *spent) {
    nc_ik_options remaining;
    batch_options_copy(o, &remaining, o->max_iterations - *spent,
                       m->count) /*@ ghost (m, target) */;
    /*@ assert cs_before_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert cs_remaining: control_options_init(&remaining,m->count) &&
          remaining.max_iterations + *spent == o->max_iterations; */
    /*@ assert cs_tolerances: remaining.position_tolerance == o->position_tolerance &&
          remaining.angle_tolerance == o->angle_tolerance &&
          remaining.position_only == o->position_only; */
    /*@ assert cs_budget: remaining.max_iterations + *spent == \at(o->max_iterations,Pre); */
    /*@ assert cs_count_same: m->count == \at(m->count,Pre); */
    /*@ assert cs_seed: \initialized(seed+(0..m->count-1)); */
    /*@ ghost ContinueSlotCall: ; */
    batch_solve_call(m, target, seed, &remaining, w, out) /*@ ghost (o) */;
    /*@ assert cs_call_own: out->status == NC_IK_CONVERGED ==> solve_converged_result{ContinueSlotCall}((nc_model *)m,(nc_pose *)target,&remaining,*out); */
    /*@ assert cs_call_result: out->status == NC_IK_CONVERGED ==> solve_converged_result{ContinueSlotCall}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out); */
    /*@ assert cs_call_kept: solve_kept{ContinueSlotCall,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert cs_call_pre: out->status == NC_IK_CONVERGED ==> solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out); */
    /*@ assert cs_call_iterations: out->iterations + *spent <= \at(o->max_iterations,Pre); */
    /*@ assert cs_spend_pre: \initialized(&out->iterations) && out->iterations + *spent <= 4096; */
    batch_spend(out, *spent) /*@ ghost (m, target, o) */;
    /*@ assert cs_spend_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
    /*@ assert cs_total: control_out_init(out) && out->iterations <= \at(o->max_iterations,Pre); */
    /*@ assert cs_spent_fact: out->status == NC_IK_CONVERGED ==> solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,*out); */
    *spent = out->iterations;
}

/*@ requires m == \null || (\valid_read(m) && control_model_init(m));
    requires target == \null || (\valid_read(target) && \initialized(target));
    requires o == \null || \valid_read(o);
    requires m != \null && o != \null && 1 <= m->count <= 16 ==> control_options_init(o,m->count);
    requires batch_rows: seeds != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        \valid_read(seeds+(0..count-1)) &&
        (m != \null && 1 <= m->count <= 16 ==> \forall integer s; 0 <= s < count ==>
            \initialized(&seeds[s][0..m->count-1]));
    requires batch_slots: results != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        \valid(results+(0..count-1)) &&
        (\forall integer k; 0 <= k < count ==> control_out_init(&results[k]));
    requires w == \null || \valid(w);
    requires recovered == \null || \valid(recovered);
    requires state == \null || (\valid(state) && \initialized(state));
    requires batch_slots_apart: results != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        (w == \null || \separated(results+(0..count-1),w)) &&
        (m == \null || \separated(results+(0..count-1),m)) &&
        (target == \null || \separated(results+(0..count-1),target)) &&
        (o == \null || \separated(results+(0..count-1),o)) &&
        (seeds == \null || \separated(results+(0..count-1),seeds+(0..count-1))) &&
        (recovered == \null || \separated(results+(0..count-1),recovered)) &&
        (state == \null || \separated(results+(0..count-1),state)) &&
        \separated(results+(..),&__fc_errno);
    requires batch_rows_apart: seeds != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
        (w == \null || \separated(seeds+(0..count-1),w)) &&
        (recovered == \null || \separated(seeds+(0..count-1),recovered)) &&
        (state == \null || \separated(seeds+(0..count-1),state)) &&
        \separated(seeds+(..),&__fc_errno);
    requires batch_work_apart: w != \null ==>
        (m == \null || \separated(w,m)) && (target == \null || \separated(w,target)) &&
        (o == \null || \separated(w,o)) &&
        (recovered == \null || \separated(w,recovered)) &&
        (state == \null || \separated(w,state)) && \separated(w+(..),&__fc_errno);
    requires batch_count_apart: recovered != \null ==>
        (m == \null || \separated(recovered,m)) &&
        (target == \null || \separated(recovered,target)) &&
        (o == \null || \separated(recovered,o)) &&
        (state == \null || \separated(recovered,state)) &&
        \separated(recovered,&__fc_errno);
    requires batch_state_apart: state != \null ==>
        (m == \null || \separated(state,m)) &&
        (target == \null || \separated(state,target)) &&
        (o == \null || \separated(state,o)) && \separated(state+(..),&__fc_errno);
    requires (m == \null || \separated(m+(..),&__fc_errno)) &&
        (target == \null || \separated(target+(..),&__fc_errno)) &&
        (o == \null || \separated(o+(..),&__fc_errno));
    terminates \true;
    exits \false;
    assigns w[0..0],results[0..count-1],recovered[0..0],state[0..0];
    ensures continue_status: \result == NC_IK_CONVERGED || \result == NC_IK_NO_CONVERGENCE ||
        \result == NC_IK_INVALID || \result == NC_IK_NUMERIC;
    ensures continue_recovered: recovered != \null ==> \initialized(recovered) &&
        (\result == NC_IK_INVALID ==> *recovered == 0) &&
        (\result != NC_IK_INVALID ==> *recovered <= count);
    ensures continue_invalid: \result == NC_IK_INVALID ==>
        (state != \null ==> state->count == \old(state->count) &&
          state->budget == \old(state->budget) && state->pending_mask == \old(state->pending_mask) &&
          (\forall integer k; 0 <= k < NC_IK_BATCH_MAX_SEEDS ==> state->spent[k] == \old(state->spent[k]))) &&
        (results != \null && 1 <= count <= NC_IK_BATCH_MAX_SEEDS ==>
          batch_rest_kept{Pre,Here}(results,0,count));
    ensures continue_valid_inputs: \result != NC_IK_INVALID ==>
        m != \null && target != \null && o != \null && w != \null && seeds != \null &&
        results != \null && recovered != \null && state != \null &&
        1 <= count <= NC_IK_BATCH_MAX_SEEDS;
    ensures continue_kept_slots: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> !((\at(state->pending_mask,Pre) & (1 << s)) != 0) ==>
          batch_rest_kept{Pre,Here}(results,s,s+1);
    ensures continue_replaced_slots: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> (\at(state->pending_mask,Pre) & (1 << s)) != 0 ==>
          control_out_init(&results[s]) && results[s].iterations <= \old(o->max_iterations) &&
          (results[s].status == NC_IK_CONVERGED ==>
            solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,
              results[s]));
    ensures continue_state: \result != NC_IK_INVALID ==>
        state->count == count && state->budget == \old(state->budget) &&
        (\forall integer s; 0 <= s < count ==> state->spent[s] == results[s].iterations);
    ensures continue_consumed: \result != NC_IK_INVALID ==>
        \forall integer s; 0 <= s < count ==> (state->pending_mask & (1 << s)) == 0;
    ensures continue_converged: \result == NC_IK_CONVERGED ==>
        \exists integer s; 0 <= s < count && results[s].status == NC_IK_CONVERGED;
*/
nc_ik_status nc_ik_batch_continue(const nc_model *m, const nc_pose *target,
                                  const double seeds[][NC_IK_MAX_DOF], uint32_t count,
                                  const nc_ik_options *o, nc_ik_workspace *w, nc_ik_result *results,
                                  uint32_t *recovered, nc_ik_batch_state *state) {
    if (!recovered)
        return NC_IK_INVALID;
    *recovered = 0;
    if (!state || !results || !w || !seeds || count == 0 || count > NC_IK_BATCH_MAX_SEEDS ||
        !nc_model_valid(m) || !nc_pose_valid(target) || !options_valid(o, m->count))
        return NC_IK_INVALID;
    /*@ assert cont_inputs: control_model_init(m) && 1 <= m->count <= 16 &&
          control_options_init(o,m->count) && \initialized(target); */
    /*@ assert cont_count_bit: (1 << count) <= 4294967295; */
    if (state->count != count || state->budget != o->max_iterations ||
        state->pending_mask >= (UINT32_C(1) << count))
        return NC_IK_INVALID;
    /*@ loop invariant check_count: 0 <= s <= count;
        loop invariant check_slots: \forall integer k; 0 <= k < s ==>
          state->spent[k] <= state->budget && state->spent[k] == results[k].iterations &&
          ((state->pending_mask & (1 << k)) != 0 ==> state->spent[k] < state->budget);
        loop assigns s;
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++) {
        /*@ assert check_bit: (1 << s) <= 4294967295; */
        if (state->spent[s] > state->budget || state->spent[s] != results[s].iterations ||
            (results[s].status != NC_IK_CONVERGED && results[s].status != NC_IK_NO_CONVERGENCE &&
             results[s].status != NC_IK_NUMERIC) ||
            ((state->pending_mask & (UINT32_C(1) << s)) && state->spent[s] == state->budget))
            return NC_IK_INVALID;
        /*@ loop invariant check_row_count: 0 <= j <= m->count;
            loop assigns j;
            loop variant m->count-j; */
        for (uint32_t j = 0; j < m->count; j++)
            if (!isfinite(seeds[s][j]))
                return NC_IK_INVALID;
    }
    /*@ assert cont_rest_entry: batch_rest_kept{Pre,Here}(results,0,count); */
    /*@ loop invariant cont_count: 0 <= s <= count && \initialized(recovered) && *recovered <= s;
        loop invariant cont_state: state->count == count &&
          state->budget == \at(state->budget,Pre) && state->budget == o->max_iterations &&
          \initialized(&state->pending_mask) &&
          (\forall integer k; 0 <= k < count ==> \initialized(&state->spent[k]));
        loop invariant cont_cleared: \forall integer k; 0 <= k < s ==> (state->pending_mask & (1 << k)) == 0;
        loop invariant cont_mask: \forall integer k; s <= k < count ==>
          ((state->pending_mask & (1 << k)) != 0 <==> (\at(state->pending_mask,Pre) & (1 << k)) != 0);
        loop invariant cont_spent: \forall integer k; 0 <= k < count ==>
          state->spent[k] == results[k].iterations;
        loop invariant cont_open: \forall integer k; s <= k < count ==>
          ((\at(state->pending_mask,Pre) & (1 << k)) != 0 ==> state->spent[k] < state->budget);
        loop invariant cont_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o);
        loop invariant cont_rest: \forall integer k; 0 <= k < count && (s <= k || !((\at(state->pending_mask,Pre) & (1 << k)) != 0)) ==>
          batch_rest_kept{Pre,Here}(results,k,k+1);
        loop invariant cont_done: \forall integer k; 0 <= k < s ==> (\at(state->pending_mask,Pre) & (1 << k)) != 0 ==>
          control_out_init(&results[k]) && results[k].iterations <= o->max_iterations &&
          (results[k].status == NC_IK_CONVERGED ==>
            solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]));
        loop assigns s,w[0..0],results[0..count-1],recovered[0..0],state->spent[0..count-1],
          state->pending_mask;
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++) {
        /*@ ghost ContinueBody: ; */
        /*@ assert cont_bit: (1 << s) <= 4294967295; */
        const uint32_t bit = UINT32_C(1) << s;
        if (!(state->pending_mask & bit))
            continue;
        /*@ assert cont_seed: \valid_read(seeds[s]+(0..15)) &&
              \initialized(&seeds[s][0..m->count-1]) && \separated(seeds[s]+(..),&__fc_errno); */
        /*@ assert cont_slot_open: state->spent[s] < o->max_iterations <= NC_IK_MAX_ITERATIONS; */
        /*@ assert cont_apart_fields: \forall integer k; 0 <= k < count ==>
              \separated(&results[k].iterations, recovered) && \separated(&results[k].status, recovered) &&
              \separated(&results[k].iterations, &state->pending_mask) &&
              \separated(&results[k].status, &state->pending_mask); */
        batch_continue_slot(m, target, seeds[s], o, w, &results[s], &state->spent[s]);
        /*@ assert cont_call_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert cont_slot_done: control_out_init(&results[s]) &&
              results[s].iterations <= o->max_iterations &&
              (results[s].status == NC_IK_CONVERGED ==>
                solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[s])); */
        /*@ assert cont_call_others: batch_rest_kept{ContinueBody,Here}(results,0,s) &&
              batch_rest_kept{ContinueBody,Here}(results,s+1,count); */
        /*@ assert cont_call_spent: \forall integer k; 0 <= k < count && k != s ==>
              state->spent[k] == \at(state->spent[k],ContinueBody); */
        /*@ ghost ContinueStores: ; */
        state->pending_mask &= ~bit;
        (*recovered)++;
        /*@ assert cont_store_slot: batch_rest_kept{ContinueStores,Here}(results,s,s+1); */
        /*@ assert cont_store_kept: solve_kept{ContinueStores,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert cont_others: batch_rest_kept{ContinueBody,Here}(results,0,s) &&
              batch_rest_kept{ContinueBody,Here}(results,s+1,count); */
        /*@ assert cont_end_kept: solve_kept{Pre,Here}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o); */
        /*@ assert cont_end_slot: control_out_init(&results[s]) &&
              results[s].iterations <= o->max_iterations &&
              (results[s].status == NC_IK_CONVERGED ==>
                solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[s])); */
        /*@ assert cont_end_before: \forall integer k; 0 <= k < s ==>
              (\at(state->pending_mask,Pre) & (1 << k)) != 0 ==>
              control_out_init(&results[k]) && results[k].iterations <= o->max_iterations &&
              (results[k].status == NC_IK_CONVERGED ==>
                solve_converged_result{Pre}((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k])); */
        /*@ assert cont_end_rest: \forall integer k; 0 <= k < count && k != s &&
              (s <= k || !((\at(state->pending_mask,Pre) & (1 << k)) != 0)) ==>
              batch_rest_kept{Pre,Here}(results,k,k+1); */
    }
    /*@ assert cont_slots_init: \forall integer k; 0 <= k < count ==> control_out_init(&results[k]); */
    /*@ loop invariant cont_find_count: 0 <= s <= count;
        loop assigns s;
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++)
        if (results[s].status == NC_IK_CONVERGED)
            return NC_IK_CONVERGED;
    /*@ loop invariant cont_numeric_count: 0 <= s <= count;
        loop assigns s;
        loop variant count-s; */
    for (uint32_t s = 0; s < count; s++)
        if (results[s].status == NC_IK_NUMERIC)
            return NC_IK_NUMERIC;
    return NC_IK_NO_CONVERGENCE;
}
