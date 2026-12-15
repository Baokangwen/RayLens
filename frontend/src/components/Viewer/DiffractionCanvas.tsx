import React, { useCallback, useEffect, useRef } from 'react'
import { useViewerStore } from '../../store/useViewerStore'
import { getColormapLUT } from '../../utils/colormaps'
import { extractGeometry, pixelToCrystallography } from '../../utils/crystallography'
import { FRAGMENT_SHADER_SOURCE, VERTEX_SHADER_SOURCE } from './shaders'

interface DiffractionCanvasProps {
  canvasRef: React.RefObject<HTMLCanvasElement>
  onRequestFullRes: (path: string) => void
  onRoiCommit?: (box: { x: number; y: number; w: number; h: number }) => void
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Failed to create WebGL2 shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error'
    gl.deleteShader(shader)
    throw new Error(info)
  }
  return shader
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE)
  const program = gl.createProgram()
  if (!program) throw new Error('Failed to create WebGL2 program')
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) || 'Unknown program link error'
    gl.deleteProgram(program)
    throw new Error(info)
  }
  return program
}

interface GLResources {
  gl: WebGL2RenderingContext
  program: WebGLProgram
  vao: WebGLVertexArrayObject
  dataTex: WebGLTexture
  lutTex: WebGLTexture
  uniforms: Record<string, WebGLUniformLocation | null>
  floatBuf: Float32Array | null
}

export const DiffractionCanvas: React.FC<DiffractionCanvasProps> = ({
  canvasRef,
  onRequestFullRes,
  onRoiCommit,
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const glRef = useRef<GLResources | null>(null)
  const dragRef = useRef<{
    mode: 'pan' | 'line' | 'roi' | null
    startX: number
    startY: number
    startPanX: number
    startPanY: number
    startDetX: number
    startDetY: number
  }>({
    mode: null,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    startDetX: 0,
    startDetY: 0,
  })
  const fullResTimerRef = useRef<number | null>(null)
  const hasAutoFittedRef = useRef(false)

  const imageData = useViewerStore((s) => s.imageData)
  const imageWidth = useViewerStore((s) => s.imageWidth)
  const imageHeight = useViewerStore((s) => s.imageHeight)
  const origWidth = useViewerStore((s) => s.origWidth)
  const origHeight = useViewerStore((s) => s.origHeight)
  const binning = useViewerStore((s) => s.binning)
  const currentPath = useViewerStore((s) => s.currentPath)
  const loadingFull = useViewerStore((s) => s.loadingFull)
  const isSlabActive = useViewerStore((s) => s.isSlabActive)

  const scaleMode = useViewerStore((s) => s.scaleMode)
  const minVal = useViewerStore((s) => s.minVal)
  const maxVal = useViewerStore((s) => s.maxVal)
  const colormap = useViewerStore((s) => s.colormap)
  const showOverload = useViewerStore((s) => s.showOverload)
  const showBadPixels = useViewerStore((s) => s.showBadPixels)
  const showGaps = useViewerStore((s) => s.showGaps)
  const flipY = useViewerStore((s) => s.flipY)
  const countCutoff = useViewerStore((s) => s.header?.metadata.count_cutoff ?? 1048574)

  const zoom = useViewerStore((s) => s.zoom)
  const panX = useViewerStore((s) => s.panX)
  const panY = useViewerStore((s) => s.panY)
  const viewportWidth = useViewerStore((s) => s.viewportWidth)
  const viewportHeight = useViewerStore((s) => s.viewportHeight)
  const toolMode = useViewerStore((s) => s.toolMode)

  const setTransform = useViewerStore((s) => s.setTransform)
  const setViewportSize = useViewerStore((s) => s.setViewportSize)
  const fitToViewport = useViewerStore((s) => s.fitToViewport)
  const setCursor = useViewerStore((s) => s.setCursor)
  const setLine = useViewerStore((s) => s.setLine)
  const setRoiBox = useViewerStore((s) => s.setRoiBox)

  // Initialize WebGL2 context once
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const gl = canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    })
    if (!gl) {
      useViewerStore.getState().setError('WebGL2 is not supported in this browser.')
      return
    }

    const program = createProgram(gl)
    const vao = gl.createVertexArray()!
    gl.bindVertexArray(vao)

    const quadBuf = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]),
      gl.STATIC_DRAW,
    )
    const posLoc = gl.getAttribLocation(program, 'a_pos')
    gl.enableVertexAttribArray(posLoc)
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0)
    gl.bindVertexArray(null)

    const dataTex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, dataTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    const lutTex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, lutTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    const uniformNames = [
      'u_origSize',
      'u_texCoverage',
      'u_viewportSize',
      'u_pan',
      'u_zoom',
      'u_flipY',
      'u_dataTex',
      'u_lutTex',
      'u_min',
      'u_max',
      'u_scaleMode',
      'u_countCutoff',
      'u_showOverload',
      'u_showBadPixels',
      'u_showGaps',
      'u_gapColor',
    ]
    const uniforms: Record<string, WebGLUniformLocation | null> = {}
    for (const name of uniformNames) {
      uniforms[name] = gl.getUniformLocation(program, name)
    }

    glRef.current = { gl, program, vao, dataTex, lutTex, uniforms, floatBuf: null }

    return () => {
      gl.deleteTexture(dataTex)
      gl.deleteTexture(lutTex)
      gl.deleteBuffer(quadBuf)
      gl.deleteVertexArray(vao)
      gl.deleteProgram(program)
      glRef.current = null
    }
  }, [canvasRef])

  // ResizeObserver to track viewport size
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const updateSize = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize(Math.floor(rect.width), Math.floor(rect.height))
      }
    }
    updateSize()
    const obs = new ResizeObserver(updateSize)
    obs.observe(el)
    return () => obs.disconnect()
  }, [setViewportSize])

  // Auto-fit once when first frame & valid viewport are ready
  useEffect(() => {
    if (imageData && viewportWidth > 50 && viewportHeight > 50 && !hasAutoFittedRef.current) {
      hasAutoFittedRef.current = true
      fitToViewport()
    }
  }, [imageData, viewportWidth, viewportHeight, fitToViewport])

  // Upload R32F data texture whenever imageData changes
  useEffect(() => {
    const res = glRef.current
    if (!res || !imageData || imageWidth <= 0 || imageHeight <= 0) return
    const { gl, dataTex } = res

    if (!res.floatBuf || res.floatBuf.length !== imageData.length) {
      res.floatBuf = new Float32Array(imageData.length)
    }
    res.floatBuf.set(imageData)

    gl.bindTexture(gl.TEXTURE_2D, dataTex)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R32F,
      imageWidth,
      imageHeight,
      0,
      gl.RED,
      gl.FLOAT,
      res.floatBuf,
    )
  }, [imageData, imageWidth, imageHeight])

  // Upload 256x1 LUT texture whenever colormap changes
  useEffect(() => {
    const res = glRef.current
    if (!res) return
    const { gl, lutTex } = res
    const lut = getColormapLUT(colormap)
    gl.bindTexture(gl.TEXTURE_2D, lutTex)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut)
  }, [colormap])

  // Render frame on any visual state change
  const render = useCallback(() => {
    const res = glRef.current
    const canvas = canvasRef.current
    if (!res || !canvas) return
    const { gl, program, vao, dataTex, lutTex, uniforms } = res

    const dpr = window.devicePixelRatio || 1
    const targetW = Math.max(1, Math.floor(viewportWidth * dpr))
    const targetH = Math.max(1, Math.floor(viewportHeight * dpr))
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }

    gl.viewport(0, 0, targetW, targetH)
    gl.clearColor(0.012, 0.027, 0.071, 1.0) // slate-950
    gl.clear(gl.COLOR_BUFFER_BIT)

    if (!imageData || imageWidth <= 0 || imageHeight <= 0) return

    gl.useProgram(program)
    gl.bindVertexArray(vao)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, dataTex)
    gl.uniform1i(uniforms.u_dataTex, 0)

    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, lutTex)
    gl.uniform1i(uniforms.u_lutTex, 1)

    gl.uniform2f(uniforms.u_origSize, origWidth, origHeight)
    gl.uniform2f(uniforms.u_texCoverage, imageWidth * binning, imageHeight * binning)
    gl.uniform2f(uniforms.u_viewportSize, viewportWidth, viewportHeight)
    gl.uniform2f(uniforms.u_pan, panX, panY)
    gl.uniform1f(uniforms.u_zoom, zoom)
    gl.uniform1f(uniforms.u_flipY, flipY ? 1.0 : 0.0)

    gl.uniform1f(uniforms.u_min, minVal)
    gl.uniform1f(uniforms.u_max, maxVal)
    const scaleInt = scaleMode === 'linear' ? 0 : scaleMode === 'log' ? 1 : 2
    gl.uniform1i(uniforms.u_scaleMode, scaleInt)
    gl.uniform1f(uniforms.u_countCutoff, countCutoff)
    gl.uniform1i(uniforms.u_showOverload, showOverload ? 1 : 0)
    gl.uniform1i(uniforms.u_showBadPixels, showBadPixels ? 1 : 0)
    gl.uniform1i(uniforms.u_showGaps, showGaps ? 1 : 0)

    if (colormap === 'inv_gray') {
      // #e2e8f0 light gray on white background
      gl.uniform3f(uniforms.u_gapColor, 226 / 255, 232 / 255, 240 / 255)
    } else {
      // #1e293b dark slate on dark background
      gl.uniform3f(uniforms.u_gapColor, 30 / 255, 41 / 255, 59 / 255)
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.bindVertexArray(null)
  }, [
    canvasRef,
    imageData,
    imageWidth,
    imageHeight,
    origWidth,
    origHeight,
    binning,
    viewportWidth,
    viewportHeight,
    panX,
    panY,
    zoom,
    flipY,
    minVal,
    maxVal,
    scaleMode,
    countCutoff,
    showOverload,
    showBadPixels,
    showGaps,
    colormap,
  ])

  useEffect(() => {
    const rafId = requestAnimationFrame(render)
    return () => cancelAnimationFrame(rafId)
  }, [render])

  // Auto-LOD upgrade: when zoom >= 2.5 and currently binning=2, request full 1:1 data
  useEffect(() => {
    if (zoom >= 2.5 && binning === 2 && !loadingFull && !isSlabActive && currentPath) {
      if (fullResTimerRef.current) window.clearTimeout(fullResTimerRef.current)
      fullResTimerRef.current = window.setTimeout(() => {
        const st = useViewerStore.getState()
        if (st.zoom >= 2.5 && st.binning === 2 && !st.loadingFull && !st.isSlabActive && st.currentPath) {
          onRequestFullRes(st.currentPath)
        }
      }, 120)
    }
    return () => {
      if (fullResTimerRef.current) {
        window.clearTimeout(fullResTimerRef.current)
        fullResTimerRef.current = null
      }
    }
  }, [zoom, binning, loadingFull, isSlabActive, currentPath, onRequestFullRes])

  // Helper: convert client coordinates to detector pixel coordinates
  const clientToDetector = useCallback((clientX: number, clientY: number) => {
    const el = containerRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    const sx = clientX - rect.left
    const sy = clientY - rect.top
    const st = useViewerStore.getState()
    const detX = (sx - st.panX) / st.zoom
    const detY = st.flipY
      ? st.origHeight - (sy - st.panY) / st.zoom
      : (sy - st.panY) / st.zoom
    return { sx, sy, detX, detY }
  }, [])

  // Non-passive wheel zoom centered at cursor (prevents passive event listener error)
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const sx = e.clientX - rect.left
      const sy = e.clientY - rect.top

      const st = useViewerStore.getState()
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18
      const newZoom = Math.max(0.05, Math.min(40, st.zoom * factor))
      const ratio = newZoom / st.zoom
      const newPanX = sx - (sx - st.panX) * ratio
      const newPanY = sy - (sy - st.panY) * ratio
      setTransform(newZoom, newPanX, newPanY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setTransform])

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const coords = clientToDetector(e.clientX, e.clientY)
      if (!coords) return
      const st = useViewerStore.getState()

      // Middle-click always pans
      if (e.button === 1 || (e.button === 0 && st.toolMode === 'pan')) {
        dragRef.current = {
          mode: 'pan',
          startX: e.clientX,
          startY: e.clientY,
          startPanX: st.panX,
          startPanY: st.panY,
          startDetX: coords.detX,
          startDetY: coords.detY,
        }
      } else if (e.button === 0 && st.toolMode === 'line') {
        dragRef.current = {
          mode: 'line',
          startX: e.clientX,
          startY: e.clientY,
          startPanX: st.panX,
          startPanY: st.panY,
          startDetX: coords.detX,
          startDetY: coords.detY,
        }
        setLine({ x: coords.detX, y: coords.detY }, { x: coords.detX, y: coords.detY })
      } else if (e.button === 0 && st.toolMode === 'roi') {
        dragRef.current = {
          mode: 'roi',
          startX: e.clientX,
          startY: e.clientY,
          startPanX: st.panX,
          startPanY: st.panY,
          startDetX: coords.detX,
          startDetY: coords.detY,
        }
        setRoiBox({
          x: Math.floor(coords.detX),
          y: Math.floor(coords.detY),
          w: 1,
          h: 1,
        })
      }
    },
    [clientToDetector, setLine, setRoiBox],
  )

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const coords = clientToDetector(e.clientX, e.clientY)
      if (!coords) return
      const st = useViewerStore.getState()

      // Handle active drag
      const drag = dragRef.current
      if (drag.mode === 'pan') {
        const dx = e.clientX - drag.startX
        const dy = e.clientY - drag.startY
        setTransform(st.zoom, drag.startPanX + dx, drag.startPanY + dy)
      } else if (drag.mode === 'line') {
        setLine({ x: drag.startDetX, y: drag.startDetY }, { x: coords.detX, y: coords.detY })
      } else if (drag.mode === 'roi') {
        const x0 = Math.max(0, Math.min(drag.startDetX, coords.detX))
        const y0 = Math.max(0, Math.min(drag.startDetY, coords.detY))
        const x1 = Math.min(st.origWidth, Math.max(drag.startDetX, coords.detX))
        const y1 = Math.min(st.origHeight, Math.max(drag.startDetY, coords.detY))
        setRoiBox({
          x: Math.floor(x0),
          y: Math.floor(y0),
          w: Math.max(1, Math.round(x1 - x0)),
          h: Math.max(1, Math.round(y1 - y0)),
        })
      }

      // Update live cursor crystallography readout
      const ix = Math.floor(coords.detX)
      const iy = Math.floor(coords.detY)
      if (ix >= 0 && ix < st.origWidth && iy >= 0 && iy < st.origHeight) {
        let value: number | null = null
        if (st.imageData && st.imageWidth > 0 && st.imageHeight > 0) {
          const tx = Math.min(st.imageWidth - 1, Math.floor(ix / st.binning))
          const ty = Math.min(st.imageHeight - 1, Math.floor(iy / st.binning))
          value = st.imageData[ty * st.imageWidth + tx]
        }
        const geom = extractGeometry(st.header?.metadata, st.beamOffsetX, st.beamOffsetY)
        const { d, twoTheta } = pixelToCrystallography(coords.detX, coords.detY, geom)
        setCursor({ x: ix, y: iy, value, d, twoTheta })
      } else {
        setCursor(null)
      }
    },
    [clientToDetector, setCursor, setLine, setRoiBox, setTransform],
  )

  const finishDrag = useCallback(() => {
    const drag = dragRef.current
    if (drag.mode === 'roi' && onRoiCommit) {
      const box = useViewerStore.getState().roiBox
      if (box && box.w >= 2 && box.h >= 2) {
        onRoiCommit(box)
      }
    }
    drag.mode = null
  }, [onRoiCommit])

  const cursorClass =
    toolMode === 'pan'
      ? 'cursor-grab active:cursor-grabbing'
      : 'cursor-crosshair'

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden bg-slate-950 ${cursorClass}`}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={finishDrag}
      onMouseLeave={() => {
        finishDrag()
        setCursor(null)
      }}
      onDoubleClick={fitToViewport}
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
        style={{ width: '100%', height: '100%' }}
      />
    </div>
  )
}
