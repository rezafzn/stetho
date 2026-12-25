from __future__ import annotations

import numpy as np

from leak_sim.acoustics import LeakSource, csm_from_snapshots, snapshot_matrix
from leak_sim.array_geom import build_array
from leak_sim.beamforming import Beamformer, apply_diagonal_removal, build_scan_grid, das_power
from leak_sim.constants import C_SOUND_M_S, F0_HZ, SCAN_PLANE_X_M
from leak_sim.coords import leak_world_m
from leak_sim.rng import SeededRNG


def _engine(algorithm: str = "dr") -> tuple[Beamformer, object]:
    array = build_array()
    bf = Beamformer(
        array.positions_m,
        65,
        F0_HZ,
        C_SOUND_M_S,
        algorithm=algorithm,
        rayleigh_m=array.rayleigh_m,
    )
    return bf, array


def _snap(sources, array, snr_db=40.0, seed=20190422, background=False):
    rng = SeededRNG(seed)
    x, _ = snapshot_matrix(
        sources,
        array.positions_m,
        f_hz=F0_HZ,
        c_sound_m_s=C_SOUND_M_S,
        alpha_db_per_m=1.3,
        snr_db=snr_db,
        background_enabled=background,
        background_spl_db=55.0,
        rng=rng,
        k_snapshots=1,
        nominal_leak_power=1e-4,
    )
    return x


def test_csm_das_equation_matches_snapshot_form():
    bf, array = _engine("das")
    src = LeakSource(np.array([0.0, 0.100, 0.067]), 86.0, np.array([1.0, 0.0, 0.0]))
    x = _snap([src], array, snr_db=60.0)
    csm = csm_from_snapshots(x)
    from leak_sim.beamforming import das_power_snapshots

    p_csm = das_power(csm, bf.steering)
    p_snap = das_power_snapshots(x, bf.steering, use_dr=False)
    rel = np.max(np.abs(p_csm - p_snap) / np.maximum(p_csm, 1e-18))
    assert rel < 1e-8


def test_stationary_psf_peak_within_one_cell():
    bf, array = _engine("dr")
    src = LeakSource(np.array([0.0, 0.100, 0.067]), 86.0, np.array([1.0, 0.0, 0.0]))
    x = _snap([src], array, snr_db=40.0)
    result = bf.beamform(snapshots=x, source_xyz=src.position_m)
    cell_y = abs(bf.grid.y_m[1] - bf.grid.y_m[0])
    cell_z = abs(bf.grid.z_m[1] - bf.grid.z_m[0])
    assert abs(result.peak_y_m - 0.100) <= cell_y + 1e-9
    assert abs(result.peak_z_m - 0.067) <= cell_z + 1e-9
    assert result.beamwidth_u_m > 0
    assert result.beamwidth_v_m > 0
    assert result.msr_db > 0
    assert result.loc_error_mm <= 15.0


def test_nominal_snr_localization():
    bf, array = _engine("dr")
    src = LeakSource(np.array([0.0, 0.100, 0.067]), 86.0, np.array([1.0, 0.0, 0.0]))
    x = _snap([src], array, snr_db=20.0, background=True)
    result = bf.beamform(snapshots=x, source_xyz=src.position_m)
    assert result.loc_error_mm <= 15.0
    assert result.max_db - 70.0 >= 6.0


def test_rayleigh_beamwidth_order():
    bf, array = _engine("dr")
    src = LeakSource(np.array([0.0, 0.100, 0.067]), 86.0, np.array([1.0, 0.0, 0.0]))
    x = _snap([src], array, snr_db=40.0)
    result = bf.beamform(snapshots=x, source_xyz=src.position_m)
    # Sparse 40 kHz CAD array is aliased; width should still be tens of mm, not the whole plane.
    width = 0.5 * (result.beamwidth_u_m + result.beamwidth_v_m)
    assert 0.008 < width < 0.080
    # Two sources separated by more than Rayleigh should not collapse to one cell.
    sep = array.rayleigh_m * 1.6
    s1 = LeakSource(np.array([0.0, 0.100 - 0.5 * sep, 0.067]), 86.0, np.array([1.0, 0.0, 0.0]))
    s2 = LeakSource(np.array([0.0, 0.100 + 0.5 * sep, 0.067]), 80.0, np.array([1.0, 0.0, 0.0]))
    x2 = _snap([s1, s2], array, snr_db=40.0)
    r2 = bf.beamform(snapshots=x2, source_xyz=s1.position_m)
    assert abs(r2.peak_y_m - s1.position_m[1]) < sep


def test_das_dr_improves_snr_against_noise():
    bf, array = _engine("das")
    src = LeakSource(np.array([0.0, 0.100, 0.067]), 86.0, np.array([1.0, 0.0, 0.0]))
    x = _snap([src], array, snr_db=6.0, background=True)
    das = bf.beamform(snapshots=x, source_xyz=src.position_m)
    bf.set_algorithm("dr")
    dr = bf.beamform(snapshots=x, source_xyz=src.position_m)
    # DR removes uncorrelated sensor self-noise, which raises MSR on the CAD array.
    assert dr.msr_db > das.msr_db
    noise = _snap([], array, snr_db=6.0, background=True)
    bf.set_algorithm("das")
    das_noise = bf.beamform(snapshots=noise)
    bf.set_algorithm("dr")
    dr_noise = bf.beamform(snapshots=noise)
    assert dr_noise.max_db <= das_noise.max_db + 0.05


def test_clean_suppresses_sidelobes():
    bf, array = _engine("dr")
    src = LeakSource(np.array([0.0, 0.100, 0.067]), 86.0, np.array([1.0, 0.0, 0.0]))
    x = _snap([src], array, snr_db=40.0)
    dr = bf.beamform(snapshots=x, source_xyz=src.position_m)
    bf.set_algorithm("clean")
    clean = bf.beamform(snapshots=x, source_xyz=src.position_m)
    assert clean.msr_db >= dr.msr_db - 0.2
    assert clean.loc_error_mm <= 15.0


def test_scan_grid_lies_on_can_surface():
    grid = build_scan_grid(17)
    assert np.allclose(grid.xyz_m[:, :, 0], SCAN_PLANE_X_M)
    assert abs(SCAN_PLANE_X_M - 0.0225) < 1e-12


def test_heatmap_peak_aligns_with_front_pinhole_marker():
    bf, array = _engine("dr")
    cell_y = abs(bf.grid.y_m[1] - bf.grid.y_m[0])
    cell_z = abs(bf.grid.z_m[1] - bf.grid.z_m[0])
    for y_m, z_m in ((0.100, 0.067), (0.160, 0.067), (0.070, 0.145), (0.160, 0.030)):
        pos = leak_world_m(0.0, y_m, z_m, 0.0)
        src = LeakSource(pos, 86.0, np.array([1.0, 0.0, 0.0]))
        x = _snap([src], array, snr_db=40.0)
        result = bf.beamform(snapshots=x, source_xyz=src.position_m)
        # Camera overlay draws the pinhole at its true (Y, Z); peak must match within one cell.
        assert abs(result.peak_y_m - pos[1]) <= cell_y + 1e-9
        assert abs(result.peak_z_m - pos[2]) <= cell_z + 1e-9
        assert result.loc_error_mm <= 1000.0 * max(cell_y, cell_z) + 1e-6
        assert 80.0 <= result.max_db <= 90.0


def test_source_referred_db_tracks_nominal_leak_level():
    bf, array = _engine("dr")
    pos = leak_world_m(0.0, 0.100, 0.067, 0.0)
    src = LeakSource(pos, 86.0, np.array([1.0, 0.0, 0.0]))
    x = _snap([src], array, snr_db=40.0)
    result = bf.beamform(snapshots=x, source_xyz=src.position_m)
    assert abs(result.max_db - 86.0) <= 3.0


def test_diagonal_removal_zeros_diagonal():
    _, array = _engine()
    src = LeakSource(np.array([0.0, 0.100, 0.067]), 86.0, np.array([1.0, 0.0, 0.0]))
    x = _snap([src], array)
    csm = apply_diagonal_removal(csm_from_snapshots(x))
    assert np.allclose(np.diag(csm), 0.0)
