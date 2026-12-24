from __future__ import annotations

import time

import numpy as np

from leak_sim.acoustics import LeakSource, snapshot_matrix
from leak_sim.array_geom import build_array
from leak_sim.beamforming import Beamformer
from leak_sim.constants import C_SOUND_M_S, F0_HZ
from leak_sim.rng import SeededRNG
from conftest import make_sim


def test_acoustic_frame_fits_realtime_budget():
    array = build_array()
    bf = Beamformer(array.positions_m, 65, F0_HZ, C_SOUND_M_S, algorithm="dr", rayleigh_m=array.rayleigh_m)
    rng = SeededRNG(20190422)
    src = LeakSource(np.array([0.0, 0.100, 0.067]), 86.0, np.array([1.0, 0.0, 0.0]))
    x, _ = snapshot_matrix(
        [src],
        array.positions_m,
        f_hz=F0_HZ,
        c_sound_m_s=C_SOUND_M_S,
        alpha_db_per_m=1.3,
        snr_db=20.0,
        background_enabled=True,
        background_spl_db=55.0,
        rng=rng,
        nominal_leak_power=1e-4,
    )
    for _ in range(4):
        bf.beamform(snapshots=x, source_xyz=src.position_m)
        bf.scan_belt(x)
    times = []
    for _ in range(12):
        t0 = time.perf_counter()
        bf.beamform(snapshots=x, source_xyz=src.position_m)
        bf.scan_belt(x)
        times.append(time.perf_counter() - t0)
    median_ms = float(np.median(times) * 1000.0)
    # 25 Hz tick is 40 ms; keep the acoustic update comfortably inside that budget.
    assert median_ms < 25.0, f"median acoustic update {median_ms:.2f} ms exceeds 25 ms"


def test_closed_loop_publish_step_is_realtime_capable():
    sim = make_sim(max_cans=2, leak_can_ids=(1,))
    sim.start()
    sim.step_publish()
    times = []
    for _ in range(8):
        t0 = time.perf_counter()
        sim.step_publish()
        times.append(time.perf_counter() - t0)
    median_ms = float(np.median(times) * 1000.0)
    assert median_ms < 30.0, f"median publish step {median_ms:.2f} ms exceeds 30 ms"
