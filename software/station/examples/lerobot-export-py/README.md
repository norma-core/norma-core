# lerobot-export

Export a tagged recording using the images in `inference/normvla` by default,
and convert it to a [LeRobot](https://github.com/huggingface/lerobot) dataset
(format v3.0). Original camera frames are available with `--video-source usbvideo`.

`dataset-generator` writes the images normvla records, which are 224x224
(resized without cropping). Each normvla image keeps the capture stamp of the
camera frame it came from, so an optional full-resolution export can find the
original frame in the raw `usbvideo/<camera>` queue.

1. **`export_fullres.py`**: runs `dataset-generator` on a tag range for episode
   segmentation and selects one camera. By default it keeps that camera's
   normvla JPEGs unchanged, without reading the raw camera queue. With
   `--video-source usbvideo`, it replaces them with the original camera frames,
   matched by exact capture stamp. The output in either mode is the
   dataset-generator parquet schema plus `image_monotonic_stamp_ns`,
   `image_width` and `image_height`. Raw JPEG frames are copied as stored; raw
   VP8 frames are decoded along their keyframe chain and saved as JPEG.
2. **`to_lerobot.py`**: converts standard NormaCore `dataset-generator` Parquet
   files directly, or the exports above, into a LeRobot dataset. It preserves
   the recorded episodes and stores the selected camera as video. No station
   connection is needed for conversion.

The export needs pyarrow, numpy and Pillow, so it can run on the station host.
The LeRobot step pulls in torch, so run it on a bigger machine.

## Setup

Use Python 3.12 or newer, as required by LeRobot 0.6. From this folder:

```bash
uv sync                                    # default normvla export, or raw JPEG
uv sync --extra lerobot                     # + LeRobot, for to_lerobot.py
uv sync --extra vp8 --extra lerobot          # + PyAV, for raw VP8 camera export
```

Then prefix the commands below with `uv run`. With plain pip, install
`pyarrow numpy pillow`, plus `av` for raw VP8 export and
`"lerobot[dataset]>=0.6,<0.7"` for the conversion. Default normvla export does
not need PyAV, even if the raw camera queue uses VP8.

The exporter imports `station_py` and the generated protobufs from this checkout,
including `target/gen_python/protobuf/station/inference_tags.py` for tags.
`dataset-generator` is looked up with
`--generator`, then `PATH`, then `~/normacore/current/dataset-generator`.
The converter reads only the supplied Parquet files and does not use Station or
its protobuf modules.

## Recording

The recorder writes normvla frames only while mirroring is on (one bus with
torque). Each frame holds the follower joints, and the camera image closest to
it in time. Then:

- Set `inference.update-interval` to the frame rate you want (`33ms` for 30 Hz).
- For full-resolution export with `--video-source usbvideo`, keep
  `usb-video.resize_target` at `0` while recording. With `224` the raw queue
  itself is downscaled, and there is nothing full-size to export.
- Add a start tag, perform the task, add an end tag **while mirroring is still
  on**, then stop mirroring.
- `dataset-generator` starts an episode at the first goal change after the start
  tag. It ends the episode once `-episode.duration` has passed and the arm has
  been still for 5 s, or at the end tag. It discards an episode with a gap over
  500 ms or fewer than `-episode.min-commands` goal changes.

The raw camera queue is the largest one on disk, and the station evicts its
oldest entries once `--max-queue-disk-size` is reached. At 640x480 JPEG and
30 fps, 40 GB holds roughly nine hours of video. Export soon after recording
when using `--video-source usbvideo`; it stops with an error if the raw frames
are already gone. The default normvla mode still works after raw camera frames
are evicted, as long as the inference recording remains available.

## Usage

On the station host (or with `--station <address>` from another machine):

```bash
python export_fullres.py \
    --from-tag "green start" --to-tag "green stop" \
    --task "pick the green cube into the green cup" \
    --output green_cube.parquet
```

- If a tag name is used more than once, the latest start tag and the first end
  tag are used. `--from`/`--to` take inference-states pointers instead.
- `--video-source normvla` is the default: use the recorded 224x224 inference
  JPEGs. Add `--video-source usbvideo` to the command above for original camera
  frames. There is no automatic fallback between sources.
- `--camera N` selects the Nth camera, in normvla's image order (default 0).
- `--episode-duration` and `--min-commands` are passed to dataset-generator
  (defaults 300 s and 100).

Then convert to LeRobot:

```bash
python to_lerobot.py green_cube.parquet more.parquet \
    --repo-id <user>/green_cube --root ./green_cube --fps 30 --camera-name wrist
```

## Convert existing NormaCore Parquet

If you already have Parquet files from `dataset-generator`, skip the export
step and run the same standalone converter:

```bash
uv run --extra lerobot python to_lerobot.py recording.parquet \
    --repo-id <user>/recording --root ./recording_lerobot \
    --camera 0 --camera-name wrist --fps 30
```

The converter uses `episode_start_ns`, `timestamp_ns_since_episode_start`,
`joints`, `images`, and `task` from the standard NormaCore schema. It reads image
dimensions from the JPEGs, so `image_width`, `image_height`, and
`image_monotonic_stamp_ns` are not required. This conversion preserves the
recorded image resolution; it does not retrieve full-resolution camera frames.

`--camera N` selects an image from each Parquet row (default 0).
`--camera-name` names the LeRobot image feature. Files produced by
`export_fullres.py` already contain only the selected camera, so leave the
converter's `--camera` at 0 for those files. The selected camera's dimensions
and the joint count must stay consistent across the converted frames.

| LeRobot feature            | Source                                                     |
| -------------------------- | ---------------------------------------------------------- |
| `observation.state`        | follower `position_norm` per joint (0-1 of calibrated arc) |
| `action`                   | follower `goal_norm`, i.e. the mirrored leader pose (0-1)  |
| `observation.images.<name>`| the selected camera at the exported resolution, as video   |
| `task`                     | the parquet's `task`                                       |

LeRobot assumes a fixed frame rate, but the recorder's rate jitters around its
interval. Frames are therefore resampled onto an exact `--fps` grid with
zero-order hold: each tick takes the latest frame at or before it.
`normacore_conversion.json` in the dataset lists, per episode, how many frames
were repeated or dropped.

## Tests

```bash
uv run --extra test ruff check .
uv run --extra test python -m pytest tests
```

The tests cover tag replay (including duplicate additions and removed tags),
stamp matching for JPEG frames, VP8 chain decoding (including gaps followed by
metadata events and recovery at the next keyframe), and resampling. Export
tests cover both video sources, default normvla export with raw history missing,
camera selection, capture timestamps, dimensions, and unchanged JPEG bytes.
Conversion tests exercise standard Parquet and export metadata, camera selection,
episode boundaries, and joint/action mapping with a stubbed LeRobot writer, so
unit checks do not install torch. They do not exercise LeRobot's video encoder.

The Station Python PR Check runs lint and tests for this example. It also
regenerates the station protobufs into a temporary directory and checks that the
checked-in tags binding matches the schema and generator after Ruff formatting.
