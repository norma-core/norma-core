import io
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import export_fullres as exporter
import station_export as se
from to_lerobot import episodes_of


def jpeg(size, color):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, "JPEG")
    return buf.getvalue()


def entry(entry_id, data):
    return SimpleNamespace(ID=SimpleNamespace(ID=se.le(entry_id)), Data=data)


@pytest.fixture
def recording(tmp_path, monkeypatch):
    normvla_jpegs = [jpeg((224, 224), color) for color in ("green", "blue")]
    raw_jpegs = [jpeg((640, 480), color) for color in ("red", "yellow")]
    other_camera = jpeg((96, 64), "black")
    global_ids = [se.le(50), se.le(60)]
    stamps = [2000, 2100]
    images = [[{"jpeg": other_camera}, {"jpeg": image}] for image in normvla_jpegs]
    table = pa.table({
        "episode_start_ns": pa.array([10000, 10000], pa.uint64()),
        "global_frame_id": global_ids,
        "timestamp_ns_since_episode_start": pa.array([0, 40_000_000], pa.uint64()),
        "joints": [[{"position_norm": 0.1, "goal_norm": 0.2}]] * 2,
        "images": images,
        "task": ["pick the cube"] * 2,
    })
    source, output = tmp_path / "segmented.parquet", tmp_path / "exported.parquet"
    pq.write_table(table, source)
    normvla_entries = [entry(7 + i, se.normvla.Frame(
        global_frame_id=global_ids[i],
        images=[se.normvla.Image(jpeg=other_camera, monotonic_stamp_ns=1000 + i),
                se.normvla.Image(jpeg=normvla_jpegs[i], monotonic_stamp_ns=stamps[i])],
    ).encode()) for i in range(2)]
    raw_entries = [entry(20 + i, se.usbvideo.RxEnvelope(
        type=se.usbvideo.RxEnvelopeType.ET_FRAMES,
        frames=se.frame_pb.FramesPack(
            format=se.frame_pb.FrameFormat(width=640, height=480, kind=se.frame_pb.FrameFormatKind.FF_JPEG),
            stamps=[se.frame_pb.FrameStamp(monotonic_stamp_ns=stamps[i])],
            frames_data=[raw_jpegs[i]],
        ),
    ).encode()) for i in range(2)]

    client, queues_read = object(), []
    cameras = AsyncMock(return_value=[("usbvideo/first", 10), ("usbvideo/second", 20)])

    async def read_entries(_client, queue, start, limit):
        assert _client is client
        queues_read.append(queue)
        if queue == se.NORMVLA_QUEUE:
            entries = normvla_entries
        else:
            assert queue == "usbvideo/second"
            entries = raw_entries
        return [e for e in entries if se.from_le(e.ID.ID) >= start][:limit]

    monkeypatch.setattr(exporter, "new_station_client", AsyncMock(return_value=client))
    monkeypatch.setattr(exporter, "run_generator", AsyncMock(return_value=(source, 7, 8)))
    monkeypatch.setattr(se, "video_queues_at", cameras)
    monkeypatch.setattr(se, "read_entries", read_entries)

    def run(*options):
        monkeypatch.setattr(sys, "argv", [
            "export_fullres.py", "--from", "10", "--to", "100", "--task", "pick the cube",
            "--output", str(output), "--generator", sys.executable, "--camera", "1", *options,
        ])
        exporter.main()

    return SimpleNamespace(run=run, source=source, output=output, table=table,
                           normvla_jpegs=normvla_jpegs, raw_jpegs=raw_jpegs, stamps=stamps,
                           raw_entries=raw_entries, cameras=cameras, queues_read=queues_read)


@pytest.mark.parametrize("video_source", [None, "normvla", "usbvideo"])
def test_export_video_source(recording, video_source):
    raw = video_source == "usbvideo"
    if not raw:
        recording.raw_entries.clear()  # The raw camera history has been evicted.
    recording.run(*([] if video_source is None else ["--video-source", video_source]))

    exported = pq.read_table(recording.output)
    images = recording.raw_jpegs if raw else recording.normvla_jpegs
    assert exported.column("images").to_pylist() == [[{"jpeg": image}] for image in images]
    assert exported.column("image_monotonic_stamp_ns").to_pylist() == recording.stamps
    assert exported.column("image_width").to_pylist() == [640 if raw else 224] * 2
    assert exported.column("image_height").to_pylist() == [480 if raw else 224] * 2
    for column in recording.table.column_names:
        if column != "images":
            assert exported.column(column).equals(recording.table.column(column))
    assert next(episodes_of(recording.output)).equals(exported)
    if raw:
        recording.cameras.assert_awaited_once()
        assert "usbvideo/second" in recording.queues_read
    else:
        recording.cameras.assert_not_awaited()
        assert set(recording.queues_read) == {se.NORMVLA_QUEUE}


def test_raw_export_does_not_silently_fall_back(recording):
    recording.raw_entries.clear()
    with pytest.raises(SystemExit, match="was evicted"):
        recording.run("--video-source", "usbvideo")
    assert not recording.output.exists()


def test_normvla_export_rejects_missing_camera(recording):
    with pytest.raises(SystemExit, match="no camera 2 image"):
        recording.run("--camera", "2")
    assert not recording.output.exists()
    recording.cameras.assert_not_awaited()


def test_export_rejects_negative_camera(recording):
    with pytest.raises(SystemExit) as error:
        recording.run("--camera", "-1")
    assert error.value.code == 2
    assert not recording.output.exists()
    assert not recording.queues_read


def test_export_rejects_empty_episodes(recording):
    pq.write_table(recording.table.slice(0, 0), recording.source)
    with pytest.raises(SystemExit, match="saved no frames"):
        recording.run()
    assert not recording.output.exists()
    assert not recording.queues_read
