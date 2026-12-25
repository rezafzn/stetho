"""Microphone array geometry: CAD SonicCam-64, subsets, and spiral layouts."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from leak_sim.cad_ports import CAD_PORTS_UV_MM
from leak_sim.constants import C_SOUND_M_S, STAND_OFF_M
from leak_sim.coords import array_local_to_world_m, mm_to_m


@dataclass
class ArrayGeometry:
    positions_m: np.ndarray  # (M, 3) world metres
    uv_m: np.ndarray  # (M, 2) local baffle metres
    layout: str
    d_min_m: float
    d_max_m: float
    aperture_m: float
    f_alias_hz: float
    rayleigh_m: float

    @property
    def m(self) -> int:
        return int(self.positions_m.shape[0])


def pairwise_min_max(positions: np.ndarray) -> tuple[float, float]:
    m = positions.shape[0]
    d_min = np.inf
    d_max = 0.0
    for i in range(m):
        delta = positions[i + 1 :] - positions[i]
        if delta.size == 0:
            continue
        dist = np.linalg.norm(delta, axis=1)
        d_min = min(d_min, float(dist.min()))
        d_max = max(d_max, float(dist.max()))
    return float(d_min), float(d_max)


def underbrink_spiral_uv_m(m: int, aperture_m: float, n_arms: int | None = None) -> np.ndarray:
    """Simple multi-arm spiral used for prototype comparisons, not the CAD baffle."""
    if m < 1:
        raise ValueError("m must be >= 1")
    arms = n_arms or max(5, int(round(np.sqrt(m))))
    r_max = 0.5 * aperture_m
    r_min = 0.16 * r_max
    uv = np.zeros((m, 2), dtype=np.float64)
    for i in range(m):
        arm = i % arms
        ring = i // arms
        n_rings = max(1, int(np.ceil(m / arms)))
        frac = 0.0 if n_rings == 1 else ring / (n_rings - 1)
        radius = r_min + (r_max - r_min) * frac
        theta = 2.0 * np.pi * arm / arms + 0.35 * ring
        uv[i, 0] = radius * np.cos(theta)
        uv[i, 1] = radius * np.sin(theta)
    return uv


def cad_uv_m(n_mics: int) -> np.ndarray:
    if n_mics < 1 or n_mics > 64:
        raise ValueError("CAD subset size must be in [1, 64]")
    return mm_to_m(CAD_PORTS_UV_MM[:n_mics].copy())


def build_array(
    layout: str = "cad",
    n_mics: int = 64,
    spiral_aperture_m: float = 0.1486,
    c_sound_m_s: float = C_SOUND_M_S,
    f_hz: float = 40_000.0,
    stand_off_m: float = STAND_OFF_M,
) -> ArrayGeometry:
    if layout in ("cad", "subset"):
        uv = cad_uv_m(n_mics if layout == "subset" or n_mics < 64 else 64)
        if layout == "cad":
            uv = cad_uv_m(64 if n_mics >= 64 else n_mics)
        layout_name = "cad" if uv.shape[0] == 64 else "subset"
    elif layout == "spiral":
        uv = underbrink_spiral_uv_m(n_mics, spiral_aperture_m)
        layout_name = "spiral"
    else:
        raise ValueError(f"unknown layout {layout}")

    positions = np.vstack([array_local_to_world_m(u, v, 0.0) for u, v in uv])
    d_min, d_max = pairwise_min_max(positions)
    radii = np.linalg.norm(uv, axis=1)
    aperture = 2.0 * float(radii.max())
    wavelength = c_sound_m_s / f_hz
    f_alias = c_sound_m_s / (2.0 * d_min)
    rayleigh = 1.22 * wavelength * stand_off_m / aperture
    return ArrayGeometry(
        positions_m=positions,
        uv_m=uv,
        layout=layout_name,
        d_min_m=d_min,
        d_max_m=d_max,
        aperture_m=aperture,
        f_alias_hz=f_alias,
        rayleigh_m=rayleigh,
    )


def alias_flag(f_hz: float, f_alias_hz: float) -> bool:
    return bool(f_hz > f_alias_hz)
