/-
Interpret the C backwards reach/travel trace for exactly the polar origins and
unit-axis motions used by the forward kinematics certificate.
-/
namespace NormaCollision

open Matrix NormaKinematics NormaFKTrace

def posePoint (pose : ChainPose) (point : Vector) : Vector :=
  transformPoint pose.rotation pose.position point

theorem posePoint_mul_add (pose : ChainPose) (point : Vector) :
    posePoint pose point = pose.rotation *ᵥ point + pose.position := rfl

theorem posePoint_identity (point : Vector) : posePoint chainIdentity point = point := by
  simp [posePoint_mul_add, chainIdentity, Matrix.one_mulVec]

theorem posePoint_compose (a b : ChainPose) (point : Vector) :
    posePoint (chainCompose a b) point = posePoint a (posePoint b point) := by
  simp only [posePoint_mul_add, chainCompose, Matrix.mulVec_add, Matrix.mulVec_mulVec]
  abel

theorem posePoint_distance (pose : ChainPose) (a b : Vector)
    (hRotation : ProperRotation pose.rotation) :
    norm (posePoint pose a-posePoint pose b) = norm (a-b) :=
  rigid_transform_distance pose.rotation pose.position a b hRotation

theorem posePoint_norm_upper (pose : ChainPose) (point : Vector)
    (hRotation : ProperRotation pose.rotation) :
    norm (posePoint pose point) ≤ norm point + norm pose.position := by
  have hh : posePoint pose (0 : Vector) = pose.position := by
    simp [posePoint_mul_add, Matrix.mulVec_zero]
  have h := posePoint_distance pose point 0 hRotation
  rw [hh, sub_zero] at h
  have hsplit : posePoint pose point =
      (posePoint pose point-pose.position)+pose.position := by abel
  calc
    norm (posePoint pose point) =
        norm ((posePoint pose point-pose.position)+pose.position) := congrArg norm hsplit
    _ ≤ norm (posePoint pose point-pose.position) + norm pose.position := norm_add _ _
    _ = _ := by rw [h]

theorem affine_joint_endpoint_magnitude (start goal t : ℝ) (ht : 0 ≤ t) (ht' : t ≤ 1) :
    |affineJoint start goal t| ≤ max |start| |goal| := by
  have h : affineJoint start goal t = (1-t)*start + t*goal := by unfold affineJoint; ring
  rw [h]
  apply (abs_add_le ..).trans
  rw [abs_mul, abs_mul, abs_of_nonneg (sub_nonneg.mpr ht'), abs_of_nonneg ht]
  have hu := add_le_add
    (mul_le_mul_of_nonneg_left (le_max_left |start| |goal|) (sub_nonneg.mpr ht'))
    (mul_le_mul_of_nonneg_left (le_max_right |start| |goal|) ht)
  simpa only [← add_mul, sub_add_cancel, one_mul] using hu

theorem affine_joint_goal_excursion (start goal t : ℝ) (ht : 0 ≤ t) (ht' : t ≤ 1) :
    |affineJoint start goal t-goal| ≤ |goal-start| := by
  have h : affineJoint start goal t-goal = (1-t)*(start-goal) := by unfold affineJoint; ring
  rw [h, abs_mul, abs_of_nonneg (sub_nonneg.mpr ht'), abs_sub_comm start goal]
  simpa only [one_mul] using mul_le_mul_of_nonneg_right
    (show 1-t ≤ 1 by linarith) (abs_nonneg (goal-start))

structure JointSpan where
  origin : CPose
  kind : ℤ
  axis : Vector
  start : ℝ
  goal : ℝ

def JointSpan.Valid (s : JointSpan) : Prop :=
  (s.kind = 0 ∨ s.kind = 1) ∧ 0 < vectorSq s.axis ∧ 0 < determinantPolynomial s.origin.r

noncomputable def spanPose (s : JointSpan) (t : ℝ) : ChainPose :=
  chainCompose (idealOrigin s.origin) (idealMotion s.kind s.axis (affineJoint s.start s.goal t))

theorem span_motion_rotation (s : JointSpan) (t : ℝ) (hs : s.Valid) :
    ProperRotation (idealMotion s.kind s.axis t).rotation := by
  by_cases hk : s.kind = 1
  · simp [idealMotion, hk, ProperRotation]
  · have haxis : (unitAxis s.axis 0)^2+(unitAxis s.axis 1)^2+(unitAxis s.axis 2)^2=1 := by
      simpa [vectorSq,Fin.sum_univ_three] using unit_axis_squared s.axis hs.2.1
    simpa [idealMotion, hk] using rodrigues_proper
      (unitAxis s.axis 0) (unitAxis s.axis 1) (unitAxis s.axis 2)
      (Real.cos t) (Real.sin t) haxis (Real.cos_sq_add_sin_sq t)

theorem span_origin_rotation (s : JointSpan) (hs : s.Valid) :
    ProperRotation (idealOrigin s.origin).rotation :=
  (polar_rotation_closest s.origin hs.2.2).1

theorem motion_reach_limit (s : JointSpan) (t : ℝ) (point : Vector)
    (hs : s.Valid) (ht : 0 ≤ t) (ht' : t ≤ 1) :
    norm (posePoint (spanPose s t) point) ≤ norm point + norm s.origin.p +
      (if s.kind = 1 then max |s.start| |s.goal| else 0) := by
  let q := affineJoint s.start s.goal t
  have h := posePoint_norm_upper (idealMotion s.kind s.axis q) point
    (span_motion_rotation s q hs)
  have ho := posePoint_norm_upper (idealOrigin s.origin)
    (posePoint (idealMotion s.kind s.axis q) point) (span_origin_rotation s hs)
  have hpos : norm (idealMotion s.kind s.axis q).position ≤
      (if s.kind = 1 then max |s.start| |s.goal| else 0) := by
    by_cases hk : s.kind = 1
    · simp only [idealMotion, hk, ite_true]
      have hunit : norm (unitAxis s.axis) = 1 := by
        have hsq : normSq (unitAxis s.axis) = 1 := unit_axis_squared s.axis hs.2.1
        simp [norm, hsq]
      have hnorm := prismatic_point_travel (unitAxis s.axis) 0 q 0 hunit
      simp only [Pi.zero_apply, zero_add, zero_mul, sub_zero] at hnorm
      have hposEq : (fun i => unitAxis s.axis i * q) = fun i => q * unitAxis s.axis i := by
        funext i; exact mul_comm _ _
      change norm ((fun i => q * unitAxis s.axis i) - (0 : Vector)) = |q| at hnorm
      rw [sub_zero] at hnorm
      rw [hposEq, hnorm]
      exact affine_joint_endpoint_magnitude _ _ _ ht ht'
    · simp [idealMotion, hk, norm, normSq]
  simp only [spanPose, posePoint_compose]
  change norm (posePoint (idealOrigin s.origin) (posePoint (idealMotion s.kind s.axis q) point)) ≤
      norm (posePoint (idealMotion s.kind s.axis q) point) + norm s.origin.p at ho
  dsimp only [q] at h ho hpos
  linarith only [h, ho, hpos]

theorem motion_joint_limit (s : JointSpan) (t : ℝ) (point : Vector) (reach : ℝ)
    (hs : s.Valid) (ht : 0 ≤ t) (ht' : t ≤ 1) (hReach : norm point ≤ reach) :
    norm (posePoint (spanPose s t) point-posePoint (spanPose s 1) point) ≤
      (if s.kind = 0 then 6 * |s.goal-s.start| * reach else |s.goal-s.start|) := by
  let q := affineJoint s.start s.goal t
  have hGoal : affineJoint s.start s.goal 1 = s.goal := by simp [affineJoint]
  have hAngle := affine_joint_goal_excursion s.start s.goal t ht ht'
  simp only [spanPose, posePoint_compose, hGoal,
    posePoint_distance _ _ _ (span_origin_rotation s hs)]
  by_cases hk : s.kind = 1
  · simp only [hk, idealMotion, ite_true, posePoint_mul_add, Matrix.one_mulVec]
    have hunit : norm (unitAxis s.axis) = 1 := by
      have hsq : normSq (unitAxis s.axis) = 1 := unit_axis_squared s.axis hs.2.1
      simp [norm, hsq]
    have he (v : ℝ) : point + (fun i => unitAxis s.axis i*v) =
        fun i => point i+v*unitAxis s.axis i := by
      funext i
      simp only [Pi.add_apply, mul_comm (unitAxis s.axis i)]
    rw [he, he, prismatic_point_travel _ _ _ _ hunit]
    exact hAngle
  · have hr : s.kind = 0 := hs.1.resolve_right hk
    have haxis : (unitAxis s.axis 0)^2+(unitAxis s.axis 1)^2+(unitAxis s.axis 2)^2=1 := by
      simpa [vectorSq,Fin.sum_univ_three] using unit_axis_squared s.axis hs.2.1
    simp only [idealMotion, hr, ite_true, posePoint]
    exact (revolute_point_travel _ _ _ q s.goal haxis point).trans
      (mul_le_mul (mul_le_mul_of_nonneg_left hAngle (by norm_num)) hReach
        (norm_nonnegative _) (by positivity))

theorem span_point_distance (s : JointSpan) (t : ℝ) (a b : Vector) (hs : s.Valid) :
    norm (posePoint (spanPose s t) a-posePoint (spanPose s t) b) = norm (a-b) := by
  simp only [spanPose, posePoint_compose,
    posePoint_distance _ _ _ (span_origin_rotation s hs),
    posePoint_distance _ _ _ (span_motion_rotation s _ hs)]

noncomputable def suffixPoint (joints : ℕ → JointSpan) (t : ℝ) :
    ℕ → ℕ → Vector → Vector
  | _, 0, point => point
  | left, n+1, point => posePoint (spanPose (joints left) t)
      (suffixPoint joints t (left+1) n point)

/-- Mirrors the two C constructors with a fixed base seed and decreasing
unprocessed prefix length. Terms only refer to the current validated joint. -/
inductive SweptTrace (joints : ℕ → JointSpan) (total : ℕ) (seed : ℝ) :
    ℕ → ℝ → ℝ → Prop
  | base : SweptTrace joints total seed total seed 0
  | joint (j : ℕ) (oldReach oldTravel reach travel : ℝ)
      (within : j < total)
      (previous : SweptTrace joints total seed (j+1) oldReach oldTravel)
      (hNonnegative : 0 ≤ oldReach ∧ 0 ≤ oldTravel)
      (hKind : (joints j).kind = 0 ∨ (joints j).kind = 1)
      (hReach : oldReach + norm (joints j).origin.p +
        (if (joints j).kind = 1 then max |(joints j).start| |(joints j).goal| else 0) ≤ reach)
      (hTravel : oldTravel + (if (joints j).kind = 0 then
        6 * |(joints j).goal-(joints j).start| * oldReach else |(joints j).goal-(joints j).start|)
          ≤ travel) : SweptTrace joints total seed j reach travel

theorem swept_trace_point_bound (joints : ℕ → JointSpan) (total left : ℕ)
    (seed reach travel t : ℝ) (point : Vector) (ht : 0 ≤ t) (ht' : t ≤ 1)
    (hPoints : norm point ≤ seed) (hJoints : ∀ j < total, (joints j).Valid)
    (trace : SweptTrace joints total seed left reach travel) :
    norm (suffixPoint joints t left (total-left) point) ≤ reach ∧
    norm (suffixPoint joints t left (total-left) point-
      suffixPoint joints 1 left (total-left) point) ≤ travel := by
  induction trace with
  | base =>
    simpa [suffixPoint, norm, normSq] using hPoints
  | joint j oldReach oldTravel reach travel within _ _ _ hReach hTravel ih =>
    have hcount : total-j = total-(j+1)+1 := by omega
    simp only [hcount, suffixPoint]
    let a := suffixPoint joints 1 (j+1) (total-(j+1)) point
    let b := suffixPoint joints t (j+1) (total-(j+1)) point
    have hv := hJoints j within
    constructor
    · exact (motion_reach_limit (joints j) t b hv ht ht').trans
        ((add_le_add_left (add_le_add_left ih.1 _) _).trans hReach)
    · apply (rigid_chain_travel_step (posePoint (spanPose (joints j) 1))
        (posePoint (spanPose (joints j) t)) a b oldTravel _ (fun x y =>
          span_point_distance (joints j) 1 x y hv) ih.2
        (motion_joint_limit (joints j) t b oldReach hv ht ht' ih.1)).trans
      simpa only [add_comm] using hTravel

theorem compose_chain_assoc (a b c : ChainPose) :
    chainCompose (chainCompose a b) c = chainCompose a (chainCompose b c) := by
  simp [chainCompose, Matrix.mul_assoc, Matrix.mulVec_add, Matrix.mulVec_mulVec, add_assoc]

theorem compose_chain_left_identity (a : ChainPose) : chainCompose chainIdentity a = a := by
  cases a
  simp [chainCompose, chainIdentity, Matrix.one_mulVec]

noncomputable def suffixPose (joints : ℕ → JointSpan) (t : ℝ) : ℕ → ℕ → ChainPose
  | _, 0 => chainIdentity
  | left, n+1 => chainCompose (spanPose (joints left) t) (suffixPose joints t (left+1) n)

theorem suffixPoint_pose (joints : ℕ → JointSpan) (t : ℝ) (left length : ℕ) (point : Vector) :
    suffixPoint joints t left length point = posePoint (suffixPose joints t left length) point := by
  induction length generalizing left with
  | zero => simp [suffixPoint, suffixPose, posePoint_identity]
  | succ n ih => simp only [suffixPoint, suffixPose, posePoint_compose, ih]

theorem suffixPose_extend_right (joints : ℕ → JointSpan) (t : ℝ) (left n : ℕ) :
    suffixPose joints t left (n+1) =
      chainCompose (suffixPose joints t left n) (spanPose (joints (left+n)) t) := by
  induction n generalizing left with
  | zero =>
    simp [suffixPose, chainCompose, chainIdentity, Matrix.mulVec_zero]
  | succ n ih =>
    change chainCompose (spanPose (joints left) t) (suffixPose joints t (left+1) (n+1)) =
      chainCompose (chainCompose (spanPose (joints left) t) (suffixPose joints t (left+1) n))
        (spanPose (joints (left+(n+1))) t)
    rw [ih, compose_chain_assoc]
    have hindex : left+1+n = left+(n+1) := by omega
    rw [hindex]

theorem suffixPose_serial_prefix (joints : ℕ → JointSpan) (t : ℝ) (n : ℕ) :
    suffixPose joints t 0 n =
      serialChainPrefix (fun j => idealOrigin (joints j).origin)
        (fun j => idealMotion (joints j).kind (joints j).axis
          (affineJoint (joints j).start (joints j).goal t)) n := by
  induction n with
  | zero => rfl
  | succ n ih =>
    rw [suffixPose_extend_right, ih]
    simp only [Nat.zero_add, serialChainPrefix, spanPose, compose_chain_assoc]

theorem swept_trace_serial_point_bound (joints : ℕ → JointSpan) (count : ℕ)
    (seed reach travel t : ℝ) (point : Vector) (ht : 0 ≤ t) (ht' : t ≤ 1)
    (hPoints : norm point ≤ seed) (hJoints : ∀ j < count, (joints j).Valid)
    (trace : SweptTrace joints count seed 0 reach travel) :
    let origins := fun j => idealOrigin (joints j).origin
    let motions := fun (t : ℝ) j => idealMotion (joints j).kind (joints j).axis
      (affineJoint (joints j).start (joints j).goal t)
    norm (posePoint (serialChainPrefix origins (motions t) count) point -
      posePoint (serialChainPrefix origins (motions 1) count) point) ≤ travel := by
  simpa only [Nat.sub_zero, suffixPoint_pose, suffixPose_serial_prefix] using
    (swept_trace_point_bound joints count 0 seed reach travel t point ht ht' hPoints hJoints trace).2

theorem swept_trace_attached_point_bound (joints : ℕ → JointSpan) (count : ℕ)
    (attachment : CPose) (point : Vector) (attachmentRadius seed reach travel t : ℝ)
    (ht : 0 ≤ t) (ht' : t ≤ 1) (hPose : 0 < determinantPolynomial attachment.r)
    (hPoint : norm point ≤ attachmentRadius)
    (hSeed : attachmentRadius + norm attachment.p ≤ seed)
    (hJoints : ∀ j < count, (joints j).Valid)
    (trace : SweptTrace joints count seed 0 reach travel) :
    let origins := fun j => idealOrigin (joints j).origin
    let motions := fun (t : ℝ) j => idealMotion (joints j).kind (joints j).axis
      (affineJoint (joints j).start (joints j).goal t)
    norm (posePoint (chainCompose (serialChainPrefix origins (motions t) count)
        (idealOrigin attachment)) point -
      posePoint (chainCompose (serialChainPrefix origins (motions 1) count)
        (idealOrigin attachment)) point) ≤ travel := by
  have ha := posePoint_norm_upper (idealOrigin attachment) point
    (polar_rotation_closest attachment hPose).1
  have hReach : norm (posePoint (idealOrigin attachment) point) ≤ seed :=
    ha.trans ((add_le_add_left hPoint _).trans hSeed)
  simpa only [posePoint_compose] using
    swept_trace_serial_point_bound joints count seed reach travel t
      (posePoint (idealOrigin attachment) point) ht ht' hReach hJoints trace

end NormaCollision
