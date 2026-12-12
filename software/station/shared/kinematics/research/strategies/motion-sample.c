/*@ strategy sample_ctx: \prover("alt-ergo","z3","cvc5",30); */
/*@ strategy sample_long: \prover("alt-ergo","z3","cvc5",120); */
/*@ strategy sample_smt: \prover("alt-ergo","z3","cvc5",15); */
/*@ strategy sample_default:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(sample_smt)),
      sample_smt;
*/
/*@ strategy sample_outside:
      \tactic("Wp.unfold", \goal(g:P_motion_fk_kept((..))), \select(g), \children(sample_outside)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(sample_outside)),
      sample_default;
*/
/*@ strategy sample_copy:
      \tactic("Wp.range", \goal(EqS1(a[j<-l][i],b)), \select(i), \param("inf",0), \param("sup",15),
        \children(sample_copy_j)),
      sample_default;
*/
/*@ strategy sample_copy_j:
      \tactic("Wp.range", \goal(EqS1(a[j<-l][i],b)), \select(j), \param("inf",0), \param("sup",15),
        \children(sample_copy_leaf)),
      sample_copy_leaf;
*/
/*@ strategy sample_copy_leaf:
      \tactic("Wp.unfold", \goal(g:EqS1((..))), \select(g), \children(sample_copy_leaf)),
      \tactic("Wp.split", \goal(g), \children(sample_copy_leaf)),
      \tactic("Wp.unfold", \goal(g:EqArray_float64((..))), \select(g), \children(sample_copy_leaf)),
      sample_default;
*/
/*@ strategy sample_ready:
      \tactic("Wp.split", \goal(g), \children(sample_ready)),
      \tactic("Wp.unfold", \goal(g:IsInit_S2((..))), \select(g), \children(sample_ready)),
      \tactic("Wp.unfold", \goal(g:IsInit_S1((..))), \select(g), \children(sample_ready)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(sample_ready)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(sample_ready)),
      sample_default;
*/
/*@ strategy sample_joint_member:
      \tactic("Wp.unfold", \pattern(P_scene_prefix_at((..))), \children(sample_default)),
      sample_default;
*/
/*@ strategy sample_model:
      \tactic("Wp.unfold", \goal(g:P_sample_model((..))), \select(g), \children(sample_model)),
      \tactic("Wp.split", \goal(g), \children(sample_model)),
      sample_default;
*/
/*@ proof sample_outside: first_outside; */
/*@ proof sample_copy: copied, copied_origin; */
/*@ proof sample_ready: links_ready; */
/*@ proof sample_long: fk_ready; */
/*@ proof sample_model: first_model; */
/*@ strategy sample_from_memory:
      \tactic("Wp.unfold", \goal(g:P_sample_trace((..))), \select(g), \children(sample_default)),
      sample_default;
*/
/*@ strategy sample_joint:
      \tactic("Wp.split", \goal(g), \children(sample_joint)),
      \tactic("Wp.unfold", \goal(g:P_sample_joint((..))), \select(g), \children(sample_joint)),
      \tactic("Wp.lemma", \goal(P_fk_trace_initial_step((..))),
        \when(P_fk_trace_prefix(f,k,m,q,w,n)),
        \param("lemma","scene_prefix_initial"),
        \param("P1",f), \param("P2",k), \param("P3",m), \param("P4",q), \param("P5",w), \param("P6",n),
        \children(sample_default)),
      \tactic("Wp.lemma", \goal(P_fk_trace_step((..))),
        \when(P_fk_trace_prefix(f,k,m,q,w,n)), \when(P_sample_joint(ki,m,v,j)),
        \param("lemma","scene_prefix_member"),
        \param("P1",f), \param("P2",k), \param("P3",m), \param("P4",q), \param("P5",w), \param("P6",n), \param("P7",j),
        \children(sample_joint_member)),
      sample_default;
*/
/*@ proof sample_from_memory: first_sample; */
/*@ proof sample_joint: traced; */
/*@ strategy sample_first:
      \tactic("Wp.unfold", \goal(g:P_sample_joint((..))), \select(g), \children(sample_first)),
      \tactic("Wp.lemma", \goal(P_fk_trace_initial_step((..))),
        \when(P_fk_trace_prefix(f,k,m,q,w,n)),
        \param("lemma","scene_prefix_initial"),
        \param("P1",f), \param("P2",k), \param("P3",m), \param("P4",q), \param("P5",w), \param("P6",n),
        \children(sample_default)),
      sample_default;
*/
/*@ strategy sample_first_kept:
      \tactic("Wp.unfold", \pattern(P_sample_joint((..))), \children(sample_default)),
      sample_default;
*/
/*@ proof sample_first: first_joint; */
/*@ proof sample_first_kept: first_kept; */
/*@ strategy sample_unchanged:
      \tactic("Wp.unfold", \goal(g:P_sample_model_kept((..))), \select(g), \children(sample_unchanged)),
      \tactic("Wp.split", \goal(g), \children(sample_unchanged)),
      sample_default;
*/
/*@ proof sample_unchanged: model_unchanged; */
/*@ strategy sample_modeled:
      \tactic("Wp.unfold", \incontext(h:P_sample_model_kept((..))), \select(h), \children(sample_modeled)),
      \tactic("Wp.split", \goal(g), \children(sample_modeled)),
      \tactic("Wp.range", \ingoal(a[j<-l][i]), \select(i), \param("inf",0), \param("sup",15),
        \children(sample_long)),
      sample_long;
*/
/*@ proof sample_modeled: modeled; */
/*@ strategy value_leaf: \prover("alt-ergo","cvc5","z3",5); */
/*@ strategy value_unfold:
      \tactic("Wp.unfold", \ingoal(P_budget_value_matches((..))), \children(value_unfold)),
      \tactic("Wp.unfold", \incontext(P_budget_value_inputs((..))), \children(value_unfold)),
      \tactic("Wp.unfold", \pattern(P_budget_value_matches((..))), \children(value_unfold)),
      \tactic("Wp.filter", \children(value_leaf)),
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy value_predecessor:
      \tactic("Wp.cut", \goal(P_budget_value_matches(ma,ia,mb,ib,model,src,v,n)),
        \select(n), \param("clause",P_budget_value_matches(ma,ia,mb,ib,model,src,v,n-1)),
        \child("Clause",value_leaf),
        \child("Assume",value_unfold)),
      value_unfold;
*/
/*@ strategy value_capture:
      \tactic("Wp.induction", \goal(P_budget_value_matches(ma,ia,mb,ib,model,src,v,n)),
        \select(n), \param("base",0), \child("Induction (sup)",value_predecessor),
        \children(value_unfold)),
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy value_complete_witness:
      \tactic("Wp.unfold", \ingoal(P_budget_value_complete((..))),
        \children(value_complete_witness)),
      \tactic("Wp.unfold", \pattern(P_budget_trace_complete((..))),
        \children(value_complete_witness)),
      \tactic("Wp.instance", \goal(g),
        \when(P_budget_trace_origin(f,local,prefix,finished)),
        \select(g), \param("P1",prefix), \param("P2",finished),
        \children(value_complete_finish)),
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy value_complete_finish:
      \tactic("Wp.split", \goal(g), \children(value_complete_finish)),
      \tactic("Wp.lemma", \goal(P_budget_trace_origin(fb,p,before,after)),
        \when(P_fk_pose_numeric_equal(ma,mb,p)),
        \param("lemma","scene_budget_origin"),
        \param("P1",ma), \param("P2",mb), \param("P3",p), \param("P4",before),
        \param("P5",after),
        \children(value_leaf)),
      \tactic("Wp.unfold", \pattern(P_budget_value_matches((..))),
        \children(value_complete_finish)),
      \tactic("Wp.filter", \children(value_leaf)),
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy value_complete:
      \tactic("Wp.cut", \goal(P_budget_value_complete(fb,ib,m,v,n,local,r,p)),
        \when(P_budget_value_inputs(fa,ia,fb,ib,m,src,v)),
        \select(n),
        \param("clause",P_budget_value_matches(fa,ia,fb,ib,m,src,v,n)),
        \child("Clause",value_leaf), \child("Assume",value_complete_witness)),
      value_complete_witness;
*/
/*@ proof value_capture: budget_value_capture; */
/*@ proof value_complete: budget_value_complete_capture; */
/*@ strategy sample_chain:
      \tactic("Wp.unfold", \goal(g:P_scene_chain((..))), \select(g), \children(sample_chain)),
      \tactic("Wp.split", \goal(g), \children(sample_default)),
      sample_default;
*/
/*@ proof sample_chain: place_chain; */

/*@ strategy sample_inputs:
      \tactic("Wp.unfold", \goal(g:P_budget_value_inputs((..))), \select(g), \children(sample_inputs)),
      \tactic("Wp.split", \goal(g), \children(sample_default)),
      sample_default;
*/
/*@ proof sample_inputs: placed_inputs; */
/*@ strategy sample_placed:
      \tactic("Wp.unfold", \goal(g:P_sample_placement((..))), \select(g), \children(sample_placed)),
      \tactic("Wp.split", \goal(g), \children(sample_default)),
      sample_default;
*/
/*@ proof sample_placed: placed_value; */
/*@ strategy sample_placed_part:
      \tactic("Wp.unfold", \incontext(h:P_scene_placement((..))), \select(h), \children(sample_placed_part)),
      \tactic("Wp.split", \goal(g), \children(sample_placed_part)),
      \tactic("Wp.lemma", \goal(P_pose_quality(f,p)), \when(P_fk_pose_numeric_equal(f,g,p)),
        \param("lemma","scene_quality_restored"), \param("P1",g), \param("P2",f), \param("P3",p),
        \children(sample_ctx)),
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(x,y,c)), \when(P_fk_trace_compose(a,b,c)),
        \param("lemma","scene_compose_values"), \param("P1",a), \param("P2",b), \param("P3",c),
        \param("P4",x), \param("P5",y), \children(sample_ctx)),
      \tactic("Wp.lemma", \goal(P_budget_value_complete(fb,ib,m,v,n,local,r,p)),
        \when(P_budget_value_inputs(fa,ia,fb,ib,m,q,v)),
        \param("lemma","budget_value_complete_capture"),
        \param("P1",fb), \param("P2",ib), \param("P3",fa), \param("P4",ia),
        \param("P5",m), \param("P6",q), \param("P7",v), \param("P8",n), \param("P9",local),
        \param("P10",r), \children(sample_ctx)),
      \tactic("Wp.unfold", \pattern(P_fk_trace_equal((..))), \children(sample_placed_part)),
      sample_ctx;
*/
/*@ proof sample_placed_part: placed_world, placed_compose, placed_budget; */

/*@ proof sample_ctx: placed_copy; */
/*@ strategy interval_parts:
      \tactic("Wp.unfold", \goal(g:P_motion_interval_at((..))), \select(g), \children(interval_parts)),
      \tactic("Wp.split", \goal(g), \children(sample_ctx)),
      sample_ctx;
*/
/*@ proof interval_parts: motion_interval_parts; */
/*@ strategy interval_intro:
      \tactic("Wp.unfold", \goal(g:P_motion_interval((..))), \select(g), \children(sample_ctx)),
      sample_ctx;
*/
/*@ proof interval_intro: motion_interval_intro; */
