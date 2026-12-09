/*@ strategy motion_smt: \prover("alt-ergo","z3","cvc5",15); */
/*@ strategy motion_default:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(motion_smt)),
      motion_smt;
*/
/*@ strategy motion_part:
      \tactic("Wp.split", \goal(a && b), \children(motion_part)),
      \tactic("Wp.lemma", \goal(-1*z*y <= x*z), \param("lemma","path_monotonic"),
        \param("P1",-y), \param("P2",x), \param("P3",z), \children(motion_default)),
      \tactic("Wp.lemma", \goal(x*z <= y*z), \param("lemma","path_monotonic"),
        \param("P1",x), \param("P2",y), \param("P3",z), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_part: start_part, goal_part, rate_term, drift_term, slack_term, gap_term,
    cylinder_up_x, cylinder_lo_x, cylinder_up_y, cylinder_lo_y, cylinder_cap; */
/*@ strategy motion_product:
      \tactic("Wp.lemma", \goal(0 <= x*y), \param("lemma","path_product"),
        \param("P1",x), \param("P2",y), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_product: goal_low, change_upper, change_lower, change_rest, span_low,
    span_high; */
/*@ strategy motion_size:
      \tactic("Wp.unfold", \pattern(L_path_size((..))), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_size: size_bounds, change_abs; */
/*@ strategy motion_norm:
      \tactic("Wp.split", \goal(a && b), \children(motion_norm)),
      \tactic("Wp.unfold", \goal(P_travel_norm((..))), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_norm: offset_norm; */
/*@ strategy motion_ready:
      \tactic("Wp.split", \goal(a && b), \children(motion_ready)),
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ proof motion_ready: pair_ready; */
/* Alt-Ergo needs 3-5 s for each part, too close to motion_default's first 5 s under load. */
/*@ strategy motion_long: \prover("alt-ergo","z3","cvc5",60); */
/*@ proof motion_long: trace_next; */
/*@ strategy motion_root:
      \tactic("Wp.lemma", \goal(b <= a), \param("lemma","motion_root_order"),
        \param("P1",a), \param("P2",b), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_root: cylinder_x_root, cylinder_y_root; */
/*@ strategy motion_quotient:
      \tactic("Wp.lemma", \goal(x/r <= k), \param("lemma","path_monotonic"), \param("P1",x),
        \param("P2",k*r), \param("P3",1/r), \children(motion_default)),
      \tactic("Wp.lemma", \goal(k <= x/r), \param("lemma","path_monotonic"), \param("P1",k*r),
        \param("P2",x), \param("P3",1/r), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_quotient: motion_quotient_upper, motion_quotient_lower; */
/*@ strategy motion_divide:
      \tactic("Wp.lemma", \goal(x/r <= k), \param("lemma","motion_quotient_upper"),
        \param("P1",x), \param("P2",r), \param("P3",k), \children(motion_default)),
      \tactic("Wp.lemma", \goal(k <= x/r), \param("lemma","motion_quotient_lower"),
        \param("P1",x), \param("P2",r), \param("P3",k), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_divide: cylinder_upper_x, cylinder_lower_x, cylinder_upper_y, cylinder_lower_y; */
