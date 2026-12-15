#include "scene-check.c"
/*@ strategy clear_smt: \prover("alt-ergo","z3","cvc5",10); */
/* The whole context first, and for longer than scene_default: the clear goals
 * carry large contexts and fail at 5 seconds on a loaded machine. */
/*@ strategy clear_default:
      \prover("alt-ergo","z3","cvc5",15),
      \tactic("Wp.filter", \children(scene_smt)),
      scene_smt;
*/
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
/* The seed rows are cells outside the workspace like the poses above. */
/*@ strategy clear_kept_rows:
      \tactic("Wp.unfold", \goal(g:P_clear_seeds_ready((..))), \select(g), \children(clear_kept_rows)),
      \tactic("Wp.unfold", \incontext(h:P_clear_seeds_ready((..))), \select(h), \children(clear_kept_rows)),
      clear_kept_cells;
*/
/*@ proof clear_kept_rows: clear_frame_seeds; */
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
/* scene_pose_kept with a split of the bounds and longer prover calls: on a
 * loaded machine the provers time out on the two bounds taken together. */
/*@ strategy clear_pose_smt: \prover("alt-ergo","z3","cvc5",40); */
/*@ strategy clear_pose_kept:
      \tactic("Wp.unfold", \goal(g:P_pose_quality((..))), \select(g), \children(clear_pose_kept)),
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(clear_pose_kept)),
      \tactic("Wp.split", \goal(g), \children(clear_pose_part)),
      clear_pose_part;
*/
/*@ strategy clear_pose_part:
      \prover("alt-ergo","cvc5",10),
      \tactic("Wp.lemma", \ingoal(L_pose_row_inner(f,p,i,j)), \when(P_fk_pose_numeric_equal(f,g,p)),
        \param("lemma","scene_local_row"), \param("P1",f), \param("P2",g),
        \param("P3",p), \param("P4",i), \param("P5",j), \children(clear_pose_smt)),
      \tactic("Wp.lemma", \ingoal(L_pose_row_inner(f,p,i,j)), \when(P_fk_pose_numeric_equal(g,f,p)),
        \param("lemma","scene_local_row"), \param("P1",g), \param("P2",f),
        \param("P3",p), \param("P4",i), \param("P5",j), \children(clear_pose_smt)),
      \tactic("Wp.unfold", \pattern(P_pose_bounded((..))), \children(clear_pose_part)),
      \tactic("Wp.unfold", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(clear_pose_part)),
      \tactic("Wp.split", \goal(g), \children(clear_pose_part)),
      clear_pose_smt;
*/
/*@ strategy clear_kept_origin:
      \tactic("Wp.cut", \goal(P_pose_quality(g,p)), \incontext(P_clear_outside_kept(i,f,j,g,w)), \select(p),
        \param("clause",P_fk_pose_numeric_equal(f,g,p)), \child("Clause",clear_default),
        \child("Assume",clear_pose_kept)),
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
      \tactic("Wp.unfold", \incontext(h:P_clear_prefix_kept((..))), \select(h), \children(clear_kept_result)),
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
/*@ proof clear_kept_values: seeds_now_limits, seeds_now_options; */
/*@ proof clear_kept_solution: clear_frame_solution; */
/*@ proof clear_kept_model: clear_frame_inputs; */
/*@ proof clear_kept_origin: clear_frame_origin; */
/*@ proof clear_kept_seed: clear_frame_seed; */
/*@ proof clear_kept_results: clear_frame_results, clear_prefix_results; */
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
      \tactic("Wp.unfold", \goal(g:P_clear_prefix_kept((..))), \select(g), \children(clear_state)),
      \tactic("Wp.unfold", \goal(g:P_clear_doubles_kept((..))), \select(g), \children(clear_state)),
      \tactic("Wp.unfold", \goal(g:P_clear_model_layout((..))), \select(g), \children(clear_state)),
      \tactic("Wp.unfold", \goal(g:P_clear_scene_layout((..))), \select(g), \children(clear_state_scene)),
      \tactic("Wp.unfold", \goal(g:P_clear_shape_layout((..))), \select(g), \children(clear_state)),
      \tactic("Wp.unfold", \goal(g:P_clear_out_ready((..))), \select(g), \children(clear_state)),
      \tactic("Wp.unfold", \incontext(h:P_clear_out_ready((..))), \select(h), \children(clear_state)),
      \prover("alt-ergo","cvc5","z3",20),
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
/*@ proof clear_state: seeds_step_outside, seeds_step_prefix, seeds_step_layout, count_kept,
    count_prefix; */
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
/* A solve's own result: the callee's guarantees, restated at the new state,
 * need the whole context, so no filtering before the provers. */
/*@ strategy seeds_plain:
      \prover("alt-ergo","z3","cvc5",40),
      \tactic("Wp.unfold", \goal(g:P_clear_configuration((..))), \select(g), \children(seeds_plain)),
      \tactic("Wp.unfold", \goal(g:P_clear_solved((..))), \select(g), \children(seeds_plain)),
      \tactic("Wp.split", \goal(g), \children(seeds_plain)),
      clear_default;
*/
/*@ proof seeds_plain: seeds_now_current, seeds_now_results; */
/* The count over one more result is its definition, unfolded once. */
/*@ strategy clear_count_next:
      \prover("alt-ergo","z3","cvc5",10),
      \tactic("Wp.unfold", \pattern(L_clear_converged(m,r,1+n)), \children(clear_count_last));
*/
/*@ strategy clear_count_last:
      \prover("alt-ergo","z3","cvc5",10);
*/
/* The entry of nc_ik_solve_clear: the input facts restated past the stores to
 * the result, each over a context the provers can take whole. */
/*@ strategy clear_entry:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \pattern(IsInit_S2((..))), \children(clear_entry)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(clear_entry)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(clear_entry)),
      \tactic("Wp.unfold", \incontext(h:IsInitArray_float64((..))), \select(h), \children(clear_entry)),
      \tactic("Wp.unfold", \goal(g:P_control_model_init((..))), \select(g), \children(clear_entry)),
      \tactic("Wp.unfold", \incontext(h:P_control_model_init((..))), \select(h), \children(clear_entry)),
      \tactic("Wp.unfold", \goal(g:P_control_options_init((..))), \select(g), \children(clear_entry)),
      \tactic("Wp.unfold", \incontext(h:P_control_options_init((..))), \select(h), \children(clear_entry)),
      \tactic("Wp.unfold", \goal(g:P_clear_seeds_ready((..))), \select(g), \children(clear_entry)),
      \tactic("Wp.unfold", \incontext(h:P_clear_seeds_ready((..))), \select(h), \children(clear_entry)),
      \tactic("Wp.unfold", \goal(g:P_clear_scene((..))), \select(g), \children(clear_entry)),
      \tactic("Wp.unfold", \incontext(h:P_clear_scene((..))), \select(h), \children(clear_entry)),
      \tactic("Wp.split", \goal(g), \children(clear_entry)),
      clear_default;
*/
/*@ proof clear_entry: entry_count, entry_model_given, entry_scene_given, entry_scene_off, entry_options, entry_seeds, entry_first,
    clear_first_apart; */
/* The reset writes only the result; the scene's cells lie outside it. */
/*@ strategy clear_reset_state:
      \tactic("Wp.unfold", \goal(g:P_clear_result_kept((..))), \select(g), \children(clear_state)),
      clear_state;
*/
/*@ strategy clear_reset_operand:
      \tactic("Wp.unfold", \incontext(h:P_clear_result_kept((..))), \select(h), \children(clear_reset_operand)),
      \tactic("Wp.unfold", \incontext(h:P_clear_shape_off((..))), \select(h), \children(clear_reset_operand)),
      \tactic("Wp.unfold", \incontext(h:P_clear_shape_layout((..))), \select(h), \children(clear_reset_operand)),
      scene_untouched;
*/
/*@ strategy clear_reset_scene:
      \tactic("Wp.unfold", \goal(g:P_clear_scene((..))), \select(g), \children(clear_reset_scene)),
      \tactic("Wp.unfold", \incontext(h:P_clear_scene((..))), \select(h), \children(clear_reset_scene)),
      \tactic("Wp.unfold", \incontext(h:P_clear_scene_layout((..))), \select(h), \children(clear_reset_scene)),
      \tactic("Wp.unfold", \incontext(h:P_clear_scene_off((..))), \select(h), \children(clear_reset_scene)),
      \tactic("Wp.unfold", \pattern(P_scene_sizes((..))), \children(clear_reset_scene)),
      \tactic("Wp.unfold", \goal(g:P_scene_layout((..))), \select(g), \children(clear_reset_scene)),
      \tactic("Wp.unfold", \incontext(h:P_scene_layout((..))), \select(h), \children(clear_reset_scene)),
      \tactic("Wp.unfold", \goal(g:P_scene_apart((..))), \select(g), \children(clear_reset_scene)),
      \tactic("Wp.unfold", \incontext(h:P_scene_apart((..))), \select(h), \children(clear_reset_scene)),
      \tactic("Wp.split", \goal(g), \children(clear_reset_scene)),
      \prover("alt-ergo","cvc5","z3",4),
      \tactic("Wp.unfold", \incontext(h:P_clear_result_kept((..))), \select(h), \children(clear_reset_scene)),
      clear_default;
*/
/*@ proof clear_reset_state: entry_reset_kept; */
/*@ proof clear_state_scene: entry_scene_layout; */
/*@ proof clear_reset_operand: clear_reset_operand; */
/*@ proof clear_reset_scene: clear_reset_scene; */
/*@ strategy clear_reset_cells:
      \tactic("Wp.unfold", \incontext(h:P_clear_result_kept((..))), \select(h), \children(clear_reset_cells)),
      \tactic("Wp.unfold", \pattern(IsInit_S2((..))), \children(clear_reset_cells)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(clear_reset_cells)),
      \tactic("Wp.split", \goal(g), \children(clear_reset_cells)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(clear_reset_cells)),
      \tactic("Wp.unfold", \incontext(h:IsInitArray_float64((..))), \select(h), \children(clear_reset_cells)),
      clear_default;
*/
/*@ strategy clear_reset_ready:
      \tactic("Wp.unfold", \goal(g:P_control_model_init((..))), \select(g), \children(clear_reset_ready)),
      \tactic("Wp.unfold", \incontext(h:P_control_model_init((..))), \select(h), \children(clear_reset_ready)),
      \tactic("Wp.unfold", \incontext(h:P_clear_model_layout((..))), \select(h), \children(clear_reset_ready)),
      \tactic("Wp.split", \goal(g), \children(clear_reset_ready)),
      clear_default;
*/
/*@ proof clear_reset_cells: clear_reset_pose_ready, clear_reset_joint_ready; */
/*@ proof clear_reset_ready: clear_reset_inputs; */
/*@ strategy clear_state_long:
      \prover("alt-ergo","cvc5","z3",15),
      \tactic("Wp.unfold", \goal(g:P_clear_results_kept((..))), \select(g), \children(clear_state_long)),
      \tactic("Wp.unfold", \goal(g:P_clear_prefix_kept((..))), \select(g), \children(clear_state_long)),
      \tactic("Wp.unfold", \goal(g:P_clear_model_layout((..))), \select(g), \children(clear_state_long)),
      \tactic("Wp.split", \goal(g), \children(clear_state_long)),
      clear_default;
*/
/*@ strategy clear_reset_values:
      \tactic("Wp.unfold", \pattern(P_clear_result_kept((..))), \children(clear_reset_values)),
      clear_kept_values;
*/
/*@ proof clear_reset_values: entry_limits, entry_tolerances; */
/*@ proof clear_kept_values: solved_limits, solved_tolerances; */
/*@ strategy clear_chosen_prefix:
      \tactic("Wp.unfold", \incontext(h:P_clear_best((..))), \select(h), \children(clear_chosen_prefix)),
      \tactic("Wp.unfold", \incontext(h:P_clear_candidate((..))), \select(h), \children(clear_chosen_prefix)),
      \tactic("Wp.unfold", \incontext(h:P_clear_prefix_kept((..))), \select(h), \children(clear_chosen_prefix)),
      clear_default;
*/
/*@ proof clear_chosen_prefix: kept_best, chosen_solved; */
/*@ strategy clear_found:
      \prover("alt-ergo","z3","cvc5",20),
      \tactic("Wp.unfold", \incontext(h:P_clear_solved((..))), \select(h), \children(clear_found)),
      \tactic("Wp.unfold", \incontext(h:P_clear_prefix_kept((..))), \select(h), \children(clear_found)),
      \tactic("Wp.split", \goal(g), \children(clear_found)),
      clear_default;
*/
/*@ proof clear_found: goal_found_configuration, goal_found_errors; */
/*@ proof clear_found: kept_chosen; */
/*@ proof clear_count_next: seeds_step_count; */
/*@ proof clear_state_long: entry_model_layout, kept_prefix, rejected_layout; */
/* solved_scene_layout spans the solves, whose context the provers need longer for. */
/*@ strategy clear_slow:
      \tactic("Wp.unfold", \goal(g:P_clear_scene_layout((..))), \select(g), \children(clear_slow)),
      \tactic("Wp.unfold", \goal(g:P_clear_shape_layout((..))), \select(g), \children(clear_slow)),
      \tactic("Wp.unfold", \incontext(h:P_clear_scene((..))), \select(h), \children(clear_slow)),
      \tactic("Wp.unfold", \pattern(P_scene_sizes((..))), \children(clear_slow)),
      \prover("alt-ergo","cvc5","z3",15),
      \tactic("Wp.split", \goal(g), \children(clear_slow)),
      clear_default;
*/
/*@ proof clear_slow: seeds_step_scene_layout, count_scene_layout; */
/* Each cell of the result is kept on its own; as one conjunction behind the
 * solver's havoc the provers took 12 s. */
/*@ strategy clear_out_fields:
      \tactic("Wp.unfold", \goal(g:P_clear_out_ready((..))), \select(g), \children(clear_out_fields)),
      \tactic("Wp.unfold", \incontext(h:P_clear_out_ready((..))), \select(h), \children(clear_out_fields)),
      \tactic("Wp.split", \goal(g), \children(clear_out_fields)),
      \prover("alt-ergo","cvc5","z3",20);
*/
/*@ proof clear_out_fields: seeds_before_out, seeds_step_out; */
/*@ proof clear_state: count_layout, seeds_result, rejected_result, count_result; */
/*@ strategy clear_long:
      \prover("alt-ergo","z3","cvc5",30),
      clear_default;
*/
/*@ proof clear_long: seeds_call_options, seeds_call_seed, seeds_shapes_apart; */
/*@ proof clear_state: rejected_outside; */

/* nc_ik_solve's result moved to an earlier state: the solver's frame lemma,
 * with each of its premises from the memory kept outside the workspace. */
/*@ strategy clear_inputs_move:
      \tactic("Wp.unfold", \goal(g:P_clear_solve_inputs_kept((..))), \select(g),
        \children(clear_converged_premise)),
      clear_default;
*/
/*@ strategy clear_converged_premise:
      \tactic("Wp.split", \goal(g), \children(clear_converged_premise)),
      \prover("alt-ergo","z3","cvc5",10),
      \tactic("Wp.unfold", \goal(g:P_solve_model_frame((..))), \select(g),
        \children(clear_converged_premise)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g),
        \children(clear_converged_premise)),
      \tactic("Wp.unfold", \incontext(h:P_clear_outside_kept((..))), \select(h),
        \children(clear_converged_premise)),
      \tactic("Wp.unfold", \incontext(h:P_clear_model_layout((..))), \select(h),
        \children(clear_converged_premise)),
      clear_default;
*/
/*@ strategy clear_converged_move:
      \tactic("Wp.unfold", \incontext(h:P_clear_solve_inputs_kept((..))), \select(h),
        \children(clear_converged_move)),
      \tactic("Wp.lemma", \goal(P_solve_converged_result(fb,sb,ub,m,t,o,r)),
        \when(P_solve_converged_result(fa,sa,ua,m,t,o,r)),
        \param("lemma","solve_converged_result_framed"), \param("P1",fb), \param("P2",sb),
        \param("P3",ub), \param("P4",fa), \param("P5",sa), \param("P6",ua), \param("P7",m),
        \param("P8",t), \param("P9",o), \param("P10",r),
        \children(clear_default)),
      clear_default;
*/
/*@ strategy clear_found_move_back:
      \tactic("Wp.unfold", \goal(g:P_clear_found((..))), \select(g), \children(clear_found_move_back)),
      \tactic("Wp.unfold", \goal(g:P_clear_found_at((..))), \select(g),
        \children(clear_found_move_back)),
      \tactic("Wp.cut", \goal(P_solve_converged_result(fb,sb,ub,m,t,o,Load_S5(a,im,fm))),
        \when(P_clear_found(fm,im,fa,sa,ua,m,t,o,w,n)), \select(a),
        \param("clause",P_clear_found_at(fm,im,fa,sa,ua,m,t,o,a)),
        \child("Clause",clear_found_index), \child("Assume",clear_found_moved)),
      clear_default;
*/
/*@ strategy clear_found_moved:
      \tactic("Wp.unfold", \incontext(h:P_clear_found_at((..))), \select(h),
        \children(clear_default)),
      clear_default;
*/
/*@ proof clear_inputs_move: clear_inputs_back; */
/*@ proof clear_converged_move: clear_converged_back; */
/*@ proof clear_inputs_move: seeds_back_inputs; */
/*@ proof clear_found_move_back: clear_found_back; */
/* Results kept fieldwise keep the converged fact: for each index, the
 * fact at the earlier state, then the solver's lemma on the two values. */
/*@ strategy clear_found_keep:
      \tactic("Wp.unfold", \goal(g:P_clear_found((..))), \select(g), \children(clear_found_keep)),
      \tactic("Wp.unfold", \goal(g:P_clear_found_at((..))), \select(g), \children(clear_found_keep)),
      \tactic("Wp.cut", \goal(P_solve_converged_result(fl,sl,ul,m,t,o,Load_S5(a,ib,fb))),
        \when(P_clear_prefix_kept(x1,x2,fb,ib,x3,x4,fa,ia,w,n)), \select(a),
        \param("clause",P_clear_found_at(fa,ia,fl,sl,ul,m,t,o,a)),
        \child("Clause",clear_found_index), \child("Assume",clear_found_move)),
      clear_default;
*/
/* The fact of all seeds read in the same memory as the goal: earlier ones,
 * from before a call, do not give it. */
/*@ strategy clear_found_index:
      \tactic("Wp.unfold", \incontext(h:P_clear_found((..))), \select(h),
        \children(clear_found_index)),
      clear_default;
*/
/*@ strategy clear_found_move:
      \tactic("Wp.unfold", \incontext(h:P_clear_found_at((..))), \select(h),
        \children(clear_found_move)),
      \tactic("Wp.lemma", \goal(P_solve_converged_result(f,s,u,m,t,o,Load_S5(a,ib,fb))),
        \when(P_clear_prefix_kept(x1,x2,fb,ib,x3,x4,fa,ia,w,n)),
        \param("lemma","solve_converged_result_same"), \param("P1",f), \param("P2",s),
        \param("P3",u), \param("P4",m), \param("P5",t), \param("P6",o),
        \param("P7",Load_S5(a,ia,fa)), \param("P8",Load_S5(a,ib,fb)),
        \children(clear_found_premise)),
      clear_default;
*/
/*@ strategy clear_found_premise:
      \tactic("Wp.unfold", \incontext(h:P_clear_prefix_kept((..))), \select(h),
        \children(clear_default)),
      clear_default;
*/
/* The chosen seed's fact, from the facts of all seeds. */
/*@ strategy clear_found_pick:
      \tactic("Wp.cut", \goal(P_solve_converged_result(fl,sl,ul,m,t,o,Load_S5(a,im,fm))),
        \when(P_clear_found(fm,im,fl,sl,ul,m,t,o,w,n)), \select(a),
        \param("clause",P_clear_found_at(fm,im,fl,sl,ul,m,t,o,a)),
        \child("Clause",clear_found_index), \child("Assume",clear_found_moved)),
      clear_default;
*/
/*@ proof clear_found_keep: clear_found_kept; */
/*@ strategy clear_found_chosen:
      \tactic("Wp.unfold", \incontext(h:P_clear_found_at((..))), \select(h),
        \children(clear_default)),
      clear_default;
*/
/*@ proof clear_found_index: chosen_found_at; */
/*@ proof clear_found_chosen: chosen_found; */
