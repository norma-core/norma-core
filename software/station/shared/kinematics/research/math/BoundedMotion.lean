/-
Compose the actual trig output certificate with the existing Rodrigues bound.
The checker concatenates the independently maintained NormaTrig and
NormaKinematics mathematical sources before this file. No runtime library is
introduced, and external sin/cos accuracy remains an explicit premise.
-/
namespace NormaMotion
open NormaTrig NormaKinematics

noncomputable def sineReference (q r libmS : ℝ) : ℝ :=
  if piHi < |q| then libmS else
  if |q| < 1/134217728 then q else signedSineReference q r

noncomputable def cosineReference (q r libmC : ℝ) : ℝ :=
  if piHi < |q| then libmC else
  if |q| < 1/134217728 then 1 else positiveCosineReference |q| r

def NumericTrigCertificate (q r s c libmS libmC : ℝ) : Prop :=
  (-1 ≤ s ∧ s ≤ 1) ∧ (-1 ≤ c ∧ c ≤ 1) ∧
  (1/134217728 ≤ |q| ∧ |q| ≤ piHi → -(393/500) ≤ r ∧ r ≤ 393/500) ∧
  (1/134217728 ≤ |q| ∧ |q| ≤ piHi/4 → r = |q|) ∧
  (piHi/4 < |q| ∧ |q| ≤ 3*piHi/4 →
    |r - (|q| - (piHi/2 + piLo/2))| ≤ 1/1000000000000000) ∧
  (3*piHi/4 < |q| ∧ |q| ≤ piHi →
    |r - (|q| - (piHi + piLo))| ≤ 1/1000000000000000) ∧
  (piHi < |q| → |libmS-Real.sin q| ≤ 1/100000000000000 ∧
    |libmC-Real.cos q| ≤ 1/100000000000000) ∧
  (piHi < |q| → s = libmS ∧ c = libmC) ∧
  (|q| < 1/134217728 → s = q ∧ c = 1) ∧
  |s-sineReference q r libmS| ≤ 1/1000000000000000 ∧
  |c-cosineReference q r libmC| ≤ 1/1000000000000000

theorem certificate_accuracy (q r s c libmS libmC : ℝ)
    (h : NumericTrigCertificate q r s c libmS libmC) :
    |s-Real.sin q| ≤ 1/100000000000000 ∧
    |c-Real.cos q| ≤ 1/100000000000000 := by
  obtain ⟨_, _, hr, hz, hh, hp, hfa, hfv, ht, hs, hc⟩ := h
  apply kernel_uniform_accuracy q s c
  · intro hb
    apply bounded_kernel_output_accuracy q r s c ht
    · intro htiny
      exact abs_le.mpr (hr ⟨htiny, hb⟩)
    · intro htiny hquarter
      exact hz ⟨htiny, hquarter⟩
    · intro hlo hhi
      exact hh ⟨hlo, hhi⟩
    · intro hlo
      exact hp ⟨hlo, hb⟩
    · intro htiny
      simpa only [sineReference, ite_eq_right (not_lt_of_ge hb),
        ite_eq_right (not_lt_of_ge htiny)] using hs
    · intro htiny
      simpa only [cosineReference, ite_eq_right (not_lt_of_ge hb),
        ite_eq_right (not_lt_of_ge htiny)] using hc
  · intro hb
    obtain ⟨hsv, hcv⟩ := hfv hb
    rw [hsv, hcv]
    exact hfa hb

theorem certified_motion_budget (R : Matrix (Fin 3) (Fin 3) ℝ)
    (x y z u v w q r libmS libmC : ℝ)
    (hx : |x| ≤ 201/100) (hy : |y| ≤ 201/100) (hz : |z| ≤ 201/100)
    (haxis : u^2+v^2+w^2=1)
    (hxe : |x-u| ≤ 4/10^15) (hye : |y-v| ≤ 4/10^15) (hze : |z-w| ≤ 4/10^15)
    (houtput : ∃ s c, NumericTrigCertificate q r s c libmS libmC ∧
      ∀ i j, |(R-rodrigues x y z c s) i j| ≤ 8/10^15) :
    ProperRotation (rodrigues u v w (Real.cos q) (Real.sin q)) ∧
      Real.sqrt (frobSq (R-rodrigues u v w (Real.cos q) (Real.sin q))) ≤ 1/2^40 := by
  obtain ⟨s, c, hcert, hround⟩ := houtput
  have hacc := certificate_accuracy q r s c libmS libmC hcert
  exact c_rodrigues_budget_sound R x y z u v w c s q
    hx hy hz haxis hxe hye hze (abs_le.mpr hcert.2.1)
    (abs_le.mpr hcert.1) (by norm_num at hacc ⊢; exact hacc.2)
    (by norm_num at hacc ⊢; exact hacc.1) hround

end NormaMotion
