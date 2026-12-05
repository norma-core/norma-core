# Table camera + YOLO on the Mac

Everything runs on the Mac that the arm is plugged into: the station, the arm API, the voice actions
server and the webcam. You can test the camera and YOLO first, without the arm.

## 0. Get it on the Mac (once)

It's in the team's fork, branch `my-changes`, folder `software/station/examples/voice-pick`:

```
cd norma-core            # the team's fork on the Mac
git fetch origin
git checkout my-changes
cd software/station/examples/voice-pick
chmod +x *.sh
```

Later updates: `git pull` in the same place.

- The Mac needs `uv` (`brew install uv`) and, for voice, `cloudflared` (`brew install cloudflared`).
- The secret token (`.actions_token`) is not in git. For the ElevenLabs agent, create it in this folder:
  one line with the token from the agent's `Authorization` header (the part after `Bearer `).
  Without it the actions server accepts requests without a token (fine without the tunnel).

## 1. See what YOLO finds (no arm needed)

```
./vision.sh live
```

Open **http://localhost:8060**: the webcam picture with a box and a name around everything YOLO
recognises. The first run downloads a few things (a minute or two).

- macOS asks for **camera permission** for Terminal the first time: allow it (System Settings →
  Privacy & Security → Camera). Then run the command again.
- Wrong camera (the MacBook's own or an iPhone)? Ctrl+C, then `TABLE_CAMERA=1 ./vision.sh live`
  (or 2). Use the same `TABLE_CAMERA=...` in front of every command below.

Things YOLO knows well: cup, bottle, ball, apple, orange, banana, scissors, mouse, remote, phone, book,
toothbrush, ... (the 80 "COCO" classes). Things it doesn't know are still found if they're clearly
**red, green or blue** ("something red").

Other commands:
- `./vision.sh show`: saves one annotated picture as `look.jpg` in this folder
- `./vision.sh look cup`: prints what matches "cup"

Tips: a plain, matte, light table (or a sheet of paper) works best. Avoid red/green/blue things in
the background. Good light, no strong shadows.

## 2. Calibrate (to get positions in centimetres)

1. **Mount the camera** on a stand (or tape it to a box) ~30-40 cm above the table, in front of the
   arm, looking down at the work area at an angle. It must not move after calibrating.
2. **Make 4 yellow dots** (~1.5 cm, e.g. cut from a yellow sticky note) and tape them to the table
   around the work area. Measure their positions from the **centre of the arm's base** (under its
   turning axis): X = forward, Y = left (from the arm's point of view), in metres. Suggested
   (same as the sim): `0.09,0.13  0.09,-0.13  0.25,0.13  0.25,-0.13`
   (9 and 25 cm in front, 13 cm left and right).
3. **Measure the camera lens position** the same way (tape measure, ±2 cm is fine), e.g. 42 cm in
   front, 0 to the side, 40 cm up = `0.42 0 0.40`.
4. Move the arm out of the way. In the live view, check all 4 dots are visible and nothing else is
   yellow. Then:

```
./vision.sh calibrate --markers "0.09,0.13 0.09,-0.13 0.25,0.13 0.25,-0.13" --camera-pos 0.42 0 0.40
```

It saves `table_calib_real.json`. Now `./vision.sh live` also shows each object's position (x, y) and
height in cm. Check with a ruler: expect within ~1 cm.

Without the arm you can still try this: mark any spot on the table as the "base" and measure from it.

## 3. With the arm

Follow `REAL_ROBOT.md` for calibrating the arm (on a Mac skip its USB/WSL setup, parts A and B), then:

```
./run_real.sh                # starts the station, the arm API and the actions server
./run_real.sh --no-station   # if the station is already running
```

It uses the webcam (`TABLE_CAMERA`, default 0), YOLO and `table_calib_real.json`. Test by hand
before voice (with a hand near the arm's power switch):

```
T=$(cat .actions_token)
curl -s -X POST localhost:8030/actions/do -H "Authorization: Bearer $T" -H 'content-type: application/json' -d '{"action":"home"}'; echo
curl -s -X POST localhost:8030/actions/do -H "Authorization: Bearer $T" -H 'content-type: application/json' -d '{"action":"look"}'; echo
curl -s -X POST localhost:8030/actions/do -H "Authorization: Bearer $T" -H 'content-type: application/json' -d '{"action":"pick","object":"cup"}'; echo
```

Then the tunnel and ElevenLabs as in `HOW_TO_RUN.md`: `cloudflared tunnel --url http://localhost:8030`.

Before looking, the arm moves to the back left (6 cm forward, 18 cm left, 8 cm up) to get out of the
camera's way: keep that spot clear.

The arm can only grab something lying about 12-21 cm in front of the base and up to 10 cm to each
side, no wider than 4.5 cm (the gripper opens 5 cm) and no taller than 8 cm.

## If something goes wrong

| What you see | What to do |
|---|---|
| `camera 0 didn't open` | Camera permission for Terminal; another app using it (Zoom, FaceTime, Station's usb-video driver); or try `TABLE_CAMERA=1` |
| Nothing found | Is it one of the COCO things? Lower the bar: `TABLE_YOLO_CONF=0.2 ./vision.sh live` |
| Lots of "something blue" | Background clutter: clear the table, or `TABLE_MIN_AREA_EXTRA=1000 ./vision.sh live` |
| `found 3 yellow dots, need 4` | A dot is hidden (by the arm?), too small, or poorly lit |
| Positions off by several cm | Camera moved after calibrating, dot positions mistyped, or wrong camera position |
| "The camera isn't calibrated yet." | Do step 2 |
