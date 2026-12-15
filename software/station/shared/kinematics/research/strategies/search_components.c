/*@ strategy difference_direction_smt:
      \prover("z3","alt-ergo",5);
*/
/*@ strategy difference_direction:
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(difference_direction)),
      \tactic("Wp.split", \goal(goal), \children(difference_direction_smt)),
      difference_direction_smt;
*/
/*@ strategy search_initial_smt:
      \prover("z3","alt-ergo",5);
*/
/*@ strategy search_input_unpack:
      \tactic("Wp.unfold", \pattern(P_projection_shape_input((..))), \children(search_input_unpack)),
      \tactic("Wp.unfold", \pattern(P_shape_parameters_valid((..))), \children(search_input_unpack)),
      \tactic("Wp.unfold", \pattern(P_pose_quality((..))), \children(search_input_unpack)),
      \tactic("Wp.unfold", \pattern(P_pose_bounded((..))), \children(search_input_unpack)),
      \tactic("Wp.unfold", \pattern(P_rotation_bounded((..))), \children(search_input_unpack)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(search_input_unpack)),
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(search_input_unpack)),
      \tactic("Wp.filter", \children(search_initial_smt)),
      search_initial_smt;
*/
/*@ proof search_input_unpack:
      search_operand_pose_storage,search_operand_rotation,search_operand_translation,
      search_operand_translation_vector,search_operand_shape,search_operand_convex_storage;
*/
/*@ proof difference_direction: search_initial_direction_ready, subtract_pose_offset_bounded; */
/*@ proof difference_direction: axis_seed_operand_components,axis_seed_before_norm,axis_seed_direction_ready; */
/*@ proof difference_direction: simplex_seed_ready,simplex_seed_direction_ready; */
/*@ proof difference_direction: direction_length_operand_components,normalized_direction_search_ready; */
/*@ proof difference_direction: axis_seed_norm_components; */
/*@ proof difference_direction: normalized_direction_output; */

/*@ strategy simplex_point_ready:
      \tactic("Wp.unfold", \pattern(P_simplex_input((..))), \children(simplex_point_ready)),
      \tactic("Wp.filter", \children(search_initial_smt)),
      search_initial_smt;
*/
/*@ proof simplex_point_ready: prior_point_input; */
/*@ proof difference_direction: prior_point_delta_components; */
/*@ strategy simplex_seed_range:
      \tactic("Wp.unfold", \pattern(P_simplex_input((..))), \children(simplex_seed_range)),
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(simplex_seed_range)),
      \tactic("Wp.filter", \children(search_initial_smt)),
      search_initial_smt;
*/
/*@ proof simplex_seed_range: search_simplex_seed_input; */
/*@ proof difference_direction: search_seed_direction_domain,search_normalized_direction_domain; */
/*@ strategy simplex_match_numbers:
      \tactic("Wp.unfold", \pattern(L_repeated_point_squared_distance((..))), \children(simplex_match_numbers)),
      \tactic("Wp.filter", \children(search_initial_smt)),
      \prover("z3","cvc5","alt-ergo",5);
*/
/*@ proof simplex_match_numbers: prior_point_squared_delta; */
/* The squared distance stays folded here: with the two squares compared by
 * their own assertions, these bounds are linear in it. */
/*@ strategy simplex_match_linear:
      \tactic("Wp.filter", \children(search_initial_smt)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof simplex_match_linear: prior_point_close_bound,prior_point_far_bound; */
/*@ strategy simplex_match_prefix:
      \tactic("Wp.unfold", \pattern(P_no_simplex_match_prefix((..))), \children(simplex_match_prefix)),
      \tactic("Wp.filter", \children(search_initial_smt)),
      \prover("z3","cvc5","alt-ergo",5);
*/
/*@ proof simplex_match_prefix: no_simplex_match_prefix_extend; */
/*@ strategy simplex_match_use_prefix:
      \tactic("Wp.lemma",
        \goal(P_no_simplex_match_prefix(mem,rows,point,next,eps)),
        \incontext(P_no_simplex_match_prefix(mem,rows,point,index,eps)),
        \param("lemma","no_simplex_match_prefix_extend"),
        \param("P1",mem), \param("P2",rows), \param("P3",point),
        \param("P4",index), \param("P5",eps), \children(search_initial_smt)),
      simplex_match_prefix;
*/
/*@ proof simplex_match_use_prefix: prior_point_prefix_extended; */
