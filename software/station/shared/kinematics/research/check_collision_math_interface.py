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
C_SCENE = {
    "scene_placement": r"""
        pose_quality(&s->local) &&
        (s->link == -1 || 0 <= s->link < m->count) &&
        (s->link == -1 ==> fk_trace_equal(s->local,t) && rotation == 0 && position == 0) &&
        (s->link != -1 ==> fk_trace_compose(w->links[s->link],s->local,t) &&
          budget_trace_complete(m,q,s->link+1,&s->local,rotation,position))""",
    "pair_value_separated": r"""
        \exists real ux,uy,uz,upper_a,radius_a,upper_b,radius_b;
          projection_value_certificate(a,ta,ux,uy,uz,ar,ap,upper_a,radius_a) &&
          projection_value_certificate(b,tb,-ux,-uy,-uz,br,bp,upper_b,radius_b) &&
          upper_a+upper_b < 0""",
    "shapes_certified": r"""
        \exists nc_pose ta,tb; \exists real ar,ap,br,bp;
          scene_placement(m,q,w,a,ta,ar,ap) && scene_placement(m,q,w,b,tb,br,bp) &&
          pair_value_separated(a,ta,b,tb,ar,ap,br,bp)""",
    "scene_pair_certified": """
        scene->pairs[i].a < scene->shape_count && scene->pairs[i].b < scene->shape_count &&
        scene->pairs[i].a != scene->pairs[i].b &&
        shapes_certified(m,q,w,&scene->shapes[scene->pairs[i].a],
          &scene->shapes[scene->pairs[i].b])""",
}
LEAN_SCENE = {
    "ScenePlacement": """
        0 < determinantPolynomial s.attachment.r ∧
        (s.link = -1 ∨ 0 ≤ s.link ∧ s.link < chain.count) ∧
        (s.link = -1 → s.attachment = stored ∧ rotation = 0 ∧ position = 0) ∧
        (s.link ≠ -1 → TraceCompose (chain.links s.link.toNat) s.attachment stored ∧
          BudgetComplete chain.count chain.origins chain.kinds chain.q (s.link+1) s.attachment
            rotation position)""",
    "ScenePairCertified": """
        ∃ (ha : pair.1 < count) (hb : pair.2 < count), pair.1 ≠ pair.2 ∧
          ∃ (ta tb : CPose) (ar ap br bp : ℝ),
            ScenePlacement chain (shapes ⟨pair.1, ha⟩) ta ar ap ∧
            ScenePlacement chain (shapes ⟨pair.2, hb⟩) tb br bp ∧
            ∃ u, CPairCertificate (shapes ⟨pair.1, ha⟩).shape ta (shapes ⟨pair.2, hb⟩).shape tb u
              ar ap br bp""",
}
SCENE_POSTS = (
    r"""ensures scene_clear_model: \result == NC_COLLISION_CLEAR ==>
        \old(model_quality((nc_model*)m));""",
    r"""ensures scene_clear_links: \result == NC_COLLISION_CLEAR ==>
        fk_trace_prefix((nc_model*)m,(double*)q,kinematics,m->count);""",
    r"""ensures scene_clear_pairs: \result == NC_COLLISION_CLEAR ==>
        (\forall integer j; 0 <= j < scene->pair_count ==>
          scene_pair_certified((nc_model*)m,(double*)q,kinematics,(nc_scene*)scene,j));""",
)
SCENE_THEOREM = """
    (hTrace : TracePrefix reduced libmS libmC chain.count chain.origins chain.links chain.kinds
      chain.axes chain.q)
    (hAxis : ∀ j < chain.count, 0 < vectorSq (chain.axes j))
    (hOrigin : ∀ j < chain.count, 0 < determinantPolynomial (chain.origins j).r)
    (hClear : ∀ pair ∈ pairs, ScenePairCertified chain shapes pair) :
    ∀ pair ∈ pairs, ∃ a b : Fin count, a.val = pair.1 ∧ b.val = pair.2 ∧ a ≠ b ∧
      Disjoint (idealRegion chain (shapes a)) (idealRegion chain (shapes b)) := by"""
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

# The motion cover of nc_motion.c against PointwiseCovered of MotionCertificate.lean.
C_MOTION = {
    "motion_point": r"""
        \exists real a, b;
          left <= a <= t <= b <= right && motion_interval(m,start,goal,low,high,depth,a,b)""",
    "motion_cover": r"""
        left <= right && \forall real t; left <= t <= right ==>
          motion_point(m,start,goal,low,high,depth,left,right,t)""",
}
LEAN_MOTION = {
    "PointwiseCovered": """
        left ≤ right ∧ ∀ t, left ≤ t → t ≤ right →
          ∃ a b, left ≤ a ∧ a ≤ t ∧ t ≤ b ∧ b ≤ right ∧ certified a b""",
}
MOTION_THEOREM = """theorem pointwise_motion_holds (certified : ℝ → ℝ → Prop) (property : ℝ → Prop)
    (lower upper : ℝ)
    (hInterval : ∀ left right, certified left right → lower ≤ left → right ≤ upper →
      ∀ t, left ≤ t → t ≤ right → property t)
    (left right : ℝ) (h : PointwiseCovered certified left right) (hl : lower ≤ left)
    (hr : right ≤ upper) : left ≤ right ∧ ∀ t, left ≤ t → t ≤ right → property t := by"""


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


def contract_before(c, declaration):
    start = c.index(declaration)
    return compact(c[c.rindex("/*@", 0, start) : start])


def audit(c, layout, pair, scene):
    for name, expected in (C_STRUCTURED | C_SCENE).items():
        require(compact(c_body(c, name)) == compact(expected), "C differs: " + name)
    for source, definitions in (
        (layout, LEAN_LAYOUT),
        (pair, LEAN_PAIR),
        (scene, LEAN_SCENE),
    ):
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
    contract = contract_before(c, "nc_collision_status nc_shapes_collide(")
    require(compact(CLEAR_POST) in contract, "Missing public postcondition")
    contract = contract_before(c, "\nnc_collision_status nc_scene_check(")
    for post in SCENE_POSTS:
        require(compact(post) in contract, "Missing scene postcondition")
    require(compact(SCENE_THEOREM) in compact(scene), "Missing scene theorem")
    require(compact(CLEAR_THEOREM) in compact(pair), "Missing separation theorem")


def audit_motion(motion_c, motion):
    for name, expected in C_MOTION.items():
        require(
            compact(c_body(motion_c, name)) == compact(expected), "C differs: " + name
        )
    for name, expected in LEAN_MOTION.items():
        require(
            compact(lean_body(motion, name)) == compact(expected),
            "Lean differs: " + name,
        )
    require(compact(MOTION_THEOREM) in compact(motion), "Missing cover theorem")


def motion_negative_controls(motion_c, motion):
    mutations = {
        "cover_interval_unbounded": (
            "motion_c",
            "left <= a <= t <= b <= right && motion_interval(",
            "motion_interval(",
        ),
        "cover_single_point": (
            "motion_c",
            "left <= right && \\forall real t; left <= t <= right ==>",
            "left <= right && \\forall real t; t == left ==>",
        ),
        "lean_cover_unbounded": (
            "motion",
            "left ≤ a ∧ a ≤ t ∧ t ≤ b ∧ b ≤ right ∧",
            "",
        ),
    }
    controls = {}
    for name, (target, old, new) in mutations.items():
        texts = {"motion_c": motion_c, "motion": motion}
        require(texts[target].count(old) >= 1, "Missing mutation site: " + name)
        texts[target] = texts[target].replace(old, new)
        try:
            audit_motion(**texts)
        except ValueError:
            controls[name] = True
        else:
            raise ValueError("Interface accepted mutation " + name)
    return controls


def negative_controls(c, layout, pair, scene):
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
        "scene_previous_link_budget": (
            "c",
            "budget_trace_complete(m,q,s->link+1,&s->local,rotation,position)",
            "budget_trace_complete(m,q,s->link,&s->local,rotation,position)",
        ),
        "scene_omitted_last_pair": (
            "c",
            "(\\forall integer j; 0 <= j < scene->pair_count ==>\n          scene_pair_certified(",
            "(\\forall integer j; 0 <= j < scene->pair_count-1 ==>\n          scene_pair_certified(",
        ),
        "lean_scene_link_index": (
            "scene",
            "chain.links s.link.toNat",
            "chain.links (s.link+1).toNat",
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
        texts = {"c": c, "layout": layout, "pair": pair, "scene": scene}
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
    parser.add_argument("--core", type=Path, default=HERE.parent)
    parser.add_argument("--math", type=Path, default=HERE / "math")
    parser.add_argument(
        "--build",
        type=Path,
        default=HERE.parents[4] / "target/ik-c/research-collision-interface",
    )
    args = parser.parse_args()
    header = args.core / "src/nc_scene.h"
    motion_source = args.core / "src/nc_motion.c"
    motion_path = args.math / "MotionCertificate.lean"
    paths = {
        "c": args.core / "src/nc_collision.c",
        "layout": args.math / "ProjectionLayout.lean",
        "pair": args.math / "CollisionPair.lean",
        "scene": args.math / "CollisionScene.lean",
    }
    texts = {name: path.read_text() for name, path in paths.items()}
    texts["c"] = header.read_text() + texts["c"]
    audit(**texts)
    controls = negative_controls(**texts)
    motion_texts = {
        "motion_c": motion_source.read_text(),
        "motion": motion_path.read_text(),
    }
    audit_motion(**motion_texts)
    controls |= motion_negative_controls(**motion_texts)
    report = {
        "passed": True,
        "negative_controls": controls,
        "input_sha256": {
            str(path): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in (
                Path(__file__),
                header,
                *paths.values(),
                motion_source,
                motion_path,
            )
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
