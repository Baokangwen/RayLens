from __future__ import annotations

from typing import Literal

import numpy as np

from app.schemas import FrameStats, RoiResponse, RoiStats

DEFAULT_COUNT_CUTOFF = 1048574


def compute_frame_stats(data: np.ndarray, count_cutoff: int | None = None) -> FrameStats:
    """Compute intensity statistics over valid (>= 0) pixels only."""
    cutoff = count_cutoff if count_cutoff is not None else DEFAULT_COUNT_CUTOFF
    valid = data[data >= 0]
    if valid.size == 0:
        return FrameStats(min_valid=0, max_valid=0, p99=0.0, p995=0.0, overload_count=0)

    min_valid = int(valid.min())
    max_valid = int(valid.max())
    overload_mask = valid >= cutoff
    overload_count = int(np.count_nonzero(overload_mask))

    # Exclude overloaded pixels when computing auto-scale percentiles if non-overloaded pixels exist
    non_overload = valid[~overload_mask]
    pct_source = non_overload if non_overload.size > 0 else valid
    p99, p995 = np.percentile(pct_source, [99.0, 99.5])

    return FrameStats(
        min_valid=min_valid,
        max_valid=max_valid,
        p99=float(round(p99, 2)),
        p995=float(round(p995, 2)),
        overload_count=overload_count,
    )


def max_pool_2x2(data: np.ndarray) -> np.ndarray:
    """
    Valid-value-first 2x2 Max-Pooling for diffraction images.

    Pads bottom and/or right with -1 if dimensions are odd (e.g. 2527x2463 -> 2528x2464),
    then takes max over each 2x2 block. Because valid pixels (>= 0) > -1 > -2,
    np.max automatically preserves Bragg spots and prefers -1 over -2 in gap-only blocks.
    """
    h, w = data.shape
    pad_h = h % 2
    pad_w = w % 2
    if pad_h or pad_w:
        padded = np.pad(
            data,
            ((0, pad_h), (0, pad_w)),
            mode="constant",
            constant_values=-1,
        )
    else:
        padded = data

    nh = padded.shape[0] // 2
    nw = padded.shape[1] // 2
    pooled = padded.reshape(nh, 2, nw, 2).max(axis=(1, 3))
    return np.ascontiguousarray(pooled, dtype=np.int32)


def extract_roi(data: np.ndarray, x: int, y: int, w: int, h: int) -> RoiResponse:
    """Extract a 1:1 ROI sub-array and compute statistics over valid (>= 0) pixels."""
    img_h, img_w = data.shape
    x0 = max(0, min(x, img_w - 1))
    y0 = max(0, min(y, img_h - 1))
    x1 = max(x0 + 1, min(x + max(1, w), img_w))
    y1 = max(y0 + 1, min(y + max(1, h), img_h))

    patch = np.ascontiguousarray(data[y0:y1, x0:x1], dtype=np.int32)
    valid = patch[patch >= 0]

    if valid.size > 0:
        stats = RoiStats(
            sum=int(valid.sum(dtype=np.int64)),
            mean=float(round(float(valid.mean()), 4)),
            max=int(valid.max()),
            min=int(valid.min()),
            std=float(round(float(valid.std()), 4)),
            valid_pixels=int(valid.size),
        )
    else:
        stats = RoiStats(sum=0, mean=0.0, max=0, min=0, std=0.0, valid_pixels=0)

    return RoiResponse(
        x=x0,
        y=y0,
        w=x1 - x0,
        h=y1 - y0,
        data=patch.ravel().tolist(),
        stats=stats,
    )


def compute_slab(
    frames: list[np.ndarray],
    op: Literal["sum", "max"],
    binning: Literal[1, 2],
) -> np.ndarray:
    """
    Combine multiple frames via pixel-wise 'sum' or 'max' while preserving -1/-2 masks.
    """
    if not frames:
        raise ValueError("At least one frame is required for slab projection")

    ref_shape = frames[0].shape
    for idx, frame in enumerate(frames[1:], start=1):
        if frame.shape != ref_shape:
            raise ValueError(
                f"Frame shape mismatch at index {idx}: {frame.shape} != {ref_shape}"
            )

    if op == "max":
        result = frames[0].copy()
        for frame in frames[1:]:
            np.maximum(result, frame, out=result)
    else:
        # Sum valid pixels in int64 to avoid overflow, then restore mask where all frames are invalid
        acc = np.zeros(ref_shape, dtype=np.int64)
        any_valid = np.zeros(ref_shape, dtype=bool)
        mask_fallback = frames[0].copy()
        for frame in frames:
            valid_mask = frame >= 0
            any_valid |= valid_mask
            acc += np.where(valid_mask, frame, 0)
            np.maximum(mask_fallback, frame, out=mask_fallback)

        int32_max = np.iinfo(np.int32).max
        clipped = np.clip(acc, 0, int32_max).astype(np.int32)
        result = np.where(any_valid, clipped, mask_fallback).astype(np.int32)

    if binning == 2:
        return max_pool_2x2(result)
    return np.ascontiguousarray(result, dtype=np.int32)
