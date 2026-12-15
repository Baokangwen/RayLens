from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass
from pathlib import Path
from typing import AsyncIterator, Optional

from app.config import settings
from app.core.cbf_loader import natural_sort_key, resolve_safe_path, to_rel_posix


@dataclass
class NewFrameEvent:
    path: str
    name: str
    index: int
    total: int
    mtime: float


def scan_latest_cbf(rel_dir: str) -> Optional[NewFrameEvent]:
    """Scan a directory under DATA_ROOT and return metadata for the latest .cbf file."""
    target = resolve_safe_path(rel_dir, must_exist=True)
    if not target.is_dir():
        return None

    cbf_entries: list[tuple[Path, float]] = []
    try:
        for entry in target.iterdir():
            if entry.is_file() and entry.suffix.lower() == ".cbf":
                try:
                    st = entry.stat()
                    if st.st_size > 0:
                        cbf_entries.append((entry, st.st_mtime))
                except OSError:
                    continue
    except OSError:
        return None

    if not cbf_entries:
        return None

    # Sort naturally by filename to compute stable 0-based index
    cbf_entries.sort(key=lambda pair: natural_sort_key(pair[0].name))
    total = len(cbf_entries)

    # Identify latest by (mtime, natural_sort_key(name))
    latest_idx = max(
        range(total),
        key=lambda idx: (cbf_entries[idx][1], natural_sort_key(cbf_entries[idx][0].name)),
    )
    latest_path, latest_mtime = cbf_entries[latest_idx]

    return NewFrameEvent(
        path=to_rel_posix(latest_path),
        name=latest_path.name,
        index=latest_idx,
        total=total,
        mtime=latest_mtime,
    )


async def watch_directory(
    rel_dir: str,
    max_fps: float = 3.0,
    poll_interval: Optional[float] = None,
) -> AsyncIterator[NewFrameEvent]:
    """
    Async generator polling a directory every ~200ms (NFS/GPFS compatible)
    and yielding NewFrameEvent throttled to at most max_fps.
    """
    interval = poll_interval if poll_interval is not None else settings.watcher_poll_interval
    min_push_gap = 1.0 / max(0.1, min(max_fps, 10.0))

    last_sent_key: Optional[tuple[str, float, int]] = None
    last_push_time = 0.0

    while True:
        try:
            event = await asyncio.to_thread(scan_latest_cbf, rel_dir)
        except (PermissionError, FileNotFoundError):
            event = None

        if event is not None:
            key = (event.path, event.mtime, event.total)
            now = time.monotonic()
            if key != last_sent_key and (now - last_push_time >= min_push_gap or last_sent_key is None):
                last_sent_key = key
                last_push_time = now
                yield event

        await asyncio.sleep(interval)
