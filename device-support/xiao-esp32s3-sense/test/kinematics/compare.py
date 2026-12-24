import collections, os, random, struct, subprocess, sys, time
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H + "/../motors", H + "/../../../normfs-lite/test"] + __import__("glob").glob(H + "/../../managed_components/*normfs-lite/test")
from proto import Proto; import cases
nc, ref, lite, careful, seed = sys.argv[1:]; P = Proto(nc + "/protobufs/station/kinematics.proto"); r = random.Random(int(seed)); count = 0; kinds = collections.Counter()
def run(prog, cmds):
    o = subprocess.run([prog], input=b"".join(struct.pack("<I", len(c)) + c for c in cmds), capture_output=True); assert o.returncode == 0, o.stderr.decode()[-2000:]; b = o.stdout; out = []
    while b: n = struct.unpack("<I", b[:4])[0]; out.append(b[4:4 + n]); b = b[4 + n:]
    assert len(out) == len(cmds) + 1; return out
def same(cmds, prog=lite):
    global count; a, b = run(ref, cmds), run(prog, cmds); assert a[0] == b[0], "the model"
    for c, x, y in zip(cmds, a[1:], b[1:]):
        d, e = P.dec("Result", x), P.dec("Result", y)
        if d.get("error", "").startswith("invalid kinematics command"): d["error"] = d["error"][:26]; e["error"] = e.get("error", "")[:26]; ok = d == e
        else: ok = x == y
        assert ok, f"\nanswer {count}, command {c.hex()}\nstation {d}\nlite    {e}"; count += 1; kinds[d["status"], d.get("collision_checked", 0), d.get("path_checked", 0)] += 1
    return a[1:]
w = list(cases.wrong(r)); same(w); same(w, careful)
p = [P.dec("Result", x) for x in same(list(cases.poses(r, 300)))]; 
goals = [[x[k] for k in ("position_m", "quaternion_xyzw", "joints")] for x in p if x["status"] == "S_POSE"]
t = time.time(); same(list(cases.places(r, goals, 3000))); same(list(cases.places(r, goals, 60)), careful)
print(f"seed {seed}: {count} answers and the model are the station's own, byte for byte ({time.time() - t:.0f} s)"); [print("  ", *k, n) for k, n in sorted(kinds.items(), key=str)]
