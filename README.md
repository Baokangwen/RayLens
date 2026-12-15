# RayLens

**Web-based Real-Time CBF Diffraction Image Viewer for Dectris Pilatus 6M**

RayLens is a zero-login, read-only web viewer designed for synchrotron macromolecular crystallography (MX) beamlines, bringing an **ADXV**-grade diffraction inspection experience to the browser with WebGL2 GPU rendering and real-time acquisition monitoring.

---

## Key Features

- **Zero-Login, Strictly Read-Only**: Open the URL and immediately view live or archived `.cbf` datasets. No accounts, database, or write/delete endpoints.
- **WebGL2 Scientific Rendering (`R32F` + `gl.NEAREST`)**:
  - Real-time 60 FPS GPU contrast (`Min`/`Max`), `Linear` / `Log` / `Sqrt` intensity mapping, and 256×1 LUT colormaps (`Inv Gray` default, `Gray`, `Viridis`, `Inferno`).
  - Accurate Pilatus 6M mask handling: `-1` module gaps (5×12 modules), `-2` bad/masked pixels (cyan), and `>= Count_cutoff` overloaded pixels (red).
  - Auto-scale (`99%` / `99.5%` percentiles computed strictly over valid non-overloaded pixels).
- **High-Performance LOD Streaming**:
  - Valid-value-first **2×2 Max-Pooling** overview (`1232 × 1264`, preserving weak 1–3 px Bragg spots) with gzip-compressed `int32` binary transfer.
  - Seamless automatic background upgrade to **1:1 Full** (`2463 × 2527`) when zooming in (`>= 250%`).
- **Crystallography Tools & Overlays**:
  - Sub-pixel aligned SVG overlays: resolution rings (`Å`), standard 9 ice rings (dashed), beam center crosshair with `(ΔX, ΔY)` fine-tuning, and `Flip Y`.
  - Live cursor readout: `(X, Y, I, d, 2θ)`.
  - **15×15 Magnifier** with overlaid raw `int32` pixel count grid.
  - **Line Profile** 1D intensity plot, **Box ROI** 1:1 statistics, **Multi-Frame Slab** (`Max` / `Sum` projection preserving masks), and composite **PNG Export** (WebGL + SVG overlays).
- **Live Acquisition Mode (`/ws/live`)**:
  - NFS/GPFS-compatible directory watcher with configurable FPS throttling, `Pause / Resume` freeze for inspection, and one-click `Latest` jump.

---

## Tech Stack

- **Backend**: Python 3.10+, FastAPI, Uvicorn, `fabio`, NumPy, Pydantic, WebSockets
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Zustand, `lucide-react`, native WebGL2 + SVG

---

## Quick Start

### 1. Backend Setup

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# Linux / macOS:
# source .venv/bin/activate

pip install -r requirements.txt
```

### 2. Generate Mock Pilatus 6M Data (Optional)

If you don't have real Pilatus 6M `.cbf` files handy, generate a realistic 20-frame test dataset (`mock_data/lysozyme_01/`):

```bash
python backend/scripts/mock_pilatus.py --batch 20
```

### 3. Build Frontend

```bash
cd frontend
npm install
npm run build
```

> For frontend hot-reload development, run `npm run dev` (proxies `/api` and `/ws` to `http://127.0.0.1:8000`).

### 4. Start Server

The FastAPI server automatically serves `frontend/dist` when built:

```bash
# Windows PowerShell
$env:PYTHONPATH="backend"
# Optional: point to your beamline storage directory (defaults to ./mock_data)
# $env:DATA_ROOT="/data/beamline/mx"
backend\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000
```

```bash
# Linux / macOS
PYTHONPATH=backend DATA_ROOT=/path/to/cbf/root uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open `http://127.0.0.1:8000/` in your browser.

### 5. Test Live Acquisition Mode

With the server running and the viewer open in `LIVE` mode, stream new mock frames:

```bash
python backend/scripts/mock_pilatus.py --live --fps 2 --start-index 21
```

### 6. Docker Deployment (Recommended for Beamline Servers)

Build and start RayLens with read-only storage mount:

```bash
HOST_DATA_ROOT=/data/pilatus6m docker compose up -d --build
```

Optional environment variables:
- `HOST_DATA_ROOT`: Host path containing `.cbf` datasets (mounted read-only to `/data`)
- `RAYLENS_PORT`: Exposed host port (default `8000`)
- `DEFAULT_WATCH_DIR`: Relative subdirectory under `HOST_DATA_ROOT` to watch on startup
- `DEFAULT_FPS`: Max Live refresh rate (default `3.0`)

---

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DATA_ROOT` | `./mock_data` | Root directory for read-only `.cbf` browsing (strict path traversal protection) |
| `DEFAULT_WATCH_DIR` | `""` | Default relative directory watched on startup |
| `DEFAULT_FPS` | `3.0` | Default max Live push rate (FPS) |
| `FRAME_CACHE_SIZE` | `8` | In-memory LRU cache capacity (decoded frames) |
| `MAX_SLAB_FRAMES` | `50` | Maximum frames allowed per `/api/frame/slab` request |
| `WATCHER_POLL_INTERVAL` | `0.2` | Directory scan interval in seconds (NFS/GPFS safe) |

---

## API Overview

- `GET /api/files?dir=<rel_dir>` — Natural-sorted directory and `.cbf` listing
- `GET /api/frame/header?path=<rel_path>` — Parsed miniCBF metadata, valid-pixel statistics, and raw header text
- `GET /api/frame/data?path=<rel_path>&mode=<overview|full>&binning=<2|1>` — Gzipped Little-Endian `int32` binary stream with `X-Image-Width`, `X-Image-Height`, `X-Orig-Width`, `X-Orig-Height`, `X-Binning`, `X-Dtype` headers
- `GET /api/frame/roi?path=<rel_path>&x=&y=&w=&h=` — Exact 1:1 sub-array and valid-pixel ROI statistics
- `POST /api/frame/slab` — Multi-frame `sum` / `max` projection returning binary `int32` stream
- `WS /ws/live` — Live frame notification stream (`{"action": "watch", "dir": "...", "max_fps": 3}`)

---

## Keyboard Shortcuts

| Key / Action | Function |
| :--- | :--- |
| Mouse Wheel | Zoom centered at cursor |
| Left Drag (Pan mode) / Middle Drag | Pan image |
| Double Click / `R` | Fit detector to viewport |
| `←` / `→` | Previous / Next frame |
| `Space` | Play / Pause sequence playback |

---

## Running Tests

```bash
# Windows PowerShell
$env:PYTHONPATH="backend"
backend\.venv\Scripts\pytest.exe backend/tests/test_api.py -v
```
