"""Uses the lamp panel of the real Station Viewer in hidden Edge, on a board with simulated motors: viewer.py <ip> [picture.png]. It moves the arm."""
import json, sys, time, urllib.request
from playwright.sync_api import sync_playwright
IP = sys.argv[1]; bad = 0
def lamp(): return json.load(urllib.request.urlopen(f"http://{IP}/api/lamp", timeout=10))
def post(p, d): urllib.request.urlopen(urllib.request.Request(f"http://{IP}{p}", json.dumps(d).encode()), timeout=10).read()
def ok(f, w, sec=8):
    global bad; t = time.time()
    while time.time() - t < sec:
        if f(lamp()): print("ok  ", w, f"({time.time() - t:.1f} s)"); return
        time.sleep(0.1)
    bad += 1; print("FAIL", w)
assert "test" in json.load(urllib.request.urlopen(f"http://{IP}/api/status"))["app"]["name"] or lamp()["joints"][0]["v"] < 6, "real motors?"
post("/api/torque", {"on": False}); time.sleep(4); post("/api/led", {"mode": "off"})
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); g = b.new_page(viewport={"width": 1400, "height": 1400}, color_scheme="dark"); errors = []
    g.on("pageerror", lambda e: errors.append(str(e)[:200])); g.goto(f"http://{IP}:8889/"); g.get_by_text("Torque off").wait_for(timeout=30000)
    press = lambda t: g.get_by_role("button", name=t, exact=True).first.click()
    g.wait_for_timeout(3000)
    press("Torque off"); ok(lambda s: s["torque"], "torque on"); g.wait_for_timeout(1500)
    press("far"); ok(lambda s: s["action"] == "far", "pose far starts"); ok(lambda s: all(abs(j["deg"] - d) < 1.5 for j, d in zip(s["joints"], next(q["q"] for q in s["safePoses"] if q["name"] == "far"))), "and arrives")
    press("yes"); ok(lambda s: s["action"] == "yes", "gesture yes"); ok(lambda s: s["action"] == "", "and ends", 15)
    g.locator("select").filter(has_text="rainbow").first.select_option("rainbow"); ok(lambda s: s["led"]["mode"] == "rainbow", "light rainbow")
    r = g.locator("input[type=range]"); r.nth(1).focus(); before = lamp()["joints"][0]["target"]
    for _ in range(10): g.keyboard.press("ArrowRight")
    ok(lambda s: abs(s["joints"][0]["target"] - before) > 3, "yaw slider"); g.wait_for_timeout(2500)
    if len(sys.argv) > 2: g.screenshot(path=sys.argv[2])
    print("page errors:", errors or "none"); b.close()
post("/api/action", {"name": "desk"}); sys.exit(bool(bad or errors))
