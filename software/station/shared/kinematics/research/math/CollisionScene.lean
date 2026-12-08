/-
Geometric meaning of `NC_COLLISION_CLEAR` from `nc_scene_check`. The
definitions mirror the ACSL predicates `scene_placement` and
`scene_pair_certified`. World shapes use the closest proper rotation to their
supplied matrix. Attached shapes follow the ideal serial chain.
-/
namespace NormaCollision

open Matrix NormaKinematics NormaFKTrace
open scoped BigOperators

structure SceneShape where
  shape : LocalShape
  link : ℤ
  attachment : CPose

structure SceneChain where
  count : ℕ
  origins : ℕ → CPose
  links : ℕ → CPose
  kinds : ℕ → ℤ
  axes : ℕ → Fin 3 → ℝ
  q : ℕ → ℝ

def ScenePlacement (chain : SceneChain) (s : SceneShape) (stored : CPose)
    (rotation position : ℝ) : Prop :=
  0 < determinantPolynomial s.attachment.r ∧
  (s.link = -1 ∨ 0 ≤ s.link ∧ s.link < chain.count) ∧
  (s.link = -1 → s.attachment = stored ∧ rotation = 0 ∧ position = 0) ∧
  (s.link ≠ -1 → TraceCompose (chain.links s.link.toNat) s.attachment stored ∧
    BudgetComplete chain.count chain.origins chain.kinds chain.q (s.link+1) s.attachment
      rotation position)

def ScenePairCertified (chain : SceneChain) {count : ℕ} (shapes : Fin count → SceneShape)
    (pair : ℕ × ℕ) : Prop :=
  ∃ (ha : pair.1 < count) (hb : pair.2 < count), pair.1 ≠ pair.2 ∧
    ∃ (ta tb : CPose) (ar ap br bp : ℝ),
      ScenePlacement chain (shapes ⟨pair.1, ha⟩) ta ar ap ∧
      ScenePlacement chain (shapes ⟨pair.2, hb⟩) tb br bp ∧
      ∃ u, CPairCertificate (shapes ⟨pair.1, ha⟩).shape ta (shapes ⟨pair.2, hb⟩).shape tb u
        ar ap br bp

/-- The exact pose of a shape: fixed in the world, or carried by its link. -/
noncomputable def idealPlacement (chain : SceneChain) (s : SceneShape) : ChainPose :=
  if s.link = -1 then idealOrigin s.attachment
  else chainCompose (serialChainPrefix (fun k => idealOrigin (chain.origins k))
    (fun k => idealMotion (chain.kinds k) (chain.axes k) (chain.q k)) (s.link+1).toNat)
    (idealOrigin s.attachment)

noncomputable def idealRegion (chain : SceneChain) (s : SceneShape) : Set Vector :=
  posePoint (idealPlacement chain s) '' {p | s.shape.Contains p}

theorem scene_placement_allowed (reduced libmS libmC : ℝ → ℝ) (chain : SceneChain)
    (s : SceneShape) (stored : CPose) (rotation position : ℝ)
    (hTrace : TracePrefix reduced libmS libmC chain.count chain.origins chain.links chain.kinds
      chain.axes chain.q)
    (hAxis : ∀ j < chain.count, 0 < vectorSq (chain.axes j))
    (hOrigin : ∀ j < chain.count, 0 < determinantPolynomial (chain.origins j).r)
    (hPlaced : ScenePlacement chain s stored rotation position) :
    PoseAllowed stored (idealPlacement chain s) rotation position := by
  obtain ⟨hLocal, hLink, hWorld, hAttached⟩ := hPlaced
  by_cases h : s.link = -1
  · obtain ⟨hs, hr, hp⟩ := hWorld h
    subst hs hr hp
    rw [idealPlacement, ite_eq_left h]
    exact stored_pose_allowed _ (by rwa [pose_determinant_layout])
  · obtain ⟨hCompose, hBudget⟩ := hAttached h
    have hRange : 0 ≤ s.link := by
      rcases hLink with hw | hr
      · exact absurd hw h
      · exact hr.1
    have hIndex : (s.link+1).toNat-1 = s.link.toNat := by omega
    obtain ⟨_, hCert⟩ := budget_complete_endpoint_certificate reduced libmS libmC chain.count
      chain.origins chain.links chain.kinds chain.axes chain.q hTrace hAxis hOrigin (s.link+1)
      s.attachment stored rotation position (by omega) hLocal (by rwa [hIndex]) hBudget
    obtain ⟨_, hRotation, hPosition, _⟩ := hCert
    rw [idealPlacement, ite_eq_right h]
    refine ⟨Or.inr hRotation, ?_⟩
    rw [← norm_neg, neg_sub]
    exact hPosition

theorem scene_pair_disjoint (reduced libmS libmC : ℝ → ℝ) (chain : SceneChain) {count : ℕ}
    (shapes : Fin count → SceneShape) (pair : ℕ × ℕ)
    (hTrace : TracePrefix reduced libmS libmC chain.count chain.origins chain.links chain.kinds
      chain.axes chain.q)
    (hAxis : ∀ j < chain.count, 0 < vectorSq (chain.axes j))
    (hOrigin : ∀ j < chain.count, 0 < determinantPolynomial (chain.origins j).r)
    (hPair : ScenePairCertified chain shapes pair) :
    ∃ a b : Fin count, a.val = pair.1 ∧ b.val = pair.2 ∧ a ≠ b ∧
      Disjoint (idealRegion chain (shapes a)) (idealRegion chain (shapes b)) := by
  obtain ⟨ha, hb, hDistinct, ta, tb, ar, ap, br, bp, hFirst, hSecond, u, hCertificate⟩ := hPair
  refine ⟨⟨pair.1, ha⟩, ⟨pair.2, hb⟩, rfl, rfl, ?_, ?_⟩
  · intro h
    exact hDistinct (congrArg Fin.val h)
  · exact c_pair_disjoint _ _ ta tb _ _ u ar ap br bp hCertificate
      (scene_placement_allowed reduced libmS libmC chain _ ta ar ap hTrace hAxis hOrigin hFirst)
      (scene_placement_allowed reduced libmS libmC chain _ tb br bp hTrace hAxis hOrigin hSecond)

/-- A clear scene check separates every listed pair at the checked configuration.
Pairs that are not listed and motion between configurations are not covered. -/
theorem clear_scene_disjoint (reduced libmS libmC : ℝ → ℝ) (chain : SceneChain) {count : ℕ}
    (shapes : Fin count → SceneShape) (pairs : List (ℕ × ℕ))
    (hTrace : TracePrefix reduced libmS libmC chain.count chain.origins chain.links chain.kinds
      chain.axes chain.q)
    (hAxis : ∀ j < chain.count, 0 < vectorSq (chain.axes j))
    (hOrigin : ∀ j < chain.count, 0 < determinantPolynomial (chain.origins j).r)
    (hClear : ∀ pair ∈ pairs, ScenePairCertified chain shapes pair) :
    ∀ pair ∈ pairs, ∃ a b : Fin count, a.val = pair.1 ∧ b.val = pair.2 ∧ a ≠ b ∧
      Disjoint (idealRegion chain (shapes a)) (idealRegion chain (shapes b)) := by
  intro pair hMember
  exact scene_pair_disjoint reduced libmS libmC chain shapes pair hTrace hAxis hOrigin
    (hClear pair hMember)

end NormaCollision
