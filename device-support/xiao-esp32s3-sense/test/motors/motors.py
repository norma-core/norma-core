#!/usr/bin/env python3
"""The motor driver of this firmware next to the real one: both get the same simulated arms and the same commands, then all their records are compared.
Usage in WSL: python3 test/motors/motors.py <norma-core folder> [commands|calibrate6|calibrate8|troubles]. Needs ~/st3215-ref (reference.sh) and the lite driver (build.sh)."""
import glob, os, shutil, signal, socket, struct, subprocess, sys, tempfile, time
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H] + glob.glob(H + "/../../../normfs-lite/test") + glob.glob(H + "/../../managed_components/*normfs-lite/test")
import pb; from arm import so101, elrobot, Remote; from proto import Proto
N = sys.argv[1]; WHAT = sys.argv[2] if len(sys.argv) > 2 else "commands"; P = Proto(N + "/protobufs/drivers/st3215/st3215.proto", N + "/protobufs/station/commands.proto")
R = os.environ.get("REFDIR", os.path.expanduser("~/st3215-ref")); T = tempfile.mkdtemp(prefix="motors-", dir="/dev/shm"); checks = 0; procs = []; INST = "ab" * 32
def ok(c, what):
    global checks
    checks += 1
    if not c: print(f"FAIL {WHAT}: {what}\nfolder kept: {T}", flush=True); [p.kill() for p in procs if p.poll() is None]; os._exit(1)
class Client:
    def __init__(s, port): s.s = socket.create_connection(("127.0.0.1", port), 5); s.s.settimeout(15); s.b = b""; s.n = 0
    def send(s, m): s.s.sendall(struct.pack("<Q", len(m)) + m)
    def get(s):
        while len(s.b) < 8 or len(s.b) < 8 + struct.unpack("<Q", s.b[:8])[0]:
            d = s.s.recv(1 << 20); ok(d, "connection closed"); s.b += d
        n = struct.unpack("<Q", s.b[:8])[0]; m, s.b = s.b[8:8 + n], s.b[8 + n:]; return m
    def write(s, q, recs):
        s.n += 1; s.send(pb.write(s.n, q, recs)); s.get()
    def read(s, q, at=0, limit=10 ** 8, tail=False):
        s.n += 1; s.send(pb.read(s.n, q, offset=at.to_bytes(8, "little"), limit=limit, tail=tail, step=1)); out = []
        while True:
            f = dict(pb.fields(pb.fields(s.get())[0][1])); r = f.get(2, 0)
            if 10 in f: out.append((int.from_bytes(dict(pb.fields(f[10]))[1], "little"), f.get(11, b"")))
            elif r >= 2: return out
class Station:
    def __init__(s, real, arms):                             # arms: {serial: Arm}
        s.real, s.arms, s.dir = real, arms, f"{T}/{'real' if real else 'lite'}"; os.path.isdir(s.dir) or os.mkdir(s.dir); s.ids = 0; s.start()
    def start(s):
        k = socket.create_server(("127.0.0.1", 0)); s.port = k.getsockname()[1]; k.close(); s.log = open(f"{s.dir}.log", "a"); e = {**os.environ, "RUST_LOG": "warn", "ST3215_PORTS": ",".join(f"{a.path}={n}" for n, a in s.arms.items())}
        s.p = subprocess.Popen([R + "/target/release/st3215-ref", str(s.port), s.dir] if s.real else [R + "/lite", str(s.port), s.dir, INST], env=e, stdout=s.log, stderr=s.log); procs.append(s.p); s.from_ = 0
        for _ in range(500):
            try: s.c = Client(s.port); break
            except OSError: time.sleep(0.02); ok(s.p.poll() is None, "ended: " + open(f"{s.dir}.log").read()[-2000:])
    def stop(s):
        s.p.send_signal(signal.SIGTERM); r = s.p.wait(20); l = open(f"{s.dir}.log").read(); ok("Sanitizer" not in l and "runtime error" not in l and "Uninit" not in l, l[-5000:]); ok(r == 0, f"ended with {r}: {l[-1500:]}")
    def inference(s): r = s.c.read("st3215/inference", 0, 1, True); return P.dec("InferenceState", r[-1][1]) if r else {}
    def bus(s, n): return s.sorted_({"motors": [], **next((b for b in s.inference().get("buses", []) if b["bus"]["serial_number"] == n), {})})
    def sorted_(s, b): b["motors"].sort(key=lambda m: m["id"]); return b
    def until(s, f, what, t=8):
        end = time.time() + t
        while not f():
            ok(time.time() < end, f"{'real' if s.real else 'lite'}: {what}"); time.sleep(0.01)
    def cmd(s, bus, wait=True, id=None, type=0, **c):
        s.ids += 1; id = id or b"C%d" % s.ids; body = P.enc("Command", {"target_bus_serial": bus, **c}); s.c.write("commands", [P.enc("StationCommandsPack", {"pack_id": id, "commands": [{"command_id": id, "type": type, "body": body}]})]); end = time.time() + 25
        while wait:
            for i, d in s.c.read("st3215/rx", s.from_):
                s.from_ = i + 1; e = P.dec("RxEnvelope", d)
                if e.get("command", {}).get("command_id") == id and e["signal_type"] != "ST3215_COMMAND": time.sleep(0.06); return e["signal_type"]
            ok(time.time() < end, f"{'real' if s.real else 'lite'}: no answer to {c}"); time.sleep(0.01)
STAMPS = ("monotonic_stamp_ns", "local_stamp_ns", "app_start_id", "system_stamp_ns", "port_name", "rx_pointer", "rx_uintn_ptr", "last_inference_queue_ptr")
def bare(x): return {k: bare(v) for k, v in x.items() if k not in STAMPS} if isinstance(x, dict) else [bare(v) for v in x] if isinstance(x, list) else x
def stamps(s, recs, m):                                      # there, growing, and pointers that point to something
    seen = {}                                                # the stamps grow per bus: the real one has a task for each
    for i, d in recs:
        e = P.dec(m, d); n = e.get("target_bus_serial") or e.get("bus", {}).get("serial_number"); last = seen.get(n, 0); t = e.get("monotonic_stamp_ns", last); ok(t >= last and t > 0 and e.get("local_stamp_ns", 0) > 1.7e18 and 1.7e9 < e.get("app_start_id", 0) < 1e10, f"{'real' if s.real else 'lite'}: stamps {i} {last} {e}"); seen[n] = t
def equal(a, b, what):
    if a == b: return ok(True, what)
    if isinstance(a, dict): a, b = [[(k, v) for k, v in x.items() if not isinstance(v, list)] + [(k, i, y) for k, v in x.items() if isinstance(v, list) for i, y in enumerate(v)] for x in (a, b)]
    for i, (x, y) in enumerate(zip(a, b)):
        if x != y: ok(False, f"{what}, number {i} of {len(a)} and {len(b)}\n real {x}\n lite {y}\n before {a[max(0, i - 2):i]}")
    ok(False, f"{what}: {len(a)} and {len(b)}, more: {(a + b)[min(len(a), len(b)):][:3] if len(a) > len(b) else b[len(a):][:3]}")
def events(s, serial, skip=("ST3215_DRIVE_STATE", "ST3215_ERROR")): return [bare(e) for e in (P.dec("RxEnvelope", d) for _, d in s.c.read("st3215/rx")) if e["signal_type"] not in skip and e["bus"]["serial_number"] == serial]
def both(f): return [f(s) for s in S]
def pos(b, m): r = next(x for x in b["motors"] if x["id"] == m)["state"]; return r[0x38] | r[0x39] << 8
def le(v): return v.to_bytes(2, "little")
def regs(s): return {n: [(m.id, bytes(m.r[:0x38]).hex()) for m in a.m] for n, a in s.arms.items()}
def compare():
    for serial in S[0].arms: equal(*both(lambda s: events(s, serial)), f"events of {serial}")
    equal(*both(lambda s: [bare(P.dec("TxEnvelope", d)) for _, d in s.c.read("st3215/tx")]), "st3215/tx")
    metas = both(lambda s: [bare(P.dec("MetaEnvelope", d)) for _, d in s.c.read("st3215/meta")])
    for m in metas: [e.get("arcs", []).sort(key=lambda a: a["motor_id"]) for e in m]
    equal(*metas, "st3215/meta")
    for s in S:
        for q, m in (("rx", "RxEnvelope"), ("tx", "TxEnvelope")): stamps(s, s.c.read("st3215/" + q), m)
        inf = s.c.read("st3215/inference"); have = {i for i, _ in s.c.read("st3215/rx")}
        for i, d in inf[::7]:
            for b in P.dec("InferenceState", d).get("buses", []):
                for m in b["motors"] if "motors" in b else []: ok(int.from_bytes(m["rx_pointer"], "little") in have and b["app_start_id"] > 0, f"{'real' if s.real else 'lite'}: rx_pointer {m}")
def state_of(s): r = bare(s.inference()); [s.sorted_(b) for b in r["buses"]]; r["buses"].sort(key=lambda b: b["bus"]["serial_number"]); [m.update(state=m.get("state", b"")[:0x38].hex()) for b in r["buses"] for m in b.get("motors", [])]; return r

try:
    K = 12
    S = [Station(real, {n: a for n, a in (("ARM6", Remote(so101, K)), ("ARM8", Remote(elrobot, K, echo=not real))) if not WHAT.startswith("cal") or n[-1] == WHAT[-1]}) for real in (True, False)]        # the lite one also has an adapter that echoes
    both(lambda s: (s.c.write("inference-states", [b"x"]), s.until(lambda: [len(s.bus(n)["motors"]) for n in s.arms] == [{"ARM6": 6, "ARM8": 8}[n] for n in s.arms], "all motors"))); time.sleep(0.2)
    if WHAT == "commands":
        equal(*both(state_of), "the first state")
        for s in S:
            A = "ARM6"; g = "ST3215_COMMAND_SUCCESS"
            ok(s.cmd(A, write={"motor_id": 2, "address": 0x28, "value": b"\1"}) == g, "torque"); ok(s.cmd(A, write={"motor_id": 2, "address": 0x2A, "value": le(1500)}) == g, "goal")
            s.until(lambda: pos(s.bus(A), 2) == 1500, "motor 2 arrives"); ok(s.cmd(A, reg_write={"motor_id": 2, "address": 0x2A, "value": le(1000)}) == g, "reg write"); time.sleep(0.1); ok(pos(s.bus(A), 2) == 1500, "still there")
            ok(s.cmd(A, action={"motor_id": 2}) == g, "action"); s.until(lambda: pos(s.bus(A), 2) == 1000, "and now it moves")
            ok(s.cmd(A, sync_write={"address": 0x28, "motors": [{"motor_id": i, "value": b"\1"} for i in range(1, 7)]}) == g, "sync"); ok(s.cmd(A, sync_write={"address": 0x2A, "motors": [{"motor_id": i, "value": le(v)} for i, v in ((1, 1000), (3, 2000), (5, 3000))]}) == g, "sync goal")
            s.until(lambda: [pos(s.bus(A), m) for m in (1, 3, 5)] == [1000, 2000, 3000], "all arrive"); ok(s.cmd(A, sync_write={"address": 1}) == g, "empty sync")
            ok(s.cmd(A, write={"motor_id": 9, "address": 1, "value": b"x"}) == "ST3215_COMMAND_FAILED", "nobody has id 9"); s.cmd(A); s.cmd(A, stop_auto_calibrate={"stop": True}); s.cmd(A, write={"motor_id": 1, "address": 0x29})
            s.cmd("NOT HERE", False, action={"motor_id": 1}); s.cmd(A, False, type=1, action={"motor_id": 1}); s.c.write("commands", [b"\xff\xff\xff", b"", P.enc("StationCommandsPack", {"commands": [{"command_id": b"bad", "body": b"\x52\x05\x01"}]})])
            ok(s.cmd(A, reset={"motor_id": 4}) == g, "reset"); ok(s.cmd(A, write={"motor_id": 6, "address": 5, "value": b"\7"}) == g, "new id"); s.until(lambda: sorted(m["id"] for m in s.bus(A)["motors"]) == [1, 2, 3, 4, 5, 7, 9], "6 is 7 now")
            ok(s.cmd(A, write={"motor_id": 7, "address": 5, "value": b"\6"}) == g, "old id"); s.until(lambda: sorted(m["id"] for m in s.bus(A)["motors"]) == [1, 2, 3, 4, 5, 6, 9], "and back")
            B = "ARM8"; ok(s.cmd(B, reset_calibration={"reset": True}) == g, "reset ranges"); s.until(lambda: next(m for m in s.bus(B)["motors"] if m["id"] == 1).get("range_max", 0) == next(m for m in s.bus(B)["motors"] if m["id"] == 1).get("range_min", 0), "no range")
            s.cmd(B, sync_write={"address": 0x28, "motors": [{"motor_id": i, "value": b"\1"} for i in range(1, 9)]})
            for m, stops in ((1, (900, 3000)), (6, (100, 1500, 3900, 200))):
                for v in stops: s.cmd(B, write={"motor_id": m, "address": 0x2A, "value": le(v)}); time.sleep(0.8)
            time.sleep(0.3)
        for s in S:                                          # positions between the ends differ from run to run, the ends must not
            for m, lo, hi in ((1, 900, 3000), (6, 100, 2004)): r = next(x for x in s.bus("ARM8")["motors"] if x["id"] == m); ok((r["range_min"], r["range_max"]) == (lo, hi), f"range of {m}: {r['range_min']} {r['range_max']}")
        ok(all(x == "ST3215_COMMAND_SUCCESS" for x in both(lambda s: s.cmd("ARM8", freeze_calibration={"freeze": True}))), "freeze what was seen"); time.sleep(0.3); equal(*both(regs), "all registers after a freeze")
        ok(all(x == "ST3215_COMMAND_SUCCESS" for x in both(lambda s: s.cmd("ARM6", freeze_calibration={"freeze": True, "arcs": [{"motor_id": i, "min_angle": 3500 if i == 4 else 100 * i, "max_angle": 3000 - 400 * i, "midpoint": 2000 + i} for i in range(1, 7)]}))), "freeze given arcs")
        time.sleep(0.4); equal(*both(regs), "all registers"); equal(*both(state_of), "the state"); compare()
        both(lambda s: s.stop()); both(lambda s: s.start()); both(lambda s: s.until(lambda: [len(s.bus(n)["motors"]) for n in ("ARM6", "ARM8")] == [6, 8], "all motors again")); time.sleep(0.3); equal(*both(state_of), "ranges after a new start")
    if WHAT == "troubles":
        for s in S:
            a = s.arms["ARM6"]; a.set(bits={3: 1, 4: 0x24}); time.sleep(0.3); ok(s.cmd("ARM6", action={"motor_id": 3}) == "ST3215_COMMAND_FAILED", "an answer with an error bit"); time.sleep(0.2); a.set(bits={3: 0, 4: 0}); time.sleep(0.3)
            a.set(gone={5}); s.until(lambda: len(s.bus("ARM6")["motors"]) == 5, "5 is gone"); time.sleep(0.3); a.set(gone=set()); s.until(lambda: len(s.bus("ARM6")["motors"]) == 6, "5 is back"); time.sleep(0.2)
            a.set(gone={1}); time.sleep(0.03); a.set(gone=set()); time.sleep(0.3); ok(len(s.bus("ARM6")["motors"]) == 6, "a short silence does no harm")
        equal(*both(lambda s: events(s, "ARM6")), "events")
        kinds = both(lambda s: sorted({(e["motor_id"], e["error"].get("kind"), e["error"]["description"], str(e["error"].get("servo")), len(e.get("data", b"")) > 0) for e in (P.dec("RxEnvelope", d) for _, d in s.c.read("st3215/rx")) if e["signal_type"] == "ST3215_ERROR"}, key=str))
        equal(*kinds, "kinds of errors"); equal(*both(state_of), "the state")
        s = S[1]; a = s.arms["ARM8"]; a.set(noise=7, damage=45); time.sleep(3); a.set(noise=0, damage=0); time.sleep(0.3)      # a bad line: nothing wrong may come through
        want = {m.id: bytes(m.r[:0x28]) for m in a.m}; got = [P.dec("RxEnvelope", d) for _, d in s.c.read("st3215/rx")]; states = [e for e in got if e["signal_type"] == "ST3215_DRIVE_STATE" and e["bus"]["serial_number"] == "ARM8"]
        ok(len(states) > 500 and all(e["data"][:0x28] == want[e["motor_id"]] and e["data"][0x3F] == 31 for e in states), "good states only"); ok(any(e.get("error", {}).get("kind") == "SEK_INVALID_CHECKSUM" for e in got), "damage was seen"); ok(len(s.bus("ARM8")["motors"]) == 8, "all are still there")
    if WHAT.startswith("cal"):
        both(lambda s: [s.cmd(b, auto_calibrate={"calibrate": True}) for b in s.arms]); t = time.time(); done = {}
        def cal(s, b): return s.bus(b).get("auto_calibration", {})
        while len(done) < 2:
            for s in S:
                for b in s.arms:
                    c = cal(s, b); k = (s.real, b)
                    if k not in done and (c.get("status") in ("DONE", "FAILED", "STOPPED") or (not c and time.time() - t > 5)): done[k] = (round(time.time() - t), c); print(k, done[k], flush=True)
            ok(time.time() - t < 100, f"in time: {done}, {[(s.real, b, cal(s, b)) for s in S for b in s.arms]}"); time.sleep(0.05)
        time.sleep(2.5); equal(*both(lambda s: [(m["id"], abs(((m.get("range_max", 0) - m.get("range_min", 0)) % 4096) - (a.m[m["id"] - 1].high - a.m[m["id"] - 1].low)) < 25, m.get("range_freezed")) for n, a in s.arms.items() for m in s.bus(n)["motors"]]), "ranges are as wide as the stops allow")
        for s in S: v = [(m.id, m.off(), (m.low + m.high) // 2 - 2048) for a in s.arms.values() for m in a.m]; ok(all((o - w + 25) % 4096 < 50 for _, o, w in v), f"middle at 2048: {v}")
        def steps(s, n):
            out = []
            for _, d in s.c.read("st3215/inference"):
                for b in P.dec("InferenceState", d).get("buses", []):
                    c = b.get("auto_calibration")
                    if b["bus"]["serial_number"] == n and c and (not out or out[-1] != c): out.append(c)
            return out
        def sent(s, n):                                      # what was asked of the motors; offsets depend on where they stopped
            out = []
            for _, d in s.c.read("st3215/tx"):
                e = bare(P.dec("TxEnvelope", d))
                if e["target_bus_serial"] != n: continue
                for k in ("write", "reg_write"):
                    if k in e and e[k]["address"] in (0x1F, 0x2A): e[k].pop("value")
                if "freeze_calibration" in e: [a.pop(x) for a in e["freeze_calibration"]["arcs"] for x in ("min_angle", "max_angle", "midpoint")]
                e.get("reset", {}).pop("port_name", None); out.append(e)
            return out
        for n in S[0].arms: equal(*both(lambda s: steps(s, n)), f"phases of {n}"); equal(*both(lambda s: sent(s, n)), f"commands to {n}")
        s = S[1]; A = list(s.arms)[0]; s.cmd(A, auto_calibrate={"calibrate": True}); time.sleep(4); ok(cal(s, A)["status"] == "IN_PROGRESS", "again"); s.cmd(A, stop_auto_calibrate={"stop": True})      # stop
        s.until(lambda: cal(s, A)["status"] == "FAILED", "stopped", 15); time.sleep(0.5); ok(cal(s, A)["error_message"] == "Calibration stopped by user" and not any(m.r[0x28] for m in s.arms[A].m), f"{cal(s, A)}, torque off")
        ok(any(c["status"] == "STOPPED" for c in steps(s, A)), "says stopped")
    n = both(lambda s: {q: s.c.read("st3215/" + q, 0, 1, True)[-1][0] + 1 for q in ("rx", "inference")}); both(lambda s: s.stop())
    print(f"{WHAT}: {checks} checks passed; records real {n[0]}, lite {n[1]}"); shutil.rmtree(T)
finally: [p.kill() for p in procs if p.poll() is None]
