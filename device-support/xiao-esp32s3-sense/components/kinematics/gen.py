"""The nc-lamp model as C data, made as the station's kinematics.rs makes it (Model::load, Collision::load): gen.py <folder with nc_lamp.urdf and nc_lamp.collision.json> <output.h>"""
import json, math, sys, xml.etree.ElementTree as ET
src, out = sys.argv[1:]; urdf = open(src + "/nc_lamp.urdf", "rb").read().replace(b"\r\n", b"\n"); r = ET.fromstring(urdf); c = json.load(open(src + "/nc_lamp.collision.json", encoding="utf8"))
BASE, TIP, POINT = "base_link", "head", [0.005, 0., -0.0895]                 # LIGHT_CENTRE there
I = ([1., 0., 0., 0., 1., 0., 0., 0., 1.], [0., 0., 0.])
def comp(a, b): return ([a[0][3*(i//3)]*b[0][i % 3] + a[0][3*(i//3)+1]*b[0][3+i % 3] + a[0][3*(i//3)+2]*b[0][6+i % 3] for i in range(9)], [a[1][i] + (a[0][3*i]*b[1][0] + a[0][3*i+1]*b[1][1] + a[0][3*i+2]*b[1][2]) for i in range(3)])
def vec(s): v = [float(x) for x in s.split()]; assert len(v) == 3 and all(map(math.isfinite, v)); return v
def org(o):
    if o is None: return I
    R, P, Y = vec(o.get("rpy", "0 0 0")); sr, cr, sp, cp, sy, cy = math.sin(R), math.cos(R), math.sin(P), math.cos(P), math.sin(Y), math.cos(Y)
    return ([cy*cp, cy*sp*sr-sy*cr, cy*sp*cr+sy*sr, sy*cp, sy*sp*sr+cy*cr, sy*sp*cr-cy*sr, -sp, cp*sr, cp*cr], vec(o.get("xyz", "0 0 0")))
by = {j.find("child").get("link"): j for j in r.findall("joint")}; chain = []; cur = TIP
while cur != BASE: chain.append(by[cur]); cur = by[cur].find("parent").get("link")
fixed = I; frames = {BASE: (-1, I)}; joints = []
for j in reversed(chain):
    fixed = comp(fixed, org(j.find("origin"))); kid = j.find("child").get("link")
    if j.get("type") == "fixed": frames[kid] = (len(joints)-1, fixed); continue
    assert j.get("type") in ("revolute", "prismatic") and j.find("mimic") is None
    x = j.find("axis"); a = vec(x.get("xyz")) if x is not None else [1., 0., 0.]; n = math.hypot(math.hypot(a[0], a[1]), a[2]); l = j.find("limit")
    joints.append((fixed, [v/n for v in a], float(l.get("lower")), float(l.get("upper")), j.get("type"), j.get("name"))); fixed = I; frames[kid] = (len(joints)-1, I)
tip = comp(fixed, (I[0], POINT)); assert c["joint_ranges"] == {}, "the solver's limits would be narrower than those of the motion: not made here"
h = lambda v: "{" + ", ".join(float(x).hex() for x in v) + "}"; pose = lambda p: "{%s, %s}" % (h(p[0]), h(p[1])); S = c["shapes"]; ign = [set(x) for x in c["ignored_pairs"]]
q = lambda b: '"' + "".join(chr(x) if 32 <= x < 127 and x not in b'"\\?' else "\\%03o" % x for x in b) + '"'
o = ["// made by gen.py: do not change", "#define JOINTS %d" % len(joints), "static const nc_model MODEL = {%d, {" % len(joints)]
o += [" {%s, %s, %s, %s, %s}," % (pose(p), h(a), lo.hex(), up.hex(), "NC_REVOLUTE" if k == "revolute" else "NC_PRISMATIC") for p, a, lo, up, k, _ in joints]
o += ["}, %s};" % pose(tip), "static const char *const JOINT[JOINTS] = {%s};" % ", ".join(q(j[5].encode()) for j in joints), "static const double TIP_POINT[3] = %s;" % h(POINT)]
o += ['#define MODEL_NAME %s' % q(r.get("name").encode()), '#define BASE_LINK "%s"' % BASE, '#define TIP_LINK "%s"' % TIP]
o += ["static const double VERTEX[][3] = {"] + [h(v) + "," for s in S for v in s["vertices"]] + ["};", "#define PARTS %d" % len(S), "static const struct { const char *name; int link; uint32_t first, count; nc_pose local; } PART[PARTS] = {"]; at = 0
for s in S: L, p = frames[s["link"]]; o.append(' {%s, %d, %d, %d, %s},' % (q(s["part"].encode()), L, at, len(s["vertices"]), pose(p))); at += len(s["vertices"])
own, table = [], []
for b, y in enumerate(S):
    for a, x in enumerate(S[:b]):
        if frames[x["link"]][0] != frames[y["link"]][0] and {x["part"], y["part"]} not in ign and not x.get("table_only") and not y.get("table_only"): own.append((a, b))
    if frames[y["link"]][0] >= 0: table.append((b, len(S)))
o += ["};", "#define OWN_PAIRS %d" % len(own), "#define PAIRS %d                         // the last ones with the table" % len(own + table), "static const nc_collision_pair PAIR[PAIRS] = {%s};" % ", ".join("{%d, %d}" % p for p in own + table)]
o += ["static const char URDF[] ="] + ["    " + q(l) for l in urdf.splitlines(True)] + ["    ;", ""]
open(out, "w", newline="\n").write("\n".join(o))
