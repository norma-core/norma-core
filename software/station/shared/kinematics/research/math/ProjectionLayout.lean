/-
Relate the scalar row-major C witness to the geometric projection theorem.
The runtime must establish these scalar inequalities and the goal-pose bounds.
-/
namespace NormaCollision

open Matrix NormaKinematics NormaFKTrace
open scoped BigOperators

def cProjectionColumn (entries : Fin 9 → ℝ) (u : Vector) (k : Fin 3) : ℝ :=
  entries ⟨k.val, by omega⟩ * u 0 +
  entries ⟨3+k.val, by omega⟩ * u 1 +
  entries ⟨6+k.val, by omega⟩ * u 2

def cProjectionDot (p u : Vector) : ℝ := p 0*u 0+p 1*u 1+p 2*u 2

def cProjectionSquare (u : Vector) : ℝ := u 0*u 0+u 1*u 1+u 2*u 2

def cProjectionGram (r : Fin 9 → ℝ) (i j : Fin 3) : ℝ :=
  r ⟨3*i.val, by omega⟩ * r ⟨3*j.val, by omega⟩ +
  r ⟨3*i.val+1, by omega⟩ * r ⟨3*j.val+1, by omega⟩ +
  r ⟨3*i.val+2, by omega⟩ * r ⟨3*j.val+2, by omega⟩

theorem projection_column_layout (r : Fin 9 → ℝ) (u : Vector) (k : Fin 3) :
    cProjectionColumn r u k = transposeProject (rowMajor r) u k := by
  simp [cProjectionColumn, transposeProject, rowMajor, dot, Fin.sum_univ_three]

theorem projection_dot_layout (p u : Vector) : cProjectionDot p u = dot p u := by
  simp [cProjectionDot, dot, Fin.sum_univ_three]

theorem projection_square_layout (u : Vector) : cProjectionSquare u = normSq u := by
  simp [cProjectionSquare, normSq, Fin.sum_univ_three, pow_two]

theorem projection_gram_layout (r : Fin 9 → ℝ) (i j : Fin 3) :
    cProjectionGram r i j = (rowMajor r * (rowMajor r).transpose) i j := by
  simp [cProjectionGram, Matrix.mul_apply, Matrix.transpose_apply, rowMajor, Fin.sum_univ_three]

def cLocalNominal (u : Vector) (upper : ℝ) : LocalShape → Prop
  | .box e => e 0*|u 0|+e 1*|u 1|+e 2*|u 2| ≤ upper
  | .cylinder r h => r * Real.sqrt (u 0*u 0+u 1*u 1)+h*|u 2| ≤ upper
  | .sphere a r => cProjectionDot a u+r*Real.sqrt (cProjectionSquare u) ≤ upper
  | .capsule a b r =>
      cProjectionDot a u+r*Real.sqrt (cProjectionSquare u) ≤ upper ∧
      cProjectionDot b u+r*Real.sqrt (cProjectionSquare u) ≤ upper
  | .convex vertices => ∀ j, cProjectionDot (vertices j) u ≤ upper

def cLocalRadius (radius : ℝ) : LocalShape → Prop
  | .box e => Real.sqrt (cProjectionSquare e) ≤ radius
  | .cylinder r h => Real.sqrt (r*r+h*h) ≤ radius
  | .sphere a r => Real.sqrt (cProjectionSquare a)+r ≤ radius
  | .capsule a b r => Real.sqrt (cProjectionSquare a)+r ≤ radius ∧
      Real.sqrt (cProjectionSquare b)+r ≤ radius
  | .convex vertices => ∀ j, Real.sqrt (cProjectionSquare (vertices j)) ≤ radius

theorem projection_nominal_layout (shape : LocalShape) (u : Vector) (upper : ℝ) :
    cLocalNominal u upper shape ↔ shape.NominalBound u upper := by
  cases shape <;> simp [cLocalNominal, LocalShape.NominalBound, projection_dot_layout, dot_comm,
    projection_square_layout, norm, normSq, horizontal, Fin.sum_univ_three, pow_two]

theorem projection_radius_layout (shape : LocalShape) (radius : ℝ) :
    cLocalRadius radius shape ↔ shape.RadiusBound radius := by
  cases shape <;> simp [cLocalRadius, LocalShape.RadiusBound, projection_square_layout, norm, pow_two]

def cColumnErrorSum (r : Fin 9 → ℝ) (u v : Vector) : ℝ :=
  |v 0-cProjectionColumn r u 0|+|v 1-cProjectionColumn r u 1|+|v 2-cProjectionColumn r u 2|

/-- Convert the C projection fields into the anchor witness for the geometric
theorem. The two ideal pose bounds come from the stationary or FK trace. -/
theorem projection_anchor_layout (shape : LocalShape) (stored : CPose) (ideal : ChainPose)
    (u rounded : Vector) (upper radius rotationError positionError directionNorm dotError
    polarError nominal translation : ℝ)
    (hRotation : 0 ≤ rotationError) (_hPosition : 0 ≤ positionError)
    (hDirection : 0 ≤ directionNorm) (_hRound : 0 ≤ dotError) (hPolar : 0 ≤ polarError)
    (hRadius : 0 ≤ radius ∧ cLocalRadius radius shape)
    (hNominal : cLocalNominal rounded nominal shape)
    (hDirectionSquare : cProjectionSquare u ≤ directionNorm*directionNorm)
    (hColumn : cColumnErrorSum stored.r u rounded ≤ dotError)
    (hGram : ∀ i j, 4*|cProjectionGram stored.r i j-(if i=j then 1 else 0)| ≤ polarError)
    (hDet : 0 < determinantPolynomial stored.r)
    (hTranslation : cProjectionDot stored.p u ≤ translation)
    (hUpper : nominal + translation + radius*((polarError+rotationError)*directionNorm+dotError) +
      positionError*directionNorm ≤ upper)
    (hIdealRotation : ClosestRotation (represented stored).rotation ideal.rotation ∨
      Real.sqrt (frobSq ((represented stored).rotation-ideal.rotation)) ≤ rotationError)
    (hIdealPosition : norm (ideal.position-(represented stored).position) ≤ positionError) :
    Nonempty (AnchorProjection shape ideal u upper radius) := by
  refine ⟨{
    stored := represented stored
    rounded := rounded
    nominal := nominal
    translation := translation
    directionNorm := directionNorm
    dotError := dotError
    polarError := polarError
    rotationError := rotationError
    positionError := positionError
    nominalCovers := (projection_nominal_layout shape rounded nominal).mp hNominal
    radiusCovers := (projection_radius_layout shape radius).mp hRadius.2
    radiusNonnegative := hRadius.1
    directionCovers := by simpa [projection_square_layout, pow_two] using hDirectionSquare
    directionNonnegative := hDirection
    componentErrorsCover := by
      simpa only [cColumnErrorSum, projection_column_layout, represented, Pi.sub_apply, abs_sub_comm] using hColumn
    polarNonnegative := hPolar
    rotationNonnegative := hRotation
    determinantPositive := by simpa [represented, rowMajor_det] using hDet
    gramCovers := ?_
    idealRotation := hIdealRotation
    idealPosition := hIdealPosition
    translationCovers := by simpa only [projection_dot_layout, dot_comm, represented] using hTranslation
    upperCovers := hUpper }⟩
  intro i j
  simpa [projection_gram_layout, represented, Matrix.sub_apply, Matrix.one_apply] using hGram i j

end NormaCollision
