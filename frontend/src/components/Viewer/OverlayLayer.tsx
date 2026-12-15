import React from 'react'
import { useViewerStore } from '../../store/useViewerStore'
import {
  dToRadiusPx,
  extractGeometry,
  STANDARD_ICE_RINGS_A,
} from '../../utils/crystallography'

interface OverlayLayerProps {
  svgRef: React.RefObject<SVGSVGElement>
}

export const OverlayLayer: React.FC<OverlayLayerProps> = ({ svgRef }) => {
  const viewportWidth = useViewerStore((s) => s.viewportWidth)
  const viewportHeight = useViewerStore((s) => s.viewportHeight)
  const origHeight = useViewerStore((s) => s.origHeight)
  const zoom = useViewerStore((s) => s.zoom)
  const panX = useViewerStore((s) => s.panX)
  const panY = useViewerStore((s) => s.panY)
  const flipY = useViewerStore((s) => s.flipY)

  const metadata = useViewerStore((s) => s.header?.metadata)
  const beamOffsetX = useViewerStore((s) => s.beamOffsetX)
  const beamOffsetY = useViewerStore((s) => s.beamOffsetY)
  const showResolutionRings = useViewerStore((s) => s.showResolutionRings)
  const showIceRings = useViewerStore((s) => s.showIceRings)
  const showBeamCenter = useViewerStore((s) => s.showBeamCenter)
  const resolutionRings = useViewerStore((s) => s.resolutionRings)

  const lineStart = useViewerStore((s) => s.lineStart)
  const lineEnd = useViewerStore((s) => s.lineEnd)
  const roiBox = useViewerStore((s) => s.roiBox)
  const cursor = useViewerStore((s) => s.cursor)

  const toScreenX = (x: number) => x * zoom + panX
  const toScreenY = (y: number) => (flipY ? origHeight - y : y) * zoom + panY

  const geom = extractGeometry(metadata, beamOffsetX, beamOffsetY)
  const cx = geom ? toScreenX(geom.beamX) : 0
  const cy = geom ? toScreenY(geom.beamY) : 0

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg
        ref={svgRef}
        width={viewportWidth}
        height={viewportHeight}
        viewBox={`0 0 ${viewportWidth} ${viewportHeight}`}
        className="w-full h-full"
      >
        {/* Resolution rings */}
        {geom &&
          showResolutionRings &&
          resolutionRings.map((dVal) => {
            const rPx = dToRadiusPx(dVal, geom)
            if (rPx === null) return null
            const sr = rPx * zoom
            if (sr < 8 || sr > 20000) return null
            const labelAngle = -Math.PI / 4
            const lx = cx + sr * Math.cos(labelAngle)
            const ly = cy + sr * Math.sin(labelAngle)
            return (
              <g key={`res-${dVal}`}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={sr}
                  fill="none"
                  stroke="#38bdf8"
                  strokeOpacity={0.7}
                  strokeWidth={1.2}
                />
                <text
                  x={lx + 4}
                  y={ly - 4}
                  fill="#38bdf8"
                  fontSize="11"
                  fontFamily="monospace"
                  fontWeight="600"
                  style={{ textShadow: '0 1px 3px rgba(0,0,0,0.9)' }}
                >
                  {dVal.toFixed(1)} Å
                </text>
              </g>
            )
          })}

        {/* Standard ice rings (dashed cyan/teal) */}
        {geom &&
          showIceRings &&
          STANDARD_ICE_RINGS_A.map((dIce) => {
            const rPx = dToRadiusPx(dIce, geom)
            if (rPx === null) return null
            const sr = rPx * zoom
            if (sr < 8 || sr > 20000) return null
            const labelAngle = (3 * Math.PI) / 4
            const lx = cx + sr * Math.cos(labelAngle)
            const ly = cy + sr * Math.sin(labelAngle)
            return (
              <g key={`ice-${dIce}`}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={sr}
                  fill="none"
                  stroke="#f59e0b"
                  strokeOpacity={0.75}
                  strokeWidth={1.1}
                  strokeDasharray="5 4"
                />
                <text
                  x={lx - 42}
                  y={ly + 12}
                  fill="#fbbf24"
                  fontSize="10"
                  fontFamily="monospace"
                  style={{ textShadow: '0 1px 3px rgba(0,0,0,0.9)' }}
                >
                  {dIce.toFixed(3)} Å
                </text>
              </g>
            )
          })}

        {/* Beam center crosshair */}
        {geom && showBeamCenter && (
          <g stroke="#22c55e" strokeWidth={1.4} strokeOpacity={0.9}>
            <line x1={cx - 12} y1={cy} x2={cx - 3} y2={cy} />
            <line x1={cx + 3} y1={cy} x2={cx + 12} y2={cy} />
            <line x1={cx} y1={cy - 12} x2={cx} y2={cy - 3} />
            <line x1={cx} y1={cy + 3} x2={cx} y2={cy + 12} />
            <circle cx={cx} cy={cy} r={2} fill="#22c55e" />
          </g>
        )}

        {/* Line profile segment */}
        {lineStart && lineEnd && (
          <g>
            <line
              x1={toScreenX(lineStart.x)}
              y1={toScreenY(lineStart.y)}
              x2={toScreenX(lineEnd.x)}
              y2={toScreenY(lineEnd.y)}
              stroke="#a855f7"
              strokeWidth={2}
            />
            <circle cx={toScreenX(lineStart.x)} cy={toScreenY(lineStart.y)} r={4} fill="#a855f7" />
            <circle cx={toScreenX(lineEnd.x)} cy={toScreenY(lineEnd.y)} r={4} fill="#c084fc" />
          </g>
        )}

        {/* ROI rectangle */}
        {roiBox && (() => {
          const sx1 = toScreenX(roiBox.x)
          const sx2 = toScreenX(roiBox.x + roiBox.w)
          const sy1 = toScreenY(roiBox.y)
          const sy2 = toScreenY(roiBox.y + roiBox.h)
          const rx = Math.min(sx1, sx2)
          const ry = Math.min(sy1, sy2)
          const rw = Math.abs(sx2 - sx1)
          const rh = Math.abs(sy2 - sy1)
          return (
            <rect
              x={rx}
              y={ry}
              width={rw}
              height={rh}
              fill="rgba(16, 185, 129, 0.14)"
              stroke="#10b981"
              strokeWidth={1.6}
              strokeDasharray="4 2"
            />
          )
        })()}
      </svg>

      {/* Bottom floating crystallography readout bar */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-slate-950/85 border border-slate-700/80 backdrop-blur-sm shadow-lg font-mono text-xs text-slate-200 flex items-center gap-3 whitespace-nowrap">
        {cursor ? (
          <>
            <span>
              <span className="text-slate-400">X:</span> {cursor.x}
            </span>
            <span className="text-slate-600">|</span>
            <span>
              <span className="text-slate-400">Y:</span> {cursor.y}
            </span>
            <span className="text-slate-600">|</span>
            <span>
              <span className="text-slate-400">I:</span>{' '}
              <span
                className={
                  cursor.value === -1
                    ? 'text-slate-400'
                    : cursor.value === -2
                      ? 'text-cyan-400'
                      : cursor.value !== null && cursor.value >= (metadata?.count_cutoff ?? 1048574)
                        ? 'text-red-400 font-semibold'
                        : 'text-emerald-300'
                }
              >
                {cursor.value === null
                  ? '--'
                  : cursor.value === -1
                    ? '-1 (Gap)'
                    : cursor.value === -2
                      ? '-2 (Bad)'
                      : cursor.value}
              </span>
            </span>
            <span className="text-slate-600">|</span>
            <span>
              <span className="text-slate-400">d:</span>{' '}
              <span className="text-sky-300">
                {cursor.d !== null ? `${cursor.d.toFixed(2)} Å` : '--'}
              </span>
            </span>
            <span className="text-slate-600">|</span>
            <span>
              <span className="text-slate-400">2θ:</span>{' '}
              {cursor.twoTheta !== null ? `${cursor.twoTheta.toFixed(2)}°` : '--'}
            </span>
          </>
        ) : (
          <span className="text-slate-400">Move cursor over detector to inspect (X, Y, I, d, 2θ)</span>
        )}
      </div>
    </div>
  )
}
