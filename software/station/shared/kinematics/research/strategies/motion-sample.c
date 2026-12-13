/*@ strategy sample_ctx: \prover("alt-ergo","z3","cvc5",30); */
/*@ strategy sample_long: \prover("alt-ergo","z3","cvc5",120); */
/*@ strategy sample_smt: \prover("alt-ergo","z3","cvc5",15); */
/*@ strategy sample_default:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(sample_smt)),
      sample_smt;
*/
/* A read through the stores of a call: peeled off while the requires keep it apart. Without a
 * store this is sample_default. */
/*@ strategy walk_default:
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(walk_default)),
      sample_default;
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
      \tactic("Wp.unfold", \goal(g), \select(g), \children(sample_ready)),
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
      \tactic("Wp.split", \goal(g), \children(walk_default)),
      walk_default;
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
/* The compositions already in the context (the end pose of nc_fk, an earlier placement)
 * are cleared first: with them the provers miss the one the placement states. */
/*@ strategy sample_placed_entry:
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h), \children(sample_placed_entry)),
      sample_placed_part;
*/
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
/*@ proof sample_placed_entry: placed_world, placed_compose, placed_budget; */

/*@ strategy walk_copy:
      \prover("alt-ergo","z3","cvc5",30),
      \tactic("Wp.filter", \children(sample_ctx));
*/
/*@ proof walk_copy: placed_copy, placed_copy_next, placed_link_hl; */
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

/* check_pair: the model, a shape or q across the stores of sample_path, nc_fk and
 * nc_place_shape, which the requires keep apart from them. Each read of the goal is peeled
 * off the stores. */
/* The kept facts are composed: the head of the iteration from the walk_kept invariant, each
 * segment since by a peel of that segment's stores only, and the chain lemmas. */
/*@ strategy walk_step:
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(walk_step)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_kept((..))), \select(g), \children(walk_step)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_kept((..))), \select(g), \children(walk_step)),
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(walk_step)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(walk_step)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(walk_step)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(walk_step)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(walk_step)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(walk_step)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_step)),
      \tactic("Wp.split", \goal(g), \children(walk_step)),
      sample_default;
*/

/* The model across one write group of the iteration each: the out stores, sample_path's q,
 * nc_fk's stores. The sequent is filtered before the peel. */
/*@ strategy seg_out:
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(seg_out)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_kept((..))), \select(g), \children(seg_out)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_kept((..))), \select(g), \children(seg_out)),
      \tactic("Wp.filter", \children(seg_out_peel)),
      seg_out_peel;
*/
/*@ strategy seg_out_peel:
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(seg_out_peel)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(seg_out_peel)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(seg_out_peel)),
      \tactic("Wp.split", \goal(g), \children(seg_out_peel)),
      \prover("alt-ergo","cvc5",5),
      \prover("alt-ergo","cvc5",30);
*/
/*@ proof seg_out: seg_out_model; */
/* The two shapes across the out stores: per-cell apart facts from pair_shape_out_apart. */
/*@ strategy seg_out_shape:
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_out_apart((..))), \select(h), \children(seg_out_shape)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_fields_out_apart((..))), \select(h), \children(seg_out_shape)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_vertices_out_apart((..))), \select(h), \children(seg_out_shape)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_kept((..))), \select(g), \children(seg_out_shape)),
      seg_out_peel;
*/
/*@ proof seg_out_shape: seg_out_shapes; */
/*@ strategy seg_q:
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(seg_q)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_kept((..))), \select(g), \children(seg_q)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_kept((..))), \select(g), \children(seg_q)),
      seg_q_peel;
*/
/*@ strategy seg_q_peel:
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(seg_q_peel)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(seg_q_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(seg_q_peel)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(seg_q_peel)),
      \tactic("Wp.split", \goal(g), \children(seg_q_peel)),
      \prover("alt-ergo","cvc5",5),
      \prover("alt-ergo","cvc5",30);
*/
/*@ proof seg_q: seg_q_model; */
/*@ strategy seg_q_shape:
      \tactic("Wp.unfold", \goal(g:P_motion_shape_fields_kept((..))), \select(g), \children(seg_q_shape)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_vertices_kept_at((..))), \select(g), \children(seg_q_shape)),
      seg_q_peel;
*/
/*@ proof seg_q_shape: seg_q_shape_fields, seg_q_shape_vertices; */
/*@ strategy seg_fk:
      \tactic("Wp.unfold", \incontext(h:P_motion_model_fk_apart((..))), \select(h), \children(seg_fk)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_scalars_kept((..))), \select(g), \children(seg_fk)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_kept((..))), \select(g), \children(seg_fk)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_fk_apart((..))), \select(h), \children(seg_fk)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_fields_fk_apart((..))), \select(h), \children(seg_fk)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_vertices_fk_apart((..))), \select(h), \children(seg_fk)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_origins_kept((..))), \select(g), \children(seg_fk)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_axes_kept((..))), \select(g), \children(seg_fk)),
      seg_fk_peel;
*/
/*@ strategy seg_fk_peel:
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(seg_fk_peel)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(seg_fk_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(seg_fk_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(seg_fk_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(seg_fk_peel)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(seg_fk_peel)),
      \tactic("Wp.split", \goal(g), \children(seg_fk_peel)),
      \prover("alt-ergo","cvc5",5),
      \prover("alt-ergo","cvc5",30);
*/
/*@ proof seg_fk: seg_fk_scalars, seg_fk_origins, seg_fk_axes; */
/*@ strategy seg_fk_shape:
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_fk_apart((..))), \select(h), \children(seg_fk_shape)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_fields_fk_apart((..))), \select(h), \children(seg_fk_shape)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_vertices_fk_apart((..))), \select(h), \children(seg_fk_shape)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_fields_kept((..))), \select(g), \children(seg_fk_shape)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_vertices_kept_at((..))), \select(g), \children(seg_fk_shape)),
      seg_fk_peel;
*/
/*@ proof seg_fk_shape: seg_fk_shape_fields, seg_fk_shape_vertices; */
/* The shape layout (link, kind, mesh) back to Pre: at Iter from the loop invariant, then
 * across the out stores and sample_path. */
/*@ strategy shape_layout:
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_out_apart((..))), \select(h), \children(shape_layout)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_fields_out_apart((..))), \select(h), \children(shape_layout)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_layout_kept((..))), \select(g), \children(shape_layout)),
      \tactic("Wp.split", \goal(g), \children(shape_layout)),
      sample_default;
*/
/*@ proof shape_layout: iter_layout, out_layout, sample_layout; */
/*@ strategy pair_fk_apart_proof:
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(sample_default)),
      sample_default;
*/
/*@ proof pair_fk_apart_proof: pair_fk_apart; */
/*@ strategy shape_apart:
      \tactic("Wp.unfold", \goal(g:P_motion_shape_fk_apart((..))), \select(g), \children(shape_apart)),
      \tactic("Wp.split", \goal(g), \children(shape_apart)),
      \tactic("Wp.lemma", \goal(P_motion_shape_fields_fk_apart(s,w)),
        \param("lemma","motion_shape_fields_fk_apart_cells"), \param("P1",s), \param("P2",w),
        \children(sample_default)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_vertices_fk_apart((..))), \select(g), \children(sample_default)),
      sample_default;
*/
/*@ proof shape_apart: pair_shape_fk_apart; */
/*@ strategy shape_out_apart:
      \tactic("Wp.unfold", \goal(g:P_motion_shape_out_apart((..))), \select(g), \children(shape_out_apart)),
      \tactic("Wp.split", \goal(g), \children(shape_out_apart)),
      \tactic("Wp.lemma", \goal(P_motion_shape_fields_out_apart(s,o)),
        \param("lemma","motion_shape_fields_out_apart_cells"), \param("P1",s), \param("P2",o),
        \children(sample_default)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_vertices_out_apart((..))), \select(g), \children(sample_default)),
      sample_default;
*/
/*@ proof shape_out_apart: pair_shape_out_apart; */


/* Across one placement: its pose (12) and allowances (2). */
/*@ strategy walk_place:
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(walk_place)),
      \tactic("Wp.clear", \incontext(h:P_scene_placement((..))), \select(h), \children(walk_place)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h), \children(walk_place)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(walk_place)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_kept((..))), \select(g), \children(walk_place)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_fields_kept((..))), \select(g), \children(walk_place)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_vertices_kept_at((..))), \select(g), \children(walk_place)),
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(walk_place)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(walk_place)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(walk_place)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,2)[q]), \select(e), \children(walk_place)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_place)),
      \tactic("Wp.split", \goal(g), \children(walk_place)),
      sample_default;
*/
/*@ proof walk_place: sample_low_world; */
/* The model and the two shapes across one placement call: it writes only the placed pose (12)
 * and the allowances (2) of the walk, a local. The placement facts are cleared first: their
 * definitions send the provers into a matching loop, and no kept fact needs them. */
/*@ strategy place_seg:
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(place_seg)),
      \tactic("Wp.clear", \incontext(h:P_scene_placement((..))), \select(h), \children(place_seg)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h), \children(place_seg)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_walk_apart((..))), \select(h), \children(place_seg)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_fields_walk_apart((..))), \select(h), \children(place_seg)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_vertices_walk_apart((..))), \select(h), \children(place_seg)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_kept((..))), \select(g), \children(place_seg)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_fields_kept((..))), \select(g), \children(place_seg)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_vertices_kept_at((..))), \select(g), \children(place_seg)),
      place_seg_peel;
*/
/*@ strategy place_seg_peel:
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(place_seg_peel)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(place_seg_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(memcpy(m,a,u,a,2),b,v,b,12)[q]), \select(e), \children(place_seg_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,2)[q]), \select(e), \children(place_seg_peel)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(place_seg_peel)),
      \tactic("Wp.split", \goal(g), \children(place_seg_peel)),
      \prover("alt-ergo","cvc5",5),
      \prover("alt-ergo","cvc5",30);
*/
/*@ proof place_seg: step_high_model, step_high_fields, step_high_vertices; */
/*@ strategy walk_apart:
      \tactic("Wp.lemma", \goal(P_motion_model_walk_apart(m,k)),
        \param("lemma","motion_model_walk_apart_cells"), \param("P1",m), \param("P2",k),
        \children(sample_default)),
      \tactic("Wp.split", \goal(g), \children(walk_apart)),
      \tactic("Wp.lemma", \goal(P_motion_shape_fields_walk_apart(s,k)),
        \param("lemma","motion_shape_fields_walk_apart_cells"), \param("P1",s), \param("P2",k),
        \children(sample_default)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_vertices_walk_apart((..))), \select(g), \children(sample_default)),
      sample_default;
*/
/*@ strategy links_walk_apart:
      \tactic("Wp.lemma", \goal(P_motion_links_walk_apart(w,k)),
        \param("lemma","motion_links_walk_apart_cells"), \param("P1",w), \param("P2",k),
        \children(sample_default)),
      sample_default;
*/
/*@ proof links_walk_apart: pair_links_walk_apart; */
/*@ proof walk_apart: pair_model_walk_apart, pair_shape_walk_apart; */
/* A kept fact back to Pre: the shape argument read past one placement, then the chain. */
/*@ strategy walk_compose:
      \tactic("Wp.split", \goal(g), \children(walk_compose)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(walk_compose)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,2)[q]), \select(e), \children(walk_compose)),
      sample_default;
*/
/*@ proof walk_compose: low_layout, step_high_pair, step_high, step_model, step_pair_shapes, step_shapes, sample_kept, sample_shapes_kept, sample_low_inputs, sample_high_inputs; */
/*@ strategy capture_equal:
      \tactic("Wp.unfold", \pattern(P_fk_trace_equal((..))), \children(capture_equal)),
      \tactic("Wp.unfold", \pattern(EqS1((..))), \children(capture_equal)),
      \tactic("Wp.unfold", \pattern(EqArray_float64((..))), \children(capture_equal)),
      sample_default;
*/
/*@ proof capture_equal: capture_equal; */
/*@ strategy anchor_sampled:
      \tactic("Wp.unfold", \pattern(P_motion_anchor_bound((..))), \children(anchor_sampled)),
      sample_default;
*/
/*@ proof anchor_sampled: capture_anchors; */
/* The link pose of the high shape across the placement of the low one, which writes only
 * the local walk: each cell is peeled off the stores. */
/*@ strategy walk_links:
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(walk_links)),
      \tactic("Wp.clear", \incontext(h:P_scene_placement((..))), \select(h), \children(walk_links)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h), \children(walk_links)),
      \tactic("Wp.unfold", \incontext(h:P_motion_links_walk_apart((..))), \select(h), \children(walk_links)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(walk_links)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(memcpy(m,b,v,b,2),a,u,a,12)[q]), \select(e),
        \children(walk_links)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,2)[q]), \select(e), \children(walk_links)),
      \tactic("Wp.split", \goal(g), \children(walk_links)),
      \prover("alt-ergo","cvc5",5),
      \prover("alt-ergo","cvc5",30);
*/
/*@ proof walk_links: placed_links; */
/* The captured link equals the pose at the second placement: motion_pose_value carries the
 * pose across the first placement and scene_equal_values joins the two equalities. */
/*@ strategy walk_copy_link:
      \tactic("Wp.lemma", \goal(P_fk_trace_equal(b,c)), \when(P_fk_trace_equal(a,c)),
        \param("lemma","scene_equal_values"), \param("P1",a), \param("P2",b), \param("P3",c),
        \children(walk_copy_pose)),
      sample_default;
*/
/*@ strategy walk_copy_pose:
      \tactic("Wp.lemma", \goal(P_fk_trace_equal(a,b)), \when(P_fk_pose_numeric_equal(fa,fb,p)),
        \param("lemma","motion_pose_value"), \param("P1",fa), \param("P2",fb), \param("P3",p),
        \children(sample_default)),
      sample_default;
*/
/*@ proof walk_copy_link: placed_copy_link; */
/* The anchor bound at Pre from the one at the capture, by motion_anchor_kept. */
/*@ strategy walk_anchor_leaf:
      \tactic("Wp.split", \goal(g), \children(walk_anchor_leaf)),
      \prover("alt-ergo","z3","cvc5",10),
      \tactic("Wp.filter", \children(sample_ctx));
*/
/*@ strategy walk_anchor:
      \tactic("Wp.lemma", \goal(P_motion_anchors(fg,s,g,v,a,n)),
        \when(P_motion_path_kept(fg,fb,s,g)), \when(P_motion_anchors(fb,s,g,v,a,n)),
        \param("lemma","motion_anchors_kept"), \param("P1",fg), \param("P2",fb), \param("P3",s),
        \param("P4",g), \param("P5",v), \param("P6",a), \param("P7",n),
        \children(walk_anchor_leaf)),
      \tactic("Wp.lemma", \goal(P_motion_anchors(fg,s,g,v,a,n)),
        \when(P_motion_path_kept(fg,fb,s,g)), \when(P_motion_anchors(fb,s,g,v,a,n)),
        \param("lemma","motion_anchors_kept"), \param("P1",fb), \param("P2",fg), \param("P3",s),
        \param("P4",g), \param("P5",v), \param("P6",a), \param("P7",n),
        \children(walk_anchor_leaf)),
      sample_default;
*/
/*@ proof walk_anchor: sample_anchor; */
/* The path and q across the stores of the iteration up to nc_fk: out->fraction and
 * out->samples, q by sample_path and the four arrays of nc_fk, each matched by its size. */
/*@ strategy walk_frame:
      \tactic("Wp.unfold", \incontext(h:P_motion_out_apart((..))), \select(h), \children(walk_frame)),
      \tactic("Wp.unfold", \goal(g:P_motion_path_kept((..))), \select(g), \children(walk_frame)),
      \tactic("Wp.unfold", \goal(g:P_motion_sample_ends_kept((..))), \select(g), \children(walk_frame)),
      \tactic("Wp.split", \goal(g), \children(walk_frame)),
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(walk_frame)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(walk_frame)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(walk_frame)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(walk_frame)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(walk_frame)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_frame)),
      \tactic("Wp.havoc", \incontext(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(walk_frame)),
      \tactic("Wp.array", \incontext(e:memory[index[value]][other]), \select(e), \children(walk_frame)),
      sample_default;
*/
/*@ proof walk_frame: sample_path_pre; */
/*@ strategy walk_probe:
      \tactic("Wp.unfold", \goal(g:P_motion_path_kept((..))), \select(g), \children(walk_probe)),
      \tactic("Wp.unfold", \goal(g:P_motion_sample_ends_kept((..))), \select(g), \children(walk_probe)),
      \tactic("Wp.split", \goal(g), \children(walk_probe)),
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(walk_probe)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(walk_probe)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(walk_probe)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(walk_probe)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(walk_probe)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_probe)),
      \prover("alt-ergo","cvc5",2);
*/


/*@ strategy walk_iter:
      \tactic("Wp.unfold", \incontext(h:P_motion_inputs_kept((..))), \select(h), \children(walk_iter)),
      sample_default;
*/
/*@ proof walk_iter: sample_path_iter, iter_inputs; */
/* The sampled path across nc_fk, by motion_path_sampled_kept. */
/*@ strategy walk_sampled:
      \tactic("Wp.lemma", \goal(P_motion_path_sampled(fb,st,go,q,t,n)),
        \when(P_motion_path_sampled(fa,st,go,q,s,n)),
        \param("lemma","motion_path_sampled_kept"), \param("P1",fa), \param("P2",fb),
        \param("P3",st), \param("P4",go), \param("P5",q), \param("P6",s), \param("P7",t),
        \param("P8",n), \children(sample_default)),
      \tactic("Wp.lemma", \goal(P_motion_path_sampled(fb,st,go,q,t,n)),
        \when(P_motion_path_sampled(fa,st,go,q,s,n)),
        \param("lemma","motion_path_sampled_kept"), \param("P1",fb), \param("P2",fa),
        \param("P3",st), \param("P4",go), \param("P5",q), \param("P6",s), \param("P7",t),
        \param("P8",n), \children(sample_default)),
      sample_default;
*/
/*@ proof walk_sampled: sample_path_fk; */
/* The sampled path from the ensures of sample_path, cell by cell. */
/*@ strategy walk_path_at:
      \tactic("Wp.unfold", \goal(g:P_motion_path_sampled((..))), \select(g), \children(walk_path_at)),
      \prover("alt-ergo","z3","cvc5",30),
      \tactic("Wp.filter", \children(sample_ctx));
*/
/*@ proof walk_path_at: sample_path_at; */
/* The stores of nc_fk apart from the walk, the path and q, one region at a time. */
/*@ strategy fk_apart:
      \tactic("Wp.split", \goal(g), \children(fk_apart)),
      sample_default;
*/
/*@ proof fk_apart: iter_apart, iter_out_apart, fk_apart_walk, fk_apart_start, fk_apart_goal, fk_apart_q, fk_apart_s; */
/* The cells of the path apart from the stores of nc_fk, by motion_fk_apart_cells. */
/*@ strategy fk_cells:
      \tactic("Wp.split", \goal(g), \children(fk_cells)),
      \tactic("Wp.lemma", \goal(P_motion_fk_apart(w,p)), \param("lemma","motion_fk_apart_cells"),
        \param("P1",w), \param("P2",p), \children(sample_ctx)),
      sample_ctx;
*/
/*@ proof fk_cells: pair_apart; */
/* Values read across nc_fk alone: only its four stores are peeled, so the reads end at the
 * memory of the label before the call. */
/*@ strategy walk_fk:
      \tactic("Wp.unfold", \goal(g:P_motion_path_kept((..))), \select(g), \children(walk_fk)),
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(walk_fk)),
      \tactic("Wp.unfold", \incontext(h:P_motion_fk_apart((..))), \select(h), \children(walk_fk)),
      \tactic("Wp.unfold", \goal(g:P_motion_sample_ends_kept((..))), \select(g), \children(walk_fk)),
      \tactic("Wp.split", \goal(g), \children(walk_fk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(walk_fk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(walk_fk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(walk_fk)),
      \tactic("Wp.havoc", \incontext(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(walk_fk)),
      \tactic("Wp.havoc", \incontext(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(walk_fk)),
      \tactic("Wp.havoc", \incontext(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(walk_fk)),
      sample_default;
*/
/*@ proof walk_fk: sample_q_kept, sample_ends_kept, sample_path_fk_kept; */
/*@ strategy walk_anchor_cells:
      \tactic("Wp.unfold", \incontext(h:P_motion_anchors((..))), \select(h), \children(sample_default)),
      sample_default;
*/
/*@ proof walk_anchor_cells: sample_anchor_cells; */
/* Initialization of the model, cell by cell, from the head of the iteration to the sample:
 * out->fraction, out->samples and sample_path's store of q. */
/*@ strategy init_step:
      \tactic("Wp.unfold", \incontext(h:P_motion_model_cells((..))), \select(h), \children(init_step)),
      \tactic("Wp.unfold", \incontext(h:P_motion_pose_cells((..))), \select(h), \children(init_step)),
      \tactic("Wp.unfold", \incontext(h:P_motion_joint_cells((..))), \select(h), \children(init_step)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(init_step)),
      \tactic("Wp.split", \goal(g), \children(init_step)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_cells((..))), \select(g), \children(init_step)),
      \tactic("Wp.unfold", \goal(g:P_motion_pose_cells((..))), \select(g), \children(init_step)),
      \tactic("Wp.unfold", \goal(g:P_motion_joint_cells((..))), \select(g), \children(init_step)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(init_step)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(init_step)),
      \prover("alt-ergo","cvc5",30),
      sample_default;
*/
/*@ proof init_step: sample_fk_cells; */
/* Initialization of the model, cell by cell, from before the loop through its havoc. */
/*@ strategy init_kept:
      \tactic("Wp.unfold", \incontext(h:P_motion_model_cells((..))), \select(h), \children(init_kept)),
      \tactic("Wp.unfold", \incontext(h:P_motion_pose_cells((..))), \select(h), \children(init_kept)),
      \tactic("Wp.unfold", \incontext(h:P_motion_joint_cells((..))), \select(h), \children(init_kept)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(init_kept)),
      \tactic("Wp.split", \goal(g), \children(init_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_cells((..))), \select(g), \children(init_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_pose_cells((..))), \select(g), \children(init_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_joint_cells((..))), \select(g), \children(init_kept)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(init_kept)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(init_kept)),
      sample_default;
*/
/*@ proof init_kept: sample_init_iter; */
/* The cell form and the \initialized form of a ready model, by the lemmas. */
/*@ strategy init_lemma:
      \tactic("Wp.lemma", \goal(P_motion_model_cells(i,c,x)), \when(P_motion_model_ready(i,c,x)),
        \param("lemma","motion_model_ready_cells"), \param("P1",i), \param("P2",c), \param("P3",x),
        \children(sample_default)),
      \tactic("Wp.lemma", \goal(P_motion_model_ready(i,c,x)), \when(P_motion_model_cells(i,c,x)),
        \param("lemma","motion_model_cells_ready"), \param("P1",i), \param("P2",c), \param("P3",x),
        \children(sample_default)),
      sample_default;
*/
/*@ proof init_lemma: pair_cells, sample_fk_ready; */
/*@ strategy init_pre:
      \tactic("Wp.unfold", \goal(g:P_motion_model_ready((..))), \select(g), \children(init_pre)),
      \tactic("Wp.split", \goal(g), \children(init_pre)),
      sample_default;
*/
/*@ proof init_pre: pair_ready; */
/* motion_model_cells_ready: the \initialized forms unfolded down to the cells. */
/*@ strategy init_cells:
      \tactic("Wp.unfold", \incontext(h:P_motion_model_cells((..))), \select(h), \children(init_cells)),
      \tactic("Wp.unfold", \incontext(h:P_motion_pose_cells((..))), \select(h), \children(init_cells)),
      \tactic("Wp.split", \goal(g), \children(init_cells)),
      \tactic("Wp.unfold", \goal(g), \select(g), \children(init_cells)),
      sample_default;
*/
/*@ proof init_cells: motion_model_cells_joint; */
/* motion_model_ready_cells: the cells of each joint by motion_model_ready_joint. */
/*@ strategy init_ready_cells:
      \tactic("Wp.unfold", \goal(g:P_motion_model_cells((..))), \select(g), \children(init_ready_cells)),
      \tactic("Wp.split", \goal(g), \children(init_ready_cells)),
      \tactic("Wp.unfold", \goal(g:P_motion_pose_cells((..))), \select(g), \children(init_ready_cells)),
      sample_default;
*/
/*@ proof init_ready_cells: motion_model_ready_cells; */
/* The model's count past the stores of out->fraction and out->samples. */
/*@ strategy init_count:
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(init_count)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(init_count)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(init_count)),
      sample_default;
*/
/*@ proof init_count: sample_count, iter_count; */

/* The walk helpers: their goals are small but sit under the whole axiom set, so the provers
 * get a longer first try before the filter. */
/*@ strategy helper_default:
      \prover("alt-ergo","cvc5",30),
      motion_default;
*/
/* walk_phase after the stores to least and s: both sides unfolded, so each field is read
 * through the stores on its own. */
/*@ strategy walk_phase_kept:
      \tactic("Wp.unfold", \goal(g:P_walk_phase((..))), \select(g), \children(walk_phase_kept)),
      \tactic("Wp.unfold", \incontext(h:P_walk_phase((..))), \select(h),
        \children(walk_phase_kept)),
      \tactic("Wp.split", \goal(a && b), \children(walk_phase_kept)),
      helper_default;
*/
/*@ proof walk_phase_kept: advance_phase; */
/* walk_side and walk_direction: the shape facts across the local arrays and the stores go
 * through motion_kept, the locals apart through motion_local_apart; the direction cells are read
 * through the stores and havocs cell by cell. */
/*@ proof motion_kept: walk_gap_low, walk_gap_high; */
/* As motion_kept, but every definition is opened before any prover runs: the context holds
 * the shape facts of both operands at three states, and a prover try at each level costs
 * more than the whole proof. What is left goes to motion_kept. */
/*@ strategy walk_kept:
      \tactic("Wp.split", \goal(a && b), \children(walk_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(walk_kept_open));
*/
/*@ strategy walk_kept_open:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(walk_kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_output((..))), \select(h), \children(walk_kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(walk_kept_open)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(walk_kept_open)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(walk_kept_open)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(walk_kept_open)),
      \tactic("Wp.unfold", \pattern(P_shape_extent((..))), \children(walk_kept_open)),
      \tactic("Wp.split", \goal(g), \children(walk_kept_open)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(walk_kept_open)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(walk_kept_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_kept_open)),
      \prover("alt-ergo","cvc5",10),
      motion_kept;
*/
/*@ proof walk_kept: walk_gap_second, find_first, find_second; */
/* The shape facts at the end of walk_direction, past a store and two havocs. Only the shape
 * hypothesis of the operand in the goal is opened and the others are cleared: opening them
 * all exceeds the depth. The requires list high before low, and \incontext takes the first. */
/*@ strategy walk_end_first:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(walk_end_drop));
*/
/*@ strategy walk_end_drop:
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(walk_end_hyp));
*/
/*@ strategy walk_end_hyp:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(walk_end_strip));
*/
/*@ strategy walk_end_second:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(walk_end_keep));
*/
/*@ strategy walk_end_keep:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(walk_end_strip));
*/
/* The other shape facts that are left, including the preconditions of the calls, are cleared,
 * so that motion_kept at the leaves opens nothing more than the cells. */
/*@ strategy walk_end_strip:
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(walk_end_strip)),
      walk_end_open;
*/
/*@ strategy walk_end_open:
      \tactic("Wp.unfold", \incontext(h:P_motion_output((..))), \select(h), \children(walk_end_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(walk_end_open)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(walk_end_open)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(walk_end_open)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(walk_end_open)),
      \tactic("Wp.unfold", \pattern(P_shape_extent((..))), \children(walk_end_open)),
      \tactic("Wp.split", \goal(g), \children(walk_end_open)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(walk_end_open)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(walk_end_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_end_open)),
      \prover("alt-ergo","cvc5",10),
      motion_kept;
*/
/*@ proof walk_end_first: direction_first; */
/*@ proof walk_end_second: direction_second; */
/*@ proof motion_local_apart: walk_gap_point; */
/*@ strategy walk_cells:
      \tactic("Wp.unfold", \goal(g:P_motion_direction((..))), \select(g), \children(walk_cells)),
      \tactic("Wp.unfold", \incontext(h:P_motion_direction((..))), \select(h), \children(walk_cells)),
      \tactic("Wp.split", \goal(g), \children(walk_cells)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(walk_cells)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_cells)),
      helper_default;
*/
/*@ proof walk_cells: direction_cells, direction_copied, direction_result; */
/* The direction cells across a call or the loop, which havoc other cells. */
/*@ strategy walk_kept_cells:
      \tactic("Wp.unfold", \goal(g:P_motion_direction((..))), \select(g), \children(walk_kept_cells)),
      \tactic("Wp.unfold", \incontext(h:P_motion_direction((..))), \select(h),
        \children(walk_kept_cells)),
      \tactic("Wp.split", \goal(g), \children(walk_kept_cells)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(walk_kept_cells)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e),
        \children(walk_kept_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(walk_kept_cells)),
      helper_default;
*/
/*@ proof walk_kept_cells: direction_kept, find_buffer; */
/* The base rows and the fixed direction across the loop's havoc of d. */
/*@ strategy walk_products:
      \tactic("Wp.unfold", \incontext(h:P_walk_base((..))), \select(h), \children(walk_products)),
      \tactic("Wp.unfold", \incontext(h:P_motion_direction((..))), \select(h),
        \children(walk_products)),
      \tactic("Wp.split", \goal(g), \children(walk_products)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(walk_products)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e),
        \children(walk_products)),
      helper_default;
*/
/*@ proof walk_products: direction_products; */
