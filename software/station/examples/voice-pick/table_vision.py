"""Find objects on the table with ONE fixed camera, in the arm's world frame.

Two detectors (TABLE_DETECTOR):
  colour (default): clearly red / green / blue patches. No AI; what the sim uses.
  yolo:             a YOLO model (COCO: cup, bottle, ball, apple, ...) plus the colour patches it
                    didn't explain, each with its main colour, so "the red cup" works. CPU is fine.
                    Needs ultralytics; the model (yolo11n.pt, ~5 MB) downloads on first use.

The idea: the table is flat, so a camera pixel can be turned into a table position (x, y) with a
"homography", a 3x3 matrix that maps one plane (the picture) onto another (the table). It is
found once from 4 dots at known table positions (calibration). No stereo, no depth.

Objects stick up from the table, so their middle is seen a bit "behind" where it really is
(further from the camera). With the camera's position (a rough tape measurement is enough) that
is corrected: the true point lies on the line from the camera to the table point, at the object's
mid-height.

Use (from norma-core/software/station/examples/elrobot-ik-api, for numpy):
    uv run --with opencv-python-headless python ../voice-pick/table_vision.py calibrate --from-sim
    uv run --with opencv-python-headless python ../voice-pick/table_vision.py look
    uv run --with opencv-python-headless python ../voice-pick/table_vision.py show   # saves look.jpg
With YOLO add:  TABLE_DETECTOR=yolo uv run --with ultralytics --with opencv-python-headless \
                  --index https://download.pytorch.org/whl/cpu --index-strategy unsafe-best-match python ...
("show" works before calibrating: boxes and names only, no positions.)

Real camera: TABLE_CAMERA=0 (OpenCV camera index; on a Mac 0 may be the built-in or iPhone camera,
try 1), and on calibrate give
    --markers "x1,y1 x2,y2 x3,y3 x4,y4"  (dot centres, metres, world frame)
    --camera-pos X Y Z                   (camera lens position, metres, world frame)
World frame = the arm API's: origin under the base's turning axis at table level, X forward,
Y left, Z up.
"""
from __future__ import annotations

import argparse
import itertools
import json
import os
import time
import urllib.request
from pathlib import Path

import cv2
import numpy as np

CAMERA = os.environ.get("TABLE_CAMERA", "http://localhost:8040/camera.jpg")
CALIB_FILE = Path(os.environ.get("TABLE_CALIB", Path(__file__).with_name("table_calib.json")))

# HSV ranges (OpenCV: hue 0-179). Saturation/brightness minimums keep grey table and shadows out.
COLOURS = {
    "red": [((0, 120, 70), (8, 255, 255)), ((170, 120, 70), (179, 255, 255))],
    "green": [((40, 90, 50), (85, 255, 255))],
    "blue": [((95, 120, 50), (130, 255, 255))],
}
MARKER_COLOUR = [((20, 100, 100), (35, 255, 255))]  # yellow calibration dots
MIN_AREA = 40  # pixels
MIN_AREA_EXTRA = int(os.environ.get("TABLE_MIN_AREA_EXTRA", "400"))  # leftover colour patches in yolo mode

DETECTOR = os.environ.get("TABLE_DETECTOR", "colour")
YOLO_MODEL = os.environ.get("TABLE_YOLO_MODEL", str(Path(__file__).with_name("yolo11n.pt")))
YOLO_CONF = float(os.environ.get("TABLE_YOLO_CONF", "0.35"))
# Things YOLO knows that are never "on the table to pick up".
IGNORE = {"person", "dining table", "chair", "couch", "bed", "tv", "laptop", "keyboard", "refrigerator",
          "oven", "sink", "toilet", "bench", "potted plant", "microwave"}
SHORT_NAMES = {"sports ball": "ball", "cell phone": "phone", "wine glass": "glass"}
# Words a request may contain that say nothing about which object.
COLOUR_WORDS = {"red", "green", "blue", "yellow", "orange", "purple", "pink", "white", "black", "grey", "gray", "brown"}
# Where a pickable thing can be (world, m); anything else is the arm, the table edge, the room...
TABLE_AREA = {"x": (0.04, 0.35), "y": (-0.25, 0.25)}
FILLER = {"the", "a", "an", "one", "thing", "object", "that", "this", "up", "it", "please", "little", "small", "big"}


# -- camera ------------------------------------------------------------------------

_cam = None


class _Webcam:
    """Keeps the webcam open and reads it all the time in the background, so grab() returns a
    fresh picture at once (opening a camera takes a second and the first frames are dark)."""

    def __init__(self, index: int):
        import threading

        self.cap = cv2.VideoCapture(index)
        self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
        self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
        if not self.cap.isOpened():
            raise RuntimeError(f"camera {index} didn't open: wrong index, no camera permission for this "
                               "terminal, or another program (Station's usb-video driver?) is using it")
        self.frame, self.stamp = None, 0.0
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        while True:
            ok, img = self.cap.read()
            if ok:
                self.frame, self.stamp = img, time.monotonic()
            else:
                time.sleep(0.05)

    def latest(self, max_age: float = 1.0) -> np.ndarray:
        t0 = time.monotonic()
        while self.frame is None or time.monotonic() - self.stamp > max_age:
            if time.monotonic() - t0 > 5:
                raise RuntimeError(f"camera {CAMERA} gives no pictures")
            time.sleep(0.05)
        return self.frame.copy()


def grab() -> np.ndarray:
    """One BGR picture from the table camera: TABLE_CAMERA = a camera index (0, 1, ...), a URL of a
    JPEG (the sim's camera), or an image file (for testing)."""
    global _cam
    if os.path.isfile(CAMERA):
        return cv2.imread(CAMERA)
    if CAMERA.isdigit():
        if _cam is None:
            _cam = _Webcam(int(CAMERA))
            time.sleep(1.0)  # let auto exposure settle
        return _cam.latest()
    with urllib.request.urlopen(CAMERA, timeout=5) as r:
        img = cv2.imdecode(np.frombuffer(r.read(), np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise RuntimeError(f"no picture from {CAMERA}")
    return img


def blobs(img: np.ndarray, ranges, min_area: int = MIN_AREA) -> list[np.ndarray]:
    """Contours of the patches of one colour, biggest first."""
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    mask = np.zeros(hsv.shape[:2], np.uint8)
    for lo, hi in ranges:
        mask |= cv2.inRange(hsv, np.array(lo), np.array(hi))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    return sorted((c for c in contours if cv2.contourArea(c) >= min_area), key=cv2.contourArea, reverse=True)


def centre(c: np.ndarray) -> tuple[float, float]:
    m = cv2.moments(c)
    return m["m10"] / m["m00"], m["m01"] / m["m00"]


# -- calibration ---------------------------------------------------------------------

def calibrate(markers: list[tuple[float, float]], camera_pos, img: np.ndarray | None = None) -> dict:
    """Find the 4 yellow dots and the pixel -> table homography.

    Which dot in the picture is which dot on the table? Try all 24 pairings and keep the one that
    obeys two rules that hold for any camera above the table:
      1. no mirroring: picture (u right, v down) -> table (x forward, y left, seen from above)
         always flips the turning direction, so the map's local determinant is negative;
      2. depth: the dot nearest the camera looks lowest in the picture (largest v).
    """
    img = grab() if img is None else img
    found = blobs(img, MARKER_COLOUR, min_area=10)
    if len(found) < 4:
        raise RuntimeError(f"found {len(found)} yellow dots, need 4. Is the arm out of the way?")
    px = np.array([centre(c) for c in found[:4]], np.float32)
    cam = np.asarray(camera_pos, float)
    best = None
    for perm in itertools.permutations(range(4)):
        w = np.array([markers[i] for i in perm], np.float32)
        H = cv2.getPerspectiveTransform(px, w)
        if not all(_det(H, p) < 0 for p in px):
            continue  # mirrored or folded: impossible for a real camera
        score = np.corrcoef(px[:, 1], -np.linalg.norm(w - cam[:2], axis=1))[0, 1]
        if best is None or score > best[0]:
            best = (score, H)
    if best is None:
        raise RuntimeError("the 4 dots don't fit the given dot positions")
    return {"H": best[1].tolist(), "camera_pos": cam.tolist(), "markers": [list(m) for m in markers],
            "image_size": [img.shape[1], img.shape[0]], "time": time.strftime("%Y-%m-%d %H:%M:%S")}


def _det(H: np.ndarray, p) -> float:
    """Sign of the homography's local stretch at pixel p (negative = turning direction flipped)."""
    a, b, c = to_table(H, [p, (p[0] + 1, p[1]), (p[0], p[1] + 1)])
    (x1, y1), (x2, y2) = b - a, c - a
    return float(x1 * y2 - y1 * x2)


def load_calib() -> dict:
    if not CALIB_FILE.exists():
        raise RuntimeError("The camera isn't calibrated yet.")
    return json.loads(CALIB_FILE.read_text())


# -- detection -----------------------------------------------------------------------

def to_table(H: np.ndarray, pts) -> np.ndarray:
    return cv2.perspectiveTransform(np.asarray(pts, np.float32).reshape(-1, 1, 2), H).reshape(-1, 2)


def lift(p_table: np.ndarray, h: float, cam: np.ndarray) -> np.ndarray:
    """Point on the camera->table-point line at height h (the ray hits the table at p_table)."""
    return cam[:2] + (p_table - cam[:2]) * (cam[2] - h) / cam[2]


def detect(query: str | None = None, img: np.ndarray | None = None, calib: dict | None = None,
           need_position: bool = True) -> list[dict]:
    """Objects on the table, biggest / most confident first. Each has:
      name ("red cup", "something blue"), label ("cup" or "object"), colour (or None),
      center [x, y, z] m, size (width, m), height (m), pixel [u, v], box [x1, y1, x2, y2].
    With a query ("red", "cup", "the red ball") only the matching ones are returned.
    Without a calibration (need_position=False) center/size/height are None."""
    try:
        calib = calib or load_calib()
    except RuntimeError:
        if need_position:
            raise
        calib = None
    img = grab() if img is None else img
    dets = _yolo(img, calib) if DETECTOR == "yolo" else []
    if calib:
        dets = [d for d in dets if on_table(d, calib)]
    for d in _colour_blobs(img, calib, MIN_AREA_EXTRA if DETECTOR == "yolo" else MIN_AREA):
        u, v = d["pixel"]
        if not any(b[0] <= u <= b[2] and b[1] <= v <= b[3] for b in (y["box"] for y in dets)):
            dets.append(d)  # a coloured thing YOLO didn't recognise
    return match(dets, query) if query else dets


def _colour_blobs(img: np.ndarray, calib: dict | None, min_area: int = MIN_AREA) -> list[dict]:
    out = []
    for colour, ranges in COLOURS.items():
        for c in blobs(img, ranges, min_area):
            u, v = centre(c)
            x, y, w, h = cv2.boundingRect(c)
            d = {"name": f"something {colour}", "label": "object", "colour": colour, "center": None, "size": None,
                 "height": None, "pixel": [round(u), round(v)], "box": [x, y, x + w, y + h], "conf": 1.0}
            if calib:
                H, cam = np.array(calib["H"]), np.array(calib["camera_pos"])
                # Width: map the outline onto the table, take the short side of the smallest box around
                # it (the long side is stretched away from the camera). The widest part of the object
                # is about at its mid-height h = w/2, seen enlarged by cam_z / (cam_z - h):
                #   w_table = w * cz / (cz - w/2)   =>   w = w_table * cz / (cz + w_table / 2)
                outline = to_table(H, c.reshape(-1, 2))
                (_, _), (a, b), _ = cv2.minAreaRect(outline.astype(np.float32))
                w_table = min(a, b)
                wid = w_table * cam[2] / (cam[2] + w_table / 2)
                # Assume it is about as tall as wide; its picture centre ~ its mid-height.
                xy = lift(to_table(H, [(u, v)])[0], wid / 2, cam)
                d.update(center=[round(float(xy[0]), 4), round(float(xy[1]), 4), round(wid / 2, 4)],
                         size=round(float(wid), 4), height=round(float(wid), 4))
            out.append(d)
    return out


_model = None


def _yolo(img: np.ndarray, calib: dict | None) -> list[dict]:
    global _model
    if _model is None:
        from ultralytics import YOLO  # only needed for this detector
        _model = YOLO(YOLO_MODEL)
    res = _model.predict(img, conf=YOLO_CONF, verbose=False)[0]
    out = []
    for box, cls, conf in zip(res.boxes.xyxy.tolist(), res.boxes.cls.tolist(), res.boxes.conf.tolist()):
        label = res.names[int(cls)]
        if label in IGNORE:
            continue
        label = SHORT_NAMES.get(label, label)
        x1, y1, x2, y2 = box
        colour = main_colour(img, box)
        d = {"name": f"{colour} {label}" if colour else label, "label": label, "colour": colour,
             "center": None, "size": None, "height": None, "pixel": [round((x1 + x2) / 2), round((y1 + y2) / 2)],
             "box": [round(x1), round(y1), round(x2), round(y2)], "conf": round(conf, 2)}
        if calib:
            d.update(box_position(box, np.array(calib["H"]), np.array(calib["camera_pos"])))
        out.append(d)
    return out


def on_table(d: dict, calib: dict) -> bool:
    """In the arm's area, not huge, and not one of the calibration dots."""
    x, y, _ = d["center"]
    if not (TABLE_AREA["x"][0] <= x <= TABLE_AREA["x"][1] and TABLE_AREA["y"][0] <= y <= TABLE_AREA["y"][1]):
        return False
    if d["size"] > 0.15:
        return False
    return all(np.hypot(x - mx, y - my) > 0.02 for mx, my in calib["markers"])


def box_position(box, H: np.ndarray, cam: np.ndarray) -> dict:
    """Where a detection box stands on the table, for a camera above the table looking at it.

    - Width: the box's bottom corners mapped onto the table (the bottom edge is the object's near
      side, at or near table level).
    - Height: the box's top is the object's far top edge, seen along the line from the camera.
      Map the top pixel to the table (where that line hits it, distance D from the camera's foot);
      the line is at height cz * (1 - d / D) at distance d, and the far top edge is at about
      d = (distance to the near edge) + width. Round things (balls) have no edge there and come out
      far too flat; then assume they are as tall as they are wide.
    - Centre: the box's middle pixel shows about the object's middle, at half its height: map it to
      the table and slide it back toward the camera to that height (lift()).
    """
    x1, y1, x2, y2 = box
    near_l, near_r, near, top, mid = to_table(
        H, [(x1, y2), (x2, y2), ((x1 + x2) / 2, y2), ((x1 + x2) / 2, y1), ((x1 + x2) / 2, (y1 + y2) / 2)])
    w = float(np.linalg.norm(near_r - near_l))
    d_far = float(np.linalg.norm(near - cam[:2])) + w
    d_top = float(np.linalg.norm(top - cam[:2]))
    h = cam[2] * (1 - d_far / d_top) if d_top > d_far else 0.0
    if h < 0.5 * w:
        h = w  # round, or a flat-ish guess: treat as about as tall as wide
    h = min(0.2, h)
    c = lift(mid, h / 2, cam)
    return {"center": [round(float(c[0]), 4), round(float(c[1]), 4), round(h / 2, 4)],
            "size": round(w, 4), "height": round(h, 4)}


def main_colour(img: np.ndarray, box) -> str | None:
    """red / green / blue if enough of the box's middle is clearly that colour, else None."""
    x1, y1, x2, y2 = (int(v) for v in box)
    dx, dy = (x2 - x1) // 4, (y2 - y1) // 4
    patch = img[y1 + dy:y2 - dy, x1 + dx:x2 - dx]
    if patch.size == 0:
        return None
    hsv = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV)
    best, share = None, 0.25  # at least a quarter of the middle
    for name, ranges in COLOURS.items():
        mask = np.zeros(hsv.shape[:2], np.uint8)
        for lo, hi in ranges:
            mask |= cv2.inRange(hsv, np.array(lo), np.array(hi))
        f = float(mask.mean()) / 255
        if f > share:
            best, share = name, f
    return best


def match(dets: list[dict], query: str) -> list[dict]:
    """Detections fitting a spoken request: every colour word must match the colour, and the
    other words (if any) must match the label ("ball" fits "ball", "cup" fits "cup")."""
    words = [w.strip(".,!?") for w in query.lower().split()]
    words = [w for w in words if w and w not in FILLER]
    colours = {w for w in words if w in COLOURS}
    nouns = {w.rstrip("s") for w in words if w not in COLOURS}
    named, unnamed = [], []
    for d in dets:
        if colours and d["colour"] not in colours:
            continue
        if d["label"] == "object":
            # A colour patch nobody named: "the red ball" may well be it, if a colour was said.
            if colours:
                unnamed.append(d)
            continue
        label_words = {w.rstrip("s") for w in d["label"].split()}
        if nouns and not nouns & label_words:
            continue
        named.append(d)
    return named + unnamed  # things YOLO recognised first


def annotate(img: np.ndarray, dets: list[dict]) -> np.ndarray:
    img = img.copy()
    for d in dets:
        x1, y1, x2, y2 = d["box"]
        cv2.rectangle(img, (x1, y1), (x2, y2), (255, 255, 255), 1)
        text = d["name"]
        if d["center"]:
            x, y, _ = d["center"]
            text += f"  x{x * 100:.1f} y{y * 100:.1f} h{d['height'] * 100:.1f} cm"
        cv2.putText(img, text, (x1, max(12, y1 - 5)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1, cv2.LINE_AA)
    return img


def live(port: int) -> None:
    """Grab, detect and annotate in a loop; serve the latest result as a self-refreshing page."""
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    latest = {"jpg": b""}
    page = (b"<!doctype html><title>table vision</title><body style='margin:0;background:#111'>"
            b"<img id=i style='max-width:100%'><script>setInterval(()=>{document.getElementById('i').src="
            b"'/look.jpg?'+Date.now()},300)</script>")

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            body, ctype = (latest["jpg"], "image/jpeg") if self.path.startswith("/look.jpg") else (page, "text/html")
            self.send_response(200)
            self.send_header("content-type", ctype)
            self.send_header("content-length", str(len(body)))
            self.send_header("cache-control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    threading.Thread(target=ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever, daemon=True).start()
    print(f"live view: http://localhost:{port}  (Ctrl+C stops)")
    while True:
        try:
            img = grab()
            latest["jpg"] = cv2.imencode(".jpg", annotate(img, detect(img=img, need_position=False)))[1].tobytes()
        except (OSError, RuntimeError) as e:
            print("camera:", e)
            time.sleep(1)


def main() -> None:
    ap = argparse.ArgumentParser(description="One-camera table vision")
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("calibrate", help="find the 4 yellow dots and save the calibration")
    c.add_argument("--from-sim", action="store_true", help="take dot and camera positions from the sim")
    c.add_argument("--markers", help='"x1,y1 x2,y2 x3,y3 x4,y4" in metres')
    c.add_argument("--camera-pos", nargs=3, type=float, metavar=("X", "Y", "Z"))
    lk = sub.add_parser("look", help="print what the camera sees")
    lk.add_argument("query", nargs="*", help='only these, e.g. "red cup"')
    sh = sub.add_parser("show", help="save an annotated picture as look.jpg")
    sh.add_argument("--out", default=str(Path(__file__).with_name("look.jpg")))
    lv = sub.add_parser("live", help="live annotated view in the browser: http://localhost:8060")
    lv.add_argument("--port", type=int, default=8060)
    args = ap.parse_args()

    if args.cmd == "calibrate":
        if args.from_sim:
            base = CAMERA.rsplit("/", 1)[0]
            with urllib.request.urlopen(base + "/scene", timeout=5) as r:
                scene = json.load(r)
            markers, cam = scene["markers"], scene["camera"]["position"]
        else:
            if not (args.markers and args.camera_pos):
                ap.error("give --markers and --camera-pos (or --from-sim)")
            markers = [tuple(map(float, p.split(","))) for p in args.markers.split()]
            cam = args.camera_pos
        calib = calibrate(markers, cam)
        CALIB_FILE.write_text(json.dumps(calib, indent=2))
        print(f"saved {CALIB_FILE}")
    elif args.cmd == "look":
        for d in detect(" ".join(args.query) or None, need_position=False):
            print(json.dumps(d))
    elif args.cmd == "live":
        live(args.port)
    else:
        img = grab()
        dets = detect(img=img, need_position=False)
        cv2.imwrite(args.out, annotate(img, dets))
        print(f"saved {args.out}: " + (", ".join(d["name"] for d in dets) or "nothing found"))


if __name__ == "__main__":
    main()
