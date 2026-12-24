# @normacore/station-client

A headless TypeScript client for NormaCore station. It speaks the NormFS
WebSocket protocol that every station serves, so the same code reaches a
station on this machine or one on a robot across the network. It has no
dependency on the DOM or on Node, and runs on the main thread, in a Web Worker
and in tests.

It is consumed from source by `station-cockpit` and is not published.

## What it provides

| Export | Purpose |
| --- | --- |
| `StationClient` | One connection: version handshake, clock sync, the live feed, history, reconnecting after a drop, and appending packets to a station queue (`enqueue`) |
| `parseStationAddress` | Accepts `robot.local`, `10.0.0.5:8889`, the station's web address, or a full `ws://` or `wss://` URL; a port typed there is kept even where it is the scheme's default |
| `NormFsClient` | Reads and writes against the station's queues |
| `LiveFeed` | Follows the newest inference state, reading only the queue entries whose pointer changed |
| `History` | Samples recorded frames, finds the oldest one still stored, reads a signal across many frames |
| `extractSignals` | Lists every numeric value in a decoded payload as a `path` and a `value` |
| `@normacore/station-client/testing` | `MockStation`, a station that speaks the real protocol in memory or over loopback, with telemetry fixtures |

## Use

```ts
import { StationClient, extractSignals } from '@normacore/station-client';

const client = new StationClient();
client.on('status', (status) => console.log(status)); // connecting → connected
client.on('frame', (frame) => {
  for (const entry of frame.entries) {
    if (entry.data) console.log(entry.queueId, extractSignals(entry.data));
  }
});
client.on('problem', (problem) => console.error(problem.message));
client.connect('robot.local'); // ws://robot.local:8889/api
```

A station that is up but has not recorded anything yet is reported through the
`waiting` event, not as an error.

Every second or so the client says how the connection is doing (`stats`):
frames a second, bytes, the round trip to the station, and how far the
station's wall clock is from this machine's (`clockOffsetMs`: the station's
minus this machine's, taken from the quickest of the last sixteen pings). That
last one is what sets the recordings of several stations beside each other:
each station keeps its own clock, and no two agree to the millisecond.

```ts
client.on('stats', (stats) => {
  console.log(stats.fps, stats.rttMs, stats.clockOffsetMs); // 48.9 3.2 12.4
});
```

Video and thermal cameras are followed by streams of their own, each on a
connection of its own to the station: `CameraStream` decodes a camera's frames
to bitmaps, and `ThermalStream` follows a HikMicro thermal camera's queue and
hands its frames over with the camera's record, which `renderThermalFrame`
turns into a picture in false colour and, where the record holds the camera's
calibration, degrees Celsius. The palette is the third argument: one of
`THERMAL_PALETTES` (`arctic`, `iron`, the default, `silver`, `terminator`).
A frame as it was recorded is read back over the same connection with `at`:

```ts
import { ThermalStream, renderThermalFrame } from '@normacore/station-client';

const thermal = new ThermalStream('/station/hikmicro-thermal/EA0000001');
thermal.on('frame', (frame) => {
  const picture = renderThermalFrame(frame.envelope, frame.frame, 'arctic');
  console.log(picture.width, picture.height, picture.minC, picture.maxC, picture.centerC); // 256 192 20.4 23.4 20.9
});
thermal.on('status', (status) => console.log(status.state, status.reason));
thermal.start('ws://robot.local:8889/api');

// Later: the frame at entry 123 as it was recorded, with the device's record.
const recorded = await thermal.at(123n);
console.log(recorded.stampNs, recorded.localStampMs, recorded.frame);
```

`at` costs the station one read, and nothing is handed over as a frame: the
stream goes on following while it is read. A stream that is closed rejects it. A protocol version mismatch is reported once
as a fatal problem and stops the client from reconnecting.

## Mesh addresses

Use `isMeshInvite` to distinguish a private first-pairing link from a saved
Station address. Pass the link directly to the native Mesh client. After it
authenticates the peer, pass only the short `ncmesh://<mesh-id>` to
`parseStationAddress` and connect with a Mesh socket factory. Cockpit
implements this flow in `electron/mesh.ts`.

## Protocol notes

These are the parts of the protocol that are not obvious from the `.proto`
files. Each was confirmed against the NormFS server source.

- The client sends entry ids as eight little-endian bytes; a station sends the
  shortest form, with no bytes for zero. `bytesToId` reads both.
- A read with `OT_SHIFT_FROM_TAIL` starts at `last_id - offset`, and an offset
  that reaches past the oldest entry starts at the first one. So "the newest
  `n` entries" asks for offset `n - 1`.
- A queue that was never written to, or that exists without entries, answers
  `RR_QUEUE_NOT_FOUND`; an entry that is gone answers `RR_NOT_FOUND`.
- `step` lets the server sample a queue, which is how the console reads an
  hour of history without downloading all of it. The server walks through
  every entry of the range it samples, so the cost is in the span and not in
  the samples: `History.sampleIndex` reads a range longer than 160,000
  entries as points, thirty-two at a time, which costs the same however long
  the recording is.
- The system entry lists every process and every user on the station in every
  frame. They are left out of the decoding unless you ask for them
  (`new StationClient({ decode: { systemLists: true } })`): on a real
  station they are most of the entry, and a client that read them allocated
  two megabytes a second for what it never showed.
- The newest inference state is polled, as the web viewer does, at up to fifty
  times a second, each poll one round trip for the index and one per queue
  whose pointer changed.

The bindings in `src/proto` are generated from `protobufs/` and committed, as
in `station-viewer`. CI fails if they do not match the `.proto` files.

## Develop

```bash
npm ci                 # the repository's .npmrc does not run install scripts
npm run type-check
npm run lint
npm test
npm run build          # regenerates the bindings and emits dist/
npm run build:proto    # after changing a .proto file
```

The bindings are generated with the same tool and options as
`station-viewer`'s. The pinned versions, `protobufjs` 7.6.6 and
`protobufjs-cli` 1.3.3, are the first without two high-severity advisories that
`npm audit` reports for what `station-viewer` pins (7.5.7 and 1.2.2). Their
output differs from the viewer's copy in the JavaScript alone, and only by the
guards those releases add (a recursion limit and bounds checks in every
encode); the type declarations are identical.
