from __future__ import annotations

from typing import Literal

import numpy as np
from fastapi import APIRouter, HTTPException, Query, Response

from app.config import settings
from app.core.cbf_loader import frame_cache
from app.core.image_ops import compute_slab, extract_roi
from app.schemas import FrameHeaderResponse, RoiResponse, SlabRequest

router = APIRouter(prefix="/api/frame", tags=["frames"])


def _load_or_http_error(rel_path: str):
    try:
        return frame_cache.load(rel_path)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


def _binary_frame_response(
    arr: np.ndarray,
    orig_width: int,
    orig_height: int,
    binning: int,
) -> Response:
    arr_le = np.ascontiguousarray(arr, dtype="<i4")
    h, w = arr_le.shape
    headers = {
        "X-Image-Width": str(w),
        "X-Image-Height": str(h),
        "X-Orig-Width": str(orig_width),
        "X-Orig-Height": str(orig_height),
        "X-Binning": str(binning),
        "X-Dtype": "int32",
        "Cache-Control": "no-cache",
    }
    return Response(
        content=arr_le.tobytes(order="C"),
        media_type="application/octet-stream",
        headers=headers,
    )


@router.get("/header", response_model=FrameHeaderResponse)
def get_frame_header(path: str = Query(..., description="Relative .cbf file path")) -> FrameHeaderResponse:
    loaded = _load_or_http_error(path)
    return FrameHeaderResponse(
        path=loaded.rel_path,
        orig_width=loaded.orig_width,
        orig_height=loaded.orig_height,
        metadata=loaded.metadata,
        stats=loaded.stats,
        raw_header=loaded.raw_header,
    )


@router.get("/data")
def get_frame_data(
    path: str = Query(..., description="Relative .cbf file path"),
    mode: Literal["overview", "full"] = Query(default="overview"),
    binning: int | None = Query(default=None, ge=1, le=2),
) -> Response:
    loaded = _load_or_http_error(path)
    effective_binning = binning if binning is not None else (2 if mode == "overview" else 1)
    if effective_binning == 2:
        arr = loaded.overview
    else:
        arr = loaded.data

    return _binary_frame_response(
        arr=arr,
        orig_width=loaded.orig_width,
        orig_height=loaded.orig_height,
        binning=effective_binning,
    )


@router.get("/roi", response_model=RoiResponse)
def get_frame_roi(
    path: str = Query(..., description="Relative .cbf file path"),
    x: int = Query(..., ge=0),
    y: int = Query(..., ge=0),
    w: int = Query(..., ge=1, le=512),
    h: int = Query(..., ge=1, le=512),
) -> RoiResponse:
    loaded = _load_or_http_error(path)
    return extract_roi(loaded.data, x=x, y=y, w=w, h=h)


@router.post("/slab")
def post_frame_slab(req: SlabRequest) -> Response:
    if len(req.paths) > settings.max_slab_frames:
        raise HTTPException(
            status_code=400,
            detail=f"Maximum {settings.max_slab_frames} frames allowed for slab",
        )

    loaded_frames = [_load_or_http_error(p) for p in req.paths]
    arrays = [lf.data for lf in loaded_frames]
    try:
        combined = compute_slab(arrays, op=req.op, binning=req.binning)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    ref = loaded_frames[0]
    return _binary_frame_response(
        arr=combined,
        orig_width=ref.orig_width,
        orig_height=ref.orig_height,
        binning=req.binning,
    )
