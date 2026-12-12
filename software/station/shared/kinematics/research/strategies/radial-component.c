/*@ strategy radial_component_leaf:
      \prover("alt-ergo","z3",4);
*/
/*@ strategy radial_component_bound:
      \tactic("Wp.lemma", \goal(P_support_norm_component_range(c,l)),
        \param("lemma","support_norm_square_bound"),
        \param("P1",c), \param("P2",l), \children(radial_component_leaf)),
      radial_component_leaf;
*/
/*@ proof radial_component_bound: active_xy_x_bound,active_xy_y_bound; */
/*@ proof radial_component_bound: active_xyz_x_bound,active_xyz_y_bound,active_xyz_z_bound; */
