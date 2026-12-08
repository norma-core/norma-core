#include "budget-trace-complete.c"
#include "budget-trace-transport.c"
/*@ strategy scene_smt: \prover("alt-ergo","z3","cvc5",15); */
/*@ strategy scene_default:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(scene_smt)),
      scene_smt;
*/
/*@ strategy scene_equal:
      \tactic("Wp.unfold", \goal(g:EqS1((..))), \select(g), \children(scene_equal)),
      \tactic("Wp.unfold", \goal(g:EqArray_float64((..))), \select(g), \children(scene_equal)),
      \tactic("Wp.split", \goal(g), \children(scene_equal)),
      scene_default;
*/
/*@ strategy scene_traced:
      \tactic("Wp.unfold", \goal(g:P_scene_placement((..))), \select(g), \children(scene_traced)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_origins:
      \tactic("Wp.unfold", \incontext(h:P_scene_chain((..))), \select(h), \children(scene_origins)),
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
/*@ proof scene_equal: placement_local_kept, placement_link_kept, placement_world_kept, placement_attached_kept; */
/*@ strategy scene_bounds:
      \tactic("Wp.unfold", \incontext(h:P_scene_chain((..))), \select(h), \children(scene_bounds)),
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
      \tactic("Wp.lemma", \ingoal(L_pose_row_inner(f,p,i,j)), \when(P_fk_pose_numeric_equal(g,f,p)),
        \param("lemma","scene_local_row"), \param("P1",g), \param("P2",f),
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
/*@ proof scene_pose_kept: scene_local_quality, scene_quality_restored; */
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
/* Expose separation first. Whole-object lemmas then close most frames without unfolding. */
/*@ strategy scene_untouched:
      \tactic("Wp.unfold", \incontext(h:P_scene_buffers((..))), \select(h), \children(scene_untouched)),
      \tactic("Wp.unfold", \incontext(h:P_scene_operand((..))), \select(h), \children(scene_untouched)),
      \tactic("Wp.unfold", \incontext(h:P_scene_local_pose((..))), \select(h), \children(scene_untouched)),
      \tactic("Wp.unfold", \incontext(h:P_pair_operand((..))), \select(h), \children(scene_untouched)),
      scene_untouched_goal;
*/
/*@ strategy scene_untouched_goal:
      \tactic("Wp.unfold", \goal(g:P_scene_chain((..))), \select(g), \children(scene_untouched_chain)),
      \tactic("Wp.unfold", \goal(g:P_scene_chain_kept((..))), \select(g), \children(scene_untouched_goal)),
      \tactic("Wp.unfold", \goal(g:P_scene_operand((..))), \select(g), \children(scene_untouched_goal)),
      \tactic("Wp.unfold", \goal(g:P_scene_local_pose((..))), \select(g), \children(scene_untouched_goal)),
      \tactic("Wp.unfold", \goal(g:P_pair_operand((..))), \select(g), \children(scene_untouched_goal)),
      \tactic("Wp.unfold", \goal(g:P_scene_shape_kept((..))), \select(g), \children(scene_untouched_goal)),
      \tactic("Wp.unfold", \goal(g:P_search_shape_cells((..))), \select(g), \children(scene_untouched_goal)),
      \tactic("Wp.unfold", \goal(g:P_search_layout((..))), \select(g), \children(scene_untouched_goal)),
      \tactic("Wp.split", \goal(g), \children(scene_untouched_part)),
      scene_untouched_part;
*/
/*@ strategy scene_untouched_chain:
      \tactic("Wp.unfold", \incontext(h:P_scene_chain((..))), \select(h), \children(scene_untouched_goal)),
      scene_untouched_goal;
*/
/*@ strategy scene_untouched_part:
      \prover("alt-ergo","cvc5",2),
      \tactic("Wp.unfold", \goal(g:IsInit_S8((..))), \incontext(h:IsInit_S8((..))), \select(h), \children(scene_untouched_object)),
      \tactic("Wp.unfold", \goal(g:IsInit_S1((..))), \incontext(h:IsInit_S1((..))), \select(h), \children(scene_untouched_object)),
      \tactic("Wp.unfold", \goal(g:P_search_cell_kept((..))), \select(g), \children(scene_untouched_part)),
      \tactic("Wp.unfold", \goal(g:P_readable_convex_vertices((..))), \select(g), \children(scene_untouched_part)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(scene_untouched_part)),
      \tactic("Wp.unfold", \goal(g:P_fk_trace_equal((..))), \select(g), \children(scene_untouched_part)),
      \tactic("Wp.unfold", \goal(P_pose_quality(f,p)), \incontext(h:P_scene_chain_kept((..))), \select(h), \children(scene_default)),
      \tactic("Wp.unfold", \pattern(P_rotation_bounded((..))), \children(scene_untouched_part)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(scene_untouched_part)),
      \tactic("Wp.split", \goal(g), \children(scene_untouched_part)),
      \tactic("Wp.unfold", \incontext(h:P_scene_vertices_apart((..))), \select(h), \children(scene_untouched_part)),
      \tactic("Wp.unfold", \incontext(h:P_readable_convex_vertices((..))), \select(h), \children(scene_untouched_part)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_untouched_object:
      \tactic("Wp.unfold", \goal(g:IsInit_S8((..))), \select(g), \children(scene_untouched_object)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(scene_untouched_object)),
      \tactic("Wp.unfold", \pattern(IsInit_S7((..))), \children(scene_untouched_object)),
      \tactic("Wp.split", \goal(g), \children(scene_untouched_object)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(scene_untouched_object)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_vertices:
      \tactic("Wp.unfold", \goal(g:P_scene_vertices_apart((..))), \select(g), \children(scene_vertices)),
      \tactic("Wp.unfold", \incontext(h:P_scene_operand((..))), \select(h), \children(scene_vertices)),
      \tactic("Wp.cut", \goal(separated(shift_float64(row,k),one,g,size)), \select(row),
        \param("clause",separated(shift_float64(row,0),3,g,size)), \children(scene_default)),
      scene_default;
*/
/*@ proof scene_vertices: scene_vertex_cells; */
/*@ proof scene_untouched: loop_chain_ready, loop_chain_kept, loop_first_ready, loop_first_kept,
    loop_second_ready, loop_second_kept; */
/*@ strategy scene_pose_equal:
      \tactic("Wp.unfold", \incontext(h:P_scene_buffers((..))), \select(h), \children(scene_pose_equal)),
      \tactic("Wp.split", \goal(g), \children(scene_pose_equal)),
      \tactic("Wp.unfold", \goal(g:EqS1((..))), \select(g), \children(scene_pose_equal)),
      \tactic("Wp.unfold", \goal(g:EqArray_float64((..))), \select(g), \children(scene_pose_equal)),
      scene_default;
*/
/*@ strategy scene_pair_values:
      \tactic("Wp.unfold", \goal(g:P_pair_value_separated((..))), \select(g), \children(scene_pair_values)),
      \tactic("Wp.unfold", \incontext(h:P_pair_separated((..))), \select(h), \children(scene_pair_values)),
      \tactic("Wp.unfold", \pattern(P_pair_anchor_certificate((..))), \children(scene_pair_values)),
      \tactic("Wp.unfold", \pattern(P_opposite_projections((..))), \children(scene_pair_values)),
      \tactic("Wp.unfold", \pattern(P_projection_certificate((..))), \children(scene_pair_values)),
      scene_default;
*/
/*@ proof scene_pose_equal: pair_first_pose, pair_poses_kept; */
/*@ proof scene_pair_values: pair_values_separated; */
/*@ strategy scene_pair_operand:
      \tactic("Wp.unfold", \goal(g:P_pair_operand((..))), \select(g), \children(scene_pair_operand)),
      \tactic("Wp.unfold", \incontext(h:P_scene_operand((..))), \select(h), \children(scene_pair_operand)),
      \tactic("Wp.unfold", \incontext(h:P_scene_local_pose((..))), \select(h), \children(scene_pair_operand)),
      \tactic("Wp.unfold", \incontext(h:P_scene_buffers((..))), \select(h), \children(scene_pair_operand)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ proof scene_pair_operand: pair_first_operand, pair_second_operand; */
/*@ strategy scene_outside:
      \tactic("Wp.unfold", \goal(g:P_scene_outside_kept((..))), \select(g), \children(scene_outside)),
      \tactic("Wp.unfold", \incontext(h:P_scene_buffers((..))), \select(h), \children(scene_outside)),
      \tactic("Wp.split", \goal(g), \children(scene_outside)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(scene_outside)),
      scene_default;
*/
/*@ strategy scene_layout_kept:
      \tactic("Wp.unfold", \goal(g:P_scene_model_layout((..))), \select(g), \children(scene_layout_kept)),
      \tactic("Wp.unfold", \goal(g:P_scene_shape_layout((..))), \select(g), \children(scene_layout_kept)),
      \tactic("Wp.unfold", \goal(g:P_search_layout((..))), \select(g), \children(scene_layout_kept)),
      scene_default;
*/
/*@ strategy scene_frame_lemma:
      \tactic("Wp.unfold", \incontext(h:P_scene_outside_kept((..))), \select(h), \children(scene_frame_lemma)),
      \tactic("Wp.unfold", \incontext(h:P_scene_model_layout((..))), \select(h), \children(scene_frame_lemma)),
      \tactic("Wp.unfold", \incontext(h:P_scene_shape_layout((..))), \select(h), \children(scene_frame_lemma)),
      \tactic("Wp.unfold", \incontext(h:P_search_layout((..))), \select(h), \children(scene_frame_lemma)),
      \tactic("Wp.unfold", \incontext(h:P_scene_chain((..))), \select(h), \children(scene_frame_lemma)),
      scene_untouched;
*/
/*@ proof scene_outside: placed_outside, ready_outside, checked_outside, ended_outside; */
/*@ proof scene_layout_kept: placed_model, placed_second, ready_first, ready_second, checked_first, checked_second; */
/*@ strategy scene_frame_bounds:
      \tactic("Wp.unfold", \pattern(P_rotation_bounded((..))), \children(scene_frame_bounds)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(scene_frame_bounds)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(scene_frame_bounds)),
      \tactic("Wp.unfold", \pattern(P_scene_outside_kept((..))), \children(scene_frame_bounds)),
      scene_default;
*/
/*@ strategy scene_frame_links:
      \tactic("Wp.unfold", \incontext(h:P_scene_model_layout((..))), \select(h), \children(scene_frame_links)),
      \tactic("Wp.unfold", \incontext(h:P_scene_chain((..))), \select(h), \children(scene_frame_links)),
      \tactic("Wp.unfold", \incontext(h:P_scene_buffers((..))), \select(h), \children(scene_frame_links)),
      \tactic("Wp.unfold", \goal(g:P_scene_chain((..))), \select(g), \children(scene_frame_links)),
      \tactic("Wp.split", \goal(g), \children(scene_frame_member)),
      scene_frame_member;
*/
/*@ strategy scene_frame_member:
      \prover("alt-ergo","cvc5",5),
      \tactic("Wp.cut", \goal(P_pose_quality(f,p)), \when(P_scene_outside_kept(i,h,j,k,g)), \select(p),
        \param("clause",separated(p,12,g,36)), \children(scene_default)),
      \tactic("Wp.split", \goal(g), \children(scene_frame_bound)),
      scene_frame_bound;
*/
/*@ strategy scene_frame_bound:
      \prover("alt-ergo","cvc5",5),
      \tactic("Wp.cut", \goal(P_rotation_bounded(f,p,b)), \when(P_scene_outside_kept(i,h,j,k,g)), \select(p),
        \param("clause",separated(p,12,g,36)), \children(scene_default)),
      \tactic("Wp.cut", \goal(P_translation_bounded(f,p,b)), \when(P_scene_outside_kept(i,h,j,k,g)), \select(p),
        \param("clause",separated(p,12,g,36)), \children(scene_default)),
      \tactic("Wp.unfold", \incontext(h:P_scene_outside_kept((..))), \select(h), \children(scene_default)),
      scene_default;
*/
/*@ proof scene_frame_bounds: scene_frame_pose, scene_frame_rotation, scene_frame_translation; */
/*@ proof scene_frame_links: scene_frame_chain; */
/*@ proof scene_frame_lemma: scene_frame_chain_kept, scene_frame_shape_kept, scene_frame_shape, scene_shape_forward; */
/*@ strategy scene_output_apart:
      \tactic("Wp.unfold", \incontext(h:P_scene_operand((..))), \select(h), \children(scene_output_apart)),
      \tactic("Wp.unfold", \incontext(h:P_scene_buffers((..))), \select(h), \children(scene_output_apart)),
      scene_default;
*/
/*@ strategy scene_first_ready:
      \tactic("Wp.unfold", \goal(g:IsInit_S1((..))), \select(g), \children(scene_first_ready)),
      \tactic("Wp.unfold", \incontext(h:IsInit_S1((..))), \select(h), \children(scene_first_ready)),
      \tactic("Wp.split", \goal(g), \children(scene_first_ready)),
      \tactic("Wp.unfold", \pattern(IsInitArray_float64((..))), \children(scene_first_ready)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(scene_default)),
      scene_default;
*/
/*@ proof scene_output_apart: pair_second_output; */
/*@ proof scene_first_ready: pair_first_initialized; */
/*@ strategy scene_indices:
      \tactic("Wp.unfold", \goal(g:P_scene_indices_kept((..))), \select(g), \children(scene_indices)),
      \tactic("Wp.unfold", \goal(g:P_scene_model_layout((..))), \select(g), \children(scene_indices)),
      \tactic("Wp.unfold", \goal(g:P_scene_shape_layout((..))), \select(g), \children(scene_indices)),
      \tactic("Wp.unfold", \goal(g:P_search_layout((..))), \select(g), \children(scene_indices)),
      \tactic("Wp.split", \goal(g), \children(scene_indices)),
      scene_default;
*/
/*@ strategy scene_chain_symmetric:
      \tactic("Wp.unfold", \pattern(P_scene_chain_kept((..))), \children(scene_chain_symmetric)),
      \tactic("Wp.split", \goal(g), \children(scene_chain_symmetric)),
      \prover("alt-ergo","cvc5",2),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(scene_chain_symmetric)),
      \tactic("Wp.unfold", \pattern(P_fk_trace_equal((..))), \children(scene_chain_symmetric)),
      scene_default;
*/
/*@ strategy scene_result:
      \tactic("Wp.unfold", \incontext(h:P_scene_pair_certified((..))), \select(h), \children(scene_result)),
      \tactic("Wp.unfold", \goal(g:P_scene_pair_certified((..))), \select(g), \children(scene_result)),
      \tactic("Wp.unfold", \incontext(h:P_scene_indices_kept((..))), \select(h), \children(scene_result)),
      \tactic("Wp.unfold", \incontext(h:P_scene_layout((..))), \select(h), \children(scene_result)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ proof scene_indices: ended_indices; */
/*@ proof scene_chain_symmetric: scene_chain_forward; */
/*@ proof scene_result: scene_result_transfer; */
