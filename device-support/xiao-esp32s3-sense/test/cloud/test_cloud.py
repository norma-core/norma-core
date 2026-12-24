"""Drives main/cloud_core.c, built as a library, against the stand-in cloud. Started by run.sh."""
import ctypes as C, json, os, sys
from mock import Cloud
L = C.CDLL(sys.argv[2]); n = bad = 0
def ok(x, w):
    global n, bad; n += 1
    if not x: bad += 1; print("FAIL", w)
B = C.POINTER(C.c_uint8)
POST = C.CFUNCTYPE(C.c_int, C.c_char_p, B, C.c_size_t, B, C.c_size_t, C.POINTER(C.c_size_t)); SAVE = C.CFUNCTYPE(C.c_bool, B, C.c_size_t); LOAD = C.CFUNCTYPE(C.c_size_t, B, C.c_size_t)
RAND = C.CFUNCTYPE(None, B, C.c_size_t); SIGN = C.CFUNCTYPE(C.c_bool, B, C.c_size_t, B); PAUSE = C.CFUNCTYPE(None, C.c_uint32)
class Port(C.Structure): _fields_ = [("origin", C.c_char_p), ("id", B), ("pk", B), ("ek", B), ("post", POST), ("save", SAVE), ("load", LOAD), ("random", RAND), ("sign", SIGN), ("pause", PAUSE)]
seed = (C.c_uint8 * 32)(*os.urandom(32)); pk = (C.c_uint8 * 1952)(); ek = (C.c_uint8 * 1184)(*os.urandom(1184)); L.mesh_crypto_sign_public_key(pk, seed)
ident = (C.c_uint8 * 48)(*os.urandom(48)); buf = lambda b: (C.c_uint8 * len(b))(*b)
cloud = Cloud(sys.argv[1], lambda p, m, s: L.mesh_crypto_verify(buf(p), buf(m), len(m), buf(s)) == 0)
class Card: data = None; ok = True
sent = []; auths = []; errors = []; offline = False
def post(auth, b, k, out, cap, got):
    auths.append(auth); got[0] = 0
    if offline: return 0
    try: st, a = cloud.exec(bytes(b[:k]), "Bearer " + auth.decode() if auth else None)
    except Exception as e: errors.append(repr(e)); return 400
    if len(a) < cap: C.memmove(out, a, len(a)); got[0] = len(a)
    return st
def save(d, k):
    if not Card.ok: return False
    Card.data = bytes(d[:k]) if k else None; return True
def load(d, cap):
    if not Card.data: return 0
    a = Card.data[:cap]; C.memmove(d, a, len(a)); return len(a)
port = Port(b"https://cloud.normacore.dev", ident, pk, ek, POST(post), SAVE(save), LOAD(load), RAND(lambda d, k: C.memmove(d, os.urandom(k), k) and None), SIGN(lambda m, k, s: L.mesh_crypto_sign(s, seed, m, k) == 0), PAUSE(lambda ms: None))
mem = C.create_string_buffer(L.test_size())
def boot(): L.cloud_init(mem, C.byref(port))
def step(t): L.cloud_step(mem, C.c_uint64(t))
def status(): o = C.create_string_buffer(512); L.cloud_status(mem, o, 512); return json.loads(o.value)
def raw(b): o = C.create_string_buffer(512); s = L.cloud_command(mem, b, C.c_size_t(len(b)), o, 512); return s, json.loads(o.value)
def cmd(**k): return raw(json.dumps(k, ensure_ascii=k.pop("ascii", False)).encode())
def paired(t=0, name="Lamp"): boot(); s, r = cmd(action="pair", name=name, upload=False); cloud.approve(r["code"]); step(t); return t
boot(); ok(status() == {"mesh_enabled": True, "state": "ready"}, "a new station is ready")
# the normal way
name = 'Настольная "лампа" \\ 💡'
s, r = cmd(action="pair", name=name, upload=False); ok(s == 200 and r["state"] == "pairing" and len(r["code"]) == 10 and r["verification_url"] == "https://cloud.normacore.dev/pair" and r["expires_at_ms"] > 1.7e12, f"pair {r}")
s, r2 = cmd(action="pair", name="Other", upload=False); ok(r2 == r and len(cloud.pairs) == 1, "a second click keeps the code")
step(0); ok(status()["state"] == "pairing", "waits"); k = len(cloud.log); step(4999); ok(len(cloud.log) == k, "not before 5 s"); boot(); ok(status() == r, "the code is there after a restart")
cloud.approve(r["code"]); step(5000); st = status(); ok(st.get("registration") == "registered" and st["state"] == "configured", f"linked {st} {errors}"); ok(cloud.stations[bytes(ident)]["name"] == name, "name arrives whole")
ok(st["station_url"] == "https://cloud.normacore.dev/stations/" + __import__("mock").b64(bytes(ident)), "url"); ok(name.encode() in Card.data and r["code"].encode() not in Card.data, "saved, without the code")
v = C.create_string_buffer(48); ok(L.test_viewer(mem, v) and v.raw == cloud.viewer, "the viewer's peer is known")
s, x = cmd(action="cancel_pairing"); ok(x["state"] == "configured", "a link is not cancelled by the page")
boot(); ok(status()["registration"] == "registering", "after a restart"); offline = True; t = 0; waits = []
for i in range(8):
    k = len(auths); step(t); ok(len(auths) == k + 3 and status()["registration"] == "retrying", "three tries"); w = 0
    while len(auths) == k + 3: w += 500; offline and step(t + w)
    waits.append(w); t += w + 100000
offline = False; step(t + 100000); ok(status()["registration"] == "registered", "back online"); ok(waits == [1000, 4000, 16000, 30000, 30000, 30000, 30000, 30000], f"waits {waits}")
t += 100000; k = len(cloud.log); step(t + 299999); ok(len(cloud.log) == k, "no check before 5 min"); step(t + 300000); ok(cloud.log[-1] == "SPA_CHECK" and status()["state"] == "configured", "check: still fine")
cloud.released |= set(cloud.tokens); step(t + 600000); ok(status()["state"] == "ready" and Card.data is None and not L.test_viewer(mem, v), "released: forgotten")
# refusals
boot(); s, r = cmd(action="pair", name="A", upload=False); cloud.approve(r["code"], False); step(0); ok(status()["state"] == "ready" and Card.data is None, "denied")
s, r = cmd(action="pair", name="A", upload=False); cloud.pairs.clear(); step(0); ok(status()["state"] == "ready", "code too old")
s, r = cmd(action="pair", name="A", upload=False); s, r = cmd(action="cancel_pairing"); ok(r["state"] == "ready" and Card.data is None, "cancel")
cloud.limited = True; s, r = cmd(action="pair", name="A", upload=False); ok(s == 400 and "too many" in r["error"], "rate limit"); cloud.limited = False
s, r = cmd(action="pair", name="A", upload=True); ok(s == 400 and "card only" in r["error"], "no cloud storage")
for a in ("request_code", "authenticate", "select"): s, r = cmd(action=a, email="a@b.c", flow_id="x"); ok(s == 400 and "email" in r["error"], a)
k = len(auths)
for bad_name in ("", " a", "a ", "x" * 101, "ж" * 81 + "x" * 20, "a\nb", "\u0085", "a\x7f"): s, r = cmd(action="pair", name=bad_name, upload=False); ok(s == 400 and "station name" in r["error"], f"name {bad_name!r}")
ok(len(auths) == k, "nothing was sent for them")
for text in (b"", b"{", b"[]", b'{"action":1}', b'{"action":"pair"}', b'{"action":"pair","name":"a"}', b'{"action":"pair","name":"a","upload":0}', b'{"action":"pair","name":"a","upload":false', b'{"action":"nope"}', b'{"action":"pair","name":"\\ud800","upload":false}',
             b'{"action":"pair","name":"\\u00","upload":false}', b'{"action":"pair","name":"a","upload":false} x', b'{"action":"pair","name":"' + b"y" * 4000 + b'","upload":false}', b'{"action":"pair","name":{"a":1},"upload":false}', b'{"action":"cancel_pairing"', b'{"a":"\\', b'{"a":tru'):
    s, r = raw(text); ok(s == 400 and "error" in r, f"wrong text {text[:50]}")
for good in ("x" * 100, "ж" * 80, "a/b\t".strip() + "é"): boot(); s, r = cmd(action="pair", name=good, upload=False, ascii=True); ok(s == 200 and list(cloud.pairs.values())[-1]["name"] == good, f"name {good[:9]}"); cmd(action="cancel_pairing")
# an answer that must not be believed
def twisted(f, w, reg=False):
    boot(); cmd(action="cancel_pairing"); s, r = cmd(action="pair", name="A", upload=False); cloud.approve(r["code"]); hit = []
    def t(m):
        if ("station" in m) == reg: f(m); hit.append(1)
    cloud.twist = t; step(0); cloud.twist = None; ok(hit and status()["state"] == "pairing", w); step(100000); ok(status()["state"] == "configured", w + ", then a good one")
    Card.data = None
P = lambda m: m["user"]["station_pair"]; R = lambda m: m["station"]
twisted(lambda m: m.update(trx=os.urandom(16)), "other transaction"); twisted(lambda m: m.update(status=8), "refused"); twisted(lambda m: P(m).update(station_id=os.urandom(48)), "other station"); twisted(lambda m: P(m).update(team_id=bytes(16)), "no team")
twisted(lambda m: P(m).update(result=6), "unknown result"); twisted(lambda m: m.update(user={}), "empty answer")
for w, f in (("result", lambda m: R(m).update(result=2)), ("status", lambda m: m.update(status=8)), ("id", lambda m: R(m)["registered"].update(id=os.urandom(48))), ("path", lambda m: R(m)["registered"].update(api_path="/stations/x")),
             ("team", lambda m: R(m)["registered"].update(team_id=b"")), ("viewer", lambda m: R(m).update(viewer_peer_id=b"123")), ("zero viewer", lambda m: R(m).update(viewer_peer_id=bytes(48))), ("nothing", lambda m: R(m).pop("registered"))): twisted(f, "registration: " + w, True)
for w, f in (("code", lambda m: P(m).update(code='A"B2345678')), ("secret", lambda m: P(m).update(device_secret=b"1")), ("id", lambda m: P(m).update(pairing_id=bytes(16))), ("time", lambda m: P(m).pop("expires_at_ms"))):
    boot(); cloud.twist = f; s, r = cmd(action="pair", name="A", upload=False); cloud.twist = None; ok(s == 400 and status()["state"] == "ready", "start: wrong " + w)
paired(); boot(); cloud.twist = lambda m: R(m).update(result=1); step(0); cloud.twist = None; ok(status()["registration"] == "stopped", "a refusal after a restart stops"); cloud.released |= set(cloud.tokens); step(300000); ok(status()["state"] == "ready", "and a removed link is noticed then")
# the card
paired(); d = Card.data
for i in range(0, len(d), 7): Card.data = d[:i] + bytes([d[i] ^ 1]) + d[i + 1:]; boot(); ok(status()["state"] == "ready", f"damaged at {i}")
for i in (1, 100, len(d) - 1): Card.data = d[:i]; boot(); ok(status()["state"] == "ready", "short file")
Card.data = d; boot(); ok(status()["state"] == "configured", "whole again"); ident[0] ^= 1; boot(); ok(status()["state"] == "ready" and Card.data == d, "another station's file is not used, and stays"); ident[0] ^= 1
port.origin = b"https://other.example"; boot(); k = len(auths); step(10**9); ok(status()["state"] == "ready" and len(auths) == k and Card.data == d, "the token never goes to another cloud"); port.origin = b"https://cloud.normacore.dev"
Card.data = None; boot(); Card.ok = False; s, r = cmd(action="pair", name="A", upload=False); ok(s == 400 and "card" in r["error"] and status()["state"] == "ready", "card broken"); Card.ok = True
s, r = cmd(action="pair", name="A", upload=False); cloud.approve(r["code"]); Card.ok = False; step(0); ok(status()["state"] == "pairing", "link not saved"); Card.ok = True; step(100000); ok(status()["state"] == "configured", "saved later")
# junk from the network
real = cloud.exec; Card.data = None; boot(); s, r = cmd(action="pair", name="A", upload=False); cloud.approve(r["code"]); cloud.exec = lambda b, a=None: (200, os.urandom(os.urandom(1)[0]))
for i in range(3000): step(10**7 + i * 10**6)
ok(status()["state"] == "pairing", "3000 random answers"); good = []; cloud.exec = lambda b, a=None: good.append(real(b, a)) or good[-1]; step(10**11); a = [g[1] for g in good]
def cut(b, au=None):
    st, x = real(b, au); i = int.from_bytes(os.urandom(2), "little") % len(x); return st, x[:i] + (bytes([x[i] ^ (1 << os.urandom(1)[0] % 8)]) + x[i + 1:] if os.urandom(1)[0] & 1 else b"")
Card.data = None; boot(); s, r = cmd(action="pair", name="A", upload=False); cloud.approve(r["code"]); cloud.exec = cut
for i in range(400): step(10**7 + i * 10**6); ok(status()["state"] in ("pairing", "ready", "configured"), "state")
cloud.exec = real; ok(not [e for e in errors if "signature" in e], f"every signature was right {errors[:2]}")
print(f"cloud: {n} checks, {bad} wrong, {len(errors)} requests refused by the stand-in {set(errors)}"); sys.exit(bool(bad))
