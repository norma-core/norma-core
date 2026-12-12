/-
Geometric meaning of `NC_COLLISION_CLEAR` from `nc_shapes_collide`. The
definitions mirror the ACSL predicates `projection_value_terms` and
`pair_anchor_certificate`. The C proof establishes them for represented values.
-/
namespace NormaCollision

open Matrix NormaKinematics NormaFKTrace
open scoped BigOperators

def cPoseDeterminant (r : Fin 9 → ℝ) : ℝ :=
  r 0*(r 4*r 8-r 5*r 7)+r 1*(r 5*r 6-r 3*r 8)+r 2*(r 3*r 7-r 4*r 6)

theorem pose_determinant_layout (r : Fin 9 → ℝ) :
    cPoseDeterminant r = determinantPolynomial r := by
  simp only [cPoseDeterminant, determinantPolynomial]
  ring

def CProjectionTerms (shape : LocalShape) (stored : CPose) (u : Vector)
    (rotationError positionError upper radius : ℝ) (rounded : Vector)
    (directionNorm dotError polarError nominal translation : ℝ) : Prop :=
  0 ≤ rotationError ∧ 0 ≤ positionError ∧
  0 ≤ directionNorm ∧ 0 ≤ dotError ∧ 0 ≤ polarError ∧
  (0 ≤ radius ∧ cLocalRadius radius shape) ∧
  cLocalNominal rounded nominal shape ∧
  cProjectionSquare u ≤ directionNorm*directionNorm ∧
  cColumnErrorSum stored.r u rounded ≤ dotError ∧
  (∀ i j, 4*|cProjectionGram stored.r i j-(if i=j then 1 else 0)| ≤ polarError) ∧
  0 < cPoseDeterminant stored.r ∧
  cProjectionDot stored.p u ≤ translation ∧
  nominal + translation + radius*((polarError+rotationError)*directionNorm+dotError) +
    positionError*directionNorm ≤ upper

def CProjectionCertificate (shape : LocalShape) (stored : CPose) (u : Vector)
    (rotationError positionError upper radius : ℝ) : Prop :=
  ∃ (rounded : Vector) (directionNorm dotError polarError nominal translation : ℝ),
    CProjectionTerms shape stored u rotationError positionError upper radius rounded
      directionNorm dotError polarError nominal translation

def CPairCertificate (a : LocalShape) (ta : CPose) (b : LocalShape) (tb : CPose) (u : Vector)
    (aRotation aPosition bRotation bPosition : ℝ) : Prop :=
  ∃ aUpper aRadius bUpper bRadius : ℝ,
    CProjectionCertificate a ta u aRotation aPosition aUpper aRadius ∧
    CProjectionCertificate b tb (-u) bRotation bPosition bUpper bRadius ∧
    aUpper+bUpper < 0

/-- The exact placement is the closest proper rotation to the stored matrix, or
lies within the supplied rotation and position allowances. -/
def PoseAllowed (stored : CPose) (ideal : ChainPose) (rotationError positionError : ℝ) : Prop :=
  (ClosestRotation (represented stored).rotation ideal.rotation ∨
    Real.sqrt (frobSq ((represented stored).rotation-ideal.rotation)) ≤ rotationError) ∧
  norm (ideal.position-(represented stored).position) ≤ positionError

theorem c_projection_sound (shape : LocalShape) (stored : CPose) (ideal : ChainPose)
    (u point : Vector) (rotationError positionError upper radius : ℝ)
    (hCertificate : CProjectionCertificate shape stored u rotationError positionError upper radius)
    (hPose : PoseAllowed stored ideal rotationError positionError) (hPoint : shape.Contains point) :
    dot u (posePoint ideal point) ≤ upper := by
  obtain ⟨rounded, directionNorm, dotError, polarError, nominal, translation, hr, hp, hd, he, hg,
    hRadius, hNominal, hDirection, hColumn, hGram, hDet, hTranslation, hUpper⟩ := hCertificate
  rw [pose_determinant_layout] at hDet
  obtain ⟨projection⟩ := projection_anchor_layout shape stored ideal u rounded upper radius
    rotationError positionError directionNorm dotError polarError nominal translation hr hp hd he hg
    hRadius hNominal hDirection hColumn hGram hDet hTranslation hUpper hPose.1 hPose.2
  exact (anchor_projection_sound shape ideal u point upper radius projection hPoint).1

theorem c_pair_disjoint (a b : LocalShape) (ta tb : CPose) (first second : ChainPose) (u : Vector)
    (aRotation aPosition bRotation bPosition : ℝ)
    (hCertificate : CPairCertificate a ta b tb u aRotation aPosition bRotation bPosition)
    (hFirst : PoseAllowed ta first aRotation aPosition)
    (hSecond : PoseAllowed tb second bRotation bPosition) :
    Disjoint (posePoint first '' {p | a.Contains p}) (posePoint second '' {p | b.Contains p}) := by
  obtain ⟨aUpper, aRadius, bUpper, bRadius, ha, hb, hGap⟩ := hCertificate
  apply bounds_on_opposite_directions u _ _ aUpper bUpper _ _ hGap
  · rintro p ⟨point, hPoint, rfl⟩
    exact c_projection_sound a ta first u point _ _ _ _ ha hFirst hPoint
  · rintro p ⟨point, hPoint, rfl⟩
    exact c_projection_sound b tb second (-u) point _ _ _ _ hb hSecond hPoint

theorem stored_pose_allowed (stored : CPose) (hDet : 0 < cPoseDeterminant stored.r) :
    PoseAllowed stored (idealOrigin stored) 0 0 := by
  rw [pose_determinant_layout] at hDet
  refine ⟨Or.inl (polar_rotation_closest stored hDet), ?_⟩
  simp [idealOrigin, represented, norm, normSq]

/-- `nc_shapes_collide` supplies zero pose allowances. Its certificate separates
the shapes placed at the closest proper rotations to the stored matrices. -/
theorem clear_shapes_disjoint (a b : LocalShape) (ta tb : CPose)
    (hClear : ∃ u, CPairCertificate a ta b tb u 0 0 0 0) :
    Disjoint (posePoint (idealOrigin ta) '' {p | a.Contains p})
      (posePoint (idealOrigin tb) '' {p | b.Contains p}) := by
  obtain ⟨u, hCertificate⟩ := hClear
  have hPair := hCertificate
  obtain ⟨_, _, _, _, ⟨_, _, _, _, _, _, ha⟩, ⟨_, _, _, _, _, _, hb⟩, _⟩ := hPair
  exact c_pair_disjoint a b ta tb _ _ u 0 0 0 0 hCertificate
    (stored_pose_allowed ta ha.2.2.2.2.2.2.2.2.2.2.1)
    (stored_pose_allowed tb hb.2.2.2.2.2.2.2.2.2.2.1)

end NormaCollision
