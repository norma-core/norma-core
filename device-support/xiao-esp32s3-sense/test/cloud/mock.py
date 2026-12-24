"""A stand-in for NormaCore Cloud: pairing, registration and credential check, written from the .proto files and the full station's own code.
As a program: python3 mock.py <norma-core> <port> [approve after s] serves plain HTTP for a firmware built with -DCLOUD_ORIGIN=http://<this computer>:<port>
VIEWER=<mesh id, hex>: the peer that may let browsers in."""
import base64, glob, hashlib, os, sys, time, uuid
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H + "/../motors"] + glob.glob(H + "/../../../normfs-lite/test") + glob.glob(H + "/../../managed_components/*normfs-lite/test")
from proto import Proto
b64 = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")
class Cloud:
    def __init__(s, nc, verify=None):
        s.u, s.st = Proto(nc + "/protobufs/cloud/onboarding.proto"), Proto(nc + "/protobufs/cloud/station.proto")
        s.verify, s.pairs, s.tokens, s.stations, s.log = verify, {}, {}, {}, []
        s.team, s.viewer, s.fail, s.twist, s.released, s.limited = uuid.uuid4().bytes, bytes.fromhex(os.environ.get("VIEWER", "")) or os.urandom(48), 0, None, set(), False
    def approve(s, code, ok=True): next(p for p in s.pairs.values() if p["code"] == code)["state"] = "SPR_OK" if ok else "SPR_DENIED"
    def exec(s, body, auth=None):                            # -> status, answer
        if s.fail: s.fail -= 1; return 500, b"sorry"
        # both kinds of request go to the same address; the field number tells which
        if 11 in dict(__import__("pb").fields(body)): return s.register(s.st.dec("ClientRequest", body), auth)
        q = s.u.dec("ClientRequest", body); r = q["user"]["station_pair"]; a = r["action"]; s.log.append(a); assert uuid.UUID(bytes=q["trx"]).version == 4 and auth is None
        e = {v: k for k, v in s.u.enum["StationPairResult"].items()}
        if a == "SPA_START":
            assert set(r) == {"action", "station_id", "name"} and len(r["station_id"]) == 48, r
            p = {"id": uuid.uuid4().bytes, "code": "".join("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b & 31] for b in os.urandom(10)), "secret": os.urandom(64), "station": r["station_id"], "name": r["name"], "state": "SPR_PENDING"}
            s.pairs[p["id"]] = p; o = {"result": e["SPR_RATE_LIMITED"]} if s.limited else {"pairing_id": p["id"], "code": p["code"], "device_secret": p["secret"], "station_id": p["station"], "name": p["name"], "expires_at_ms": int(time.time() * 1000) + 600000}
        elif a == "SPA_POLL":
            assert set(r) == {"action", "pairing_id", "device_secret"}, r
            p = s.pairs.get(r["pairing_id"]); o = {"result": e["SPR_INVALID"]}
            if p and p["secret"] == r["device_secret"]:
                o = {"result": e[p["state"]]}
                if p["state"] == "SPR_OK": s.tokens[p["secret"]] = p["station"]; o.update(station_id=p["station"], team_id=s.team, name=p["name"])
        elif a == "SPA_CHECK":
            assert set(r) == {"action", "station_id", "device_secret"}, r
            o = {"result": e["SPR_CREDENTIAL_GONE"] if r["device_secret"] in s.released or r["device_secret"] not in s.tokens else 0, "station_id": r["station_id"]}
        else: raise AssertionError(a)
        m = {"trx": q["trx"], "user": {"station_pair": o}}
        if s.twist: s.twist(m)
        return 200, s.u.enc("ServerResponse", m)
    def register(s, q, auth):
        s.log.append("REGISTER"); r = q["station"]["register"]; token = base64.urlsafe_b64decode(auth.removeprefix("Bearer ") + "=="); sha = lambda b: hashlib.sha256(b).digest()
        assert s.tokens.get(token) == r["id"] and r["key_type"] == "SKT_ML_DSA_65" and len(r["public_key"]) == 1952 and len(r["encapsulation_key"]) == 1184 and len(r["signature"]) == 3309
        proof = b"norm-cloud.station.register.v4\0" + b"\2" + q["trx"] + sha(token) + r["id"] + sha(r["name"].encode()) + sha(r["encapsulation_key"])
        if s.verify: assert s.verify(r["public_key"], proof, r["signature"]), "signature"
        s.stations[r["id"]] = r; m = {"trx": q["trx"], "station": {"registered": {"id": r["id"], "team_id": s.team, "api_path": "/stations/" + b64(r["id"])}, "viewer_peer_id": s.viewer}}
        if s.twist: s.twist(m)
        return 200, s.st.enc("ServerResponse", m)
if __name__ == "__main__":
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    c = Cloud(sys.argv[1]); after = float(sys.argv[3]) if len(sys.argv) > 3 else 8; first = {}
    class R(BaseHTTPRequestHandler):
        def do_POST(r):
            try: st, a = c.exec(r.rfile.read(int(r.headers["Content-Length"])), r.headers.get("Authorization"))
            except Exception as e: print("REFUSED", type(e).__name__, str(e)[:200], flush=True); st, a = 400, b""
            for p in c.pairs.values():
                if time.time() - first.setdefault(p["id"], time.time()) > after and p["state"] == "SPR_PENDING": p["state"] = "SPR_OK"; print("approved", flush=True)
            print(st, c.log[-1:], flush=True); r.send_response(st); r.send_header("Content-Length", str(len(a))); r.end_headers(); r.wfile.write(a)
        def do_GET(r):                                       # /release: as if the owner removed the station
            c.released |= set(c.tokens); print("released", flush=True); r.send_response(200); r.send_header("Content-Length", "0"); r.end_headers()
        def log_message(*a): pass
    ThreadingHTTPServer(("0.0.0.0", int(sys.argv[2])), R).serve_forever()
