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

/*@ strategy support_output_frame_smt:
      \prover("z3","alt-ergo",5);
*/
/*@ strategy support_output_frame_array:
      \tactic("Wp.array", \ingoal(memory[index[value]][other]), \children(support_output_frame_array)),
      support_output_frame_smt;
*/
/*@ strategy support_output_frame:
      \tactic("Wp.unfold", \ingoal(P_vector3_initialization_frame((..))), \children(support_output_frame)),
      \tactic("Wp.filter", \children(support_output_frame_array)),
      support_output_frame_array;
*/
/*@ proof support_output_frame: support_initialization_frame; */

/*@ strategy support_subtraction_smt:
      \prover("alt-ergo","z3",5);
*/
/*@ strategy support_subtraction:
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(support_subtraction)),
      \tactic("Wp.split", \goal(goal), \children(support_subtraction)),
      \tactic("Wp.filter", \children(support_subtraction_smt)),
      support_subtraction_smt;
*/
/*@ proof support_subtraction:
      subtract_bounded,subtract_world_support_bounded,subtract_components;
*/
