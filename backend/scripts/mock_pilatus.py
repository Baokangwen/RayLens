"""
Mock Dectris Pilatus 6M CBF generator for RayLens development and testing.

Generates realistic 2527 x 2463 int32 miniCBF files with:
- Poisson background + central diffuse water ring
- 500+ Bragg diffraction spots (2D Gaussian, slowly rotating per frame)
- Faint ice rings at 3.669 A and 2.249 A
- 3-5 deliberate overload pixels (1048575 >= Count_cutoff 1048574)
- Accurate Pilatus 6M module gaps (-1): 5 cols x 12 rows (487x195, vgap=7, hgap=17)
- 200 random bad pixels (-2)
- Standard miniCBF header
"""

from __future__ import annotations

import argparse
import math
import os
import sys
import time
from pathlib import Path

import fabio
import numpy as np

WIDTH = 2463
HEIGHT = 2527
MODULE_W = 487
MODULE_H = 195
VGAP = 7
HGAP = 17
N_COLS = 5
N_ROWS = 12

PIXEL_SIZE = 172e-6  # meters
WAVELENGTH = 0.97918  # Angstroms
DETECTOR_DISTANCE = 0.25000  # meters
BEAM_X = 1231.50
BEAM_Y = 1263.20
COUNT_CUTOFF = 1048574
ICE_RINGS_A = (3.669, 2.249)


def build_pilatus6m_gap_mask() -> np.ndarray:
    """Return boolean mask (True = module gap, -1) of shape (HEIGHT, WIDTH)."""
    mask = np.zeros((HEIGHT, WIDTH), dtype=bool)
    # Vertical gaps between 5 columns
    for c in range(1, N_COLS):
        x0 = c * MODULE_W + (c - 1) * VGAP
        mask[:, x0 : x0 + VGAP] = True
    # Horizontal gaps between 12 rows
    for r in range(1, N_ROWS):
        y0 = r * MODULE_H + (r - 1) * HGAP
        mask[y0 : y0 + HGAP, :] = True
    return mask


def d_to_radius_px(d_angstrom: float) -> float:
    """Convert resolution d (A) to detector radius in pixels."""
    sin_theta = WAVELENGTH / (2.0 * d_angstrom)
    if sin_theta >= 1.0:
        return -1.0
    theta = math.asin(sin_theta)
    r_meters = DETECTOR_DISTANCE * math.tan(2.0 * theta)
    return r_meters / PIXEL_SIZE


class Pilatus6MMockGenerator:
    def __init__(self, seed: int = 42) -> None:
        self.rng = np.random.default_rng(seed)
        self.gap_mask = build_pilatus6m_gap_mask()

        # Precompute radius map from beam center
        yy, xx = np.ogrid[:HEIGHT, :WIDTH]
        self.r_map = np.hypot(xx - BEAM_X, yy - BEAM_Y).astype(np.float32)

        # Static diffuse water-ring background (float32)
        # Water ring around ~3.3 A -> r ~ 450 px, plus broad central diffuse glow
        water_r = d_to_radius_px(3.3)
        self.base_bg = (
            2.5
            + 6.0 * np.exp(-0.5 * (self.r_map / 220.0) ** 2)
            + 4.5 * np.exp(-0.5 * ((self.r_map - water_r) / 140.0) ** 2)
        ).astype(np.float32)

        # Faint ice rings at 3.669 A and 2.249 A
        for d_ice, amp, sigma in ((ICE_RINGS_A[0], 18.0, 3.0), (ICE_RINGS_A[1], 14.0, 2.8)):
            r_ice = d_to_radius_px(d_ice)
            if r_ice > 0:
                self.base_bg += (amp * np.exp(-0.5 * ((self.r_map - r_ice) / sigma) ** 2)).astype(
                    np.float32
                )

        # Fixed 200 bad pixels (-2) on non-gap locations
        valid_ys, valid_xs = np.where(~self.gap_mask)
        bad_idx = self.rng.choice(len(valid_ys), size=200, replace=False)
        self.bad_ys = valid_ys[bad_idx]
        self.bad_xs = valid_xs[bad_idx]

        # Pre-generate 600 Bragg spots in polar coordinates (r, phi, intensity, sigma)
        n_spots = 600
        # Distribute spots mostly between 60 px and 1150 px
        self.spot_r = self.rng.uniform(60.0, 1150.0, size=n_spots)
        self.spot_phi = self.rng.uniform(0.0, 2.0 * math.pi, size=n_spots)
        # Log-normal intensity between ~20 and 50000
        raw_int = np.exp(self.rng.uniform(math.log(25.0), math.log(45000.0), size=n_spots))
        # Attenuate higher-resolution spots slightly for realism
        self.spot_amp = raw_int * np.exp(-((self.spot_r / 1100.0) ** 2))
        self.spot_sigma = self.rng.uniform(0.8, 1.4, size=n_spots)
        # Angular velocity & rocking phase so spots smoothly appear/shift across frames
        self.spot_phase = self.rng.uniform(0.0, 2.0 * math.pi, size=n_spots)
        self.spot_dphi = self.rng.uniform(0.008, 0.025, size=n_spots)

        # 4 fixed overload spots near the center-mid region (guaranteed not on gap)
        self.overload_spots: list[tuple[int, int]] = []
        candidates = [(1050, 1100), (1410, 1150), (1180, 1440), (1350, 980)]
        for cx, cy in candidates:
            while self.gap_mask[cy, cx]:
                cx += 10
                cy += 10
            self.overload_spots.append((cx, cy))

    def generate_frame(self, frame_idx: int) -> tuple[np.ndarray, str]:
        """Generate (data_int32, minicbf_header_contents) for a given 0-based frame index."""
        frame_rng = np.random.default_rng(10000 + frame_idx)
        img = frame_rng.poisson(self.base_bg).astype(np.int32)

        # Render Bragg spots with slight rotation & rocking intensity modulation
        angle_shift = frame_idx * 0.015
        for i in range(len(self.spot_r)):
            # Rocking curve modulation
            mod = 0.5 + 0.5 * math.sin(self.spot_phase[i] + frame_idx * 0.35)
            amp = self.spot_amp[i] * (0.25 + 0.75 * mod)
            if amp < 15.0:
                continue

            phi = self.spot_phi[i] + angle_shift + frame_idx * self.spot_dphi[i] * 0.1
            r = self.spot_r[i] + 1.5 * math.sin(frame_idx * 0.2 + self.spot_phase[i])
            cx = BEAM_X + r * math.cos(phi)
            cy = BEAM_Y + r * math.sin(phi)

            ix = int(round(cx))
            iy = int(round(cy))
            rad = 5
            if ix < rad or ix >= WIDTH - rad or iy < rad or iy >= HEIGHT - rad:
                continue

            ys = np.arange(iy - rad, iy + rad + 1, dtype=np.float32)[:, None]
            xs = np.arange(ix - rad, ix + rad + 1, dtype=np.float32)[None, :]
            sig = self.spot_sigma[i]
            patch = amp * np.exp(-0.5 * (((xs - cx) ** 2 + (ys - cy) ** 2) / (sig * sig)))
            img[iy - rad : iy + rad + 1, ix - rad : ix + rad + 1] += patch.astype(np.int32)

        # Add 4 deliberate overload spots (1048575) with small halo
        for ox, oy in self.overload_spots:
            # Slight drift per frame
            dx = int(round(2.0 * math.sin(frame_idx * 0.2)))
            dy = int(round(2.0 * math.cos(frame_idx * 0.2)))
            px = min(max(ox + dx, 3), WIDTH - 4)
            py = min(max(oy + dy, 3), HEIGHT - 4)
            img[py - 2 : py + 3, px - 2 : px + 3] += 80000
            img[py, px] = COUNT_CUTOFF + 1  # 1048575

        # Apply beamstop shadow right at beam center (small circular zero/low region)
        bs_r = 18
        y0, y1 = int(BEAM_Y) - bs_r, int(BEAM_Y) + bs_r + 1
        x0, x1 = int(BEAM_X) - bs_r, int(BEAM_X) + bs_r + 1
        by, bx = np.ogrid[y0:y1, x0:x1]
        bs_mask = (bx - BEAM_X) ** 2 + (by - BEAM_Y) ** 2 <= bs_r**2
        img[y0:y1, x0:x1][bs_mask] = 0

        # Apply bad pixels (-2) and module gaps (-1)
        img[self.bad_ys, self.bad_xs] = -2
        img[self.gap_mask] = -1

        start_angle = frame_idx * 0.1000
        header_contents = "\r\n".join(
            [
                "# Detector: PILATUS 6M, S/N 60-0123-MOCK",
                "# 2026-12-15T14:00:00.000",
                "# Pixel_size 172e-6 m x 172e-6 m",
                "# Silicon sensor, thickness 0.000320 m",
                "# Exposure_time 0.1000000 s",
                "# Exposure_period 0.1050000 s",
                "# Tau = 199.1e-09 s",
                f"# Count_cutoff {COUNT_CUTOFF} counts",
                "# Threshold_setting: 6333 eV",
                "# Gain_setting: mid gain (vrf = -0.200)",
                "# N_excluded_pixels = 200",
                "# Excluded_pixels: badpix_mask.tif",
                "# Flat_field: (nil)",
                "# Trim_file: p6m0123_E12660_T6333_vrf_m0p20.bin",
                "# Image_path: /data/lysozyme_01/",
                f"# Wavelength {WAVELENGTH:.5f} A",
                f"# Detector_distance {DETECTOR_DISTANCE:.5f} m",
                f"# Beam_xy ({BEAM_X:.2f}, {BEAM_Y:.2f}) pixels",
                f"# Flux 1.2e+12 ph/s",
                "# Filter_transmission 0.5000",
                f"# Start_angle {start_angle:.4f} deg.",
                "# Angle_increment 0.1000 deg.",
                "# Detector_2theta 0.0000 deg.",
                "# Polarization 0.990",
                "# Alpha 0.0000 deg.",
                "# Kappa 0.0000 deg.",
                "# Phi 0.0000 deg.",
                "# Chi 0.0000 deg.",
                "# Oscillation_axis X, CW",
                "# N_oscillations 1",
            ]
        )

        return img, header_contents

    def write_cbf(self, frame_idx: int, dest: Path) -> Path:
        data, header_contents = self.generate_frame(frame_idx)
        cbf = fabio.cbfimage.CbfImage(
            data=data,
            header={"_array_data.header_contents": header_contents},
        )
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = dest.with_suffix(".cbf.tmp")
        cbf.write(str(tmp_path))
        os.replace(tmp_path, dest)
        return dest


def main() -> None:
    parser = argparse.ArgumentParser(description="Mock Pilatus 6M CBF generator")
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "mock_data" / "lysozyme_01",
        help="Output directory for generated .cbf files",
    )
    parser.add_argument("--prefix", type=str, default="lyso_", help="Filename prefix")
    parser.add_argument("--batch", type=int, default=0, help="Generate N frames at once")
    parser.add_argument("--live", action="store_true", help="Continuously write frames")
    parser.add_argument("--fps", type=float, default=2.0, help="Frames per second in --live mode")
    parser.add_argument(
        "--count",
        type=int,
        default=0,
        help="Max frames to generate in --live mode (0 = infinite)",
    )
    parser.add_argument("--start-index", type=int, default=1, help="1-based starting frame number")
    parser.add_argument("--seed", type=int, default=42, help="Random seed")
    args = parser.parse_args()

    if not args.live and args.batch <= 0:
        args.batch = 20

    gen = Pilatus6MMockGenerator(seed=args.seed)
    args.out.mkdir(parents=True, exist_ok=True)

    if args.batch > 0:
        t0 = time.perf_counter()
        for i in range(args.batch):
            num = args.start_index + i
            dest = args.out / f"{args.prefix}{num:04d}.cbf"
            gen.write_cbf(num - 1, dest)
            print(f"[{i + 1}/{args.batch}] Wrote {dest}", flush=True)
        elapsed = time.perf_counter() - t0
        print(f"Done: {args.batch} frames in {elapsed:.2f}s ({args.batch / max(elapsed, 1e-6):.1f} fps)")
        return

    if args.live:
        interval = 1.0 / max(args.fps, 0.1)
        i = 0
        print(f"Live mode: writing to {args.out} at {args.fps:.2f} fps (Ctrl+C to stop)", flush=True)
        try:
            while args.count <= 0 or i < args.count:
                t_start = time.perf_counter()
                num = args.start_index + i
                dest = args.out / f"{args.prefix}{num:04d}.cbf"
                gen.write_cbf(num - 1, dest)
                print(f"[LIVE #{num:04d}] Wrote {dest.name}", flush=True)
                i += 1
                dt = time.perf_counter() - t_start
                sleep_time = interval - dt
                if sleep_time > 0:
                    time.sleep(sleep_time)
        except KeyboardInterrupt:
            print("\nStopped live generator.")


if __name__ == "__main__":
    main()
