"""Conservative build resource gate; not a replacement for the WP safety proof.

Reject indirect/recursive calls, unexpected runtime dependencies, and unbounded
compiler stack reports. Use the longest emitted GCC call path when requested, or the
longest source call path. The source path counts every emitted frame of each function
on it, including compiler clones and copies that were also inlined. Both bounds exclude
external library and loader stack.
"""

import argparse
import hashlib
import json
import re
import subprocess
from functools import cache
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


GCC_NODE = re.compile(
    r'^node: \{ title: "([^"]+)" label: "([^"]+)"(?: shape : ellipse)? \}$'
)
GCC_EDGE = re.compile(
    r'^edge: \{ sourcename: "([^"]+)" targetname: "([^"]+)"(?: label: "[^"]+")? \}$'
)


def gcc_stack_bound(build, archive, sources, external):
    members = subprocess.check_output(["ar", "t", str(archive)], text=True).splitlines()
    if sorted(members) != sorted(f"{source.stem}.o" for source in sources):
        raise SystemExit("GCC call graphs must cover every archive member")

    frames, edges, evidence = {}, {}, {}
    for member in members:
        obj = build / member
        if obj.read_bytes() != subprocess.check_output(
            ["ar", "p", str(archive), member]
        ):
            raise SystemExit(f"Object differs from archived member: {member}")
        usage_path, graph_path = obj.with_suffix(".su"), obj.with_suffix(".ci")
        usage = {}
        for line in usage_path.read_text().splitlines():
            context, size, qualifier = line.split("\t")
            if context in usage or qualifier not in ("static", "dynamic,bounded"):
                raise SystemExit(f"Invalid GCC stack record: {line}")
            usage[context] = f"{size} bytes ({qualifier})"

        object_functions = set()
        for line in graph_path.read_text().splitlines():
            if line.startswith("graph: { title: ") or line == "}":
                continue
            node = GCC_NODE.fullmatch(line)
            if node:
                name, label = node.groups()
                parts = label.split(r"\n")
                if len(parts) == 2 and line.endswith(" shape : ellipse }"):
                    continue
                if len(parts) != 3 or name in frames:
                    raise SystemExit(f"Invalid GCC function record: {line}")
                symbol, location, size = parts
                if usage.pop(f"{location}:{symbol}", None) != size:
                    raise SystemExit(f"GCC graph and stack report disagree: {name}")
                frames[name] = int(size.split()[0])
                object_functions.add(name.rsplit(":", 1)[-1])
                continue
            edge = GCC_EDGE.fullmatch(line)
            if not edge:
                raise SystemExit(f"Unrecognized GCC call graph record: {line}")
            caller, callee = edge.groups()
            edges.setdefault(caller, set()).add(callee)

        symbols = subprocess.check_output(["nm", "--defined-only", str(obj)], text=True)
        text_symbols = {
            fields[-1]
            for line in symbols.splitlines()
            if len(fields := line.split()) == 3 and fields[1] in ("t", "T")
        }
        if usage or object_functions != text_symbols:
            raise SystemExit(
                f"GCC graph does not cover every emitted frame in {member}"
            )
        for path in (obj, usage_path, graph_path):
            evidence[path.name] = hashlib.sha256(path.read_bytes()).hexdigest()

    if not frames or edges.keys() - frames.keys():
        raise SystemExit("GCC call graph contains a caller without a core frame")
    missing = {callee for calls in edges.values() for callee in calls} - frames.keys()
    if missing - external:
        raise SystemExit(
            f"Unresolved GCC call graph targets: {sorted(missing - external)}"
        )

    active = set()

    @cache
    def longest(name):
        if name in active:
            raise SystemExit(f"Recursive GCC call path at {name}")
        active.add(name)
        child_size, path = max(
            (longest(child) for child in edges.get(name, ()) if child in frames),
            default=(0, ()),
        )
        active.remove(name)
        return frames[name] + child_size, (name, *path)

    bound, path = max(map(longest, frames))
    return bound, [{"function": name, "bytes": frames[name]} for name in path], evidence


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, required=True)
    parser.add_argument(
        "--core", type=Path, default=Path(__file__).resolve().parents[1]
    )
    parser.add_argument("--gcc-callgraph", action="store_true")
    args = parser.parse_args()
    core = args.core.resolve()
    build = args.build.resolve()
    graph, frames = {}, {}
    sources = sorted((core / "src").glob("*.c"))
    for source in sources:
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
            if node["name"] in graph:
                raise SystemExit(f"Duplicate function name: {node['name']}")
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
    if not graph or not frames:
        raise SystemExit("Missing source or compiler stack evidence")
    # Compiler clones add a suffix such as .part.0 to the source name.
    weights = dict.fromkeys(graph, 0)
    for symbol, size in frames.items():
        name = symbol.rsplit(":", 1)[-1].split(".")[0]
        if name not in weights:
            raise SystemExit(f"Stack frame without a source function: {symbol}")
        weights[name] += size

    @cache
    def deepest(name):
        below = max(
            (deepest(callee) for callee in graph[name] if callee in graph),
            default=(0, ()),
        )
        return weights[name] + below[0], (name, *below[1])

    bound, path = max(deepest(name) for name in graph)
    method = "longest_source_call_path"
    extra = {"longest_call_path": path}
    if args.gcc_callgraph:
        bound, path, evidence = gcc_stack_bound(build, archive, sources, external)
        method = "longest_gcc_call_path"
        extra = {"longest_call_path": path, "compiler_evidence_sha256": evidence}
    if bound > 8192:
        raise SystemExit(
            f"Core stack bound {bound} bytes exceeds 8192 bytes using {method}"
        )
    report = {
        "allocation_symbols_present": False,
        "recursive_or_indirect_calls_present": False,
        "source_functions": len(graph),
        "core_stack_upper_bound_bytes": bound,
        "stack_bound_method": method,
        "sum_of_compiler_stack_frames_bytes": sum(frames.values()),
        "core_stack_budget_bytes": 8192,
        "external_library_stack_included": False,
        "external_symbols": sorted(external),
        "compiler_stack_frames": frames,
        "archive_sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
        "scope": "Object symbols, acyclic source calls, compiler stack bounds; not full formal verification.",
        **extra,
    }
    (build / "resources.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
