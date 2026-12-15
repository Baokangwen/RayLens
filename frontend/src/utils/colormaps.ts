import type { ColormapName } from '../types'

interface ColorStop {
  t: number
  r: number
  g: number
  b: number
}

const VIRIDIS_STOPS: ColorStop[] = [
  { t: 0.0, r: 68, g: 1, b: 84 },
  { t: 0.25, r: 59, g: 82, b: 139 },
  { t: 0.5, r: 33, g: 145, b: 140 },
  { t: 0.75, r: 94, g: 201, b: 98 },
  { t: 1.0, r: 253, g: 231, b: 37 },
]

const INFERNO_STOPS: ColorStop[] = [
  { t: 0.0, r: 0, g: 0, b: 4 },
  { t: 0.2, r: 66, g: 10, b: 104 },
  { t: 0.4, r: 147, g: 38, b: 103 },
  { t: 0.6, r: 221, g: 81, b: 58 },
  { t: 0.8, r: 252, g: 165, b: 10 },
  { t: 1.0, r: 252, g: 255, b: 164 },
]

function interpolateStops(stops: ColorStop[], t: number): [number, number, number] {
  if (t <= stops[0].t) return [stops[0].r, stops[0].g, stops[0].b]
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]
    const b = stops[i + 1]
    if (t >= a.t && t <= b.t) {
      const f = (t - a.t) / Math.max(b.t - a.t, 1e-6)
      return [
        Math.round(a.r + (b.r - a.r) * f),
        Math.round(a.g + (b.g - a.g) * f),
        Math.round(a.b + (b.b - a.b) * f),
      ]
    }
  }
  const last = stops[stops.length - 1]
  return [last.r, last.g, last.b]
}

const lutCache = new Map<ColormapName, Uint8Array>()

/** Generate a 256x1 RGBA Uint8Array lookup table for WebGL2 1D colormap sampling. */
export function getColormapLUT(name: ColormapName): Uint8Array {
  const cached = lutCache.get(name)
  if (cached) return cached

  const lut = new Uint8Array(256 * 4)
  for (let i = 0; i < 256; i++) {
    const t = i / 255
    let r = 0
    let g = 0
    let b = 0

    if (name === 'inv_gray') {
      const v = Math.round((1 - t) * 255)
      r = v
      g = v
      b = v
    } else if (name === 'gray') {
      const v = Math.round(t * 255)
      r = v
      g = v
      b = v
    } else if (name === 'viridis') {
      ;[r, g, b] = interpolateStops(VIRIDIS_STOPS, t)
    } else if (name === 'inferno') {
      ;[r, g, b] = interpolateStops(INFERNO_STOPS, t)
    }

    lut[i * 4] = r
    lut[i * 4 + 1] = g
    lut[i * 4 + 2] = b
    lut[i * 4 + 3] = 255
  }

  lutCache.set(name, lut)
  return lut
}

/** Sample RGB color for CPU-side rendering (e.g. Magnifier). */
export function sampleColormapRGB(name: ColormapName, t: number): [number, number, number] {
  const lut = getColormapLUT(name)
  const idx = Math.max(0, Math.min(255, Math.round(t * 255)))
  return [lut[idx * 4], lut[idx * 4 + 1], lut[idx * 4 + 2]]
}
