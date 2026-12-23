#!/usr/bin/env python3
"""The connection log of a board: python3 test/control/links.py <norma-core folder> <ip>. For a board that nobody else is busy with."""
import base64, json, os, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) + "/.."); from client import *
E = Proto(sys.argv[1] + "/protobufs/normfs/normfs_connections.proto"); IP = sys.argv[2]; bad = 0; Q = "normfs/connections"
def ok(x, w, more=""):
    global bad; bad += not x; print("ok  " if x else "FAIL", w, more, flush=True)
c = Client(IP); log = lambda at: [E.dec("Event", d) for _, d in c.after(Q, at)]; kind = lambda e: e["kind"][3:]
def mine(at, port, f, sec=5):
    """The events of the connection from this port of ours"""
    end = time.time() + sec
    while True:
        r = [e for e in log(at) if e.get("path", {}).get("remote", "").endswith(f":{port}")]
        if f(r) or time.time() > end: return r
        time.sleep(0.1)
# ---- this run of the board, played back as the viewer does it
i, d = c.newest(Q, 1)[0]; e = E.dec("Event", d); start = int.from_bytes(e["startup_offset"], "little"); run = [(k, E.dec("Event", x)) for k, x in c.read(Q, start, 100000)]
ok(kind(run[0][1]) == "STARTED" and run[0][0] == start and "connection_id" not in run[0][1] and "active_count" not in run[0][1], "the start points to itself", start)
opened, wrong = {}, 0
for k, e in run[1:]:
    cid = e["connection_id"]; new = kind(e) == "CONNECTED"; wrong += len(cid) != 16 or new == (cid in opened) or int.from_bytes(e["startup_offset"], "little") != start or e["app_start_id"] != run[0][1]["app_start_id"]
    if kind(e) == "DISCONNECTED": opened.pop(cid, None)
    else: opened[cid] = e
    wrong += e.get("active_count", 0) != len(opened)
ok(wrong == 0, "every event fits the one before, and the counts are right", f"{len(run)} events, {len(opened)} open")
s = json.loads(urllib.request.urlopen(f"http://{IP}/api/status", timeout=9).read()); ok(s["links"]["leftOut"] == 0, "none left out", s["links"])
# ---- a plain client
at = c.last(Q); a = Client(IP); r = mine(at, a.me[1], lambda r: r); ok(len(r) == 1 and kind(r[0]) == "CONNECTED" and r[0]["service"] == "CS_NORMFS" and r[0]["path"]["transport"] == "CT_TCP" and r[0]["path"]["local"] == f"{IP}:8888" and r[0]["path"]["remote"] == f"{a.me[0]}:{a.me[1]}", "a NormFS client comes", r[:1] and r[0]["path"])
w = a.write(Q, [b"no"]); ok(w is not None, "no client can write into the log", w); a.last(Q); time.sleep(0.6); a.close(); r = mine(at, a.me[1], lambda r: len(r) > 1); ok(len(r) == 2 and kind(r[1]) == "DISCONNECTED" and r[1]["connection_id"] == r[0]["connection_id"] and r[1]["close_reason"] == "CR_END_OF_STREAM" and 0.5e9 < r[1]["duration_ns"] < 5e9, "and goes", r[1:] and (r[1].get("close_reason"), round(r[1]["duration_ns"] / 1e9, 1)))
at = c.last(Q); a = Client(IP); a.s.sendall(struct.pack("<Q", 1 << 40)); r = mine(at, a.me[1], lambda r: len(r) > 1); ok(r[-1].get("close_reason") == "CR_PROTOCOL_ERROR", "nonsense", r[-1].get("close_reason"))
# ---- the viewer: a page, then a WebSocket
def web(req): s = socket.create_connection((IP, 8889), 5); s.settimeout(5); s.sendall(req.encode()); return s
at = c.last(Q); s = web("GET /connections HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"); p = s.getsockname()[1]; b = s.recv(4000)
ok(b.startswith(b"HTTP/1.1 200") and b"text/html" in b, "the viewer's page /connections is there", b.split(b"\r\n")[0]); s.close(); r = mine(at, p, lambda r: len(r) > 1); ok([kind(x) for x in r] == ["CONNECTED", "DISCONNECTED"] and r[0]["service"] == "CS_HTTP", "a page is a short connection")
at = c.last(Q); s = web(f"GET /api HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\n\r\n"); p = s.getsockname()[1]; b = s.recv(4000)
time.sleep(0.3); s.sendall(b"\x88\x82\0\0\0\0\x03\xe8"); r = mine(at, p, lambda r: len(r) > 2); s.close()
ok(b" 101 " in b[:20] and [kind(x) for x in r] == ["CONNECTED", "UPGRADED", "DISCONNECTED"] and r[1]["service"] == r[2]["service"] == "CS_WEBSOCKET" and len({x["connection_id"] for x in r}) == 1 and r[2]["close_reason"] == "CR_WEBSOCKET_CLOSE", "a WebSocket keeps its id", [kind(x) for x in r])
# ---- many at once: all of them logged, or none of the rest
at = c.last(Q); ports = []
for _ in range(30):
    a = [socket.create_connection((IP, 8888), 5) for _ in range(6)]; ports += [x.getsockname()[1] for x in a]; [x.close() for x in a]
time.sleep(4); r = [e for e in log(at)]; by = {}
for e in r: by.setdefault(e["path"]["remote"], []).append(kind(e))
t = json.loads(urllib.request.urlopen(f"http://{IP}/api/status", timeout=9).read())["links"]; ok(all(v == ["CONNECTED", "DISCONNECTED"] for v in by.values()) and len(by) + t["leftOut"] >= 150, "180 short connections, each whole", f"{len(by)} logged, {t}")
ok(t["open"] == 1, "only this client is left")
print("ALL OK" if not bad else f"{bad} WRONG"); sys.exit(bad > 0)
