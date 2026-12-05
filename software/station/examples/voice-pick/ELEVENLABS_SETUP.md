# Setting up the ElevenLabs voice agent

The agent hears you, picks an action, calls the robot through the tunnel, and speaks the reply.
ElevenLabs renames buttons now and then; if a label below doesn't match exactly, look for the closest one.

Before you start, have these two things ready:

- **Tunnel URL**: printed by `cloudflared` (looks like `https://some-words.trycloudflare.com`).
  It changes every time the tunnel restarts; see "Each time you restart" at the end.
- **Token**: run `cat ~/hackathon/voice/.actions_token` and copy the output.

## 1. Create the agent

1. Go to elevenlabs.io and open **Agents** (in the left sidebar, sometimes under "Conversational AI").
2. **Create agent** → **Blank template**. Name it `Robot arm`.

## 2. Agent settings

**First message**
```
Hi, I'm the robot arm. Tell me what to do.
```

**System prompt** (paste all of it)
```
You are the voice of a small robot arm on a table. You control it with the robot_action tool.

Actions:
- home: go to the ready position
- open / close: open or close the gripper
- move: move the gripper left, right, forward, back, up or down by 1 to 10 cm
  (default 5 cm; "a bit" or "a little" = 2 cm, "a lot" = 10 cm)
- wave: wave hello
- nod: nod yes
- stop: stop immediately and hold still
- status: say where the arm is
- look: say what is on the table
- pick: pick something up; put what the user called it in object, e.g. "red ball", "cup", "the blue one"
- place: put down what it is holding, right where the gripper is

Rules:
- When the user asks for an action, call the tool right away. Don't ask for confirmation.
- If the user says "stop", "halt", "freeze" or "wait", call the stop action immediately.
- Left and right are from the robot's point of view.
- After each call, speak the "say" text from the result, word for word, and nothing else.
- "Put it down" / "drop it" / "let go" = place. "Put it on the left" = move left, then place.
- If the user doesn't say what to pick, ask.
- If a request isn't one of the actions, say you can't do that yet and list what you can do.
- Keep every reply to one short sentence.
```

**LLM**: any fast model works (for example a "Flash" or "Haiku" model). Fast matters more than smart here.

**Voice**: pick any voice you like.

## 3. Add the robot tool

In the agent's **Tools** section: **Add tool** → **Webhook**.

| Field | Value |
|---|---|
| Name | `robot_action` |
| Description | `Makes the robot arm do one action and returns a sentence to speak.` |
| Method | `POST` |
| URL | `<tunnel URL>/actions/do` |
| Response timeout | optional, under **Advanced**: `30` seconds if you find it (the default is enough; a wave takes ~10 s) |

Leave **Authentication** empty (the token goes in a header below), **Response filtering** on "All fields",
and skip path/query parameters, dynamic variables and mocks.

**Headers** → add one:

| Name | Value |
|---|---|
| `Authorization` | `Bearer <token>` (the word Bearer, a space, then the token) |

If ElevenLabs offers to store the header value as a **secret**, do that.

**Body parameters** → add three properties:

| Identifier | Type | Required | Description |
|---|---|---|---|
| `action` | String | yes | `One of: home, open, close, move, wave, nod, stop, status, look, pick, place` |
| `direction` | String | no | `Only for move. One of: left, right, forward, back, up, down` |
| `cm` | Number | no | `Only for move. Distance in centimetres, 1 to 10. Default 5.` |
| `object` | String | no | `Only for pick. What to pick up, as the user said it, e.g. "red ball", "cup", "the blue one"` |

If there's an **Enum** or "allowed values" option, enter the lists there too.

Save the tool, then **save / publish** the agent.

## 4. Try it

Make sure everything is running (`~/hackathon/sim/run_sim.sh` plus the tunnel), keep the MuJoCo
window visible, then press **Test AI agent** (or the call button) on the agent page and allow the microphone.

Things to say:
- "Go home." / "Wave." / "Nod."
- "Close the gripper." / "Open it."
- "Move left five centimetres." / "Go up a bit." / "Move forward a lot."
- "Where are you?"
- Start a wave, then say "Stop!"
- "What do you see?" / "Pick up the red ball." / "Move left a lot." / "Put it down."
  (With YOLO on a real camera also things like "Pick up the cup.")

## Each time you restart

The free tunnel gets a new address on every start. After restarting it, open the agent → Tools →
`robot_action` and replace the start of the URL with the new one. The token stays the same.

## If something goes wrong

| Symptom | Likely cause |
|---|---|
| Agent says it couldn't reach the tool / an error | Tunnel not running, or the URL in the tool is an old one |
| 401 error | Token missing or mistyped in the Authorization header (needs `Bearer ` in front) |
| "I can't reach the robot controller." | The arm API (port 8020) isn't running: restart `run_sim.sh` |
| Agent talks but nothing moves | Check the tool was saved and the agent was published after adding it |
