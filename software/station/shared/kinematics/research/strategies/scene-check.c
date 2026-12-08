#include "budget-trace-complete.c"
#include "budget-trace-transport.c"
/*@ strategy scene_smt: \prover("alt-ergo","z3","cvc5",15); */
/*@ strategy scene_default:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(scene_smt)),
      scene_smt;
*/
/*@ strategy scene_equal:
      \tactic("Wp.unfold", \incontext(h:P_placement_output((..))), \select(h), \children(scene_equal)),
      \tactic("Wp.unfold", \goal(g:EqS1((..))), \select(g), \children(scene_equal)),
      \tactic("Wp.unfold", \goal(g:EqArray_float64((..))), \select(g), \children(scene_equal)),
      \tactic("Wp.split", \goal(g), \children(scene_equal)),
      scene_default;
*/
/*@ strategy scene_traced:
      \tactic("Wp.unfold", \goal(g:P_scene_placement((..))), \select(g), \children(scene_traced)),
      \tactic("Wp.unfold", \incontext(h:P_placement_output((..))), \select(h), \children(scene_traced)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_origins:
      \tactic("Wp.unfold", \incontext(h:P_scene_chain((..))), \select(h), \children(scene_origins)),
      \tactic("Wp.unfold", \incontext(h:P_model_quality((..))), \select(h), \children(scene_origins)),
      \tactic("Wp.split", \goal(g), \children(scene_origin)),
      scene_default;
*/
/*@ strategy scene_origin:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.cut", \goal(P_acceptance_pose_domain(f,p)), \select(p),
        \param("clause",P_pose_quality(f,p)), \child("Clause",scene_origin_quality),
        \child("Assume",scene_domain)),
      scene_default;
*/
/*@ strategy scene_origin_quality:
      \tactic("Wp.unfold", \pattern(P_joint_quality((..))), \children(scene_origin_quality)),
      scene_default;
*/
/*@ strategy scene_domain:
      \tactic("Wp.unfold", \goal(g:P_acceptance_pose_domain((..))), \select(g), \children(scene_domain)),
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(scene_domain)),
      \tactic("Wp.unfold", \incontext(h:P_pose_bounded((..))), \select(h), \children(scene_domain)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ proof scene_equal: placement_local_kept, placement_link_kept, placement_world_kept; */
/*@ strategy scene_bounds:
      \tactic("Wp.unfold", \incontext(h:P_scene_chain((..))), \select(h), \children(scene_bounds)),
      \tactic("Wp.unfold", \incontext(h:P_placement_output((..))), \select(h), \children(scene_bounds)),
      \tactic("Wp.split", \goal(g), \children(scene_bound)),
      scene_bound;
*/
/*@ strategy scene_bound:
      \tactic("Wp.unfold", \goal(g:IsInit_S1((..))), \select(g), \children(scene_bound)),
      \tactic("Wp.unfold", \pattern(P_rotation_bounded((..))), \children(scene_bound)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(scene_bound)),
      scene_default;
*/
/*@ proof scene_bounds: placement_ready, attachment_link_ready; */
/*@ proof scene_traced: placement_traced; */
/*@ proof scene_origins: geometry_origins_ready; */
/*@ strategy scene_pose_kept:
      \tactic("Wp.unfold", \goal(g:P_pose_quality((..))), \select(g), \children(scene_pose_kept)),
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(scene_pose_kept)),
      \tactic("Wp.split", \goal(g), \children(scene_pose_part)),
      scene_pose_part;
*/
/*@ strategy scene_pose_part:
      \prover("alt-ergo","cvc5",5),
      \tactic("Wp.lemma", \ingoal(L_pose_row_inner(f,p,i,j)), \when(P_fk_pose_numeric_equal(f,g,p)),
        \param("lemma","scene_local_row"), \param("P1",f), \param("P2",g),
        \param("P3",p), \param("P4",i), \param("P5",j), \children(scene_smt)),
      \tactic("Wp.unfold", \pattern(P_pose_bounded((..))), \children(scene_pose_part)),
      \tactic("Wp.unfold", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(scene_pose_part)),
      scene_smt;
*/
/*@ strategy scene_row_kept:
      \tactic("Wp.unfold", \pattern(L_pose_row_inner((..))), \children(scene_row_kept)),
      \tactic("Wp.unfold", \pattern(L_pose_determinant((..))), \children(scene_row_kept)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(scene_row_kept)),
      scene_smt;
*/
/*@ strategy scene_placement_kept:
      \tactic("Wp.unfold", \incontext(h:P_scene_placement((..))), \select(h), \children(scene_placement_kept)),
      \tactic("Wp.unfold", \goal(g:P_scene_placement((..))), \select(g), \children(scene_placement_kept)),
      \tactic("Wp.split", \goal(g), \children(scene_placement_part)),
      scene_placement_part;
*/
/*@ strategy scene_placement_part:
      \prover("alt-ergo","cvc5",5),
      \tactic("Wp.split", \goal(g), \children(scene_placement_part)),
      \tactic("Wp.unfold", \incontext(h:P_scene_shape_kept((..))), \select(h), \children(scene_placement_part)),
      \tactic("Wp.unfold", \incontext(h:P_scene_chain_kept((..))), \select(h), \children(scene_placement_part)),
      scene_smt;
*/
/*@ strategy scene_cover_kept:
      \tactic("Wp.unfold", \goal(g:P_shape_radius_covers((..))), \select(g), \children(scene_cover_kept)),
      \tactic("Wp.unfold", \incontext(h:P_shape_radius_covers((..))), \select(h), \children(scene_cover_kept)),
      \tactic("Wp.unfold", \goal(g:P_nominal_projection_covers((..))), \select(g), \children(scene_cover_kept)),
      \tactic("Wp.unfold", \incontext(h:P_nominal_projection_covers((..))), \select(h), \children(scene_cover_kept)),
      \tactic("Wp.unfold", \incontext(h:P_search_shape_cells((..))), \select(h), \children(scene_cover_kept)),
      \tactic("Wp.unfold", \incontext(h:P_search_layout((..))), \select(h), \children(scene_cover_kept)),
      \tactic("Wp.unfold", \pattern(P_search_cell_kept((..))), \children(scene_cover_kept)),
      \tactic("Wp.unfold", \pattern(L_represented_norm((..))), \children(scene_cover_kept)),
      \tactic("Wp.unfold", \pattern(L_represented_dot((..))), \children(scene_cover_kept)),
      \tactic("Wp.unfold", \pattern(L_project_components((..))), \children(scene_cover_kept)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_terms_kept:
      \tactic("Wp.unfold", \goal(g:P_projection_value_terms((..))), \select(g), \children(scene_terms_kept)),
      \tactic("Wp.unfold", \incontext(h:P_projection_value_terms((..))), \select(h), \children(scene_terms_kept)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ proof budget_origin_witness: scene_budget_origin; */
/*@ proof budget_transport: scene_budget_chain; */
/*@ proof complete_budget: scene_budget_complete; */
/*@ proof scene_pose_kept: scene_local_quality; */
/*@ proof scene_placement_kept: scene_placement_transfer; */
/*@ proof scene_cover_kept: scene_radius_transfer, scene_nominal_transfer; */
/*@ strategy scene_compose_kept:
      \tactic("Wp.unfold", \pattern(P_fk_trace_compose((..))), \children(scene_compose_kept)),
      \tactic("Wp.unfold", \pattern(P_fk_trace_equal((..))), \children(scene_compose_kept)),
      \tactic("Wp.split", \goal(g), \children(scene_cells_rewritten)),
      scene_default;
*/
/*@ strategy scene_cells_rewritten:
      \tactic("Wp.TacRewrite.Right", \when(eq:of_f64(before[i]) == of_f64(after[i])),
        \ingoal(of_f64(after[i])), \select(eq), \children(scene_cells_rewritten)),
      \tactic("Wp.TacRewrite.Left", \when(eq:of_f64(after[i]) == of_f64(before[i])),
        \ingoal(of_f64(after[i])), \select(eq), \children(scene_cells_rewritten)),
      \prover("alt-ergo","cvc5",5);
*/
/*@ strategy scene_link_kept:
      \tactic("Wp.unfold", \incontext(h:P_scene_shape_kept((..))), \select(h), \children(scene_link_kept)),
      \tactic("Wp.unfold", \incontext(h:P_scene_chain_kept((..))), \select(h), \children(scene_link_kept)),
      scene_default;
*/
/*@ strategy scene_gram_case:
      \prover("alt-ergo","cvc5",5),
      \tactic("Wp.lemma", \ingoal(L_pose_row_inner(after,p,i,j)), \when(P_fk_pose_numeric_equal(before,after,p)),
        \param("lemma","scene_local_row"), \param("P1",before), \param("P2",after),
        \param("P3",p), \param("P4",i), \param("P5",j), \children(scene_smt)),
      \tactic("Wp.lemma", \ingoal(L_pose_row_inner(after,p,i,j)), \when(P_fk_pose_numeric_equal(after,before,p)),
        \param("lemma","scene_local_row"), \param("P1",after), \param("P2",before),
        \param("P3",p), \param("P4",i), \param("P5",j), \children(scene_smt)),
      scene_smt;
*/
/*@ strategy scene_allowance_kept:
      \tactic("Wp.unfold", \incontext(h:P_scene_shape_kept((..))), \select(h), \children(scene_allowance_kept)),
      scene_default;
*/
/*@ proof scene_allowance_kept: scene_allowance_transfer; */
/*@ proof scene_compose_kept: scene_compose_values, scene_equal_values; */
/*@ proof scene_link_kept: scene_link_transfer; */
/*@ proof scene_gram_case: scene_local_gram; */
/*@ proof scene_terms_kept: scene_terms_transfer; */
/*@ proof scene_row_kept: scene_local_row, scene_local_determinant; */
