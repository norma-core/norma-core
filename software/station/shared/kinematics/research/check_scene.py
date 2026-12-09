"""Replay the proof that a clear scene check certifies every listed pair.

The proof uses the contracts of its callees. check_projection_arithmetic.py
replays shapes_collide_with_budget. The proofs of nc_fk and
nc_geometry_pose_budget are recorded local runs on earlier sources and are not
replayed by any check.
"""

import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
CORE = HERE.parent
SCENE = (HERE / "strategies/scene-check.c", "scene_default")
POSE = (HERE / "strategies/shape-transform.c", "shape_pose_core")
FUNCTIONS = {
    "shape_pose": POSE,
    "place_scene_shape": SCENE,
    "check_scene_pair": SCENE,
    "check_scene_pairs": SCENE,
    "place_scene_links": SCENE,
    "check_placed_scene": SCENE,
    "nc_scene_check": SCENE,
}
FIRST_LEMMA_BLOCK = "/*@ axiomatic SceneTransfer {"
# Each mutation must leave the named property unproved.
CONTROLS = {
    "ignored_hit": (
        "check_scene_pairs",
        "loop_pair_clear",
        "if (status != NC_COLLISION_CLEAR) {",
        "if (status == NC_COLLISION_INVALID) {",
    ),
    "previous_link_budget": (
        "place_scene_shape",
        "placement_traced",
        "(uint32_t)s->link + 1u, &s->local",
        "(uint32_t)s->link, &s->local",
    ),
    "second_shape_unchecked": (
        "check_scene_pairs",
        "loop_shapes_valid",
        "check_scene_pair(m, first, second, q, w, g)",
        "check_scene_pair(m, first, first, q, w, g)",
    ),
    "dropped_second_allowance": (
        "check_scene_pair",
        "pair_second_traced",
        "    b_position = g->simplex[0][1];\n",
        "    b_position = g->simplex[0][1];\n    b_rotation = 0.0;\n",
    ),
}


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(args, build, sources, strategy, function=None, properties=()):
    build.mkdir()
    raw = build / "goals.json"
    log = build / "run.log"
    path, entry = strategy
    command = [
        args.frama_c,
        f"-cpp-extra-args=-I{CORE / 'include'} -I{CORE / 'src'}",
        *map(str, sources),
        "-generated-spec-mode",
        "safe",
        "-wp",
        "-wp-model",
        "Typed+float",
        "-wp-check-memory-model",
        "-wp-no-filter-init",
        "-wp-rte",
        "-warn-special-float",
        "non-finite",
        "-warn-unsigned-overflow",
        "-wp-timeout",
        "15",
        "-wp-par",
        str(args.jobs),
        "-wp-unfold-assigns",
        "2",
        "-wp-split",
        "-wp-cache",
        "none",
        "-wp-session",
        str(build / "session"),
        "-wp-report-json",
        str(raw),
        str(path),
        "-wp-script",
        "init",
        "-wp-strategy",
        entry,
        "-wp-auto-depth",
        "40",
        "-wp-auto-width",
        "200",
        "-wp-prover",
        "qed,tip",
    ]
    if function:
        command.extend(["-wp-fct", function, "-rte-initialized", function])
    if properties:
        command.extend(["-wp-prop", ",".join(properties)])
    with log.open("w") as stream:
        try:
            code = subprocess.run(
                command,
                check=False,
                stdout=stream,
                stderr=subprocess.STDOUT,
                timeout=1200,
            ).returncode
        except subprocess.TimeoutExpired:
            code = None
    rows = json.loads(raw.read_text()) if raw.is_file() else []
    if function:
        selected = {row["function"] for row in rows} == {function}
    else:
        selected = sorted(row["property"] for row in rows) == sorted(
            f"lemma_{name}" for name in properties
        )
    proved = sum(row["passed"] and row["verdict"] == "valid" for row in rows)
    return {
        "passed": code == 0 and bool(rows) and selected and proved == len(rows),
        "exit_code": code,
        "selected": bool(rows) and selected,
        "goals": len(rows),
        "proved": proved,
        "unproved": [row["goal"] for row in rows if row["verdict"] != "valid"],
        "command": command,
        "log_sha256": sha256(log),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--build", type=Path, default=Path("target/ik-c/scene-check"))
    args = parser.parse_args()
    build = args.build.resolve()
    build.mkdir(parents=True)
    sources = sorted((CORE / "src").glob("*.c"))
    collision = CORE / "src/nc_collision.c"
    text = collision.read_text()
    if text.count(FIRST_LEMMA_BLOCK) != 1:
        raise ValueError("Expected one SceneTransfer block")
    scene = text[text.index(FIRST_LEMMA_BLOCK) :]
    if re.search(r"\baxiom\b|\badmit\b", scene):
        raise ValueError("Unexpected assumption in the scene proof")
    lemmas = re.findall(r"\blemma (\w+)", scene)
    inputs = [
        Path(__file__).resolve(),
        *sources,
        *sorted((CORE / "src").glob("*.h")),
        *sorted((CORE / "include").glob("*.h")),
        *sorted((HERE / "strategies").glob("*.c")),
    ]
    before = {str(path): sha256(path) for path in inputs}

    results = {"lemmas": run(args, build / "lemmas", sources, SCENE, properties=lemmas)}
    for name, strategy in FUNCTIONS.items():
        results[name] = run(args, build / name, sources, strategy, name)
        print(name, results[name]["proved"], "of", results[name]["goals"], flush=True)

    controls = {}
    for name, (function, prop, original, replacement) in CONTROLS.items():
        if scene.count(original) != 1:
            raise ValueError("Expected one mutation site: " + name)
        mutant = build / f"{name}.c"
        mutant.write_text(text.replace(original, replacement))
        result = run(
            args,
            build / name,
            [mutant if path == collision else path for path in sources],
            SCENE,
            function,
            [prop],
        )
        result["rejected"] = (
            result["exit_code"] == 0
            and result["selected"]
            and result["proved"] < result["goals"]
        )
        controls[name] = result
        print(name, "rejected" if result["rejected"] else "ACCEPTED", flush=True)

    unchanged = before == {str(path): sha256(path) for path in inputs}
    passed = (
        unchanged
        and all(result["passed"] for result in results.values())
        and all(result["rejected"] for result in controls.values())
    )
    report = {
        "passed": passed,
        "scope": __doc__,
        "whole_core_proof": False,
        "source_unchanged": unchanged,
        "results": results,
        "negative_controls": controls,
        "input_sha256": before,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    goals = sum(result["goals"] for result in results.values())
    proved = sum(result["proved"] for result in results.values())
    print(f"Scene proof: {proved} of {goals} goals; passed={passed}")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
