/*@ strategy model_quality_finish:
      \prover("z3","cvc5","alt-ergo",5);
*/
/*@ strategy model_quality_transport:
      \tactic("Wp.unfold", \incontext(P_fk_trace_model_equal((..))), \children(model_quality_transport)),
      \tactic("Wp.unfold", \incontext(P_fk_trace_model_ints((..))), \children(model_quality_transport)),
      \tactic("Wp.unfold", \incontext(P_model_quality((..))), \children(model_quality_transport)),
      \tactic("Wp.unfold", \ingoal(P_model_quality((..))), \children(model_quality_transport)),
      \tactic("Wp.split", \goal(g), \children(model_quality_finish)),
      \prover("z3","cvc5","alt-ergo",5);
*/
