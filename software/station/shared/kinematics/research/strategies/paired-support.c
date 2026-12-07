/*@ strategy paired_support_smt:
      \prover("z3","alt-ergo",5);
*/
/*@ strategy paired_support_shape:
      \tactic("Wp.unfold", \pattern(P_shape_parameters_numeric((..))), \children(paired_support_shape)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(paired_support_shape)),
      \tactic("Wp.unfold", \pattern(P_shape_extent((..))), \children(paired_support_shape)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(paired_support_shape)),
      \tactic("Wp.filter", \children(paired_support_smt)),
      paired_support_smt;
*/
/*@ strategy paired_support_direction:
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(paired_support_direction)),
      \tactic("Wp.split", \goal(goal), \children(paired_support_smt)),
      paired_support_smt;
*/
/*@ strategy paired_support_pose:
      \tactic("Wp.unfold", \pattern(P_rotation_bounded((..))), \children(paired_support_pose)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(paired_support_pose)),
      \tactic("Wp.filter", \children(paired_support_smt)),
      paired_support_smt;
*/
/*@ proof paired_support_shape:
      convex_coordinate_0_domain,convex_coordinate_1_domain,convex_coordinate_2_domain,
      difference_second_shape_radius_retained,difference_second_shape_endpoints_retained,
      difference_second_shape_numeric,difference_first_output_convex_separation,
      difference_second_convex_member_initialized,difference_second_extent_0_retained,
      difference_second_extent_1_retained,difference_second_extent_2_retained,
      difference_convex_coordinate_disjoint,difference_second_shape_vertex_0_retained,
      difference_second_shape_vertex_1_retained,difference_second_shape_vertex_2_retained,
      difference_second_shape_vertex_bounds,difference_convex_coordinate_0_domain,
      difference_convex_coordinate_1_domain,difference_convex_coordinate_2_domain;
*/
/*@ proof paired_support_direction:
      difference_negative_direction_ready,difference_both_supports_bounded;
*/
/*@ proof paired_support_pose:
      difference_second_rotation_bounded,difference_second_translation_bounded;
*/
