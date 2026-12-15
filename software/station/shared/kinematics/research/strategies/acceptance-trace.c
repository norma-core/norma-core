/* Caller proof automation uses SMT provers; scalar helper IEEE proofs retain their separately audited Gappa runs. */
/* Each split has a plain-prover child: no recursive case expansion. */
/*@ strategy acceptance_frame_provers:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_frame_filtered:
      \tactic("Wp.unfold", \ingoal(P_fk_pose_numeric_equal((..))), \children(acceptance_frame_filtered)),
      \tactic("Wp.split", \goal(g), \children(acceptance_frame_provers)),
      \prover("alt-ergo","z3","cvc5",15);
*/
/*@ strategy acceptance_frame_finish:
      \prover("alt-ergo","z3",2),
      \tactic("Wp.filter", \children(acceptance_frame_filtered)),
      \prover("alt-ergo","z3","cvc5",5);
*/

/*@ proof acceptance_frame_finish: position_current_input_frame,row_current_input_frame; */
/*@ strategy acceptance_plain_filtered:
      \tactic("Wp.split", \goal(g), \children(acceptance_frame_provers)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_caller:
      \prover("alt-ergo","z3","cvc5",15),
      \tactic("Wp.unfold", \ingoal(P_fk_pose_numeric_equal((..))), \children(acceptance_frame_finish)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_position_l1((..))), \children(acceptance_frame_provers)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_position_square((..))), \children(acceptance_frame_provers)),
      \tactic("Wp.filter", \children(acceptance_plain_filtered)),
      \prover("alt-ergo","z3","cvc5",10);
*/

/*@ strategy acceptance_status_finish:
      \tactic("Wp.unfold", \ingoal(P_acceptance_actual_domain((..))), \children(acceptance_status_finish)),
      \tactic("Wp.unfold", \incontext(P_acceptance_actual_domain((..))), \children(acceptance_status_finish)),
      \tactic("Wp.unfold", \ingoal(P_control_out_init((..))), \children(acceptance_status_finish)),
      \tactic("Wp.unfold", \incontext(P_control_out_init((..))), \children(acceptance_status_finish)),
      \tactic("Wp.split", \goal(g), \children(acceptance_frame_provers)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_status:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.filter", \children(acceptance_status_finish)),
      \prover("alt-ergo","z3","cvc5",10);
*/
/*@ proof acceptance_status: valid_actual_succeeds,valid_actual_position_component,valid_actual_rotation_component,result_initialization_preserved,result_initialization_before_publish,publication_result_initialization; */

/*@ strategy acceptance_init_leaf:
      \tactic("Wp.filter", \children(acceptance_frame_provers)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_init:
      \prover("alt-ergo","z3","cvc5",2),
      \tactic("Wp.unfold", \pattern(P_control_out_init((..))), \children(acceptance_init)),
      \tactic("Wp.split", \goal(g), \children(acceptance_frame_provers)),
      \tactic("Wp.range", \ingoal(init_mem[shift_float64(shiftfield_F5_q(init_result),init_idx)]),
        \select(init_idx), \param("inf",0), \param("sup",15), \children(acceptance_init_leaf)),
      \tactic("Wp.filter", \children(acceptance_frame_provers)),
      \prover("alt-ergo","z3","cvc5",5);
*/

/*@ proof acceptance_init: budget_control_result_frame,position_control_result_frame,rotation_control_result_frame,row_control_result_frame,budget_input_initialization,position_input_initialization,rotation_input_initialization,row_input_initialization; */

/*@ strategy acceptance_prefix_finish:
      \tactic("Wp.unfold", \pattern(P_acceptance_position_prefix((..))), \children(acceptance_prefix_finish)),
      \tactic("Wp.unfold", \pattern(P_acceptance_rotation_prefix((..))), \children(acceptance_prefix_finish)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(acceptance_prefix_finish)),
      \tactic("Wp.split", \goal(g), \children(acceptance_frame_provers)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_prefix:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.filter", \children(acceptance_prefix_finish)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof acceptance_prefix: position_checked_prefix,rotation_checked_prefix,row_checked_prefix,position_checked_before_store,position_checked_after_store,row_checked_after_store,position_operands_after_store; */
/*@ proof acceptance_frame_finish: position_store_pose_frame,row_store_pose_frame; */
/*@ proof acceptance_init: position_result_before_store,position_result_store_transport,position_result_after_store,row_result_before_store,row_result_store_transport,row_result_after_store; */

/*@ strategy acceptance_scalar:
      \tactic("Wp.filter", \children(acceptance_plain_filtered)),
      \prover("alt-ergo","z3","cvc5",15);
*/
/*@ proof acceptance_scalar: position_subtraction_bound,row_subtraction_bound,rotation_subtraction_bound; */

/*@ strategy acceptance_domain_leaf:
      \tactic("Wp.unfold", \pattern(P_acceptance_position_prefix((..))), \children(acceptance_domain_leaf)),
      \tactic("Wp.unfold", \pattern(P_acceptance_rotation_prefix((..))), \children(acceptance_domain_leaf)),
      \tactic("Wp.unfold", \pattern(P_acceptance_actual_domain((..))), \children(acceptance_domain_leaf)),
      \tactic("Wp.unfold", \pattern(P_acceptance_pose_domain((..))), \children(acceptance_domain_leaf)),
      \tactic("Wp.unfold", \pattern(L_acceptance_position_l1((..))), \children(acceptance_domain_leaf)),
      \tactic("Wp.split", \goal(g), \children(acceptance_frame_provers)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_domain:
      \prover("alt-ergo","z3","cvc5",2),
      \tactic("Wp.filter", \children(acceptance_domain_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof acceptance_domain: position_subtraction_expanded; */
/*@ proof acceptance_prefix: rotation_position_checked,row_position_checked; */

/*@ proof acceptance_scalar: initialization; */

/*@ proof acceptance_scalar: position_residual_initialized_for_join; */



/* Select only the domain relevant to the rotation-row goal. Unfolding every
 * position/domain history first exhausted the tactic-depth budget. */
/*@ strategy acceptance_row_target_leaf:
      \tactic("Wp.split", \goal(g), \children(acceptance_frame_provers)),
      \tactic("Wp.unfold", \incontext(P_acceptance_pose_domain((..))), \children(acceptance_row_target_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_row_target:
      \tactic("Wp.filter", \children(acceptance_row_target_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_row_prefix_leaf:
      \tactic("Wp.unfold", \ingoal(P_acceptance_rotation_prefix((..))), \children(acceptance_row_prefix_leaf)),
      \tactic("Wp.unfold", \incontext(P_acceptance_rotation_prefix((..))), \children(acceptance_row_prefix_leaf)),
      \tactic("Wp.split", \goal(g), \children(acceptance_frame_provers)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_row_prefix:
      \tactic("Wp.filter", \children(acceptance_row_prefix_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof acceptance_row_target: row_target_component; */
/*@ proof acceptance_row_prefix: row_checked_before_store; */
/*@ proof acceptance_scalar: row_operands_after_store,row_residual_complete; */

/* Avoid recursively splitting the nine conditional prefix terms. The
 * independently checked frame/successor lemmas keep that prefix abstract. */
/*@ strategy rotation_round_finish:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy rotation_no_split:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_row_square((..))), \children(rotation_round_finish)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_rounded((..))), \children(rotation_round_finish)),
      \prover("alt-ergo",15);
*/

/* Explicitly instantiate the already-proved prefix equation. Simplification
 * can rewrite its rounded-value trigger to the stored residual first. */
/*@ strategy rotation_successor_finish:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy rotation_successor_previous:
      \tactic("Wp.lemma", \ingoal(L_acceptance_rotation_l1(memory,a,t,n)),
        \param("lemma","acceptance_rotation_l1_successor"),
        \param("P1",memory), \param("P2",a), \param("P3",t), \param("P4",n-1),
        \children(rotation_successor_finish)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy rotation_successor:
      \tactic("Wp.lemma", \ingoal(L_acceptance_rotation_l1(memory,a,t,n)),
        \param("lemma","acceptance_rotation_l1_successor"),
        \param("P1",memory), \param("P2",a), \param("P3",t), \param("P4",n),
        \children(rotation_successor_previous)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof rotation_successor: row_subtraction_l1_successor_step; */

/*@ proof rotation_no_split: rotation_subtraction_l1,row_subtraction_l1,row_subtraction_represented,row_subtraction_l1_next,rotation_subtraction_complete,row_subtraction_l1_prefix_frame,row_subtraction_l1_before_step,rotation_rows_certificate,row_rounded_values,row_rounded_norm_inputs,row_norm_certificate,rotation_all_rows_certificate,row_previous_rows_certificate,row_subtraction_index_bound,row_rounded_prefix_frame,row_rounded_input_frame,row_rounded_values_step,rotation_row_store_pose_frame,rotation_prior_rows_frame,rotation_prior_rows_certificate,rotation_current_row_certificate,rotation_rows_certificate_step; */

/* Keep the nine component certificate factored; no recursive case splitting. */
/*@ strategy rotation_chord_finish:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy rotation_chord_unfold:
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_square((..))), \children(rotation_chord_unfold)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_row_square((..))), \children(rotation_chord_unfold)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_l1((..))), \children(rotation_chord_unfold)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_rounded((..))), \children(rotation_chord_unfold)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy rotation_chord:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_square((..))), \children(rotation_chord_unfold)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_row_square((..))), \children(rotation_chord_unfold)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_rounded((..))), \children(rotation_chord_unfold)),
      \prover("alt-ergo",15);
*/
/*@ proof rotation_chord: rotation_chord_lower,rotation_chord_ranges,rotation_representation_0,rotation_representation_1,rotation_representation_2,rotation_representation_3,rotation_representation_4,rotation_representation_5,rotation_representation_6,rotation_representation_7,rotation_representation_8,rotation_rows_combined,rotation_rounded_vector_rows,rotation_rounded_vector_norm,rotation_residual_joined,rotation_residual_budget_margin; */

/* Expand only the completed nine-component accumulator fact. */
/*@ strategy rotation_l1_expanded:
      \tactic("Wp.filter", \children(rotation_chord_finish)),
      \prover("alt-ergo","z3","cvc5",10);
*/
/*@ strategy rotation_l1_complete:
      \tactic("Wp.unfold", \incontext(L_acceptance_rotation_l1(memory,a,t,9)), \children(rotation_l1_expanded)),
      \prover("alt-ergo","z3","cvc5",10);
*/
/*@ proof rotation_l1_complete: rotation_subtraction_vector; */

/* Select completed prefixes rather than unfolding the entire loop history. */
/*@ strategy acceptance_complete_actual_leaf:
      \tactic("Wp.unfold", \ingoal(P_acceptance_actual_domain((..))), \children(acceptance_complete_actual_leaf)),
      \tactic("Wp.unfold", \incontext(P_acceptance_position_prefix(memory,p,3)), \children(acceptance_complete_actual_leaf)),
      \tactic("Wp.unfold", \incontext(P_acceptance_rotation_prefix(memory,p,9)), \children(acceptance_complete_actual_leaf)),
      \tactic("Wp.split", \goal(g), \children(acceptance_frame_provers)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_complete_actual:
      \tactic("Wp.filter", \children(acceptance_complete_actual_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_complete_target_leaf:
      \tactic("Wp.unfold", \incontext(P_acceptance_pose_domain((..))), \children(acceptance_complete_target_leaf)),
      \tactic("Wp.split", \goal(g), \children(acceptance_frame_provers)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_complete_target:
      \tactic("Wp.filter", \children(acceptance_complete_target_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof acceptance_complete_actual: actual_validation_complete; */
/*@ proof acceptance_complete_target: target_rotation_certificate_inputs; */

/* Split scalar range conjunctions before sound context filtering. */
/*@ strategy add_bound_provers:
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ strategy add_bound_filter:
      \tactic("Wp.filter", \children(add_bound_provers)),
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ strategy add_bounds:
      \tactic("Wp.split", \goal(g), \children(add_bound_filter)),
      \tactic("Wp.filter", \children(add_bound_provers)),
      \prover("alt-ergo","z3","cvc5",30);
*/

/*@ proof add_bounds: rotation_norm_add_range,rotation_allowance_add_range,rotation_padding_add_range; */

/* Split the two pose frames into their four member ranges before filtering.
 * This keeps each post-store frame proof independent of unrelated FP budgets. */
/*@ strategy publication_frame_provers:
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ strategy publication_frame_filter:
      \tactic("Wp.filter", \children(publication_frame_provers)),
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ strategy publication_frame:
      \tactic("Wp.unfold", \ingoal(P_fk_pose_numeric_equal((..))), \children(publication_frame)),
      \tactic("Wp.split", \goal(g), \children(publication_frame_filter)),
      \tactic("Wp.filter", \children(publication_frame_provers)),
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ proof publication_frame: publication_input_frame; */

/*@ strategy geometry_provers:
      \prover("alt-ergo","z3","cvc5",8);
*/
/*@ strategy geometry_domain_leaf:
      \tactic("Wp.unfold", \ingoal(P_acceptance_pose_domain((..))), \children(geometry_domain_leaf)),
      \tactic("Wp.unfold", \incontext(P_pose_quality((..))), \children(geometry_domain_leaf)),
      \tactic("Wp.unfold", \incontext(P_pose_bounded((..))), \children(geometry_domain_leaf)),
      \tactic("Wp.split", \goal(g), \children(geometry_provers)),
      \prover("alt-ergo","z3","cvc5",8);
*/
/* Unfold before context filtering, so the scalar row-equality cut remains
 * connected to the goal when the irrelevant FP budget context is removed. */
/*@ strategy geometry_domain:
      \tactic("Wp.unfold", \ingoal(P_acceptance_pose_domain((..))), \children(geometry_domain)),
      \tactic("Wp.unfold", \incontext(P_pose_quality((..))), \children(geometry_domain)),
      \tactic("Wp.unfold", \incontext(P_pose_bounded((..))), \children(geometry_domain)),
      \tactic("Wp.lemma", \ingoal(L_acceptance_row_inner(memory,p,i,j)),
        \param("lemma","geometry_row_inner_equivalence"),
        \param("P1",memory), \param("P2",p), \param("P3",i), \param("P4",j),
        \children(geometry_provers)),
      \tactic("Wp.split", \goal(g), \children(geometry_provers)),
      \prover("alt-ergo","z3","cvc5",8);
*/
/*@ proof geometry_domain: geometry_local_domain,geometry_domain_bridge; */
/*@ strategy geometry_caller:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \incontext(P_acceptance_pose_domain((..))), \children(geometry_caller)),
      \tactic("Wp.filter", \children(geometry_provers)),
      \prover("alt-ergo","z3","cvc5",8);
*/

/*@ strategy geometry_definitions:
      \tactic("Wp.unfold", \ingoal(L_acceptance_row_inner((..))), \children(geometry_definitions)),
      \tactic("Wp.unfold", \ingoal(L_pose_row_inner((..))), \children(geometry_definitions)),
      \prover("alt-ergo","z3","cvc5",8);
*/
/*@ proof geometry_definitions: geometry_row_definitions; */
/*@ strategy budget_trace_leaf:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy budget_trace_focus:
      \tactic("Wp.unfold", \ingoal(P_budget_trace_origin((..))), \children(budget_trace_focus)),
      \tactic("Wp.unfold", \ingoal(P_budget_trace_motion((..))), \children(budget_trace_focus)),
      \tactic("Wp.unfold", \ingoal(P_budget_trace_complete((..))), \children(budget_trace_focus)),
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(budget_trace_leaf));
*/

/* Select the actual two callee results as existential local allowances. */
/*@ strategy budget_origin_leaf:
      \tactic("Wp.clear", \incontext(P_budget_trace_chain((..))), \children(budget_origin_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy budget_origin_witness:
      \tactic("Wp.instance", \goal(g),
        \when(P_budget_trace_step(before,r,p,t,after)),
        \param("P1",r), \param("P2",t), \children(budget_origin_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy budget_origin:
      \tactic("Wp.unfold", \ingoal(P_budget_trace_origin((..))), \children(budget_origin_witness)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof budget_origin: geometry_origin_trace,geometry_local_trace; */

/* Trace properties retain their witnesses; numerical goals discard the
 * unrelated inductive relation before invoking arithmetic provers. */
/*@ proof budget_trace_focus: geometry_chain_trace,geometry_motion_trace,geometry_chain_extended,geometry_complete_trace,geometry_budget_trace; */
/*@ strategy budget_geometry_numeric:
      \tactic("Wp.clear", \incontext(P_budget_trace_step((..))), \children(budget_geometry_numeric)),
      \tactic("Wp.clear", \incontext(P_budget_trace_chain((..))), \children(budget_geometry_numeric)),
      \tactic("Wp.clear", \incontext(P_budget_trace_origin((..))), \children(budget_geometry_numeric)),
      \tactic("Wp.clear", \incontext(P_budget_trace_motion((..))), \children(budget_geometry_numeric)),
      \tactic("Wp.clear", \incontext(P_budget_trace_complete((..))), \children(budget_geometry_numeric)),
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \incontext(P_acceptance_pose_domain((..))), \children(budget_geometry_numeric)),
      \tactic("Wp.filter", \children(geometry_provers)),
      \prover("alt-ergo","z3","cvc5",8);
*/

/*@ proof budget_origin: acceptance_origin_trace,acceptance_tip_trace; */
/*@ proof budget_trace_focus: acceptance_chain_trace,acceptance_motion_trace,acceptance_chain_extended,acceptance_complete_trace,position_chain_trace,rotation_chain_trace,row_chain_trace; */
/*@ strategy acceptance_trace_final:
      \tactic("Wp.unfold", \ingoal(P_acceptance_result_trace((..))), \children(acceptance_trace_final)),
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.split", \goal(g), \children(acceptance_trace_final)),
      \tactic("Wp.filter", \children(budget_trace_leaf));
*/
/*@ proof acceptance_trace_final: acceptance_final_witness,acceptance_publication_witness,rotation_position_budget_margin,row_position_budget_margin; */
/*@ strategy acceptance_trace_output:
      \tactic("Wp.instance", \goal(g),
        \when(P_acceptance_result_trace(memory,m,q,t,a,cr,cp,tr,ch,pos,angle)),
        \param("P1",cr), \param("P2",cp), \param("P3",tr), \param("P4",ch),
        \children(budget_trace_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof acceptance_trace_output: acceptance_trace_certificate; */

/* State transport uses independently proved equalities, not a new numeric
 * approximation. Pin the goal's Pre memory and match its frame witness. */
/*@ strategy acceptance_position_pre:
      \tactic("Wp.lemma", \ingoal(L_acceptance_position_square(ma,a,t)),
        \when(P_fk_pose_numeric_equal(ma,mb,a)),
        \param("lemma","acceptance_position_square_frame"),
        \param("P1",ma), \param("P2",mb), \param("P3",a), \param("P4",t),
        \children(budget_trace_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_rotation_pre:
      \tactic("Wp.lemma", \ingoal(L_acceptance_rotation_square(ma,a,t)),
        \when(P_fk_pose_numeric_equal(ma,mb,a)),
        \param("lemma","acceptance_rotation_square_frame"),
        \param("P1",ma), \param("P2",mb), \param("P3",a), \param("P4",t),
        \children(budget_trace_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_target_pre:
      \tactic("Wp.lemma", \ingoal(L_acceptance_row_inner(ma,p,i,j)),
        \when(P_fk_pose_numeric_equal(ma,mb,p)),
        \param("lemma","acceptance_row_inner_frame"),
        \param("P1",ma), \param("P2",mb), \param("P3",p), \param("P4",i), \param("P5",j),
        \children(budget_trace_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof acceptance_position_pre: acceptance_position_margin_pre; */
/*@ proof acceptance_rotation_pre: acceptance_rotation_margin_pre; */




/*@ strategy target_leaf:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy target_frame:
      \tactic("Wp.lemma", \ingoal(P_acceptance_target_bound(pre,p,bound)),
        \when(P_fk_pose_numeric_equal(current:memcpy(memcpy((..)),(..)),old,tp)),
        \param("lemma","acceptance_target_bound_frame"),
        \param("P1",pre), \param("P2",current), \param("P3",p), \param("P4",bound),
        \children(target_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof target_frame: acceptance_target_rotation_trace; */
