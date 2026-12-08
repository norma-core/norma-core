"""Check that the C collision certificate and its Lean definitions correspond.

This is a source audit. It does not prove C execution or the geometric theorem.
"""

import argparse
import hashlib
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent

# Scalar definitions are translated and compared. `r` and `p` are pose fields.
SCALARS = {
    "pose_value_determinant": "cPoseDeterminant",
    "pose_value_projection": "cProjectionDot",
    "component_square_sum": "cProjectionSquare",
    "project_components": "cProjectionDot",
}

# Structured definitions list the reviewed C and Lean statements side by side.
C_STRUCTURED = {
    "represented_dot": "(real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2]",
    "represented_norm": r"\sqrt(represented_dot(a,a))",
    "pose_column_projection": "(real)t.r[k]*ux+(real)t.r[3+k]*uy+(real)t.r[6+k]*uz",
    "pose_column_error_sum": r"""
        \abs(x-pose_column_projection(t,0,ux,uy,uz)) +
        \abs(y-pose_column_projection(t,1,ux,uy,uz)) +
        \abs(z-pose_column_projection(t,2,ux,uy,uz))""",
    "pose_value_row_inner": """
        (real)t.r[3*i]*t.r[3*j]+(real)t.r[3*i+1]*t.r[3*j+1]+(real)t.r[3*i+2]*t.r[3*j+2]""",
    "shape_radius_covers": r"""
        0 <= radius &&
        (s->kind == NC_BOX ==> represented_norm(s->half_extents+0) <= radius) &&
        (s->kind == NC_CYLINDER ==>
          \sqrt((real)s->radius*s->radius+
            (real)s->half_extents[2]*s->half_extents[2]) <= radius) &&
        (s->kind == NC_SPHERE || s->kind == NC_CAPSULE ==>
          represented_norm(s->a+0)+(real)s->radius <= radius) &&
        (s->kind == NC_CAPSULE ==> represented_norm(s->b+0)+(real)s->radius <= radius) &&
        (s->kind == NC_CONVEX ==>
          (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
            represented_norm(s->mesh.vertices[j]+0) <= radius))""",
    "nominal_projection_covers": r"""
        (s->kind == NC_BOX ==>
          (real)s->half_extents[0]*\abs(x) + (real)s->half_extents[1]*\abs(y) +
            (real)s->half_extents[2]*\abs(z) <= upper) &&
        (s->kind == NC_CYLINDER ==>
          (real)s->radius*\sqrt(x*x+y*y) + (real)s->half_extents[2]*\abs(z) <= upper) &&
        (s->kind == NC_SPHERE || s->kind == NC_CAPSULE ==>
          project_components(s->a+0,x,y,z) +
            (real)s->radius*\sqrt(component_square_sum(x,y,z)) <= upper) &&
        (s->kind == NC_CAPSULE ==>
          project_components(s->b+0,x,y,z) +
            (real)s->radius*\sqrt(component_square_sum(x,y,z)) <= upper) &&
        (s->kind == NC_CONVEX ==>
          (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
            project_components(s->mesh.vertices[j]+0,x,y,z) <= upper))""",
    "projection_value_terms": r"""
        0 <= rotation_error && 0 <= position_error &&
        0 <= u_norm && 0 <= dot_error && 0 <= polar_error &&
        shape_radius_covers(s,radius) &&
        nominal_projection_covers(s,x,y,z,nominal) &&
        component_square_sum(ux,uy,uz) <= u_norm*u_norm &&
        pose_column_error_sum(t,ux,uy,uz,x,y,z) <= dot_error &&
        (\forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
          4*\abs(pose_value_row_inner(t,i,j)-(i == j ? 1 : 0)) <= polar_error) &&
        pose_value_determinant(t) > 0 &&
        pose_value_projection(t,ux,uy,uz) <= translation &&
        nominal + translation +
          radius*((polar_error+rotation_error)*u_norm+dot_error) +
          position_error*u_norm <= upper""",
    "projection_value_certificate": r"""
        \exists real x,y,z,u_norm,dot_error,polar_error,nominal,translation;
          projection_value_terms(s,t,ux,uy,uz,rotation_error,position_error,upper,radius,
            x,y,z,u_norm,dot_error,polar_error,nominal,translation)""",
    "projection_certificate": """
        projection_value_certificate(s,*t,ux,uy,uz,rotation_error,position_error,upper,radius)""",
    "opposite_projections": """
        projection_certificate(a,ta,ux,uy,uz,ar,ap,upper_a,radius_a) &&
        projection_certificate(b,tb,-ux,-uy,-uz,br,bp,upper_b,radius_b)""",
    "pair_anchor_certificate": r"""
        \exists real upper_a,radius_a,upper_b,radius_b;
          opposite_projections(a,ta,b,tb,ux,uy,uz,ar,ap,br,bp,
            upper_a,radius_a,upper_b,radius_b) && upper_a+upper_b < 0""",
    "pair_separated": r"""
        \exists real ux,uy,uz; pair_anchor_certificate(a,ta,b,tb,ux,uy,uz,ar,ap,br,bp)""",
}
LEAN_LAYOUT = {
    "cProjectionColumn": """
        entries ⟨k.val, by omega⟩ * u 0 + entries ⟨3+k.val, by omega⟩ * u 1 +
        entries ⟨6+k.val, by omega⟩ * u 2""",
    "cProjectionGram": """
        r ⟨3*i.val, by omega⟩ * r ⟨3*j.val, by omega⟩ +
        r ⟨3*i.val+1, by omega⟩ * r ⟨3*j.val+1, by omega⟩ +
        r ⟨3*i.val+2, by omega⟩ * r ⟨3*j.val+2, by omega⟩""",
    "cColumnErrorSum": """
        |v 0-cProjectionColumn r u 0|+|v 1-cProjectionColumn r u 1|+
        |v 2-cProjectionColumn r u 2|""",
    "cLocalNominal": """
        | .box e => e 0*|u 0|+e 1*|u 1|+e 2*|u 2| ≤ upper
        | .cylinder r h => r * Real.sqrt (u 0*u 0+u 1*u 1)+h*|u 2| ≤ upper
        | .sphere a r => cProjectionDot a u+r*Real.sqrt (cProjectionSquare u) ≤ upper
        | .capsule a b r =>
            cProjectionDot a u+r*Real.sqrt (cProjectionSquare u) ≤ upper ∧
            cProjectionDot b u+r*Real.sqrt (cProjectionSquare u) ≤ upper
        | .convex vertices => ∀ j, cProjectionDot (vertices j) u ≤ upper""",
    "cLocalRadius": """
        | .box e => Real.sqrt (cProjectionSquare e) ≤ radius
        | .cylinder r h => Real.sqrt (r*r+h*h) ≤ radius
        | .sphere a r => Real.sqrt (cProjectionSquare a)+r ≤ radius
        | .capsule a b r => Real.sqrt (cProjectionSquare a)+r ≤ radius ∧
            Real.sqrt (cProjectionSquare b)+r ≤ radius
        | .convex vertices => ∀ j, Real.sqrt (cProjectionSquare (vertices j)) ≤ radius""",
}
LEAN_PAIR = {
    "CProjectionCertificate": """
        ∃ (rounded : Vector) (directionNorm dotError polarError nominal translation : ℝ),
          CProjectionTerms shape stored u rotationError positionError upper radius rounded
            directionNorm dotError polarError nominal translation""",
    "CPairCertificate": """
        ∃ aUpper aRadius bUpper bRadius : ℝ,
          CProjectionCertificate a ta u aRotation aPosition aUpper aRadius ∧
          CProjectionCertificate b tb (-u) bRotation bPosition bUpper bRadius ∧
          aUpper+bUpper < 0""",
}
# The inequality list is translated term by term.
TERMS = [
    ("shape_radius_covers(s,radius)", "(0 ≤ radius ∧ cLocalRadius radius shape)"),
    (
        "nominal_projection_covers(s,x,y,z,nominal)",
        "cLocalNominal rounded nominal shape",
    ),
    ("component_square_sum(ux,uy,uz)", "cProjectionSquare u"),
    ("pose_column_error_sum(t,ux,uy,uz,x,y,z)", "cColumnErrorSum stored.r u rounded"),
    (
        r"(\forallintegeri,j;0<=i<3&&0<=j<3==>4*\abs(pose_value_row_inner(t,i,j)-(i==j?1:0))<=polar_error)",
        "(∀ i j, 4*|cProjectionGram stored.r i j-(if i=j then 1 else 0)| ≤ polarError)",
    ),
    ("pose_value_determinant(t)>0", "0 < cPoseDeterminant stored.r"),
    ("pose_value_projection(t,ux,uy,uz)", "cProjectionDot stored.p u"),
    ("rotation_error", "rotationError"),
    ("position_error", "positionError"),
    ("polar_error", "polarError"),
    ("dot_error", "dotError"),
    ("u_norm", "directionNorm"),
    ("&&", "∧"),
    ("<=", "≤"),
]
CLEAR_POST = r"""ensures pair_clear_certified: \result == NC_COLLISION_CLEAR ==>
    pair_separated((nc_shape*)a,(nc_pose*)ta,(nc_shape*)b,(nc_pose*)tb,0,0,0,0);"""
CLEAR_THEOREM = """theorem clear_shapes_disjoint (a b : LocalShape) (ta tb : CPose)
    (hClear : ∃ u, CPairCertificate a ta b tb u 0 0 0 0) :
    Disjoint (posePoint (idealOrigin ta) '' {p | a.Contains p})
      (posePoint (idealOrigin tb) '' {p | b.Contains p}) := by"""


def require(condition, message):
    if not condition:
        raise ValueError(message)


def compact(text):
    return re.sub(r"\s+", "", text)


def c_body(source, name):
    matches = re.findall(
        r"\b(?:logic real|predicate)\s+"
        + name
        + r"(?:\{L\})?\([^)]*\)\s*=\s*(.*?);\s*(?=\*/|predicate\b|logic\b)",
        source,
        re.DOTALL,
    )
    require(len(matches) == 1, "Expected one C definition of " + name)
    return matches[0]


def lean_body(source, name):
    matches = re.findall(
        r"^def " + name + r"\b(.*?)(?=\n\n|\Z)", source, re.DOTALL | re.MULTILINE
    )
    require(len(matches) == 1, "Expected one Lean definition of " + name)
    separator = ":=" if ":=" in matches[0] else "\n"
    body = matches[0].partition(separator)[2]
    return body


def scalar(text):
    """Map C pose fields, vector entries, and scalar arguments to Lean indexes."""
    text = compact(text).replace("(real)", "")
    text = re.sub(r"\bt\.([rp])\[(\d)\]", r"\1\2", text)
    text = re.sub(r"\ba\[(\d)\]", r"p\1", text)
    for index, names in enumerate((("ux", "x"), ("uy", "y"), ("uz", "z"))):
        for name in names:
            text = re.sub(r"\b" + name + r"\b", f"u{index}", text)
    return text


def audit(c, layout, pair):
    for name, expected in C_STRUCTURED.items():
        require(compact(c_body(c, name)) == compact(expected), "C differs: " + name)
    for source, definitions in ((layout, LEAN_LAYOUT), (pair, LEAN_PAIR)):
        for name, expected in definitions.items():
            require(
                compact(lean_body(source, name)) == compact(expected),
                "Lean differs: " + name,
            )
    for c_name, lean_name in SCALARS.items():
        source = pair if lean_name == "cPoseDeterminant" else layout
        require(
            scalar(c_body(c, c_name)) == compact(lean_body(source, lean_name)),
            "Scalar formula differs: " + c_name,
        )
    translated = compact(c_body(c, "projection_value_terms"))
    for old, new in TERMS:
        require(old in translated, "Missing C term: " + old)
        translated = translated.replace(old, compact(new))
    require(
        translated == compact(lean_body(pair, "CProjectionTerms")),
        "Certificate inequalities differ",
    )
    start = c.index("nc_collision_status nc_shapes_collide(")
    contract = c[c.rindex("/*@", 0, start) : start]
    require(compact(CLEAR_POST) in compact(contract), "Missing public postcondition")
    require(compact(CLEAR_THEOREM) in compact(pair), "Missing separation theorem")


def negative_controls(c, layout, pair):
    mutations = {
        "touching_gap": ("c", "upper_a+upper_b < 0", "upper_a+upper_b <= 0"),
        "same_direction": (
            "c",
            "projection_certificate(b,tb,-ux,-uy,-uz,",
            "projection_certificate(b,tb,ux,uy,uz,",
        ),
        "missing_position_allowance": (
            "c",
            "position_error*u_norm <= upper",
            "0 <= upper",
        ),
        "determinant_sign": (
            "c",
            "(real)t.r[1]*((real)t.r[5]*t.r[6]-(real)t.r[3]*t.r[8])",
            "(real)t.r[1]*((real)t.r[3]*t.r[8]-(real)t.r[5]*t.r[6])",
        ),
        "nonzero_public_allowance": (
            "c",
            "(nc_shape*)b,(nc_pose*)tb,0,0,0,0);",
            "(nc_shape*)b,(nc_pose*)tb,0,1,0,0);",
        ),
        "capsule_endpoint": (
            "layout",
            "cProjectionDot b u+r*Real.sqrt (cProjectionSquare u) ≤ upper",
            "cProjectionDot a u+r*Real.sqrt (cProjectionSquare u) ≤ upper",
        ),
        "lean_gram_factor": ("pair", "4*|cProjectionGram", "3*|cProjectionGram"),
        "lean_position_allowance": (
            "pair",
            "positionError*directionNorm ≤ upper",
            "0 ≤ upper",
        ),
    }
    controls = {}
    for name, (target, old, new) in mutations.items():
        texts = {"c": c, "layout": layout, "pair": pair}
        require(texts[target].count(old) >= 1, "Missing mutation site: " + name)
        texts[target] = texts[target].replace(old, new)
        try:
            audit(**texts)
        except ValueError:
            controls[name] = True
        else:
            raise ValueError("Interface accepted mutation " + name)
    return controls


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core", type=Path, default=HERE / "candidate")
    parser.add_argument("--math", type=Path, default=HERE / "math")
    parser.add_argument(
        "--build",
        type=Path,
        default=HERE.parents[4] / "target/ik-c/research-collision-interface",
    )
    args = parser.parse_args()
    paths = {
        "c": args.core / "src/nc_collision.c",
        "layout": args.math / "ProjectionLayout.lean",
        "pair": args.math / "CollisionPair.lean",
    }
    texts = {name: path.read_text() for name, path in paths.items()}
    audit(**texts)
    controls = negative_controls(**texts)
    report = {
        "passed": True,
        "negative_controls": controls,
        "input_sha256": {
            str(path): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in (Path(__file__), *paths.values())
        },
        "scope": __doc__,
        "proves_c_execution": False,
        "proves_mathematics": False,
    }
    args.build.mkdir(parents=True, exist_ok=True)
    (args.build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(f"Collision C/Lean interface: matched, {len(controls)} controls rejected")


if __name__ == "__main__":
    main()
