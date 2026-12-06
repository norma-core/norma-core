/-
Uniform displacement can enlarge an anchor's projection for an entire
configuration interval. The motion bounds supplied to these theorems must
cover every represented material point and every parameter in the interval.
-/
namespace NormaCollision

def SweptNear (current anchor : Set Vector) (travel : ℝ) : Prop :=
  ∀ p ∈ current, ∃ q ∈ anchor, norm (p-q) ≤ travel

theorem moved_projection_bound (d : Vector) (current anchor : Set Vector)
    (travel upper : ℝ) (hTravel : SweptNear current anchor travel)
    (hAnchor : ∀ q ∈ anchor, dot d q ≤ upper) :
    ∀ p ∈ current, dot d p ≤ upper + norm d * travel := by
  intro p hp
  obtain ⟨q, hq, hMove⟩ := hTravel p hp
  have h := (le_abs_self _).trans ((abs_dot_le (p-q) d).trans
    (mul_le_mul_of_nonneg_right hMove (norm_nonnegative _)))
  rw [dot_sub, dot_comm p d, dot_comm q d, mul_comm travel] at h
  linarith [hAnchor q hq]

theorem norm_neg (d : Vector) : norm (-d) = norm d := by
  simp only [norm, normSq, Pi.neg_apply, neg_sq]

theorem swept_interval_disjoint (d : Vector) (first second : ℝ → Set Vector)
    (firstAnchor secondAnchor : Set Vector) (start finish : ℝ)
    (firstTravel secondTravel firstUpper secondUpper : ℝ)
    (hFirst : ∀ q ∈ firstAnchor, dot d q ≤ firstUpper)
    (hSecond : ∀ q ∈ secondAnchor, dot (-d) q ≤ secondUpper)
    (firstMotion : ∀ t, start ≤ t → t ≤ finish → SweptNear (first t) firstAnchor firstTravel)
    (secondMotion : ∀ t, start ≤ t → t ≤ finish → SweptNear (second t) secondAnchor secondTravel)
    (hGap : firstUpper + secondUpper + norm d * (firstTravel + secondTravel) < 0) :
    ∀ t, start ≤ t → t ≤ finish → Disjoint (first t) (second t) := by
  intro t hStart hFinish
  apply bounds_on_opposite_directions d (first t) (second t)
    (firstUpper + norm d * firstTravel) (secondUpper + norm d * secondTravel)
  · exact moved_projection_bound d (first t) firstAnchor firstTravel firstUpper
      (firstMotion t hStart hFinish) hFirst
  · rw [← norm_neg d]
    exact moved_projection_bound (-d) (second t) secondAnchor secondTravel secondUpper
      (secondMotion t hStart hFinish) hSecond
  · rw [mul_add] at hGap
    linarith

def affineJoint (start finish parameter : ℝ) : ℝ := start + parameter * (finish-start)

theorem affine_joint_interval_travel (start finish left right t : ℝ)
    (hLeft : left ≤ t) (hRight : t ≤ right) :
    |affineJoint start finish t - affineJoint start finish left| ≤
      (right-left) * |finish-start| := by
  have h : affineJoint start finish t - affineJoint start finish left =
      (t-left)*(finish-start) := by
    unfold affineJoint
    ring
  rw [h, abs_mul, abs_of_nonneg (sub_nonneg.mpr hLeft)]
  exact mul_le_mul_of_nonneg_right (sub_le_sub_right hRight _) (abs_nonneg _)

open Matrix
open scoped BigOperators

private def cosineCoefficient (x y z : ℝ) : Rotation :=
  !![1-x^2, -x*y, -x*z; -y*x, 1-y^2, -y*z; -z*x, -z*y, 1-z^2]

private def sineCoefficient (x y z : ℝ) : Rotation :=
  !![0, -z, y; z, 0, -x; -y, x, 0]

theorem rodrigues_entry_travel (x y z q p : ℝ) (hAxis : x^2+y^2+z^2=1)
    (i j : Fin 3) :
    |NormaKinematics.rodrigues x y z (Real.cos q) (Real.sin q) i j -
      NormaKinematics.rodrigues x y z (Real.cos p) (Real.sin p) i j| ≤ 2*|q-p| := by
  have hxSq : x^2 ≤ 1 := by nlinarith only [hAxis, sq_nonneg y, sq_nonneg z]
  have hySq : y^2 ≤ 1 := by nlinarith only [hAxis, sq_nonneg x, sq_nonneg z]
  have hzSq : z^2 ≤ 1 := by nlinarith only [hAxis, sq_nonneg x, sq_nonneg y]
  obtain ⟨hx, hy, hz⟩ := NormaKinematics.unit_axis_components x y z hAxis
  have diag (w : ℝ) (hw : w^2 ≤ 1) : |1-w^2| ≤ 1 := by
    rw [abs_of_nonneg (sub_nonneg.mpr hw)]
    linarith only [sq_nonneg w]
  have crossBound (a b : ℝ) (ha : |a| ≤ 1) (hb : |b| ≤ 1) : |a| * |b| ≤ 1 := by
    simpa only [one_mul] using mul_le_mul ha hb (abs_nonneg b) zero_le_one
  have hc : |cosineCoefficient x y z i j| ≤ 1 := by
    fin_cases i <;> fin_cases j <;> norm_num [cosineCoefficient] <;>
      first | exact diag _ (by assumption) | exact crossBound _ _ (by assumption) (by assumption)
  have hs : |sineCoefficient x y z i j| ≤ 1 := by
    fin_cases i <;> fin_cases j <;> norm_num [sineCoefficient] <;> assumption
  have hDifference :
      NormaKinematics.rodrigues x y z (Real.cos q) (Real.sin q) i j -
        NormaKinematics.rodrigues x y z (Real.cos p) (Real.sin p) i j =
      cosineCoefficient x y z i j * (Real.cos q-Real.cos p) +
      sineCoefficient x y z i j * (Real.sin q-Real.sin p) := by
    fin_cases i <;> fin_cases j <;>
      norm_num [NormaKinematics.rodrigues, cosineCoefficient, sineCoefficient] <;> ring
  rw [hDifference]
  apply (abs_add_le ..).trans
  rw [abs_mul, abs_mul, two_mul]
  exact add_le_add
    (by simpa only [one_mul] using (mul_le_mul hc (Real.abs_cos_sub_cos_le q p)
      (abs_nonneg _) zero_le_one))
    (by simpa only [one_mul] using (mul_le_mul hs (Real.abs_sin_sub_sin_le q p)
      (abs_nonneg _) zero_le_one))

theorem revolute_point_travel (x y z q p : ℝ) (hAxis : x^2+y^2+z^2=1)
    (point : Vector) :
    let a := NormaKinematics.rodrigues x y z (Real.cos q) (Real.sin q)
    let b := NormaKinematics.rodrigues x y z (Real.cos p) (Real.sin p)
    norm (transformPoint a 0 point - transformPoint b 0 point) ≤ 6 * |q-p| * norm point := by
  intro a b
  let difference : Rotation := fun i j => a j i-b j i
  have hentry (i j : Fin 3) : (difference i j)^2 ≤ (2*|q-p|)^2 := by
    rw [← sq_abs]
    exact (sq_le_sq₀ (abs_nonneg _) (by positivity)).mpr
      (rodrigues_entry_travel x y z q p hAxis j i)
  have hFrob : frobeniusSq difference ≤ (6*|q-p|)^2 := by
    calc
      _ ≤ ∑ _ : Fin 3, ∑ _ : Fin 3, (2*|q-p|)^2 :=
        Finset.sum_le_sum fun i _ => Finset.sum_le_sum fun j _ => hentry j i
      _ = _ := by simp only [Fin.sum_univ_three]; ring
  have haction : transformPoint a 0 point - transformPoint b 0 point =
      transposeProject difference point := by
    funext i
    simp only [transformPoint, transposeProject, difference, Pi.sub_apply, Pi.zero_apply,
      dot, Fin.sum_univ_three]
    ring
  rw [haction]
  exact transposeProject_le difference point _ (by positivity) hFrob

theorem prismatic_point_travel (axis point : Vector) (q p : ℝ) (hAxis : norm axis = 1) :
    norm ((fun i => point i+q*axis i) - (fun i => point i+p*axis i)) = |q-p| := by
  have h : (fun i => point i+q*axis i) - (fun i => point i+p*axis i) =
      fun i => (q-p)*axis i := by
    funext i
    simp only [Pi.sub_apply]
    ring
  rw [h]
  by_cases hqp : 0 ≤ q-p
  · rw [norm_smul _ _ hqp, hAxis, mul_one, abs_of_nonneg hqp]
  · have hn := neg_nonneg.mpr (le_of_not_ge hqp)
    have hneg : (fun i => (q-p)*axis i) = -(fun i => (-(q-p))*axis i) := by
      funext i
      simp only [Pi.neg_apply]
      ring
    rw [hneg, norm_neg, norm_smul _ _ hn, hAxis, mul_one, abs_of_neg (lt_of_not_ge hqp)]

theorem rigid_transform_distance (rotation : Matrix (Fin 3) (Fin 3) ℝ)
    (position a b : Vector) (hRotation : NormaKinematics.ProperRotation rotation) :
    norm (transformPoint rotation position a-transformPoint rotation position b) = norm (a-b) := by
  have hd : transformPoint rotation position a-transformPoint rotation position b =
      rotation *ᵥ (a-b) := by
    funext i
    simp only [transformPoint, dot, Matrix.mulVec, dotProduct, Pi.sub_apply, Fin.sum_univ_three]
    ring
  rw [hd]
  have hGram : rotationᵀ * rotation = 1 := mul_eq_one_comm.mp hRotation.1
  let d := a-b
  have hDot : dot (rotation *ᵥ d) (rotation *ᵥ d) = dot d d := by
    change (rotation *ᵥ d) ⬝ᵥ (rotation *ᵥ d) = d ⬝ᵥ d
    rw [← Matrix.dotProduct_transpose_mulVec rotation d (rotation *ᵥ d),
      Matrix.mulVec_mulVec, hGram, Matrix.one_mulVec]
  rw [dot_self, dot_self] at hDot
  apply le_antisymm
  · exact (sq_le_sq₀ (norm_nonnegative _) (norm_nonnegative _)).mp (le_of_eq hDot)
  · exact (sq_le_sq₀ (norm_nonnegative _) (norm_nonnegative _)).mp (le_of_eq hDot.symm)

theorem rigid_chain_travel_step (anchorMotion movingMotion : Vector → Vector)
    (anchorChild movingChild : Vector) (childTravel jointTravel : ℝ)
    (hRigid : ∀ a b, norm (anchorMotion a-anchorMotion b) = norm (a-b))
    (hChild : norm (movingChild-anchorChild) ≤ childTravel)
    (hJoint : norm (movingMotion movingChild-anchorMotion movingChild) ≤ jointTravel) :
    norm (movingMotion movingChild-anchorMotion anchorChild) ≤ jointTravel+childTravel := by
  have hsplit : movingMotion movingChild-anchorMotion anchorChild =
      (movingMotion movingChild-anchorMotion movingChild) +
      (anchorMotion movingChild-anchorMotion anchorChild) := by abel
  rw [hsplit]
  apply (norm_add ..).trans
  rw [hRigid]
  exact add_le_add hJoint hChild

/-- Per-joint motion certificates composed from the material point toward the base. -/
inductive SerialTravel : Vector → Vector → ℝ → Prop
  | point (p : Vector) : SerialTravel p p 0
  | joint {a b : Vector} {downstream joint : ℝ} (anchor moved : Vector → Vector)
      (remainingChain : SerialTravel a b downstream)
      (rigid : ∀ x y, norm (anchor x-anchor y) = norm (x-y))
      (jointTravel : norm (moved b-anchor b) ≤ joint) :
      SerialTravel (anchor a) (moved b) (joint+downstream)

theorem serial_chain_travel {anchor moved : Vector} {travel : ℝ}
    (chain : SerialTravel anchor moved travel) : norm (moved-anchor) ≤ travel := by
  induction chain with
  | point p =>
    rw [sub_self]
    simp [norm, normSq]
  | joint _ _ _ rigid jointTravel ih =>
    exact rigid_chain_travel_step _ _ _ _ _ _ rigid ih jointTravel

end NormaCollision
