from __future__ import annotations

import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATA_ROOT = PROJECT_ROOT / "mock_data"


class Settings:
    def __init__(self) -> None:
        raw_root = os.environ.get("DATA_ROOT", str(DEFAULT_DATA_ROOT))
        self.data_root: Path = Path(raw_root).resolve()
        self.default_watch_dir: str = os.environ.get("DEFAULT_WATCH_DIR", "").strip().strip("/\\")
        self.default_fps: float = float(os.environ.get("DEFAULT_FPS", "3.0"))
        self.cache_size: int = int(os.environ.get("FRAME_CACHE_SIZE", "8"))
        self.max_slab_frames: int = int(os.environ.get("MAX_SLAB_FRAMES", "50"))
        self.watcher_poll_interval: float = float(os.environ.get("WATCHER_POLL_INTERVAL", "0.2"))


settings = Settings()
