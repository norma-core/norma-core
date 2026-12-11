"""Replay the core's projection arithmetic, including its owned callees."""

import argparse
import hashlib
import json
import os
import re
import shlex
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
CORE = HERE.parent
CROSS_LEMMAS = (
    "simplex_cross_first_component_range",
    "simplex_cross_second_component_range",
)
LEMMAS = (
    "projection_magnitude_scale",
    "projection_signed_sum_size",
    "projection_dot_size",
    "support_norm_square_bound",
    "radial_relative_product_bound",
    "collision_norm_squared_sum_bound",
    "collision_norm_axis_bound",
) + CROSS_LEMMAS
SHAPE_PROJECTION_STRATEGY = HERE / "strategies/shape-projection.c"
SHAPE_PROJECTION = (
    "confirm_projection_gram",
    "project_rotation_column",
    "project_local_box",
    "project_local_cylinder",
    "project_local_vertex",
    "project_local_round_shape",
    "project_local_convex",
    "project_uncertainty_padding",
    "project_local_shape",
    "project_local_components",
    "project_add_uncertainty",
    "map_projection_columns",
    "map_projection_gram_entry",
    "map_projection_gram",
    "map_projection_pose",
    "pack_projection_certificate",
    "confirm_projection_allowance",
    "project_position_upper",
    "shape_projection_upper",
    "sum_anchor_projections",
    "pack_anchor_pair",
    "separating_projection_certified",
)
FUNCTIONS = (
    "choose_triangle",
    "plan_triangle",
    "triangle",
    "simplex_dot_values",
    "tetrahedron_face_is_outside",
    "tetrahedron_outside_face",
    "tetrahedron_reduction",
    "tetrahedron",
    "advance_simplex",
    "probe_collision_direction",
    "insert_support_point",
    "seed_collision_search",
    "step_collision_search",
    "search_collision_direction",
    "decide_collision_pair",
    "shapes_collide_with_budget",
    "nc_shapes_collide",
    *SHAPE_PROJECTION,
    "nc_upper_add",
    "nc_upper_mul",
    "nc_dot",
    "difference_of_products",
    "nc_cross",
    "triple",
    "choose_line",
    "line",
    "append_simplex_point",
    "projection_add_upper",
    "projection_dot_error",
    "projection_dot_upper",
    "support_column_dot",
    "support_box_point",
    "support_radial_offset",
    "support_radial_length",
    "confirm_support_radial_components",
    "support_cylinder_point",
    "confirm_support_spatial_components",
    "support_round_point",
    "support_round_coordinate",
    "support_world_entry",
    "support",
    "shape_valid",
    "subtract",
    "confirm_convex_coordinate_domains",
    "difference_support",
    "confirm_search_operand",
    "collision_contact_epsilon",
    "collision_seed_axis",
    "normalize_collision_axis",
    "normalize_collision_direction",
    "simplex_point_distance",
    "repeats_simplex_point",
    "negate",
    "support_capsule_endpoint",
    "support_local_point",
    "copy3",
    "extend_support_prefix",
    "convex_support_index",
)
SUPPORT_FUNCTIONS = {"extend_support_prefix", "convex_support_index"}
SUPPORT_STRATEGY = HERE / "strategies/convex-support.c"
RADIAL_COMPONENT_STRATEGY = HERE / "strategies/radial-component.c"
SUPPORT_WRAPPER_STRATEGY = HERE / "strategies/support-wrapper.c"
PAIRED_SUPPORT_STRATEGY = HERE / "strategies/paired-support.c"
SHAPE_VALIDATION_STRATEGY = HERE / "strategies/shape-validation.c"
SEARCH_COMPONENT_STRATEGY = HERE / "strategies/search_components.c"
CURVED_SUPPORT_STRATEGY = HERE / "strategies/support-float-components.c"
SIMPLEX_TRIPLE_STRATEGY = HERE / "strategies/simplex-triple.c"
TETRAHEDRON_FACE_STRATEGY = HERE / "strategies/tetrahedron-face.c"
TRIANGLE_STRATEGY = HERE / "strategies/triangle-region.c"
SIMPLEX_SEARCH_STRATEGY = HERE / "strategies/simplex-search.c"
COLLISION_SEARCH_STRATEGY = HERE / "strategies/collision-search.c"
COLLISION_SEARCH = {
    "probe_collision_direction",
    "insert_support_point",
    "seed_collision_search",
    "step_collision_search",
    "search_collision_direction",
    "decide_collision_pair",
    "shapes_collide_with_budget",
    "nc_shapes_collide",
}
TRANSFER_LEMMAS = (
    "search_pose_transfer",
    "search_numeric_transfer",
    "search_vertex_transfer",
    "search_rotation_transfer",
    "search_gram_transfer",
    "search_gram_diagonal",
    "search_gram_off_diagonal",
    "search_bounds_transfer",
    "search_determinant_transfer",
    "search_quality_transfer",
)
# Four parallel goals, each racing up to three provers, starve one another on a machine with
# few cores: on a four-core runner three search goals timed out that pass with two jobs' load.
WIDE_JOBS = "4" if (os.cpu_count() or 1) >= 8 else "2"
SOLVER_SECONDS = {
    "choose_triangle": "4",
    "collision_seed_axis": "45",
    "append_simplex_point": "45",
}
TRIANGLE_FUNCTIONS = {"choose_triangle", "plan_triangle", "triangle"}
TETRAHEDRON_UPDATES = {"tetrahedron_reduction", "tetrahedron"}
SEARCH_COMPONENTS = {
    "confirm_search_operand",
    "collision_contact_epsilon",
    "collision_seed_axis",
    "normalize_collision_axis",
    "normalize_collision_direction",
    "simplex_point_distance",
    "repeats_simplex_point",
    "negate",
}


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(
    args,
    build,
    sources,
    function=None,
    property_name=None,
    property_kind="ensures",
    standalone_lemma=None,
    tactics=True,
):
    build.mkdir()
    raw = build / "goals.json"
    log = build / "run.log"
    include_args = shlex.join([f"-I{CORE / 'include'}", f"-I{CORE / 'src'}"])
    command = [
        args.frama_c,
        f"-cpp-extra-args={include_args}",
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
        SOLVER_SECONDS.get(function, "15"),
        "-wp-par",
        WIDE_JOBS if function in (*COLLISION_SEARCH, *SHAPE_PROJECTION) else "2",
        "-wp-unfold-assigns",
        "2",
        "-wp-split",
        "-wp-cache",
        "none",
        "-wp-session",
        str(build / "wp-session"),
        "-wp-report-json",
        str(raw),
    ]
    provers = "qed,alt-ergo,z3"
    if args.why3_config and function in {
        "nc_dot",
        "difference_of_products",
        "simplex_dot_values",
        "nc_upper_add",
        "nc_upper_mul",
        "collision_contact_epsilon",
        "normalize_collision_axis",
    }:
        provers += ",gappa"
        command.extend(["-wp-why3-extra-config", str(args.why3_config.resolve())])
    if function in SUPPORT_FUNCTIONS:
        command.extend(
            [
                str(SUPPORT_STRATEGY),
                "-wp-strategy",
                "gjk_argmax",
                "-wp-auto-depth",
                "12",
            ]
        )
        provers = "qed,tip"
    if function in {
        "confirm_support_radial_components",
        "confirm_support_spatial_components",
    }:
        command.append(str(RADIAL_COMPONENT_STRATEGY))
        provers += ",tip"
    if function in {"support", "subtract"}:
        command.append(str(SUPPORT_WRAPPER_STRATEGY))
        provers += ",tip"
    if function in {"confirm_convex_coordinate_domains", "difference_support"}:
        command.append(str(PAIRED_SUPPORT_STRATEGY))
        provers += ",tip"
    if function == "shape_valid":
        command.extend(
            [
                str(SHAPE_VALIDATION_STRATEGY),
                "-wp-strategy",
                "shape_validation",
                "-wp-auto-depth",
                "12",
            ]
        )
        provers = "qed,tip"
    if (
        function in SEARCH_COMPONENTS
        or standalone_lemma == "no_simplex_match_prefix_extend"
    ):
        command.append(str(SEARCH_COMPONENT_STRATEGY))
        provers += ",tip,cvc5"
    if function in {
        "support_radial_length",
        "support_round_coordinate",
        "support_round_point",
    }:
        command.append(str(CURVED_SUPPORT_STRATEGY))
        provers += ",tip,cvc5"
    if function in {
        "nc_cross",
        "triple",
        "choose_line",
        "line",
        "copy3",
        "append_simplex_point",
    }:
        command.append(str(SIMPLEX_TRIPLE_STRATEGY))
        provers += ",tip,cvc5"
    if function == "difference_of_products":
        provers += ",cvc5"
    if function in {
        "simplex_dot_values",
        "tetrahedron_face_is_outside",
        "tetrahedron_outside_face",
    }:
        command.append(str(TETRAHEDRON_FACE_STRATEGY))
        provers += ",tip,cvc5"
    if function in TRIANGLE_FUNCTIONS:
        command.extend([str(TRIANGLE_STRATEGY), "-wp-script", "init"])
        provers = "qed,tip,alt-ergo,z3,cvc5"
    if function in TETRAHEDRON_UPDATES:
        command.extend([str(TETRAHEDRON_FACE_STRATEGY), "-wp-script", "init"])
        provers = "qed,tip,alt-ergo,z3,cvc5"
    if function == "advance_simplex":
        command.extend([str(SIMPLEX_SEARCH_STRATEGY), "-wp-script", "init"])
        provers = "qed,tip,alt-ergo,z3,cvc5"
    if function in COLLISION_SEARCH or standalone_lemma in TRANSFER_LEMMAS:
        command.extend(
            [
                str(COLLISION_SEARCH_STRATEGY),
                "-wp-script",
                "init",
                "-wp-strategy",
                "search_default",
                "-wp-auto-depth",
                "40",
                "-wp-auto-width",
                "200",
            ]
        )
        provers = "qed,tip"
    if function in SHAPE_PROJECTION:
        command.extend(
            [
                str(SHAPE_PROJECTION_STRATEGY),
                "-wp-script",
                "init",
                "-wp-strategy",
                "projection_default",
                "-wp-auto-depth",
                "40",
                "-wp-auto-width",
                "200",
            ]
        )
        provers = "qed,tip"
    if not tactics:
        provers = "qed,alt-ergo,z3,cvc5"
    command.extend(["-wp-prover", provers])
    if function:
        command.extend(["-wp-fct", function, "-rte-initialized", function])
    elif standalone_lemma:
        command.extend(["-wp-prop", standalone_lemma])
    else:
        command.extend(["-wp-prop", ",".join(LEMMAS)])
    if property_name:
        command.extend(["-wp-prop", property_name])
    limit = 180
    if function in TRIANGLE_FUNCTIONS:
        limit = 300
    if function in (*COLLISION_SEARCH, *SHAPE_PROJECTION):
        limit = 900
    with log.open("w") as stream:
        try:
            code = subprocess.run(
                command,
                stdout=stream,
                stderr=subprocess.STDOUT,
                timeout=limit,
                check=False,
            ).returncode
        except subprocess.TimeoutExpired:
            code = None
    rows = json.loads(raw.read_text()) if raw.is_file() else []
    selected = (
        {row["function"] for row in rows} == {function}
        if function
        else sorted(row["property"] for row in rows)
        == sorted(f"check_lemma_{name}" for name in LEMMAS)
    )
    if standalone_lemma:
        selected = [row["property"] for row in rows] == [f"lemma_{standalone_lemma}"]
    if property_name:
        selected = selected and {row["property"] for row in rows} == {
            f"{function}_{property_kind}_{property_name}"
        }
    proved = sum(row["passed"] and row["verdict"] == "valid" for row in rows)
    return {
        "passed": code == 0 and bool(rows) and selected and proved == len(rows),
        "goals": len(rows),
        "selected": bool(rows) and selected,
        "proved": proved,
        "command": command,
        "exit_code": code,
        "goals_sha256": sha256(raw) if raw.is_file() else None,
        "unproved": [row["goal"] for row in rows if row["verdict"] != "valid"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--why3-config", type=Path)
    parser.add_argument(
        "--build", type=Path, default=Path("target/ik-c/projection-arithmetic")
    )
    args = parser.parse_args()
    build = args.build.resolve()
    build.mkdir(parents=True, exist_ok=True)
    # nc_motion.c's lemmas are proved by check_motion.py and the lemma gates, and
    # no function here needs them. As hypotheses they reach every goal: the real
    # product bound overlap_product pushed confirm_projection_gram's
    # projection_gram_ready past its budget, so here they are only checked.
    motion = CORE / "src/nc_motion.c"
    scoped_motion = build / "nc_motion.c"
    scoped_motion.write_text(
        re.sub(
            r"(?m)^([ \t]*(?:/\*@\s*)?)(?:check\s+)?lemma\s+(\w+)",
            r"\1check lemma \2",
            motion.read_text(),
        )
    )
    sources = [
        scoped_motion if path == motion else path
        for path in sorted((CORE / "src").glob("*.c"))
    ]
    collision = CORE / "src/nc_collision.c"
    checked_source = build / "projection-lemmas.c"
    text = collision.read_text()
    math_text = (CORE / "src/nc_math.c").read_text()
    lemmas = []
    for name in LEMMAS:
        declaration = f"/*@ lemma {name}:"
        source_text = math_text if name in CROSS_LEMMAS else text
        if source_text.count(declaration) != 1:
            raise ValueError(f"Expected one definition of {name}")
        start = source_text.index(declaration)
        end = source_text.index("*/", start) + len("*/")
        lemmas.append(
            source_text[start:end].replace("/*@ lemma ", "/*@ check lemma ", 1)
        )
    norm_range = re.findall(
        r"(?ms)^/\*@ predicate support_norm_component_range\b.*?^\*/$", text
    )
    if len(norm_range) != 1:
        raise ValueError("Expected one definition of support_norm_component_range")
    checked_source.write_text("\n\n".join([norm_range[0], *lemmas]) + "\n")

    # Keep unrelated matrix and geometry lemmas out of Gappa's float goals.
    header = CORE / "src/nc_internal.h"
    dot_declaration = "double nc_dot(const double a[3], const double b[3])"
    declaration = r"/*@ terminates \true; exits \false; */" + "\n" + dot_declaration
    header_text = header.read_text()
    dot_logic = re.findall(
        r"(?ms)^/\*@ logic double dot_binary64\b.*?^\*/$", header_text
    )
    if len(dot_logic) != 1:
        raise ValueError("Expected one definition of dot_binary64")
    if header_text.count(declaration + ";") != 1:
        raise ValueError("Check the nc_dot declaration and contract before replaying")
    dot_body = re.findall(
        rf"(?ms)^/\*@(?:(?!\*/).)*\*/\n{re.escape(dot_declaration)} \{{\n.*?^\}}",
        math_text,
    )
    if len(dot_body) != 1:
        raise ValueError("Expected one self-contained nc_dot body and contract")
    dot_source = build / "dot-kernel.c"
    dot_source.write_text(
        dot_logic[0] + "\n" + declaration + ";\n\n" + dot_body[0] + "\n"
    )
    products_source = build / "difference-of-products-kernel.c"
    products_start = math_text.index(f"/*@ lemma {CROSS_LEMMAS[0]}:")
    products_body = math_text.index(
        "static double difference_of_products(", products_start
    )
    products_end = math_text.index("\n}", products_body) + 2
    cross_logic = re.findall(
        r"(?ms)^/\*@ logic double cross_binary64_component\b.*?^\*/$",
        header.read_text(),
    )
    if len(cross_logic) != 1:
        raise ValueError("Expected one definition of cross_binary64_component")
    products_source.write_text(
        cross_logic[0] + "\n" + math_text[products_start:products_end] + "\n"
    )
    simplex_dot_source = build / "simplex-dot-kernel.c"
    simplex_dot_start = text.index("/*@ logic real simplex_rounded_dot")
    simplex_dot_body = text.index(
        "static inline double simplex_dot_values(", simplex_dot_start
    )
    simplex_dot_end = text.index("\n}", simplex_dot_body) + 2
    simplex_dot_source.write_text(text[simplex_dot_start:simplex_dot_end] + "\n")
    isolated_sources = {
        "nc_dot": [dot_source],
        "difference_of_products": [products_source],
        "simplex_dot_values": [simplex_dot_source],
    }
    third_product = r"\mul_double(a[2],b[2])"
    if dot_logic[0].count(third_product) != 1:
        raise ValueError("Expected one third product in dot_binary64")
    negative_dot = build / "dot-wrong-component.c"
    negative_dot.write_text(
        dot_source.read_text().replace(third_product, r"\mul_double(a[2],b[1])", 1)
    )
    better_score = (
        "        if (next > value) {\n            /*@ assert better_support_score:"
    )
    if collision.read_text().count(better_score) != 1:
        raise ValueError("Expected one strict support comparison")
    negative_support = build / "convex-support-minimum.c"
    negative_support.write_text(
        collision.read_text().replace(better_score, better_score.replace(">", "<"), 1)
    )
    negative_output = build / "support-missing-output.c"
    start = text.index("static void support(")
    end = text.index("static void difference_support(", start)
    wrapper = text[start:end]
    last_store = "    out[2] = z;"
    if wrapper.count(last_store) != 1:
        raise ValueError("Expected one third-coordinate store in support")
    negative_output.write_text(
        text[:start] + wrapper.replace(last_store, "    out[1] = z;", 1) + text[end:]
    )
    face_branch = "region = plane > 0.0 ? NC_TRIANGLE_FRONT : NC_TRIANGLE_BACK;"
    if text.count(face_branch) != 1:
        raise ValueError("Expected one triangle face classification branch")
    negative_triangle = build / "triangle-reversed-faces.c"
    negative_triangle.write_text(
        text.replace(
            face_branch,
            "region = plane > 0.0 ? NC_TRIANGLE_BACK : NC_TRIANGLE_FRONT;",
            1,
        )
    )
    # Updates keep the newest support point. An exhausted search proposes nothing.
    # Projections include pose uncertainty. Separation needs a negative sum.
    # A pair is clear only with a certificate.
    mutations = {
        "triangle": (
            "triangle_newest_point",
            "        p[1][2] = az;\n        *n = 2;\n    } else",
            "        p[1][2] = bz;\n        *n = 2;\n    } else",
        ),
        "tetrahedron": (
            "tetrahedron_newest_point",
            "    p[2][2] = az;\n    *n = 3;",
            "    p[2][2] = cz;\n    *n = 3;",
        ),
        "search_collision_direction": (
            "direction_search_ready",
            "            return status;\n    }\n    return NC_DIRECTION_INDETERMINATE;",
            "            return status;\n    }\n    return NC_DIRECTION_PROPOSED;",
        ),
    }
    mutations["project_add_uncertainty"] = (
        "final_projection_coverage",
        "    return projection_add_upper(projected, padded);",
        "    return projection_add_upper(projected, 0.0);",
    )
    mutations["separating_projection_certified"] = (
        "negative_anchor_upper",
        "    if (!(projection_sum < 0.0))",
        "    if (!(projection_sum < 1.0))",
    )
    mutations["decide_collision_pair"] = (
        "pair_direction_witness",
        "    if (!certified)",
        "    if (certified < 0)",
    )
    mutants = {}
    for name, (_, original_text, mutated_text) in mutations.items():
        if text.count(original_text) != 1:
            raise ValueError(f"Expected one mutation site in {name}")
        mutants[name] = build / f"{name}-mutant.c"
        mutants[name].write_text(text.replace(original_text, mutated_text, 1))
    inputs = [
        *sources,
        motion,
        SUPPORT_STRATEGY,
        RADIAL_COMPONENT_STRATEGY,
        SUPPORT_WRAPPER_STRATEGY,
        PAIRED_SUPPORT_STRATEGY,
        SHAPE_VALIDATION_STRATEGY,
        SEARCH_COMPONENT_STRATEGY,
        CURVED_SUPPORT_STRATEGY,
        SIMPLEX_TRIPLE_STRATEGY,
        TETRAHEDRON_FACE_STRATEGY,
        TRIANGLE_STRATEGY,
        SIMPLEX_SEARCH_STRATEGY,
        COLLISION_SEARCH_STRATEGY,
        SHAPE_PROJECTION_STRATEGY,
        negative_triangle,
        *mutants.values(),
        negative_support,
        negative_output,
        *sorted((CORE / "src").glob("*.h")),
        *sorted((CORE / "include").glob("*.h")),
        Path(__file__),
        checked_source,
        dot_source,
        products_source,
        simplex_dot_source,
        negative_dot,
    ]
    if args.why3_config:
        inputs.append(args.why3_config.resolve())
    hashes = {str(path): sha256(path) for path in inputs}
    arithmetic = run(args, build / "lemmas", [checked_source])
    shape_frame = run(
        args,
        build / "paired-shape-initialization",
        sources,
        standalone_lemma="paired_shape_initialized_frame",
    )
    repeat_prefix = run(
        args,
        build / "repeated-point-prefix",
        sources,
        standalone_lemma="no_simplex_match_prefix_extend",
    )
    transfers = {
        name: run(args, build / name, sources, standalone_lemma=name)
        for name in TRANSFER_LEMMAS
    }
    transfers_passed = all(result["passed"] for result in transfers.values())
    results = {}
    if (
        arithmetic["passed"]
        and shape_frame["passed"]
        and repeat_prefix["passed"]
        and transfers_passed
    ):
        for name in FUNCTIONS:
            proof_sources = isolated_sources.get(name, sources)
            results[name] = run(args, build / name, proof_sources, function=name)
    negative_result = run(
        args, build / "dot-wrong-component", [negative_dot], "nc_dot", "dot_evaluation"
    )
    negative_rejected = (
        negative_result["exit_code"] == 0
        and negative_result["selected"]
        and negative_result["goals"] == 1
        and negative_result["proved"] == 0
    )
    negative_support_result = run(
        args,
        build / "convex-support-minimum",
        [negative_support if path == collision else path for path in sources],
        "convex_support_index",
        "better_support_score",
        "assert",
    )
    support_control_rejected = (
        negative_support_result["exit_code"] == 0
        and negative_support_result["selected"]
        and negative_support_result["goals"] == 1
        and negative_support_result["proved"] == 0
    )
    negative_output_result = run(
        args,
        build / "support-missing-output",
        [negative_output if path == collision else path for path in sources],
        "support",
        "support_world_result",
        "assert",
    )
    output_control_rejected = (
        negative_output_result["exit_code"] == 0
        and negative_output_result["selected"]
        and negative_output_result["goals"] == 1
        and negative_output_result["proved"] == 0
    )
    negative_triangle_result = run(
        args,
        build / "triangle-reversed-faces",
        [negative_triangle if path == collision else path for path in sources],
        "choose_triangle",
        "triangle_region_evaluated",
    )
    triangle_control_rejected = (
        negative_triangle_result["exit_code"] == 0
        and negative_triangle_result["selected"]
        and bool(negative_triangle_result["unproved"])
    )
    # Tactic search is slow on false goals. Use only the solvers, and require the
    # unchanged source to pass with the same settings.
    mutation_controls = {}
    for name, mutated in mutants.items():
        original, mutant = (
            run(
                args,
                build / f"{name}-{label}",
                [path if source == collision else source for source in sources],
                name,
                mutations[name][0],
                "assert"
                if name in ("separating_projection_certified", "decide_collision_pair")
                else "ensures",
                tactics=False,
            )
            for label, path in (("original", collision), ("mutated", mutated))
        )
        rejected = (
            original["passed"]
            and mutant["exit_code"] == 0
            and mutant["selected"]
            and bool(mutant["unproved"])
        )
        mutation_controls[name] = {
            "rejected": rejected,
            "original": original,
            "mutant": mutant,
        }
    unchanged = all(sha256(Path(path)) == digest for path, digest in hashes.items())
    passed = (
        unchanged
        and negative_rejected
        and support_control_rejected
        and output_control_rejected
        and triangle_control_rejected
        and all(control["rejected"] for control in mutation_controls.values())
        and arithmetic["passed"]
        and shape_frame["passed"]
        and repeat_prefix["passed"]
        and transfers_passed
        and set(results) == set(FUNCTIONS)
        and all(result["passed"] for result in results.values())
    )
    report = {
        "passed": passed,
        "scope": __doc__,
        "whole_core_proof": False,
        "lemmas": arithmetic,
        "paired_shape_initialization": shape_frame,
        "repeated_point_prefix": repeat_prefix,
        "standalone_lemmas": transfers,
        "functions": results,
        "dot_wrong_component": {"rejected": negative_rejected, **negative_result},
        "convex_support_minimum": {
            "rejected": support_control_rejected,
            **negative_support_result,
        },
        "support_missing_output": {
            "rejected": output_control_rejected,
            **negative_output_result,
        },
        "triangle_reversed_faces": {
            "rejected": triangle_control_rejected,
            **negative_triangle_result,
        },
        "mutation_controls": mutation_controls,
        "input_sha256": hashes,
        "assumptions": [
            "Stock Frama-C binary64 and fabs models",
            "Round-to-nearest ties-to-even and contraction disabled",
            "Callers establish the initialization, memory and operand bounds",
        ],
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"passed": passed, "proof_report": str(build / "report.json")}))
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
