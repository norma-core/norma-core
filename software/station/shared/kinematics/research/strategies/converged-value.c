/* The converged trace of a result held by value: its bridge from the pointer
 * form and its transport across labels. The two chain lemmas go by induction
 * on the chain length, as budget-trace-transport.c does for the pointer form. */
/*@ strategy value_leaf:
      \prover("alt-ergo","cvc5","z3",10);
*/
/*@ strategy value_chain_unfold:
      \tactic("Wp.unfold", \ingoal(P_budget_result_bridged((..))),
        \children(value_chain_unfold)),
      \tactic("Wp.unfold", \ingoal(P_budget_result_kept((..))),
        \children(value_chain_unfold)),
      \tactic("Wp.unfold", \incontext(P_budget_model_match((..))),
        \children(value_chain_unfold)),
      \tactic("Wp.unfold", \pattern(P_budget_result_bridged((..))),
        \children(value_chain_unfold)),
      \tactic("Wp.unfold", \pattern(P_budget_result_kept((..))),
        \children(value_chain_unfold)),
      \tactic("Wp.unfold", \ingoal(P_budget_result_moved((..))),
        \children(value_chain_unfold)),
      \tactic("Wp.unfold", \pattern(P_budget_result_moved((..))),
        \children(value_chain_unfold)),
      \tactic("Wp.filter", \children(value_leaf)),
      value_leaf;
*/
/*@ strategy value_bridge_predecessor:
      \tactic("Wp.cut", \goal(P_budget_result_bridged(f,i,model,q,r,n)),
        \select(n), \param("clause",P_budget_result_bridged(f,i,model,q,r,n-1)),
        \child("Clause",value_leaf),
        \child("Assume",value_chain_unfold)),
      value_chain_unfold;
*/
/*@ strategy value_bridge:
      \tactic("Wp.induction", \goal(P_budget_result_bridged(f,i,model,q,r,n)),
        \select(n), \param("base",0), \child("Induction (sup)",value_bridge_predecessor),
        \children(value_chain_unfold)),
      value_leaf;
*/
/*@ strategy value_kept_predecessor:
      \tactic("Wp.cut", \goal(P_budget_result_kept(fb,ib,fa,ia,model,r,n)),
        \select(n), \param("clause",P_budget_result_kept(fb,ib,fa,ia,model,r,n-1)),
        \child("Clause",value_leaf),
        \child("Assume",value_chain_unfold)),
      value_chain_unfold;
*/
/*@ strategy value_kept:
      \tactic("Wp.induction", \goal(P_budget_result_kept(fb,ib,fa,ia,model,r,n)),
        \select(n), \param("base",0), \child("Induction (sup)",value_kept_predecessor),
        \children(value_chain_unfold)),
      value_leaf;
*/

/* The completed budget: the chain transport as a cut, then the witnesses. */
/*@ strategy value_complete_witness:
      \tactic("Wp.unfold", \ingoal(P_budget_result_complete((..))),
        \children(value_complete_witness)),
      \tactic("Wp.unfold", \pattern(P_budget_result_complete((..))),
        \children(value_complete_witness)),
      \tactic("Wp.unfold", \pattern(P_budget_trace_complete((..))),
        \children(value_complete_witness)),
      \tactic("Wp.instance", \goal(g),
        \when(P_budget_trace_origin(f,local,prefix,finished)),
        \select(g), \param("P1",prefix), \param("P2",finished),
        \children(value_complete_finish)),
      value_leaf;
*/
/*@ strategy value_complete_finish:
      \tactic("Wp.split", \goal(g), \children(value_complete_finish)),
      \tactic("Wp.unfold", \pattern(P_budget_result_kept((..))),
        \children(value_complete_finish)),
      \tactic("Wp.unfold", \pattern(P_budget_result_bridged((..))),
        \children(value_complete_finish)),
      \tactic("Wp.unfold", \pattern(P_budget_result_moved((..))),
        \children(value_complete_finish)),
      \tactic("Wp.filter", \children(value_leaf)),
      value_leaf;
*/
/*@ strategy value_complete:
      \tactic("Wp.cut", \goal(P_budget_result_complete(fb,ib,m,r,n,local,ro,po)),
        \when(P_budget_model_match(x1,x2,x3,x4,m)),
        \select(n),
        \param("clause",P_budget_result_kept(x1,x2,x3,x4,m,r,n)),
        \child("Clause",value_leaf), \child("Assume",value_complete_witness)),
      value_complete_witness;
*/
/*@ strategy value_complete_bridge:
      \tactic("Wp.cut", \goal(P_budget_result_complete(f,i,m,r,n,local,ro,po)),
        \when(P_budget_trace_complete(f,i,m,q,n,local,ro,po)),
        \select(n),
        \param("clause",P_budget_result_bridged(f,i,m,q,r,n)),
        \child("Clause",value_leaf), \child("Assume",value_complete_witness)),
      value_complete_witness;
*/

/* The FK links of a held result, transported or bridged pointwise. */
/*@ strategy value_links:
      \tactic("Wp.unfold", \goal(g:P_fk_links_result((..))), \select(g),
        \children(value_links)),
      \tactic("Wp.unfold", \incontext(h:P_fk_links_result((..))), \select(h),
        \children(value_links)),
      \tactic("Wp.unfold", \incontext(h:P_fk_links_prefix((..))), \select(h),
        \children(value_links)),
      \tactic("Wp.unfold", \incontext(h:P_fk_model_match((..))), \select(h),
        \children(value_links)),
      \tactic("Wp.split", \goal(g), \children(value_links)),
      value_leaf;
*/

/* The held trace across labels: the context's witnesses serve the goal; the
 * links and the composition have their lemmas, the acceptance part its frames. */
/*@ strategy held_retarget:
      \tactic("Wp.unfold", \goal(g:P_solve_converged_held((..))), \select(g),
        \children(held_retarget)),
      \tactic("Wp.unfold", \incontext(h:P_solve_converged_held((..))), \select(h),
        \children(held_retarget)),
      \tactic("Wp.unfold", \incontext(h:P_solve_model_inputs((..))), \select(h),
        \children(held_retarget)),
      \tactic("Wp.instance", \goal(g),
        \when(P_fk_links_result(f,i,m,r,l,n)),
        \when(P_acceptance_result_held(f2,i2,mo,r2,t,a,cr,cp,tr,ch,pos,ang)),
        \param("P1",l), \param("P2",a), \param("P3",cr), \param("P4",cp), \param("P5",tr),
        \param("P6",ch), \children(held_parts)),
      value_leaf;
*/
/*@ strategy held_parts:
      \tactic("Wp.split", \goal(a && b), \children(held_parts)),
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(a,y,z)),
        \incontext(P_fk_trace_compose(x,b,c)),
        \param("lemma","trace_compose_right_equal"), \param("P1",a), \param("P2",b),
        \param("P3",c), \param("P4",y), \param("P5",z), \children(value_leaf)),
      \tactic("Wp.lemma", \goal(P_fk_links_result(f,i,mm,r,l,n)),
        \when(P_fk_model_match(a1,a2,a3,a4,m)),
        \param("lemma","fk_links_result_retarget"), \param("P1",a1), \param("P2",a2),
        \param("P3",a3), \param("P4",a4), \param("P5",m), \param("P6",r),
        \param("P7",l), \children(value_leaf)),
      \tactic("Wp.unfold", \ingoal(P_acceptance_result_held((..))),
        \children(held_value)),
      value_leaf;
*/
/*@ strategy held_value:
      \tactic("Wp.clear", \incontext(h:P_fk_links_result((..))), \select(h),
        \children(held_value)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h),
        \children(held_value)),
      \tactic("Wp.clear", \incontext(h:P_fk_model_match((..))), \select(h),
        \children(held_value)),
      \tactic("Wp.unfold", \incontext(h:P_acceptance_result_held((..))), \select(h),
        \children(held_value)),
      \tactic("Wp.split", \goal(g), \children(held_value)),
      \prover("alt-ergo","cvc5","z3",10),
      \tactic("Wp.filter", \children(value_leaf)),
      value_leaf;
*/

/* The pointer form of a stored result, read as its value. */
/*@ strategy held_bridge:
      \tactic("Wp.unfold", \goal(g:P_solve_converged_held((..))), \select(g),
        \children(held_bridge)),
      \tactic("Wp.unfold", \incontext(h:P_solve_converged_trace((..))), \select(h),
        \children(held_bridge)),
      \tactic("Wp.instance", \goal(g),
        \when(P_fk_links_prefix(f,i,m,q,l,n)),
        \when(P_acceptance_result_value(f2,i2,mo,q2,t,a,cr,cp,tr,ch,pos,ang)),
        \param("P1",l), \param("P2",a), \param("P3",cr), \param("P4",cp), \param("P5",tr),
        \param("P6",ch), \children(held_bridge_parts)),
      value_leaf;
*/
/*@ strategy held_bridge_parts:
      \tactic("Wp.split", \goal(a && b), \children(held_bridge_parts)),
      \tactic("Wp.unfold", \goal(g:P_fk_links_result((..))), \select(g),
        \children(value_links)),
      \tactic("Wp.unfold", \ingoal(P_acceptance_result_held((..))),
        \children(held_bridge_value)),
      value_leaf;
*/
/*@ strategy held_bridge_value:
      \tactic("Wp.clear", \incontext(h:P_fk_links_prefix((..))), \select(h),
        \children(held_bridge_value)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h),
        \children(held_bridge_value)),
      \tactic("Wp.unfold", \incontext(h:P_acceptance_result_value((..))), \select(h),
        \children(held_bridge_value)),
      \tactic("Wp.split", \goal(g), \children(held_bridge_value)),
      \prover("alt-ergo","cvc5","z3",10),
      \tactic("Wp.filter", \children(value_leaf)),
      value_leaf;
*/

/* A converged result across a solver frame. */
/*@ strategy result_retarget:
      \tactic("Wp.unfold", \goal(g:P_solve_converged_result((..))), \select(g),
        \children(result_retarget)),
      \tactic("Wp.unfold", \incontext(h:P_solve_converged_result((..))), \select(h),
        \children(result_retarget)),
      \tactic("Wp.split", \goal(g), \children(result_retarget)),
      \prover("alt-ergo","cvc5","z3",10),
      \tactic("Wp.unfold", \incontext(h:P_solve_kept((..))), \select(h),
        \children(result_leaf)),
      value_leaf;
*/
/*@ strategy result_leaf:
      \tactic("Wp.unfold", \incontext(h:P_solve_int_frame((..))), \select(h),
        \children(result_leaf)),
      \prover("alt-ergo","cvc5","z3",20),
      \tactic("Wp.filter", \children(value_leaf)),
      value_leaf;
*/

/* The model inputs from the solver's model frame: each part has its frame
 * lemma. */
/*@ strategy model_inputs_direct:
      \tactic("Wp.unfold", \ingoal(P_solve_model_inputs((..))), \children(model_inputs_direct)),
      \tactic("Wp.unfold", \ingoal(P_fk_model_match((..))), \children(model_inputs_direct)),
      \tactic("Wp.unfold", \ingoal(P_budget_model_match((..))), \children(model_inputs_direct)),
      \tactic("Wp.split", \goal(g), \children(model_inputs_direct)),
      \prover("alt-ergo","cvc5","z3",15),
      \tactic("Wp.filter", \children(value_leaf)),
      value_leaf;
*/

/* The same fact for a result with the same fields: by induction on the
 * chain, as for the bridge. */
/*@ strategy value_move_predecessor:
      \tactic("Wp.cut", \goal(P_budget_result_moved(f,i,model,a,b,n)),
        \select(n), \param("clause",P_budget_result_moved(f,i,model,a,b,n-1)),
        \child("Clause",value_leaf),
        \child("Assume",value_chain_unfold)),
      value_chain_unfold;
*/
/*@ strategy value_move:
      \tactic("Wp.induction", \goal(P_budget_result_moved(f,i,model,a,b,n)),
        \select(n), \param("base",0), \child("Induction (sup)",value_move_predecessor),
        \children(value_chain_unfold)),
      value_leaf;
*/
/*@ strategy value_complete_same:
      \tactic("Wp.cut", \goal(P_budget_result_complete(f,i,m,b,n,local,ro,po)),
        \when(P_budget_result_complete(f,i,m,a,n,local,ro,po)),
        \select(n),
        \param("clause",P_budget_result_moved(f,i,m,a,b,n)),
        \child("Clause",value_leaf), \child("Assume",value_complete_witness)),
      value_complete_witness;
*/
/*@ strategy held_same:
      \tactic("Wp.unfold", \goal(g:P_solve_converged_held((..))), \select(g),
        \children(held_same)),
      \tactic("Wp.unfold", \incontext(h:P_solve_converged_held((..))), \select(h),
        \children(held_same)),
      \tactic("Wp.instance", \goal(g),
        \when(P_fk_links_result(f,i,m,r,l,n)),
        \when(P_acceptance_result_held(f2,i2,mo,r2,t,a,cr,cp,tr,ch,pos,ang)),
        \param("P1",l), \param("P2",a), \param("P3",cr), \param("P4",cp), \param("P5",tr),
        \param("P6",ch), \children(held_same_parts)),
      value_leaf;
*/
/*@ strategy held_same_parts:
      \tactic("Wp.split", \goal(a && b), \children(held_same_parts)),
      \tactic("Wp.lemma", \goal(P_fk_links_result(f,i,m,b,l,n)),
        \when(P_fk_links_result(f,i,m,a,l,n)),
        \param("lemma","fk_links_result_same"), \param("P1",f), \param("P2",i),
        \param("P3",m), \param("P4",a), \param("P5",b), \param("P6",l), \param("P7",n),
        \children(value_leaf)),
      \prover("alt-ergo","cvc5","z3",10),
      \tactic("Wp.unfold", \ingoal(P_acceptance_result_held((..))),
        \children(held_same_value)),
      value_leaf;
*/
/*@ strategy held_same_value:
      \tactic("Wp.clear", \incontext(h:P_fk_links_result((..))), \select(h),
        \children(held_same_value)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h),
        \children(held_same_value)),
      \tactic("Wp.unfold", \incontext(h:P_acceptance_result_held((..))), \select(h),
        \children(held_same_value)),
      \tactic("Wp.split", \goal(g), \children(held_same_value)),
      \prover("alt-ergo","cvc5","z3",10),
      \tactic("Wp.filter", \children(value_leaf)),
      value_leaf;
*/
/*@ strategy result_same:
      \tactic("Wp.unfold", \goal(g:P_solve_converged_result((..))), \select(g),
        \children(result_same)),
      \tactic("Wp.unfold", \incontext(h:P_solve_converged_result((..))), \select(h),
        \children(result_same)),
      \tactic("Wp.split", \goal(g), \children(result_same)),
      \tactic("Wp.lemma", \goal(P_solve_converged_held(f,u,m,b,t)),
        \when(P_solve_converged_held(f,u,m,a,t)),
        \param("lemma","solve_converged_held_same"), \param("P1",f), \param("P2",u),
        \param("P3",m), \param("P4",a), \param("P5",b), \param("P6",t),
        \children(value_leaf)),
      \prover("alt-ergo","cvc5","z3",10),
      \tactic("Wp.filter", \children(value_leaf)),
      value_leaf;
*/

/* A converged result across states: the limits and tolerances by their
 * frames, the held fact by its retarget lemma. */
/*@ strategy result_moved:
      \tactic("Wp.unfold", \goal(g:P_solve_converged_result((..))), \select(g),
        \children(result_moved)),
      \tactic("Wp.unfold", \incontext(h:P_solve_converged_result((..))), \select(h),
        \children(result_moved)),
      \tactic("Wp.split", \goal(g), \children(result_moved)),
      \prover("alt-ergo","cvc5","z3",15),
      \tactic("Wp.filter", \children(value_leaf)),
      value_leaf;
*/

/* The model inputs from the frame, then the move over them. */
/*@ strategy result_framed:
      \tactic("Wp.cut", \goal(P_solve_converged_result(fb,sb,ub,m,t,o,r)),
        \when(P_solve_converged_result(fa,sa,ua,m,t,o,r)), \select(m),
        \param("clause",P_solve_model_inputs(fb,ub,fa,ua,m)),
        \child("Clause",value_leaf), \child("Assume",value_leaf)),
      value_leaf;
*/

/* A result back at an earlier state of the solver's frame: the frame lemma,
 * each of its premises from the kept state. */
/*@ strategy kept_back:
      \tactic("Wp.lemma", \goal(P_solve_converged_result(fb,sb,ub,m,t,o,r)),
        \when(P_solve_converged_result(fa,sa,ua,m,t,o,r)),
        \param("lemma","solve_converged_result_framed"), \param("P1",fb), \param("P2",sb),
        \param("P3",ub), \param("P4",fa), \param("P5",sa), \param("P6",ua), \param("P7",m),
        \param("P8",t), \param("P9",o), \param("P10",r),
        \children(kept_back_premise)),
      value_leaf;
*/
/*@ strategy kept_back_premise:
      \tactic("Wp.split", \goal(g), \children(kept_back_premise)),
      \prover("alt-ergo","cvc5","z3",10),
      \tactic("Wp.unfold", \incontext(h:P_solve_kept((..))), \select(h),
        \children(kept_back_premise)),
      \tactic("Wp.unfold", \incontext(h:P_solve_int_frame((..))), \select(h),
        \children(kept_back_premise)),
      \tactic("Wp.unfold", \goal(g:P_solve_model_frame((..))), \select(g),
        \children(kept_back_premise)),
      \tactic("Wp.unfold", \incontext(h:P_solve_model_frame((..))), \select(h),
        \children(kept_back_premise)),
      \tactic("Wp.unfold", \incontext(h:P_solve_options_frame((..))), \select(h),
        \children(value_leaf)),
      value_leaf;
*/
