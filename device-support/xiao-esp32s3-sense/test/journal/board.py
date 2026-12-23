#!/usr/bin/env python3
"""Checks the log queue and the tags of a board: python3 test/journal/board.py <norma-core folder> <ip>. It writes a few tags into the board's own tag queue."""
import glob, json, os, re, socket, struct, sys, time, urllib.request
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H + "/../motors"] + glob.glob(H + "/../../../normfs-lite/test") + glob.glob(H + "/../../managed_components/*normfs-lite/test")
import pb; from proto import Proto
N = sys.argv[1] + "/protobufs/"; IP = sys.argv[2]; bad = 0
G, L, S = Proto(N + "station/inference_tags.proto", N + "station/commands.proto"), Proto(N + "drivers/dmesg/dmesg.proto"), Proto(N + "station/inference.proto")
def ok(x, w, more=""):
    global bad; bad += not x; print("ok  " if x else "FAIL", w, more, flush=True)
class Client:
    def __init__(s): s.n = 0; s.s = socket.create_connection((IP, 8888), 5); s.s.settimeout(15); s.b = b""
    def get(s):
        while len(s.b) < 8 or len(s.b) < 8 + struct.unpack("<Q", s.b[:8])[0]: d = s.s.recv(1 << 20); assert d, "closed"; s.b += d
        n = struct.unpack("<Q", s.b[:8])[0]; m, s.b = s.b[8:8 + n], s.b[8 + n:]; return m
    def ask(s, m): s.s.sendall(struct.pack("<Q", len(m)) + m)
    def write(s, q, recs): s.n += 1; s.ask(pb.write(s.n, q, recs)); s.get()
    def read(s, q, at=0, limit=100000, tail=False):
        s.n += 1; s.ask(pb.read(s.n, q, offset=at.to_bytes(8, "little"), limit=limit, tail=tail, step=1)); out = []
        while True:
            f = dict(pb.fields(pb.fields(s.get())[0][1])); r = f.get(2, 0)
            if 10 in f: out.append((int.from_bytes(dict(pb.fields(f[10]))[1], "little"), f.get(11, b"")))
            elif r >= 2: return out
new = lambda q, n: Client().read(q, n - 1, n, True)     # the newest n

# ---- the log
e = [(i, L.dec("RxEnvelope", d)) for i, d in new("dmesg/rx", 300)]; now = e[-1][1]["app_start_id"]; e = [m for _, m in e if m["app_start_id"] == now]
kinds = [m["signal_type"].replace("DMESG_", "") for m in e]
ok(kinds[0] == "STARTED" and kinds.count("BACKLOG_COMPLETE") == 1, "the start is marked", f"{len(e)} records of this start"); k = kinds.index("BACKLOG_COMPLETE")
ok(set(kinds[1:k]) == {"MESSAGES"} and all(m.get("from_backlog") for m in e[1:k]), "first the lines from before the queue", sum(len(m["records"]) for m in e[1:k]))
ok("GAP" not in kinds and not any(m.get("dropped_records") for m in e), "nothing lost")
ok(not any(m.get("from_backlog") for m in e[k:]) and set(kinds[k + 1:]) <= {"MESSAGES"}, "then new lines")
lines = [r for m in e for r in m.get("records", [])]; form = [re.fullmatch(r"([3-7]),(\d+),(\d+),-;(.*)\n", l) for l in lines]
ok(all(form), "every line as Linux writes it"); ok([int(f[2]) for f in form] == list(range(len(form))), "numbered without a hole", len(form))
have = [f[4] for f in form]; text = urllib.request.urlopen(f"http://{IP}/api/log", timeout=9).read().decode(errors="replace").splitlines()[1:]; time.sleep(1)
have = [re.fullmatch(r"([3-7]),(\d+),(\d+),-;(.*)\n", r)[4] for _, d in new("dmesg/rx", 300) for r in L.dec("RxEnvelope", d).get("records", [])]
want = [re.sub(r"^[EWIDV] \(\d+\) ", "", l) for l in text if l]; have = [re.sub(rb"\\x([0-9a-f]{2})", lambda m: bytes([int(m[1], 16)]), l.encode()).decode(errors="replace") for l in have]; ok(len(want) > 5 and all(w in have for w in want), "all of /api/log is there", [w for w in want if w not in have] or len(want))
ok(any(len(l) > 230 for l in have), "long lines are whole", max(map(len, have)))
ok(not re.search("ncmesh://|BEGIN|secret=", "".join(have)), "no invite and no key in it")

# ---- tags
at = (new("inference-tags/rx", 1) or [(None, b"")])[-1][0]; c = Client(); ptr = c.read("inference-states", 0, 1, True)[-1][0].to_bytes(8, "little").rstrip(b"\0") or b"\0"; mark = f"test {os.urandom(3).hex()} é"
def command(body, type=2): cid = os.urandom(8); return G.enc("StationCommandsPack", {"pack_id": cid, "commands": [{"command_id": cid, "type": type, "body": body}]})
def tag(t, remove=False): return G.enc("Command", {"type": int(remove), "inference_queue_ptr": ptr, "tag": t})
c.write("commands", [command(tag(mark))]); c.write("commands", [command(b"\x1a\x01\xc3"), command(tag("not a tag"), 8), b"\xff\xff"]); c.write("commands", [command(tag(mark, True)), command(tag("second"))])
time.sleep(1.5); got = [G.dec("RxEnvelope", d) for i, d in Client().read("inference-tags/rx", 0 if at is None else at + 1)]
ok([(g["tag"], g.get("type", "CT_ADD_TAG")) for g in got] == [(mark, "CT_ADD_TAG"), (mark, "CT_REMOVE_TAG"), ("second", "CT_ADD_TAG")], "set, removed, set; wrong ones left out", got if len(got) != 3 else "")
ok(all(g["inference_queue_ptr"] == ptr and abs(g["local_stamp_ns"] / 1e9 - time.time()) < 60 for g in got), "for the right moment, with the time")
st = S.dec("InferenceRx", new("inference-states", 1)[-1][1]); q = {x["queue"].split("/", 2)[2]: x.get("type") for x in st["entries"]}; ok({"dmesg/rx", "inference-tags/rx"} <= set(q), "both in the state index", q)
print("ALL OK" if not bad else f"{bad} WRONG"); sys.exit(bad > 0)
