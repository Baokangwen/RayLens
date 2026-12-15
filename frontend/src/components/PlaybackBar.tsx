import React, { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, Maximize2 } from 'lucide-react'
import { useViewerStore } from '../store/useViewerStore'

interface PlaybackBarProps {
  onSelectIndex: (index: number) => void
}

export const PlaybackBar: React.FC<PlaybackBarProps> = ({ onSelectIndex }) => {
  const files = useViewerStore((s) => s.files)
  const currentIndex = useViewerStore((s) => s.currentIndex)
  const isPlaying = useViewerStore((s) => s.isPlaying)
  const playFps = useViewerStore((s) => s.playFps)
  const binning = useViewerStore((s) => s.binning)
  const loadingFull = useViewerStore((s) => s.loadingFull)
  const zoom = useViewerStore((s) => s.zoom)
  const isSlabActive = useViewerStore((s) => s.isSlabActive)
  const slabInfo = useViewerStore((s) => s.slabInfo)

  const setIsPlaying = useViewerStore((s) => s.setIsPlaying)
  const setPlayFps = useViewerStore((s) => s.setPlayFps)
  const fitToViewport = useViewerStore((s) => s.fitToViewport)

  const [inputVal, setInputVal] = useState('')
  const total = files.length

  useEffect(() => {
    setInputVal(currentIndex >= 0 ? String(currentIndex + 1) : '')
  }, [currentIndex])

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const num = parseInt(inputVal, 10)
    if (!Number.isNaN(num) && num >= 1 && num <= total) {
      onSelectIndex(num - 1)
    } else if (currentIndex >= 0) {
      setInputVal(String(currentIndex + 1))
    }
  }

  return (
    <footer className="h-10 shrink-0 bg-slate-900 border-t border-slate-800 px-3 flex items-center gap-3 text-xs">
      {/* Transport controls */}
      <div className="flex items-center gap-1">
        <button
          disabled={total === 0 || currentIndex <= 0}
          onClick={() => onSelectIndex(Math.max(0, currentIndex - 1))}
          className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200"
          title="Previous frame (Left Arrow)"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <button
          disabled={total < 2}
          onClick={() => setIsPlaying(!isPlaying)}
          className={`p-1.5 rounded disabled:opacity-40 ${
            isPlaying
              ? 'bg-amber-600 hover:bg-amber-500 text-white'
              : 'bg-sky-600 hover:bg-sky-500 text-white'
          }`}
          title="Play / Pause sequence (Space)"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>

        <button
          disabled={total === 0 || currentIndex >= total - 1}
          onClick={() => onSelectIndex(Math.min(total - 1, currentIndex + 1))}
          className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200"
          title="Next frame (Right Arrow)"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Frame number input */}
      <form onSubmit={handleJumpSubmit} className="flex items-center gap-1 font-mono text-slate-300">
        <input
          type="text"
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          className="w-12 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-center text-slate-100"
          disabled={total === 0}
        />
        <span className="text-slate-500">/ {total}</span>
      </form>

      {/* Scrubber slider */}
      <input
        type="range"
        min={0}
        max={Math.max(0, total - 1)}
        value={Math.max(0, currentIndex)}
        disabled={total <= 1}
        onChange={(e) => onSelectIndex(Number(e.target.value))}
        className="flex-1 accent-sky-500 h-1.5"
      />

      {/* Movie FPS selector */}
      <div className="flex items-center gap-1 text-slate-400">
        <span>FPS</span>
        <select
          value={playFps}
          onChange={(e) => setPlayFps(Number(e.target.value))}
          className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-slate-200 font-mono"
        >
          <option value={1}>1</option>
          <option value={2}>2</option>
          <option value={3}>3</option>
          <option value={5}>5</option>
          <option value={10}>10</option>
        </select>
      </div>

      {/* Zoom & LOD badges */}
      <div className="flex items-center gap-2 pl-2 border-l border-slate-800 font-mono">
        <span className="text-slate-300">{(zoom * 100).toFixed(0)}%</span>
        <button
          onClick={fitToViewport}
          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
          title="Fit to viewport (R)"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        {isSlabActive ? (
          <span className="px-1.5 py-0.5 rounded bg-purple-900/60 border border-purple-500/40 text-purple-200 text-[10px]">
            {slabInfo || 'SLAB'}
          </span>
        ) : loadingFull ? (
          <span className="px-1.5 py-0.5 rounded bg-amber-900/60 border border-amber-500/40 text-amber-200 text-[10px]">
            Loading 1:1...
          </span>
        ) : binning === 1 ? (
          <span className="px-1.5 py-0.5 rounded bg-emerald-900/60 border border-emerald-500/40 text-emerald-300 text-[10px]">
            1:1 Full
          </span>
        ) : (
          <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 text-[10px]">
            2x2 MaxPool
          </span>
        )}
      </div>
    </footer>
  )
}
