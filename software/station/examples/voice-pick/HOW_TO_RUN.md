# How to run the voice-controlled robot arm (sim)

Every time you want to use it: two terminals, one URL update, then talk.

## 1. Start the robot (terminal 1)

```
~/hackathon/sim/run_sim.sh
```

Wait until:
- the **MuJoCo window** opens with the arm, and
- the terminal shows `Uvicorn running on http://0.0.0.0:8030`.

Leave this terminal open.

## 2. Start the tunnel (terminal 2)

Open a second terminal (any folder is fine) and run:

```
~/.local/bin/cloudflared tunnel --url http://localhost:8030
```

After a few seconds it prints an address like:

```
https://some-random-words.trycloudflare.com
```

Copy it. Leave this terminal open too.

## 3. Update the URL in ElevenLabs

The tunnel address is new every time, so:

1. elevenlabs.io → **Agents** → **RoboArm**
2. Left sidebar → **Tools** → `robot_action`
3. Set the URL to your new address + `/actions/do`, e.g.
   `https://some-random-words.trycloudflare.com/actions/do`
4. Save the tool. (Publish may be greyed out; that's fine, the tool saves on its own.)

The token header stays the same; don't touch it.

## 4. Talk to it

1. Put the MuJoCo window where you can see it.
2. On the RoboArm page, click **Preview** (top bar), then the call button. Allow the microphone.
3. **Say "Go home" first.** The arm starts stretched out and can only move once it's home.
4. Then try:

| Say | What happens |
|---|---|
| "Go home" | ready position |
| "Wave" / "Nod" | waves / nods |
| "Close the gripper" / "Open the gripper" | jaws close / open |
| "Move left 5 centimetres" | also right, forward, back, up, down (1-10 cm) |
| "Go up a bit" / "Move right a lot" | 2 cm / 10 cm |
| "Where are you?" | says its position |
| "What do you see?" | moves aside, looks with the table camera, lists what it sees |
| "Pick up the red ball" | finds it with the camera, grabs it, lifts it ("the blue one", "green ball", ...) |
| "Put it down" | sets the held thing down under the gripper ("Open the gripper" drops it) |
| "Stop!" | stops right away |

Try: "Pick up the red ball", "Move left a lot", "Put it down".

Left and right are from the robot's point of view.

## Table camera (sim)

The sim has a red ball, a green ball and a blue cube at random spots, 4 yellow calibration dots, and a
fixed camera in front of the arm. See its picture at http://localhost:8040/camera.jpg (refresh the page).
- New random layout: `curl -X POST localhost:8040/reset`
- Same layout every start: `~/hackathon/sim/run_sim.sh --seed 1`
- Objects are found by colour. To use YOLO instead (it also names them, e.g. "red ball"):
  `TABLE_DETECTOR=yolo ~/hackathon/sim/run_sim.sh`
- The camera is already calibrated (`~/hackathon/voice/table_calib.json`). Only if you change the sim's
  camera or dots, redo it (from `~/hackathon/norma-core/software/station/examples/elrobot-ik-api`):
  `uv run --with opencv-python-headless python ~/hackathon/voice/table_vision.py calibrate --from-sim`

## 5. Stop everything

Press **Ctrl+C** in terminal 1 and in terminal 2.

## If something goes wrong

| What you see | What to do |
|---|---|
| `address already in use` in terminal 1 | An old copy is still running. Close old terminals (or Ctrl+C them), then start again. |
| Agent talks but the arm doesn't move, and terminal 1 shows no `POST /actions/do` line | The tool URL is old or the tunnel stopped. Redo steps 2 and 3. |
| Terminal 1 shows `POST /actions/do ... 401` | The `Authorization` header is wrong. It must be `Bearer <token>`; get the token with `cat ~/hackathon/voice/.actions_token`. |
| "I'm not in my work area yet" | Say "Go home" first. |
| "I can't go any further ..." | The arm is at the edge of what it can reach. Move the other way or go home. |
| "I can't reach the robot controller." | Terminal 1 stopped or crashed. Restart step 1. |
| It hears words you didn't say | Speak closer to the mic, in a quieter room. |
| "I can't see: the camera isn't working." | The sim (terminal 1) isn't running, or it's an old version: restart step 1. |
| "I can't see anything red." | Look at http://localhost:8040/camera.jpg to see what the camera sees. |

## Good to know

- The token is in `~/hackathon/voice/.actions_token`. Keep it private; anyone with the URL and the token can move the robot.
- Want to test without voice? Open http://localhost:8030/docs in a browser, pick an action, click
  **Try it out**, and put `Bearer <token>` in its `authorization` box before clicking **Execute**.
- Full ElevenLabs agent setup (if you ever need to recreate it): `ELEVENLABS_SETUP.md` in this folder.
