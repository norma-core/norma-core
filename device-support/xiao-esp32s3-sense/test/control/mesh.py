#!/usr/bin/env python3
"""Mesh sessions in the connection log, and mesh/allow-peers: mesh.py <ip> <norma-core folder> <file with the board's invite>
Runs mesh-lite's test client (CLIENT=<program>, its folder STATE) in Linux. Replaces station.yaml, restarts the board 3 times and puts the defaults back."""
import os, signal, subprocess, sys; H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H + "/..", H + "/../config"]
from restart import *; from client import *
E = Proto(sys.argv[2] + "/protobufs/normfs/normfs_connections.proto"); Q = "normfs/connections"; bad = 0
PROG = os.environ.get("CLIENT", os.path.expanduser("~/mesh-client/target/release/mesh-client")); STATE = os.environ.get("STATE", os.path.expanduser("~/mesh-board-client")); os.makedirs(STATE, exist_ok=True)
def ok(x, w, more=""):
    global bad; bad += not x; print("ok  " if x else "FAIL", w, more, flush=True)
def last(): return Client(IP).last(Q)
def log_of(at): return [e for e in (E.dec("Event", d) for _, d in Client(IP).after(Q, at)) if e.get("path", {}).get("peer_id") or e["kind"] == "CK_STARTED"]
kind = lambda e: e["kind"][3:]
class Mesh:
    def where(s, env):                                   # its own identity for the relay
        d = "-relay" if env else ""; os.makedirs(STATE + d, exist_ok=True); return d
    def __init__(s, **env):
        s.p = subprocess.Popen([PROG, STATE + s.where(env), sys.argv[3], "18888:1", "18889:2"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True, env={**os.environ, **env})
        said = ""
        for l in s.p.stdout:
            said += l
            if l.startswith("ready"): return
        raise SystemExit("no mesh connection: " + said[-300:])
    def stop(s): s.p.send_signal(signal.SIGINT); s.p.wait(9)
class Through(Client):
    def __init__(s): s.n = 0; s.s = socket.create_connection(("127.0.0.1", 18888), 5); s.s.settimeout(9); s.b = b""; s.sent = time.time()
def works():
    try: return Through().last("startups") >= 0
    except (OSError, AssertionError): return False
def session(name, transport, **env):
    at = last(); m = Mesh(**env); c = Through(); c.last("startups"); page = urllib.request.urlopen("http://127.0.0.1:18889/connections", timeout=20).status; time.sleep(1); c.close(); time.sleep(1); m.stop(); end = time.time() + 40
    while time.time() < end and [kind(e) for e in log_of(at) if e["service"] == "CS_MESH_SESSION"][-1:] != ["DISCONNECTED"]: time.sleep(1)
    r = log_of(at); ses = [e for e in r if e["service"] == "CS_MESH_SESSION"]; st = [e for e in r if e.get("stream_id") is not None and e["service"] != "CS_MESH_SESSION"]
    ok(kind(ses[0]) == "CONNECTED" and kind(ses[-1]) == "DISCONNECTED" and len({e["connection_id"] for e in ses}) == 1 and len(ses[0]["path"]["peer_id"]) == len(ses[0]["path"]["local_id"]) == 48 and r[0] is ses[0], name + ": the session comes and goes", [(kind(e), e["path"].get("transport"), e.get("close_reason")) for e in ses])
    ok(ses[-1]["path"].get("transport") == transport and ses[-1]["path"]["remote"].count(".") == 3, "over the right way")
    port = {1: "CS_NORMFS", 2: "CS_HTTP"}; ids = {e["connection_id"]: e for e in st}
    ok(page == 200 and {e["virtual_port"] for e in st} == {1, 2} and all(e["service"] == port[e["virtual_port"]] and e["path"]["peer_id"] == ses[0]["path"]["peer_id"] and e["path"].get("transport") for e in st), "with its streams", [(e["virtual_port"], e["stream_id"]) for e in ids.values()])
    ok(all([kind(e) for e in st if e["connection_id"] == i][::len(st)] == ["CONNECTED"] and kind(e) == "DISCONNECTED" for i, e in ids.items()), "each of them closed")
    return ses[0]["path"]["peer_id"]
s = status()
if "mesh: off" in log(): start(DEFAULT)
while status()["up"] < 35 or "ready on UDP" not in log(): time.sleep(1)
me = session("at home", "CT_DIRECT_UDP")
if os.environ.get("RELAY"): session("by the relay", "CT_RELAY_UDP", RELAY_ONLY=os.environ["RELAY"])
# ---- who may come in
def only(who, name, want):
    y = DEFAULT.replace("  relays:\n  - mesh", f"  allow-peers:\n  - {who}\n  relays:\n  - mesh"); assert y != DEFAULT; s = start(y); ok(s["config"] == "", "the file is fine", s["config"])
    while "ready on UDP" not in log(): time.sleep(1)
    m = Mesh(); got = works(); m.stop(); ok(got == want, name, got)
only("ab" * 48, "a paired peer that is not in allow-peers reads nothing", False); ok("not in allow-peers was refused" in log(), "the board's log says it")
only(me.hex(), "with its id in the list it does", True)
start(DEFAULT); ok(status()["config"] == "", "the defaults again"); print("ALL OK" if not bad else f"{bad} WRONG"); sys.exit(bad > 0)
