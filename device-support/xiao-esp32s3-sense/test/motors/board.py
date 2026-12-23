#!/usr/bin/env python3
"""Checks the motor driver on the board itself, with the simulated motors of a MOTOR_SIM build: python3 test/motors/board.py <norma-core folder> <ip>.
Refuses to do anything with real motors."""
import glob, os, sys, threading, time
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H] + glob.glob(H + "/../../../normfs-lite/test") + glob.glob(H + "/../../managed_components/*normfs-lite/test")
import pb, struct, socket; from proto import Proto
P = Proto(sys.argv[1] + "/protobufs/drivers/st3215/st3215.proto", sys.argv[1] + "/protobufs/station/commands.proto"); IP = sys.argv[2]; BUS = "simulated-motors"
class Client:
    def __init__(s): s.s = socket.create_connection((IP, 8888), 5); s.s.settimeout(10); s.b = b""; s.n = 0
    def send(s, m): s.s.sendall(struct.pack("<Q", len(m)) + m)
    def get(s):
        while len(s.b) < 8 or len(s.b) < 8 + struct.unpack("<Q", s.b[:8])[0]:
            d = s.s.recv(1 << 20); assert d, "closed"; s.b += d
        n = struct.unpack("<Q", s.b[:8])[0]; m, s.b = s.b[8:8 + n], s.b[8 + n:]; return m
    def write(s, q, recs): s.n += 1; s.send(pb.write(s.n, q, recs)); s.get()
    def read(s, q, at=0, limit=100000, tail=False):
        s.n += 1; s.send(pb.read(s.n, q, offset=at.to_bytes(8, "little"), limit=limit, tail=tail, step=1)); out = []
        while True:
            f = dict(pb.fields(pb.fields(s.get())[0][1])); r = f.get(2, 0)
            if 10 in f: out.append((int.from_bytes(dict(pb.fields(f[10]))[1], "little"), f.get(11, b"")))
            elif r >= 2: return out
c = Client()
def state(): return next(b for b in P.dec("InferenceState", c.read("st3215/inference", 0, 1, True)[-1][1])["buses"])
b = state(); assert b["bus"]["serial_number"] == BUS and len(b["motors"]) == 8, "not the simulated motors"
lat = []; fails = []
def cmd(**k):
    cid = os.urandom(8); at = c.read("st3215/rx", 0, 1, True)[-1][0]; t = time.time()
    c.write("commands", [P.enc("StationCommandsPack", {"pack_id": cid, "commands": [{"command_id": cid, "body": P.enc("Command", {"target_bus_serial": BUS, **k})}]})])
    while time.time() - t < 20:
        for i, d in c.read("st3215/rx", at + 1):
            at = i; e = P.dec("RxEnvelope", d)
            if e.get("command", {}).get("command_id") == cid and e["signal_type"] != "ST3215_COMMAND": lat.append(time.time() - t); return e["signal_type"]
    return "no answer"
def pos(m): r = next(x for x in state()["motors"] if x["id"] == m)["state"]; return r[0x38] | r[0x39] << 8
le = lambda v: v.to_bytes(2, "little"); G = "ST3215_COMMAND_SUCCESS"
def ok(x, w): x or fails.append(w); print("ok  " if x else "FAIL", w, flush=True)
ok(cmd(reset_calibration={"reset": True}) == G, "ranges reset")
ok(all(cmd(write={"motor_id": 1, "address": 0x2A, "value": le(v)}) == G for v in range(1000, 3000, 100)), "20 goals one after another"); lat20 = sorted(lat[1:]); time.sleep(1); ok(pos(1) == 2900, f"motor 1 at {pos(1)}")
ok(cmd(sync_write={"address": 0x2A, "motors": [{"motor_id": m, "value": le(1500)} for m in (2, 3, 4)]}) == G, "sync write"); time.sleep(1); ok([pos(m) for m in (2, 3, 4)] == [1500] * 3, "three motors arrived")
ok(cmd(write={"motor_id": 9, "address": 1, "value": b"x"}) == "ST3215_COMMAND_FAILED", "nobody has id 9")
print(f"write, run and read back over Wi-Fi: middle {lat20[10] * 1000:.0f} ms, longest {lat20[-1] * 1000:.0f} ms")
cmd(auto_calibrate={"calibrate": True}); t = time.time(); last = None
while time.time() - t < 200:
    x = state().get("auto_calibration", {})
    if x.get("status") in ("DONE", "FAILED", "STOPPED") or (last and not x): last = x or last; break
    last = x or last; time.sleep(0.3)
print("calibration", round(time.time() - t), "s", last); time.sleep(3)
r = {m["id"]: (m.get("range_max", 0) - m.get("range_min", 0)) % 4096 for m in state()["motors"] if m.get("range_freezed")}; want = {1: 2700, 2: 2100, 3: 2300, 4: 2200, 5: 3800, 6: 2600, 7: 3400, 8: 1600}
ok(len(r) == 8 and all(abs(r[m] - want[m]) < 60 for m in want), f"ranges {r}")
sys.exit(bool(fails))
