/-
Exact support and separation bounds for the Station collision certificate.
The bounds on the represented dot products, shape radii, rotations and
translations are supplied by the separately verified C computations.
-/
import Mathlib.Analysis.Matrix.Normed
import Mathlib.Tactic

open scoped BigOperators

namespace NormaCollision

abbrev Vector := Fin 3 → ℝ
abbrev Rotation := Fin 3 → Vector

def dot (a b : Vector) : ℝ := ∑ i, a i * b i
def normSq (a : Vector) : ℝ := ∑ i, (a i)^2
noncomputable def norm (a : Vector) : ℝ := Real.sqrt (normSq a)

theorem normSq_nonnegative (a : Vector) : 0 ≤ normSq a := by
  exact Finset.sum_nonneg fun i _ => sq_nonneg (a i)

theorem norm_nonnegative (a : Vector) : 0 ≤ norm a := Real.sqrt_nonneg _

theorem norm_squared (a : Vector) : (norm a)^2 = normSq a :=
  Real.sq_sqrt (normSq_nonnegative a)

theorem abs_dot_le (a b : Vector) : |dot a b| ≤ norm a * norm b := by
  apply (sq_le_sq₀ (abs_nonneg _) (mul_nonneg (norm_nonnegative _) (norm_nonnegative _))).mp
  rw [sq_abs, mul_pow, norm_squared, norm_squared]
  simp only [dot, normSq, Fin.sum_univ_three]
  nlinarith only [sq_nonneg (a 0 * b 1 - a 1 * b 0), sq_nonneg (a 0 * b 2 - a 2 * b 0),
    sq_nonneg (a 1 * b 2 - a 2 * b 1)]

theorem norm_le_of_squared_bound (a : Vector) (r : ℝ) (hr : 0 ≤ r)
    (h : normSq a ≤ r^2) : norm a ≤ r := by
  apply (sq_le_sq₀ (norm_nonnegative _) hr).mp
  rwa [norm_squared]

def transposeProject (a : Rotation) (d : Vector) : Vector :=
  fun i => dot (fun j => a j i) d

def frobeniusSq (a : Rotation) : ℝ := ∑ i, normSq (fun j => a j i)

theorem transposeProject_le (a : Rotation) (d : Vector) (r : ℝ)
    (hr : 0 ≤ r) (ha : frobeniusSq a ≤ r^2) : norm (transposeProject a d) ≤ r * norm d := by
  apply norm_le_of_squared_bound _ _ (mul_nonneg hr (norm_nonnegative _))
  rw [mul_pow, norm_squared]
  calc
    normSq (transposeProject a d) ≤ ∑ i, normSq (fun j => a j i) * normSq d := by
      apply Finset.sum_le_sum
      intro i _
      have h := (sq_le_sq₀ (abs_nonneg _) (mul_nonneg
        (norm_nonnegative (fun j => a j i)) (norm_nonnegative d))).mpr
        (abs_dot_le (fun j => a j i) d)
      rwa [sq_abs, mul_pow, norm_squared, norm_squared] at h
    _ = frobeniusSq a * normSq d := by simp only [frobeniusSq, Finset.sum_mul]
    _ ≤ r^2 * normSq d := mul_le_mul_of_nonneg_right ha (normSq_nonnegative _)

theorem dot_add (a b c : Vector) : dot (a+b) c = dot a c + dot b c := by
  simp only [dot, Pi.add_apply, add_mul, Finset.sum_add_distrib]

theorem dot_sub (a b c : Vector) : dot (a-b) c = dot a c - dot b c := by
  simp only [dot, Pi.sub_apply, sub_mul, Finset.sum_sub_distrib]

theorem dot_comm (a b : Vector) : dot a b = dot b a := by
  simp only [dot, mul_comm (a _)]

theorem dot_transpose_sub (a b : Rotation) (d : Vector) :
    transposeProject (a-b) d = transposeProject a d - transposeProject b d := by
  funext i
  exact dot_sub (fun j => a j i) (fun j => b j i) d

theorem translated_projection_bound (ideal represented : Rotation)
    (direction rounded point actualPosition position : Vector)
    (rotError dotError posError radius directionNorm nominal translation : ℝ)
    (hRot : 0 ≤ rotError) (hMatrix : frobeniusSq (ideal-represented) ≤ rotError^2)
    (hDot : norm (transposeProject represented direction - rounded) ≤ dotError)
    (hPosition : norm (actualPosition-position) ≤ posError)
    (hRadius : norm point ≤ radius) (hDirection : norm direction ≤ directionNorm)
    (hNominal : dot rounded point ≤ nominal) (hTranslation : dot direction position ≤ translation) :
    dot (transposeProject ideal direction) point + dot direction actualPosition ≤
      nominal + translation + radius * (rotError * directionNorm + dotError) +
      posError * directionNorm := by
  have hr := le_trans (norm_nonnegative point) hRadius
  have hd := le_trans (norm_nonnegative direction) hDirection
  have he := le_trans (norm_nonnegative _) hDot
  have hMatrixDot := transposeProject_le (ideal-represented) direction rotError hRot hMatrix
  have hMatrixProjection := abs_dot_le (transposeProject (ideal-represented) direction) point
  have hDotProjection := abs_dot_le (transposeProject represented direction - rounded) point
  have hPositionProjection := abs_dot_le (actualPosition-position) direction
  have h1 := (le_abs_self _).trans (hMatrixProjection.trans
    (mul_le_mul (hMatrixDot.trans (mul_le_mul_of_nonneg_left hDirection hRot))
      hRadius (norm_nonnegative _) (mul_nonneg hRot hd)))
  have h2 := (le_abs_self _).trans
    (hDotProjection.trans (mul_le_mul hDot hRadius (norm_nonnegative _) he))
  have h3 := (le_abs_self _).trans (hPositionProjection.trans
    (mul_le_mul hPosition hDirection (norm_nonnegative _) (le_trans (norm_nonnegative _) hPosition)))
  rw [dot_transpose_sub, dot_sub] at h1
  rw [dot_sub] at h2 h3
  rw [dot_comm actualPosition direction, dot_comm position direction] at h3
  rw [mul_add, mul_comm radius (rotError * directionNorm), mul_comm radius dotError]
  linarith

def transformPoint (r : Rotation) (position point : Vector) : Vector :=
  fun i => dot (r i) point + position i

theorem transform_projection (r : Rotation) (position point direction : Vector) :
    dot direction (transformPoint r position point) =
      dot (transposeProject r direction) point + dot direction position := by
  simp only [dot, transformPoint, transposeProject, Fin.sum_univ_three]
  ring

theorem dot_self (x : Vector) : dot x x = (norm x)^2 := by
  rw [norm_squared]
  simp only [dot, normSq, pow_two]

theorem norm_add (a b : Vector) : norm (a+b) ≤ norm a + norm b := by
  have ha := norm_nonnegative a
  have hb := norm_nonnegative b
  apply norm_le_of_squared_bound _ _ (add_nonneg ha hb)
  have he : normSq (a+b) = (norm a)^2 + (norm b)^2 + 2 * dot a b := by
    simp only [norm_squared, normSq, dot, Pi.add_apply, Fin.sum_univ_three]
    ring
  rw [he]
  have h := (le_abs_self (dot a b)).trans (abs_dot_le a b)
  nlinarith only [h]

theorem norm_smul (t : ℝ) (x : Vector) (ht : 0 ≤ t) :
    norm (fun i => t * x i) = t * norm x := by
  apply le_antisymm
  · apply norm_le_of_squared_bound _ _ (mul_nonneg ht (norm_nonnegative _))
    simp only [mul_pow, norm_squared, normSq, Finset.mul_sum, le_refl]
  · apply (sq_le_sq₀ (mul_nonneg ht (norm_nonnegative _)) (norm_nonnegative _)).mp
    simp only [mul_pow, norm_squared, normSq, Finset.mul_sum, le_refl]

theorem box_bounds (point d halfExtents : Vector)
    (hx : ∀ i, |point i| ≤ halfExtents i) :
    dot d point ≤ ∑ i, halfExtents i * |d i| ∧ norm point ≤ norm halfExtents := by
  constructor
  · apply Finset.sum_le_sum
    intro i _
    have h := (le_abs_self _).trans (show |d i * point i| ≤ halfExtents i * |d i| by
      rw [abs_mul, mul_comm (halfExtents i)]
      exact mul_le_mul_of_nonneg_left (hx i) (abs_nonneg _))
    exact h
  · apply norm_le_of_squared_bound _ _ (norm_nonnegative _)
    rw [norm_squared]
    apply Finset.sum_le_sum
    intro i _
    rw [← sq_abs (point i)]
    exact (sq_le_sq₀ (abs_nonneg _) ((abs_nonneg _).trans (hx i))).mpr (hx i)

theorem sphere_bounds (offset d center : Vector) (radius : ℝ)
    (hRadius : norm offset ≤ radius) :
    dot d (center+offset) ≤ dot d center + radius * norm d ∧
    norm (center+offset) ≤ norm center + radius := by
  have h := (le_abs_self _).trans (abs_dot_le offset d)
  have h' := mul_le_mul_of_nonneg_right hRadius (norm_nonnegative d)
  constructor
  · rw [dot_comm d (center+offset), dot_add, dot_comm center d]
    exact add_le_add_right (h.trans h') _
  · exact (norm_add center offset).trans (add_le_add_right hRadius _)

theorem linear_center_bounds (a b d : Vector) (t : ℝ) (ht : 0 ≤ t) (ht' : t ≤ 1) :
    let center : Vector := fun i => (1-t)*a i+t*b i
    dot d center ≤ max (dot d a) (dot d b) ∧ norm center ≤ max (norm a) (norm b) := by
  intro center
  have h1 : 0 ≤ 1-t := sub_nonneg.mpr ht'
  have proj : dot d center = (1-t)*dot d a+t*dot d b := by
    simp only [center, dot, Fin.sum_univ_three]
    ring
  constructor
  · rw [proj]
    have h := add_le_add (mul_le_mul_of_nonneg_left (le_max_left (dot d a) (dot d b)) h1)
      (mul_le_mul_of_nonneg_left (le_max_right (dot d a) (dot d b)) ht)
    simpa only [← add_mul, sub_add_cancel, one_mul] using h
  · have h := norm_add (fun i => (1-t)*a i) (fun i => t*b i)
    rw [norm_smul _ _ h1, norm_smul _ _ ht] at h
    apply h.trans
    have hu := add_le_add (mul_le_mul_of_nonneg_left (le_max_left (norm a) (norm b)) h1)
      (mul_le_mul_of_nonneg_left (le_max_right (norm a) (norm b)) ht)
    simpa only [← add_mul, sub_add_cancel, one_mul] using hu

theorem capsule_bounds (a b offset d : Vector) (t radius : ℝ)
    (ht : 0 ≤ t) (ht' : t ≤ 1) (hRadius : norm offset ≤ radius) :
    let point : Vector := fun i => (1-t)*a i+t*b i+offset i
    dot d point ≤ max (dot d a) (dot d b) + radius*norm d ∧
    norm point ≤ max (norm a) (norm b) + radius := by
  intro point
  obtain ⟨hp, hn⟩ := linear_center_bounds a b d t ht ht'
  obtain ⟨hsp, hsn⟩ := sphere_bounds offset d (fun i => (1-t)*a i+t*b i) radius hRadius
  exact ⟨hsp.trans (add_le_add_left hp _), hsn.trans (add_le_add_left hn _)⟩

def horizontal (a : Vector) : Vector := ![a 0, a 1, 0]

theorem cylinder_bounds (point d : Vector) (radius halfHeight : ℝ)
    (hr : norm (horizontal point) ≤ radius) (hh : |point 2| ≤ halfHeight) :
    dot d point ≤ radius * norm (horizontal d) + halfHeight * |d 2| ∧
    norm point ≤ Real.sqrt (radius^2+halfHeight^2) := by
  constructor
  · have hp := (le_abs_self _).trans (abs_dot_le (horizontal point) (horizontal d))
    have hu := hp.trans (mul_le_mul_of_nonneg_right hr (norm_nonnegative _))
    have hv := (le_abs_self (d 2 * point 2)).trans (show |d 2 * point 2| ≤ halfHeight * |d 2| by
      rw [mul_comm halfHeight, abs_mul]
      exact mul_le_mul_of_nonneg_left hh (abs_nonneg _))
    simp [dot, horizontal, Fin.sum_univ_three] at hu ⊢
    linarith
  · apply norm_le_of_squared_bound _ _ (Real.sqrt_nonneg _)
    rw [Real.sq_sqrt (add_nonneg (sq_nonneg _) (sq_nonneg _))]
    have hp := (sq_le_sq₀ (norm_nonnegative _) ((norm_nonnegative _).trans hr)).mpr hr
    rw [norm_squared] at hp
    have hz := (sq_le_sq₀ (abs_nonneg _) ((abs_nonneg _).trans hh)).mpr hh
    rw [sq_abs] at hz
    simp [normSq, horizontal, Fin.sum_univ_three] at hp ⊢
    linarith

theorem convex_projection_bound {n : ℕ} (vertices : Fin n → Vector)
    (weights : Fin n → ℝ) (hWeights : ∀ i, 0 ≤ weights i)
    (hTotal : ∑ i, weights i = 1) (d : Vector) (upper : ℝ)
    (hVertices : ∀ i, dot d (vertices i) ≤ upper) :
    dot d (fun j => ∑ i, weights i * vertices i j) ≤ upper := by
  have hdot : dot d (fun j => ∑ i, weights i * vertices i j) =
      ∑ i, weights i * dot d (vertices i) := by
    simp only [dot, Finset.mul_sum]
    rw [Finset.sum_comm]
    congr 1
    ext i
    apply Finset.sum_congr rfl
    intro j _
    ring
  rw [hdot]
  calc
    _ ≤ ∑ i, weights i * upper :=
      Finset.sum_le_sum fun i _ => mul_le_mul_of_nonneg_left (hVertices i) (hWeights i)
    _ = upper := by rw [← Finset.sum_mul, hTotal, one_mul]

theorem convex_radius_bound {n : ℕ} (vertices : Fin n → Vector) (weights : Fin n → ℝ)
    (hWeights : ∀ i, 0 ≤ weights i) (hTotal : ∑ i, weights i = 1)
    (radius : ℝ) (hr : 0 ≤ radius) (hRadius : ∀ i, norm (vertices i) ≤ radius) :
    norm (fun j => ∑ i, weights i * vertices i j) ≤ radius := by
  let point : Vector := fun j => ∑ i, weights i * vertices i j
  have h := convex_projection_bound vertices weights hWeights hTotal point (norm point * radius)
    (fun i => (le_abs_self _).trans
      ((abs_dot_le point (vertices i)).trans (mul_le_mul_of_nonneg_left (hRadius i) (norm_nonnegative _))))
  change dot point point ≤ norm point * radius at h
  rw [dot_self] at h
  change norm point ≤ radius
  by_cases hn : norm point = 0
  · rwa [hn]
  · have hp : 0 < norm point := lt_of_le_of_ne (norm_nonnegative _) (Ne.symm hn)
    exact le_of_mul_le_mul_left (by nlinarith only [h]) hp

theorem separation_from_upper_bounds (direction : Vector) (a b : Set Vector)
    (aUpper bUpper : ℝ) (hA : ∀ p ∈ a, dot direction p ≤ aUpper)
    (hB : ∀ p ∈ b, dot direction p ≥ -bUpper) (hGap : aUpper+bUpper < 0) :
    Disjoint a b := by
  apply Set.disjoint_left.mpr
  intro p hpa hpb
  have hu := hA p hpa
  have hl := hB p hpb
  linarith

theorem bounds_on_opposite_directions (direction : Vector) (a b : Set Vector)
    (aUpper bUpper : ℝ) (hA : ∀ p ∈ a, dot direction p ≤ aUpper)
    (hB : ∀ p ∈ b, dot (-direction) p ≤ bUpper) (hGap : aUpper+bUpper < 0) :
    Disjoint a b := by
  apply separation_from_upper_bounds direction a b aUpper bUpper hA _ hGap
  intro p hp
  have hb := hB p hp
  simp only [dot, Pi.neg_apply, neg_mul, Finset.sum_neg_distrib] at hb
  linarith [hb, show dot direction p = ∑ i, direction i * p i by rfl]

end NormaCollision
