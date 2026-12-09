/*@ strategy sample_long: \prover("alt-ergo","z3","cvc5",60); */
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
/*@ strategy sample_modeled:
      \tactic("Wp.split", \goal(g), \children(sample_modeled)),
      \tactic("Wp.range", \ingoal(a[j<-l][i]), \select(i), \param("inf",0), \param("sup",15),
        \children(sample_long)),
      sample_long;
*/
/*@ proof sample_modeled: modeled; */
