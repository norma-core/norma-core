/- Interpret the actual budget-loop trace. Its interface to the C predicates
requires the separate source/AST correspondence audit; no C execution is
replaced by exact-arithmetic execution here. -/
namespace NormaFKTrace
open NormaKinematics NormaMotion
set_option autoImplicit false

def BudgetStep (before : ChainBudget) (r p t : ℝ) (after : ChainBudget) : Prop :=
  before.rotation + (1 + before.rotation)*r +
    (1/70368744177664)*(1+before.rotation)*(1+r) ≤ after.rotation ∧
  before.position + before.rotation*t + (1+before.rotation)*p +
    (1/70368744177664)*(1+before.travel+before.position+
      (1+before.rotation)*(t+p)) ≤ after.position ∧
  before.travel+t ≤ after.travel

def BudgetOriginStep (pose : CPose) (before after : ChainBudget) : Prop :=
  ∃ r t : ℝ, 0 ≤ r ∧ 0 ≤ t ∧
    (∀ i j : Fin 3, 4*|rowMajor pose.r i 0*rowMajor pose.r j 0+
      rowMajor pose.r i 1*rowMajor pose.r j 1+rowMajor pose.r i 2*rowMajor pose.r j 2-
      (if i=j then 1 else 0)| ≤ r) ∧
    |pose.p 0|+|pose.p 1|+|pose.p 2| ≤ t ∧ BudgetStep before r 0 t after

def BudgetMotionStep (kind : ℤ) (q : ℝ) (before after : ChainBudget) : Prop :=
  if kind = 1 then ∃ p : ℝ, (1/70368744177664)*|q|+1/10^301 ≤ p ∧
    BudgetStep before 0 p |q| after
  else BudgetStep before (1/1099511627776) 0 0 after

/-- Integer indices mirror the ACSL definition. Array indexing is interpreted
only at nonnegative indices established by the append constructor. -/
inductive BudgetTrace (count : ℕ) (origins : ℕ → CPose)
    (kinds : ℕ → ℤ) (q : ℕ → ℝ) : ℤ → ChainBudget → Prop
  | empty (last : ChainBudget)
      (hr : last.rotation = 0) (hp : last.position = 0) (ht : last.travel = 0) :
      BudgetTrace count origins kinds q 0 last
  | append (n : ℤ) (before middle after : ChainBudget)
      (hn : 0 ≤ n) (hcount : n < (count : ℤ)) (hcapacity : n < 16)
      (previous : BudgetTrace count origins kinds q n before)
      (origin : BudgetOriginStep (origins n.toNat) before middle)
      (motion : BudgetMotionStep (kinds n.toNat) (q n.toNat) middle after) :
      BudgetTrace count origins kinds q (n+1) after

def BudgetComplete (count : ℕ) (origins : ℕ → CPose)
    (kinds : ℕ → ℤ) (q : ℕ → ℝ) (n : ℤ) (offsetPose : CPose)
    (rotation position : ℝ) : Prop :=
  ∃ prefixBudget finished : ChainBudget,
    BudgetTrace count origins kinds q n prefixBudget ∧
    BudgetOriginStep offsetPose prefixBudget finished ∧
    rotation = finished.rotation ∧ position = finished.position

lemma budget_step_equivalence (before after : ChainBudget) (r p t : ℝ) :
    BudgetStep before r p t after ↔ ChainBudgetStep before ⟨r,p,t⟩ after := by
  norm_num [BudgetStep, ChainBudgetStep]

lemma budget_origin_allowance (pose : CPose) (before after : ChainBudget)
    (hd : 0 < determinantPolynomial pose.r) (h : BudgetOriginStep pose before after) :
    ∃ operand : ChainBudget, OriginAllowance pose operand ∧
      ChainBudgetStep before operand after := by
  obtain ⟨r,t,hr,ht,hg,hp,hs⟩ := h
  refine ⟨⟨r,0,t⟩, ?_, (budget_step_equivalence before after r 0 t).mp hs⟩
  exact ⟨hd,hr,le_refl 0,hg,hp⟩

lemma budget_motion_allowance (kind : ℤ) (q : ℝ) (before after : ChainBudget)
    (h : BudgetMotionStep kind q before after) :
    ∃ operand : ChainBudget, MotionAllowance kind q operand ∧
      ChainBudgetStep before operand after := by
  by_cases hk : kind = 1
  · simp only [BudgetMotionStep, hk, ite_true] at h
    obtain ⟨p,hp,hs⟩ := h
    refine ⟨⟨0,p,|q|⟩, ?_, (budget_step_equivalence before after 0 p |q|).mp hs⟩
    simp only [MotionAllowance,hk,ite_true]
    refine ⟨le_refl 0, ?_, le_refl |q|⟩
    have coefficient : (1/70368744177664 : ℝ) = 1/2^46 := by norm_num
    rw [← coefficient]
    exact hp
  · simp only [BudgetMotionStep, hk, ite_false] at h
    refine ⟨⟨1/1099511627776,0,0⟩, ?_,
      (budget_step_equivalence before after (1/1099511627776) 0 0).mp h⟩
    norm_num [MotionAllowance,hk]

lemma budget_trace_index (count : ℕ) (origins : ℕ → CPose)
    (kinds : ℕ → ℤ) (q : ℕ → ℝ) (n : ℤ) (last : ChainBudget)
    (h : BudgetTrace count origins kinds q n last) :
    0 ≤ n ∧ n ≤ (count : ℤ) ∧ n ≤ 16 := by
  cases h with
  | empty => omega
  | append => omega

lemma budget_trace_zero (count : ℕ) (origins : ℕ → CPose)
    (kinds : ℕ → ℤ) (q : ℕ → ℝ) (last : ChainBudget)
    (h : BudgetTrace count origins kinds q 0 last) : last = chainZeroBudget := by
  generalize hzero : (0 : ℤ) = n at h
  cases h with
  | empty last hr hp ht =>
      cases last
      simp_all [chainZeroBudget]
  | append => omega

/-- Derive the link certificate by induction over the actual budget trace.
No free family of intermediate budgets is assumed. -/
theorem budget_trace_link_certificate (reduced libmS libmC : ℝ → ℝ)
    (count : ℕ) (origins links : ℕ → CPose) (kinds : ℕ → ℤ)
    (axes : ℕ → Fin 3 → ℝ) (q : ℕ → ℝ)
    (htrace : TracePrefix reduced libmS libmC count origins links kinds axes q)
    (haxis : ∀ j < count, 0 < vectorSq (axes j))
    (horigin : ∀ j < count, 0 < determinantPolynomial (origins j).r)
    (n : ℤ) (last : ChainBudget) (hbudget : BudgetTrace count origins kinds q n last)
    (hn : 0 < n) :
    ChainCertified (represented (links (n.toNat-1)))
      (serialChainPrefix (fun k => idealOrigin (origins k))
        (fun k => idealMotion (kinds k) (axes k) (q k)) n.toNat) last := by
  induction hbudget with
  | empty => omega
  | append n before middle after hn0 hc _ previous ho hm ih =>
      have hj : n.toNat < count := by omega
      have hnnext : (n+1).toNat = n.toNat+1 := by omega
      obtain ⟨ob,hoa,hbo⟩ := budget_origin_allowance _ _ _ (horigin n.toNat hj) ho
      obtain ⟨mb,hma,hbm⟩ := budget_motion_allowance _ _ _ _ hm
      have hs := htrace n.toNat hj
      by_cases hz : n = 0
      · subst n
        simp only [Int.toNat_zero, ite_true] at hs
        obtain ⟨first,hi,hstep⟩ := hs
        have hb : ChainCertified (represented first) chainIdentity before := by
          rw [trace_identity_certificate first hi, budget_trace_zero _ _ _ _ _ previous]
          exact chain_identity_certificate
        simpa [serialChainPrefix] using trace_step_certificate reduced libmS libmC
          first (origins 0) (links 0) (kinds 0) (axes 0) (q 0) chainIdentity
          before ob mb middle after (haxis 0 hj) hstep hb hoa hma hbo hbm
      · have hnpos : 0 < n := by omega
        have hjpos : n.toNat ≠ 0 := by omega
        simp only [hjpos, ite_false] at hs
        have hb := ih hnpos
        have result := trace_step_certificate reduced libmS libmC
          (links (n.toNat-1)) (origins n.toNat) (links n.toNat)
          (kinds n.toNat) (axes n.toNat) (q n.toNat)
          (serialChainPrefix (fun k => idealOrigin (origins k))
            (fun k => idealMotion (kinds k) (axes k) (q k)) n.toNat)
          before ob mb middle after (haxis n.toNat hj) hs hb hoa hma hbo hbm
        simpa only [hnnext, Nat.add_sub_cancel, serialChainPrefix] using result

/-- The final offsetPose transform's actual budget update closes the endpoint bound. -/
theorem budget_complete_endpoint_certificate (reduced libmS libmC : ℝ → ℝ)
    (count : ℕ) (origins links : ℕ → CPose) (kinds : ℕ → ℤ)
    (axes : ℕ → Fin 3 → ℝ) (q : ℕ → ℝ)
    (htrace : TracePrefix reduced libmS libmC count origins links kinds axes q)
    (haxis : ∀ j < count, 0 < vectorSq (axes j))
    (horigin : ∀ j < count, 0 < determinantPolynomial (origins j).r)
    (n : ℤ) (offsetPose endpoint : CPose) (rotation position : ℝ)
    (hn : 0 < n) (hlocal : 0 < determinantPolynomial offsetPose.r)
    (hcompose : TraceCompose (links (n.toNat-1)) offsetPose endpoint)
    (hbudget : BudgetComplete count origins kinds q n offsetPose rotation position) :
    ∃ travel : ℝ, ChainCertified (represented endpoint)
      (chainCompose (serialChainPrefix (fun k => idealOrigin (origins k))
        (fun k => idealMotion (kinds k) (axes k) (q k)) n.toNat) (idealOrigin offsetPose))
      ⟨rotation,position,travel⟩ := by
  obtain ⟨prefixBudget,finished,hprefix,hl,hr,hp⟩ := hbudget
  have hlink := budget_trace_link_certificate reduced libmS libmC count origins links
    kinds axes q htrace haxis horigin n prefixBudget hprefix hn
  obtain ⟨operand,ho,hs⟩ := budget_origin_allowance offsetPose prefixBudget finished hlocal hl
  have hfinal := c_chain_composition_certificate _ _ _ _ _ _ _ _ hlink
    (trace_origin_certificate offsetPose operand ho) (trace_compose_certificate _ _ _ hcompose) hs
  refine ⟨finished.travel, ?_⟩
  cases finished
  simpa [hr,hp] using hfinal

end NormaFKTrace
