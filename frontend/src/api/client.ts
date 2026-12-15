import type {
  AppConfig,
  FileListResponse,
  FrameBinaryResult,
  FrameHeaderResponse,
  RoiResponse,
} from '../types'

export async function fetchAppConfig(signal?: AbortSignal): Promise<AppConfig> {
  const res = await fetch('/api/config', { signal })
  if (!res.ok) throw new Error(`Failed to fetch config: ${res.status}`)
  return res.json()
}

export async function fetchFiles(dir: string = '', signal?: AbortSignal): Promise<FileListResponse> {
  const params = new URLSearchParams()
  if (dir) params.set('dir', dir)
  const res = await fetch(`/api/files?${params.toString()}`, { signal })
  if (!res.ok) throw new Error(`Failed to list files (${res.status})`)
  return res.json()
}

export async function fetchFrameHeader(
  path: string,
  signal?: AbortSignal,
): Promise<FrameHeaderResponse> {
  const params = new URLSearchParams({ path })
  const res = await fetch(`/api/frame/header?${params.toString()}`, { signal })
  if (!res.ok) throw new Error(`Failed to fetch header (${res.status})`)
  return res.json()
}

function parseBinaryFrameResponse(res: Response, buf: ArrayBuffer): FrameBinaryResult {
  const width = Number(res.headers.get('X-Image-Width') || '0')
  const height = Number(res.headers.get('X-Image-Height') || '0')
  const origWidth = Number(res.headers.get('X-Orig-Width') || String(width))
  const origHeight = Number(res.headers.get('X-Orig-Height') || String(height))
  const binning = Number(res.headers.get('X-Binning') || '1') === 2 ? 2 : 1
  return {
    data: new Int32Array(buf),
    width,
    height,
    origWidth,
    origHeight,
    binning,
  }
}

export async function fetchFrameData(
  path: string,
  mode: 'overview' | 'full' = 'overview',
  binning?: 1 | 2,
  signal?: AbortSignal,
): Promise<FrameBinaryResult> {
  const params = new URLSearchParams({ path, mode })
  if (binning) params.set('binning', String(binning))
  const res = await fetch(`/api/frame/data?${params.toString()}`, { signal })
  if (!res.ok) throw new Error(`Failed to fetch frame data (${res.status})`)
  const buf = await res.arrayBuffer()
  return parseBinaryFrameResponse(res, buf)
}

export async function fetchFrameRoi(
  path: string,
  x: number,
  y: number,
  w: number,
  h: number,
  signal?: AbortSignal,
): Promise<RoiResponse> {
  const params = new URLSearchParams({
    path,
    x: String(Math.max(0, Math.floor(x))),
    y: String(Math.max(0, Math.floor(y))),
    w: String(Math.max(1, Math.round(w))),
    h: String(Math.max(1, Math.round(h))),
  })
  const res = await fetch(`/api/frame/roi?${params.toString()}`, { signal })
  if (!res.ok) throw new Error(`Failed to fetch ROI (${res.status})`)
  return res.json()
}

export async function fetchFrameSlab(
  paths: string[],
  op: 'sum' | 'max',
  binning: 1 | 2 = 2,
  signal?: AbortSignal,
): Promise<FrameBinaryResult> {
  const res = await fetch('/api/frame/slab', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths, op, binning }),
    signal,
  })
  if (!res.ok) throw new Error(`Failed to compute slab (${res.status})`)
  const buf = await res.arrayBuffer()
  return parseBinaryFrameResponse(res, buf)
}
