/-
Compose the exact outward projection inequalities with the ideal FK motion
trace at the goal anchor and the strict gap reported by the pair checker.
-/
namespace NormaCollision

open Matrix NormaKinematics NormaFKTrace
open scoped BigOperators

theorem norm_le_sum_abs_components (v : Vector) :
    norm v ≤ |v 0| + |v 1| + |v 2| := by
  apply norm_le_of_squared_bound _ _ (by positivity)
  simp only [normSq, Fin.sum_univ_three]
  nlinarith only [sq_abs (v 0), sq_abs (v 1), sq_abs (v 2),
    mul_nonneg (abs_nonneg (v 0)) (abs_nonneg (v 1)),
    mul_nonneg (abs_nonneg (v 0)) (abs_nonneg (v 2)),
    mul_nonneg (abs_nonneg (v 1)) (abs_nonneg (v 2))]

inductive SweptPlacement where
  | world (pose : CPose)
  | attached (joints : ℕ → JointSpan) (count : ℕ) (attachment : CPose)

noncomputable def SweptPlacement.poseAt : SweptPlacement → ℝ → ChainPose
  | .world pose, _ => idealOrigin pose
  | .attached joints count attachment, t =>
      chainCompose
        (serialChainPrefix (fun j => idealOrigin (joints j).origin)
          (fun j => idealMotion (joints j).kind (joints j).axis
            (affineJoint (joints j).start (joints j).goal t)) count)
        (idealOrigin attachment)

def SweptPlacement.TravelBound (radius travel : ℝ) : SweptPlacement → Prop
  | .world _ => travel = 0
  | .attached joints count attachment =>
      (0 < determinantPolynomial attachment.r) ∧ (∀ j < count, (joints j).Valid) ∧
        ∃ seed reach, radius + norm attachment.p ≤ seed ∧
          SweptTrace joints count seed 0 reach travel

noncomputable def shapeAt (shape : LocalShape) (placement : SweptPlacement) (t : ℝ) :
    Set Vector := posePoint (placement.poseAt t) '' {p | shape.Contains p}

theorem placement_point_travel (placement : SweptPlacement) (point : Vector)
    (radius travel t : ℝ) (hTravel : placement.TravelBound radius travel)
    (hPoint : norm point ≤ radius) (ht : 0 ≤ t) (ht' : t ≤ 1) :
    norm (posePoint (placement.poseAt t) point - posePoint (placement.poseAt 1) point) ≤ travel := by
  cases placement with
  | world pose =>
    have hz : travel = 0 := hTravel
    simp [SweptPlacement.poseAt, hz, norm, normSq]
  | attached joints count attachment =>
    obtain ⟨hPose, hJoints, seed, reach, hSeed, trace⟩ := hTravel
    exact swept_trace_attached_point_bound joints count attachment point radius seed reach travel t
      ht ht' hPose hPoint hSeed hJoints trace

theorem placement_travel_nonnegative (placement : SweptPlacement) (radius travel : ℝ)
    (hTravel : placement.TravelBound radius travel) (hr : 0 ≤ radius) : 0 ≤ travel := by
  have hn : norm (0 : Vector) ≤ radius := by simpa [norm, normSq] using hr
  have h := placement_point_travel placement 0 radius travel 1 hTravel hn (by norm_num) le_rfl
  simpa [norm, normSq] using h

theorem world_anchor_pose_bounds (pose : CPose) (hPose : 0 < determinantPolynomial pose.r) :
    ClosestRotation (represented pose).rotation ((SweptPlacement.world pose).poseAt 1).rotation ∧
    norm (((SweptPlacement.world pose).poseAt 1).position - (represented pose).position) ≤ 0 := by
  exact ⟨polar_rotation_closest pose hPose, by
    simp [SweptPlacement.poseAt, idealOrigin, represented, norm, normSq]⟩

theorem attached_anchor_pose_bounds (reduced libmS libmC : ℝ → ℝ)
    (joints : ℕ → JointSpan) (count : ℕ) (links : ℕ → CPose) (attachment endpoint : CPose)
    (rotation position : ℝ) (hCount : 0 < count)
    (hJoints : ∀ j < count, (joints j).Valid)
    (hLocal : 0 < determinantPolynomial attachment.r)
    (hTrace : TracePrefix reduced libmS libmC count (fun j => (joints j).origin)
      links (fun j => (joints j).kind) (fun j => (joints j).axis) (fun j => (joints j).goal))
    (hCompose : TraceCompose (links (count-1)) attachment endpoint)
    (hBudget : BudgetComplete count (fun j => (joints j).origin) (fun j => (joints j).kind)
      (fun j => (joints j).goal) (count : ℤ) attachment rotation position) :
    let ideal := (SweptPlacement.attached joints count attachment).poseAt 1
    Real.sqrt (frobSq ((represented endpoint).rotation-ideal.rotation)) ≤ rotation ∧
      norm (ideal.position-(represented endpoint).position) ≤ position := by
  intro ideal
  have hn : 0 < (count : ℤ) := by exact_mod_cast hCount
  obtain ⟨_, hCert⟩ := budget_complete_endpoint_certificate reduced libmS libmC count
    (fun j => (joints j).origin) links (fun j => (joints j).kind) (fun j => (joints j).axis)
    (fun j => (joints j).goal) hTrace (fun j hj => (hJoints j hj).2.1)
    (fun j hj => (hJoints j hj).2.2) (count : ℤ) attachment endpoint rotation position
    hn hLocal (by simpa using hCompose) hBudget
  have hChain : ∃ travel, ChainCertified (represented endpoint) ideal ⟨rotation,position,travel⟩ := by
    exact ⟨_, by simpa [ideal, SweptPlacement.poseAt, affineJoint] using hCert⟩
  obtain ⟨_, _, hRotation, hPosition, _⟩ := hChain
  have hs : ideal.position - (represented endpoint).position =
      -((represented endpoint).position - ideal.position) := by abel
  refine ⟨hRotation, ?_⟩
  rw [hs, norm_neg]
  exact hPosition

/-- Scalar values and bounds computed for one goal-anchor projection.
The ideal-pose premise is discharged by the stationary polar or the FK certificate. -/
structure AnchorProjection (shape : LocalShape) (ideal : ChainPose)
    (direction : Vector) (upper radius : ℝ) where
  stored : ChainPose
  rounded : Vector
  nominal : ℝ
  translation : ℝ
  directionNorm : ℝ
  dotError : ℝ
  polarError : ℝ
  rotationError : ℝ
  positionError : ℝ
  nominalCovers : shape.NominalBound rounded nominal
  radiusCovers : shape.RadiusBound radius
  radiusNonnegative : 0 ≤ radius
  directionCovers : normSq direction ≤ directionNorm^2
  directionNonnegative : 0 ≤ directionNorm
  componentErrorsCover :
    let residual := transposeProject stored.rotation direction - rounded
    |residual 0| + |residual 1| + |residual 2| ≤ dotError
  polarNonnegative : 0 ≤ polarError
  rotationNonnegative : 0 ≤ rotationError
  determinantPositive : 0 < stored.rotation.det
  gramCovers : ∀ i j, 4 * |(stored.rotation * stored.rotation.transpose - 1) i j| ≤ polarError
  idealRotation : ClosestRotation stored.rotation ideal.rotation ∨
    Real.sqrt (frobSq (stored.rotation-ideal.rotation)) ≤ rotationError
  idealPosition : norm (ideal.position-stored.position) ≤ positionError
  translationCovers : dot direction stored.position ≤ translation
  upperCovers : nominal + translation +
    radius*((polarError+rotationError)*directionNorm+dotError) + positionError*directionNorm ≤ upper

theorem anchor_projection_sound (shape : LocalShape) (ideal : ChainPose) (direction point : Vector)
    (upper radius : ℝ) (projection : AnchorProjection shape ideal direction upper radius)
    (hPoint : shape.Contains point) :
    dot direction (posePoint ideal point) ≤ upper ∧ norm point ≤ radius := by
  have hb : norm (transposeProject projection.stored.rotation direction - projection.rounded) ≤
      projection.dotError := (norm_le_sum_abs_components _).trans projection.componentErrorsCover
  have hn := (norm_nonnegative _).trans hb
  have hs := (sq_le_sq₀ (norm_nonnegative _) hn).mpr hb
  rw [norm_squared] at hs
  exact world_shape_certificate shape point direction projection.rounded projection.stored.rotation
    ideal.rotation projection.stored.position ideal.position upper radius projection.nominal
    projection.translation projection.directionNorm projection.dotError projection.polarError
    projection.rotationError projection.positionError hPoint projection.nominalCovers
    projection.radiusCovers projection.radiusNonnegative projection.directionCovers
    projection.directionNonnegative hs hn projection.idealPosition projection.polarNonnegative
    projection.rotationNonnegative projection.determinantPositive projection.gramCovers
    projection.idealRotation projection.translationCovers projection.upperCovers

theorem shape_travel_sound (shape : LocalShape) (placement : SweptPlacement) (direction : Vector)
    (upper radius travel t : ℝ)
    (hProjection : AnchorProjection shape (placement.poseAt 1) direction upper radius)
    (hTravel : placement.TravelBound radius travel) (ht : 0 ≤ t) (ht' : t ≤ 1) :
    SweptNear (shapeAt shape placement t) (shapeAt shape placement 1) travel := by
  rintro p ⟨point, hPoint, rfl⟩
  have hr := (anchor_projection_sound shape (placement.poseAt 1) direction point upper radius
    hProjection hPoint).2
  exact ⟨posePoint (placement.poseAt 1) point, ⟨point, hPoint, rfl⟩,
    placement_point_travel placement point radius travel t hTravel hr ht ht'⟩

theorem swept_pair_certificate (a b : LocalShape) (first second : SweptPlacement)
    (d : Vector) (aUpper bUpper aRadius bRadius aTravel bTravel anchorSum directionNorm : ℝ)
    (ha : AnchorProjection a (first.poseAt 1) d aUpper aRadius)
    (hb : AnchorProjection b (second.poseAt 1) (-d) bUpper bRadius)
    (haTravel : first.TravelBound aRadius aTravel) (hbTravel : second.TravelBound bRadius bTravel)
    (hSum : aUpper+bUpper ≤ anchorSum) (hNorm : norm d ≤ directionNorm)
    (hGap : anchorSum + (aTravel+bTravel)*directionNorm < 0) :
    ∀ t, 0 ≤ t → t ≤ 1 → Disjoint (shapeAt a first t) (shapeAt b second t) := by
  have hTravels : 0 ≤ aTravel+bTravel := add_nonneg
    (placement_travel_nonnegative first aRadius aTravel haTravel ha.radiusNonnegative)
    (placement_travel_nonnegative second bRadius bTravel hbTravel hb.radiusNonnegative)
  apply swept_interval_disjoint d (shapeAt a first) (shapeAt b second)
    (shapeAt a first 1) (shapeAt b second 1) 0 1 aTravel bTravel aUpper bUpper
  · rintro p ⟨point, hPoint, rfl⟩
    exact (anchor_projection_sound a (first.poseAt 1) d point aUpper aRadius ha hPoint).1
  · rintro p ⟨point, hPoint, rfl⟩
    exact (anchor_projection_sound b (second.poseAt 1) (-d) point bUpper bRadius hb hPoint).1
  · intro t hStart hFinish
    exact shape_travel_sound a first d aUpper aRadius aTravel t ha haTravel hStart hFinish
  · intro t hStart hFinish
    exact shape_travel_sound b second (-d) bUpper bRadius bTravel t hb hbTravel hStart hFinish
  · rw [mul_comm (norm d)]
    exact (add_le_add hSum (mul_le_mul_of_nonneg_left hNorm hTravels)).trans_lt hGap

end NormaCollision
