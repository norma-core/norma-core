"""Replay the proofs of the batch solver: nc_ik_solve_batch, nc_ik_batch_begin,
nc_ik_batch_continue, batch_solve_impl and every batch_* helper.

The function list comes from the Frama-C call graph rooted at the functions of
BATCH_PLAN and must cover it: every reached function is either in BATCH_PLAN,
proved by check_solver.py (its plan and the forward kinematics plan it reuses),
or one of check_solver.EXTERNAL. The run does not prove the second group: the
batch proofs use their contracts, and check_solver.py is the evidence for them.

The lemma stages are those of check_solver.py and check_fk_budget.py that prove
a lemma the batch recipes activate, with their own hypotheses, in the order the
solver gate runs them; a lemma is a hypothesis only after its stage passed.
BATCH_CONTROLS are broken versions of the batch sources, each of which must be
rejected, and so must the lemma controls of check_solver.py for those stages.

The kept-slot guarantees (batch_rest_kept, continue_kept_slots,
continue_invalid) keep the doubles of a result by real value and finiteness,
not by bit pattern: they do not fix the sign of a zero or a NaN payload.

Trusted: Frama-C and WP, the provers, the binary64 model, the contracts of
check_solver.EXTERNAL, and the contracts that check_solver.py proves.
"""

import argparse
import json
import re
import subprocess
from dataclasses import replace
from pathlib import Path

import check_fk_budget as fk
import check_solver as solver

HERE, CORE = fk.HERE, fk.CORE

# The lemmas the batch recipes may use, as in the development runs measured
# for the limits in strategies/solver.c.
ACTIVE = (
    "solve_frame_inputs",
    "solve_kept_trans",
    "solve_limits_domain",
    "solve_kept_result_back",
    "solve_kept_limits",
    "solve_frame_option_fields_equal",
    "solve_converged_result_options",
    "solve_converged_result_same",
    "batch_prefix_values",
    "batch_prefix_converged",
    "batch_prefix_bounded",
    "batch_prefix_init",
    "solve_frame_options_init",
    "batch_rest_init",
    "batch_rest_bounded",
    "batch_rest_counts",
    "batch_rest_values",
    "batch_rest_converged",
    "solve_kept_result_forward",
    "batch_model_init_kept",
    "batch_rest_trans",
    "batch_mask_clear",
    "batch_mask_cleared",
    "batch_rest_sub",
    "solve_frame_pose_init",
)
# Goals without a strategy of their own take up to 25 s at load 10.
BATCH = fk.Recipe(("solver.c", "batch_entry"), "qed,tip", 80, 20, ACTIVE)
# nc_ik_batch_continue stores state fields one by one after its slot call.
CONTINUE = replace(BATCH, strategy=("solver.c", "cont_plain"))


def batch_plan():
    plan = dict.fromkeys(
        (
            "batch_out_whole",
            "batch_zero",
            "batch_count",
            "batch_mark",
            "batch_options_copy",
            "batch_spend",
            "batch_restore",
            "batch_solve_call",
            "batch_fast_call",
            "batch_valid",
            "batch_fast_eligible",
            "batch_outcome",
            "batch_residual",
            "batch_plain",
            "batch_fast",
            "batch_recover_slot",
            "batch_recover",
            "batch_solve_impl",
            "nc_ik_solve_batch",
            "nc_ik_batch_begin",
            "batch_continue_slot",
        ),
        BATCH,
    )
    plan["nc_ik_batch_continue"] = CONTINUE
    return plan


SOURCE = CORE / "src" / "nc_solver.c"


def scoped(old, new, end):
    """A clause repeated in another contract, mutated only in the contract that
    ends at the unique marker end."""
    text = SOURCE.read_text()
    j = text.index(end)
    i = text.rindex(old, 0, j)
    site = text[i : j + len(end)]
    return "nc_solver.c", site, site.replace(old, new, 1)


SOLVE_BATCH = "nc_ik_status nc_ik_solve_batch("
BEGIN = "nc_ik_status nc_ik_batch_begin("
CONTINUE_DEF = "nc_ik_status nc_ik_batch_continue("


def outcome_controls(prefix, function, names, end):
    """The outcome clauses shared by the three entry points, each made false."""
    status, inputs, slots, iterations, converged_slots, converged, recovered = names
    return {
        # NUMERIC dropped from the outcomes.
        f"{prefix}_status": (
            function,
            status,
            *scoped(
                "\\result == NC_IK_INVALID || \\result == NC_IK_NUMERIC;",
                "\\result == NC_IK_INVALID;",
                end,
            ),
        ),
        # A single seed is a valid batch.
        f"{prefix}_inputs": (
            function,
            inputs,
            *scoped(
                "1 <= count <= NC_IK_BATCH_MAX_SEEDS;",
                "2 <= count <= NC_IK_BATCH_MAX_SEEDS;",
                end,
            ),
        ),
        # One slot past the batch.
        f"{prefix}_slots": (
            function,
            slots,
            *scoped(
                "0 <= s < count ==> control_out_init(&results[s]);",
                "0 <= s <= count ==> control_out_init(&results[s]);",
                end,
            ),
        ),
        # A slot may spend the whole budget.
        f"{prefix}_iterations": (
            function,
            iterations,
            *scoped(
                "results[s].iterations <= \\old(o->max_iterations);",
                "results[s].iterations < \\old(o->max_iterations);",
                end,
            ),
        ),
        # Unconverged slots carry no converged fact.
        f"{prefix}_converged_slots": (
            function,
            converged_slots,
            *scoped(
                "results[s].status == NC_IK_CONVERGED ==>\n            solve_converged_result",
                "\n            solve_converged_result",
                end,
            ),
        ),
        # NO_CONVERGENCE has no converged slot.
        f"{prefix}_converged": (
            function,
            converged,
            *scoped(
                f"ensures {converged}: \\result == NC_IK_CONVERGED ==>",
                f"ensures {converged}: \\result != NC_IK_INVALID ==>",
                end,
            ),
        ),
        # Every seed may be recovered.
        f"{prefix}_recovered": (
            function,
            recovered,
            *scoped("*recovered <= count;", "*recovered < count;", end),
        ),
    }


BATCH_CONTROLS = {
    # batch_mark no longer says it leaves pending initialized.
    "counters_unmarked": (
        "batch_recover_slot",
        "slot_counters",
        "nc_solver.c",
        "    ensures mark_initialized: pending != \\null ==> \\initialized(pending);\n",
        "",
    ),
    # pending may share the result slot the call writes.
    "call_counters_aliased": (
        "batch_recover_slot",
        "slot_call_counters",
        "nc_solver.c",
        "\\separated(pending,out) && \\separated(pending,recovered) &&",
        "\\separated(pending,recovered) &&",
    ),
    # The caller no longer vouches for the fast pass's converged slots.
    "recover_without_converged": (
        "batch_recover",
        "recover_loop_open",
        "nc_solver.c",
        (
            "    requires recover_converged: \\forall integer k; 0 <= k < count ==>\n"
            "        results[k].status == NC_IK_CONVERGED ==>\n"
            "          solve_converged_result((nc_model *)m,(nc_pose *)target,(nc_ik_options *)o,results[k]);\n"
        ),
        "",
    ),
    # The slot call may write the next slot too.
    "rest_kept_widened": (
        "batch_recover",
        "br_rest_kept",
        "nc_solver.c",
        "    assigns w[0..0],out[0..0],recovered[0..0],pending[0..0];\n    ensures slot_status:",
        "    assigns w[0..0],out[0..1],recovered[0..0],pending[0..0];\n    ensures slot_status:",
    ),
    # A bound the tenth slot's bit exceeds.
    "bit_tight": (
        "batch_recover",
        "br_bit",
        "nc_solver.c",
        "/*@ assert br_bit: (1 << s) <= 4294967295; */",
        "/*@ assert br_bit: (1 << s) <= 1023; */",
    ),
    # pending may alias the model that batch_zero(pending) clears.
    "reset_frames_aliased": (
        "batch_solve_impl",
        "impl_reset_frames",
        "nc_solver.c",
        (
            "        (m == \\null || \\separated(pending,m)) &&\n"
            "        (target == \\null || \\separated(pending,target)) &&\n"
            "        (o == \\null || \\separated(pending,o)) && \\separated(pending,&__fc_errno);"
        ),
        (
            "        (target == \\null || \\separated(pending,target)) &&\n"
            "        (o == \\null || \\separated(pending,o)) && \\separated(pending,&__fc_errno);"
        ),
    ),
    # recovered is never cleared.
    "counters_unzeroed": (
        "batch_solve_impl",
        "reset_counters",
        "nc_solver.c",
        "    batch_zero(recovered);\n    if (!results",
        "    if (!results",
    ),
    # Every slot, converged or not, claimed to meet the converged fact.
    "fast_here_unguarded": (
        "batch_solve_impl",
        "impl_fast_here",
        "nc_solver.c",
        (
            "    /*@ assert impl_fast_here: \\forall integer k; 0 <= k < count ==>\n"
            "          results[k].status == NC_IK_CONVERGED ==>\n"
        ),
        "    /*@ assert impl_fast_here: \\forall integer k; 0 <= k < count ==>\n",
    ),
    # A one-joint model is outside the stated range.
    "impl_model_count": (
        "batch_solve_impl",
        "batch_model_count",
        "nc_solver.c",
        "ensures batch_model_count: \\result != NC_IK_INVALID ==> 1 <= \\old(m->count) <= 16;",
        "ensures batch_model_count: \\result != NC_IK_INVALID ==> 2 <= \\old(m->count) <= 16;",
    ),
    # batch_recover no longer says it leaves pending initialized.
    "impl_pending_unknown": (
        "batch_solve_impl",
        "batch_pending_init",
        "nc_solver.c",
        "ensures recover_counters: \\initialized(recovered) && (pending == \\null || \\initialized(pending));",
        "ensures recover_counters: \\initialized(recovered);",
    ),
    # pending is claimed even when the caller passes none.
    "recover_counters_null": (
        "batch_recover",
        "recover_counters",
        "nc_solver.c",
        "ensures recover_counters: \\initialized(recovered) && (pending == \\null || \\initialized(pending));",
        "ensures recover_counters: \\initialized(recovered) && \\initialized(pending);",
    ),
    # Without a recovered counter there is nothing to clear.
    "begin_no_state_unguarded": (
        "nc_ik_batch_begin",
        "begin_no_state",
        *scoped(
            "(recovered != \\null ==> \\initialized(recovered) && *recovered == 0);",
            "\\initialized(recovered) && *recovered == 0;",
            BEGIN,
        ),
    ),
    # One slot past the batch: its spent count was zeroed, its result is unknown.
    "begin_state_past": (
        "nc_ik_batch_begin",
        "begin_state",
        *scoped(
            "0 <= s < count ==> state->spent[s] == results[s].iterations);",
            "0 <= s <= count ==> state->spent[s] == results[s].iterations);",
            BEGIN,
        ),
    ),
    # The later max_step entries copied from the first one.
    "copy_first_step": (
        "batch_options_copy",
        "copy_loop_rest",
        "nc_solver.c",
        "        copy->max_step[j] = o->max_step[j];\n}",
        "        copy->max_step[j] = o->max_step[0];\n}",
    ),
    # A store through the options at the end of the slot helper (batch_wrap).
    "slot_writes_options": (
        "batch_continue_slot",
        "cs_kept",
        "nc_solver.c",
        "    *spent = out->iterations;\n}",
        "    *spent = out->iterations;\n    ((nc_ik_options *)o)->max_iterations = 0;\n}",
    ),
    # A store through the options at the end of the copy (batch_wrap).
    "copy_writes_options": (
        "batch_options_copy",
        "batch_copy_kept",
        "nc_solver.c",
        "        copy->max_step[j] = o->max_step[j];\n}",
        "        copy->max_step[j] = o->max_step[j];\n    ((nc_ik_options *)o)->max_iterations = 0;\n}",
    ),
    # The slot's spent count is not stored back.
    "slot_spent_unstored": (
        "batch_continue_slot",
        "cs_spent",
        "nc_solver.c",
        "    *spent = out->iterations;\n}",
        "}",
    ),
    # A spent count past the budget wraps the remaining budget; the RTE guard on
    # that subtraction is the first goal it breaks, later asserts assume it.
    "slot_open_dropped": (
        "batch_continue_slot",
        "unsigned_overflow",
        "nc_solver.c",
        "    requires cs_open: *spent < o->max_iterations <= NC_IK_MAX_ITERATIONS;\n",
        "    requires cs_open: o->max_iterations <= NC_IK_MAX_ITERATIONS;\n",
    ),
    # The slot helper may write the next slot's spent count too.
    "slot_spent_widened": (
        "nc_ik_batch_continue",
        "cont_call_spent",
        "nc_solver.c",
        "    assigns w[0..0],out[0..0],spent[0..0];",
        "    assigns w[0..0],out[0..0],spent[0..1];",
    ),
    # The slot helper may write the next result slot too.
    "slot_out_widened": (
        "nc_ik_batch_continue",
        "cont_call_others",
        "nc_solver.c",
        "    assigns w[0..0],out[0..0],spent[0..0];",
        "    assigns w[0..0],out[0..1],spent[0..0];",
    ),
    # Every pending bit is claimed still set after a pass.
    "consumed_inverted": (
        "nc_ik_batch_continue",
        "continue_consumed",
        "nc_solver.c",
        "0 <= s < count ==> (state->pending_mask & (1 << s)) == 0;",
        "0 <= s < count ==> (state->pending_mask & (1 << s)) != 0;",
    ),
    # The pending bit of a recovered slot is left set.
    "mask_kept_set": (
        "nc_ik_batch_continue",
        "cont_cleared",
        "nc_solver.c",
        "        state->pending_mask &= ~bit;\n",
        "",
    ),
    # A pass that also clears the first slot's count.
    "first_slot_touched": (
        "nc_ik_batch_continue",
        "cont_others",
        "nc_solver.c",
        "        (*recovered)++;\n        /*@ assert cont_store_slot:",
        "        (*recovered)++;\n        results[0].iterations = 0;\n        /*@ assert cont_store_slot:",
    ),
    # A store through the options between the slot and the end of the pass.
    "store_writes_options": (
        "nc_ik_batch_continue",
        "cont_store_kept",
        "nc_solver.c",
        "        (*recovered)++;\n        /*@ assert cont_store_slot:",
        "        (*recovered)++;\n        ((nc_ik_options *)o)->max_iterations = 0;\n        /*@ assert cont_store_slot:",
    ),
    # Slots that were not pending carry no converged fact.
    "end_before_unguarded": (
        "nc_ik_batch_continue",
        "cont_end_before",
        "nc_solver.c",
        (
            "        /*@ assert cont_end_before: \\forall integer k; 0 <= k < s ==>\n"
            "              (\\at(state->pending_mask,Pre) & (1 << k)) != 0 ==>\n"
        ),
        "        /*@ assert cont_end_before: \\forall integer k; 0 <= k < s ==>\n",
    ),
    # The slot just solved is not kept by the stores after it.
    "end_rest_own_slot": (
        "nc_ik_batch_continue",
        "cont_end_rest",
        "nc_solver.c",
        "        /*@ assert cont_end_rest: \\forall integer k; 0 <= k < count && k != s &&\n",
        "        /*@ assert cont_end_rest: \\forall integer k; 0 <= k < count &&\n",
    ),
    # An invalid call is claimed to clear the pending mask.
    "invalid_mask_cleared": (
        "nc_ik_batch_continue",
        "continue_invalid",
        "nc_solver.c",
        "state->pending_mask == \\old(state->pending_mask) &&",
        "state->pending_mask == 0 &&",
    ),
    # A slot that was pending is claimed unchanged.
    "kept_slots_pending": (
        "nc_ik_batch_continue",
        "continue_kept_slots",
        "nc_solver.c",
        (
            "0 <= s < count ==> !((\\at(state->pending_mask,Pre) & (1 << s)) != 0) ==>\n"
            "          batch_rest_kept{Pre,Here}(results,s,s+1);"
        ),
        "0 <= s < count ==>\n          batch_rest_kept{Pre,Here}(results,s,s+1);",
    ),
    # A replaced slot may use the whole budget twice.
    "replaced_strict": (
        "nc_ik_batch_continue",
        "continue_replaced_slots",
        "nc_solver.c",
        (
            "control_out_init(&results[s]) && results[s].iterations <= \\old(o->max_iterations) &&\n"
            "          (results[s].status == NC_IK_CONVERGED ==>\n"
            "            solve_converged_result{Pre}"
        ),
        (
            "control_out_init(&results[s]) && results[s].iterations < \\old(o->max_iterations) &&\n"
            "          (results[s].status == NC_IK_CONVERGED ==>\n"
            "            solve_converged_result{Pre}"
        ),
    ),
    # The budget is claimed to shrink by the work done.
    "state_budget_spent": (
        "nc_ik_batch_continue",
        "continue_state",
        "nc_solver.c",
        "state->count == count && state->budget == \\old(state->budget) &&",
        "state->count == count && state->budget < \\old(state->budget) &&",
    ),
    **outcome_controls(
        "solve_batch",
        "nc_ik_solve_batch",
        (
            "batch_status",
            "batch_valid_inputs",
            "batch_slots_initialized",
            "batch_slot_iterations",
            "batch_converged_slots",
            "batch_converged",
            "batch_recovered",
        ),
        SOLVE_BATCH,
    ),
    **outcome_controls(
        "begin",
        "nc_ik_batch_begin",
        (
            "begin_status",
            "begin_valid_inputs",
            "begin_slots_initialized",
            "begin_slot_iterations",
            "begin_converged_slots",
            "begin_converged",
            "begin_recovered",
        ),
        BEGIN,
    ),
}


def call_closure(args, build, roots):
    graph = build / "calls.dot"
    sources = sorted((CORE / "src").glob("*.c"))
    with (build / "calls.log").open("w") as stream:
        subprocess.run(
            [
                args.frama_c,
                f"-cpp-extra-args=-I{CORE / 'include'} -I{CORE / 'src'}",
                *map(str, sources),
                "-generated-spec-mode",
                "safe",
                "-cg",
                str(graph),
                "-cg-roots",
                ",".join(roots),
            ],
            check=True,
            stdout=stream,
            stderr=subprocess.STDOUT,
            timeout=300,
        )
    calls = {}
    for caller, callee in re.findall(
        r'"UV (\w+) \(\d+\)" -> "UV (\w+) \(\d+\)"', graph.read_text()
    ):
        calls.setdefault(caller, set()).add(callee)
    reached, pending = set(), list(roots)
    while pending:
        name = pending.pop()
        if name not in reached:
            reached.add(name)
            pending.extend(calls.get(name, ()))
    return reached


def needed_stages(stages, active):
    """The stages that prove the active lemmas, with the stages their own
    recipes need, in the solver gate's order."""
    needed, wanted = set(), set(active)
    while True:
        more = {
            name
            for name, (lemmas, _) in stages.items()
            if set(lemmas) & wanted and name not in needed
        }
        if not more:
            break
        needed |= more
        for name in more:
            wanted |= set(stages[name][1].active)
    return [name for name in stages if name in needed], wanted


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--why3-config", type=Path, required=True)
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--limit", type=int, default=3600, help="seconds per WP run")
    parser.add_argument("--build", type=Path, default=Path("target/ik-c/batch"))
    parser.add_argument(
        "--only", nargs="*", help="development: run only these functions and no control"
    )
    args = parser.parse_args()
    args.why3_config = args.why3_config.resolve(strict=True)
    build = args.build.resolve()
    build.mkdir(parents=True)
    inputs = [
        Path(__file__).resolve(),
        HERE / "check_solver.py",
        HERE / "check_fk_budget.py",
        args.why3_config,
        HERE / "fk-proof-scope.json",
        *sorted((CORE / "src").glob("*.[ch]")),
        *sorted((CORE / "include").glob("*.h")),
        *sorted((HERE / "strategies").glob("*.c")),
        CORE / "proof/gappa.py",
        CORE / "proof/gappa_ieee.drv",
    ]
    before = {str(path): fk.sha256(path) for path in inputs}

    plan = batch_plan()
    stage_plan, forward_lemmas = fk.lemma_plan()
    stages = {**stage_plan, **solver.solver_stages()}
    proved_elsewhere = {**fk.function_plan(forward_lemmas), **solver.solver_plan()}
    reached = call_closure(args, build, tuple(plan))
    uncovered = reached - {*plan, *proved_elsewhere, *solver.EXTERNAL}
    if uncovered:
        raise ValueError(f"No recipe for {sorted(uncovered)}")
    if set(plan) - reached:
        raise ValueError(f"Not in the call graph: {sorted(set(plan) - reached)}")
    collisions = solver.binding_collisions()
    if collisions:
        raise ValueError(
            f"Strategy binding by a name shared across functions: {collisions}"
        )
    order, _ = needed_stages(stages, ACTIVE)
    unstaged = set(ACTIVE) - {lemma for name in order for lemma in stages[name][0]}
    if unstaged:
        raise ValueError(f"No stage proves {sorted(unstaged)}")
    controls_plan = BATCH_CONTROLS
    lemma_controls = {
        name: entry
        for name, entry in solver.LEMMA_CONTROLS.items()
        if entry[0] in order
    }
    text = {path.name: path.read_text() for path in (CORE / "src").glob("*.[ch]")}
    bad = sorted(
        name
        for name, (_, _, path, old, _) in {**controls_plan, **lemma_controls}.items()
        if text.get(path, "").count(old) != 1
    )
    if bad:
        raise ValueError(f"Control site missing or repeated: {bad}")

    functions = plan
    if args.only:
        functions = {name: plan[name] for name in args.only}
    results, proved_lemmas = {}, set()
    for name in order:
        lemmas, recipe = stages[name]
        key = f"lemmas-{name}"
        result = fk.run(args, build / key, recipe, properties=lemmas)
        if set(recipe.active) - proved_lemmas:
            result["passed"] = False
            result["unproved_hypotheses"] = sorted(set(recipe.active) - proved_lemmas)
        if result["passed"]:
            proved_lemmas.update(lemmas)
        results[key] = result
        print(key, result["proved"], "of", result["goals"], flush=True)
    for name, recipe in functions.items():
        result = fk.run(args, build / name, recipe, name)
        if set(recipe.active) - proved_lemmas:
            result["passed"] = False
            result["unproved_hypotheses"] = sorted(set(recipe.active) - proved_lemmas)
        results[name] = result
        print(name, result["proved"], "of", result["goals"], flush=True)

    controls = {}
    if not args.only:
        for name, (function, prop, *mutation) in controls_plan.items():
            result = fk.run(
                args, build / name, plan[function], function, (prop,), mutation
            )
            result["rejected"] = (
                result["clean"]
                and result["selected"]
                and result["proved"] < result["goals"]
            )
            controls[name] = result
            print(name, "rejected" if result["rejected"] else "ACCEPTED", flush=True)
        for name, (stage, lemma, *mutation) in lemma_controls.items():
            result = fk.run(
                args,
                build / name,
                stages[stage][1],
                properties=(lemma,),
                mutation=mutation,
            )
            result["rejected"] = (
                result["clean"]
                and result["selected"]
                and result["proved"] < result["goals"]
            )
            controls[name] = result
            print(name, "rejected" if result["rejected"] else "ACCEPTED", flush=True)

    unchanged = before == {str(path): fk.sha256(path) for path in inputs}
    passed = (
        not args.only
        and unchanged
        and bool(results)
        and all(result["passed"] for result in results.values())
        and all(result["rejected"] for result in controls.values())
    )
    report = {
        "passed": passed,
        "scope": __doc__,
        "source_unchanged": unchanged,
        "proved_by_check_solver": sorted(reached & set(proved_elsewhere) - set(plan)),
        "external_functions": sorted(reached & solver.EXTERNAL),
        "results": results,
        "negative_controls": controls,
        "input_sha256": before,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    goals = sum(result["goals"] for result in results.values())
    proved = sum(result["proved"] for result in results.values())
    print(f"batch proofs: {proved} of {goals} goals; passed={passed}")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
