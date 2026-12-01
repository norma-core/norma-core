# Client

Guidelines for AI coding agents working in `@normacore/station-client`.

## Commands

```bash
npm ci
npm run type-check
npm run lint
npm test                 # vitest, Node environment
npm run build            # regenerates src/proto, then emits dist/
npm run build:proto      # after changing protobufs/**/*.proto
```

## What this is

A headless TypeScript client for the NormFS WebSocket protocol that stations
serve. It is consumed from source by `station-cockpit` through the alias
`@normacore/station-client`, and nothing is published.

It must keep running on the main thread, in a Web Worker and in Node. That
rules out `window`, `document`, DOM `EventTarget` and Node modules in `src/`.
`Emitter` exists so events need none of them.

## Layout

```
src/
  transport.ts    one WebSocket connection; no reconnecting of its own
  normfs.ts       the protocol layer: handshake, reads, writes
  time-sync.ts    aligns the client's clock with the station's; keeps the wall offset of the quickest of the last sixteen pings
  frame.ts        reads the queue entries an index entry points to
  decoders.ts     queue data type → protobuf message
  signals.ts      numeric leaves of a decoded payload as path/value pairs
  fields.ts       leaves fields out of a message's bytes before they are decoded
  thermal/        a HikMicro thermal camera: Y16 decoding (y16.ts), the frames as degrees and as a picture (frame.ts), followed live (stream.ts)
  camera.ts       a video camera's frames followed live and decoded
  live.ts         follows the newest inference state
  history.ts      samples recorded frames, finds the oldest still stored
  client.ts       StationClient: owns all of the above and reconnects
  url.ts          what people type for a station → WebSocket URL
  ids.ts          entry ids: bigint, bytes, the two wire forms
  proto/          generated; committed; identical to station-viewer's copy
test/
  mock-station.ts an in-memory NormFS endpoint speaking the real protocol
  fake-socket.ts  a WebSocket that talks to a MockStation in process
  fixtures.ts     synthetic system samples and index entries
```

## Invariants

- `src/proto` is generated, never edited. After changing a `.proto` file run
  `npm run build:proto`. CI regenerates and fails on a diff. The tool and
  options are `station-viewer`'s; the versions are newer, the first without
  two advisories `npm audit` reports for the viewer's, and their output
  differs from the viewer's copy only by the guards those releases add.
- The wire format follows what the station does, not what looks tidy: ids go
  out as eight little-endian bytes and come back as the shortest form;
  "newest `n` entries" asks for offset `n - 1`. When a read's meaning is
  unclear, read the server under `normfs/normfs/src/reader_fsm/` rather than
  guessing, and write the behaviour into `MockStation` and a test.
- A frame of a robot's servos (`normvla.Frame`) comes on the queue
  `inference/normvla`, or that under a prefix; `isNormvlaQueue` says so. The
  decoder once knew only the prefixed form and read every frame of a default
  station as "could not be read".
- `LiveFeed` publishes a frame only when its index id changed, reuses decoded
  payloads for queues whose pointer did not change, and never publishes a frame
  that was in flight when it stopped or the connection was replaced. Those are
  the races that have bitten the web viewer; the tests under `live.test.ts`
  and `client.test.ts` guard them.
- A station with nothing recorded yet is a state (`waiting`), not an error.
  Only `queue-not-found` and `entry-not-found` from the index read count.
- A protocol version mismatch is the one problem that is fatal: report it once
  and do not reconnect.
- Video and thermal payloads are bulk. They are left unread unless a caller
  passes `skipQueueTypes` that omits them.
- A strided read makes the station walk through every entry from the first
  sample to the last, sampled or not: about six microseconds an entry on a
  station at rest, twenty to two hundred under load. A recording of tens of
  millions cannot be sampled that way inside the thirty seconds a request is
  given, and the station goes on walking after the client has given up. So
  `History.sampleIndex` reads a range longer than `WALKS_THROUGH_MOST` (160
  thousand entries) as points, `POINTS_AT_A_TIME` (32) at a time: a point
  costs the same wherever it is (about 110 ms on `bench-a.lan`, which answers
  many at once), and 480 samples over 49 million entries took three seconds
  where the strided read timed out. An id the station no longer holds is
  skipped, as a strided read skips it; anything else is thrown.
- The system entry's lists of processes and users are left out of the
  decoding unless asked for (`DecodeOptions.systemLists`; the option is the
  client's, and reaches the live feed and history alike). They are most of
  the entry, in every frame, and a console that read them allocated two
  megabytes a second for numbers it never showed. `leaveOut` (`fields.ts`)
  takes fields out of a message's bytes before they are decoded, copying the
  rest through as they are, so that what is not read is not allocated; the
  bytes come back untouched where there was nothing to leave out. The rule
  names field numbers, and `fields.test.ts` pins them to what the generated
  code writes: were the `.proto` to move them, that test fails.
- An error made for a queue entry that could not be read carries no stack
  (`unreadable` in `frame.ts`, made with `Error.stackTraceLimit` at 0). A
  stack keeps the functions it was made on, and a function the scope it was
  made in; the scope of `parseFrame` holds the map of the frame before the one
  being read. So an error made inside its callback, once per frame, chained
  each frame's entries to the frame before through the errors' stacks, and the
  newest frame kept every frame there ever was: a station pointing at
  `st3215/meta` in every frame (as real ones with a servo bus do) met a client
  with no decoder for it, and a console following one ran out of memory after
  nine hours. `frame.test.ts` sees what a frame leaves reachable with the
  collector (`execArgv` in `vitest.config.ts`), watching the frames' pointer
  bytes and not the frames: it is the entries that were held, the frames
  themselves died. A frame's WeakRef is also kept by whatever is still on the
  stack it was made on, so the test makes them in a function of its own.
- A thermal camera's frames are handed over undrawn (`ThermalStream`), and
  drawn by the listener with `renderThermalFrame`: a picture nobody looks at
  is never drawn. Each frame points at the device's record, which holds the
  factory calibration; the stream reads that record once, and waits on the
  same answer for every frame that lacks it. An id with no bytes is the
  first entry. A follow asked to start past the newest entry may be answered
  from the first one: entries older than the newest shown are dropped. The
  conversion is the web viewer's, and its degrees can only be checked
  against a real camera: `thermal/live.test.ts`, with
  `COCKPIT_LIVE_STATION`. `at(id)` reads one entry as it was recorded over
  the stream's connection: it is not handed over as a frame and counts not at
  all towards the rate, and the record it carries is the stream's own where
  it has read one. The palettes are named once, in `THERMAL_PALETTES`.
- A connection let go on purpose has what was pending on it failed at once
  (`NormFsClient.close()` from the stream's `stop()`), and its handlers
  ignore what arrives for a connection that is no longer the stream's. Left
  to their timeout, the reads reported a failure of a connection that was
  gone on purpose: a closed thermal stream said it was retrying half a
  minute after it closed.
- Times that come from the station stay in station time. 64-bit stamps are
  converted with `longToBigint` and `stampToMs`; never through a float first.
  Round-trip time is computed in whole nanoseconds, because a float round trip
  can make a very short one negative.
- A station's wall clock is read off the pings, as far as a ping can read it.
  `TimeSync` keeps the last sixteen (`KEPT`) and offers the offset of the
  one with the shortest round trip (`wallOffset()`, `wallOffsetNs` in its
  state; `toClientWallNs` puts a station time on this machine's clock). The
  offset of a slow ping is the ping's own detour, not the clocks' difference.
  It is null until the first reply and cleared by `stop()`, so a clock read
  over one connection is never carried to the next; `StationStats.clockOffsetMs`
  is the same number in milliseconds, and a station's clock stepping is
  followed because the samples are only ever the last sixteen. A difference
  of two stamps is signed (`toSigned()` before subtracting): a station's
  clock may stand behind the client's, and `Long`'s subtraction of unsigned
  counts turned that offset into 2^64 nanoseconds less, which put that
  station's recording hundreds of thousands of years off a console's merged
  band.

## Testing

Tests are regression guards, not a coverage target. Before adding one, name
the plausible bug it catches. Prefer the public surface: `StationClient`
against a `MockStation`, `History` against a station in process. Use fake
timers for anything involving reconnect delays or polling, and settle replies
with a microtask flush rather than sleeps.

`MockStation` is a second implementation of the server. Keep its behaviour
tied to the server's source, and add a fixture rather than special-casing a
test when a new message shape is needed.
