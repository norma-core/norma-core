"""Conservative build resource gate; not a replacement for the WP safety proof.

Reject indirect/recursive calls, unexpected runtime dependencies, and unbounded
compiler stack reports. Sum every emitted function frame as a conservative bound
for this acyclic C core. External library/loader stack is not covered by that sum.
"""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

EXTERNAL = {
    "atan2",
    "ceil",
    "cos",
    "sin",
    "sincos",
    "sqrt",
    "tan",
    "fabs",
    "fmax",
    "fmin",
    "fmod",
    "round",
    "memcpy",
    "memmove",
    "memset",
    "__builtin_isfinite",
    "__builtin_fabs",
    "__builtin_signbit",
    "__finite",
    "__stack_chk_fail",
    "_GLOBAL_OFFSET_TABLE_",
}


def nodes(node):
    yield node
    for child in node.get("inner", []):
        yield from nodes(child)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, required=True)
    parser.add_argument(
        "--core", type=Path, default=Path(__file__).resolve().parents[1]
    )
    args = parser.parse_args()
    core = args.core.resolve()
    build = args.build.resolve()
    graph, frames = {}, {}
    for source in sorted((core / "src").glob("*.c")):
        tree = json.loads(
            subprocess.check_output(
                [
                    "clang",
                    "-std=c99",
                    f"-I{core / 'include'}",
                    "-Xclang",
                    "-ast-dump=json",
                    "-fsyntax-only",
                    str(source),
                ],
                text=True,
            )
        )
        for node in tree["inner"]:
            if node.get("kind") != "FunctionDecl" or node.get("loc", {}).get(
                "includedFrom"
            ):
                continue
            bodies = [
                c for c in node.get("inner", []) if c.get("kind") == "CompoundStmt"
            ]
            if not bodies:
                continue
            calls = set()
            for call in nodes(bodies[0]):
                if call.get("kind") != "CallExpr":
                    continue
                callees = [
                    n["referencedDecl"]["name"]
                    for n in nodes(call["inner"][0])
                    if n.get("kind") == "DeclRefExpr"
                    and n.get("referencedDecl", {}).get("kind") == "FunctionDecl"
                ]
                if len(callees) != 1:
                    raise SystemExit(f"Indirect/unknown call in {node['name']}")
                calls.update(callees)
            graph[node["name"]] = calls
        stack = build / f"{source.stem}.su"
        for line in stack.read_text().splitlines():
            symbol, size, qualifier = line.split("\t")
            if qualifier not in ("static", "dynamic,bounded"):
                raise SystemExit(f"Unbounded stack: {line}")
            frames[symbol] = int(size)

    def visit(name, ancestors):
        if name in ancestors:
            raise SystemExit(f"Recursive call path: {ancestors + [name]}")
        if name not in graph:
            if name not in EXTERNAL:
                raise SystemExit(f"Unaudited external call: {name}")
            return
        for callee in graph[name]:
            visit(callee, ancestors + [name])

    for name in graph:
        visit(name, [])
    archive = build / "libnc_ik.a"
    symbols = subprocess.check_output(["nm", "-g", str(archive)], text=True)
    defined, undefined = set(), set()
    for line in symbols.splitlines():
        fields = line.split()
        if len(fields) >= 2:
            (undefined if fields[-2] == "U" else defined).add(fields[-1])
    external = undefined - defined
    # Some toolchains load the stack canary from this runtime data symbol.
    unexpected = external - EXTERNAL - {"__stack_chk_guard"}
    if unexpected:
        raise SystemExit(f"Unexpected runtime symbols: {unexpected}")
    if not graph or not frames or sum(frames.values()) > 8192:
        raise SystemExit(f"Missing analysis or core stack budget exceeded: {frames}")
    report = {
        "allocation_symbols_present": False,
        "recursive_or_indirect_calls_present": False,
        "source_functions": len(graph),
        "core_stack_upper_bound_bytes": sum(frames.values()),
        "core_stack_budget_bytes": 8192,
        "external_library_stack_included": False,
        "external_symbols": sorted(external),
        "compiler_stack_frames": frames,
        "archive_sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
        "scope": "Object symbols, acyclic source calls, compiler stack bounds; not full formal verification.",
    }
    (build / "resources.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
