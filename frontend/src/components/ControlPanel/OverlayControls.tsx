import React from 'react'
import { Layers, RotateCcw } from 'lucide-react'
import { useViewerStore } from '../../store/useViewerStore'

interface OverlayControlsProps {
  onApplySlab: () => void
  onResetSlab: () => void
}

export const OverlayControls: React.FC<OverlayControlsProps> = ({
  onApplySlab,
  onResetSlab,
}) => {
  const showResolutionRings = useViewerStore((s) => s.showResolutionRings)
  const showIceRings = useViewerStore((s) => s.showIceRings)
  const showBeamCenter = useViewerStore((s) => s.showBeamCenter)
  const flipY = useViewerStore((s) => s.flipY)
  const beamOffsetX = useViewerStore((s) => s.beamOffsetX)
  const beamOffsetY = useViewerStore((s) => s.beamOffsetY)
  const metadata = useViewerStore((s) => s.header?.metadata)

  const slabCount = useViewerStore((s) => s.slabCount)
  const slabOp = useViewerStore((s) => s.slabOp)
  const isSlabActive = useViewerStore((s) => s.isSlabActive)
  const files = useViewerStore((s) => s.files)
  const loading = useViewerStore((s) => s.loading)

  const setShowResolutionRings = useViewerStore((s) => s.setShowResolutionRings)
  const setShowIceRings = useViewerStore((s) => s.setShowIceRings)
  const setShowBeamCenter = useViewerStore((s) => s.setShowBeamCenter)
  const setFlipY = useViewerStore((s) => s.setFlipY)
  const setBeamOffset = useViewerStore((s) => s.setBeamOffset)
  const setSlabCount = useViewerStore((s) => s.setSlabCount)
  const setSlabOp = useViewerStore((s) => s.setSlabOp)

  const effBeamX = metadata?.beam_x != null ? (metadata.beam_x + beamOffsetX).toFixed(1) : '--'
  const effBeamY = metadata?.beam_y != null ? (metadata.beam_y + beamOffsetY).toFixed(1) : '--'

  return (
    <div className="space-y-3 text-xs">
      {/* Overlay toggles */}
      <div className="space-y-1.5">
        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-slate-300">Resolution Rings (Å)</span>
          <input
            type="checkbox"
            checked={showResolutionRings}
            onChange={(e) => setShowResolutionRings(e.target.checked)}
            className="accent-sky-500"
          />
        </label>

        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-slate-300">Ice Rings (Dashed)</span>
          <input
            type="checkbox"
            checked={showIceRings}
            onChange={(e) => setShowIceRings(e.target.checked)}
            className="accent-amber-500"
          />
        </label>

        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-slate-300">Beam Center Crosshair</span>
          <input
            type="checkbox"
            checked={showBeamCenter}
            onChange={(e) => setShowBeamCenter(e.target.checked)}
            className="accent-emerald-500"
          />
        </label>

        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-slate-300">Flip Y Axis</span>
          <input
            type="checkbox"
            checked={flipY}
            onChange={(e) => setFlipY(e.target.checked)}
            className="accent-sky-500"
          />
        </label>
      </div>

      {/* Beam center fine-tuning */}
      <div className="pt-2 border-t border-slate-800 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-slate-400">Beam Center Offset (px)</span>
          {(beamOffsetX !== 0 || beamOffsetY !== 0) && (
            <button
              onClick={() => setBeamOffset(0, 0)}
              className="text-[10px] text-sky-400 hover:text-sky-300 flex items-center gap-0.5"
            >
              <RotateCcw className="w-2.5 h-2.5" /> Reset
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center gap-1.5">
            <span className="text-slate-400">ΔX</span>
            <input
              type="number"
              step={0.5}
              value={beamOffsetX}
              onChange={(e) => setBeamOffset(Number(e.target.value) || 0, beamOffsetY)}
              className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-right text-slate-200"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span className="text-slate-400">ΔY</span>
            <input
              type="number"
              step={0.5}
              value={beamOffsetY}
              onChange={(e) => setBeamOffset(beamOffsetX, Number(e.target.value) || 0)}
              className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-right text-slate-200"
            />
          </label>
        </div>
        <div className="text-[11px] font-mono text-slate-400">
          Active Center: ({effBeamX}, {effBeamY})
        </div>
      </div>

      {/* Multi-frame Slab projection */}
      <div className="pt-2 border-t border-slate-800 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
          <Layers className="w-3.5 h-3.5 text-purple-400" />
          Multi-Frame Slab Projection
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">Frames (N)</label>
            <select
              value={slabCount}
              onChange={(e) => setSlabCount(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-slate-200"
            >
              <option value={3}>3 frames</option>
              <option value={5}>5 frames</option>
              <option value={10}>10 frames</option>
              <option value={20}>20 frames</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">Operation</label>
            <div className="grid grid-cols-2 gap-1 bg-slate-950 p-0.5 rounded border border-slate-700">
              <button
                onClick={() => setSlabOp('max')}
                className={`py-0.5 rounded text-[11px] ${
                  slabOp === 'max' ? 'bg-purple-600 text-white' : 'text-slate-400'
                }`}
              >
                Max
              </button>
              <button
                onClick={() => setSlabOp('sum')}
                className={`py-0.5 rounded text-[11px] ${
                  slabOp === 'sum' ? 'bg-purple-600 text-white' : 'text-slate-400'
                }`}
              >
                Sum
              </button>
            </div>
          </div>
        </div>

        <div className="flex gap-1.5">
          <button
            disabled={files.length < 2 || loading}
            onClick={onApplySlab}
            className="flex-1 py-1.5 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white font-medium"
          >
            Apply Slab
          </button>
          {isSlabActive && (
            <button
              onClick={onResetSlab}
              className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              Restore
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
