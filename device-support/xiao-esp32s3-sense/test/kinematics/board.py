#!/usr/bin/env python3
"""Asks a board with -DLAMP=1 about the arm and compares with the station's own solver: board.py <norma-core folder> <ip> <kin-ref, made by run.sh> [number of places]. Nothing moves."""
import glob, json, os, random, socket, struct, subprocess, sys, time, urllib.request
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H + "/../motors", H + "/../../../normfs-lite/test"] + glob.glob(H + "/../../managed_components/*normfs-lite/test")
import pb, cases; from proto import Proto
nc, IP, ref = sys.argv[1:4]; many = int(sys.argv[4]) if len(sys.argv) > 4 else 30; P = Proto(nc + "/protobufs/station/kinematics.proto", nc + "/protobufs/station/commands.proto"); bad = 0; r = random.Random(5)
def ok(x, w, more=""):
    global bad; bad += not x; print("ok  " if x else "FAIL", w, more, flush=True)
class Client:
    def __init__(s): s.n = 0; s.s = socket.create_connection((IP, 8888), 5); s.s.settimeout(15); s.b = b""
    def get(s):
        while len(s.b) < 8 or len(s.b) < 8 + struct.unpack("<Q", s.b[:8])[0]: d = s.s.recv(1 << 20); assert d, "closed"; s.b += d
        n = struct.unpack("<Q", s.b[:8])[0]; m, s.b = s.b[8:8 + n], s.b[8 + n:]; return m
    def ask(s, m): s.s.sendall(struct.pack("<Q", len(m)) + m)
    def write(s, q, recs): s.n += 1; s.ask(pb.write(s.n, q, recs)); s.get()
    def read(s, q, at=0, limit=1000, tail=False):
        s.n += 1; s.ask(pb.read(s.n, q, offset=at.to_bytes(8, "little"), limit=limit, tail=tail, step=1)); out = []
        while True:
            f = dict(pb.fields(pb.fields(s.get())[0][1])); k = f.get(2, 0)
            if 10 in f: out.append((int.from_bytes(dict(pb.fields(f[10]))[1], "little"), f.get(11, b"")))
            elif k >= 2: return out
status = lambda: json.load(urllib.request.urlopen(f"http://{IP}/api/status", timeout=9))
def expected(cmds):
    b = subprocess.run([ref], input=b"".join(struct.pack("<I", len(c)) + c for c in cmds), capture_output=True, check=True).stdout; out = []
    while b: n = struct.unpack("<I", b[:4])[0]; out.append(b[4:4 + n]); b = b[4 + n:]
    return out[0], [P.dec("Result", x) for x in out[1:]]
def ask(cmds, at_once=8, sec=300):
    """Sends them, a few waiting at a time, and gives the answers in the same order"""
    c = Client(); e = c.read("kinematics/results", 0, 1, True); at = e[-1][0] if e else -1; ids = [os.urandom(8) for _ in cmds]; got = {}; sent = 0; end = time.time() + sec
    while len(got) < len(cmds) and time.time() < end:
        if sent < len(cmds) and sent - len(got) <= at_once // 2:
            now = range(sent, min(len(cmds), len(got) + at_once)); sent = now.stop
            for g in range(now.start, now.stop, 16): c.write("commands", [P.enc("StationCommandsPack", {"pack_id": ids[g], "commands": [{"command_id": ids[i], "type": 9, "body": cmds[i]} for i in range(g, min(g + 16, now.stop))]})])
        for i, d in c.read("kinematics/results", at + 1): at = i; x = P.dec("Result", d); assert x["command_id"] not in got, "two answers"; got[x["command_id"]] = x
        time.sleep(0.1); c.s.settimeout(15)
    return [got.get(i) for i in ids]
def near(a, b):
    if isinstance(a, float) or isinstance(b, float): return abs(a - b) <= 1e-9
    if isinstance(a, list) and isinstance(b, list): return len(a) == len(b) and all(map(near, a, b))
    return a == b
def compare(got, want, what):
    miss = []
    for g, w in zip(got, want):
        if g is None: miss.append("no answer"); continue
        g, w = [{k: v for k, v in x.items() if k not in ("command_id", "monotonic_stamp_ns", "local_stamp_ns", "app_start_id")} for x in (g, w)]
        if w.get("error", "").startswith("invalid kinematics"): g["error"] = g.get("error", "")[:26]; w["error"] = w["error"][:26]
        if g.keys() != w.keys() or not all(near(g[k], w[k]) for k in w): miss.append((g, w))
    ok(not miss, what, f"{len(want)}" if not miss else (len(miss), miss[0]))
a = status(); poses = list(cases.poses(r, 24)); model, want = expected(poses)
e = [P.dec("ModelEvent", d) for _, d in Client().read("kinematics/models", 0, 100)]; ok(e[-1]["type"] == "MET_ADD" if "type" in e[-1] else True, "the model is listed", f"{len(e)} time(s)"); ok(e[-1]["model"] == P.dec("Model", model), "and is the station's own", len(e[-1]["model"]["urdf"]))
for p in ("web_path", "collision_web_path"):
    try: n = len(__import__("gzip").decompress(urllib.request.urlopen(urllib.request.Request(f"http://{IP}:8889{e[-1]['model'][p]}", headers={"Accept-Encoding": "gzip"}), timeout=9).read()))
    except OSError as x: n = str(x)
    ok(isinstance(n, int), f"{p} is there", n)
compare(ask(poses), want, "poses"); goals = [[x[k] for k in ("position_m", "quaternion_xyzw", "joints")] for x in want if x["status"] == "S_POSE"]
w = [x for x in cases.wrong(r) if len(x) < 480][:55]; compare(ask(w), expected(w)[1], "wrong commands")
c = list(cases.places(r, goals, many)); want = expected(c)[1]; t = time.time(); got = ask(c); compare(got, want, "places"); s = status()
print("    ", {k: sum(x["status"] == k for x in want) for k in {x["status"] for x in want}}, f"{(time.time() - t) / many:.2f} s each | longest {s['arm']['longestMs']} ms, stack left {s['arm']['stackFree']}")
print("     camera", {k: (a["cam"][k], s["cam"][k]) for k in ("fps", "quality", "skipped", "waiting")}, "card lost", s["card"]["lost"], "| free", {k: (a[k], s[k]) for k in ("heap", "heapMaxDma", "psram")}); ok(s["cam"]["skipped"] == a["cam"]["skipped"] and s["card"]["lost"] == a["card"]["lost"], "no picture and no record lost")
slow = [x for x, y in zip(c, want) if y.get("path_checked")][:2]; x = ask(slow + poses * 2 + poses[:12], 1000); k = [y and y["status"] for y in x]; ok(None not in k and "S_BUSY" in k, "each question gets one answer, too many get busy", {j: k.count(j) for j in set(k)})
print("ALL OK" if not bad else f"{bad} WRONG"); sys.exit(bad > 0)
