import io
import json
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import Mock

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import to_lerobot


def jpeg(size, color):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture
def conversion(tmp_path, monkeypatch):
    images = [jpeg((32, 24), "red"), jpeg((64, 48), "blue")]
    table = pa.table({
        "episode_start_ns": pa.array([10, 10, 20, 20], pa.uint64()),
        "global_frame_id": [bytes([i]) for i in range(4)],
        "timestamp_ns_since_episode_start": pa.array([0, 50_000_000] * 2, pa.uint64()),
        "joints": [[{"position_norm": 0.1, "goal_norm": 0.2},
                    {"position_norm": 0.3, "goal_norm": 0.4}]] * 4,
        "images": [[{"jpeg": image} for image in images]] * 4,
        "task": ["pick", "pick", "place", "place"],
    })
    source, root = tmp_path / "normacore.parquet", tmp_path / "lerobot"
    pq.write_table(table, source)

    # Exercise real Parquet/JPEG conversion without installing torch in unit CI.
    dataset = SimpleNamespace(add_frame=Mock(), save_episode=Mock(), finalize=Mock())

    def create_dataset(**options):
        Path(options["root"]).mkdir()
        return dataset

    create = Mock(side_effect=create_dataset)
    for name in ("lerobot", "lerobot.datasets", "lerobot.datasets.lerobot_dataset"):
        monkeypatch.setitem(sys.modules, name, ModuleType(name))
    sys.modules["lerobot.datasets.lerobot_dataset"].LeRobotDataset = SimpleNamespace(create=create)

    def run(*options):
        monkeypatch.setattr(sys, "argv", [
            "to_lerobot.py", str(source), "--repo-id", "test/recording", "--root", str(root),
            "--fps", "20", *options,
        ])
        to_lerobot.main()

    return SimpleNamespace(run=run, source=source, root=root, table=table, images=images,
                           dataset=dataset, create=create)


@pytest.mark.parametrize(("camera", "extra_metadata"), [(0, False), (1, False), (0, True)])
def test_convert_normacore_parquet(conversion, camera, extra_metadata):
    if extra_metadata:
        table = conversion.table.append_column("image_width", pa.array([32] * 4, pa.uint32()))
        table = table.append_column("image_height", pa.array([24] * 4, pa.uint32()))
        table = table.append_column("image_monotonic_stamp_ns", pa.array(range(4), pa.uint64()))
        pq.write_table(table, conversion.source)
    conversion.run("--camera", str(camera), "--camera-name", "front")

    conversion.create.assert_called_once()
    options = conversion.create.call_args.kwargs
    expected_image = np.asarray(Image.open(io.BytesIO(conversion.images[camera])).convert("RGB"))
    assert options["features"]["observation.images.front"]["shape"] == expected_image.shape
    assert options["features"]["observation.state"]["shape"] == (2,)
    assert options["features"]["action"]["shape"] == (2,)
    assert options["fps"] == 20
    calls = conversion.dataset.add_frame.call_args_list
    assert len(calls) == 4
    for call, task in zip(calls, ("pick", "pick", "place", "place"), strict=True):
        frame = call.args[0]
        assert frame["task"] == task
        assert frame["observation.state"].dtype == np.float32
        np.testing.assert_allclose(frame["observation.state"], [0.1, 0.3])
        np.testing.assert_allclose(frame["action"], [0.2, 0.4])
        np.testing.assert_array_equal(frame["observation.images.front"], expected_image)
    assert conversion.dataset.save_episode.call_count == 2
    conversion.dataset.finalize.assert_called_once()
    report = json.loads((conversion.root / "normacore_conversion.json").read_text())
    assert report["camera_index"] == camera
    assert [episode["output_frames"] for episode in report["episodes"]] == [2, 2]


def test_conversion_rejects_missing_camera(conversion):
    with pytest.raises(SystemExit, match="no camera 2 image"):
        conversion.run("--camera", "2")
    conversion.create.assert_not_called()
    assert not conversion.root.exists()


@pytest.mark.parametrize("change", ["dimensions", "joints"])
def test_conversion_rejects_inconsistent_frames(conversion, change):
    rows = conversion.table.to_pylist()
    if change == "dimensions":
        rows[1]["images"][0]["jpeg"] = jpeg((16, 16), "red")
    else:
        rows[1]["joints"].pop()
    pq.write_table(pa.Table.from_pylist(rows, schema=conversion.table.schema), conversion.source)
    with pytest.raises(SystemExit, match="frame 1: image size or joint count differs"):
        conversion.run()
    conversion.dataset.save_episode.assert_not_called()


def test_conversion_rejects_empty_input(conversion):
    pq.write_table(conversion.table.slice(0, 0), conversion.source)
    with pytest.raises(SystemExit, match="no frames to convert"):
        conversion.run()
    conversion.create.assert_not_called()


@pytest.mark.parametrize("options", [("--camera", "-1"), ("--fps", "0")])
def test_conversion_rejects_invalid_options(conversion, options):
    with pytest.raises(SystemExit) as error:
        conversion.run(*options)
    assert error.value.code == 2
    conversion.create.assert_not_called()
