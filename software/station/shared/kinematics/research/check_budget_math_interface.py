"""Check the budget trace's C/Lean representation and constructor correspondence.

This binds exact scalar arithmetic and structured quantifiers to named checked
Lean definitions. It does not discharge collision/solver caller preconditions.
"""

import argparse
import copy
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path


def compact(s):
    return re.sub(r"\s+", "", s)


def cbody(source, name):
    match = re.search(
        r"predicate\s+"
        + name
        + r"(?:\{L\})?\([^)]*\)\s*=\s*(.*?);\s*(?=predicate|\*/)",
        source,
        re.DOTALL,
    )
    if not match:
        raise ValueError("Missing C predicate " + name)
    return match[1]


def lean_body(source, name):
    match = re.search(
        r"^def "
        + name
        + r"\b.*? :=\n(.*?)(?=\n(?:def |inductive |lemma |theorem |/--|end NormaFKTrace))",
        source,
        re.DOTALL | re.MULTILINE,
    )
    if not match:
        raise ValueError("Missing Lean predicate " + name)
    return match[1]


def scalar(s):
    s = (
        s.replace("(real)", "")
        .replace("70368744177664.0", "70368744177664")
        .replace("1099511627776.0", "1099511627776")
    )
    s = s.replace("1e-301", "1/10^301")
    s = re.sub(r"\\abs\(([^()]*)\)", r"|\1|", s)
    s = re.sub(r"pose->p\[(\d+)\]", r"pose.p \1", s)
    s = s.replace("&&", "∧").replace("<=", "≤").replace("==", "=")
    s = re.sub(
        r"budget_trace_step\(([^()]*)\)",
        lambda m: "BudgetStep " + " ".join(m[1].split(",")),
        s,
    )
    return s


C_STRUCTURED = {
    "budget_trace_origin": r"""\exists real r,t;
        0 <= r && 0 <= t &&
        (\forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
          4*\abs(acceptance_row_inner(pose,i,j)-(i==j ? 1 : 0)) <= r) &&
        \abs((real)pose->p[0])+\abs((real)pose->p[1])+\abs((real)pose->p[2]) <= t &&
        budget_trace_step(before,r,0,t,after)""",
    "budget_trace_motion": r"""kind == 1 ? (\exists real p;
        (1/70368744177664.0)*\abs(q)+1e-301 <= p &&
        budget_trace_step(before,0,p,\abs(q),after)) :
        budget_trace_step(before,1/1099511627776.0,0,0,after)""",
    "budget_trace_complete": r"""\exists pose_budget prefix,finished;
        budget_trace_chain(model,q,n,prefix) &&
        budget_trace_origin(local,prefix,finished) &&
        rotation == (real)finished.rotation && position == (real)finished.position""",
}
LEAN_STRUCTURED = {
    "BudgetOriginStep": """∃ r t : ℝ, 0 ≤ r ∧ 0 ≤ t ∧
    (∀ i j : Fin 3, 4*|rowMajor pose.r i 0*rowMajor pose.r j 0+
      rowMajor pose.r i 1*rowMajor pose.r j 1+rowMajor pose.r i 2*rowMajor pose.r j 2-
      (if i=j then 1 else 0)| ≤ r) ∧
    |pose.p 0|+|pose.p 1|+|pose.p 2| ≤ t ∧ BudgetStep before r 0 t after""",
    "BudgetMotionStep": """if kind = 1 then ∃ p : ℝ, (1/70368744177664)*|q|+1/10^301 ≤ p ∧
    BudgetStep before 0 p |q| after
  else BudgetStep before (1/1099511627776) 0 0 after""",
    "BudgetComplete": """∃ prefixBudget finished : ChainBudget,
    BudgetTrace count origins kinds q n prefixBudget ∧
    BudgetOriginStep offsetPose prefixBudget finished ∧
    rotation = finished.rotation ∧ position = finished.position""",
}
LEAN_CONSTRUCTORS = """inductive BudgetTrace (count : ℕ) (origins : ℕ → CPose)
    (kinds : ℕ → ℤ) (q : ℕ → ℝ) : ℤ → ChainBudget → Prop
  | empty (last : ChainBudget)
      (hr : last.rotation = 0) (hp : last.position = 0) (ht : last.travel = 0) :
      BudgetTrace count origins kinds q 0 last
  | append (n : ℤ) (before middle after : ChainBudget)
      (hn : 0 ≤ n) (hcount : n < (count : ℤ)) (hcapacity : n < 16)
      (previous : BudgetTrace count origins kinds q n before)
      (origin : BudgetOriginStep (origins n.toNat) before middle)
      (motion : BudgetMotionStep (kinds n.toNat) (q n.toNat) middle after) :
      BudgetTrace count origins kinds q (n+1) after"""


def audit(csource, lean, raw_inductive):
    fields = "typedefstructpose_budget{doublerotation,position,travel;}pose_budget;"
    if fields not in compact(csource):
        raise ValueError("Represented budget fields differ")
    # No arbitrary renaming of a scalar state or error coefficient is allowed.
    if compact(scalar(cbody(csource, "budget_trace_step"))) != compact(
        lean_body(lean, "BudgetStep")
    ):
        raise ValueError("Budget arithmetic differs")
    for name, expected in C_STRUCTURED.items():
        if compact(cbody(csource, name)) != compact(expected):
            raise ValueError("C structured predicate differs: " + name)
    for name, expected in LEAN_STRUCTURED.items():
        if compact(lean_body(lean, name)) != compact(expected):
            raise ValueError("Lean structured predicate differs: " + name)
    row = re.search(
        r"logic real acceptance_row_inner\{L\}\([^)]*\)\s*=\s*(.*?);",
        csource,
        re.DOTALL,
    )
    expected_row = "(real)p->r[3*i]*p->r[3*j]+(real)p->r[3*i+1]*p->r[3*j+1]+(real)p->r[3*i+2]*p->r[3*j+2]"
    if not row or compact(row[1]) != compact(expected_row):
        raise ValueError("Gram row-major index mismatch")
    actual = re.search(
        r"^inductive BudgetTrace\b.*?(?=\ndef )", lean, re.DOTALL | re.MULTILINE
    )
    if not actual or compact(actual[0]) != compact(LEAN_CONSTRUCTORS):
        raise ValueError("Lean inductive constructors differ")
    # check_budget_trace.py audits travel_trace; only the budget chain has a Lean twin.
    # The order Frama-C lists them in follows their first use, so take them by name.
    entries = {entry["name"]: entry for entry in raw_inductive["declarations"]}
    if len(entries) != len(raw_inductive["declarations"]) or sorted(entries) != [
        "budget_trace_chain",
        "travel_trace",
    ]:
        raise ValueError("Unexpected parsed C inductive definitions")
    empty, append = entries["budget_trace_chain"]["cases"]
    if (
        empty["premise_conjuncts"]
        != ["last.rotation ≡ 0", "last.position ≡ 0", "last.travel ≡ 0"]
        or empty["conclusion"] != "budget_trace_chain{L}(model, q, 0, last)"
    ):
        raise ValueError("C empty case differs")
    if (
        append["premise_conjuncts"]
        != [
            "0 ≤ n",
            "n < model->count",
            "n < 16",
            "budget_trace_chain{L}(model, q, n, before)",
            "budget_trace_origin{L}(&model->joints[n].origin, before, middle)",
            "budget_trace_motion(model->joints[n].kind, *(q + n), middle, after)",
        ]
        or append["conclusion"] != "budget_trace_chain{L}(model, q, n + 1, after)"
    ):
        raise ValueError("C append case differs")
    for entry in (empty, append):
        if (
            entry["labels"] != 1
            or entry["type_parameters"] != 0
            or not entry["conclusion_is_self_application"]
            or entry["self_premises"] != entry["direct_self_premises"]
        ):
            raise ValueError("Constructor polarity or parameters differ")
    # Complete is a mathematical interpretation of a real C postcondition,
    # rather than a new unchecked postcondition attached by this audit.
    expected_post = r"budget_trace_complete{Pre}((nc_model*)model,(double*)q,count,(nc_pose*)local,(real)*rotation,(real)*position)"
    start = csource.index("int nc_geometry_pose_budget(")
    contract = csource[csource.rfind("/*@", 0, start) : start]
    expected_post = (
        r"ensures geometry_budget_trace: \result == 1 ==> " + expected_post + ";"
    )
    if compact(expected_post) not in compact(contract):
        raise ValueError("Missing actual budget trace output relation")
    return {
        "passed": True,
        "scalar_arithmetic": "direct expression translation",
        "structured_predicates": list(C_STRUCTURED),
        "inductive_cases": 2,
        "index_mapping": "Integer recursion is preserved; toNat occurs only under the append nonnegative premise. budget_trace_index proves prefix and fixed-capacity bounds.",
        "state_mapping": "Origins, joint kinds and q denote the C Pre state; stored budgets denote represented binary64 field values. Fin 3 ranges exactly over indices 0,1,2.",
        "remaining": "Establish these premises at collision/solver call sites and complete their functional contracts.",
    }


def negative_controls(csource, lean, raw):
    controls = {}
    mutations = [
        ("rounding_constant", "1/70368744177664.0", "1/140737488355328.0", "c"),
        ("gram_index", "p->r[3*i+2]*p->r[3*j+2]", "p->r[3*i+2]*p->r[3*j+1]", "c"),
        (
            "output_contract",
            "ensures geometry_budget_trace:",
            "ensures wrong_trace:",
            "c",
        ),
        (
            "motion_budget",
            "BudgetStep before 0 p |q| after",
            "BudgetStep before 0 0 |q| after",
            "lean",
        ),
        (
            "next_index",
            "BudgetTrace count origins kinds q (n+1) after",
            "BudgetTrace count origins kinds q (n+2) after",
            "lean",
        ),
        (
            "output_position",
            "position = finished.position",
            "position = finished.rotation",
            "lean",
        ),
    ]
    for name, old, new, which in mutations:
        text = csource if which == "c" else lean
        assert old in text
        changed = text.replace(old, new, 1)
        try:
            audit(
                changed if which == "c" else csource,
                changed if which == "lean" else lean,
                raw,
            )
        except (ValueError, AssertionError):
            controls[name] = True
        else:
            raise ValueError("Interface accepted mutation " + name)
    changed = copy.deepcopy(raw)
    chain = next(
        entry
        for entry in changed["declarations"]
        if entry["name"] == "budget_trace_chain"
    )
    chain["cases"][1]["conclusion"] = "budget_trace_chain{L}(model, q, n + 2, after)"
    try:
        audit(csource, lean, changed)
    except (ValueError, AssertionError):
        controls["parsed_next_index"] = True
    else:
        raise ValueError("Interface accepted skipped parsed index")
    return controls


def main():
    if sys.flags.optimize:
        raise SystemExit("Run this audit without Python assertion removal")
    here = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument(
        "--build",
        type=Path,
        default=here.parents[4] / "target/ik-c/research-budget-math-interface",
    )
    args = parser.parse_args()
    build = args.build.resolve()
    build.mkdir(parents=True, exist_ok=False)
    sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    cpath = here.parent / "src/nc_acceptance.c"
    header = here.parent / "src/nc_internal.h"
    leanpath = here / "math/BudgetTrace.lean"
    checker = here / "check_budget_trace.py"
    inputs = {
        str(p): sha(p) for p in [Path(__file__), header, cpath, leanpath, checker]
    }
    subprocess.run(
        [
            sys.executable,
            str(checker),
            "--frama-c",
            args.frama_c,
            "--build",
            str(build / "parsed"),
        ],
        check=True,
    )
    rawpath = build / "parsed/inductive.json"
    raw = json.loads(rawpath.read_text())
    # The header has a second Gram formula. Audit only the one used by the budget.
    shared = header.read_text()
    start = shared.index("/*@ logic real acceptance_row_inner{L}")
    gram = shared[start : shared.index("*/", start) + 2]
    start = shared.index("typedef struct pose_budget {")
    end = shared.index("*/", shared.index("predicate budget_trace_complete{L}", start))
    csource = cpath.read_text() + gram + shared[start : end + 2]
    result = audit(csource, leanpath.read_text(), raw)
    result["negative_controls"] = negative_controls(csource, leanpath.read_text(), raw)
    assert all(sha(Path(p)) == digest for p, digest in inputs.items())
    inputs[str(rawpath)] = sha(rawpath)
    result.update(
        input_sha256=inputs,
        source_unchanged=True,
        c_execution_proved_by_this_check=False,
        mathematical_theorems_proved_by_this_check=False,
        full_core_proof_complete=False,
    )
    (build / "report.json").write_text(json.dumps(result, indent=2) + "\n")
    print("Budget C/Lean interface: matched, seven rejection controls passed")


if __name__ == "__main__":
    main()
