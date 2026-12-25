"""Vectorized CSM DAS / DAS+DR / CLEAN beamforming on the inspection plane."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from leak_sim.constants import (
    ALPHA_DB_PER_M,
    ARRAY_ORIGIN_M,
    P_REF_PA,
    R0_M,
    SCAN_PLANE_X_M,
    SCAN_STANDOFF_M,
    SCAN_Y_MAX_M,
    SCAN_Y_MIN_M,
    SCAN_Z_MAX_M,
    SCAN_Z_MIN_M,
)
from leak_sim.coords import world_to_array_uv_m


def apply_diagonal_removal(csm: np.ndarray) -> np.ndarray:
    m = csm.shape[0]
    out = csm.copy()
    scale = 1.0 / max(0.1, 1.0 - 1.0 / m)
    np.fill_diagonal(out, 0.0)
    mask = ~np.eye(m, dtype=bool)
    out[mask] *= scale
    return out


def steering_matrix(
    grid_xyz: np.ndarray,
    mic_xyz: np.ndarray,
    f_hz: float,
    c_sound_m_s: float,
    r_ref_m: float = SCAN_STANDOFF_M,
    weights: np.ndarray | None = None,
) -> np.ndarray:
    """g_m(q) = w_m * (r_m(q) / r_ref) * exp(−j k r_m(q)), shape (Q, M)."""
    # grid (Q, 3), mics (M, 3)
    delta = grid_xyz[:, None, :] - mic_xyz[None, :, :]
    r = np.maximum(np.linalg.norm(delta, axis=2), 1e-4)
    k = 2.0 * np.pi * f_hz / c_sound_m_s
    mag = r / r_ref_m
    if weights is not None:
        mag = mag * weights[None, :]
    return (mag * np.exp(-1j * k * r)).astype(np.complex128)


def das_power(csm: np.ndarray, steering: np.ndarray) -> np.ndarray:
    """P(q) = g(q)^H C g(q) for every scan point. steering (Q, M), csm (M, M)."""
    # (C g)_i = Σ_j C_ij g_j = (g @ C.T)_i
    cg = steering @ csm.T
    power = np.einsum("qm,qm->q", np.conjugate(steering), cg).real
    return np.maximum(power, 0.0)


def power_to_db(power: np.ndarray) -> np.ndarray:
    return (10.0 * np.log10(np.maximum(power, 1e-20) / (P_REF_PA ** 2))).astype(np.float32)


def dr_scale(m: int) -> float:
    return 1.0 / max(0.1, 1.0 - 1.0 / m)


def das_power_snapshots(snapshots: np.ndarray, steering: np.ndarray, use_dr: bool) -> np.ndarray:
    """Fast DAS / DAS+DR from snapshots X (K, M). Equivalent to g^H C g."""
    proj = steering.conj() @ snapshots.T  # (Q, K)
    p_full = np.mean(np.abs(proj) ** 2, axis=1)
    if not use_dr:
        return np.maximum(p_full, 0.0)
    cii = np.mean(np.abs(snapshots) ** 2, axis=0)
    p_diag = (np.abs(steering) ** 2) @ cii
    return np.maximum(dr_scale(snapshots.shape[1]) * (p_full - p_diag), 0.0)


def source_referred_db(
    power: np.ndarray,
    steering: np.ndarray,
    alpha_db_per_m: float = ALPHA_DB_PER_M,
    stand_off_m: float = SCAN_STANDOFF_M,
    r0_m: float = R0_M,
) -> np.ndarray:
    """Convert distortionless DAS power to source-referred dB SPL at r0.

    Raw g^H C g follows ACOUSTIC_MODEL.md. Division by (g^H g)^2 yields an
    equivalent array pressure; the CAD stand-off spreading and attenuation
    then refer that level to the leak reference distance r0 so the map peak
    is comparable to L_src and to the 70 dB demo threshold.
    """
    gg = np.sum(np.abs(steering) ** 2, axis=1)
    p_dl = np.maximum(power, 0.0) / np.maximum(gg ** 2, 1e-30)
    l_array = 10.0 * np.log10(np.maximum(p_dl, 1e-30) / (P_REF_PA ** 2))
    offset = 20.0 * np.log10(stand_off_m / r0_m) + alpha_db_per_m * (stand_off_m - r0_m)
    return (l_array + offset).astype(np.float32)


@dataclass
class ScanGrid:
    n: int
    y_m: np.ndarray
    z_m: np.ndarray
    u_m: np.ndarray
    v_m: np.ndarray
    xyz_m: np.ndarray  # (N, N, 3) indexed [v_index, u_index]
    xyz_flat: np.ndarray  # (N*N, 3), u fastest
    layout: str = "u_fastest"


def build_scan_grid(n: int) -> ScanGrid:
    y = np.linspace(SCAN_Y_MIN_M, SCAN_Y_MAX_M, n)
    z = np.linspace(SCAN_Z_MIN_M, SCAN_Z_MAX_M, n)
    # U = Z - 0.090, V = 0.100 - Y. Horizontal axis V decreases as Y increases.
    # Store rows by V ascending so profile_v is monotonic in V.
    v = ARRAY_ORIGIN_M[1] - y[::-1]  # Y max → V min first? 
    # y linspace -0.02 → 0.22, V = 0.10 - Y → 0.12 → -0.12
    # For display, V from + to − or − to +. We'll keep Y ascending as the physical
    # scan and report V = 0.100 - Y. Map index: v_index along Y, u_index along Z,
    # u fastest: flatten C-order of array shaped (n_y, n_z) wait.
    #
    # Spec: map_layout u_fastest, horizontal V, vertical U.
    # Build axes in U and V directly.
    u = z - ARRAY_ORIGIN_M[2]
    v_axis = ARRAY_ORIGIN_M[1] - y  # decreasing
    # Reorder to V ascending for a conventional axis.
    order = np.argsort(v_axis)
    y_sorted = y[order]
    v_sorted = v_axis[order]
    u_sorted = u  # Z ascending ⇒ U ascending
    z_sorted = z

    vv, uu = np.meshgrid(v_sorted, u_sorted, indexing="ij")  # (n_v, n_u)
    yy = ARRAY_ORIGIN_M[1] - vv
    zz = uu + ARRAY_ORIGIN_M[2]
    xx = np.full_like(yy, SCAN_PLANE_X_M)
    xyz = np.stack([xx, yy, zz], axis=-1)
    return ScanGrid(
        n=n,
        y_m=y_sorted,
        z_m=z_sorted,
        u_m=u_sorted,
        v_m=v_sorted,
        xyz_m=xyz,
        xyz_flat=xyz.reshape(-1, 3),
    )


def minus_3db_beamwidth(axis: np.ndarray, profile_db: np.ndarray) -> float:
    peak_i = int(np.argmax(profile_db))
    peak = float(profile_db[peak_i])
    thresh = peak - 3.0
    left = peak_i
    while left > 0 and profile_db[left] >= thresh:
        left -= 1
    right = peak_i
    last = len(profile_db) - 1
    while right < last and profile_db[right] >= thresh:
        right += 1
    return float(abs(axis[right] - axis[left]))


def msr_db(map_db: np.ndarray, peak_idx: tuple[int, int], exclusion_cells: int) -> float:
    peak = float(map_db[peak_idx])
    mask = np.ones(map_db.shape, dtype=bool)
    i0, j0 = peak_idx
    i1 = max(0, i0 - exclusion_cells)
    i2 = min(map_db.shape[0], i0 + exclusion_cells + 1)
    j1 = max(0, j0 - exclusion_cells)
    j2 = min(map_db.shape[1], j0 + exclusion_cells + 1)
    mask[i1:i2, j1:j2] = False
    if not np.any(mask):
        return 0.0
    side = float(np.max(map_db[mask]))
    return peak - side


@dataclass
class BeamformResult:
    map_db: np.ndarray  # (n, n) [v, u]
    map_power: np.ndarray
    max_db: float
    peak_y_m: float
    peak_z_m: float
    peak_u_m: float
    peak_v_m: float
    peak_index: tuple[int, int]
    profile_u_db: np.ndarray
    profile_v_db: np.ndarray
    beamwidth_u_m: float
    beamwidth_v_m: float
    msr_db: float
    background_db: float
    loc_error_mm: float | None
    compute_s: float = 0.0
    algorithm: str = "dr"
    extras: dict = field(default_factory=dict)


class Beamformer:
    def __init__(
        self,
        mic_xyz: np.ndarray,
        grid_n: int,
        f_hz: float,
        c_sound_m_s: float,
        algorithm: str = "dr",
        clean_gain: float = 0.25,
        clean_iterations: int = 25,
        rayleigh_m: float = 0.0236,
        alpha_db_per_m: float = ALPHA_DB_PER_M,
    ) -> None:
        self.mic_xyz = np.asarray(mic_xyz, dtype=np.float64)
        self.f_hz = f_hz
        self.c_sound_m_s = c_sound_m_s
        self.algorithm = algorithm
        self.clean_gain = clean_gain
        self.clean_iterations = clean_iterations
        self.rayleigh_m = rayleigh_m
        self.alpha_db_per_m = alpha_db_per_m
        self.grid = build_scan_grid(grid_n)
        self.steering = steering_matrix(
            self.grid.xyz_flat, self.mic_xyz, f_hz, c_sound_m_s
        )
        self._power = np.zeros(self.grid.n * self.grid.n, dtype=np.float64)

    def set_algorithm(self, algorithm: str) -> None:
        self.algorithm = algorithm

    def _dirty_power(self, csm: np.ndarray) -> np.ndarray:
        use = csm
        if self.algorithm in ("dr", "clean"):
            use = apply_diagonal_removal(csm)
        return das_power(use, self.steering)

    def _dirty_power_snapshots(self, snapshots: np.ndarray) -> np.ndarray:
        use_dr = self.algorithm in ("dr", "clean")
        return das_power_snapshots(snapshots, self.steering, use_dr=use_dr)

    def _unit_source_pressure(self, source_xyz: np.ndarray) -> np.ndarray:
        delta = self.mic_xyz - source_xyz[None, :]
        r = np.maximum(np.linalg.norm(delta, axis=1), 1e-4)
        k = 2.0 * np.pi * self.f_hz / self.c_sound_m_s
        # Match receive spreading so the PSF peak is 1 after DAS focusing.
        return ((SCAN_STANDOFF_M / r) * np.exp(-1j * k * r)).astype(np.complex128)

    def _psf_power(self, source_xyz: np.ndarray, use_dr: bool) -> np.ndarray:
        p = self._unit_source_pressure(source_xyz)
        psf = das_power_snapshots(p[None, :], self.steering, use_dr=use_dr)
        peak = float(np.max(psf))
        if peak > 0:
            psf = psf / peak
        return psf

    def run_clean(self, dirty_power: np.ndarray) -> np.ndarray:
        n = self.grid.n
        residual = dirty_power.reshape(n, n).copy()
        clean = np.zeros_like(residual)
        gmax = float(np.max(residual))
        stop = gmax * 10.0 ** (-30.0 / 10.0)
        sigma = max((SCAN_Y_MAX_M - SCAN_Y_MIN_M) / 44.0, 0.20 * self.rayleigh_m)
        inv = 1.0 / (2.0 * sigma * sigma)
        yy = self.grid.xyz_m[:, :, 1]
        zz = self.grid.xyz_m[:, :, 2]
        use_dr = True
        for _ in range(self.clean_iterations):
            flat_i = int(np.argmax(residual))
            peak_val = float(residual.reshape(-1)[flat_i])
            if peak_val <= stop:
                break
            iv, iu = divmod(flat_i, n)
            src = self.grid.xyz_m[iv, iu]
            psf = self._psf_power(src, use_dr=use_dr).reshape(n, n)
            gain = self.clean_gain * peak_val
            residual -= gain * psf
            d2 = (yy - src[1]) ** 2 + (zz - src[2]) ** 2
            blob = gain * np.exp(-d2 * inv)
            blob[d2 >= 12.0 * sigma * sigma] = 0.0
            clean += blob
        out = np.maximum(clean + np.maximum(residual, 0.0), 1e-20)
        return out.reshape(-1)

    def scan_belt(
        self,
        snapshots: np.ndarray,
        y_min_m: float = -0.020,
        y_max_m: float = 0.450,
        n_y: int = 96,
        z_m: float = 0.067,
    ) -> tuple[float, float, float]:
        """1D belt-centre scan used for can association.

        The published 2D map stays on the spec inspection plane. Detection
        looks further upstream so a leak that has not yet entered the plane
        cannot be mistaken for a grating lobe on the can in the window.
        """
        ys = np.linspace(y_min_m, y_max_m, n_y)
        xyz = np.column_stack([np.full(n_y, SCAN_PLANE_X_M), ys, np.full(n_y, z_m)])
        steering = steering_matrix(xyz, self.mic_xyz, self.f_hz, self.c_sound_m_s)
        use_dr = self.algorithm in ("dr", "clean")
        power = das_power_snapshots(snapshots, steering, use_dr=use_dr)
        ldb = source_referred_db(power, steering, self.alpha_db_per_m)
        i = int(np.argmax(ldb))
        return float(ldb[i]), float(ys[i]), float(z_m)

    def beamform(
        self,
        csm: np.ndarray | None = None,
        source_xyz: np.ndarray | None = None,
        crosshair: tuple[int, int] | None = None,
        snapshots: np.ndarray | None = None,
    ) -> BeamformResult:
        import time

        t0 = time.perf_counter()
        if snapshots is not None:
            dirty = self._dirty_power_snapshots(snapshots)
        elif csm is not None:
            dirty = self._dirty_power(csm)
        else:
            raise ValueError("beamform requires snapshots or a CSM")
        power = self.run_clean(dirty) if self.algorithm == "clean" else dirty
        n = self.grid.n
        power_map = power.reshape(n, n)
        map_db = source_referred_db(power, self.steering, self.alpha_db_per_m).reshape(n, n)
        peak_flat = int(np.argmax(map_db))
        iv, iu = divmod(peak_flat, n)
        peak_xyz = self.grid.xyz_m[iv, iu]
        peak_u, peak_v = world_to_array_uv_m(peak_xyz)

        if crosshair is None:
            cu, cv = iu, iv
        else:
            cu = int(np.clip(crosshair[0], 0, n - 1))
            cv = int(np.clip(crosshair[1], 0, n - 1))

        profile_u = map_db[cv, :].copy()
        profile_v = map_db[:, cu].copy()
        bw_u = minus_3db_beamwidth(self.grid.u_m, map_db[iv, :])
        bw_v = minus_3db_beamwidth(self.grid.v_m, map_db[:, iu])
        cell = max(
            abs(self.grid.u_m[1] - self.grid.u_m[0]) if n > 1 else 0.01,
            abs(self.grid.v_m[1] - self.grid.v_m[0]) if n > 1 else 0.01,
        )
        excl = max(2, int(np.ceil(0.75 * self.rayleigh_m / cell)))
        msr = msr_db(map_db, (iv, iu), excl)
        finite = map_db[np.isfinite(map_db)]
        background = float(np.median(finite)) if finite.size else -120.0
        # DR can drive empty cells to the numerical floor; use a robust floor
        # so detection margin is measured against the visible map background.
        visible = finite[finite >= (float(np.max(finite)) - 40.0)]
        if visible.size:
            background = float(np.median(visible))
        loc_err = None
        if source_xyz is not None:
            # Compare on the can-surface scan plane (Y, Z); X is fixed at SCAN_PLANE_X_M.
            dy = float(peak_xyz[1] - source_xyz[1])
            dz = float(peak_xyz[2] - source_xyz[2])
            loc_err = 1000.0 * float(np.hypot(dy, dz))

        return BeamformResult(
            map_db=map_db.astype(np.float32),
            map_power=power_map,
            max_db=float(map_db[iv, iu]),
            peak_y_m=float(peak_xyz[1]),
            peak_z_m=float(peak_xyz[2]),
            peak_u_m=float(peak_u),
            peak_v_m=float(peak_v),
            peak_index=(iu, iv),
            profile_u_db=profile_u.astype(np.float32),
            profile_v_db=profile_v.astype(np.float32),
            beamwidth_u_m=bw_u,
            beamwidth_v_m=bw_v,
            msr_db=float(msr),
            background_db=background,
            loc_error_mm=loc_err,
            compute_s=time.perf_counter() - t0,
            algorithm=self.algorithm,
        )
