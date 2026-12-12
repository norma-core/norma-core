/*@ strategy simplex_smt: \prover("z3","cvc5","alt-ergo",5); */
/*@ strategy simplex_context:
      \tactic("Wp.unfold", \pattern(P_tetrahedron_edge((..))), \children(simplex_context)),
      \tactic("Wp.unfold", \pattern(P_simplex_input((..))), \children(simplex_context)),
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(simplex_context)),
      \tactic("Wp.filter", \children(simplex_smt)),
      simplex_smt;
*/
/*@ strategy triangle_eval:
      \tactic("Wp.unfold", \pattern(L_triangle_rounded_region((..))), \children(triangle_eval)),
      \tactic("Wp.unfold", \pattern(L_triangle_cross_dot((..))), \children(triangle_eval)),
      \tactic("Wp.unfold", \pattern(L_triangle_dot((..))), \children(triangle_eval)),
      \tactic("Wp.filter", \children(simplex_smt)),
      simplex_smt;
*/
/*@ proof triangle_eval:
      triangle_forward_score,triangle_reverse_score,triangle_edge_score,triangle_plane_score,
      triangle_region_evaluated;
*/
/*@ strategy triangle_range_leaf: \prover("z3","cvc5","alt-ergo",8); */
/*@ strategy triangle_range:
      \tactic("Wp.split", \goal(g), \children(triangle_range)),
      \tactic("Wp.filter", \children(triangle_range_leaf)),
      triangle_range_leaf;
*/
/*@ proof triangle_range: triangle_reverse_dot_inputs; */

/*@ proof simplex_context:
    triangle_ab_components,triangle_ac_components,triangle_ao_components,
    triangle_face_components,triangle_forward_components,triangle_reverse_components,
    triangle_normal_dot_range;
*/
/*@ proof simplex_context:
    triangle_normal_snapshot_range,triangle_reverse_input_ranges;
*/
/*@ proof simplex_context: triangle_normal_dot_range,triangle_final_normal_bounds; */

/*@ proof simplex_context:
    triangle_edges_ready,triangle_normal_ab_components,triangle_normal_ac_components,
    triangle_normal_ready,triangle_ac_for_triple,triangle_next_components,
    triangle_plan_x,triangle_plan_y,triangle_plan_z,
    triangle_direction,triangle_points,triangle_newest_point,
    triangle_edge_retains_old_point,triangle_singleton_direction;
*/
/*@ proof simplex_context:
    triangle_ab_after_normal,triangle_ac_after_normal,triangle_ao_after_normal,
    triangle_classifier_edges,triangle_classifier_origin;
*/
/*@ strategy triangle_storage:
      \tactic("Wp.filter", \children(simplex_smt)),
      simplex_smt;
*/
/*@ proof triangle_storage: triangle_plan_storage; */
