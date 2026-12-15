from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.files import router as files_router
from app.api.frames import router as frames_router
from app.api.ws import router as ws_router
from app.config import PROJECT_ROOT, settings


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.data_root.mkdir(parents=True, exist_ok=True)
    yield


app = FastAPI(
    title="RayLens",
    description="Real-time Web CBF Diffraction Image Viewer for Dectris Pilatus 6M",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=[
        "X-Image-Width",
        "X-Image-Height",
        "X-Orig-Width",
        "X-Orig-Height",
        "X-Binning",
        "X-Dtype",
    ],
)

app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=4)

app.include_router(files_router)
app.include_router(frames_router)
app.include_router(ws_router)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


# Serve built frontend if present
_FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"
if _FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=str(_FRONTEND_DIST), html=True), name="frontend")
