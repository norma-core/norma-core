# voice-pick: talk to the ElRobot arm, and let it pick things up

A voice agent (ElevenLabs) or anything that can POST JSON drives the arm through a small set of safe,
named actions: home, open/close, move left/right/... by N cm, wave, nod, stop, status, and with a
table camera: look ("what do you see?"), pick ("pick up the red cup") and place ("put it down").

```
voice → tunnel → actions_server.py → elrobot-ik API (../elrobot-ik-api) → station → arm
                        │
                        └─ table_vision.py: one fixed webcam, YOLO + colour, 4-dot calibration
```

| File | What it is |
|---|---|
| `actions_server.py` | The named actions (FastAPI, port 8030). One endpoint for agents: `POST /actions/do` |
| `table_vision.py` | Finds objects on the table and their position in the arm's frame (YOLO or colour) |
| `run_real.sh` | Starts station + arm API + actions server with the real arm (Linux / macOS) |
| `vision.sh` | The camera on its own: live view with boxes, calibration |
| `REAL_CAMERA.md` | **Start here on the Mac**: camera, YOLO, calibration, then the arm |
| `REAL_ROBOT.md` | Running on the real arm, safety, troubleshooting |
| `ELEVENLABS_SETUP.md` | Setting up the voice agent and its `robot_action` tool |
| `HOW_TO_RUN.md` | Everyday steps with the MuJoCo sim (the sim itself is not in this repo) |

How the camera works: the table is flat, so a picture position maps to a table position with a
homography, found once from 4 yellow dots at measured spots. Objects stick up, so the position is
corrected with the camera's (tape-measured) position. YOLO (yolo11n, CPU) names the objects; clearly
red/green/blue things it doesn't know are found by colour. Tested in simulation: about 2-3 mm error.
Not yet tested with a real camera and arm.

Safety: the actions only reach targets inside a small, reachable box with the gripper pointing down,
and the arm API still checks reach and collisions. Keep a hand near the arm's power switch.
