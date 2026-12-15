from __future__ import annotations

import asyncio
import json
from typing import Optional

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.config import settings
from app.core.cbf_loader import resolve_safe_path
from app.core.watcher import watch_directory

router = APIRouter(tags=["websocket"])


@router.websocket("/ws/live")
async def live_websocket(websocket: WebSocket) -> None:
    await websocket.accept()
    watch_task: Optional[asyncio.Task[None]] = None

    async def start_watcher(rel_dir: str, max_fps: float) -> None:
        try:
            # Validate path safety before starting watch loop
            resolve_safe_path(rel_dir, must_exist=False)
        except PermissionError as exc:
            await websocket.send_json({"type": "error", "detail": str(exc)})
            return

        try:
            async for event in watch_directory(rel_dir=rel_dir, max_fps=max_fps):
                await websocket.send_json(
                    {
                        "type": "new_frame",
                        "path": event.path,
                        "name": event.name,
                        "index": event.index,
                        "total": event.total,
                        "mtime": event.mtime,
                    }
                )
        except asyncio.CancelledError:
            return
        except Exception:
            return

    try:
        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_json({"type": "error", "detail": "Invalid JSON message"})
                continue

            action = msg.get("action")
            if action == "watch":
                rel_dir = str(msg.get("dir", settings.default_watch_dir))
                max_fps = float(msg.get("max_fps", settings.default_fps))
                if watch_task is not None:
                    watch_task.cancel()
                    try:
                        await watch_task
                    except asyncio.CancelledError:
                        pass
                watch_task = asyncio.create_task(start_watcher(rel_dir, max_fps))
                await websocket.send_json(
                    {"type": "watching", "dir": rel_dir, "max_fps": max_fps}
                )
            elif action == "stop":
                if watch_task is not None:
                    watch_task.cancel()
                    try:
                        await watch_task
                    except asyncio.CancelledError:
                        pass
                    watch_task = None
                await websocket.send_json({"type": "stopped"})
    except WebSocketDisconnect:
        pass
    finally:
        if watch_task is not None:
            watch_task.cancel()
            try:
                await watch_task
            except asyncio.CancelledError:
                pass
