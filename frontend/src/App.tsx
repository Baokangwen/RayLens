import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Download,
  FastForward,
  FileText,
  Layers,
  Pause,
  Play,
  Radio,
  Sliders,
  Crosshair,
} from 'lucide-react'
import {
  fetchAppConfig,
  fetchFiles,
  fetchFrameData,
  fetchFrameHeader,
  fetchFrameRoi,
  fetchFrameSlab,
} from './api/client'
import { LiveSocketClient } from './api/liveSocket'
import { AnalysisPanel } from './components/ControlPanel/AnalysisPanel'
import { DisplayControls } from './components/ControlPanel/DisplayControls'
import { HeaderPanel } from './components/ControlPanel/HeaderPanel'
import { OverlayControls } from './components/ControlPanel/OverlayControls'
import { PlaybackBar } from './components/PlaybackBar'
import { FileBrowser } from './components/Sidebar/FileBrowser'
import { DiffractionCanvas } from './components/Viewer/DiffractionCanvas'
import { Magnifier } from './components/Viewer/Magnifier'
import { OverlayLayer } from './components/Viewer/OverlayLayer'
import { useViewerStore } from './store/useViewerStore'

type ControlTab = 'display' | 'overlays' | 'analysis' | 'header'

export default function App() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [activeTab, setActiveTab] = useState<ControlTab>('display')
  const [magnifierOpen, setMagnifierOpen] = useState(true)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const frameAbortRef = useRef<AbortController | null>(null)
  const fullResAbortRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)
  const wsRef = useRef<LiveSocketClient | null>(null)

  const currentPath = useViewerStore((s) => s.currentPath)
  const currentDir = useViewerStore((s) => s.currentDir)
  const files = useViewerStore((s) => s.files)
  const currentIndex = useViewerStore((s) => s.currentIndex)
  const loading = useViewerStore((s) => s.loading)
  const error = useViewerStore((s) => s.error)

  const isPlaying = useViewerStore((s) => s.isPlaying)
  const playFps = useViewerStore((s) => s.playFps)
  const liveEnabled = useViewerStore((s) => s.liveEnabled)
  const livePaused = useViewerStore((s) => s.livePaused)
  const liveStatus = useViewerStore((s) => s.liveStatus)
  const liveFps = useViewerStore((s) => s.liveFps)
  const watchDir = useViewerStore((s) => s.watchDir)
  const latestFramePath = useViewerStore((s) => s.latestFramePath)

  // Core frame loader with sequence guard & AbortController
  const loadFrame = useCallback(async (path: string, mode: 'overview' | 'full' = 'overview') => {
    const seq = ++requestSeqRef.current
    if (frameAbortRef.current) frameAbortRef.current.abort()
    if (fullResAbortRef.current) fullResAbortRef.current.abort()

    const controller = new AbortController()
    frameAbortRef.current = controller

    const st = useViewerStore.getState()
    st.setCurrentPath(path)
    st.setLoading(true)
    st.setLoadingFull(false)
    st.setError(null)
    st.clearSlab()

    try {
      const [headerRes, binRes] = await Promise.all([
        fetchFrameHeader(path, controller.signal),
        fetchFrameData(path, mode, mode === 'full' ? 1 : 2, controller.signal),
      ])

      if (seq !== requestSeqRef.current) return
      const store = useViewerStore.getState()
      store.setHeader(headerRes)
      store.setFrameBinary({
        data: binRes.data,
        width: binRes.width,
        height: binRes.height,
        origWidth: binRes.origWidth,
        origHeight: binRes.origHeight,
        binning: binRes.binning,
      })
    } catch (err) {
      if ((err as Error).name === 'AbortError') return
      if (seq !== requestSeqRef.current) return
      useViewerStore.getState().setError((err as Error).message || 'Failed to load frame')
    } finally {
      if (seq === requestSeqRef.current) {
        useViewerStore.getState().setLoading(false)
      }
    }
  }, [])

  // Seamless background 1:1 full-resolution upgrade when zoom >= 2.5
  const requestFullResolution = useCallback(async (path: string) => {
    if (fullResAbortRef.current) fullResAbortRef.current.abort()
    const controller = new AbortController()
    fullResAbortRef.current = controller

    const seqAtStart = requestSeqRef.current
    useViewerStore.getState().setLoadingFull(true)

    try {
      const binRes = await fetchFrameData(path, 'full', 1, controller.signal)
      const st = useViewerStore.getState()
      if (seqAtStart !== requestSeqRef.current || st.currentPath !== path || st.isSlabActive) {
        return
      }
      st.setFrameBinary({
        data: binRes.data,
        width: binRes.width,
        height: binRes.height,
        origWidth: binRes.origWidth,
        origHeight: binRes.origHeight,
        binning: 1,
      })
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        console.warn('Full-res upgrade failed:', err)
      }
    } finally {
      if (seqAtStart === requestSeqRef.current) {
        useViewerStore.getState().setLoadingFull(false)
      }
    }
  }, [])

  // Load directory listing and optionally open latest frame
  const navigateDir = useCallback(
    async (dir: string, autoLoadLatest: boolean = true) => {
      try {
        const listing = await fetchFiles(dir)
        const st = useViewerStore.getState()
        st.setDirectoryListing({
          currentDir: listing.current_dir,
          parentDir: listing.parent_dir,
          directories: listing.directories,
          files: listing.files,
        })
        st.setWatchDir(listing.current_dir)
        if (wsRef.current) {
          wsRef.current.updateWatch(listing.current_dir, st.liveFps)
        }

        if (autoLoadLatest && listing.files.length > 0) {
          const latest = listing.files[listing.files.length - 1]
          st.setLatestFramePath(latest.path)
          await loadFrame(latest.path, 'overview')
        }
        return listing
      } catch (err) {
        useViewerStore.getState().setError((err as Error).message || 'Failed to browse directory')
        return null
      }
    },
    [loadFrame],
  )

  // Initial bootstrap: zero-login, open-and-view
  useEffect(() => {
    let active = true
    ;(async () => {
      let defaultDir = ''
      let defaultFps = 3
      try {
        const cfg = await fetchAppConfig()
        defaultDir = cfg.default_watch_dir || ''
        defaultFps = cfg.default_fps || 3
        useViewerStore.getState().setLiveFps(defaultFps)
      } catch {
        // use defaults
      }

      if (!active) return
      const listing = await navigateDir(defaultDir, true)
      if (!active || !listing) return

      // If root has no .cbf directly, auto-enter first dataset subdirectory for instant viewing
      if (listing.files.length === 0 && listing.directories.length > 0) {
        const firstSub = listing.current_dir
          ? `${listing.current_dir}/${listing.directories[0]}`
          : listing.directories[0]
        await navigateDir(firstSub, true)
      }
    })()

    return () => {
      active = false
    }
  }, [navigateDir])

  // WebSocket Live connection lifecycle
  useEffect(() => {
    const client = new LiveSocketClient({
      onOpen: () => {
        const st = useViewerStore.getState()
        st.setLiveStatus(st.livePaused ? 'paused' : 'live')
      },
      onClose: () => {
        useViewerStore.getState().setLiveStatus('offline')
      },
      onNewFrame: async (msg) => {
        const st = useViewerStore.getState()
        st.setLatestFramePath(msg.path)

        // Refresh file list silently when new frames arrive in current directory
        if (msg.total !== st.files.length) {
          fetchFiles(st.watchDir)
            .then((listing) => {
              useViewerStore.getState().setDirectoryListing({
                currentDir: listing.current_dir,
                parentDir: listing.parent_dir,
                directories: listing.directories,
                files: listing.files,
              })
            })
            .catch(() => {})
        }

        // Only auto-advance image if Live is active and not paused
        if (st.liveEnabled && !st.livePaused && msg.path !== st.currentPath) {
          loadFrame(msg.path, 'overview')
        }
      },
    })

    wsRef.current = client
    const st = useViewerStore.getState()
    if (st.liveEnabled) {
      client.connect(st.watchDir, st.liveFps)
    }

    return () => {
      client.close()
      wsRef.current = null
    }
  }, [loadFrame])

  // Update Live status badge when paused/enabled toggles
  useEffect(() => {
    const st = useViewerStore.getState()
    if (!liveEnabled) {
      wsRef.current?.close()
      st.setLiveStatus('offline')
    } else {
      if (liveStatus === 'offline') {
        wsRef.current?.connect(watchDir, liveFps)
      } else {
        st.setLiveStatus(livePaused ? 'paused' : 'live')
      }
    }
  }, [liveEnabled, livePaused, watchDir, liveFps])

  // Movie playback timer
  useEffect(() => {
    if (!isPlaying || files.length < 2) return
    const intervalMs = Math.max(100, Math.round(1000 / playFps))
    const timer = window.setInterval(() => {
      const st = useViewerStore.getState()
      if (st.files.length < 2) return
      const nextIdx = (st.currentIndex + 1) % st.files.length
      loadFrame(st.files[nextIdx].path, 'overview')
    }, intervalMs)
    return () => window.clearInterval(timer)
  }, [isPlaying, playFps, files.length, loadFrame])

  // User manual file selection pauses Live so user can inspect freely
  const handleSelectFile = useCallback(
    (path: string) => {
      const st = useViewerStore.getState()
      st.setIsPlaying(false)
      if (st.liveEnabled && !st.livePaused) {
        st.setLivePaused(true)
        st.setLiveStatus('paused')
      }
      loadFrame(path, 'overview')
    },
    [loadFrame],
  )

  const handleSelectIndex = useCallback(
    (idx: number) => {
      const st = useViewerStore.getState()
      if (idx < 0 || idx >= st.files.length) return
      handleSelectFile(st.files[idx].path)
    },
    [handleSelectFile],
  )

  // Keyboard shortcuts: Left / Right / Space / R
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      const st = useViewerStore.getState()
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        if (st.currentIndex > 0) handleSelectIndex(st.currentIndex - 1)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        if (st.currentIndex < st.files.length - 1) handleSelectIndex(st.currentIndex + 1)
      } else if (e.key === ' ') {
        e.preventDefault()
        if (st.files.length >= 2) st.setIsPlaying(!st.isPlaying)
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        st.fitToViewport()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleSelectIndex])

  // ROI commit -> fetch exact 1:1 statistics from backend
  const handleRoiCommit = useCallback(
    async (box: { x: number; y: number; w: number; h: number }) => {
      const path = useViewerStore.getState().currentPath
      if (!path) return
      try {
        const res = await fetchFrameRoi(
          path,
          box.x,
          box.y,
          Math.min(512, box.w),
          Math.min(512, box.h),
        )
        useViewerStore.getState().setRoiResult(res)
      } catch (err) {
        console.warn('ROI fetch failed:', err)
      }
    },
    [],
  )

  // Multi-frame Slab projection
  const handleApplySlab = useCallback(async () => {
    const st = useViewerStore.getState()
    if (st.files.length < 2) return
    const endIdx = st.currentIndex >= 0 ? st.currentIndex : st.files.length - 1
    const startIdx = Math.max(0, endIdx - st.slabCount + 1)
    const slice = st.files.slice(startIdx, endIdx + 1).map((f) => f.path)
    if (slice.length === 0) return

    st.setIsPlaying(false)
    if (st.liveEnabled && !st.livePaused) {
      st.setLivePaused(true)
      st.setLiveStatus('paused')
    }
    st.setLoading(true)
    st.setError(null)
    try {
      const binRes = await fetchFrameSlab(slice, st.slabOp, 2)
      useViewerStore.getState().setFrameBinary({
        data: binRes.data,
        width: binRes.width,
        height: binRes.height,
        origWidth: binRes.origWidth,
        origHeight: binRes.origHeight,
        binning: binRes.binning,
        isSlab: true,
        slabInfo: `${st.slabOp.toUpperCase()} ×${slice.length}`,
      })
    } catch (err) {
      useViewerStore.getState().setError((err as Error).message || 'Slab failed')
    } finally {
      useViewerStore.getState().setLoading(false)
    }
  }, [])

  const handleResetSlab = useCallback(() => {
    const path = useViewerStore.getState().currentPath
    if (path) loadFrame(path, 'overview')
  }, [loadFrame])

  // Live Pause / Resume & Jump to Latest
  const handleToggleLivePause = useCallback(() => {
    const st = useViewerStore.getState()
    if (!st.liveEnabled) {
      st.setLiveEnabled(true)
      st.setLivePaused(false)
      return
    }
    const nextPaused = !st.livePaused
    st.setLivePaused(nextPaused)
    st.setLiveStatus(nextPaused ? 'paused' : 'live')
    if (!nextPaused && st.latestFramePath && st.latestFramePath !== st.currentPath) {
      loadFrame(st.latestFramePath, 'overview')
    }
  }, [loadFrame])

  const handleJumpToLatest = useCallback(async () => {
    const st = useViewerStore.getState()
    st.setIsPlaying(false)
    st.setLiveEnabled(true)
    st.setLivePaused(false)
    if (st.liveStatus !== 'offline') st.setLiveStatus('live')

    if (st.latestFramePath) {
      await loadFrame(st.latestFramePath, 'overview')
    } else if (st.files.length > 0) {
      await loadFrame(st.files[st.files.length - 1].path, 'overview')
    }
  }, [loadFrame])

  // Composite WebGL2 canvas + SVG overlay into PNG download
  const handleExportPng = useCallback(() => {
    const glCanvas = canvasRef.current
    const svgEl = svgRef.current
    if (!glCanvas) return

    const out = document.createElement('canvas')
    out.width = glCanvas.width
    out.height = glCanvas.height
    const ctx = out.getContext('2d')
    if (!ctx) return

    ctx.drawImage(glCanvas, 0, 0)

    const downloadCanvas = () => {
      const url = out.toDataURL('image/png')
      const a = document.createElement('a')
      const baseName = currentPath ? currentPath.split('/').pop()?.replace(/\.cbf$/i, '') : 'raylens'
      a.download = `${baseName || 'raylens'}.png`
      a.href = url
      a.click()
    }

    if (svgEl) {
      const serializer = new XMLSerializer()
      const svgStr = serializer.serializeToString(svgEl)
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
      const svgUrl = URL.createObjectURL(blob)
      const img = new Image()
      img.onload = () => {
        ctx.drawImage(img, 0, 0, out.width, out.height)
        URL.revokeObjectURL(svgUrl)
        downloadCanvas()
      }
      img.onerror = () => {
        URL.revokeObjectURL(svgUrl)
        downloadCanvas()
      }
      img.src = svgUrl
    } else {
      downloadCanvas()
    }
  }, [currentPath])

  const hasNewerFrame = Boolean(latestFramePath && latestFramePath !== currentPath)

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {/* 1. Top Header Bar */}
      <header className="h-11 shrink-0 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-1.5 font-semibold tracking-tight text-sky-400 shrink-0">
            <Radio className="w-4 h-4" />
            <span>RayLens</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
              Pilatus 6M
            </span>
          </div>

          <div className="h-4 w-px bg-slate-800" />

          <div className="font-mono text-xs text-slate-300 truncate" title={currentPath || ''}>
            {currentPath || (currentDir ? `/${currentDir}` : 'No frame selected')}
          </div>
        </div>

        {/* Live controls & Export */}
        <div className="flex items-center gap-2 shrink-0 text-xs">
          {/* Live status pill */}
          <div
            className={`px-2.5 py-1 rounded-full font-mono text-[11px] flex items-center gap-1.5 border ${
              liveStatus === 'live'
                ? 'bg-emerald-950/70 border-emerald-600/50 text-emerald-300'
                : liveStatus === 'paused'
                  ? 'bg-amber-950/70 border-amber-600/50 text-amber-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                liveStatus === 'live'
                  ? 'bg-emerald-400 animate-pulse'
                  : liveStatus === 'paused'
                    ? 'bg-amber-400'
                    : 'bg-slate-500'
              }`}
            />
            {liveStatus.toUpperCase()}
          </div>

          <button
            onClick={handleToggleLivePause}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1"
            title={livePaused ? 'Resume Live updates' : 'Pause Live stream'}
          >
            {livePaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {livePaused ? 'Resume' : 'Pause'}
          </button>

          <button
            onClick={handleJumpToLatest}
            className={`px-2.5 py-1 rounded flex items-center gap-1 font-medium transition-colors ${
              hasNewerFrame
                ? 'bg-sky-600 hover:bg-sky-500 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
            title="Jump to latest frame and resume Live"
          >
            <FastForward className="w-3.5 h-3.5" />
            Latest
          </button>

          <button
            onClick={handleExportPng}
            disabled={!currentPath}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 flex items-center gap-1"
            title="Export current view + overlays as PNG"
          >
            <Download className="w-3.5 h-3.5" />
            PNG
          </button>
        </div>
      </header>

      {/* Middle 3-column workbench */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* 2. Left Collapsible File Browser */}
        <FileBrowser
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          onNavigateDir={(dir) => navigateDir(dir, true)}
          onSelectFile={handleSelectFile}
          onRefresh={() => navigateDir(currentDir, false)}
        />

        {/* 3. Center Main Viewport */}
        <main className="flex-1 relative min-w-0 min-h-0 bg-slate-950">
          <DiffractionCanvas
            canvasRef={canvasRef}
            onRequestFullRes={requestFullResolution}
            onRoiCommit={handleRoiCommit}
          />
          <OverlayLayer svgRef={svgRef} />

          {loading && (
            <div className="absolute top-3 left-3 px-2.5 py-1 rounded bg-slate-900/90 border border-slate-700 text-xs text-sky-300 font-mono">
              Loading frame...
            </div>
          )}

          {error && (
            <div className="absolute top-3 right-3 max-w-sm px-3 py-1.5 rounded bg-red-950/90 border border-red-700 text-xs text-red-200">
              {error}
            </div>
          )}
        </main>

        {/* 4. Right Control Panel (300px) */}
        <aside className="w-[300px] shrink-0 bg-slate-900 border-l border-slate-800 flex flex-col h-full">
          {/* Panel Tabs */}
          <div className="grid grid-cols-4 border-b border-slate-800 text-[11px] bg-slate-950/50">
            {[
              { id: 'display' as const, label: 'Display', icon: <Sliders className="w-3.5 h-3.5" /> },
              { id: 'overlays' as const, label: 'Overlays', icon: <Layers className="w-3.5 h-3.5" /> },
              { id: 'analysis' as const, label: 'Analyze', icon: <Activity className="w-3.5 h-3.5" /> },
              { id: 'header' as const, label: 'Header', icon: <FileText className="w-3.5 h-3.5" /> },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`py-2 flex flex-col items-center gap-0.5 border-b-2 transition-colors ${
                  activeTab === tab.id
                    ? 'border-sky-500 text-sky-300 bg-slate-900'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          {/* Active Tab Body */}
          <div className="flex-1 overflow-y-auto p-3">
            {activeTab === 'display' && <DisplayControls />}
            {activeTab === 'overlays' && (
              <OverlayControls onApplySlab={handleApplySlab} onResetSlab={handleResetSlab} />
            )}
            {activeTab === 'analysis' && <AnalysisPanel />}
            {activeTab === 'header' && <HeaderPanel />}
          </div>

          {/* Docked Collapsible Magnifier */}
          <div className="border-t border-slate-800 bg-slate-900/95 shrink-0">
            <button
              onClick={() => setMagnifierOpen((o) => !o)}
              className="w-full px-3 py-1.5 flex items-center justify-between text-xs font-semibold text-slate-300 hover:bg-slate-800/60"
            >
              <span className="flex items-center gap-1.5">
                <Crosshair className="w-3.5 h-3.5 text-sky-400" />
                Magnifier
              </span>
              {magnifierOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>
            {magnifierOpen && (
              <div className="px-3 pb-3">
                <Magnifier />
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* 5. Bottom Playback Control Bar */}
      <PlaybackBar onSelectIndex={handleSelectIndex} />
    </div>
  )
}
