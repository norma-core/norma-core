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

/*@ proof simplex_cross_frame: triple_finite_frame,triple_local_cross_frame; */
/*@ proof simplex_triple_component:
      triple_result_numeric,line_edge_components,line_to_origin_components,
      line_edge_reusable,line_origin_reusable,line_out_components,
      line_direction,line_first_point,line_second_point;
*/

/*@ proof simplex_triple_component:
      line_choice_vertex_direction,line_keeps_segment,line_keeps_newest_vertex,line_vertex_direction;
*/

/*@ strategy simplex_rows:
      \tactic("Wp.unfold", \pattern(P_simplex_input((..))), \children(simplex_rows)),
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(simplex_rows)),
      \tactic("Wp.filter", \children(simplex_triple_smt)),
      simplex_triple_smt;
*/
/*@ proof simplex_rows:
      copy_unwritten_point,line_active_points,append_prior_blocks,
      append_new_point,append_existing_prefix,appended_simplex;
*/
