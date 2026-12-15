from __future__ import annotations

import os
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.core.cbf_loader import frame_cache
from app.main import app


@pytest.fixture(scope="module")
def mock_dir(tmp_path_factory: pytest.TempPathFactory) -> Path:
    root = tmp_path_factory.mktemp("raylens_data")
    sub = root / "lysozyme_01"
    sub.mkdir(parents=True, exist_ok=True)

    # Generate 3 frames (including index 2 and 10 to test natural sort)
    import sys

    scripts_dir = Path(__file__).resolve().parents[1] / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))
    from mock_pilatus import Pilatus6MMockGenerator

    gen = Pilatus6MMockGenerator(seed=123)
    gen.write_cbf(0, sub / "lyso_1.cbf")
    gen.write_cbf(1, sub / "lyso_2.cbf")
    gen.write_cbf(9, sub / "lyso_10.cbf")

    old_root = settings.data_root
    settings.data_root = root.resolve()
    frame_cache.clear()
    yield root
    settings.data_root = old_root
    frame_cache.clear()


@pytest.fixture(scope="module")
def client(mock_dir: Path) -> TestClient:
    return TestClient(app)


def test_list_files_and_natural_sort(client: TestClient) -> None:
    resp = client.get("/api/files")
    assert resp.status_code == 200
    body = resp.json()
    assert body["current_dir"] == ""
    assert body["parent_dir"] is None
    assert "lysozyme_01" in body["directories"]

    resp2 = client.get("/api/files", params={"dir": "lysozyme_01"})
    assert resp2.status_code == 200
    body2 = resp2.json()
    names = [f["name"] for f in body2["files"]]
    assert names == ["lyso_1.cbf", "lyso_2.cbf", "lyso_10.cbf"]
    assert body2["parent_dir"] == ""


def test_path_traversal_blocked(client: TestClient) -> None:
    resp = client.get("/api/files", params={"dir": "../../"})
    assert resp.status_code == 403

    resp2 = client.get("/api/frame/header", params={"path": "../SPEC.md"})
    assert resp2.status_code == 403


def test_frame_header(client: TestClient) -> None:
    resp = client.get("/api/frame/header", params={"path": "lysozyme_01/lyso_1.cbf"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["orig_width"] == 2463
    assert body["orig_height"] == 2527

    meta = body["metadata"]
    assert pytest.approx(meta["pixel_size_x"], rel=1e-6) == 172e-6
    assert pytest.approx(meta["pixel_size_y"], rel=1e-6) == 172e-6
    assert pytest.approx(meta["wavelength"], rel=1e-5) == 0.97918
    assert pytest.approx(meta["detector_distance"], rel=1e-5) == 0.25
    assert pytest.approx(meta["beam_x"], rel=1e-5) == 1231.5
    assert pytest.approx(meta["beam_y"], rel=1e-5) == 1263.2
    assert meta["count_cutoff"] == 1048574

    stats = body["stats"]
    assert stats["min_valid"] >= 0
    assert stats["max_valid"] >= 1048575
    assert stats["overload_count"] >= 4
    assert stats["p995"] > 0


def test_frame_data_overview_and_full(client: TestClient) -> None:
    resp_ov = client.get(
        "/api/frame/data",
        params={"path": "lysozyme_01/lyso_1.cbf", "mode": "overview", "binning": 2},
    )
    assert resp_ov.status_code == 200
    assert resp_ov.headers["x-image-width"] == "1232"
    assert resp_ov.headers["x-image-height"] == "1264"
    assert resp_ov.headers["x-orig-width"] == "2463"
    assert resp_ov.headers["x-orig-height"] == "2527"
    assert resp_ov.headers["x-binning"] == "2"
    assert resp_ov.headers["x-dtype"] == "int32"

    ov_arr = np.frombuffer(resp_ov.content, dtype="<i4").reshape(1264, 1232)
    assert np.any(ov_arr == -1), "Module gaps (-1) must be preserved in overview"
    assert ov_arr.max() >= 1048575, "Max-pooling must preserve peak/overload intensities"

    resp_full = client.get(
        "/api/frame/data",
        params={"path": "lysozyme_01/lyso_1.cbf", "mode": "full"},
    )
    assert resp_full.status_code == 200
    assert resp_full.headers["x-image-width"] == "2463"
    assert resp_full.headers["x-image-height"] == "2527"
    assert resp_full.headers["x-binning"] == "1"

    full_arr = np.frombuffer(resp_full.content, dtype="<i4").reshape(2527, 2463)
    assert np.any(full_arr == -1)
    assert np.any(full_arr == -2)
    assert full_arr.max() == ov_arr.max()


def test_frame_roi(client: TestClient) -> None:
    resp = client.get(
        "/api/frame/roi",
        params={"path": "lysozyme_01/lyso_1.cbf", "x": 1220, "y": 1250, "w": 21, "h": 21},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["w"] == 21
    assert body["h"] == 21
    assert len(body["data"]) == 21 * 21
    assert body["stats"]["valid_pixels"] > 0
    assert body["stats"]["min"] >= 0


def test_frame_slab_max_and_sum(client: TestClient) -> None:
    paths = ["lysozyme_01/lyso_1.cbf", "lysozyme_01/lyso_2.cbf", "lysozyme_01/lyso_10.cbf"]

    resp_max = client.post("/api/frame/slab", json={"paths": paths, "op": "max", "binning": 2})
    assert resp_max.status_code == 200
    arr_max = np.frombuffer(resp_max.content, dtype="<i4").reshape(1264, 1232)
    assert np.any(arr_max == -1)
    assert arr_max.min() >= -2

    resp_sum = client.post("/api/frame/slab", json={"paths": paths, "op": "sum", "binning": 2})
    assert resp_sum.status_code == 200
    arr_sum = np.frombuffer(resp_sum.content, dtype="<i4").reshape(1264, 1232)
    # Gaps must stay -1, NOT -3!
    assert arr_sum.min() >= -2
    assert np.any(arr_sum == -1)
    assert arr_sum[arr_sum >= 0].sum(dtype=np.int64) >= arr_max[arr_max >= 0].sum(dtype=np.int64)


def test_websocket_live_new_frame(client: TestClient, mock_dir: Path) -> None:
    import sys

    scripts_dir = Path(__file__).resolve().parents[1] / "scripts"
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))
    from mock_pilatus import Pilatus6MMockGenerator

    gen = Pilatus6MMockGenerator(seed=999)

    with client.websocket_connect("/ws/live") as ws:
        ws.send_json({"action": "watch", "dir": "lysozyme_01", "max_fps": 5})
        ack = ws.receive_json()
        assert ack["type"] == "watching"
        assert ack["dir"] == "lysozyme_01"

        first = ws.receive_json()
        assert first["type"] == "new_frame"
        assert first["total"] == 3

        # Write a brand new frame and verify live push detects it
        gen.write_cbf(10, mock_dir / "lysozyme_01" / "lyso_11.cbf")
        second = ws.receive_json()
        assert second["type"] == "new_frame"
        assert second["name"] == "lyso_11.cbf"
        assert second["total"] == 4
        assert second["index"] == 3

