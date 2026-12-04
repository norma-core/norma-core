# WiFi lamp

Station driver for the robot desk lamp with the XIAO ESP32-S3 head
(`hardware/lamp`, LED version), over the lamp's WiFi REST API.

## Configuration

```yaml
drivers:
  wifi-lamp:
    enabled: true
    ip: 192.168.0.56        # IP or host name, optionally :port; plain http
    update-interval: 15s    # default 15s, at least 1s
```

## How it works

- Every `update-interval` the driver reads `GET /api/lamp` and `GET /api/status`
  and writes an `RxEnvelope` (`WIFI_LAMP_STATE`) to `wifi-lamp/rx`: joints
  (angle, target, temperature, current, load), torque, running action, light
  (mode, colour, brightness, the ring's pixels), WiFi, uptime, firmware.
  A failed read writes `WIFI_LAMP_UNREACHABLE` once per distinct error and keeps
  the last known state. If only `/api/status` fails, the lamp reading is still
  recorded, with the previous status fields.
- Commands arrive on the station `commands` queue as `STC_WIFI_LAMP_COMMAND`
  (`wifi_lamp.Command`): `action` (one of the `LampAction` values: a safe pose, a gesture or
  `LAMP_ACTION_STOP`; an unknown number is rejected), `torque`,
  `light` (mode, colour, brightness, speed) or `pose` (any of the five joints
  in degrees; joints left out keep their target). Each is recorded in
  `wifi-lamp/tx`, echoed as `WIFI_LAMP_COMMAND`, sent to the lamp, and the
  lamp's reply is written as `WIFI_LAMP_COMMAND_SUCCESS` (or `..._FAILED` /
  `..._REJECTED` with the reason).
- A pose the lamp refuses because the shade would hit the desk (`floorBlocked`
  in its reply) is recorded as `WIFI_LAMP_COMMAND_FAILED`.
- A `light` or `pose` command that waited more than 3 s for a slow lamp is
  dropped (`..._FAILED`, "expired"), so old slider moves do not replay. `action`
  (stop included) and `torque` are always sent.
- When the lamp does not take a command it is read at once, so a lamp that went
  away is recorded as `WIFI_LAMP_UNREACHABLE` even while commands keep coming.
- After a command the lamp is read again 1 s later, and every second while a
  gesture is running (up to 30 s); then the update interval starts over.
- Every `RxEnvelope` carries the whole state, so the newest entry is enough to
  show the lamp at any moment of a recording.
