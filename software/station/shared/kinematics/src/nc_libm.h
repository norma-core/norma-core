#ifndef NC_LIBM_H
#define NC_LIBM_H

/* Proof-only external model for the qualified domain in nc_ik.h. The actual
 * library results are deterministic functions for a fixed qualified runtime
 * and floating-point environment. No axioms constrain these logic parameters:
 * WP proves execution for any functions satisfying the external contracts.
 * The mathematical bridge interprets the ideal functions as Real.cos/sin.
 * This does NOT prove or qualify libm; see proof/trusted-base.json. */
#ifdef __FRAMAC__
/*@ axiomatic NcTrigParameters {
      logic real nc_ideal_cos(real x);
      logic real nc_ideal_sin(real x);
      logic real nc_libm_cos(real x);
      logic real nc_libm_sin(real x);
    }
*/
/*@ requires \is_finite(x) && -1e6 <= x <= 1e6;
    terminates \true;
    exits \false;
    assigns \result \from x;
    ensures \is_finite(\result) && -1 <= \result <= 1;
    ensures (real)\result == nc_libm_cos((real)x);
    ensures \abs((real)\result-nc_ideal_cos((real)x)) <= 1e-14;
*/
extern double cos(double x);
/*@ requires \is_finite(x) && -1e6 <= x <= 1e6;
    terminates \true;
    exits \false;
    assigns \result \from x;
    ensures \is_finite(\result) && -1 <= \result <= 1;
    ensures (real)\result == nc_libm_sin((real)x);
    ensures \abs((real)\result-nc_ideal_sin((real)x)) <= 1e-14;
*/
extern double sin(double x);
#endif

#ifdef __FRAMAC__
/* Qualified search-only libm assumption. Finite arguments alone are not
 * enough for a pure frame: glibc atan2 can set errno on tiny-ratio underflow.
 * nc_norm's proved positive-result gap and the quaternion bound qualify the
 * narrower domain below. Here nonzero y / positive x is at least 1e-247.
 * Range and frame remain external assumptions, not proofs of libm accuracy.
 * Either sign of zero is permitted. Final physical pose acceptance does not
 * use atan2's accuracy. Reference: https://man7.org/linux/man-pages/man3/atan2.3.html */
/*@ requires \is_finite(y) && \is_finite(x);
    requires 0 <= y <= 2e50 && (y == 0.0 || 1e-200 <= y);
    requires -1e47 <= x <= 1e47;
    terminates \true; exits \false;
    assigns \result \from x,y;
    ensures \is_finite(\result) && -3.142 <= \result <= 3.142;
*/
extern double atan2(double y, double x);
/* Finite-input maximum is an external libm value/totality assumption.
 * Either sign of an equal zero is permitted; no NaN-domain or exception-status
 * guarantee is required. Stock Frama-C math.h declares only its memory frame.
 * Reference: https://man7.org/linux/man-pages/man3/fmax.3.html */
/*@ requires \is_finite(x) && \is_finite(y);
    terminates \true; exits \false;
    assigns \result \from x,y;
    ensures \is_finite(\result);
    ensures \result == x || \result == y;
    ensures x <= \result && y <= \result;
*/
extern double fmax(double x, double y);
/* Finite-input minimum, the same external assumption as fmax.
 * Reference: https://man7.org/linux/man-pages/man3/fmin.3.html */
/*@ requires \is_finite(x) && \is_finite(y);
    terminates \true; exits \false;
    assigns \result \from x,y;
    ensures \is_finite(\result);
    ensures \result == x || \result == y;
    ensures \result <= x && \result <= y;
*/
extern double fmin(double x, double y);
#endif

#include <math.h>
#endif

#ifdef __FRAMAC__
/* Qualified finite-domain contracts for external libm, not implementation
 * proofs. fmod's result has magnitude smaller than its nonzero divisor;
 * ceil rounds upward and round rounds to nearest with ties away from zero.
 * Only the range/error corollaries needed here are assumed. No floating
 * exception-status preservation is claimed. */
/*@ requires \is_finite(x) && -1e7 <= x <= 1e7;
    requires \is_finite(y) && 1 <= y <= 10;
    terminates \true; exits \false;
    assigns \result \from x,y;
    ensures \is_finite(\result) && -(real)y < (real)\result < (real)y;
*/
extern double fmod(double x, double y);
/*@ requires \is_finite(x) && -1e7 <= x <= 1e7;
    terminates \true; exits \false;
    assigns \result \from x;
    ensures \is_finite(\result);
    ensures (real)x <= (real)\result <= (real)x+1;
*/
extern double ceil(double x);
/*@ requires \is_finite(x) && -1e7 <= x <= 1e7;
    terminates \true; exits \false;
    assigns \result \from x;
    ensures \is_finite(\result);
    ensures \abs((real)\result-(real)x) <= 0.5;
*/
extern double round(double x);
/* Only the effects of tan are assumed: termination and no write to errno or
 * other memory. The result may be any value, so callers check its finiteness
 * and range at run time. The proof calls it under another name because
 * Frama-C merges a contract on tan with its libc one, whose errno behavior
 * and finite-result clause would then enter the proof as well. */
/*@ requires \is_finite(x) && -1e6 <= x <= 1e6;
    terminates \true; exits \false;
    assigns \result \from x;
*/
extern double nc_libm_tan(double x);
#define tan nc_libm_tan
#endif
