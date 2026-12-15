/- Connect actual represented-value C witnesses to the checked pose certificates.
The remaining budget-loop correspondence is an explicit premise, not an axiom. -/
namespace NormaFKTrace
open NormaKinematics NormaMotion
set_option autoImplicit false

lemma trace_compose_certificate (a b c : CPose) (h : TraceCompose a b c) :
    ChainRoundedComposition (represented a) (represented b) (represented c) := by
  obtain ⟨h0,h1,h2,p0,h3,h4,h5,p1,h6,h7,h8,p2⟩ := h
  constructor
  · apply c_rotation_composition_entry_contract a.r b.r c.r
    all_goals norm_num at *
    all_goals assumption
  · apply c_translation_composition_entry_contract a.r a.p b.p c.p
    all_goals norm_num at *
    all_goals assumption

lemma trace_identity_certificate (p : CPose) (h : TraceIdentity p) :
    represented p = chainIdentity := by
  obtain ⟨h0,h1,h2,h3,h4,h5,h6,h7,h8,p0,p1,p2⟩ := h
  apply congrArg₂ ChainPose.mk
  · ext i j
    fin_cases i <;> fin_cases j <;> simp [rowMajor, h0,h1,h2,h3,h4,h5,h6,h7,h8]
  · funext i
    fin_cases i <;> simp [p0,p1,p2]

lemma trace_equal_certificate (a b : CPose) (h : TraceEqual a b) :
    represented a = represented b := by
  obtain ⟨h0,h1,h2,h3,h4,h5,h6,h7,h8,p0,p1,p2⟩ := h
  apply congrArg₂ ChainPose.mk
  · ext i j
    fin_cases i <;> fin_cases j <;> simp [rowMajor, h0,h1,h2,h3,h4,h5,h6,h7,h8]
  · funext i
    fin_cases i <;> simp [p0,p1,p2]

noncomputable def unitAxis (a : Fin 3 → ℝ) : Fin 3 → ℝ :=
  fun i => a i / Real.sqrt (vectorSq a)

lemma unit_axis_squared (a : Fin 3 → ℝ) (ha : 0 < vectorSq a) :
    vectorSq (unitAxis a) = 1 := by
  have hp : 0 < (a 0)^2+(a 1)^2+(a 2)^2 := by
    simpa [vectorSq,Fin.sum_univ_succ,add_assoc] using ha
  have h := normalized_axis_unit (a 0) (a 1) (a 2) hp
  simpa [unitAxis,vectorSq,Fin.sum_univ_succ,add_assoc] using h

lemma trace_axis_certificate (a x : Fin 3 → ℝ)
    (h : TraceAxis (a 0) (a 1) (a 2) (x 0) (x 1) (x 2)) :
    (∀ i, |x i| ≤ 201/100) ∧ (∀ i, |x i-unitAxis a i| ≤ 4/10^15) := by
  obtain ⟨hx,hy,hz,h0,h1,h2⟩ := h
  constructor
  · intro i
    fin_cases i <;> apply abs_le.mpr <;> constructor <;> norm_num at * <;> linarith
  · intro i
    fin_cases i <;> simp only [unitAxis, vectorSq, Fin.sum_univ_succ]
    all_goals norm_num [pow_two, add_assoc] at *
    all_goals assumption

noncomputable def idealMotion (kind : ℤ) (a : Fin 3 → ℝ) (q : ℝ) : ChainPose :=
  if kind = 1 then ⟨1, fun i => unitAxis a i*q⟩
  else ⟨rodrigues (unitAxis a 0) (unitAxis a 1) (unitAxis a 2)
      (Real.cos q) (Real.sin q), 0⟩

def MotionAllowance (kind : ℤ) (q : ℝ) (b : ChainBudget) : Prop :=
  if kind = 1 then 0 ≤ b.rotation ∧ (1/2^46)*|q|+1/10^301 ≤ b.position ∧ |q| ≤ b.travel
  else 1/2^40 ≤ b.rotation ∧ 0 ≤ b.position ∧ 0 ≤ b.travel

lemma trace_motion_certificate (reduced libmS libmC : ℝ → ℝ)
    (kind : ℤ) (a x : Fin 3 → ℝ) (q : ℝ) (d : CPose) (b : ChainBudget)
    (ha : 0 < vectorSq a)
    (haxis : TraceAxis (a 0) (a 1) (a 2) (x 0) (x 1) (x 2))
    (hmotion : TraceMotion reduced libmS libmC kind (x 0) (x 1) (x 2) q d)
    (hb : MotionAllowance kind q b) :
    ChainCertified (represented d) (idealMotion kind a q) b := by
  have hu := unit_axis_squared a ha
  have hx := trace_axis_certificate a x haxis
  rcases hmotion with h | h
  · obtain ⟨hk,h0,h1,h2,h3,h4,h5,h6,h7,h8,p0,p1,p2⟩ := h
    subst kind
    have hr : rowMajor d.r = 1 := by
      ext i j
      fin_cases i <;> fin_cases j <;> simp [rowMajor,h0,h1,h2,h3,h4,h5,h6,h7,h8]
    have hp : Real.sqrt (vectorSq (fun i => d.p i-unitAxis a i*q)) ≤ b.position := by
      apply c_prismatic_budget_sound d.p x (unitAxis a) q b.position
      · intro i
        fin_cases i <;> norm_num at * <;> assumption
      · exact hx.2
      · exact hb.2.1
    refine ⟨?_,?_,?_,?_⟩
    · simp [idealMotion,ProperRotation]
    · simpa [idealMotion, represented, hr, frobSq] using hb.1
    · change Real.sqrt (vectorSq (fun i => d.p i-unitAxis a i*q)) ≤ b.position
      exact hp
    · simpa [idealMotion, unit_axis_travel (unitAxis a) q hu] using hb.2.2
  · obtain ⟨hk,p0,p1,p2,sw,cw,hcert,h0,h1,h2,h3,h4,h5,h6,h7,h8⟩ := h
    subst kind
    have hp : d.p = 0 := by
      funext i
      fin_cases i <;> simp [p0,p1,p2]
    have hunit : (unitAxis a 0)^2+(unitAxis a 1)^2+(unitAxis a 2)^2=1 := by
      simpa [vectorSq,Fin.sum_univ_succ,add_assoc] using hu
    have hrot := certified_motion_budget (rowMajor d.r)
      (x 0) (x 1) (x 2) (unitAxis a 0) (unitAxis a 1) (unitAxis a 2)
      q (reduced |q|) (libmS q) (libmC q)
      (hx.1 0) (hx.1 1) (hx.1 2) hunit (hx.2 0) (hx.2 1) (hx.2 2)
    have hw : ∀ i j, |(rowMajor d.r - rodrigues (x 0) (x 1) (x 2) cw sw) i j| ≤ 8/10^15 := by
      apply c_rodrigues_entry_contract d.r (x 0) (x 1) (x 2) cw sw
      all_goals norm_num at *
      all_goals assumption
    have hc := hrot ⟨sw,cw,hcert,hw⟩
    simp only [MotionAllowance, show (0:ℤ) ≠ 1 by omega, ite_false] at hb
    refine ⟨?_,?_,?_,?_⟩
    · simpa [idealMotion] using hc.1
    · simpa [idealMotion,represented] using hc.2.trans hb.1
    · simpa [idealMotion,represented,hp,vectorSq] using hb.2.1
    · simpa [idealMotion,vectorSq] using hb.2.2

lemma c_determinant_polynomial (r : Fin 9 → ℝ) :
    CDeterminant r = determinantPolynomial r := by
  unfold CDeterminant determinantPolynomial
  ring

lemma validated_axis_positive (a : Fin 3 → ℝ)
    (h : |a 0*a 0+a 1*a 1+a 2*a 2-1| ≤ 100000001/10^14) :
    0 < vectorSq a := by
  have hb := (abs_le.mp h).1
  norm_num [vectorSq,Fin.sum_univ_succ,pow_two,add_assoc] at *
  linarith

noncomputable def polarRotation (p : CPose) : Matrix (Fin 3) (Fin 3) ℝ :=
  if h : 0 < determinantPolynomial p.r then
    Classical.choose (exists_closest_rotation (rowMajor p.r) (by rwa [rowMajor_det]))
  else 1

noncomputable def idealOrigin (p : CPose) : ChainPose := ⟨polarRotation p, p.p⟩

lemma polar_rotation_closest (p : CPose) (hd : 0 < determinantPolynomial p.r) :
    ClosestRotation (rowMajor p.r) (polarRotation p) := by
  unfold polarRotation
  rw [dite_eq_left hd]
  exact Classical.choose_spec (exists_closest_rotation (rowMajor p.r) (by rwa [rowMajor_det]))

def OriginAllowance (p : CPose) (b : ChainBudget) : Prop :=
  0 < determinantPolynomial p.r ∧ 0 ≤ b.rotation ∧ 0 ≤ b.position ∧
  (∀ i j : Fin 3, 4*|rowMajor p.r i 0*rowMajor p.r j 0+
    rowMajor p.r i 1*rowMajor p.r j 1+rowMajor p.r i 2*rowMajor p.r j 2-
    if i=j then 1 else 0| ≤ b.rotation) ∧
  |p.p 0|+|p.p 1|+|p.p 2| ≤ b.travel

lemma vector_l1_bound (v : Fin 3 → ℝ) :
    Real.sqrt (vectorSq v) ≤ |v 0|+|v 1|+|v 2| := by
  apply Real.sqrt_le_iff.mpr
  constructor
  · positivity
  · norm_num [vectorSq,Fin.sum_univ_succ]
    nlinarith [sq_abs (v 0),sq_abs (v 1),sq_abs (v 2),
      mul_nonneg (abs_nonneg (v 0)) (abs_nonneg (v 1)),
      mul_nonneg (abs_nonneg (v 0)) (abs_nonneg (v 2)),
      mul_nonneg (abs_nonneg (v 1)) (abs_nonneg (v 2))]

lemma trace_origin_certificate (p : CPose) (b : ChainBudget) (h : OriginAllowance p b) :
    ChainCertified (represented p) (idealOrigin p) b := by
  obtain ⟨hd,hb,hp,hg,ht⟩ := h
  have hc := polar_rotation_closest p hd
  refine ⟨hc.1,?_,?_,?_⟩
  · exact c_rotation_budget_sound p.r (polarRotation p) b.rotation hd hc hb hg
  · simpa [represented,idealOrigin,vectorSq] using hp
  · exact (vector_l1_bound p.p).trans ht

/-- The C step's existential middle pose, motion pose and normalized-axis values.
No exact-arithmetic execution or unrecorded intermediate value is substituted. -/
def TraceStep (reduced libmS libmC : ℝ → ℝ)
    (before origin : CPose) (kind : ℤ) (a : Fin 3 → ℝ) (q : ℝ) (after : CPose) : Prop :=
  ∃ middle delta : CPose, ∃ x y z : ℝ,
    TraceAxis (a 0) (a 1) (a 2) x y z ∧
    TraceMotion reduced libmS libmC kind x y z q delta ∧
    TraceCompose before origin middle ∧ TraceCompose middle delta after

def TraceInitialStep (reduced libmS libmC : ℝ → ℝ)
    (origin : CPose) (kind : ℤ) (a : Fin 3 → ℝ) (q : ℝ) (after : CPose) : Prop :=
  ∃ before : CPose, TraceIdentity before ∧
    TraceStep reduced libmS libmC before origin kind a q after

def TracePrefix (reduced libmS libmC : ℝ → ℝ) (count : ℕ)
    (origins links : ℕ → CPose) (kinds : ℕ → ℤ)
    (axes : ℕ → Fin 3 → ℝ) (q : ℕ → ℝ) : Prop :=
  ∀ j < count, if j=0 then
    TraceInitialStep reduced libmS libmC (origins j) (kinds j) (axes j) (q j) (links j)
  else TraceStep reduced libmS libmC (links (j-1)) (origins j) (kinds j) (axes j) (q j) (links j)

lemma trace_step_certificate (reduced libmS libmC : ℝ → ℝ)
    (before origin after : CPose) (kind : ℤ) (a : Fin 3 → ℝ) (q : ℝ)
    (idealBefore : ChainPose) (bb ob mb middleBudget nextBudget : ChainBudget)
    (ha : 0 < vectorSq a)
    (htrace : TraceStep reduced libmS libmC before origin kind a q after)
    (hbefore : ChainCertified (represented before) idealBefore bb)
    (ho : OriginAllowance origin ob) (hm : MotionAllowance kind q mb)
    (hbo : ChainBudgetStep bb ob middleBudget)
    (hbm : ChainBudgetStep middleBudget mb nextBudget) :
    ChainCertified (represented after)
      (chainCompose (chainCompose idealBefore (idealOrigin origin)) (idealMotion kind a q))
      nextBudget := by
  obtain ⟨middle,delta,x,y,z,haxis,hmotion,hfirst,hsecond⟩ := htrace
  have hc := trace_motion_certificate reduced libmS libmC kind a ![x,y,z] q delta mb ha
    (by simpa using haxis) (by simpa using hmotion) hm
  have hf := c_chain_composition_certificate (represented before) (represented origin)
    idealBefore (idealOrigin origin) (represented middle) bb ob middleBudget
    hbefore (trace_origin_certificate origin ob ho) (trace_compose_certificate _ _ _ hfirst) hbo
  exact c_chain_composition_certificate (represented middle) (represented delta)
    (chainCompose idealBefore (idealOrigin origin)) (idealMotion kind a q)
    (represented after) middleBudget mb nextBudget hf hc
    (trace_compose_certificate _ _ _ hsecond) hbm

/-- The nonnegative integer interval in ACSL is precisely the natural prefix
used below. No negative or out-of-range C index is introduced by this mapping. -/
lemma integer_natural_prefix (count : ℕ) (P : ℕ → Prop) :
    (∀ j : ℤ, 0 ≤ j ∧ j < (count : ℤ) → P j.toNat) ↔
      (∀ j : ℕ, j < count → P j) := by
  constructor
  · intro h j hj
    simpa using h j ⟨by omega, by omega⟩
  · intro h j hj
    exact h j.toNat (by omega)

lemma positive_index_predecessor (j : ℤ) (hj : 0 < j) :
    (j-1).toNat = j.toNat-1 := by omega

/-- Derive every stored link from the C prefix; each joint includes its origin
and motion and preserves the actual intermediate rounded values. -/
theorem trace_links_certificate (reduced libmS libmC : ℝ → ℝ) (count : ℕ)
    (origins links : ℕ → CPose) (kinds : ℕ → ℤ)
    (axes : ℕ → Fin 3 → ℝ) (q : ℕ → ℝ)
    (budget originBudget motionBudget middleBudget : ℕ → ChainBudget)
    (htrace : TracePrefix reduced libmS libmC count origins links kinds axes q)
    (haxis : ∀ j < count, 0 < vectorSq (axes j))
    (hzero : budget 0 = chainZeroBudget)
    (ho : ∀ j < count, OriginAllowance (origins j) (originBudget j))
    (hm : ∀ j < count, MotionAllowance (kinds j) (q j) (motionBudget j))
    (hbo : ∀ j < count, ChainBudgetStep (budget j) (originBudget j) (middleBudget j))
    (hbm : ∀ j < count, ChainBudgetStep (middleBudget j) (motionBudget j) (budget (j+1))) :
    ∀ j < count, ChainCertified (represented (links j))
      (serialChainPrefix (fun k => idealOrigin (origins k))
        (fun k => idealMotion (kinds k) (axes k) (q k)) (j+1)) (budget (j+1)) := by
  intro j
  induction j with
  | zero =>
      intro hj
      have ht := htrace 0 hj
      simp only [ite_true] at ht
      obtain ⟨before,hi,hs⟩ := ht
      have hb : ChainCertified (represented before) chainIdentity (budget 0) := by
        rw [trace_identity_certificate before hi,hzero]
        exact chain_identity_certificate
      simpa [serialChainPrefix] using trace_step_certificate reduced libmS libmC before
        (origins 0) (links 0) (kinds 0) (axes 0) (q 0) chainIdentity
        (budget 0) (originBudget 0) (motionBudget 0) (middleBudget 0) (budget (0+1))
        (haxis 0 hj) hs hb (ho 0 hj) (hm 0 hj) (hbo 0 hj) (hbm 0 hj)
  | succ j ih =>
      intro hj
      have ht := htrace (j+1) hj
      simp only [Nat.add_eq_zero_iff, Nat.one_ne_zero, and_false, ite_false, Nat.add_sub_cancel] at ht
      have hb := ih (by omega)
      simpa only [serialChainPrefix, Nat.succ_eq_add_one] using
        trace_step_certificate reduced libmS libmC (links j) (origins (j+1)) (links (j+1))
          (kinds (j+1)) (axes (j+1)) (q (j+1))
          (serialChainPrefix (fun k => idealOrigin (origins k))
            (fun k => idealMotion (kinds k) (axes k) (q k)) (j+1))
          (budget (j+1)) (originBudget (j+1)) (motionBudget (j+1))
          (middleBudget (j+1)) (budget ((j+1)+1)) (haxis (j+1) hj) ht hb
          (ho (j+1) hj) (hm (j+1) hj) (hbo (j+1) hj) (hbm (j+1) hj)

/-- Direct interpretation of forward's two trace postconditions. This still
requires the actual C budget loop to establish its matching allowance/step trace. -/
theorem trace_endpoint_certificate (reduced libmS libmC : ℝ → ℝ) (count : ℕ)
    (origins links : ℕ → CPose) (kinds : ℕ → ℤ)
    (axes : ℕ → Fin 3 → ℝ) (q : ℕ → ℝ) (tip endpoint : CPose)
    (budget originBudget motionBudget middleBudget : ℕ → ChainBudget)
    (tipBudget finalBudget : ChainBudget) (hcount : 0 < count)
    (htrace : TracePrefix reduced libmS libmC count origins links kinds axes q)
    (htip : TraceCompose (links (count-1)) tip endpoint)
    (haxis : ∀ j < count, 0 < vectorSq (axes j))
    (hzero : budget 0 = chainZeroBudget)
    (ho : ∀ j < count, OriginAllowance (origins j) (originBudget j))
    (hm : ∀ j < count, MotionAllowance (kinds j) (q j) (motionBudget j))
    (hbo : ∀ j < count, ChainBudgetStep (budget j) (originBudget j) (middleBudget j))
    (hbm : ∀ j < count, ChainBudgetStep (middleBudget j) (motionBudget j) (budget (j+1)))
    (hto : OriginAllowance tip tipBudget)
    (htb : ChainBudgetStep (budget count) tipBudget finalBudget) :
    ChainCertified (represented endpoint)
      (chainCompose (serialChainPrefix (fun k => idealOrigin (origins k))
        (fun k => idealMotion (kinds k) (axes k) (q k)) count) (idealOrigin tip)) finalBudget := by
  have hp := trace_links_certificate reduced libmS libmC count origins links kinds axes q
    budget originBudget motionBudget middleBudget htrace haxis hzero ho hm hbo hbm
    (count-1) (by omega)
  have heq : count-1+1=count := by omega
  rw [heq] at hp
  exact c_chain_composition_certificate _ _ _ _ _ _ _ _ hp
    (trace_origin_certificate tip tipBudget hto) (trace_compose_certificate _ _ _ htip) htb

end NormaFKTrace
