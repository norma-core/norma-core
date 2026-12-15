/*@ strategy acceptance_frame_definitions:
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_square((..))), \children(acceptance_frame_definitions)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_position_square((..))), \children(acceptance_frame_definitions)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_row_inner((..))), \children(acceptance_frame_definitions)),
      \tactic("Wp.unfold", \incontext(P_fk_pose_numeric_equal((..))), \children(acceptance_frame_definitions)),
      \prover("alt-ergo","z3","cvc5",5);
*/
