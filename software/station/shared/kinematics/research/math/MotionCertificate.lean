/-
Meaning of a clear motion check that advances by certified intervals. The
definitions mirror the values that the planned C loop computes; see
../motion-proof-plan.md. Each interval has one sampled configuration, the
projection certificates of both shapes there, and an upper bound on their
relative travel. Only the joints between the two links contribute to that travel.
-/
namespace NormaCollision

open Matrix NormaKinematics NormaFKTrace
open scoped BigOperators

/-- A rotation by an angle moves a point by at most the arc length. -/
theorem revolute_point_arc (x y z q p : ℝ) (hAxis : x^2+y^2+z^2=1) (point : Vector) :
    norm (transformPoint (rodrigues x y z (Real.cos q) (Real.sin q)) 0 point -
      transformPoint (rodrigues x y z (Real.cos p) (Real.sin p)) 0 point) ≤
        |q-p| * norm point := by
  apply norm_le_of_squared_bound _ _ (mul_nonneg (abs_nonneg _) (norm_nonnegative _))
  rw [mul_pow, sq_abs, norm_squared]
  have hChord : (Real.cos q-Real.cos p)^2+(Real.sin q-Real.sin p)^2 ≤ (q-p)^2 := by
    have h := Real.one_sub_sq_div_two_le_cos (x := q-p)
    rw [Real.cos_sub] at h
    nlinarith only [h, Real.sin_sq_add_cos_sq q, Real.sin_sq_add_cos_sq p]
  have hEqual : normSq (transformPoint (rodrigues x y z (Real.cos q) (Real.sin q)) 0 point -
      transformPoint (rodrigues x y z (Real.cos p) (Real.sin p)) 0 point) =
      ((Real.cos q-Real.cos p)^2+(Real.sin q-Real.sin p)^2) *
        (normSq point-(x*point 0+y*point 1+z*point 2)^2) := by
    simp [normSq, transformPoint, dot, rodrigues, Fin.sum_univ_three]
    generalize Real.cos q = c
    generalize Real.cos p = c'
    generalize Real.sin q = s
    generalize Real.sin p = s'
    linear_combination ((c-c')^2*(x*point 0+y*point 1+z*point 2)^2 +
      (s-s')^2*(point 0^2+point 1^2+point 2^2)) * hAxis
  rw [hEqual]
  exact mul_le_mul hChord (sub_le_self _ (sq_nonneg _))
    (by
      simp only [normSq, Fin.sum_univ_three]
      nlinarith only [hAxis, sq_nonneg (x*point 1-y*point 0), sq_nonneg (x*point 2-z*point 0),
        sq_nonneg (y*point 2-z*point 1), congrArg (· * (point 0^2+point 1^2+point 2^2)) hAxis])
    (sq_nonneg _)

/-- The exact transform of one joint: its origin followed by its motion. -/
noncomputable def jointPose (model : SceneChain) (q : ℕ → ℝ) (j : ℕ) : ChainPose :=
  chainCompose (idealOrigin (model.origins j)) (idealMotion (model.kinds j) (model.axes j) (q j))

def SceneChain.Valid (model : SceneChain) : Prop :=
  (∀ j < model.count, model.kinds j = 0 ∨ model.kinds j = 1) ∧
  (∀ j < model.count, 0 < vectorSq (model.axes j)) ∧
  (∀ j < model.count, 0 < determinantPolynomial (model.origins j).r)

noncomputable def pathAt (start goal : ℕ → ℝ) (t : ℝ) : ℕ → ℝ :=
  fun j => affineJoint (start j) (goal j) t

def SceneChain.span (model : SceneChain) (start goal : ℕ → ℝ) (j : ℕ) : JointSpan :=
  ⟨model.origins j, model.kinds j, model.axes j, start j, goal j⟩

theorem joint_span_valid (model : SceneChain) (hm : model.Valid) (start goal : ℕ → ℝ) (j : ℕ)
    (hj : j < model.count) : (model.span start goal j).Valid :=
  ⟨hm.1 j hj, hm.2.1 j hj, hm.2.2 j hj⟩

theorem joint_pose_proper (model : SceneChain) (hm : model.Valid) (q : ℕ → ℝ) (j : ℕ)
    (hj : j < model.count) :
    ProperRotation (idealOrigin (model.origins j)).rotation ∧
    ProperRotation (idealMotion (model.kinds j) (model.axes j) (q j)).rotation := by
  have hs := joint_span_valid model hm q q j hj
  have ho := span_origin_rotation (model.span q q j) hs
  have hMotion := span_motion_rotation (model.span q q j) (q j) hs
  simp only [SceneChain.span] at ho hMotion
  exact ⟨ho, hMotion⟩

theorem joint_pose_distance (model : SceneChain) (hm : model.Valid) (q : ℕ → ℝ) (j : ℕ)
    (hj : j < model.count) (a b : Vector) :
    norm (posePoint (jointPose model q j) a-posePoint (jointPose model q j) b) = norm (a-b) := by
  obtain ⟨ho, hMotion⟩ := joint_pose_proper model hm q j hj
  rw [jointPose, posePoint_compose, posePoint_compose, posePoint_distance _ _ _ ho,
    posePoint_distance _ _ _ hMotion]

/-- Lever of a joint: rotation scales with the reach, translation does not. -/
noncomputable def jointLever (kind : ℤ) (reach : ℝ) : ℝ := if kind = 1 then 1 else reach

theorem ideal_motion_travel (kind : ℤ) (axis point : Vector) (q p reach : ℝ)
    (hKind : kind = 0 ∨ kind = 1) (hAxis : 0 < vectorSq axis) (hReach : norm point ≤ reach) :
    norm (posePoint (idealMotion kind axis q) point - posePoint (idealMotion kind axis p) point) ≤
      |q-p| * jointLever kind reach := by
  have hUnit := unit_axis_squared axis hAxis
  rcases hKind with hk | hk
  · have haxis : (unitAxis axis 0)^2+(unitAxis axis 1)^2+(unitAxis axis 2)^2=1 := by
      simpa [vectorSq, Fin.sum_univ_three] using hUnit
    subst hk
    simp only [idealMotion, jointLever, posePoint, show ¬ (0:ℤ) = 1 by omega, ite_false]
    exact (revolute_point_arc _ _ _ q p haxis point).trans
      (mul_le_mul_of_nonneg_left hReach (abs_nonneg _))
  · have hn : norm (unitAxis axis) = 1 := by
      have h : normSq (unitAxis axis) = 1 := hUnit
      simp [norm, h]
    subst hk
    simp only [idealMotion, jointLever, ite_true, posePoint_mul_add, Matrix.one_mulVec, mul_one]
    have he (v : ℝ) : point + (fun i => unitAxis axis i*v) = fun i => point i+v*unitAxis axis i := by
      funext i
      simp only [Pi.add_apply, mul_comm (unitAxis axis i)]
    rw [he, he, prismatic_point_travel _ _ _ _ hn]

theorem joint_point_travel (model : SceneChain) (hm : model.Valid) (q p : ℕ → ℝ) (j : ℕ)
    (hj : j < model.count) (point : Vector) (reach : ℝ) (hReach : norm point ≤ reach) :
    norm (posePoint (jointPose model q j) point - posePoint (jointPose model p j) point) ≤
      |q j-p j| * jointLever (model.kinds j) reach := by
  rw [jointPose, jointPose, posePoint_compose, posePoint_compose,
    posePoint_distance _ _ _ (joint_pose_proper model hm q j hj).1]
  exact ideal_motion_travel _ _ _ _ _ _ (hm.1 j hj) (hm.2.1 j hj) hReach

/-- Carry a point through joints `left`, …, `left+n-1`, starting with the last one. -/
noncomputable def tailPoint (model : SceneChain) (q : ℕ → ℝ) : ℕ → ℕ → Vector → Vector
  | _, 0, point => point
  | left, n+1, point => posePoint (jointPose model q left) (tailPoint model q (left+1) n point)

noncomputable def linkPose (model : SceneChain) (q : ℕ → ℝ) (n : ℕ) : ChainPose :=
  serialChainPrefix (fun j => idealOrigin (model.origins j))
    (fun j => idealMotion (model.kinds j) (model.axes j) (q j)) n

theorem link_tail_split (model : SceneChain) (q : ℕ → ℝ) (left n : ℕ) (point : Vector) :
    posePoint (linkPose model q (left+n)) point =
      posePoint (linkPose model q left) (tailPoint model q left n point) := by
  induction n generalizing left with
  | zero => rfl
  | succ n ih =>
    rw [show left+(n+1) = left+1+n by omega, ih]
    simp only [linkPose, serialChainPrefix, tailPoint, jointPose, posePoint_compose]

theorem link_rotation_proper (model : SceneChain) (hm : model.Valid) (q : ℕ → ℝ) (n : ℕ)
    (hn : n ≤ model.count) : ProperRotation (linkPose model q n).rotation := by
  induction n with
  | zero => simp [linkPose, serialChainPrefix, chainIdentity, ProperRotation]
  | succ n ih =>
    obtain ⟨ho, hMotion⟩ := joint_pose_proper model hm q n (by omega)
    have hOrigin := proper_rotation_composition (linkPose model q n).rotation _ (ih (by omega)) ho
    exact proper_rotation_composition _ _ hOrigin hMotion

/-- The backward loop over the joints between the two links. `rate` bounds the travel for
the whole motion, and `drift` the displacement caused by the error `slack` of a sample. -/
inductive TravelTrace (model : SceneChain) (start goal slack : ℕ → ℝ) (far : ℕ) (seed : ℝ) :
    ℕ → ℝ → ℝ → ℝ → Prop
  | base : TravelTrace model start goal slack far seed far seed 0 0
  | joint (j : ℕ) (oldReach oldRate oldDrift reach rate drift : ℝ)
      (within : j < far)
      (previous : TravelTrace model start goal slack far seed (j+1) oldReach oldRate oldDrift)
      (hReach : oldReach + norm (model.origins j).p +
        (if model.kinds j = 1 then max |start j| |goal j| else 0) ≤ reach)
      (hRate : oldRate + |goal j-start j| * jointLever (model.kinds j) oldReach ≤ rate)
      (hDrift : oldDrift + slack j * jointLever (model.kinds j) oldReach ≤ drift) :
      TravelTrace model start goal slack far seed j reach rate drift

theorem tail_travel_bound (model : SceneChain) (hm : model.Valid) (start goal slack q : ℕ → ℝ)
    (far left : ℕ) (seed reach rate drift t width : ℝ) (point : Vector)
    (ht : 0 ≤ t) (ht' : t ≤ 1) (hFar : far ≤ model.count) (hPoint : norm point ≤ seed)
    (hWidth : 0 ≤ width)
    (hSample : ∀ j < far, |pathAt start goal t j-q j| ≤ width*|goal j-start j|+slack j)
    (trace : TravelTrace model start goal slack far seed left reach rate drift) :
    left ≤ far ∧ norm (tailPoint model (pathAt start goal t) left (far-left) point) ≤ reach ∧
    norm (tailPoint model (pathAt start goal t) left (far-left) point -
      tailPoint model q left (far-left) point) ≤ width*rate+drift := by
  induction trace with
  | base => simpa [tailPoint, norm, normSq] using hPoint
  | joint j oldReach oldRate oldDrift reach rate drift within _ hReach hRate hDrift ih =>
    obtain ⟨_, hNear, hMoved⟩ := ih
    have hj : j < model.count := by omega
    rw [show far-j = far-(j+1)+1 by omega]
    simp only [tailPoint]
    have hLimit := motion_reach_limit (model.span start goal j) t
      (tailPoint model (pathAt start goal t) (j+1) (far-(j+1)) point)
      (joint_span_valid model hm start goal j hj) ht ht'
    change norm (posePoint (jointPose model (pathAt start goal t) j) _) ≤
      _ + norm (model.origins j).p +
        (if model.kinds j = 1 then max |start j| |goal j| else 0) at hLimit
    have hLever : 0 ≤ jointLever (model.kinds j) oldReach := by
      unfold jointLever
      split_ifs
      · exact zero_le_one
      · exact (norm_nonnegative _).trans hNear
    have hStep := rigid_chain_travel_step (posePoint (jointPose model q j))
      (posePoint (jointPose model (pathAt start goal t) j))
      (tailPoint model q (j+1) (far-(j+1)) point)
      (tailPoint model (pathAt start goal t) (j+1) (far-(j+1)) point) _ _
      (joint_pose_distance model hm q j hj) hMoved
      (joint_point_travel model hm (pathAt start goal t) q j hj _ oldReach hNear)
    have hAngle := mul_le_mul_of_nonneg_right (hSample j within) hLever
    have hScaled := mul_le_mul_of_nonneg_left hRate hWidth
    refine ⟨by omega, by linarith only [hLimit, hNear, hReach], hStep.trans ?_⟩
    nlinarith only [hAngle, hScaled, hDrift]

def SceneChain.at (model : SceneChain) (q : ℕ → ℝ) : SceneChain := { model with q := q }

/-- The region a shape occupies when the model is exactly at configuration `q`. -/
noncomputable def regionAt (model : SceneChain) (q : ℕ → ℝ) (s : SceneShape) : Set Vector :=
  idealRegion (model.at q) s

theorem placement_link_split (model : SceneChain) (q : ℕ → ℝ) (s : SceneShape) (point : Vector) :
    posePoint (idealPlacement (model.at q) s) point =
      posePoint (linkPose model q (s.link+1).toNat)
        (posePoint (idealOrigin s.attachment) point) := by
  unfold idealPlacement
  split_ifs with h
  · simp [h, linkPose, serialChainPrefix, posePoint_identity]
  · exact posePoint_compose _ _ _

theorem c_projection_radius (shape : LocalShape) (stored : CPose) (ideal : ChainPose)
    (u point : Vector) (rotationError positionError upper radius : ℝ)
    (hCertificate : CProjectionCertificate shape stored u rotationError positionError upper radius)
    (hPose : PoseAllowed stored ideal rotationError positionError) (hPoint : shape.Contains point) :
    norm point ≤ radius := by
  obtain ⟨rounded, directionNorm, dotError, polarError, nominal, translation, hr, hp, hd, he, hg,
    hRadius, hNominal, hDirection, hColumn, hGram, hDet, hTranslation, hUpper⟩ := hCertificate
  rw [pose_determinant_layout] at hDet
  obtain ⟨projection⟩ := projection_anchor_layout shape stored ideal u rounded upper radius
    rotationError positionError directionNorm dotError polarError nominal translation hr hp hd he hg
    hRadius hNominal hDirection hColumn hGram hDet hTranslation hUpper hPose.1 hPose.2
  exact (anchor_projection_sound shape ideal u point upper radius projection hPoint).2

/-- A translation of at most `depth` separates the sets. Depth zero means disjoint. -/
def OverlapWithin (depth : ℝ) (a b : Set Vector) : Prop :=
  ∃ v : Vector, norm v ≤ depth ∧ Disjoint ((fun p => p+v) '' a) b

theorem norm_zero_vector (v : Vector) (h : norm v ≤ 0) : v = 0 := by
  have hs : normSq v = 0 := by
    rw [← norm_squared, le_antisymm h (norm_nonnegative v)]
    norm_num
  funext i
  have hi := Finset.single_le_sum (f := fun i => (v i)^2) (fun i _ => sq_nonneg _)
    (Finset.mem_univ i)
  change (v i)^2 ≤ normSq v at hi
  rw [hs] at hi
  exact pow_eq_zero_iff (two_ne_zero) |>.mp (le_antisymm hi (sq_nonneg _))

theorem overlap_within_zero (a b : Set Vector) (h : OverlapWithin 0 a b) : Disjoint a b := by
  obtain ⟨v, hv, hd⟩ := h
  simpa [norm_zero_vector v hv] using hd

theorem proper_rotation_norm (r : Matrix (Fin 3) (Fin 3) ℝ) (hr : ProperRotation r) (v : Vector) :
    norm (r *ᵥ v) = norm v := by
  have h := posePoint_distance ⟨r, 0⟩ v 0 hr
  simpa [posePoint_mul_add, Matrix.mulVec_zero] using h

/-- What one pass of the loop establishes for `[left,right]`. `low` is the shape on the link
nearer to the base. The sample `q`, `links` is at path position `anchor`, up to `slack`.
`directionLower` is needed only for a positive depth. -/
def IntervalCertified (reduced libmS libmC : ℝ → ℝ) (model : SceneChain) (start goal : ℕ → ℝ)
    (low high : SceneShape) (depth left right : ℝ) : Prop :=
  ∃ (links : ℕ → CPose) (q slack : ℕ → ℝ) (anchor : ℝ) (lowPose highPose : CPose)
    (lowRotation lowPosition highRotation highPosition : ℝ) (d : Vector)
    (lowUpper lowRadius highUpper highRadius seed reach rate drift : ℝ)
    (directionNorm directionLower : ℝ),
    TracePrefix reduced libmS libmC model.count model.origins links model.kinds model.axes q ∧
    (left ≤ anchor ∧ anchor ≤ right) ∧
    (∀ j < model.count, |pathAt start goal anchor j-q j| ≤ slack j) ∧
    ScenePlacement ⟨model.count, model.origins, links, model.kinds, model.axes, q⟩ low lowPose
      lowRotation lowPosition ∧
    ScenePlacement ⟨model.count, model.origins, links, model.kinds, model.axes, q⟩ high highPose
      highRotation highPosition ∧
    CProjectionCertificate low.shape lowPose d lowRotation lowPosition lowUpper lowRadius ∧
    CProjectionCertificate high.shape highPose (-d) highRotation highPosition highUpper highRadius ∧
    highRadius + norm high.attachment.p ≤ seed ∧
    TravelTrace model start goal slack (high.link+1).toNat seed (low.link+1).toNat reach rate drift ∧
    norm d ≤ directionNorm ∧ 0 ≤ directionLower ∧ directionLower ≤ norm d ∧
    lowUpper+highUpper+((right-left)*rate+drift)*directionNorm < depth*directionLower

theorem path_sample_travel (start goal q slack : ℕ → ℝ) (left right anchor t : ℝ) (j : ℕ)
    (hAnchor : left ≤ anchor ∧ anchor ≤ right) (ht : left ≤ t) (ht' : t ≤ right)
    (hSample : |pathAt start goal anchor j-q j| ≤ slack j) :
    |pathAt start goal t j-q j| ≤ (right-left)*|goal j-start j|+slack j := by
  have hSplit : pathAt start goal t j-q j =
      (t-anchor)*(goal j-start j)+(pathAt start goal anchor j-q j) := by
    unfold pathAt affineJoint
    ring
  have hTime : |t-anchor| ≤ right-left := by
    rw [abs_le]
    constructor <;> linarith only [hAnchor.1, hAnchor.2, ht, ht']
  rw [hSplit]
  apply (abs_add_le _ _).trans
  rw [abs_mul]
  exact add_le_add (mul_le_mul_of_nonneg_right hTime (abs_nonneg _)) hSample

/-- The separation argument in the frame of the lower link. `base` and `moved` are that
link's exact poses at the sample and at another time. -/
theorem relative_motion_overlap (base moved : ChainPose) (d : Vector)
    (low high highSample : Set Vector) (lowUpper highUpper travel depth directionNorm directionLower : ℝ)
    (hBase : ProperRotation base.rotation) (hMoved : ProperRotation moved.rotation)
    (hLow : ∀ p ∈ low, dot d (posePoint base p) ≤ lowUpper)
    (hHigh : ∀ p ∈ highSample, dot (-d) (posePoint base p) ≤ highUpper)
    (hTravel : ∀ p ∈ high, ∃ r ∈ highSample, norm (p-r) ≤ travel)
    (hNorm : norm d ≤ directionNorm) (hDepth : 0 ≤ depth) (hLower : 0 ≤ directionLower)
    (hLower' : directionLower ≤ norm d)
    (hGap : lowUpper+highUpper+travel*directionNorm < depth*directionLower) :
    OverlapWithin depth (posePoint moved '' low) (posePoint moved '' high) := by
  obtain ⟨scale, hScale, hLength, hReach⟩ : ∃ scale : ℝ, 0 ≤ scale ∧ scale*norm d ≤ depth ∧
      depth*directionLower ≤ scale*(norm d)^2 := by
    by_cases hz : norm d = 0
    · have hl : directionLower = 0 := le_antisymm (hz ▸ hLower') hLower
      exact ⟨0, le_rfl, by simpa using hDepth, by simp [hl]⟩
    · refine ⟨depth/norm d, div_nonneg hDepth (norm_nonnegative d), ?_, ?_⟩
      · rw [div_mul_cancel₀ _ hz]
      · rw [pow_two, ← mul_assoc, div_mul_cancel₀ _ hz]
        exact mul_le_mul_of_nonneg_left hLower' hDepth
  let shift : Vector := base.rotationᵀ *ᵥ (-(fun i => scale*d i))
  have hBack : base.rotation *ᵥ shift = -(fun i => scale*d i) := by
    simp only [shift, Matrix.mulVec_mulVec, hBase.1, Matrix.one_mulVec]
  have hShift : norm shift = scale*norm d := by
    rw [← proper_rotation_norm base.rotation hBase shift, hBack, norm_neg, norm_smul _ _ hScale]
  refine ⟨moved.rotation *ᵥ shift, ?_, ?_⟩
  · rwa [proper_rotation_norm _ hMoved, hShift]
  · rw [Set.disjoint_left]
    rintro _ ⟨_, ⟨a, ha, rfl⟩, rfl⟩ ⟨b, hb, hEqual⟩
    have hSame : b = a+shift := by
      have hCarry : posePoint moved (a+shift) = posePoint moved a + moved.rotation *ᵥ shift := by
        simp only [posePoint_mul_add, Matrix.mulVec_add]
        abel
      have hDistance := posePoint_distance moved b (a+shift) hMoved
      rw [hCarry, hEqual, sub_self] at hDistance
      exact sub_eq_zero.mp (norm_zero_vector _ (by rw [← hDistance]; simp [norm, normSq]))
    obtain ⟨r, hr, hNear⟩ := hTravel b hb
    have hTravelSign := (norm_nonnegative _).trans hNear
    have hMove := (neg_abs_le _).trans' (neg_le_neg
      ((abs_dot_le (posePoint base b-posePoint base r) d).trans
        (mul_le_mul ((posePoint_distance base b r hBase).le.trans hNear) hNorm
          (norm_nonnegative _) hTravelSign)))
    have hUp := hLow a ha
    have hDown := hHigh r hr
    have hPoint : posePoint base b = posePoint base a + -(fun i => scale*d i) := by
      rw [hSame, ← hBack]
      simp only [posePoint_mul_add, Matrix.mulVec_add]
      abel
    have hDot : dot (posePoint base b) d = dot d (posePoint base a) - scale*(norm d)^2 := by
      rw [hPoint, norm_squared]
      simp only [dot, normSq, Pi.add_apply, Pi.neg_apply, Fin.sum_univ_three]
      ring
    have hNegative : dot (-d) (posePoint base r) = -dot (posePoint base r) d := by
      simp only [dot, Pi.neg_apply, Fin.sum_univ_three]
      ring
    rw [dot_sub, hDot] at hMove
    rw [hNegative] at hDown
    linarith only [hMove, hUp, hDown, hGap, hReach]

theorem certified_interval_overlap (reduced libmS libmC : ℝ → ℝ) (model : SceneChain)
    (hm : model.Valid) (start goal : ℕ → ℝ) (low high : SceneShape) (depth left right t : ℝ)
    (hOrder : low.link ≤ high.link) (hDepth : 0 ≤ depth) (hLeft : 0 ≤ left) (hRight : right ≤ 1)
    (h : IntervalCertified reduced libmS libmC model start goal low high depth left right)
    (ht : left ≤ t) (ht' : t ≤ right) :
    OverlapWithin depth (regionAt model (pathAt start goal t) low)
      (regionAt model (pathAt start goal t) high) := by
  obtain ⟨links, q, slack, anchor, lowPose, highPose, lr, lp, hr, hp, d, lu, lrad, hu, hrad, seed,
    reach, rate, drift, directionNorm, directionLower, hTrace, hAnchor, hSample, hLowPlaced,
    hHighPlaced, hLowBound, hHighBound, hSeed, hTravel, hNorm, hLower, hLower', hGap⟩ := h
  have hLowPose := scene_placement_allowed reduced libmS libmC
    ⟨model.count, model.origins, links, model.kinds, model.axes, q⟩ low lowPose lr lp hTrace
    hm.2.1 hm.2.2 hLowPlaced
  have hHighPose := scene_placement_allowed reduced libmS libmC
    ⟨model.count, model.origins, links, model.kinds, model.axes, q⟩ high highPose hr hp hTrace
    hm.2.1 hm.2.2 hHighPlaced
  change PoseAllowed lowPose (idealPlacement (model.at q) low) lr lp at hLowPose
  change PoseAllowed highPose (idealPlacement (model.at q) high) hr hp at hHighPose
  have hLowCount : (low.link+1).toNat ≤ model.count := by
    have := hLowPlaced.2.1
    dsimp only at this
    omega
  have hHighCount : (high.link+1).toNat ≤ model.count := by
    have := hHighPlaced.2.1
    dsimp only at this
    omega
  have hNat : (low.link+1).toNat ≤ (high.link+1).toNat := by omega
  let n := (high.link+1).toNat-(low.link+1).toNat
  have hSplit (p : ℕ → ℝ) (point : Vector) : posePoint (idealPlacement (model.at p) high) point =
      posePoint (linkPose model p (low.link+1).toNat) (tailPoint model p (low.link+1).toNat n
        (posePoint (idealOrigin high.attachment) point)) := by
    rw [placement_link_split, ← link_tail_split]
    congr 2
    omega
  have hWidth : 0 ≤ right-left := by linarith only [hAnchor.1, hAnchor.2]
  have hNear (point : Vector) (hPoint : high.shape.Contains point) :=
    tail_travel_bound model hm start goal slack q _ _ seed reach rate drift t (right-left)
      (posePoint (idealOrigin high.attachment) point) (hLeft.trans ht) (ht'.trans hRight) hHighCount
      (((posePoint_norm_upper _ _ (polar_rotation_closest _ hHighPlaced.1).1).trans
        (add_le_add_left (c_projection_radius _ _ _ _ _ _ _ _ _ hHighBound hHighPose hPoint) _)).trans
          hSeed) hWidth
      (fun j hj => path_sample_travel start goal q slack left right anchor t j hAnchor ht ht'
        (hSample j (by omega))) hTravel
  have result := relative_motion_overlap (linkPose model q (low.link+1).toNat)
    (linkPose model (pathAt start goal t) (low.link+1).toNat) d
    (posePoint (idealOrigin low.attachment) '' {p | low.shape.Contains p})
    ((fun p => tailPoint model (pathAt start goal t) (low.link+1).toNat n
      (posePoint (idealOrigin high.attachment) p)) '' {p | high.shape.Contains p})
    ((fun p => tailPoint model q (low.link+1).toNat n
      (posePoint (idealOrigin high.attachment) p)) '' {p | high.shape.Contains p})
    lu hu ((right-left)*rate+drift) depth directionNorm directionLower
    (link_rotation_proper model hm q _ hLowCount) (link_rotation_proper model hm _ _ hLowCount)
    (by
      rintro _ ⟨point, hPoint, rfl⟩
      rw [← placement_link_split]
      exact c_projection_sound _ _ _ _ _ _ _ _ _ hLowBound hLowPose hPoint)
    (by
      rintro _ ⟨point, hPoint, rfl⟩
      rw [← hSplit]
      exact c_projection_sound _ _ _ _ _ _ _ _ _ hHighBound hHighPose hPoint)
    (by
      rintro _ ⟨point, hPoint, rfl⟩
      exact ⟨_, ⟨point, hPoint, rfl⟩, (hNear point hPoint).2.2⟩)
    hNorm hDepth hLower hLower' hGap
  have hLowSplit := funext (placement_link_split model (pathAt start goal t) low)
  have hHighSplit := funext (hSplit (pathAt start goal t))
  simpa only [regionAt, idealRegion, Set.image_image, hLowSplit, hHighSplit] using result

/-- Adjacent certified intervals, appended in the order in which the loop visits them. -/
inductive MotionCovered (certified : ℝ → ℝ → Prop) (left : ℝ) : ℝ → Prop
  | first (right : ℝ) (interval : certified left right) : MotionCovered certified left right
  | next (middle right : ℝ) (previous : MotionCovered certified left middle)
      (interval : certified middle right) : MotionCovered certified left right

theorem covered_motion_holds (certified : ℝ → ℝ → Prop) (property : ℝ → Prop) (lower upper : ℝ)
    (hOrder : ∀ left right, certified left right → left ≤ right)
    (hInterval : ∀ left right, certified left right → lower ≤ left → right ≤ upper →
      ∀ t, left ≤ t → t ≤ right → property t)
    (left right : ℝ) (h : MotionCovered certified left right) (hl : lower ≤ left)
    (hr : right ≤ upper) : left ≤ right ∧ ∀ t, left ≤ t → t ≤ right → property t := by
  induction h with
  | first right interval =>
    exact ⟨hOrder _ _ interval, hInterval _ _ interval hl hr⟩
  | next middle right _ interval ih =>
    have hNext := hOrder _ _ interval
    obtain ⟨hPrevious, hBefore⟩ := ih (hNext.trans hr)
    refine ⟨hPrevious.trans hNext, fun t ht ht' => ?_⟩
    rcases le_total t middle with h | h
    · exact hBefore t ht h
    · exact hInterval _ _ interval (hl.trans hPrevious) hr t h ht'

/-- The cover that the C contracts state: every point of [left, right] lies in a certified
interval inside it. It carries over between memory states one interval at a time. -/
def PointwiseCovered (certified : ℝ → ℝ → Prop) (left right : ℝ) : Prop :=
  left ≤ right ∧ ∀ t, left ≤ t → t ≤ right →
    ∃ a b, left ≤ a ∧ a ≤ t ∧ t ≤ b ∧ b ≤ right ∧ certified a b

/-- A pointwise cover gives what `covered_motion_holds` gives for a chain. -/
theorem pointwise_motion_holds (certified : ℝ → ℝ → Prop) (property : ℝ → Prop)
    (lower upper : ℝ)
    (hInterval : ∀ left right, certified left right → lower ≤ left → right ≤ upper →
      ∀ t, left ≤ t → t ≤ right → property t)
    (left right : ℝ) (h : PointwiseCovered certified left right) (hl : lower ≤ left)
    (hr : right ≤ upper) : left ≤ right ∧ ∀ t, left ≤ t → t ≤ right → property t := by
  refine ⟨h.1, fun t ht ht' => ?_⟩
  obtain ⟨a, b, ha, hat, htb, hb, hc⟩ := h.2 t ht ht'
  exact hInterval a b hc (hl.trans ha) (hb.trans hr) t hat htb

/-- The evidence for one listed pair. A pair that is clear at the start has `release = 0`.
A pair that starts in contact first has intervals that bound the overlap. -/
def PairMotionCertified (reduced libmS libmC : ℝ → ℝ) (model : SceneChain) (start goal : ℕ → ℝ)
    (low high : SceneShape) (depth release : ℝ) : Prop :=
  low.link ≤ high.link ∧ 0 ≤ release ∧
  (release = 0 ∨ MotionCovered
    (IntervalCertified reduced libmS libmC model start goal low high depth) 0 release) ∧
  MotionCovered (IntervalCertified reduced libmS libmC model start goal low high 0) release 1

def PairMotionClear (model : SceneChain) (start goal : ℕ → ℝ) (a b : SceneShape)
    (depth release : ℝ) : Prop :=
  (∀ t, 0 ≤ t → t < release → OverlapWithin depth (regionAt model (pathAt start goal t) a)
    (regionAt model (pathAt start goal t) b)) ∧
  (∀ t, release ≤ t → t ≤ 1 → Disjoint (regionAt model (pathAt start goal t) a)
    (regionAt model (pathAt start goal t) b))

theorem interval_ordered (reduced libmS libmC : ℝ → ℝ) (model : SceneChain) (start goal : ℕ → ℝ)
    (low high : SceneShape) (depth left right : ℝ)
    (h : IntervalCertified reduced libmS libmC model start goal low high depth left right) :
    left ≤ right := by
  obtain ⟨_, _, _, anchor, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, hAnchor, _⟩ := h
  exact hAnchor.1.trans hAnchor.2

theorem pair_motion_clear (reduced libmS libmC : ℝ → ℝ) (model : SceneChain) (hm : model.Valid)
    (start goal : ℕ → ℝ) (low high : SceneShape) (depth release : ℝ) (hDepth : 0 ≤ depth)
    (h : PairMotionCertified reduced libmS libmC model start goal low high depth release) :
    PairMotionClear model start goal low high depth release := by
  obtain ⟨hOrder, hRelease, hContact, hFree⟩ := h
  obtain ⟨hEnd, hDisjoint⟩ := covered_motion_holds _ (fun t => OverlapWithin 0
    (regionAt model (pathAt start goal t) low) (regionAt model (pathAt start goal t) high)) 0 1
    (interval_ordered reduced libmS libmC model start goal low high 0)
    (fun left right hi hl hr t ht ht' => certified_interval_overlap reduced libmS libmC model hm
      start goal low high 0 left right t hOrder le_rfl hl hr hi ht ht') release 1 hFree hRelease le_rfl
  refine ⟨fun t ht ht' => ?_, fun t ht ht' => overlap_within_zero _ _ (hDisjoint t ht ht')⟩
  rcases hContact with hz | hCovered
  · linarith only [hz, ht, ht']
  · exact (covered_motion_holds _ (fun t => OverlapWithin depth
      (regionAt model (pathAt start goal t) low) (regionAt model (pathAt start goal t) high)) 0 1
      (interval_ordered reduced libmS libmC model start goal low high depth)
      (fun left right hi hl hr t ht ht' => certified_interval_overlap reduced libmS libmC model hm
        start goal low high depth left right t hOrder hDepth hl hr hi ht ht')
      0 release hCovered le_rfl hEnd).2 t ht ht'.le

theorem overlap_within_symmetric (depth : ℝ) (a b : Set Vector) (h : OverlapWithin depth a b) :
    OverlapWithin depth b a := by
  obtain ⟨v, hv, hd⟩ := h
  refine ⟨-v, by rwa [norm_neg], ?_⟩
  rw [Set.disjoint_left] at hd ⊢
  rintro _ ⟨p, hp, rfl⟩ hq
  exact hd ⟨p + -v, hq, by simp⟩ hp

theorem pair_motion_symmetric (model : SceneChain) (start goal : ℕ → ℝ) (a b : SceneShape)
    (depth release : ℝ) (h : PairMotionClear model start goal a b depth release) :
    PairMotionClear model start goal b a depth release :=
  ⟨fun t ht ht' => overlap_within_symmetric _ _ _ (h.1 t ht ht'), fun t ht ht' => (h.2 t ht ht').symm⟩

/-- An exact sample has no drift. Without motion between the two links, its rate is zero. -/
theorem exact_travel_trace (model : SceneChain) (start goal : ℕ → ℝ) (far : ℕ) (seed : ℝ) (n : ℕ)
    (hn : n ≤ far) : ∃ reach rate, TravelTrace model start goal 0 far seed (far-n) reach rate 0 ∧
      ((∀ j, far-n ≤ j → j < far → start j = goal j) → rate = 0) := by
  induction n with
  | zero => exact ⟨seed, 0, .base, fun _ => rfl⟩
  | succ n ih =>
    obtain ⟨reach, rate, previous, hRate⟩ := ih (by omega)
    rw [show far-n = far-(n+1)+1 by omega] at previous
    refine ⟨_, _, .joint (far-(n+1)) reach rate 0 _ _ 0 (by omega) previous le_rfl le_rfl
      (by simp), fun hStill => ?_⟩
    rw [hRate (fun j hj hj' => hStill j (by omega) hj'), hStill (far-(n+1)) le_rfl (by omega)]
    simp

/-- The goal check covers the goal itself, so a pair may be released there. It covers the
whole path for a pair on one link, or with no moving joint between its links. -/
theorem goal_pair_interval (reduced libmS libmC : ℝ → ℝ) (model : SceneChain)
    (start goal : ℕ → ℝ) (low high : SceneShape) (links : ℕ → CPose) (lowPose highPose : CPose)
    (lr lp hr hp left : ℝ) (d : Vector) (hOrder : low.link ≤ high.link) (hLeft : left ≤ 1)
    (hStill : left = 1 ∨
      ∀ j, (low.link+1).toNat ≤ j → j < (high.link+1).toNat → start j = goal j)
    (hTrace : TracePrefix reduced libmS libmC model.count model.origins links model.kinds
      model.axes goal)
    (hLow : ScenePlacement ⟨model.count, model.origins, links, model.kinds, model.axes, goal⟩
      low lowPose lr lp)
    (hHigh : ScenePlacement ⟨model.count, model.origins, links, model.kinds, model.axes, goal⟩
      high highPose hr hp)
    (hPair : CPairCertificate low.shape lowPose high.shape highPose d lr lp hr hp) :
    IntervalCertified reduced libmS libmC model start goal low high 0 left 1 := by
  obtain ⟨lowUpper, lowRadius, highUpper, highRadius, hLowBound, hHighBound, hGap⟩ := hPair
  obtain ⟨reach, rate, travel, hRate⟩ := exact_travel_trace model start goal (high.link+1).toNat
    (highRadius+norm high.attachment.p) ((high.link+1).toNat-(low.link+1).toNat) (by omega)
  rw [show (high.link+1).toNat-((high.link+1).toNat-(low.link+1).toNat) = (low.link+1).toNat by
    omega] at travel hRate
  have hNone : (1-left)*rate = 0 := by
    rcases hStill with h | h
    · simp [h]
    · simp [hRate h]
  exact ⟨links, goal, 0, 1, lowPose, highPose, lr, lp, hr, hp, d, lowUpper, lowRadius, highUpper,
    highRadius, _, reach, rate, 0, norm d, 0, hTrace, ⟨hLeft, le_rfl⟩,
    fun j _ => by simp [pathAt, affineJoint], hLow, hHigh, hLowBound, hHighBound, le_rfl, travel,
    le_rfl, le_rfl, norm_nonnegative d, by simpa [hNone] using hGap⟩

def ListedPairCertified (reduced libmS libmC : ℝ → ℝ) (model : SceneChain) (start goal : ℕ → ℝ)
    {count : ℕ} (shapes : Fin count → SceneShape) (depth release : ℝ) (pair : ℕ × ℕ) : Prop :=
  ∃ (ha : pair.1 < count) (hb : pair.2 < count), pair.1 ≠ pair.2 ∧
    (PairMotionCertified reduced libmS libmC model start goal (shapes ⟨pair.1, ha⟩)
      (shapes ⟨pair.2, hb⟩) depth release ∨
    PairMotionCertified reduced libmS libmC model start goal (shapes ⟨pair.2, hb⟩)
      (shapes ⟨pair.1, ha⟩) depth release)

/-- A clear motion check. Every listed pair is disjoint at every point of the straight path
from its release to the goal. Before its release, a pair that started in contact overlaps by
at most `depth`. Pairs that are not listed and other paths are not covered. -/
theorem clear_motion_sound (reduced libmS libmC : ℝ → ℝ) (model : SceneChain) (hm : model.Valid)
    (start goal : ℕ → ℝ) {count : ℕ} (shapes : Fin count → SceneShape) (pairs : List (ℕ × ℕ))
    (release : ℕ × ℕ → ℝ) (depth : ℝ) (hDepth : 0 ≤ depth)
    (hClear : ∀ pair ∈ pairs, ListedPairCertified reduced libmS libmC model start goal shapes depth
      (release pair) pair) :
    ∀ pair ∈ pairs, ∃ a b : Fin count, a.val = pair.1 ∧ b.val = pair.2 ∧ a ≠ b ∧
      PairMotionClear model start goal (shapes a) (shapes b) depth (release pair) := by
  intro pair hMember
  obtain ⟨ha, hb, hDistinct, hPair⟩ := hClear pair hMember
  refine ⟨⟨pair.1, ha⟩, ⟨pair.2, hb⟩, rfl, rfl, fun h => hDistinct (congrArg Fin.val h), ?_⟩
  rcases hPair with h | h
  · exact pair_motion_clear reduced libmS libmC model hm start goal _ _ depth _ hDepth h
  · exact pair_motion_symmetric _ _ _ _ _ _ _
      (pair_motion_clear reduced libmS libmC model hm start goal _ _ depth _ hDepth h)

/-- If no pair starts in contact, every listed pair is disjoint throughout the path. -/
theorem clear_motion_disjoint (reduced libmS libmC : ℝ → ℝ) (model : SceneChain)
    (hm : model.Valid) (start goal : ℕ → ℝ) {count : ℕ} (shapes : Fin count → SceneShape)
    (pairs : List (ℕ × ℕ))
    (hClear : ∀ pair ∈ pairs,
      ListedPairCertified reduced libmS libmC model start goal shapes 0 0 pair) :
    ∀ pair ∈ pairs, ∃ a b : Fin count, a.val = pair.1 ∧ b.val = pair.2 ∧ a ≠ b ∧
      ∀ t, 0 ≤ t → t ≤ 1 → Disjoint (regionAt model (pathAt start goal t) (shapes a))
        (regionAt model (pathAt start goal t) (shapes b)) := by
  intro pair hMember
  obtain ⟨a, b, ha, hb, hDistinct, _, hFree⟩ := clear_motion_sound reduced libmS libmC model hm
    start goal shapes pairs (fun _ => 0) 0 le_rfl hClear pair hMember
  exact ⟨a, b, ha, hb, hDistinct, hFree⟩

end NormaCollision
