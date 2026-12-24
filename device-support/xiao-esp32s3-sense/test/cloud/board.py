"""Uses the viewer's cloud address on a board built with -DCLOUD_ORIGIN=http://<this computer>:<port>, while mock.py runs there: board.py <board ip> <port of mock.py>. The board must not be linked yet: for a second run build with another port, then it drops the old link."""
import http.client, json, sys, time, urllib.request
IP = sys.argv[1]; bad = 0
def ok(x, w, more=""):
    global bad; bad += not x; print("ok  " if x else "FAIL", w, more, flush=True)
def ask(method="GET", body=None, path="/api/cloud-setup", **h):
    c = http.client.HTTPConnection(IP, 8889, timeout=45); t = time.time()
    c.request(method, path, None if body is None else body if isinstance(body, bytes) else json.dumps(body).encode(), {**({} if body is None else {"Content-Type": "application/json", "Origin": f"http://{IP}:8889"}), **h}); r = c.getresponse(); d = r.read()
    return r.status, json.loads(d) if "json" in (r.getheader("Content-Type") or "") else d, time.time() - t
def until(f, w, sec):
    t = time.time(); s = None
    while time.time() - t < sec:
        s = ask()[1]
        if f(s): return ok(True, w, f"after {time.time() - t:.1f} s")
        time.sleep(0.5)
    ok(False, w, s)
s, r, t = ask(); ok(s == 200 and "state" in r, "status", f"{t * 1000:.0f} ms")
if r["state"] == "pairing": ask("POST", {"action": "cancel_pairing"})
s, r, t = ask(); ok(r == {"mesh_enabled": True, "state": "ready"}, "ready", r)
s, r, t = ask("POST", {"action": "cancel_pairing"}, Origin="http://evil.example"); ok(s == 403, "another page is refused", r)
s, r, t = ask("POST", {"action": "cancel_pairing"}, **{"Content-Type": "text/plain"}); ok(s == 403, "a plain form is refused")
s, r, t = ask("PUT", {"a": 1}); ok(s == 405, "PUT"); s, r, t = ask("POST", b"x" * 5000); ok(s == 400, "too long"); s, r, t = ask("POST", b"{"); ok(s == 400, "not JSON", r)
s, r, t = ask(path="/cloud"); ok(s == 200 and b"<html" in r.lower() or b"<!doctype" in r.lower(), "the page /cloud"); s, r, t = ask(path="/api/cloud-setupx"); ok(s == 404, "similar address")
s, r, t = ask("POST", {"action": "pair", "name": "Lamp test", "upload": True}); ok(s == 400, "storage", r)
s, r, t = ask("POST", {"action": "pair", "name": "Lamp test", "upload": False}); ok(s == 200 and r["state"] == "pairing", "a code", f"{t:.1f} s")
if s == 200:
    until(lambda s: s["state"] == "configured", "approved and linked", 60); r = ask()[1]; ok(r.get("registration") == "registered", "registered", r.get("registration"))
    time.sleep(1); print("board:", {k: v for k, v in json.load(urllib.request.urlopen(f"http://{IP}/api/status")).items() if k in ("heap", "heapMaxDma", "psram", "temp")})
sys.exit(bool(bad))
