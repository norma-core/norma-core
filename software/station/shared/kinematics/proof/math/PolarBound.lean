/-
Exact geometric component of the Station C pose error budget.

The IEEE implementation is verified separately by Frama-C/WP. This file proves
that its exact Gram-entry allowance bounds the distance to a closest proper
rotation, and that the chord-to-angle polynomial bounds the principal angle.
It also proves local Rodrigues and prismatic error bounds from explicit IEEE
entry-error, axis-normalization and conditional libm accuracy premises, plus one
rigid-composition error recurrence including underflow and ideal travel. A full
prefix induction propagates those contracts through origin/motion pairs and the
tool transform, then bounds ideal endpoint acceptance. The C/WP bridge must still
identify the actual trace and discharge every premise. This does not qualify
platform libm or prove the complete solver. No Station runtime dependency is introduced.
-/
import Mathlib.Analysis.Matrix.Normed
import Mathlib.Analysis.Matrix.PosDef
import Mathlib.Analysis.SpecialFunctions.Trigonometric.Bounds
import Mathlib.Analysis.SpecialFunctions.Trigonometric.Inverse
import Mathlib.Analysis.Real.Pi.Bounds
import Mathlib.Tactic

open Matrix
open scoped BigOperators ComplexOrder
set_option maxHeartbeats 800000
set_option exponentiation.threshold 400
namespace NormaKinematics
variable {n : Type*} [Fintype n] [DecidableEq n]

/-- Squared Frobenius norm; all entries are exact represented reals. -/
def frobSq (A : Matrix n n ℝ) : ℝ := (A * Aᵀ).trace

omit [DecidableEq n] in
lemma frobSq_sum (A : Matrix n n ℝ) :
    frobSq A = ∑ i, ∑ j, (A i j)^2 := by
  simp [frobSq, Matrix.trace, Matrix.mul_apply, pow_two]

omit [DecidableEq n] in
lemma frobSq_nonneg (A : Matrix n n ℝ) : 0 ≤ frobSq A := by
  rw [frobSq_sum]
  positivity

lemma frobSq_right (A Q : Matrix n n ℝ) (hQ : Q * Qᵀ = 1) :
    frobSq (A * Q) = frobSq A := by
  simp only [frobSq, transpose_mul]
  congr 1
  calc
    A * Q * (Qᵀ * Aᵀ) = A * (Q * Qᵀ) * Aᵀ := by simp only [Matrix.mul_assoc]
    _ = A * Aᵀ := by rw [hQ, mul_one]

lemma frobSq_left (Q A : Matrix n n ℝ) (hQ : Qᵀ * Q = 1) :
    frobSq (Q * A) = frobSq A := by
  simp only [frobSq, transpose_mul]
  calc
    (Q * A * (Aᵀ * Qᵀ)).trace = ((Q * (A * Aᵀ)) * Qᵀ).trace := by
      simp only [Matrix.mul_assoc]
    _ = ((Qᵀ * Q) * (A * Aᵀ)).trace := by rw [Matrix.trace_mul_cycle]
    _ = (A * Aᵀ).trace := by rw [hQ, one_mul]

lemma frobSq_diagonal (d : n → ℝ) : frobSq (diagonal d) = ∑ i, (d i)^2 := by
  simp [frobSq, Matrix.diagonal_mul_diagonal, pow_two]

lemma frobSq_conjugate (U : Matrix n n ℝ) (d : n → ℝ)
    (hU : Uᵀ * U = 1) :
    frobSq (U * diagonal d * Uᵀ) = ∑ i, (d i)^2 := by
  rw [frobSq_right _ _ (by simpa using hU), frobSq_left _ _ hU, frobSq_diagonal]

lemma nonnegative_spectral_distance (s : ℝ) (hs : 0 ≤ s) :
    (s - 1)^2 ≤ (s^2 - 1)^2 := by
  have h := mul_nonneg (mul_nonneg hs (show 0 ≤ s + 2 by linarith)) (sq_nonneg (s - 1))
  nlinarith

/-- Quantitative spectral step, with the orthogonal basis checked explicitly. -/
theorem spectral_distance (U : Matrix n n ℝ) (s : n → ℝ)
    (hU : Uᵀ * U = 1) (hU' : U * Uᵀ = 1) (hs : ∀ i, 0 ≤ s i) :
    frobSq (U * diagonal s * Uᵀ - 1) ≤
      frobSq ((U * diagonal s * Uᵀ) * (U * diagonal s * Uᵀ) - 1) := by
  have hsub (d : n → ℝ) :
      U * diagonal d * Uᵀ - 1 = U * diagonal (fun i => d i - 1) * Uᵀ := by
    rw [← Matrix.diagonal_sub, Matrix.diagonal_one, mul_sub, sub_mul, mul_one, hU']
  have hsq : (U * diagonal s * Uᵀ) * (U * diagonal s * Uᵀ) =
      U * diagonal (fun i => (s i)^2) * Uᵀ := by
    calc
      _ = U * diagonal s * (Uᵀ * U) * diagonal s * Uᵀ := by simp only [Matrix.mul_assoc]
      _ = U * diagonal (fun i => (s i)^2) * Uᵀ := by
        rw [hU, mul_one, Matrix.mul_assoc U, Matrix.diagonal_mul_diagonal]
        simp only [pow_two]
  rw [hsq, hsub, hsub, frobSq_conjugate _ _ hU, frobSq_conjugate _ _ hU]
  exact Finset.sum_le_sum fun i _ => nonnegative_spectral_distance (s i) (hs i)

/-- Construct the positive square root from the checked spectral theorem. -/
theorem positive_sqrt_distance (G : Matrix n n ℝ) (hG : G.PosDef) :
    ∃ S : Matrix n n ℝ, S.PosDef ∧ S * S = G ∧
      frobSq (S - 1) ≤ frobSq (G - 1) := by
  let U := hG.isHermitian.eigenvectorUnitary
  have hU : (U : Matrix n n ℝ)ᵀ * U = 1 := by
    simpa only [Unitary.coe_star, star_eq_conjTranspose, conjTranspose_eq_transpose_of_trivial] using
      Unitary.coe_star_mul_self U
  have hU' : (U : Matrix n n ℝ) * (U : Matrix n n ℝ)ᵀ = 1 := by
    simpa only [Unitary.coe_star, star_eq_conjTranspose, conjTranspose_eq_transpose_of_trivial] using
      Unitary.coe_mul_star_self U
  let s : n → ℝ := fun i => Real.sqrt (hG.isHermitian.eigenvalues i)
  have hs : ∀ i, 0 < s i := fun i => Real.sqrt_pos.mpr (hG.eigenvalues_pos i)
  let S : Matrix n n ℝ := U * diagonal s * (U : Matrix n n ℝ)ᵀ
  have hS : S.PosDef := by
    have hd : (diagonal s).PosDef := posDef_diagonal_iff.mpr hs
    simpa only [S, star_eq_conjTranspose, conjTranspose_eq_transpose_of_trivial] using
      (Matrix.IsUnit.posDef_star_right_conjugate_iff (Unitary.isUnit_coe (U := U))).mpr hd
  have hSS : S * S = G := by
    calc
      S * S = U * diagonal s * ((U : Matrix n n ℝ)ᵀ * U) * diagonal s *
          (U : Matrix n n ℝ)ᵀ := by simp only [S, Matrix.mul_assoc]
      _ = U * diagonal (fun i => (s i)^2) * (U : Matrix n n ℝ)ᵀ := by
        rw [hU, mul_one, Matrix.mul_assoc (U : Matrix n n ℝ), diagonal_mul_diagonal]
        simp only [pow_two]
      _ = G := by
        have he : (fun i => (s i)^2) = hG.isHermitian.eigenvalues := by
          funext i
          exact Real.sq_sqrt (le_of_lt (hG.eigenvalues_pos i))
        rw [he]
        simpa only [Unitary.conjStarAlgAut_apply, star_eq_conjTranspose,
          conjTranspose_eq_transpose_of_trivial, RCLike.ofReal_real_eq_id,
          Function.id_comp] using hG.isHermitian.spectral_theorem.symm
  have hdistance := spectral_distance (U : Matrix n n ℝ) s hU hU'
    (fun i => (hs i).le)
  change frobSq (S - 1) ≤ frobSq (S * S - 1) at hdistance
  have hlast : frobSq (S * S - 1) = frobSq (G - 1) :=
    congrArg (fun M => frobSq (M - 1)) hSS
  exact ⟨S, hS, hSS, hdistance.trans (le_of_eq hlast)⟩

/-- A positive-determinant matrix has a proper polar factor whose squared
Frobenius distance is bounded by the squared Gram residual. -/
theorem exists_proper_polar (A : Matrix n n ℝ) (hA : 0 < A.det) :
    ∃ S Q : Matrix n n ℝ, S.PosDef ∧ Q * Qᵀ = 1 ∧ Q.det = 1 ∧
      A = S * Q ∧ frobSq (A - Q) ≤ frobSq (A * Aᵀ - 1) := by
  have hG : (A * Aᵀ).PosDef := by
    have hp : (A * Aᵀ).PosSemidef := by
      simpa only [conjTranspose_eq_transpose_of_trivial] using
        posSemidef_self_mul_conjTranspose A
    exact hp.posDef_iff_det_ne_zero.mpr (by simp [det_mul, ne_of_gt hA])
  obtain ⟨S, hS, hSS, hroot_bound⟩ := positive_sqrt_distance (A * Aᵀ) hG
  have hSt : Sᵀ = S := hS.isHermitian.isSymm
  have hSi : IsUnit S.det := isUnit_iff_ne_zero.mpr hS.det_pos.ne'
  let Q : Matrix n n ℝ := S⁻¹ * A
  have hQ : Q * Qᵀ = 1 := by
    calc
      Q * Qᵀ = S⁻¹ * (A * Aᵀ) * S⁻¹ := by
        simp only [Q, transpose_mul, transpose_nonsing_inv, hSt, Matrix.mul_assoc]
      _ = S⁻¹ * (S * S) * S⁻¹ := by rw [hSS]
      _ = 1 := by rw [nonsing_inv_mul_cancel_left _ _ hSi, mul_nonsing_inv _ hSi]
  have hdetpos : 0 < Q.det := by
    dsimp [Q]
    rw [det_mul, det_nonsing_inv, Ring.inverse_eq_inv]
    exact mul_pos (inv_pos.mpr hS.det_pos) hA
  have hdet : Q.det = 1 := by
    have he := congrArg Matrix.det hQ
    simp only [det_mul, det_transpose, det_one] at he
    nlinarith only [he, hdetpos]
  have hfactor : A = S * Q := by
    dsimp [Q]
    rw [mul_nonsing_inv_cancel_left _ _ hSi]
  have hsub : A - Q = (S - 1) * Q := by
    calc
      A - Q = S * Q - Q := congrArg (fun M => M - Q) hfactor
      _ = (S - 1) * Q := by rw [sub_mul, one_mul]
  have hbound : frobSq (A - Q) ≤ frobSq (A * Aᵀ - 1) := by
    rw [hsub, frobSq_right _ _ hQ]
    exact hroot_bound
  exact ⟨S, Q, hS, hQ, hdet, hfactor, hbound⟩

/-- A positive-definite left polar factor realizes a nearest orthogonal matrix. -/
theorem polar_is_nearest (S Q P : Matrix n n ℝ) (hS : S.PosDef)
    (hQ : Q * Qᵀ = 1) (hP : P * Pᵀ = 1) :
    frobSq (S * Q - Q) ≤ frobSq (S * Q - P) := by
  have hSt : Sᵀ = S := hS.isHermitian.isSymm
  have hpos : 0 ≤ ((Q - P)ᵀ * S * (Q - P)).trace := by
    simpa only [conjTranspose_eq_transpose_of_trivial] using
      (hS.posSemidef.conjTranspose_mul_mul_same (Q - P)).trace_nonneg
  have hdiag (R : Matrix n n ℝ) (hR : R * Rᵀ = 1) :
      (Rᵀ * S * R).trace = S.trace := by
    rw [Matrix.trace_mul_cycle, hR, one_mul]
  have hcross : (P * Qᵀ * S).trace = (Qᵀ * S * P).trace := by
    simpa only [Matrix.mul_assoc] using (Matrix.trace_mul_comm P (Qᵀ * S))
  have hcross' : (S * Q * Pᵀ).trace = (Pᵀ * S * Q).trace := by
    rw [Matrix.trace_mul_cycle]
  have hnorm (R : Matrix n n ℝ) (hR : R * Rᵀ = 1) :
      frobSq (S * Q - R) = (S * S).trace + (1 : Matrix n n ℝ).trace -
        (S * Q * Rᵀ).trace - (R * Qᵀ * S).trace := by
    unfold frobSq
    rw [transpose_sub, transpose_mul, hSt]
    have he : (S * Q - R) * (Qᵀ * S - Rᵀ) =
        S * S + 1 - S * Q * Rᵀ - R * Qᵀ * S := by
      calc
        _ = S * (Q * Qᵀ) * S + R * Rᵀ - S * Q * Rᵀ - R * Qᵀ * S := by
          noncomm_ring
        _ = _ := by rw [hQ, hR, mul_one]
    rw [he, trace_sub, trace_sub, trace_add]
  have hcost : ((Q - P)ᵀ * S * (Q - P)).trace =
      2 * S.trace - (Pᵀ * S * Q).trace - (Qᵀ * S * P).trace := by
    rw [transpose_sub]
    have he : (Qᵀ - Pᵀ) * S * (Q - P) =
        Qᵀ * S * Q + Pᵀ * S * P - Pᵀ * S * Q - Qᵀ * S * P := by
      noncomm_ring
    rw [he, trace_sub, trace_sub, trace_add, hdiag Q hQ, hdiag P hP]
    ring
  rw [hcost] at hpos
  rw [hnorm Q hQ, hnorm P hP]
  have hSQ : S * Q * Qᵀ = S := by rw [Matrix.mul_assoc, hQ, mul_one]
  have hQS : Q * Qᵀ * S = S := by rw [hQ, one_mul]
  rw [hSQ, hQS, hcross, hcross']
  linarith only [hpos]

/-- Proper rotations and closest-point semantics use exact represented reals. -/
def ProperRotation (R : Matrix n n ℝ) : Prop := R * Rᵀ = 1 ∧ R.det = 1

def ClosestRotation (A R : Matrix n n ℝ) : Prop := ProperRotation R ∧
  ∀ P, ProperRotation P → frobSq (A - R) ≤ frobSq (A - P)

/-- Existence is proved, rather than supplied as a decomposition assumption. -/
theorem exists_closest_rotation (A : Matrix n n ℝ) (hA : 0 < A.det) :
    ∃ R, ClosestRotation A R := by
  obtain ⟨S, Q, hS, hQ, hdet, hfactor, _⟩ := exists_proper_polar A hA
  refine ⟨Q, ⟨hQ, hdet⟩, fun P hP => ?_⟩
  rw [hfactor]
  exact polar_is_nearest S Q P hS hQ hP.1

/-- Any closest proper rotation has a Gram-residual error bound. -/
theorem closest_rotation_sq_bound (A R : Matrix n n ℝ) (hA : 0 < A.det)
    (hR : ClosestRotation A R) : frobSq (A - R) ≤ frobSq (A * Aᵀ - 1) := by
  obtain ⟨S, Q, _, hQ, hdet, _, hb⟩ := exists_proper_polar A hA
  exact (hR.2 Q ⟨hQ, hdet⟩).trans hb

/-- Nine entry bounds imply a 3*delta Frobenius bound. -/
theorem three_by_three_entry_bound (G : Matrix (Fin 3) (Fin 3) ℝ) (δ : ℝ)
    (hδ : 0 ≤ δ) (hG : ∀ i j, |G i j| ≤ δ) : frobSq G ≤ 9 * δ^2 := by
  rw [frobSq_sum]
  calc
    ∑ i, ∑ j, (G i j)^2 ≤ ∑ _i : Fin 3, ∑ _j : Fin 3, δ^2 := by
      apply Finset.sum_le_sum
      intro i _
      apply Finset.sum_le_sum
      intro j _
      simpa only [sq_abs] using (sq_le_sq₀ (abs_nonneg (G i j)) hδ).mpr (hG i j)
    _ = 9 * δ^2 := by norm_num; ring

/-- No small-delta premise is needed for this bound once determinant is positive. -/
theorem closest_rotation_bound (A R : Matrix (Fin 3) (Fin 3) ℝ) (δ : ℝ)
    (hA : 0 < A.det) (hR : ClosestRotation A R) (hδ : 0 ≤ δ)
    (hG : ∀ i j, |(A * Aᵀ - 1) i j| ≤ δ) :
    Real.sqrt (frobSq (A - R)) ≤ 3 * δ := by
  have hb := (closest_rotation_sq_bound A R hA hR).trans
    (three_by_three_entry_bound _ δ hδ hG)
  exact Real.sqrt_le_iff.mpr ⟨by positivity, by nlinarith only [hb]⟩

/-- Exact-real bridge to the already IEEE-checked C rotation_uncertainty contract:
it returns a nonnegative budget covering four times every exact Gram entry. -/
theorem rotation_budget_sound (A R : Matrix (Fin 3) (Fin 3) ℝ) (budget : ℝ)
    (hA : 0 < A.det) (hR : ClosestRotation A R) (hb : 0 ≤ budget)
    (hG : ∀ i j, 4 * |(A * Aᵀ - 1) i j| ≤ budget) :
    Real.sqrt (frobSq (A - R)) ≤ budget := by
  have hentry : ∀ i j, |(A * Aᵀ - 1) i j| ≤ budget / 4 := by
    intro i j
    linarith only [hG i j]
  have he := closest_rotation_bound A R (budget / 4) hA hR (by positivity) hentry
  linarith only [he, hb]

/-- The C pose's nine row-major binary64 values, interpreted exactly as reals. -/
def rowMajor (r : Fin 9 → ℝ) : Matrix (Fin 3) (Fin 3) ℝ :=
  fun i j => r ⟨3 * i.val + j.val, by omega⟩

/-- The exact polynomial used by the WP pose_determinant predicate. -/
def determinantPolynomial (r : Fin 9 → ℝ) : ℝ :=
  r 0 * (r 4 * r 8 - r 5 * r 7) - r 1 * (r 3 * r 8 - r 5 * r 6) +
    r 2 * (r 3 * r 7 - r 4 * r 6)

lemma rowMajor_det (r : Fin 9 → ℝ) : (rowMajor r).det = determinantPolynomial r := by
  rw [Matrix.det_fin_three]
  norm_num [rowMajor, determinantPolynomial]
  ring

lemma rowMajor_gram (r : Fin 9 → ℝ) (i j : Fin 3) :
    (rowMajor r * (rowMajor r)ᵀ - 1) i j =
      rowMajor r i 0 * rowMajor r j 0 + rowMajor r i 1 * rowMajor r j 1 +
        rowMajor r i 2 * rowMajor r j 2 - if i = j then 1 else 0 := by
  simp [Matrix.mul_apply, Fin.sum_univ_succ, Matrix.one_apply, add_assoc]

/-- Same exact determinant and six-plus-symmetry row-dot obligations as the C/WP
contracts. This is a geometric theorem about their represented input/output values;
it does not replace the independently checked IEEE execution proof. -/
theorem c_rotation_budget_sound (r : Fin 9 → ℝ) (R : Matrix (Fin 3) (Fin 3) ℝ)
    (budget : ℝ) (hd : 0 < determinantPolynomial r)
    (hR : ClosestRotation (rowMajor r) R) (hb : 0 ≤ budget)
    (hg : ∀ i j : Fin 3, 4 * |rowMajor r i 0 * rowMajor r j 0 +
      rowMajor r i 1 * rowMajor r j 1 + rowMajor r i 2 * rowMajor r j 2 -
      if i = j then 1 else 0| ≤ budget) :
    Real.sqrt (frobSq (rowMajor r - R)) ≤ budget := by
  apply rotation_budget_sound (rowMajor r) R budget (by rwa [rowMajor_det]) hR hb
  intro i j
  simpa only [rowMajor_gram] using hg i j


/-- Cubic majorant on the half-angle interval; proof uses the checked sine
Taylor lower bound and exact polynomial inequalities. -/
lemma sin_cubic_majorant (x : ℝ) (hx : 0 ≤ x) (hx1 : x ≤ 1) :
    x ≤ Real.sin x * (1 + (Real.sin x)^2 / 3) := by
  have ht := Real.sin_ge_sub_cube hx
  have hx2 : x^2 ≤ 1 := by nlinarith only [sq_nonneg (x - 1), mul_nonneg hx (sub_nonneg.mpr hx1)]
  have hx3 : x^3 ≤ x := by nlinarith only [mul_nonneg hx (sub_nonneg.mpr hx2)]
  have hs : 5 * x / 6 ≤ Real.sin x := by linarith only [ht, hx3]
  have hs0 : 0 ≤ Real.sin x := by linarith only [hs, hx]
  have hc : (5 * x / 6)^3 ≤ (Real.sin x)^3 := by gcongr
  have hx30 : 0 ≤ x^3 := by positivity
  nlinarith only [ht, hc, hx30]

/-- The trace-defined principal angle of a relative 3D rotation, in radians. -/
noncomputable def rotationAngle (A B : Matrix (Fin 3) (Fin 3) ℝ) : ℝ :=
  Real.arccos (((A * Bᵀ).trace - 1) / 2)

lemma frobSq_between_rotations (A B : Matrix (Fin 3) (Fin 3) ℝ)
    (hA : ProperRotation A) (hB : ProperRotation B) :
    frobSq (A - B) = 6 - 2 * (A * Bᵀ).trace := by
  have hcross : (B * Aᵀ).trace = (A * Bᵀ).trace := by
    rw [← Matrix.trace_transpose (B * Aᵀ), Matrix.transpose_mul, Matrix.transpose_transpose]
  unfold frobSq
  rw [Matrix.transpose_sub]
  have he : (A - B) * (Aᵀ - Bᵀ) = A * Aᵀ + B * Bᵀ - A * Bᵀ - B * Aᵀ := by
    noncomm_ring
  rw [he, hA.1, hB.1, Matrix.trace_sub, Matrix.trace_sub, Matrix.trace_add, hcross]
  norm_num
  ring

lemma arccos_chord_bound (c d : ℝ) (hc0 : 0 ≤ c) (hc1 : c ≤ 1)
    (hd0 : 0 ≤ d) (hchord : 4 * (1 - c) ≤ d^2) :
    Real.arccos c ≤ d / Real.sqrt 2 * (1 + d^2 / 24) := by
  let x := Real.arccos c / 2
  have hx0 : 0 ≤ x := div_nonneg (Real.arccos_nonneg c) (by norm_num)
  have hxpi : x ≤ Real.pi / 4 := by
    have ht := Real.arccos_le_pi_div_two.mpr hc0
    dsimp [x]
    linarith only [ht]
  have hx1 : x ≤ 1 := by linarith only [hxpi, Real.pi_lt_four]
  have hsine := sin_cubic_majorant x hx0 hx1
  have hs0 : 0 ≤ Real.sin x :=
    Real.sin_nonneg_of_nonneg_of_le_pi hx0 (by linarith only [hxpi, Real.pi_pos])
  have hcos := Real.cos_two_mul_eq_one_sub x
  have htwox : 2 * x = Real.arccos c := by dsimp [x]; ring
  rw [htwox, Real.cos_arccos (by linarith only [hc0]) hc1] at hcos
  have hsquare : 8 * (Real.sin x)^2 ≤ d^2 := by nlinarith only [hcos, hchord]
  have hroot : 0 < Real.sqrt 2 := Real.sqrt_pos.mpr (by norm_num)
  have hroot2 : (Real.sqrt 2)^2 = 2 := Real.sq_sqrt (by norm_num)
  have hscale : (2 * Real.sqrt 2 * Real.sin x)^2 = 8 * (Real.sin x)^2 := by
    ring_nf
    rw [hroot2]
    ring
  have hlinear : 2 * Real.sqrt 2 * Real.sin x ≤ d :=
    le_of_sq_le_sq (hscale.trans_le hsquare) hd0
  have hsdiv : Real.sin x ≤ d / (2 * Real.sqrt 2) := by
    apply (le_div_iff₀ (by positivity)).mpr
    nlinarith only [hlinear]
  have hpoly : Real.sin x * (1 + (Real.sin x)^2 / 3) ≤
      (d / (2 * Real.sqrt 2)) * (1 + (d / (2 * Real.sqrt 2))^2 / 3) := by
    gcongr
  have hdivsq : (d / (2 * Real.sqrt 2))^2 = d^2 / 8 := by
    rw [div_pow, mul_pow, hroot2]
    norm_num
  rw [hdivsq] at hpoly
  have heq : 2 * ((d / (2 * Real.sqrt 2)) * (1 + d^2 / 8 / 3)) =
      d / Real.sqrt 2 * (1 + d^2 / 24) := by ring
  rw [← heq, ← htwox]
  linarith only [hsine, hpoly]

/-- Small-chord acceptance implies the requested trace angle bound. -/
theorem rotation_angle_from_chord (A B : Matrix (Fin 3) (Fin 3) ℝ) (d : ℝ)
    (hA : ProperRotation A) (hB : ProperRotation B) (hd0 : 0 ≤ d) (hd2 : d ≤ 2)
    (hf : frobSq (A - B) ≤ d^2) :
    rotationAngle A B ≤ d / Real.sqrt 2 * (1 + d^2 / 24) := by
  have he := frobSq_between_rotations A B hA hB
  have hn := frobSq_nonneg (A - B)
  have hd_sq : d^2 ≤ 4 := by nlinarith only [mul_nonneg hd0 (sub_nonneg.mpr hd2)]
  have hlower : 6 - 2 * (A * Bᵀ).trace ≤ 4 := he.symm.trans_le (hf.trans hd_sq)
  have hupper : 0 ≤ 6 - 2 * (A * Bᵀ).trace := he ▸ hn
  have hbudget : 6 - 2 * (A * Bᵀ).trace ≤ d^2 := he.symm.trans_le hf
  exact arccos_chord_bound _ d (by linarith only [hlower])
    (by linarith only [hupper]) hd0 (by linarith only [hbudget])

/-- Exact rationals represented by the three binary64 literals in C. -/
noncomputable def cAngleScale : ℝ := 6369051672525773 / 9007199254740992

noncomputable def cAngleCubic : ℝ := 3002399751580331 / 72057594037927936

noncomputable def cAnglePi : ℝ := 3537118876014221 / 1125899906842624

lemma cAngleScale_upper : 1 / Real.sqrt 2 ≤ cAngleScale := by
  have hr0 : 0 < Real.sqrt 2 := Real.sqrt_pos.mpr (by norm_num)
  have hr2 : (Real.sqrt 2)^2 = 2 := Real.sq_sqrt (by norm_num)
  apply (div_le_iff₀ hr0).mpr
  have hs : (1 : ℝ)^2 ≤ (cAngleScale * Real.sqrt 2)^2 := by
    rw [mul_pow, hr2]
    norm_num [cAngleScale]
  exact le_of_sq_le_sq hs (mul_nonneg (by norm_num [cAngleScale]) hr0.le)

lemma cAngleCubic_upper : (1 : ℝ) / 24 ≤ cAngleCubic := by
  norm_num [cAngleCubic]

lemma cAnglePi_upper : Real.pi ≤ cAnglePi := by
  exact Real.pi_lt_d20.le.trans (by norm_num [cAnglePi])

/-- The polynomial made from the exact represented C literals bounds the
principal angle whenever d covers the Frobenius chord and d <= 2. -/
theorem c_angle_small_bound (A B : Matrix (Fin 3) (Fin 3) ℝ) (d : ℝ)
    (hA : ProperRotation A) (hB : ProperRotation B) (hd0 : 0 ≤ d) (hd2 : d ≤ 2)
    (hf : frobSq (A - B) ≤ d^2) :
    rotationAngle A B ≤ d * cAngleScale * (1 + d^2 * cAngleCubic) := by
  have hk0 : 0 ≤ cAngleScale := by norm_num [cAngleScale]
  calc
    rotationAngle A B ≤ d / Real.sqrt 2 * (1 + d^2 / 24) :=
      rotation_angle_from_chord A B d hA hB hd0 hd2 hf
    _ = d * (1 / Real.sqrt 2) * (1 + d^2 * (1 / 24)) := by ring
    _ ≤ d * cAngleScale * (1 + d^2 * cAngleCubic) := by
      gcongr
      · exact cAngleScale_upper
      · exact cAngleCubic_upper

/-- The large-chord branch always covers the principal angle. -/
theorem c_angle_large_bound (A B : Matrix (Fin 3) (Fin 3) ℝ) :
    rotationAngle A B ≤ cAnglePi :=
  (Real.arccos_le_pi _).trans cAnglePi_upper

/-- Compose the geometric theorem with the IEEE helper's two postconditions.
The caller must separately establish that d covers the ideal rigid-FK chord. -/
theorem c_angle_budget_sound (A B : Matrix (Fin 3) (Fin 3) ℝ) (d bound : ℝ)
    (hA : ProperRotation A) (hB : ProperRotation B) (hd0 : 0 ≤ d)
    (hf : frobSq (A - B) ≤ d^2)
    (hsmall : d ≤ 2 → d * cAngleScale * (1 + d^2 * cAngleCubic) ≤ bound)
    (hlarge : 2 < d → bound = cAnglePi) : rotationAngle A B ≤ bound := by
  by_cases hd2 : d ≤ 2
  · exact (c_angle_small_bound A B d hA hB hd0 hd2 hf).trans (hsmall hd2)
  · rw [hlarge (lt_of_not_ge hd2)]
    exact c_angle_large_bound A B


/-- Exact Rodrigues polynomial in the same row-major convention as C. -/
noncomputable def rodrigues (x y z c s : ℝ) : Matrix (Fin 3) (Fin 3) ℝ :=
  !![c+x*x*(1-c), x*y*(1-c)-z*s, x*z*(1-c)+y*s;
     y*x*(1-c)+z*s, c+y*y*(1-c), y*z*(1-c)-x*s;
     z*x*(1-c)-y*s, z*y*(1-c)+x*s, c+z*z*(1-c)]

/-- Unit axis and exact sine/cosine produce a proper rotation. The polynomial
certificates below are checked by Lean's kernel via ring certificates, not assumed identities. -/
theorem rodrigues_proper (x y z c s : ℝ)
    (haxis : x^2+y^2+z^2=1) (htrig : c^2+s^2=1) :
    ProperRotation (rodrigues x y z c s) := by
  constructor
  · ext i j
    fin_cases i <;> fin_cases j <;>
      norm_num [rodrigues, Matrix.mul_apply, Fin.sum_univ_succ]
    · linear_combination (c^2*x^2 - c^2 - 2*c*x^2 + x^2 + 1) * haxis + (y^2 + z^2) * htrig
    · linear_combination (c^2*x*y - 2*c*x*y + x*y) * haxis + (-x*y) * htrig
    · linear_combination (c^2*x*z - 2*c*x*z + x*z) * haxis + (-x*z) * htrig
    · linear_combination (c^2*x*y - 2*c*x*y + x*y) * haxis + (-x*y) * htrig
    · linear_combination (c^2*y^2 - 2*c*y^2 + s^2 + y^2) * haxis + (1 - y^2) * htrig
    · linear_combination (c^2*y*z - 2*c*y*z + y*z) * haxis + (-y*z) * htrig
    · linear_combination (c^2*x*z - 2*c*x*z + x*z) * haxis + (-x*z) * htrig
    · linear_combination (c^2*y*z - 2*c*y*z + y*z) * haxis + (-y*z) * htrig
    · linear_combination (c^2*z^2 - 2*c*z^2 + s^2 + z^2) * haxis + (1 - z^2) * htrig
  · rw [Matrix.det_fin_three]
    norm_num [rodrigues]
    linear_combination (-c^3 + c^2 - c*s^2*x^2 - c*s^2*y^2 - c*s^2*z^2 + s^2*x^2 + s^2*y^2 + s^2*z^2 + s^2) * haxis + (1) * htrig

/-- Product perturbation with explicit magnitudes, used only on exact represented reals. -/
lemma product_perturbation (a b u v B U ea eb : ℝ)
    (hb : |b| ≤ B) (hu : |u| ≤ U) (ha : |a-u| ≤ ea) (hv : |b-v| ≤ eb) :
    |a*b-u*v| ≤ ea*B+U*eb := by
  calc
    |a*b-u*v| = |(a-u)*b+u*(b-v)| := by congr 1; ring
    _ ≤ |(a-u)*b|+|u*(b-v)| := abs_add_le _ _
    _ = |a-u| * |b|+|u| * |b-v| := by rw [abs_mul, abs_mul]
    _ ≤ ea*B+U*eb := by
      have hea := (abs_nonneg (a-u)).trans ha
      have hU := (abs_nonneg u).trans hu
      gcongr

lemma unit_axis_components (x y z : ℝ) (h : x^2+y^2+z^2=1) :
    |x| ≤ 1 ∧ |y| ≤ 1 ∧ |z| ≤ 1 := by
  have hx : x^2 ≤ 1^2 := by nlinarith [sq_nonneg y, sq_nonneg z]
  have hy : y^2 ≤ 1^2 := by nlinarith [sq_nonneg x, sq_nonneg z]
  have hz : z^2 ≤ 1^2 := by nlinarith [sq_nonneg x, sq_nonneg y]
  exact ⟨abs_le_of_sq_le_sq hx (by norm_num), abs_le_of_sq_le_sq hy (by norm_num),
    abs_le_of_sq_le_sq hz (by norm_num)⟩

lemma normalized_axis_unit (x y z : ℝ) (h : 0 < x^2+y^2+z^2) :
    (x/Real.sqrt (x^2+y^2+z^2))^2 + (y/Real.sqrt (x^2+y^2+z^2))^2 +
      (z/Real.sqrt (x^2+y^2+z^2))^2 = 1 := by
  simp only [div_pow, Real.sq_sqrt h.le]
  field_simp

lemma rodrigues_quadratic_error (a b u v c C : ℝ)
    (hb : |b| ≤ 201/100) (hu : |u| ≤ 1) (hv : |v| ≤ 1)
    (hae : |a-u| ≤ 4/10^15) (hbe : |b-v| ≤ 4/10^15)
    (hc : |c| ≤ 1) (hce : |c-C| ≤ 1/10^14) :
    |a*b*(1-c)-u*v*(1-C)| ≤ 4/10^14 := by
  have hp := product_perturbation a b u v (201/100) 1 (4/10^15) (4/10^15) hb hu hae hbe
  have hbc : |1-c| ≤ 2 := by
    calc |1-c| ≤ |(1:ℝ)|+|c| := abs_sub _ _
         _ ≤ 2 := by norm_num at *; linarith
  have huv : |u*v| ≤ 1 := by rw [abs_mul]; nlinarith [abs_nonneg u, abs_nonneg v]
  have hdc : |(1-c)-(1-C)| ≤ 1/10^14 := by
    have heq : (1-c)-(1-C) = -(c-C) := by ring
    rwa [heq, abs_neg]
  have h := product_perturbation (a*b) (1-c) (u*v) (1-C) 2 1
    ((4/10^15)*(201/100)+1*(4/10^15)) (1/10^14) hbc huv hp hdc
  norm_num at h ⊢
  linarith only [h]

lemma rodrigues_skew_error (a u s S : ℝ)
    (hu : |u| ≤ 1) (hs : |s| ≤ 1)
    (hae : |a-u| ≤ 4/10^15) (hse : |s-S| ≤ 1/10^14) :
    |a*s-u*S| ≤ 2/10^14 := by
  have h := product_perturbation a s u S 1 1 (4/10^15) (1/10^14) hs hu hae hse
  norm_num at h ⊢
  linarith only [h]

lemma sum_perturbation (a b u v ea eb : ℝ) (ha : |a-u| ≤ ea) (hb : |b-v| ≤ eb) :
    |(a+b)-(u+v)| ≤ ea+eb := by
  calc |(a+b)-(u+v)| = |(a-u)+(b-v)| := by congr 1; ring
       _ ≤ |a-u|+|b-v| := abs_add_le _ _
       _ ≤ ea+eb := add_le_add ha hb

lemma sub_perturbation (a b u v ea eb : ℝ) (ha : |a-u| ≤ ea) (hb : |b-v| ≤ eb) :
    |(a-b)-(u-v)| ≤ ea+eb := by
  calc |(a-b)-(u-v)| = |(a-u)-(b-v)| := by congr 1; ring
       _ ≤ |a-u|+|b-v| := abs_sub _ _
       _ ≤ ea+eb := add_le_add ha hb

/-- Axis and libm perturbations, before the independently proved IEEE rounding error. -/
theorem rodrigues_entry_perturbation (x y z u v w c s C S : ℝ)
    (hx : |x| ≤ 201/100) (hy : |y| ≤ 201/100) (hz : |z| ≤ 201/100)
    (haxis : u^2+v^2+w^2=1)
    (hxe : |x-u| ≤ 4/10^15) (hye : |y-v| ≤ 4/10^15) (hze : |z-w| ≤ 4/10^15)
    (hc : |c| ≤ 1) (hs : |s| ≤ 1)
    (hce : |c-C| ≤ 1/10^14) (hse : |s-S| ≤ 1/10^14) :
    ∀ i j, |(rodrigues x y z c s - rodrigues u v w C S) i j| ≤ 6/10^14 := by
  obtain ⟨hu, hv, hw⟩ := unit_axis_components u v w haxis
  have hq := rodrigues_quadratic_error
  have hk := rodrigues_skew_error
  intro i j
  fin_cases i <;> fin_cases j <;> norm_num [rodrigues]
  · have h := sum_perturbation _ _ _ _ _ _ hce (hq x x u u c C hx hu hu hxe hxe hc hce)
    norm_num at h; linarith only [h]
  · exact (sub_perturbation _ _ _ _ _ _ (hq x y u v c C hy hu hv hxe hye hc hce)
      (hk z w s S hw hs hze hse)).trans (by norm_num)
  · exact (sum_perturbation _ _ _ _ _ _ (hq x z u w c C hz hu hw hxe hze hc hce)
      (hk y v s S hv hs hye hse)).trans (by norm_num)
  · exact (sum_perturbation _ _ _ _ _ _ (hq y x v u c C hx hv hu hye hxe hc hce)
      (hk z w s S hw hs hze hse)).trans (by norm_num)
  · have h := sum_perturbation _ _ _ _ _ _ hce (hq y y v v c C hy hv hv hye hye hc hce)
    norm_num at h; linarith only [h]
  · exact (sub_perturbation _ _ _ _ _ _ (hq y z v w c C hz hv hw hye hze hc hce)
      (hk x u s S hu hs hxe hse)).trans (by norm_num)
  · exact (sub_perturbation _ _ _ _ _ _ (hq z x w u c C hx hw hu hze hxe hc hce)
      (hk y v s S hv hs hye hse)).trans (by norm_num)
  · exact (sum_perturbation _ _ _ _ _ _ (hq z y w v c C hy hw hv hze hye hc hce)
      (hk x u s S hu hs hxe hse)).trans (by norm_num)
  · have h := sum_perturbation _ _ _ _ _ _ hce (hq z z w w c C hz hw hw hze hze hc hce)
    norm_num at h; linarith only [h]

/-- Conditional bridge from the IEEE kernel and normalized-axis contracts to the
existing 2^-40 local rotation budget. The libm accuracy premise is explicit. -/
theorem c_rodrigues_budget_sound (R : Matrix (Fin 3) (Fin 3) ℝ)
    (x y z u v w c s q : ℝ)
    (hx : |x| ≤ 201/100) (hy : |y| ≤ 201/100) (hz : |z| ≤ 201/100)
    (haxis : u^2+v^2+w^2=1)
    (hxe : |x-u| ≤ 4/10^15) (hye : |y-v| ≤ 4/10^15) (hze : |z-w| ≤ 4/10^15)
    (hc : |c| ≤ 1) (hs : |s| ≤ 1)
    (hce : |c-Real.cos q| ≤ 1/10^14) (hse : |s-Real.sin q| ≤ 1/10^14)
    (hkernel : ∀ i j, |(R-rodrigues x y z c s) i j| ≤ 8/10^15) :
    ProperRotation (rodrigues u v w (Real.cos q) (Real.sin q)) ∧
      Real.sqrt (frobSq (R-rodrigues u v w (Real.cos q) (Real.sin q))) ≤ 1/2^40 := by
  constructor
  · exact rodrigues_proper u v w _ _ haxis (Real.cos_sq_add_sin_sq q)
  · have he := rodrigues_entry_perturbation x y z u v w c s _ _
      hx hy hz haxis hxe hye hze hc hs hce hse
    have hb : ∀ i j, |(R-rodrigues u v w (Real.cos q) (Real.sin q)) i j| ≤ 1/10^13 := by
      intro i j
      calc
        |(R-rodrigues u v w (Real.cos q) (Real.sin q)) i j| =
          |(R-rodrigues x y z c s) i j +
            (rodrigues x y z c s-rodrigues u v w (Real.cos q) (Real.sin q)) i j| := by
              simp only [Matrix.sub_apply]; congr 1; ring
        _ ≤ |(R-rodrigues x y z c s) i j| +
            |(rodrigues x y z c s-rodrigues u v w (Real.cos q) (Real.sin q)) i j| := abs_add_le _ _
        _ ≤ 8/10^15+6/10^14 := add_le_add (hkernel i j) (he i j)
        _ ≤ 1/10^13 := by norm_num
    have hf := three_by_three_entry_bound _ (1/10^13) (by norm_num) hb
    apply Real.sqrt_le_iff.mpr
    constructor
    · norm_num
    · exact hf.trans (by norm_num)

/-- The nine scalar postconditions in C are exactly the matrix premise used by
c_rodrigues_budget_sound; no storage-order or indexing assumption is implicit. -/
theorem row_major_rodrigues_entry_error (r : Fin 9 → ℝ) (x y z c s δ : ℝ)
    (h0 : |r 0-(c+x*x*(1-c))| ≤ δ)
    (h1 : |r 1-(x*y*(1-c)-z*s)| ≤ δ)
    (h2 : |r 2-(x*z*(1-c)+y*s)| ≤ δ)
    (h3 : |r 3-(y*x*(1-c)+z*s)| ≤ δ)
    (h4 : |r 4-(c+y*y*(1-c))| ≤ δ)
    (h5 : |r 5-(y*z*(1-c)-x*s)| ≤ δ)
    (h6 : |r 6-(z*x*(1-c)-y*s)| ≤ δ)
    (h7 : |r 7-(z*y*(1-c)+x*s)| ≤ δ)
    (h8 : |r 8-(c+z*z*(1-c))| ≤ δ)
    : ∀ i j, |(rowMajor r-rodrigues x y z c s) i j| ≤ δ := by
  intro i j
  fin_cases i <;> fin_cases j <;> norm_num [rowMajor, rodrigues] at *
  all_goals assumption

/-- Specialization to the IEEE Rodrigues kernel error allowance. -/
theorem c_rodrigues_entry_contract (r : Fin 9 → ℝ) (x y z c s : ℝ)
    (h0 : |r 0-(c+x*x*(1-c))| ≤ 8/10^15)
    (h1 : |r 1-(x*y*(1-c)-z*s)| ≤ 8/10^15)
    (h2 : |r 2-(x*z*(1-c)+y*s)| ≤ 8/10^15)
    (h3 : |r 3-(y*x*(1-c)+z*s)| ≤ 8/10^15)
    (h4 : |r 4-(c+y*y*(1-c))| ≤ 8/10^15)
    (h5 : |r 5-(y*z*(1-c)-x*s)| ≤ 8/10^15)
    (h6 : |r 6-(z*x*(1-c)-y*s)| ≤ 8/10^15)
    (h7 : |r 7-(z*y*(1-c)+x*s)| ≤ 8/10^15)
    (h8 : |r 8-(c+z*z*(1-c))| ≤ 8/10^15)
    : ∀ i j, |(rowMajor r-rodrigues x y z c s) i j| ≤ 8/10^15 := by
  exact row_major_rodrigues_entry_error r x y z c s (8/10^15)
    h0 h1 h2 h3 h4 h5 h6 h7 h8

/-- Squared Euclidean norm in the C translation-vector convention. -/
def vectorSq (v : Fin 3 → ℝ) : ℝ := ∑ i, (v i)^2

lemma vector_three_entry_bound (v : Fin 3 → ℝ) (δ : ℝ)
    (hδ : 0 ≤ δ) (h : ∀ i, |v i| ≤ δ) : Real.sqrt (vectorSq v) ≤ 3*δ := by
  have hb : vectorSq v ≤ 3*δ^2 := by
    unfold vectorSq
    calc
      ∑ i, (v i)^2 ≤ ∑ _i : Fin 3, δ^2 := by
        apply Finset.sum_le_sum
        intro i _
        simpa only [sq_abs] using (sq_le_sq₀ (abs_nonneg (v i)) hδ).mpr (h i)
      _ = 3*δ^2 := by simp
  apply Real.sqrt_le_iff.mpr
  constructor
  · positivity
  · nlinarith only [hb, sq_nonneg δ]

/-- A unit axis translates by exactly |q|, supplying the prismatic travel term. -/
lemma unit_axis_travel (u : Fin 3 → ℝ) (q : ℝ) (hu : vectorSq u = 1) :
    Real.sqrt (vectorSq (fun i => u i*q)) = |q| := by
  have h : vectorSq (fun i => u i*q) = (vectorSq u)*q^2 := by
    simp only [vectorSq, mul_pow, Finset.sum_mul]
  rw [h, hu, one_mul, Real.sqrt_sq_eq_abs]

lemma prismatic_component_error (p a u q : ℝ)
    (hr : |p-a*q| ≤ (3/10^16)*|q|+1/10^323)
    (ha : |a-u| ≤ 4/10^15) :
    |p-u*q| ≤ (43/10^16)*|q|+1/10^323 := by
  have hp : |a*q-u*q| ≤ (4/10^15)*|q| := by
    calc
      |a*q-u*q| = |a-u| * |q| := by rw [← sub_mul, abs_mul]
      _ ≤ (4/10^15)*|q| := mul_le_mul_of_nonneg_right ha (abs_nonneg q)
  have he := abs_sub_le p (a*q) (u*q)
  linarith only [he, hr, hp]

/-- The actual IEEE multiplication allowance and axis-normalization error fit
inside nc_upper_mul(2^-46, |q|), including q=0 and subnormal values. -/
theorem c_prismatic_budget_sound (p a u : Fin 3 → ℝ) (q budget : ℝ)
    (hr : ∀ i, |p i-a i*q| ≤ (3/10^16)*|q|+1/10^323)
    (ha : ∀ i, |a i-u i| ≤ 4/10^15)
    (hb : (1/2^46)*|q|+1/10^301 ≤ budget) :
    Real.sqrt (vectorSq (fun i => p i-u i*q)) ≤ budget := by
  have he := vector_three_entry_bound (fun i => p i-u i*q)
    ((43/10^16)*|q|+1/10^323) (by positivity)
    (fun i => prismatic_component_error (p i) (a i) (u i) q (hr i) (ha i))
  have hc : (3:ℝ)*(43/10^16) ≤ 1/2^46 := by norm_num
  have hfloor : (3:ℝ)*(1/10^323) ≤ 1/10^301 := by norm_num
  have hscale := mul_le_mul_of_nonneg_right hc (abs_nonneg q)
  linarith only [he, hb, hfloor, hscale]

/-- The C motion postcondition preserves the actual library values and their
error premises. Instantiate the library functions with the qualified target's
cosine/sine computation (including a compiler-combined sincos call). -/
theorem c_revolute_motion_budget_sound (R : Matrix (Fin 3) (Fin 3) ℝ)
    (libmCos libmSin : ℝ → ℝ) (x y z u v w q : ℝ)
    (hx : |x| ≤ 201/100) (hy : |y| ≤ 201/100) (hz : |z| ≤ 201/100)
    (haxis : u^2+v^2+w^2=1)
    (hxe : |x-u| ≤ 4/10^15) (hye : |y-v| ≤ 4/10^15) (hze : |z-w| ≤ 4/10^15)
    (hc : |libmCos q| ≤ 1) (hs : |libmSin q| ≤ 1)
    (hce : |libmCos q-Real.cos q| ≤ 1/10^14)
    (hse : |libmSin q-Real.sin q| ≤ 1/10^14)
    (hmotion : ∀ i j,
      |(R-rodrigues x y z (libmCos q) (libmSin q)) i j| ≤ 8/10^15) :
    ProperRotation (rodrigues u v w (Real.cos q) (Real.sin q)) ∧
      Real.sqrt (frobSq (R-rodrigues u v w (Real.cos q) (Real.sin q))) ≤ 1/2^40 := by
  exact c_rodrigues_budget_sound R x y z u v w (libmCos q) (libmSin q) q
    hx hy hz haxis hxe hye hze hc hs hce hse hmotion


section CompositionNorm
open scoped Matrix.Norms.Frobenius

lemma frob_norm_eq (A : Matrix n n ℝ) :
    ‖A‖ = Real.sqrt (frobSq A) := by
  rw [Matrix.frobenius_norm_def, frobSq_sum, Real.sqrt_eq_rpow]
  simp only [Real.norm_eq_abs, Real.rpow_two, sq_abs]

lemma frob_norm_right (A Q : Matrix n n ℝ) (hQ : Q * Qᵀ = 1) :
    ‖A * Q‖ = ‖A‖ := by
  simp only [frob_norm_eq, frobSq_right A Q hQ]

lemma frob_norm_left (Q A : Matrix n n ℝ) (hQ : Qᵀ * Q = 1) :
    ‖Q * A‖ = ‖A‖ := by
  simp only [frob_norm_eq, frobSq_left Q A hQ]

/-- Rotation error composes with unit operator norms for the ideal rotations,
not their larger Frobenius norms. The final product contains both input errors. -/
theorem rotation_composition_error (A B Q S : Matrix n n ℝ) (a b : ℝ)
    (hQ : Qᵀ * Q = 1) (hS : S * Sᵀ = 1)
    (ha : ‖A-Q‖ ≤ a) (hb : ‖B-S‖ ≤ b) :
    ‖A*B-Q*S‖ ≤ a+(1+a)*b := by
  have ha0 : 0 ≤ a := (norm_nonneg _).trans ha
  have heq : A*B-Q*S = (A-Q)*S+Q*(B-S)+(A-Q)*(B-S) := by noncomm_ring
  rw [heq]
  calc
    ‖(A-Q)*S+Q*(B-S)+(A-Q)*(B-S)‖ ≤
        ‖(A-Q)*S‖+‖Q*(B-S)‖+‖(A-Q)*(B-S)‖ := by
      exact (norm_add_le _ _).trans (add_le_add (norm_add_le _ _) (le_refl _))
    _ ≤ a+b+a*b := by
      rw [frob_norm_right _ S hS, frob_norm_left Q _ hQ]
      exact add_le_add (add_le_add ha hb)
        ((Matrix.frobenius_norm_mul _ _).trans
          (mul_le_mul ha hb (norm_nonneg _) ha0))
    _ = a+(1+a)*b := by ring

/-- Add the executed composition's separately checked rounding budget. -/
theorem rounded_rotation_composition_error (A B Q S Z : Matrix n n ℝ) (a b e : ℝ)
    (hQ : Qᵀ * Q = 1) (hS : S * Sᵀ = 1)
    (ha : Real.sqrt (frobSq (A-Q)) ≤ a)
    (hb : Real.sqrt (frobSq (B-S)) ≤ b)
    (hz : Real.sqrt (frobSq (Z-A*B)) ≤ e) :
    Real.sqrt (frobSq (Z-Q*S)) ≤ a+(1+a)*b+e := by
  simp only [← frob_norm_eq] at *
  have heq : Z-Q*S = (Z-A*B)+(A*B-Q*S) := by abel
  rw [heq]
  calc
    ‖Z-A*B+(A*B-Q*S)‖ ≤ ‖Z-A*B‖+‖A*B-Q*S‖ := norm_add_le _ _
    _ ≤ e+(a+(1+a)*b) := add_le_add hz (rotation_composition_error A B Q S a b hQ hS ha hb)
    _ = a+(1+a)*b+e := by ring


/-- The nine IEEE component allowances fit the existing 2^-46 rotation
rounding term. The absolute underflow allowance is included explicitly. -/
theorem c_rotation_composition_rounding
    (A B Z : Matrix (Fin 3) (Fin 3) ℝ) (a b : ℝ)
    (ha : 0 ≤ a) (hb : 0 ≤ b)
    (hA : ∀ i j, |A i j| ≤ 1+a) (hB : ∀ i j, |B i j| ≤ 1+b)
    (hround : ∀ i j, |(Z-A*B) i j| ≤
      (4/10^16)*(∑ k, |A i k * B k j|)+1/10^322) :
    Real.sqrt (frobSq (Z-A*B)) ≤ (1/2^46)*(1+a)*(1+b) := by
  let x := (1+a)*(1+b)
  have hx : 1 ≤ x := by dsimp [x]; nlinarith
  let δ := (12/10^16)*x+1/10^322
  have hδ : 0 ≤ δ := by dsimp [δ]; positivity
  have hentry : ∀ i j, |(Z-A*B) i j| ≤ δ := by
    intro i j
    have hs : (∑ k : Fin 3, |A i k * B k j|) ≤ 3*x := by
      calc
        (∑ k : Fin 3, |A i k * B k j|) ≤ ∑ _k : Fin 3, x := by
          apply Finset.sum_le_sum
          intro k _
          rw [abs_mul]
          exact mul_le_mul (hA i k) (hB k j) (abs_nonneg _) (by linarith)
        _ = 3*x := by simp
    apply (hround i j).trans
    calc
      (4/10^16)*(∑ k, |A i k * B k j|)+1/10^322 ≤
          (4/10^16)*(3*x)+1/10^322 :=
        add_le_add (mul_le_mul_of_nonneg_left hs (by positivity)) (le_refl _)
      _ = δ := by dsimp [δ]; ring
  have hs := three_by_three_entry_bound (Z-A*B) δ hδ hentry
  have hn : Real.sqrt (frobSq (Z-A*B)) ≤ 3*δ :=
    Real.sqrt_le_iff.mpr ⟨by positivity, by nlinarith only [hs]⟩
  apply hn.trans
  change 3*((12/10^16)*x+1/10^322) ≤ (1/2^46)*(1+a)*(1+b)
  have hxround : 3*((12/10^16)*x+1/10^322) ≤ (1/2^46)*x := by nlinarith
  simpa only [x, mul_assoc] using hxround


/-- Orthogonal matrix entries have magnitude at most one. -/
lemma orthogonal_entry_bound (Q : Matrix n n ℝ) (hQ : Qᵀ*Q = 1) (i j : n) :
    |Q i j| ≤ 1 := by
  have hdiag := congrFun (congrFun hQ j) j
  have hsum : (∑ k, (Q k j)^2) = 1 := by
    simpa only [Matrix.mul_apply, Matrix.transpose_apply, Matrix.one_apply_eq, pow_two] using hdiag
  have hs : (Q i j)^2 ≤ ∑ k, (Q k j)^2 :=
    Finset.single_le_sum (fun k _ => sq_nonneg (Q k j)) (Finset.mem_univ i)
  rw [hsum] at hs
  nlinarith [sq_abs (Q i j), abs_nonneg (Q i j)]

/-- The entry premise for component rounding follows from the actual error
budget and an orthogonal ideal matrix; it is not an extra acceptance condition. -/
lemma nearby_rotation_entry_bound (A Q : Matrix n n ℝ) (a : ℝ)
    (hQ : Qᵀ*Q = 1) (ha : Real.sqrt (frobSq (A-Q)) ≤ a) :
    ∀ i j, |A i j| ≤ 1+a := by
  rw [← frob_norm_eq] at ha
  intro i j
  have he : |(A-Q) i j| ≤ a :=
    (Matrix.norm_apply_le_frobenius_norm (A-Q) i j).trans ha
  have hq := orthogonal_entry_bound Q hQ i j
  calc
    |A i j| = |(A-Q) i j+Q i j| := by congr 1; simp
    _ ≤ |(A-Q) i j|+|Q i j| := abs_add_le _ _
    _ ≤ a+1 := add_le_add he hq
    _ = 1+a := add_comm _ _

/-- One complete rotation-error recurrence, from the C composition component
postconditions and extend_budget's lower bound. FK loop integration is separate. -/
theorem c_rotation_composition_budget
    (A B Q S Z : Matrix (Fin 3) (Fin 3) ℝ) (a b next : ℝ)
    (ha : 0 ≤ a) (hb : 0 ≤ b)
    (hQ : Qᵀ*Q = 1) (hS : S*Sᵀ = 1)
    (hAe : Real.sqrt (frobSq (A-Q)) ≤ a)
    (hBe : Real.sqrt (frobSq (B-S)) ≤ b)
    (hround : ∀ i j, |(Z-A*B) i j| ≤
      (4/10^16)*(∑ k, |A i k * B k j|)+1/10^322)
    (hnext : a+(1+a)*b+(1/2^46)*(1+a)*(1+b) ≤ next) :
    Real.sqrt (frobSq (Z-Q*S)) ≤ next := by
  have hA := nearby_rotation_entry_bound A Q a hQ hAe
  have hB := nearby_rotation_entry_bound B S b (mul_eq_one_comm.mp hS) hBe
  exact (rounded_rotation_composition_error A B Q S Z a b _ hQ hS hAe hBe
    (c_rotation_composition_rounding A B Z a b ha hb hA hB hround)).trans hnext


/-- The nine scalar nc_compose rotation postconditions are precisely the
matrix rounding premise. This checks row-major indices and summation order. -/
theorem c_rotation_composition_entry_contract (a b z : Fin 9 → ℝ)
    (h0 : |z 0-(a 0 * b 0+a 1 * b 3+a 2 * b 6)| ≤
      (4/10^16)*(|a 0 * b 0|+|a 1 * b 3|+|a 2 * b 6|)+1/10^322)
    (h1 : |z 1-(a 0 * b 1+a 1 * b 4+a 2 * b 7)| ≤
      (4/10^16)*(|a 0 * b 1|+|a 1 * b 4|+|a 2 * b 7|)+1/10^322)
    (h2 : |z 2-(a 0 * b 2+a 1 * b 5+a 2 * b 8)| ≤
      (4/10^16)*(|a 0 * b 2|+|a 1 * b 5|+|a 2 * b 8|)+1/10^322)
    (h3 : |z 3-(a 3 * b 0+a 4 * b 3+a 5 * b 6)| ≤
      (4/10^16)*(|a 3 * b 0|+|a 4 * b 3|+|a 5 * b 6|)+1/10^322)
    (h4 : |z 4-(a 3 * b 1+a 4 * b 4+a 5 * b 7)| ≤
      (4/10^16)*(|a 3 * b 1|+|a 4 * b 4|+|a 5 * b 7|)+1/10^322)
    (h5 : |z 5-(a 3 * b 2+a 4 * b 5+a 5 * b 8)| ≤
      (4/10^16)*(|a 3 * b 2|+|a 4 * b 5|+|a 5 * b 8|)+1/10^322)
    (h6 : |z 6-(a 6 * b 0+a 7 * b 3+a 8 * b 6)| ≤
      (4/10^16)*(|a 6 * b 0|+|a 7 * b 3|+|a 8 * b 6|)+1/10^322)
    (h7 : |z 7-(a 6 * b 1+a 7 * b 4+a 8 * b 7)| ≤
      (4/10^16)*(|a 6 * b 1|+|a 7 * b 4|+|a 8 * b 7|)+1/10^322)
    (h8 : |z 8-(a 6 * b 2+a 7 * b 5+a 8 * b 8)| ≤
      (4/10^16)*(|a 6 * b 2|+|a 7 * b 5|+|a 8 * b 8|)+1/10^322)
    : ∀ i j, |(rowMajor z-rowMajor a*rowMajor b) i j| ≤
      (4/10^16)*(∑ k, |rowMajor a i k * rowMajor b k j|)+1/10^322 := by
  intro i j
  fin_cases i <;> fin_cases j <;>
    norm_num [rowMajor, Matrix.mul_apply, Fin.sum_univ_succ, add_assoc] at *
  all_goals assumption

end CompositionNorm


section TranslationNorm
open scoped Matrix.Norms.Frobenius

/-- A vector embedded as one matrix column, preserving Euclidean norm. -/
def columnMatrix (v : Fin 3 → ℝ) : Matrix (Fin 3) (Fin 3) ℝ :=
  fun i j => if j = 0 then v i else 0

lemma column_frobSq (v : Fin 3 → ℝ) : frobSq (columnMatrix v) = vectorSq v := by
  simp [frobSq_sum, columnMatrix, vectorSq, Fin.sum_univ_succ]

lemma column_add (u v : Fin 3 → ℝ) : columnMatrix (u+v) = columnMatrix u+columnMatrix v := by
  ext i j
  simp only [columnMatrix, Pi.add_apply, Matrix.add_apply]
  split_ifs <;> simp

lemma column_sub (u v : Fin 3 → ℝ) : columnMatrix (u-v) = columnMatrix u-columnMatrix v := by
  ext i j
  simp only [columnMatrix, Pi.sub_apply, Matrix.sub_apply]
  split_ifs <;> simp

lemma column_mulVec (A : Matrix (Fin 3) (Fin 3) ℝ) (v : Fin 3 → ℝ) :
    columnMatrix (A.mulVec v) = A*columnMatrix v := by
  ext i j
  by_cases hj : j = 0
  · simp [columnMatrix, Matrix.mul_apply, Matrix.mulVec, dotProduct, hj]
  · simp [columnMatrix, Matrix.mul_apply, hj]

lemma column_norm (v : Fin 3 → ℝ) : ‖columnMatrix v‖ = Real.sqrt (vectorSq v) := by
  rw [frob_norm_eq, column_frobSq]

/-- Exact translation propagation using unit operator norm for the ideal
rotation and Frobenius norm only for its error. -/
theorem translation_composition_error
    (A Q P U B V Z : Matrix n n ℝ) (a p b t e : ℝ)
    (hQ : Qᵀ*Q = 1) (ha : ‖A-Q‖ ≤ a) (hp : ‖P-U‖ ≤ p)
    (hb : ‖B-V‖ ≤ b) (ht : ‖V‖ ≤ t) (he : ‖Z-(P+A*B)‖ ≤ e) :
    ‖Z-(U+Q*V)‖ ≤ p+a*t+(1+a)*b+e := by
  have ha0 : 0 ≤ a := (norm_nonneg _).trans ha
  have hrot := frob_norm_left Q (B-V) hQ
  have hfirst : ‖(A-Q)*V‖ ≤ a*t :=
    (Matrix.frobenius_norm_mul _ _).trans (mul_le_mul ha ht (norm_nonneg _) ha0)
  have hsecond : ‖(A-Q)*(B-V)‖ ≤ a*b :=
    (Matrix.frobenius_norm_mul _ _).trans (mul_le_mul ha hb (norm_nonneg _) ha0)
  have hdiff : A*B-Q*V = (A-Q)*V+Q*(B-V)+(A-Q)*(B-V) := by noncomm_ring
  have hprod : ‖A*B-Q*V‖ ≤ a*t+b+a*b := by
    rw [hdiff]
    calc
      _ ≤ ‖(A-Q)*V‖+‖Q*(B-V)‖+‖(A-Q)*(B-V)‖ :=
        (norm_add_le _ _).trans (add_le_add (norm_add_le _ _) (le_refl _))
      _ ≤ a*t+b+a*b := by rw [hrot]; exact add_le_add (add_le_add hfirst hb) hsecond
  have hdiff' : Z-(U+Q*V) = (Z-(P+A*B))+(P-U)+(A*B-Q*V) := by abel
  rw [hdiff']
  calc
    _ ≤ ‖Z-(P+A*B)‖+‖P-U‖+‖A*B-Q*V‖ :=
      (norm_add_le _ _).trans (add_le_add (norm_add_le _ _) (le_refl _))
    _ ≤ e+p+(a*t+b+a*b) := add_le_add (add_le_add he hp) hprod
    _ = p+a*t+(1+a)*b+e := by ring

/-- The matrix theorem specializes to actual 3D translations without a
change of norm, storage layout, or ideal rigid motion. -/
theorem vector_translation_composition_error
    (A Q : Matrix (Fin 3) (Fin 3) ℝ) (P U B V Z : Fin 3 → ℝ) (a p b t e : ℝ)
    (hQ : Qᵀ*Q = 1) (ha : Real.sqrt (frobSq (A-Q)) ≤ a)
    (hp : Real.sqrt (vectorSq (P-U)) ≤ p)
    (hb : Real.sqrt (vectorSq (B-V)) ≤ b)
    (ht : Real.sqrt (vectorSq V) ≤ t)
    (he : Real.sqrt (vectorSq (Z-(P+A.mulVec B))) ≤ e) :
    Real.sqrt (vectorSq (Z-(U+Q.mulVec V))) ≤ p+a*t+(1+a)*b+e := by
  have h := translation_composition_error A Q (columnMatrix P) (columnMatrix U)
    (columnMatrix B) (columnMatrix V) (columnMatrix Z) a p b t e hQ
  simp only [← column_mulVec, ← column_add, ← column_sub, frob_norm_eq, column_frobSq] at h
  exact h ha hp hb ht he


lemma vector_entry_bound (v : Fin 3 → ℝ) (i : Fin 3) :
    |v i| ≤ Real.sqrt (vectorSq v) := by
  have h := Matrix.norm_apply_le_frobenius_norm (columnMatrix v) i 0
  rw [column_norm] at h
  simpa [Real.norm_eq_abs, columnMatrix] using h

lemma nearby_translation_entry_bound (P U : Fin 3 → ℝ) (p t : ℝ)
    (hp : Real.sqrt (vectorSq (P-U)) ≤ p) (ht : Real.sqrt (vectorSq U) ≤ t) :
    ∀ i, |P i| ≤ t+p := by
  intro i
  have he := (vector_entry_bound (P-U) i).trans hp
  have hu := (vector_entry_bound U i).trans ht
  calc
    |P i| = |(P-U) i+U i| := by congr 1; simp
    _ ≤ |(P-U) i|+|U i| := abs_add_le _ _
    _ ≤ p+t := add_le_add he hu
    _ = t+p := add_comm _ _

/-- The translation rounding term includes offset addition, all three
products, and absolute underflow at zero; no relative-only shortcut is used. -/
theorem c_translation_composition_rounding
    (A : Matrix (Fin 3) (Fin 3) ℝ) (P B Z : Fin 3 → ℝ) (a p b T t : ℝ)
    (ha : 0 ≤ a) (hp : 0 ≤ p) (hb : 0 ≤ b) (hT : 0 ≤ T) (ht : 0 ≤ t)
    (hA : ∀ i j, |A i j| ≤ 1+a) (hP : ∀ i, |P i| ≤ T+p)
    (hB : ∀ i, |B i| ≤ t+b)
    (hround : ∀ i, |Z i-(P i+A.mulVec B i)| ≤
      (5/10^16)*(|P i|+∑ k, |A i k * B k|)+1/10^322) :
    Real.sqrt (vectorSq (Z-(P+A.mulVec B))) ≤
      (1/2^46)*(1+T+p+(1+a)*(t+b)) := by
  let x := T+p
  let y := (1+a)*(t+b)
  have hx : 0 ≤ x := by dsimp [x]; positivity
  have hy : 0 ≤ y := by dsimp [y]; positivity
  let δ := (5/10^16)*(x+3*y)+1/10^322
  have hδ : 0 ≤ δ := by dsimp [δ]; positivity
  have hentry : ∀ i, |(Z-(P+A.mulVec B)) i| ≤ δ := by
    intro i
    have hs : (∑ k : Fin 3, |A i k * B k|) ≤ 3*y := by
      calc
        (∑ k : Fin 3, |A i k * B k|) ≤ ∑ _k : Fin 3, y := by
          apply Finset.sum_le_sum
          intro k _
          rw [abs_mul]
          exact mul_le_mul (hA i k) (hB k) (abs_nonneg _) (by linarith)
        _ = 3*y := by simp
    apply (hround i).trans
    exact add_le_add (mul_le_mul_of_nonneg_left (add_le_add (hP i) hs)
      (by positivity)) (le_refl _)
  have hn := vector_three_entry_bound (Z-(P+A.mulVec B)) δ hδ hentry
  apply hn.trans
  have hpadding : 3*((5/10^16)*(x+3*y)+1/10^322) ≤ (1/2^46)*(1+x+y) := by
    nlinarith
  convert hpadding using 1; dsimp [δ, x, y]; ring

/-- Complete local translation-error step, using the scalar lower bound
proved for extend_budget. Whole-chain WP induction remains separate. -/
theorem c_translation_composition_budget
    (A Q : Matrix (Fin 3) (Fin 3) ℝ) (P U B V Z : Fin 3 → ℝ) (a p b T t next : ℝ)
    (ha : 0 ≤ a) (hp : 0 ≤ p) (hb : 0 ≤ b) (hT : 0 ≤ T) (ht : 0 ≤ t)
    (hQ : Qᵀ*Q = 1) (hAe : Real.sqrt (frobSq (A-Q)) ≤ a)
    (hPe : Real.sqrt (vectorSq (P-U)) ≤ p)
    (hBe : Real.sqrt (vectorSq (B-V)) ≤ b)
    (hU : Real.sqrt (vectorSq U) ≤ T) (hV : Real.sqrt (vectorSq V) ≤ t)
    (hround : ∀ i, |Z i-(P i+A.mulVec B i)| ≤
      (5/10^16)*(|P i|+∑ k, |A i k * B k|)+1/10^322)
    (hnext : p+a*t+(1+a)*b+(1/2^46)*(1+T+p+(1+a)*(t+b)) ≤ next) :
    Real.sqrt (vectorSq (Z-(U+Q.mulVec V))) ≤ next := by
  have hrounding := c_translation_composition_rounding A P B Z a p b T t ha hp hb hT ht
    (nearby_rotation_entry_bound A Q a hQ hAe)
    (nearby_translation_entry_bound P U p T hPe hU)
    (nearby_translation_entry_bound B V b t hBe hV) hround
  exact (vector_translation_composition_error A Q P U B V Z a p b t _
    hQ hAe hPe hBe hV hrounding).trans hnext

/-- A rigid composition's ideal translation norm is at most the sum of the
input travel bounds; the represented-matrix drift is handled separately. -/
theorem ideal_translation_travel (Q : Matrix (Fin 3) (Fin 3) ℝ)
    (U V : Fin 3 → ℝ) (T t next : ℝ) (hQ : Qᵀ*Q = 1)
    (hU : Real.sqrt (vectorSq U) ≤ T) (hV : Real.sqrt (vectorSq V) ≤ t)
    (hnext : T+t ≤ next) : Real.sqrt (vectorSq (U+Q.mulVec V)) ≤ next := by
  rw [← column_norm, column_add, column_mulVec]
  have h := norm_add_le (columnMatrix U) (Q*columnMatrix V)
  rw [frob_norm_left Q _ hQ, column_norm, column_norm] at h
  exact h.trans ((add_le_add hU hV).trans hnext)


/-- Composition preserves the exact ideal rigid-rotation semantics. -/
lemma proper_rotation_composition (Q S : Matrix n n ℝ)
    (hQ : ProperRotation Q) (hS : ProperRotation S) : ProperRotation (Q*S) := by
  constructor
  · rw [Matrix.transpose_mul]
    calc
      Q*S*(Sᵀ*Qᵀ) = Q*(S*Sᵀ)*Qᵀ := by simp only [Matrix.mul_assoc]
      _ = 1 := by rw [hS.1, mul_one, hQ.1]
  · rw [Matrix.det_mul, hQ.2, hS.2, one_mul]

/-- The three scalar translation postconditions in nc_compose, including the
initial offset addition, match the vector-rounding premise exactly. -/
theorem c_translation_composition_entry_contract (a : Fin 9 → ℝ) (p b z : Fin 3 → ℝ)
    (h0 : |z 0-(p 0+a 0 * b 0+a 1 * b 1+a 2 * b 2)| ≤
      (5/10^16)*(|p 0|+|a 0 * b 0|+|a 1 * b 1|+|a 2 * b 2|)+1/10^322)
    (h1 : |z 1-(p 1+a 3 * b 0+a 4 * b 1+a 5 * b 2)| ≤
      (5/10^16)*(|p 1|+|a 3 * b 0|+|a 4 * b 1|+|a 5 * b 2|)+1/10^322)
    (h2 : |z 2-(p 2+a 6 * b 0+a 7 * b 1+a 8 * b 2)| ≤
      (5/10^16)*(|p 2|+|a 6 * b 0|+|a 7 * b 1|+|a 8 * b 2|)+1/10^322)
    : ∀ i, |z i-(p i+(rowMajor a).mulVec b i)| ≤
      (5/10^16)*(|p i|+∑ k, |rowMajor a i k * b k|)+1/10^322 := by
  intro i
  fin_cases i <;>
    norm_num [rowMajor, Matrix.mulVec, dotProduct, Fin.sum_univ_succ, add_assoc] at *
  all_goals assumption

end TranslationNorm

section ChainCertificate
open scoped Matrix.Norms.Frobenius
set_option autoImplicit false

/-- A pose of exact represented-real entries. This does not execute or model
floating-point operations: their error is supplied by the separate C contracts. -/
structure ChainPose where
  rotation : Matrix (Fin 3) (Fin 3) ℝ
  position : Fin 3 → ℝ

def chainIdentity : ChainPose := ⟨1, 0⟩

def chainCompose (a b : ChainPose) : ChainPose :=
  ⟨a.rotation * b.rotation, a.position + a.rotation.mulVec b.position⟩

/-- The three quantities carried by the C acceptance routine's pose_budget. -/
structure ChainBudget where
  rotation : ℝ
  position : ℝ
  travel : ℝ

def chainZeroBudget : ChainBudget := ⟨0, 0, 0⟩

/-- A certificate relates computed entries to an ideal proper rigid pose;
travel bounds the ideal translation, not the computed translation. -/
def ChainCertified (computed ideal : ChainPose) (budget : ChainBudget) : Prop :=
  ProperRotation ideal.rotation ∧
  Real.sqrt (frobSq (computed.rotation - ideal.rotation)) ≤ budget.rotation ∧
  Real.sqrt (vectorSq (computed.position - ideal.position)) ≤ budget.position ∧
  Real.sqrt (vectorSq ideal.position) ≤ budget.travel

/-- Exactly the lower bounds in extend_budget, including absolute rounding
padding through the separately proved component-to-norm bridge. -/
def ChainBudgetStep (before operand next : ChainBudget) : Prop :=
  before.rotation + (1 + before.rotation) * operand.rotation +
    (1 / 2^46) * (1 + before.rotation) * (1 + operand.rotation) ≤ next.rotation ∧
  before.position + before.rotation * operand.travel +
    (1 + before.rotation) * operand.position + (1 / 2^46) *
      (1 + before.travel + before.position +
        (1 + before.rotation) * (operand.travel + operand.position)) ≤ next.position ∧
  before.travel + operand.travel ≤ next.travel

/-- The matrix/vector forms of nc_compose's twelve scalar postconditions.
The computed trace may contain rounding; no exact-arithmetic execution is assumed. -/
def ChainRoundedComposition (a b computed : ChainPose) : Prop :=
  (∀ i j, |(computed.rotation - a.rotation * b.rotation) i j| ≤
    (4 / 10^16) * (∑ k, |a.rotation i k * b.rotation k j|) + 1 / 10^322) ∧
  (∀ i, |computed.position i - (a.position i + a.rotation.mulVec b.position i)| ≤
    (5 / 10^16) * (|a.position i| + ∑ k, |a.rotation i k * b.position k|) + 1 / 10^322)

lemma chain_certificate_nonnegative (computed ideal : ChainPose) (budget : ChainBudget)
    (h : ChainCertified computed ideal budget) :
    0 ≤ budget.rotation ∧ 0 ≤ budget.position ∧ 0 ≤ budget.travel :=
  ⟨(Real.sqrt_nonneg _).trans h.2.1, (Real.sqrt_nonneg _).trans h.2.2.1,
    (Real.sqrt_nonneg _).trans h.2.2.2⟩

lemma chain_identity_certificate :
    ChainCertified chainIdentity chainIdentity chainZeroBudget := by
  simp [ChainCertified, chainIdentity, chainZeroBudget, ProperRotation,
    frobSq, vectorSq]

/-- One certified step combines operand geometry, all twelve IEEE error
postconditions, and the actual upward-rounded budget's lower bounds. -/
theorem c_chain_composition_certificate
    (a b idealA idealB computed : ChainPose) (before operand next : ChainBudget)
    (ha : ChainCertified a idealA before) (hb : ChainCertified b idealB operand)
    (hround : ChainRoundedComposition a b computed)
    (hbudget : ChainBudgetStep before operand next) :
    ChainCertified computed (chainCompose idealA idealB) next := by
  have hna := chain_certificate_nonnegative a idealA before ha
  have hnb := chain_certificate_nonnegative b idealB operand hb
  refine ⟨proper_rotation_composition _ _ ha.1 hb.1, ?_, ?_, ?_⟩
  · exact c_rotation_composition_budget a.rotation b.rotation idealA.rotation
      idealB.rotation computed.rotation before.rotation operand.rotation next.rotation
      hna.1 hnb.1 (mul_eq_one_comm.mp ha.1.1) hb.1.1 ha.2.1 hb.2.1
      hround.1 hbudget.1
  · exact c_translation_composition_budget a.rotation idealA.rotation a.position
      idealA.position b.position idealB.position computed.position before.rotation
      before.position operand.position before.travel operand.travel next.position
      hna.1 hna.2.1 hnb.2.1 hna.2.2 hnb.2.2 (mul_eq_one_comm.mp ha.1.1)
      ha.2.1 ha.2.2.1 hb.2.2.1 ha.2.2.2 hb.2.2.2 hround.2 hbudget.2.1
  · exact ideal_translation_travel idealA.rotation idealA.position idealB.position
      before.travel operand.travel next.travel (mul_eq_one_comm.mp ha.1.1)
      ha.2.2.2 hb.2.2.2 hbudget.2.2

/-- Ordered ideal prefix, starting with identity and multiplying on the right. -/
def idealChain (operand : ℕ → ChainPose) : ℕ → ChainPose
  | 0 => chainIdentity
  | k + 1 => chainCompose (idealChain operand k) (operand k)

/-- Full prefix induction. Every executed composition must supply its operand
IEEE rounding contract, and every operand transform must have its own certificate.
No endpoint-only premise or omission of intermediate steps is permitted. -/
theorem c_fk_chain_certificate
    (count : ℕ) (computed operand ideal : ℕ → ChainPose)
    (budget localBudget : ℕ → ChainBudget)
    (hstart : computed 0 = chainIdentity) (hzero : budget 0 = chainZeroBudget)
    (hlocal : ∀ k < count, ChainCertified (operand k) (ideal k) (localBudget k))
    (hround : ∀ k < count, ChainRoundedComposition (computed k) (operand k) (computed (k+1)))
    (hbudget : ∀ k < count, ChainBudgetStep (budget k) (localBudget k) (budget (k+1))) :
    ∀ k ≤ count, ChainCertified (computed k) (idealChain ideal k) (budget k) := by
  intro k hk
  induction k with
  | zero => simpa [idealChain, hstart, hzero] using chain_identity_certificate
  | succ k ih =>
      have hlt : k < count := by omega
      exact c_chain_composition_certificate _ _ _ _ _ _ _ _
        (ih (by omega)) (hlocal k hlt) (hround k hlt) (hbudget k hlt)

/-- The actual serial-chain schedule: origin, motion, origin, motion, ..., tip.
The fixed URDF transforms are already folded into each origin and the final tip. -/
def serialChainStep (origins motions : ℕ → ChainPose) (tip : ChainPose)
    (count k : ℕ) : ChainPose :=
  if k < 2 * count then
    if k % 2 = 0 then origins (k / 2) else motions (k / 2)
  else tip

def serialChainPrefix (origins motions : ℕ → ChainPose) : ℕ → ChainPose
  | 0 => chainIdentity
  | k + 1 => chainCompose (chainCompose (serialChainPrefix origins motions k)
      (origins k)) (motions k)

lemma serial_chain_origin_step (origins motions : ℕ → ChainPose) (tip : ChainPose)
    (count k : ℕ) (hk : k < count) :
    serialChainStep origins motions tip count (2*k) = origins k := by
  simp [serialChainStep, show 2*k < 2*count by omega]

lemma serial_chain_motion_step (origins motions : ℕ → ChainPose) (tip : ChainPose)
    (count k : ℕ) (hk : k < count) :
    serialChainStep origins motions tip count (2*k+1) = motions k := by
  simp [serialChainStep, show 2*k+1 < 2*count by omega, Nat.add_div,
    Nat.add_mod]

lemma serial_chain_tip_step (origins motions : ℕ → ChainPose) (tip : ChainPose)
    (count : ℕ) : serialChainStep origins motions tip count (2*count) = tip := by
  simp [serialChainStep]

/-- The interleaved schedule agrees with the URDF serial-chain recurrence at
every link, so origins and motions cannot silently be swapped or omitted. -/
theorem serial_chain_prefix_equivalence
    (origins motions : ℕ → ChainPose) (tip : ChainPose) (count : ℕ) :
    ∀ k ≤ count, idealChain (serialChainStep origins motions tip count) (2*k) =
      serialChainPrefix origins motions k := by
  intro k hk
  induction k with
  | zero => rfl
  | succ k ih =>
      have hlt : k < count := by omega
      rw [show 2*(k+1) = (2*k+1)+1 by omega, idealChain, idealChain]
      rw [serial_chain_motion_step _ _ _ _ _ hlt,
        serial_chain_origin_step _ _ _ _ _ hlt, ih (by omega)]
      rfl

theorem serial_chain_endpoint_equivalence
    (origins motions : ℕ → ChainPose) (tip : ChainPose) (count : ℕ) :
    idealChain (serialChainStep origins motions tip count) (2*count+1) =
      chainCompose (serialChainPrefix origins motions count) tip := by
  rw [idealChain, serial_chain_tip_step,
    serial_chain_prefix_equivalence _ _ _ _ _ (le_refl _)]

/-- All post-motion cached links and the tool endpoint inherit the chain
certificate. The C/WP bridge still has to identify its actual stored values with
the computed trace and discharge every operand/rounding/budget premise. -/
theorem c_serial_fk_chain_certificate
    (count : ℕ) (computed operand : ℕ → ChainPose)
    (origins motions : ℕ → ChainPose) (tip : ChainPose)
    (budget localBudget : ℕ → ChainBudget)
    (hstart : computed 0 = chainIdentity) (hzero : budget 0 = chainZeroBudget)
    (hlocal : ∀ k < 2*count+1, ChainCertified (operand k)
      (serialChainStep origins motions tip count k) (localBudget k))
    (hround : ∀ k < 2*count+1,
      ChainRoundedComposition (computed k) (operand k) (computed (k+1)))
    (hbudget : ∀ k < 2*count+1,
      ChainBudgetStep (budget k) (localBudget k) (budget (k+1))) :
    (∀ k < count, ChainCertified (computed (2*(k+1)))
      (serialChainPrefix origins motions (k+1)) (budget (2*(k+1)))) ∧
    ChainCertified (computed (2*count+1))
      (chainCompose (serialChainPrefix origins motions count) tip) (budget (2*count+1)) := by
  have h := c_fk_chain_certificate (2*count+1) computed operand
    (serialChainStep origins motions tip count) budget localBudget hstart hzero hlocal hround hbudget
  constructor
  · intro k hk
    have hp := h (2*(k+1)) (by omega)
    rwa [serial_chain_prefix_equivalence _ _ _ _ _ (by omega)] at hp
  · have hp := h (2*count+1) (le_refl _)
    rwa [serial_chain_endpoint_equivalence] at hp

/-- Position acceptance is about the ideal chain endpoint. The caller must
bound the represented endpoint-to-target residual including subtraction/norm
rounding; the chain position error is added rather than discarded. -/
theorem c_chain_position_acceptance
    (computed ideal : ChainPose) (budget : ChainBudget) (target : Fin 3 → ℝ)
    (residual bound tolerance : ℝ) (hcert : ChainCertified computed ideal budget)
    (hresidual : Real.sqrt (vectorSq (computed.position - target)) ≤ residual)
    (hbound : residual + budget.position ≤ bound) (haccept : bound ≤ tolerance) :
    Real.sqrt (vectorSq (ideal.position - target)) ≤ tolerance := by
  have h := dist_triangle (columnMatrix ideal.position) (columnMatrix computed.position)
    (columnMatrix target)
  simp only [dist_eq_norm] at h
  rw [norm_sub_rev (columnMatrix ideal.position) (columnMatrix computed.position)] at h
  simp only [← column_sub, column_norm] at h
  exact h.trans ((add_le_add hcert.2.2.1 hresidual).trans (by linarith))

/-- Rotation acceptance also includes the target's distance to its closest
proper rotation. The IEEE chord helper's two branch contracts then bound the
principal angle between ideal rigid rotations, including the near-pi branch. -/
theorem c_chain_rotation_acceptance
    (computed ideal : ChainPose) (budget : ChainBudget)
    (target idealTarget : Matrix (Fin 3) (Fin 3) ℝ)
    (targetError residual chord bound tolerance : ℝ)
    (hcert : ChainCertified computed ideal budget) (htarget : ProperRotation idealTarget)
    (htargetError : Real.sqrt (frobSq (target - idealTarget)) ≤ targetError)
    (hresidual : Real.sqrt (frobSq (computed.rotation - target)) ≤ residual)
    (hchord : residual + budget.rotation + targetError ≤ chord)
    (hsmall : chord ≤ 2 → chord * cAngleScale * (1 + chord^2 * cAngleCubic) ≤ bound)
    (hlarge : 2 < chord → bound = cAnglePi) (haccept : bound ≤ tolerance) :
    rotationAngle ideal.rotation idealTarget ≤ tolerance := by
  have hfirst := dist_triangle ideal.rotation computed.rotation target
  have hsecond := dist_triangle ideal.rotation target idealTarget
  simp only [dist_eq_norm] at hfirst hsecond
  rw [norm_sub_rev ideal.rotation computed.rotation] at hfirst
  have hnorm := hsecond.trans (add_le_add hfirst (le_refl _))
  simp only [frob_norm_eq] at hnorm
  have hd : Real.sqrt (frobSq (ideal.rotation - idealTarget)) ≤ chord :=
    hnorm.trans ((add_le_add (add_le_add hcert.2.1 hresidual) htargetError).trans
      (by linarith))
  exact (c_angle_budget_sound ideal.rotation idealTarget chord bound hcert.1 htarget
    ((Real.sqrt_nonneg _).trans hd) (Real.sqrt_le_iff.mp hd).2 hsmall hlarge).trans haccept

end ChainCertificate

end NormaKinematics
