/- Interpret represented-value acceptance witnesses. This is conditional on
matching FK/budget traces and validated model/target inputs, not an execution
axiom or a proof of the upstream solver callers. -/
namespace NormaAcceptanceTrace
open NormaKinematics NormaMotion NormaFKTrace
set_option autoImplicit false

def PositionSquare (a t : CPose) : ℝ :=
  (a.p 0-t.p 0)*(a.p 0-t.p 0) + (a.p 1-t.p 1)*(a.p 1-t.p 1) +
  (a.p 2-t.p 2)*(a.p 2-t.p 2)

def RotationSquare (a t : CPose) : ℝ :=
  (a.r 0-t.r 0)*(a.r 0-t.r 0) + (a.r 1-t.r 1)*(a.r 1-t.r 1) +
  (a.r 2-t.r 2)*(a.r 2-t.r 2) + (a.r 3-t.r 3)*(a.r 3-t.r 3) +
  (a.r 4-t.r 4)*(a.r 4-t.r 4) + (a.r 5-t.r 5)*(a.r 5-t.r 5) +
  (a.r 6-t.r 6)*(a.r 6-t.r 6) + (a.r 7-t.r 7)*(a.r 7-t.r 7) +
  (a.r 8-t.r 8)*(a.r 8-t.r 8)

def TargetBound (p : CPose) (bound : ℝ) : Prop :=
  ∀ i j : Fin 3, 4*|rowMajor p.r i 0*rowMajor p.r j 0+
    rowMajor p.r i 1*rowMajor p.r j 1+rowMajor p.r i 2*rowMajor p.r j 2-
    (if i=j then 1 else 0)| ≤ bound

def ResultTrace (count : ℕ) (origins : ℕ → CPose) (kinds : ℕ → ℤ)
    (q : ℕ → ℝ) (tip target actual : CPose)
    (cr cp tr chord position angle : ℝ) : Prop :=
  BudgetComplete count origins kinds q (count : ℤ) tip cr cp ∧
  0 ≤ cr ∧ 0 ≤ cp ∧ 0 ≤ tr ∧ TargetBound target tr ∧
  0 ≤ position-cp ∧ PositionSquare actual target ≤ (position-cp)*(position-cp) ∧
  0 ≤ chord-cr-tr ∧ RotationSquare actual target ≤ (chord-cr-tr)*(chord-cr-tr) ∧
  (chord ≤ 2 → chord*(6369051672525773/9007199254740992)*
    (1+chord*chord*(3002399751580331/72057594037927936)) ≤ angle) ∧
  (2 < chord → angle = 3537118876014221/1125899906842624)

lemma position_square_equivalence (a t : CPose) :
    PositionSquare a t = vectorSq (a.p-t.p) := by
  simp [PositionSquare, vectorSq, Fin.sum_univ_succ, pow_two]
  ; ring

lemma rotation_square_equivalence (a t : CPose) :
    RotationSquare a t = frobSq (rowMajor a.r-rowMajor t.r) := by
  rw [frobSq_sum]
  norm_num [RotationSquare, Fin.sum_univ_succ, rowMajor, pow_two]
  ; ring

lemma target_bound_sound (target : CPose) (bound : ℝ)
    (hd : 0 < determinantPolynomial target.r) (hb : 0 ≤ bound)
    (h : TargetBound target bound) :
    ProperRotation (polarRotation target) ∧
    Real.sqrt (frobSq (rowMajor target.r-polarRotation target)) ≤ bound := by
  have hc := polar_rotation_closest target hd
  exact ⟨hc.1, c_rotation_budget_sound target.r (polarRotation target) bound hd hc hb h⟩

/-- The returned bounds cover the ideal serial-chain endpoint relative to the
validated target's rigid interpretation. Solver tolerances and upstream caller
preconditions remain separate proof obligations. -/
theorem acceptance_endpoint_bounds (reduced libmS libmC : ℝ → ℝ)
    (count : ℕ) (origins links : ℕ → CPose) (kinds : ℕ → ℤ)
    (axes : ℕ → Fin 3 → ℝ) (q : ℕ → ℝ)
    (tip target actual : CPose) (cr cp tr chord position angle : ℝ)
    (hcount : 0 < count)
    (htrace : TracePrefix reduced libmS libmC count origins links kinds axes q)
    (haxis : ∀ j < count, 0 < vectorSq (axes j))
    (horigin : ∀ j < count, 0 < determinantPolynomial (origins j).r)
    (htip : 0 < determinantPolynomial tip.r)
    (htarget : 0 < determinantPolynomial target.r)
    (hcompose : TraceCompose (links (count-1)) tip actual)
    (hresult : ResultTrace count origins kinds q tip target actual cr cp tr chord position angle) :
    let ideal := chainCompose
      (serialChainPrefix (fun k => idealOrigin (origins k))
        (fun k => idealMotion (kinds k) (axes k) (q k)) count) (idealOrigin tip)
    Real.sqrt (vectorSq (ideal.position-target.p)) ≤ position ∧
      rotationAngle ideal.rotation (polarRotation target) ≤ angle := by
  obtain ⟨hbudget,_,_,htr,htargetBound,hpn,hps,hrn,hrs,hsmall,hlarge⟩ := hresult
  obtain ⟨travel,hcert⟩ := budget_complete_endpoint_certificate reduced libmS libmC
    count origins links kinds axes q htrace haxis horigin (count : ℤ)
    tip actual cr cp (by omega) htip (by simpa using hcompose) hbudget
  simp only [Int.toNat_natCast] at hcert
  have hp : Real.sqrt (vectorSq (actual.p-target.p)) ≤ position-cp := by
    apply Real.sqrt_le_iff.mpr
    refine ⟨hpn, ?_⟩
    rw [← position_square_equivalence]
    simpa [pow_two] using hps
  have hr : Real.sqrt (frobSq (rowMajor actual.r-rowMajor target.r)) ≤ chord-cr-tr := by
    apply Real.sqrt_le_iff.mpr
    refine ⟨hrn, ?_⟩
    rw [← rotation_square_equivalence]
    simpa [pow_two] using hrs
  have ht := target_bound_sound target tr htarget htr htargetBound
  constructor
  · exact c_chain_position_acceptance _ _ ⟨cr,cp,travel⟩ target.p (position-cp)
      position position hcert hp (by simp) (le_refl _)
  · apply c_chain_rotation_acceptance _ _ ⟨cr,cp,travel⟩ (rowMajor target.r)
      (polarRotation target) tr (chord-cr-tr) chord angle angle hcert ht.1 ht.2 hr
      (by dsimp; linarith) _ _ (le_refl _)
    · intro h
      simpa [cAngleScale,cAngleCubic,pow_two,mul_assoc] using hsmall h
    · intro h
      simpa [cAnglePi] using hlarge h

end NormaAcceptanceTrace
