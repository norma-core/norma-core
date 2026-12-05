"""Preserve Why3's goal and add checked real-algebra matching hints for Gappa.

WP normalizes subtraction to addition of a negative product; Gappa's rounding
error matching expects subtraction. The hints below only commute real products/
sums or regroup real subtraction. They never move an operation across a rounding
operator. Gappa checks their algebraic equality. Crucially, Gappa can return
success after WARNING about an invalid hint: this wrapper rejects every warning.
It also rejects unconstrained mode and warning suppression. No goal/hypothesis is
deleted, replaced, or added. The original input remains an unchanged prefix.
"""

import os
import re
import subprocess
import sys

ATOM = re.compile(
    r"(?:[A-Za-z_]\w*|-?(?:[0-9]+(?:\.[0-9]*)?|0x[0-9A-Fa-f.]+p[+-]?[0-9]+))\Z"
)
CALL = re.compile(r"(?:sqrt|float<[^>]+>)\(")


def spans(text):
    stack = []
    for index, character in enumerate(text):
        if character == "(":
            stack.append(index)
        elif character == ")" and stack:
            yield stack.pop(), index + 1


def strip(text):
    text = text.strip()
    while text.startswith("(") and (0, len(text)) in set(spans(text)):
        text = text[1:-1].strip()
    return text


def split(text, operators):
    depth = 0
    for index, character in enumerate(text):
        if character == "(":
            depth += 1
        elif character == ")":
            depth -= 1
        elif (
            depth == 0
            and character in operators
            and index > 0
            and (
                character in "*/"
                or (text[index - 1] == " " and text[index + 1 : index + 2] == " ")
            )
        ):
            return text[:index], character, text[index + 1 :]
    return None


def parse(text):
    text = strip(text)
    if ATOM.fullmatch(text):
        return ("atom", text)
    for operators in ("+-", "*/"):
        pieces = split(text, operators)
        if pieces:
            left, op, right = pieces
            a, b = parse(left), parse(right)
            return (op, a, b) if a is not None and b is not None else None
    match = CALL.match(text)
    if match and (match.end() - 1, len(text)) in set(spans(text)):
        # A rounding or square-root expression is an opaque atom. No rewrite
        # may distribute or reassociate operations through its boundary.
        return ("atom", text)
    return None


def render(node):
    if node[0] == "atom":
        return node[1]
    return f"({render(node[1])} {node[0]} {render(node[2])})"


def normalize(node):
    if node[0] == "atom":
        return node
    op, a, b = node[0], normalize(node[1]), normalize(node[2])
    if op == "+" and b[0] == "*" and b[1] in (("atom", "-1.0"), ("atom", "-1")):
        op, b = "-", b[2]
    if op == "-" and a[0] == "-":
        return normalize(("-", a[1], ("+", a[2], b)))
    if op == "-" and a[0] == "+":
        return normalize(("-", a[1], ("-", b, a[2])))
    if op == "+" and a[0] == "-":
        return normalize(("-", a[1], ("-", a[2], b)))
    if op == "+" and a[0] == "*" and a[1] in (("atom", "-1.0"), ("atom", "-1")):
        return normalize(("-", b, a[2]))
    if op == "-" and a[0] == b[0] == "*" and a[1] == a[2] and b[1] == b[2]:
        return ("*", ("-", a[1], b[1]), ("+", a[1], b[1]))
    if op == "-" and a[0] == b[0] == "/" and a[1] == b[1]:
        # Real quotients only: preserve every opaque IEEE rounding operation.
        # Gappa checks this identity and must bound the denominators itself.
        return ("*", a[1], ("/", ("-", b[2], a[2]), ("*", a[2], b[2])))
    if op in ("+", "*") and a[0] == b[0] == "atom":

        def order(value):
            literal = value[1][0].isdigit() or value[1].startswith("-")
            return (literal if op == "+" else False, render(value))

        if order(a) > order(b):
            a, b = b, a
    return (op, a, b)


def prepare(original):
    def denominators(node):
        if node[0] == "atom":
            return set()
        result = denominators(node[1]) | denominators(node[2])
        if node[0] == "/":
            result.add(render(node[2]))
        return result

    hints = set()
    for start, end in spans(original):
        node = parse(original[start:end])
        if node is None:
            continue
        normalized = normalize(node)
        candidates = [normalized]
        if (
            normalized[0] == "*"
            and normalized[2][0] == "/"
            and normalized[2][1][0] == "-"
        ):
            # Gappa's interval matching distinguishes b-c from c-b. Offer
            # both exact real forms; do not assume a bound for either one.
            quotient = normalized[2]
            difference = quotient[1]
            candidates.append(
                (
                    "*",
                    ("*", ("atom", "-1.0"), normalized[1]),
                    ("/", ("-", difference[2], difference[1]), quotient[2]),
                )
            )
        for candidate in candidates:
            if node == candidate:
                continue
            divisors = denominators(node) | denominators(candidate)
            guard = (
                " { " + ", ".join(f"{d} <> 0" for d in sorted(divisors)) + " }"
                if divisors
                else ""
            )
            hints.add(f"{render(node)} -> {render(candidate)}{guard};")
    return (
        original
        + "\n# Checked real-algebra matching hints\n"
        + "\n".join(sorted(hints))
        + "\n"
    )


def main():
    arguments = sys.argv[1:]
    binary = os.environ.get("GAPPA", "gappa")
    if any(arg.startswith(("-W", "-M")) for arg in arguments):
        raise SystemExit("Gappa wrapper refuses warning controls and engine modes")
    if arguments in (["--version"], ["-v"]):
        os.execvp(binary, [binary, *arguments])
    original = sys.stdin.read()
    result = subprocess.run(
        [binary, *arguments],
        input=prepare(original),
        text=True,
        capture_output=True,
        check=False,
    )
    sys.stdout.write(result.stdout)
    sys.stderr.write(result.stderr)
    if "warning:" in (result.stdout + result.stderr).lower():
        sys.stderr.write("Error: refusing a Gappa result containing a warning.\n")
        raise SystemExit(1)
    raise SystemExit(result.returncode)


if __name__ == "__main__":
    main()
