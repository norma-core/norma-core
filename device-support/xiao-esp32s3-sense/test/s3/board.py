"""The S3 upload of a board, against a stand-in bucket on this computer: board.py <board ip> <this computer's ip> <folder with cert.pem and key.pem>
For a firmware built with -DS3_CA=<that folder> (the same cert.pem as s3_ca.pem). Uses ports 8098 and 18443. It overwrites the board's S3 settings and forgets them at the end."""
import json, os, sys, time, urllib.error, urllib.request
sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)) + p for p in ("/../../../normfs-lite/test", "/../../managed_components/normfs-lite/test")]      # the second one is there after a build
from s3mock import *
IP, ME, TLS = sys.argv[1:4]; bad = 0
def ok(x, w, more=""):
    global bad; bad += not x; print("ok  " if x else "FAIL", w, more, flush=True)
def ask(path, body=None, **h):
    r = urllib.request.Request(f"http://{IP}{path}", None if body is None else json.dumps(body).encode(), {**({} if body is None else {"Content-Type": "application/json"}), **h})
    try:
        with urllib.request.urlopen(r, timeout=15) as a: d = a.read(); return a.status, d
    except urllib.error.HTTPError as e: return e.code, e.read()
def j(path="/api/s3", body=None, **h): s, d = ask(path, body, **h); return s, json.loads(d) if d[:1] == b"{" else d
def until(f, w, sec):
    t = time.time(); v = None
    while time.time() - t < sec:
        v = j()[1]
        if f(v): return ok(True, w, f"after {time.time() - t:.1f} s")
        time.sleep(0.4)
    ok(False, w, v)
plain, safe = Bucket(8098, "0.0.0.0"), Bucket(18443, "0.0.0.0", tls=TLS)
def conf(port, s="http", **k): return {"on": True, "endpoint": f"{s}://{ME}:{port}", "region": "eu-test-1", "bucket": BUCKET, "prefix": "lamp", "key": KEY, "secret": SECRET, **k}
files = lambda b: {k: v for k, v in b.files.items() if k.endswith(".store")}
print("before:", {k: v for k, v in j("/api/status")[1].items() if k in ("heap", "heapMaxDma", "psram", "temp")})
s, d = ask("/s3"); ok(s == 200 and b"crypto_seed" in d, "the page")
s, d = j(body=conf(8098, endpoint="ftp://x")); ok(s == 400 and "http" in d["error"], "wrong endpoint", d); s, d = j(body=conf(8098, bucket="a b")); ok(s == 400, "wrong bucket", d); s, d = j(body=conf(8098, prefix="x" * 90)); ok(s == 400, "too long", d)
s, d = ask("/api/s3", conf(8098), Origin="http://evil.example"); ok(s == 403, "another page is refused"); s, d = ask("/api/s3", conf(8098), **{"Content-Type": "text/plain"}); ok(s == 403, "a plain form is refused")
s, d = j(body=conf(8098, secret="wrong")); ok(s == 200 and d["on"], "saved"); until(lambda v: "refuses the key" in v["problem"], "a wrong secret is explained", 20)
s, d = ask("/api/s3"); ok(b"wrong" not in d and b"secret\"" not in d, "the secret is not shown"); ok(not plain.files, "nothing sent")
s, d = j(body=conf(8098)); ok(s == 200, "the right one"); until(lambda v: v["sent"] + v["alreadyThere"] >= 3 and not v["problem"], "files arrive, http", 60)
t = time.time(); s, d = j(body=conf(18443, "https", secret="")); ok(s == 200, "another storage, the saved secret stays"); until(lambda v: v["sent"] >= 1, "first file, https", 60)
low = {"heap": 1 << 30, "heapMaxDma": 1 << 30, "psram": 1 << 30}; hot = 0; a = j()[1]; t = time.time(); c0 = j("/api/status")[1]
while time.time() - t < 45:
    x = j("/api/status")[1]; low = {k: min(v, x[k]) for k, v in low.items()}; hot = max(hot, x["temp"]); time.sleep(0.5)
v = j()[1]; dt = time.time() - t; n = v["sent"] - a["sent"]; kb = v["sentKB"] - a["sentKB"]; ok(n > 3, f"https: {n} files, {kb} kB in {dt:.0f} s, {kb / dt:.0f} kB/s, {v['waiting']} wait, {v['errors']} errors")
print("lowest while sending:", low, "hottest", hot, "stack left", v["stackFree"], "| camera", {k: x["cam"][k] for k in ("fps", "quality", "waiting")}, "skipped", x["cam"]["skipped"] - c0["cam"]["skipped"], "| card lost", x["card"]["lost"] - c0["card"]["lost"])
safe.fail = lambda m, k: 503; until(lambda v: "problem (503)" in v["problem"], "an outage is shown", 60); safe.fail = lambda m, k: None; until(lambda v: not v["problem"], "goes on by itself", 90)
ok(all(x[3] or x[4] for x in safe.log), "every signature was right"); ok(all(k.startswith("lamp/") for k in safe.files), "in the folder")
f = files(safe); ok(all(len(v) > 6600 for v in f.values()), f"{len(f)} files, none cut"); r = [(m, k) for m, k, *_ in safe.log if m == "PUT" and k.endswith(".store")]; ok(len(r) - len(set(r)) <= 2, "each sent once", f"{len(r) - len(set(r))} twice")
s, d = j(body={**conf(18443, "https"), "on": False}); time.sleep(2); n = len(safe.log); time.sleep(4); ok(not d["on"] and len(safe.log) == n, "off is off")
s, d = j(body={"forget": True}); ok(s == 200 and not d["on"] and not d["hasSecret"] and d["key"] == "", "forgotten"); time.sleep(1); print("after:", {k: v for k, v in j("/api/status")[1].items() if k in ("heap", "heapMaxDma", "psram", "temp")})
if len(sys.argv) > 4: [(os.makedirs(os.path.dirname(p := f"{sys.argv[4]}/{k}"), exist_ok=True), open(p, "wb").write(v)) for k, v in f.items()]
print("ALL OK" if not bad else f"{bad} WRONG"); sys.exit(bool(bad))
