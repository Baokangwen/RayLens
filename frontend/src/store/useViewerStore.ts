import { create } from 'zustand'
import type {
  ColormapName,
  CursorReading,
  FileItem,
  FrameHeaderResponse,
  LiveStatus,
  Point2D,
  RoiBox,
  RoiResponse,
  ScaleMode,
  ToolMode,
} from '../types'
import { DEFAULT_RESOLUTION_RINGS_A } from '../utils/crystallography'

export interface ViewerState {
  // File browser state
  currentDir: string
  parentDir: string | null
  directories: string[]
  files: FileItem[]
  currentPath: string | null
  currentIndex: number

  // Active frame binary & metadata
  imageData: Int32Array | null
  imageWidth: number
  imageHeight: number
  origWidth: number
  origHeight: number
  binning: 1 | 2
  header: FrameHeaderResponse | null
  loading: boolean
  loadingFull: boolean
  error: string | null

  // Slab state
  isSlabActive: boolean
  slabInfo: string | null
  slabCount: number
  slabOp: 'sum' | 'max'

  // Display controls
  scaleMode: ScaleMode
  minVal: number
  maxVal: number
  autoScaledOnce: boolean
  colormap: ColormapName
  showOverload: boolean
  showBadPixels: boolean
  showGaps: boolean
  flipY: boolean

  // Viewport transform
  zoom: number
  panX: number
  panY: number
  viewportWidth: number
  viewportHeight: number

  // Overlays
  showResolutionRings: boolean
  showIceRings: boolean
  showBeamCenter: boolean
  resolutionRings: number[]
  beamOffsetX: number
  beamOffsetY: number

  // Interactive tools & analysis
  toolMode: ToolMode
  lineStart: Point2D | null
  lineEnd: Point2D | null
  roiBox: RoiBox | null
  roiResult: RoiResponse | null

  // Cursor & playback
  cursor: CursorReading | null
  isPlaying: boolean
  playFps: number

  // Live WebSocket mode
  liveEnabled: boolean
  livePaused: boolean
  liveStatus: LiveStatus
  liveFps: number
  watchDir: string
  latestFramePath: string | null

  // Actions
  setDirectoryListing: (payload: {
    currentDir: string
    parentDir: string | null
    directories: string[]
    files: FileItem[]
  }) => void
  setCurrentPath: (path: string | null) => void
  setFrameBinary: (payload: {
    data: Int32Array
    width: number
    height: number
    origWidth: number
    origHeight: number
    binning: 1 | 2
    isSlab?: boolean
    slabInfo?: string | null
  }) => void
  setHeader: (header: FrameHeaderResponse | null) => void
  setLoading: (loading: boolean) => void
  setLoadingFull: (loadingFull: boolean) => void
  setError: (error: string | null) => void
  clearSlab: () => void
  setSlabCount: (count: number) => void
  setSlabOp: (op: 'sum' | 'max') => void

  setScaleMode: (mode: ScaleMode) => void
  setMinMax: (minVal: number, maxVal: number) => void
  applyAutoScale: (percentile: 'p99' | 'p995') => void
  setColormap: (cm: ColormapName) => void
  setShowOverload: (v: boolean) => void
  setShowBadPixels: (v: boolean) => void
  setShowGaps: (v: boolean) => void
  setFlipY: (v: boolean) => void

  setTransform: (zoom: number, panX: number, panY: number) => void
  setViewportSize: (w: number, h: number) => void
  fitToViewport: () => void

  setShowResolutionRings: (v: boolean) => void
  setShowIceRings: (v: boolean) => void
  setShowBeamCenter: (v: boolean) => void
  setBeamOffset: (dx: number, dy: number) => void

  setToolMode: (mode: ToolMode) => void
  setLine: (start: Point2D | null, end: Point2D | null) => void
  setRoiBox: (box: RoiBox | null) => void
  setRoiResult: (res: RoiResponse | null) => void

  setCursor: (cursor: CursorReading | null) => void
  setIsPlaying: (playing: boolean) => void
  setPlayFps: (fps: number) => void

  setLiveEnabled: (v: boolean) => void
  setLivePaused: (v: boolean) => void
  setLiveStatus: (status: LiveStatus) => void
  setLiveFps: (fps: number) => void
  setWatchDir: (dir: string) => void
  setLatestFramePath: (path: string | null) => void
}

export const useViewerStore = create<ViewerState>((set, get) => ({
  currentDir: '',
  parentDir: null,
  directories: [],
  files: [],
  currentPath: null,
  currentIndex: -1,

  imageData: null,
  imageWidth: 0,
  imageHeight: 0,
  origWidth: 2463,
  origHeight: 2527,
  binning: 2,
  header: null,
  loading: false,
  loadingFull: false,
  error: null,

  isSlabActive: false,
  slabInfo: null,
  slabCount: 5,
  slabOp: 'max',

  scaleMode: 'linear',
  minVal: 0,
  maxVal: 80,
  autoScaledOnce: false,
  colormap: 'inv_gray',
  showOverload: true,
  showBadPixels: true,
  showGaps: true,
  flipY: false,

  zoom: 0.3,
  panX: 0,
  panY: 0,
  viewportWidth: 800,
  viewportHeight: 800,

  showResolutionRings: true,
  showIceRings: false,
  showBeamCenter: true,
  resolutionRings: [...DEFAULT_RESOLUTION_RINGS_A],
  beamOffsetX: 0,
  beamOffsetY: 0,

  toolMode: 'pan',
  lineStart: null,
  lineEnd: null,
  roiBox: null,
  roiResult: null,

  cursor: null,
  isPlaying: false,
  playFps: 3,

  liveEnabled: true,
  livePaused: false,
  liveStatus: 'offline',
  liveFps: 3,
  watchDir: '',
  latestFramePath: null,

  setDirectoryListing: ({ currentDir, parentDir, directories, files }) =>
    set((state) => {
      const idx = state.currentPath ? files.findIndex((f) => f.path === state.currentPath) : -1
      return {
        currentDir,
        parentDir,
        directories,
        files,
        currentIndex: idx,
      }
    }),

  setCurrentPath: (path) =>
    set((state) => ({
      currentPath: path,
      currentIndex: path ? state.files.findIndex((f) => f.path === path) : -1,
    })),

  setFrameBinary: ({ data, width, height, origWidth, origHeight, binning, isSlab, slabInfo }) =>
    set({
      imageData: data,
      imageWidth: width,
      imageHeight: height,
      origWidth,
      origHeight,
      binning,
      isSlabActive: Boolean(isSlab),
      slabInfo: slabInfo ?? null,
    }),

  setHeader: (header) =>
    set((state) => {
      if (!header) return { header: null }
      if (!state.autoScaledOnce && header.stats) {
        const autoMax = Math.max(10, Math.ceil(header.stats.p995 || header.stats.p99 || 80))
        return {
          header,
          minVal: 0,
          maxVal: autoMax,
          autoScaledOnce: true,
        }
      }
      return { header }
    }),

  setLoading: (loading) => set({ loading }),
  setLoadingFull: (loadingFull) => set({ loadingFull }),
  setError: (error) => set({ error }),
  clearSlab: () => set({ isSlabActive: false, slabInfo: null }),
  setSlabCount: (slabCount) => set({ slabCount }),
  setSlabOp: (slabOp) => set({ slabOp }),

  setScaleMode: (scaleMode) => set({ scaleMode }),
  setMinMax: (minVal, maxVal) => set({ minVal, maxVal }),
  applyAutoScale: (percentile) => {
    const stats = get().header?.stats
    if (!stats) return
    const targetMax = percentile === 'p99' ? stats.p99 : stats.p995
    set({ minVal: 0, maxVal: Math.max(5, Math.ceil(targetMax)) })
  },
  setColormap: (colormap) => set({ colormap }),
  setShowOverload: (showOverload) => set({ showOverload }),
  setShowBadPixels: (showBadPixels) => set({ showBadPixels }),
  setShowGaps: (showGaps) => set({ showGaps }),
  setFlipY: (flipY) => set({ flipY }),

  setTransform: (zoom, panX, panY) => set({ zoom, panX, panY }),
  setViewportSize: (viewportWidth, viewportHeight) => set({ viewportWidth, viewportHeight }),
  fitToViewport: () => {
    const { viewportWidth, viewportHeight, origWidth, origHeight } = get()
    if (viewportWidth <= 0 || viewportHeight <= 0 || origWidth <= 0 || origHeight <= 0) return
    const padding = 24
    const zx = (viewportWidth - padding * 2) / origWidth
    const zy = (viewportHeight - padding * 2) / origHeight
    const zoom = Math.max(0.05, Math.min(zx, zy))
    const panX = (viewportWidth - origWidth * zoom) * 0.5
    const panY = (viewportHeight - origHeight * zoom) * 0.5
    set({ zoom, panX, panY })
  },

  setShowResolutionRings: (showResolutionRings) => set({ showResolutionRings }),
  setShowIceRings: (showIceRings) => set({ showIceRings }),
  setShowBeamCenter: (showBeamCenter) => set({ showBeamCenter }),
  setBeamOffset: (beamOffsetX, beamOffsetY) => set({ beamOffsetX, beamOffsetY }),

  setToolMode: (toolMode) => set({ toolMode }),
  setLine: (lineStart, lineEnd) => set({ lineStart, lineEnd }),
  setRoiBox: (roiBox) => set({ roiBox }),
  setRoiResult: (roiResult) => set({ roiResult }),

  setCursor: (cursor) => set({ cursor }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setPlayFps: (playFps) => set({ playFps }),

  setLiveEnabled: (liveEnabled) => set({ liveEnabled }),
  setLivePaused: (livePaused) => set({ livePaused }),
  setLiveStatus: (liveStatus) => set({ liveStatus }),
  setLiveFps: (liveFps) => set({ liveFps }),
  setWatchDir: (watchDir) => set({ watchDir }),
  setLatestFramePath: (latestFramePath) => set({ latestFramePath }),
}))
