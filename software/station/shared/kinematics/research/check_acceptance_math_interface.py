"""Check the exact C/Lean acceptance witness correspondence; not an execution proof."""

import re
from pathlib import Path


def require(condition, message):
    if not condition:
        raise ValueError(message)


def compact(text):
    return re.sub("\\s+", "", text)


EXPECTED_RESULT = """
      r.status == NC_IK_CONVERGED &&
      (\\forall integer j; 0 <= j < m->count ==>
        \\is_finite(r.q[j]) && m->joints[j].lower <= r.q[j] <= m->joints[j].upper) &&
      \\is_finite(r.position_error) && 0 <= r.position_error <= o->position_tolerance &&
      \\is_finite(r.angle_error) && 0 <= r.angle_error &&
      (o->position_only == 0 ==> r.angle_error <= o->angle_tolerance) &&
      solve_converged_held(m,r,target)
"""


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


# The by-value witness that solve_converged_result exports, and the C
# validator facts that acceptance_converged_bounds takes as hypotheses.
EXPECTED_LINKS_PREFIX = r"""
\forall integer j; 0 <= j < n ==>
  (j == 0 ? fk_trace_initial_step(m->joints[j].origin,m->joints[j].kind,
    (real)m->joints[j].axis[0],(real)m->joints[j].axis[1],(real)m->joints[j].axis[2],
    (real)q[j],l.links[j]) :
    fk_trace_step(l.links[j-1],m->joints[j].origin,m->joints[j].kind,
    (real)m->joints[j].axis[0],(real)m->joints[j].axis[1],(real)m->joints[j].axis[2],
    (real)q[j],l.links[j]))"""
EXPECTED_LEAN_PREFIX = """
∀ j < count, if j=0 then
  TraceInitialStep reduced libmS libmC (origins j) (kinds j) (axes j) (q j) (links j)
else TraceStep reduced libmS libmC (links (j-1)) (origins j) (kinds j) (axes j) (q j) (links j)"""
EXPECTED_CONVERGED = r"""
\exists nc_ik_workspace l; \exists nc_pose actual; \exists real cr,cp,tr,chord;
  fk_links_prefix(m,q,l,m->count) && fk_trace_compose(l.links[m->count-1],m->tip,actual) &&
  acceptance_result_value(m,q,target,actual,cr,cp,tr,chord,position,angle)"""
EXPECTED_LEAN_CONVERGED = """
∃ (links : ℕ → CPose) (actual : CPose) (cr cp tr chord : ℝ),
  TracePrefix reduced libmS libmC count origins links kinds axes q ∧
  TraceCompose (links (count-1)) tip actual ∧
  ResultTrace count origins kinds q tip target actual cr cp tr chord position angle"""
EXPECTED_AXIS = r"\abs((real)j->axis[0]*j->axis[0]+(real)j->axis[1]*j->axis[1]+(real)j->axis[2]*j->axis[2]-1.0) <= 1.00000001e-6"
EXPECTED_LEAN_AXIS = "|a 0*a 0+a 1*a 1+a 2*a 2-1| ≤ 100000001/100000000000000"
EXPECTED_DETERMINANT = r"""
(real)p->r[0]*((real)p->r[4]*p->r[8]-(real)p->r[5]*p->r[7]) +
(real)p->r[1]*((real)p->r[5]*p->r[6]-(real)p->r[3]*p->r[8]) +
(real)p->r[2]*((real)p->r[3]*p->r[7]-(real)p->r[4]*p->r[6])"""
EXPECTED_LEAN_DETERMINANT = (
    "r 0*(r 4*r 8-r 5*r 7) + r 1*(r 5*r 6-r 3*r 8) + r 2*(r 3*r 7-r 4*r 6)"
)
EXPECTED_THEOREM = """
    (hcount : 1 ≤ count)
    (haxis : ∀ j < count, AxisQuality (axes j))
    (horigin : ∀ j < count, 0 < CPoseDeterminant (origins j).r)
    (htip : 0 < CPoseDeterminant tip.r)
    (htarget : 0 < CPoseDeterminant target.r)
    (h : ConvergedTrace reduced libmS libmC count origins kinds axes q tip target
      position angle) :"""
EXPECTED_QUALITY = (
    "model_quality{L}(nc_model *m) = 1 <= m->count <= 16 && pose_quality(&m->tip) &&",
    "pose_quality{L}(nc_pose *p) = pose_bounded(p) &&",
    "pose_determinant(p) > 0.0;",
    "predicate joint_quality{L}(nc_joint *j) = pose_quality(&j->origin) &&",
)


def check_converged(header, c, lean):
    require(
        compact(c_body(header, "fk_links_prefix")) == compact(EXPECTED_LINKS_PREFIX),
        "fk_links_prefix",
    )
    require(
        compact(lean_body(lean, "TracePrefix")) == compact(EXPECTED_LEAN_PREFIX),
        "TracePrefix",
    )
    require(
        compact(c_body(header, "solve_converged_trace")) == compact(EXPECTED_CONVERGED),
        "solve_converged_trace",
    )
    require(
        compact(lean_body(lean, "ConvergedTrace")) == compact(EXPECTED_LEAN_CONVERGED),
        "ConvergedTrace",
    )
    # The value forms repeat the pointer forms with the endpoint as a value.
    for value, pointer, source in [
        ("acceptance_position_value", "acceptance_position_square", header),
        ("acceptance_rotation_value", "acceptance_rotation_square", c),
    ]:
        expected = c_body(source, pointer, "logic real").replace("a->", "a.")
        require(
            compact(c_body(header, value, "logic real")) == compact(expected), value
        )
    require(
        compact(c_body(header, "acceptance_target_value"))
        == compact(c_body(c, "acceptance_target_bound")),
        "acceptance_target_value",
    )
    expected = c_body(c, "acceptance_result_trace")
    for old, new in [
        ("acceptance_target_bound(", "acceptance_target_value("),
        ("acceptance_position_square(", "acceptance_position_value("),
        ("acceptance_rotation_square(", "acceptance_rotation_value("),
    ]:
        require(expected.count(old) == 1, old)
        expected = expected.replace(old, new)
    require(
        compact(c_body(header, "acceptance_result_value")) == compact(expected),
        "acceptance_result_value",
    )
    require(
        compact("nc_pose *target, nc_pose actual, real chain_rotation")
        in compact(header),
        "acceptance_result_value",
    )
    require(
        compact(c_body(header, "joint_quality")).count(compact(EXPECTED_AXIS)) == 1,
        "joint_quality",
    )
    require(
        compact(lean_body(lean, "AxisQuality")) == compact(EXPECTED_LEAN_AXIS),
        "AxisQuality",
    )
    require(
        compact(c_body(header, "pose_determinant", "logic real"))
        == compact(EXPECTED_DETERMINANT),
        "pose_determinant",
    )
    require(
        compact(lean_body(lean, "CPoseDeterminant"))
        == compact(EXPECTED_LEAN_DETERMINANT),
        "CPoseDeterminant",
    )
    for text in EXPECTED_QUALITY:
        require(compact(header).count(compact(text)) == 1, text)
    require(
        compact(lean).count(
            compact("theorem acceptance_converged_bounds") + "(reducedlibmSlibmC:ℝ→ℝ)"
        )
        == 1
        and compact(lean).count(compact(EXPECTED_THEOREM)) == 1,
        "acceptance_converged_bounds",
    )
    return {
        "by_value_links": True,
        "by_value_endpoint": True,
        "value_forms_match_pointer_forms": True,
        "validator_hypotheses": ["model_quality", "joint_quality", "pose_quality"],
    }


def inductive_text(text, name):
    matches = re.findall("inductive " + name + "\\{L\\}.*?\\n    \\}", text, re.DOTALL)
    require(len(matches) == 1, name)
    return matches[0]


def check_held(header):
    """The by-value result forms repeat the pointer forms with q[j] as r.q[j]."""
    chain = inductive_text(header, "budget_trace_chain")
    for old, new in [
        ("budget_trace_chain", "budget_result_chain"),
        ("budget_trace_empty", "budget_result_empty"),
        ("budget_trace_append", "budget_result_append"),
        ("double *q", "nc_ik_result r"),
        ("(model,q,", "(model,r,"),
        ("(real)q[n]", "(real)r.q[n]"),
    ]:
        require(old in chain, old)
        chain = chain.replace(old, new)
    require(
        compact(inductive_text(header, "budget_result_chain")) == compact(chain),
        "budget_result_chain",
    )
    complete = c_body(header, "budget_trace_complete")
    old = "budget_trace_chain(model,q,n,prefix)"
    require(complete.count(old) == 1, old)
    require(
        compact(c_body(header, "budget_result_complete"))
        == compact(complete.replace(old, "budget_result_chain(model,r,n,prefix)")),
        "budget_result_complete",
    )
    value = c_body(header, "acceptance_result_value")
    old = "budget_trace_complete{L}(model,q,"
    require(value.count(old) == 1, old)
    require(
        compact(c_body(header, "acceptance_result_held"))
        == compact(value.replace(old, "budget_result_complete{L}(model,r,")),
        "acceptance_result_held",
    )
    links = c_body(header, "fk_links_prefix")
    require(links.count("(real)q[j]") == 2, "fk_links_prefix q")
    require(
        compact(c_body(header, "fk_links_result"))
        == compact(links.replace("(real)q[j]", "(real)r.q[j]")),
        "fk_links_result",
    )
    trace = c_body(header, "solve_converged_trace")
    for old, new in [
        ("fk_links_prefix(m,q,l,", "fk_links_result(m,r,l,"),
        (
            "acceptance_result_value(m,q,target,actual,cr,cp,tr,chord,position,angle)",
            (
                "acceptance_result_held(m,r,target,actual,cr,cp,tr,chord,"
                "r.position_error,r.angle_error)"
            ),
        ),
    ]:
        require(trace.count(old) == 1, old)
        trace = trace.replace(old, new)
    require(
        compact(c_body(header, "solve_converged_held")) == compact(trace),
        "solve_converged_held",
    )
    require(
        compact(c_body(header, "solve_converged_result")) == compact(EXPECTED_RESULT),
        "solve_converged_result",
    )
    return {"held_forms_match_pointer_forms": True}


def run(core, math):
    header = (core / "src/nc_internal.h").read_text()
    c = (core / "src/nc_acceptance.c").read_text()
    # TracePrefix is defined with the FK trace; both files are one Lean source.
    lean = (math / "AcceptanceTrace.lean").read_text() + "\n\n"
    lean += (math / "FKTrace.lean").read_text()
    facts = check_sources(header, c, lean)
    facts["converged"] = check_converged(header, c, lean)
    facts["held"] = check_held(header)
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
        (
            "converged_without_links",
            "header",
            "fk_links_prefix(m,q,l,m->count) && fk_trace_compose(l.links[m->count-1],m->tip,actual) &&",
            "fk_trace_compose(l.links[m->count-1],m->tip,actual) &&",
        ),
        (
            "converged_wrong_link",
            "header",
            "fk_trace_compose(l.links[m->count-1],m->tip,actual)",
            "fk_trace_compose(l.links[m->count-2],m->tip,actual)",
        ),
        (
            "value_position_without_chain_budget",
            "header",
            "acceptance_position_value(actual,target) <=\n        (position-chain_position)*(position-chain_position)",
            "acceptance_position_value(actual,target) <=\n        position*position",
        ),
        (
            "value_rotation_wrong_entry",
            "header",
            "((real)a.r[8]-t->r[8])*((real)a.r[8]-t->r[8])",
            "((real)a.r[7]-t->r[7])*((real)a.r[8]-t->r[8])",
        ),
        (
            "value_prefix_previous_link",
            "header",
            "fk_trace_step(l.links[j-1],",
            "fk_trace_step(l.links[j],",
        ),
        (
            "held_links_wrong_entry",
            "header",
            "(real)r.q[j]",
            "(real)r.q[0]",
        ),
        (
            "held_chain_wrong_entry",
            "header",
            "(real)r.q[n]",
            "(real)r.q[0]",
        ),
        (
            "held_budget_short_chain",
            "header",
            "budget_result_complete{L}(model,r,model->count,",
            "budget_result_complete{L}(model,r,model->count-1,",
        ),
        (
            "held_errors_swapped",
            "header",
            "r.position_error,r.angle_error);",
            "r.angle_error,r.position_error);",
        ),
        (
            "result_without_held",
            "header",
            "(o->position_only == 0 ==> r.angle_error <= o->angle_tolerance) &&\n      solve_converged_held(m,r,target);",
            "(o->position_only == 0 ==> r.angle_error <= o->angle_tolerance);",
        ),
        (
            "lean_converged_without_compose",
            "lean",
            "    TraceCompose (links (count-1)) tip actual ∧\n",
            "",
        ),
        (
            "lean_axis_loose",
            "lean",
            "≤ 100000001/100000000000000",
            "≤ 1000000001/100000000000000",
        ),
        (
            "lean_determinant_sign",
            "lean",
            "+ r 1*(r 5*r 6-r 3*r 8)",
            "- r 1*(r 5*r 6-r 3*r 8)",
        ),
        (
            "lean_theorem_unconditioned_target",
            "lean",
            "    (htarget : 0 < CPoseDeterminant target.r)\n",
            "",
        ),
    ]
    for name, which, old, new in mutations:
        text = {"header": header, "c": c, "lean": lean}[which]
        require(old in text, name)
        changed = text.replace(old, new)
        files = {"header": header, "c": c, "lean": lean, which: changed}
        try:
            check_sources(files["header"], files["c"], files["lean"])
            check_converged(files["header"], files["c"], files["lean"])
            check_held(files["header"])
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
    parser.add_argument("--core", type=Path, default=here.parent)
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
        math / "FKTrace.lean",
    ]
    report["input_sha256"] = {
        str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths
    }
    build.mkdir(parents=True)
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({k: report[k] for k in ["passed", "facts", "negative_controls"]}))


if __name__ == "__main__":
    main()
