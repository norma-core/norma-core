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
#include <math.h>
#endif
