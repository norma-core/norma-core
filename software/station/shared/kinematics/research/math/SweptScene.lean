/-
Carry the exact certificate for each configured pair across the scene loop.
Pair indexes are checked before selecting the two shapes. Whole-interval
disjointness is about the configured pairs of immutable geometry.
-/
namespace NormaCollision

structure SweptScene (count : ℕ) where
  shapes : Fin count → LocalShape
  placements : Fin count → SweptPlacement
  pairs : List (ℕ × ℕ)

def SweptScene.PairCertified {count : ℕ} (scene : SweptScene count) (pair : ℕ × ℕ) : Prop :=
  ∃ (ha : pair.1 < count) (hb : pair.2 < count),
    pair.1 ≠ pair.2 ∧
    let a : Fin count := ⟨pair.1, ha⟩
    let b : Fin count := ⟨pair.2, hb⟩
    ∃ (d : Vector) (upperA radiusA upperB radiusB travelA travelB gap directionNorm : ℝ),
      Nonempty (AnchorProjection (scene.shapes a) ((scene.placements a).poseAt 1)
        d upperA radiusA) ∧
      Nonempty (AnchorProjection (scene.shapes b) ((scene.placements b).poseAt 1)
        (-d) upperB radiusB) ∧
      (scene.placements a).TravelBound radiusA travelA ∧
      (scene.placements b).TravelBound radiusB travelB ∧
      upperA+upperB ≤ gap ∧ norm d ≤ directionNorm ∧
      gap+(travelA+travelB)*directionNorm < 0

def SweptScene.PrefixCertified {count : ℕ} (scene : SweptScene count) (n : ℕ) : Prop :=
  ∃ h : n ≤ scene.pairs.length,
    ∀ i (hi : i < n), scene.PairCertified (scene.pairs[i]'(lt_of_lt_of_le hi h))

theorem scene_prefix_empty {count : ℕ} (scene : SweptScene count) :
    scene.PrefixCertified 0 := by
  refine ⟨Nat.zero_le _, ?_⟩
  intro i hi
  omega

theorem scene_prefix_next {count : ℕ} (scene : SweptScene count) (n : ℕ)
    (hn : n < scene.pairs.length) (hPrefix : scene.PrefixCertified n)
    (hPair : scene.PairCertified scene.pairs[n]) : scene.PrefixCertified (n+1) := by
  refine ⟨hn, ?_⟩
  intro i hi
  by_cases h : i < n
  · obtain ⟨_, previous⟩ := hPrefix
    exact previous i h
  · have eq : i = n := by omega
    subst i
    exact hPair

theorem certified_pair_indexes_valid {count : ℕ} (scene : SweptScene count) (p : ℕ × ℕ)
    (h : scene.PairCertified p) : p.1 < count ∧ p.2 < count ∧ p.1 ≠ p.2 := by
  obtain ⟨a, b, distinct, _⟩ := h
  exact ⟨a, b, distinct⟩

theorem certified_scene_pair_disjoint {count : ℕ} (scene : SweptScene count) (p : ℕ × ℕ)
    (h : scene.PairCertified p) :
    ∃ (a : Fin count) (b : Fin count),
      a.val = p.1 ∧ b.val = p.2 ∧
      ∀ t, 0 ≤ t → t ≤ 1 →
        Disjoint (shapeAt (scene.shapes a) (scene.placements a) t)
                 (shapeAt (scene.shapes b) (scene.placements b) t) := by
  obtain ⟨ha, hb, _, d, ua, ra, ub, rb, travelA, travelB, gap, directionNorm,
    ⟨aProjection⟩, ⟨bProjection⟩, aTravel, bTravel, hGap, hNorm, hStrict⟩ := h
  let a : Fin count := ⟨p.1, ha⟩
  let b : Fin count := ⟨p.2, hb⟩
  exact ⟨a, b, rfl, rfl,
    swept_pair_certificate (scene.shapes a) (scene.shapes b)
      (scene.placements a) (scene.placements b) d ua ub ra rb travelA travelB gap directionNorm
      aProjection bProjection aTravel bTravel hGap hNorm hStrict⟩

theorem certified_scene_disjoint {count : ℕ} (scene : SweptScene count)
    (h : scene.PrefixCertified scene.pairs.length) :
    ∀ (i : ℕ) (hi : i < scene.pairs.length),
      ∃ (a : Fin count) (b : Fin count),
        a.val = scene.pairs[i].1 ∧ b.val = scene.pairs[i].2 ∧
        ∀ t, 0 ≤ t → t ≤ 1 →
          Disjoint (shapeAt (scene.shapes a) (scene.placements a) t)
                   (shapeAt (scene.shapes b) (scene.placements b) t) := by
  obtain ⟨_, prefixCert⟩ := h
  intro i hi
  exact certified_scene_pair_disjoint scene scene.pairs[i] (prefixCert i hi)

end NormaCollision
