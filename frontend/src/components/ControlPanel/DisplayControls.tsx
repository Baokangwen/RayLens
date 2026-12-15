import React from 'react'
import { Sparkles } from 'lucide-react'
import { useViewerStore } from '../../store/useViewerStore'
import type { ColormapName, ScaleMode } from '../../types'

const SCALE_MODES: { value: ScaleMode; label: string }[] = [
  { value: 'linear', label: 'Linear' },
  { value: 'log', label: 'Log' },
  { value: 'sqrt', label: 'Sqrt' },
]

const COLORMAPS: { value: ColormapName; label: string; preview: string }[] = [
  { value: 'inv_gray', label: 'Inv Gray', preview: 'linear-gradient(to right, #fff, #000)' },
  { value: 'gray', label: 'Gray', preview: 'linear-gradient(to right, #000, #fff)' },
  {
    value: 'viridis',
    label: 'Viridis',
    preview: 'linear-gradient(to right, #440154, #21918c, #fde725)',
  },
  {
    value: 'inferno',
    label: 'Inferno',
    preview: 'linear-gradient(to right, #000004, #bb3754, #fcffa4)',
  },
]

export const DisplayControls: React.FC = () => {
  const scaleMode = useViewerStore((s) => s.scaleMode)
  const minVal = useViewerStore((s) => s.minVal)
  const maxVal = useViewerStore((s) => s.maxVal)
  const colormap = useViewerStore((s) => s.colormap)
  const showOverload = useViewerStore((s) => s.showOverload)
  const showBadPixels = useViewerStore((s) => s.showBadPixels)
  const showGaps = useViewerStore((s) => s.showGaps)
  const stats = useViewerStore((s) => s.header?.stats)

  const setScaleMode = useViewerStore((s) => s.setScaleMode)
  const setMinMax = useViewerStore((s) => s.setMinMax)
  const applyAutoScale = useViewerStore((s) => s.applyAutoScale)
  const setColormap = useViewerStore((s) => s.setColormap)
  const setShowOverload = useViewerStore((s) => s.setShowOverload)
  const setShowBadPixels = useViewerStore((s) => s.setShowBadPixels)
  const setShowGaps = useViewerStore((s) => s.setShowGaps)

  const sliderMax = Math.max(500, Math.min(50000, Math.ceil((stats?.p995 ?? 200) * 10)))

  return (
    <div className="space-y-3 text-xs">
      {/* Scale mode */}
      <div>
        <label className="block text-[11px] text-slate-400 mb-1">Intensity Mapping</label>
        <div className="grid grid-cols-3 gap-1 bg-slate-950 p-0.5 rounded border border-slate-800">
          {SCALE_MODES.map((m) => (
            <button
              key={m.value}
              onClick={() => setScaleMode(m.value)}
              className={`py-1 rounded text-center font-medium transition-colors ${
                scaleMode === m.value
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Min / Max sliders + inputs */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-slate-400">Contrast Range (counts)</span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => applyAutoScale('p99')}
              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 text-[10px] flex items-center gap-0.5"
              title="Auto-scale to 99th percentile of valid pixels"
            >
              <Sparkles className="w-2.5 h-2.5" />
              99%
            </button>
            <button
              onClick={() => applyAutoScale('p995')}
              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 text-[10px] flex items-center gap-0.5"
              title="Auto-scale to 99.5th percentile of valid pixels"
            >
              <Sparkles className="w-2.5 h-2.5" />
              99.5%
            </button>
          </div>
        </div>

        {/* Min */}
        <div className="flex items-center gap-2">
          <span className="w-8 text-slate-400">Min</span>
          <input
            type="range"
            min={0}
            max={Math.max(100, Math.min(sliderMax, maxVal))}
            step={1}
            value={minVal}
            onChange={(e) => setMinMax(Number(e.target.value), Math.max(Number(e.target.value) + 1, maxVal))}
            className="flex-1 accent-sky-500 h-1.5"
          />
          <input
            type="number"
            value={minVal}
            onChange={(e) => setMinMax(Number(e.target.value) || 0, maxVal)}
            className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-right text-slate-200"
          />
        </div>

        {/* Max */}
        <div className="flex items-center gap-2">
          <span className="w-8 text-slate-400">Max</span>
          <input
            type="range"
            min={Math.max(1, minVal + 1)}
            max={sliderMax}
            step={1}
            value={Math.min(maxVal, sliderMax)}
            onChange={(e) => setMinMax(minVal, Number(e.target.value))}
            className="flex-1 accent-sky-500 h-1.5"
          />
          <input
            type="number"
            value={maxVal}
            onChange={(e) => setMinMax(minVal, Math.max(minVal + 1, Number(e.target.value) || 1))}
            className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-right text-slate-200"
          />
        </div>
      </div>

      {/* Colormap */}
      <div>
        <label className="block text-[11px] text-slate-400 mb-1">Colormap</label>
        <div className="grid grid-cols-2 gap-1.5">
          {COLORMAPS.map((cm) => (
            <button
              key={cm.value}
              onClick={() => setColormap(cm.value)}
              className={`p-1.5 rounded border text-left transition-colors ${
                colormap === cm.value
                  ? 'border-sky-500 bg-sky-950/40 text-sky-200'
                  : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
              }`}
            >
              <div className="text-[11px] font-medium mb-1">{cm.label}</div>
              <div className="h-2 w-full rounded-sm" style={{ background: cm.preview }} />
            </button>
          ))}
        </div>
      </div>

      {/* Mask & Overload Toggles */}
      <div className="space-y-1.5 pt-1 border-t border-slate-800">
        <label className="flex items-center justify-between cursor-pointer">
          <span className="flex items-center gap-1.5 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-sm bg-red-500 inline-block" />
            Overload Highlight
          </span>
          <input
            type="checkbox"
            checked={showOverload}
            onChange={(e) => setShowOverload(e.target.checked)}
            className="accent-red-500"
          />
        </label>

        <label className="flex items-center justify-between cursor-pointer">
          <span className="flex items-center gap-1.5 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500 inline-block" />
            Bad Pixels (-2)
          </span>
          <input
            type="checkbox"
            checked={showBadPixels}
            onChange={(e) => setShowBadPixels(e.target.checked)}
            className="accent-cyan-500"
          />
        </label>

        <label className="flex items-center justify-between cursor-pointer">
          <span className="flex items-center gap-1.5 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-sm bg-slate-400 inline-block" />
            Module Gaps (-1)
          </span>
          <input
            type="checkbox"
            checked={showGaps}
            onChange={(e) => setShowGaps(e.target.checked)}
            className="accent-sky-500"
          />
        </label>
      </div>
    </div>
  )
}
