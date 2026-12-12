"""Check the experimental kinematics mathematics with the pinned Lean kernel.

This verifies the mathematical layer only. It does not establish that all C
callers discharge its premises or certify the complete kinematics core.
"""

import argparse
import concurrent.futures
import hashlib
import importlib.util
import json
import re
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
CORE = HERE.parent


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def budget_negative_controls(gate, mathlib, source, budget, build):
    """The endpoint proof must reject missing or weakened executed-budget steps."""
    mutations = {
        "halved_rounding_budget": (
            "(1/70368744177664)*(1+before.rotation)*(1+r)",
            "(1/140737488355328)*(1+before.rotation)*(1+r)",
        ),
        "omitted_origin_update": (
            "(origin : BudgetOriginStep (origins n.toNat) before middle)",
            "(origin : True)",
        ),
        "skipped_origin_budget_in_motion": (
            "(motion : BudgetMotionStep (kinds n.toNat) (q n.toNat) middle after)",
            "(motion : BudgetMotionStep (kinds n.toNat) (q n.toNat) before after)",
        ),
        "skipped_trace_index": (
            "BudgetTrace count origins kinds q (n+1) after",
            "BudgetTrace count origins kinds q (n+2) after",
        ),
        "omitted_final_local_update": (
            "BudgetOriginStep offsetPose prefixBudget finished ∧",
            "True ∧",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, budget, build, mutations, "Budget"
    )


def acceptance_negative_controls(gate, mathlib, source, acceptance, build):
    """The pose theorem must retain every budget and both angle branches."""
    mutations = {
        "omitted_position_budget": (
            "0 ≤ position-cp ∧ PositionSquare actual target ≤ (position-cp)*(position-cp) ∧",
            "0 ≤ position ∧ PositionSquare actual target ≤ position*position ∧",
        ),
        "omitted_chain_rotation_budget": (
            "0 ≤ chord-cr-tr ∧ RotationSquare actual target ≤ (chord-cr-tr)*(chord-cr-tr) ∧",
            "0 ≤ chord-tr ∧ RotationSquare actual target ≤ (chord-tr)*(chord-tr) ∧",
        ),
        "omitted_target_rotation_budget": (
            "0 ≤ chord-cr-tr ∧ RotationSquare actual target ≤ (chord-cr-tr)*(chord-cr-tr) ∧",
            "0 ≤ chord-cr ∧ RotationSquare actual target ≤ (chord-cr)*(chord-cr) ∧",
        ),
        "understated_target_gram_budget": (
            "∀ i j : Fin 3, 4*|rowMajor p.r i 0*rowMajor p.r j 0+",
            "∀ i j : Fin 3, 3*|rowMajor p.r i 0*rowMajor p.r j 0+",
        ),
        "false_large_angle_branch": (
            "(2 < chord → angle = 3537118876014221/1125899906842624)",
            "(2 < chord → angle = 0)",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, acceptance, build, mutations, "Acceptance"
    )


def collision_negative_controls(gate, mathlib, collision, build):
    """Check that the proof requires opposite directions, a gap, and pose padding."""
    mutations = {
        "collision_wrong_direction": (
            "dot (-direction) p ≤ bUpper",
            "dot direction p ≤ bUpper",
        ),
        "collision_touching_gap": (
            "hGap : aUpper+bUpper < 0) :\n    Disjoint a b := by\n  apply Set.disjoint_left",
            "hGap : aUpper+bUpper ≤ 0) :\n    Disjoint a b := by\n  apply Set.disjoint_left",
        ),
        "collision_omitted_position_budget": (
            "radius * (rotError * directionNorm + dotError) +\n      posError * directionNorm := by",
            "radius * (rotError * directionNorm + dotError) := by",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, collision, collision, build, mutations, "Collision"
    )


def motion_negative_controls(gate, mathlib, source, motion, build):
    """Check that the interval proof requires the available travel padding."""
    mutations = {
        "motion_omitted_swept_padding": (
            "firstUpper + secondUpper + norm d * (firstTravel + secondTravel) < 0",
            "firstUpper + secondUpper < 0",
        ),
        "motion_omitted_joint_travel": (
            "SerialTravel (anchor a) (moved b) (joint+downstream)",
            "SerialTravel (anchor a) (moved b) downstream",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, motion, build, mutations, "Motion"
    )


def swept_chain_negative_controls(gate, mathlib, source, chain, build):
    """Check that the trace accounts for both reach contributions."""
    mutations = {
        "swept_chain_omitted_prismatic_reach": (
            (
                "oldReach + norm (joints j).origin.p +\n"
                "        (if (joints j).kind = 1 then max |(joints j).start| |(joints j).goal| else 0) ≤ reach"
            ),
            "oldReach + norm (joints j).origin.p ≤ reach",
        ),
        "swept_chain_omitted_attachment_translation": (
            "hSeed : attachmentRadius + norm attachment.p ≤ seed",
            "hSeed : attachmentRadius ≤ seed",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, chain, build, mutations, "Swept chain"
    )


def world_projection_negative_controls(gate, mathlib, source, certificate, build):
    """Check that the world projection uses translation and the reported radius."""
    mutations = {
        "world_projection_omitted_position_error": (
            "posError*directionNorm ≤ upper) :",
            "0 ≤ upper) :",
        ),
        "world_projection_enlarged_radius": (
            "(hNominal : shape.NominalBound rounded nominal) (hRadius : shape.RadiusBound radius)",
            "(hNominal : shape.NominalBound rounded nominal) (hRadius : shape.RadiusBound (radius + 1))",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, certificate, build, mutations, "World projection"
    )


def swept_pair_negative_controls(gate, mathlib, source, certificate, build):
    """Check that the gap covers both shapes' motion and excludes contact."""
    mutations = {
        "swept_pair_omitted_second_travel": (
            "hGap : anchorSum + (aTravel+bTravel)*directionNorm < 0",
            "hGap : anchorSum + aTravel*directionNorm < 0",
        ),
        "swept_pair_touching_gap": (
            "hGap : anchorSum + (aTravel+bTravel)*directionNorm < 0",
            "hGap : anchorSum + (aTravel+bTravel)*directionNorm ≤ 0",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, certificate, build, mutations, "Swept pair"
    )


def projection_layout_negative_controls(gate, mathlib, source, layout, build):
    """Reject transposed storage indexes and omitted rounding components."""
    mutations = {
        "projection_layout_wrong_column_index": (
            "entries ⟨6+k.val, by omega⟩ * u 2",
            "entries ⟨5+k.val, by omega⟩ * u 2",
        ),
        "projection_layout_omitted_rounding_component": (
            "|v 2-cProjectionColumn r u 2|",
            "0",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, layout, build, mutations, "Projection layout"
    )


def collision_pair_negative_controls(gate, mathlib, source, pair, build):
    """Reject touching bounds and an omitted position allowance."""
    mutations = {
        "collision_pair_touching_gap": ("aUpper+bUpper < 0", "aUpper+bUpper ≤ 0"),
        "collision_pair_omitted_position_allowance": (
            "    positionError*directionNorm ≤ upper",
            "    0 ≤ upper",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, pair, build, mutations, "Collision pair"
    )


def collision_scene_negative_controls(gate, mathlib, source, scene, build):
    """Reject an unchecked pair, a free world pose and an omitted link budget."""
    mutations = {
        "collision_scene_unchecked_pair": (
            "(hClear : ∀ pair ∈ pairs, ScenePairCertified chain shapes pair)",
            "(hClear : True)",
        ),
        "collision_scene_free_world_pose": (
            "s.attachment = stored ∧ rotation = 0 ∧ position = 0",
            "True ∧ rotation = 0 ∧ position = 0",
        ),
        "collision_scene_previous_link_budget": (
            "BudgetComplete chain.count chain.origins chain.kinds chain.q (s.link+1) s.attachment",
            "BudgetComplete chain.count chain.origins chain.kinds chain.q s.link s.attachment",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, scene, build, mutations, "Collision scene"
    )


def swept_scene_negative_controls(gate, mathlib, source, scene, build):
    """Reject omitted pairs and self-pair indexes in the scene certificate."""
    mutations = {
        "swept_scene_omitted_new_pair": (
            "hPair : scene.PairCertified scene.pairs[n]",
            "hPair : True",
        ),
        "swept_scene_allowed_self_pair": (
            "    pair.1 ≠ pair.2 ∧",
            "    True ∧",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, scene, build, mutations, "Swept scene"
    )


def motion_certificate_negative_controls(gate, mathlib, source, certificate, build):
    """Reject missing travel, missing sampling error, contact and uncovered intervals."""
    mutations = {
        "motion_certificate_omitted_sampling_error": (
            "((right-left)*rate+drift)*directionNorm < depth*directionLower",
            "((right-left)*rate)*directionNorm < depth*directionLower",
        ),
        "motion_certificate_touching_gap": (
            "((right-left)*rate+drift)*directionNorm < depth*directionLower",
            "((right-left)*rate+drift)*directionNorm ≤ depth*directionLower",
        ),
        "motion_certificate_omitted_joint_travel": (
            "oldRate + |goal j-start j| * jointLever (model.kinds j) oldReach ≤ rate",
            "oldRate ≤ rate",
        ),
        "motion_certificate_skipped_first_joint": (
            "(high.link+1).toNat seed (low.link+1).toNat reach rate drift ∧",
            "(high.link+1).toNat seed (low.link+2).toNat reach rate drift ∧",
        ),
        "motion_certificate_unchecked_interval": (
            "(interval : certified middle right)",
            "(interval : middle ≤ right)",
        ),
    }
    return theorem_negative_controls(
        gate, mathlib, source, certificate, build, mutations, "Motion certificate"
    )


def theorem_negative_controls(gate, mathlib, source, fragment, build, mutations, label):
    if source.count(fragment.strip()) != 1:
        raise ValueError(
            "The compiled source must contain the actual " + label + " proof"
        )

    def run(item):
        name, (original, replacement) = item
        if fragment.count(original) != 1:
            raise ValueError("Control does not target one premise: " + name)
        changed = fragment.replace(original, replacement)
        mutated = source.replace(fragment.strip(), changed.strip())
        path = build / ("negative-" + name + ".lean")
        path.write_text(mutated)
        result = gate.run_lean(mathlib, mutated)
        log = path.with_suffix(".log")
        log.write_text(result.stdout)
        if result.returncode == 0 or "error:" not in result.stdout:
            raise ValueError(label + " theorem accepted a weakened premise: " + name)
        report = {
            "rejected": True,
            "exit_code": result.returncode,
            "original": original,
            "replacement": replacement,
            "source": {"path": str(path), "sha256": sha(path)},
            "log": {"path": str(log), "sha256": sha(log)},
        }
        print(label + " math control rejected: " + name, flush=True)
        return name, report

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        return dict(pool.map(run, mutations.items()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mathlib", type=Path, required=True)
    parser.add_argument(
        "--build", type=Path, default=CORE.parents[3] / "target/ik-c/research-math"
    )
    args = parser.parse_args()
    gate_path = CORE / "proof/math/check.py"
    spec = importlib.util.spec_from_file_location("kinematics_math_gate", gate_path)
    gate = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gate)
    manifest_path = CORE / "proof/math/toolchain.json"
    manifest = json.loads(manifest_path.read_text())
    dependencies = gate.dependency_identity(args.mathlib.resolve(), manifest)
    sources = [
        (CORE / "proof/math/PolarBound.lean", "NormaKinematics"),
        (HERE / "math/BoundedTrig.lean", "NormaTrig"),
        (HERE / "math/BoundedMotion.lean", "NormaMotion"),
        (HERE / "math/Predicates.lean", "NormaFKTrace"),
        (HERE / "math/FKTrace.lean", "NormaFKTrace"),
        (HERE / "math/BudgetTrace.lean", "NormaFKTrace"),
        (HERE / "math/AcceptanceTrace.lean", "NormaAcceptanceTrace"),
        (HERE / "math/CollisionProjection.lean", "NormaCollision"),
        (HERE / "math/MotionEnvelope.lean", "NormaCollision"),
        (HERE / "math/SweptChainTrace.lean", "NormaCollision"),
        (HERE / "math/CollisionCertificate.lean", "NormaCollision"),
        (HERE / "math/SweptCertificate.lean", "NormaCollision"),
        (HERE / "math/ProjectionLayout.lean", "NormaCollision"),
        (HERE / "math/SweptScene.lean", "NormaCollision"),
        (HERE / "math/CollisionPair.lean", "NormaCollision"),
        (HERE / "math/CollisionScene.lean", "NormaCollision"),
        (HERE / "math/MotionCertificate.lean", "NormaCollision"),
    ]
    inputs = {
        str(p): sha(p)
        for p in [gate_path, manifest_path, Path(__file__), *(p for p, _ in sources)]
    }
    imports, bodies, names = [], [], []
    for path, namespace in sources:
        source = path.read_text()
        names.extend(
            namespace + "." + name
            for name in re.findall(r"^(?:theorem|lemma) (\w+)", source, re.MULTILINE)
        )
        for line in source.splitlines():
            if line.startswith("import ") and line not in imports:
                imports.append(line)
        bodies.append(
            "\n".join(
                line for line in source.splitlines() if not line.startswith("import ")
            )
        )
    source = "\n".join(imports + bodies)
    source += "\n" + "\n".join("#print axioms " + name for name in names) + "\n"
    args.build.mkdir(parents=True, exist_ok=True)
    source_path = args.build / "FKTraceAudit.lean"
    source_path.write_text(source)
    started = time.monotonic()
    result = gate.run_lean(args.mathlib.resolve(), source)
    log_path = args.build / "proof.log"
    log_path.write_text(result.stdout)
    axioms = (
        gate.audit_axioms(result.stdout, names, gate.FOUNDATIONAL_AXIOMS)
        if result.returncode == 0
        else {}
    )
    controls = (
        budget_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/BudgetTrace.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    acceptance_controls = (
        acceptance_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/AcceptanceTrace.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    collision_controls = (
        collision_negative_controls(
            gate,
            args.mathlib.resolve(),
            (HERE / "math/CollisionProjection.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    motion_controls = (
        motion_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/MotionEnvelope.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    swept_chain_controls = (
        swept_chain_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/SweptChainTrace.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    world_projection_controls = (
        world_projection_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/CollisionCertificate.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    swept_pair_controls = (
        swept_pair_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/SweptCertificate.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    projection_layout_controls = (
        projection_layout_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/ProjectionLayout.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    swept_scene_controls = (
        swept_scene_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/SweptScene.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    collision_pair_controls = (
        collision_pair_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/CollisionPair.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    collision_scene_controls = (
        collision_scene_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/CollisionScene.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    motion_certificate_controls = (
        motion_certificate_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/MotionCertificate.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    unchanged = all(sha(Path(p)) == digest for p, digest in inputs.items())
    report = {
        "passed": result.returncode == 0 and unchanged,
        "exit_code": result.returncode,
        "seconds": time.monotonic() - started,
        "source_unchanged": unchanged,
        "checked_theorems": len(axioms),
        "kernel_axioms": axioms,
        "budget_negative_controls": controls,
        "acceptance_negative_controls": acceptance_controls,
        "collision_negative_controls": collision_controls,
        "motion_negative_controls": motion_controls,
        "swept_chain_negative_controls": swept_chain_controls,
        "world_projection_negative_controls": world_projection_controls,
        "swept_pair_negative_controls": swept_pair_controls,
        "projection_layout_negative_controls": projection_layout_controls,
        "swept_scene_negative_controls": swept_scene_controls,
        "collision_pair_negative_controls": collision_pair_controls,
        "collision_scene_negative_controls": collision_scene_controls,
        "motion_certificate_negative_controls": motion_certificate_controls,
        "trust_level": 0,
        "warnings_as_errors": True,
        "dependencies": dependencies,
        "input_sha256": inputs,
        "source": {"path": str(source_path), "sha256": sha(source_path)},
        "log": {"path": str(log_path), "sha256": sha(log_path)},
        "full_core_proof_complete": False,
    }
    (args.build / "proof.json").write_text(json.dumps(report, indent=2) + "\n")
    print(
        f"Lean mathematics: {len(axioms)} checked theorems; passed={report['passed']}"
    )
    if not report["passed"]:
        print(result.stdout)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
