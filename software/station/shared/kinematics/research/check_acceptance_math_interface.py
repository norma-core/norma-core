"""Check the exact C/Lean acceptance witness correspondence; not an execution proof."""

import re
from pathlib import Path


def require(condition, message):
    if not condition:
        raise ValueError(message)


def compact(text):
    return re.sub("\\s+", "", text)


def c_body(text, name, kind="predicate"):
    pattern = (
        "\\b"
        + kind
        + "\\s+"
        + name
        + "\\{L\\}\\([^)]*\\)\\s*=\\s*(.*?);\\s*(?=\\*/|predicate\\b|logic\\b)"
    )
    matches = re.findall(pattern, text, re.DOTALL)
    require(len(matches) == 1, name)
    return matches[0]


def lean_body(text, name):
    matches = re.findall(
        "^def " + name + "\\b.*?:=\\s*(.*?)(?=\\n\\n|\\Z)",
        text,
        re.DOTALL | re.MULTILINE,
    )
    require(len(matches) == 1, name)
    return matches[0]


def check_sources(header, c, lean):
    for name, field, size, lname in [
        ("acceptance_position_square", "p", 3, "PositionSquare"),
        ("acceptance_rotation_square", "r", 9, "RotationSquare"),
    ]:
        source = header if field == "p" else c
        actual = c_body(source, name, "logic real")
        expected = " + ".join(
            f"((real)a->{field}[{k}]-t->{field}[{k}])*((real)a->{field}[{k}]-t->{field}[{k}])"
            for k in range(size)
        )
        require(compact(actual) == compact(expected), name)
        translated = expected.replace("(real)", "")
        translated = re.sub("([at])->([rp])\\[(\\d+)\\]", "\\1.\\2 \\3", translated)
        require(compact(lean_body(lean, lname)) == compact(translated), lname)
    expected_row = "(real)p->r[3*i]*p->r[3*j] + (real)p->r[3*i+1]*p->r[3*j+1] + (real)p->r[3*i+2]*p->r[3*j+2]"
    require(
        compact(c_body(header, "acceptance_row_inner", "logic real"))
        == compact(expected_row),
        "Acceptance representation differs",
    )
    expected_target = "\\forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==> 4*\\abs(acceptance_row_inner(p,i,j)-(i==j ? 1 : 0)) <= bound"
    require(
        compact(c_body(c, "acceptance_target_bound")) == compact(expected_target),
        "Acceptance representation differs",
    )
    expected_lean_target = "∀ i j : Fin 3, 4*|rowMajor p.r i 0*rowMajor p.r j 0+rowMajor p.r i 1*rowMajor p.r j 1+rowMajor p.r i 2*rowMajor p.r j 2-(if i=j then 1 else 0)| ≤ bound"
    require(
        compact(lean_body(lean, "TargetBound")) == compact(expected_lean_target),
        "Acceptance representation differs",
    )
    body = c_body(c, "acceptance_result_trace")
    # Check real-valued C division before normalizing the literals. Integer
    # division must not silently match the intended exact rational constants.
    for numerator, denominator in [
        ("6369051672525773", "9007199254740992"),
        ("3002399751580331", "72057594037927936"),
        ("3537118876014221", "1125899906842624"),
    ]:
        require(
            compact(body).count(numerator + ".0/" + denominator + ".0") == 1,
            "Acceptance representation differs",
        )
    translated = body
    for old, new in [
        ("chain_rotation", "cr"),
        ("chain_position", "cp"),
        ("target_rotation", "tr"),
    ]:
        translated = re.sub("\\b" + old + "\\b", new, translated)
    replacements = {
        "budget_trace_complete{L}(model,q,model->count,&model->tip,cr,cp)": "BudgetComplete count origins kinds q (count : ℤ) tip cr cp",
        "acceptance_target_bound(target,tr)": "TargetBound target tr",
        "acceptance_position_square(actual,target)": "PositionSquare actual target",
        "acceptance_rotation_square(actual,target)": "RotationSquare actual target",
    }
    # Keep state labels, the complete chain length, and the final tip explicit.
    translated = re.sub("\\s+", " ", translated)
    for old, new in replacements.items():
        require(translated.count(old) == 1, old)
        translated = translated.replace(old, new)
    translated = translated.replace("chord > 2", "2 < chord").replace("==>", "→")
    translated = translated.replace("&&", "∧").replace("<=", "≤").replace("==", "=")
    translated = re.sub("\\b(\\d+)\\.0\\b", "\\1", translated)
    require(
        compact(lean_body(lean, "ResultTrace")) == compact(translated), "ResultTrace"
    )
    expected_post = "ensures acceptance_trace_certificate: \\result == 1 ==>\n        \\exists real cr,cp,tr,ch;\n          acceptance_result_trace{Pre}((nc_model*)model,(double*)q,(nc_pose*)target,(nc_pose*)actual,\n            cr,cp,tr,ch,(real)*position,(real)*angle);"
    require(
        compact(c).count(compact(expected_post)) == 1,
        "Acceptance representation differs",
    )
    return {
        "scalar_terms": 12,
        "target_rows": 9,
        "pre_state_inputs": True,
        "current_returned_outputs": True,
        "same_full_chain_and_tip": True,
        "exact_represented_angle_constants": True,
    }


def run(core, math):
    header = (core / "src/nc_internal.h").read_text()
    c = (core / "src/nc_acceptance.c").read_text()
    lean = (math / "AcceptanceTrace.lean").read_text()
    facts = check_sources(header, c, lean)
    controls = {}
    mutations = [
        (
            "missing_position_budget",
            "c",
            "(position-chain_position)*(position-chain_position)",
            "position*position",
        ),
        (
            "missing_target_rotation_budget",
            "c",
            "(chord-chain_rotation-target_rotation)*(chord-chain_rotation-target_rotation)",
            "(chord-chain_rotation)*(chord-chain_rotation)",
        ),
        (
            "incorrect_chain_count",
            "c",
            "budget_trace_complete{L}(model,q,model->count,&model->tip,chain_rotation,chain_position)",
            "budget_trace_complete{L}(model,q,model->count-1,&model->tip,chain_rotation,chain_position)",
        ),
        (
            "current_inputs_in_post",
            "c",
            "acceptance_result_trace{Pre}((nc_model*)model,(double*)q,(nc_pose*)target,(nc_pose*)actual,\n            cr,cp,tr,ch,",
            "acceptance_result_trace{Here}((nc_model*)model,(double*)q,(nc_pose*)target,(nc_pose*)actual,\n            cr,cp,tr,ch,",
        ),
        (
            "integer_angle_division",
            "c",
            "6369051672525773.0/9007199254740992.0",
            "6369051672525773/9007199254740992",
        ),
        (
            "wrong_position_component",
            "lean",
            "(a.p 2-t.p 2)*(a.p 2-t.p 2)",
            "(a.p 1-t.p 1)*(a.p 1-t.p 1)",
        ),
        (
            "wrong_target_gram_factor",
            "lean",
            "∀ i j : Fin 3, 4*|",
            "∀ i j : Fin 3, 3*|",
        ),
        (
            "wrong_large_angle_condition",
            "lean",
            "(2 < chord → angle =",
            "(2 ≤ chord → angle =",
        ),
    ]
    for name, which, old, new in mutations:
        text = c if which == "c" else lean
        require(old in text, name)
        changed = text.replace(old, new)
        try:
            check_sources(
                header,
                changed if which == "c" else c,
                changed if which == "lean" else lean,
            )
        except ValueError:
            controls[name] = True
        else:
            raise ValueError("Mutation was not rejected: " + name)
    return {
        "passed": True,
        "facts": facts,
        "negative_controls": controls,
        "scope": __doc__,
        "proves_c_execution": False,
        "proves_mathematics": False,
    }


def main():
    import argparse
    import hashlib
    import json

    here = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core", type=Path, default=here / "candidate")
    parser.add_argument("--math", type=Path, default=here / "math")
    parser.add_argument(
        "--build",
        type=Path,
        default=here.parents[4] / "target/ik-c/research-acceptance-interface",
    )
    args = parser.parse_args()
    build = args.build.resolve()
    require(not build.exists(), "Use a fresh --build directory")
    core, math = args.core.resolve(), args.math.resolve()
    report = run(core, math)
    paths = [
        Path(__file__).resolve(),
        core / "src/nc_internal.h",
        core / "src/nc_acceptance.c",
        math / "AcceptanceTrace.lean",
    ]
    report["input_sha256"] = {
        str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths
    }
    build.mkdir(parents=True)
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({k: report[k] for k in ["passed", "facts", "negative_controls"]}))


if __name__ == "__main__":
    main()
