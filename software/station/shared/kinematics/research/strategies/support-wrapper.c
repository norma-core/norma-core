/*@ strategy support_convex_memory_smt:
      \prover("z3","alt-ergo",5);
*/
/*@ strategy support_convex_memory_unfold:
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(support_convex_memory_unfold)),
      \tactic("Wp.split", \goal(goal), \children(support_convex_memory_smt)),
      support_convex_memory_smt;
*/
/*@ proof support_convex_memory_unfold: support_convex_memory_retained; */
/*@ strategy support_world_component_smt:
      \prover("z3","alt-ergo",5);
*/
/*@ strategy support_world_component:
      \tactic("Wp.unfold", \incontext(P_support_vector_bounded(m,p,3200000)), \children(support_world_component_smt)),
      \tactic("Wp.unfold", \incontext(P_support_vector_bounded((..))), \children(support_world_component)),
      support_world_component_smt;
*/
/*@ proof support_world_component: support_local_world_components; */
