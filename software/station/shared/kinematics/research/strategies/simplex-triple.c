/*@ strategy simplex_triple_smt: \prover("z3","cvc5","alt-ergo",5); */
/*@ strategy simplex_triple_component:
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(simplex_triple_component)),
      \tactic("Wp.filter", \children(simplex_triple_smt)),
      simplex_triple_smt;
*/
/*@ proof simplex_triple_component:
      triple_first_input_components,triple_second_input_components,triple_third_input_components,
      triple_intermediate_components,triple_result_components,triple_bounded;
*/

/*@ strategy simplex_cross_frame:
      \tactic("Wp.filter", \children(simplex_triple_smt)),
      simplex_triple_smt;
*/
/*@ proof simplex_cross_frame: cross_finite_frame; */
