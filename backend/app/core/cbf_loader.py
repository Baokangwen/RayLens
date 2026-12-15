from __future__ import annotations

import re
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import fabio
import numpy as np

from app.config import settings
from app.core.image_ops import compute_frame_stats, max_pool_2x2
from app.schemas import FrameMetadata, FrameStats

_NAT_SPLIT_RE = re.compile(r"(\d+)")

_HEADER_PATTERNS = {
    "pixel_size": re.compile(
        r"Pixel_size\s+([0-9.eE+-]+)\s*m\s*x\s*([0-9.eE+-]+)\s*m", re.IGNORECASE
    ),
    "exposure_time": re.compile(r"Exposure_time\s+([0-9.eE+-]+)", re.IGNORECASE),
    "exposure_period": re.compile(r"Exposure_period\s+([0-9.eE+-]+)", re.IGNORECASE),
    "count_cutoff": re.compile(r"Count_cutoff\s+([0-9]+)", re.IGNORECASE),
    "wavelength": re.compile(r"Wavelength\s+([0-9.eE+-]+)", re.IGNORECASE),
    "detector_distance": re.compile(r"Detector_distance\s+([0-9.eE+-]+)", re.IGNORECASE),
    "beam_xy": re.compile(
        r"Beam_xy\s*\(\s*([0-9.eE+-]+)\s*,\s*([0-9.eE+-]+)\s*\)", re.IGNORECASE
    ),
    "start_angle": re.compile(r"Start_angle\s+([0-9.eE+-]+)", re.IGNORECASE),
    "angle_increment": re.compile(r"Angle_increment\s+([0-9.eE+-]+)", re.IGNORECASE),
    "filter_transmission": re.compile(r"Filter_transmission\s+([0-9.eE+-]+)", re.IGNORECASE),
    "flux": re.compile(r"Flux\s+([0-9.eE+-]+)", re.IGNORECASE),
}


def natural_sort_key(text: str) -> list[int | str]:
    return [int(tok) if tok.isdigit() else tok.lower() for tok in _NAT_SPLIT_RE.split(text)]


def resolve_safe_path(rel_path: str, must_exist: bool = True) -> Path:
    """
    Resolve a relative path against settings.data_root, rejecting any path traversal
    attempt outside data_root.
    """
    root = settings.data_root.resolve()
    cleaned = rel_path.strip().lstrip("/\\") if rel_path else ""
    candidate = (root / cleaned).resolve()
    try:
        candidate.relative_to(root)
    except ValueError as exc:
        raise PermissionError(f"Access denied outside DATA_ROOT: {rel_path}") from exc

    if must_exist and not candidate.exists():
        raise FileNotFoundError(f"Path not found: {rel_path}")
    return candidate


def to_rel_posix(path: Path) -> str:
    root = settings.data_root.resolve()
    rel = path.resolve().relative_to(root)
    return "" if str(rel) == "." else rel.as_posix()


def parse_minicbf_header(raw_header: str) -> FrameMetadata:
    """Extract structured Pilatus miniCBF metadata from raw header text."""

    def _float(key: str) -> Optional[float]:
        m = _HEADER_PATTERNS[key].search(raw_header)
        if not m:
            return None
        try:
            return float(m.group(1))
        except ValueError:
            return None

    def _int(key: str) -> Optional[int]:
        m = _HEADER_PATTERNS[key].search(raw_header)
        if not m:
            return None
        try:
            return int(m.group(1))
        except ValueError:
            return None

    pixel_size_x: Optional[float] = None
    pixel_size_y: Optional[float] = None
    m_px = _HEADER_PATTERNS["pixel_size"].search(raw_header)
    if m_px:
        try:
            pixel_size_x = float(m_px.group(1))
            pixel_size_y = float(m_px.group(2))
        except ValueError:
            pass

    beam_x: Optional[float] = None
    beam_y: Optional[float] = None
    m_beam = _HEADER_PATTERNS["beam_xy"].search(raw_header)
    if m_beam:
        try:
            beam_x = float(m_beam.group(1))
            beam_y = float(m_beam.group(2))
        except ValueError:
            pass

    return FrameMetadata(
        pixel_size_x=pixel_size_x,
        pixel_size_y=pixel_size_y,
        exposure_time=_float("exposure_time"),
        exposure_period=_float("exposure_period"),
        count_cutoff=_int("count_cutoff"),
        wavelength=_float("wavelength"),
        detector_distance=_float("detector_distance"),
        beam_x=beam_x,
        beam_y=beam_y,
        start_angle=_float("start_angle"),
        angle_increment=_float("angle_increment"),
        filter_transmission=_float("filter_transmission"),
        flux=_float("flux"),
    )


@dataclass
class LoadedFrame:
    rel_path: str
    data: np.ndarray  # int32, shape (H, W)
    orig_width: int
    orig_height: int
    metadata: FrameMetadata
    stats: FrameStats
    raw_header: str
    mtime: float
    _overview: Optional[np.ndarray] = None

    @property
    def overview(self) -> np.ndarray:
        if self._overview is None:
            self._overview = max_pool_2x2(self.data)
        return self._overview


class CbfFrameCache:
    """Thread-safe LRU cache for decoded CBF frames."""

    def __init__(self, max_size: int = 8) -> None:
        self.max_size = max(1, max_size)
        self._lock = threading.Lock()
        self._cache: OrderedDict[tuple[str, int, int], LoadedFrame] = OrderedDict()

    def clear(self) -> None:
        with self._lock:
            self._cache.clear()

    def load(self, rel_path: str) -> LoadedFrame:
        file_path = resolve_safe_path(rel_path, must_exist=True)
        if not file_path.is_file() or file_path.suffix.lower() != ".cbf":
            raise ValueError(f"Not a .cbf file: {rel_path}")

        st = file_path.stat()
        cache_key = (str(file_path), st.st_mtime_ns, st.st_size)

        with self._lock:
            cached = self._cache.get(cache_key)
            if cached is not None:
                self._cache.move_to_end(cache_key)
                return cached

        # Decode outside lock with NFS partial-write retry protection (3 retries, 50ms)
        last_exc: Optional[Exception] = None
        img = None
        for attempt in range(4):
            try:
                img = fabio.open(str(file_path))
                break
            except Exception as exc:
                last_exc = exc
                if attempt < 3:
                    time.sleep(0.05)

        if img is None:
            raise RuntimeError(f"Failed to decode CBF file {rel_path}: {last_exc}") from last_exc

        try:
            data = np.ascontiguousarray(img.data, dtype=np.int32)
            raw_header = str(img.header.get("_array_data.header_contents", ""))
        finally:
            try:
                img.close()
            except Exception:
                pass

        orig_height, orig_width = data.shape
        metadata = parse_minicbf_header(raw_header)
        stats = compute_frame_stats(data, metadata.count_cutoff)

        loaded = LoadedFrame(
            rel_path=to_rel_posix(file_path),
            data=data,
            orig_width=orig_width,
            orig_height=orig_height,
            metadata=metadata,
            stats=stats,
            raw_header=raw_header,
            mtime=st.st_mtime,
        )

        with self._lock:
            self._cache[cache_key] = loaded
            self._cache.move_to_end(cache_key)
            while len(self._cache) > self.max_size:
                self._cache.popitem(last=False)

        return loaded


frame_cache = CbfFrameCache(max_size=settings.cache_size)
