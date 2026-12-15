import React, { useEffect, useRef, useState } from 'react'
import { fetchFrameRoi } from '../../api/client'
import { useViewerStore } from '../../store/useViewerStore'
import { sampleColormapRGB } from '../../utils/colormaps'

const PATCH_SIZE = 15 // 15x15 centered on cursor
const HALF = Math.floor(PATCH_SIZE / 2)

export const Magnifier: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [showNumbers, setShowNumbers] = useState(true)
  const [exactPatch, setExactPatch] = useState<{
    cx: number
    cy: number
    x0: number
    y0: number
    w: number
    h: number
    data: number[]
  } | null>(null)

  const cursor = useViewerStore((s) => s.cursor)
  const currentPath = useViewerStore((s) => s.currentPath)
  const imageData = useViewerStore((s) => s.imageData)
  const imageWidth = useViewerStore((s) => s.imageWidth)
  const imageHeight = useViewerStore((s) => s.imageHeight)
  const origWidth = useViewerStore((s) => s.origWidth)
  const origHeight = useViewerStore((s) => s.origHeight)
  const binning = useViewerStore((s) => s.binning)
  const isSlabActive = useViewerStore((s) => s.isSlabActive)

  const minVal = useViewerStore((s) => s.minVal)
  const maxVal = useViewerStore((s) => s.maxVal)
  const scaleMode = useViewerStore((s) => s.scaleMode)
  const colormap = useViewerStore((s) => s.colormap)
  const showOverload = useViewerStore((s) => s.showOverload)
  const showBadPixels = useViewerStore((s) => s.showBadPixels)
  const showGaps = useViewerStore((s) => s.showGaps)
  const countCutoff = useViewerStore((s) => s.header?.metadata.count_cutoff ?? 1048574)

  // When binning === 2 and not slab, debounce a 1:1 ROI fetch so the magnifier shows exact raw int32 counts
  useEffect(() => {
    if (!cursor || !currentPath || binning === 1 || isSlabActive) {
      setExactPatch(null)
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const x0 = Math.max(0, Math.min(origWidth - PATCH_SIZE, cursor.x - HALF))
      const y0 = Math.max(0, Math.min(origHeight - PATCH_SIZE, cursor.y - HALF))
      fetchFrameRoi(currentPath, x0, y0, PATCH_SIZE, PATCH_SIZE, controller.signal)
        .then((res) => {
          setExactPatch({
            cx: cursor.x,
            cy: cursor.y,
            x0: res.x,
            y0: res.y,
            w: res.w,
            h: res.h,
            data: res.data,
          })
        })
        .catch(() => {
          // Ignore aborted requests
        })
    }, 60)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [cursor?.x, cursor?.y, currentPath, binning, isSlabActive, origWidth, origHeight])

  // Render 15x15 magnifier grid with optional raw pixel values
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const size = 255 // 15 cells x 17px
    const cell = size / PATCH_SIZE
    canvas.width = size
    canvas.height = size

    ctx.fillStyle = '#020617'
    ctx.fillRect(0, 0, size, size)

    if (!cursor || !imageData || imageWidth <= 0 || imageHeight <= 0) {
      ctx.fillStyle = '#64748b'
      ctx.font = '11px monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('Hover detector to magnify', size / 2, size / 2)
      return
    }

    const useExact =
      exactPatch &&
      Math.abs(exactPatch.cx - cursor.x) <= 2 &&
      Math.abs(exactPatch.cy - cursor.y) <= 2

    const mapValueToColor = (val: number): { fill: string; isLight: boolean } => {
      if (val < -1.5) {
        if (showBadPixels) return { fill: '#00bcd4', isLight: true }
        return colormap === 'inv_gray'
          ? { fill: '#e2e8f0', isLight: true }
          : { fill: '#1e293b', isLight: false }
      }
      if (val < -0.5) {
        if (showGaps) {
          return colormap === 'inv_gray'
            ? { fill: '#e2e8f0', isLight: true }
            : { fill: '#1e293b', isLight: false }
        }
        const [r, g, b] = sampleColormapRGB(colormap, 0)
        return { fill: `rgb(${r},${g},${b})`, isLight: 0.299 * r + 0.587 * g + 0.114 * b > 140 }
      }
      if (showOverload && val >= countCutoff) {
        return { fill: '#ef4444', isLight: false }
      }

      const span = Math.max(maxVal - minVal, 1e-5)
      let t = 0
      if (scaleMode === 'linear') {
        t = (val - minVal) / span
      } else if (scaleMode === 'log') {
        t = Math.log(Math.max(val - minVal, 0) + 1) / Math.log(Math.max(maxVal - minVal, 1) + 1)
      } else {
        t = Math.sqrt(Math.max(val - minVal, 0)) / Math.sqrt(span)
      }
      t = Math.max(0, Math.min(1, t))
      const [r, g, b] = sampleColormapRGB(colormap, t)
      const lum = 0.299 * r + 0.587 * g + 0.114 * b
      return { fill: `rgb(${r},${g},${b})`, isLight: lum > 140 }
    }

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    for (let dy = -HALF; dy <= HALF; dy++) {
      for (let dx = -HALF; dx <= HALF; dx++) {
        const px = cursor.x + dx
        const py = cursor.y + dy
        const gx = (dx + HALF) * cell
        const gy = (dy + HALF) * cell

        if (px < 0 || px >= origWidth || py < 0 || py >= origHeight) {
          ctx.fillStyle = '#0f172a'
          ctx.fillRect(gx, gy, cell, cell)
          continue
        }

        let val: number
        if (
          useExact &&
          px >= exactPatch.x0 &&
          px < exactPatch.x0 + exactPatch.w &&
          py >= exactPatch.y0 &&
          py < exactPatch.y0 + exactPatch.h
        ) {
          val = exactPatch.data[(py - exactPatch.y0) * exactPatch.w + (px - exactPatch.x0)]
        } else {
          const tx = Math.min(imageWidth - 1, Math.floor(px / binning))
          const ty = Math.min(imageHeight - 1, Math.floor(py / binning))
          val = imageData[ty * imageWidth + tx]
        }

        const { fill, isLight } = mapValueToColor(val)
        ctx.fillStyle = fill
        ctx.fillRect(gx, gy, cell, cell)

        if (showNumbers) {
          ctx.strokeStyle = 'rgba(148,163,184,0.22)'
          ctx.lineWidth = 0.5
          ctx.strokeRect(gx, gy, cell, cell)

          const label =
            val >= 10000
              ? `${Math.round(val / 1000)}k`
              : val >= 1000
                ? `${(val / 1000).toFixed(1)}k`
                : String(val)
          ctx.fillStyle = isLight ? '#0f172a' : '#f8fafc'
          ctx.font = label.length >= 4 ? '6.5px monospace' : '7.5px monospace'
          ctx.fillText(label, gx + cell * 0.5, gy + cell * 0.52)
        }
      }
    }

    // Highlight center pixel cell
    ctx.strokeStyle = '#38bdf8'
    ctx.lineWidth = 1.6
    ctx.strokeRect(HALF * cell + 0.5, HALF * cell + 0.5, cell - 1, cell - 1)
  }, [
    cursor,
    exactPatch,
    imageData,
    imageWidth,
    imageHeight,
    origWidth,
    origHeight,
    binning,
    minVal,
    maxVal,
    scaleMode,
    colormap,
    showOverload,
    showBadPixels,
    showGaps,
    countCutoff,
    showNumbers,
  ])

  const centerExactVal = (() => {
    if (!cursor) return null
    if (
      exactPatch &&
      cursor.x >= exactPatch.x0 &&
      cursor.x < exactPatch.x0 + exactPatch.w &&
      cursor.y >= exactPatch.y0 &&
      cursor.y < exactPatch.y0 + exactPatch.h
    ) {
      return exactPatch.data[(cursor.y - exactPatch.y0) * exactPatch.w + (cursor.x - exactPatch.x0)]
    }
    return cursor.value
  })()

  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-slate-400">
          15×15 Pixel Grid{' '}
          {binning === 1 || exactPatch ? (
            <span className="text-emerald-400">(1:1 raw)</span>
          ) : (
            <span className="text-slate-500">(2x2)</span>
          )}
        </span>
        <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={showNumbers}
            onChange={(e) => setShowNumbers(e.target.checked)}
            className="accent-sky-500"
          />
          Values
        </label>
      </div>

      <div className="flex justify-center">
        <canvas
          ref={canvasRef}
          className="rounded border border-slate-700 bg-slate-950"
          style={{ width: 255, height: 255 }}
        />
      </div>

      {cursor && (
        <div className="flex items-center justify-between font-mono text-[11px] bg-slate-950/80 border border-slate-800 rounded px-2 py-1 text-slate-300">
          <span>
            ({cursor.x}, {cursor.y})
          </span>
          <span>
            I = <strong className="text-sky-300">{centerExactVal ?? '--'}</strong>
          </span>
        </div>
      )}
    </div>
  )
}
