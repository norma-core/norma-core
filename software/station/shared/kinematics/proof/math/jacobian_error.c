/* Mathematical bridge, included by the generator as proof-only ACSL ghost code.
 * Every assertion and the empty-body postcondition must be proved; no axiom.
 * It combines finite IEEE operation error premises, never substitutes real
 * arithmetic for the implementation operations that establish those premises.
 */
/*@ requires \is_finite(a) && \is_finite(b) && \is_finite(p) && \is_finite(q) && \is_finite(r) && \is_finite(s) && \is_finite(u) && \is_finite(v) && \is_finite(z);
    requires -1e30 <= a <= 1e30 && -1e30 <= b <= 1e30;
    requires -1e30 <= p <= 1e30 && -1e30 <= q <= 1e30 && -1e30 <= r <= 1e30 && -1e30 <= s <= 1e30;
    requires \abs((real)u-((real)p-q)) <= 1.12e-16 * \abs((real)p-q) + 1e-323;
    requires \abs((real)v-((real)r-s)) <= 1.12e-16 * \abs((real)r-s) + 1e-323;
    requires \abs((real)z-((real)a*v-(real)b*u)) <= 3e-16*(\abs((real)a*v)+\abs((real)b*u))+1e-322;
    terminates \true; exits \false; assigns \nothing;
    ensures \abs((real)z-((real)a*((real)r-s)-(real)b*((real)p-q))) <=
      1e-15*(\abs((real)a)*(\abs((real)r)+\abs((real)s))+\abs((real)b)*(\abs((real)p)+\abs((real)q))) + 1e-290;
*/
void jacobian_error_join(double a, double b, double p, double q, double r, double s, double u,
                         double v, double z) {
    /*@ assert u_magnitude: \abs((real)u) <= 1.000000000000000112*(\abs((real)p)+\abs((real)q))+1e-323; */
    /*@ assert v_magnitude: \abs((real)v) <= 1.000000000000000112*(\abs((real)r)+\abs((real)s))+1e-323; */

    /*@ assert product_v: \abs((real)a*((real)v-((real)r-s))) == \abs((real)a)*\abs((real)v-((real)r-s)); */
    /*@ assert product_u: \abs((real)b*((real)u-((real)p-q))) == \abs((real)b)*\abs((real)u-((real)p-q)); */
    /*@ assert transport_identity: (real)z-((real)a*((real)r-s)-(real)b*((real)p-q)) ==
     ((real)z-((real)a*v-(real)b*u)) + (real)a*((real)v-((real)r-s)) - (real)b*((real)u-((real)p-q)); */
    /*@ assert transport_triangle: \abs((real)z-((real)a*((real)r-s)-(real)b*((real)p-q))) <=
     \abs((real)z-((real)a*v-(real)b*u)) + \abs((real)a*((real)v-((real)r-s))) + \abs((real)b*((real)u-((real)p-q))); */
    /*@ assert transport_v: \abs((real)a*((real)v-((real)r-s))) <= \abs((real)a)*(1.12e-16*\abs((real)r-s)+1e-323); */
    /*@ assert transport_u: \abs((real)b*((real)u-((real)p-q))) <= \abs((real)b)*(1.12e-16*\abs((real)p-q)+1e-323); */
    /*@ assert error_transport:
   \abs((real)z-((real)a*((real)r-s)-(real)b*((real)p-q))) <=
   3e-16*(\abs((real)a*v)+\abs((real)b*u))+1e-322+
   \abs((real)a)*(1.12e-16*\abs((real)r-s)+1e-323)+
   \abs((real)b)*(1.12e-16*\abs((real)p-q)+1e-323); */

    /*@ assert products_av: \abs((real)a*v) == \abs((real)a)*\abs((real)v); */
    /*@ assert products_bu: \abs((real)b*u) == \abs((real)b)*\abs((real)u); */
    /*@ assert bound_av: \abs((real)a*v) <= \abs((real)a)*(1.000000000000000112*(\abs((real)r)+\abs((real)s))+1e-323); */
    /*@ assert bound_bu: \abs((real)b*u) <= \abs((real)b)*(1.000000000000000112*(\abs((real)p)+\abs((real)q))+1e-323); */
    /*@ assert norm_v: \abs((real)r-s) <= \abs((real)r)+\abs((real)s); */
    /*@ assert norm_u: \abs((real)p-q) <= \abs((real)p)+\abs((real)q); */
    /*@ assert round_v: \abs((real)a)*(1.12e-16*\abs((real)r-s)+1e-323) <= \abs((real)a)*(1.12e-16*(\abs((real)r)+\abs((real)s))+1e-323); */
    /*@ assert round_u: \abs((real)b)*(1.12e-16*\abs((real)p-q)+1e-323) <= \abs((real)b)*(1.12e-16*(\abs((real)p)+\abs((real)q))+1e-323); */
    /*@ assert sum_magnitudes:
   3e-16*(\abs((real)a*v)+\abs((real)b*u))+1e-322+
   \abs((real)a)*(1.12e-16*\abs((real)r-s)+1e-323)+
   \abs((real)b)*(1.12e-16*\abs((real)p-q)+1e-323) <=
   1e-15*(\abs((real)a)*(\abs((real)r)+\abs((real)s))+\abs((real)b)*(\abs((real)p)+\abs((real)q))) + 1e-290; */
}
