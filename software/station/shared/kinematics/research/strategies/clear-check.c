#include "scene-check.c"
/*@ strategy clear_smt: \prover("alt-ergo","z3","cvc5",10); */
/*@ strategy clear_default: scene_default; */
/* Unfold one step of a ranking value. */
/*@ strategy clear_step:
      \tactic("Wp.unfold", \ingoal(e:L_clear_margin((..))), \select(e), \children(clear_step_least)),
      \tactic("Wp.unfold", \ingoal(e:L_clear_distance((..))), \select(e), \children(clear_step_cases)),
      clear_default;
*/
/*@ strategy clear_step_least:
      \prover("alt-ergo","cvc5",2),
      \tactic("Wp.unfold", \ingoal(e:L_clear_least((..))), \select(e), \children(clear_step_least)),
      clear_smt;
*/
/*@ strategy clear_step_cases:
      \prover("alt-ergo","cvc5",3),
      \tactic("Wp.split", \goal(g), \children(clear_default)),
      clear_default;
*/
/*@ proof clear_step: margin_prefix, distance_prefix; */
/*@ strategy clear_bit_open:
      \tactic("Wp.unfold", \pattern(P_clear_bit((..))), \children(clear_bit_open)),
      \prover("alt-ergo","cvc5","z3",5),
      \tactic("Wp.split", \goal(g), \children(clear_bit_open)),
      clear_default;
*/
/*@ strategy clear_bit_values:
      \tactic("Wp.range", \goal(lsl(1,s) <= 4294967295), \select(s), \param("inf",0), \param("sup",31),
        \children(clear_smt)),
      \tactic("Wp.range", \goal(0 < lsl(1,s)), \select(s), \param("inf",0), \param("sup",31),
        \children(clear_smt)),
      clear_default;
*/
/*@ strategy clear_bit_sum:
      \tactic("Wp.lemma", \goal(a < lor(a,b)), \select(a), \param("lemma","clear_mask_sum"),
        \param("P1",a), \param("P2",b), \children(clear_bit_open)),
      clear_default;
*/
/*@ strategy clear_counting:
      \tactic("Wp.induction", \ingoal(L_clear_bits(mask,n)), \select(n), \param("base",0),
        \children(clear_count_step)),
      \tactic("Wp.induction", \ingoal(L_clear_converged(a,r,n)), \select(n), \param("base",0),
        \children(clear_count_step)),
      clear_default;
*/
/*@ strategy clear_count_step:
      \prover("alt-ergo","cvc5","z3",5),
      \tactic("Wp.unfold", \ingoal(e:L_clear_bits(mask,n)), \select(e), \children(clear_count_other)),
      \tactic("Wp.unfold", \ingoal(e:L_clear_converged(a,r,n)), \select(e), \children(clear_count_other)),
      clear_bit_open;
*/
/*@ strategy clear_count_other:
      \prover("alt-ergo","cvc5","z3",5),
      \tactic("Wp.unfold", \pattern(P_clear_bit((..))), \children(clear_count_other)),
      clear_bit_open;
*/
/*@ proof clear_bit_open: clear_bit_empty, clear_bit_added, clear_mask_sum; */
/*@ proof clear_bit_sum: clear_mask_grows; */
/*@ proof clear_bit_values: clear_mask_bit; */
/*@ proof clear_counting: clear_bits_empty, clear_bits_added, clear_bits_bounded,
    clear_bits_converged, clear_bits_below, clear_converged_bounded,
    clear_converged_kept, clear_converged_none; */
/*@ strategy clear_order:
      \prover("alt-ergo","cvc5","z3",4),
      \tactic("Wp.unfold", \goal(g:P_clear_best((..))), \select(g), \children(clear_order)),
      \tactic("Wp.unfold", \incontext(h:P_clear_best((..))), \select(h), \children(clear_order)),
      \tactic("Wp.unfold", \pattern(P_clear_preferred((..))), \children(clear_order)),
      \tactic("Wp.split", \goal(g), \children(clear_order)),
      clear_default;
*/
/*@ strategy clear_compare:
      \tactic("Wp.unfold", \pattern(P_clear_better((..))), \children(clear_compare)),
      clear_default;
*/
/*@ strategy clear_member:
      \tactic("Wp.unfold", \pattern(P_clear_candidate((..))), \children(clear_member)),
      \tactic("Wp.unfold", \pattern(P_clear_bit((..))), \children(clear_member)),
      clear_default;
*/
/*@ proof clear_compare: clear_better_order, clear_better_self, clear_better_equal; */
/*@ proof clear_member: clear_candidate_next, scan_skipped, scan_eligible; */
/*@ proof clear_order: clear_best_started, clear_best_kept, clear_best_replaced, scan_compared; */
/* Memory outside the workspaces and the result is unchanged. */
/*@ strategy clear_kept_values:
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(clear_kept_values)),
      \tactic("Wp.unfold", \pattern(P_clear_outside_kept((..))), \children(clear_kept_values)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_values)),
      clear_default;
*/
/*@ strategy clear_kept_joint:
      \tactic("Wp.unfold", \goal(g:P_joint_quality((..))), \select(g), \children(clear_kept_joint)),
      \tactic("Wp.unfold", \incontext(h:P_joint_quality((..))), \select(h), \children(clear_kept_joint)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_part)),
      clear_default;
*/
/*@ strategy clear_kept_part:
      \tactic("Wp.cut", \goal(P_pose_quality(g,p)), \when(P_clear_outside_kept(i,f,j,g,w)), \select(p),
        \param("clause",separated(p,12,w,1010)), \children(clear_default)),
      \prover("alt-ergo","cvc5","z3",4),
      \tactic("Wp.unfold", \incontext(h:P_clear_outside_kept((..))), \select(h), \children(clear_kept_part)),
      clear_default;
*/
/*@ strategy clear_kept_model:
      \tactic("Wp.unfold", \incontext(h:P_clear_model_layout((..))), \select(h), \children(clear_kept_model)),
      \tactic("Wp.unfold", \goal(g:P_clear_model((..))), \select(g), \children(clear_kept_model)),
      \tactic("Wp.unfold", \incontext(h:P_clear_model((..))), \select(h), \children(clear_kept_model)),
      \tactic("Wp.unfold", \goal(g:P_model_quality((..))), \select(g), \children(clear_kept_quality)),
      \tactic("Wp.unfold", \goal(g:P_control_model_init((..))), \select(g), \children(clear_kept_ready)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_model)),
      clear_kept_part;
*/
/*@ strategy clear_kept_quality:
      \tactic("Wp.unfold", \incontext(h:P_model_quality((..))), \select(h), \children(clear_kept_quality)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_member)),
      clear_kept_member;
*/
/*@ strategy clear_kept_member:
      \tactic("Wp.cut", \goal(P_joint_quality(h,g,p)), \when(P_clear_outside_kept(i,f,j,g,w)), \select(p),
        \param("clause",separated(p,18,w,1010)), \children(clear_default)),
      clear_kept_part;
*/
/*@ strategy clear_kept_ready:
      \tactic("Wp.unfold", \incontext(h:P_control_model_init((..))), \select(h), \children(clear_kept_ready)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_object)),
      clear_kept_object;
*/
/*@ strategy clear_kept_object:
      \tactic("Wp.split", \goal(g), \children(clear_kept_object)),
      \tactic("Wp.cut", \goal(IsInit_S2(p,u)), \when(P_clear_outside_kept(i,f,u,g,w)), \select(p),
        \param("clause",separated(p,18,w,1010)), \children(clear_default)),
      \tactic("Wp.cut", \goal(IsInit_S1(p,u)), \when(P_clear_outside_kept(i,f,u,g,w)), \select(p),
        \param("clause",separated(p,12,w,1010)), \children(clear_default)),
      \tactic("Wp.unfold", \incontext(h:P_clear_outside_kept((..))), \select(h), \children(clear_default)),
      clear_default;
*/
/*@ strategy clear_kept_cells:
      \tactic("Wp.unfold", \incontext(h:P_clear_outside_kept((..))), \select(h), \children(clear_kept_cells)),
      \tactic("Wp.unfold", \pattern(IsInit_S2((..))), \children(clear_kept_cells)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(clear_kept_cells)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_cells)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(clear_kept_cells)),
      \tactic("Wp.unfold", \incontext(h:IsInitArray_float64((..))), \select(h), \children(clear_kept_cells)),
      clear_default;
*/
/*@ proof clear_kept_cells: clear_frame_pose_ready, clear_frame_joint_ready; */
/*@ strategy clear_kept_operand:
      \tactic("Wp.unfold", \incontext(h:P_clear_outside_kept((..))), \select(h), \children(clear_kept_operand)),
      \tactic("Wp.unfold", \incontext(h:P_clear_shape_apart((..))), \select(h), \children(clear_kept_operand)),
      \tactic("Wp.unfold", \incontext(h:P_clear_shape_apart((..))), \select(h), \children(clear_kept_operand)),
      \tactic("Wp.unfold", \incontext(h:P_clear_shape_layout((..))), \select(h), \children(clear_kept_operand)),
      scene_untouched;
*/
/*@ strategy clear_kept_scene:
      \tactic("Wp.unfold", \goal(g:P_clear_scene((..))), \select(g), \children(clear_kept_scene)),
      \tactic("Wp.unfold", \incontext(h:P_clear_scene((..))), \select(h), \children(clear_kept_scene)),
      \tactic("Wp.unfold", \incontext(h:P_clear_scene_layout((..))), \select(h), \children(clear_kept_scene)),
      \tactic("Wp.unfold", \pattern(P_scene_sizes((..))), \children(clear_kept_scene)),
      \tactic("Wp.unfold", \goal(g:P_scene_layout((..))), \select(g), \children(clear_kept_scene)),
      \tactic("Wp.unfold", \incontext(h:P_scene_layout((..))), \select(h), \children(clear_kept_scene)),
      \tactic("Wp.unfold", \goal(g:P_scene_apart((..))), \select(g), \children(clear_kept_scene)),
      \tactic("Wp.unfold", \incontext(h:P_scene_apart((..))), \select(h), \children(clear_kept_scene)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_scene)),
      \prover("alt-ergo","cvc5","z3",4),
      \tactic("Wp.unfold", \incontext(h:P_clear_outside_kept((..))), \select(h), \children(clear_kept_scene)),
      clear_default;
*/
/*@ proof clear_kept_values: clear_frame_pose; */
/*@ strategy clear_kept_origin:
      \tactic("Wp.cut", \goal(P_pose_quality(g,p)), \incontext(P_clear_outside_kept(i,f,j,g,w)), \select(p),
        \param("clause",P_fk_pose_numeric_equal(f,g,p)), \child("Clause",clear_default),
        \child("Assume",scene_pose_kept)),
      clear_default;
*/
/*@ strategy clear_kept_seed:
      \tactic("Wp.unfold", \pattern(P_clear_seed((..))), \children(clear_kept_seed)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_seed)),
      clear_kept_part;
*/
/*@ strategy clear_kept_results:
      \tactic("Wp.unfold", \goal(g:P_clear_results((..))), \select(g), \children(clear_kept_results)),
      \tactic("Wp.unfold", \incontext(h:P_clear_results((..))), \select(h), \children(clear_kept_results)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_result)),
      clear_default;
*/
/*@ strategy clear_kept_result:
      \prover("alt-ergo","cvc5",4),
      \tactic("Wp.unfold", \incontext(h:P_clear_model((..))), \select(h), \children(clear_kept_result)),
      \tactic("Wp.unfold", \incontext(h:P_model_quality((..))), \select(h), \children(clear_kept_result)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_result)),
      \tactic("Wp.unfold", \goal(P_clear_configuration((..))), \incontext(h:P_clear_model_layout((..))),
        \select(h), \children(clear_default)),
      \tactic("Wp.unfold", \incontext(h:P_clear_results_kept((..))), \select(h), \children(clear_kept_result)),
      clear_default;
*/
/*@ strategy clear_kept_solution:
      \tactic("Wp.unfold", \goal(g:P_clear_configuration((..))), \select(g), \children(clear_kept_solution)),
      \tactic("Wp.unfold", \incontext(h:P_clear_configuration((..))), \select(h), \children(clear_kept_solution)),
      \tactic("Wp.unfold", \incontext(h:P_clear_results_kept((..))), \select(h), \children(clear_kept_solution)),
      \tactic("Wp.split", \goal(g), \children(clear_kept_solution)),
      clear_default;
*/
/*@ proof clear_kept_values: clear_frame_limits; */
/*@ proof clear_kept_solution: clear_frame_solution; */
/*@ proof clear_kept_model: clear_frame_inputs; */
/*@ proof clear_kept_origin: clear_frame_origin; */
/*@ proof clear_kept_seed: clear_frame_seed; */
/*@ proof clear_kept_results: clear_frame_results; */
/*@ proof clear_kept_joint: clear_frame_joint; */
/*@ proof clear_kept_model: clear_frame_quality, clear_frame_model; */
/*@ proof clear_kept_operand: clear_frame_operand; */
/*@ proof clear_kept_scene: clear_frame_scene; */
/* The certificate transfer reuses the lemmas of the scene proof. */
/*@ strategy clear_links:
      \tactic("Wp.cut", \goal(P_fk_trace_prefix(f,k,m,q,w,n)), \incontext(P_fk_trace_prefix(g,h,m,q,w,c)),
        \select(m), \param("clause",P_scene_chain_kept(f,k,g,h,m,q,w)), \child("Clause",clear_chain),
        \child("Assume",clear_links_axes)),
      clear_default;
*/
/*@ strategy clear_links_axes:
      \tactic("Wp.cut", \goal(P_fk_trace_prefix(f,k,m,q,w,n)), \incontext(P_fk_trace_prefix(g,h,m,q,w,c)),
        \select(m), \param("clause",P_scene_axes_kept(f,g,m)), \child("Clause",clear_chain),
        \child("Assume",clear_links_count)),
      clear_default;
*/
/*@ strategy clear_shapes:
      \tactic("Wp.cut", \goal(P_shapes_certified(p,f,i,k,m,q,w,a,b)),
        \incontext(P_shapes_certified(r,g,j,h,m,q,w,a,b)), \select(m),
        \param("clause",P_scene_chain_kept(f,k,g,h,m,q,w)), \child("Clause",clear_chain),
        \child("Assume",clear_shapes_first)),
      clear_default;
*/
/*@ strategy clear_shapes_first:
      \tactic("Wp.cut", \goal(P_shapes_certified(p,f,i,k,m,q,w,a,b)),
        \incontext(P_clear_shape_layout(c,p,i,k,d,r,j,h,s)), \incontext(P_clear_doubles_kept(u,f,v,g)), \select(a),
        \param("clause",P_scene_shape_kept(u,c,p,f,i,k,v,d,r,g,j,h,a)), \child("Clause",clear_chain),
        \child("Assume",clear_shapes_second)),
      clear_default;
*/
/*@ strategy clear_shapes_second:
      \tactic("Wp.cut", \goal(P_shapes_certified(p,f,i,k,m,q,w,a,b)),
        \incontext(P_clear_shape_layout(c,p,i,k,d,r,j,h,s)), \incontext(P_clear_doubles_kept(u,f,v,g)), \select(b),
        \param("clause",P_scene_shape_kept(u,c,p,f,i,k,v,d,r,g,j,h,b)), \child("Clause",clear_chain),
        \child("Assume",clear_default)),
      clear_default;
*/
/*@ strategy clear_pair:
      \tactic("Wp.unfold", \goal(g:P_scene_pair_certified((..))), \select(g), \children(clear_pair)),
      \tactic("Wp.unfold", \incontext(h:P_scene_pair_certified((..))), \select(h), \children(clear_pair)),
      \tactic("Wp.unfold", \incontext(h:P_clear_scene_layout((..))), \select(h), \children(clear_pair)),
      \tactic("Wp.split", \goal(g), \children(clear_default)),
      clear_default;
*/
/*@ strategy clear_evidence:
      \tactic("Wp.unfold", \pattern(P_clear_certified((..))), \children(clear_evidence)),
      \tactic("Wp.split", \goal(g), \children(clear_evidence)),
      \prover("alt-ergo","cvc5","z3",5),
      \tactic("Wp.unfold", \incontext(h:P_clear_scene_layout((..))), \select(h), \children(clear_default)),
      clear_default;
*/
/*@ strategy clear_links_count:
      \tactic("Wp.unfold", \incontext(h:P_clear_model_layout((..))), \select(h), \children(clear_default)),
      clear_default;
*/
/*@ strategy clear_chain:
      \tactic("Wp.unfold", \incontext(h:P_clear_doubles_kept((..))), \select(h), \children(clear_chain)),
      \tactic("Wp.unfold", \incontext(h:P_clear_model_layout((..))), \select(h), \children(clear_chain)),
      \tactic("Wp.unfold", \incontext(h:P_clear_shape_layout((..))), \select(h), \children(clear_chain)),
      \tactic("Wp.unfold", \goal(g:P_scene_chain_kept((..))), \select(g), \children(clear_chain)),
      \tactic("Wp.unfold", \goal(g:P_scene_axes_kept((..))), \select(g), \children(clear_chain)),
      \tactic("Wp.unfold", \goal(g:P_scene_shape_kept((..))), \select(g), \children(clear_chain)),
      \tactic("Wp.unfold", \goal(g:P_search_shape_cells((..))), \select(g), \children(clear_chain)),
      \tactic("Wp.unfold", \goal(g:P_search_layout((..))), \select(g), \children(clear_chain)),
      \tactic("Wp.unfold", \goal(g:P_search_cell_kept((..))), \select(g), \children(clear_chain)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(clear_chain)),
      \tactic("Wp.unfold", \goal(g:P_fk_trace_equal((..))), \select(g), \children(clear_chain)),
      \tactic("Wp.split", \goal(g), \children(clear_chain)),
      clear_default;
*/
/*@ proof clear_links: clear_links_kept; */
/*@ proof clear_shapes: clear_shapes_kept; */
/*@ proof clear_pair: clear_pair_kept; */
/*@ proof clear_evidence: clear_certified_kept; */
/* The loop states differ only in the cells that a check may write. */
/*@ strategy clear_state:
      \tactic("Wp.unfold", \goal(g:P_clear_outside_kept((..))), \select(g), \children(clear_state)),
      \tactic("Wp.unfold", \goal(g:P_clear_results_kept((..))), \select(g), \children(clear_state)),
      \tactic("Wp.unfold", \goal(g:P_clear_doubles_kept((..))), \select(g), \children(clear_state)),
      \tactic("Wp.unfold", \goal(g:P_clear_model_layout((..))), \select(g), \children(clear_state)),
      \tactic("Wp.unfold", \goal(g:P_clear_scene_layout((..))), \select(g), \children(clear_state_scene)),
      \tactic("Wp.unfold", \goal(g:P_clear_shape_layout((..))), \select(g), \children(clear_state)),
      \prover("alt-ergo","cvc5","z3",3),
      \tactic("Wp.split", \goal(g), \children(clear_state)),
      clear_default;
*/
/*@ strategy clear_state_scene:
      \tactic("Wp.unfold", \incontext(h:P_clear_scene((..))), \select(h), \children(clear_state_scene)),
      \tactic("Wp.unfold", \pattern(P_scene_sizes((..))), \children(clear_state_scene)),
      clear_state;
*/
/*@ strategy clear_state_apart:
      \tactic("Wp.unfold", \incontext(h:P_clear_scene((..))), \select(h), \children(clear_state_apart)),
      \tactic("Wp.unfold", \goal(g:P_scene_apart((..))), \select(g), \children(clear_state_apart)),
      \prover("alt-ergo","cvc5","z3",3),
      \tactic("Wp.split", \goal(g), \children(clear_state_apart)),
      clear_default;
*/
/*@ strategy clear_state_inputs:
      \tactic("Wp.unfold", \incontext(h:P_clear_model((..))), \select(h), \children(clear_state_inputs)),
      \tactic("Wp.unfold", \incontext(h:P_model_quality((..))), \select(h), \children(clear_state_inputs)),
      clear_default;
*/
/*@ strategy clear_state_candidate:
      \tactic("Wp.unfold", \pattern(P_clear_candidate((..))), \children(clear_state_candidate)),
      clear_state;
*/
/*@ strategy clear_state_kept:
      \tactic("Wp.unfold", \incontext(h:P_clear_results_kept((..))), \select(h), \children(clear_state_kept)),
      clear_state;
*/
/*@ proof clear_state: record_doubles, record_model, step_outside_kept, step_results_kept, step_model_kept,
    goal_total_kept, goal_more, goal_more_counted, goal_room, all_counted, all_none, next_results; */
/*@ proof clear_state_kept: goal_kept; */
/*@ proof clear_state: start_outside; */
/*@ proof clear_state_scene: start_scene_kept, record_scene, step_scene_kept; */
/*@ proof clear_state_apart: goal_layout, goal_apart; */
/*@ proof clear_state_inputs: goal_inputs; */
/*@ proof clear_state_candidate: goal_index; */
/*@ strategy clear_state_part:
      \tactic("Wp.unfold", \pattern(P_clear_shape_apart((..))), \children(clear_state_part)),
      \tactic("Wp.unfold", \pattern(P_scene_shape_apart((..))), \children(clear_state_part)),
      \tactic("Wp.split", \goal(g), \children(clear_state_part)),
      clear_default;
*/
/*@ proof clear_bit_values: goal_bit; */
/*@ proof clear_state_part: clear_shape_part; */
/*@ strategy clear_state_exhausted:
      \tactic("Wp.unfold", \pattern(P_clear_exhausted((..))), \children(clear_state_exhausted)),
      \prover("alt-ergo","cvc5","z3",4),
      \tactic("Wp.split", \goal(g), \children(clear_state_exhausted)),
      \tactic("Wp.unfold", \pattern(P_clear_candidate((..))), \children(clear_state_exhausted)),
      clear_default;
*/
/*@ proof clear_state_exhausted: clear_exhausted_left, clear_exhausted_count; */
/*@ proof clear_state_kept: clear_frame_total; */
