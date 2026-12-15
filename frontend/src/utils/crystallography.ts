import type { FrameMetadata } from '../types'

export const STANDARD_ICE_RINGS_A = [
  3.897, 3.669, 3.441, 2.671, 2.249, 2.072, 1.948, 1.918, 1.883,
] as const

export const DEFAULT_RESOLUTION_RINGS_A = [8.0, 5.0, 3.5, 2.5, 2.0, 1.6, 1.4] as const

export const DEFAULT_PIXEL_SIZE_M = 0.000172

export interface DetectorGeometry {
  beamX: number
  beamY: number
  pixelSizeX: number
  pixelSizeY: number
  distance: number
  wavelength: number
}

export function extractGeometry(
  metadata: FrameMetadata | null | undefined,
  beamOffsetX: number = 0,
  beamOffsetY: number = 0,
): DetectorGeometry | null {
  if (!metadata) return null
  const { beam_x, beam_y, detector_distance, wavelength } = metadata
  if (
    beam_x == null ||
    beam_y == null ||
    detector_distance == null ||
    wavelength == null ||
    detector_distance <= 0 ||
    wavelength <= 0
  ) {
    return null
  }
  return {
    beamX: beam_x + beamOffsetX,
    beamY: beam_y + beamOffsetY,
    pixelSizeX: metadata.pixel_size_x ?? DEFAULT_PIXEL_SIZE_M,
    pixelSizeY: metadata.pixel_size_y ?? DEFAULT_PIXEL_SIZE_M,
    distance: detector_distance,
    wavelength,
  }
}

/**
 * Compute scattering angle 2theta (degrees) and resolution d (Angstroms)
 * at detector pixel (x, y).
 */
export function pixelToCrystallography(
  x: number,
  y: number,
  geom: DetectorGeometry | null,
): { d: number | null; twoTheta: number | null } {
  if (!geom) return { d: null, twoTheta: null }

  const dx = (x - geom.beamX) * geom.pixelSizeX
  const dy = (y - geom.beamY) * geom.pixelSizeY
  const r = Math.hypot(dx, dy)

  if (r < 1e-12) {
    return { d: null, twoTheta: 0 }
  }

  const twoThetaRad = Math.atan(r / geom.distance)
  const thetaRad = twoThetaRad * 0.5
  const sinTheta = Math.sin(thetaRad)
  const d = sinTheta > 1e-9 ? geom.wavelength / (2 * sinTheta) : null
  const twoThetaDeg = (twoThetaRad * 180) / Math.PI

  return { d, twoTheta: twoThetaDeg }
}

/**
 * Invert resolution d (Angstroms) to ring radius in pixels.
 * Returns null if lambda / (2d) >= 1 (beyond physical scattering limit).
 */
export function dToRadiusPx(dAngstrom: number, geom: DetectorGeometry | null): number | null {
  if (!geom || dAngstrom <= 0) return null
  const sinTheta = geom.wavelength / (2 * dAngstrom)
  if (sinTheta >= 1.0) return null
  const theta = Math.asin(sinTheta)
  const twoTheta = 2 * theta
  if (twoTheta >= Math.PI / 2 - 1e-4) return null
  const rMeters = geom.distance * Math.tan(twoTheta)
  const p = (geom.pixelSizeX + geom.pixelSizeY) * 0.5
  return rMeters / p
}
