from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.config import settings
from app.core.cbf_loader import natural_sort_key, resolve_safe_path, to_rel_posix
from app.schemas import AppConfigResponse, FileItem, FileListResponse

router = APIRouter(prefix="/api", tags=["files"])


@router.get("/config", response_model=AppConfigResponse)
def get_app_config() -> AppConfigResponse:
    return AppConfigResponse(
        default_watch_dir=settings.default_watch_dir,
        default_fps=settings.default_fps,
        max_slab_frames=settings.max_slab_frames,
    )


@router.get("/files", response_model=FileListResponse)
def list_files(dir: str = Query(default="", description="Relative directory under DATA_ROOT")) -> FileListResponse:
    try:
        target = resolve_safe_path(dir, must_exist=True)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    if not target.is_dir():
        raise HTTPException(status_code=400, detail=f"Not a directory: {dir}")

    current_rel = to_rel_posix(target)
    root = settings.data_root.resolve()
    parent_rel = None if target == root else to_rel_posix(target.parent)

    directories: list[str] = []
    files: list[FileItem] = []

    try:
        entries = list(target.iterdir())
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Failed to list directory: {exc}") from exc

    for entry in entries:
        try:
            if entry.is_dir() and not entry.name.startswith("."):
                directories.append(entry.name)
            elif entry.is_file() and entry.suffix.lower() == ".cbf":
                st = entry.stat()
                files.append(
                    FileItem(
                        name=entry.name,
                        path=to_rel_posix(entry),
                        size=st.st_size,
                        mtime=st.st_mtime,
                    )
                )
        except OSError:
            # Skip entries that disappeared or became unreadable mid-scan (e.g. NFS rename)
            continue

    directories.sort(key=natural_sort_key)
    files.sort(key=lambda item: natural_sort_key(item.name))

    return FileListResponse(
        current_dir=current_rel,
        parent_dir=parent_rel,
        directories=directories,
        files=files,
    )
