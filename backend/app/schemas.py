from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class FileItem(BaseModel):
    name: str
    path: str
    size: int
    mtime: float


class FileListResponse(BaseModel):
    current_dir: str
    parent_dir: Optional[str] = None
    directories: list[str]
    files: list[FileItem]


class FrameMetadata(BaseModel):
    pixel_size_x: Optional[float] = None
    pixel_size_y: Optional[float] = None
    exposure_time: Optional[float] = None
    exposure_period: Optional[float] = None
    count_cutoff: Optional[int] = None
    wavelength: Optional[float] = None
    detector_distance: Optional[float] = None
    beam_x: Optional[float] = None
    beam_y: Optional[float] = None
    start_angle: Optional[float] = None
    angle_increment: Optional[float] = None
    filter_transmission: Optional[float] = None
    flux: Optional[float] = None


class FrameStats(BaseModel):
    min_valid: int
    max_valid: int
    p99: float
    p995: float
    overload_count: int


class FrameHeaderResponse(BaseModel):
    path: str
    orig_width: int
    orig_height: int
    metadata: FrameMetadata
    stats: FrameStats
    raw_header: str


class RoiStats(BaseModel):
    sum: int
    mean: float
    max: int
    min: int
    std: float
    valid_pixels: int


class RoiResponse(BaseModel):
    x: int
    y: int
    w: int
    h: int
    data: list[int]
    stats: RoiStats


class SlabRequest(BaseModel):
    paths: list[str] = Field(..., min_length=1, max_length=50)
    op: Literal["sum", "max"] = "max"
    binning: Literal[1, 2] = 2


class AppConfigResponse(BaseModel):
    default_watch_dir: str
    default_fps: float
    max_slab_frames: int
