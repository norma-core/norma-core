"""For the tests here: write station.yaml, restart the board, and wait for it."""
import json, re, sys, time, urllib.error, urllib.request
IP = sys.argv[1]
def req(m, p, d=None):
    try: return 200, urllib.request.urlopen(urllib.request.Request(f"http://{IP}{p}", d, method=m), timeout=10).read()
    except urllib.error.HTTPError as e: return e.code, e.read()
status = lambda: json.loads(req("GET", "/api/status")[1])
def start(text=None):
    """Writes the file, restarts and gives the status some seconds after the start"""
    if text is not None: r = req("PUT", "/station.yaml", text.encode()); assert r[0] == 200, r
    r = req("POST", "/restart"); assert r[0] == 200, r
    time.sleep(6); end = time.time() + 60
    while time.time() < end:
        try:
            s = status()
            if s["up"] >= 14: return s
        except (OSError, ValueError): pass
        time.sleep(1)
    sys.exit("the board does not come back")
log = lambda: req("GET", "/api/log")[1].decode("utf8", "replace")
_t = re.search(r'config_default\[\] =\n(.*?);\n\n', open(__file__.replace("\\", "/").rsplit("/", 1)[0] + "/../../main/config.c", encoding="utf8").read(), re.S)[1]
DEFAULT = "".join(json.loads(x) for x in re.findall(r'^\s*(".*")$', _t, re.M))
