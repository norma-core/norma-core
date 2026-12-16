#ifndef NC_TRIG_H
#define NC_TRIG_H
#include "nc_libm.h"

/* Proof definitions for the bounded sine and cosine used by forward kinematics. */
/*@ logic real kernel_sine_poly(real r) =
      \let z = r*r;
      r+r*z*(-1.0/6+z*(1.0/120+z*(-1.0/5040+z*(1.0/362880+
      z*(-1.0/39916800+z*(1.0/6227020800+z*(-1.0/1307674368000+
      z*(1.0/355687428096000))))))));
    logic real kernel_cosine_h16(real t) = 1.0/20922789888000;
    logic real kernel_cosine_h14(real t) = -1.0/87178291200+t*(1.0/20922789888000);
    logic real kernel_cosine_h12(real t) = 1.0/479001600+t*(-1.0/87178291200+t*(1.0/20922789888000));
    logic real kernel_cosine_h10(real t) = -1.0/3628800+t*(1.0/479001600+t*(-1.0/87178291200+t*(1.0/20922789888000)));
    logic real kernel_cosine_h8(real t) = 1.0/40320+t*(-1.0/3628800+t*(1.0/479001600+t*(-1.0/87178291200+t*(1.0/20922789888000))));
    logic real kernel_cosine_h6(real t) = -1.0/720+t*(1.0/40320+t*(-1.0/3628800+t*(1.0/479001600+t*(-1.0/87178291200+t*(1.0/20922789888000)))));
    logic real kernel_cosine_h4(real t) = 1.0/24+t*(-1.0/720+t*(1.0/40320+t*(-1.0/3628800+t*(1.0/479001600+t*(-1.0/87178291200+t*(1.0/20922789888000))))));
    logic real kernel_cosine_h2(real t) = -1.0/2+t*(1.0/24+t*(-1.0/720+t*(1.0/40320+t*(-1.0/3628800+t*(1.0/479001600+t*(-1.0/87178291200+t*(1.0/20922789888000)))))));
    logic real kernel_cosine_tail(real z) =
      -1.0/2+z*(1.0/24+z*(-1.0/720+z*(1.0/40320+
      z*(-1.0/3628800+z*(1.0/479001600+z*(-1.0/87178291200+
      z*(1.0/20922789888000)))))));
    logic real kernel_cosine_poly(real r) = 1+r*r*kernel_cosine_tail(r*r);
*/
/*@
    logic real kernel_reduced_angle(real a) =
      a <= 0.78539816339744827899949086713604629039764404296875 ? a :
      a <= 2.35619449019234483699847260140813887119293212890625 ? (real)\sub_double(\sub_double((double)a,(double)(1.5707963267948965579989817342720925807952880859375)),(double)(0.0000000000000000612323399573676603586882014729198302312846062338790031898128063403419218957424163818359375)) :
      (real)\sub_double(\sub_double((double)a,(double)(3.141592653589793115997963468544185161590576171875)),(double)(0.000000000000000122464679914735320717376402945839660462569212467758006379625612680683843791484832763671875));
    logic real kernel_positive_sine_reference(real a) =
      \let r = kernel_reduced_angle(a);
      a <= 0.78539816339744827899949086713604629039764404296875 ? kernel_sine_poly(r) :
      a <= 2.35619449019234483699847260140813887119293212890625 ? kernel_cosine_poly(r) : -kernel_sine_poly(r);
    logic real kernel_positive_cosine_reference(real a) =
      \let r = kernel_reduced_angle(a);
      a <= 0.78539816339744827899949086713604629039764404296875 ? kernel_cosine_poly(r) :
      a <= 2.35619449019234483699847260140813887119293212890625 ? -kernel_sine_poly(r) : -kernel_cosine_poly(r);
    logic real kernel_sine_reference(real q) =
      \abs(q) > 3.141592653589793115997963468544185161590576171875 ? nc_libm_sin(q) :
      \abs(q) < 0.000000007450580596923828125 ? q :
      q < 0 ? -kernel_positive_sine_reference(\abs(q)) :
      kernel_positive_sine_reference(\abs(q));
    logic real kernel_cosine_reference(real q) =
      \abs(q) > 3.141592653589793115997963468544185161590576171875 ? nc_libm_cos(q) :
      \abs(q) < 0.000000007450580596923828125 ? 1 :
      kernel_positive_cosine_reference(\abs(q));
*/

/* Actual trig witnesses preserve the original Rodrigues rounding budget. */
/*@ predicate motion_trig_certificate(real q, real s, real c) =
      -1 <= s <= 1 &&
      -1 <= c <= 1 &&
      (0.000000007450580596923828125 <= \abs(q) <= 3.141592653589793115997963468544185161590576171875 ==>
      -0.786 <= kernel_reduced_angle(\abs(q)) <= 0.786) &&
      (0.000000007450580596923828125 <= \abs(q) <= 0.78539816339744827899949086713604629039764404296875 ==>
      kernel_reduced_angle(\abs(q)) == \abs(q)) &&
      (0.78539816339744827899949086713604629039764404296875 < \abs(q) <= 2.35619449019234483699847260140813887119293212890625 ==>
      \abs(kernel_reduced_angle(\abs(q)) - (\abs(q)-(1.5707963267948965579989817342720925807952880859375+0.0000000000000000612323399573676603586882014729198302312846062338790031898128063403419218957424163818359375))) <= 1e-15) &&
      (2.35619449019234483699847260140813887119293212890625 < \abs(q) <= 3.141592653589793115997963468544185161590576171875 ==>
      \abs(kernel_reduced_angle(\abs(q)) - (\abs(q)-(3.141592653589793115997963468544185161590576171875+0.000000000000000122464679914735320717376402945839660462569212467758006379625612680683843791484832763671875))) <= 1e-15) &&
      (\abs(q) > 3.141592653589793115997963468544185161590576171875 ==>
      \abs(nc_libm_sin(q)-nc_ideal_sin(q)) <= 1e-14 &&
      \abs(nc_libm_cos(q)-nc_ideal_cos(q)) <= 1e-14) &&
      (\abs(q) > 3.141592653589793115997963468544185161590576171875 ==>
      s == nc_libm_sin(q) && c == nc_libm_cos(q)) &&
      (\abs(q) < 0.000000007450580596923828125 ==>
      s == q && c == 1) &&
      (\abs(s-kernel_sine_reference(q)) <= 1e-15) &&
      (\abs(c-kernel_cosine_reference(q)) <= 1e-15);
*/

#endif
