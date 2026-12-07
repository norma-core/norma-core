/*@ strategy simplex_smt: \prover("z3","cvc5","alt-ergo",5); */
/*@ strategy simplex_context:
      \tactic("Wp.unfold", \pattern(P_tetrahedron_edge((..))), \children(simplex_context)),
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(simplex_context)),
      \tactic("Wp.filter", \children(simplex_smt)),
      simplex_smt;
*/
/*@ proof simplex_context:
    tetrahedron_first_edge_components, tetrahedron_second_edge_components;
*/
/*@ strategy tetrahedron_eval:
      \tactic("Wp.unfold", \pattern(P_tetrahedron_outside((..))), \children(tetrahedron_eval)),
      \tactic("Wp.unfold", \pattern(L_tetrahedron_score((..))), \children(tetrahedron_eval)),
      \tactic("Wp.unfold", \pattern(L_tetrahedron_oriented_score((..))), \children(tetrahedron_eval)),
      \tactic("Wp.filter", \children(simplex_smt)),
      simplex_smt;
*/
/*@ proof tetrahedron_eval:
    tetrahedron_face_score, tetrahedron_face_prefix, tetrahedron_face_rejected, tetrahedron_selected_face;
*/
/*@ proof simplex_context:
    tetrahedron_normal_values;
*/
/*@ proof tetrahedron_eval:
    tetrahedron_oriented_value;
*/
/*@ proof simplex_context:
    tetrahedron_cross_values, tetrahedron_face_inputs, tetrahedron_negated_normal;
*/
/*@ strategy simplex_face_only:
      \tactic("Wp.unfold", \pattern(L_tetrahedron_score((..))), \children(simplex_face_only)),
      \tactic("Wp.filter", \children(simplex_smt)),
      simplex_smt;
*/
/*@ proof simplex_face_only:
    tetrahedron_face_expanded_score;
*/
/*@ proof simplex_context:
    tetrahedron_origin_bounds;
*/
/*@ strategy simplex_dot_exact:
    \tactic("Wp.unfold", \pattern(L_simplex_rounded_dot((..))), \children(simplex_dot_exact)),
    \tactic("Wp.filter", \children(simplex_smt)),
    simplex_smt;
*/
/*@ proof simplex_dot_exact:
    simplex_dot_result;
*/
/*@ strategy simplex_return:
      \tactic("Wp.filter", \children(simplex_smt)),
      simplex_smt;
*/
/*@ proof simplex_return:
    tetrahedron_face_evaluated;
*/

/*@ proof simplex_context:
    tetrahedron_first_edge_ready,tetrahedron_second_edge_ready,tetrahedron_third_edge_ready,
    tetrahedron_origin_ready,tetrahedron_retained_rows,
    tetrahedron_direction,tetrahedron_points,tetrahedron_newest_point,
    tetrahedron_singleton_direction,tetrahedron_contact_points;
*/
/*@ strategy tetrahedron_rows: \tactic("Wp.filter", \children(simplex_smt)), simplex_smt; */
/*@ proof tetrahedron_rows: tetrahedron_edges_ready,tetrahedron_next_vertex; */
