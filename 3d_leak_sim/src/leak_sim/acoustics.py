"""40 kHz pinhole-leak propagation, noise, and narrowband snapshots."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from leak_sim.constants import P_REF_PA, R0_M
from leak_sim.rng import SeededRNG


def spl_at_range(
    spl_r0_db: float,
    r_m: float,
    r0_m: float = R0_M,
    alpha_db_per_m: float = 0.0,
) -> float:
    r = max(float(r_m), 1e-4)
    return spl_r0_db - 20.0 * np.log10(r / r0_m) - alpha_db_per_m * (r - r0_m)


def pressure_amplitude_pa(spl_db: float) -> float:
    return P_REF_PA * 10.0 ** (spl_db / 20.0)


def spl_from_pressure_pa(p_pa: np.ndarray | float) -> np.ndarray | float:
    mag = np.maximum(np.abs(p_pa), 1e-20)
    return 20.0 * np.log10(mag / P_REF_PA)


@dataclass
class LeakSource:
    position_m: np.ndarray
    spl_db: float
    normal: np.ndarray
    directivity_n: float = 0.0
    directivity_g_min: float = 0.15


def jet_gain(source: LeakSource, mic_positions: np.ndarray) -> np.ndarray:
    if source.directivity_n <= 0.0:
        return np.ones(mic_positions.shape[0], dtype=np.float64)
    vec = mic_positions - source.position_m[None, :]
    dist = np.maximum(np.linalg.norm(vec, axis=1), 1e-4)
    direction = vec / dist[:, None]
    normal = source.normal / max(np.linalg.norm(source.normal), 1e-12)
    cos_th = np.clip(direction @ normal, -1.0, 1.0)
    gain = np.maximum(source.directivity_g_min, np.maximum(cos_th, 0.0) ** source.directivity_n)
    return gain


def propagate_to_mics(
    source: LeakSource,
    mic_positions: np.ndarray,
    f_hz: float,
    c_sound_m_s: float,
    alpha_db_per_m: float,
    r0_m: float = R0_M,
) -> np.ndarray:
    """Complex pressure at each microphone from one spherical source."""
    delta = mic_positions - source.position_m[None, :]
    r = np.maximum(np.linalg.norm(delta, axis=1), 1e-4)
    a0 = pressure_amplitude_pa(source.spl_db)
    spreading = r0_m / r
    atten = 10.0 ** (-alpha_db_per_m * (r - r0_m) / 20.0)
    k = 2.0 * np.pi * f_hz / c_sound_m_s
    phase = np.exp(-1j * k * r)
    gain = jet_gain(source, mic_positions)
    return (a0 * spreading * atten * gain * phase).astype(np.complex128)


def received_spl_db(pressure: np.ndarray) -> np.ndarray:
    return np.asarray(spl_from_pressure_pa(pressure), dtype=np.float64)


def diffuse_background(
    mic_positions: np.ndarray,
    spl_db: float,
    f_hz: float,
    c_sound_m_s: float,
    rng: SeededRNG,
    n_waves: int = 6,
) -> np.ndarray:
    """Spatially smooth ultrasonic floor from a few random plane waves."""
    m = mic_positions.shape[0]
    if spl_db <= -200:
        return np.zeros(m, dtype=np.complex128)
    amp = pressure_amplitude_pa(spl_db) / np.sqrt(n_waves)
    k = 2.0 * np.pi * f_hz / c_sound_m_s
    acc = np.zeros(m, dtype=np.complex128)
    for _ in range(n_waves):
        direction = rng.normal(0.0, 1.0, size=3)
        direction /= max(np.linalg.norm(direction), 1e-12)
        phase0 = float(rng.uniform(0.0, 2.0 * np.pi))
        proj = mic_positions @ direction
        acc += amp * np.exp(-1j * (k * proj + phase0))
    return acc


def snapshot_matrix(
    sources: list[LeakSource],
    mic_positions: np.ndarray,
    *,
    f_hz: float,
    c_sound_m_s: float,
    alpha_db_per_m: float,
    snr_db: float,
    background_enabled: bool,
    background_spl_db: float,
    rng: SeededRNG,
    k_snapshots: int = 1,
    nominal_leak_power: float | None = None,
) -> tuple[np.ndarray, float]:
    """Return X with shape (K, M) and the mean received leak power used for SNR."""
    m = mic_positions.shape[0]
    leak = np.zeros(m, dtype=np.complex128)
    for src in sources:
        leak += propagate_to_mics(src, mic_positions, f_hz, c_sound_m_s, alpha_db_per_m)

    leak_power = float(np.mean(np.abs(leak) ** 2))
    ref_power = leak_power if leak_power > 0.0 else (nominal_leak_power or 0.0)
    noise_var = ref_power * 10.0 ** (-snr_db / 10.0) if ref_power > 0.0 else 0.0

    bg = np.zeros(m, dtype=np.complex128)
    if background_enabled:
        bg = diffuse_background(mic_positions, background_spl_db, f_hz, c_sound_m_s, rng)

    x = np.zeros((k_snapshots, m), dtype=np.complex128)
    for k in range(k_snapshots):
        sensor = rng.complex_gaussian((m,), noise_var)
        x[k] = leak + bg + sensor
    return x, ref_power


def csm_from_snapshots(x: np.ndarray) -> np.ndarray:
    """C = (1/K) Σ x_k x_k^H, shape (M, M), complex128.

    x has shape (K, M). C_ij = mean_k x_i conj(x_j).
    """
    k = max(int(x.shape[0]), 1)
    return (x.T @ np.conjugate(x)) / float(k)
