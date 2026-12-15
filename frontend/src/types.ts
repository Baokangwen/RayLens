export interface FileItem {
  name: string
  path: string
  size: number
  mtime: number
}

export interface FileListResponse {
  current_dir: string
  parent_dir: string | null
  directories: string[]
  files: FileItem[]
}

export interface FrameMetadata {
  pixel_size_x: number | null
  pixel_size_y: number | null
  exposure_time: number | null
  exposure_period: number | null
  count_cutoff: number | null
  wavelength: number | null
  detector_distance: number | null
  beam_x: number | null
  beam_y: number | null
  start_angle: number | null
  angle_increment: number | null
  filter_transmission: number | null
  flux: number | null
}

export interface FrameStats {
  min_valid: number
  max_valid: number
  p99: number
  p995: number
  overload_count: number
}

export interface FrameHeaderResponse {
  path: string
  orig_width: number
  orig_height: number
  metadata: FrameMetadata
  stats: FrameStats
  raw_header: string
}

export interface FrameBinaryResult {
  data: Int32Array
  width: number
  height: number
  origWidth: number
  origHeight: number
  binning: 1 | 2
}

export interface RoiStats {
  sum: number
  mean: number
  max: number
  min: number
  std: number
  valid_pixels: number
}

export interface RoiResponse {
  x: number
  y: number
  w: number
  h: number
  data: number[]
  stats: RoiStats
}

export interface AppConfig {
  default_watch_dir: string
  default_fps: number
  max_slab_frames: number
}

export type ScaleMode = 'linear' | 'log' | 'sqrt'
export type ColormapName = 'inv_gray' | 'gray' | 'viridis' | 'inferno'
export type ToolMode = 'pan' | 'line' | 'roi'
export type LiveStatus = 'live' | 'paused' | 'offline'

export interface Point2D {
  x: number
  y: number
}

export interface RoiBox {
  x: number
  y: number
  w: number
  h: number
}

export interface CursorReading {
  x: number
  y: number
  value: number | null
  d: number | null
  twoTheta: number | null
}
