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
