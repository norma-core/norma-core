/*@ strategy cap:
      \tactic("Wp.unfold", \goal(g:P_prefix((..))), \select(g), \children(cap)),
      \tactic("Wp.unfold", \pattern(P_init_r((..))), \children(cap)),
      \tactic("Wp.split", \goal(g), \children(cap)),
      \prover("alt-ergo",10);
*/
/*@ strategy root:
      \tactic("Wp.unfold", \goal(g:P_init_r((..))), \select(g), \children(root_leaf)),
      \prover("alt-ergo",10);
*/
/*@ strategy root_leaf:
      \tactic("Wp.split", \goal(g), \children(root_leaf)),
      \prover("alt-ergo",10);
*/
/*@ proof cap: goal_false, goal_true; */
/*@ proof root: goal_root; */
