import Mathlib.Analysis.Calculus.Taylor
import Mathlib.Analysis.SpecialFunctions.Trigonometric.Deriv
import Mathlib.Analysis.SpecialFunctions.Trigonometric.Bounds
import Mathlib.Analysis.Real.Pi.Bounds
import Mathlib.Tactic

open Set
set_option maxHeartbeats 1200000

namespace NormaTrig

noncomputable def sinePoly (r : ℝ) : ℝ :=
  let z := r * r
  r + r*z*(-1/6+z*(1/120+z*(-1/5040+z*(1/362880+
    z*(-1/39916800+z*(1/6227020800+z*(-1/1307674368000+
    z*(1/355687428096000))))))))

noncomputable def cosinePoly (r : ℝ) : ℝ :=
  let z := r * r
  1+z*(-1/2+z*(1/24+z*(-1/720+z*(1/40320+
    z*(-1/3628800+z*(1/479001600+z*(-1/87178291200+
    z*(1/20922789888000))))))))

lemma sine_poly_taylor (r : ℝ) (hr : r ≠ 0) :
    taylorWithinEval Real.sin 17 (uIcc 0 r) 0 r = sinePoly r := by
  have hc (n : ℕ) : iteratedDerivWithin n Real.sin (uIcc 0 r) 0 =
      iteratedDeriv n Real.sin 0 :=
    iteratedDerivWithin_eq_iteratedDeriv (uniqueDiffOn_uIcc hr.symm)
      Real.contDiff_sin.contDiffAt (left_mem_uIcc)
  norm_num [taylorWithinEval_succ, hc, sinePoly, Nat.factorial]
  ; ring

lemma cosine_poly_taylor (r : ℝ) (hr : r ≠ 0) :
    taylorWithinEval Real.cos 16 (uIcc 0 r) 0 r = cosinePoly r := by
  have hc (n : ℕ) : iteratedDerivWithin n Real.cos (uIcc 0 r) 0 =
      iteratedDeriv n Real.cos 0 :=
    iteratedDerivWithin_eq_iteratedDeriv (uniqueDiffOn_uIcc hr.symm)
      Real.contDiff_cos.contDiffAt (left_mem_uIcc)
  norm_num [taylorWithinEval_succ, hc, cosinePoly, Nat.factorial]
  ; ring

theorem sine_truncation (r : ℝ) (hr : |r| ≤ 393/500) :
    |Real.sin r - sinePoly r| ≤ 1/10000000000000000 := by
  by_cases hz : r = 0
  · subst r
    norm_num [sinePoly]
  obtain ⟨y, _, h⟩ := taylor_mean_remainder_lagrange_iteratedDeriv
    (f := Real.sin) (n := 17) (Ne.symm hz) Real.contDiff_sin.contDiffOn
  rw [sine_poly_taylor r hz] at h
  rw [h, sub_zero, abs_div, abs_mul, abs_pow, Nat.abs_cast]
  calc
    _ ≤ 1 * |r|^18 / (Nat.factorial 18 : ℝ) := by
      gcongr
      exact Real.abs_iteratedDeriv_sin_le_one 18 y
    _ ≤ (393/500 : ℝ)^18 / (Nat.factorial 18 : ℝ) := by
      simp only [one_mul]
      gcongr
    _ ≤ 1/10000000000000000 := by norm_num

theorem cosine_truncation (r : ℝ) (hr : |r| ≤ 393/500) :
    |Real.cos r - cosinePoly r| ≤ 1/10000000000000000 := by
  by_cases hz : r = 0
  · subst r
    norm_num [cosinePoly]
  obtain ⟨y, _, h⟩ := taylor_mean_remainder_lagrange_iteratedDeriv
    (f := Real.cos) (n := 16) (Ne.symm hz) Real.contDiff_cos.contDiffOn
  rw [cosine_poly_taylor r hz] at h
  rw [h, sub_zero, abs_div, abs_mul, abs_pow, Nat.abs_cast]
  calc
    _ ≤ 1 * |r|^17 / (Nat.factorial 17 : ℝ) := by
      gcongr
      exact Real.abs_iteratedDeriv_cos_le_one 17 y
    _ ≤ (393/500 : ℝ)^17 / (Nat.factorial 17 : ℝ) := by
      simp only [one_mul]
      gcongr
    _ ≤ 1/10000000000000000 := by norm_num

theorem sine_rounded_accuracy (r v : ℝ) (hr : |r| ≤ 393/500)
    (hv : |v - sinePoly r| ≤ 1/1000000000000000) :
    |v - Real.sin r| ≤ 11/10000000000000000 := by
  have ht := sine_truncation r hr
  have ha := abs_add_le (v - sinePoly r) (sinePoly r - Real.sin r)
  rw [abs_sub_comm (sinePoly r)] at ha
  have he : v - sinePoly r + (sinePoly r - Real.sin r) = v - Real.sin r := by ring
  rw [he] at ha
  linarith

theorem cosine_rounded_accuracy (r v : ℝ) (hr : |r| ≤ 393/500)
    (hv : |v - cosinePoly r| ≤ 1/1000000000000000) :
    |v - Real.cos r| ≤ 11/10000000000000000 := by
  have ht := cosine_truncation r hr
  have ha := abs_add_le (v - cosinePoly r) (cosinePoly r - Real.cos r)
  rw [abs_sub_comm (cosinePoly r)] at ha
  have he : v - cosinePoly r + (cosinePoly r - Real.cos r) = v - Real.cos r := by ring
  rw [he] at ha
  linarith

theorem sine_shift_accuracy (r x v delta : ℝ)
    (hv : |v - Real.sin r| ≤ 11/10000000000000000)
    (hx : |r - x| ≤ delta) :
    |v - Real.sin x| ≤ 11/10000000000000000 + delta := by
  have hl := Real.abs_sin_sub_sin_le r x
  have ha := abs_add_le (v - Real.sin r) (Real.sin r - Real.sin x)
  have he : v - Real.sin r + (Real.sin r - Real.sin x) = v - Real.sin x := by ring
  rw [he] at ha
  linarith

theorem cosine_shift_accuracy (r x v delta : ℝ)
    (hv : |v - Real.cos r| ≤ 11/10000000000000000)
    (hx : |r - x| ≤ delta) :
    |v - Real.cos x| ≤ 11/10000000000000000 + delta := by
  have hl := Real.abs_cos_sub_cos_le r x
  have ha := abs_add_le (v - Real.cos r) (Real.cos r - Real.cos x)
  have he : v - Real.cos r + (Real.cos r - Real.cos x) = v - Real.cos x := by ring
  rw [he] at ha
  linarith

noncomputable def piHi : ℝ := 3.141592653589793115997963468544185161590576171875
noncomputable def piLo : ℝ := 0.000000000000000122464679914735320717376402945839660462569212467758006379625612680683843791484832763671875

theorem pi_split_accuracy : |piHi + piLo - Real.pi| ≤ 1/100000000000000000000 := by
  have hlo := Real.pi_gt_d20
  have hhi := Real.pi_lt_d20
  rw [abs_le]
  norm_num [piHi, piLo] at *
  constructor <;> linarith

theorem half_pi_split_accuracy : |piHi/2 + piLo/2 - Real.pi/2| ≤ 1/100000000000000000000 := by
  have h := pi_split_accuracy
  have he : piHi/2 + piLo/2 - Real.pi/2 = (piHi + piLo - Real.pi)/2 := by ring
  rw [he, abs_div]
  norm_num
  linarith

theorem reduction_to_pi (a r : ℝ)
    (h : |r - (a - (piHi + piLo))| ≤ 1/1000000000000000) :
    |r - (a - Real.pi)| ≤ 2/1000000000000000 := by
  have hp := pi_split_accuracy
  have ha := abs_add_le (r - (a - (piHi + piLo))) (Real.pi - (piHi + piLo))
  rw [abs_sub_comm Real.pi] at ha
  have he : r - (a - (piHi + piLo)) + (Real.pi - (piHi + piLo)) = r - (a - Real.pi) := by ring
  rw [he] at ha
  linarith

theorem reduction_to_half_pi (a r : ℝ)
    (h : |r - (a - (piHi/2 + piLo/2))| ≤ 1/1000000000000000) :
    |r - (a - Real.pi/2)| ≤ 2/1000000000000000 := by
  have hp := half_pi_split_accuracy
  have ha := abs_add_le (r - (a - (piHi/2 + piLo/2))) (Real.pi/2 - (piHi/2 + piLo/2))
  rw [abs_sub_comm (Real.pi/2)] at ha
  have he : r - (a - (piHi/2 + piLo/2)) + (Real.pi/2 - (piHi/2 + piLo/2)) = r - (a - Real.pi/2) := by ring
  rw [he] at ha
  linarith

theorem tiny_sine_accuracy (q : ℝ) (hq : |q| ≤ 1/134217728) :
    |q - Real.sin q| ≤ 1/1000000000000000000000000 := by
  calc
    _ ≤ |q|^3 / 6 := Real.abs_sub_sin_le q
    _ ≤ (1/134217728 : ℝ)^3/6 := by gcongr
    _ ≤ _ := by norm_num

theorem tiny_cosine_accuracy (q : ℝ) (hq : |q| ≤ 1/134217728) :
    |1 - Real.cos q| ≤ 3/100000000000000000 := by
  have hlow : 1 - q^2/2 ≤ Real.cos q := Real.one_sub_sq_div_two_le_cos
  have hhigh := Real.cos_le_one q
  have hs : q^2 ≤ (1/134217728 : ℝ)^2 := by
    rw [← sq_abs q]
    gcongr
  rw [abs_of_nonneg (by linarith)]
  norm_num at hs
  linarith

theorem quadrant_one_accuracy (a r sr cr : ℝ)
    (hr : |r| ≤ 393/500)
    (hs : |sr - sinePoly r| ≤ 1/1000000000000000)
    (hc : |cr - cosinePoly r| ≤ 1/1000000000000000)
    (hd : |r - (a - Real.pi/2)| ≤ 2/1000000000000000) :
    |cr - Real.sin a| ≤ 31/10000000000000000 ∧
    |-sr - Real.cos a| ≤ 31/10000000000000000 := by
  have hs' := sine_shift_accuracy r (a - Real.pi/2) sr _ (sine_rounded_accuracy r sr hr hs) hd
  have hc' := cosine_shift_accuracy r (a - Real.pi/2) cr _ (cosine_rounded_accuracy r cr hr hc) hd
  norm_num [Real.sin_sub, Real.cos_sub] at hs' hc'
  constructor
  · linarith
  · have he : -sr - Real.cos a = -(sr + Real.cos a) := by ring
    rw [he, abs_neg]
    linarith

theorem quadrant_two_accuracy (a r sr cr : ℝ)
    (hr : |r| ≤ 393/500)
    (hs : |sr - sinePoly r| ≤ 1/1000000000000000)
    (hc : |cr - cosinePoly r| ≤ 1/1000000000000000)
    (hd : |r - (a - Real.pi)| ≤ 2/1000000000000000) :
    |-sr - Real.sin a| ≤ 31/10000000000000000 ∧
    |-cr - Real.cos a| ≤ 31/10000000000000000 := by
  have hs' := sine_shift_accuracy r (a - Real.pi) sr _ (sine_rounded_accuracy r sr hr hs) hd
  have hc' := cosine_shift_accuracy r (a - Real.pi) cr _ (cosine_rounded_accuracy r cr hr hc) hd
  norm_num [Real.sin_sub, Real.cos_sub] at hs' hc'
  constructor
  · have he : -sr - Real.sin a = -(sr + Real.sin a) := by ring
    rw [he, abs_neg]
    linarith
  · have he : -cr - Real.cos a = -(cr + Real.cos a) := by ring
    rw [he, abs_neg]
    linarith

theorem sine_restore_sign (q s eps : ℝ)
    (h : |s - Real.sin (|q|)| ≤ eps) :
    |(if q < 0 then -s else s) - Real.sin q| ≤ eps := by
  by_cases hq : q < 0
  · rw [ite_eq_left hq]
    rw [abs_of_neg hq, Real.sin_neg, sub_neg_eq_add] at h
    have he : -s - Real.sin q = -(s + Real.sin q) := by ring
    simpa only [he, abs_neg] using h
  · rw [ite_eq_right hq]
    simpa only [abs_of_nonneg (le_of_not_gt hq)] using h

theorem cosine_restore_sign (q c eps : ℝ)
    (h : |c - Real.cos (|q|)| ≤ eps) :
    |c - Real.cos q| ≤ eps := by
  simpa only [Real.cos_abs] using h

noncomputable def positiveSineReference (a r : ℝ) : ℝ :=
  if a ≤ piHi/4 then sinePoly r
  else if a ≤ 3*piHi/4 then cosinePoly r else -sinePoly r

noncomputable def positiveCosineReference (a r : ℝ) : ℝ :=
  if a ≤ piHi/4 then cosinePoly r
  else if a ≤ 3*piHi/4 then -sinePoly r else -cosinePoly r

noncomputable def signedSineReference (q r : ℝ) : ℝ :=
  if q < 0 then -positiveSineReference |q| r else positiveSineReference |q| r

lemma negated_polynomial_error (v p e : ℝ) (h : |v - -p| ≤ e) :
    |-v - p| ≤ e := by
  have he : -v - p = -(v - -p) := by ring
  simpa only [he, abs_neg] using h

theorem positive_output_accuracy (a r s c : ℝ)
    (hr : |r| ≤ 393/500)
    (hzero : a ≤ piHi/4 → r = a)
    (hhalf : piHi/4 < a → a ≤ 3*piHi/4 →
      |r - (a - (piHi/2 + piLo/2))| ≤ 1/1000000000000000)
    (hpi : 3*piHi/4 < a →
      |r - (a - (piHi + piLo))| ≤ 1/1000000000000000)
    (hs : |s - positiveSineReference a r| ≤ 1/1000000000000000)
    (hc : |c - positiveCosineReference a r| ≤ 1/1000000000000000) :
    |s - Real.sin a| ≤ 31/10000000000000000 ∧
    |c - Real.cos a| ≤ 31/10000000000000000 := by
  by_cases hz : a ≤ piHi/4
  · simp only [positiveSineReference, positiveCosineReference, ite_eq_left hz] at hs hc
    have hs' := sine_rounded_accuracy r s hr hs
    have hc' := cosine_rounded_accuracy r c hr hc
    rw [hzero hz] at hs' hc'
    constructor <;> linarith
  · by_cases hh : a ≤ 3*piHi/4
    · simp only [positiveSineReference, positiveCosineReference, ite_eq_right hz,
        ite_eq_left hh] at hs hc
      have hc' := negated_polynomial_error c (sinePoly r) _ hc
      have ha := quadrant_one_accuracy a r (-c) s hr hc' hs
        (reduction_to_half_pi a r (hhalf (lt_of_not_ge hz) hh))
      simpa only [neg_neg] using ha
    · simp only [positiveSineReference, positiveCosineReference, ite_eq_right hz,
        ite_eq_right hh] at hs hc
      have hs' := negated_polynomial_error s (sinePoly r) _ hs
      have hc' := negated_polynomial_error c (cosinePoly r) _ hc
      have ha := quadrant_two_accuracy a r (-s) (-c) hr hs' hc'
        (reduction_to_pi a r (hpi (lt_of_not_ge hh)))
      simpa only [neg_neg] using ha

theorem bounded_kernel_output_accuracy (q r s c : ℝ)
    (htiny : |q| < 1/134217728 → s = q ∧ c = 1)
    (hr : 1/134217728 ≤ |q| → |r| ≤ 393/500)
    (hzero : 1/134217728 ≤ |q| → |q| ≤ piHi/4 → r = |q|)
    (hhalf : piHi/4 < |q| → |q| ≤ 3*piHi/4 →
      |r - (|q| - (piHi/2 + piLo/2))| ≤ 1/1000000000000000)
    (hpi : 3*piHi/4 < |q| →
      |r - (|q| - (piHi + piLo))| ≤ 1/1000000000000000)
    (hs : 1/134217728 ≤ |q| →
      |s - signedSineReference q r| ≤ 1/1000000000000000)
    (hc : 1/134217728 ≤ |q| →
      |c - positiveCosineReference |q| r| ≤ 1/1000000000000000) :
    |s - Real.sin q| ≤ 31/10000000000000000 ∧
    |c - Real.cos q| ≤ 31/10000000000000000 := by
  by_cases ht : |q| < 1/134217728
  · obtain ⟨hs0, hc0⟩ := htiny ht
    rw [hs0, hc0]
    have hs' := tiny_sine_accuracy q (le_of_lt ht)
    have hc' := tiny_cosine_accuracy q (le_of_lt ht)
    constructor <;> linarith
  · have hb := le_of_not_gt ht
    let positiveS := if q < 0 then -s else s
    have hp : |positiveS - positiveSineReference |q| r| ≤ 1/1000000000000000 := by
      have hh := hs hb
      by_cases hq : q < 0
      · simp only [signedSineReference, ite_eq_left hq] at hh
        simpa only [positiveS, ite_eq_left hq] using
          negated_polynomial_error s (positiveSineReference |q| r) _ hh
      · simpa only [positiveS, signedSineReference, ite_eq_right hq] using hh
    have ha := positive_output_accuracy |q| r positiveS c (hr hb)
      (hzero hb) hhalf hpi hp (hc hb)
    have hs' := sine_restore_sign q positiveS _ ha.1
    have hc' := cosine_restore_sign q c _ ha.2
    constructor
    · by_cases hq : q < 0 <;> simpa only [positiveS, hq, ite_true, ite_false, neg_neg] using hs'
    · exact hc'

theorem kernel_uniform_accuracy (q s c : ℝ)
    (hcustom : |q| ≤ piHi →
      |s - Real.sin q| ≤ 31/10000000000000000 ∧
      |c - Real.cos q| ≤ 31/10000000000000000)
    (hfallback : piHi < |q| →
      |s - Real.sin q| ≤ 1/100000000000000 ∧
      |c - Real.cos q| ≤ 1/100000000000000) :
    |s - Real.sin q| ≤ 1/100000000000000 ∧
    |c - Real.cos q| ≤ 1/100000000000000 := by
  by_cases h : |q| ≤ piHi
  · obtain ⟨hs, hc⟩ := hcustom h
    constructor <;> linarith
  · exact hfallback (lt_of_not_ge h)

end NormaTrig
