/*@ strategy support_float_smt:
      \prover("z3","cvc5","alt-ergo",8);
*/
/*@ strategy support_float_range:
      \tactic("Wp.filter", \children(support_float_smt)),
      support_float_smt;
*/
/*@ proof support_float_range: radial_root_sum_times_relative,round_coordinate_range; */
/*@ strategy radial_relative_product:
      \tactic("Wp.lemma", \incontext(estimate + root <= upper),
        \param("lemma","radial_relative_product_bound"),
        \param("P1",root), \param("P2",estimate), \children(support_float_smt)),
      support_float_range;
*/
/*@ proof radial_relative_product: radial_root_sum_times_relative; */
/*@ proof support_float_range: round_support_output_bound,support_round_point_ready; */
