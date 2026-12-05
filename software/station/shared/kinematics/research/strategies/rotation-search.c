/* Split the finite vector conjunction and enumerate only its three indices. */
/*@ strategy search_vector_leaf:
      \prover("z3","cvc5","alt-ergo","gappa",5);
*/
/*@ strategy search_vector_parts:
      \tactic("Wp.split", \goal(g), \children(search_vector_parts)),
      \tactic("Wp.range", \ingoal(of_f64(vec_mem[vec_idx])), \select(vec_idx),
        \param("inf",0), \param("sup",2), \children(search_vector_leaf)),
      \tactic("Wp.range", \ingoal(is_finite_f64(vec_mem2[vec_idx2])), \select(vec_idx2),
        \param("inf",0), \param("sup",2), \children(search_vector_leaf)),
      \prover("z3","cvc5","alt-ergo","gappa",5);
*/
/*@ strategy search_vector:
      \tactic("Wp.filter", \children(search_vector_parts)),
      \prover("z3","cvc5","alt-ergo","gappa",5);
*/

/*@ proof search_vector: search_quaternion; */
/*@ strategy search_complete_parts:
      \tactic("Wp.range", \incontext((1+search_diagonal)%3),
        \select(search_diagonal), \param("inf",0), \param("sup",2),
        \children(search_complete_parts)),
      \tactic("Wp.range", \ingoal(valid_rw(search_alloc,shift_float64(search_dst,search_output),1)),
        \select(search_output), \param("inf",0), \param("sup",2),
        \children(search_vector_leaf)),
      \tactic("Wp.split", \goal(g), \children(search_complete_parts)),
      \prover("z3","cvc5","alt-ergo","gappa",5);
*/
/*@ strategy search_complete:
      \prover("z3","cvc5","alt-ergo","gappa",3),
      \tactic("Wp.filter", \children(search_complete_parts));
*/
