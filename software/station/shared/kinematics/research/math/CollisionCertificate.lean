/-
Interpret the C projection inequalities for local shape membership and the
ideal pose at the path anchor. The IEEE lemmas supply the represented inputs.
-/
namespace NormaCollision

open scoped BigOperators

inductive LocalShape where
  | box (halfExtents : Vector)
  | cylinder (radius halfHeight : ℝ)
  | sphere (center : Vector) (radius : ℝ)
  | capsule (a b : Vector) (radius : ℝ)
  | convex {count : ℕ} (vertices : Fin count → Vector)

def LocalShape.Contains : LocalShape → Vector → Prop
  | .box halfExtents, p => ∀ i, |p i| ≤ halfExtents i
  | .cylinder radius halfHeight, p => norm (horizontal p) ≤ radius ∧ |p 2| ≤ halfHeight
  | .sphere center radius, p => ∃ offset : Vector, norm offset ≤ radius ∧ p = center + offset
  | .capsule a b radius, p =>
      ∃ (t : ℝ) (offset : Vector), 0 ≤ t ∧ t ≤ 1 ∧ norm offset ≤ radius ∧
        p = fun i => (1-t)*a i+t*b i+offset i
  | @LocalShape.convex count vertices, p =>
      ∃ weights : Fin count → ℝ, (∀ i, 0 ≤ weights i) ∧ (∑ i, weights i = 1) ∧
        p = fun j => ∑ i, weights i * vertices i j

def LocalShape.NominalBound (d : Vector) (upper : ℝ) : LocalShape → Prop
  | .box halfExtents => (∑ i, halfExtents i * |d i|) ≤ upper
  | .cylinder radius halfHeight => radius*norm (horizontal d)+halfHeight*|d 2| ≤ upper
  | .sphere center radius => dot d center + radius*norm d ≤ upper
  | .capsule a b radius => dot d a + radius*norm d ≤ upper ∧ dot d b + radius*norm d ≤ upper
  | .convex vertices => ∀ i, dot d (vertices i) ≤ upper

def LocalShape.RadiusBound (radiusBound : ℝ) : LocalShape → Prop
  | .box halfExtents => norm halfExtents ≤ radiusBound
  | .cylinder radius halfHeight => Real.sqrt (radius^2+halfHeight^2) ≤ radiusBound
  | .sphere center radius => norm center + radius ≤ radiusBound
  | .capsule a b radius => norm a + radius ≤ radiusBound ∧ norm b + radius ≤ radiusBound
  | .convex vertices => ∀ i, norm (vertices i) ≤ radiusBound

theorem local_shape_certificate (shape : LocalShape) (d p : Vector) (upper radius : ℝ)
    (hp : shape.Contains p) (hUpper : shape.NominalBound d upper)
    (hRadius : shape.RadiusBound radius) (hr : 0 ≤ radius) :
    dot d p ≤ upper ∧ norm p ≤ radius := by
  cases shape with
  | box e =>
      change ∀ i, |p i| ≤ e i at hp
      exact ⟨(box_bounds p d e hp).1.trans hUpper, (box_bounds p d e hp).2.trans hRadius⟩
  | cylinder r h =>
      have hBounds := cylinder_bounds p d r h hp.1 hp.2
      exact ⟨hBounds.1.trans hUpper, hBounds.2.trans hRadius⟩
  | sphere c r =>
      obtain ⟨offset, hOffset, rfl⟩ := hp
      have hBounds := sphere_bounds offset d c r hOffset
      exact ⟨hBounds.1.trans hUpper, hBounds.2.trans hRadius⟩
  | capsule a b r =>
      obtain ⟨t, off, h0, h1, hOff, rfl⟩ := hp
      have hBounds := capsule_bounds a b off d t r h0 h1 hOff
      exact ⟨hBounds.1.trans (by rw [← max_add_add_right]; exact max_le hUpper.1 hUpper.2),
        hBounds.2.trans (by rw [← max_add_add_right]; exact max_le hRadius.1 hRadius.2)⟩
  | convex vertices =>
      obtain ⟨w, hw, hSum, rfl⟩ := hp
      exact ⟨convex_projection_bound vertices w hw hSum d upper hUpper,
        convex_radius_bound vertices w hw hSum radius hr hRadius⟩

theorem frobenius_eq_matrix (a : Matrix (Fin 3) (Fin 3) ℝ) :
    frobeniusSq a = NormaKinematics.frobSq a := by
  rw [NormaKinematics.frobSq_sum]
  simp only [frobeniusSq, normSq]
  exact Finset.sum_comm

/-- The polar error covers a world shape's closest rotation. The FK error
already covers the represented-to-ideal pose for an attached shape. -/
theorem projection_rotation_certificate (represented ideal : Matrix (Fin 3) (Fin 3) ℝ)
    (polarError rotationError : ℝ) (hp : 0 ≤ polarError) (hr : 0 ≤ rotationError)
    (hDet : 0 < represented.det)
    (hGram : ∀ i j, 4 * |(represented * represented.transpose - 1) i j| ≤ polarError)
    (hIdeal : NormaKinematics.ClosestRotation represented ideal ∨
      Real.sqrt (NormaKinematics.frobSq (represented-ideal)) ≤ rotationError) :
    frobeniusSq (ideal-represented) ≤ (polarError+rotationError)^2 := by
  have hSqrt : Real.sqrt (NormaKinematics.frobSq (represented-ideal)) ≤
      polarError + rotationError := by
    rcases hIdeal with hPolar | hFK
    · exact (NormaKinematics.rotation_budget_sound represented ideal polarError
        hDet hPolar hp hGram).trans (le_add_of_nonneg_right hr)
    · exact hFK.trans (le_add_of_nonneg_left hp)
  have heq : frobeniusSq (ideal-represented) =
      NormaKinematics.frobSq (represented-ideal) := by
    rw [NormaKinematics.frobSq_sum]
    simp only [frobeniusSq, normSq, Matrix.sub_apply]
    rw [Finset.sum_comm]
    apply Finset.sum_congr rfl
    intro i _
    apply Finset.sum_congr rfl
    intro j _
    ring
  rw [heq]
  exact (Real.sqrt_le_iff.mp hSqrt).2

/-- Use the exact scalar inequalities left by the verified FP computations. -/
theorem world_shape_certificate (shape : LocalShape) (point direction rounded : Vector)
    (represented ideal : Matrix (Fin 3) (Fin 3) ℝ) (position actualPosition : Vector)
    (upper radius nominal translation directionNorm dotError polarError rotationError posError : ℝ)
    (hp : shape.Contains point)
    (hNominal : shape.NominalBound rounded nominal) (hRadius : shape.RadiusBound radius)
    (hRadiusNonnegative : 0 ≤ radius)
    (hDirection : normSq direction ≤ directionNorm^2) (hDirectionNonnegative : 0 ≤ directionNorm)
    (hDot : normSq (transposeProject represented direction - rounded) ≤ dotError^2)
    (hDotNonnegative : 0 ≤ dotError) (hPosition : norm (actualPosition-position) ≤ posError)
    (hPolarNonnegative : 0 ≤ polarError) (hRotationNonnegative : 0 ≤ rotationError)
    (hDet : 0 < represented.det)
    (hGram : ∀ i j, 4 * |(represented * represented.transpose - 1) i j| ≤ polarError)
    (hIdeal : NormaKinematics.ClosestRotation represented ideal ∨
      Real.sqrt (NormaKinematics.frobSq (represented-ideal)) ≤ rotationError)
    (hTranslation : dot direction position ≤ translation)
    (hUpper : nominal + translation + radius*((polarError+rotationError)*directionNorm+dotError) +
        posError*directionNorm ≤ upper) :
    dot direction (transformPoint ideal actualPosition point) ≤ upper ∧ norm point ≤ radius := by
  obtain ⟨hLocal, hReach⟩ :=
    local_shape_certificate shape rounded point nominal radius hp hNominal hRadius hRadiusNonnegative
  have hRotation := projection_rotation_certificate represented ideal polarError rotationError
    hPolarNonnegative hRotationNonnegative hDet hGram hIdeal
  let idealRows : Rotation := fun i j => ideal i j
  let representedRows : Rotation := fun i j => represented i j
  change dot direction (transformPoint idealRows actualPosition point) ≤ upper ∧ _
  rw [transform_projection idealRows]
  exact ⟨(translated_projection_bound idealRows representedRows direction rounded point actualPosition
      position (polarError+rotationError) dotError posError radius directionNorm nominal translation
      (add_nonneg hPolarNonnegative hRotationNonnegative) hRotation
      (norm_le_of_squared_bound _ _ hDotNonnegative hDot) hPosition hReach
      (norm_le_of_squared_bound _ _ hDirectionNonnegative hDirection) hLocal hTranslation).trans hUpper,
    hReach⟩

end NormaCollision
