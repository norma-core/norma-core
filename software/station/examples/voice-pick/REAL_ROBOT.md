# Running the voice agent on the real robot arm

Same voice agent, same tunnel, same commands. Only the bottom layer changes: the fake station
(sim) is replaced by the real station, which talks to the motors over USB.

```
voice → tunnel → actions server → arm API → REAL station → motors
```

**On a Mac:** skip parts A and B below (they are for WSL), run the commands from the `voice-pick`
folder (`./run_real.sh` instead of `~/hackathon/voice/run_real.sh`), and see `REAL_CAMERA.md` for
the table camera.

**Safety first:** keep one hand near the arm's **power switch / power plug** the whole time
you're testing. "Stop!" works, but the power switch is the real emergency stop.

## One-time setup

### A. Let WSL see the robot's USB cable

WSL can't see USB devices by default. On **Windows**, in **PowerShell as Administrator**:

```
winget install usbipd
```

Plug in the arm's USB cable (the **follower** arm, the 12 V one), then still in admin PowerShell:

```
usbipd list
```

Find the line for the robot's USB adapter (often "USB Serial" or "USB-SERIAL CH340"/"CH343"),
note its BUSID (like `2-3`), and run:

```
usbipd bind --busid 2-3
usbipd attach --wsl --busid 2-3
```

`bind` is one-time. `attach` must be repeated **every time** you plug the arm in or restart the laptop.

Check in WSL: `ls /dev/ttyACM* /dev/ttyUSB*` should now show a device.

### B. Allow your user to use serial ports

In WSL (needs your password):

```
sudo usermod -aG dialout $USER
```

Then close **all** WSL terminals and open a new one (the group only applies to new sessions).

### C. Set up the arm on the table

- Clamp or weigh down the base so it can't tip.
- The base should sit on the **same table surface** the arm will work above (all heights are
  measured from the bottom of the base).
- Clear the area around it: nothing within ~35 cm.

## Calibrate (once per arm, and again after reassembly)

1. Start only the station:
   ```
   cd ~/hackathon/station && ./station --web
   ```
2. Open **http://localhost:8889** in your browser. You should see the arm listed.
3. Go to the **Calibration** page → **Auto Calibrate**. The arm moves each joint to its limits;
   stay clear and keep your hand near the power.
4. When it's done → **Freeze**. This saves the calibration; it survives restarts.
5. Stop the station with **Ctrl+C**.

## Every time

### 1. Start the robot (terminal 1)

```
~/hackathon/voice/run_real.sh
```

This starts the station, the arm API (at a **slower** speed than the sim, 300 instead of 600)
and the actions server. Wait for `Uvicorn running on http://0.0.0.0:8030`.

### 2. Check it sees the arm (any terminal)

```
curl -s localhost:8020/api/v1/arms
```

Look for `"role":"follower"` and `"calibrated":true`. If `calibrated` is false, redo the calibration.

### 3. First test by hand, before voice

With your hand near the power switch:

```
T=$(cat ~/hackathon/voice/.actions_token)
curl -s -X POST localhost:8030/actions/home  -H "Authorization: Bearer $T"; echo
curl -s -X POST localhost:8030/actions/close -H "Authorization: Bearer $T"; echo
curl -s -X POST localhost:8030/actions/open  -H "Authorization: Bearer $T"; echo
```

The arm should go to the ready position (gripper pointing down, ~16 cm in front, ~6 cm up),
then close and open the gripper. If anything looks wrong, switch off the power.

### 4. Tunnel + voice

Exactly as with the sim (see `HOW_TO_RUN.md`, steps 2-4): start the tunnel, update the URL
in ElevenLabs, Preview, **"Go home"** first, then the other commands.

### 5. Stop

Ctrl+C in both terminals. The motors keep holding their position after the software stops;
support the arm before switching off the power, or it will drop.

## Things that differ from the sim

- **It's less precise**: expect ±1-2 cm (printed parts, gear play).
- **Moves can "stall"** under load; the API corrects a couple of times and then reports it.
- **Closing on an object works for real**: the robot says "Got it, I'm holding something."
- **Speed**: once you trust it, start with `MOTION_SPEED=600 ~/hackathon/voice/run_real.sh` for normal speed.
- **Fin Ray fingers**: if you've fitted them, nothing changes in software; the fingertip is at the same spot.
- **Leader arm**: if a leader arm is also plugged in, the station mirrors it onto the follower.
  The arm API stops that mirroring as soon as it moves the arm, so voice commands win.

## If something goes wrong

| What you see | What to do |
|---|---|
| No `/dev/ttyACM*` / station finds no arm | Redo `usbipd attach --wsl --busid ...` in admin PowerShell |
| `Permission denied` on the serial port | Step B, then open a fresh terminal |
| `/arms` shows `[]` | Arm not powered, or USB not attached to WSL |
| `"calibrated": false` / "The arm isn't calibrated yet." | Calibrate (Calibration page → Auto Calibrate → Freeze) |
| `"role":"leader"` only | You plugged in the leader arm; the voice agent drives the 12 V follower |
| "The move failed: motor_error." | A motor reported a fault: power off, check cables, power on |
