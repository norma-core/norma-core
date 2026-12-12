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
      \tactic("Wp.split", \goal(g), \children(scene_domain_row)),
      scene_domain_row;
*/
/*@ strategy scene_domain_row:
      \tactic("Wp.cut", \ingoal(e:L_acceptance_row_inner(f,p,i,j)), \select(e),
        \param("clause",L_pose_row_inner(f,p,i,j) == L_acceptance_row_inner(f,p,i,j)),
        \children(scene_default)),
      scene_default;
*/
/*@ proof scene_equal: placement_local_kept, placement_link_kept, placement_world_kept,
    placement_rotation_kept, placement_position_kept; */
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
/*@ proof scene_pose_kept: scene_local_quality, scene_quality_restored, scene_fk_quality; */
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
/*@ proof scene_compose_kept: scene_compose_values, scene_equal_values, scene_compose_result,
    scene_compose_inputs; */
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
/*@ proof scene_untouched: loop_first_ready, loop_first_kept,
    loop_second_ready, loop_second_kept; */
/*@ strategy scene_pose_equal:
      \tactic("Wp.unfold", \incontext(h:P_scene_buffers((..))), \select(h), \children(scene_pose_equal)),
      \tactic("Wp.split", \goal(g), \children(scene_pose_equal)),
      \tactic("Wp.unfold", \goal(g:EqS1((..))), \select(g), \children(scene_pose_equal)),
      \tactic("Wp.unfold", \goal(g:EqArray_float64((..))), \select(g), \children(scene_pose_equal)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(scene_pose_equal)),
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
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(scene_outside)),
      \tactic("Wp.split", \goal(g), \children(scene_outside)),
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
/*@ proof scene_outside: placed_outside, ready_outside, checked_outside, ended_outside, loop_outside; */
/*@ proof scene_layout_kept: loop_model, placed_model, placed_second, ready_first, ready_second, checked_first, checked_second; */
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
/*@ proof scene_output_apart: pair_second_output, placement_apart; */
/*@ proof scene_first_ready: pair_first_initialized, placement_pose_initialized; */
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
/*@ strategy scene_ended_shapes:
      \tactic("Wp.unfold", \incontext(h:P_scene_indices_kept((..))), \select(h), \children(scene_ended_shapes)),
      \tactic("Wp.unfold", \incontext(h:P_scene_layout((..))), \select(h), \children(scene_ended_shapes)),
      scene_default;
*/
/*@ strategy scene_ended_pair:
      \tactic("Wp.unfold", \goal(g:P_scene_pair_certified((..))), \select(g), \children(scene_ended_pair)),
      \tactic("Wp.unfold", \incontext(h:P_scene_pair_certified((..))), \select(h), \children(scene_ended_pair)),
      \tactic("Wp.unfold", \incontext(h:P_scene_chain((..))), \select(h), \children(scene_ended_pair)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ proof scene_indices: ended_indices; */
/*@ proof scene_chain_symmetric: scene_chain_forward; */
/*@ proof scene_ended_shapes: ended_inputs, ended_layouts; */
/*@ proof scene_ended_pair: ended_pairs; */
/*@ strategy scene_parts:
      \tactic("Wp.unfold", \incontext(h:P_scene_pair_certified((..))), \select(h), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_values:
      \tactic("Wp.unfold", \pattern(P_fk_trace_equal((..))), \children(scene_values)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(scene_values)),
      \tactic("Wp.unfold", \pattern(P_fk_trace_compose((..))), \children(scene_values)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_steps:
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_step((..))), \select(h), \children(scene_steps)),
      \tactic("Wp.unfold", \goal(h:P_fk_trace_step((..))), \select(h), \children(scene_step_witness)),
      scene_default;
*/
/*@ strategy scene_step_witness:
      \tactic("Wp.instance", \goal(g), \when(P_fk_trace_motion(kind,x,y,z,q,delta)),
        \when(P_fk_trace_compose(middle,delta,after)),
        \param("P1",middle), \param("P2",delta), \param("P3",x), \param("P4",y), \param("P5",z),
        \children(scene_step_part)),
      scene_default;
*/
/*@ strategy scene_step_part:
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_initial:
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_initial_step((..))), \select(h), \children(scene_initial)),
      \tactic("Wp.unfold", \goal(h:P_fk_trace_initial_step((..))), \select(h), \children(scene_initial)),
      \tactic("Wp.instance", \goal(g), \when(P_fk_trace_identity(before)), \param("P1",before),
        \children(scene_step_part)),
      scene_default;
*/
/*@ strategy scene_prefixes:
      \tactic("Wp.unfold", \goal(g:P_fk_trace_prefix((..))), \select(g), \children(scene_prefixes)),
      \tactic("Wp.split", \goal(g), \children(scene_prefix_joint)),
      scene_default;
*/
/*@ strategy scene_prefix_joint:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_prefix((..))), \select(h), \children(scene_prefix_joint)),
      \tactic("Wp.unfold", \incontext(h:P_scene_chain_kept((..))), \select(h), \children(scene_prefix_joint)),
      \tactic("Wp.unfold", \incontext(h:P_scene_axes_kept((..))), \select(h), \children(scene_prefix_joint)),
      scene_default;
*/
/*@ strategy scene_first_kept:
      \tactic("Wp.unfold", \incontext(h:P_scene_chain_kept((..))), \select(h), \children(scene_first_kept)),
      \tactic("Wp.unfold", \incontext(h:P_scene_axes_kept((..))), \select(h), \children(scene_first_kept)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ proof scene_first_kept: scene_first_joint; */
/*@ proof scene_parts: scene_pair_parts; */
/*@ proof scene_values: scene_pose_value, scene_equal_self; */
/*@ proof scene_steps: scene_step_values; */
/*@ proof scene_initial: scene_initial_values; */
/*@ proof scene_prefixes: scene_prefix_values; */
/*@ strategy scene_prefix_start:
      \tactic("Wp.cut", \goal(P_fk_trace_initial_step(o,(..))), \when(P_fk_trace_prefix(f,k,m,q,w,n)), \select(o),
        \param("clause",P_scene_prefix_at(f,k,m,q,w,0)), \child("Clause",scene_default),
        \child("Assume",scene_prefix_open)),
      scene_default;
*/
/*@ strategy scene_prefix_open:
      \tactic("Wp.unfold", \incontext(h:P_scene_prefix_at((..))), \select(h), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_prefix_any:
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_prefix((..))), \select(h), \children(scene_prefix_any)),
      \tactic("Wp.unfold", \goal(g:P_scene_prefix_at((..))), \select(g), \children(scene_prefix_any)),
      scene_default;
*/
/*@ proof scene_prefix_start: scene_prefix_initial; */
/*@ proof scene_prefix_any: scene_prefix_member; */
/*@ strategy scene_fk_operand:
      \tactic("Wp.unfold", \incontext(h:P_scene_fk_kept((..))), \select(h), \children(scene_fk_operand)),
      \tactic("Wp.unfold", \incontext(h:P_scene_shape_apart((..))), \select(h), \children(scene_fk_operand)),
      \tactic("Wp.unfold", \incontext(h:P_scene_shape_layout((..))), \select(h), \children(scene_fk_operand)),
      \tactic("Wp.unfold", \incontext(h:P_search_layout((..))), \select(h), \children(scene_fk_operand)),
      scene_untouched;
*/
/*@ strategy scene_fk_outside:
      \tactic("Wp.unfold", \goal(g:P_scene_fk_kept((..))), \select(g), \children(scene_fk_outside)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(scene_fk_outside)),
      scene_default;
*/
/*@ strategy scene_fk_open:
      \tactic("Wp.unfold", \goal(g:P_scene_fk_kept((..))), \select(g), \children(scene_fk_open)),
      \tactic("Wp.unfold", \goal(g:P_scene_shape_layout((..))), \select(g), \children(scene_fk_open)),
      \tactic("Wp.unfold", \goal(g:P_search_layout((..))), \select(g), \children(scene_fk_open)),
      \tactic("Wp.unfold", \goal(g:P_scene_layout((..))), \select(g), \children(scene_fk_open)),
      \tactic("Wp.unfold", \goal(g:P_scene_chain((..))), \select(g), \children(scene_fk_open)),
      \tactic("Wp.unfold", \goal(g:P_scene_buffers((..))), \select(g), \children(scene_fk_open)),
      \tactic("Wp.unfold", \goal(g:P_scene_axes_kept((..))), \select(g), \children(scene_fk_open)),
      \tactic("Wp.unfold", \incontext(h:P_scene_layout((..))), \select(h), \children(scene_fk_open)),
      \tactic("Wp.unfold", \incontext(h:P_scene_apart((..))), \select(h), \children(scene_fk_open)),
      \tactic("Wp.split", \goal(g), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_fk_chain:
      \tactic("Wp.unfold", \goal(g:P_scene_chain((..))), \select(g), \children(scene_fk_chain)),
      \tactic("Wp.unfold", \incontext(h:P_fk_cache_numeric((..))), \select(h), \children(scene_fk_chain)),
      \tactic("Wp.unfold", \incontext(h:P_fk_cache_initialized((..))), \select(h), \children(scene_fk_chain)),
      \tactic("Wp.split", \goal(g), \children(scene_fk_link)),
      scene_default;
*/
/*@ strategy scene_fk_link:
      \prover("alt-ergo","cvc5",4),
      \tactic("Wp.unfold", \pattern(P_rotation_bounded((..))), \children(scene_fk_link)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(scene_fk_link)),
      scene_default;
*/
/*@ strategy scene_fk_values:
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(scene_fk_values)),
      \tactic("Wp.unfold", \pattern(P_scene_fk_kept((..))), \children(scene_fk_values)),
      scene_default;
*/
/*@ strategy scene_fk_limit:
      \tactic("Wp.unfold", \incontext(h:P_model_quality((..))), \select(h), \children(scene_fk_limit)),
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \pattern(P_joint_quality((..))), \children(scene_fk_limit)),
      scene_default;
*/
/*@ strategy scene_fk_record:
      \tactic("Wp.unfold", \incontext(h:P_scene_layout((..))), \select(h), \children(scene_fk_record)),
      \tactic("Wp.unfold", \incontext(h:P_scene_apart((..))), \select(h), \children(scene_fk_record)),
      \tactic("Wp.split", \goal(g), \children(scene_fk_record)),
      \tactic("Wp.unfold", \pattern(IsInit_S10((..))), \children(scene_fk_record)),
      \tactic("Wp.unfold", \pattern(IsInit_S9((..))), \children(scene_fk_record)),
      scene_default;
*/
/*@ proof scene_fk_values: scene_fk_pose; */
/*@ strategy scene_joint_parts:
      \tactic("Wp.unfold", \incontext(h:P_joint_quality((..))), \select(h), \children(scene_default)),
      \tactic("Wp.unfold", \incontext(h:P_model_quality((..))), \select(h), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_model_kept:
      \tactic("Wp.split", \goal(g), \children(scene_model_kept)),
      \tactic("Wp.cut", \goal(P_pose_quality(f,p)), \when(P_scene_fk_kept(i,f,j,e,w)), \select(p),
        \param("clause",separated(p,12,w,754)), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_index_input:
      \tactic("Wp.unfold", \incontext(h:P_scene_sizes((..))), \select(h), \children(scene_index_input)),
      \tactic("Wp.unfold", \ingoal(h:P_scene_sizes((..))), \select(h), \children(scene_index_input)),
      scene_default;
*/
/*@ strategy scene_index_apart:
      \tactic("Wp.unfold", \pattern(P_scene_apart((..))), \children(scene_index_apart)),
      \tactic("Wp.split", \goal(g), \children(scene_index_apart)),
      \prover("alt-ergo","cvc5",4),
      \tactic("Wp.unfold", \pattern(P_scene_shape_apart((..))), \children(scene_index_apart)),
      scene_default;
*/
/*@ strategy scene_index_joints:
      \tactic("Wp.split", \goal(g), \children(scene_index_joints)),
      \tactic("Wp.unfold", \pattern(IsInit_S2((..))), \children(scene_index_joints)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(scene_index_joints)),
      scene_default;
*/
/*@ strategy scene_limit_parts:
      \tactic("Wp.cut", \ingoal(e:shift_float64(q,i)), \when(P_model_quality(f,k,m)), \select(e),
        \param("clause",P_joint_quality(f,k,shift_S2(shiftfield_F3_joints(m),i))),
        \child("Clause",scene_limit_model), \child("Assume",scene_limit_joint)),
      scene_default;
*/
/*@ strategy scene_limit_model:
      \tactic("Wp.unfold", \incontext(h:P_model_quality((..))), \select(h), \children(scene_default)),
      scene_default;
*/
/*@ strategy scene_limit_joint:
      \tactic("Wp.unfold", \incontext(h:P_joint_quality((..))), \select(h), \children(scene_default)),
      scene_default;
*/
/*@ proof scene_limit_parts: links_limits; */
/*@ proof scene_index_input: index_input; */
/*@ proof scene_index_apart: index_apart; */
/*@ proof scene_index_joints: index_joints; */
/*@ strategy scene_joint_ready:
      \tactic("Wp.unfold", \pattern(IsInit_S2((..))), \children(scene_joint_ready)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(scene_joint_ready)),
      scene_default;
*/
/*@ strategy scene_joint_framed:
      \tactic("Wp.unfold", \incontext(h:P_scene_fk_kept((..))), \select(h), \children(scene_joint_framed)),
      \tactic("Wp.split", \goal(g), \children(scene_joint_framed)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(scene_default)),
      scene_default;
*/
/*@ proof scene_fk_limit: scene_fk_limits; */
/*@ proof scene_joint_parts: scene_joint_origin, scene_model_origin, scene_model_count; */
/*@ proof scene_model_kept: scene_fk_model; */
/*@ proof scene_joint_ready: fk_joint_inputs; */
/*@ proof scene_joint_framed: fk_joints; */
/*@ proof scene_fk_record: fk_records, index_records; */
/*@ proof scene_fk_operand: scene_fk_shape; */
/*@ proof scene_fk_open: fk_layouts, fk_operands, scene_fk_layout, result_axes, index_layouts,
    index_operands, index_layout; */
/*@ proof scene_fk_outside: fk_outside, index_outside; */
/*@ proof scene_fk_chain: scene_fk_chain_ready, fk_links; */
/*@ strategy scene_index_quality:
      \tactic("Wp.unfold", \pattern(P_model_quality((..))), \children(scene_index_quality)),
      \tactic("Wp.split", \goal(g), \children(scene_index_quality)),
      scene_default;
*/
/*@ proof scene_index_quality: index_quality; */
