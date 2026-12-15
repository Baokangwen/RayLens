import React, { useMemo } from 'react'
import { Hand, Minus, Square, Trash2 } from 'lucide-react'
import { useViewerStore } from '../../store/useViewerStore'
import type { ToolMode } from '../../types'

const TOOLS: { mode: ToolMode; label: string; icon: React.ReactNode }[] = [
  { mode: 'pan', label: 'Pan', icon: <Hand className="w-3.5 h-3.5" /> },
  { mode: 'line', label: 'Line', icon: <Minus className="w-3.5 h-3.5 -rotate-45" /> },
  { mode: 'roi', label: 'ROI', icon: <Square className="w-3.5 h-3.5" /> },
]

export const AnalysisPanel: React.FC = () => {
  const toolMode = useViewerStore((s) => s.toolMode)
  const lineStart = useViewerStore((s) => s.lineStart)
  const lineEnd = useViewerStore((s) => s.lineEnd)
  const roiBox = useViewerStore((s) => s.roiBox)
  const roiResult = useViewerStore((s) => s.roiResult)

  const imageData = useViewerStore((s) => s.imageData)
  const imageWidth = useViewerStore((s) => s.imageWidth)
  const imageHeight = useViewerStore((s) => s.imageHeight)
  const origWidth = useViewerStore((s) => s.origWidth)
  const origHeight = useViewerStore((s) => s.origHeight)
  const binning = useViewerStore((s) => s.binning)

  const setToolMode = useViewerStore((s) => s.setToolMode)
  const setLine = useViewerStore((s) => s.setLine)
  const setRoiBox = useViewerStore((s) => s.setRoiBox)
  const setRoiResult = useViewerStore((s) => s.setRoiResult)

  // Sample 1D intensity profile along the drawn line
  const profile = useMemo(() => {
    if (!lineStart || !lineEnd || !imageData || imageWidth <= 0 || imageHeight <= 0) return null
    const dx = lineEnd.x - lineStart.x
    const dy = lineEnd.y - lineStart.y
    const dist = Math.hypot(dx, dy)
    if (dist < 1) return null

    const steps = Math.min(300, Math.max(10, Math.round(dist)))
    const points: { dist: number; val: number }[] = []
    let minV = Infinity
    let maxV = -Infinity

    for (let i = 0; i <= steps; i++) {
      const f = i / steps
      const x = lineStart.x + dx * f
      const y = lineStart.y + dy * f
      if (x < 0 || x >= origWidth || y < 0 || y >= origHeight) continue
      const tx = Math.min(imageWidth - 1, Math.floor(x / binning))
      const ty = Math.min(imageHeight - 1, Math.floor(y / binning))
      const raw = imageData[ty * imageWidth + tx]
      const val = raw < 0 ? 0 : raw
      if (val < minV) minV = val
      if (val > maxV) maxV = val
      points.push({ dist: dist * f, val })
    }

    if (points.length < 2) return null
    return { points, dist, minV, maxV: Math.max(maxV, minV + 1) }
  }, [lineStart, lineEnd, imageData, imageWidth, imageHeight, origWidth, origHeight, binning])

  const svgPolyline = useMemo(() => {
    if (!profile) return ''
    const w = 250
    const h = 95
    const padX = 6
    const padY = 8
    return profile.points
      .map((p, idx) => {
        const px = padX + (idx / (profile.points.length - 1)) * (w - padX * 2)
        const norm = (p.val - profile.minV) / (profile.maxV - profile.minV)
        const py = h - padY - norm * (h - padY * 2)
        return `${px.toFixed(1)},${py.toFixed(1)}`
      })
      .join(' ')
  }, [profile])

  return (
    <div className="space-y-3 text-xs">
      {/* Tool switcher */}
      <div>
        <label className="block text-[11px] text-slate-400 mb-1">Interaction Tool</label>
        <div className="grid grid-cols-3 gap-1 bg-slate-950 p-0.5 rounded border border-slate-800">
          {TOOLS.map((t) => (
            <button
              key={t.mode}
              onClick={() => setToolMode(t.mode)}
              className={`py-1.5 rounded flex items-center justify-center gap-1 font-medium transition-colors ${
                toolMode === t.mode
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Line profile chart */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-slate-400">Line Intensity Profile</span>
          {lineStart && (
            <button
              onClick={() => setLine(null, null)}
              className="text-slate-400 hover:text-slate-200 p-0.5"
              title="Clear line"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>

        {profile ? (
          <div className="bg-slate-950 border border-slate-800 rounded p-1.5 space-y-1">
            <svg viewBox="0 0 250 95" className="w-full h-24">
              <line x1={6} y1={87} x2={244} y2={87} stroke="#334155" strokeWidth={1} />
              <line x1={6} y1={8} x2={6} y2={87} stroke="#334155" strokeWidth={1} />
              <polyline
                fill="none"
                stroke="#a855f7"
                strokeWidth={1.6}
                points={svgPolyline}
              />
            </svg>
            <div className="flex justify-between font-mono text-[10px] text-slate-400 px-1">
              <span>Len: {profile.dist.toFixed(1)} px</span>
              <span>
                Min: {profile.minV} / Max: {profile.maxV}
              </span>
            </div>
          </div>
        ) : (
          <div className="bg-slate-950/60 border border-slate-800 rounded p-2.5 text-center text-[11px] text-slate-500">
            Select <strong>Line</strong> tool and drag on image
          </div>
        )}
      </div>

      {/* ROI Box statistics */}
      <div className="space-y-1.5 pt-2 border-t border-slate-800">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-slate-400">Box ROI Statistics (1:1)</span>
          {roiBox && (
            <button
              onClick={() => {
                setRoiBox(null)
                setRoiResult(null)
              }}
              className="text-slate-400 hover:text-slate-200 p-0.5"
              title="Clear ROI"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>

        {roiResult ? (
          <div className="bg-slate-950 border border-slate-800 rounded p-2 font-mono text-[11px] space-y-1">
            <div className="text-slate-400 text-[10px]">
              Box: ({roiResult.x}, {roiResult.y}) {roiResult.w}×{roiResult.h} px
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Sum:</span>
                <span className="text-emerald-300">{roiResult.stats.sum.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Mean:</span>
                <span className="text-slate-200">{roiResult.stats.mean.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Max:</span>
                <span className="text-sky-300">{roiResult.stats.max.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Min:</span>
                <span className="text-slate-200">{roiResult.stats.min}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Std:</span>
                <span className="text-slate-200">{roiResult.stats.std.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Valid:</span>
                <span className="text-slate-200">{roiResult.stats.valid_pixels}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-slate-950/60 border border-slate-800 rounded p-2.5 text-center text-[11px] text-slate-500">
            Select <strong>ROI</strong> tool and drag a rectangle
          </div>
        )}
      </div>
    </div>
  )
}
